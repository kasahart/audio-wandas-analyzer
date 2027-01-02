from __future__ import annotations

import hashlib
import json
import os
import threading
from collections import OrderedDict
from collections.abc import Callable, Hashable, Iterator
from contextlib import contextmanager, nullcontext
from dataclasses import dataclass, field
from pathlib import Path
from typing import TypeVar

import dask.array as da
import numpy as np
import soundfile as sf
import wandas as wd

from services import free_memory
from services.answer_store import STORE
from services.backend_errors import (
    AnalysisSettingsError,
    CsvRecordingError,
    InputError,
    MemoryBudgetError,
    StaleSourceError,
    UnreadableFileError,
)
from services.calibration_profile import (
    ResolvedCalibrationProfile,
    finite_source_channel_peaks,
    resolve_calibration_profile,
)
from services.csv_source import CsvFaultError, read_csv
from services.machine_turn import LARGE_COMPUTATION
from services.steady_read import taken
from services.wav_length import WAV_HEAD_BYTES, declared_seconds

StftKey = tuple[str, int, int, str]
SpectrumSliceKey = tuple[str, int, str, int, int, int | None]
PairSpectrumKey = tuple[object, ...]
#: A source's samples are cached in a dtype that holds every one of them exactly (source_dtype): float32 where the
#: source's own format fits in it, float64 otherwise. Every readout, median and Δ is of these samples (R1).
FLOAT32 = np.dtype("float32")
FLOAT64 = np.dtype("float64")
#: The STFT is computed of float64 samples and cached in complex128: the lane's readout and the cursor spectrum read
#: their numbers from it, so it is never cut to single precision first (R1).
SPECTROGRAM_CACHE_DTYPE = np.dtype("complex128")
#: Sample formats (libsndfile subtypes) whose every value a float32 holds exactly: PCM of up to 24 bits, float32, and
#: the codecs libsndfile decodes in single precision. Any other (64-bit float, 32-bit PCM, a CSV) is read as float64.
_FLOAT32_EXACT_SUBTYPES = frozenset(
    {
        *("PCM_S8", "PCM_U8", "PCM_16", "PCM_24", "FLOAT", "ULAW", "ALAW", "IMA_ADPCM", "MS_ADPCM", "GSM610"),
        *("VOX_ADPCM", "G721_32", "G723_24", "G723_40", "DWVW_12", "DWVW_16", "DWVW_24", "DPCM_8", "DPCM_16"),
        *("VORBIS", "OPUS", "ALAC_16", "ALAC_20", "ALAC_24", "MPEG_LAYER_I", "MPEG_LAYER_II", "MPEG_LAYER_III"),
    }
)


#: Sample formats whose every value a 16-bit PCM file holds exactly: a region of one is exported as 16-bit PCM, of any
#: other (finer steps, values past full scale, physical values of a CSV or a .wdf) as 32-bit float (region_subtype).
#: A lossy codec is not among them: what it decodes to may pass full scale.
_PCM16_EXACT_SUBTYPES = frozenset({"PCM_S8", "PCM_U8", "PCM_16", "ULAW", "ALAW", "ALAC_16"})


def _source_subtype(source: str | Path | bytes, file_type: str | None = None) -> str | None:
    """The sample format (libsndfile's subtype) a source's header names; None for a CSV and one that cannot be told."""
    suffix = (file_type or (Path(source).suffix if isinstance(source, str | Path) else "")).lower()
    if suffix == ".csv":
        return None
    try:
        return wd.inspect(source, file_type=file_type).get("subtype")
    except (sf.LibsndfileError, OSError, RuntimeError, ValueError):
        return None


def region_subtype(source: str | Path | bytes, file_type: str | None = None) -> str:
    """The sample format a region of ``source`` is exported in, so that no sample is cut off at full scale."""
    return "PCM_16" if _source_subtype(source, file_type) in _PCM16_EXACT_SUBTYPES else "FLOAT"


