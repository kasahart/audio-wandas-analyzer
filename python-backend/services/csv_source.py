"""How a CSV recording is laid out (its encoding, delimiter and row of names), and why one cannot be read.

wandas reads the numbers; this only tells ``wandas.read`` how the file is written, from the file itself, and names the
row to change where it is refused. ``src/shared/analysis/csvSignal.ts`` tells the same of a file's first bytes for the
folder table: the two are held together by ``src/test/fixtures/csvForms.json``.

It imports only the standard library, numpy and wandas: a Recipe bundle has a copy of it beside ``run_recipe.py``, so
that a recording is read there as here.
"""

from __future__ import annotations

import codecs
import csv
import io
import itertools
import re
import unicodedata
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np
import wandas as wd

#: The first bytes the layout is told from (AUDIO_HEAD_BYTES of the folder table).
HEAD_BYTES = 64 * 1024
#: Tried in this order: a file that reads with the comma is read as it always was.
_DELIMITERS = (",", ";", "\t")

_NUMBER = re.compile(r"[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?")
#: A decimal comma, or commas between thousands: wandas has no option for either.
_COMMA_NUMBER = re.compile(r"[+-]?\d+(?:,\d+)+(?:\.\d+)?(?:[eE][+-]?\d+)?")
#: What wandas reads as no value.
_NO_VALUE = re.compile(
    r"(?:NA|N/A|n/a|NULL|null|None|<NA>|#NA|#N/A(?: N/A)?|-?1\.#(?:IND|QNAN)|[+-]?(?i:nan|inf(?:inity)?))?"
)
_CLOCK = r"\d{1,2}:\d{2}(?::\d{2}(?:[.,]\d+)?)?\s*(?i:[ap]m)?\s*(?:[zZ]|[+-]\d{2}:?\d{2})?"
#: Any date or clock time, and those wandas can place: a year of four digits, seconds where there is no date.
_STAMP = re.compile(rf"\d{{1,4}}[-/.]\d{{1,2}}[-/.]\d{{1,4}}(?:[T\s]+{_CLOCK})?|{_CLOCK}")
_CLEAR_STAMP = re.compile(
    rf"(?:\d{{4}}([-/.])\d{{1,2}}\1\d{{1,2}}|\d{{1,2}}([-/.])\d{{1,2}}\2\d{{4}})(?:[T\s]+{_CLOCK})?"
    r"|\d{1,2}:\d{2}:\d{2}.*"
)
#: The time's cell in a row of units, below the row of names.
_TIME_UNIT = re.compile(
    r"[\[(【]?\s*(?:units?|単位|ss?|(?:[muμ]|milli|micro)?sec(?:ond)?s?|[muμ]s|millis|micros|(?:ミリ|マイクロ)?秒"
    r"|(?:[ymd]+[-/.][ymd]+[-/.][ymd]+\s*)?h+:m+(?::s+(?:[.,]\w+)?)?)\s*[\])】]?",
    re.IGNORECASE,
)
#: A unit of numbers that wandas would read as seconds.
_OTHER_TIME_UNIT = re.compile(
    r"(?:^|[\s\[(/_【])(?:min(?:ute)?s?|分|h|hrs?|hours?|days?|日|(?:[np]|nano|pico)s(?:ec(?:ond)?s?)?|nanos|ナノ秒)[\s\]).】]*$",
    re.IGNORECASE,
)

_NAMES_A_TIME = re.compile(
    r"time|sec|date|elapsed|zeit|temps|tiempo|経過|[時秒日]|^(?:t|[mμu]?s)\b|[\[(【]\s*[mμu]?s\s*[\])】]", re.IGNORECASE
)


class CsvFaultError(ValueError):
    """Why a CSV is no recording as it is written. ``fault`` and ``values`` are what the screen words it from in the
    user's language (``csvRecordingFaultText``); the message is the same in English."""

    def __init__(self, fault: str, message: str, **values: str | int) -> None:
        super().__init__(message)
        self.fault = fault
        self.values = values


def _is_number(cell: str) -> bool:
    return _NUMBER.fullmatch(cell) is not None


