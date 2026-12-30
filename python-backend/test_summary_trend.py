from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile as sf

from services.analysis_engine import file_content_id, file_version
from services.answer_store import STORE
from services.summary_index import DEFAULT_DEFINITION, SummaryIndex, Target, summarize
from services.summary_rows import level_rows
from services.summary_trend import line_with_gaps, recording_columns, trend, usual_interval
from services.tracks_answers import LineData
from transport.command_dispatch import dispatch, validate_request
from transport.figure_answers import StoreAnswers
from transport.protocol_schema import DEFINITIONS, first_violation


@pytest.fixture(autouse=True)
def _empty_store():  # noqa: ANN202 - the kept lines are the process's one store: leave none for other tests
    yield
    STORE.clear()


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


def _profile(file: Path, unit: str = "Pa", reference: float = 2e-5) -> dict[str, object]:
    label = summarize(file, 0, DEFAULT_DEFINITION)["labels"][0]
    channel = {
        "channelIndex": 0,
        "expectedLabel": label,
        "status": "calibrated",
        "source": "manual",
        "factor": 20.0,
        "unit": unit,
        "referenceValue": reference,
        "sourceContentId": file_content_id(file),
    }
    return {"schemaVersion": 1, "channels": [channel]}


def _at(*parts: int) -> float:
    return datetime(*parts, tzinfo=timezone.utc).timestamp()  # type: ignore[arg-type]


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
    # Across, half the usual interval (a day) past the first and last recording, as the image's columns reach.
    assert line.x_limits == (_at(2026, 3, 1, 0), _at(2026, 3, 4, 0))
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


def test_the_a_weighted_level_is_drawn_of_a_sound_pressure_and_without_a_calibration_only(tmp_path: Path) -> None:
    names = [f"m_2026030{day}.wav" for day in range(1, 9)]
    for name in names:
        _write(tmp_path / name)
    index_path = _table(tmp_path, *names)
    sound = {name: _profile(tmp_path / name) for name in names[:2]}
    vibration = {name: _profile(tmp_path / name, "m/s²", 1.0) for name in names[2:4]}
    voltage = {name: _profile(tmp_path / name, "V", 1.0) for name in names[4:6]}

    def drawn(calibrations: dict[str, Any], files: list[str]) -> list[tuple[str, str]]:
        made = trend(index_path, calibrations, files)
        assert first_violation(DEFINITIONS["SummaryTrendResult"], made) is None
        assert all("key" in line and line["count"] == 2 for line in made["lines"])
        # The band levels are of no weighting: an image of every kind stays.
        assert {image["unit"] for image in made["images"]} == {line["unit"] for line in made["lines"]}
        return [(line["unit"] if line["calibrated"] else "as read", line["weighting"]) for line in made["lines"]]

    rule = (
        "Rule: the A-weighted level is of sound (Pa) or of a recording without a calibration (see docs/display-rules/"
        "R04.md). Fix: weightings_shown in python-backend/services/summary_trend.py"
    )
    assert drawn(sound, names[:2]) == [("Pa", "A"), ("Pa", "Z")], rule
    assert drawn(vibration, names[2:4]) == [("m/s²", "Z")], rule
    assert drawn(voltage, names[4:6]) == [("V", "Z")], rule
    assert drawn({}, names[6:]) == [("as read", "A"), ("as read", "Z")], rule
    # A folder with all of them: each kind has the lines it has alone, whatever else is there.
    everything = drawn({**sound, **vibration, **voltage}, names)
    assert sorted(everything) == sorted(
        [("as read", "A"), ("as read", "Z"), ("Pa", "A"), ("Pa", "Z"), ("m/s²", "Z"), ("V", "Z")]
    ), rule


