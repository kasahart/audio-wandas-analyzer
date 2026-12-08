"""Updating the summary table from the host: count what a folder needs, then compute it while the host watches.

Behind the ``summary-*`` commands. Nothing is computed until the host says so: ``plan`` only compares the files it
is handed with the table (``SummaryIndex.plan``) and says how many recordings are new, changed, unchanged, failed
before or gone, with how long the rows to compute took per row the last time. ``start`` computes them on a thread
of its own ("awa-summary"), several recordings at a time in processes of their own, and returns at once; the host
asks ``status`` for the count so far and may ``stop``. Every row is written as soon as it is done, so a stopped or
crashed update keeps them and the next plan asks only for the rest.

One update at a time: a second ``start`` while one runs is refused, since two writers of one table would each
compute what the other already has.
"""

from __future__ import annotations

import os
import threading
import time
import uuid
from collections.abc import Sequence
from dataclasses import dataclass, field
from pathlib import Path, PurePath, PureWindowsPath
from typing import TypedDict

from services.analysis_engine import file_version
from services.backend_errors import InputError
from services.summary_index import Plan, SummaryIndex, Target

#: Processes an update computes with unless the host names a number: half the cores, so the screen stays usable.
DEFAULT_JOBS = max(1, min(4, (os.cpu_count() or 2) // 2))


class PlanResult(TypedDict):
    new: int
    changed: int
    unchanged: int
    failed: int
    missing: int
    #: Files named that are not in the folder any more (not planned).
    absent: int
    #: Seconds of one process one recording (all its channels) took in the table's last update (its wall time x
    #: the processes it ran / its recordings); None before the first update. An update of n recordings takes about
    #: n x this / min(jobs, n).
    secondsPerRow: float | None
    #: Processes an update started without a number of its own computes with.
    jobs: int


class Status(TypedDict):
    buildId: str
    total: int
    done: int
    #: Rows written as failed (unreadable, or changed while read) in this update.
    failed: int
    running: bool
    stopped: bool
    #: Why the update itself ended early (the table could not be written); "" otherwise. Not named ``error``: the
    #: backend sends a result's keys beside ``requestId``, where ``error`` marks a failed request (issue #937).
    failure: str


def relative_name(name: str) -> str:
    """The name of a file below the folder, spelled one way ("./a.wav" and "a.wav" are one recording).

    Refused when it could point outside the folder on any system: a Windows backend takes "\\x", "/x" and "D:x"
    for relative, and joining them to the folder leaves it.
    """
    for spelling in (PurePath(name), PureWindowsPath(name)):
        if spelling.is_absolute() or spelling.drive or spelling.root or ".." in spelling.parts:
            raise InputError(f"A summary names files below its folder, not {name!r}")
    return PurePath(name).as_posix()


def targets_of(root: str | Path, files: Sequence[str]) -> tuple[list[Target], int]:
    """The files as the folder holds them now, each once, and how many of them are not there."""
    base = Path(root)
    targets: list[Target] = []
    absent = 0
    for name in dict.fromkeys(relative_name(name) for name in files):
        try:
            stat = (base / name).stat()
        except OSError:
            absent += 1
            continue
        targets.append(Target(name, file_version(stat)))
    return targets, absent


@dataclass
class _Build:
    build_id: str
    total: int
    done: int = 0
    failed: int = 0
    running: bool = True
    error: str = ""
    stop: threading.Event = field(default_factory=threading.Event)

    def status(self) -> Status:
        return {
            "buildId": self.build_id,
            "total": self.total,
            "done": self.done,
            "failed": self.failed,
            "running": self.running,
            # A stop that arrives after the last row stopped nothing: nothing is left for the next update.
            "stopped": self.stop.is_set() and self.done < self.total,
            "failure": self.error,
        }


class SummaryBuilds:
    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._build: _Build | None = None
        self._thread: threading.Thread | None = None

    def plan(self, index_path: str, root: str, files: Sequence[str]) -> PlanResult:
        targets, absent = targets_of(root, files)
        index = SummaryIndex(index_path)
        try:
            plan = index.plan(targets)
            seconds = index.seconds_per_row()
        finally:
            index.close()
        return {
            "new": len(plan.new),
            "changed": len(plan.changed),
            "unchanged": plan.unchanged,
            "failed": plan.failed,
            "missing": plan.missing,
            "absent": absent,
            "secondsPerRow": seconds,
            "jobs": DEFAULT_JOBS,
        }

    def start(self, index_path: str, root: str, files: Sequence[str], jobs: int | None = None) -> Status:
        targets, _absent = targets_of(root, files)
        with self._lock:
            if self._build is not None and self._build.running:
                raise InputError("The summary is already being updated")
            index = SummaryIndex(index_path)
            try:
                plan: Plan = index.plan(targets)
            finally:
                index.close()
            build = _Build(uuid.uuid4().hex, len(plan.todo))
            self._build = build
            self._thread = threading.Thread(
                target=self._run,
                args=(build, index_path, root, plan.todo, jobs or DEFAULT_JOBS),
                name="awa-summary",
                daemon=True,
            )
            self._thread.start()
            return build.status()

    def _run(self, build: _Build, index_path: str, root: str, todo: list[Target], jobs: int) -> None:
        started = time.monotonic()
        try:
            # Opened here: a SQLite connection belongs to the thread that made it.
            index = SummaryIndex(index_path)
            try:

                def on_result(_target: Target, ok: bool) -> None:
                    build.done += 1
                    build.failed += 0 if ok else 1

                used = min(jobs, max(1, len(todo)))
                index.build(root, todo, jobs=used, should_stop=build.stop.is_set, on_result=on_result)
                if build.done:
                    # In seconds of one process, so that an update with another number of processes or of rows
                    # can be estimated from it.
                    index.keep_seconds_per_row((time.monotonic() - started) * used / build.done)
            finally:
                index.close()
        except Exception as error:  # noqa: BLE001 - told to the host through status; the thread has no caller
            build.error = f"{type(error).__name__}: {error}".splitlines()[0]
        finally:
            build.running = False

    def _named(self, build_id: str) -> _Build:
        build = self._build
        if build is None or build.build_id != build_id:
            raise InputError("That summary update is not this backend's")
        return build

    def status(self, build_id: str) -> Status:
        return self._named(build_id).status()

    def stop(self, build_id: str) -> Status:
        build = self._named(build_id)
        build.stop.set()
        return build.status()

    def wait(self, timeout: float | None = None) -> None:
        """For tests: until the update's thread has ended."""
        if self._thread is not None:
            self._thread.join(timeout)


BUILDS = SummaryBuilds()


def builds() -> SummaryBuilds:
    return BUILDS