def _is_time(cell: str) -> bool:
    return any(form.fullmatch(cell) for form in (_NUMBER, _STAMP, _COMMA_NUMBER))


def _is_sample(cell: str) -> bool:
    return any(form.fullmatch(cell) for form in (_NUMBER, _NO_VALUE, _COMMA_NUMBER))


def _is_blank(cell: str) -> bool:
    """No value, or a mark for none (--, ***)."""
    return _NO_VALUE.fullmatch(cell) is not None or not any(map(str.isalnum, cell))


def _rows(text: io.TextIOBase, delimiter: str) -> Iterator[tuple[int, list[str]]]:
    """The rows wandas counts, blank lines left out, each with its line in the file."""
    reader = csv.reader(text, delimiter=delimiter)
    for row in reader:
        cells = [cell.strip() for cell in row]
        if len(cells) > 1 or any(cells):
            yield reader.line_num, cells


def _encoding(source: Path | bytes) -> str | None:
    """None for UTF-8 (wandas' own default), "cp932" for the Shift_JIS of Japanese Windows."""
    with io.BytesIO(source) if isinstance(source, bytes) else source.open("rb") as stream:
        # Shift_JIS has a character for these bytes too.
        utf16 = stream.read(2) in (codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)
    for encoding in () if utf16 else ("utf-8", "cp932"):
        decoder = codecs.getincrementaldecoder(encoding)()
        try:
            with io.BytesIO(source) if isinstance(source, bytes) else source.open("rb") as stream:
                while part := stream.read(1 << 20):
                    decoder.decode(part)
                decoder.decode(b"", final=True)
        except UnicodeDecodeError:
            continue
        return None if encoding == "utf-8" else encoding
    raise CsvFaultError("encoding", "The text is neither UTF-8 nor Shift_JIS: save the file as CSV UTF-8")


def _text(source: Path | bytes, encoding: str | None) -> io.TextIOWrapper:
    binary = io.BytesIO(source) if isinstance(source, bytes) else source.open("rb")
    return io.TextIOWrapper(binary, encoding=encoding or "utf-8-sig", newline="")


def _head(source: Path | bytes, encoding: str | None) -> str:
    """The file's first whole lines."""
    with io.BytesIO(source) if isinstance(source, bytes) else source.open("rb") as stream:
        head = stream.read(HEAD_BYTES)
        cut = bool(stream.read(1))
    text = codecs.getincrementaldecoder(encoding or "utf-8-sig")().decode(head)
    return text[: max(text.rfind("\n"), text.rfind("\r")) + 1] or text if cut else text


def _layout(text: str) -> tuple[str, int, list[tuple[int, list[str]]]]:
    """The delimiter, the place of the first row of numbers, and the rows. The numbers are the run of rows of one
    length that begin with a time and have the most rows of nothing but numbers (a table above the names has fewer),
    with the damaged ones right above it (_first_row). The delimiter is the one that gives the most such rows."""
    found = []
    for mark in _DELIMITERS:
        rows = list(_rows(io.StringIO(text, newline=""), mark))
        lengths = [len(cells) if len(cells) > 1 and _is_time(cells[0]) else 0 for _, cells in rows]
        size, whole, start, at = 0, 0, 0, 0
        for length, run in itertools.groupby(lengths):
            count = len(list(run))
            if length and count > 1:
                numeric = sum(all(map(_is_sample, cells[1:])) for _, cells in rows[at : at + count])
                if (numeric, count) > (whole, size):
                    whole, size, start = numeric, count, at
            at += count
        found.append((whole, size, mark, _first_row([cells for _, cells in rows], start) if size else 1, rows))
    _, _, mark, start, rows = max(found, key=lambda one: one[:2])
    return mark, _joined([cells for _, cells in rows], start), rows


