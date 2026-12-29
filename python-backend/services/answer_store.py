"""The one holder of the answers kept in the process (第 5 節「答えの保持」「データの量」).

Three things are kept, each by key:

- ``STORE``: each recording's step at full resolution (stage_combine.StageData: what a scan computed) and each Tracks
  row's samples and levels (tracks_answers.py), the least recently used leaving memory first beyond its budget: a
  Tracks row's go to disk (disk_arrays.py) and are still kept, a step is let go (it is asked again). The figure
  service reads it (transport/figure_answers.py).
- ``EXTENTS``: each recording's extents (the least and the most of its samples and of its levels), a few hundred
  bytes a channel, under a small budget of their own.
- ``COLUMNS``: the number columns of the user's table that the webview handed (a distribution draws them as they
  are), the oldest let go first beyond their own small budget.

The process's one budget (figures/budget.py, made in transport/figure_answers.py) counts what both keep
(``nbytes``) and asks ``STORE.make_room`` for room before it refuses a draw. This file knows no Frame and no
figure: it holds whatever has ``nbytes``.
"""

from __future__ import annotations

import sys
import threading
from collections import OrderedDict
from collections.abc import Callable, Mapping, Set
from dataclasses import dataclass
from typing import Any, Generic, Protocol, TypeVar, runtime_checkable

import numpy as np

from services.disk_arrays import DiskArrays

#: What the kept steps may take together (a recording's 30 minutes at 48 kHz are 659 MiB of samples; the browser's
#: is set smaller: browser_service.py).
STAGE_DATA_BUDGET_BYTES = 768 * 1024 * 1024

#: What the kept table columns may take together. A column of 100,000 rows is under 4 MiB with its rows' keys.
COLUMNS_BUDGET_BYTES = 32 * 1024 * 1024


class _Sized(Protocol):
    @property
    def nbytes(self) -> int:
        """What it takes of memory."""
        ...


@runtime_checkable
class _Movable(Protocol):
    """An answer whose arrays may be on disk (tracks_answers.SignalData, ImageData)."""

    @property
    def on_disk(self) -> bool: ...

    def to_disk(self, hold: Callable[[np.ndarray], np.ndarray | None]) -> Any:
        """The same answer with its values held by ``hold``; None where they have no room there."""
        ...


Kept = TypeVar("Kept", bound=_Sized)


def _is_on_disk(data: object) -> bool:
    return isinstance(data, _Movable) and data.on_disk


class AnswerStore(Generic[Kept]):
    """The kept answers by key. Beyond the budget the least recently used leave memory first: to ``disk`` those that
    can (``_Movable``) while it has room, the others for good. What a Figure is drawn from now (``in_use``) is never
    let go: a waveform's Figure reads its samples here at each read, and without them it has no picture. Shared by the
    workers; nothing is written to disk under the store's lock, so an answer is read while another is on its way
    there."""

    def __init__(self, budget: int, disk: DiskArrays | None = None) -> None:
        self._budget = budget
        self._disk = disk
        #: The keys of the answers the Figures are drawn from now; told by who holds the Figures
        #: (transport/figure_answers.py). Never called under the store's lock.
        self.in_use: Callable[[], frozenset[str]] = frozenset
        self._items: OrderedDict[str, Kept] = OrderedDict()
        self._bytes = 0
        #: The keys on their way out of memory, and the bytes each will free.
        self._leaving: dict[str, int] = {}
        self._lock = threading.Lock()

    def resize(self, budget: int) -> None:
        with self._lock:
            self._budget = budget
        self._fit()

    def has_room(self, nbytes: int) -> bool:
        """Whether an answer of ``nbytes`` that can be on disk could be kept, once older ones are let go."""
        return nbytes <= self._budget or (self._disk is not None and self._disk.has_room(nbytes))

    def put(self, key: str, data: Kept) -> None:
        with self._lock:
            if key in self._items:
                self._items.move_to_end(key)
                return
            alone = data.nbytes > self._budget
        if alone:
            moved = self._to_disk(data, None, self.in_use())
            if moved is None:
                return
            data = moved
        with self._lock:
            if key in self._items:
                return
            self._items[key] = data
            self._bytes += data.nbytes
        self._fit()

    def _fit(self) -> None:
        """Brings what is kept in memory within the budget. An answer in use goes to disk or stays."""
        in_use: frozenset[str] | None = None
        stay = set[str]()
        while True:
            with self._lock:
                if self._bytes - sum(self._leaving.values()) <= self._budget:
                    return
            if in_use is None:
                in_use = self.in_use()
            with self._lock:
                oldest = self._oldest_in_memory(stay)
            if oldest is None:
                return
            if not self._leave(*oldest, in_use, drop=oldest[0] not in in_use):
                stay.add(oldest[0])

    def _oldest_in_memory(self, but: Set[str]) -> tuple[str, Kept] | None:
        """The least recently used answer in memory whose key is not in ``but``, marked as leaving (the lock is
        held)."""
        for key, data in self._items.items():
            if key not in but and key not in self._leaving and not _is_on_disk(data):
                self._leaving[key] = data.nbytes
                return key, data
        return None

    def _leave(self, key: str, data: Kept, in_use: frozenset[str], *, drop: bool) -> int:
        """Takes a marked answer out of memory: to disk, or for good where it cannot go there and ``drop`` says so;
        answers the bytes it freed."""
        moved = None
        try:
            moved = self._to_disk(data, key, in_use)
        finally:
            freed = 0
            with self._lock:
                self._leaving.pop(key, None)
                # (Dropped or cleared meanwhile: its bytes are given back already.)
                if self._items.get(key) is data:
                    if moved is not None:
                        self._items[key] = moved
                        freed = data.nbytes - moved.nbytes
                    elif drop:
                        del self._items[key]
                        freed = data.nbytes
                    self._bytes -= freed
        return freed

    def _to_disk(self, data: Kept, key: str | None, in_use: frozenset[str]) -> Kept | None:
        """``data`` with its values on disk; None where they cannot be there. Answers on disk used less recently than
        ``key`` (None: than a new one) and not ``in_use`` are let go to make room."""
        if self._disk is None or not isinstance(data, _Movable) or data.nbytes > self._disk.budget:
            return None
        while (moved := data.to_disk(self._disk.hold)) is None:
            if not self._drop_oldest_on_disk(key, in_use):
                return None
        return moved

    def _drop_oldest_on_disk(self, until: str | None, in_use: frozenset[str]) -> bool:
        with self._lock:
            for key, data in self._items.items():
                if key == until:
                    return False
                if _is_on_disk(data) and key not in in_use:
                    del self._items[key]
                    self._bytes -= data.nbytes
                    return True
        return False

    @property
    def budget(self) -> int:
        return self._budget

    def nbytes(self) -> int:
        """The bytes kept in memory now (what the process's one budget counts of the answers: figures/budget.py)."""
        with self._lock:
            return self._bytes

    def make_room(self, nbytes: int, in_use: frozenset[str]) -> int:
        """Take at least ``nbytes`` of what is kept out of memory, the least recently used first; answers how many
        bytes it freed. A key of ``in_use`` (the answers a Figure's picture is of) is never let go: after all the
        others, it is moved to disk where it can be."""
        freed, left = 0, set[str]()
        for but, drop in ((in_use, True), (frozenset[str](), False)):
            while freed < nbytes:
                with self._lock:
                    oldest = self._oldest_in_memory(but | left)
                if oldest is None:
                    break
                left.add(oldest[0])
                freed += self._leave(*oldest, in_use, drop=drop)
        return freed

    def get(self, key: str) -> Kept | None:
        with self._lock:
            data = self._items.get(key)
            if data is not None:
                self._items.move_to_end(key)
            return data

    def has(self, key: str) -> bool:
        with self._lock:
            return key in self._items

    def drop(self, key: str) -> None:
        """Lets go of the answer under ``key`` now (one its owner made anew under another key: a recording's live
        window, services/live_answers.py); nothing where none is kept."""
        with self._lock:
            data = self._items.pop(key, None)
            if data is not None:
                self._bytes -= data.nbytes

    def clear(self) -> None:
        with self._lock:
            self._items.clear()
            self._bytes = 0


