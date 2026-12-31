"""The band-audio command: a stretch of a recording through one frequency band (AnalysisService.band_audio).

The answers are the filter's (wandas'); these tests hold what the command adds around it: which stretch, which filter
for which band, the samples as the file holds them (not calibrated), the WAV's shape, and what it refuses.
"""

from __future__ import annotations

import base64
import io
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.backend_errors import InputError, StaleSourceError
from transport.command_dispatch import dispatch
from transport.protocol_schema import result_violation

RATE = 16000


def _service() -> AnalysisService:
    return AnalysisService(AnalysisEngine(cache_limit_bytes=64 * 1024 * 1024))


LOW_TONE_HZ, HIGH_TONE_HZ = 300.0, 3000.0


def _two_tones(path: Path, seconds: float = 2.0, channels: int = 1) -> Path:
    t = np.arange(int(RATE * seconds)) / RATE
    tone = 0.3 * np.sin(2 * np.pi * LOW_TONE_HZ * t) + 0.3 * np.sin(2 * np.pi * HIGH_TONE_HZ * t)
    data = np.stack([tone * (channel + 1) / channels for channel in range(channels)], axis=1)
    sf.write(path, data, RATE, subtype="FLOAT")
    return path


def _decoded(result: dict[str, object]) -> tuple[np.ndarray, int]:
    data, rate = sf.read(io.BytesIO(base64.b64decode(str(result["wavBase64"]))), always_2d=True)
    return data, rate


def _level_at(signal: np.ndarray, frequency: float) -> float:
    """The amplitude of one tone in a signal, from a windowed FFT (its bin nearest the frequency)."""
    window = np.hanning(len(signal))
    spectrum = np.abs(np.fft.rfft(signal * window)) * 2 / window.sum()
    return float(spectrum[round(frequency * len(signal) / RATE)])


