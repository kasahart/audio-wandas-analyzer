from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
import wandas as wd

from services.analysis_engine import file_content_id, file_version, source_dtype
from services.backend_errors import InputError, StaleCalibrationError
from services.calibration_profile import (
    resolve_calibration_profile,
    resolve_channel_from_summary,
    source_channel_peaks,
)
from services.summary_index import (
    BAND_LEVEL_TOLERANCE_DB,
    DEFAULT_DEFINITION,
    LEVEL_TOLERANCE_DB,
    SummaryIndex,
    Target,
    summarize,
)
from services.summary_rows import level_rows
from transport import command_dispatch
from transport.protocol_schema import DEFINITIONS, first_violation


def _write(path: Path, fs: int = 16000, amplitude: float = 0.25) -> Path:
    rng = np.random.default_rng(5)
    sf.write(path, amplitude * rng.uniform(-1.0, 1.0, size=(fs, 2)), fs, subtype="PCM_16")
    return path


def _table(tmp_path: Path, *names: str) -> str:
    index_path = str(tmp_path / "summary.sqlite")
    index = SummaryIndex(index_path)
    index.build(tmp_path, [Target(name, file_version((tmp_path / name).stat())) for name in names])
    index.close()
    return index_path


def _profile(
    file: Path, factor: float = 20.0, content_id: str | None = None, other: object = None, **changes: object
) -> dict[str, object]:
    labels = summarize(file, 0, DEFAULT_DEFINITION)["labels"]
    calibrated = {
        "channelIndex": 0,
        "expectedLabel": labels[0],
        "status": "calibrated",
        "source": "manual",
        "factor": factor,
        "unit": "Pa",
        "referenceValue": 2e-5,
        "sourceContentId": content_id or file_content_id(file),
        **changes,
    }
    second: object = {"channelIndex": 1, "expectedLabel": labels[1], "status": "uncalibrated"}
    if isinstance(other, dict):
        second = {**calibrated, "channelIndex": 1, "expectedLabel": labels[1], **other}
    elif other is not None:
        second = other
    return {"schemaVersion": 1, "channels": [calibrated, second]}


def _row(rows: dict, path: str) -> dict:
    return next(row for row in rows["rows"] if row["path"] == path)


def test_a_calibrated_recording_s_row_is_the_levels_wandas_computes_from_it_calibrated(tmp_path: Path) -> None:
    file = _write(tmp_path / "a.wav")
    _write(tmp_path / "b.wav")
    index_path = _table(tmp_path, "a.wav", "b.wav")

    rows = level_rows(index_path, {"a.wav": _profile(file)})

    frame = wd.read(file, dtype=source_dtype(file)).get_channel(0)
    frame = frame.with_calibration({0: wd.ChannelCalibration(20.0, "Pa", 2e-5)})
    third = [float(v) for v in np.asarray(frame.noct_spectrum(fmin=25.0, fmax=6300.0, n=3).dB).ravel()]
    a = _row(rows, "a.wav")
    assert rows["weightings"] == ["A", "Z"]
    assert (a["calibration"], a["unit"], a["levelLabel"]) == (
        "calibrated",
        "Pa",
        frame.channels[0].level_reference.label,
    )
    assert abs(a["leq"][0] - float(frame.leq("A")[0])) <= LEVEL_TOLERANCE_DB
    assert abs(a["leq"][1] - float(frame.leq("Z")[0])) <= LEVEL_TOLERANCE_DB
    assert rows["bands"][1]["n"] == 3 and rows["bands"][1]["freqs"][: len(third)] == rows["bands"][1]["freqs"]
    assert max(abs(x - y) for x, y in zip(a["bands"][1], third, strict=True)) <= BAND_LEVEL_TOLERANCE_DB
    # The recording the host names no calibration for answers as read.
    b = _row(rows, "b.wav")
    assert (b["calibration"], b["levelLabel"]) == ("uncalibrated", "dBFS")
    assert abs(b["leq"][1] - (a["leq"][1] - 20 * np.log10(20.0 / 2e-5))) <= LEVEL_TOLERANCE_DB


def test_a_calibration_confirmed_for_other_content_is_not_applied_and_the_row_says_so(tmp_path: Path) -> None:
    file = _write(tmp_path / "a.wav")
    index_path = _table(tmp_path, "a.wav")

    as_read = _row(level_rows(index_path, {}), "a.wav")
    row = _row(level_rows(index_path, {"a.wav": _profile(file, content_id="sha256:" + "0" * 64)}), "a.wav")

    assert row["calibration"] == "sourceChanged"
    assert (row["leq"], row["bands"], row["levelLabel"]) == (as_read["leq"], as_read["bands"], "dBFS")


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({"expectedLabel": "another name"}, "label mismatch"),
        ({"factor": 1e40}, "safe limit"),
        ({"unit": " "}, "require a unit"),
    ],
)
def test_a_profile_that_cannot_be_applied_is_said_on_its_row_which_answers_as_read(
    tmp_path: Path, change: dict[str, object], reason: str
) -> None:
    file = _write(tmp_path / "a.wav")
    _write(tmp_path / "b.wav")
    index_path = _table(tmp_path, "a.wav", "b.wav")

    rows = level_rows(index_path, {"a.wav": _profile(file, **change), "b.wav": _profile(tmp_path / "b.wav")})

    a = _row(rows, "a.wav")
    assert a["calibration"] == "invalid" and reason in a["calibrationReason"]
    assert a["leq"] == _row(level_rows(index_path, {}), "a.wav")["leq"]
    assert _row(rows, "b.wav")["calibration"] == "calibrated"  # one bad profile does not hide the others