def test_failed_untimed_and_silent_recordings_are_counted_not_drawn(tmp_path: Path) -> None:
    _write(tmp_path / "m_20260301.wav")
    _write(tmp_path / "m_20260302.wav")
    _write(tmp_path / "take7.wav")
    sf.write(tmp_path / "m_20260303.wav", np.zeros((8000, 1)), 8000, subtype="PCM_16")
    (tmp_path / "m_20260304.wav").write_bytes(b"not audio")
    index_path = _table(tmp_path, "m_20260301.wav", "m_20260302.wav", "take7.wav", "m_20260303.wav", "m_20260304.wav")

    made = trend(index_path, {})

    assert (made["rows"], made["failed"], made["untimed"], made["silent"]) == (5, 1, 1, 1)
    assert [failure["path"] for failure in made["failures"]] == ["m_20260304.wav"]
    assert made["failures"][0]["reason"], "the reason the update stored is said with the name"
    assert [line["count"] for line in made["lines"]] == [2, 2]


def test_a_recording_of_other_bands_leaves_out_only_the_image_and_is_counted(tmp_path: Path) -> None:
    import json
    import sqlite3

    # Two channels a recording: a recording left out of both channels' images is counted once.
    names = [f"m_202603{day:02d}_060000.wav" for day in range(1, 5)]
    tone = np.random.default_rng(1).uniform(-1.0, 1.0, size=8000)
    for name in names:
        sf.write(tmp_path / name, np.stack([0.5 * tone, 0.1 * tone], axis=1), 8000, subtype="PCM_16")
    index_path = _table(tmp_path, *names)
    # Rows of another definition's bands (the table normally never holds one): every 1/3-octave centre moved.
    db = sqlite3.connect(index_path)
    for channel, stored in db.execute("SELECT channel, summary FROM rows WHERE path = ?", (names[2],)).fetchall():
        summary = json.loads(stored)
        for band in summary["bands"]:
            if band["n"] == 3:
                band["freqs"] = [freq * 1.01 for freq in band["freqs"]]
        db.execute(
            "UPDATE rows SET summary = ? WHERE path = ? AND channel = ?", (json.dumps(summary), names[2], channel)
        )
    db.commit()
    db.close()

    made = trend(index_path, {})

    # The lines are drawn from every recording; each channel's image is left out and its recordings are counted.
    assert [(line["channel"], line["count"]) for line in made["lines"]] == [(0, 4), (0, 4), (1, 4), (1, 4)]
    assert all("key" in line for line in made["lines"])
    assert [("key" in image, image["count"]) for image in made["images"]] == [(False, 4), (False, 4)]
    assert made["bandsDiffer"] == 4
    assert first_violation(DEFINITIONS["SummaryTrendResult"], made) is None
    # Without the odd recording the images are drawn and nothing is counted.
    others = trend(index_path, {}, files=[*names[:2], names[3]])
    assert others["bandsDiffer"] == 0
    assert [("key" in image, image["count"]) for image in others["images"]] == [(True, 3), (True, 3)]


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
        assert lane["range"]["x"] == [_at(2026, 2, 28, 18), _at(2026, 3, 10, 18)]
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


def test_a_recording_is_a_column_as_wide_as_the_usual_interval_and_a_stretch_with_none_is_a_blank_column() -> None:
    # Every 10 s, then nothing for 30 s, then two only 4 s apart.
    times = np.array([0.0, 10.0, 20.0, 50.0, 54.0, 64.0])
    width = usual_interval(times)
    assert width == 10.0  # the median of 10, 10, 30, 4, 10

    places, edges, recorded = recording_columns(times, width)

    assert recorded.tolist() == [True, True, True, False, True, True, True]
    # A column is 10 s wide around its recording; 50 and 54 meet halfway (52); 25 … 45 is no recording's.
    assert edges.tolist() == [-5.0, 5.0, 15.0, 25.0, 45.0, 52.0, 59.0, 69.0]
    assert places.tolist() == [0.0, 10.0, 20.0, 35.0, 50.0, 54.0, 64.0]
    assert usual_interval(np.array([3.0, 3.0])) is None and usual_interval(np.array([3.0])) is None
    # Three recordings at one time share its column in equal parts: each has a width, and the edges ascend.
    places, edges, recorded = recording_columns(np.array([0.0, 0.0, 0.0, 12.0, 24.0]), 12.0)
    assert edges.tolist() == [-6.0, -2.0, 2.0, 6.0, 18.0, 30.0] and places.tolist() == [0.0, 0.0, 0.0, 12.0, 24.0]
    assert recorded.all()


