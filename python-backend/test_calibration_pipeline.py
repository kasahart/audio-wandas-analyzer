from __future__ import annotations

import base64
import io
import json
import math
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
import wandas as wd

from services.analysis_engine import AnalysisEngine, file_content_id
from services.analysis_service import AnalysisService
from services.analyzer import analyze_from_frame
from services.backend_errors import InputError, StaleCalibrationError, error_payload
from services.calibration_profile import finite_source_channel_peaks, resolve_calibration_profile, source_channel_peaks
from transport import command_dispatch
from transport.protocol_schema import DEFINITIONS, first_violation


def _profile(labels: list[str], factors: list[float], units: list[str], refs: list[float]) -> dict[str, object]:
    return {
        "schemaVersion": 1,
        "channels": [
            {
                "channelIndex": index,
                "expectedLabel": label,
                "status": "calibrated",
                "source": "manual",
                "factor": factors[index],
                "unit": units[index],
                "referenceValue": refs[index],
            }
            for index, label in enumerate(labels)
        ],
    }


def test_channel_calibration_applies_to_linear_levels_and_raw_clipping() -> None:
    source = wd.from_numpy(
        np.array([[0.5, -0.5], [1.0, -1.0]], dtype=np.float64),
        sampling_rate=8_000,
        ch_labels=["microphone", "accelerometer"],
        ch_units=["FS", "FS"],
    )
    resolved = resolve_calibration_profile(
        _profile(
            ["microphone", "accelerometer"],
            [2.0, 0.5],
            ["Pa", "m/s^2"],
            [2e-5, 1.0],
        ),
        source,
    )

    result = analyze_from_frame(
        resolved.apply(source),
        "fixture.wav",
        raw_frame=source,
        calibration_profile=resolved,
    )

    microphone, accelerometer = result["channels"]
    assert result["schemaVersion"] == 2
    assert result["calibrationSignature"] == resolved.signature
    assert microphone["unit"] == "Pa"
    assert microphone["measurement"]["levelUnit"] == "dB SPL"
    assert microphone["measurement"]["levelReferenceLabel"] == "dB SPL re 20 µPa"
    assert microphone["peakAbsolute"] == 1.0
    assert math.isclose(microphone["peakLevelDb"], 20.0 * math.log10(1.0 / 2e-5))
    assert microphone["rawPeakFullScale"] == 0.5
    assert (microphone["clipping"], microphone["clippingSampleCount"]) == ("none", 0)

    assert accelerometer["unit"] == "m/s^2"
    assert accelerometer["peakAbsolute"] == 0.5
    assert math.isclose(accelerometer["peakLevelDb"], 20.0 * math.log10(0.5))
    assert accelerometer["rawPeakFullScale"] == 1.0
    assert (accelerometer["clipping"], accelerometer["clippingSampleCount"]) == ("possible", 2)


def test_unitless_numpy_profile_keeps_wandas_input_unit_reference() -> None:
    source = wd.from_numpy(
        np.array([[0.25, -0.25]], dtype=np.float64),
        sampling_rate=8_000,
        ch_labels=["input"],
    )
    resolved = resolve_calibration_profile(None, source)
    result = analyze_from_frame(source, "fixture.wav", raw_frame=source, calibration_profile=resolved)
    channel = result["channels"][0]

    assert channel["unit"] == ""
    assert channel["measurement"] == {
        "calibrationStatus": "uncalibrated",
        "calibrationSource": "default",
        "factor": 1.0,
        "linearUnit": "",
        "referenceValue": 1.0,
        "referenceUnit": "",
        "levelUnit": "dB",
        "levelReferenceLabel": "dB re 1 input unit",
        "calibrationSourceChanged": False,
    }
    assert math.isclose(channel["peakLevelDb"], 20.0 * math.log10(0.25))
    assert result["units"]["spectrumLevel"]["axisLabel"] == "Spectrum amplitude level [dB re 1 input unit]"


def test_full_scale_profile_is_uncalibrated_not_embedded_calibration() -> None:
    source = wd.from_numpy(
        np.array([[0.25, -0.25]], dtype=np.float64),
        sampling_rate=8_000,
        ch_labels=["input"],
        ch_units=["FS"],
    )

    resolved = resolve_calibration_profile(None, source)
    result = analyze_from_frame(source, "fixture.wav", raw_frame=source, calibration_profile=resolved)
    measurement = result["channels"][0]["measurement"]

    assert measurement["calibrationStatus"] == "uncalibrated"
    assert measurement["calibrationSource"] == "default"
    assert measurement["linearUnit"] == "FS"
    assert measurement["levelUnit"] == "dBFS"


