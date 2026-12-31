"""Calibrate all (#900): a file's content id and channels' factor ranges, by the rule a track's calibration uses."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
import wandas as wd

from services.analysis_engine import AnalysisEngine, file_content_id
from services.analysis_service import AnalysisService
from services.backend_errors import InputError, StaleCalibrationError, UnreadableFileError
from services.calibration_profile import resolve_calibration_profile, safe_factor_range
from services.calibration_survey import survey_calibration_source
from transport import command_dispatch
from transport.protocol_schema import DEFINITIONS, first_violation


def _write(path: Path, samples: np.ndarray, subtype: str = "PCM_16") -> Path:
    sf.write(path, samples, 8000, subtype=subtype)
    return path


def _profile(label: str, factor: float) -> dict[str, object]:
    return {
        "schemaVersion": 1,
        "channels": [
            {
                "channelIndex": 0,
                "expectedLabel": label,
                "status": "calibrated",
                "source": "manual",
                "factor": factor,
                "unit": "Pa",
                "referenceValue": 2e-5,
            }
        ],
    }


def test_survey_names_the_content_and_each_channels_peak_and_factor_range(tmp_path: Path) -> None:
    samples = np.zeros((800, 2))
    samples[10, 0] = 0.5
    path = _write(tmp_path / "two.wav", samples)
    result = survey_calibration_source(str(path))
    assert first_violation(DEFINITIONS["CalibrationSurveyResult"], result) is None, (
        "Rule: the reply matches the protocol schema. Fix: services/calibration_survey.py or CalibrationSurveyResult"
    )
    assert result["contentId"] == file_content_id(path), (
        "Rule: a bulk calibration names the content the analysis would name (#896). "
        "Fix: calibration_survey uses analysis_engine.file_content_id"
    )
    channels = result["channels"]
    assert isinstance(channels, list)
    frame = wd.read(path)
    assert [channel["label"] for channel in channels] == [str(label) for label in frame.labels]
    assert channels[0]["peak"] == pytest.approx(0.5, abs=1e-4)
    assert channels[1]["peak"] == 0.0
    assert (channels[0]["factorMin"], channels[0]["factorMax"]) == safe_factor_range(channels[0]["peak"])
    # Silence takes any factor of the safe scalar range.
    assert (channels[1]["factorMin"], channels[1]["factorMax"]) == (1e-150, 1e150)
    assert "timeInName" not in result, (
        "Rule: a name that says no recording time gives none (#944). Fix: calibration_survey leaves timeInName out"
    )


def test_survey_gives_the_time_the_name_says_by_the_trend_views_rule(tmp_path: Path) -> None:
    from services.recording_time import time_in_name

    path = _write(tmp_path / "L1_20260901_080000.wav", np.zeros((800, 1)))
    result = survey_calibration_source(str(path))
    assert first_violation(DEFINITIONS["CalibrationSurveyResult"], result) is None
    assert result["timeInName"] == time_in_name(path.name), (
        "Rule: Calibrate all reads a recording's time from its name as the trend view does, not from the file's "
        "times, which a copy rewrites (#944). Fix: calibration_survey answers recording_time.time_in_name"
    )


def test_the_range_is_the_one_a_track_is_checked_by(tmp_path: Path) -> None:
    """A factor inside the surveyed range resolves on the track; one past either end is refused as stale."""
    samples = np.full((800, 1), 1e-30, dtype=np.float32)
    path = _write(tmp_path / "quiet.wav", samples, subtype="FLOAT")
    survey = survey_calibration_source(str(path))
    channel = survey["channels"][0]  # type: ignore[index]
    frame = wd.read(path, dtype=np.float32)
    label = str(frame.labels[0])
    for factor in (channel["factorMin"], channel["factorMax"]):
        resolve_calibration_profile(_profile(label, factor), frame)
    for factor in (channel["factorMin"] / 2, channel["factorMax"] * 2):
        with pytest.raises(StaleCalibrationError):
            resolve_calibration_profile(_profile(label, factor), frame)


def test_a_file_that_cannot_be_used_is_said_so(tmp_path: Path) -> None:
    with pytest.raises(UnreadableFileError):
        survey_calibration_source(str(tmp_path / "missing.wav"))
    (tmp_path / "text.wav").write_text("not audio")
    with pytest.raises(UnreadableFileError):
        survey_calibration_source(str(tmp_path / "text.wav"))
    with pytest.raises(InputError):
        safe_factor_range(float("nan"))


def test_dispatch_answers_calibration_survey(tmp_path: Path) -> None:
    path = _write(tmp_path / "one.wav", np.full((800, 1), 0.25))
    command = command_dispatch.validate_request({"cmd": "calibration-survey", "requestId": "s1", "filePath": str(path)})
    result = command_dispatch.dispatch(command, AnalysisService(AnalysisEngine()))
    assert result["contentId"] == file_content_id(path)


def test_the_browser_s_survey_of_a_loaded_recording_is_the_file_s(tmp_path: Path) -> None:
    from browser_service import create_service

    path = _write(tmp_path / "20260105_070000.wav", np.column_stack([np.full(800, 0.25), np.full(800, 0.5)]))
    service = create_service()
    loaded = service.engine.load(path.name, path, passing=True)["filePath"]
    command = command_dispatch.validate_request({"cmd": "calibration-survey", "requestId": "s1", "filePath": loaded})
    assert command_dispatch.dispatch(command, service) == survey_calibration_source(str(path)), (
        "Rule: Calibrate all checks a recording by the same numbers in both versions. Fix: survey_answer"
    )