def test_band_keeps_the_tone_inside_it_and_takes_away_the_one_outside(tmp_path: Path) -> None:
    path = _two_tones(tmp_path / "tones.wav")
    result = _service().band_audio(path, start_norm=0.0, end_norm=1.0, low_hz=2500.0, high_hz=3500.0)
    assert result_violation("band-audio", result) is None
    data, rate = _decoded(dict(result))
    assert rate == RATE
    middle = data[RATE // 4 : -RATE // 4, 0]
    assert _level_at(middle, HIGH_TONE_HZ) == pytest.approx(0.3, rel=0.05)
    assert _level_at(middle, LOW_TONE_HZ) < 0.003


def test_the_stretch_is_the_part_asked_for_in_the_files_own_time(tmp_path: Path) -> None:
    path = _two_tones(tmp_path / "tones.wav", seconds=4.0)
    result = _service().band_audio(path, start_norm=0.25, end_norm=0.75, low_hz=200.0, high_hz=400.0)
    data, _rate = _decoded(dict(result))
    assert result["startSeconds"] == pytest.approx(1.0)
    assert result["durationSeconds"] == pytest.approx(2.0)
    assert data.shape == (2 * RATE, 1)


def test_a_band_from_zero_is_a_low_pass_and_one_to_the_top_a_high_pass(tmp_path: Path) -> None:
    path = _two_tones(tmp_path / "tones.wav")
    service = _service()
    below, _ = _decoded(dict(service.band_audio(path, start_norm=0, end_norm=1, low_hz=0.0, high_hz=1000.0)))
    above, _ = _decoded(dict(service.band_audio(path, start_norm=0, end_norm=1, low_hz=1000.0, high_hz=RATE / 2)))
    middle = slice(RATE // 4, -RATE // 4)
    assert _level_at(below[middle, 0], LOW_TONE_HZ) == pytest.approx(0.3, rel=0.05)
    assert _level_at(below[middle, 0], HIGH_TONE_HZ) < 0.003
    assert _level_at(above[middle, 0], HIGH_TONE_HZ) == pytest.approx(0.3, rel=0.05)
    assert _level_at(above[middle, 0], LOW_TONE_HZ) < 0.003


def test_without_the_band_the_tone_inside_it_is_gone_and_the_one_outside_keeps_its_level(tmp_path: Path) -> None:
    path = _two_tones(tmp_path / "tones.wav")
    service = _service()
    middle = slice(RATE // 4, -RATE // 4)
    # A band in the middle, one from 0 Hz and one to the top: band-stop, high-pass and low-pass.
    for low, high, gone, kept in (
        (2500.0, 3500.0, HIGH_TONE_HZ, LOW_TONE_HZ),
        (0.0, 1000.0, LOW_TONE_HZ, HIGH_TONE_HZ),
        (1000.0, RATE / 2, HIGH_TONE_HZ, LOW_TONE_HZ),
    ):
        result = service.band_audio(path, start_norm=0, end_norm=1, low_hz=low, high_hz=high, without=True)
        data, _ = _decoded(dict(result))
        assert _level_at(data[middle, 0], kept) == pytest.approx(0.3, rel=0.01), (low, high)
        assert _level_at(data[middle, 0], gone) < 0.003, (low, high)


def test_without_a_band_the_recording_does_not_hold_it_is_as_it_is_and_without_all_of_it_nothing_is_left(
    tmp_path: Path,
) -> None:
    path = _two_tones(tmp_path / "tones.wav")
    service = _service()
    data, _ = _decoded(
        dict(service.band_audio(path, start_norm=0, end_norm=1, low_hz=9000.0, high_hz=12000.0, without=True))
    )
    np.testing.assert_array_equal(data, sf.read(path, always_2d=True)[0])
    with pytest.raises(InputError, match="nothing to hear"):
        service.band_audio(path, start_norm=0, end_norm=1, low_hz=0.0, high_hz=RATE / 2, without=True)


def test_the_edges_may_come_in_either_order(tmp_path: Path) -> None:
    path = _two_tones(tmp_path / "tones.wav")
    service = _service()
    forward = service.band_audio(path, start_norm=0, end_norm=1, low_hz=2500.0, high_hz=3500.0)
    backward = service.band_audio(path, start_norm=0, end_norm=1, low_hz=3500.0, high_hz=2500.0)
    # The same band either way round. Compared as samples, not as bytes: under pytest-xdist the two encodings once
    # differed although both were this band (a last-bit difference of a float32 sample, as a filter run can give when
    # its arrays fall elsewhere in memory). Edges taken the wrong way round would give another filter, far past 1e-6.
    forward_samples, forward_rate = _decoded(dict(forward))
    backward_samples, backward_rate = _decoded(dict(backward))
    assert forward_rate == backward_rate
    assert forward_samples.shape == backward_samples.shape
    np.testing.assert_allclose(forward_samples, backward_samples, rtol=0, atol=1e-6)


def test_every_channel_keeps_its_place_and_its_own_level(tmp_path: Path) -> None:
    path = _two_tones(tmp_path / "stereo.wav", channels=2)
    data, _ = _decoded(dict(_service().band_audio(path, start_norm=0, end_norm=1, low_hz=2500, high_hz=3500)))
    middle = slice(RATE // 4, -RATE // 4)
    assert data.shape[1] == 2
    assert _level_at(data[middle, 0], HIGH_TONE_HZ) == pytest.approx(0.15, rel=0.05)
    assert _level_at(data[middle, 1], HIGH_TONE_HZ) == pytest.approx(0.3, rel=0.05)


def test_a_band_above_what_the_recording_holds_or_an_empty_stretch_is_refused(tmp_path: Path) -> None:
    path = _two_tones(tmp_path / "tones.wav")
    service = _service()
    with pytest.raises(InputError, match="above what"):
        service.band_audio(path, start_norm=0, end_norm=1, low_hz=9000.0, high_hz=12000.0)
    with pytest.raises(InputError, match="no sample"):
        service.band_audio(path, start_norm=0.5, end_norm=0.5, low_hz=200.0, high_hz=400.0)
    # A few samples (the cursor at the very end): the zero-phase filter has nothing to run on, said in plain words.
    with pytest.raises(InputError, match="too short to filter"):
        service.band_audio(path, start_norm=1 - 5 / (2 * RATE), end_norm=1, low_hz=200.0, high_hz=400.0)


def test_a_file_rewritten_since_it_was_analysed_is_refused(tmp_path: Path) -> None:
    path = _two_tones(tmp_path / "tones.wav")
    with pytest.raises(StaleSourceError):
        _service().band_audio(path, start_norm=0, end_norm=1, low_hz=200, high_hz=400, source_version="old")


def test_the_command_is_routed_and_its_reply_follows_the_schema(tmp_path: Path) -> None:
    path = _two_tones(tmp_path / "tones.wav")
    command = {
        "cmd": "band-audio",
        "requestId": "b",
        "filePath": str(path),
        "startNorm": 0,
        "endNorm": 0.5,
        "lowHz": 2500,
        "highHz": 3500,
    }
    reply = dispatch(command, _service())
    assert result_violation("band-audio", reply) is None
    assert reply["durationSeconds"] == pytest.approx(1.0)
    # ``without`` reaches the service: the other tone is the one heard.
    for without, heard in ((False, HIGH_TONE_HZ), (True, LOW_TONE_HZ)):
        data, _ = _decoded(dict(dispatch({**command, "without": without}, _service())))
        assert _level_at(data[RATE // 4 : -RATE // 4, 0], heard) == pytest.approx(0.3, rel=0.05), without


def _undated(wav: bytes) -> bytes:
    """A float WAV without the time libsndfile writes into its PEAK chunk (seconds, after the chunk's name, size and
    version): two writes of one sound differ there when the second changes between them."""
    time_at = wav.index(b"PEAK") + 12
    return wav[:time_at] + wav[time_at + 4 :]


def test_a_sound_the_host_names_a_file_for_is_written_there_and_is_not_in_the_answer(tmp_path: Path) -> None:
    path = _two_tones(tmp_path / "tones.wav", channels=2)
    service = _service()
    stretch = {"filePath": str(path), "startNorm": 0.25, "endNorm": 0.75}
    for command in (
        {"cmd": "band-audio", **stretch, "lowHz": 2500.0, "highHz": 3500.0},
        {"cmd": "export-wav-loop", **stretch},
    ):
        name = command["cmd"]
        text = dict(dispatch(dict(command), service))  # type: ignore[arg-type]
        to = str(tmp_path / f"{name}.wav")
        file = dict(dispatch({**command, "wavPath": to}, service))  # type: ignore[arg-type]
        assert result_violation(name, file) is None
        assert file.pop("wavPath") == to
        assert "wavBase64" not in file, (
            f"Rule: a long sound as text is longer than any string Node holds (#1224)."
            f" Fix: {name} writes it to wavPath (services/analysis_service.py _wav)."
        )
        assert _undated(Path(to).read_bytes()) == _undated(base64.b64decode(str(text.pop("wavBase64"))))
        assert file == text