def test_a_row_resolves_its_calibration_as_an_analysis_of_the_file_does(tmp_path: Path) -> None:
    file = _write(tmp_path / "a.wav")
    summary = summarize(file, 0, DEFAULT_DEFINITION)
    frame = wd.read(file, dtype=source_dtype(file))

    def both(profile: object) -> tuple[object, object]:
        def run(resolve):  # noqa: ANN001, ANN202
            try:
                return resolve()
            except InputError as error:
                return type(error), str(error)

        of_file = run(
            lambda: resolve_calibration_profile(
                profile,
                frame,
                source_peaks=source_channel_peaks(frame),
                source_content_id=file_content_id(file),
            ).channels[0]
        )
        of_row = run(
            lambda: resolve_channel_from_summary(
                profile,
                channel=0,
                labels=summary["labels"],
                source_peaks=summary["peaks"],
                unit=summary["unit"],
                reference_value=summary["ref"],
                source_content_id=summary["contentId"],
            )
        )
        return of_file, of_row

    cases = [
        None,
        _profile(file),
        _profile(file, content_id="sha256:" + "1" * 64),
        _profile(file, status="uncalibrated"),
        _profile(file, expectedLabel="another name"),
        _profile(file, factor=1e200),
        _profile(file, factor=1e40),
        _profile(file, factor=1e-60),
        _profile(file, referenceValue=0),
        {"schemaVersion": 1, "channels": _profile(file)["channels"][:1]},  # type: ignore[index]
        {"schemaVersion": 2, "channels": []},
        # The other channel's entry is checked as an analysis checks it: the row's channel is not calibrated beside
        # an entry the file's analysis refuses.
        _profile(file, other={"expectedLabel": "another name"}),
        _profile(file, other={"status": "bogus"}),
        _profile(file, other={"source": "bogus"}),
        _profile(file, other={"factor": 1e40}),
        _profile(file, other={"unit": ""}),
        _profile(file, other={"channelIndex": 0}),
        _profile(file, other="not an object"),
        _profile(file, other={}),
    ]
    for profile in cases:
        of_file, of_row = both(profile)
        assert of_row == of_file, profile
    assert both(cases[4])[1][0] is StaleCalibrationError


def test_a_failed_row_has_its_reason_and_a_low_rate_row_has_fewer_bands(tmp_path: Path) -> None:
    _write(tmp_path / "wide.wav", fs=48000)
    _write(tmp_path / "narrow.wav", fs=8000)
    (tmp_path / "bad.wav").write_bytes(b"not audio")
    index_path = _table(tmp_path, "wide.wav", "narrow.wav", "bad.wav")

    rows = level_rows(index_path, {})

    bad = _row(rows, "bad.wav")
    assert bad["status"] == "failed" and bad["reason"] and "leq" not in bad
    wide, narrow = _row(rows, "wide.wav"), _row(rows, "narrow.wav")
    for axis, of_wide, of_narrow in zip(rows["bands"], wide["bands"], narrow["bands"], strict=True):
        assert len(of_wide) == len(axis["freqs"]) > len(of_narrow) > 0
    assert first_violation(DEFINITIONS["SummaryRowsResult"], rows) is None


def test_reading_before_the_first_update_answers_no_rows_and_makes_no_table(tmp_path: Path) -> None:
    index_path = tmp_path / "summary.sqlite"

    assert level_rows(index_path, {}) == {"weightings": [], "bands": [], "rows": []}
    assert not index_path.exists()


def test_the_rows_command_takes_the_host_s_profiles_by_path_and_answers_in_its_schema(tmp_path: Path) -> None:
    file = _write(tmp_path / "a.wav")
    request = {
        "cmd": "summary-rows",
        "indexPath": _table(tmp_path, "a.wav"),
        "calibrations": [{"path": "a.wav", "profile": _profile(file)}],
    }
    assert first_violation(DEFINITIONS["SummaryRowsPayload"], {k: v for k, v in request.items() if k != "cmd"}) is None

    rows = command_dispatch.COMMANDS["summary-rows"](None, request)  # type: ignore[arg-type]

    assert first_violation(DEFINITIONS["SummaryRowsResult"], rows) is None
    assert _row(rows, "a.wav")["calibration"] == "calibrated"  # type: ignore[arg-type]
