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


def _left_of_group(group: Path) -> int | None:
    """What the processes of one control group (version 2: a dev container, a limited service) may
    still take, in bytes: its limit less what it takes. The file cache in it is given back when memory is short. None
    where there is no limit."""
    try:
        limit = (group / "memory.max").read_text(encoding="ascii").strip()
        if limit == "max":
            return None
        taken = int((group / "memory.current").read_text(encoding="ascii"))
        stat = dict(line.split() for line in (group / "memory.stat").read_text(encoding="ascii").splitlines())
        return max(0, int(limit) - taken + int(stat.get("active_file", 0)) + int(stat.get("inactive_file", 0)))
    except (OSError, ValueError):
        return None


def _left_of_groups(root: Path, membership: str) -> int | None:
    """The smallest room left of the control group this process is in (``membership``: /proc/self/cgroup) and of every
    group above it, up to ``root`` (where they are mounted): the limit of any of them ends the process. A container that
    has its own namespace sees its group as the root; a service, or a container without one, is in a group below it."""
    # Version 2 is the line "0::/path"; a group outside the namespace ("/../x") is not to be seen from here.
    own = next((line[3:].strip("/") for line in membership.splitlines() if line.startswith("0::")), "")
    group = root if ".." in own.split("/") else root / own
    groups = [group, *(above for above in group.parents if above == root or root in above.parents)]
    return min((left for left in map(_left_of_group, groups) if left is not None), default=None)


def _membership() -> str:
    try:
        return Path("/proc/self/cgroup").read_text(encoding="utf-8", errors="surrogateescape")
    except OSError:
        return ""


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
            free = _linux(Path("/proc/meminfo").read_text(encoding="ascii"))
            left = _left_of_groups(Path("/sys/fs/cgroup"), _membership())
            return left if free is None or (left is not None and left < free) else free
        return os.sysconf("SC_PHYS_PAGES") * os.sysconf("SC_PAGE_SIZE")
    except (OSError, ValueError, AttributeError):
        return None
