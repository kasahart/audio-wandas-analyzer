"""A damaged CSV is never read as if it were whole: it is refused, or every number written in it is in the recording.

Each layout a logger writes, with one line damaged in every way below, at the top, in the middle and at the end
of the numbers. A reader that guesses needs a rule for every file it meets; this asks the same of all of them (#1402).
"""

from __future__ import annotations

import itertools
from collections.abc import Callable

import numpy as np
import pytest

from services.csv_source import CsvFaultError, read_csv

RULE = (
    "Rule: a CSV is refused, or read with every number in it (#1402). "
    "Fix: python-backend/services/csv_source.py, refusing the file rather than adding a guess"
)
ROWS = 24
RATE = 1000
#: What stands above the numbers, by layout: the delimiter and the lines ("" is an empty one).
LAYOUTS: dict[str, tuple[str, list[str]]] = {
    "names": (",", ["time,x,y"]),
    "names and units": (",", ["Time,CH1,CH2", "s,V,V"]),
    "names over an empty row of units": (",", ["Time,CH1,CH2", ",,"]),
    "the measurement above the names": (",", ["Model,DL950", "Rate,1000", "", "Time,CH1,CH2"]),
    "a table above the names": (",", ["No,Range,Unit", "1,10,V", "2,5,V", "Time,CH1,CH2"]),
    "semicolons": (";", ["time;x;y"]),
    "semicolons, names and units": (";", ["Zeit;Kanal 1;Kanal 2", "[s];[V];[V]"]),
    "semicolons without names": (";", []),
    "tabs": ("\t", ["time\tx\ty"]),
}
Damage = Callable[[list[str]], list[list[str]]]
#: What becomes of the cells of the damaged line: the lines there are in its place.
DAMAGES: dict[str, Damage] = {
    "no value": lambda c: [[c[0], "", c[2]]],
    "a word for a value": lambda c: [[c[0], "ERR", c[2]]],
    "a mark for a value": lambda c: [[c[0], "--", c[2]]],
    "an overflow": lambda c: [[c[0], "inf", c[2]]],
    "two values run together": lambda c: [[c[0], c[1] + c[2]]],
    "a value too many": lambda c: [[*c, "7"]],
    "cut after the time": lambda c: [c[:1]],
    "cut after a value": lambda c: [c[:2]],
    "no time": lambda c: [["", *c[1:]]],
    "a word for the time": lambda c: [["ERR", *c[1:]]],
    "a mark for the time": lambda c: [["--", *c[1:]]],
    "a garbled character in the time": lambda c: [[c[0][:1] + "\x01" + c[0][1:], *c[1:]]],
    "a garbled character in a value": lambda c: [[c[0], c[1][:1] + "\x01" + c[1][1:], c[2]]],
    "written twice": lambda c: [c, c],
    "a remark above it": lambda c: [["# note"], c],
    "an empty line above it": lambda c: [[""], c],
    "the time set back": lambda c: [["-5", *c[1:]]],
    "the time far ahead": lambda c: [["99", *c[1:]]],
}
PLACES = {"the first": 0, "the second": 1, "one in the middle": ROWS // 2, "the last": ROWS - 1}
#: A first line whose time is no number looks like a row of names. Where there is none it cannot be told from one; below
#: an empty row it could, by one more guess about a file no logger is known to write.
AS_NAMES = {
    *itertools.product(["semicolons without names"], ["no time", "a mark for the time"], ["the first"]),
    *itertools.product(
        ["semicolons without names", "names over an empty row of units"],
        ["a word for the time", "a garbled character in the time"],
        ["the first"],
    ),
}


def _numbers() -> list[list[str]]:
    return [[f"{at / RATE:.3f}", f"{at + 0.25}", f"{-at - 0.5}"] for at in range(ROWS)]


def _file(layout: str, rows: list[list[str]]) -> bytes:
    mark, above = LAYOUTS[layout]
    return "\r\n".join([*above, *(mark.join(row) for row in rows), ""]).encode()


def _lost(layout: str, rows: list[list[str]]) -> str | None:
    """What of the file is not in the recording it is read as; None: nothing, or it is refused."""
    try:
        frame = read_csv(_file(layout, rows), file_type=".csv")
    except CsvFaultError:
        return None
    written = np.array([[float(cell) for cell in row[1:]] for row in _numbers()]).T
    read = np.asarray(frame.data)
    whole = read.shape == written.shape and np.allclose(read, written) and frame.sampling_rate == RATE
    return None if whole else f"{read.shape} of {written.shape}, at {frame.sampling_rate} Hz"


@pytest.mark.parametrize("layout", LAYOUTS)
def test_a_whole_file_is_read_whole(layout: str) -> None:
    frame = read_csv(_file(layout, _numbers()), file_type=".csv")
    assert (frame.n_samples, frame.n_channels, frame.sampling_rate) == (ROWS, 2, RATE)


@pytest.mark.parametrize("layout", LAYOUTS)
def test_a_damaged_line_is_not_passed_over(layout: str) -> None:
    passed_over = {}
    for (damage, change), (place, at) in itertools.product(DAMAGES.items(), PLACES.items()):
        rows = _numbers()
        rows[at : at + 1] = change(rows[at])
        lost = _lost(layout, rows)
        if lost is not None:
            passed_over[layout, damage, place] = lost
    assert set(passed_over) == {known for known in AS_NAMES if known[0] == layout}, f"{passed_over}\n{RULE}"


@pytest.mark.parametrize("layout", LAYOUTS)
def test_a_line_missing_between_others_is_told(layout: str) -> None:
    rows = _numbers()
    del rows[ROWS // 2]
    with pytest.raises(CsvFaultError) as refused:
        read_csv(_file(layout, rows), file_type=".csv")
    assert refused.value.fault == "time-uneven", RULE
