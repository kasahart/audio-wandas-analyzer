"""services/free_memory.py: the memory a computation may still take."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest

from services.free_memory import _left_of_group, _left_of_groups, _linux, free_memory_bytes


def test_linux_counts_the_available_memory_and_the_free_swap() -> None:
    said = "MemTotal:  100 kB\nMemFree:  1 kB\nMemAvailable:     60 kB\nSwapTotal: 50 kB\nSwapFree:  20 kB\n"
    assert _linux(said) == 80 * 1024
    assert _linux("MemTotal: 100 kB\n") is None, "an old kernel or another system says nothing: no limit is made up"


def test_this_computer_says_a_plausible_number() -> None:
    free = free_memory_bytes()
    assert free is not None and 2**24 < free < 2**50


def test_a_containers_own_limit_counts_less_its_file_cache(tmp_path: Path) -> None:
    assert _left_of_group(tmp_path) is None, "no control group: no limit is made up"
    for name, said in (
        ("memory.max", "4000\n"),
        ("memory.current", "3000\n"),
        ("memory.stat", "anon 2000\nfile 900\nactive_file 300\ninactive_file 500\n"),
    ):
        (tmp_path / name).write_text(said, encoding="ascii")
    assert _left_of_group(tmp_path) == 1800
    (tmp_path / "memory.max").write_text("max\n", encoding="ascii")
    assert _left_of_group(tmp_path) is None


def test_the_limit_of_the_process_own_group_and_of_every_group_above_it_counts(tmp_path: Path) -> None:
    rule = (
        "Rule: a memory limit counts wherever it is set on the way to this process's control group (issue #1351)."
        " Fix: _left_of_groups (services/free_memory.py)"
    )
    membership = "9:name=systemd:/x\n0::/system.slice/wave.service\n"
    root = tmp_path / "cgroup"
    own = root / "system.slice" / "wave.service"
    own.mkdir(parents=True)

    def limit(group: Path, most: str, taken: int = 0) -> None:
        for name, said in (("memory.max", most), ("memory.current", str(taken)), ("memory.stat", "anon 0")):
            (group / name).write_text(f"{said}\n", encoding="ascii")

    assert _left_of_groups(root, membership) is None, "no limit anywhere: none is made up. " + rule
    limit(own, "4000", 1000)
    assert _left_of_groups(root, membership) == 3000, "its own. " + rule
    limit(own.parent, "5000", 3500)
    assert _left_of_groups(root, membership) == 1500, "the group above it has less left. " + rule
    limit(root, "900")
    assert _left_of_groups(root, membership) == 900, "the root, a container's own group. " + rule
    # The tightest counts wherever it is, a group without a limit is passed by, and a full one leaves nothing.
    limit(own, "4000", 3800)
    assert _left_of_groups(root, membership) == 200, "its own is the tightest. " + rule
    limit(own, "max")
    limit(own.parent, "max")
    assert _left_of_groups(root, membership) == 900, "only the root has one. " + rule
    limit(own, "4000", 4000)
    assert _left_of_groups(root, membership) == 0, "full. " + rule
    # Nothing outside the mounted groups is read.
    (tmp_path / "outside").mkdir()
    for outside in (tmp_path, tmp_path / "outside"):
        limit(outside, "100")
    # In a container the group is the root ("0::/"), named from outside its namespace, not there, or not said at all.
    for said in ("0::/\n", "0::/../outside\n", "0::/not/there\n", "4:memory:/old\n", ""):
        assert _left_of_groups(root, said) == 900, f"{said!r}. " + rule


def test_the_browsers_python_has_what_it_may_use_less_what_is_in_use(monkeypatch: pytest.MonkeyPatch) -> None:
    from services import free_memory

    monkeypatch.setattr(sys, "platform", "emscripten")
    monkeypatch.setattr(free_memory, "wasm_used_bytes", lambda: 200 << 20)
    assert free_memory_bytes() == free_memory.WASM_USE_BYTES - (200 << 20)
    monkeypatch.setattr(free_memory, "wasm_used_bytes", lambda: free_memory.WASM_USE_BYTES + 1)
    assert free_memory_bytes() == 0


def test_what_python_holds_without_use_is_given_back_before_a_computation_is_refused(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    from services import free_memory, scan_service
    from services.backend_errors import MemoryBudgetError

    rule = "Rule: a computation is refused only when the memory is short after a collection (#1473). Fix: "
    free = [10]
    monkeypatch.setattr("gc.collect", lambda: free.__setitem__(0, 100))
    monkeypatch.setattr(free_memory, "free_memory_bytes", lambda: free[0])
    monkeypatch.setattr(scan_service, "free_memory_bytes", lambda: free[0])
    monkeypatch.setattr(scan_service, "MEMORY_IS_SHORT", True)
    assert free_memory.has_room(100), rule + "has_room (services/free_memory.py)"
    assert not free_memory.has_room(101)
    free[0] = 10
    with scan_service._room_for_steps(100):
        pass
    # In the browser version a small computation is asked for too.
    with pytest.raises(MemoryBudgetError), scan_service._room_for_steps(101):
        pass
