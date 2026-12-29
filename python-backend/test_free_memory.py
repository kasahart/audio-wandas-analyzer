"""services/free_memory.py: the memory a computation may still take."""

from __future__ import annotations

from pathlib import Path

from services.free_memory import _left_of_group, _linux, free_memory_bytes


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