@pytest.mark.parametrize(
    ("factor", "reference_value"),
    [
        (1e151, 1.0),
        (1e-151, 1.0),
        (1.0, 1e151),
        (1.0, 1e-151),
    ],
)
def test_calibration_values_are_bounded_before_wandas_analysis(
    factor: float,
    reference_value: float,
) -> None:
    source = wd.from_numpy(
        np.array([[0.25, -0.25]], dtype=np.float64),
        sampling_rate=8_000,
        ch_labels=["input"],
    )

    with pytest.raises(ValueError, match="between 1e-150 and 1e150"):
        resolve_calibration_profile(
            _profile(["input"], [factor], ["Pa"], [reference_value]),
            source,
        )


def test_calibration_factor_is_bounded_by_source_peak() -> None:
    source = wd.from_numpy(
        np.array([[1e10, -1e10]], dtype=np.float64),
        sampling_rate=8_000,
        ch_labels=["input"],
    )

    resolve_calibration_profile(_profile(["input"], [1e24], ["Pa"], [1.0]), source)
    with pytest.raises(StaleCalibrationError, match="safe limit.*source peak"):
        resolve_calibration_profile(_profile(["input"], [1.1e24], ["Pa"], [1.0]), source)


def test_calibration_factor_that_would_flush_the_peak_to_zero_is_rejected() -> None:
    # A 16-bit LSB peak times 1e-33 stays a normal float32; times 1e-35 it would read as the -240 dB floor.
    source = wd.from_numpy(np.array([[2**-15, -(2**-15)]], dtype=np.float32), sampling_rate=8_000, ch_labels=["in"])

    resolve_calibration_profile(_profile(["in"], [1e-33], ["Pa"], [1.0]), source)
    with pytest.raises(StaleCalibrationError, match="below the safe limit.*source peak"):
        resolve_calibration_profile(_profile(["in"], [1e-35], ["Pa"], [1.0]), source)


def test_calibration_rejects_non_finite_source_samples() -> None:
    source = wd.from_numpy(
        np.array([[0.0, np.inf]], dtype=np.float64),
        sampling_rate=8_000,
        ch_labels=["input"],
    )

    with pytest.raises(ValueError, match="contains non-finite samples"):
        resolve_calibration_profile(_profile(["input"], [1.0], ["Pa"], [1.0]), source)


def test_one_pass_source_peaks_match_the_per_channel_peaks() -> None:
    rng = np.random.default_rng(3)
    samples = rng.standard_normal((3, 4_097)).astype(np.float32)
    samples[1] *= -1.0
    samples[1, 17] = -7.5
    samples[2] = -0.0
    source = wd.from_numpy(samples, sampling_rate=8_000, ch_labels=["a", "b", "c"])

    peaks = finite_source_channel_peaks(source)

    assert peaks == source_channel_peaks(source)
    assert peaks[1] == 7.5
    assert math.copysign(1.0, peaks[2]) == 1.0


@pytest.mark.parametrize("bad", [np.nan, np.inf, -np.inf])
def test_one_pass_source_peaks_reject_non_finite_samples(bad: float) -> None:
    samples = np.zeros((2, 8), dtype=np.float32)
    samples[1, 3] = bad
    source = wd.from_numpy(samples, sampling_rate=8_000, ch_labels=["a", "b"])

    with pytest.raises(InputError, match="non-finite samples"):
        finite_source_channel_peaks(source)


def test_mixed_level_references_omit_aggregate_units() -> None:
    source = wd.from_numpy(
        np.array([[0.25, -0.25], [0.5, -0.5]], dtype=np.float64),
        sampling_rate=8_000,
        ch_labels=["microphone", "raw"],
    )
    payload = _profile(
        ["microphone", "raw"],
        [2.0, 1.0],
        ["Pa", "FS"],
        [2e-5, 1.0],
    )
    payload["channels"][1] = {
        "channelIndex": 1,
        "expectedLabel": "raw",
        "status": "uncalibrated",
        "source": "default",
        "factor": 1.0,
        "unit": "",
        "referenceValue": 1.0,
    }
    resolved = resolve_calibration_profile(payload, source)

    result = analyze_from_frame(
        resolved.apply(source),
        "fixture.wav",
        raw_frame=source,
        calibration_profile=resolved,
    )

    assert "units" not in result
    assert result["channels"][0]["measurement"]["levelUnit"] == "dB SPL"
    assert result["channels"][1]["measurement"]["levelUnit"] == "dB"


