from __future__ import annotations

import threading
import time
import tracemalloc
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
import wandas as wd

from services import analysis_engine
from services.analysis_engine import AnalysisEngine, compute_spectrogram
from services.backend_errors import InputError
from services.calibration_survey import survey_calibration_source


def _write_tone(path: Path, seconds: float = 0.25, rate: int = 16000) -> Path:
    t = np.arange(int(seconds * rate)) / rate
    sf.write(path, (0.5 * np.sin(2 * np.pi * 440 * t)).astype(np.float32), rate)
    return path


def test_cache_bytes_count_spectrum_slices_and_pair_spectra(tmp_path: Path) -> None:
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    entry = engine.get_file(_write_tone(tmp_path / "tone.wav"))
    base = entry.nbytes
    rows = np.zeros((1, 512), dtype=np.float32)
    engine.put_spectrum_slice(entry, ("sig", 512, "hann", 0, 512, None), rows, 8000.0)
    pair_rows = np.zeros((3, 256))
    engine.put_pair_spectrum(entry, ("pair",), ("ok", 0.0, 1.0, 4, False, pair_rows, {"unit": "dB"}))

    assert entry.nbytes == base + rows.nbytes + pair_rows.nbytes
    assert engine.cache_bytes == entry.nbytes


def test_cached_slices_evict_other_files_but_keep_the_file_in_use(tmp_path: Path) -> None:
    first = _write_tone(tmp_path / "first.wav")
    second = _write_tone(tmp_path / "second.wav")
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    engine.get_file(first)
    entry = engine.get_file(second)
    engine.cache_limit_bytes = engine.cache_bytes

    engine.put_spectrum_slice(entry, ("sig", 512, "hann", 0, 512, None), np.zeros((1, 4096), np.float32), 8000.0)

    assert not engine.is_cached(first)
    assert engine.is_cached(second)


def test_file_load_locks_are_released_after_each_read(tmp_path: Path) -> None:
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    paths = [_write_tone(tmp_path / f"t{index}.wav") for index in range(4)]
    with ThreadPoolExecutor(max_workers=4) as executor:
        list(executor.map(engine.get_file, paths * 3))

    assert engine._loading == {}


