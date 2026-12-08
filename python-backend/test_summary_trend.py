from __future__ import annotations

from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile as sf

from services.analysis_engine import file_content_id, file_version
from services.answer_store import STORE
from services.summary_index import DEFAULT_DEFINITION, SummaryIndex, Target, summarize
from services.summary_rows import level_rows
from services.summary_trend import trend
from transport.command_dispatch import dispatch, validate_request
from transport.figure_answers import StoreAnswers
from transport.protocol_schema import DEFINITIONS, first_violation


@pytest.fixture(autouse=True)
def _empty_store():  # noqa: ANN202 - the kept lines are the process's one store: leave none for other tests
    yield
    budget = STORE.budget
    STORE.resize(0)
    STORE.resize(budget)


def _write(path: Path, amplitude: float = 0.25) -> Path:
    rng = np.random.default_rng(7)
    sf.write(path, amplitude * rng.uniform(-1.0, 1.0, size=(8000, 1)), 8000, subtype="PCM_16")
    return path


def _table(tmp_path: Path, *names: str) -> str:
    index_path = str(tmp_path / "summary.sqlite")
    index = SummaryIndex(index_path)
    index.build(tmp_path, [Target(name, file_version((tmp_path / name).stat())) for name in names])
    index.close()
    return index_path


def _profile(file: Path) -> dict[str, object]:
    label = summarize(file, 0, DEFAULT_DEFINITION)["labels"][0]
    channel = {
        "channelIndex": 0,
        "expectedLabel": label,
        "status": "calibrated",
        "source": "manual",
        "factor": 20.0,
        "unit": "Pa",
        "referenceValue": 2e-5,
        "sourceContentId": file_content_id(file),
    }
    return {"schemaVersion": 1, "channels": [channel]}


def _at(*parts: int) -> float:
    return datetime(*parts, tzinfo=UTC).timestamp()  # type: ignore[arg-type]


def test_a_line_is_the_recordings_of_one_level_identity_in_the_order_of_their_names_times(tmp_path: Path) -> None:
    # Written out of time order, and louder as time goes on.
    names = ["m_20260303_120000.wav", "m_20260301_120000.wav", "m_20260302_120000.wav"]
    for name, amplitude in zip(names, (0.4, 0.1, 0.2), strict=True):
        _write(tmp_path / name, amplitude)
    index_path = _table(tmp_path, *names)

    made = trend(index_path, {})

    assert first_violation(DEFINITIONS["SummaryTrendResult"], made) is None
    assert [(line["weighting"], line["label"], line["calibrated"], line["count"]) for line in made["lines"]] == [
        ("A", "dBFS", False, 3),
        ("Z", "dBFS", False, 3),
    ]
    rows = {row["path"]: row for row in level_rows(index_path, {})["rows"]}
    line = StoreAnswers().answer(made["lines"][1]["key"])
    assert line is not None and (line.x_kind, line.quantity, line.identity[2]) == ("date", "level", "dBFS")
    assert list(line.xs) == [_at(2026, 3, day, 12) for day in (1, 2, 3)]
    # Each point is the recording's own level of the table, none made here.
    assert list(line.values) == [rows[name]["leq"][1] for name in sorted(names)]
    assert line.x_limits == (_at(2026, 3, 1, 12), _at(2026, 3, 3, 12))
    assert made["examples"] == [
        {"path": name, "time": f"2026-03-0{day} 12:00:00"} for day, name in enumerate(sorted(names), 1)
    ]


def test_calibrated_and_uncalibrated_recordings_are_lines_of_their_own(tmp_path: Path) -> None:
    names = [f"m_2026030{day}.wav" for day in range(1, 6)]
    for name in names:
        _write(tmp_path / name)
    index_path = _table(tmp_path, *names)
    calibrations = {name: _profile(tmp_path / name) for name in names[:3]}
    calibrations[names[2]]["channels"][0]["sourceContentId"] = "sha256:" + "0" * 64  # type: ignore[index]

    made = trend(index_path, calibrations)

    calibrated = [line for line in made["lines"] if line["calibrated"]]
    assert [(line["unit"], line["ref"], line["count"]) for line in calibrated] == [("Pa", 2e-5, 2), ("Pa", 2e-5, 2)]
    assert [line["count"] for line in made["lines"] if not line["calibrated"]] == [3, 3]
    assert (made["sourceChanged"], made["invalid"]) == (1, 0)
    # Another set of calibrations is another line: a figure never draws the old one under the new key.
    assert {line["key"] for line in trend(index_path, {})["lines"]}.isdisjoint(line["key"] for line in made["lines"])