def test_real_wav_preserves_uncalibrated_domains_for_none_full_and_partial_profiles(tmp_path) -> None:
    file_path = tmp_path / "stereo.wav"
    samples = np.array(
        [
            [0.25, 0.5],
            [-0.25, -0.5],
            [0.125, 0.25],
            [-0.125, -0.25],
        ],
        dtype=np.float64,
    )
    sf.write(file_path, samples, 8_000, subtype="DOUBLE")
    engine = AnalysisEngine(cache_limit_bytes=16 * 1024 * 1024)
    service = AnalysisService(engine)
    cached = engine.get_file(file_path)
    labels = list(cached.frame.labels)

    uncalibrated = service.analyze(file_path)
    assert [channel["measurement"]["levelUnit"] for channel in uncalibrated["channels"]] == ["dBFS", "dBFS"]

    full_profile = _profile(labels, [2.0, 4.0], ["Pa", "Pa"], [2e-5, 20 * 1e-6])
    fully_calibrated = service.analyze(file_path, calibration_profile=full_profile)
    assert [channel["measurement"]["levelUnit"] for channel in fully_calibrated["channels"]] == [
        "dB SPL",
        "dB SPL",
    ]

    partial_profile = _profile(labels, [2.0, 1.0], ["Pa", "FS"], [2e-5, 1.0])
    partial_profile["channels"][1] = {
        "channelIndex": 1,
        "expectedLabel": labels[1],
        "status": "uncalibrated",
        "source": "default",
        "factor": 1.0,
        "unit": "",
        "referenceValue": 1.0,
    }
    _cached, partial_frame, resolved = engine.get_analysis(file_path, partial_profile)
    partially_calibrated = service.analyze(file_path, calibration_profile=partial_profile)

    assert partial_frame.channels[1].calibration == cached.frame.channels[1].calibration
    assert resolved.channels[1].status == "uncalibrated"
    assert resolved.channels[1].unit == cached.frame.channels[1].unit
    assert [channel["measurement"]["levelUnit"] for channel in partially_calibrated["channels"]] == [
        "dB SPL",
        "dBFS",
    ]


def test_csv_physical_values_are_never_clipped_but_a_full_scale_wav_is(tmp_path) -> None:
    time = np.arange(800) / 8_000
    tone = np.sin(2 * np.pi * 80 * time)
    wav_path = tmp_path / "full_scale.wav"
    sf.write(wav_path, tone, 8_000, subtype="DOUBLE")
    csv_path = tmp_path / "vibration.CSV"
    rows = "".join(f"{t},{value}\n" for t, value in zip(time, np.sqrt(2) * tone, strict=True))
    csv_path.write_text("time,accel\n" + rows, encoding="utf-8")
    service = AnalysisService(AnalysisEngine(cache_limit_bytes=16 * 1024 * 1024))

    wav = service.analyze(wav_path)["channels"][0]
    csv = service.analyze(csv_path)["channels"][0]

    assert wav["clipping"] == "clipped"
    assert (wav["fullScale"], csv["fullScale"]) == (True, False)
    assert csv["rawPeakFullScale"] > 1.4
    assert (csv["clipping"], csv["clippingSampleCount"]) == (None, 0)
    assert first_violation(DEFINITIONS["ChannelSummary"], csv) is None


