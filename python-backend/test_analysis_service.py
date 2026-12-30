from __future__ import annotations

import base64
import io
import math
import wave
from collections.abc import Mapping
from pathlib import Path
from typing import Any

import dask.array as da
import numpy as np
import pytest
import soundfile as sf
import wandas as wd
from scipy.signal import ShortTimeFFT, get_window

from conftest import cursor_lines, largest_of_columns, pair_lines
from frames.analysis_spec import MIN_LEVEL_DB
from services.analysis_engine import AnalysisEngine, compute_spectrogram
from services.analysis_service import AnalysisService
from services.analyzer import normalize_stft_options, resolve_stft_params
from services.answer_store import STORE
from services.backend_errors import InputError
from services.tracks_answers import ImageData


def _write_sine_wav(path: Path, seconds: float = 0.5, sample_rate: int = 16000) -> None:
    time_axis = np.linspace(0, seconds, int(seconds * sample_rate), endpoint=False)
    samples = (0.5 * np.sin(2 * math.pi * 440 * time_axis) * 32767).astype(np.int16)
    with wave.open(str(path), "wb") as output:
        output.setnchannels(1)
        output.setsampwidth(2)
        output.setframerate(sample_rate)
        output.writeframes(samples.tobytes())


@pytest.mark.parametrize("n_fft", [512, 1024, 2048, 4096])
def test_known_tones_keep_physical_frequency_in_live_fft_and_cached_stft(tmp_path: Path, n_fft: int) -> None:
    from browser_service import create_service

    rate = 16000
    tones = np.array([440, 880, 3000])
    samples = 0.5 * np.sin(2 * np.pi * np.arange(rate)[:, None] / rate * tones)
    audio = tmp_path / "tones.wav"
    # The Web prototype supports two channels; verify the third tone with the desktop engine below.
    sf.write(audio, samples[:, :2], rate, subtype="PCM_16")
    browser = create_service()
    browser.engine.load(audio.name, audio.read_bytes())
    native = AnalysisService(AnalysisEngine())
    options = {"nFft": n_fft, "overlapPercent": 75, "window": "hann"}
    for service, path in [(native, audio), (browser, Path("/sources/tones.wav"))]:
        for cached in [False, True]:
            if cached:
                kept = service.track_answers(path, stft_options=options)
                for tone, channel in zip(tones, kept["channels"], strict=False):
                    image = STORE.get(channel["image"])
                    assert isinstance(image, ImageData)
                    peak = int(np.argmax(image.values[:, image.values.shape[1] // 2]))
                    assert abs(float(image.ys[peak]) - tone) <= rate / n_fft
            result = cursor_lines(service, path, cursor_norm=0.5, stft_options=options)
            # Every bin is kept: nothing is cut to be drawn (the figure service thins a line for its width).
            assert result["frequencyBins"] == n_fft // 2 + 1
            for tone, channel in zip(tones, result["channels"], strict=False):
                assert abs(_slice_frequencies(result)[np.argmax(channel["values"])] - tone) <= rate / n_fft / 2

    sf.write(audio, samples[:, 2], rate, subtype="PCM_16")
    third = cursor_lines(AnalysisService(AnalysisEngine()), audio, cursor_norm=0.5, stft_options=options)
    assert abs(_slice_frequencies(third)[np.argmax(third["channels"][0]["values"])] - tones[2]) <= rate / n_fft / 2


def _slice_frequencies(result: Mapping[str, Any]) -> np.ndarray:
    return np.linspace(0.0, result["maxFrequencyHz"], result["frequencyBins"])


@pytest.mark.parametrize("n_fft", [1024, 8192, 16384])
def test_cursor_spectrum_keeps_a_tone_at_its_frequency_and_level(tmp_path: Path, n_fft: int) -> None:
    rate = 12000
    audio = tmp_path / "tone.csv"
    times = np.arange(2 * rate) / rate
    tone = np.sqrt(2) * np.sin(2 * np.pi * 80 * times)
    np.savetxt(audio, np.column_stack([times, tone]), delimiter=",", header="time,ch0", comments="")
    options = {"nFft": n_fft, "overlapPercent": 75, "window": "hann"}
    service = AnalysisService(AnalysisEngine())

    full = cursor_lines(service, audio, cursor_norm=0.5, stft_options=options)

    frame = service.engine.get_analysis(audio, None)[1]
    start = int(round(full["windowStartNorm"] * frame.n_samples))
    expected = np.asarray(frame[:, start : start + n_fft].fft(n_fft=n_fft, window="hann").dB).reshape(-1)
    assert full["frequencyBins"] == n_fft // 2 + 1
    assert full["maxFrequencyHz"] / (full["frequencyBins"] - 1) == pytest.approx(rate / n_fft)
    # A level is never under the floor (stage_view.floored_db).
    np.testing.assert_allclose(full["channels"][0]["values"], np.maximum(expected, MIN_LEVEL_DB), atol=1e-3)
    values = np.asarray(full["channels"][0]["values"])
    peak = int(np.argmax(values))
    assert abs(_slice_frequencies(full)[peak] - 80.0) <= max(1.5, rate / n_fft / 2)
    assert abs(values[peak] - np.max(expected)) <= 0.5


def test_service_exposes_all_use_cases_without_server_loop(tmp_path: Path) -> None:
    audio = tmp_path / "tone.wav"
    _write_sine_wav(audio)
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    service = AnalysisService(engine)
    stft_options = {"nFft": 256, "overlapPercent": 50, "window": "hann"}

    overview = service.analyze(audio, stft_options=stft_options)
    row = service.track_answers(audio, stft_options=stft_options)
    spectrum = cursor_lines(service, audio, cursor_norm=0.5, stft_options=stft_options)
    wav_loop = service.export_wav_loop(audio, start_norm=0.25, end_norm=0.75)
    cached = engine.get_file(audio)

    assert overview["filePath"] == str(audio)
    assert row["channels"][0]["image"] and row["channels"][0]["signal"]
    assert spectrum["frequencyBins"] == len(spectrum["channels"][0]["values"])
    exported, sample_rate = sf.read(io.BytesIO(base64.b64decode(wav_loop["wavBase64"])))
    assert sample_rate == wav_loop["sampleRate"]
    assert exported.size > 0
    assert cached.spectrograms
    assert service.release_track_detail(audio) == {}
    assert cached.spectrograms


def test_service_uses_the_injected_analysis_engine(tmp_path: Path) -> None:
    audio = tmp_path / "tone.wav"
    _write_sine_wav(audio)
    engine = AnalysisEngine(cache_limit_bytes=10_000_000)
    service = AnalysisService(engine)

    service.analyze(audio)

    assert service.engine is engine
    assert list(engine._files) == [audio.resolve()]


def test_replies_name_the_file_as_the_request_spelled_it(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    folder = tmp_path / "recordings"
    folder.mkdir()
    _write_pair_wav(
        folder / "tone.wav", [np.sin(np.linspace(0, 2000, 16000)), np.cos(np.linspace(0, 2000, 16000))], 16000
    )
    linked = tmp_path / "linked"
    linked.symlink_to(folder, target_is_directory=True)
    monkeypatch.chdir(tmp_path)
    # Neither the link's resolution nor Path()'s own normalisation may respell it.
    audio = "./linked//tone.wav"
    assert str(Path(audio).resolve()) != audio != str(Path(audio))
    service = AnalysisService(AnalysisEngine(cache_limit_bytes=10_000_000))
    overview = service.analyze(audio)
    detail = service.track_answers(audio)
    spectrum = cursor_lines(service, audio, cursor_norm=0.5)
    source = {"filePath": audio, "offsetSeconds": 0.0}
    pair = pair_lines(
        service, {**source, "channelIndex": 0}, [{**source, "channelIndex": 1}], stft_options=_PAIR_OPTIONS
    )

    assert overview["filePath"] == detail["filePath"] == spectrum["filePath"] == audio
    assert overview["fileName"] == "tone.wav"
    assert pair["filePath"] == pair["responses"][0]["filePath"] == audio


def test_stft_options_share_one_normalization_and_validation_api() -> None:
    assert normalize_stft_options({"nFft": 512, "overlapPercent": 75, "window": "hann"}) == {
        "n_fft": 512,
        "hop_size": 128,
        "window": "hann",
    }
    assert normalize_stft_options({"n_fft": 512, "overlap_percent": 75, "window": "hann"}) == {
        "n_fft": 512,
        "hop_size": 128,
        "window": "hann",
    }
    for overlap_percent in (-1, 100):
        with pytest.raises(ValueError, match="overlap_percent"):
            normalize_stft_options({"nFft": 128, "overlapPercent": overlap_percent, "window": "hann"})
    with pytest.raises(ValueError, match="overlap_percent"):
        normalize_stft_options({"nFft": 128, "hopSize": 32, "window": "hann"})


@pytest.mark.parametrize(("overlap_percent", "hop_size"), [(0, 1024), (50, 512), (67, 338), (75, 256)])
def test_overlap_percent_sets_the_hop_from_n_fft(overlap_percent: float, hop_size: int) -> None:
    normalized = normalize_stft_options({"nFft": 1024, "overlapPercent": overlap_percent, "window": "hann"})
    assert normalized is not None
    assert normalized["hop_size"] == hop_size


@pytest.mark.parametrize("n_fft", [65, 255, 16383])
@pytest.mark.parametrize("keys", [("nFft", "overlapPercent"), ("n_fft", "overlap_percent")])
def test_odd_stft_sizes_are_rejected_at_normalization(n_fft: int, keys: tuple[str, str]) -> None:
    with pytest.raises(ValueError, match="n_fft must be even"):
        normalize_stft_options({keys[0]: n_fft, keys[1]: 75, "window": "hann"})
    assert normalize_stft_options({"nFft": 254, "overlapPercent": 75, "window": "hann"}) == {
        "n_fft": 254,
        "hop_size": 64,
        "window": "hann",
    }


@pytest.mark.parametrize("n_fft", [64, 256])
@pytest.mark.parametrize("window", ["hann", "boxcar"])
def test_sparse_stft_time_axes_and_amplitudes_match_scipy(n_fft: int, window: str) -> None:
    rate = 8000
    hop = n_fft * 3 + 1
    t = np.arange(n_fft * 15)
    samples = 0.2 + 0.3 * np.sin(2 * np.pi * 7 * t / n_fft) + 0.1 * (-1.0) ** t
    frame = wd.ChannelFrame(
        da.from_array(np.stack([samples, samples * 0.5])), sampling_rate=rate, source_time_offset=[1.25, -0.5]
    )
    frame = frame.with_calibration({0: wd.ChannelCalibration(factor=2.0, unit="Pa", ref=2e-5)})
    transform = ShortTimeFFT(get_window(window, n_fft), hop=hop, fs=rate, mfft=n_fft, scale_to="magnitude")
    count = transform.stft(np.asarray(frame.data)).shape[-1]
    # Every sound: windows half a window apart, and the largest of those around each column.
    close = ShortTimeFFT(get_window(window, n_fft), hop=n_fft // 2, fs=rate, mfft=n_fft, scale_to="magnitude")
    dense = close.stft(np.asarray(frame.data))
    dense[:, 1:-1, :] *= 2
    expected = largest_of_columns(dense, n_fft // 2, hop, count)
    local_times = np.arange(expected.shape[-1]) * hop / rate
    source_times = frame.source_time_offset[:, None] + local_times[None, :]
    centers = frame.source_time_offset[:, None] + transform.t(frame.n_samples)[None, :]

    sparse = compute_spectrogram(frame, n_fft, hop, window)
    for result in [sparse, sparse.astype(np.complex64), sparse.cache(), sparse.astype(np.complex64).cache()]:
        assert result.hop_length == hop
        np.testing.assert_allclose(result.times, local_times)
        np.testing.assert_allclose(result.source_times, source_times)
        np.testing.assert_allclose(result.frame_center_times, centers)
        # (Magnitudes: windows of a steady tone are as large as one another but for their last digits.)
        np.testing.assert_allclose(np.abs(np.asarray(result.data)), np.abs(expected), rtol=1e-6, atol=1e-7)
        assert result.channels[0].unit == "Pa"
        assert result.channels[0].calibration.factor == 1.0
    assert frame.channels[0].calibration.factor == 2.0


def _write_pair_wav(path: Path, channels: np.ndarray, rate: int) -> None:
    sf.write(path, np.asarray(channels).T, rate, subtype="FLOAT")


def _pair_source(path: Path, channel: int, offset: float = 0.0) -> dict[str, object]:
    return {"filePath": str(path), "channelIndex": channel, "offsetSeconds": offset}


_PAIR_OPTIONS = {"nFft": 1024, "overlapPercent": 50, "window": "hann"}


def test_pair_spectrum_recovers_a_known_filter(tmp_path: Path) -> None:
    from scipy.signal import butter, freqz, lfilter

    rate = 16000
    excitation = np.random.default_rng(0).standard_normal(rate * 8) * 0.1
    b, a = butter(2, 1000, fs=rate)
    audio = tmp_path / "system.wav"
    _write_pair_wav(audio, [excitation, lfilter(b, a, excitation)], rate)

    result = pair_lines(
        AnalysisService(AnalysisEngine()), _pair_source(audio, 0), [_pair_source(audio, 1)], stft_options=_PAIR_OPTIONS
    )

    response = result["responses"][0]
    assert response["status"] == "ok"
    # Welch segments inside 8 s: (128000 - 1024) // 512 + 1.
    assert response["averages"] == 249
    bins = np.round(np.linspace(0, 512, result["frequencyBins"])).astype(int)
    _, expected = freqz(b, a, worN=bins * rate / 1024, fs=rate)
    coherence = np.asarray(response["coherence"], dtype=float)
    reliable = coherence > 0.99
    assert reliable.sum() > 20
    gain = np.asarray(response["gainDb"], dtype=float)
    # The phase is kept in degrees (layer 1 converts; the webview multiplies nothing).
    phase = np.radians(np.asarray(response["phaseDeg"], dtype=float))
    assert np.max(np.abs(gain[reliable] - 20 * np.log10(np.abs(expected[reliable])))) < 0.1
    phase_error = np.angle(np.exp(1j * (phase[reliable] - np.angle(expected[reliable]))))
    assert np.degrees(np.max(np.abs(phase_error))) < 1.0
    # A gain between two channels of one unit is a plain ratio: its dB have no unit and no reference of their own.
    assert response["gainLevel"][0] == "1"
    # Neither channel is calibrated: the pair says so (calibrated only when both sides are, R4).
    assert response["calibrationStatus"] == "uncalibrated"
    assert result["nFft"] == 1024 and result["hopLength"] == 512


def test_pair_spectrum_keeps_every_bin_at_its_own_frequency_so_a_narrow_notch_stays(tmp_path: Path) -> None:
    from scipy.signal import iirnotch, lfilter

    rate = 16000
    # A notch 1/3 of a bin off any 192-point pick and a few bins wide: equally spaced picks of 192 of 513 bins
    # step over it.
    notch_hz = 2501.0
    excitation = np.random.default_rng(3).standard_normal(rate * 8) * 0.1
    b, a = iirnotch(notch_hz, 60, fs=rate)
    audio = tmp_path / "notch.wav"
    _write_pair_wav(audio, [excitation, lfilter(b, a, excitation)], rate)

    result = pair_lines(
        AnalysisService(AnalysisEngine()), _pair_source(audio, 0), [_pair_source(audio, 1)], stft_options=_PAIR_OPTIONS
    )

    assert result["frequencyBins"] == result["nFft"] // 2 + 1
    response = result["responses"][0]
    gain = np.asarray(response["gainDb"], dtype=float)
    assert len(gain) == result["frequencyBins"]
    hz = np.linspace(0.0, result["maxFrequencyHz"], result["frequencyBins"])
    deepest = int(np.nanargmin(gain))
    assert abs(hz[deepest] - notch_hz) <= rate / result["nFft"]
    assert gain[deepest] < -15
    # The coherence dips there too (nothing of the response is left to be coherent with).
    assert np.asarray(response["coherence"], dtype=float)[deepest] < 0.5


@pytest.mark.parametrize("overlap", [50, 75, 87.5])
def test_pair_spectrum_averages_the_welch_segments_inside_the_range(tmp_path: Path, overlap: float) -> None:
    rate = 8000
    audio = tmp_path / "pair.wav"
    _write_pair_wav(audio, np.random.default_rng(7).standard_normal((2, rate)) * 0.1, rate)
    options = {"nFft": 1024, "overlapPercent": overlap, "window": "hann"}

    result = pair_lines(
        AnalysisService(AnalysisEngine()), _pair_source(audio, 0), [_pair_source(audio, 1)], stft_options=options
    )

    from scipy.signal import coherence

    hop = result["hopLength"]
    response = result["responses"][0]
    assert response["averages"] == (rate - 1024) // hop + 1
    samples = sf.read(audio, dtype="float64")[0].T
    _, expected = coherence(samples[0], samples[1], rate, window="hann", nperseg=1024, noverlap=1024 - hop)
    bins = np.round(np.linspace(0, 512, result["frequencyBins"])).astype(int)
    # The engine works on float32 samples: macOS's BLAS lands single bins ~2e-6 from SciPy's float64 coherence.
    np.testing.assert_allclose(response["coherence"], expected[bins], rtol=1e-5, atol=1e-9)


def test_browser_pair_spectrum_does_not_reuse_a_reloaded_response(tmp_path: Path) -> None:
    from browser_service import create_service

    rate = 8000
    browser = create_service()
    rng = np.random.default_rng(8)
    signal = rng.standard_normal(rate * 2) * 0.1
    for name, data in [("reference.wav", signal), ("response.wav", signal)]:
        _write_pair_wav(tmp_path / name, [data], rate)
        browser.engine.load(name, (tmp_path / name).read_bytes())
    reference = {"filePath": "/sources/reference.wav", "channelIndex": 0, "offsetSeconds": 0.0}
    response = {"filePath": "/sources/response.wav", "channelIndex": 0, "offsetSeconds": 0.0}
    first = pair_lines(browser, reference, [response], stft_options=_PAIR_OPTIONS)
    # Same name and byte length, different samples.
    _write_pair_wav(tmp_path / "response.wav", [rng.standard_normal(rate * 2) * 0.1], rate)
    browser.engine.discard("/sources/response.wav")
    browser.engine.load("response.wav", (tmp_path / "response.wav").read_bytes())

    second = pair_lines(browser, reference, [response], stft_options=_PAIR_OPTIONS)

    assert np.median(np.asarray(first["responses"][0]["coherence"], dtype=float)) > 0.99
    assert np.median(np.asarray(second["responses"][0]["coherence"], dtype=float)) < 0.5


def test_pair_spectrum_uses_offsets_and_the_requested_range(tmp_path: Path) -> None:
    rate = 8000
    signal = np.random.default_rng(1).standard_normal(rate * 4) * 0.1
    reference = tmp_path / "reference.wav"
    response = tmp_path / "response.wav"
    _write_pair_wav(reference, [signal], rate)
    # The response recording starts 1 s later; its offset puts both on the same timeline.
    _write_pair_wav(response, [signal[rate:] * 0.5], rate)
    service = AnalysisService(AnalysisEngine())

    aligned = pair_lines(
        service,
        _pair_source(reference, 0),
        [_pair_source(response, 0, offset=1.0)],
        start_seconds=1.5,
        end_seconds=3.5,
        stft_options=_PAIR_OPTIONS,
    )["responses"][0]
    shifted = pair_lines(service, _pair_source(reference, 0), [_pair_source(response, 0)], stft_options=_PAIR_OPTIONS)[
        "responses"
    ][0]

    assert (aligned["startSeconds"], aligned["endSeconds"]) == pytest.approx((1.5, 3.5))
    assert aligned["averages"] == (2 * rate - 1024) // 512 + 1
    coherence = np.asarray(aligned["coherence"][1:-1], dtype=float)
    assert np.min(coherence) > 0.999
    assert np.asarray(aligned["gainDb"][1:-1], dtype=float) == pytest.approx(20 * np.log10(0.5), abs=0.01)
    assert np.median(np.asarray(shifted["coherence"], dtype=float)) < 0.2


def test_pair_spectrum_reports_responses_it_cannot_average(tmp_path: Path) -> None:
    rate = 8000
    audio = tmp_path / "short.wav"
    _write_pair_wav(audio, np.random.default_rng(2).standard_normal((2, rate)), rate)
    service = AnalysisService(AnalysisEngine())

    result = pair_lines(
        service,
        _pair_source(audio, 0),
        [_pair_source(audio, 1, offset=2.0), _pair_source(audio, 1, offset=0.95)],
        stft_options=_PAIR_OPTIONS,
    )

    assert [response["status"] for response in result["responses"]] == ["no-overlap", "too-short"]
    assert all(response["gainDb"] == [] and response["averages"] == 0 for response in result["responses"])
    with pytest.raises(ValueError, match="channelIndex 2"):
        pair_lines(service, _pair_source(audio, 0), [_pair_source(audio, 2)])


def test_pair_spectrum_resamples_responses_to_the_reference_rate(tmp_path: Path) -> None:
    from scipy.signal import resample_poly

    signal = np.random.default_rng(3).standard_normal(16000 * 2) * 0.1
    reference = tmp_path / "reference.wav"
    response = tmp_path / "response.wav"
    _write_pair_wav(reference, [signal], 16000)
    _write_pair_wav(response, [resample_poly(signal, 2, 1)], 32000)

    result = pair_lines(
        AnalysisService(AnalysisEngine()),
        _pair_source(reference, 0),
        [_pair_source(response, 0)],
        stft_options=_PAIR_OPTIONS,
    )

    pair = result["responses"][0]
    assert pair["resampled"] is True
    assert result["maxFrequencyHz"] == 8000
    coherence = np.asarray(pair["coherence"], dtype=float)
    assert np.median(coherence[: len(coherence) // 2]) > 0.99


def test_a_pair_starts_where_both_recordings_have_begun_and_keeps_its_whole_length(tmp_path: Path) -> None:
    noise = np.random.default_rng(5).standard_normal(96000 * 2) * 0.1
    paths = {rate: tmp_path / f"{rate}.wav" for rate in (44100, 48000, 96000)}
    for rate, path in paths.items():
        _write_pair_wav(path, [noise[: rate * 2]], rate)
    service = AnalysisService(AnalysisEngine())
    fix = "Fix: pair_overlap and _compute_pair in python-backend/services/analysis_service.py"

    # The response begins between two samples of the reference: the pair starts at the later one.
    late = pair_lines(
        service,
        _pair_source(paths[44100], 0),
        [_pair_source(paths[96000], 0, offset=0.004)],
        stft_options=_PAIR_OPTIONS,
    )["responses"][0]
    assert late["status"] == "ok" and late["startSeconds"] >= 0.004, fix

    # From sample 48001 to 50049: one whole FFT.
    exact = pair_lines(
        service,
        _pair_source(paths[48000], 0),
        [_pair_source(paths[48000], 0)],
        start_seconds=48000.96 / 48000,
        end_seconds=50049 / 48000,
        stft_options={"n_fft": 2048, "overlap_percent": 50.0, "window": "hann"},
    )["responses"][0]
    assert (exact["status"], exact["averages"]) == ("ok", 1), fix


def test_a_pair_half_a_sample_apart_is_cut_the_same_wherever_the_range_starts(tmp_path: Path) -> None:
    rate = 44100
    noise = np.random.default_rng(6).standard_normal(rate * 4) * 0.1
    reference, response = tmp_path / "reference.wav", tmp_path / "response.wav"
    _write_pair_wav(reference, [noise], rate)
    _write_pair_wav(response, [noise[220:]], rate)
    service = AnalysisService(AnalysisEngine())
    slopes = set()
    for start in np.arange(1.0, 1.02, 0.0007):
        _, _, [(_, pair, _)] = service.pair_rows(
            _pair_source(reference, 0),
            [_pair_source(response, 0, offset=0.005)],
            start_seconds=float(start),
            end_seconds=3.0,
            stft_options=_PAIR_OPTIONS,
        )
        assert pair.status == "ok"
        # A sample between the two turns the phase over the frequencies.
        slopes.add(float(np.median(np.abs(pair.rows[1][10:-10]))) > 0.5)
    assert len(slopes) == 1, (
        f"{slopes}. Fix: _compute_pair in python-backend/services/analysis_service.py (sample_time)"
    )


def test_a_pair_of_two_rates_keeps_its_delay_wherever_the_range_starts(tmp_path: Path) -> None:
    from scipy.signal import resample_poly

    sound = resample_poly(np.random.default_rng(7).standard_normal(8000 * 4) * 0.1, 6, 1)
    reference, response = tmp_path / "reference.wav", tmp_path / "response.wav"
    _write_pair_wav(reference, [sound], 48000)
    _write_pair_wav(response, [resample_poly(sound, 1, 6)], 8000)
    service = AnalysisService(AnalysisEngine())
    turned = []
    for start in (1.0, 1.00004, 1.00006, 1.0001):
        _, (n_fft, _, _), [(_, pair, _)] = service.pair_rows(
            _pair_source(reference, 0),
            [_pair_source(response, 0)],
            start_seconds=start,
            end_seconds=3.0,
            stft_options=_PAIR_OPTIONS,
        )
        turned.append(float(pair.rows[1][round(3000 * n_fft / 48000)]))
    assert np.max(np.abs(turned)) < np.deg2rad(2), (
        f"phase {np.rad2deg(turned)} deg at 3 kHz of one and the same sound. "
        "Fix: _compute_pair in python-backend/services/analysis_service.py"
    )


def test_a_pair_of_two_rates_is_compared_at_the_times_the_two_were_recorded(tmp_path: Path) -> None:
    from scipy.signal import resample_poly

    slow = np.random.default_rng(8).standard_normal(8000 * 4) * 0.1
    reference, response = tmp_path / "reference.wav", tmp_path / "response.wav"
    _write_pair_wav(reference, [resample_poly(slow, 6, 1)], 48000)
    # The response recording starts 0.5 s later; its offset puts both on the same timeline.
    _write_pair_wav(response, [slow[4000:]], 8000)
    pair = pair_lines(
        AnalysisService(AnalysisEngine()),
        _pair_source(reference, 0),
        [_pair_source(response, 0, offset=0.5)],
        stft_options={"n_fft": 4096, "overlap_percent": 50.0, "window": "hann"},
    )["responses"][0]

    assert pair["resampled"] is True
    assert pair["startSeconds"] == pytest.approx(0.5)
    coherence = np.median(np.asarray(pair["coherence"], dtype=float)[: 3500 * 4096 // 48000])
    assert coherence > 0.99, (
        f"median coherence {coherence:.3f} below 3.5 kHz of one sound recorded at 48 and 8 kHz, 0.5 s apart. "
        "Rule: a pair is cut at the same time of both recordings. "
        "Fix: _compute_pair in python-backend/services/analysis_service.py (y.offset where it resamples)"
    )


def test_pair_spectrum_reuses_cached_pairs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from services import analysis_service

    rate = 8000
    audio = tmp_path / "pair.wav"
    _write_pair_wav(audio, np.random.default_rng(4).standard_normal((2, rate * 2)), rate)
    service = AnalysisService(AnalysisEngine())
    calls = []
    compute = analysis_service._compute_pair
    monkeypatch.setattr(analysis_service, "_compute_pair", lambda *args: calls.append(args) or compute(*args))

    first = pair_lines(service, _pair_source(audio, 0), [_pair_source(audio, 1)], stft_options=_PAIR_OPTIONS)
    second = pair_lines(service, _pair_source(audio, 0), [_pair_source(audio, 1)], stft_options=_PAIR_OPTIONS)

    assert len(calls) == 1
    assert second["responses"] == first["responses"]


def test_pair_spectrum_labels_transfer_levels_between_units(tmp_path: Path) -> None:
    rate = 8000
    audio = tmp_path / "pair.wav"
    _write_pair_wav(audio, np.random.default_rng(5).standard_normal((2, rate * 2)) * 0.1, rate)
    labels = list(AnalysisEngine().get_file(audio).frame.labels)
    profile = {
        "schemaVersion": 1,
        "channels": [
            {
                "channelIndex": index,
                "expectedLabel": labels[index],
                "status": "calibrated",
                "factor": 1.0,
                "unit": unit,
                "referenceValue": 1.0,
            }
            for index, unit in enumerate(["m/s^2", "Pa"])
        ],
    }
    source = {**_pair_source(audio, 0), "calibrationProfile": profile}

    result = pair_lines(
        AnalysisService(AnalysisEngine()),
        source,
        [{**_pair_source(audio, 1), "calibrationProfile": profile}],
        stft_options=_PAIR_OPTIONS,
    )

    response = result["responses"][0]
    assert response["status"] == "ok"
    # The gain between two units is a level of their ratio: the kept line says the unit it is in.
    assert response["gainLevel"][0] == "Pa*s^2/m"


def test_browser_pair_spectrum_refuses_work_beyond_the_memory_budget(tmp_path: Path, monkeypatch) -> None:
    import browser_service
    from browser_service import create_service

    # Thirty seconds at 96 kHz fits the full budget, so the guard is shown against a smaller one.
    monkeypatch.setattr(browser_service, "MAX_ESTIMATED_BYTES", 512 * 1024 * 1024)
    browser = create_service()
    sources = []
    for rate, name in [(96000, "fine.wav"), (48000, "reference.wav"), (48000, "response.wav")]:
        audio = tmp_path / name
        _write_pair_wav(audio, np.random.default_rng(rate).standard_normal((1, rate * 30)) * 0.1, rate)
        browser.engine.load(name, audio.read_bytes())
        sources.append({"filePath": f"/sources/{name}", "channelIndex": 0, "offsetSeconds": 0.0})

    with pytest.raises(ValueError, match="memory budget"):
        pair_lines(browser, sources[0], sources[1:2])
    # A loop range bounds the work, so the same pair fits once only a few seconds are averaged.
    narrowed = pair_lines(browser, sources[0], sources[1:2], start_seconds=10.0, end_seconds=15.0)
    assert narrowed["responses"][0]["status"] == "ok"
    # So does an offset that leaves only a few seconds of overlap, or a single bound.
    shifted = pair_lines(browser, sources[0], [{**sources[1], "offsetSeconds": 25.0}])
    assert shifted["responses"][0]["status"] == "ok"
    tail = pair_lines(browser, sources[0], sources[1:2], start_seconds=25.0)
    assert tail["responses"][0]["status"] == "ok"
    # Thirty seconds at 48 kHz with the default settings is the common case and must fit.
    result = pair_lines(browser, sources[1], sources[2:])
    assert result["responses"][0]["status"] == "ok"


@pytest.mark.parametrize("sample", ["", "nan", "inf"])
def test_desktop_csv_with_non_finite_samples_is_an_input_error(tmp_path: Path, sample: str) -> None:
    csv = tmp_path / "accel.csv"
    csv.write_text("time,x\n0.0,0.1\n0.001," + sample + "\n0.002,0.3\n", encoding="utf-8")

    with pytest.raises(InputError, match="without a value, the first in line 3, column x"):
        AnalysisService(AnalysisEngine()).analyze(csv)


@pytest.mark.parametrize(("n_fft", "overlap"), [(256, 50), (1024, 75), (2048, 70), (512, 0)])
def test_the_cursor_spectrum_is_the_kept_stft_column_where_the_window_is_one_of_its_frames(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path, n_fft: int, overlap: int
) -> None:
    """With the file's STFT kept, a window that is one of its frames is read from that column (wandas reads only
    that column); a window that is not (pushed inside a file end) is a new FFT. Both give the FFT's numbers."""
    audio = tmp_path / "tones.wav"
    rate = 16000
    rng = np.random.default_rng(0)
    times = np.arange(rate) / rate
    samples = np.column_stack([0.5 * np.sin(2 * np.pi * 440 * times), 0.1 * rng.standard_normal(rate)])
    sf.write(audio, samples, rate, subtype="PCM_16")
    options = {"nFft": n_fft, "overlapPercent": overlap, "window": "hann"}
    cursors = (0.0, 0.003, 0.25, 0.5, 0.731, 0.999, 1.0)
    fresh = AnalysisService(AnalysisEngine())
    expected = {cursor: fresh.slice_rows(audio, cursor_norm=cursor, stft_options=options) for cursor in cursors}

    service = AnalysisService(AnalysisEngine())
    service.track_answers(audio, stft_options=options)  # keeps the file's STFT, as a Tracks row does
    ffts: list[int] = []
    original_fft = wd.ChannelFrame.fft

    def counted_fft(self: wd.ChannelFrame, *args: Any, **kwargs: Any) -> Any:
        ffts.append(1)
        return original_fft(self, *args, **kwargs)  # pyright: ignore[reportAttributeAccessIssue]

    monkeypatch.setattr(wd.ChannelFrame, "fft", counted_fft)
    hop = resolve_stft_params(len(times), options)[1]
    kept = service.engine.get_cached_spectrogram(audio, n_fft, hop, "hann")
    assert kept is not None
    used_columns = 0
    seen: set[int] = set()
    for cursor in cursors:
        before = len(ffts)
        found = service.slice_rows(audio, cursor_norm=cursor, stft_options=options)
        assert (found.start_sample, found.end_sample) == (expected[cursor].start_sample, expected[cursor].end_sample)
        # SciPy's STFT and NumPy's FFT round differently, most in the near-silent bins (about 1e-6 dB at -220 dB):
        # far below anything drawn or read (0.01 dB).
        np.testing.assert_allclose(found.rows, expected[cursor].rows, rtol=0, atol=1e-4)
        assert found.max_frequency_hz == expected[cursor].max_frequency_hz
        # wandas' own frame centres: is the window (centred at start + n_fft // 2) one of the kept STFT's frames?
        centres = np.asarray(kept.frame_center_times).reshape(-1) * rate
        is_frame = bool(np.any(np.isclose(centres, found.start_sample + n_fft // 2, rtol=0, atol=1e-6)))
        if found.start_sample not in seen:  # a window already answered comes from the slice cache
            assert (len(ffts) == before) == is_frame, (cursor, found.start_sample)
            used_columns += is_frame
        seen.add(found.start_sample)
    assert used_columns >= 3  # the column path is taken, not only the FFT
