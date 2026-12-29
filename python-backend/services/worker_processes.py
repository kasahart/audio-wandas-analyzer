"""Works through a list in processes of their own, and goes on when the system ends one of them.

A process that takes too much memory is killed by the system (Linux; on every system a crash in native code does the
same). ``ProcessPoolExecutor`` then fails every future it holds with ``BrokenProcessPool`` and takes no more work, and
does not say whose process it was. ``run_each`` starts a new pool and tries those that were in flight again, one at a
time: the item whose process ends while it is alone is the one, and is answered with ``LOST``; the others get their
result as if nothing had happened. Used by the summary table's update (summary_index.py) and the making of the tile
pictures (tile_builds.py).
"""

from __future__ import annotations

import multiprocessing
import os
import threading
from collections import deque
from collections.abc import Callable, Iterator, Sequence
from concurrent.futures import FIRST_COMPLETED, Future, ProcessPoolExecutor, wait
from concurrent.futures.process import BrokenProcessPool
from typing import TypeVar

Item = TypeVar("Item")
Result = TypeVar("Result")


class Lost:
    """What ``run_each`` answers for an item whose process was ended from outside while it worked on it."""


LOST = Lost()


def _end_with_parent() -> None:
    """A worker ends when the process that started it does: one stopped from outside cannot tell its workers, which
    would wait for work for good, each with its libraries in memory."""
    parent = multiprocessing.parent_process()
    if parent is None:
        return

    def watch() -> None:
        parent.join()
        os._exit(1)

    threading.Thread(target=watch, daemon=True).start()


def _ready() -> None:
    """Nothing: that it returns shows that a process can be started at all."""


def run_each(
    task: Callable[[Item], Result],
    items: Sequence[Item],
    jobs: int,
    should_stop: Callable[[], bool] = lambda: False,
) -> Iterator[tuple[Item, Result | Lost]]:
    """``task`` of each of ``items``, ``jobs`` processes at a time, as each is done; ``LOST`` for one that ends its own.

    ``task`` is pickled: a function of a module, or a ``functools.partial`` of one. No more items are handed out than
    the processes take at once, so ``should_stop`` (asked before each) leaves none waiting its turn; those begun are
    finished. Raises ``BrokenProcessPool`` when not even an empty task gets through: the fault is then no item's.
    """
    queue = deque(items)
    suspects: deque[Item] = deque()
    while (queue or suspects) and not should_stop():
        # One at a time while it is not known whose process ended, so that the next one to end names itself.
        source, used = (suspects, 1) if suspects else (queue, jobs)
        pending: dict[Future[Result], Item] = {}
        broken: list[Item] = []
        # spawn, not fork: a forked child of a process running dask's threads can wait forever on a lock.
        spawn = multiprocessing.get_context("spawn")
        with ProcessPoolExecutor(max_workers=used, mp_context=spawn, initializer=_end_with_parent) as pool:
            if source is suspects:
                pool.submit(_ready).result()
            while not broken:
                while source and len(pending) < used and not should_stop():
                    item = source.popleft()
                    try:
                        pending[pool.submit(task, item)] = item
                    except BrokenProcessPool:  # An idle process was ended: this one had not begun.
                        source.appendleft(item)
                        break
                if not pending:
                    break
                done, _waiting = wait(pending, return_when=FIRST_COMPLETED)
                for future in done:
                    item = pending.pop(future)
                    try:
                        result = future.result()
                    except BrokenProcessPool:
                        broken.append(item)
                        continue
                    yield item, result
            # The pool fails every future it holds at once; one that had its result by then keeps it.
            for future, item in pending.items():
                try:
                    result = future.result()
                except BrokenProcessPool:
                    broken.append(item)
                    continue
                yield item, result
        if source is suspects and broken:
            yield broken[0], LOST
        else:
            suspects.extend(broken)