@pytest.mark.parametrize("factor", [None, 20.0])
@pytest.mark.parametrize(
    ("subtype", "tops", "expected"),
    [
        # Loud is not clipped: 0.995 of full scale, held for ten samples.
        ("PCM_16", [0.995] * 10, ("none", 0)),
        ("PCM_16", [1.0], ("possible", 1)),
        ("PCM_16", [1.0, -1.0], ("possible", 2)),
        ("PCM_16", [1.0, -1.0, 1.0], ("clipped", 3)),
        ("PCM_24", [1.0, -1.0, 1.0], ("clipped", 3)),
        ("FLOAT", [1.0, -1.0, 1.0], ("clipped", 3)),
        # 16-bit samples kept in a float file top out at 32767/32768.
        ("FLOAT", [32767 / 32768] * 3, ("clipped", 3)),
        # A float file holds what is beyond 1, so nothing was cut.
        ("FLOAT", [1.0, 1.0, 1.0, 1.5, -2.0], ("over", 2)),
    ],
)
def test_clipping_is_told_by_the_samples_at_full_scale_before_calibration(
    tmp_path, subtype: str, tops: list[float], expected: tuple[str, int], factor: float | None
) -> None:
    samples = 0.25 * np.sin(np.arange(8_000))
    # Apart from each other: clipped tops need not be next to one another.
    samples[100 : 100 + 50 * len(tops) : 50] = tops
    path = tmp_path / "take.wav"
    sf.write(path, samples, 8_000, subtype=subtype)
    profile = None if factor is None else _profile(["ch0"], [factor], ["Pa"], [2e-5])

    channel = AnalysisService(AnalysisEngine()).analyze(path, calibration_profile=profile)["channels"][0]

    assert (channel["clipping"], channel["clippingSampleCount"]) == expected
    assert first_violation(DEFINITIONS["ChannelSummary"], channel) is None


def test_full_scale_comes_from_the_source_as_wandas_read_it_not_from_its_calibration(tmp_path) -> None:
    time = np.arange(800) / 8_000
    tone = np.sin(2 * np.pi * 80 * time)
    wav_path = tmp_path / "pair.wav"
    sf.write(wav_path, np.stack([tone, 0.5 * tone], axis=1), 8_000, subtype="DOUBLE")
    csv_path = tmp_path / "vibration.csv"
    csv_path.write_text("time,accel\n" + "".join(f"{t},{v}\n" for t, v in zip(time, tone, strict=True)))
    service = AnalysisService(AnalysisEngine(cache_limit_bytes=16 * 1024 * 1024))

    first_only = _profile(["ch0", "ch1"], [1.0, 1.0], ["Pa", "FS"], [2e-5, 1.0])
    first_only["channels"][1] = {**first_only["channels"][1], "status": "uncalibrated", "source": "default"}
    wav = service.analyze(wav_path, calibration_profile=first_only)["channels"]
    csv = service.analyze(csv_path, calibration_profile=_profile(["accel"], [1.0], ["Pa"], [2e-5]))["channels"]

    assert [(channel["fullScale"], channel["clipping"]) for channel in wav] == [(True, "clipped"), (True, "none")]
    assert [channel["measurement"]["levelReferenceLabel"] for channel in wav] == ["dB SPL re 20 µPa", "dBFS"]
    assert [channel["measurement"]["calibrationStatus"] for channel in wav] == ["calibrated", "uncalibrated"]
    assert (csv[0]["fullScale"], csv[0]["clipping"]) == (False, None)
    assert csv[0]["measurement"]["levelReferenceLabel"] == "dB SPL re 20 µPa"
    sources = [(channel["sourceUnit"], channel["sourceLevelReferenceLabel"]) for channel in [*wav, *csv]]
    assert sources == [("FS", "dBFS"), ("FS", "dBFS"), ("", "dB re 1 input unit")]


def test_micro_reference_prefix_attaches_to_non_pascal_unit() -> None:
    source = wd.from_numpy(
        np.array([[0.25, -0.25]], dtype=np.float64),
        sampling_rate=8_000,
        ch_labels=["voltage"],
    )
    resolved = resolve_calibration_profile(_profile(["voltage"], [1.0], ["V"], [2e-5]), source)
    result = analyze_from_frame(resolved.apply(source), "fixture.wav", raw_frame=source, calibration_profile=resolved)

    assert result["channels"][0]["measurement"]["levelReferenceLabel"] == "dB re 2e-05 V"


def test_profile_validation_is_strict_about_channel_labels() -> None:
    source = wd.from_numpy(
        np.ones((1, 4), dtype=np.float64),
        sampling_rate=8_000,
        ch_labels=["microphone"],
    )
    payload = _profile(["other"], [1.0], ["Pa"], [2e-5])

    with pytest.raises(StaleCalibrationError, match="label mismatch") as raised:
        resolve_calibration_profile(payload, source)
    assert error_payload(raised.value)["code"] == "stale-calibration"
    with pytest.raises(StaleCalibrationError, match="channel count mismatch"):
        resolve_calibration_profile(_profile(["microphone", "extra"], [1.0, 1.0], ["Pa", "Pa"], [2e-5, 2e-5]), source)