def test_the_band_levels_are_kept_as_an_image_a_column_a_recording_and_nothing_is_painted_where_none_is(
    tmp_path: Path,
) -> None:
    # Daily, with the 4th to the 7th missing.
    days = (1, 2, 3, 8, 9, 10)
    names = [f"m_202603{day:02d}_060000.wav" for day in days]
    for at, name in enumerate(names):
        _write(tmp_path / name, 0.05 * (at + 1))
    index_path = _table(tmp_path, *names)

    def ask(command: str, **payload: Any) -> dict[str, Any]:
        return dict(dispatch(validate_request({"cmd": command, "requestId": "r", **payload}), None))  # type: ignore[arg-type]

    made = ask("summary-trend", indexPath=index_path)
    assert first_violation(DEFINITIONS["SummaryTrendResult"], made) is None
    (image,) = made["images"]
    assert (image["channel"], image["bands"], image["label"], image["calibrated"], image["count"]) == (
        0,
        3,
        "dBFS",
        False,
        6,
    )
    kept = StoreAnswers().answer(image["key"])
    table = level_rows(index_path, {})
    centres = next(band["freqs"] for band in table["bands"] if band["n"] == 3)
    which = [band["n"] for band in table["bands"]].index(3)
    rows = {row["path"]: row for row in table["rows"]}
    assert kept is not None and (kept.x_kind, kept.quantity, kept.y_kind, kept.y_log) == (
        "date",
        "level",
        "frequency",
        True,
    )
    assert list(kept.ys) == centres
    day = 86400.0
    # A day wide around 06:00: from 18:00 the day before to 18:00.
    assert list(kept.x_edges) == [_at(2026, 3, d) - day / 4 for d in (1, 2, 3, 4, 8, 9, 10, 11)]
    # Each recording's column is its own band levels of the table, none made here; the 4th column is no recording's.
    for column, name in zip((0, 1, 2, 4, 5, 6), names, strict=True):
        assert kept.values[:, column].tolist() == rows[name]["bands"][which]
    assert np.isnan(kept.values[:, 3]).all()
    # The same stretch across as the level lines'.
    line = StoreAnswers().answer(made["lines"][0]["key"])
    assert line is not None and kept.x_limits == line.x_limits == (
        _at(2026, 3, 1) - day / 4,
        _at(2026, 3, 11) - day / 4,
    )

    key = image["key"]
    spec = {
        "lanes": [{"id": "bands", "kind": "image", "lines": [{"id": key, "of": {"key": key}}]}],
        "keys": [{"key": key, "state": "usable", "version": key}],
    }
    try:
        picture = ask(
            "figure-draw",
            figureId="summary-trend-bands",
            generation=1,
            requestNumber=1,
            spec=spec,
            width=900,
            height=200,
            view=None,
            selection=None,
        )
        assert picture["status"] == "picture", picture
        lane = picture["lanes"][0]
        assert (lane["axis"]["x"], lane["axis"]["y"], lane["axis"]["referenceLabel"]) == ("date", "frequency", "dBFS")
        drawn = lane["image"]
        assert drawn["columnEdges"] == [float(edge) for edge in kept.x_edges]
        assert all(row[3] is None for row in drawn["cells"]), "the days with no recording are not painted"
        assert all(value is not None for row in drawn["cells"] for value in (row[2], row[4]))
        # Read where there is no recording: no value; on a recording: its own band level.
        read = {"figureId": "summary-trend-bands", "pictureId": picture["pictureId"], "requestNumber": 2}
        # Noon on the 4th is nearer the 3rd's recording than any other, and yet no recording's: the 3rd's column
        # ends at 18:00 on the 3rd (halfway between neighbouring columns is not where these end).
        for requested, (when, status) in enumerate(
            ((_at(2026, 3, 4, 12), "no-value"), (_at(2026, 3, 3, 12), "point")), 2
        ):
            pointer = {"lane": "bands", "x": when, "y": centres[4], "scale": [1, 1]}
            got = ask("figure-read", **{**read, "requestNumber": requested}, pointer=pointer)
            assert got["status"] == status, got
        assert (got["point"]["x"], got["point"]["y"]) == (_at(2026, 3, 3, 6), centres[4])
        assert got["point"]["value"] == rows[names[2]]["bands"][which][4]
    finally:
        ask("figure-release", figureId="summary-trend-bands")


