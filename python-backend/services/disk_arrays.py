"""Arrays kept on disk instead of in memory: where the answer store puts a Tracks row's samples and levels that do
not fit in its memory budget (services/answer_store.py), so that a row on screen is not pushed out by its neighbours.

An array held here is written to a nameless temporary file once and read back through a memory map: whoever reads it
gets the same numbers from an ordinary (read-only) NumPy array, and the system brings in the parts that are looked at
and lets them go when memory is short. The file goes with the last reader of the array, also when the process dies.
"""

from __future__ import annotations

import mmap
import os
import shutil
import sys
import tempfile
import threading
import weakref
from pathlib import Path
from typing import Any, cast

import numpy as np

#: What the arrays on disk may take together (an hour of 48 kHz stereo is 1.3 GiB of samples).
DISK_BUDGET_BYTES = 16 * 1024**3

#: What is left free on the disk whatever the budget says: other programs write there too.
DISK_LEFT_FREE_BYTES = 2 * 1024**3


def _directory() -> str:
    """Where the files are: the system's temporary folder. On Linux that is often memory itself (a tmpfs), where
    ``/var/tmp`` is on a disk; a folder the user names in ``TMPDIR`` is taken as it is."""
    on_disk = Path("/var/tmp")
    if sys.platform == "linux" and "TMPDIR" not in os.environ and on_disk.is_dir() and os.access(on_disk, os.W_OK):
        return str(on_disk)
    return tempfile.gettempdir()


class DiskArrays:
    """Holds arrays on disk within ``budget`` bytes together, always leaving ``left_free`` bytes of the disk."""

    def __init__(self, budget: int = DISK_BUDGET_BYTES, left_free: int = DISK_LEFT_FREE_BYTES) -> None:
        self.budget = budget
        self._left_free = left_free
        self._bytes = 0
        #: Bytes of the arrays being written: the disk does not tell of them yet.
        self._writing = 0
        # Reentrant: an array's end (``_ended``) may come while this thread is in here.
        self._lock = threading.RLock()

    def nbytes(self) -> int:
        with self._lock:
            return self._bytes

    def has_room(self, nbytes: int) -> bool:
        """Whether an array of ``nbytes`` fits once the others held here are let go."""
        if nbytes > self.budget:
            return False
        try:
            return shutil.disk_usage(_directory()).free + self.nbytes() - nbytes >= self._left_free
        except OSError:
            return False

    def hold(self, array: np.ndarray) -> np.ndarray | None:
        """``array`` as one kept on disk (read-only, the same dtype, shape and numbers); None where it has no room."""
        nbytes = int(array.nbytes)
        if nbytes == 0:
            return None
        directory = _directory()
        with self._lock:
            try:
                free = shutil.disk_usage(directory).free
            except OSError:
                return None
            # (Two rows written at once must not both count on the same free bytes.)
            if self._bytes + nbytes > self.budget or free - self._writing - nbytes < self._left_free:
                return None
            self._bytes += nbytes
            self._writing += nbytes
        mapped: mmap.mmap | None = None
        try:
            with tempfile.TemporaryFile(prefix="awa-answer-", dir=directory) as file:
                file.write(memoryview(cast(Any, np.ascontiguousarray(array))).cast("B"))
                file.flush()
                mapped = mmap.mmap(file.fileno(), nbytes, access=mmap.ACCESS_READ)
        except OSError:
            pass
        finally:
            # (Also when the copy of an array has no memory: what is not kept takes no room.)
            with self._lock:
                self._writing -= nbytes
                if mapped is None:
                    self._bytes -= nbytes
        if mapped is None:
            return None
        weakref.finalize(mapped, self._ended, nbytes)
        return np.frombuffer(mapped, dtype=array.dtype).reshape(array.shape)

    def _ended(self, nbytes: int) -> None:
        with self._lock:
            self._bytes -= nbytes