def _joined(rows: list[list[str]], start: int) -> int:
    """Where the numbers begin where files are joined into one: below the first names, not the last. Numbers further up
    are a recording too, not a table, below the same names, or if there are two rows of them and their first column has
    the name that the time has in the last ones."""

    def is_line(at: int) -> bool:
        return len(rows[at]) == len(rows[start]) and _is_time(rows[at][0])

    def name(at: int) -> str:
        """What the first column is called right above the row ``at``, or above the units there."""
        cell = unicodedata.normalize("NFKC", rows[at - 1][0])
        is_unit = _is_blank(cell) or _TIME_UNIT.fullmatch(cell)
        if is_unit and at > 1 and not _is_time(rows[at - 2][0]):
            cell = unicodedata.normalize("NFKC", rows[at - 2][0])
        return cell.casefold()

    for at in range(1, start) if start < len(rows) else ():
        if not is_line(at):
            continue
        if rows[at - 1] == rows[start - 1]:
            return at
        samples = rows[at][1:] + rows[at + 1][1:]
        if name(at) == name(start) and is_line(at + 1) and all(map(_is_sample, samples)):
            return at
    return start


def _names_a_time(cell: str) -> bool:
    return _NAMES_A_TIME.search(unicodedata.normalize("NFKC", cell)) is not None


def _goes_on(rows: list[list[str]], at: int, start: int) -> bool:
    """Whether the times below the row ``at`` go on from those above it: it is a damaged one, not of names."""
    # A word may name the column below a table of channels (1,Temp): only numbers above it tell.
    is_word = not _is_blank(rows[at][0])
    for time, *samples in reversed(rows[:at]):
        if not _is_time(time):
            if _names_a_time(time):
                return False
        elif len(samples) == len(rows[start]) - 1 and not (is_word and not all(map(_is_sample, samples))):
            after = rows[start][0]
            if _is_number(time) and _is_number(after):
                return float(after) > float(time)
            return not _is_number(time) and not _is_number(after)
    return False


def _first_row(rows: list[list[str]], start: int) -> int:
    """Where the numbers begin, from the place of their longest run: a row above it is one of them too, not one of
    names, if it begins with a time (a word or a missing cell follows), or if only its time is damaged: numbers follow,
    below another row of numbers, the name of the time or its units, or, where the time is missing, any names. (A row
    of nothing below the names is an empty row of units.)"""
    size, at, run = len(rows[start]), start, start
    while at > 0:
        cells = rows[at - 1]
        timed = len(cells) > 1 and _is_time(cells[0])
        if not timed and (len(cells) != size or _names_a_time(cells[0]) or not all(map(_is_sample, cells[1:]))):
            break
        at -= 1
        above = rows[at - 1] if at > 0 and len(rows[at - 1]) == size and any(map(_is_number, cells[1:])) else [""]
        is_units = _is_blank(above[0]) and not all(_is_blank(cell) or _is_time(cell) for cell in above)
        if timed or (len(above) == size and (_is_blank(cells[0]) or is_units or _names_a_time(above[0]))):
            start = at
    # Whatever the damaged rows between: right below the last names, if they name the time, numbers are the recording's.
    goes_on = False
    for at in range(start, 0, -1):
        (name, *others), (time, *samples) = rows[at - 1], rows[at]
        if _is_time(name):
            continue
        if not _names_a_time(name) and _goes_on(rows, at - 1, run):
            goes_on = True
            continue
        # (Words after an empty cell, or a #, are names or units; other marks, or a number, a damaged row.)
        if not _is_blank(name) or (name in ("", "#") and any(others) and not any(map(_is_time, others))):
            named = (goes_on or _names_a_time(name)) and len(others) == size - 1 and not any(map(_is_time, others))
            whole = goes_on or (len(samples) == size - 1 and _is_time(time) and all(map(_is_number, samples)))
            return at if named and whole else start
    return start


def _steps_per_second(label: str) -> float:
    """How many units of a time column of this name make a second, as wandas reads the name."""
    quoted = label.replace('"', '""')
    return float(wd.read(f'"{quoted}",x\n0,0\n1,0\n'.encode(), file_type="csv").sampling_rate)


