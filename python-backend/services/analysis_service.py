from __future__ import annotations

import base64
import io
import math
from collections import OrderedDict
from collections.abc import Mapping, Sequence
from contextlib import nullcontext
from pathlib import Path
from typing import TYPE_CHECKING, NamedTuple, TypedDict, cast

import numpy as np
import soundfile as sf
import wandas as wd

from frames.level_spread import LevelSpread, level_spread
from services.analysis_engine import AnalysisEngine, CachedAnalysis, column_span, sample_parts
from services.analyzer import (
    SPECTROGRAM_TIME_BIN_LIMIT,
    AnalysisResult,
    StftOptions,
    absolute_peak,
    analyze_from_frame,
    channels_first,
    normalize_stft_options,
    resolve_stft_params,
    sample_range,
    stft_signature,
    zoom_window_spectrogram,
)
from services.backend_errors import (
    AnalysisSettingsError,
    ChangedWhileReadError,
    InputError,
    MemoryBudgetError,
    StaleSourceError,
)
from services.file_samples import FileSamples, OutlineMaker, RecordingFile
from services.timeline import at_base_sample, common_span, sample_time
from services.wav_pieces import region_pieces

if TYPE_CHECKING:
    from frames.level_identity import LevelIdentity
    from services.tile_answers import TileAnswersResult
    from services.tile_store import TileStore
    from services.tracks_answers import (
        CursorAnswersResult,
        PairAnswersResult,
        PairResponseAnswer,
        TrackAnswersResult,
        TrackChannelAnswer,
        XScale,
    )


# Bounds the Web Worker's memory; longer averaging ranges use their first ten minutes.
MAX_PAIR_SECONDS = 600.0


class _PairSource(NamedTuple):
    file_path: str
    cached: CachedAnalysis
    frame: wd.ChannelFrame
    signature: str
    channel: int
    offset: float
    revision: int
    # The channel's own calibration (a pair is calibrated only when both of its channels are, R4).
    status: str = "uncalibrated"


class _PairSpectrum(NamedTuple):
    status: str
    start: float
    end: float
    averages: int
    resampled: bool
    rows: np.ndarray
    #: What the gain's dB are in (the pair's unit ratio, its reference and label), as a kept transfer function's
    #: (stage_combine._calibration).
    identity: LevelIdentity = ("", 1.0, "")


class _Slice(NamedTuple):
    """One file's answer at the cursor, as wandas gave it (AnalysisService.slice_rows)."""

    cached: CachedAnalysis
    frame: wd.ChannelFrame
    #: The calibration's signature.
    signature: str
    revision: int
    stft: str
    #: A row a channel: every bin's level in dB (float64), or every band's.
    rows: np.ndarray
    max_frequency_hz: float
    start_sample: int
    end_sample: int
    window_size: int
    window: str
    bands: OctaveBands | None


class _Pair(NamedTuple):
    """One response channel's answer against the reference (AnalysisService.pair_rows)."""

    source: _PairSource
    spectrum: _PairSpectrum
    #: Everything the answer is of (the key it is cached under, with both files as read).
    identity: tuple[object, ...]


class RegionPeakResult(TypedDict):
    #: The largest |sample| of the channels asked over their stretches, of every sample (0 with no sample at all).
    peak: float


class WavSound(TypedDict, total=False):
    """A WAV: at the path the host named for it, or in the answer when it named none."""

    wavPath: str
    wavBase64: str


class RegionPlace(TypedDict):
    sampleRate: int
    #: Where the samples written lie in the recording (s); the file's name says it.
    startSeconds: float
    durationSeconds: float


class WavLoopExportResult(WavSound, RegionPlace):
    """A region's WAV, and where it lies."""


class BandAudioResult(WavSound):
    #: The stretch is a WAV of 32-bit floats (the samples as the file holds them, through the band only).
    sampleRate: int
    #: Where the stretch starts in the file, and how long it is (seconds of the file's own time).
    startSeconds: float
    durationSeconds: float


#: Under this a band's low edge is no edge: the band keeps everything below its high edge (a low-pass filter).
BAND_LOWEST_HZ = 1.0
#: At or over this share of the Nyquist frequency a band's high edge is none: it keeps everything above its low edge.
BAND_TOP_OF_NYQUIST = 0.999


class RecipeBuildResult(TypedDict):
    name: str
    recipe: dict[str, object]


# IEC 61260-1 nominal mid-band frequencies, which wandas (MoSQITo) uses to label its bands.
_NOMINAL_BAND_CENTERS_HZ: dict[int, tuple[float, ...]] = {
    1: (31.5, 63.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0),
    3: (
        20.0, 25.0, 31.5, 40.0, 50.0, 63.0, 80.0, 100.0, 125.0, 160.0, 200.0,
        250.0, 315.0, 400.0, 500.0, 630.0, 800.0, 1000.0, 1250.0, 1600.0, 2000.0,
        2500.0, 3150.0, 4000.0, 5000.0, 6300.0, 8000.0, 10000.0, 12500.0, 16000.0, 20000.0,
    ),
}  # fmt: skip


# SciPy's zero-phase decimator inside MoSQITo rejects inputs of 27 samples or fewer, so shorter
# clips are zero padded (like fft() pads to n_fft); their band levels are mostly filter transient.
_MIN_BAND_SLICE_SAMPLES = 64

#: The peaks marked on a cursor spectrum's line: those standing this far over their surroundings, the highest few.
#: One window's spectrum is not averaged, so its noise floor scatters from bin to bin (wandas says so of
#: ``find_peaks``): a higher prominence than wandas' default, a small count, and only peaks well over the spectrum's
#: median level (its floor, where most bins are) keep the marks to the tones.
PEAK_MIN_PROMINENCE_DB = 15.0
PEAK_COUNT = 8
PEAK_OVER_MEDIAN_DB = 20.0


def _wav(data: np.ndarray, rate: int, subtype: str, path: str | None) -> WavSound:
    if path is not None:
        sf.write(path, data, rate, format="WAV", subtype=subtype)
        return {"wavPath": path}
    buffer = io.BytesIO()
    sf.write(buffer, data, rate, format="WAV", subtype=subtype)
    return {"wavBase64": base64.b64encode(buffer.getvalue()).decode("ascii")}


def spectral_peaks(levels_db: np.ndarray, freqs: np.ndarray) -> tuple[int, ...]:
    """The bins of one spectrum wandas finds as peaks (``wandas.processing.peaks``, what ``SpectralFrame.find_peaks``
    asks), lowest first: the cursor spectrum's marks, and what its harmonic lines start from.

    A bin at or under the silent floor (``analysis_spec.SILENT_DB``) is not drawn or read, so it is no peak, and
    in the median the peaks stand over it counts as the floor itself (wandas' ``min_level_db``): a spectrum mostly
    silent (a filter's stop band, a pure tone with no noise) marks its tones, not the numerical residue under the
    floor. wandas keeps the highest few (of two as high, the lower in frequency) and returns them lowest first."""
    from wandas.processing.peaks import find_spectral_peaks

    from frames.analysis_spec import SILENT_DB

    if levels_db.size < 3:
        return ()
    found = find_spectral_peaks(
        levels_db,
        freqs,
        min_prominence_db=PEAK_MIN_PROMINENCE_DB,
        max_peaks=PEAK_COUNT,
        min_level_db=SILENT_DB,
        min_over_floor_db=PEAK_OVER_MEDIAN_DB,
        floor="median",
    )
    return tuple(int(at) for at in np.searchsorted(freqs, found["frequency"]))


class OctaveBands(NamedTuple):
    bands_per_octave: int
    centers_hz: tuple[float, ...]
    # Edges of the whole nominal range, so every file shares one axis whatever its sample rate.
    min_frequency_hz: float
    max_frequency_hz: float
    # The band filters restart on every slice, so the slice must be long enough for the lowest
    # band's start-up transient to stay small next to its steady level.
    min_duration_s: float


