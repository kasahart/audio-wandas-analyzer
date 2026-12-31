from __future__ import annotations

import functools
import itertools
import json
import sys
import traceback
from collections.abc import Callable, Mapping
from pathlib import Path

import dask.config
import numpy as np
import soundfile as sf
import wandas as wd

from services.analysis_engine import (
    PART_SAMPLES,
    AnalysisEngine,
    CachedAnalysis,
    file_content_id,
    header_seconds,
    held_or_open,
    left_in_file,
    read_samples,
    region_subtype,
    source_dtype,
)
from services.analysis_service import AnalysisService, pair_overlap, pair_stft_params
from services.analyzer import resolve_stft_params, sample_range
from services.backend_errors import INTERNAL_ERROR, InputError, MemoryBudgetError, UnreadableFileError, error_payload
from services.live_answers import LIVE_HELD_SECONDS, keep_live, let_go
from transport.command_dispatch import dispatch, validate_request

MIB = 1024 * 1024
# Browser session limits. This module is the single source; browser_limits() names the user-facing subset, which
# scripts/check-single-sources.mjs writes into the page's bundle (browserLimits.ts) and the README, so the page's
# pre-checks need no running Python (#884). Keep it one dict literal of "key": CONSTANT lines: that script reads it.
# The largest 16-bit PCM file whose samples (float32) fit the decoded budget below (about 17 min of 48 kHz stereo).
# A file's own bytes take no memory: they are read from the browser part by part (browser/audio.worker.js placeFile).
MAX_INPUT_BYTES = 192 * MIB
# As many channels as a recording takes (services/recorder.py): the budgets below bound memory by bytes, not channels.
MAX_CHANNELS = 8
MIN_SAMPLE_RATE_HZ = 1000
MAX_SAMPLE_RATE_HZ = 96000
# As the decoded budget: a float32 file is as large as its samples.
MAX_TOTAL_INPUT_BYTES = 384 * MIB
MAX_SOURCES = 8
# Twice what 16-bit samples took: a region of any other source is 32-bit float, and none that fitted is refused.
MAX_EXPORT_BYTES = 64 * MIB
# Three 5-minute 48 kHz stereo tracks load, a fourth does not.
MAX_TOTAL_DECODED_BYTES = 384 * MIB
# Measured peak wasm heaps of a track loaded and drawn stayed below 75 % of this estimate (17 min of 48 kHz stereo and
# 4 min of 8 channels: 1.5 GiB), leaving room under the 4 GiB wasm32 ceiling. Length is bounded by these budgets, not
# by a fixed duration.
MAX_ESTIMATED_BYTES = 2048 * MIB
PYODIDE_BASELINE_BYTES = 192 * MIB
DISPLAY_EXPORT_RESERVE = 64 * MIB
# A load's peak for each byte it decodes: 2 measured (7 to 23 min of 48 kHz stereo), and some room.
LOAD_BYTES_PER_DECODED = 3
# The answers kept for the pictures: every sample of the tracks (MAX_TOTAL_DECODED_BYTES) and their levels.
ANSWERS_KEPT_BYTES = 512 * MIB
# What an overview STFT (hop longer than its window) takes besides its cells, whatever the recording's length: it is
# computed a part at a time (analysis_engine._overview). Measured: 460 to 630 MiB for 3 to 35 min and 1 to 8 channels.
OVERVIEW_PART_BYTES = 640 * MIB


def _mib(value: int) -> str:
    return f"{value // MIB} MiB"


def browser_limits() -> dict[str, int]:
    return {
        "maxInputBytes": MAX_INPUT_BYTES,
        "maxChannels": MAX_CHANNELS,
        "minSampleRateHz": MIN_SAMPLE_RATE_HZ,
        "maxSampleRateHz": MAX_SAMPLE_RATE_HZ,
        "maxSources": MAX_SOURCES,
        "maxTotalInputBytes": MAX_TOTAL_INPUT_BYTES,
        "maxExportBytes": MAX_EXPORT_BYTES,
    }