def test_failed_untimed_and_silent_recordings_are_counted_not_drawn(tmp_path: Path) -> None:
    _write(tmp_path / "m_20260301.wav")
    _write(tmp_path / "m_20260302.wav")
    _write(tmp_path / "take7.wav")
    sf.write(tmp_path / "m_20260303.wav", np.zeros((8000, 1)), 8000, subtype="PCM_16")
    (tmp_path / "m_20260304.wav").write_bytes(b"not audio")
    index_path = _table(tmp_path, "m_20260301.wav", "m_20260302.wav", "take7.wav", "m_20260303.wav", "m_20260304.wav")

    made = trend(index_path, {})

    assert (made["rows"], made["failed"], made["untimed"], made["silent"]) == (5, 1, 1, 1)
    assert [line["count"] for line in made["lines"]] == [2, 2]


def test_before_the_first_update_there_is_no_line_and_no_table_is_made(tmp_path: Path) -> None:
    made = trend(tmp_path / "summary.sqlite", {})

    assert (made["lines"], made["rows"]) == ([], 0)
    assert not (tmp_path / "summary.sqlite").exists()


def test_the_figure_service_draws_and_reads_a_kept_line_over_time(tmp_path: Path) -> None:
    names = [f"m_202603{day:02d}_060000.wav" for day in range(1, 11)]
    for day, name in enumerate(names):
        _write(tmp_path / name, 0.05 * (day + 1))
    index_path = _table(tmp_path, *names)

    def ask(command: str, **payload: Any) -> dict[str, Any]:
        return dict(dispatch(validate_request({"cmd": command, "requestId": "r", **payload}), None))  # type: ignore[arg-type]

    made = ask("summary-trend", indexPath=index_path)
    key = made["lines"][1]["key"]
    try:
        picture = ask(
            "figure-draw",
            figureId="summary-trend",
            generation=1,
            requestNumber=1,
            spec={
                "lanes": [{"id": "trend", "kind": "lines", "lines": [{"id": key, "of": {"key": key}}]}],
                "keys": [{"key": key, "state": "usable", "version": key}],
            },
            width=900,
            height=200,
            view=None,
            selection=None,
        )
        assert picture["status"] == "picture", picture
        lane = picture["lanes"][0]
        assert lane["range"]["x"] == [_at(2026, 3, 1, 6), _at(2026, 3, 10, 6)]
        assert (lane["axis"]["x"], lane["axis"]["referenceLabel"], lane["axis"]["of"]) == ("date", "dBFS", "level")
        assert len(lane["lines"][0]["xs"]) == 10  # fewer recordings than pixels: every one is drawn
    finally:
        ask("figure-release", figureId="summary-trend")


def test_two_channels_summarized_of_one_folder_are_lines_of_their_own(tmp_path: Path) -> None:
    names = ["m_20260301.wav", "m_20260302.wav"]
    for name in names:
        tone = np.random.default_rng(1).uniform(-1.0, 1.0, size=8000)
        sf.write(tmp_path / name, np.stack([0.5 * tone, 0.01 * tone], axis=1), 8000, subtype="PCM_16")
    index_path = str(tmp_path / "summary.sqlite")
    index = SummaryIndex(index_path)
    index.build(tmp_path, [Target(n, file_version((tmp_path / n).stat())) for n in names])
    index.close()

    made = trend(index_path, {})

    assert [(line["channel"], line["weighting"], line["count"]) for line in made["lines"]] == [
        (0, "A", 2),
        (0, "Z", 2),
        (1, "A", 2),
        (1, "Z", 2),
    ]
    loud, quiet = (StoreAnswers().answer(made["lines"][i]["key"]) for i in (1, 3))
    assert loud is not None and quiet is not None
    assert min(loud.values) - max(quiet.values) > 30  # no line holds the other channel's points


