"""Making the rest of a folder's tile pictures (tile_builds.py): counted first, made only when started, stoppable.

- A plan counts the tiles kept, to make and whose recording is gone, and makes nothing.
- A making keeps each picture in the folder's file (on disk only), and the next plan has nothing left; the time a
  picture took is kept for the next estimate. A recording that cannot be read is counted as failed.
- Other settings or a changed recording are to be made again.
- One making at a time; a stop keeps what was made.
- A recording whose process the system ends is counted as failed too, and the others are made.
- The commands are on the summary table's own lane, and their replies keep to the protocol.
"""

from __future__ import annotations

import os
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from backend_server import _SUMMARY_LANE, _lanes_of
from services import tile_builds
from services.answer_store import STORE
from services.backend_errors import InputError
from services.tile_builds import TileBuilds, TileItem
from services.tile_store import TileStore
from transport import command_dispatch
from transport.protocol_schema import DEFINITIONS, first_violation

#: The recording that is too long for the computer's memory, by its name.
ENDS_ITS_PROCESS = "too-long.wav"


def _write(path: Path, frequency: float = 440.0) -> Path:
    t = np.arange(8000) / 8000
    sf.write(path, (0.25 * np.sin(2 * np.pi * frequency * t)).astype(np.float32), 8000, subtype="FLOAT")
    return path


def _folder(tmp_path: Path, count: int = 3) -> tuple[str, list[TileItem]]:
    items: list[TileItem] = [
        {"filePath": str(_write(tmp_path / f"r{i}.wav", 300.0 + 100 * i)), "channel": 0} for i in range(count)
    ]
    return str(tmp_path / "tiles.sqlite"), items


def _rows(store: str) -> int:
    kept = TileStore(store)
    try:
        return int(kept._db.execute("SELECT COUNT(*) FROM tiles").fetchone()[0])
    finally:
        kept.close()


def test_a_plan_counts_and_makes_nothing(tmp_path: Path) -> None:
    store, items = _folder(tmp_path)
    plan = TileBuilds().plan(
        store, [*items, items[0], {"filePath": str(tmp_path / "gone.wav"), "channel": 0}], "linear", None
    )
    assert (plan["kept"], plan["todo"], plan["absent"], plan["secondsPerTile"]) == (0, 3, 1, None)
    assert first_violation(DEFINITIONS["TilePlanResult"], plan) is None
    assert _rows(store) == 0


def test_a_making_keeps_the_pictures_on_disk_only_and_the_next_plan_has_nothing_left(tmp_path: Path) -> None:
    store, items = _folder(tmp_path)
    (tmp_path / "bad.wav").write_bytes(b"not audio")
    builds = TileBuilds()
    before = STORE.nbytes()
    started = builds.start(store, [*items, {"filePath": str(tmp_path / "bad.wav"), "channel": 0}], "log", None, jobs=2)
    builds.wait(120)
    ended = builds.status(started["buildId"])
    assert (started["total"], started["running"]) == (4, True)
    assert (ended["done"], ended["failed"], ended["running"], ended["stopped"], ended["failure"]) == (
        4,
        1,
        False,
        False,
        "",
    )
    assert first_violation(DEFINITIONS["TileBuildStatus"], ended) is None
    assert _rows(store) == 3
    assert STORE.nbytes() == before, "made in processes of their own: the screen's memory store is not filled"
    plan = builds.plan(store, items, "log", None)
    assert (plan["kept"], plan["todo"]) == (3, 0)
    assert plan["secondsPerTile"] is not None and plan["secondsPerTile"] > 0
    # Another axis, other settings or a changed recording: to be made again.
    assert builds.plan(store, items, "linear", None)["todo"] == 3
    assert builds.plan(store, items, "log", {"nFft": 256, "overlapPercent": 50, "window": "hann"})["todo"] == 3
    _write(Path(items[0]["filePath"]), 1000.0)
    assert builds.plan(store, items, "log", None)["todo"] == 1


def test_one_making_at_a_time_and_a_stop_keeps_what_was_made(tmp_path: Path) -> None:
    store, items = _folder(tmp_path, count=6)
    builds = TileBuilds()
    started = builds.start(store, items, "linear", None, jobs=1)
    with pytest.raises(InputError):
        builds.start(store, items, "linear", None, jobs=1)
    stopped = builds.stop(started["buildId"])
    assert stopped["buildId"] == started["buildId"]
    builds.wait(120)
    ended = builds.status(started["buildId"])
    assert not ended["running"]
    assert _rows(store) == ended["done"] - ended["failed"]
    assert builds.plan(store, items, "linear", None)["todo"] == 6 - _rows(store)
    with pytest.raises(InputError):
        builds.status("not-this-one")


