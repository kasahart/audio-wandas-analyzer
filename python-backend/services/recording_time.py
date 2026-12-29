"""When a recording was made, read from its file name.

A long series of recordings says its time in the name ("mic1_20260305_143000.wav", "2026-03-05 14.30.00.wav"); the
file's own times do not (a copy, a sync or a restore rewrites them). ``time_in_name`` reads the first date in the
name, with the time of day after it when there is one. Four or six digits after the date that can be a time of day
are read as one ("_1430" is 14:30, and so "_0001" is 00:01 even where the writer meant a serial number: a name
cannot say which, so ``summary_trend`` shows how the first names were read); digits that cannot be ("_2401") are
left out and the date stands alone. The date is as written, with no time zone: it is answered as
seconds since 1970-01-01 00:00 counted as if the name were UTC, so that the axis shows the digits of the name
whatever the zone of the machine that draws it.
"""

from __future__ import annotations

import re
from datetime import datetime, timezone
from pathlib import PurePath

# A date as year, month, day (four, two and two digits, apart or with one of - _ . between), not inside a longer
# run of digits; then, optionally, hours and minutes and optionally seconds after one separator (- _ T or a space).
_STAMP = re.compile(
    r"(?<!\d)(\d{4})[-_.]?(\d{2})[-_.]?(\d{2})"
    r"(?:[-_T ]?(\d{2})[-_.:h]?(\d{2})(?:[-_.:m]?(\d{2}))?)?(?!\d)"
)


def time_in_name(name: str) -> float | None:
    """The first date (and time of day) written in the file's name, as seconds since 1970 (see the module); None
    when the name holds none that is a real date from 1970 on."""
    for found in _STAMP.finditer(PurePath(name).name):
        year, month, day, hour, minute, second = (int(part) if part is not None else 0 for part in found.groups())
        if year < 1970:
            continue
        # Digits after a date that are no time of day ("_2401", a serial number) leave the date as it is written.
        for clock in ((hour, minute, second), (0, 0, 0)):
            try:
                return datetime(year, month, day, *clock, tzinfo=timezone.utc).timestamp()
            except ValueError:
                continue
    return None