def octave_bands(bands_per_octave: int, sampling_rate: float) -> OctaveBands:
    """The nominal bands whose MoSQITo filters can be designed at this sample rate."""
    nominal = _NOMINAL_BAND_CENTERS_HZ.get(bands_per_octave)
    if nominal is None:
        raise InputError("bandsPerOctave must be 1 or 3")
    ratio = 10 ** (3 / (10 * bands_per_octave))
    half_band = math.sqrt(ratio)

    def exact(center: float) -> float:
        return 1000.0 * ratio ** round(math.log(center / 1000.0, ratio))

    nyquist = sampling_rate / 2
    # MoSQITo rejects centres above 0.88 * Nyquist, and scipy's band-pass design needs the upper edge below Nyquist.
    usable = tuple(c for c in nominal if exact(c) * half_band < nyquist and exact(c) <= 0.88 * nyquist)
    if not usable:
        raise InputError(f"No {bands_per_octave}-band octave filter fits below {nyquist:g} Hz")
    lowest_bandwidth_hz = exact(usable[0]) * (half_band - 1 / half_band)
    return OctaveBands(
        bands_per_octave,
        usable,
        exact(nominal[0]) / half_band,
        exact(nominal[-1]) * half_band,
        # Ten reciprocal bandwidths keep a steady tone in the lowest band within about 0.5 dB.
        10.0 / lowest_bandwidth_hz,
    )


def _band_rows(frame: wd.ChannelFrame, start_sample: int, end_sample: int, bands: OctaveBands) -> np.ndarray:
    """Every channel's 1/N-octave band levels (dB) of samples ``start_sample``..``end_sample``: a row a channel."""
    segment = frame[:, start_sample:end_sample]
    if end_sample - start_sample < _MIN_BAND_SLICE_SAMPLES:
        segment = segment.fix_length(length=_MIN_BAND_SLICE_SAMPLES)
    # wandas annotates the transform mixin's self as TransformFrameProtocol, which ChannelFrame fails.
    octave = segment.noct_spectrum(  # pyright: ignore[reportAttributeAccessIssue]
        fmin=bands.centers_hz[0], fmax=bands.centers_hz[-1], n=bands.bands_per_octave
    )
    return np.asarray(octave.dB, dtype=np.float64).reshape(frame.n_channels, -1)


#: The most band windows the whole recording's band level extent is of (``band_window_starts``): each is a wandas
#: ``noct_spectrum`` of one band slice's length, so this bounds the wait on a long recording (#1062).
BAND_EXTENT_MAX_WINDOWS = 48

#: The most whole-recording extents a service remembers a wider key of (``AnalysisService._widened_extent``).
_WIDENED_EXTENTS_KEPT = 4096


def band_window_starts(n_samples: int, window_size: int) -> list[int]:
    """Where the band windows the whole recording's band level extent is of start: side by side from the file start,
    the last one ending at the file end, so every sample is in one; on a long recording at most
    ``BAND_EXTENT_MAX_WINDOWS``, spread evenly from the first to the last."""
    last = max(0, n_samples - window_size)
    starts = sorted({*range(0, last, window_size), last}) if window_size > 0 else [0]
    if len(starts) <= BAND_EXTENT_MAX_WINDOWS:
        return starts
    return sorted({round(float(at)) for at in np.linspace(0, last, BAND_EXTENT_MAX_WINDOWS)})


def _recording_file(cached: CachedAnalysis, frame: wd.ChannelFrame, dtype: np.dtype) -> RecordingFile:
    """The samples of ``frame`` (a recording left in its file, calibrated) as a waveform reads them, a stretch at a
    time; refused once the file is another."""
    changed, name, channels = cached.changed or (lambda: False), cached.path.name, int(frame.n_channels)

    def read(first: int, after: int) -> np.ndarray:
        samples = channels_first(frame[:, first:after].data, channels, after - first)
        if changed():
            raise ChangedWhileReadError(f"{name} changed on disk since it was analysed; analyse it again")
        return samples

    return RecordingFile(read, int(frame.n_samples), changed, channels * dtype.itemsize)


def _analysis_revision(value: object) -> int:
    if isinstance(value, bool) or not (isinstance(value, int) or (isinstance(value, float) and value.is_integer())):
        raise InputError("analysisRevision must be an integer")
    return int(value)


def _snapped_window_center(cursor_sample: float, hop_size: int) -> int:
    """Centre of the cursor spectrum's window: the nearest STFT frame centre (a multiple of the hop), so the
    band and the spectrum match one spectrogram frame for the current n_fft and hop. Frames whose window
    passes a file end are kept so every sample stays reachable; the caller then pushes the window inside."""
    return round(cursor_sample / hop_size) * hop_size


def _kept_column(kept: wd.SpectrogramFrame | None, start_sample: int, end_sample: int, n_samples: int) -> int | None:
    """The frame of ``kept`` whose window is exactly samples ``start_sample``..``end_sample`` of the file, or None.

    The window is one of the STFT's frames when a frame is centred on it and it lies wholly inside the file (a frame
    that passes a file end is zero-padded by the STFT; the cursor's window is pushed inside instead)."""
    if kept is None or end_sample - start_sample != kept.n_fft or start_sample < 0 or end_sample > n_samples:
        return None
    origin = kept.frame_time_origin
    if origin is None:
        return None
    # Samples from the first frame's centre (wandas' frame_time_origin, before the file start) to the window's centre.
    offset = start_sample + kept.n_fft // 2 - origin * kept.sampling_rate
    index = round(offset / kept.hop_length)
    if not math.isclose(index * kept.hop_length, offset, abs_tol=1e-6) or not 0 <= index < kept.n_frames:
        return None
    return index