def test_what_the_trend_leaves_out_is_counted_in_recordings_not_in_their_channels(tmp_path: Path) -> None:
    tone = np.random.default_rng(1).uniform(-1.0, 1.0, size=8000)
    for name in ("m_20260301.wav", "m_20260302.wav", "no_time.wav"):
        sf.write(tmp_path / name, np.stack([0.5 * tone, 0.01 * tone], axis=1), 8000, subtype="PCM_16")
    # One silent channel beside one with sound: the recording is said, and its other channel is drawn.
    sf.write(tmp_path / "m_20260303.wav", np.stack([0.5 * tone, 0.0 * tone], axis=1), 8000, subtype="PCM_16")
    (tmp_path / "m_20260304.wav").write_bytes(b"not audio")
    names = ["m_20260301.wav", "m_20260302.wav", "m_20260303.wav", "m_20260304.wav", "no_time.wav"]
    index_path = str(tmp_path / "summary.sqlite")
    index = SummaryIndex(index_path)
    index.build(tmp_path, [Target(n, file_version((tmp_path / n).stat())) for n in names])
    index.close()

    made = trend(index_path, {})

    assert (made["rows"], made["failed"], made["untimed"], made["silent"]) == (9, 1, 1, 1)
    assert [(line["channel"], line["count"]) for line in made["lines"] if line["weighting"] == "A"] == [(0, 3), (1, 2)]
    assert [example["path"] for example in made["examples"]] == ["m_20260301.wav", "m_20260302.wav", "m_20260303.wav"]


def test_a_line_of_one_recording_is_counted_and_has_no_key_a_figure_could_not_draw(tmp_path: Path) -> None:
    _write(tmp_path / "m_20260301.wav")
    index_path = _table(tmp_path, "m_20260301.wav")

    made = trend(index_path, {})

    assert [(line["count"], "key" in line) for line in made["lines"]] == [(1, False), (1, False)]


def test_only_the_recordings_named_are_read_so_one_that_left_the_folder_is_neither_drawn_nor_counted(
    tmp_path: Path,
) -> None:
    names = ["m_20260301_120000.wav", "m_20260302_120000.wav", "m_20260303_120000.wav"]
    for name in names:
        _write(tmp_path / name)
    index_path = _table(tmp_path, *names)

    # The table keeps all three; the folder lists two now.
    made = trend(index_path, {}, names[:2])

    assert made["rows"] == 2 and [line["count"] for line in made["lines"]] == [2, 2]
    assert [example["path"] for example in made["examples"]] == names[:2]
    assert [row["path"] for row in level_rows(index_path, {}, names[:2])["rows"]] == names[:2]
    # Naming none reads none; not naming reads every row.
    assert trend(index_path, {}, [])["rows"] == 0
    assert trend(index_path, {})["rows"] == 3
    request = {"cmd": "summary-trend", "requestId": "t", "indexPath": index_path, "files": names[:1]}
    assert first_violation(DEFINITIONS["SummaryRowsPayload"], {"indexPath": index_path, "files": names[:1]}) is None
    assert dispatch(validate_request(request), None)["rows"] == 1  # type: ignore[arg-type]


def test_only_the_channels_named_of_a_recording_are_read_and_a_recording_not_named_is_read_whole(
    tmp_path: Path,
) -> None:
    names = ["m_20260301_120000.wav", "m_20260302_120000.wav", "m_20260303_120000.wav"]
    for name in names:
        _write(tmp_path / name)
    index_path = _table(tmp_path, *names)
    whole = level_rows(index_path, {})["rows"]
    channels = sorted({row["channel"] for row in whole})

    # The first recording narrowed to its first channel: its other rows are not read, the others' all are.
    made = level_rows(index_path, {}, names, {names[0]: channels[:1]})["rows"]
    assert [(row["path"], row["channel"]) for row in made] == [
        (row["path"], row["channel"]) for row in whole if row["path"] != names[0] or row["channel"] == channels[0]
    ]
    # No channel of it named: the recording is not read at all, so not counted either.
    assert trend(index_path, {}, names, {names[0]: []})["rows"] == 2
    assert trend(index_path, {}, names, {})["rows"] == 3
    payload = {"indexPath": index_path, "files": names, "channels": [{"path": names[0], "channels": []}]}
    assert first_violation(DEFINITIONS["SummaryRowsPayload"], payload) is None
    assert dispatch(validate_request({"cmd": "summary-trend", "requestId": "t", **payload}), None)["rows"] == 2  # type: ignore[arg-type]
