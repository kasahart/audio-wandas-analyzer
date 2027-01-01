"""A .wdf (wandas' own file: a Frame saved whole) opened as a recording: its samples and the calibration saved in it."""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
import wandas as wd

from browser_service import create_service
from conftest import picked
from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.backend_errors import InputError, UnreadableFileError
from transport import command_dispatch

AMPLITUDE = 0.25
FACTOR = 20.0


def _wav(path: Path) -> Path:
    tone = AMPLITUDE * np.sin(2 * np.pi * 1000 * np.arange(8000) / 8000)
    sf.write(path, np.stack([tone, tone], axis=1), 8000, subtype="FLOAT")
    return path


def _calibrated_wdf(tmp_path: Path) -> Path:
    """Channel 0 calibrated to Pa (factor 20, re 20 µPa), channel 1 left as read: full scale."""
    source = wd.read(_wav(tmp_path / "a.wav"))
    source.with_calibration({0: wd.ChannelCalibration(factor=FACTOR, unit="Pa", ref=2e-5)}).save(tmp_path / "a.wdf")
    return tmp_path / "a.wdf"


def test_a_wdf_opens_as_a_recording_with_the_calibration_saved_in_it(tmp_path: Path) -> None:
    file = _calibrated_wdf(tmp_path)
    engine = AnalysisEngine()

    result = command_dispatch.handle_analyze(AnalysisService(engine), {"filePath": str(file)})

    assert (result["sampleRateHz"], result["sampleCount"], result["channelCount"]) == (8000.0, 8000, 2)
    calibrated, as_read = result["channels"]
    assert calibrated["measurement"]["calibrationStatus"] == "calibrated"
    assert calibrated["measurement"]["calibrationSource"] == "embedded"
    assert calibrated["measurement"]["factor"] == FACTOR
    assert calibrated["measurement"]["linearUnit"] == "Pa"
    assert calibrated["measurement"]["referenceValue"] == 2e-5
    # The samples are the file's, in its unit: 0.25 FS x 20 Pa/FS, applied once.
    assert math.isclose(calibrated["peakAbsolute"], AMPLITUDE * FACTOR, rel_tol=1e-6)
    assert math.isclose(calibrated["peakLevelDb"], 20 * math.log10(AMPLITUDE * FACTOR / 2e-5), rel_tol=1e-6)
    # A physical unit has no full scale to clip against.
    assert (calibrated["fullScale"], calibrated["clipping"]) == (False, None)
    assert as_read["measurement"]["calibrationStatus"] == "uncalibrated"
    assert as_read["measurement"]["calibrationSource"] == "default"
    assert math.isclose(as_read["peakAbsolute"], AMPLITUDE, rel_tol=1e-6)
    assert as_read["fullScale"] is True


def test_a_wdfs_calibration_is_read_from_the_file_whatever_a_stored_profile_says_of_it(tmp_path: Path) -> None:
    file = _calibrated_wdf(tmp_path)
    engine = AnalysisEngine()
    labels = [str(label) for label in engine.get_file(file).frame.labels]
    own = engine.get_analysis(file, None)[2]

    def channel(index: int, **fields: object) -> dict[str, object]:
        return {"channelIndex": index, "expectedLabel": labels[index], "factor": 1.0, "unit": "", **fields}

    # The profile the analysis answered, sent back with values of another file; and a channel set to "not calibrated".
    for stored in (
        [
            channel(0, status="calibrated", source="embedded", factor=3.0, unit="V", referenceValue=1.0),
            channel(1, status="uncalibrated", source="default", referenceValue=1.0),
        ],
        [
            channel(0, status="uncalibrated", source="default", referenceValue=1.0),
            channel(1, status="uncalibrated", source="default", referenceValue=1.0),
        ],
    ):
        _cached, frame, resolved = engine.get_analysis(file, {"schemaVersion": 1, "channels": stored})

        assert resolved.signature == own.signature
        assert (resolved.channels[0].source, resolved.channels[0].factor, resolved.channels[0].unit) == (
            "embedded",
            FACTOR,
            "Pa",
        )
        assert math.isclose(float(np.max(np.abs(frame.data[0]))), AMPLITUDE * FACTOR, rel_tol=1e-6)


def _entered(labels: list[str], factor: float, unit: str, reference: float) -> dict[str, object]:
    """A profile with channel 0 calibrated by hand and channel 1 left as the file gives it."""
    return {
        "schemaVersion": 1,
        "channels": [
            {
                "channelIndex": 0,
                "expectedLabel": labels[0],
                "status": "calibrated",
                "source": "manual",
                "factor": factor,
                "unit": unit,
                "referenceValue": reference,
            },
            {"channelIndex": 1, "expectedLabel": labels[1], "status": "uncalibrated", "source": "default"},
        ],
    }