def source_dtype(source: str | Path | bytes, file_type: str | None = None) -> np.dtype:
    """The dtype that holds every sample of ``source`` exactly: float32 for a format that fits in it (16- or 24-bit
    PCM convert to float32 exactly, a float32 WAV is one), float64 for any other (a 64-bit float WAV, 32-bit PCM, a
    CSV's decimal values). A source whose format cannot be told is read in float64."""
    return FLOAT32 if _source_subtype(source, file_type) in _FLOAT32_EXACT_SUBTYPES else FLOAT64


#: The files wandas reads any part of alone, as fast as the part is long. (Of an MP3 or an Ogg it decodes all there is
#: before the part, and a CSV is read whole.)
_PARTS_SUFFIXES = frozenset({".wav", ".rf64", ".w64", ".aif", ".aiff", ".flac"})
_PARTS_SUBTYPES = frozenset({"PCM_S8", "PCM_U8", "PCM_16", "PCM_24", "PCM_32", "FLOAT", "DOUBLE"})

#: A recording whose samples take more than this is left in its file (``left_in_file``): 87 s of 48 kHz stereo. A
#: shorter one is kept in memory, where every step on it is quicker.
HELD_FRAME_BYTES = 32 * 1024 * 1024


def left_in_file(source: Path, nbytes: int, file_type: str | None = None) -> bool:
    """Whether a recording whose samples take ``nbytes`` is read from its file part by part, as each is asked, and
    not held in memory (issue #1472). The values are the same either way."""
    suffix = (file_type or source.suffix).lower()
    return (
        nbytes > HELD_FRAME_BYTES
        and suffix in _PARTS_SUFFIXES
        and _source_subtype(source, file_type) in _PARTS_SUBTYPES
    )


#: wandas' own file format: a Frame saved whole, with its units, calibration and history (``Frame.save``).
WDF_SUFFIX = ".wdf"


def load_wdf(path: Path, name: str | None = None) -> wd.ChannelFrame:
    """The time signal a .wdf holds, with the calibration saved in it. Refused when the file holds another kind of
    Frame (a spectrum, a spectrogram), or when the packages wandas reads WDF with are not installed. ``name``: what
    the person calls the file, where ``path`` is not that."""
    name = name or path.name
    try:
        frame = wd.load(path)
    except ImportError as error:
        raise UnreadableFileError(
            f'Reading {name} needs the WDF packages: pip install "wandas[io]" in the Python environment'
            " the Analyzer uses"
        ) from error
    if not isinstance(frame, wd.ChannelFrame):
        raise UnreadableFileError(
            f"{name} holds a {type(frame).__name__}, not a time signal (ChannelFrame): only a time signal"
            " is shown as a track"
        )
    return frame


def read_samples(
    source: Path | bytes, dtype: np.dtype, file_type: str | None = None, source_name: str | None = None
) -> wd.ChannelFrame:
    """``wd.read`` of a file, or of its bytes with ``file_type`` and ``source_name``; a CSV as it is laid out
    (``csv_source``)."""
    suffix = file_type or (source.suffix if isinstance(source, Path) else "")
    if suffix.lower() != ".csv":
        return wd.read(source, dtype=dtype, file_type=file_type, source_name=source_name)
    try:
        return read_csv(source, dtype=dtype, file_type=file_type, source_name=source_name)
    except CsvFaultError as fault:
        raise CsvRecordingError(str(fault), fault.fault, fault.values) from None


def read_source(path: Path) -> wd.ChannelFrame:
    """A recording read whole as the Analyzer reads it, not kept: a .wdf with ``load_wdf``, any other source with
    ``read_samples`` in the dtype that holds its samples exactly."""
    if path.suffix.lower() == WDF_SUFFIX:
        return load_wdf(path)
    return read_samples(path, source_dtype(path))


#: The most memory a dense STFT and its levels take at once, for each of its cells: 48 bytes measured (60 min mono at
#: 48 kHz with 50 % overlap: 173 million cells, 8.5 GB), and some room.
STFT_BYTES_PER_CELL = 52

#: Of these, what the levels take in the answer store for each cell (float64).
LEVEL_BYTES = 8

