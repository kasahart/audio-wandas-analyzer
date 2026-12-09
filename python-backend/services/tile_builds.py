"""Making the rest of a folder's tile pictures from the host: count them, then make them while the host watches.

Behind the ``tile-plan``/``tile-start``/``tile-status``/``tile-stop`` commands. The tiles on screen are made as they
are shown (``AnalysisService.tile_answers``); the rest of a folder's, never without the person's word. ``plan`` only
compares the tiles it is handed with the folder's file of pictures (tile_store.py) and says how many are kept, how
many are to be made and how long one took the last time. ``start`` makes them on a thread of its own ("awa-tiles"),
several at a time in processes of their own, and returns at once; the host asks ``status`` for the count so far and
may ``stop``. Each picture is written as soon as it is made, so a stopped making keeps them and the next plan asks
only for the rest. A picture made here is kept on disk only: the figure service's store is the screen's.

One making at a time: a second ``start`` while one runs is refused.
"""

from __future__ import annotations

import multiprocessing
import os
import threading
import time
import uuid
from collections.abc import Mapping, Sequence
from concurrent.futures import FIRST_COMPLETED, Future, ProcessPoolExecutor, wait
from dataclasses import dataclass, field
from typing import NotRequired, TypedDict

from services.backend_errors import InputError
from services.tile_store import TileStore, asked_of, source_of
from services.tracks_answers import XScale