def test_a_making_started_while_a_stopped_one_finishes_waits_for_it_and_a_stop_leaves_no_picture_queued(
    tmp_path: Path,
) -> None:
    store, items = _folder(tmp_path, count=6)
    builds = TileBuilds()
    first = builds.start(store, items, "linear", None, jobs=1)
    builds.stop(first["buildId"])
    second = builds.start(store, items, "linear", None, jobs=1)  # the stopped one still drains: no refusal
    assert second["buildId"] != first["buildId"]
    builds.wait(180)
    assert builds.status(second["buildId"])["running"] is False
    assert _rows(store) == 6, "the second making made what the stopped one left"
    assert second["total"] >= 6 - 2, "a stop right after the start left at most what one process had begun"


def test_a_start_after_a_stop_answers_at_once_and_waits_for_the_stopped_one_on_its_thread(
    tmp_path: Path,
) -> None:
    import threading

    from services.tile_builds import _Build

    store, items = _folder(tmp_path, count=2)
    builds = TileBuilds()
    draining = _Build("old", 3)
    draining.stop.set()
    builds._build = draining  # noqa: SLF001 - a stopped making still finishing, as the summary lane sees it
    ended = threading.Event()
    builds._thread = old = threading.Thread(target=ended.wait, args=(60,))  # noqa: SLF001
    old.start()
    started = builds.start(store, items, "linear", None, jobs=1)
    # (No clock: a slow machine takes over a second for the start itself.)
    assert old.is_alive(), "the lane that answers status and Stop is not held while the old one drains"
    assert started["running"] is True
    assert _rows(store) == 0, "nothing is made before the stopped making has ended"
    ended.set()
    builds.wait(180)
    assert builds.status(started["buildId"])["done"] == 2
    assert _rows(store) == 2


def test_a_store_that_cannot_be_opened_is_said(tmp_path: Path) -> None:
    _store, items = _folder(tmp_path, count=1)
    with pytest.raises(InputError):
        TileBuilds().plan(str(tmp_path), items, "linear", None)


def test_the_commands_keep_to_the_protocol_on_the_summary_lane(tmp_path: Path) -> None:
    store, items = _folder(tmp_path, count=1)
    request = {"storePath": store, "tiles": items, "scale": "linear"}
    plan = command_dispatch.COMMANDS["tile-plan"](None, {"cmd": "tile-plan", **request})  # type: ignore[arg-type]
    assert first_violation(DEFINITIONS["TilePlanResult"], dict(plan)) is None
    for name in ("plan", "start", "status", "stop"):
        assert _lanes_of({"cmd": f"tile-{name}", **request}) == _SUMMARY_LANE, (
            "Fix: backend_server._lanes_of gives tile-plan/start/status/stop the summary table's own lane"
        )
    assert _lanes_of({"cmd": "tile-answers", "filePath": items[0]["filePath"]}) != _SUMMARY_LANE


_make = tile_builds._make_task  # noqa: SLF001 - the making's own task, for every recording but one


def _make_or_be_ended(item: TileItem, **options: object) -> bool:
    if Path(item["filePath"]).name == ENDS_ITS_PROCESS:
        os._exit(9)  # as the system ends a process that takes too much memory: no answer, no exception
    return _make(item, **options)  # type: ignore[arg-type]


def test_a_recording_that_ends_its_process_is_counted_as_failed_and_the_making_goes_on(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    store, items = _folder(tmp_path, count=4)
    Path(items[1]["filePath"]).rename(tmp_path / ENDS_ITS_PROCESS)
    items[1]["filePath"] = str(tmp_path / ENDS_ITS_PROCESS)
    monkeypatch.setattr(tile_builds, "_make_task", _make_or_be_ended)
    builds = TileBuilds()

    started = builds.start(store, items, "linear", None, jobs=2)
    builds.wait(120)
    ended = builds.status(started["buildId"])

    assert (ended["done"], ended["failed"], ended["running"], ended["failure"]) == (4, 1, False, "")
    assert _rows(store) == 3