def test_error_payload_codes_and_messages() -> None:
    assert error_payload(InputError("bad points")) == {
        "code": "input-error",
        "kind": "invalid-input",
        "message": "bad points",
    }
    # Library and programming errors are backend faults, not something the user can fix.
    assert error_payload(ValueError("Out of range float values are not JSON compliant")) == {
        "code": "internal-error",
        "kind": "analysis-failed",
        "message": "Out of range float values are not JSON compliant",
    }
    assert error_payload(KeyError("file")) == {"code": "internal-error", "kind": "analysis-failed", "message": "'file'"}
    assert error_payload(RuntimeError()) == {
        "code": "internal-error",
        "kind": "analysis-failed",
        "message": "RuntimeError",
    }


def test_spectrogram_cache_is_partitioned_by_calibration_signature(tmp_path) -> None:
    file_path = tmp_path / "tone.wav"
    samples = np.sin(2.0 * np.pi * 1_000 * np.arange(512) / 8_000) * 0.25
    sf.write(file_path, samples, 8_000, subtype="DOUBLE")
    engine = AnalysisEngine(cache_limit_bytes=16 * 1024 * 1024)
    cached = engine.get_file(file_path)
    labels = list(cached.frame.labels)

    first = _profile(labels, [1.0], ["Pa"], [2e-5])
    second = _profile(labels, [2.0], ["Pa"], [2e-5])
    engine.get_spectrogram(file_path, 64, 32, "hann", first)
    engine.get_spectrogram(file_path, 64, 32, "hann", second)

    assert len(cached.spectrograms) == 2
    assert len({key[0] for key in cached.spectrograms}) == 2


def test_backend_analysis_is_calibrated_but_wav_export_stays_raw(tmp_path) -> None:
    file_path = tmp_path / "source.wav"
    samples = np.array([0.5, -0.5, 0.25, -0.25], dtype=np.float64)
    sf.write(file_path, samples, 8_000, subtype="DOUBLE")
    engine = AnalysisEngine(cache_limit_bytes=16 * 1024 * 1024)
    service = AnalysisService(engine)
    cached = engine.get_file(file_path)
    labels = list(cached.frame.labels)
    profile = _profile(labels, [2.0], ["Pa"], [2e-5])

    analysed = command_dispatch.handle_analyze(
        service, {"filePath": str(file_path), "calibrationProfile": profile, "analysisRevision": 4}
    )
    assert analysed["analysisRevision"] == 4
    assert math.isclose(analysed["channels"][0]["peakAbsolute"], 1.0)
    peak = command_dispatch.handle_region_peak(
        service,
        {"sources": [{"filePath": str(file_path), "startNorm": 0.0, "endNorm": 1.0, "calibrationProfile": profile}]},
    )
    assert math.isclose(peak["peak"], 1.0)

    wav_result = command_dispatch.handle_export_wav_loop(
        service,
        {"filePath": str(file_path), "startNorm": 0.0, "endNorm": 1.0},
    )
    exported, sample_rate = sf.read(io.BytesIO(base64.b64decode(wav_result["wavBase64"])), dtype="float64")
    assert sample_rate == 8_000
    np.testing.assert_allclose(exported, samples, atol=1.0 / 32768.0)


@pytest.mark.parametrize(
    ("subtype", "dtype"),
    [
        ("PCM_16", np.float32),
        ("PCM_24", np.float32),
        ("PCM_32", np.float64),
        ("FLOAT", np.float32),
        ("DOUBLE", np.float64),
    ],
)
def test_files_are_cached_in_the_dtype_that_holds_every_sample_of_their_format_exactly(tmp_path, subtype, dtype):
    # 16- and 24-bit PCM and float32 fit in float32 exactly; 32-bit PCM and 64-bit float do not, and stay float64.
    file_path = tmp_path / f"take-{subtype}.wav"
    rng = np.random.default_rng(7)
    samples = np.clip(rng.normal(scale=0.3, size=(2_048, 2)), -1.0, 1.0)
    sf.write(file_path, samples, 8_000, subtype=subtype)
    cached = AnalysisEngine(cache_limit_bytes=16 * 1024 * 1024).get_file(file_path)

    expected = wd.read(file_path, dtype=np.float64).data
    assert cached.frame.data.dtype == dtype
    assert cached.frame_nbytes == samples.size * np.dtype(dtype).itemsize
    np.testing.assert_array_equal(cached.frame.data, expected)


