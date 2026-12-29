"""One large computation at a time on this machine, over every process of the app.

What a large computation needs is compared with the memory free now (``free_memory``). Two that compare at the same
moment both see the same free memory, so each waits for its turn: the panel's process and the worker processes that make
the tiles alike. The turn is a lock on a file, which the system gives back when a process ends, however it ends.
"""

from __future__ import annotations

import os
import sys
import tempfile
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager, suppress
from pathlib import Path


def _lock(descriptor: int) -> None:
    """Waits until the file is this process's."""
    if sys.platform == "win32":
        import msvcrt

        while True:
            try:
                msvcrt.locking(descriptor, msvcrt.LK_NBLCK, 1)
                return
            except PermissionError:  # Another process has it.
                time.sleep(0.05)
    else:
        import fcntl

        fcntl.flock(descriptor, fcntl.LOCK_EX)


def _unlock(descriptor: int) -> None:
    """Gives the lock back at once (Windows gives it back some time after the file is closed)."""
    if sys.platform == "win32":
        import msvcrt

        with suppress(OSError):
            msvcrt.locking(descriptor, msvcrt.LK_UNLCK, 1)


class MachineTurn:
    """The turn, held with ``with turn.taken():``; a thread that has it may take it again. Where the file cannot be
    made or locked (the browser, a read-only disk) the turn is of this process alone."""

    def __init__(self, path: Path) -> None:
        self._path = path
        self._threads = threading.RLock()
        self._depth = 0

    @contextmanager
    def taken(self) -> Iterator[None]:
        with self._threads:
            held = self._open() if self._depth == 0 else None
            self._depth += 1
            try:
                yield
            finally:
                self._depth -= 1
                if held is not None:
                    _unlock(held)
                    os.close(held)

    def _open(self) -> int | None:
        try:
            held = os.open(self._path, os.O_RDWR | os.O_CREAT | getattr(os, "O_NOFOLLOW", 0), 0o600)
        except OSError:
            return None
        try:
            _lock(held)
        except (OSError, ImportError):
            os.close(held)
            return None
        return held


#: Of a large STFT and its levels (``AnalysisEngine.large_stft``), and of the steps of a long recording in the
#: comparison (``scan_service``). A file of each user's own.
LARGE_COMPUTATION = MachineTurn(
    Path(tempfile.gettempdir()) / f"wavegaze-large-computation-{getattr(os, 'getuid', lambda: 'user')()}.lock"
)