def _processed_wdf(tmp_path: Path) -> Path:
    """The calibrated recording after an operation: wandas has applied the factor, so the file holds samples in Pa
    with a factor of 1."""
    source = wd.read(_wav(tmp_path / "b.wav"))
    calibrated = source.with_calibration({0: wd.ChannelCalibration(factor=FACTOR, unit="Pa", ref=2e-5)})
    (calibrated * 1.0).save(tmp_path / "processed.wdf")
    return tmp_path / "processed.wdf"


@pytest.mark.parametrize("saved", ["with its factor", "with the factor applied"])
def test_a_factor_entered_for_a_wdf_channel_is_of_the_values_the_file_gives(tmp_path: Path, saved: str) -> None:
    # Both files give 0.25 FS x 20 = 5 Pa on channel 0, whichever way wandas saved the factor. A factor entered is
    # of that value, as the app shows it and as the calibration form says ("physical = input value x factor").
    file = _calibrated_wdf(tmp_path) if saved == "with its factor" else _processed_wdf(tmp_path)
    engine = AnalysisEngine()
    labels = [str(label) for label in engine.get_file(file).frame.labels]
    shown = command_dispatch.handle_analyze(AnalysisService(engine), {"filePath": str(file)})["channels"][0]
    assert math.isclose(shown["peakAbsolute"], AMPLITUDE * FACTOR, rel_tol=1e-6)
    assert shown["measurement"]["linearUnit"] == "Pa"

    _cached, frame, resolved = engine.get_analysis(file, _entered(labels, 1.05, "Pa", 2e-5))

    assert (resolved.channels[0].source, resolved.channels[0].factor) == ("manual", 1.05)
    assert math.isclose(float(np.max(np.abs(frame.data[0]))), AMPLITUDE * FACTOR * 1.05, rel_tol=1e-6)
    # The other channel is still the file's own.
    assert math.isclose(float(np.max(np.abs(frame.data[1]))), AMPLITUDE, rel_tol=1e-6)

    analyzed = command_dispatch.handle_analyze(
        AnalysisService(engine), {"filePath": str(file), "calibrationProfile": _entered(labels, 1.05, "Pa", 2e-5)}
    )["channels"][0]
    assert analyzed["measurement"]["calibrationSource"] == "manual"
    assert analyzed["measurement"]["factor"] == 1.05
    assert math.isclose(analyzed["peakAbsolute"], AMPLITUDE * FACTOR * 1.05, rel_tol=1e-6)


def test_a_factor_entered_for_a_wdf_channel_is_checked_against_the_values_the_file_gives(tmp_path: Path) -> None:
    file = _calibrated_wdf(tmp_path)
    engine = AnalysisEngine()
    labels = [str(label) for label in engine.get_file(file).frame.labels]

    # The largest factor a channel may take is of its peak: 2e33 for the 5 Pa the file gives, 4e34 for the 0.25
    # stored in it. 1e34 is between the two, so it is refused only when checked against the 5 Pa it is a factor of.
    with pytest.raises(InputError):
        engine.get_analysis(file, _entered(labels, 1e34, "Pa", 2e-5))
    engine.get_analysis(file, _entered(labels, 1e33, "Pa", 2e-5))


def test_a_wdf_saved_from_an_uncalibrated_recording_is_uncalibrated(tmp_path: Path) -> None:
    wd.read(_wav(tmp_path / "a.wav")).save(tmp_path / "plain.wdf")

    resolved = AnalysisEngine().get_analysis(tmp_path / "plain.wdf", None)[2]

    assert [(channel.status, channel.source, channel.unit) for channel in resolved.channels] == [
        ("uncalibrated", "default", "FS"),
        ("uncalibrated", "default", "FS"),
    ]


def test_a_wdf_that_holds_no_time_signal_is_refused_with_what_it_holds(tmp_path: Path) -> None:
    wd.read(_wav(tmp_path / "a.wav")).fft().save(tmp_path / "spectrum.wdf")

    with pytest.raises(UnreadableFileError, match=r"spectrum\.wdf holds a SpectralFrame, not a time signal"):
        AnalysisEngine().get_file(tmp_path / "spectrum.wdf")


def test_a_file_that_is_not_wdf_under_the_name_is_refused_as_unreadable(tmp_path: Path) -> None:
    (tmp_path / "broken.wdf").write_bytes(b"not an HDF5 file")

    with pytest.raises(UnreadableFileError, match=r"Unable to read broken\.wdf"):
        AnalysisEngine().get_file(tmp_path / "broken.wdf")