def test_a_float64_source_keeps_samples_a_float32_step_apart_through_its_samples_stft_and_delta(tmp_path) -> None:
    # Two 64-bit float files 0.5 and 0.5 + 2^-30 (a float32 step at 0.5 is 2^-24): read in float32 they would be one.
    rate, step = 8_000, 2.0**-30
    tone = np.sin(2 * np.pi * 1000 * np.arange(4_096) / rate)
    paths = []
    for name, offset in [("a", 0.0), ("b", step)]:
        path = tmp_path / f"{name}.wav"
        sf.write(path, (0.5 + offset) * tone + offset, rate, subtype="DOUBLE")
        paths.append(path)
    engine = AnalysisEngine(cache_limit_bytes=64 * 1024 * 1024)
    a, b = (engine.get_file(path) for path in paths)
    assert a.frame.data.dtype == b.frame.data.dtype == np.float64
    # The samples' Δ is the source's, never 0.
    delta = np.asarray(b.frame.data) - np.asarray(a.frame.data)
    np.testing.assert_allclose(delta.reshape(-1), step * tone + step, rtol=0, atol=1e-15)
    assert np.max(delta) == pytest.approx(2 * step, rel=1e-5)
    # The STFT of each, cached in complex128 of float64 samples: their 1 kHz bins differ as the sources do.
    first, second = (engine.get_spectrogram(path, 256, 128, "hann") for path in paths)
    assert np.asarray(first.data).dtype == np.complex128
    bin_1k = round(1000 / (rate / 256))
    rows = [np.asarray(spectrogram.data).reshape(-1, *spectrogram.shape[-2:])[0] for spectrogram in (first, second)]
    cell = [np.abs(row[bin_1k, 4]) for row in rows]
    ratio = cell[1] / cell[0]
    assert ratio - 1 == pytest.approx(step / 0.5, rel=1e-3)


def _tone_file(path, amplitude: float = 0.25) -> None:
    tone = amplitude * np.sin(2 * np.pi * 1000 * np.arange(8000) / 8000)
    sf.write(path, np.stack([tone, tone], axis=1), 8000, subtype="FLOAT")


def test_a_calibration_confirmed_for_other_content_of_the_file_is_not_applied_and_says_so(tmp_path) -> None:
    file = tmp_path / "a.wav"
    _tone_file(file)
    engine = AnalysisEngine()
    cached = engine.get_file(file)
    labels = [str(label) for label in cached.frame.labels]
    profile = _profile(labels, [20.0, 20.0], ["Pa", "Pa"], [2e-5, 2e-5])
    channels = profile["channels"]
    assert isinstance(channels, list)
    channels[0]["sourceContentId"] = cached.content_id
    channels[1]["sourceContentId"] = "sha256:other"

    _cached, frame, resolved = engine.get_analysis(file, profile)

    assert [channel.status for channel in resolved.channels] == ["calibrated", "uncalibrated"]
    assert [channel.source_changed for channel in resolved.channels] == [False, True]
    assert (frame.channels[0].unit, frame.channels[1].unit) == ("Pa", cached.frame.channels[1].unit)
    measurements = [
        channel["measurement"]
        for channel in analyze_from_frame(frame, file, raw_frame=cached.frame, calibration_profile=resolved)["channels"]
    ]
    assert measurements[0]["calibrationSourceChanged"] is False
    assert measurements[1]["calibrationSourceChanged"] is True
    assert first_violation(DEFINITIONS["ChannelMeasurementContext"], measurements[1]) is None


def test_a_recording_replaced_under_its_name_loses_the_calibration_made_for_the_old_one(tmp_path) -> None:
    file = tmp_path / "a.wav"
    _tone_file(file)
    engine = AnalysisEngine()
    cached = engine.get_file(file)
    profile = _profile([str(label) for label in cached.frame.labels], [20.0, 20.0], ["Pa", "Pa"], [2e-5, 2e-5])
    channels = profile["channels"]
    assert isinstance(channels, list)
    for channel in channels:
        channel["sourceContentId"] = cached.content_id
    assert not engine.get_analysis(file, profile)[2].is_identity

    _tone_file(file, amplitude=0.5)
    resolved = engine.get_analysis(file, profile)[2]

    assert resolved.is_identity
    assert all(channel.source_changed for channel in resolved.channels)
    # Same answers as with no profile at all, so the same signature: nothing is computed twice.
    assert resolved.signature == engine.get_analysis(file, None)[2].signature