class AnalysisService:
    def __init__(self, engine: AnalysisEngine) -> None:
        self.engine = engine
        #: A whole-recording extent's key (``_whole_extent_keys``) → the key of the wider one the lines seen made it.
        self._extents_widened: OrderedDict[str, str] = OrderedDict()

    def analyze(
        self,
        file_path: str | Path,
        *,
        stft_options: Mapping[str, object] | None = None,
        calibration_profile: object = None,
        analysis_revision: object = 0,
    ) -> AnalysisResult:
        cached, analysis_frame, resolved = self.engine.get_analysis(file_path, calibration_profile)
        result = analyze_from_frame(
            analysis_frame,
            file_path,
            raw_frame=cached.frame,
            calibration_profile=resolved,
            raw_peaks=cached.source_peaks,
        )
        # (Longer by a sample at least: a file cut inside its last sample lacks nothing that could be read.)
        declared = cached.declared_seconds
        if declared is not None and declared - result["durationSeconds"] > 1 / result["sampleRateHz"]:
            result["declaredSeconds"] = declared
        result["analysisRevision"] = _analysis_revision(analysis_revision)
        result["sourceVersion"] = cached.version
        result["sourceContentId"] = cached.content_id
        result["stftSignature"] = stft_signature(analysis_frame.n_samples, stft_options)
        return result

    def slice_rows(
        self,
        file_path: str | Path,
        *,
        cursor_norm: float,
        stft_options: Mapping[str, object] | None = None,
        calibration_profile: object = None,
        analysis_revision: object = 0,
        source_version: object = None,
        bands_per_octave: int | None = None,
    ) -> _Slice:
        """Every channel's spectrum (or 1/N-octave band levels) of the window at the cursor: the one place the
        window is placed and wandas is asked (cursor_answers keeps the lines)."""
        cached, analysis_frame, resolved = self.engine.get_analysis(file_path, calibration_profile, source_version)
        window_size, hop_size, window_name = resolve_stft_params(analysis_frame.n_samples, stft_options)
        stft = f"{window_size}/{hop_size}/{window_name}"
        clipped_norm = max(0.0, min(1.0, cursor_norm))
        revision = _analysis_revision(analysis_revision)
        bands = octave_bands(bands_per_octave, analysis_frame.sampling_rate) if bands_per_octave is not None else None
        if bands is not None:
            window_size = max(window_size, math.ceil(bands.min_duration_s * analysis_frame.sampling_rate))

        center_sample = _snapped_window_center(clipped_norm * analysis_frame.n_samples, hop_size)
        start_sample = max(0, center_sample - window_size // 2)
        end_sample = min(analysis_frame.n_samples, start_sample + window_size)
        start_sample = max(0, end_sample - window_size)
        slice_key = (resolved.signature, window_size, window_name, revision, start_sample, bands_per_octave)
        cached_slice = self.engine.get_spectrum_slice(cached, slice_key)
        if cached_slice is not None:
            rows, max_frequency_hz = cached_slice
        elif bands is not None:
            rows = _band_rows(analysis_frame, start_sample, end_sample, bands)
            max_frequency_hz = bands.max_frequency_hz
            self.engine.put_spectrum_slice(cached, slice_key, rows, max_frequency_hz)
        else:
            # (Not of an overview with gaps: its columns are the largest values of a stretch, no window's spectrum.)
            gaps = hop_size > window_size
            kept = (
                None
                if gaps
                else self.engine.kept_spectrogram(cached, (resolved.signature, window_size, hop_size, window_name))
            )
            column = _kept_column(kept, start_sample, end_sample, analysis_frame.n_samples)
            if kept is not None and column is not None:
                # The window is one frame of the STFT the file already keeps (its spectrogram row): wandas reads that
                # column alone (wandas 0.14 copies only the part of a cached array that is read), not a new FFT.
                spectrum = kept[:, :, column : column + 1]
            else:
                # Of float64 samples, as the STFT is (compute_spectrogram), so both ways give the same numbers.
                spectrum = (
                    analysis_frame[:, start_sample:end_sample]
                    .astype(np.float64)
                    .fft(n_fft=window_size, window=window_name)  # pyright: ignore[reportAttributeAccessIssue]
                )
            max_frequency_hz = float(spectrum.freqs[-1])
            # float64, as wandas gives it: its level range, the overlay's order and the readout take it as it is.
            rows = np.asarray(spectrum.dB, dtype=np.float64).reshape(analysis_frame.n_channels, -1)
            self.engine.put_spectrum_slice(cached, slice_key, rows, max_frequency_hz)
        return _Slice(
            cached,
            analysis_frame,
            resolved.signature,
            revision,
            stft,
            rows,
            max_frequency_hz,
            start_sample,
            end_sample,
            window_size,
            window_name,
            bands,
        )

    def cursor_answers(
        self,
        file_path: str | Path,
        *,
        cursor_norm: float,
        scale: XScale = "log",
        stft_options: Mapping[str, object] | None = None,
        calibration_profile: object = None,
        analysis_revision: object = 0,
        source_version: object = None,
        bands_per_octave: int | None = None,
    ) -> CursorAnswersResult:
        """Keeps every channel's line at the cursor for the figure service and answers their keys
        (tracks_answers.py). ``scale``: how the frequency axis is drawn."""
        from frames.stage_view import floored_db
        from services.stage_combine import _channel_identity
        from services.tracks_answers import SliceRows, keep_cursor_lines

        found = self.slice_rows(
            file_path,
            cursor_norm=cursor_norm,
            stft_options=stft_options,
            calibration_profile=calibration_profile,
            analysis_revision=analysis_revision,
            source_version=source_version,
            bands_per_octave=bands_per_octave,
        )
        frame, bands = found.frame, found.bands
        rate = float(frame.sampling_rate)
        # A spectrum's bins are at k × rate / n_fft (wandas' ``freqs``); a band is at its nominal centre.
        xs = (
            np.asarray(bands.centers_hz, dtype=np.float64)
            if bands is not None
            else np.fft.rfftfreq(found.window_size, 1.0 / rate)
        )
        channels = keep_cursor_lines(
            SliceRows(
                input_id=found.cached.input_id,
                signature=found.signature,
                rows=found.rows,
                xs=xs,
                # A spectrum's peaks, of the levels as they are kept; bands have none (a band is no bin).
                peaks=() if bands is not None else tuple(spectral_peaks(floored_db(row), xs) for row in found.rows),
                identities=tuple(_channel_identity(channel) for channel in frame.channels),
                sampling_rate=rate,
                start_sample=found.start_sample,
                window_size=found.window_size,
                window=found.window,
                bands=(
                    (bands.bands_per_octave, bands.min_frequency_hz, bands.max_frequency_hz)
                    if bands is not None
                    else None
                ),
            ),
            scale,
        )
        extent_keys = self._whole_extent_keys(found, xs, stft_options, calibration_profile)
        for channel, extent_key in zip(channels, extent_keys, strict=True):
            if extent_key is not None:
                channel["extent"] = extent_key
        result: CursorAnswersResult = {
            "filePath": str(file_path),
            "channels": channels,
            "windowStartNorm": found.start_sample / frame.n_samples,
            # fft() zero-pads short files to window_size before windowing, so the span may pass the file end.
            "windowEndNorm": (found.start_sample + found.window_size) / frame.n_samples,
            "window": found.window,
            "calibrationSignature": found.signature,
            "analysisRevision": found.revision,
            "sourceVersion": found.cached.version,
            "stftSignature": found.stft,
        }
        if bands is not None:
            # The band filters see the samples as they are: no window and no zero padding.
            result.update(
                bandsPerOctave=bands.bands_per_octave,
                windowEndNorm=found.end_sample / frame.n_samples,
                window="boxcar",
            )
        return result

    def _whole_extent_keys(
        self,
        found: _Slice,
        xs: np.ndarray,
        stft_options: Mapping[str, object] | None,
        calibration_profile: object,
    ) -> list[str | None]:
        """Each channel's key of the whole recording's level extent of what its cursor line is (None where the store
        refused it), kept once: what the cursor spectrum's level axis is of whatever the cursor, so it stays still as
        the cursor moves (#1060, #1062).

        A spectrum is a column of the whole-file STFT: the extent of that STFT (its row's ``imageExtent``, under the
        same key). Band levels are of the band filters: the band levels of windows of the line's length across the
        whole recording (``band_window_starts``), by the same wandas ``noct_spectrum`` the line is of. Where those
        windows are thinned (a long recording) or the whole STFT cannot be made (``MemoryBudgetError``: the browser's
        Worker; too short a recording), a line beyond the extent widens it, and it is kept wider under a key of its
        own (``_widened_extent``): the axis takes the line in once and never narrows as the cursor moves on."""
        from frames.analysis_spec import SPECTRUM_MIN_HZ
        from services.stage_combine import _channel_identity
        from services.tracks_answers import (
            answer_key,
            extent_has_log_part,
            keep_track_image_extent,
            level_extent,
            level_extent_on_log_axis,
            track_image_extent_key,
        )

        cached, frame, bands = found.cached, found.frame, found.bands
        count = int(frame.n_channels)
        identities = [_channel_identity(channel) for channel in frame.channels]
        if bands is not None:
            bases = [
                answer_key("cursor-band-extent", cached.input_id, found.signature, index, found.window_size, bands)
                for index in range(count)
            ]
            if not all(extent_has_log_part(key) for key in bases):
                n_samples = int(frame.n_samples)
                rows = np.stack(
                    [
                        _band_rows(frame, start, min(n_samples, start + found.window_size), bands)
                        for start in band_window_starts(n_samples, found.window_size)
                    ],
                    axis=-1,
                )
                for index, key in enumerate(bases):
                    extent = level_extent(rows[index])
                    # Every band is on the log axis (from 22 Hz up): the extent is all of it there.
                    keep_track_image_extent(key, extent, identities[index], extent)
        else:
            n_fft, hop, window = resolve_stft_params(int(frame.n_samples), stft_options)
            bases = [
                track_image_extent_key(cached.input_id, found.signature, index, ("whole", n_fft, hop, window))
                for index in range(count)
            ]
            if not all(extent_has_log_part(key) for key in bases):
                with self.engine.large_stft(int(frame.n_samples), count, n_fft, hop):
                    try:
                        stft = self.engine.get_spectrogram(
                            cached.path, n_fft, hop, window, calibration_profile, source_version=cached.version
                        )
                    except (AnalysisSettingsError, MemoryBudgetError):
                        # Too short a recording for its STFT, or too large an STFT for the browser's Worker: no whole
                        # extent; the lines seen widen one (below).
                        stft = None
                    if stft is not None:
                        levels = np.asarray(stft.dB)
                        levels = levels[np.newaxis] if levels.ndim == 2 else levels
                        freqs = np.asarray(stft.freqs, dtype=np.float64)
                        for index, key in enumerate(bases):
                            keep_track_image_extent(
                                key,
                                level_extent(levels[index]),
                                identities[index],
                                level_extent_on_log_axis(levels[index], freqs),
                                level_spread(levels[index], identities[index][1]),
                            )
                        del levels
        keys: list[str | None] = []
        for index, base in enumerate(bases):
            row = found.rows[index]
            line = level_extent(row)
            # A band is on the log axis whatever its centre; a bin is from 20 Hz up.
            line_log = line if bands is not None else level_extent(row[xs >= SPECTRUM_MIN_HZ])
            keys.append(self._widened_extent(base, line, line_log, identities[index]))
        return keys

    def _widened_extent(
        self,
        base: str,
        line: tuple[float, float] | None,
        line_log: tuple[float, float] | None,
        identity: LevelIdentity,
    ) -> str | None:
        """The key of the extent kept under ``base`` (or the wider one it was widened to), widened by a line's own
        extent (``line``, and ``line_log`` of its points on a log frequency axis) where the line is beyond it. A
        wider extent is kept under a key of its own made of its values, since an answer under a key never changes."""
        from services.answer_store import EXTENTS
        from services.tracks_answers import ImageData, answer_key, extent_has_log_part, keep_track_image_extent

        def union(one: tuple[float, float] | None, other: tuple[float, float] | None) -> tuple[float, float] | None:
            if one is None or other is None:
                return one or other
            return min(one[0], other[0]), max(one[1], other[1])

        widened = self._extents_widened.get(base)
        current = widened if widened is not None and extent_has_log_part(widened) else base
        held = EXTENTS.get(current) if extent_has_log_part(current) else None
        extent = held.extent if isinstance(held, ImageData) else None
        log_extent = held.log_extent if isinstance(held, ImageData) else None
        wider, wider_log = union(extent, line), union(log_extent, line_log)
        if held is not None and (wider, wider_log) == (extent, log_extent):
            return current
        key = answer_key("cursor-extent-widened", base, wider, wider_log)
        if not keep_track_image_extent(key, wider, identity, wider_log):
            return current if held is not None else None
        self._extents_widened[base] = key
        self._extents_widened.move_to_end(base)
        while len(self._extents_widened) > _WIDENED_EXTENTS_KEPT:
            self._extents_widened.popitem(last=False)
        return key

    def pair_rows(
        self,
        reference: Mapping[str, object],
        responses: list[Mapping[str, object]],
        *,
        start_seconds: float | None = None,
        end_seconds: float | None = None,
        stft_options: Mapping[str, object] | None = None,
    ) -> tuple[_PairSource, tuple[int, int, str], list[_Pair]]:
        """From the reference channel to each response channel, the gain, phase and coherence of every bin: the one
        place wandas is asked (pair_answers keeps the lines). Answers
        the reference, the STFT (n_fft, hop, window) and a pair a response."""
        x = self._pair_source(reference)
        sources = [self._pair_source(response) for response in responses]
        n_fft, hop_length, window = pair_stft_params(x.frame.n_samples, stft_options)
        # Every bin, at its own frequency: a narrow resonance, notch or coherence dip stays; the plot joins every
        # bin it is given, so a zoom shows every bin in its range (R1-R3).
        bins = np.arange(n_fft // 2 + 1)
        pairs: list[_Pair] = []
        for y in sources:
            key = (
                "pair",
                x.signature,
                x.channel,
                x.offset,
                y.cached.path,
                y.cached.identity,
                y.signature,
                y.channel,
                y.offset,
                start_seconds,
                end_seconds,
                n_fft,
                hop_length,
                window,
            )
            pair = self.engine.get_pair_spectrum(x.cached, key)
            if not isinstance(pair, _PairSpectrum):
                pair = _compute_pair(x, y, start_seconds, end_seconds, n_fft, hop_length, window, bins)
                self.engine.put_pair_spectrum(x.cached, key, pair)
            pairs.append(_Pair(y, pair, (x.cached.input_id, x.revision, y.cached.input_id, y.revision, *key)))
        return x, (n_fft, hop_length, window), pairs

    def pair_answers(
        self,
        reference: Mapping[str, object],
        responses: list[Mapping[str, object]],
        *,
        scale: XScale = "log",
        start_seconds: float | None = None,
        end_seconds: float | None = None,
        stft_options: Mapping[str, object] | None = None,
    ) -> PairAnswersResult:
        """Keeps each pair's gain, phase (degrees) and coherence lines for the figure service and answers their
        keys (tracks_answers.py). ``scale``: how the frequency axis is drawn."""
        from services.tracks_answers import keep_pair_lines

        x, (n_fft, hop_length, window), pairs = self.pair_rows(
            reference, responses, start_seconds=start_seconds, end_seconds=end_seconds, stft_options=stft_options
        )
        replies: list[PairResponseAnswer] = []
        for y, pair, identity in pairs:
            keys = (
                keep_pair_lines({"of": identity}, pair.rows, pair.identity, float(x.frame.sampling_rate), n_fft, scale)
                if pair.status == "ok"
                else None
            )
            reply: PairResponseAnswer = {
                "filePath": y.file_path,
                "channelIndex": y.channel,
                "status": pair.status,
                "startSeconds": pair.start,
                "endSeconds": pair.end,
                "averages": pair.averages,
                "resampled": pair.resampled,
                "calibrationStatus": _pair_status(x, y),
                "calibrationSignature": y.signature,
                "analysisRevision": y.revision,
                "sourceVersion": y.cached.version,
            }
            if keys is not None:
                reply["keys"] = keys
            replies.append(reply)
        return {
            "filePath": x.file_path,
            "channelIndex": x.channel,
            "nFft": n_fft,
            "frequencyStepHz": float(x.frame.sampling_rate) / n_fft,
            "hopLength": hop_length,
            "window": window,
            "calibrationSignature": x.signature,
            "analysisRevision": x.revision,
            "sourceVersion": x.cached.version,
            "stftSignature": stft_signature(x.frame.n_samples, stft_options),
            "responses": replies,
        }

    def _pair_source(self, source: Mapping[str, object]) -> _PairSource:
        file_path = str(source["filePath"])
        cached, frame, resolved = self.engine.get_analysis(
            file_path, source.get("calibrationProfile"), source.get("sourceVersion")
        )
        channel = int(source["channelIndex"])  # type: ignore[call-overload]
        if not 0 <= channel < frame.n_channels:
            raise InputError(f"channelIndex {channel} is out of range for {cached.path.name}")
        return _PairSource(
            file_path,
            cached,
            frame,
            resolved.signature,
            channel,
            float(source["offsetSeconds"]),  # type: ignore[arg-type]
            _analysis_revision(source.get("analysisRevision", 0)),
            resolved.channels[channel].status if channel < len(resolved.channels) else "uncalibrated",
        )

    def track_answers(
        self,
        file_path: str | Path,
        *,
        scale: XScale = "linear",
        stft_options: Mapping[str, object] | None = None,
        calibration_profile: object = None,
        analysis_revision: object = 0,
        source_version: object = None,
        time_window: tuple[float, float] | None = None,
        spectrogram: bool = True,
        extents: bool = False,
    ) -> TrackAnswersResult:
        """Keeps every channel's samples and STFT levels for the figure service and answers their keys
        (tracks_answers.py): what a Tracks row's waveform lane and spectrogram lane are drawn and read from.

        ``scale``: how the spectrogram's frequency axis is drawn. ``time_window`` (fractions of the file): with the
        automatic STFT settings the levels are of the window's own STFT (``zoom_window_spectrogram``, R3: as finely
        hopped as its length allows), of the frames whose centres lie in it and one beside each end; with settings
        given they are the whole file's STFT whatever the window. ``spectrogram`` false keeps the samples alone.
        An answer the store holds already is not made again (its key says everything it is of).

        Each channel's extents are kept beside them and named too (``signalExtent``, ``imageExtent``: the least and
        the most of its samples, and of its whole-file STFT's levels), for the rows whose scales are linked.
        ``extents`` true keeps and names those alone, of the whole file: what a recording that is not on screen
        takes part in the linked scale with, without its samples and levels being kept.
        """
        from services.analyzer import spectrogram_frame_centers, spectrogram_window_frames
        from services.answer_store import STORE
        from services.stage_combine import _channel_identity
        from services.tracks_answers import (
            ImageData,
            extent_kept,
            keep_track_image,
            keep_track_image_extent,
            keep_track_signal,
            keep_track_signal_extent,
            kept,
            level_extent,
            level_extent_on_log_axis,
            signal_kept,
            track_image_extent_key,
            track_image_key,
            track_signal_extent_key,
            track_signal_key,
        )

        cached, frame, resolved = self.engine.get_analysis(file_path, calibration_profile, source_version)
        count, rate = int(frame.n_samples), float(frame.sampling_rate)
        channel_count = int(frame.n_channels)
        duration = count / rate
        n_fft, hop, window = resolve_stft_params(count, stft_options)
        # The STFT of the analysis the row shows (the summary's ``stftSignature``): what the screen holds this answer
        # to. A window's own STFT (R3) is hopped more finely; that hop is said in ``hopSize`` and in the image's key,
        # not here, or the screen would take the window's levels for an answer of other settings and drop them.
        analysis_stft = f"{n_fft}/{hop}/{window}"
        windowed = time_window is not None and normalize_stft_options(stft_options) is None
        identities = [_channel_identity(channel) for channel in frame.channels]
        units = [str(getattr(channel, "unit", "") or "") for channel in frame.channels]

        if extents:
            time_window, windowed = None, False
        signal_keys = [track_signal_key(cached.input_id, resolved.signature, index) for index in range(channel_count)]
        signal_extent_keys = [
            track_signal_extent_key(cached.input_id, resolved.signature, index) for index in range(channel_count)
        ]
        extents_lacking = not all(extent_kept(key) for key in signal_extent_keys)
        lacking = [] if extents else [index for index, key in enumerate(signal_keys) if not signal_kept(key)]
        if extents_lacking or lacking:
            # An array for each channel, so the store can let one go without the others.
            signals: dict[int, np.ndarray] = {}
            # (A long recording's samples stay in its file: an outline of each channel's is kept.)
            outlines: dict[int, OutlineMaker] = {}
            bounds: list[list[float]] = [[] for _ in range(channel_count)]
            for part_first, part in sample_parts(frame):
                for index, samples in enumerate(part):
                    if samples.size:
                        bounds[index] += [float(np.fmin.reduce(samples)), float(np.fmax.reduce(samples))]
                    if index in lacking and cached.changed is not None:
                        if index not in outlines:
                            outlines[index] = OutlineMaker(count, part.dtype)
                        outlines[index].add(samples)
                    elif index in lacking:
                        if index not in signals:
                            signals[index] = np.empty(count, dtype=part.dtype)
                        signals[index][part_first : part_first + samples.size] = samples
            for index in range(channel_count):
                extent = np.array(bounds[index])
                keep_track_signal_extent(signal_extent_keys[index], extent, identities[index], units[index])
            values: dict[int, np.ndarray | FileSamples] = {**signals}
            if outlines:
                made = {index: maker.done() for index, maker in outlines.items()}
                recording = _recording_file(cached, frame, next(iter(made.values())).dtype["lowest"])
                values = {index: FileSamples(recording, index, outline) for index, outline in made.items()}
            for index, signal in values.items():
                keep_track_signal(signal_keys[index], rate, signal, identities[index], units[index])
            del signals, values

        image_keys: list[str] = []
        image_extent_keys: list[str] = []
        # The window's samples (the whole file's without one): what its own STFT is made of.
        first = max(0, int(math.floor(min(time_window) * count))) if time_window is not None else 0
        last = min(count, int(math.ceil(max(time_window) * count))) if time_window is not None else count
        # A recording shorter than half the STFT's window has no STFT (the settings were set by hand for longer
        # ones): its samples are kept and drawn all the same, and the reply says why it names no levels.
        no_levels: str | None = None
        fitting_overlap: int | None = None
        if spectrogram:
            try:
                if windowed and time_window is not None:
                    of: object = ("window", n_fft, window, first, last)
                else:
                    of = ("whole", n_fft, hop, window)
                image_keys = [
                    track_image_key(cached.input_id, resolved.signature, index, of, scale)
                    for index in range(channel_count)
                ]
                whole_of = ("whole", n_fft, resolve_stft_params(count, stft_options)[1], window)
                image_extent_keys = [
                    track_image_extent_key(cached.input_id, resolved.signature, index, whole_of)
                    for index in range(channel_count)
                ]
                if extents:
                    if not all(extent_kept(key) for key in image_extent_keys):
                        held = [STORE.get(key) for key in image_keys]
                        # The extent of the bins from 20 Hz up too: the cursor spectrum's axis on a log
                        # frequency axis counts only those. A window's levels are no whole file's.
                        found_log_extents: list[tuple[float, float] | None]
                        if not windowed and all(isinstance(image, ImageData) for image in held):
                            images = [image for image in held if isinstance(image, ImageData)]
                            found_extents = [image.extent for image in images]
                            found_log_extents = [level_extent_on_log_axis(image.values, image.ys) for image in images]
                            found_spreads = [image.spread for image in images]
                        else:
                            with self.engine.large_stft(count, channel_count, n_fft, hop):
                                spectrogram_whole = self.engine.get_spectrogram(
                                    cached.path, n_fft, hop, window, calibration_profile, source_version=cached.version
                                )
                                whole = np.asarray(spectrogram_whole.dB)
                                whole = whole[np.newaxis] if whole.ndim == 2 else whole
                                whole_freqs = np.asarray(spectrogram_whole.freqs, dtype=np.float64)
                                found_extents = [level_extent(whole[index]) for index in range(channel_count)]
                                found_log_extents = [
                                    level_extent_on_log_axis(whole[i], whole_freqs) for i in range(channel_count)
                                ]
                                found_spreads = [level_spread(whole[i], identities[i][1]) for i in range(channel_count)]
                                del whole
                        for index, key in enumerate(image_extent_keys):
                            keep_track_image_extent(
                                key,
                                found_extents[index],
                                identities[index],
                                found_log_extents[index],
                                found_spreads[index],
                            )
                elif not all(kept(key) for key in image_keys):
                    with nullcontext() if windowed else self.engine.large_stft(count, channel_count, n_fft, hop):
                        if windowed and time_window is not None:
                            stft, centres, hop = zoom_window_spectrogram(frame, n_fft, window, time_window)
                            frames = spectrogram_window_frames(centres, duration, time_window)
                            stft, centres = stft[:, :, frames], centres[frames]
                        else:
                            stft = self.engine.get_spectrogram(
                                cached.path, n_fft, hop, window, calibration_profile, source_version=cached.version
                            )
                            found = spectrogram_frame_centers(stft)
                            centres = found if found is not None else np.arange(stft.n_frames) * stft.hop_length / rate
                        levels = np.asarray(stft.dB)
                        levels = levels[np.newaxis] if levels.ndim == 2 else levels
                        freqs = np.asarray(stft.freqs, dtype=np.float64)
                        # The colours are the whole recording's: a window's own STFT is coloured by the whole
                        # file's levels.
                        level_extents: list[tuple[float, float] | None]
                        log_extents: list[tuple[float, float] | None]
                        spreads: list[LevelSpread | None]
                        if windowed and time_window is not None:
                            whole_hop = resolve_stft_params(count, stft_options)[1]
                            whole_keys = [
                                track_image_key(
                                    cached.input_id,
                                    resolved.signature,
                                    index,
                                    ("whole", n_fft, whole_hop, window),
                                    scale,
                                )
                                for index in range(channel_count)
                            ]
                            held = [STORE.get(key) for key in whole_keys]
                            if all(isinstance(image, ImageData) for image in held):
                                images = [image for image in held if isinstance(image, ImageData)]
                                level_extents = [image.extent for image in images]
                                log_extents = [level_extent_on_log_axis(image.values, image.ys) for image in images]
                                spreads = [image.spread for image in images]
                            else:
                                with self.engine.large_stft(count, channel_count, n_fft, whole_hop):
                                    spectrogram_whole = self.engine.get_spectrogram(
                                        cached.path,
                                        n_fft,
                                        whole_hop,
                                        window,
                                        calibration_profile,
                                        source_version=cached.version,
                                    )
                                    whole = np.asarray(spectrogram_whole.dB)
                                    whole = whole[np.newaxis] if whole.ndim == 2 else whole
                                    whole_freqs = np.asarray(spectrogram_whole.freqs, dtype=np.float64)
                                    level_extents = [level_extent(whole[index]) for index in range(channel_count)]
                                    log_extents = [
                                        level_extent_on_log_axis(whole[i], whole_freqs) for i in range(channel_count)
                                    ]
                                    spreads = [level_spread(whole[i], identities[i][1]) for i in range(channel_count)]
                                    del whole
                        else:
                            level_extents = [level_extent(levels[index]) for index in range(channel_count)]
                            log_extents = [
                                level_extent_on_log_axis(levels[index], freqs) for index in range(channel_count)
                            ]
                            spreads = [level_spread(levels[i], identities[i][1]) for i in range(channel_count)]
                        for index, key in enumerate(image_keys):
                            keep_track_image(
                                key,
                                centres,
                                freqs,
                                levels[index],
                                identities[index],
                                scale,
                                duration,
                                level_extents[index],
                                spread=spreads[index],
                                column_span=column_span(n_fft, hop, rate),
                            )
                            keep_track_image_extent(
                                image_extent_keys[index],
                                level_extents[index],
                                identities[index],
                                log_extents[index],
                                spreads[index],
                            )
                        # Let go in its turn: the next one is held to the memory free then.
                        del stft, levels
                else:
                    if windowed and time_window is not None:
                        hop = max(
                            1, int(np.ceil(max(1, last - first - n_fft) / max(1, SPECTROGRAM_TIME_BIN_LIMIT - 1)))
                        )
                    # The levels are kept already: their extents are named again where the small store let them go.
                    for index, key in enumerate(image_extent_keys):
                        if not extent_kept(key) and not windowed:
                            image = STORE.get(image_keys[index])
                            if isinstance(image, ImageData):
                                keep_track_image_extent(
                                    key,
                                    image.extent,
                                    identities[index],
                                    level_extent_on_log_axis(image.values, image.ys),
                                    image.spread,
                                )
            except AnalysisSettingsError:
                no_levels = "too-short"
                image_keys, image_extent_keys = [], []
            except MemoryBudgetError as error:
                # Said before computing: the samples are drawn, and the row names a setting that fits.
                # Without an overlap that fits it is the automatic settings, where those do (many channels may have no
                # memory for them either); without any the row says there is not enough memory.
                automatic_fft, automatic_hop, _ = resolve_stft_params(count, None)
                if normalize_stft_options(stft_options) is not None and (
                    error.fitting_overlap is not None
                    or self.engine.stft_fits(count, channel_count, automatic_fft, automatic_hop, small_too=True)
                ):
                    no_levels, fitting_overlap = "no-memory", error.fitting_overlap
                image_keys, image_extent_keys = [], []

        channels: list[TrackChannelAnswer] = []
        for index in range(channel_count):
            unit, ref, label = identities[index]
            channel: TrackChannelAnswer = {
                "channelIndex": index,
                "level": {"unit": unit, "ref": ref, "label": label},
                "unit": units[index],
            }
            if not extents and signal_kept(signal_keys[index]):
                channel["signal"] = signal_keys[index]
            if not extents and image_keys and kept(image_keys[index]):
                channel["image"] = image_keys[index]
            if extent_kept(signal_extent_keys[index]):
                channel["signalExtent"] = signal_extent_keys[index]
            if image_extent_keys and extent_kept(image_extent_keys[index]):
                channel["imageExtent"] = image_extent_keys[index]
            channels.append(channel)
        answers: TrackAnswersResult = {
            "filePath": str(file_path),
            "channels": channels,
            "sampleRateHz": rate,
            "durationSeconds": duration,
            "windowSize": n_fft,
            "hopSize": hop,
            "windowed": windowed,
            "calibrationSignature": resolved.signature,
            "analysisRevision": _analysis_revision(analysis_revision),
            "sourceVersion": cached.version,
            "stftSignature": analysis_stft,
        }
        if no_levels is not None:
            answers["noLevels"] = no_levels
        if fitting_overlap is not None:
            answers["fittingOverlapPercent"] = fitting_overlap
        return answers

    def calibration_survey(self, file_path: str) -> dict[str, object]:
        """What a calibration entered for many recordings at once is checked against (calibration_survey.py)."""
        from services.calibration_survey import survey_calibration_source

        return survey_calibration_source(file_path)

    def tile_answers(
        self,
        file_path: str | Path,
        *,
        channel: int = 0,
        scale: XScale = "linear",
        stft_options: Mapping[str, object] | None = None,
        calibration_profile: object = None,
        source_version: object = None,
        store_path: str | None = None,
    ) -> TileAnswersResult:
        """Keeps one channel's tile picture for the figure service and answers its key (tile_answers.py): what the
        entry's tile of a recording is drawn from, whether or not the recording is a track.

        The STFT is the one a Tracks row of the whole recording shows (``resolve_stft_params``: the settings given,
        or the automatic ones), of ``channel`` alone; it is thinned once to the tile's cells and not kept itself.
        A picture the store holds already is not made again.

        With ``store_path`` (the folder's file of pictures, tile_store.py) a picture kept there for this version of
        the recording and these settings is answered from it without the recording being read, and a picture made
        is kept there too."""
        from services.tile_store import TileStore, asked_of

        store = TileStore.open(store_path)
        try:
            asked = asked_of(stft_options, calibration_profile)
            if store is not None:
                kept = self._stored_tile(store, file_path, asked, channel, scale, source_version)
                if kept is not None:
                    return kept
            answers, cached = self._made_tile(
                file_path, channel, scale, stft_options, calibration_profile, source_version
            )
            if store is not None:
                self._keep_tile(store, answers, cached, asked, scale)
            return answers
        finally:
            if store is not None:
                store.close()

    def _stored_tile(
        self, store: TileStore, file_path: str | Path, asked: str, channel: int, scale: XScale, source_version: object
    ) -> TileAnswersResult | None:
        """A tile's answer from the folder's file of pictures, its picture kept again for the figure service; None
        when the file holds none for this version and these settings, or the figure service cannot keep it."""
        from services.answer_store import STORE
        from services.tile_store import source_of
        from services.tracks_answers import extent_kept, keep_track_image_extent

        try:
            path, source = source_of(file_path)
        except OSError:
            return None
        found = store.load(path, source, asked, channel, scale)
        if found is None:
            return None
        answer, picture = found
        if source_version is not None and answer.get("sourceVersion") != source_version:
            return None
        key, extent_key = answer.get("image"), answer.get("imageExtent")
        if isinstance(key, str):
            if picture is None:
                return None
            if STORE.has(key):
                # Read, so the store keeps it as one of the latest it was asked for.
                STORE.get(key)
            else:
                STORE.put(key, picture)
            if not STORE.has(key):
                # Over the store's budget: made afresh, as a picture the store refuses always is.
                return None
            if isinstance(extent_key, str) and not extent_kept(extent_key):
                keep_track_image_extent(extent_key, picture.extent, picture.identity, spread=picture.spread)
        answers = cast("TileAnswersResult", {**answer, "filePath": str(file_path)})
        if isinstance(extent_key, str) and not extent_kept(extent_key):
            del answers["imageExtent"]
        return answers

    def _keep_tile(
        self, store: TileStore, answers: TileAnswersResult, cached: CachedAnalysis, asked: str, scale: XScale
    ) -> None:
        """Keeps a tile made in the folder's file of pictures (from ``cached``, the read of the recording it was made
        from): with its picture and extent, or a recording too short for one. A tile the figure service could not
        keep whole is not kept on disk either: it is made again when asked."""
        from services.answer_store import STORE
        from services.tracks_answers import ImageData

        key = answers.get("image")
        picture = STORE.get(key) if isinstance(key, str) else None
        if key is not None and (not isinstance(picture, ImageData) or "imageExtent" not in answers):
            return
        if key is None and "noLevels" not in answers:
            return
        answer = {name: value for name, value in answers.items() if name != "filePath"}
        store.keep(str(cached.path), cached.input_id, asked, answers["channelIndex"], scale, answer, picture)

    def _made_tile(
        self,
        file_path: str | Path,
        channel: int,
        scale: XScale,
        stft_options: Mapping[str, object] | None,
        calibration_profile: object,
        source_version: object,
    ) -> tuple[TileAnswersResult, CachedAnalysis]:
        """The tile made from the recording, and the read of the recording it was made from."""
        from services.analysis_engine import compute_spectrogram
        from services.analyzer import spectrogram_frame_centers
        from services.answer_store import STORE
        from services.stage_combine import _channel_identity
        from services.tile_answers import keep_tile_image, tile_image_extent_key, tile_image_key, tile_kept
        from services.tracks_answers import ImageData, extent_kept

        cached, frame, resolved = self.engine.get_analysis(file_path, calibration_profile, source_version)
        count, rate = int(frame.n_samples), float(frame.sampling_rate)
        channel_count = int(frame.n_channels)
        if not 0 <= channel < channel_count:
            raise AnalysisSettingsError(f"{cached.path.name} has no channel {channel + 1}")
        n_fft, hop, window = resolve_stft_params(count, stft_options)
        unit, ref, label = identity = _channel_identity(frame.channels[channel])
        answers: TileAnswersResult = {
            "filePath": str(file_path),
            "channelIndex": channel,
            "channelCount": channel_count,
            "level": {"unit": unit, "ref": ref, "label": label},
            "unit": str(getattr(frame.channels[channel], "unit", "") or ""),
            "calibrated": channel < len(resolved.channels) and resolved.channels[channel].status == "calibrated",
            "sampleRateHz": rate,
            "durationSeconds": count / rate,
            "windowSize": n_fft,
            "hopSize": hop,
            "calibrationSignature": resolved.signature,
            "sourceVersion": cached.version,
            "stftSignature": f"{n_fft}/{hop}/{window}",
        }
        if count < n_fft // 2:
            # SciPy's padded STFT needs at least half a window of samples (as a Tracks row's: ``get_spectrogram``).
            answers["noLevels"] = "too-short"
            return answers, cached
        of = ("whole", n_fft, hop, window)
        key = tile_image_key(cached.input_id, resolved.signature, channel, of, scale)
        extent_key = tile_image_extent_key(cached.input_id, resolved.signature, channel, of)
        if not tile_kept(key, extent_key):
            # Of one channel, as a Tracks row's STFT is checked first (the browser's Worker has a budget).
            with self.engine.room_for_stft(count, 1, n_fft, hop):
                stft = compute_spectrogram(frame.get_channel(channel), n_fft, hop, window)
                levels = np.asarray(stft.dB)
                found = spectrogram_frame_centers(stft)
                centres = found if found is not None else np.arange(stft.n_frames) * stft.hop_length / rate
                levels = levels[0] if levels.ndim == 3 else levels
                freqs = np.asarray(stft.freqs, dtype=np.float64)
                keep_tile_image(key, extent_key, centres, freqs, levels, identity, scale, count / rate)
                # Let go in its turn: the next one is held to the memory free then.
                del stft, levels
        picture = STORE.get(key)
        if isinstance(picture, ImageData):
            answers["image"] = key
            answers["frequencyLowHz"] = float(picture.y_limits[0])
            answers["frequencyHighHz"] = float(picture.y_limits[1])
        if extent_kept(extent_key):
            answers["imageExtent"] = extent_key
        return answers, cached

    def region_peak(self, sources: Sequence[Mapping[str, object]]) -> RegionPeakResult:
        """The largest |sample| of the channels named over each one's stretch (the file's 0..1, both ends in): one
        answer of every sample of them all (figure-design.md 第 1 節: a measured value a later step's setting
        starts from, here a new trigger's level); ``channels`` empty takes every channel of the recording."""
        peak = 0.0
        for source in sources:
            _cached, frame, _resolved = self.engine.get_analysis(
                str(source["filePath"]), source.get("calibrationProfile"), source.get("sourceVersion")
            )
            count, channels = int(frame.n_samples), int(frame.n_channels)
            named = [int(channel) for channel in cast(Sequence[int], source.get("channels") or [])]
            for channel in named:
                if not 0 <= channel < channels:
                    raise InputError(f"channel {channel} is not one of the recording's {channels}")
            # Sample i is at i / count of the file; a sample on an end of the stretch is inside it.
            first = max(0, math.ceil(float(cast(float, source["startNorm"])) * count - 1e-9))
            after = min(count, math.floor(float(cast(float, source["endNorm"])) * count + 1e-9) + 1)
            if after <= first:
                continue
            samples = channels_first(frame[:, first:after].data, channels, after - first)
            for channel in named or range(channels):
                peak = max(peak, absolute_peak(samples[channel]))
        return {"peak": peak}

    def export_wav_loop(
        self,
        file_path: str | Path,
        *,
        start_norm: float,
        end_norm: float,
        wav_path: str | None = None,
    ) -> WavLoopExportResult:
        cached, start, end, place = self.loop_region(file_path, start_norm, end_norm)
        rate, subtype = place["sampleRate"], cached.region_subtype
        if wav_path is not None:
            # A piece at a time, so a region of any length takes the memory of one (wav_pieces.py).
            with sf.SoundFile(wav_path, "w", rate, int(cached.frame.n_channels), subtype, format="WAV") as file:
                for piece in region_pieces(cached.frame, start, end, subtype):
                    file.write(piece)
            return {"wavPath": wav_path, **place}
        data = channels_first(cached.frame[:, start:end].data, cached.frame.n_channels, end - start).T
        return {**_wav(data, rate, subtype, None), **place}

    def loop_region(
        self, file_path: str | Path, start_norm: float, end_norm: float
    ) -> tuple[CachedAnalysis, int, int, RegionPlace]:
        """The recording a region to export is of, its samples ``[start, end)``, and where they lie."""
        cached = self.engine.get_file(file_path)
        start_sample, end_sample = sample_range(start_norm, end_norm, cached.frame.n_samples)
        frame_count = end_sample - start_sample

        if frame_count <= 0:
            raise InputError(
                f"Loop region produces 0 frames (startNorm={start_norm}, endNorm={end_norm}, "
                f"total_frames={cached.frame.n_samples}). Ensure startNorm < endNorm and the file is not empty."
            )

        rate = float(cached.frame.sampling_rate)
        place: RegionPlace = {
            "sampleRate": max(1, round(rate)),
            "startSeconds": start_sample / rate,
            "durationSeconds": frame_count / rate,
        }
        return cached, start_sample, end_sample, place

    def band_audio(
        self,
        file_path: str | Path,
        *,
        start_norm: float,
        end_norm: float,
        low_hz: float,
        high_hz: float,
        without: bool = False,
        source_version: object = None,
        wav_path: str | None = None,
    ) -> BandAudioResult:
        """A stretch of the recording (the file's 0..1) as it sounds through one frequency band, for listening: the
        file's own samples, uncalibrated as it plays them, through wandas' Butterworth band-pass filter (zero phase).
        A band reaching under BAND_LOWEST_HZ is a low-pass filter, one reaching the Nyquist frequency a high-pass;
        one holding neither edge keeps the recording as it is. ``without``: everything but the band, through the
        filters that take away what those keep (band-stop, high-pass, low-pass)."""
        cached = self.engine.get_file(file_path)
        if source_version is not None and source_version != cached.version:
            raise StaleSourceError(f"{cached.path.name} changed on disk since it was analysed; analyse it again")
        rate = float(cached.frame.sampling_rate)
        low, high = sorted((float(low_hz), float(high_hz)))
        nyquist = rate / 2
        if low >= nyquist * BAND_TOP_OF_NYQUIST and not without:
            raise InputError(f"The band starts at {low:g} Hz, above what {cached.path.name} holds ({nyquist:g} Hz)")
        start_sample, end_sample = sample_range(start_norm, end_norm, cached.frame.n_samples)
        count = end_sample - start_sample
        if count <= 0:
            raise InputError("The stretch to listen to holds no sample of the recording")
        frame = cached.frame[:, start_sample:end_sample]
        has_low, has_high = low >= BAND_LOWEST_HZ, high < nyquist * BAND_TOP_OF_NYQUIST
        if without:
            if low >= nyquist * BAND_TOP_OF_NYQUIST:
                pass  # The recording holds nothing of the band: without it, it is as it is.
            elif has_low and has_high:
                frame = frame.band_stop_filter(low_cutoff=low, high_cutoff=high)
            elif has_high:
                frame = frame.high_pass_filter(cutoff=high)
            elif has_low:
                frame = frame.low_pass_filter(cutoff=low)
            else:
                raise InputError(f"The band is all {cached.path.name} holds: without it there is nothing to hear")
        elif has_low and has_high:
            frame = frame.band_pass_filter(low_cutoff=low, high_cutoff=high)
        elif has_high:
            frame = frame.low_pass_filter(cutoff=high)
        elif has_low:
            frame = frame.high_pass_filter(cutoff=low)
        try:
            data = channels_first(frame.data, cached.frame.n_channels, count).T
        except ValueError as error:
            # The zero-phase filter needs a few dozen samples on each side; a stretch of a handful has none to spare.
            raise InputError(f"The stretch to listen to ({count} samples) is too short to filter") from error
        return {
            **_wav(np.asarray(data, dtype=np.float32), max(1, round(rate)), "FLOAT", wav_path),
            "sampleRate": max(1, round(rate)),
            "startSeconds": start_sample / rate,
            "durationSeconds": count / rate,
        }

    def build_recipe(
        self,
        file_path: str | Path,
        *,
        stft_options: Mapping[str, object] | None = None,
        bands_per_octave: int | None = None,
        reference_channel: int | None = None,
        responses: list[Mapping[str, object]] | None = None,
    ) -> RecipeBuildResult:
        from services.recipe_builder import RecipeSource, spectrum_recipe, transfer_recipe

        cached = self.engine.get_file(file_path)
        frame = cached.frame
        # The pair view's parameters: auto mode averages half-overlapping segments like Welch.
        n_fft, hop_length, window = pair_stft_params(frame.n_samples, stft_options)
        if reference_channel is None:
            source = RecipeSource(frame.n_channels, float(frame.sampling_rate))
            if bands_per_octave is None:
                recipe = spectrum_recipe(source, n_fft=n_fft, hop_length=hop_length, window=window)
                return {"name": "spectrum", "recipe": recipe}
            bands = octave_bands(bands_per_octave, frame.sampling_rate)
            recipe = spectrum_recipe(
                source,
                n_fft=n_fft,
                hop_length=hop_length,
                window=window,
                bands=(bands.centers_hz, bands_per_octave),
            )
            return {"name": f"octave-{bands_per_octave}", "recipe": recipe}
        if not responses:
            raise InputError("A transfer function Recipe needs at least one response channel")
        files: list[CachedAnalysis] = [cached]
        pairs: list[tuple[int, int]] = []
        for channel in [{"filePath": str(file_path), "channelIndex": reference_channel}, *responses]:
            response = self.engine.get_file(str(channel["filePath"]))
            index = next((i for i, known in enumerate(files) if known.path == response.path), None)
            if index is None:
                files.append(response)
                index = len(files) - 1
            channel_index = int(channel["channelIndex"])  # type: ignore[call-overload]
            if not 0 <= channel_index < response.frame.n_channels:
                raise InputError(f"channelIndex {channel_index} is out of range for {response.path.name}")
            pairs.append((index, channel_index))
        recipe = transfer_recipe(
            [RecipeSource(known.frame.n_channels, float(known.frame.sampling_rate)) for known in files],
            pairs[0][1],
            pairs[1:],
            n_fft=n_fft,
            hop_length=hop_length,
            window=window,
        )
        return {"name": "transfer-function", "recipe": recipe}

    def scan(
        self,
        file_path: str,
        *,
        recipe: Mapping[str, object],
        region: Mapping[str, float] | None = None,
        channels: list[int] | None = None,
        calibration_profile: object = None,
        stage: str,
        reference: Mapping[str, object] | None = None,
        offset: float | None = None,
    ) -> dict[str, object]:
        from services.scan_service import scan

        return dict(
            scan(
                self.engine,
                file_path,
                recipe=recipe,
                region=region,
                channels=channels,
                calibration_profile=calibration_profile,
                stage=stage,
                # Another recording a cross-channel step pairs this one with: its path, step and own Recipe.
                reference=(
                    (
                        str(reference["filePath"]),
                        {
                            "step": str(reference["step"]),
                            "recipe": reference["recipe"],
                            "calibration": reference.get("calibration"),
                            **({"offsetSeconds": reference["offsetSeconds"]} if "offsetSeconds" in reference else {}),
                        },  # type: ignore[typeddict-item]
                    )
                    if reference is not None
                    else None
                ),
                offset=offset,
            )
        )

    def release_track_detail(self, file_path: str | Path) -> dict[str, object]:
        return {}


def pair_stft_params(sample_count: int, stft_options: Mapping[str, object] | None) -> tuple[int, int, str]:
    n_fft, hop_length, window = resolve_stft_params(sample_count, stft_options)
    # Auto mode picks its hop for the spectrogram's time bins; Welch averaging wants the usual half overlap.
    return (n_fft, n_fft // 2, window) if stft_options is None else (n_fft, hop_length, window)


def _pair_status(x: _PairSource, y: _PairSource) -> str:
    """A pair is calibrated only when both of its channels are (R4)."""
    return "calibrated" if x.status == "calibrated" and y.status == "calibrated" else "uncalibrated"


def pair_overlap(
    x: _PairSource, y: _PairSource, start_seconds: float | None, end_seconds: float | None
) -> tuple[float, float]:
    """Global seconds both channels cover inside the requested range, capped at ``MAX_PAIR_SECONDS``."""
    spans = [(item.offset, item.offset + item.frame.n_samples / float(item.frame.sampling_rate)) for item in (x, y)]
    start, end = common_span(spans, start_seconds, end_seconds)
    start = at_base_sample(start, x.offset, float(x.frame.sampling_rate))
    return start, min(end, start + MAX_PAIR_SECONDS)


def _compute_pair(
    x: _PairSource,
    y: _PairSource,
    start_seconds: float | None,
    end_seconds: float | None,
    n_fft: int,
    hop_length: int,
    window: str,
    bins: np.ndarray,
) -> _PairSpectrum:
    rate = float(x.frame.sampling_rate)
    y_rate = float(y.frame.sampling_rate)
    start, end = pair_overlap(x, y, start_seconds, end_seconds)
    empty = np.empty((3, 0))
    if end <= start:
        return _PairSpectrum("no-overlap", start, max(start, end), 0, False, empty)
    length = int(math.floor(round((end - start) * rate, 6)))
    if length < n_fft:
        return _PairSpectrum("too-short", start, start + length / rate, 0, y_rate != rate, empty)
    # (Half a sample between the two goes the same way wherever the range is: sample_time, as Compare's own cut.)
    x_start = min(round(sample_time(start - x.offset, rate) * rate), x.frame.n_samples - length)
    reference = x.frame.get_channel(x.channel)[:, x_start : x_start + length]
    resampled = y_rate != rate
    if resampled:
        # Resampled from a sample both rates have (every y_rate / gcd samples from its start), then cut at its nearest
        # sample at the base's rate: cut at its own rate, it would move by up to half a sample of it with the range.
        common = math.gcd(round(rate), round(y_rate)) or 1
        at = round(sample_time(start - y.offset, rate) * rate)
        blocks, skip = divmod(at, round(rate) // common)
        y_start = blocks * (round(y_rate) // common)
        y_end = y_start + int(math.ceil(round((skip + length) * y_rate / rate, 6)))
        response = y.frame.get_channel(y.channel)[:, y_start:y_end].resampling(target_sr=rate)[:, skip:]
    else:
        y_start = round(sample_time(start - y.offset, y_rate) * y_rate)
        response = y.frame.get_channel(y.channel)[:, y_start : y_start + length]
    response = response.fix_length(length=length)
    spectrogram = (
        reference.concat_frame(response, suffix_on_dup="_y")
        .stft(n_fft=n_fft, hop_length=hop_length, window=window, detrend="constant")
        .cache()
    )
    # The STFT pads the edges; averaging only frames inside the range matches Welch's segments.
    origin = spectrogram.frame_time_origin
    assert origin is not None, "an STFT of a time signal knows where its first frame is centred"
    first_center = int(round(origin * rate))
    frame_starts = np.arange(spectrogram.n_frames) * hop_length + first_center - n_fft // 2
    inside = np.flatnonzero((frame_starts >= 0) & (frame_starts + n_fft <= length))
    end = start + length / rate
    if inside.size == 0:
        return _PairSpectrum("too-short", start, end, 0, resampled, empty)
    csd = spectrogram[:, :, int(inside[0]) : int(inside[-1]) + 1].csd().cache()
    transfer = csd.transfer_function().select_pair(1, 0)
    coherence = csd.coherence().select_pair(1, 0)
    from frames.level_identity import level_identity

    domain = transfer.pair_domains[0]
    identity = level_identity(domain.unit, domain.reference, transfer.channels[0].level_reference.label)
    gain = transfer.gain_db if domain.unit == "1" else transfer.transfer_level_db
    rows = np.vstack(
        [
            np.asarray(gain, dtype=np.float64).reshape(-1)[bins],
            np.asarray(transfer.phase, dtype=np.float64).reshape(-1)[bins],
            np.asarray(coherence.coherence, dtype=np.float64).reshape(-1)[bins],
        ]
    )
    return _PairSpectrum("ok", start, end, int(inside.size), resampled, rows, identity)


__all__ = [
    "AnalysisService",
    "pair_overlap",
    "pair_stft_params",
    "RecipeBuildResult",
    "StftOptions",
    "WavLoopExportResult",
    "BandAudioResult",
]