def csv_options(source: Path | bytes) -> dict[str, Any]:
    """What ``wandas.read`` is to be told of this file; nothing for a UTF-8 file with commas and its names on top."""
    encoding = _encoding(source)
    mark, first, rows = _layout(_head(source, encoding))
    options: dict[str, Any] = {} if encoding is None else {"encoding": encoding}
    if mark != ",":
        options["delimiter"] = mark
    if first == 0 and mark == ",":
        first = 1  # Without a row of names the first row is taken for it, with commas alone, as it always was.
    if first >= len(rows):
        return options
    line, numbers = rows[first]
    if first == 0:
        channels = _used([""] * len(numbers), source, encoding, mark, 0) - 1
        return {**options, "header": None, "channel": list(range(channels)), "ch_labels": _numbered(channels)}
    names = rows[first - 1][1]
    if len(names) < len(numbers):
        # wandas would take the first column for row numbers and the first channel for the time.
        raise _columns(line, len(numbers), len(names))
    if first > 1:
        options["header"] = first - 1
    # Shift_JIS reads the µ of a Western file as a kana, and its microseconds would pass for seconds.
    if encoding is not None and any("\uff75s" in cells[0].lower() for _, cells in rows[:first]):
        raise CsvFaultError("encoding", "The text is not Shift_JIS: save the file as CSV UTF-8")
    if not _STAMP.fullmatch(numbers[0]):
        _refuse_unit(names[0], rows[:first], numbers)
    above = rows[first - 2][1] if first > 1 else []
    # (A line with a date or a clock time in it is of the measurement, though it may begin with the word.)
    is_wide = _width(above) <= len(names) and len(above) >= max(_width(names), _width(numbers))
    # (Nor are numbers names, but for channels' below the name of the time.)
    is_numeric = any(above[1:]) and all(map(_is_sample, above[1:])) and not _names_a_time(above[0])
    has_names = bool(above) and is_wide and not is_numeric and not any(map(_STAMP.fullmatch, above))
    labels = _labels(names, (above + [""] * len(names))[: len(names)]) if has_names else None
    # (A named column stays, though it is empty: its missing values are told. A line of the logger's own names none.)
    named = labels if labels is not None and _names_a_time(above[0]) else names
    channels = _used(named, source, encoding, mark, first)
    if channels < len(names):
        options["channel"] = list(range(channels - 1))
    if labels is not None:
        options["ch_labels"] = labels[1:channels]
    return options


def _numbered(channels: int) -> list[str]:
    return [f"ch{index + 1}" for index in range(channels)]


def _columns(line: int, found: int, expected: int) -> CsvFaultError:
    return CsvFaultError(
        "columns",
        f"Line {line} has {found} values, the row of names {expected}",
        line=line,
        found=found,
        expected=expected,
    )


def _used(names: list[str], source: Path | bytes, encoding: str | None, mark: str, first: int) -> int:
    """How many columns there are, the time's too: a delimiter at the end of every line makes a last one without a name
    or a value (in the whole file: a channel may begin late)."""
    columns = len(names)
    while columns > 2 and not names[columns - 1]:
        columns -= 1
    if columns < len(names):
        with _text(source, encoding) as text:
            for _, row in itertools.islice(_rows(text, mark), first, None):
                while columns < len(names) and any(row[columns:]):
                    columns += 1
    return columns


def _width(cells: list[str]) -> int:
    """How many cells there are to the last with something in it: some lines alone may end with a delimiter."""
    return max((index + 1 for index, cell in enumerate(cells) if cell), default=0)


def _refuse_unit(name: str, rows: list[tuple[int, list[str]]], numbers: list[str]) -> None:
    """``rows``: those above the numbers, the last one with the time's ``name``, or its unit. wandas reads the unit
    from that one alone, and knows seconds, ms and µs. Minutes, and milliseconds above a row that names no time (ranges,
    a comment), would pass for seconds."""

    def unknown(cell: str) -> bool:
        return _OTHER_TIME_UNIT.search(unicodedata.normalize("NFKC", cell)) is not None

    if unknown(name):
        line = rows[-1][0]
        raise CsvFaultError(
            "time-not-seconds", f"The time in line {line} is not in seconds: {name}", line=line, value=name[:80]
        )
    if _names_a_time(name) or _steps_per_second(name) != 1:
        return
    widths = {width for cells in (rows[-1][1], numbers) for width in (len(cells), _width(cells))}
    for line, cells in reversed(rows[:-1]):
        if widths.isdisjoint((len(cells), _width(cells))):
            continue
        if unknown(cells[0]) or _steps_per_second(cells[0]) != 1:
            raise CsvFaultError(
                "time-unit", f"The time's unit is in line {line}, above another row of text: remove that row", line=line
            )
        if _names_a_time(cells[0]):
            return  # What is above it is of the measurement, not of this column.