#: Every recording's kept step (stage_combine.StageData; typed there, where the class is) and every Tracks row's
#: samples and levels. (The browser's files are in its memory: there is no disk to move an answer to.)
STORE: AnswerStore[Any] = AnswerStore(STAGE_DATA_BUDGET_BYTES, None if sys.platform == "emscripten" else DiskArrays())

#: What the kept extents may take together: a few hundred bytes a channel, so thousands of channels' are kept.
EXTENTS_BUDGET_BYTES = 4 * 1024 * 1024

#: Each recording's extents (tracks_answers.py: a channel's lowest and highest sample, its STFT's lowest and highest
#: level), which the Tracks rows' linked scales are decided from. Kept apart from ``STORE`` so that a recording's
#: samples and levels, hundreds of MiB, never take their place: the scale all the rows share counts every recording,
#: also those whose own answers were let go.
EXTENTS: AnswerStore[Any] = AnswerStore(EXTENTS_BUDGET_BYTES)


@dataclass(frozen=True)
class TableColumn:
    """One number column of the user's table as it was handed: a value per table row (NaN where the row is blank),
    in the table's order, under a versioned key."""

    key: str
    version: str
    rows: tuple[str, ...]
    values: np.ndarray
    nbytes: int


class Columns:
    """The table's number columns the webview handed, by key (第 5 節: a CSV column is named by a versioned key and
    its values are handed once, before the figure that draws it). A draw, export or count request may carry the
    columns its spec names (``columns``); they are kept here, and a later request names them by key alone. A
    column no longer kept is answered as none: the figure counts it ``evicted`` and the webview hands it again.

    Kept within ``budget`` bytes together, the oldest handed let go first; a column over the budget alone is not
    kept (the figure says it has no such answer)."""

    def __init__(self, budget: int = COLUMNS_BUDGET_BYTES) -> None:
        self._budget = budget
        self._lock = threading.Lock()
        self._kept: OrderedDict[str, TableColumn] = OrderedDict()

    def keep(self, raw: object) -> None:
        """Keep the columns a request carries (``raw``: its ``columns``, or none)."""
        for item in raw if isinstance(raw, list) else []:
            handed: Mapping[str, Any] = item
            key = str(handed["key"])
            values = np.array([np.nan if value is None else float(value) for value in handed["values"]])
            rows = tuple(str(row) for row in handed["rows"])
            if len(rows) != values.size:
                raise ValueError(f"column {key!r}: {len(rows)} rows and {values.size} values")
            column = TableColumn(
                key=key,
                version=str(handed["version"]),
                rows=rows,
                values=values,
                nbytes=int(values.nbytes) + sum(len(row) for row in rows),
            )
            with self._lock:
                self._kept.pop(key, None)
                if column.nbytes > self._budget:
                    continue
                self._kept[key] = column
                while sum(kept.nbytes for kept in self._kept.values()) > self._budget:
                    self._kept.popitem(last=False)

    def get(self, key: str) -> TableColumn | None:
        with self._lock:
            return self._kept.get(key)

    def nbytes(self) -> int:
        with self._lock:
            return sum(column.nbytes for column in self._kept.values())

    def clear(self) -> None:
        """Lets every column go (the table is closed; the tests)."""
        with self._lock:
            self._kept.clear()


COLUMNS = Columns()