def test_a_cell_read_again_by_its_column_after_the_recordings_changed_names_no_recording(tmp_path: Path) -> None:
    # Two recordings at one time share a place: the column in a cell's name says which. When the folder's
    # recordings change, the image's key changes with them, so an old name (key and column) reads nothing rather
    # than another recording's column.
    names = ["a_20260301_060000.wav", "b_20260301_060000.wav", "a_20260302_060000.wav", "a_20260303_060000.wav"]
    for at, name in enumerate(names):
        _write(tmp_path / name, 0.05 * (at + 1))

    def ask(command: str, **payload: Any) -> dict[str, Any]:
        return dict(dispatch(validate_request({"cmd": command, "requestId": "r", **payload}), None))  # type: ignore[arg-type]

    before = ask("summary-trend", indexPath=_table(tmp_path, *names[1:]))["images"][0]["key"]
    index_path = _table(tmp_path, *names)
    (image,) = ask("summary-trend", indexPath=index_path)["images"]
    key = image["key"]
    assert key != before, "another set of recordings is another image"
    kept = StoreAnswers().answer(key)
    assert kept is not None
    spec = {
        "lanes": [{"id": "bands", "kind": "image", "lines": [{"id": "bands", "of": {"key": key}}]}],
        "keys": [{"key": key, "state": "usable", "version": key}],
    }
    try:
        picture = ask(
            "figure-draw",
            figureId="summary-trend-tied",
            generation=1,
            requestNumber=1,
            spec=spec,
            width=900,
            height=200,
            view=None,
            selection=None,
        )
        assert picture["status"] == "picture", picture
        x, y = float(kept.xs[1]), float(kept.ys[4])
        read = {"figureId": "summary-trend-tied", "pictureId": picture["pictureId"]}
        name = {"lane": "bands", "line": "bands", "x": x, "y": y}
        for requested, column in enumerate((0, 1), 2):
            got = ask("figure-read", **read, requestNumber=requested, name={**name, "key": key, "column": column})
            assert (got["status"], got["point"]["index"]) == ("point", column), got
        stale = ask("figure-read", **read, requestNumber=4, name={**name, "key": before, "column": 1})
        assert stale["status"] == "no-point", stale
    finally:
        ask("figure-release", figureId="summary-trend-tied")