#: Processes the rest is made with unless the host names a number: half the cores, so the screen stays usable.
DEFAULT_JOBS = max(1, min(4, (os.cpu_count() or 2) // 2))
#: What a process making pictures may keep of the recordings it read [bytes]: one at a time is enough.
WORKER_CACHE_BYTES = 256 * 1024 * 1024


class TileItem(TypedDict):
    """A tile to make: the recording (as the host lists it), the channel and the calibration it is shown with."""

    filePath: str
    channel: int
    calibrationProfile: NotRequired[object]


class TilePlanResult(TypedDict):
    #: Tiles whose picture is kept for the recording as it is now and these settings.
    kept: int
    #: Tiles to make.
    todo: int
    #: Tiles whose recording is not there any more (not planned).
    absent: int
    #: Seconds of one process one picture took in the folder's last making; None before the first.
    #: Making n pictures takes about n x this / min(jobs, n).
    secondsPerTile: float | None
    jobs: int


class TileBuildStatus(TypedDict):
    buildId: str
    total: int
    done: int
    #: Tiles that could not be made (an unreadable recording) in this making.
    failed: int
    running: bool
    stopped: bool
    #: Why the making itself ended early; "" otherwise (not ``error``: see summary_builds.Status).
    failure: str


def _todo(
    store: TileStore, items: Sequence[TileItem], scale: XScale, stft_options: Mapping[str, object] | None
) -> tuple[list[TileItem], int, int]:
    """The tiles of ``items`` without a picture kept (each once, in order), how many are kept, how many are absent."""
    todo: list[TileItem] = []
    kept = absent = 0
    seen: set[tuple[str, int]] = set()
    for item in items:
        try:
            path, source = source_of(item["filePath"])
        except OSError:
            absent += 1
            continue
        channel = int(item["channel"])
        if (path, channel) in seen:
            continue
        seen.add((path, channel))
        asked = asked_of(stft_options, item.get("calibrationProfile"))
        if store.has(path, source, asked, channel, scale):
            kept += 1
        else:
            todo.append(item)
    return todo, kept, absent


_WORKER: object = None

#: How long a new making waits for a stopped one to finish the pictures it had begun [s].
STOPPING_WAIT_S = 90.0


def _kept(store_path: str, item: TileItem, scale: XScale, stft_options: Mapping[str, object] | None) -> bool:
    store = TileStore.open(store_path)
    if store is None:
        return False
    try:
        path, source = source_of(item["filePath"])
        asked = asked_of(stft_options, item.get("calibrationProfile"))
        return store.has(path, source, asked, int(item["channel"]), scale)
    except OSError:
        return False
    finally:
        store.close()


def _make_task(
    item: TileItem, scale: XScale, stft_options: Mapping[str, object] | None, store_path: str
) -> tuple[TileItem, bool]:
    """Makes one tile's picture in a process of its own and keeps it in the folder's file; whether it was made."""
    from services.analysis_engine import AnalysisEngine
    from services.analysis_service import AnalysisService
    from services.answer_store import EXTENTS, STORE

    global _WORKER
    if not isinstance(_WORKER, AnalysisService):
        _WORKER = AnalysisService(AnalysisEngine(WORKER_CACHE_BYTES))
    try:
        _WORKER.tile_answers(
            item["filePath"],
            channel=int(item["channel"]),
            scale=scale,
            stft_options=stft_options,
            calibration_profile=item.get("calibrationProfile"),
            store_path=store_path,
        )
        # Made is not enough: the screen's path only tries to keep a picture, so look that it is in the file now.
        return item, _kept(store_path, item, scale, stft_options)
    except Exception:  # noqa: BLE001 - a recording that cannot be made into a tile is counted, not a failed making
        return item, False
    finally:
        # Kept on disk only: this process's memory is not the screen's.
        STORE.clear()
        EXTENTS.clear()


@dataclass
class _Build:
    build_id: str
    total: int
    done: int = 0
    failed: int = 0
    running: bool = True
    error: str = ""
    stop: threading.Event = field(default_factory=threading.Event)

    def status(self) -> TileBuildStatus:
        return {
            "buildId": self.build_id,
            "total": self.total,
            "done": self.done,
            "failed": self.failed,
            "running": self.running,
            "stopped": self.stop.is_set() and self.done < self.total,
            "failure": self.error,
        }


class TileBuilds:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._build: _Build | None = None
        self._thread: threading.Thread | None = None

    def plan(
        self, store_path: str, items: Sequence[TileItem], scale: XScale, stft_options: Mapping[str, object] | None
    ) -> TilePlanResult:
        store = TileStore.open(store_path)
        if store is None:
            raise InputError("The tile pictures cannot be kept on disk here")
        try:
            todo, kept, absent = _todo(store, items, scale, stft_options)
            seconds = store.seconds_per_tile()
        finally:
            store.close()
        return {"kept": kept, "todo": len(todo), "absent": absent, "secondsPerTile": seconds, "jobs": DEFAULT_JOBS}

    def start(
        self,
        store_path: str,
        items: Sequence[TileItem],
        scale: XScale,
        stft_options: Mapping[str, object] | None,
        jobs: int | None = None,
    ) -> TileBuildStatus:
        with self._lock:
            # A stopped making still finishes the pictures its processes had begun: the next one waits for it on its
            # own thread (the summary lane this runs on must answer status and Stop meanwhile).
            previous = self._thread if self._build is not None and self._build.running else None
            if previous is not None and self._build is not None and not self._build.stop.is_set():
                raise InputError("The rest of the tiles are already being made")
            store = TileStore.open(store_path)
            if store is None:
                raise InputError("The tile pictures cannot be kept on disk here")
            try:
                todo, _kept, _absent = _todo(store, items, scale, stft_options)
            finally:
                store.close()
            build = _Build(uuid.uuid4().hex, len(todo))
            self._build = build
            self._thread = threading.Thread(
                target=self._run,
                args=(
                    build,
                    store_path,
                    todo,
                    scale,
                    dict(stft_options) if stft_options else None,
                    jobs or DEFAULT_JOBS,
                    previous,
                ),
                name="awa-tiles",
                daemon=True,
            )
            self._thread.start()
            return build.status()

    def _run(
        self,
        build: _Build,
        store_path: str,
        todo: list[TileItem],
        scale: XScale,
        stft_options: Mapping[str, object] | None,
        jobs: int,
        previous: threading.Thread | None = None,
    ) -> None:
        try:
            if previous is not None:
                previous.join(STOPPING_WAIT_S)
                if previous.is_alive():
                    build.error = "The tiles stopped before are still being made"
                    return
                if build.stop.is_set():
                    return
                # Counted again: the stopped making may have kept some of these since.
                store = TileStore.open(store_path)
                if store is None:
                    build.error = "The tile pictures cannot be kept on disk here"
                    return
                try:
                    todo, _kept, _absent = _todo(store, todo, scale, stft_options)
                finally:
                    store.close()
                build.total = len(todo)
            self._make(build, store_path, todo, scale, stft_options, jobs)
        except Exception as error:  # noqa: BLE001 - told to the host through status; the thread has no caller
            build.error = f"{type(error).__name__}: {error}".splitlines()[0]
        finally:
            build.running = False

    def _make(
        self,
        build: _Build,
        store_path: str,
        todo: list[TileItem],
        scale: XScale,
        stft_options: Mapping[str, object] | None,
        jobs: int,
    ) -> None:
        started = time.monotonic()
        used = min(jobs, max(1, len(todo)))
        if todo:
            # spawn, not fork: a forked child of a process running dask's threads can wait forever on a lock.
            with ProcessPoolExecutor(max_workers=used, mp_context=multiprocessing.get_context("spawn")) as pool:
                pending: set[Future[tuple[TileItem, bool]]] = set()
                queue = list(todo)
                while queue or pending:
                    # No more than the processes take at once: a stop then leaves no picture waiting its turn.
                    while queue and len(pending) < used and not build.stop.is_set():
                        pending.add(pool.submit(_make_task, queue.pop(0), scale, stft_options, store_path))
                    if not pending:
                        break
                    done, pending = wait(pending, return_when=FIRST_COMPLETED)
                    for future in done:
                        _item, ok = future.result()
                        build.done += 1
                        build.failed += 0 if ok else 1
                    if build.stop.is_set():
                        queue.clear()
                        pending = {future for future in pending if not future.cancel()}
        if build.done:
            store = TileStore.open(store_path)
            if store is not None:
                try:
                    # In seconds of one process, so a making with another number of processes can be estimated.
                    store.keep_seconds_per_tile((time.monotonic() - started) * used / build.done)
                finally:
                    store.close()

    def _named(self, build_id: str) -> _Build:
        build = self._build
        if build is None or build.build_id != build_id:
            raise InputError("That making of tiles is not this backend's")
        return build

    def status(self, build_id: str) -> TileBuildStatus:
        return self._named(build_id).status()

    def stop(self, build_id: str) -> TileBuildStatus:
        build = self._named(build_id)
        build.stop.set()
        return build.status()

    def wait(self, timeout: float | None = None) -> None:
        """For tests: until the making's thread has ended."""
        if self._thread is not None:
            self._thread.join(timeout)


BUILDS = TileBuilds()


def builds() -> TileBuilds:
    return BUILDS