def test_concurrent_requests_for_one_spectrogram_compute_the_stft_once(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from services import analysis_engine

    wav = _write_tone(tmp_path / "tone.wav")
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    engine.get_file(wav)
    both_waiting = threading.Barrier(2, timeout=10)
    calls = 0
    original = analysis_engine.compute_spectrogram

    def slow_compute(*args: object, **kwargs: object):
        nonlocal calls
        calls += 1
        time.sleep(0.2)
        return original(*args, **kwargs)  # type: ignore[arg-type]

    def build(_index: int):
        both_waiting.wait()
        return engine.get_spectrogram(wav, 512, 128, "hann")

    monkeypatch.setattr(analysis_engine, "compute_spectrogram", slow_compute)
    with ThreadPoolExecutor(max_workers=2) as executor:
        first, second = executor.map(build, range(2))

    assert calls == 1
    assert first is second
    assert engine._loading == {}


def test_the_stft_of_a_file_shorter_than_half_a_window_is_an_input_error_and_its_row_keeps_the_samples(
    tmp_path: Path,
) -> None:
    from services.analysis_service import AnalysisService
    from services.analyzer import resolve_stft_params
    from transport.command_dispatch import dispatch, validate_request

    wav = tmp_path / "short.wav"
    sf.write(wav, np.zeros(20, dtype=np.float32), 16000)
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    n_fft, hop, window = resolve_stft_params(20, None)
    with pytest.raises(InputError, match="too short for this STFT window"):
        engine.get_spectrogram(wav, n_fft, hop, window)

    # The row's answers are no error: the samples are kept, and the reply says why it names no levels.
    command = {"cmd": "track-answers", "requestId": "r", "filePath": str(wav), "scale": "log"}
    reply = dispatch(validate_request(command), AnalysisService(engine))
    assert reply["noLevels"] == "too-short"
    assert all("signal" in channel and "image" not in channel for channel in reply["channels"])


def test_every_lazy_answer_names_the_file_version_and_one_asked_of_another_is_refused(tmp_path: Path) -> None:
    """A row's lazy answers (its kept answers, slice, pair) are of the version its track was analysed from: a
    file rewritten since is refused with stale-source, never answered from the new samples under the old picture."""
    from services.analysis_service import AnalysisService
    from services.backend_errors import STALE_SOURCE, StaleSourceError, error_payload
    from transport.command_dispatch import dispatch, validate_request

    wav = _write_tone(tmp_path / "a.wav")
    service = AnalysisService(AnalysisEngine(cache_limit_bytes=50_000_000))
    pair_source = {"filePath": str(wav), "channelIndex": 0, "offsetSeconds": 0.0}
    commands = [
        {"cmd": "track-answers", "filePath": str(wav), "scale": "log"},
        {"cmd": "track-answers", "filePath": str(wav), "scale": "linear", "startNorm": 0.1, "endNorm": 0.2},
        {"cmd": "cursor-answers", "filePath": str(wav), "cursorNorm": 0.5},
    ]
    analysed = dispatch(validate_request({"cmd": "analyze", "requestId": "r", "filePath": str(wav)}), service)
    version = analysed["sourceVersion"]
    assert isinstance(version, str) and version
    for command in commands:
        reply = dispatch(validate_request({**command, "requestId": "r", "sourceVersion": version}), service)
        assert reply["sourceVersion"] == version, command["cmd"]
    pair = {"cmd": "pair-answers", "requestId": "r"}
    sourced = {**pair_source, "sourceVersion": version}
    paired = dispatch(validate_request({**pair, "reference": sourced, "responses": [sourced]}), service)
    assert paired["sourceVersion"] == version and paired["responses"][0]["sourceVersion"] == version

    _write_tone(wav, seconds=0.5)  # recorded again: another version of the same path
    for command in commands:
        with pytest.raises(StaleSourceError) as raised:
            dispatch(validate_request({**command, "requestId": "r", "sourceVersion": version}), service)
        assert error_payload(raised.value)["code"] == STALE_SOURCE
    with pytest.raises(StaleSourceError):
        dispatch(validate_request({**pair, "reference": pair_source, "responses": [sourced]}), service)
    again = dispatch(validate_request({"cmd": "analyze", "requestId": "r", "filePath": str(wav)}), service)
    assert again["sourceVersion"] != version
    reply = dispatch(
        validate_request({**commands[0], "requestId": "r", "sourceVersion": again["sourceVersion"]}), service
    )
    assert reply["sourceVersion"] == again["sourceVersion"]


def test_every_spectral_answer_names_the_stft_it_is_taken_with_not_the_one_asked_for(tmp_path: Path) -> None:
    """The analysis, a lane's spectrogram, a cursor slice and a pair name the STFT they were computed with
    (stftSignature), derived here from the settings used: a lazy answer under other settings than the analysis
    drawn names another STFT, whatever settingsSignature the request carried (that one is only echoed)."""
    from services.analysis_service import AnalysisService
    from transport.command_dispatch import dispatch, validate_request

    wav = _write_tone(tmp_path / "a.wav", seconds=1.0)
    service = AnalysisService(AnalysisEngine(cache_limit_bytes=50_000_000))
    small = {"nFft": 256, "overlapPercent": 50, "window": "hann"}
    large = {"nFft": 1024, "overlapPercent": 50, "window": "hann"}
    source = {"filePath": str(wav), "channelIndex": 0, "offsetSeconds": 0.0}

    def answers(stft: dict[str, object] | None) -> list[object]:
        options = {"stftOptions": stft} if stft else {}
        replies = [
            dispatch(validate_request({"cmd": "analyze", "requestId": "r", "filePath": str(wav), **options}), service),
            dispatch(
                validate_request({"cmd": "track-answers", "requestId": "r", "filePath": str(wav), **options}), service
            ),
            dispatch(
                validate_request(
                    {"cmd": "cursor-answers", "requestId": "r", "filePath": str(wav), "cursorNorm": 0.5, **options}
                ),
                service,
            ),
            dispatch(
                validate_request(
                    {
                        "cmd": "pair-answers",
                        "requestId": "r",
                        "reference": source,
                        "responses": [source],
                        **options,
                    }
                ),
                service,
            ),
        ]
        return [reply["stftSignature"] for reply in replies]

    for stft in (None, small, large):
        signatures = answers(stft)
        assert len(set(signatures)) == 1, (stft, signatures)
    assert answers(small)[0] == "256/128/hann"
    assert len({answers(None)[0], answers(small)[0], answers(large)[0]}) == 3


def test_a_rows_answers_read_their_stft_from_the_version_they_checked_a_file_written_in_between_is_refused(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """The row's STFT is of the version its first read checked: written between that read and the STFT's, the
    file is refused (stale-source), never answered from the new samples under the old version's name (V8)."""
    from services.analysis_service import AnalysisService
    from services.backend_errors import StaleSourceError
    from transport.command_dispatch import dispatch, validate_request

    wav = _write_tone(tmp_path / "a.wav")
    service = AnalysisService(AnalysisEngine(cache_limit_bytes=50_000_000))
    analysed = dispatch(validate_request({"cmd": "analyze", "requestId": "r", "filePath": str(wav)}), service)
    version = analysed["sourceVersion"]
    original = service.engine.get_analysis
    calls = {"n": 0}

    def racing(*args: object, **kwargs: object) -> object:
        answer = original(*args, **kwargs)  # type: ignore[arg-type]
        calls["n"] += 1
        if calls["n"] == 1:
            _write_tone(wav, seconds=0.5)  # recorded again just after the row's answers checked their version
        return answer

    monkeypatch.setattr(service.engine, "get_analysis", racing)
    command = {"cmd": "track-answers", "requestId": "r", "filePath": str(wav), "sourceVersion": version}
    with pytest.raises(StaleSourceError):
        dispatch(validate_request(command), service)


def _replace_while_hashing(monkeypatch: pytest.MonkeyPatch, path: Path, recordings: list[np.ndarray]) -> list[str]:
    """Each hash of ``path`` first finds it replaced by the next recording, as a recorder writing over it would."""
    taken: list[str] = []
    real = analysis_engine.file_content_id

    def replaced(hashed: Path) -> str:
        if recordings:
            fresh = hashed.with_name("fresh.wav")
            sf.write(fresh, recordings.pop(0), 8000, subtype="FLOAT")
            fresh.replace(hashed)
        taken.append(real(hashed))
        return taken[-1]

    monkeypatch.setattr(analysis_engine, "file_content_id", replaced)
    return taken


@pytest.mark.parametrize("reader", ["track", "survey"])
def test_the_samples_read_and_the_content_id_are_of_one_version_of_the_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, reader: str
) -> None:
    # Rule: a calibration is entered for the content id, so the id must name the bytes the samples came from (#958,
    # see services/analysis_engine.py read_with_content_id). Fix: read and hash a file through read_with_content_id.
    path = tmp_path / "take.wav"
    sf.write(path, np.full(800, 0.1), 8000, subtype="FLOAT")
    new = np.full(800, 0.5)
    taken = _replace_while_hashing(monkeypatch, path, [new])

    if reader == "track":
        cached = AnalysisEngine().get_file(path)
        peak, content_id = cached.source_peaks[0], cached.content_id
        assert cached.identity == analysis_engine.file_version(path.stat())
    else:
        survey = survey_calibration_source(str(path))
        channels = survey["channels"]
        assert isinstance(channels, list)
        peak, content_id = channels[0]["peak"], survey["contentId"]

    assert peak == pytest.approx(0.5), "the samples are the old file's while the id names the new one"
    assert content_id == taken[-1]


def test_a_file_that_keeps_changing_while_it_is_read_is_an_input_error(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "take.wav"
    sf.write(path, np.full(800, 0.1), 8000, subtype="FLOAT")
    changes = [np.full(800, 0.1 + 0.1 * n) for n in range(analysis_engine.READ_ATTEMPTS)]
    _replace_while_hashing(monkeypatch, path, changes)
    with pytest.raises(InputError, match="kept changing while it was read"):
        AnalysisEngine().get_file(path)


@pytest.mark.parametrize("dtype", [np.float32, np.float64])
@pytest.mark.parametrize("factors", [(1.0, 1.0), (1.0, 0.37), (2.5, 0.37)])
@pytest.mark.parametrize(
    ("n_fft", "hop", "count"),
    [
        (256, 1000, 40_000),  # the last window centred on the recording's end
        (256, 1000, 40_127),  # the last window cut by the end
        (256, 1000, 40_500),  # the end in the gap between two windows
        (256, 1000, 40_873),  # the end one sample into the next window, which weighs nothing
        (255, 257, 9_999),
        (256, 257, 10_001),
    ],
)
def test_a_long_recordings_stft_with_gaps_is_the_same_in_parts_bit_for_bit(
    monkeypatch: pytest.MonkeyPatch, dtype: type, factors: tuple[float, float], n_fft: int, hop: int, count: int
) -> None:
    samples = np.random.default_rng(7).standard_normal((2, count)).astype(dtype)
    frame = wd.from_numpy(samples, sampling_rate=8000).with_calibration(
        {index: wd.ChannelCalibration(factor=factor, unit="Pa", ref=2e-5) for index, factor in enumerate(factors)}
    )
    whole = compute_spectrogram(frame, n_fft, hop, "hann")
    values = np.asarray(whole.data)
    for part_samples in (1, 5 * 2 * hop, 7 * 2 * hop):
        monkeypatch.setattr(analysis_engine, "OVERVIEW_PART_SAMPLES", part_samples)
        parts = compute_spectrogram(frame, n_fft, hop, "hann")
        found = np.asarray(parts.data)
        assert found.dtype == values.dtype == np.complex128
        assert found.tobytes() == values.tobytes(), (
            "Rule: a long recording's overview has the values of the STFT taken at once, bit for bit."
            " Fix: _overview (services/analysis_engine.py)"
        )
        np.testing.assert_array_equal(np.asarray(parts.dB), np.asarray(whole.dB))
        np.testing.assert_array_equal(parts.frame_center_times, whole.frame_center_times)
        assert (parts.hop_length, parts.signal_length) == (whole.hop_length, whole.signal_length)
        assert [channel.level_reference for channel in parts.channels] == [
            channel.level_reference for channel in whole.channels
        ]
        assert parts.labels == whole.labels


def test_the_overview_of_a_long_recording_does_not_hold_it_again(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(analysis_engine, "PART_SAMPLES", 1 << 18)
    monkeypatch.setattr(analysis_engine, "OVERVIEW_PART_SAMPLES", 1 << 17)
    frame = wd.from_numpy(np.zeros((2, 6_000_000), dtype=np.float32), sampling_rate=48_000).cache()
    compute_spectrogram(frame[:, :600_000], 256, 8_500, "hann")  # what wandas and SciPy keep from a first use
    peaks = []
    # Twice, the lower one held: Python's own table of names (it doubles, 5 or 10 MB at once, when the names of all
    # the tests loaded fill it) may grow during one of them, never during both.
    for _again in range(2):
        tracemalloc.start()
        try:
            compute_spectrogram(frame, 256, 8_500, "hann")
            for _first, _samples in analysis_engine.sample_parts(frame):
                pass
            peaks.append(tracemalloc.get_traced_memory()[1])
        finally:
            tracemalloc.stop()
    peak = min(peaks)
    assert peak < 24_000_000, (
        f"{peak / 1e6:.0f} MB for a 48 MB recording. Rule: the overview's memory follows the windows it reads, not the"
        " recording's length (issue #1219). Fix: _overview, sample_parts (services/analysis_engine.py)"
    )


def test_every_short_sound_of_a_long_recording_is_in_its_overview() -> None:
    from services.analyzer import resolve_stft_params

    rate, seconds = 8000, 1200
    n_fft, hop, window = resolve_stft_params(rate * seconds, None)
    assert hop > 4 * n_fft
    samples = np.random.default_rng(3).normal(0, 1e-4, rate * seconds).astype(np.float32)
    # Between two windows of the automatic settings: one there alone would see none of them.
    starts = [(column * hop + hop // 2 - n_fft // 4) for column in range(5, 700, 60)]
    burst = 0.1 * np.sin(2 * np.pi * 1000 * np.arange(n_fft // 2) / rate)
    for start in starts:
        samples[start : start + burst.size] += burst.astype(np.float32)
    # The recording's last samples too.
    samples[-burst.size :] += burst.astype(np.float32)
    overview = compute_spectrogram(wd.from_numpy(samples[np.newaxis], sampling_rate=rate), n_fft, hop, window)
    row = int(np.argmin(np.abs(np.asarray(overview.freqs) - 1000)))
    levels = np.asarray(overview.dB).reshape(-1, overview.n_frames)[row]
    seen = np.flatnonzero(levels > -40)
    centres = np.arange(overview.n_frames) * hop
    for start in [*starts, samples.size - burst.size]:
        middle = start + burst.size // 2
        assert np.abs(centres[seen] - middle).min() <= hop / 2 + n_fft, (
            f"The burst at {start / rate:.1f} s is not in the overview. Rule: a long recording's overview is of all its"
            " sound (docs/display-rules.md R2, issue #1299). Fix: _overview (services/analysis_engine.py)"
        )
    assert seen.size <= 2 * (len(starts) + 1), "and it is where it was, no more"


def test_a_gap_in_the_samples_leaves_a_column_its_other_windows() -> None:
    samples = np.random.default_rng(5).standard_normal(40_000)
    samples[10_000:10_050] = np.nan
    frame = wd.from_numpy(samples[np.newaxis], sampling_rate=8000)
    values = np.asarray(compute_spectrogram(frame, 256, 2_000, "hann").data)
    assert np.isfinite(values).all(), "a stretch with some sound has a level"
    samples[8_000:12_500] = np.nan
    gap = np.asarray(
        compute_spectrogram(wd.from_numpy(samples[np.newaxis], sampling_rate=8000), 256, 2_000, "hann").data
    )
    assert np.isnan(gap.reshape(129, -1)[:, 5]).all() and np.isfinite(gap.reshape(129, -1)[:, 0]).all()