def test_each_recording_is_measured_from_the_usual_band_levels_and_the_farthest_are_named(tmp_path: Path) -> None:
    # Daily, the 4th missing; the 6th recording is louder than the others by 12 dB in every band.
    days = (1, 2, 3, 5, 6, 7)
    names = [f"m_202603{day:02d}_060000.wav" for day in days]
    for name in names:
        _write(tmp_path / name, 0.5 if name.startswith("m_20260306") else 0.125)
    index_path = _table(tmp_path, *names)

    (image,) = trend(index_path, {})["images"]
    spread = image["spread"]
    kept = StoreAnswers().answer(image["key"])
    differences = StoreAnswers().answer(spread["key"])
    assert kept is not None and differences is not None
    assert (differences.quantity, differences.pooling) == ("delta", "signed")
    assert differences.x_edges is not None and kept.x_edges is not None
    assert list(differences.x_edges) == list(kept.x_edges)
    assert spread["usualOf"] == 6

    # Usual = band by band the median of the recordings' band levels; a recording's difference = its level − usual.
    columns = [0, 1, 2, 4, 5, 6]  # the 4th is a column of no recording
    levels_db = np.stack([kept.values[:, column] for column in columns])
    usual = np.median(levels_db, axis=0)
    for column, row in zip(columns, levels_db, strict=True):
        np.testing.assert_allclose(differences.values[:, column], row - usual, rtol=0, atol=1e-12)
    assert np.isnan(differences.values[:, 3]).all()

    # Distance = the root mean square over the bands of the difference; farthest first, with its band farthest away.
    far = spread["farthest"]
    assert [item["path"] for item in far][0] == names[4]
    assert [item["distance"] for item in far] == sorted((item["distance"] for item in far), reverse=True)
    loud = far[0]
    delta = levels_db[4] - usual
    assert loud["distance"] == pytest.approx(float(np.sqrt(np.mean(delta**2))), abs=1e-12)
    top = int(np.argmax(np.abs(delta)))
    assert (loud["band"], loud["difference"]) == (pytest.approx(float(kept.ys[top])), pytest.approx(float(delta[top])))
    # Four times the amplitude: 12 dB louder in every band, the others equal to the usual.
    assert loud["distance"] == pytest.approx(20 * np.log10(4), abs=0.05)
    assert loud["time"] == "2026-03-06 06:00:00"

    # The figure service draws the differences about 0: a level Δ in dB, coloured symmetrically, pooled by sign.
    def ask(command: str, **payload: Any) -> dict[str, Any]:
        return dict(dispatch(validate_request({"cmd": command, "requestId": "r", **payload}), None))  # type: ignore[arg-type]

    key = spread["key"]
    lanes = [{"id": "spread", "kind": "image", "axis": "own", "lines": [{"id": key, "of": {"key": key}}]}]
    try:
        picture = ask(
            "figure-draw",
            figureId="summary-trend-spread",
            generation=1,
            requestNumber=1,
            spec={"lanes": lanes, "keys": [{"key": key, "state": "usable", "version": key}]},
            width=900,
            height=200,
            view=None,
            selection=None,
        )
        assert picture["status"] == "picture", picture
        (lane,) = picture["lanes"]
        assert (lane["axis"]["quantity"], lane["axis"]["x"], "of" in lane["axis"]) == ("delta", "date", False)
        low, high = lane["range"]["colour"]
        assert low == -high and high >= 12

        # Rule: a colour range is shared only by images of one quantity (docs/display-rules.md R9). Beside another
        # channel's levels (a channel of too few recordings for a usual), the differences change none of its colours.
        # Fix: python-backend/figures/service.py _image_plans pools extents by quantity and identity.
        level = image["key"]
        alone = {"id": "levels", "kind": "image", "axis": "own", "lines": [{"id": level, "of": {"key": level}}]}
        keys = [{"key": level, "state": "usable", "version": level}, {"key": key, "state": "usable", "version": key}]
        ranges = []
        for requested, shown in enumerate(([alone], [alone, *lanes]), 2):
            drawn = ask(
                "figure-draw",
                figureId="summary-trend-spread",
                generation=requested,
                requestNumber=requested,
                spec={"lanes": shown, "keys": keys},
                width=900,
                height=400,
                view=None,
                selection=None,
            )
            assert drawn["status"] == "picture", drawn
            ranges.append(drawn["lanes"][0]["range"]["colour"])
        assert ranges[0] == ranges[1]
    finally:
        ask("figure-release", figureId="summary-trend-spread")