def test_a_calibration_stored_before_the_content_was_kept_still_applies(tmp_path) -> None:
    file = tmp_path / "a.wav"
    _tone_file(file)
    engine = AnalysisEngine()
    labels = [str(label) for label in engine.get_file(file).frame.labels]

    resolved = engine.get_analysis(file, _profile(labels, [20.0, 20.0], ["Pa", "Pa"], [2e-5, 2e-5]))[2]

    assert [channel.status for channel in resolved.channels] == ["calibrated", "calibrated"]


def test_a_calibration_stays_when_only_the_files_times_permissions_or_links_change(tmp_path) -> None:
    import os

    file = tmp_path / "a.wav"
    _tone_file(file)
    engine = AnalysisEngine()
    cached = engine.get_file(file)
    profile = _profile([str(label) for label in cached.frame.labels], [20.0, 20.0], ["Pa", "Pa"], [2e-5, 2e-5])
    channels = profile["channels"]
    assert isinstance(channels, list)
    for channel in channels:
        channel["sourceContentId"] = cached.content_id
    before = cached.version

    os.chmod(file, 0o600)
    os.utime(file, ns=(1, 1))
    os.link(file, tmp_path / "linked.wav")
    restored = tmp_path / "restored.wav"
    restored.write_bytes(file.read_bytes())
    os.replace(restored, file)

    after, _frame, resolved = engine.get_analysis(file, profile)
    assert after.version != before  # the file was read again as another version of the same content
    assert [channel.status for channel in resolved.channels] == ["calibrated", "calibrated"]
    assert not any(channel.source_changed for channel in resolved.channels)


SEQUENCE = Path(__file__).resolve().parents[1] / "src" / "test" / "fixtures" / "calibration-replace-2ch.json"


def test_a_two_channel_recording_replaced_and_confirmed_again_on_one_channel(tmp_path) -> None:
    """The backend's half of calibration-replace-2ch.json (#901); the store's half is in calibrationContracts.test.ts.
    Each step's stored profile is applied to the file then on disk: what applies, and what says it was set aside."""
    fixture = json.loads(SEQUENCE.read_text(encoding="utf-8"))
    # Each recording written once and its bytes kept: libsndfile stamps a FLOAT WAV's PEAK chunk with the time, so
    # writing the same samples again a second later would be other content (Codex on #921).
    recordings: dict[str, bytes] = {}
    for name, amplitude in (("old", 0.25), ("new", 0.5)):
        _tone_file(tmp_path / f"{name}.wav", amplitude=amplitude)
        recordings[name] = (tmp_path / f"{name}.wav").read_bytes()
    contents = {f"<{name}>": file_content_id(tmp_path / f"{name}.wav") for name in recordings}
    file = tmp_path / "a.wav"
    for step in fixture["steps"]:
        file.write_bytes(recordings[step["onDisk"]])
        # A fresh engine per step: rewrites of one size within one timestamp tick would look unchanged to its cache.
        engine = AnalysisEngine()
        assert [str(label) for label in engine.get_file(file).frame.labels] == fixture["labels"]
        profile = json.loads(json.dumps(step["profile"]))
        for channel in profile["channels"]:
            if "sourceContentId" in channel:
                channel["sourceContentId"] = contents[channel["sourceContentId"]]

        cached, frame, resolved = engine.get_analysis(file, profile)

        assert cached.content_id == contents["<" + step["onDisk"] + ">"]
        assert [channel.status for channel in resolved.channels] == step["applied"], (
            f"Rule: a channel's calibration applies only to the content it was confirmed for (#896, #901); step "
            f"{step['step']!r}. Fix: calibration_profile._resolve_entry compares sourceContentId with the file read"
        )
        assert [channel.source_changed for channel in resolved.channels] == step["sourceChanged"]
        units = [frame.channels[index].unit for index in range(2)]
        assert units == ["Pa" if status == "calibrated" else "FS" for status in step["applied"]]