def _labels(units: list[str], names: list[str]) -> list[str] | None:
    """The names with their units, where the last row above the numbers is one of units; None where it has the names."""
    named = any(map(str.isalnum, units[0]))
    if named and not _TIME_UNIT.fullmatch(unicodedata.normalize("NFKC", units[0])):
        return None
    return [
        f"{name} {unit if unit[0] in '[(（［【' else f'[{unit}]'}" if name and unit else name or unit
        for name, unit in zip(names, units, strict=True)
    ]


def _fault(source: Path | bytes, options: dict[str, Any], refused: bool) -> CsvFaultError | None:
    """The first thing in the file that keeps it from being a recording. ``refused``: wandas gave no recording, so
    where every cell reads it was the times."""
    header = options.get("header", 0)
    names: list[str] = []
    labels: list[str] | None = options.get("ch_labels")
    empty: tuple[int, str] | None = None
    count = empties = 0
    before = ""
    with _text(source, options.get("encoding")) as text:
        for at, (line, cells) in enumerate(_rows(text, options.get("delimiter", ","))):
            if header is not None and at <= header:
                names = cells
                continue
            names = names or ["", *_numbered(len(cells) - 1)]
            count += 1
            if len(cells) > len(names):
                return _columns(line, len(cells), len(names))
            used = len(options["channel"]) + 1 if "channel" in options else len(names)
            for index, cell in enumerate((cells + [""] * len(names))[:used]):
                column = (labels[index - 1] if labels and index > 0 else names[index]) or str(index + 1)
                if _NO_VALUE.fullmatch(cell):
                    empties += 1
                    empty = empty or (line, column)
                elif _COMMA_NUMBER.fullmatch(cell):
                    return CsvFaultError(
                        "decimal-comma", f"Line {line} has a comma within a number: {cell}", line=line, value=cell
                    )
                elif index == 0 and not (_is_number(cell) or _CLEAR_STAMP.fullmatch(cell)):
                    return CsvFaultError(
                        "time-text",
                        f"The first column is not a time in line {line}: {cell}",
                        line=line,
                        value=cell[:80],
                    )
                elif index > 0 and not _is_number(cell):
                    return CsvFaultError(
                        "text-cell",
                        f"Column {column} has text in line {line}: {cell}",
                        line=line,
                        column=column,
                        value=cell[:80],
                    )
            time = cells[0]
            if before and (
                time == before or (_is_number(time) and _is_number(before) and float(time) <= float(before))
            ):
                return CsvFaultError(
                    "time-order", f"The time does not go up in line {line}: {time}", line=line, value=time
                )
            before = time
    if empty is not None:
        line, column = empty
        return CsvFaultError(
            "empty-cells",
            f"{empties} cell(s) without a value, the first in line {line}, column {column}",
            count=empties,
            line=line,
            column=column,
        )
    if count < 2:
        return CsvFaultError("too-short", "The file has fewer than two rows of numbers")
    return (
        CsvFaultError(
            "time-uneven", "The times in the first column are not evenly spaced, or their dates can be read two ways"
        )
        if refused
        else None
    )


def read_csv(source: Path | bytes, **options: Any) -> wd.ChannelFrame:
    """The CSV recording, read whole. Raises ``CsvFaultError`` with the row to change where it is none."""
    found = csv_options(source)
    try:
        frame = wd.read(source, **found, **options).cache()
    except ValueError as error:
        raise _fault(source, found, refused=True) or error from error
    if not np.isfinite(np.asarray(frame.data)).all() and (fault := _fault(source, found, refused=False)) is not None:
        raise fault
    return frame