def test_a_far_recording_is_drawn_band_by_band_as_its_levels_minus_the_usual_at_its_column(tmp_path: Path) -> None:
    """Rule: pressing a recording of the list marks its column and draws its difference from usual a bar a band
    (#954): the bars are the figure service's Δ of the recording's kept band levels and the usual's, the same numbers
    as that recording's column of the differences' image. Fix: services/summary_trend.py _spread (_keep_bands)."""
    names = [f"m_202603{day:02d}_060000.wav" for day in (1, 2, 3, 5, 6, 7)]
    for name in names:
        _write(tmp_path / name, 0.5 if name.startswith("m_20260306") else 0.125)
    (image,) = trend(_table(tmp_path, *names), {})["images"]
    spread = image["spread"]
    differences = StoreAnswers().answer(spread["key"])
    assert differences is not None
    loud = spread["farthest"][0]
    assert loud["path"] == names[4]
    column = int(np.flatnonzero(differences.xs == loud["at"])[0])
    assert column == 5, "the 6th recording's column (the 4th day has a blank column)"

    def ask(command: str, **payload: Any) -> dict[str, Any]:
        return dict(dispatch(validate_request({"cmd": command, "requestId": "r", **payload}), None))  # type: ignore[arg-type]

    usual, mine = spread["usualKey"], loud["key"]
    line = {"id": "diff", "of": {"delta": {"compare": mine, "base": [usual]}}}
    spec = {
        "lanes": [{"id": "diff", "kind": "lines", "axis": "own", "lines": [line]}],
        "keys": [{"key": key, "state": "usable", "version": key} for key in (mine, usual)],
    }
    try:
        picture = ask(
            "figure-draw",
            figureId="trend-diff",
            generation=1,
            requestNumber=1,
            spec=spec,
            width=600,
            height=200,
            view=None,
            selection=None,
        )
        assert picture["status"] == "picture", picture
        (lane,) = picture["lanes"]
        assert (lane["axis"]["quantity"], lane["axis"]["x"]) == ("delta", "band")
        # Band by band, each at its centre: a bar a band, in the bands' order.
        drawn = lane["lines"][0]
        np.testing.assert_allclose(drawn["xs"], differences.ys, rtol=1e-9)
        bars = [np.nan if value is None else value for value in drawn["values"]]
        np.testing.assert_allclose(bars, differences.values[:, column], rtol=0, atol=1e-9)
    finally:
        ask("figure-release", figureId="trend-diff")


def test_recordings_at_one_time_are_each_marked_in_their_own_column_and_keep_no_whole_image(tmp_path: Path) -> None:
    """Rule: the line of a picked recording is in that recording's column of the heatmap, also where several recordings
    share a time and so the time's column; and a kept recording's levels are its own, not a view that holds the whole
    image beyond the store's budget. Fix: services/summary_trend.py _mark_place, _keep_bands."""
    names = [f"{part}_20260301_060000.wav" for part in "abc"] + ["m_20260302_060000.wav", "m_20260303_060000.wav"]
    for at, name in enumerate(names):
        _write(tmp_path / name, 0.05 * (at + 1))
    (image,) = trend(_table(tmp_path, *names), {})["images"]
    drawn = StoreAnswers().answer(image["key"])
    assert drawn is not None and drawn.x_edges is not None
    edges = np.asarray(drawn.x_edges)
    far = image["spread"]["farthest"]
    marked = {int(np.searchsorted(edges, item["at"], side="right")) - 1: item for item in far}
    assert sorted(marked) == [0, 1, 2, 3, 4], "a column each"
    for column, item in marked.items():
        assert edges[column] < item["at"] < edges[column + 1]
        kept = STORE.get(item["key"])
        assert isinstance(kept, LineData) and kept.values.base is None
        np.testing.assert_array_equal(kept.values, drawn.values[:, column])


