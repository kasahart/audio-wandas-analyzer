from __future__ import annotations

import os
import threading
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from backend_server import _SUMMARY_LANE, _lanes_of
from services import summary_builds, summary_index
from services.backend_errors import InputError
from services.summary_builds import SummaryBuilds
from services.summary_index import LOST_REASON, Definition, Made, SummaryIndex, Target
from transport import command_dispatch
from transport.protocol_schema import COMMANDS, DEFINITIONS, first_violation


def _write(path: Path, amplitude: float = 0.25) -> None:
    tone = amplitude * np.sin(2 * np.pi * 1000 * np.arange(8000) / 8000)
    sf.write(path, tone, 8000, subtype="PCM_16")


def _folder(tmp_path: Path, count: int = 3) -> tuple[str, str, list[str]]:
    names = [f"r{i}.wav" for i in range(count)]
    for name in names:
        _write(tmp_path / name)
    return str(tmp_path / "summary.sqlite"), str(tmp_path), names


def test_a_plan_counts_what_an_update_would_compute_and_computes_nothing(tmp_path: Path) -> None:
    index, root, names = _folder(tmp_path)
    (tmp_path / "bad.wav").write_bytes(b"not audio")

    plan = SummaryBuilds().plan(index, root, [*names, "bad.wav", "gone.wav"])

    assert (plan["new"], plan["changed"], plan["unchanged"], plan["failed"], plan["absent"]) == (4, 0, 0, 0, 1)
    assert plan["secondsPerRow"] is None  # nothing was measured before the first update
    assert SummaryIndex(index).rows() == []
    assert first_violation(DEFINITIONS["SummaryPlanResult"], plan) is None


def test_an_update_writes_the_planned_rows_and_the_next_plan_has_nothing_left(tmp_path: Path) -> None:
    index, root, names = _folder(tmp_path)
    (tmp_path / "bad.wav").write_bytes(b"not audio")
    builds = SummaryBuilds()

    started = builds.start(index, root, [*names, "bad.wav"], jobs=1)
    builds.wait(60)
    ended = builds.status(started["buildId"])

    assert (started["total"], started["running"]) == (4, True)
    assert (ended["done"], ended["failed"], ended["running"], ended["stopped"], ended["failure"]) == (
        4,
        1,
        False,
        False,
        "",
    )
    assert first_violation(DEFINITIONS["SummaryStatusResult"], ended) is None
    plan = builds.plan(index, root, [*names, "bad.wav"])
    assert (plan["new"], plan["changed"], plan["unchanged"], plan["failed"]) == (0, 0, 3, 1)
    assert plan["secondsPerRow"] is not None and plan["secondsPerRow"] > 0

    _write(tmp_path / "r0.wav", amplitude=0.5)
    again = builds.plan(index, root, names)
    assert (again["changed"], again["unchanged"], again["missing"]) == (1, 2, 1)  # bad.wav is no longer listed


