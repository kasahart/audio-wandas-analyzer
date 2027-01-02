from __future__ import annotations

import base64
import io
import json
import math
import os
import re
import struct
import subprocess
import sys
import threading
import time
import wave
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile as sf
import wandas as wd

from backend_server import dispatch, main, validate_request
from conftest import with_cursor_lines
from services import backend_errors
from services.analysis_engine import AnalysisEngine, CachedAnalysis
from services.analysis_service import AnalysisService
from services.answer_store import STORE
from services.tracks_answers import ImageData
from transport.protocol_schema import DEFINITIONS, first_violation, result_violation

ROOT = Path(__file__).parent
PROTOCOL_FIXTURES = json.loads(
    (ROOT.parent / "src" / "test" / "fixtures" / "backendProtocol.json").read_text(encoding="utf-8")
)


def _dispatch(command: dict, service: AnalysisService | None = None) -> dict[str, object]:
    return dispatch(command, service or AnalysisService(AnalysisEngine(cache_limit_bytes=64 * 1024 * 1024)))


def handle_analyze(command: dict, service: AnalysisService | None = None) -> dict[str, object]:
    return _dispatch({"cmd": "analyze", **command}, service)


def handle_track_answers(command: dict, service: AnalysisService | None = None) -> dict[str, Any]:
    """A row's answers as the server replies them (checked against the shared schema)."""
    reply = _dispatch({"cmd": "track-answers", **command}, service)
    assert result_violation("track-answers", reply) is None
    return reply


def row_image(reply: dict[str, Any], channel: int = 0) -> ImageData:
    """A row's kept STFT levels of one channel, read back by their key."""
    image = STORE.get(reply["channels"][channel]["image"])
    assert isinstance(image, ImageData)
    return image


def handle_cursor_lines(command: dict, service: AnalysisService | None = None) -> dict[str, Any]:
    """The cursor answers as the server replies them (checked against the shared schema), with each kept line read
    back by its key (conftest.with_cursor_lines) for the tests of the numbers."""
    reply = _dispatch({"cmd": "cursor-answers", **command}, service)
    assert result_violation("cursor-answers", reply) is None
    return with_cursor_lines(reply)


def region_peak(file_path: Path, start: float, end: float, service: AnalysisService | None = None) -> float:
    """The largest |sample| of a stretch of a file (the file's 0..1), as the server replies it."""
    reply = _dispatch(
        {
            "cmd": "region-peak",
            "sources": [{"filePath": str(file_path), "channels": [], "startNorm": start, "endNorm": end}],
        },
        service,
    )
    assert result_violation("region-peak", reply) is None
    return float(reply["peak"])  # type: ignore[arg-type]


def handle_export_wav_loop(command: dict, service: AnalysisService | None = None) -> dict[str, object]:
    return _dispatch({"cmd": "export-wav-loop", **command}, service)


def handle_release_track_detail(command: dict, service: AnalysisService | None = None) -> dict[str, object]:
    return _dispatch({"cmd": "release-track-detail", **command}, service)


def _write_sine_wav(path: Path, freq_hz: float = 440.0, seconds: float = 0.5, sr: int = 16000) -> None:
    t = np.linspace(0, seconds, int(seconds * sr), endpoint=False)
    samples = (0.5 * np.sin(2 * math.pi * freq_hz * t) * 32767).astype(np.int16)
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(samples.tobytes())


def _write_sine_flac(path: Path, freq_hz: float = 440.0, seconds: float = 0.5, sr: int = 16000) -> None:
    t = np.linspace(0, seconds, int(seconds * sr), endpoint=False)
    samples = (0.5 * np.sin(2 * math.pi * freq_hz * t)).astype(np.float32)
    sf.write(path, samples, sr, format="FLAC")


def _replies(out: str) -> list[dict[str, Any]]:
    """The request replies on ``out``, without the notifications around them."""
    return [message for message in map(json.loads, out.splitlines()) if "type" not in message]


class _ServerHandle:
    def __init__(self, proc: subprocess.Popen[str]) -> None:
        self.proc = proc
        self._next_id = 0

    def request(self, payload: dict, timeout: float = 30.0) -> dict:
        self._next_id += 1
        payload = {**payload, "requestId": f"r{self._next_id}"}
        assert self.proc.stdin is not None and self.proc.stdout is not None
        self.proc.stdin.write(json.dumps(payload) + "\n")
        self.proc.stdin.flush()
        deadline = time.monotonic() + timeout
        while time.monotonic() < deadline:
            line = self.proc.stdout.readline()
            if not line:
                continue
            msg = json.loads(line)
            if "type" in msg:
                continue
            if msg.get("requestId") == payload["requestId"]:
                return msg
        raise TimeoutError(f"no response for {payload['requestId']}")

    def close(self) -> None:
        try:
            if self.proc.stdin is not None:
                self.proc.stdin.close()
            self.proc.wait(timeout=5)
        except Exception:
            self.proc.kill()


@pytest.fixture(autouse=True)
def _no_heartbeat_thread(monkeypatch: pytest.MonkeyPatch) -> None:
    # An in-process main() would otherwise leave a daemon thread writing heartbeats to stdout for the session.
    import backend_server

    monkeypatch.setattr(backend_server, "_start_heartbeat", lambda: None)


@pytest.fixture
def server() -> _ServerHandle:
    proc = subprocess.Popen(
        [sys.executable, str(ROOT / "backend_server.py")],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        bufsize=1,
        env={**os.environ, "AWA_CACHE_MB": "64", "AWA_PERF_LOG": "0"},
    )
    assert proc.stdout is not None
    deadline = time.monotonic() + 30.0
    ready = False
    while time.monotonic() < deadline:
        line = proc.stdout.readline()
        if not line:
            continue
        msg = json.loads(line)
        if msg.get("type") == "ready":
            ready = True
            break
    if not ready:
        proc.kill()
        raise TimeoutError("server did not become ready")
    handle = _ServerHandle(proc)
    yield handle
    handle.close()


