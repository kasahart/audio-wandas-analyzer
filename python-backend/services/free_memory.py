"""How much memory a computation can still take before the system refuses it or ends the process."""

from __future__ import annotations

import ctypes
import os
import sys
from pathlib import Path


def _linux(meminfo: str) -> int | None:
    """``MemAvailable`` and the free swap of /proc/meminfo, in bytes."""
    lines = dict(line.split(":", 1) for line in meminfo.splitlines() if ":" in line)
    try:
        return sum(int(lines[name].split()[0]) * 1024 for name in ("MemAvailable", "SwapFree"))
    except (KeyError, ValueError, IndexError):
        return None


class _MemoryStatus(ctypes.Structure):
    """MEMORYSTATUSEX of the Windows API."""

    _fields_ = [
        ("dwLength", ctypes.c_ulong),
        ("dwMemoryLoad", ctypes.c_ulong),
        *((name, ctypes.c_ulonglong) for name in ("ullTotalPhys", "ullAvailPhys", "ullTotalPageFile")),
        *((name, ctypes.c_ulonglong) for name in ("ullAvailPageFile", "ullTotalVirtual", "ullAvailVirtual")),
        ("ullAvailExtendedVirtual", ctypes.c_ulonglong),
    ]


def _windows() -> int | None:
    """What may still be allocated: the free memory and the free part of the paging file."""
    status = _MemoryStatus()
    status.dwLength = ctypes.sizeof(_MemoryStatus)
    kernel = getattr(ctypes, "windll").kernel32  # noqa: B009 - not in the type stubs of other systems
    return int(status.ullAvailPageFile) if kernel.GlobalMemoryStatusEx(ctypes.byref(status)) else None


def free_memory_bytes() -> int | None:
    """The memory still free, with the swap space (a process that uses it is slow, not ended); None where the system
    does not say. macOS makes swap space as it goes and does not say how much is left: all the memory it has."""
    try:
        if sys.platform == "win32":
            return _windows()
        if sys.platform == "linux":
            return _linux(Path("/proc/meminfo").read_text(encoding="ascii"))
        return os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE")
    except (OSError, ValueError, AttributeError):
        return None