def stft_working_bytes(length: int, channels: int, n_fft: int, hop_length: int) -> int:
    """Peak bytes an STFT of ``length`` samples needs on top of the session."""
    samples = length * channels * 32
    if hop_length > n_fft:
        samples = min(samples, OVERVIEW_PART_BYTES)
    return samples + ((length // hop_length) + 5) * channels * (n_fft // 2 + 1) * 56


class BrowserEngine(AnalysisEngine):
    def __init__(self) -> None:
        super().__init__(128 * MIB)
        # Reloading a source under the same identity must not reuse pair spectra cached for the old bytes.
        self._loads = itertools.count(1)
        # Files read for one answer and let go right after (a folder-table scan, a tile's picture, #993): they hold
        # memory like a track but are no track, so the person's count of tracks and their input total leave them out.
        self._passing: set[Path] = set()

    def load(self, source_id: str, file: Path, passing: bool = False) -> dict[str, object]:
        """Reads ``file`` as the source ``source_id``. Its samples are kept and the file is needed no more, or, of a
        long recording, left in it (``leftInFile``: the Worker keeps the file in place until the source is let go)."""
        size = file.stat().st_size
        if not 0 < size <= MAX_INPUT_BYTES:
            raise InputError(f"Select a non-empty file up to {_mib(MAX_INPUT_BYTES)}")
        suffix = Path(source_id).suffix.lower()
        if suffix not in wd.supported_formats():
            raise UnreadableFileError(f"Unsupported file type: {suffix or source_id}")
        frame: wd.ChannelFrame | None = None
        # Every sample held exactly: float32 for a format that fits in it, else float64 (a CSV, a 64-bit float WAV).
        dtype = source_dtype(file, suffix)
        if suffix == ".csv":
            # wd.inspect reads audio headers only, so a CSV is bounded before parsing: every value
            # takes at least two bytes, which caps its decoded frame at half the payload's byte count.
            worst_frame_bytes = size // 2 * dtype.itemsize
            if self.estimated_bytes(size * 2 + worst_frame_bytes * 8) > MAX_ESTIMATED_BYTES:
                raise MemoryBudgetError(self._load_budget_message())
            try:
                frame = read_samples(file, dtype, file_type=suffix, source_name=source_id).cache()
            except InputError:
                raise
            except ValueError as error:
                raise UnreadableFileError(f"Unable to read CSV: {str(error).splitlines()[0]}") from error
            length, channels, rate = frame.n_samples, frame.n_channels, float(frame.sampling_rate)
        else:
            try:
                header = wd.inspect(file, file_type=suffix)
            except sf.LibsndfileError as error:
                raise UnreadableFileError("Unable to read audio: invalid or unsupported data") from error
            length, channels, rate = (int(header[key]) for key in ("frames", "channels", "samplerate"))
        if (
            not length >= 32
            or not 1 <= channels <= MAX_CHANNELS
            or not MIN_SAMPLE_RATE_HZ <= rate <= MAX_SAMPLE_RATE_HZ
        ):
            raise InputError(
                f"Browser limits: 32+ samples, 1–{MAX_CHANNELS} channels, "
                f"{MIN_SAMPLE_RATE_HZ // 1000}–{MAX_SAMPLE_RATE_HZ // 1000} kHz"
            )
        # Folder picks keep their relative path so the Web tree and the loaded track share one filePath.
        path = Path("/sources") / source_id
        if path.as_posix() != f"/sources/{source_id}" or ".." in path.parts:
            raise InputError("Invalid source identity")
        if path in self._files:
            raise InputError("Source identity is already loaded")
        whole_bytes = length * channels * dtype.itemsize
        in_file = left_in_file(file, whole_bytes, suffix)
        # Left in the file, they take room a part at a time only.
        frame_bytes = 0 if in_file else whole_bytes
        part_bytes = min(whole_bytes, PART_SAMPLES * dtype.itemsize) if in_file else frame_bytes
        tracks = [entry for at, entry in self._files.items() if at not in self._passing]
        input_bytes = sum(entry.identity[1] for entry in tracks) + size
        decoded_bytes = sum(entry.frame_nbytes for entry in self._files.values()) + frame_bytes
        if not passing and (len(tracks) >= MAX_SOURCES or input_bytes > MAX_TOTAL_INPUT_BYTES):
            raise InputError(
                f"Browser session limit: up to {MAX_SOURCES} files / {_mib(MAX_TOTAL_INPUT_BYTES)} total input"
            )
        if decoded_bytes > MAX_TOTAL_DECODED_BYTES:
            if not self._files:
                raise MemoryBudgetError(self._load_budget_message())
            raise MemoryBudgetError(f"Browser session exceeds {_mib(MAX_TOTAL_DECODED_BYTES)} decoded audio budget")
        if self.estimated_bytes(part_bytes * LOAD_BYTES_PER_DECODED) > MAX_ESTIMATED_BYTES:
            raise MemoryBudgetError(self._load_budget_message())
        # A track opens on its spectrogram at the default STFT: a file that loads but cannot draw it would be told to
        # "lower the overlap" it never set (#1025). Refused here instead, as a file too large for the browser.
        if not passing:
            n_fft, hop_length, _ = resolve_stft_params(length, None)
            drawn = frame_bytes * 2 + stft_working_bytes(length, channels, n_fft, hop_length)
            if self.estimated_bytes(drawn) > MAX_ESTIMATED_BYTES:
                raise MemoryBudgetError(self._load_budget_message())
        if frame is None:
            frame = wd.read(file, file_type=suffix, source_name=source_id, dtype=dtype)
        read = held_or_open(file, frame, dtype, suffix)
        self._files[path] = cached = CachedAnalysis(
            path=path,
            frame=read.frame,
            identity=(next(self._loads), size),
            frame_nbytes=read.nbytes,
            source_peaks=read.peaks,
            input_id=(content_id := file_content_id(file)),
            content_id=content_id,
            declared_seconds=header_seconds(file),
            region_subtype=region_subtype(file, suffix),
        )
        if read.in_file:
            # A picked file does not change (the browser refuses to read one that did); it goes with its source.
            cached.changed = lambda: self._files.get(path) is not cached
        if passing:
            self._passing.add(path)
        # POSIX on every host (the Pyodide FS is POSIX; str() of a WindowsPath would give backslashes).
        return {"filePath": path.as_posix(), **({"leftInFile": True} if read.in_file else {})}

    def is_loaded(self, file_path: str | Path) -> bool:
        return Path(file_path) in self._files

    def is_cached(self, file_path: str | Path) -> bool:
        # Sources are the user's loaded tracks, never something a scan may drop.
        return True

    def _load_budget_message(self) -> str:
        # With no other track there is nothing to remove: the file itself is too large for the browser.
        if self._files:
            return "Loading exceeds browser estimated memory budget; remove another track"
        return "File is too large for the browser's memory budget; open it in the VS Code extension"

    def estimated_bytes(self, working_bytes: int) -> int:
        """Estimate peak Worker memory for an operation that needs ``working_bytes`` on top of the session."""
        return PYODIDE_BASELINE_BYTES + DISPLAY_EXPORT_RESERVE + self.cache_bytes * 2 + working_bytes

    def discard_all_spectrograms(self) -> None:
        for path in list(self._files):
            self.discard_spectrograms(path)

    def get_file(self, file_path: str | Path) -> CachedAnalysis:
        path = Path(file_path)
        cached = self._files.get(path)
        if cached is None:
            raise InputError("Source is no longer selected")
        self._files.move_to_end(path)
        return cached

    def discard(self, file_path: str | Path) -> None:
        self._files.pop(Path(file_path), None)
        self._passing.discard(Path(file_path))

    def clear(self) -> None:
        super().clear()
        self._passing.clear()

    def stft_fits(self, length: int, channels: int, n_fft: int, hop_length: int, *, small_too: bool = False) -> bool:
        return self.estimated_bytes(stft_working_bytes(length, channels, n_fft, hop_length)) <= MAX_ESTIMATED_BYTES

    def discard_spectrograms(self, file_path: str | Path) -> None:
        cached = self.get_file(file_path)
        cached.spectrograms.clear()
        cached.spectrogram_nbytes.clear()
        cached.spectrum_slices.clear()
        cached.pair_spectra.clear()

    def _evict(self, protected_path: Path) -> None:
        # Selected sources stay resident; evict recomputable detail rather than user tracks.
        for path in [p for p in self._files if p != protected_path] + [protected_path]:
            if self.cache_bytes <= self.cache_limit_bytes:
                break
            self.discard_spectrograms(path)

    def get_spectrogram(self, file_path, n_fft, hop_length, window, calibration_profile=None, source_version=None):
        cached = self.get_file(file_path)
        key = (n_fft, hop_length, window)
        if any(old[1:] != key for old in cached.spectrograms):
            self.discard_spectrograms(file_path)
        return super().get_spectrogram(file_path, n_fft, hop_length, window, calibration_profile, source_version)


class BrowserService(AnalysisService):
    engine: BrowserEngine

    def __init__(self, engine: BrowserEngine) -> None:
        super().__init__(engine)

    def release_track_detail(self, file_path: str | Path) -> dict[str, object]:
        self.engine.discard_spectrograms(file_path)
        return {}

    def calibration_survey(self, file_path: str) -> dict[str, object]:
        # The recording is in the engine (the page loads it for this), not on a disk to read it from.
        from services.calibration_survey import survey_answer

        cached = self.engine.get_file(file_path)
        return survey_answer(cached.frame, cached.source_peaks, cached.content_id, cached.path.name)

    def pair_rows(  # type: ignore[no-untyped-def]
        self,
        reference: Mapping[str, object],
        responses: list[Mapping[str, object]],
        *,
        start_seconds: float | None = None,
        end_seconds: float | None = None,
        stft_options: Mapping[str, object] | None = None,
    ):
        # Guards the one place the pairs are computed (pair_answers asks here).
        # Peak memory follows the two-channel STFT and its cross spectra, measured near 64 bytes per bin.
        x = self._pair_source(reference)
        n_fft, hop_length, _ = pair_stft_params(x.frame.n_samples, stft_options)
        seconds = max(
            (
                end - start
                for start, end in (pair_overlap(x, self._pair_source(y), start_seconds, end_seconds) for y in responses)
            ),
            default=0.0,
        )
        length = max(0, int(seconds * x.frame.sampling_rate))
        working = ((length // hop_length) + 5) * 2 * (n_fft // 2 + 1) * 64
        if self.engine.estimated_bytes(working) > MAX_ESTIMATED_BYTES:
            raise MemoryBudgetError(
                "Pair spectrum exceeds browser estimated memory budget; shorten the range or lower the overlap"
            )
        return super().pair_rows(
            reference, responses, start_seconds=start_seconds, end_seconds=end_seconds, stft_options=stft_options
        )


def create_service() -> BrowserService:
    return BrowserService(BrowserEngine())


# Built on first use, so importing this module (as the native tests do) leaves dask's scheduler alone.
service: BrowserService | None = None


def _service() -> BrowserService:
    global service
    if service is None:
        # Pyodide has no threads; the Worker is this process's only user of dask.
        dask.config.set(scheduler="synchronous")
        # The steps' values kept for the comparison's medians and differences share the Worker's memory limit.
        from services.stage_combine import STORE

        STORE.resize(ANSWERS_KEPT_BYTES)
        service = create_service()
    return service


def _json_reply(function: Callable[..., str]) -> Callable[..., str]:
    """Worker entry points answer failures with the same ``{"error": {code, message}}`` as the desktop backend."""

    @functools.wraps(function)
    def reply(*args: object) -> str:
        try:
            return function(*args)
        except Exception as error:
            payload = error_payload(error)
            if payload["code"] == INTERNAL_ERROR:
                traceback.print_exc(file=sys.stderr)
            return json.dumps({"error": payload})

    return reply


@_json_reply
def load_source(source_id: str, file: str, passing: bool = False) -> str:
    """``passing``: read for one answer and let go right after (no track: BrowserEngine.load)."""
    try:
        return json.dumps(_service().engine.load(source_id, Path(file), bool(passing)))
    except sf.LibsndfileError as error:
        raise UnreadableFileError("Unable to read audio: invalid or unsupported data") from error


@_json_reply
def release_source(file_path: str) -> str:
    _service().engine.discard(file_path)
    return "{}"


@_json_reply
def release_all_sources() -> str:
    _service().engine.clear()
    return "{}"


@_json_reply
def prepare_export_json(raw: str) -> str:
    commands = json.loads(raw)
    if not isinstance(commands, list) or not 1 <= len(commands) <= MAX_SOURCES:
        raise InputError(f"Select up to {MAX_SOURCES} sources for export")
    if any(not isinstance(command, dict) for command in commands):
        raise InputError("Invalid export plan")
    commands = [validate_request({**command, "requestId": f"export-{index}"}) for index, command in enumerate(commands)]
    if any(command["cmd"] != "export-wav-loop" for command in commands):
        raise InputError("Invalid export plan")
    engine = _service().engine
    engine.discard_all_spectrograms()
    sizes = []
    for command in commands:
        cached = engine.get_file(command["filePath"])
        start, end = sample_range(command["startNorm"], command["endNorm"], cached.frame.n_samples)
        # The samples, and at most this much header (a float WAV has a peak a channel in it).
        sample_bytes = 2 if cached.region_subtype == "PCM_16" else 4
        sizes.append((max(0, end - start) * sample_bytes + 8) * cached.frame.n_channels + 128)
    estimated = engine.estimated_bytes(sum(sizes) * 4 + max(sizes) * 6)
    if estimated > MAX_ESTIMATED_BYTES or sum(sizes) > MAX_EXPORT_BYTES:
        raise MemoryBudgetError("Export exceeds browser memory budget; choose a smaller region or fewer tracks")
    return "{}"


@_json_reply
def keep_live_json(
    owner: str, start_frame: int, rate: int, channels: int, payload: bytes | bytearray | memoryview
) -> str:
    """The recording strip's picture of a take made in the page (#874): ``payload`` is its newest samples, 32-bit
    float, channel after channel, the first ``start_frame`` frames into the take. The page keeps the take; nothing of
    it stays here but the snapshot's answers (live_answers.py, as the VS Code backend keeps them)."""
    count = int(channels)
    if not 1 <= count <= 2 or int(rate) <= 0 or int(start_frame) < 0:
        raise InputError("Invalid recording snapshot")
    raw = bytes(payload)
    if len(raw) % (4 * count):
        raise InputError("Invalid recording snapshot")
    samples = np.frombuffer(raw, dtype="<f4").reshape(count, -1)
    held = int(round(LIVE_HELD_SECONDS * int(rate)))
    cut = max(0, samples.shape[1] - held)
    return json.dumps(keep_live(str(owner), int(start_frame) + cut, samples[:, cut:], int(rate)), allow_nan=False)


@_json_reply
def end_live_json(owner: str) -> str:
    """The take ended: its strip's answers are let go."""
    let_go(str(owner))
    return "{}"


@_json_reply
def dispatch_json(raw: str) -> str:
    command = validate_request(json.loads(raw))
    # Resolve settings at the boundary before expensive allocation.
    if "filePath" in command:
        resolve_stft_params(_service().engine.get_file(command["filePath"]).frame.n_samples, command.get("stftOptions"))
    return json.dumps(dispatch(command, _service()), allow_nan=False)
