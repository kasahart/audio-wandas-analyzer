"""services/free_memory.py: the memory a computation may still take."""

from __future__ import annotations

from services.free_memory import _linux, free_memory_bytes


def test_linux_counts_the_available_memory_and_the_free_swap() -> None:
    said = "MemTotal:  100 kB\nMemFree:  1 kB\nMemAvailable:     60 kB\nSwapTotal: 50 kB\nSwapFree:  20 kB\n"
    assert _linux(said) == 80 * 1024
    assert _linux("MemTotal: 100 kB\n") is None, "an old kernel or another system says nothing: no limit is made up"


def test_this_computer_says_a_plausible_number() -> None:
    free = free_memory_bytes()
    assert free is not None and 2**24 < free < 2**50