def test_a_stopped_update_keeps_its_rows_and_the_rest_stays_to_do(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    index, root, names = _folder(tmp_path, count=4)
    builds = SummaryBuilds()
    first_row = threading.Event()
    go_on = threading.Event()
    original = summary_builds.SummaryIndex.build

    def build_and_wait_after_the_first_row(self, root_, targets, **options):  # noqa: ANN001, ANN003, ANN202
        on_result = options["on_result"]

        def held(target, ok):  # noqa: ANN001, ANN202
            on_result(target, ok)
            first_row.set()
            go_on.wait(30)

        return original(self, root_, targets, **{**options, "on_result": held})

    monkeypatch.setattr(summary_builds.SummaryIndex, "build", build_and_wait_after_the_first_row)
    started = builds.start(index, root, names, jobs=1)
    assert first_row.wait(60)
    stopping = builds.stop(started["buildId"])
    go_on.set()
    builds.wait(60)
    ended = builds.status(started["buildId"])

    assert stopping["stopped"] is True
    assert (ended["done"], ended["total"], ended["running"], ended["stopped"]) == (1, 4, False, True)
    plan = builds.plan(index, root, names)
    assert (plan["new"], plan["unchanged"]) == (3, 1)


def test_a_second_update_is_refused_while_one_runs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    index, root, names = _folder(tmp_path)
    builds = SummaryBuilds()
    release = threading.Event()
    original = summary_builds.SummaryIndex.build

    def build_when_released(self, *args, **options):  # noqa: ANN001, ANN002, ANN003, ANN202
        release.wait(30)
        return original(self, *args, **options)

    monkeypatch.setattr(summary_builds.SummaryIndex, "build", build_when_released)
    builds.start(index, root, names, jobs=1)
    with pytest.raises(InputError, match="already being updated"):
        builds.start(index, root, names, jobs=1)
    release.set()
    builds.wait(60)
    assert builds.start(index, root, names, jobs=1)["total"] == 0  # all rows are there: a new update is taken
    builds.wait(60)


def test_a_status_of_another_update_and_a_file_outside_the_folder_are_refused(tmp_path: Path) -> None:
    index, root, _names = _folder(tmp_path, count=1)
    builds = SummaryBuilds()

    with pytest.raises(InputError, match="not this backend's"):
        builds.status("no-such-update")
    # The last three are relative to a Windows backend, and joining them to the folder leaves it.
    for outside in ("../other.wav", str(tmp_path / "r0.wav"), "\\Windows\\x.wav", "/etc/x.wav", "D:other.wav"):
        with pytest.raises(InputError, match="below its folder"):
            builds.plan(index, root, [outside])


def test_the_summary_commands_answer_in_their_schemas_on_a_lane_of_their_own(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    index, root, names = _folder(tmp_path, count=2)
    own = SummaryBuilds()
    monkeypatch.setattr(command_dispatch, "builds", lambda: own)
    request = {"indexPath": index, "root": root, "files": names}

    plan = command_dispatch.COMMANDS["summary-plan"](None, {"cmd": "summary-plan", **request})  # type: ignore[arg-type]
    started = command_dispatch.COMMANDS["summary-start"](None, {"cmd": "summary-start", **request, "jobs": 1})  # type: ignore[arg-type]
    own.wait(60)
    build = {"buildId": started["buildId"]}
    status = command_dispatch.COMMANDS["summary-status"](None, {"cmd": "summary-status", **build})  # type: ignore[arg-type]
    stopped = command_dispatch.COMMANDS["summary-stop"](None, {"cmd": "summary-stop", **build})  # type: ignore[arg-type]

    assert stopped["stopped"] is False  # every row was written: a late stop leaves nothing for the next update
    for name, result in (("plan", plan), ("start", started), ("status", status), ("stop", stopped)):
        schema = DEFINITIONS[COMMANDS[f"summary-{name}"]["result"]]
        assert first_violation(schema, result) is None, name
    assert (plan["new"], status["done"], status["running"]) == (2, 2, False)
    for name in ("plan", "start", "status", "stop"):
        assert _lanes_of({"cmd": f"summary-{name}", **request}) == _SUMMARY_LANE, (
            "Fix: backend_server._lanes_of gives summary-* commands their own lane"
        )


def test_a_recording_named_twice_or_in_two_spellings_is_one_row(tmp_path: Path) -> None:
    index, root, _ = _folder(tmp_path, count=1)
    (tmp_path / "sub").mkdir()
    _write(tmp_path / "sub" / "a.wav")

    plan = SummaryBuilds().plan(index, root, ["r0.wav", "r0.wav", "./r0.wav", "sub/a.wav", "./sub/a.wav"])

    assert plan["new"] == 2


_summarize = summary_index._summarize_task  # noqa: SLF001 - the update's own task, for every recording but one


def _summarize_or_be_ended(root: str, target: Target, definition: Definition) -> Made:
    if target.path == "r1.wav":
        os._exit(9)  # as the system ends a process that takes too much memory: no answer, no exception
    return _summarize(root, target, definition)


@pytest.mark.parametrize("count", [2, 5])
def test_a_recording_that_ends_its_process_is_a_failed_row_and_the_update_goes_on(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, count: int
) -> None:
    index, root, names = _folder(tmp_path, count=count)
    monkeypatch.setattr(summary_index, "_summarize_task", _summarize_or_be_ended)
    builds = SummaryBuilds()

    started = builds.start(index, root, names, jobs=2)
    builds.wait(120)
    ended = builds.status(started["buildId"])

    assert (ended["done"], ended["failed"], ended["running"], ended["failure"]) == (count, 1, False, "")
    rows = {row["path"]: (row["status"], row["reason"]) for row in SummaryIndex(index).rows()}
    assert rows == {name: ("failed", LOST_REASON) if name == "r1.wav" else ("ok", "") for name in names}
    plan = builds.plan(index, root, names)
    assert (plan["new"], plan["failed"]) == (0, 1), "the next update does not start with the same recording again"


def test_an_update_of_one_recording_does_not_end_the_backend_with_it(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    index, root, _names = _folder(tmp_path, count=2)
    monkeypatch.setattr(summary_index, "_summarize_task", _summarize_or_be_ended)
    builds = SummaryBuilds()

    started = builds.start(index, root, ["r1.wav"])
    builds.wait(120)

    assert builds.status(started["buildId"])["failed"] == 1
