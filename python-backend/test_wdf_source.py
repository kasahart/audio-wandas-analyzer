"""A .wdf (wandas' own file: a Frame saved whole) opened as a recording: its samples and the calibration saved in it."""

from __future__ import annotations

import math
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
import wandas as wd

from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.backend_errors import UnreadableFileError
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
    assert (calibrated["fullScale"], calibrated["clipped"]) == (False, None)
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


def test_a_calibration_entered_for_a_wdf_channel_replaces_the_one_saved_in_it(tmp_path: Path) -> None:
    file = _calibrated_wdf(tmp_path)
    engine = AnalysisEngine()
    labels = [str(label) for label in engine.get_file(file).frame.labels]
    entered = {
        "schemaVersion": 1,
        "channels": [
            {
                "channelIndex": 0,
                "expectedLabel": labels[0],
                "status": "calibrated",
                "source": "manual",
                "factor": 2.0,
                "unit": "Pa",
                "referenceValue": 2e-5,
            },
            {"channelIndex": 1, "expectedLabel": labels[1], "status": "uncalibrated", "source": "default"},
        ],
    }

    _cached, frame, resolved = engine.get_analysis(file, entered)

    assert (resolved.channels[0].source, resolved.channels[0].factor) == ("manual", 2.0)
    assert math.isclose(float(np.max(np.abs(frame.data[0]))), AMPLITUDE * 2.0, rel_tol=1e-6)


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
