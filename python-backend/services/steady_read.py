"""One answer is of one version of each recording it reads.

A long recording is left in its file and read part by part as an answer is made (analysis_engine.left_in_file), so a
file written meanwhile would give an answer of two versions of it. ``steady`` is around answering one request: each
recording taken from its file for it is named here (``taken``), and looked at again when the answer is made.
"""

from __future__ import annotations

import threading
from collections.abc import Callable, Iterator
from contextlib import contextmanager

from services.backend_errors import ChangedWhileReadError

_THIS_THREAD = threading.local()


def taken(name: str, changed: Callable[[], bool]) -> None:
    """The request this thread answers reads the recording ``name`` from its file; ``changed``: whether that file is
    another than the one opened."""
    files = getattr(_THIS_THREAD, "files", None)
    if files is not None:
        files.append((name, changed))


@contextmanager
def steady() -> Iterator[None]:
    """Raises ChangedWhileReadError where a file read in it was written meanwhile, whatever became of the answer."""
    files: list[tuple[str, Callable[[], bool]]] = []
    _THIS_THREAD.files = files

    def check(cause: Exception | None) -> None:
        for name, changed in files:
            if changed():
                raise ChangedWhileReadError(f"{name} changed on disk while it was read; analyse it again") from cause

    try:
        yield
    except Exception as error:
        check(error)
        raise
    else:
        check(None)
    finally:
        _THIS_THREAD.files = None
