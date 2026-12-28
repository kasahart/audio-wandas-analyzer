"""The process's one holder of answers (services/answer_store.py): the table's columns are kept within their own
bytes, the figure service and the old comparison read one store, and a Tracks row that does not fit in memory is
kept on disk."""

from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from types import SimpleNamespace
from typing import Any

import numpy as np
import pytest

from services import disk_arrays, stage_combine
from services.answer_store import COLUMNS, STORE, AnswerStore, Columns
from services.disk_arrays import DiskArrays
from services.tracks_answers import ImageData, SignalData
from transport import figure_answers


def _column(key: str, rows: int) -> dict[str, object]:
    return {
        "key": key,
        "version": "v1",
        "rows": [f"r{row}" for row in range(rows)],
        "values": [float(row) for row in range(rows)],
    }


def test_the_columns_kept_stay_within_their_bytes_the_oldest_handed_let_go_first() -> None:
    probe = Columns()
    probe.keep([_column("a", 100)])
    size = probe.nbytes()
    columns = Columns(budget=int(size * 2.5))
    columns.keep([_column("a", 100), _column("b", 100)])
    assert columns.get("a") is not None and columns.get("b") is not None
    columns.keep([_column("c", 100)])
    assert columns.get("a") is None, "the oldest handed is let go when a third does not fit"
    assert columns.get("b") is not None and columns.get("c") is not None
    assert columns.nbytes() <= int(size * 2.5)


def test_a_column_over_the_budget_alone_is_not_kept_and_takes_no_other_with_it() -> None:
    probe = Columns()
    probe.keep([_column("a", 100)])
    columns = Columns(budget=probe.nbytes() + 10)
    columns.keep([_column("a", 100)])
    columns.keep([_column("huge", 5000)])
    assert columns.get("huge") is None
    assert columns.get("a") is not None


def test_a_column_handed_again_takes_the_place_of_the_one_kept_under_its_key() -> None:
    columns = Columns()
    columns.keep([_column("a", 3)])
    columns.keep([{**_column("a", 2), "version": "v2"}])
    kept = columns.get("a")
    assert kept is not None and kept.version == "v2" and kept.rows == ("r0", "r1")


def test_the_old_comparison_and_the_figure_service_read_the_one_store() -> None:
    assert stage_combine.STORE is STORE
    assert figure_answers.COLUMNS is COLUMNS
    # The one budget counts what both keep.
    assert figure_answers.BUDGET.kept() == STORE.nbytes() + COLUMNS.nbytes()


# --- What does not fit in memory: a Tracks row's samples and levels go to disk (#1222) --------------------------------


def _signal(seed: int, samples: int = 1000) -> SignalData:
    values = np.random.default_rng(seed).standard_normal(samples).astype(np.float32)
    return SignalData(rate=48_000.0, values=values, identity=("Pa", 2e-5, "dB"), unit="Pa")


def _image(seed: int) -> ImageData:
    return ImageData(
        xs=np.arange(20.0),
        ys=np.arange(10.0),
        values=np.random.default_rng(seed).standard_normal((10, 20)),
        identity=("Pa", 2e-5, "dB"),
        y_scale="linear",
        x_limits=(0.0, 19.0),
        y_limits=(0.0, 9.0),
    )


@dataclass(frozen=True)
class _Step:
    """An answer that cannot be on disk, as a scan's step."""

    nbytes: int


def test_rows_beyond_the_memory_budget_are_all_kept_with_the_same_numbers() -> None:
    disk = DiskArrays(left_free=0)
    store: AnswerStore[Any] = AnswerStore(9_000, disk)
    rows: dict[str, SignalData | ImageData] = {f"signal-{n}": _signal(n) for n in range(6)}
    rows |= {f"image-{n}": _image(n) for n in range(6)}
    for key, row in rows.items():
        store.put(key, row)
    assert store.nbytes() <= 9_000
    for key, row in rows.items():
        held = store.get(key)
        assert held is not None, (
            f"{key} was let go. Rule: a row on screen is not pushed out by its neighbours (services/answer_store.py)."
            " Fix: AnswerStore._leave must move it to disk while there is room."
        )
        assert held.values.dtype == row.values.dtype
        np.testing.assert_array_equal(held.values, row.values)
        assert held.size == row.size
    assert disk.nbytes() > 0


def test_a_row_over_the_memory_budget_alone_is_kept_on_disk() -> None:
    store: AnswerStore[Any] = AnswerStore(1_000, DiskArrays(left_free=0))
    row = _signal(1)
    store.put("long", row)
    np.testing.assert_array_equal(store.get("long").values, row.values)
    assert store.nbytes() == 0


def test_an_answer_that_cannot_be_on_disk_is_let_go_as_before() -> None:
    store: AnswerStore[Any] = AnswerStore(1_000, DiskArrays(left_free=0))
    store.put("first", _Step(600))
    store.put("second", _Step(600))
    store.put("huge", _Step(1_001))
    assert not store.has("first") and store.has("second") and not store.has("huge")
    assert store.nbytes() == 600


def test_a_full_disk_lets_the_least_recently_used_row_go_and_gives_its_room_back() -> None:
    disk = DiskArrays(budget=8_000, left_free=0)
    store: AnswerStore[Any] = AnswerStore(4_000, disk)
    for n in range(3):
        store.put(f"row-{n}", _signal(n))
    store.get("row-0")
    store.put("row-3", _signal(3))
    assert [n for n in range(4) if store.has(f"row-{n}")] == [0, 2, 3], "row-1 was used least recently"
    assert disk.nbytes() == 8_000 and store.nbytes() == 4_000
    store.clear()
    assert disk.nbytes() == 0


