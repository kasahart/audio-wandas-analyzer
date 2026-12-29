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
    r"[\[(]?\s*(?:s|sec|seconds?|秒|ms|msec|[uμ]s|[uμ]sec|ミリ秒|マイクロ秒)\s*[\])]?", re.IGNORECASE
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


def _head(source: Path | bytes, encoding: str | None) -> str:
    """The file's first whole lines."""
    with io.BytesIO(source) if isinstance(source, bytes) else source.open("rb") as stream:
        head = stream.read(HEAD_BYTES)
        cut = bool(stream.read(1))
    text = codecs.getincrementaldecoder(encoding or "utf-8-sig")().decode(head)
    return text[: max(text.rfind("\n"), text.rfind("\r")) + 1] or text if cut else text


def _layout(text: str) -> tuple[str, int, list[tuple[int, list[str]]]]:
    """The delimiter, the place of the first row of numbers, and the rows: two rows of one length that begin with a
    time, each other cell a number or empty; else two that begin with a time (a word among the samples)."""
    tables = [(mark, list(_rows(io.StringIO(text, newline=""), mark))) for mark in _DELIMITERS]
    for whole in (True, False):
        for mark, rows in tables:
            for at in range(len(rows) - 1):
                pair = rows[at][1], rows[at + 1][1]
                if len(pair[0]) == len(pair[1]) >= 2 and all(
                    _is_time(row[0]) and (not whole or all(map(_is_sample, row[1:]))) for row in pair
                ):
                    return mark, at, rows
    return ",", 1, tables[0][1]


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
    if first >= len(rows):
        return options
    line, numbers = rows[first]
    if first == 0:
        # No row of names. (With commas the first row is taken for one, as it always was.)
        return options if mark == "," else {**options, "header": None, "ch_labels": _numbered(len(numbers) - 1)}
    names = rows[first - 1][1]
    if len(names) < len(numbers):
        # wandas would take the first column for row numbers and the first channel for the time.
        raise _columns(line, len(numbers), len(names))
    if first > 1:
        options["header"] = first - 1
    # Shift_JIS reads the µ of a Western file as a kana, and its microseconds would pass for seconds.
    if encoding is not None and "\uff75s" in names[0]:
        raise CsvFaultError("encoding", "The text is not Shift_JIS: save the file as CSV UTF-8")
    above = rows[first - 2][1] if first > 1 else []
    labels = _labels(names, above, rows[first - 2][0]) if len(above) == len(names) else None
    # A delimiter at the end of every line makes a last column without a name or a value.
    channels = len(names)
    while channels > 2 and not names[channels - 1] and not any("".join(row[channels - 1 :]) for _, row in rows[first:]):
        channels -= 1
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


def _labels(units: list[str], names: list[str], line: int) -> list[str] | None:
    """The names with their units, where the last row above the numbers is one of units; None where it has the names."""
    unnamed = not any(map(str.isalnum, units[0]))
    if not unnamed and not _TIME_UNIT.fullmatch(unicodedata.normalize("NFKC", units[0])):
        return None
    if unnamed and _steps_per_second(names[0]) != 1:
        # wandas reads the time's unit from the last row above the numbers alone: it would take these for seconds.
        raise CsvFaultError(
            "time-unit",
            f"The time's unit is in line {line}, above another row of text: remove the row below it",
            line=line,
        )
    return [
        f"{name} {unit if unit[0] in '[(（［' else f'[{unit}]'}" if name and unit else name or unit
        for name, unit in zip(names, units, strict=True)
    ]


def _fault(source: Path | bytes, options: dict[str, Any], refused: bool) -> CsvFaultError | None:
    """The first thing in the file that keeps it from being a recording. ``refused``: wandas gave no recording, so
    where every cell reads it was the times."""
    binary = io.BytesIO(source) if isinstance(source, bytes) else source.open("rb")
    header = options.get("header", 0)
    names: list[str] = []
    empty: tuple[int, str] | None = None
    count = empties = 0
    before = ""
    with io.TextIOWrapper(binary, encoding=options.get("encoding") or "utf-8-sig", newline="") as text:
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
                column = names[index] or str(index + 1)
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
