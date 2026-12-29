"""Working through a list in processes of their own (worker_processes.py): one that is ended costs its own item only."""

from __future__ import annotations

import os
import socket
import subprocess
import sys
import time
from concurrent.futures.process import BrokenProcessPool
from pathlib import Path

import pytest

from services import worker_processes
from services.worker_processes import LOST, run_each


def _double(value: int) -> int:
    if value < 0:
        time.sleep(0.2)  # so that others are in flight when the process ends
        os._exit(9)
    return 2 * value


def _hold_a_line(port: int) -> None:
    with socket.create_connection(("127.0.0.1", port)) as line:
        line.recv(1)  # Nothing is ever sent: the process ends, or the line stays open.


def _refuse(value: int) -> int:
    raise ValueError(value)


def _end() -> None:
    os._exit(9)


@pytest.mark.parametrize("items", [[1, 2, 3, 4, 5], [1, -1, 2, 3, 4], [-1, -2, 5], [-1], []])
def test_each_item_is_answered_once_and_only_one_that_ends_its_process_is_lost(items: list[int]) -> None:
    answered = dict(run_each(_double, items, 2))
    assert answered == {item: LOST if item < 0 else 2 * item for item in items}
    assert len(answered) == len(items)


def test_an_exception_of_the_task_is_the_callers() -> None:
    with pytest.raises(ValueError, match="7"):
        list(run_each(_refuse, [7], 1))


def test_a_stop_leaves_the_items_not_begun() -> None:
    answered: list[int] = []
    for item, _result in run_each(_double, [1, 2, 3, 4, 5, 6], 1, lambda: bool(answered)):
        answered.append(item)
    assert answered == [1]


def test_when_no_process_can_run_at_all_no_item_is_blamed(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(worker_processes, "_ready", _end)
    with pytest.raises(BrokenProcessPool):
        list(run_each(_double, [-1, 1], 2))


def test_the_helper_is_named_for_its_users() -> None:
    root = Path(worker_processes.__file__).parent
    for name in ("summary_index.py", "tile_builds.py"):
        text = (root / name).read_text(encoding="utf-8")
        assert "ProcessPoolExecutor" not in text and "run_each" in text, (
            f"Rule: long lists are worked through with run_each, so one process ended by the system costs one item"
            f" (see services/worker_processes.py). Fix: {name} hands its task to run_each."
        )


def test_a_worker_ends_with_the_process_that_started_it() -> None:
    script = "import sys; from test_worker_processes import _hold_a_line, run_each\n"
    script += "if __name__ == '__main__': list(run_each(_hold_a_line, [int(sys.argv[1])] * 2, 2))"
    with socket.create_server(("127.0.0.1", 0)) as server:
        server.settimeout(60)
        port = server.getsockname()[1]
        parent = subprocess.Popen([sys.executable, "-c", script, str(port)], cwd=Path(__file__).parent)
        try:
            lines = [server.accept()[0] for _ in range(2)]
        finally:
            parent.kill()
            parent.wait()
        for line in lines:
            line.settimeout(20)
            try:
                left = line.recv(1)
            except ConnectionResetError:  # Windows, of a process that was ended.
                left = b""
            except TimeoutError:
                pytest.fail("Rule: no worker outlives the backend. Fix: _end_with_parent in worker_processes.py")
            assert left == b""
            line.close()