def test_the_readers_of_many_files_read_a_wdf_as_a_track_does(tmp_path: Path) -> None:
    # A folder lists its .wdf files, so the folder table's Calibrate all and the summary read them too: the values
    # and the factor range are of what the file gives (5 Pa), as on a track.
    from services.calibration_survey import survey_calibration_source
    from services.summary_index import levels, summarize
    from services.summary_rows import resolved_calibration

    file = _calibrated_wdf(tmp_path)

    surveyed = survey_calibration_source(str(file))
    summary = summarize(file, 0, {"levels": ["Z"], "bands": []})

    channels = surveyed["channels"]
    assert isinstance(channels, list)
    assert math.isclose(channels[0]["peak"], AMPLITUDE * FACTOR, rel_tol=1e-6)
    # Calibrate all leaves the file's own calibration as it is; the channel with none can take one.
    assert [channel["embedded"] for channel in channels] == [True, False]
    assert summary["unit"] == "Pa"
    assert math.isclose(summary["peaks"][0], AMPLITUDE * FACTOR, rel_tol=1e-6)
    assert math.isclose(summary["rms"]["Z"], AMPLITUDE * FACTOR / math.sqrt(2), rel_tol=1e-3)

    # The summary's levels are those of 5 Pa, once: calibrated by the file, the factor not applied again.
    expected = 20 * math.log10(AMPLITUDE * FACTOR / math.sqrt(2) / 2e-5)
    own, state, _why = resolved_calibration(summary, 0, None)
    assert (state, own is not None and own.source) == ("calibrated", "embedded")
    made = levels(summary, own)
    assert (made["calibrated"], made["unit"]) == (True, "Pa")
    assert math.isclose(made["leq"]["Z"], expected, abs_tol=0.01)
    # The track's answer for the channel (factor 20) gives the same levels: the file's factor is in the values.
    engine = AnalysisEngine()
    _cached, _frame, resolved = engine.get_analysis(file, None)
    assert resolved.channels[0].factor == FACTOR
    assert math.isclose(levels(summary, resolved.channels[0])["leq"]["Z"], expected, abs_tol=0.01)
    # A factor entered is of the file's values, in the summary as on the track.
    labels = [str(label) for label in engine.get_file(file).frame.labels]
    entered, state, _why = resolved_calibration(summary, 0, _entered(labels, 1.05, "Pa", 2e-5))
    assert state == "calibrated"
    # A calibration entered for other content is left out and said so; the file's own still applies. So does it
    # under a profile of other channels: the row is with the other Pa rows, not in a lane of its own.
    stale = _entered(labels, 1.05, "Pa", 2e-5)
    stale["channels"][0]["sourceContentId"] = "sha256:" + "0" * 64  # type: ignore[index]
    left_out, state, _why = resolved_calibration(summary, 0, stale)
    assert (state, left_out is not None and left_out.source) == ("sourceChanged", "embedded")
    assert math.isclose(levels(summary, left_out)["leq"]["Z"], expected, abs_tol=0.01)
    other, state, why = resolved_calibration(summary, 0, _entered(["x", "y"], 1.05, "Pa", 2e-5))
    assert state == "invalid" and why
    assert levels(summary, other)["calibrated"] is True
    assert math.isclose(levels(summary, entered)["leq"]["Z"], expected + 20 * math.log10(1.05), abs_tol=0.01)


def test_a_wdf_that_is_refused_says_why_once(tmp_path: Path) -> None:
    from services.calibration_survey import survey_calibration_source

    wd.read(_wav(tmp_path / "c.wav")).fft().save(tmp_path / "spectrum.wdf")

    for read in (
        lambda: AnalysisEngine().get_file(tmp_path / "spectrum.wdf"),
        lambda: survey_calibration_source(str(tmp_path / "spectrum.wdf")),
    ):
        with pytest.raises(UnreadableFileError) as refused:
            read()
        assert str(refused.value).startswith("spectrum.wdf holds a SpectralFrame"), str(refused.value)


def test_the_browser_version_opens_a_wdf_as_vs_code_does(tmp_path: Path) -> None:
    """Rule: a .wdf opens with the calibration it holds in both versions (docs/user-guide.md). Fix: BrowserEngine.load
    in python-backend/browser_service.py."""
    file = _calibrated_wdf(tmp_path)
    service = create_service()

    path = service.engine.load("folder/a.WDF", picked(file.read_bytes()))["filePath"]

    def channels(answered: AnalysisService, name: str) -> object:
        return command_dispatch.handle_analyze(answered, {"filePath": name})["channels"]

    assert path == "/sources/folder/a.WDF"
    assert channels(service, path) == channels(AnalysisService(AnalysisEngine()), str(file))


def test_the_browser_version_says_why_a_wdf_does_not_open(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    engine = create_service().engine
    wd.read(_wav(tmp_path / "a.wav")).fft().save(tmp_path / "spectrum.wdf")
    with pytest.raises(UnreadableFileError, match=r"^folder's\.wdf holds a SpectralFrame, not a time signal"):
        engine.load("one/folder's.wdf", picked((tmp_path / "spectrum.wdf").read_bytes()))
    with pytest.raises(UnreadableFileError, match="Unable to read WDF"):
        engine.load("broken.wdf", picked(b"not one" * 100))
    monkeypatch.setattr("services.free_memory.free_memory_bytes", lambda: 1000)
    with pytest.raises(InputError, match="too large for the browser's memory budget"):
        engine.load("a.wdf", picked(_calibrated_wdf(tmp_path).read_bytes()))