def test_analyze_round_trip(server: _ServerHandle, tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    resp = server.request({"cmd": "analyze", "filePath": str(wav)})
    assert "error" not in resp, resp
    assert result_violation("analyze", resp) is None, "the real analyze result must satisfy the shared schema"
    assert resp["fileName"] == "tone.wav"
    assert resp["channelCount"] == 1
    assert len(resp["channels"]) == 1
    assert "spectrogram" not in resp["channels"][0] and "waveform" not in resp["channels"][0]


def test_non_ascii_paths_survive_a_non_utf8_locale(tmp_path: Path) -> None:
    wav = tmp_path / "録音テイク.wav"
    _write_sine_wav(wav)
    # PYTHONIOENCODING stands in for a Windows code page such as cp932: the stdio streams start out in it.
    proc = subprocess.Popen(
        [sys.executable, str(ROOT / "backend_server.py")],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        env={**os.environ, "PYTHONIOENCODING": "latin-1", "AWA_PERF_LOG": "0"},
    )
    assert proc.stdin is not None and proc.stdout is not None
    try:
        request = json.dumps({"cmd": "analyze", "filePath": str(wav), "requestId": "r1"}, ensure_ascii=False)
        proc.stdin.write((request + "\n").encode("utf-8"))
        proc.stdin.flush()
        # stdin stays open until the reply: at EOF the backend drops what it has not answered.
        reply = next(
            message
            for message in (json.loads(line.decode("utf-8")) for line in proc.stdout)
            if message.get("requestId") == "r1" and "type" not in message
        )
    finally:
        proc.stdin.close()
        proc.wait(timeout=60)
    assert "error" not in reply, reply
    assert reply["fileName"] == "録音テイク.wav"


def test_analyze_round_trip_accepts_flac_from_supported_ui_formats(server: _ServerHandle, tmp_path: Path) -> None:
    flac = tmp_path / "tone.flac"
    _write_sine_flac(flac)
    resp = server.request({"cmd": "analyze", "filePath": str(flac)})
    assert "error" not in resp, resp
    assert resp["fileName"] == "tone.flac"
    assert resp["channelCount"] == 1
    assert len(resp["channels"]) == 1
    assert "spectrogram" not in resp["channels"][0] and "waveform" not in resp["channels"][0]


def test_analyze_uses_engine_frame_under_resolved_path(monkeypatch, tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    reads = []
    original_read = wd.read

    def counted_read(path: Path, **kwargs: Any) -> wd.ChannelFrame:
        reads.append(path)
        return original_read(path, **kwargs)

    monkeypatch.setattr(wd, "read", counted_read)

    resp = handle_analyze(
        {"filePath": str(wav.parent / "." / wav.name)},
        AnalysisService(engine),
    )

    assert resp["filePath"] == str(wav.resolve())
    assert list(engine._files) == [wav.resolve()]
    assert reads == [wav.resolve()]
    assert resp["channels"][0]["peakAbsolute"] == pytest.approx(0.5, abs=0.01)


def test_track_answers_keep_the_stft_of_the_requested_file(tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)

    resp = handle_track_answers(
        {"filePath": str(wav), "stftOptions": {"nFft": 256, "overlapPercent": 50, "window": "hann"}}
    )

    assert resp["filePath"] == str(wav)
    assert (resp["windowSize"], resp["hopSize"]) == (256, 128)
    image = row_image(resp)
    assert image.values.shape[0] == 129 and image.values.shape[1] > 0


def test_a_regions_peak_uses_the_same_pcm_scale_as_analysis(tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav, seconds=1.0)

    overview = handle_analyze({"filePath": str(wav)})["channels"][0]["peakAbsolute"]
    peak = region_peak(wav, 0.25, 0.75)

    assert peak == pytest.approx(overview, rel=0.05)
    assert peak == pytest.approx(0.5, abs=0.01)


@pytest.mark.parametrize("spike", [250, 500])
def test_a_regions_peak_takes_the_samples_on_both_ends_of_the_region(tmp_path: Path, spike: int) -> None:
    audio = tmp_path / "spike.wav"
    samples = np.full(1000, 0.125, dtype=np.float32)
    samples[spike] = 0.75
    sf.write(audio, samples, 8000, subtype="FLOAT")
    fix = "Rule: a sample on an end of the region is inside it. Fix: AnalysisService.region_peak in analysis_service.py"
    # The region from sample 250 to sample 500.
    assert region_peak(audio, 0.25, 0.5) == pytest.approx(0.75), fix
    # One sample inside either end (samples 251 to 499), the spike is not reached.
    assert region_peak(audio, 0.251, 0.499) == pytest.approx(0.125), fix


def test_a_regions_peak_does_not_reread_cached_audio(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav, seconds=2.0)
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    reads = 0
    original_read = wd.read

    def counted_read(path: Path, **kwargs: Any) -> wd.ChannelFrame:
        nonlocal reads
        reads += 1
        return original_read(path, **kwargs)

    monkeypatch.setattr(wd, "read", counted_read)
    service = AnalysisService(engine)
    service.analyze(wav)
    assert reads == 1
    assert region_peak(wav, 0.25, 0.3, service) > 0
    assert reads == 1


def test_a_regions_peak_matches_non_wav_overview_scale(tmp_path: Path) -> None:
    audio = tmp_path / "tone.flac"
    _write_sine_flac(audio, seconds=1.0)
    overview = handle_analyze({"filePath": str(audio)})["channels"][0]["peakAbsolute"]
    assert region_peak(audio, 0.25, 0.75) == pytest.approx(overview, rel=0.05)


def test_a_regions_peak_matches_unsigned_8_bit_wav_overview_scale(tmp_path: Path) -> None:
    audio = tmp_path / "tone-u8.wav"
    sample_rate = 8000
    time_axis = np.arange(sample_rate, dtype=np.float64) / sample_rate
    samples = np.rint(128 + 64 * np.sin(2 * math.pi * 440 * time_axis)).astype(np.uint8)
    with wave.open(str(audio), "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(1)
        output.setframerate(sample_rate)
        output.writeframes(samples.tobytes())

    overview = handle_analyze({"filePath": str(audio)})["channels"][0]["peakAbsolute"]
    assert region_peak(audio, 0.25, 0.75) == pytest.approx(overview, rel=0.01)


def test_spectrum_slice_matches_the_rows_stft_shape_and_peak(tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    opts = {"nFft": 256, "overlapPercent": 50, "window": "hann"}
    image = row_image(handle_track_answers({"filePath": str(wav), "stftOptions": opts}))

    cursor_norm = 0.5
    resp = handle_cursor_lines(
        {
            "filePath": str(wav),
            "cursorNorm": cursor_norm,
            "stftOptions": opts,
        }
    )
    centre = (resp["windowStartNorm"] + resp["windowEndNorm"]) / 2 * image.x_limits[1]
    expected_row = image.values[:, int(np.argmin(np.abs(image.xs - centre)))]
    assert resp["frequencyBins"] == image.values.shape[0]
    assert resp["maxFrequencyHz"] == pytest.approx(float(image.ys[-1]))
    channel = resp["channels"][0]
    assert int(np.argmax(channel["values"])) == int(np.argmax(expected_row))
    assert abs(max(channel["values"]) - float(np.max(expected_row))) < 1.0


@pytest.mark.parametrize(("cursor_norm", "expected_start"), [(0.0, 0), (1.0, 8000 - 256)])
def test_spectrum_slice_window_stays_inside_the_file_at_the_ends(
    tmp_path: Path, cursor_norm: float, expected_start: int
) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    opts = {"nFft": 256, "overlapPercent": 50, "window": "hann"}
    resp = handle_cursor_lines({"filePath": str(wav), "cursorNorm": cursor_norm, "stftOptions": opts})
    assert resp["windowStartNorm"] * 8000 == pytest.approx(expected_start)
    assert resp["windowEndNorm"] * 8000 == pytest.approx(expected_start + 256)


@pytest.mark.parametrize("cached_detail", [False, True])
def test_spectrum_slice_reports_the_transformed_window(tmp_path: Path, cached_detail: bool) -> None:
    sample_count, impulse_at = 8000, 3200
    samples = np.zeros(sample_count, dtype=np.int16)
    samples[impulse_at] = 16000
    wav = tmp_path / "impulse.wav"
    with wave.open(str(wav), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(samples.tobytes())
    opts = {"nFft": 256, "overlapPercent": 50, "window": "boxcar"}
    service = AnalysisService(AnalysisEngine(cache_limit_bytes=10_000_000))
    if cached_detail:
        handle_track_answers({"filePath": str(wav), "stftOptions": opts}, service)

    def slice_at(sample: int) -> dict:
        command = {"filePath": str(wav), "cursorNorm": sample / sample_count, "stftOptions": opts}
        resp = handle_cursor_lines(command, service)
        assert resp["window"] == "boxcar"
        assert (resp["windowEndNorm"] - resp["windowStartNorm"]) * sample_count == pytest.approx(256)
        return resp

    def covers_impulse(resp: dict) -> bool:
        return resp["windowStartNorm"] * sample_count <= impulse_at < resp["windowEndNorm"] * sample_count

    # The reported span must be the samples the FFT saw: the impulse shows up exactly when the span covers it.
    for cursor_sample in (2900, 3000, 3200, 3400, 6000):
        resp = slice_at(cursor_sample)
        heard = max(resp["channels"][0]["values"]) > -100.0
        assert heard == covers_impulse(resp)
    assert covers_impulse(slice_at(impulse_at))


def test_spectrum_slice_window_includes_fft_padding_past_a_short_file(tmp_path: Path) -> None:
    wav = tmp_path / "short.wav"
    _write_sine_wav(wav, seconds=200 / 16000)
    resp = handle_cursor_lines(
        {"filePath": str(wav), "cursorNorm": 0.5, "stftOptions": {"nFft": 256, "overlapPercent": 50, "window": "hann"}}
    )
    assert resp["windowStartNorm"] == 0
    assert resp["windowEndNorm"] * 200 == pytest.approx(256)


@pytest.mark.parametrize("cursor_norm", [-1.0, 0.0, 1.0, 2.0])
def test_spectrum_slice_clamps_cursor_to_cached_stft_bounds(tmp_path: Path, cursor_norm: float) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    response = handle_cursor_lines(
        {
            "filePath": str(wav),
            "cursorNorm": cursor_norm,
            "stftOptions": {"nFft": 256, "overlapPercent": 50, "window": "hann"},
        }
    )
    assert response["frequencyBins"] > 0
    assert all(np.isfinite(response["channels"][0]["values"]))


def test_spectrum_slice_does_not_build_the_rows_answers(monkeypatch, tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    service = AnalysisService(AnalysisEngine(cache_limit_bytes=10_000_000))

    def fail_track_answers(*_args: object, **_kwargs: object) -> dict:
        raise AssertionError("spectrum slice must not compute the row's answers")

    monkeypatch.setattr(service, "track_answers", fail_track_answers)
    resp = handle_cursor_lines(
        {
            "filePath": str(wav),
            "cursorNorm": 0.5,
            "stftOptions": {"nFft": 256, "overlapPercent": 50, "window": "hann"},
        },
        service,
    )

    assert resp["frequencyBins"] > 0
    assert len(resp["channels"][0]["values"]) == resp["frequencyBins"]


@pytest.mark.parametrize("cached_detail", [False, True])
def test_spectrum_slice_window_steps_with_the_stft_frames(tmp_path: Path, cached_detail: bool) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    n_samples = 8000
    opts = {"nFft": 256, "overlapPercent": 0, "window": "hann"}
    service = AnalysisService(AnalysisEngine(cache_limit_bytes=10_000_000))
    if cached_detail:
        handle_track_answers({"filePath": str(wav), "stftOptions": opts}, service)

    # Cursors between two frame centres get the nearer frame's window, so nearby cursors share one window.
    for cursor_sample, center in ((4000, 4096), (4001, 4096), (4050, 4096), (4500, 4608)):
        command = {"filePath": str(wav), "cursorNorm": cursor_sample / n_samples, "stftOptions": opts}
        resp = handle_cursor_lines(command, service)
        assert resp["windowStartNorm"] * n_samples == pytest.approx(center - 128)
        assert resp["windowEndNorm"] * n_samples == pytest.approx(center + 128)
        assert handle_cursor_lines(command, service)["channels"] == resp["channels"]


@pytest.mark.parametrize(
    ("bands_per_octave", "sr", "first", "last", "peak"),
    [
        (1, 8000, 31.5, 2000.0, 1000.0),
        (3, 8000, 20.0, 3150.0, 1000.0),
        (1, 16000, 31.5, 4000.0, 1000.0),
        (3, 16000, 20.0, 6300.0, 1000.0),
        (1, 44100, 31.5, 8000.0, 1000.0),
        (3, 48000, 20.0, 20000.0, 1000.0),
    ],
)
def test_spectrum_slice_octave_bands_level_the_cursor_samples(
    tmp_path: Path, bands_per_octave: int, sr: int, first: float, last: float, peak: float
) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav, freq_hz=1000.0, sr=sr)
    opts = {"nFft": 4096, "overlapPercent": 75, "window": "hann"}
    command = {"filePath": str(wav), "cursorNorm": 0.5, "stftOptions": opts, "bandsPerOctave": bands_per_octave}
    service = AnalysisService(AnalysisEngine(cache_limit_bytes=10_000_000))
    resp = handle_cursor_lines(command, service)
    centers = resp["bandCentersHz"]
    assert (centers[0], centers[-1]) == (first, last)
    assert resp["frequencyBins"] == len(centers) == len(resp["channels"][0]["values"])
    # Every sample rate shares one axis, and the band filters see the samples unwindowed.
    # The lowest band's lower edge: 31.5 Hz octave, or the 20 Hz third octave (wandas 0.10 computes it).
    assert resp["minFrequencyHz"] == pytest.approx(22.39 if bands_per_octave == 1 else 17.78, abs=0.01)
    assert resp["maxFrequencyHz"] == pytest.approx(22387.2, abs=0.1)
    assert resp["window"] == "boxcar"
    # The bands' levels are in the channel's own unit and reference (uncalibrated: full scale).
    assert resp["channels"][0]["level"] == {"unit": "FS", "ref": 1.0, "label": "dBFS"}
    values = resp["channels"][0]["values"]
    assert centers[int(np.argmax(values))] == peak
    # A 0.5 amplitude sine has an RMS level of 20*log10(0.5/sqrt(2)) dBFS.
    assert max(values) == pytest.approx(-9.03, abs=0.5)
    assert handle_cursor_lines(command, service)["channels"] == resp["channels"]
    fft = handle_cursor_lines({key: value for key, value in command.items() if key != "bandsPerOctave"}, service)
    assert "bandCentersHz" not in fft and fft["window"] == "hann"


@pytest.mark.parametrize(("bands_per_octave", "freq_hz"), [(1, 31.5), (3, 25.0)])
def test_spectrum_slice_octave_bands_lengthen_short_windows_for_the_lowest_band(
    tmp_path: Path, bands_per_octave: int, freq_hz: float
) -> None:
    wav = tmp_path / "low.wav"
    sr = 48000
    _write_sine_wav(wav, freq_hz=freq_hz, seconds=4.0, sr=sr)
    opts = {"nFft": 1024, "overlapPercent": 75, "window": "hann"}
    command = {"filePath": str(wav), "cursorNorm": 0.5, "stftOptions": opts, "bandsPerOctave": bands_per_octave}
    resp = handle_cursor_lines(command, AnalysisService(AnalysisEngine(cache_limit_bytes=10_000_000)))

    # 1024 samples are 21 ms, under one period of the lowest band, so the slice grows to fit it.
    span_s = (resp["windowEndNorm"] - resp["windowStartNorm"]) * 4.0
    assert span_s > 0.4
    assert resp["windowStartNorm"] + resp["windowEndNorm"] == pytest.approx(1.0, abs=1e-4)
    values = resp["channels"][0]["values"]
    assert resp["bandCentersHz"][int(np.argmax(values))] == freq_hz
    assert max(values) == pytest.approx(-9.03, abs=0.6)


@pytest.mark.parametrize("bands_per_octave", [1, 3])
def test_spectrum_slice_octave_bands_level_clips_shorter_than_the_decimator(
    tmp_path: Path, bands_per_octave: int
) -> None:
    wav = tmp_path / "click.wav"
    _write_sine_wav(wav, freq_hz=1000.0, seconds=20 / 48000, sr=48000)
    command = {"filePath": str(wav), "cursorNorm": 0.5, "bandsPerOctave": bands_per_octave}
    resp = handle_cursor_lines(command, AnalysisService(AnalysisEngine(cache_limit_bytes=10_000_000)))
    assert (resp["windowStartNorm"], resp["windowEndNorm"]) == (0.0, 1.0)
    values = resp["channels"][0]["values"]
    assert len(values) == len(resp["bandCentersHz"]) and all(math.isfinite(value) for value in values)


def test_spectrum_slice_rejects_other_band_counts(tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    with pytest.raises(backend_errors.InputError):
        validate_request(
            {
                "cmd": "cursor-answers",
                "requestId": "r",
                "filePath": str(wav),
                "cursorNorm": 0.5,
                "bandsPerOctave": 6,
            }
        )


def test_spectrum_slice_builds_the_whole_stft_once_for_its_level_axis_not_at_every_cursor(
    monkeypatch, tmp_path: Path
) -> None:
    # The line at the cursor is one window's FFT (or a column of an STFT kept already). The whole file's STFT is built
    # once, for the whole recording's level extent the cursor spectrum's level axis is of (#1062), never again as the
    # cursor moves.
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    service = AnalysisService(engine)
    built: list[object] = []
    whole = engine.get_spectrogram

    def counted_get_spectrogram(*args: Any, **kwargs: Any) -> wd.SpectrogramFrame:
        built.append(args)
        return whole(*args, **kwargs)

    monkeypatch.setattr(engine, "get_spectrogram", counted_get_spectrogram)
    for cursor in (0.3, 0.5, 0.7):
        response = handle_cursor_lines(
            {
                "filePath": str(wav),
                "cursorNorm": cursor,
                "stftOptions": {"nFft": 256, "overlapPercent": 50, "window": "hann"},
            },
            service,
        )
        assert response["frequencyBins"] > 0
        assert all("extent" in channel for channel in response["channels"])
    assert len(built) == 1, built


def test_spectrum_slice_batches_all_channels(tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    t = np.linspace(0, 0.5, 8000, endpoint=False)
    left = (0.5 * np.sin(2 * math.pi * 440.0 * t) * 32767).astype(np.int16)
    right = (0.5 * np.sin(2 * math.pi * 880.0 * t) * 32767).astype(np.int16)
    stereo = np.column_stack([left, right])
    with wave.open(str(wav), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(stereo.tobytes())
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    service = AnalysisService(engine)
    command = {
        "filePath": str(wav),
        "cursorNorm": 0.5,
        "stftOptions": {"nFft": 256, "overlapPercent": 50, "window": "hann"},
    }
    response = handle_cursor_lines(command, service)

    assert [channel["channelIndex"] for channel in response["channels"]] == [0, 1]
    assert np.argmax(response["channels"][0]["values"]) != np.argmax(response["channels"][1]["values"])
    cached = engine.get_file(wav)
    assert len(cached.spectrum_slices) == 1
    assert handle_cursor_lines(command, service)["channels"] == response["channels"]
    assert len(cached.spectrum_slices) == 1
    revised = dict(command, analysisRevision=1)
    handle_cursor_lines(revised, service)
    assert len(cached.spectrum_slices) == 2


def test_engine_keeps_materialized_wandas_frame(tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)

    entry = AnalysisEngine(cache_limit_bytes=10_000_000).get_file(wav)

    assert isinstance(entry.frame, wd.ChannelFrame)
    assert entry.frame.sampling_rate == 16000
    assert entry.frame.n_samples == 8000
    expected = entry.frame.data.copy()
    wav.unlink()
    np.testing.assert_array_equal(entry.frame.data, expected)


def test_engine_counts_compact_wandas_cache_storage(tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)

    entry = engine.get_file(wav)
    spectrogram = engine.get_spectrogram(wav, 256, 128, "hann")
    _cached, _analysis_frame, resolved = engine.get_analysis(wav)
    key = (resolved.signature, 256, 128, "hann")

    assert entry.frame_nbytes == int(np.prod(entry.frame.shape)) * np.dtype("float32").itemsize
    # The STFT is kept in complex128: its cells are read as numbers (the lane's readout).
    assert entry.spectrogram_nbytes[key] == int(np.prod(spectrogram.shape)) * np.dtype("complex128").itemsize
    assert entry.nbytes == entry.frame_nbytes + entry.spectrogram_nbytes[key]


def test_engine_reuses_cached_source_peaks_for_calibration(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    from services import calibration_profile

    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    entry = engine.get_file(wav)
    profile = {
        "schemaVersion": 1,
        "channels": [
            {
                "channelIndex": 0,
                "expectedLabel": str(entry.frame.labels[0]),
                "status": "calibrated",
                "source": "manual",
                "factor": 2.0,
                "unit": "Pa",
                "referenceValue": 2e-5,
            }
        ],
    }

    monkeypatch.setattr(
        calibration_profile,
        "source_channel_peaks",
        lambda _frame: (_ for _ in ()).throw(AssertionError("source peaks must be cached")),
    )

    engine.get_analysis(wav, profile)


def test_engine_caches_file_frame_once(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    cache_calls = 0
    original_cache = wd.ChannelFrame.cache

    def counted_cache(self: wd.ChannelFrame) -> wd.ChannelFrame:
        nonlocal cache_calls
        cache_calls += 1
        return original_cache(self)

    monkeypatch.setattr(wd.ChannelFrame, "cache", counted_cache)
    first = engine.get_file(wav)

    assert engine.get_file(wav) is first
    assert cache_calls == 1


def test_region_peak_round_trip(server: _ServerHandle, tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    resp = server.request(
        {"cmd": "region-peak", "sources": [{"filePath": str(wav), "channels": [], "startNorm": 0.2, "endNorm": 0.6}]}
    )
    assert "error" not in resp, resp
    assert 0.0 < resp["peak"] <= 1.0
    assert result_violation("region-peak", resp) is None, "the real result must satisfy the shared schema"


def test_error_codes_match_the_shared_protocol_fixture() -> None:
    codes = {
        backend_errors.INPUT_ERROR,
        backend_errors.STALE_CALIBRATION,
        backend_errors.STALE_SOURCE,
        backend_errors.INTERNAL_ERROR,
    }
    assert codes == set(PROTOCOL_FIXTURES["errorCodes"])
    assert codes == set(DEFINITIONS["BackendErrorPayload"]["properties"]["code"]["enum"])


def test_error_kinds_match_the_shared_protocol_schema() -> None:
    kinds = {
        backend_errors.ANALYSIS_SETTINGS,
        backend_errors.UNREADABLE_FILE,
        backend_errors.OUT_OF_MEMORY,
        backend_errors.INVALID_INPUT,
        backend_errors.ANALYSIS_FAILED,
        backend_errors.NOT_DOWNLOADED,
    }
    assert kinds == set(PROTOCOL_FIXTURES["errorKinds"])
    assert kinds == set(DEFINITIONS["BackendErrorPayload"]["properties"]["kind"]["enum"])


def _write_samples(path: Path, count: int, rate: int = 8000) -> None:
    sf.write(path, np.sin(np.arange(count) / 3.0) * 0.1, rate)


def _error_reply(command: dict) -> dict[str, str]:
    with pytest.raises(Exception) as raised:
        _dispatch(command)
    return backend_errors.error_payload(raised.value)


def _replayed(recipe: dict, **inputs: Path) -> object:
    """The Recipe's output on these files, computed, as the step bar replays it on each recording."""
    frames = {name: wd.read_wav(str(path)) for name, path in inputs.items()}
    result = wd.pipeline.RecipePlan.from_dict(recipe).apply(frames)
    np.asarray(result.data)
    return result


def _recipe_error(recipe: dict, **inputs: Path) -> dict[str, str]:
    with pytest.raises(Exception) as raised:
        _replayed(recipe, **inputs)
    return backend_errors.error_payload(raised.value)


def test_a_recipe_stft_longer_than_the_file_is_an_analysis_settings_error(tmp_path: Path, make_recipe) -> None:
    short = tmp_path / "short.wav"
    _write_samples(short, 40)
    recipe = make_recipe(lambda signal: signal.stft(n_fft=128, hop_length=32))

    error = _recipe_error(recipe, signal=short)

    assert error["kind"] == "analysis-settings", error
    assert "Parameter n must be >= ceil(m_num/2)" in error["message"], "the library's text stays as the detail"
    assert first_violation(DEFINITIONS["BackendErrorPayload"], error) is None


def test_a_spectrogram_window_longer_than_the_file_is_said_in_the_rows_reply_not_an_error(tmp_path: Path) -> None:
    # (Until the rows said why a lane draws nothing, this was an analysis-settings error, and the waveform went
    # with it. The kind is still what a Recipe's step too long for its file answers: the test above.)
    short = tmp_path / "short.wav"
    _write_samples(short, 1000)

    reply = _dispatch(
        {
            "cmd": "track-answers",
            "requestId": "d",
            "filePath": str(short),
            "stftOptions": {"nFft": 4096, "overlapPercent": 50, "window": "hann"},
        }
    )

    assert reply["noLevels"] == "too-short"
    assert all("signal" in channel and "image" not in channel for channel in reply["channels"])


def test_missing_and_undecodable_files_are_unreadable_file_errors(tmp_path: Path) -> None:
    corrupt = tmp_path / "corrupt.wav"
    corrupt.write_text("not audio", encoding="utf-8")

    missing = _error_reply({"cmd": "analyze", "requestId": "m", "filePath": str(tmp_path / "missing.wav")})
    undecodable = _error_reply({"cmd": "analyze", "requestId": "c", "filePath": str(corrupt)})

    assert missing["kind"] == "unreadable-file" and missing["code"] == "input-error"
    assert missing["message"].startswith("Audio file not found")
    assert undecodable["kind"] == "unreadable-file", undecodable
    assert "Format not recognised" in undecodable["message"]


def test_a_failed_wav_write_of_a_readable_file_is_not_an_unreadable_file_error(tmp_path: Path) -> None:
    wide = tmp_path / "wide.csv"
    rows = [",".join(["time", *(f"c{index}" for index in range(1100))])]
    rows += [",".join([f"{row / 8000:.6f}", *(["0.1"] * 1100)]) for row in range(200)]
    wide.write_text("\n".join(rows) + "\n", encoding="utf-8")
    service = AnalysisService(AnalysisEngine(cache_limit_bytes=64 * 1024 * 1024))
    assert "error" not in _dispatch({"cmd": "analyze", "requestId": "a", "filePath": str(wide)}, service)

    with pytest.raises(Exception) as raised:
        _dispatch(
            {"cmd": "export-wav-loop", "requestId": "e", "filePath": str(wide), "startNorm": 0, "endNorm": 1}, service
        )

    assert backend_errors.error_payload(raised.value)["kind"] == "analysis-failed", raised.value
    with pytest.raises(OverflowError) as overflow:
        sf.write(io.BytesIO(), np.zeros((10, 2)), 3_000_000_000, format="WAV")
    assert backend_errors.error_payload(overflow.value)["kind"] == "analysis-failed"


def _short_recording(tmp_path: Path, name: str, channels: int = 1) -> Path:
    path = tmp_path / name
    sf.write(path, np.random.default_rng(0).normal(size=(1000, channels)) * 0.1, 48000)
    return path


def test_the_apps_spectrum_and_transfer_recipes_on_a_file_shorter_than_their_window_are_settings_errors(
    tmp_path: Path,
) -> None:
    from services.recipe_builder import RecipeSource, spectrum_recipe, transfer_recipe

    mono = _short_recording(tmp_path, "mono.wav")
    stereo = _short_recording(tmp_path, "stereo.wav", channels=2)
    spectrum = spectrum_recipe(RecipeSource(1, 48000.0), n_fft=4096, hop_length=1024, window="hann")
    transfer = transfer_recipe([RecipeSource(2, 48000.0)], 0, [(0, 1)], n_fft=4096, hop_length=1024, window="hann")

    for recipe, inputs in ((spectrum, {"signal": mono}), (transfer, {"reference": stereo})):
        error = _recipe_error(recipe, **inputs)
        assert error["kind"] == "analysis-settings", error
        assert "n_fft" in error["message"]


@pytest.mark.parametrize(
    "operation",
    [
        pytest.param(lambda frame: frame.welch(n_fft=4096, hop_length=1024), id="welch"),
        pytest.param(lambda frame: frame.csd(n_fft=4096, hop_length=1024), id="csd"),
        pytest.param(lambda frame: frame.coherence(n_fft=4096, hop_length=1024), id="coherence"),
        pytest.param(lambda frame: frame[:, :8].low_pass_filter(cutoff=1000), id="filter-shorter-than-padlen"),
        pytest.param(lambda frame: frame.stft(n_fft=256, hop_length=64, window="nope"), id="unknown-window"),
    ],
)
def test_scipy_parameter_checks_on_a_short_signal_are_settings_errors(operation) -> None:
    frame = wd.from_numpy(np.random.default_rng(0).normal(size=(2, 1000)), sampling_rate=48000)

    with pytest.raises(ValueError) as raised:
        np.asarray(operation(frame).data)

    assert backend_errors.error_payload(raised.value)["kind"] == "analysis-settings", raised.value


_BUNDLED_RECIPES = Path(__file__).resolve().parent / "recipes"


@pytest.mark.parametrize("name", ["roughness", "roughness-heatmap"])
def test_a_bundled_roughness_recipe_on_a_file_shorter_than_its_window_is_a_settings_error(
    tmp_path: Path, name: str
) -> None:
    # Daniel-Weber roughness analyses 200 ms windows: int(0.2 * 48000) = 9600 samples at 48 kHz (#525).
    recipe = json.loads((_BUNDLED_RECIPES / f"{name}.recipe.json").read_text(encoding="utf-8"))
    short = _short_recording(tmp_path, "short.wav")
    window = tmp_path / "window.wav"
    sf.write(window, np.random.default_rng(0).normal(size=9600) * 0.1, 48000)

    error = _recipe_error(recipe, signal=short)

    assert error["kind"] == "analysis-settings", error
    assert "FFT data points" in error["message"], "the library's text stays as the detail"
    _replayed(recipe, signal=window)  # a file as long as one window still runs


def test_a_numpy_fft_error_outside_a_psychoacoustic_operation_stays_a_fault() -> None:
    with pytest.raises(ValueError) as raised:
        np.fft.fft(np.zeros(4), n=0)

    assert backend_errors.error_payload(raised.value)["kind"] == "analysis-failed"


def test_a_recipe_filter_cutoff_above_the_files_nyquist_is_an_analysis_settings_error(tmp_path: Path) -> None:
    low_rate = tmp_path / "16k.wav"
    _write_samples(low_rate, 16000, rate=16000)
    stand_in = wd.from_numpy(np.zeros((1, 48000)), sampling_rate=48000, ch_labels=["signal0"])
    recipe = wd.pipeline.RecipePlan.from_frame(
        stand_in.low_pass_filter(cutoff=20000), input_names=("signal",)
    ).to_dict()

    error = _recipe_error(recipe, signal=low_rate)

    assert error["kind"] == "analysis-settings", error
    assert "Cutoff frequency" in error["message"]


@pytest.mark.parametrize(
    ("error", "code", "kind"),
    [
        (MemoryError(), "internal-error", "out-of-memory"),
        (backend_errors.MemoryBudgetError("over budget"), "input-error", "out-of-memory"),
        (backend_errors.InputError("bandsPerOctave must be 1 or 3"), "input-error", "invalid-input"),
        (backend_errors.StaleCalibrationError("label mismatch"), "stale-calibration", "invalid-input"),
        (ValueError("Out of range float values"), "internal-error", "analysis-failed"),
        (KeyError("file"), "internal-error", "analysis-failed"),
    ],
)
def test_error_payload_kinds(error: BaseException, code: str, kind: str) -> None:
    payload = backend_errors.error_payload(error)

    assert (payload["code"], payload["kind"]) == (code, kind)


def test_a_wrapped_library_error_keeps_its_kind_through_the_raise_from_chain() -> None:
    frame = wd.from_numpy(np.zeros((1, 40)), sampling_rate=8000)
    with pytest.raises(ValueError) as raised:
        frame.stft(n_fft=128, hop_length=32)
    try:
        try:
            raise RuntimeError(str(raised.value)) from raised.value
        except RuntimeError as wrapped:
            raise backend_errors.InputError(f"recipe error: {wrapped}") from wrapped
    except backend_errors.InputError as outer:
        assert backend_errors.error_payload(outer)["kind"] == "analysis-settings"
    # An InputError the code wrote itself is not reclassified by an unrelated error it was raised while handling.
    try:
        try:
            raise MemoryError
        except MemoryError:
            raise backend_errors.InputError("invalid request field 'cmd'") from None
    except backend_errors.InputError as unrelated:
        assert backend_errors.error_payload(unrelated)["kind"] == "invalid-input"


def test_unknown_cmd_returns_error(server: _ServerHandle) -> None:
    resp = server.request({"cmd": "nope"})
    assert resp["error"]["code"] == "input-error"
    assert "nope" in resp["error"]["message"]


@pytest.mark.parametrize(
    "payload",
    [pytest.param(case["request"], id=case["command"]) for case in PROTOCOL_FIXTURES["validRequests"]],
)
def test_validate_request_accepts_every_command_payload(payload: dict) -> None:
    assert validate_request(payload) is payload


@pytest.mark.parametrize(
    ("payload", "message"),
    [(case["request"], case["errorField"]) for case in PROTOCOL_FIXTURES["invalidRequests"]],
)
def test_validate_request_rejects_invalid_payloads(payload: object, message: str) -> None:
    with pytest.raises(ValueError, match=message):
        validate_request(payload)


def test_validate_request_rejects_non_finite_numbers() -> None:
    payload = {
        "cmd": "export-wav-loop",
        "requestId": "r1",
        "filePath": "tone.wav",
        "startNorm": float("nan"),
        "endNorm": 1.0,
    }

    with pytest.raises(ValueError, match="startNorm"):
        validate_request(payload)


def test_invalid_payload_returns_deterministic_error_response(server: _ServerHandle) -> None:
    response = server.request({"cmd": "export-wav-loop", "filePath": "tone.wav", "startNorm": 0.0, "endNorm": "end"})

    assert response["requestId"] == "r1"
    assert first_violation(DEFINITIONS["BackendErrorPayload"], response["error"]) is None
    assert response["error"]["code"] == "input-error"
    assert "endNorm" in response["error"]["message"]


def test_dispatch_uses_injected_service_without_creating_an_engine() -> None:
    class FakeService:
        def analyze(self, file_path: str, **options: object) -> dict[str, object]:
            return {"filePath": file_path, "options": options}

    result = dispatch(
        {"cmd": "analyze", "filePath": "/tmp/tone.wav"},
        FakeService(),  # type: ignore[arg-type]
    )

    assert result == {
        "filePath": "/tmp/tone.wav",
        "options": {"stft_options": None, "calibration_profile": None, "analysis_revision": 0},
    }


def test_default_service_loader_reports_startup_phases(monkeypatch: pytest.MonkeyPatch) -> None:
    import backend_server

    phases: list[str] = []

    class FakeEngine:
        pass

    class FakeService:
        def __init__(self, engine: object) -> None:
            self.engine = engine

    modules = {
        "services.analysis_engine": type("EngineModule", (), {"AnalysisEngine": FakeEngine}),
        "services.analysis_service": type("ServiceModule", (), {"AnalysisService": FakeService}),
    }
    monkeypatch.setattr(backend_server.importlib, "import_module", modules.__getitem__)
    monkeypatch.setattr(backend_server, "perf_log", lambda phase, _started, **_extra: phases.append(phase))

    service = backend_server._load_default_service()

    assert isinstance(service, FakeService)
    assert isinstance(service.engine, FakeEngine)
    assert phases == [
        "startup_import_analysis_engine",
        "startup_import_analysis_service",
        "startup_create_service",
    ]


def test_non_finite_response_becomes_request_error(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    class FakeService:
        def analyze(self, _file_path: str, **_options: object) -> dict[str, object]:
            return {"rms": math.inf}

    request = {"cmd": "analyze", "requestId": "r1", "filePath": "/tmp/tone.wav"}
    monkeypatch.setattr(sys, "stdin", io.StringIO(json.dumps(request) + "\n"))

    main(FakeService(), drain=True)  # type: ignore[arg-type]

    lines = capsys.readouterr().out.splitlines()
    response = json.loads(lines[-1])
    assert response["requestId"] == "r1"
    assert "Out of range float values" in response["error"]["message"]
    assert response["error"]["code"] == "internal-error", "a non-finite result is a backend fault, not bad input"
    assert "Infinity" not in lines[-1]


def test_malformed_request_line_is_an_input_error(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    monkeypatch.setattr(sys, "stdin", io.StringIO("{not json\n"))

    main(object(), drain=True)  # type: ignore[arg-type]

    response = json.loads(capsys.readouterr().out.splitlines()[-1])
    assert response["error"]["code"] == "input-error"
    assert "not valid JSON" in response["error"]["message"]


def test_analyze_then_region_peak_share_cache(server: _ServerHandle, tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    server.request({"cmd": "analyze", "filePath": str(wav)})
    t = time.perf_counter()
    resp = server.request(
        {"cmd": "region-peak", "sources": [{"filePath": str(wav), "channels": [], "startNorm": 0.0, "endNorm": 1.0}]}
    )
    elapsed = time.perf_counter() - t
    assert "error" not in resp, resp
    assert elapsed < 1.0, f"a region's peak after analyze took {elapsed:.3f}s — cache likely not shared"


def test_heartbeat_loop_produces_heartbeat_json(monkeypatch: pytest.MonkeyPatch) -> None:
    """_heartbeat_loop sends valid heartbeat JSON."""
    import json as _json
    import time

    import backend_server

    original_sleep = time.sleep
    call_count = [0]

    def fast_sleep(s: float) -> None:
        call_count[0] += 1
        if call_count[0] > 2:
            raise SystemExit  # stop the loop
        original_sleep(0.001)

    monkeypatch.setattr(backend_server, "_HEARTBEAT_INTERVAL", 0.001)

    output = io.StringIO()
    monkeypatch.setattr(sys, "stdout", output)
    monkeypatch.setattr(time, "sleep", fast_sleep)

    import contextlib

    with contextlib.suppress(SystemExit):
        backend_server._heartbeat_loop()

    printed = output.getvalue().splitlines()
    assert len(printed) >= 1
    msg = _json.loads(str(printed[0]))
    assert first_violation(DEFINITIONS["BackendHeartbeatNotification"], msg) is None


def test_heartbeat_loop_emits_valid_json(monkeypatch):
    """_heartbeat_loop emits valid heartbeat JSON."""
    import contextlib
    import json as _json
    import time as _time

    import backend_server

    output = io.StringIO()
    monkeypatch.setattr(sys, "stdout", output)
    monkeypatch.setattr(backend_server, "_HEARTBEAT_INTERVAL", 0.001)

    call_count = [0]
    original_sleep = _time.sleep

    def fast_sleep(s: float) -> None:
        call_count[0] += 1
        if call_count[0] > 3:
            raise SystemExit
        original_sleep(0.001)

    monkeypatch.setattr(_time, "sleep", fast_sleep)

    with contextlib.suppress(SystemExit):
        backend_server._heartbeat_loop()

    printed = output.getvalue().splitlines()
    assert len(printed) >= 2
    for line in printed:
        msg = _json.loads(line)
        assert msg["type"] == "heartbeat"
        assert "ts" in msg


def test_export_wav_loop(tmp_path: Path) -> None:
    """export-wav-loop returns valid base64 WAV for the loop region."""
    # Create a 2-second 440Hz sine wave WAV
    sr = 44100
    n = int(sr * 2.0)
    samples = [int(32767 * math.sin(2 * math.pi * 440 * i / sr)) for i in range(n)]
    with wave.open(str(tmp_path / "tone.wav"), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(struct.pack("<" + "h" * n, *samples))

    result = handle_export_wav_loop(
        {
            "filePath": str(tmp_path / "tone.wav"),
            "startNorm": 0.25,
            "endNorm": 0.75,
        }
    )
    assert result_violation("export-wav-loop", result) is None
    raw = base64.b64decode(result["wavBase64"])
    with wave.open(io.BytesIO(raw)) as w:
        assert w.getnframes() > 0
        assert w.getframerate() == result["sampleRate"]
        exported = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
    assert np.max(np.abs(exported)) == pytest.approx(32767, rel=0.01)
    assert np.mean(np.abs(exported) >= 32760) < 0.1


def test_export_wav_loop_preserves_stereo_orientation(tmp_path: Path) -> None:
    wav = tmp_path / "stereo.wav"
    sample_rate = 16000
    time_axis = np.arange(sample_rate, dtype=np.float64) / sample_rate
    samples = np.column_stack(
        [
            0.25 * np.sin(2 * math.pi * 440 * time_axis),
            0.75 * np.sin(2 * math.pi * 880 * time_axis),
        ]
    )
    sf.write(wav, samples, sample_rate, subtype="PCM_16")

    result = handle_export_wav_loop({"filePath": str(wav), "startNorm": 0.25, "endNorm": 0.75})
    assert (result["startSeconds"], result["durationSeconds"]) == (0.25, 0.5)
    exported, exported_rate = sf.read(io.BytesIO(base64.b64decode(result["wavBase64"])), always_2d=True)

    assert exported_rate == sample_rate
    assert exported.shape == (sample_rate // 2, 2)
    assert np.max(np.abs(exported[:, 0])) == pytest.approx(0.25, abs=0.01)
    assert np.max(np.abs(exported[:, 1])) == pytest.approx(0.75, abs=0.01)


@pytest.mark.parametrize(("suffix", "format_name", "subtype"), [(".flac", "FLAC", "PCM_16"), (".wav", "WAV", "PCM_24")])
def test_export_wav_loop_preserves_normalized_level_across_source_formats(
    tmp_path: Path,
    suffix: str,
    format_name: str,
    subtype: str,
) -> None:
    audio = tmp_path / f"tone{suffix}"
    sample_rate = 16000
    time_axis = np.arange(sample_rate, dtype=np.float64) / sample_rate
    samples = 0.4 * np.sin(2 * math.pi * 440 * time_axis)
    sf.write(audio, samples, sample_rate, format=format_name, subtype=subtype)

    result = handle_export_wav_loop({"filePath": str(audio), "startNorm": 0.0, "endNorm": 1.0})
    exported, _ = sf.read(io.BytesIO(base64.b64decode(result["wavBase64"])))

    assert np.max(np.abs(exported)) == pytest.approx(0.4, abs=0.01)


def test_export_wav_loop_recenters_unsigned_8_bit_wav(tmp_path: Path) -> None:
    audio = tmp_path / "tone-u8.wav"
    sample_rate = 8000
    time_axis = np.arange(sample_rate, dtype=np.float64) / sample_rate
    samples = np.rint(128 + 64 * np.sin(2 * math.pi * 440 * time_axis)).astype(np.uint8)
    with wave.open(str(audio), "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(1)
        output.setframerate(sample_rate)
        output.writeframes(samples.tobytes())

    result = handle_export_wav_loop({"filePath": str(audio), "startNorm": 0.0, "endNorm": 1.0})
    exported, _ = sf.read(io.BytesIO(base64.b64decode(result["wavBase64"])))

    assert np.mean(exported) == pytest.approx(0.0, abs=0.01)
    assert np.max(np.abs(exported)) == pytest.approx(0.5, abs=0.02)


def test_export_wav_loop_keeps_values_past_full_scale_and_leaves_a_16_bit_source_as_it_was(tmp_path: Path) -> None:
    rate = 8000
    t = np.arange(rate) / rate
    rule = "Rule: a region is written with the values of its source (#1291). Fix: region_subtype in analysis_engine.py"

    def region(path: Path) -> tuple[np.ndarray, str]:
        result = handle_export_wav_loop({"filePath": str(path), "startNorm": 0.25, "endNorm": 0.75})
        payload = base64.b64decode(result["wavBase64"])
        with sf.SoundFile(io.BytesIO(payload)) as written:
            subtype = written.subtype
        return sf.read(io.BytesIO(payload), dtype="float32", always_2d=True)[0], subtype

    # A CSV of physical values: 10 m/s^2.
    csv_path = tmp_path / "sensor.csv"
    physical = 10 * np.sin(2 * math.pi * 50 * t)
    csv_path.write_text(
        "time,a\n" + "".join(f"{x!r},{y!r}\n" for x, y in zip(t.tolist(), physical.tolist(), strict=True))
    )
    samples, subtype = region(csv_path)
    assert subtype == "FLOAT", rule
    np.testing.assert_array_equal(samples[:, 0], physical[2000:6000].astype(np.float32), rule)

    loud = np.stack([2 * np.sin(2 * math.pi * 440 * t), 0.1 * t], axis=1).astype(np.float32)
    for name, source_format in (("float.wav", "FLOAT"), ("double.wav", "DOUBLE")):
        sf.write(tmp_path / name, loud, rate, subtype=source_format)
        samples, subtype = region(tmp_path / name)
        assert subtype == "FLOAT", rule
        np.testing.assert_array_equal(samples, loud[2000:6000], rule)

    # Finer than 16 bits: its own values too, not the nearest 16-bit ones.
    sf.write(tmp_path / "fine.wav", loud / 4, rate, subtype="PCM_24")
    np.testing.assert_array_equal(
        region(tmp_path / "fine.wav")[0], sf.read(tmp_path / "fine.wav", dtype="float32")[0][2000:6000]
    )

    # A 16-bit source: byte for byte the 16-bit file of the region's own samples.
    sf.write(tmp_path / "pcm.wav", loud / 4, rate, subtype="PCM_16")
    result = handle_export_wav_loop({"filePath": str(tmp_path / "pcm.wav"), "startNorm": 0.25, "endNorm": 0.75})
    same = io.BytesIO()
    sf.write(same, sf.read(tmp_path / "pcm.wav", dtype="int16")[0][2000:6000], rate, format="WAV", subtype="PCM_16")
    assert base64.b64decode(result["wavBase64"]) == same.getvalue()


def test_export_wav_loop_zero_frames_raises(tmp_path: Path) -> None:
    """export-wav-loop raises ValueError when the loop region produces 0 frames."""
    sr = 16000
    n = int(sr * 0.5)
    samples = [int(32767 * math.sin(2 * math.pi * 440 * i / sr)) for i in range(n)]
    wav_path = tmp_path / "short.wav"
    with wave.open(str(wav_path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(struct.pack("<" + "h" * n, *samples))

    import pytest as _pytest

    with _pytest.raises(ValueError, match="0 frames"):
        handle_export_wav_loop({"filePath": str(wav_path), "startNorm": 0.5, "endNorm": 0.3})


def test_lru_evicts_oldest_when_over_limit(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("services.analysis_engine.CachedAnalysis.nbytes", property(lambda _entry: 128))
    engine = AnalysisEngine(cache_limit_bytes=256)
    paths: list[Path] = []
    for i in range(4):
        p = tmp_path / f"t{i}.wav"
        _write_sine_wav(p, seconds=0.2, sr=16000)
        paths.append(p.resolve())
        engine.get_file(p)

    assert list(engine._files) == paths[-2:]
    assert engine.cache_bytes <= engine.cache_limit_bytes


def test_a_file_larger_than_the_cache_is_read_once(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    wav = tmp_path / "long.wav"
    _write_sine_wav(wav, seconds=2.0, sr=16000)
    engine = AnalysisEngine(cache_limit_bytes=1024)
    reads = 0
    original_read = wd.read

    def counted_read(path: Path, **kwargs: Any) -> wd.ChannelFrame:
        nonlocal reads
        reads += 1
        return original_read(path, **kwargs)

    monkeypatch.setattr(wd, "read", counted_read)
    for _ in range(3):
        engine.get_file(wav)
    engine.get_spectrogram(wav, 256, 128, "hann")

    assert reads == 1
    assert engine.is_cached(wav)
    assert engine.get_cached_spectrogram(wav, 256, 128, "hann") is None


def test_a_new_file_evicts_the_oversized_one(tmp_path: Path) -> None:
    first, second = tmp_path / "a.wav", tmp_path / "b.wav"
    _write_sine_wav(first, seconds=2.0, sr=16000)
    _write_sine_wav(second, seconds=2.0, sr=16000)
    engine = AnalysisEngine(cache_limit_bytes=1024)
    engine.get_file(first)
    engine.get_file(second)

    assert not engine.is_cached(first)
    assert engine.is_cached(second)


def test_engine_reuses_frames_and_stft_by_settings(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    calls = 0
    cache_calls = 0
    original_stft = wd.ChannelFrame.stft
    original_cache = wd.SpectrogramFrame.cache

    def counted_stft(self: wd.ChannelFrame, *args: object, **kwargs: object) -> wd.SpectrogramFrame:
        nonlocal calls
        calls += 1
        return original_stft(self, *args, **kwargs)

    def counted_cache(self: wd.SpectrogramFrame) -> wd.SpectrogramFrame:
        nonlocal cache_calls
        cache_calls += 1
        return original_cache(self)

    monkeypatch.setattr(wd.ChannelFrame, "stft", counted_stft)
    monkeypatch.setattr(wd.SpectrogramFrame, "cache", counted_cache)
    first_file = engine.get_file(wav)
    assert engine.get_file(wav) is first_file
    first_stft = engine.get_spectrogram(wav, 256, 128, "hann")
    assert engine.get_spectrogram(wav, 256, 128, "hann") is first_stft
    assert engine.get_spectrogram(wav, 512, 128, "hann") is not first_stft
    assert calls == 2
    assert cache_calls == 2


def test_engine_invalidates_file_and_stft_when_source_changes(tmp_path: Path) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav, seconds=0.5)
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    original = engine.get_file(wav)
    engine.get_spectrogram(wav, 256, 128, "hann")

    _write_sine_wav(wav, seconds=0.75)
    refreshed = engine.get_file(wav)

    assert refreshed is not original
    assert refreshed.frame.n_samples != original.frame.n_samples
    assert refreshed.spectrograms == {}


def test_cache_size_uses_stored_metadata_without_materializing_frames() -> None:
    class Unmaterialized:
        @property
        def data(self) -> object:
            raise AssertionError("cache sizing must not materialize wandas data")

    entry = CachedAnalysis(
        path=Path("tone.wav"),
        frame=Unmaterialized(),  # type: ignore[arg-type]
        identity=(1, 2),
        frame_nbytes=80,
        spectrograms={(256, 128, "hann"): Unmaterialized()},  # type: ignore[dict-item]
        spectrogram_nbytes={(256, 128, "hann"): 160},
    )
    assert entry.nbytes == 240


def test_release_track_detail_keeps_reusable_stft_and_file_frame(
    tmp_path: Path,
) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    service = AnalysisService(engine)
    cached = engine.get_file(wav)
    engine.get_spectrogram(wav, 256, 128, "hann")

    released = handle_release_track_detail({"filePath": str(wav)}, service)
    assert released == {}
    assert result_violation("release-track-detail", released) is None
    assert engine.get_file(wav) is cached
    assert cached.spectrograms


def test_backend_has_no_scipy_stft_implementation() -> None:
    source = (Path(__file__).parent / "backend_server.py").read_text(encoding="utf-8")
    assert "ShortTimeFFT" not in source
    assert "get_window" not in source


@pytest.mark.parametrize("setting", [None, "0", "1", "custom"])
def test_shared_perf_preserves_backend_default_and_disable_setting(setting):
    environment = dict(os.environ)
    environment.pop("AWA_PERF_LOG", None)
    if setting is not None:
        environment["AWA_PERF_LOG"] = setting
    result = subprocess.run(
        [
            sys.executable,
            "-c",
            "import time; from services.perf import perf_log; perf_log('probe', time.perf_counter(), channels=2)",
        ],
        cwd=ROOT,
        env=environment,
        capture_output=True,
        text=True,
        check=True,
    )
    assert result.stdout == ""
    if setting == "0":
        assert result.stderr == ""
    else:
        assert result.stderr.startswith("[perf] phase=probe ms=")
        assert result.stderr.endswith(" channels=2\n")


def test_heartbeat_and_large_responses_are_serialized(monkeypatch):
    import threading

    import backend_server

    output = io.StringIO()
    writes = []
    flushes = []
    # The two threads are made to meet, by events alone: the first response's write, after its first fragment, waits
    # until the heartbeat thread has come to emit, so that heartbeat is due while the response holds the stream. With
    # the lock in _emit it comes to the lock and waits there; without the lock its line lands inside the response.
    # Nothing here waits on the clock or yields to the scheduler: the test once yielded (sleep(0)) between some 800
    # fragments, and on a loaded Windows runner, where a yield can give up a whole scheduler quantum, that took longer
    # than the join bound. The heartbeat thread, waiting at the lock behind the responses, was left running then.
    response_started = threading.Event()
    heartbeat_came = threading.Event()
    stop = threading.Event()

    class Stopped(Exception):
        pass

    class FragmentingOutput:
        def write(self, value):
            if stop.is_set():
                raise Stopped
            writes.append(value)
            if '"heartbeat"' in value:
                heartbeat_came.set()
            for start in range(0, len(value), 127):
                output.write(value[start : start + 127])
                if '"requestId"' in value and start == 0 and not response_started.is_set():
                    response_started.set()
                    assert heartbeat_came.wait(timeout=10), "the heartbeat thread never came to emit"

        def flush(self):
            flushes.append(True)

    class ReportingLock:
        """_emit's lock, saying when the heartbeat thread comes to it."""

        def __init__(self, lock):
            self._lock = lock

        def __enter__(self):
            if threading.current_thread().name == "awa-test-heartbeat":
                heartbeat_came.set()
            return self._lock.__enter__()

        def __exit__(self, *exc_info):
            return self._lock.__exit__(*exc_info)

    heartbeats = 0

    class HeartbeatClock:
        """backend_server's time, its sleep the heartbeat's beat: 12 beats, the first once the response holds the
        stream. Only backend_server's own name is replaced: the time module stays as it is for every other thread."""

        def __getattr__(self, name):
            return getattr(time, name)

        def sleep(self, _interval):
            nonlocal heartbeats
            if heartbeats == 12 or stop.is_set():
                raise SystemExit
            heartbeats += 1
            if heartbeats == 1:
                assert response_started.wait(timeout=10), "the first response never started"

    # _emit writes to the private reply stream the process takes at start (backend_server._reply_stream).
    monkeypatch.setattr(backend_server, "_replies", FragmentingOutput())
    monkeypatch.setattr(backend_server, "_REPLIES_LOCK", ReportingLock(backend_server._REPLIES_LOCK))
    monkeypatch.setattr(backend_server, "time", HeartbeatClock())
    errors = []

    def heartbeat():
        try:
            backend_server._heartbeat_loop()
        except SystemExit:
            pass
        except Exception as error:
            errors.append(error)

    def responses():
        try:
            for index in range(8):
                backend_server._emit({"requestId": str(index), "samples": [index] * 4000, "label": "音声"})
        except Exception as error:
            errors.append(error)

    # Named as backend threads (conftest.py): none may outlive this test, nor write into another's stream.
    threads = [
        threading.Thread(target=heartbeat, name="awa-test-heartbeat"),
        threading.Thread(target=responses, name="awa-test-responses"),
    ]
    for thread in threads:
        thread.start()
    try:
        for thread in threads:
            thread.join(timeout=10)
        assert not [thread.name for thread in threads if thread.is_alive()]
    finally:
        # A thread still running when the test fails is told to stop, and is waited for: every wait above ends then.
        stop.set()
        response_started.set()
        heartbeat_came.set()
        for thread in threads:
            thread.join(timeout=10)
    assert errors == []
    assert heartbeat_came.is_set(), "a heartbeat came due while a response held the stream"
    messages = [json.loads(line) for line in output.getvalue().splitlines()]
    assert sum(message.get("type") == "heartbeat" for message in messages) == 12
    responses = [message for message in messages if "requestId" in message]
    assert [message["requestId"] for message in responses] == [str(index) for index in range(8)]
    assert all(message["label"] == "音声" and len(message["samples"]) == 4000 for message in responses)
    assert len(writes) == len(flushes) == len(messages) == 20
    assert all(value.endswith("\n") and value.count("\n") == 1 for value in writes)


@pytest.mark.parametrize("field", ["requestId", "cmd"])
def test_surrogate_error_response_keeps_utf8_backend_alive(monkeypatch, field):
    import backend_server

    requests = [
        {"cmd": "unknown", "requestId": "invalid", field: "\ud800"},
        {"cmd": "analyze", "requestId": "next", "filePath": "tone.wav"},
    ]
    output = io.BytesIO()
    stream = io.TextIOWrapper(output, encoding="utf-8", errors="strict")
    monkeypatch.setattr(backend_server.sys, "stdin", io.StringIO("".join(json.dumps(r) + "\n" for r in requests)))
    monkeypatch.setattr(backend_server.sys, "stdout", stream)

    class FakeService:
        def analyze(self, file_path, **options):
            return {"filePath": file_path}

    main(FakeService(), drain=True)
    stream.flush()
    messages = _replies(output.getvalue().decode("utf-8"))
    assert messages[0]["requestId"] == requests[0]["requestId"]
    assert "error" in messages[0]
    assert messages[1] == {"requestId": "next", "filePath": "tone.wav"}


def test_pair_answers_result_satisfies_the_shared_schema(tmp_path: Path) -> None:
    first = tmp_path / "first.wav"
    second = tmp_path / "second.wav"
    _write_sine_wav(first, seconds=1.0)
    _write_sine_wav(second, freq_hz=880.0, seconds=1.0)
    command = validate_request(
        {
            "requestId": "pair-1",
            "cmd": "pair-answers",
            "reference": {"filePath": str(first), "channelIndex": 0, "offsetSeconds": 0.0},
            "responses": [
                {"filePath": str(second), "channelIndex": 0, "offsetSeconds": 0.25},
                {"filePath": str(second), "channelIndex": 0, "offsetSeconds": 5.0},
            ],
            "stftOptions": {"nFft": 256, "overlapPercent": 50, "window": "hann"},
        }
    )

    resp = _dispatch(command)

    assert result_violation("pair-answers", resp) is None
    assert [response["status"] for response in resp["responses"]] == ["ok", "no-overlap"]


@pytest.mark.parametrize(
    ("opts", "hop"),
    [
        ({"nFft": 256, "overlapPercent": 50, "window": "hann"}, 128),
        ({"nFft": 512, "overlapPercent": 75, "window": "hamming"}, 128),
        ({"nFft": 1024, "overlapPercent": 0, "window": "hann"}, 1024),
    ],
)
def test_spectrum_slice_window_snaps_to_the_nearest_stft_frame(tmp_path: Path, opts: dict, hop: int) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav)
    n_fft = opts["nFft"]
    service = AnalysisService(AnalysisEngine())
    centers_sec = row_image(handle_track_answers({"filePath": str(wav), "stftOptions": opts}, service)).xs
    for cursor_sample in (3000, 3000 + hop // 3, 3000 + 2 * hop // 3, 4100):
        resp = handle_cursor_lines(
            {"filePath": str(wav), "cursorNorm": cursor_sample / 8000, "stftOptions": opts}, service
        )
        center = (resp["windowStartNorm"] + resp["windowEndNorm"]) / 2 * 8000
        # The window sits on the frame grid of the current settings, at the frame nearest the cursor.
        assert center % hop == 0
        assert abs(center - cursor_sample) <= hop / 2
        assert (resp["windowEndNorm"] - resp["windowStartNorm"]) * 8000 == pytest.approx(n_fft)
        # The same frame is a spectrogram column: its centre is one of the reported time centres (16 kHz file).
        assert np.min(np.abs(centers_sec * 16000 - center)) < 1e-6


def test_spectrum_slice_reaches_an_event_at_the_file_end(tmp_path: Path) -> None:
    # A burst in the last 200 samples sits in the spectrogram's padded end frame; the cursor spectrum must see it too.
    samples = np.zeros(8000, dtype=np.int16)
    t = np.arange(7800, 7900)
    samples[t] = (0.5 * np.sin(2 * math.pi * 3000.0 * t / 16000) * 32767).astype(np.int16)
    wav = tmp_path / "tail.wav"
    with wave.open(str(wav), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(16000)
        w.writeframes(samples.tobytes())
    opts = {"nFft": 1024, "overlapPercent": 0, "window": "hann"}
    for cursor_sample in (7850, 7999):
        resp = handle_cursor_lines({"filePath": str(wav), "cursorNorm": cursor_sample / 8000, "stftOptions": opts})
        assert resp["windowStartNorm"] * 8000 <= cursor_sample < resp["windowEndNorm"] * 8000
        assert max(resp["channels"][0]["values"]) > -60.0
    start = handle_cursor_lines({"filePath": str(wav), "cursorNorm": 300 / 8000, "stftOptions": opts})
    assert start["windowStartNorm"] == 0


def test_requests_for_different_files_run_at_once(monkeypatch, capsys):

    both_started = threading.Barrier(2, timeout=10)
    calls: list[str] = []

    class FakeService:
        def analyze(self, file_path, **_options):
            calls.append(file_path)
            if file_path in {"a.wav", "b.wav"}:
                # Each of the first two waits for the other: this returns only when they run side by side.
                both_started.wait()
            return {"filePath": file_path}

    requests = [
        {"cmd": "analyze", "requestId": "a1", "filePath": "a.wav"},
        {"cmd": "analyze", "requestId": "a2", "filePath": "a2.wav"},
        {"cmd": "analyze", "requestId": "b1", "filePath": "b.wav"},
    ]
    monkeypatch.setattr(sys, "stdin", io.StringIO("".join(json.dumps(r) + "\n" for r in requests)))

    main(FakeService(), workers=2, drain=True)  # type: ignore[arg-type]

    responses = _replies(capsys.readouterr().out)
    assert sorted(response["requestId"] for response in responses) == ["a1", "a2", "b1"]
    assert all("error" not in response for response in responses)


def test_requests_for_one_file_are_answered_in_the_order_they_came(monkeypatch, capsys):

    class FakeService:
        def analyze(self, file_path, **_options):
            time.sleep(0.05 if file_path == "a.wav" else 0)
            return {"filePath": file_path}

        def release_track_detail(self, file_path):
            return {"released": file_path}

    requests = [
        {"cmd": "analyze", "requestId": "first", "filePath": "a.wav"},
        {"cmd": "release-track-detail", "requestId": "second", "filePath": "a.wav"},
    ]
    monkeypatch.setattr(sys, "stdin", io.StringIO("".join(json.dumps(r) + "\n" for r in requests)))

    main(FakeService(), workers=4, drain=True)  # type: ignore[arg-type]

    responses = _replies(capsys.readouterr().out)
    assert [response["requestId"] for response in responses] == ["first", "second"]


def test_two_requests_for_one_uncached_file_read_it_once(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    wav = tmp_path / "tone.wav"
    _write_sine_wav(wav, seconds=0.5)
    engine = AnalysisEngine(cache_limit_bytes=16 * 1024 * 1024)
    reads = 0
    original_read = wd.read

    def slow_read(path: Path, **kwargs: Any) -> wd.ChannelFrame:
        nonlocal reads
        reads += 1
        time.sleep(0.1)
        return original_read(path, **kwargs)

    monkeypatch.setattr(wd, "read", slow_read)
    with ThreadPoolExecutor(max_workers=2) as executor:
        first, second = executor.map(lambda _: engine.get_file(wav), range(2))

    assert reads == 1
    assert first is second


def test_a_scan_against_a_reference_holds_the_reference_files_requests_until_it_ends(monkeypatch, capsys):

    spans: dict[str, tuple[float, float]] = {}

    class FakeService:
        def scan(self, file_path, **_options):
            started = time.perf_counter()
            time.sleep(0.2)
            spans["scan"] = (started, time.perf_counter())
            return {"filePath": file_path}

        def analyze(self, file_path, **_options):
            spans[file_path] = (time.perf_counter(), time.perf_counter())
            return {"filePath": file_path}

    recipe = {"schema": 3}
    requests = [
        {
            "cmd": "scan",
            "requestId": "scan",
            "filePath": "x.wav",
            "recipe": recipe,
            "stage": "out",
            "reference": {"filePath": "r.wav", "step": "out", "recipe": recipe},
        },
        {"cmd": "analyze", "requestId": "panel", "filePath": "r.wav"},
    ]
    monkeypatch.setattr(sys, "stdin", io.StringIO("".join(json.dumps(r) + "\n" for r in requests)))

    main(FakeService(), workers=2, drain=True)  # type: ignore[arg-type]

    responses = _replies(capsys.readouterr().out)
    assert [response["requestId"] for response in responses] == ["scan", "panel"], responses
    assert spans["r.wav"][0] >= spans["scan"][1]


def test_a_request_holds_the_lane_of_every_file_it_reads() -> None:
    from backend_server import _lanes_of

    def lanes(*names: str) -> frozenset[str]:
        return frozenset(str(Path(name).resolve()) for name in names)

    assert _lanes_of({"cmd": "analyze", "filePath": "a.wav"}) == lanes("a.wav")
    assert _lanes_of({"cmd": "scan", "filePath": "a.wav", "reference": {"filePath": "r.wav"}}) == lanes(
        "a.wav", "r.wav"
    )
    assert _lanes_of(
        {
            "cmd": "pair-answers",
            "reference": {"filePath": "r.wav"},
            "responses": [{"filePath": "a.wav"}, {"filePath": "r.wav"}],
        }
    ) == lanes("r.wav", "a.wav")
    assert _lanes_of({"cmd": "build-recipe"}) == frozenset({""})


def test_lanes_follow_the_resolved_file_not_its_spelling(tmp_path: Path) -> None:
    from backend_server import _lanes_of

    target = tmp_path / "tone.wav"
    target.touch()
    link = tmp_path / "link.wav"
    link.symlink_to(target)

    assert _lanes_of({"cmd": "analyze", "filePath": str(link)}) == _lanes_of(
        {"cmd": "analyze", "filePath": str(tmp_path / "." / "tone.wav")}
    )


def test_a_lane_moves_on_when_a_request_raises() -> None:
    from backend_server import _Lanes

    ran: list[str] = []

    def fails() -> None:
        raise RuntimeError("lost")

    lanes = _Lanes(1)
    lanes.submit("r1", frozenset({"a.wav"}), lambda _job: fails(), barrier=True)
    lanes.submit("r2", frozenset({"a.wav"}), lambda _job: ran.append("next"), barrier=True)
    lanes.close(drain=True)

    assert ran == ["next"]


def _stdin(monkeypatch: pytest.MonkeyPatch, *requests: dict[str, object]) -> None:
    monkeypatch.setattr(sys, "stdin", io.StringIO("".join(json.dumps(r) + "\n" for r in requests)))


def test_a_cursors_answers_do_not_wait_behind_a_rows_answers_for_the_same_file(monkeypatch, capsys):
    cursor_done = threading.Event()

    class FakeService:
        def track_answers(self, file_path, **_options):
            # Returns only once the later cursor read for the same file has been answered beside it.
            assert cursor_done.wait(10)
            return {"filePath": file_path}

        def cursor_answers(self, file_path, **_options):
            cursor_done.set()
            return {"filePath": file_path}

    detail = {"cmd": "track-answers", "requestId": "detail", "filePath": "a.wav"}
    rng = {"cmd": "cursor-answers", "requestId": "range", "filePath": "a.wav", "cursorNorm": 0.5}
    _stdin(monkeypatch, detail, rng)

    main(FakeService(), workers=2, drain=True)  # type: ignore[arg-type]

    responses = _replies(capsys.readouterr().out)
    assert [response["requestId"] for response in responses] == ["range", "detail"], responses


def test_a_figures_draw_and_read_are_interactive_a_recordings_answers_are_not() -> None:
    """A picture (figure-draw) is what a scroll or a zoom waits for: with the workers busy it starts before a
    recording's answers (track-answers: an STFT) asked earlier, as a read does."""
    from backend_server import _INTERACTIVE_COMMANDS

    assert {"figure-draw", "figure-read", "cursor-answers"} <= _INTERACTIVE_COMMANDS
    assert "track-answers" not in _INTERACTIVE_COMMANDS


def test_interactive_requests_start_before_other_ready_ones() -> None:
    from backend_server import _Lanes

    gate = threading.Event()
    order: list[str] = []
    lanes = _Lanes(1)
    lanes.submit("busy", frozenset({"z"}), lambda _job: gate.wait(10))
    lanes.submit("scan", frozenset({"a"}), lambda _job: order.append("scan"))
    lanes.submit("range", frozenset({"b"}), lambda _job: order.append("range"), interactive=True)
    gate.set()
    lanes.close(drain=True)

    assert order == ["range", "scan"]


def test_a_barrier_waits_for_earlier_requests_and_holds_later_ones() -> None:
    from backend_server import _Lanes

    gate = threading.Event()
    order: list[str] = []
    lanes = _Lanes(3)
    lanes.submit("detail", frozenset({"a"}), lambda _job: (gate.wait(10), order.append("detail")))
    lanes.submit("release", frozenset({"a"}), lambda _job: order.append("release"), barrier=True)
    lanes.submit("range", frozenset({"a"}), lambda _job: order.append("range"), interactive=True)
    lanes.submit("other", frozenset({"b"}), lambda _job: order.append("other"))
    deadline = time.monotonic() + 10
    while not order and time.monotonic() < deadline:
        time.sleep(0.01)
    time.sleep(0.05)
    assert order == ["other"], "only the request for another file may run while the barrier waits"
    gate.set()
    lanes.close(drain=True)

    assert order == ["other", "detail", "release", "range"]


def test_cancel_drops_a_queued_request(monkeypatch, capsys):
    calls: list[str] = []

    class FakeService:
        def analyze(self, file_path, **_options):
            calls.append(file_path)
            time.sleep(0.1)
            return {"filePath": file_path}

    _stdin(
        monkeypatch,
        {"cmd": "analyze", "requestId": "first", "filePath": "a.wav"},
        {"cmd": "analyze", "requestId": "queued", "filePath": "b.wav"},
        {"cmd": "cancel", "requestIds": ["queued"]},
    )

    main(FakeService(), workers=1, drain=True)  # type: ignore[arg-type]

    out = capsys.readouterr().out
    assert [response["requestId"] for response in _replies(out)] == ["first"]
    assert "b.wav" not in calls
    # The host keeps the file of a request it gave up on until it is told of its end, also of one that never began.
    about = [m["type"] for m in map(json.loads, out.splitlines()) if m.get("requestId") == "queued"]
    assert about == ["dropped"]


def test_a_request_cancelled_as_a_worker_takes_it_still_says_that_it_began(capsys):
    from backend_server import _Lanes, _run

    taken = threading.Event()
    proceed = threading.Event()

    class FakeService:
        def analyze(self, file_path, **_options):
            return {"filePath": file_path}

    def run(job):
        taken.set()
        assert proceed.wait(10)
        _run({"cmd": "analyze", "requestId": "r1", "filePath": "a.wav"}, job, FakeService())  # type: ignore[arg-type]

    lanes = _Lanes(1)
    lanes.submit("r1", frozenset({"a"}), run)
    assert taken.wait(10)
    assert lanes.cancel(["r1"]) == [], "a request a worker has taken runs to its end"
    proceed.set()
    lanes.close(drain=True)

    messages = [json.loads(line) for line in capsys.readouterr().out.splitlines()]
    assert [message["type"] for message in messages] == ["started", "dropped"]


def test_a_cancelled_running_request_sends_no_reply(capsys):
    from backend_server import _Lanes, _run

    started = threading.Event()
    proceed = threading.Event()

    class FakeService:
        def analyze(self, file_path, **_options):
            started.set()
            assert proceed.wait(10)
            return {"filePath": file_path}

    command = {"cmd": "analyze", "requestId": "r1", "filePath": "a.wav"}
    lanes = _Lanes(1)
    lanes.submit("r1", frozenset({"a"}), lambda job: _run(command, job, FakeService()))  # type: ignore[arg-type]
    assert started.wait(10)
    lanes.cancel(["r1"])
    proceed.set()
    lanes.close(drain=True)

    out = capsys.readouterr().out
    assert _replies(out) == []
    # The host is told when it has ended: until then its file may be what the memory goes to.
    assert json.loads(out.splitlines()[-1]) == {"type": "dropped", "requestId": "r1"}


def test_a_request_queued_behind_a_barrier_reports_started_only_when_it_runs(monkeypatch, capsys):
    class FakeService:
        def scan(self, file_path, **_options):
            time.sleep(0.1)
            return {"filePath": file_path}

        def cursor_answers(self, file_path, **_options):
            return {"filePath": file_path}

    rng = {"cmd": "cursor-answers", "requestId": "range", "filePath": "a.wav", "cursorNorm": 0.5}
    _stdin(
        monkeypatch,
        {"cmd": "scan", "requestId": "scan", "filePath": "a.wav", "recipe": {"schema": 3}, "stage": "out"},
        rng,
    )

    main(FakeService(), workers=2, drain=True)  # type: ignore[arg-type]

    messages = [json.loads(line) for line in capsys.readouterr().out.splitlines()[1:]]
    order = [(message.get("type", "reply"), message["requestId"]) for message in messages]
    assert order == [("started", "scan"), ("reply", "scan"), ("started", "range"), ("reply", "range")], messages
    started = [message for message in messages if message.get("type") == "started"]
    assert all(first_violation(DEFINITIONS["BackendStartedNotification"], message) is None for message in started)


def test_an_invalid_cancel_control_is_an_input_error(monkeypatch, capsys):
    _stdin(monkeypatch, {"cmd": "cancel", "requestIds": "r1"})

    main(object(), drain=True)  # type: ignore[arg-type]

    response = json.loads(capsys.readouterr().out.splitlines()[-1])
    assert response["error"]["code"] == "input-error"


def test_stdin_eof_drops_queued_requests_instead_of_finishing_them(monkeypatch, capsys):
    calls: list[str] = []
    release = threading.Event()

    class FakeService:
        def analyze(self, file_path, **_options):
            calls.append(file_path)
            release.wait(10)
            return {"filePath": file_path}

    _stdin(
        monkeypatch,
        {"cmd": "analyze", "requestId": "running", "filePath": "a.wav"},
        {"cmd": "analyze", "requestId": "queued", "filePath": "b.wav"},
    )

    started = time.perf_counter()
    main(FakeService(), workers=1)  # type: ignore[arg-type]
    returned_after = time.perf_counter() - started
    release.set()
    # A request that had started still answers; its reply is this test's, so the test waits for its thread to end.
    for thread in threading.enumerate():
        if thread.name.startswith("awa-request-"):
            thread.join(timeout=10)

    assert returned_after < 5, "main must not wait for the running request once the host is gone"
    assert "b.wav" not in calls
    replies = [reply["requestId"] for reply in _replies(capsys.readouterr().out)]
    assert replies == (["running"] if calls else []), "only a request that had started answers, and within its test"


def test_a_path_that_cannot_be_resolved_fails_only_its_own_request(monkeypatch, capsys):
    class FakeService:
        def analyze(self, file_path, **_options):
            return {"filePath": file_path}

    _stdin(
        monkeypatch,
        {"cmd": "analyze", "requestId": "bad", "filePath": "a\u0000.wav"},
        {"cmd": "analyze", "requestId": "good", "filePath": "a.wav"},
    )

    main(FakeService(), drain=True)  # type: ignore[arg-type]

    responses = {r["requestId"]: r for r in _replies(capsys.readouterr().out)}
    assert "error" in responses["bad"]
    assert responses["good"] == {"requestId": "good", "filePath": "a.wav"}


def test_requests_are_read_from_the_stream_given_not_stdin(
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    # The process reads the host's pipe through a handle of its own on Windows (backend_server._request_stream), with
    # sys.stdin left on the null device: what stdin holds then is no request.
    monkeypatch.setattr(sys, "stdin", io.StringIO('{"cmd": "analyze", "requestId": "from-stdin"}\n'))

    main(object(), drain=True, requests=io.StringIO("{not json\n"))  # type: ignore[arg-type]

    lines = capsys.readouterr().out.splitlines()
    response = json.loads(lines[-1])
    assert response["error"]["code"] == "input-error"
    assert "from-stdin" not in "\n".join(lines)


# --- The backend process and its standard input --------------------------------------------------------------------
# The backend never leaves its request pipe as the process's standard input (backend_server._request_stream).

_SERVER = Path(__file__).parent / "backend_server.py"
#: A reply takes seconds; this bounds a reply that never comes (the hang these tests hold away), never a slow one.
_REPLY_LIMIT_S = 120.0


class _Lines:
    """A stream's lines, read on a thread of their own, so that every wait for one is bounded."""

    def __init__(self, stream: Any) -> None:
        import queue

        self.lines: queue.Queue[str] = queue.Queue()
        self.seen: list[str] = []
        threading.Thread(target=self._pump, args=(stream,), daemon=True).start()

    def _pump(self, stream: Any) -> None:
        for line in stream:
            self.lines.put(line)
        self.lines.put("")

    def next(self, deadline: float, what: str) -> str:
        import queue

        try:
            line = self.lines.get(timeout=max(0.0, deadline - time.monotonic()))
        except queue.Empty:
            raise AssertionError(f"{what}: nothing within the bound") from None
        self.seen.append(line)
        return line


def test_the_backends_first_request_that_loads_a_dll_on_its_thread_is_answered_while_the_main_thread_waits_on_the_pipe(
    tmp_path: Path,
) -> None:
    # As the extension starts it: the script, pipes for stdin, stdout and stderr, -X importtime as AWA_IMPORT_TIME
    # gives. The first request is a Welch spectrum, whose scipy.signal (C extensions: DLLs on Windows) wandas imports
    # lazily on the request thread while the main thread is back in its read of the pipe. Before the request pipe
    # left the standard input, that import waited for the host's next line on Windows, and the reply never came.
    from test_numpy_reference import WELCH, write

    path = write(tmp_path / "tone.wav", np.sin(2 * np.pi * 440 * np.arange(4 * 16_000) / 16_000))
    process = subprocess.Popen(
        [sys.executable, "-X", "importtime", str(_SERVER)],
        cwd=_SERVER.parent.parent,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        env={**os.environ, "AWA_PERF_LOG": "1"},
    )
    assert process.stdin is not None and process.stdout is not None and process.stderr is not None
    try:
        out, err = _Lines(process.stdout), _Lines(process.stderr)
        deadline = time.monotonic() + _REPLY_LIMIT_S
        assert json.loads(out.next(deadline, "ready")).get("type") == "ready"
        request = {
            "cmd": "scan",
            "requestId": "first",
            "filePath": str(path),
            "recipe": WELCH,
            "stage": WELCH["output"],
        }
        process.stdin.write(json.dumps(request) + "\n")
        process.stdin.flush()
        while True:
            message = json.loads(out.next(deadline, "the first request's reply") or "{}")
            assert message, "the backend closed its output"
            if message.get("requestId") == "first" and message.get("type") != "started":
                break
        assert message.get("ok") is True, message
        # The witness that the DLLs were loaded on the request thread after start, not before it.
        process.stdin.close()
        process.wait(timeout=30)
        rest = deadline + 30
        while err.next(rest, "the backend's stderr") != "":
            pass
        log = "".join(err.seen)
        before, after = log.split("phase=startup_ready", 1)
        signal_import = re.compile(r"\|\s+scipy\.signal(\.\w+)*\n")
        assert signal_import.search(after), "scipy.signal is imported by the request, after start"
        assert not signal_import.search(before), "and not before it: else nothing here loads a DLL late"
    finally:
        process.kill()
        process.wait()


def test_the_backends_standard_input_is_not_its_request_pipe() -> None:
    # After start, fd 0 and the process's standard input (what a child inherits: the Win32 handle on Windows) read the
    # null device, while the host's line comes through the request stream. The pipe is kept open: a read of it
    # instead would wait, and the bound would fail.
    probe = "\n".join(
        [
            "import os, subprocess, sys",
            f"sys.path.insert(0, {str(_SERVER.parent)!r})",
            "import backend_server",
            "requests = backend_server._request_stream()",
            "print(repr(requests.readline()), flush=True)",
            "print(repr(os.read(0, 64)), flush=True)",
            "print(repr(sys.stdin.read()), flush=True)",
            "child = [sys.executable, '-c', 'import sys; print(repr(sys.stdin.read()))']",
            "print(subprocess.run(child, stdout=subprocess.PIPE, text=True).stdout.strip(), flush=True)",
        ]
    )
    process = subprocess.Popen(
        [sys.executable, "-c", probe], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding="utf-8"
    )
    assert process.stdin is not None and process.stdout is not None
    try:
        out = _Lines(process.stdout)
        process.stdin.write('{"cmd": "ping"}\n')
        process.stdin.flush()
        deadline = time.monotonic() + 60
        read = [out.next(deadline, step).strip() for step in ("the request", "fd 0", "sys.stdin", "a child's stdin")]
        assert read == ['\'{"cmd": "ping"}\\n\'', "b''", "''", "''"]
    finally:
        process.kill()
        process.wait()


# --- The backend process and its standard output -------------------------------------------------------------------
# The backend never leaves its reply pipe as the process's standard output (backend_server._reply_stream).


def test_what_a_request_writes_to_the_standard_output_lands_in_the_log_and_never_in_the_reply_stream() -> None:
    # The backend as the extension starts it (its __main__, pipes for stdin, stdout and stderr), with a service whose
    # request writes to the standard output the ways a library can: print, a C-level write to fd 1, a child process
    # that inherits it. Before the replies left the standard output, each of those became a line of the protocol.
    probe = "\n".join(
        [
            "import os, runpy, subprocess, sys, types",
            f"sys.path.insert(0, {str(_SERVER.parent)!r})",
            "class Service:",
            "    def analyze(self, file_path, **options):",
            "        print('stray print')",
            "        print('stray \\ud800 lone surrogate')",
            "        sys.stdout.flush()",
            "        os.write(1, b'stray fd 1 write\\n')",
            "        subprocess.run([sys.executable, '-c', 'print(\"stray child output\")'], check=True)",
            "        return {'answered': file_path}",
            "sys.modules['services.analysis_engine'] = types.SimpleNamespace(AnalysisEngine=lambda: None)",
            "sys.modules['services.analysis_service'] = types.SimpleNamespace(",
            "    AnalysisService=lambda engine: Service()",
            ")",
            f"sys.argv = [{str(_SERVER)!r}]",
            f"runpy.run_path({str(_SERVER)!r}, run_name='__main__')",
        ]
    )
    process = subprocess.Popen(
        [sys.executable, "-c", probe],
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        env={**os.environ, "AWA_PERF_LOG": "0"},
    )
    assert process.stdin is not None and process.stdout is not None and process.stderr is not None
    try:
        out, err = _Lines(process.stdout), _Lines(process.stderr)
        deadline = time.monotonic() + _REPLY_LIMIT_S
        process.stdin.write(json.dumps({"cmd": "analyze", "requestId": "r1", "filePath": "tone.wav"}) + "\n")
        process.stdin.flush()
        replies = []
        while not any(reply.get("requestId") == "r1" and reply.get("type") != "started" for reply in replies):
            line = out.next(deadline, "the request's reply")
            assert line, f"the backend closed its output; stderr: {''.join(err.seen)}"
            replies.append(json.loads(line))
        assert replies[-1] == {"answered": "tone.wav", "requestId": "r1"}
        process.stdin.close()
        while out.next(deadline, "the end of the reply stream") != "":
            pass
        assert process.wait(timeout=30) == 0
        while err.next(deadline, "the backend's stderr") != "":
            pass
        log = "".join(err.seen)
        # stderr writes what cannot be encoded as escapes (backslashreplace): a stray print can never raise there.
        for stray in ("stray print", "stray \\ud800 lone surrogate", "stray fd 1 write", "stray child output"):
            assert stray in log, f"{stray!r} is in the log"
        for line in out.seen[:-1]:
            assert isinstance(json.loads(line), dict), f"every line of the reply stream is a message: {line!r}"
    finally:
        process.kill()
        process.wait()


def test_a_recording_s_steps_keep_their_order_on_a_lane_of_their_own() -> None:
    # A stop or a cancel must never overtake the start before it, and no analysis waits for a recording's steps.
    from backend_server import _RECORDING_LANE, _lanes_of

    assert _lanes_of({"cmd": "record-start"}) == _RECORDING_LANE
    assert _lanes_of({"cmd": "record-cancel", "takeId": "t"}) == _RECORDING_LANE
    assert _lanes_of({"cmd": "figure-count"}).isdisjoint(_RECORDING_LANE), (
        "Fix: backend_server._lanes_of gives record-* commands their own lane"
    )


def test_the_strip_s_picture_of_a_take_never_holds_up_its_status_or_stop() -> None:
    # #874: record-live runs an STFT; on the recording's barrier lane it would hold the bar's clock and Stop behind it.
    from backend_server import _RECORDING_LANE, _lanes_of

    live = _lanes_of({"cmd": "record-live", "takeId": "t"})
    assert live.isdisjoint(_RECORDING_LANE), "Fix: backend_server._lanes_of gives record-live a lane of its own"
    assert live.isdisjoint(_lanes_of({"cmd": "figure-draw"}))


def test_a_recording_s_steps_run_while_the_strip_s_picture_holds_the_only_analysis_worker(monkeypatch, capsys):
    # #874 (Codex P2): with one analysis worker (two cores, or AWA_BACKEND_WORKERS=1) the strip's STFT must not hold up
    # the bar's status or Stop. The picture here waits until the status has run: it returns only if both ran at once.
    from transport import command_dispatch

    status_ran = threading.Event()

    class FakeRecorder:
        def live(self, take_id):
            return {"fromSeconds": 0, "toSeconds": 0, "windowSeconds": 10, "channels": [], "ran": status_ran.wait(10)}

        def status(self, take_id):
            status_ran.set()
            return {"frames": 0, "channels": 1, "peakDbfs": None}

    monkeypatch.setattr(command_dispatch, "recorder", lambda: FakeRecorder())
    requests = [
        {"cmd": "record-live", "requestId": "live", "takeId": "t"},
        {"cmd": "record-status", "requestId": "status", "takeId": "t"},
    ]
    monkeypatch.setattr(sys, "stdin", io.StringIO("".join(json.dumps(r) + "\n" for r in requests)))

    main(object(), workers=1, drain=True)  # type: ignore[arg-type]

    replies = {reply["requestId"]: reply for reply in _replies(capsys.readouterr().out)}
    assert replies["status"].get("frames") == 0
    assert replies["live"].get("ran") is True, (
        "Fix: backend_server.main runs record-* steps other than record-live on a worker of their own (recording)"
    )


def test_a_summary_update_s_progress_runs_while_an_analysis_holds_the_only_analysis_worker(monkeypatch, capsys):
    # With one analysis worker (two cores, or AWA_BACKEND_WORKERS=1) an update keeps computing on its own thread, so
    # its count and its Stop must not wait for an analysis. The analysis here (the strip's picture) returns only once
    # the status has run.
    from transport import command_dispatch

    status_ran = threading.Event()

    class FakeRecorder:
        def live(self, take_id):
            return {"fromSeconds": 0, "toSeconds": 0, "windowSeconds": 10, "channels": [], "ran": status_ran.wait(10)}

    class FakeBuilds:
        def status(self, build_id):
            status_ran.set()
            return {"buildId": build_id, "total": 3, "done": 1}

    monkeypatch.setattr(command_dispatch, "recorder", lambda: FakeRecorder())
    monkeypatch.setattr(command_dispatch, "builds", lambda: FakeBuilds())
    requests = [
        {"cmd": "record-live", "requestId": "live", "takeId": "t"},
        {"cmd": "summary-status", "requestId": "status", "buildId": "b"},
    ]
    monkeypatch.setattr(sys, "stdin", io.StringIO("".join(json.dumps(r) + "\n" for r in requests)))

    main(object(), workers=1, drain=True)  # type: ignore[arg-type]

    replies = {reply["requestId"]: reply for reply in _replies(capsys.readouterr().out)}
    assert replies["status"].get("done") == 1
    assert replies["live"].get("ran") is True, (
        "Fix: backend_server.main runs summary-* steps on a worker of their own (summary)"
    )


def test_a_summary_update_started_through_the_server_is_a_result_not_a_failure(monkeypatch, capsys, tmp_path):
    # The real builds through main: the reply line is the result's keys beside requestId, so a key named "error" in
    # the result made the host read every successful start as a failed request (issue #937). Builds of its own, waited
    # for, so no update thread outlives the test or leaves the backend's one table to the next.
    from services.summary_builds import SummaryBuilds
    from transport import command_dispatch

    own = SummaryBuilds()
    monkeypatch.setattr(command_dispatch, "builds", lambda: own)
    root = tmp_path / "rec"
    root.mkdir()
    sf.write(root / "a.wav", np.zeros(800), 8000)
    request = {
        "cmd": "summary-start",
        "requestId": "start",
        "indexPath": str(tmp_path / "index.sqlite"),
        "root": str(root),
        "files": ["a.wav"],
        "jobs": 1,
    }
    monkeypatch.setattr(sys, "stdin", io.StringIO(json.dumps(request) + "\n"))

    try:
        main(object(), workers=1, drain=True)  # type: ignore[arg-type]
    finally:
        own.wait(60)

    reply = {reply["requestId"]: reply for reply in _replies(capsys.readouterr().out)}["start"]
    assert "error" not in reply, "Fix: a successful reply carries no `error`, the key that marks a failed request"
    assert (reply["total"], reply["failure"]) == (1, "")
    assert result_violation("summary-start", reply) is None