#: An STFT that takes less than this is computed without asking how much memory is free, beside any other.
SMALL_STFT_BYTES = 512 * 1024 * 1024
#: The least overlap [%] the settings offer (STFT_OVERLAP_PERCENT_OPTIONS): one below is not recommended.
LEAST_OVERLAP = 50

#: Samples, over all channels, taken at a time from a long recording: 64 MiB in float64.
PART_SAMPLES = 1 << 23

#: Samples, over all channels, an overview's STFT is computed of at a time: its cells take 16 bytes a sample, and
#: smaller parts take longer for the same recording.
OVERVIEW_PART_SAMPLES = 1 << 22


def sample_parts(frame: wd.ChannelFrame) -> Iterator[tuple[int, np.ndarray]]:
    """The samples of a kept (``cache()``) recording, ``PART_SAMPLES`` at a time: where each part begins and its
    channels × samples. ``frame.data`` is a copy of the whole recording, which a long one has no room for (issue #1219).
    Of a frame that is still to be read only where any part of its file is read alone (``left_in_file``)."""
    channels, count = int(frame.n_channels), int(frame.n_samples)
    length = max(1, PART_SAMPLES // max(1, channels))
    for first in range(0, max(1, count), length):
        yield first, np.asarray(frame[:, first : first + length].data).reshape(channels, -1)


def column_span(n_fft: int, hop_length: int, rate: float) -> float | None:
    """The time (s) each column of an STFT holds the largest values of, where its hop is longer than its window (an
    overview of a long recording, ``compute_spectrogram``); None where a column is one window's values."""
    return hop_length / rate if hop_length > n_fft else None


def compute_spectrogram(frame: wd.ChannelFrame, n_fft: int, hop_length: int, window: str) -> wd.SpectrogramFrame:
    """The STFT of a recording. With a hop longer than the window (the automatic settings on a long recording) every
    sound is computed all the same, and each column holds the largest value of its time (``_overview``)."""
    # Of float64 samples, so the STFT is complex128: its cells are read as numbers (the lane's readout, R1).
    # (A float64 frame's cast is the same Dask array; a float32 one's is cast block by block as the STFT reads it.)
    # wandas annotates its transform mixin's self as TransformFrameProtocol, which ChannelFrame does not satisfy.
    whole = frame.astype(FLOAT64).stft(  # pyright: ignore[reportAttributeAccessIssue]
        n_fft=n_fft, hop_length=hop_length, window=window, allow_sparse=hop_length > n_fft
    )
    return whole if hop_length <= n_fft else _overview(frame, whole)


def _overview(frame: wd.ChannelFrame, whole: wd.SpectrogramFrame) -> wd.SpectrogramFrame:
    """``whole`` (an STFT with gaps between its windows, not computed), each cell the largest value of its frequency in
    the hop around its column's centre: a sound between the windows is in the overview too (issue #1299).

    wandas computes the STFT of windows half a window apart, a part of the recording at a time: at once a long
    recording's needs many times its own size (issue #1219). A part's samples start two hops before its first window's
    centre, so every window kept lies whole in its part and holds the samples it holds in the recording: the values
    are the same bit for bit, however the recording is cut. (One hop is enough for that; the second keeps a last part
    of one window from being shorter than SciPy takes.) The windows before the part's first are left out; at the two
    ends of the recording a part ends where the recording does, with the same padding.
    """
    channels, count, samples = int(frame.n_channels), whole.n_frames, int(frame.n_samples)
    # (Rounded up: two hops hold a whole window of an odd length too.)
    hop = (whole.n_fft + 1) // 2
    settings = {"n_fft": whole.n_fft, "hop_length": hop, "window": whole.window}
    total = int(frame.stft(**settings).n_frames)  # pyright: ignore[reportAttributeAccessIssue]
    #: Each window's column: the one whose centre is nearest its own (between two, the later).
    columns = np.minimum((np.arange(total) * hop + whole.hop_length // 2) // whole.hop_length, count - 1)
    values = np.full((channels, whole.n_freq_bins, count), complex(np.nan, np.nan), dtype=SPECTROGRAM_CACHE_DTYPE)
    largest = np.full(values.shape, -1.0)
    part_frames = max(1, OVERVIEW_PART_SAMPLES // (hop * channels))
    for first in range(0, total, part_frames):
        after = min(total, first + part_frames)
        lead = min(first, 2)
        start = (first - lead) * hop
        end = samples if after == total else after * hop
        part = frame[:, start:end].astype(FLOAT64).stft(**settings)  # pyright: ignore[reportAttributeAccessIssue]
        cells = np.asarray(part.data).reshape(channels, whole.n_freq_bins, -1)[..., lead : lead + after - first]
        power = cells.real**2 + cells.imag**2
        # A window with no value (a gap in the recording) is no largest one; a column of such alone has no value.
        np.copyto(power, -1.0, where=np.isnan(power))
        within = columns[first:after]
        for column in range(int(within[0]), int(within[-1]) + 1):
            begin, stop = np.searchsorted(within, (column, column + 1))
            at = power[..., begin:stop].argmax(axis=-1)[..., np.newaxis]
            most = np.take_along_axis(power[..., begin:stop], at, axis=-1)[..., 0]
            more = most > largest[..., column]
            largest[..., column][more] = most[more]
            values[..., column][more] = np.take_along_axis(cells[..., begin:stop], at, axis=-1)[..., 0][more]
    return wd.SpectrogramFrame(
        data=da.from_array(values),
        sampling_rate=whole.sampling_rate,
        n_fft=whole.n_fft,
        hop_length=whole.hop_length,
        win_length=whole.win_length,
        window=whole.window,
        label=whole.label,
        metadata=whole.metadata,
        channel_metadata=list(whole.channels),
        source_time_offset=whole.source_time_offset,
        frame_time_origin=whole.frame_time_origin,
        allow_sparse=True,
        signal_length=whole.signal_length,
    )


def file_version(stat: os.stat_result) -> tuple[int, int, int, int]:
    """What one version of a file on disk is: its size, its modification and status-change times to the
    nanosecond, and its inode. A file rewritten within the same millisecond, or replaced by a copy that keeps its
    modification time (``cp -p``, ``rsync -t``), changes at least one of them; nothing is truncated."""
    return (stat.st_size, stat.st_mtime_ns, stat.st_ctime_ns, stat.st_ino)


def header_seconds(path: Path) -> float | None:
    try:
        with path.open("rb") as stream:
            return declared_seconds(stream.read(WAV_HEAD_BYTES), os.fstat(stream.fileno()).st_size)
    except OSError:
        return None


def file_content_id(path: Path) -> str:
    """The identity of a file's content: the SHA-256 of its bytes. Unlike ``file_version`` it is the same after a
    chmod, a touch, a hard link, or a copy restored from a backup, and another only when the bytes are."""
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        while chunk := stream.read(1 << 20):
            digest.update(chunk)
    return f"sha256:{digest.hexdigest()}"


_Read = TypeVar("_Read")
#: How many times a file that changes while it is read is read again before the read fails.
READ_ATTEMPTS = 3


def read_with_content_id(path: Path, read: Callable[[Path], _Read]) -> tuple[_Read, str, tuple[int, int, int, int]]:
    """``read(path)``, the content id of the bytes it read and their ``file_version``, all of one version of the file.

    The file is read and hashed separately, so it is stat-ed before and after both: a file replaced or rewritten in
    between is read again (``READ_ATTEMPTS`` times at most, then an ``UnreadableFileError``). Otherwise a calibration
    confirmed for the new bytes could be applied to the old samples (issue #958). ``read`` must take the samples it
    needs before it returns (``cache()``, the peaks): a lazy frame reads the file later, and is checked then
    (steady_read.py, ``CachedAnalysis.changed``). A rewrite that
    keeps size, both times to the nanosecond and the inode is not seen (``file_version``'s own limit).

    Hashing opens the file a second time. It costs about a quarter of the read (a 30 min, 48 kHz stereo WAV of
    346 MB: read 1.4 s, hash 0.3 s, the file already in the system's cache), so it is left as it is.
    """
    for _ in range(READ_ATTEMPTS):
        version = file_version(path.stat())
        value = read(path)
        content_id = file_content_id(path)
        if file_version(path.stat()) == version:
            return value, content_id, version
    raise UnreadableFileError(f"{path.name} kept changing while it was read; read it again once it is written")


@dataclass(frozen=True)
class ReadFrame:
    frame: wd.ChannelFrame
    peaks: tuple[float, ...]
    #: What its samples take of memory: nothing where they are left in the file.
    nbytes: int
    in_file: bool


def held_or_open(source: Path, frame: wd.ChannelFrame, dtype: np.dtype, file_type: str | None = None) -> ReadFrame:
    """A frame just opened on ``source``, with its channels' peaks: its samples read and kept, or left in the file."""
    nbytes = int(np.prod(frame.shape)) * dtype.itemsize
    if left_in_file(source, nbytes, file_type):
        part = max(1, PART_SAMPLES // max(1, int(frame.n_channels)))
        return ReadFrame(frame, finite_source_channel_peaks(frame, part), 0, True)
    held = frame.cache()
    return ReadFrame(held, finite_source_channel_peaks(held), nbytes, False)


def read_source_for_answers(path: Path) -> ReadFrame:
    """``read_source`` for more than one look at the recording: read and kept, or a long one left in its file. For a
    track, and the readers of many files (a folder's summary, the survey before Calibrate all)."""
    # (A .wdf is counted at float64, the widest it holds its samples in: the cache never undercounts it.)
    dtype = FLOAT64 if path.suffix.lower() == WDF_SUFFIX else source_dtype(path)
    return held_or_open(path, read_source(path), dtype)


@dataclass(slots=True)
class CachedAnalysis:
    path: Path
    frame: wd.ChannelFrame
    #: What tells this read of the file from another: its full stat locally (file_version), a load count in the browser.
    identity: tuple[int, ...]
    frame_nbytes: int
    source_peaks: tuple[float, ...] = ()
    # Names the input in scan condition IDs: the path and its file_version here, the content hash in the browser.
    input_id: str = ""
    #: What the file holds, whatever its name, times or permissions ("sha256:<hex>" of its bytes): what a calibration
    #: is entered for. Empty when it was not taken.
    content_id: str = ""
    #: The length the file's own header says (a WAV's): longer than the frame where the file ends early.
    declared_seconds: float | None = None
    #: Its samples are not in ``frame`` but read from the file at each use (``left_in_file``): ``changed`` says whether
    #: the file is another than the one read. None for a recording held in memory.
    changed: Callable[[], bool] | None = None
    #: The sample format a region of it is exported in (region_subtype).
    region_subtype: str = "FLOAT"
    spectrograms: dict[StftKey, wd.SpectrogramFrame] = field(default_factory=dict)
    spectrogram_nbytes: dict[StftKey, int] = field(default_factory=dict)
    spectrum_slices: OrderedDict[SpectrumSliceKey, tuple[np.ndarray, float]] = field(default_factory=OrderedDict)
    pair_spectra: OrderedDict[PairSpectrumKey, object] = field(default_factory=OrderedDict)

    @property
    def version(self) -> str:
        """The version of the file this read is of (sourceVersion): every answer of the file names it, and a
        request naming another is refused (StaleSourceError) instead of answered from the file as it is now."""
        return hashlib.sha256(self.input_id.encode()).hexdigest()[:16]

    @property
    def nbytes(self) -> int:
        """Bytes this file holds in the cache: its frame, STFTs, spectrum slices and pair spectra."""
        return (
            self.frame_nbytes
            + sum(self.spectrogram_nbytes.values())
            + sum(_array_nbytes(value) for value in self.spectrum_slices.values())
            + sum(_array_nbytes(value) for value in self.pair_spectra.values())
        )


def _array_nbytes(value: object) -> int:
    """Sum the NumPy arrays held in a cached value, including inside (named) tuples."""
    if isinstance(value, np.ndarray):
        return int(value.nbytes)
    if isinstance(value, tuple):
        return sum(_array_nbytes(item) for item in value)
    return 0


@dataclass(slots=True)
class _LoadSlot:
    lock: threading.Lock = field(default_factory=threading.Lock)
    users: int = 0


class AnalysisEngine:
    def __init__(self, cache_limit_bytes: int | None = None) -> None:
        if cache_limit_bytes is None:
            cache_limit_bytes = int(os.environ.get("AWA_CACHE_MB", "1024")) * 1024 * 1024
        self.cache_limit_bytes = max(0, cache_limit_bytes)
        self._files: OrderedDict[Path, CachedAnalysis] = OrderedDict()
        self.spectrum_slice_cache_entries = 64
        # Requests for different files run on several threads: the caches change under this lock, and one
        # file is read, or one STFT built, once even when two requests for it arrive together.
        self._lock = threading.RLock()
        # One build lock per file path or STFT key while requests for it are in flight; the last one out removes it.
        self._loading: dict[Hashable, _LoadSlot] = {}

    @contextmanager
    def _single_flight(self, key: Hashable) -> Iterator[None]:
        with self._lock:
            slot = self._loading.setdefault(key, _LoadSlot())
            slot.users += 1
        try:
            with slot.lock:
                yield
        finally:
            with self._lock:
                slot.users -= 1
                if slot.users == 0:
                    del self._loading[key]

    def get_file(self, file_path: str | Path) -> CachedAnalysis:
        """The recording as it is on disk now, read once and kept: its samples too, or its open frame where they are
        left in the file (``left_in_file``)."""
        cached = self._read_file(file_path)
        if cached.changed is not None:
            taken(cached.path.name, cached.changed)
        return cached

    def _read_file(self, file_path: str | Path) -> CachedAnalysis:
        # The resolved path only keys the cache; replies name the file as the request spelled it.
        path = Path(file_path).expanduser().resolve()
        if not path.exists():
            raise UnreadableFileError(f"Audio file not found: {path}")
        identity = file_version(path.stat())
        with self._single_flight(path):
            with self._lock:
                cached = self._files.get(path)
                if cached is not None and cached.identity == identity:
                    self._files.move_to_end(path)
                    return cached

            try:
                # The samples and the content id are of one version of the file, and that version is the identity
                # the read is cached under (taken again: the file may have changed since the cache was looked at).
                read_frame, content_id, identity = read_with_content_id(path, read_source_for_answers)
            except InputError:
                # load_wdf's own words (what the file holds, the install line) and a CSV's row to change: said once.
                raise
            except sf.LibsndfileError as error:
                raise UnreadableFileError(f"Unable to read audio: {error.error_string}") from error
            except (OSError, RuntimeError, ValueError) as error:
                raise UnreadableFileError(f"Unable to read {path.name}: {error}") from error
            opened = identity

            def changed() -> bool:
                try:
                    return file_version(path.stat()) != opened
                except OSError:
                    return True

            cached = CachedAnalysis(
                path=path,
                frame=read_frame.frame,
                identity=identity,
                frame_nbytes=read_frame.nbytes,
                source_peaks=read_frame.peaks,
                changed=changed if read_frame.in_file else None,
                input_id=json.dumps([str(path), *identity]),
                content_id=content_id,
                declared_seconds=header_seconds(path),
                region_subtype=region_subtype(path),
            )
            with self._lock:
                self._files[path] = cached
                self._evict(path)
            return cached

    def get_analysis(
        self,
        file_path: str | Path,
        calibration_profile: object = None,
        source_version: object = None,
    ) -> tuple[CachedAnalysis, wd.ChannelFrame, ResolvedCalibrationProfile]:
        cached = self.get_file(file_path)
        if source_version is not None and source_version != cached.version:
            # The track asking was drawn from another version of the file (rewritten since it was analysed).
            raise StaleSourceError(f"{cached.path.name} changed on disk since it was analysed; analyse it again")
        resolved = resolve_calibration_profile(
            calibration_profile,
            cached.frame,
            source_peaks=cached.source_peaks,
            source_content_id=cached.content_id,
        )
        return cached, resolved.apply(cached.frame), resolved

    def get_spectrogram(
        self,
        file_path: str | Path,
        n_fft: int,
        hop_length: int,
        window: str,
        calibration_profile: object = None,
        source_version: object = None,
    ) -> wd.SpectrogramFrame:
        # Of the version the caller read (source_version): a file written between its read and this one is refused,
        # never computed from the new content under the old version's name.
        cached, analysis_frame, resolved = self.get_analysis(file_path, calibration_profile, source_version)
        if analysis_frame.n_samples < n_fft // 2:
            # SciPy's padded STFT needs at least half a window of samples.
            raise AnalysisSettingsError("Audio is too short for this STFT window; choose a smaller window")
        key = (resolved.signature, n_fft, hop_length, window)
        # Two requests for one file's STFT run at once; the second waits for the first's STFT, not a copy. The turn of a
        # large one is taken first, here as by a caller that holds it for the levels: the other order would deadlock.
        size = (analysis_frame.n_samples, analysis_frame.n_channels, n_fft, hop_length)
        with self.large_stft(*size), self._single_flight((cached.path, key)):
            spectrogram = cached.spectrograms.get(key)
            if spectrogram is None:
                with self.room_for_stft(*size):
                    spectrogram = (
                        compute_spectrogram(analysis_frame, n_fft, hop_length, window)
                        .astype(SPECTROGRAM_CACHE_DTYPE)
                        .cache()
                    )
                with self._lock:
                    cached.spectrograms[key] = spectrogram
                    cached.spectrogram_nbytes[key] = int(np.prod(spectrogram.shape)) * SPECTROGRAM_CACHE_DTYPE.itemsize
                    self._evict(cached.path)
            return spectrogram

    def get_cached_spectrogram(
        self,
        file_path: str | Path,
        n_fft: int,
        hop_length: int,
        window: str,
        calibration_profile: object = None,
        source_version: object = None,
    ) -> wd.SpectrogramFrame | None:
        cached, _analysis_frame, resolved = self.get_analysis(file_path, calibration_profile, source_version)
        return self.kept_spectrogram(cached, (resolved.signature, n_fft, hop_length, window))

    def kept_spectrogram(self, cached: CachedAnalysis, key: StftKey) -> wd.SpectrogramFrame | None:
        """The STFT already kept for ``cached`` under ``key`` (calibration signature, n_fft, hop, window), or None.
        Never computes one: a caller that only wants to reuse a kept STFT asks here."""
        with self._lock:
            return cached.spectrograms.get(key)

    def is_cached(self, file_path: str | Path) -> bool:
        with self._lock:
            return Path(file_path).expanduser().resolve() in self._files

    def discard(self, file_path: str | Path) -> None:
        with self._lock:
            self._files.pop(Path(file_path).expanduser().resolve(), None)

    def discard_spectrograms(self, file_path: str | Path) -> None:
        with self._lock:
            cached = self._files.get(Path(file_path).expanduser().resolve())
            if cached is not None:
                cached.spectrograms.clear()
                cached.spectrogram_nbytes.clear()

    def get_spectrum_slice(
        self,
        cached: CachedAnalysis,
        key: SpectrumSliceKey,
    ) -> tuple[np.ndarray, float] | None:
        with self._lock:
            value = cached.spectrum_slices.get(key)
            if value is not None:
                cached.spectrum_slices.move_to_end(key)
            return value

    def put_spectrum_slice(
        self,
        cached: CachedAnalysis,
        key: SpectrumSliceKey,
        rows: np.ndarray,
        max_frequency_hz: float,
    ) -> None:
        with self._lock:
            cached.spectrum_slices[key] = (rows, max_frequency_hz)
            cached.spectrum_slices.move_to_end(key)
            while len(cached.spectrum_slices) > self.spectrum_slice_cache_entries:
                cached.spectrum_slices.popitem(last=False)
            self._evict(cached.path)

    def get_pair_spectrum(self, cached: CachedAnalysis, key: PairSpectrumKey) -> object | None:
        with self._lock:
            value = cached.pair_spectra.get(key)
            if value is not None:
                cached.pair_spectra.move_to_end(key)
            return value

    def put_pair_spectrum(self, cached: CachedAnalysis, key: PairSpectrumKey, value: object) -> None:
        with self._lock:
            cached.pair_spectra[key] = value
            cached.pair_spectra.move_to_end(key)
            while len(cached.pair_spectra) > self.spectrum_slice_cache_entries:
                cached.pair_spectra.popitem(last=False)
            self._evict(cached.path)

    def clear(self) -> None:
        with self._lock:
            self._files.clear()

    def stft_fits(self, length: int, channels: int, n_fft: int, hop_length: int, *, small_too: bool = False) -> bool:
        """Whether an STFT of ``length`` samples can be computed and its levels kept, told before anything is computed
        (issue #1220): the system ends a process that takes more memory than there is. (The browser's Worker has a
        budget of its own.) A small one is not held to it, but with ``small_too``: one that is recommended is."""
        needed = (length // hop_length + 2) * (n_fft // 2 + 1) * channels * STFT_BYTES_PER_CELL
        return (needed <= SMALL_STFT_BYTES and not small_too) or self._has_memory(needed)

    @staticmethod
    def _has_memory(needed: int) -> bool:
        """Whether an STFT taking ``needed`` bytes fits in the free memory, and its levels in what keeps them."""
        return free_memory.has_room(needed) and STORE.has_room(needed // STFT_BYTES_PER_CELL * LEVEL_BYTES)

    @contextmanager
    def large_stft(self, length: int, channels: int, n_fft: int, hop_length: int) -> Iterator[None]:
        """Around computing an STFT and what is made of all of it (its levels take as much memory again): large ones
        are computed one after another, those of the tiles' worker processes too, since each is held to the memory
        free now (``stft_fits``)."""
        cells = (length // hop_length + 2) * (n_fft // 2 + 1) * channels
        with LARGE_COMPUTATION.taken() if cells * STFT_BYTES_PER_CELL > SMALL_STFT_BYTES else nullcontext():
            yield

    @contextmanager
    def room_for_stft(self, length: int, channels: int, n_fft: int, hop_length: int) -> Iterator[None]:
        """Around computing an STFT: raises MemoryBudgetError, with the overlap that would do, where it does not fit
        (``stft_fits``); a large one in its turn (``large_stft``)."""
        with self.large_stft(length, channels, n_fft, hop_length):
            if not self.stft_fits(length, channels, n_fft, hop_length):
                fitting = next(
                    (
                        percent
                        for percent in range(99, LEAST_OVERLAP - 1, -1)
                        if (hop := max(1, round(n_fft * (1 - percent / 100)))) > hop_length
                        and self.stft_fits(length, channels, n_fft, hop, small_too=True)
                    ),
                    None,
                )
                advice = (
                    "use the default analysis settings"
                    if fitting is None
                    else f"an overlap of {fitting} % or less fits"
                )
                raise MemoryBudgetError(f"The STFT is over the memory budget; {advice}", fitting)
            yield

    @property
    def cache_bytes(self) -> int:
        with self._lock:
            return sum(entry.nbytes for entry in self._files.values())

    def _evict(self, protected_path: Path) -> None:
        # Other files go first, then the file in use's spectrograms. Its frame stays even past the limit:
        # dropping it would decode the whole file again on every zoom and cursor request.
        while self.cache_bytes > self.cache_limit_bytes:
            other = next((path for path in self._files if path != protected_path), None)
            if other is not None:
                self._files.pop(other)
                continue
            protected = self._files.get(protected_path)
            if protected is None or not protected.spectrograms:
                break
            key = next(iter(protected.spectrograms))
            del protected.spectrograms[key]
            del protected.spectrogram_nbytes[key]