def test_a_disk_with_too_little_free_holds_nothing_and_the_store_works_as_without_one() -> None:
    disk = DiskArrays(left_free=2**62)
    store: AnswerStore[Any] = AnswerStore(4_000, disk)
    store.put("first", _signal(1))
    store.put("second", _signal(2))
    assert not store.has("first") and store.has("second")
    assert disk.nbytes() == 0 and store.nbytes() == 4_000


def test_two_rows_written_at_once_do_not_count_on_the_same_free_bytes(monkeypatch: pytest.MonkeyPatch) -> None:
    disk = DiskArrays(left_free=2_000)
    row = np.zeros(1_000, dtype=np.uint8)
    meanwhile: list[np.ndarray | None] = []

    def while_writing(array: np.ndarray) -> np.ndarray:
        if not meanwhile:
            meanwhile.append(None)
            meanwhile[0] = disk.hold(row)
        return array

    monkeypatch.setattr(disk_arrays.shutil, "disk_usage", lambda _path: SimpleNamespace(free=3_500))
    monkeypatch.setattr(disk_arrays.np, "ascontiguousarray", while_writing)
    held = disk.hold(row)
    assert held is not None and meanwhile == [None], "Rule: DISK_LEFT_FREE_BYTES stay free. Fix: DiskArrays.hold"
    assert disk.hold(row) is not None, "written: the disk tells of it itself"


def test_a_row_whose_copy_has_no_memory_takes_no_room_on_disk(monkeypatch: pytest.MonkeyPatch) -> None:
    disk = DiskArrays(budget=1_000, left_free=0)
    row = np.zeros(1_000, dtype=np.uint8)

    def no_memory(_array: np.ndarray) -> np.ndarray:
        raise MemoryError

    with monkeypatch.context() as patch:
        patch.setattr(disk_arrays.np, "ascontiguousarray", no_memory)
        with pytest.raises(MemoryError):
            disk.hold(row)
    assert disk.nbytes() == 0 and disk.hold(row) is not None, "Fix: DiskArrays.hold"


def test_room_is_made_of_the_rows_in_use_last_and_they_stay_readable() -> None:
    store: AnswerStore[Any] = AnswerStore(20_000, DiskArrays(left_free=0))
    shown = _signal(1)
    store.put("shown", shown)
    store.put("step", _Step(3_000))
    store.put("step in use", _Step(3_000))
    in_use = frozenset({"shown", "step in use"})
    assert store.make_room(3_000, in_use) == 3_000
    assert not store.has("step") and not store.get("shown").on_disk
    assert store.make_room(10_000, in_use) == 4_000, "the row goes to disk; a step in use is not let go"
    assert store.has("step in use") and store.nbytes() == 3_000
    np.testing.assert_array_equal(store.get("shown").values, shown.values)


def test_rows_kept_by_many_threads_at_once_are_counted_once() -> None:
    disk = DiskArrays(left_free=0)
    store: AnswerStore[Any] = AnswerStore(10_000, disk)
    rows = [_signal(n) for n in range(40)]
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(lambda n: store.put(f"row-{n}", rows[n]), range(40)))
    held = [store.get(f"row-{n}") for n in range(40)]
    assert all(np.array_equal(one.values, row.values) for one, row in zip(held, rows, strict=True))
    assert store.nbytes() == sum(one.nbytes for one in held) <= 10_000
    assert disk.nbytes() == sum(one.size for one in held if one.on_disk)
    del held
    store.clear()
    assert (store.nbytes(), disk.nbytes()) == (0, 0)


def test_a_row_a_figure_shows_is_not_let_go_when_memory_and_disk_are_full() -> None:
    rule = (
        "Rule: what is on the screen is not pushed out by its neighbours, and letting go of it would free nothing"
        " (issue #1222). Fix: AnswerStore.in_use, _drop_oldest_on_disk (services/answer_store.py)"
    )
    disk = DiskArrays(budget=8_000, left_free=0)
    store: AnswerStore[Any] = AnswerStore(8_000, disk)
    names = [f"row-{n}" for n in range(4)]
    for n, name in enumerate(names):
        store.put(name, _signal(n))
    # (As a Figure does: it holds the arrays of its rows.)
    shown = [store.get(name).values for name in names]
    assert disk.nbytes() == 8_000 and store.nbytes() == 8_000
    assert store.make_room(4_000, frozenset(names)) == 0
    assert all(store.has(name) for name in names), rule
    # A new row finds no room beside them, and takes none of theirs.
    store.in_use = lambda: frozenset(names)
    store.put("new", _signal(5))
    assert [store.has(name) for name in (*names, "new")] == [True] * 4 + [False], rule
    # Two rows leave the screen: there is room for it now.
    store.in_use = lambda: frozenset(names[2:])
    del shown
    store.put("new", _signal(5))
    assert store.has("new") and all(store.has(name) for name in names[2:]), rule


def test_the_store_asks_the_figure_service_what_is_on_the_screen() -> None:
    assert STORE.in_use == figure_answers.FIGURES.answers_in_use
    with figure_answers.FIGURES._lock:  # noqa: SLF001 (held while a draw makes room on disk)
        reader = threading.Thread(target=STORE.in_use, daemon=True)
        reader.start()
        reader.join(5)
        assert not reader.is_alive(), (
            "Rule: an answer is kept without waiting for another row's way to disk. "
            "Fix: FigureService.answers_in_use (figures/service.py) takes no lock"
        )