def test_a_recording_of_a_lower_sample_rate_leaves_the_others_their_usual_in_its_missing_bands(tmp_path: Path) -> None:
    """Rule: a band's usual is the median of the recordings that have that band (docs/display-rules/R02.md: 推移の
    「ふだんとの差」), so an 8 kHz recording among 32 kHz ones does not leave every recording without a difference
    above 4 kHz. Fix: services/summary_trend.py _spread (combine_ops.median_of_present)."""
    rng = np.random.default_rng(3)
    names = [f"m_202603{day:02d}_060000.wav" for day in range(1, 8)]
    for at, name in enumerate(names):
        rate = 8000 if at == 0 else 32000
        # Half the amplitude over a quarter of the bandwidth: the same level per band as the 32 kHz recordings.
        signal = (0.0625 if rate == 8000 else 0.125) * rng.uniform(-1.0, 1.0, size=rate)
        if at == 5:  # the 6th day has a 12 kHz tone above the 8 kHz recording's Nyquist frequency
            signal = signal + 0.5 * np.sin(2 * np.pi * 12000 * np.arange(rate) / rate)
        sf.write(tmp_path / name, signal[:, None], rate, subtype="PCM_16")

    (image,) = trend(_table(tmp_path, *names), {})["images"]
    kept = StoreAnswers().answer(image["key"])
    differences = StoreAnswers().answer(image["spread"]["key"])
    assert kept is not None and differences is not None
    high = int(np.argmin(np.abs(kept.ys - 12500.0)))
    assert np.isnan(kept.values[high, 0]), "the 8 kHz recording has no 12.5 kHz band"
    assert np.isfinite(differences.values[high, 1:]).all(), "the others lost their 12.5 kHz difference"
    far = image["spread"]["farthest"]
    assert far[0]["path"] == names[5] and far[0]["band"] == pytest.approx(float(kept.ys[high]))


def test_a_spread_needs_three_recordings_and_reads_as_the_schema_says(tmp_path: Path) -> None:
    names = [f"m_202603{day:02d}_060000.wav" for day in (1, 2)]
    for name in names:
        _write(tmp_path / name)
    two = trend(_table(tmp_path, *names), {})
    assert "spread" not in two["images"][0]
    _write(tmp_path / "m_20260303_060000.wav")
    three = trend(_table(tmp_path, *names, "m_20260303_060000.wav"), {})
    assert three["images"][0]["spread"]["usualOf"] == 3
    assert first_violation(DEFINITIONS["SummaryTrendResult"], three) is None


def test_a_line_has_a_point_of_no_value_in_every_stretch_where_the_image_has_a_blank_column() -> None:
    """Rule: the line is broken where no recording is, by the rule the image's blank columns are laid by (two
    recordings further apart than the usual interval; docs/display-rules/R02.md: 推移の線). Fix:
    services/summary_trend.py line_with_gaps (and recording_columns, which it must agree with)."""
    times = np.array([0.0, 10.0, 20.0, 50.0, 60.0, 95.0])
    values = np.array([-10.0, -11.0, -12.0, -13.0, -14.0, -15.0])
    xs, ys = line_with_gaps(times, values, 10.0)
    assert xs.tolist() == [0.0, 10.0, 20.0, 35.0, 50.0, 60.0, 77.5, 95.0]
    assert np.isnan(ys[[3, 6]]).all() and ys[~np.isnan(ys)].tolist() == values.tolist()
    # Each point of no value is in a blank column of the image, and every blank column has one.
    places, edges, recorded = recording_columns(times, 10.0)
    blanks = [(edges[at], edges[at + 1]) for at in np.flatnonzero(~recorded)]
    assert len(blanks) == 2 and all(low < x < high for x, (low, high) in zip(xs[np.isnan(ys)], blanks, strict=True))
    # Nothing is added between recordings as near as usual, at one time, or with no usual interval.
    assert line_with_gaps(times[:3], values[:3], 10.0)[0].tolist() == [0.0, 10.0, 20.0]
    assert line_with_gaps(np.array([5.0, 5.0]), values[:2], None)[0].tolist() == [5.0, 5.0]


def test_a_daily_series_whose_start_varies_by_seconds_is_one_line_and_a_missed_day_still_breaks_it() -> None:
    """Rule: a stretch is a gap only past GAP_FACTOR (1.5) times the usual interval, so the seconds a recorder's start
    varies by never break the line or lay a blank column, and one missed daily recording (2x) still does (#1010).
    Fix: services/summary_trend.py GAP_FACTOR, used by line_with_gaps and recording_columns alike."""
    day = 86400.0
    jitter = np.array([0, 4, -3, 5, -5, 2, -1, 3, -4, 1], dtype=np.float64)
    times = np.arange(jitter.size) * day + jitter
    values = np.linspace(-20.0, -29.0, jitter.size)
    width = usual_interval(times)
    assert width is not None
    xs, ys = line_with_gaps(times, values, width)
    assert not np.isnan(ys).any(), "a few seconds over the usual interval broke the line"
    assert recording_columns(times, width)[2].all(), "a few seconds over the usual interval laid a blank column"
    missed = np.delete(times, 5)  # the sixth day is not recorded
    width = usual_interval(missed)
    assert width is not None
    xs, ys = line_with_gaps(missed, np.delete(values, 5), width)
    assert int(np.isnan(ys).sum()) == 1 and missed[4] < xs[np.isnan(ys)][0] < missed[5]
    assert int((~recording_columns(missed, width)[2]).sum()) == 1


def test_the_level_line_is_not_drawn_across_the_days_with_no_recording_and_a_step_passes_them(tmp_path: Path) -> None:
    # Daily, with the 4th to the 7th missing.
    days = (1, 2, 3, 8, 9, 10)
    names = [f"m_202603{day:02d}_060000.wav" for day in days]
    for at, name in enumerate(names):
        _write(tmp_path / name, 0.05 * (at + 1))
    index_path = _table(tmp_path, *names)

    def ask(command: str, **payload: Any) -> dict[str, Any]:
        return dict(dispatch(validate_request({"cmd": command, "requestId": "r", **payload}), None))  # type: ignore[arg-type]

    made = ask("summary-trend", indexPath=index_path)
    said = made["lines"][0]
    key = said["key"]
    assert said["count"] == 6, "the count is of recordings, not of the line's points"
    spec = {
        "lanes": [{"id": "trend", "kind": "lines", "axis": "own", "lines": [{"id": key, "of": {"key": key}}]}],
        "keys": [{"key": key, "state": "usable", "version": key}],
    }
    try:
        picture = ask(
            "figure-draw",
            figureId="summary-trend-gap",
            generation=1,
            requestNumber=1,
            spec=spec,
            width=900,
            height=200,
            view=None,
            selection=None,
        )
        assert picture["status"] == "picture", picture
        lane = picture["lanes"][0]
        line = lane["lines"][0]
        assert [value is None for value in line["values"]] == [False, False, False, True, False, False, False]
        assert line["xs"][3] == (_at(2026, 3, 3, 6) + _at(2026, 3, 8, 6)) / 2
        low, high = lane["range"]["y"]
        assert low < high, "the value axis is ranged of the recordings alone"
        # → from the 3rd goes to the 8th: the point of no value is no place to stop at.
        read = {"figureId": "summary-trend-gap", "pictureId": picture["pictureId"]}
        pointer = {"lane": "trend", "x": _at(2026, 3, 3, 6), "y": line["values"][2], "scale": [1, 1]}
        at = ask("figure-read", **read, requestNumber=2, pointer=pointer)
        assert at["status"] == "point" and at["point"]["index"] == 2, at
        step = {"lane": "trend", "line": key, "key": key, "version": at["version"], "index": 2, "steps": 1}
        got = ask("figure-read", **read, requestNumber=3, step=step, dataId=picture["dataId"], generation=1)
        assert got["status"] == "point" and got["point"]["x"] == _at(2026, 3, 8, 6), got
    finally:
        ask("figure-release", figureId="summary-trend-gap")
