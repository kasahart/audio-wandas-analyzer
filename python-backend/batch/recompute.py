"""Recompute the numbers of this exported comparison from the recordings, with wandas alone.

Written by WaveGaze Audio Analyzer beside ``wavegaze-compare.json``, which holds every condition of the comparison: this
script reads them there and has none of its own. It computes each line of the figure's table and each difference again,
and says line by line whether they match.

    python recompute.py /path/to/recordings

It ends with 0 when every number matches, 1 when one does not, and 2 when something could not be checked (a recording
is missing or is not the one compared, or a line is of a kind this script does not compute).
"""

from __future__ import annotations

import argparse
import copy
import csv
import hashlib
import json
import math
import sys
import warnings
from functools import cached_property
from pathlib import Path
from typing import Any

import numpy as np

HERE = Path(__file__).resolve().parent
MANIFEST = "wavegaze-compare.json"

#: Two levels match within this (dB): a tenth of the last digit the app shows. A value that is no level matches within
#: the same share of its line's largest.
TOLERANCE_DB = 0.01
TOLERANCE = 10 ** (TOLERANCE_DB / 20) - 1
#: A point this far (dB) under its line's highest holds what the arithmetic's rounding left: another processor or
#: another build of NumPy leaves something else there, so two such points match whatever they are.
ROUNDING_DB = 120.0
LOUDER_DB = 20.0
#: A level at or under this (dB) is silence, and has no part in a mean.
SILENT_DB = -250.0
FLOOR_DB = -300.0


class NotCheckedError(Exception):
    """Why a number cannot be computed here."""


# --- The recordings -------------------------------------------------------------------------------------------------


def content_id(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as source:
        while part := source.read(1 << 20):
            digest.update(part)
    return f"sha256:{digest.hexdigest()}"


def find(root: Path, recording: dict[str, Any]) -> Path:
    """The recording's file under ``root``: at its path below the folder the app had open, or right in ``root``."""
    name = Path(recording["path"].replace("\\", "/"))
    found = [path for path in dict.fromkeys((root / name, root / name.name)) if path.is_file()]
    if not found:
        raise NotCheckedError(f"{name.as_posix()}: missing in {root}")
    if recording["contentId"] is None:
        raise NotCheckedError(f"{name.as_posix()}: the export does not say which content was compared")
    for path in found:
        if content_id(path) == recording["contentId"]:
            return path
    raise NotCheckedError(f"{name.as_posix()}: its content is not the one compared ({found[0]})")


def read(path: Path, recording: dict[str, Any], float64_formats: list[str]) -> Any:
    """The recording as a wandas Frame, with the calibration the app gave it."""
    import wandas

    suffix = path.suffix.lower()
    frame: Any
    if suffix == ".csv":
        from csv_source import read_csv  # pyright: ignore[reportMissingImports] - beside the script in the folder

        frame = read_csv(path, dtype=np.float64)
    else:
        exact = suffix == ".wdf" or wandas.inspect(path).get("subtype") not in (*float64_formats, None)
        frame = wandas.load(path) if suffix == ".wdf" else wandas.read(path, dtype=np.float32 if exact else np.float64)
    if recording["calibration"] is None:
        raise NotCheckedError(f"{recording['path']}: the export does not say its calibration")
    entered = {}
    for item in recording["calibration"]:
        if not item["calibrated"] or item.get("from") == "file":
            continue
        if "factor" not in item:
            raise NotCheckedError(f"{recording['path']}: the export lacks the calibration of ch{item['channel']}")
        index = item["channel"] - 1
        # (The factor is of the values the file gives: a .wdf's own stays in it.)
        own = float(frame.channels[index].calibration.factor)
        entered[index] = wandas.ChannelCalibration(
            factor=own * item["factor"], unit=item["unit"], ref=float(item["reference"])
        )
    return frame.with_calibration(entered) if entered else frame


# --- The steps ------------------------------------------------------------------------------------------------------

SLICE = "wandas.frame.time_slice"
CHANNEL = "node-channel"


def _params(**values: Any) -> dict[str, Any]:
    return {"$type": "map", "entries": [[name, values[name]] for name in sorted(values)]}


def _before(nodes: list[dict[str, Any]], last: str) -> list[dict[str, Any]]:
    """The node ``last`` and every one it is computed from."""
    by_id, wanted, pending = {node["id"]: node for node in nodes}, set(), [last]
    while pending:
        if (name := pending.pop()) in by_id and name not in wanted:
            wanted.add(name)
            pending.extend(by_id[name]["inputs"])
    return [node for node in nodes if node["id"] in wanted]


class Comparison:
    def __init__(self, folder: Path, root: Path) -> None:
        self.folder, self.root = folder, root
        self.said: dict[str, Any] = json.loads((folder / MANIFEST).read_text(encoding="utf-8"))
        self.recordings: list[dict[str, Any]] = self.said["recordings"]
        self._lines: dict[int, Line] = {}

    def frame(self, recording: dict[str, Any]) -> Any:
        return read(find(self.root, recording), recording, self.said["readAs"]["float64Formats"])

    @cached_property
    def moved(self) -> bool:
        """Whether the region is of a time axis the recordings share, each at its own offset."""
        return any(item["offsetS"] for item in self.recordings)

    @cached_property
    def paired(self) -> bool:
        """Whether the steps measure each recording against the base."""
        files = [self.folder / item["name"] for item in self.said["files"]["recipes"]]
        return any(len(json.loads(file.read_text(encoding="utf-8"))["inputs"]) > 1 for file in files)

    def recipe(self, recording: dict[str, Any]) -> dict[str, Any]:
        """The steps as the folder's Recipe has them, every float as a plain number."""
        from wandas.pipeline import RecipePlan

        files = [item for item in self.said["files"]["recipes"] if item["run"]]
        if not files:
            raise NotCheckedError("the folder has no steps to run")
        own = next((item for item in files if item["channel"] == recording["channel"]), files[0])
        return copy.deepcopy(RecipePlan.load(self.folder / own["name"]).to_dict())

    def dropped(self, nodes: list[dict[str, Any]], recording: dict[str, Any], mark: str = "") -> None:
        """Leaves out of each trigger's events the ones left out of this recording's."""
        for item in self.said["eventsLeftOut"]:
            trigger = item["step"] + mark
            at = next((index for index, node in enumerate(nodes) if node["id"] == trigger), None)
            if at is None or (item["path"], item["channel"]) != (recording["path"], recording["channel"]):
                continue
            drop = f"{trigger}-left-out"
            for node in nodes:
                node["inputs"] = [drop if name == trigger else name for name in node["inputs"]]
            ids = {"$type": "list", "items": item["eventIds"]}
            params = _params(event_ids=ids)
            nodes.insert(
                at + 1,
                {"id": drop, "operation": "wandas.segments.drop", "version": 1, "inputs": [trigger], "params": params},
            )

    def channel_of(self, document: dict[str, Any], recording: dict[str, Any], given: str, name: str) -> None:
        """The recording's channel compared, taken first; all of them where the steps compare its channels."""
        nodes = document["nodes"]
        picked = next((node for node in nodes if node["id"] == name), None)
        if self.said["stepsPickChannels"]:
            return
        if picked is not None and recording["channel"]:
            picked["params"] = _params(channel_idx=recording["channel"] - 1)
        elif picked is not None:
            nodes.remove(picked)
            for node in nodes:
                node["inputs"] = [given if item == name else item for item in node["inputs"]]
        elif recording["channel"]:
            for node in nodes:
                node["inputs"] = [name if item == given else item for item in node["inputs"]]
            first = {"id": name, "operation": "wandas.frame.get_channel", "version": 1, "inputs": [given]}
            nodes.insert(0, {**first, "params": _params(channel_idx=recording["channel"] - 1)})

    def result(self, recording: dict[str, Any]) -> tuple[Any, Any]:
        """The Frame of the step shown, of one recording (with the base's, where the steps measure against it)."""
        from wandas.pipeline import RecipePlan

        document = self.recipe(recording)
        given = [item["id"] for item in document["inputs"]]
        sides = [(recording, self.frame(recording), given[0], "")]
        if len(given) > 1:
            base = next((item for item in self.recordings if item["role"] == "base"), None)
            if base is None:
                raise NotCheckedError("the steps measure against a base the export does not name")
            sides.append((base, self.frame(base), given[1], "-base"))
        for side, _, name, mark in sides:
            self.channel_of(document, side, name, CHANNEL + mark)
        nodes, shown = document["nodes"], self.said["shownStep"]
        names = {node["id"] for node in nodes}
        if shown in (None, "input"):
            raise NotCheckedError("the figure shows the recordings themselves, which have no table")
        last = next((name for name in (f"{shown}-pair", shown) if name in names), None)
        if last is None:
            raise NotCheckedError(f"the steps have no {shown}")
        region = self.said["region"]
        starts, ends = ([region["startS"]], [region["endS"]]) if region else ([0.0], [math.inf])
        placed = self.moved and (region is not None or len(sides) > 1)
        if placed and all(side["offsetS"] == 0 for side, *_ in sides):
            # (With no offset of its own, and the whole region in it, a recording is cut by its own time.)
            lengths = [frame.n_samples / frame.sampling_rate for _, frame, *_ in sides]
            placed = region is not None and not (starts[0] >= 0 and ends[0] <= min(lengths))
        cuts = [node for node in _before(nodes, last) if node["operation"] == SLICE]
        if placed and len(sides) > 1 and not cuts:
            raise NotCheckedError("a step before the region, against a base at another time offset")
        frames: dict[str, Any] = {}
        sliced: list[tuple[dict[str, Any], float | None, float]] = []
        skipped = self.said["skippedEndsS"]
        for side, frame, name, mark in sides:
            offset = side["offsetS"] if placed else 0.0
            frames[name] = frame.with_source_time_offset(offset) if placed else frame
            starts.append(offset + skipped)
            ends.append(offset + frame.n_samples / frame.sampling_rate - skipped)
            for cut in cuts:
                if cut["id"].endswith("-base") != bool(mark):
                    continue
                before = self._at(document, cut["inputs"][0], name, frames)
                by_source = placed or any("sharpness" in node["operation"] for node in _before(nodes, cut["inputs"][0]))
                begins = float(before.source_time_offset[0]) if by_source else None
                sliced.append((cut, begins, float(before.sampling_rate)))
                if placed and len(sides) > 1:
                    starts.append(float(before.source_time_offset[0]))
                    ends.append(starts[-1] + before.n_samples / float(before.sampling_rate))
        start, end = max(starts), min(ends)
        if placed and len(sides) > 1 and sliced:
            # A pair starts at one of the base's own samples.
            _, begins, rate = sliced[-1]
            begins = begins or 0.0
            start = begins + math.ceil(round((start - begins) * rate, 6)) / rate
        for cut, begins, _ in sliced:
            if begins is None:
                # (Each to its own end: they are made of one length where they are paired, after their steps.)
                own = end if cut["id"].endswith("-base") else min(ends[0], ends[1])
                cut["params"] = _params(start=start, end=own)
                continue
            if start < 0:
                # (wandas takes no time before 0: cut from the recording's own start.)
                cut["params"] = _params(start=max(0.0, start - begins), end=max(0.0, end - begins))
            else:
                cut["params"] = _params(start=start, end=end, reference="source")
            cut["version"] = 2
        for side, _, _, mark in sides:
            self.dropped(nodes, side, mark)
        document["nodes"], document["output"] = _before(nodes, last), last

        def run(to: str) -> Any:
            part = {**document, "nodes": _before(nodes, to), "output": to}
            plan = RecipePlan.from_dict(copy.deepcopy(part))
            return plan.apply({item.name: frames[item.id] for item in plan.inputs})

        made = run(last)
        # Two sounds measured against one another: the sounds themselves, which say where there is anything to measure.
        compared = next((node for node in nodes if node["id"] == shown), None)
        sounds = run(compared["inputs"][0]) if compared and hasattr(made, "pairs") and hasattr(made, "freqs") else None
        return made, sounds if hasattr(sounds, "welch") else None

    def _at(self, document: dict[str, Any], step: str, given: str, frames: dict[str, Any]) -> Any:
        """The sound the time slice cuts, after the steps before it (lazy: nothing is computed)."""
        from wandas.pipeline import RecipePlan

        if step == given:
            return frames[given]
        kept = [item for item in document["inputs"] if item["id"] == given]
        part = {**document, "inputs": kept, "nodes": _before(document["nodes"], step), "output": step}
        return RecipePlan.from_dict(copy.deepcopy(part)).apply({kept[0]["name"]: frames[given]})

    def line(self, index: int) -> Line:
        """One recording's line, its channels combined."""
        if index not in self._lines:
            recording = self.recordings[index]
            frame, sounds = self.result(recording)
            made = Line(*line_of(frame))
            if sounds is not None:
                levels = np.reshape(sounds.welch(n_fft=2 * (len(made.xs) - 1)).dB, (sounds.n_channels, -1))
                levels = levels[list(_pair_of(frame)[:2])]
                loudest = levels.max(axis=1, keepdims=True)
                made.quiet |= (levels <= loudest - ROUNDING_DB).any(axis=0)
            if made.over_time and self.moved:
                raise NotCheckedError("lines over time of recordings with time offsets are not computed by this script")
            self._lines[index] = made
        return self._lines[index]


# --- The lines ------------------------------------------------------------------------------------------------------


class Line:
    def __init__(self, xs: Any, values: Any, in_db: bool, over_time: bool = False) -> None:
        self.xs = np.asarray(xs, dtype=np.float64)
        self.values = np.asarray(values, dtype=np.float64)
        self.in_db, self.over_time = in_db, over_time
        #: The points that hold only what rounding left.
        self.quiet = np.zeros(len(self.values), dtype=bool)
        if in_db:
            self.quiet |= self.values <= np.nanmax(self.values, initial=FLOOR_DB) - ROUNDING_DB


def _power_mean(rows: Any) -> Any:
    """Levels of several channels as one: the level of their mean power."""
    floored = np.maximum(np.nan_to_num(rows, nan=FLOOR_DB, neginf=FLOOR_DB, posinf=-FLOOR_DB), FLOOR_DB)
    with np.errstate(divide="ignore"):
        return 10 * np.log10(np.mean(10 ** (floored / 10), axis=0))


def _pair_of(frame: Any) -> tuple[int, int, int]:
    """Of a Frame of channel pairs, the pair shown: its two channels, and its row."""
    pairs = [(pair.input.index, pair.output.index, row) for row, pair in enumerate(frame.pairs)]
    crossed = [pair for pair in pairs if pair[0] != pair[1]]
    if not crossed:
        raise NotCheckedError("the step compares two channels, and there is one")
    return min(crossed)


def line_of(frame: Any) -> tuple[Any, Any, bool, bool]:
    """The places and the values of a wandas Frame that is a line, its channels combined (levels by their power, other
    values by their mean; of channel pairs the first one of two channels), whether they are in dB, and over time."""
    from wandas import frames

    pairwise = (frames.CoherenceFrame, frames.CrossSpectralFrame, frames.TransferFunctionFrame)
    if isinstance(frame, (*pairwise, frames.CrossCorrelationFrame)):
        row = _pair_of(frame)[2]
        if isinstance(frame, frames.CrossCorrelationFrame):
            return frame.lags, np.reshape(frame.coefficients, (-1, frame.n_lags))[row], False, False
        if isinstance(frame, frames.CoherenceFrame):
            return frame.freqs, np.reshape(frame.coherence, (-1, len(frame.freqs)))[row], False, False
        if isinstance(frame, frames.CrossSpectralFrame):
            return (
                frame.freqs,
                _power_mean(np.reshape(frame.level_db, (-1, len(frame.freqs)))[row : row + 1]),
                True,
                False,
            )
        levels = np.reshape(frame.transfer_level_db, (-1, len(frame.freqs)))[row : row + 1]
        domain = frame.pair_domains[row]
        gain = 20 * np.log10(domain.reference) if domain.unit == "1" else 0.0
        return frame.freqs, _power_mean(levels + gain), True, False
    if isinstance(frame, (frames.SpectralFrame, frames.NOctFrame)):
        return frame.freqs, _power_mean(np.reshape(frame.dB, (frame.n_channels, -1))), True, False
    if isinstance(frame, frames.CepstralFrame):
        return frame.quefrencies, np.mean(np.reshape(frame.data, (frame.n_channels, -1)), axis=0), False, False
    if isinstance(frame, frames.ChannelFrame):
        rows = np.reshape(np.asarray(frame.data, dtype=np.float64), (frame.n_channels, -1))
        times = np.reshape(frame.source_time, (frame.n_channels, -1))[0]
        in_db = (frame.channels[0].unit or "").startswith("dB")
        if in_db:
            with np.errstate(divide="ignore"):
                return times, 10 * np.log10(np.mean(10 ** (rows / 10), axis=0)), True, True
        return times, np.mean(rows, axis=0), False, True
    raise NotCheckedError(f"a {type(frame).__name__} is no line")


def _shared(lines: list[Line]) -> list[Any]:
    """The lines' values over the points all of them have: over time the first ones, else the same points."""
    count = min(len(line.values) for line in lines)
    for line in lines:
        if not np.allclose(line.xs[:count], lines[0].xs[:count], rtol=1e-9, atol=1e-9) or (
            not line.over_time and len(line.xs) != count
        ):
            raise NotCheckedError("the recordings are not on the same points")
    return [line.values[:count] for line in lines]


def _heard(rows: list[Any], in_db: bool) -> Any:
    stacked = np.stack(rows).astype(np.float64)
    if in_db:
        stacked[stacked <= SILENT_DB] = np.nan
    return stacked


def _as_one(rows: list[Any], by: str, in_db: bool) -> Any:
    """Several recordings' line: their median or their mean at each point (none where one has no value)."""
    if by == "recording":
        return rows[0]
    return np.median(np.stack(rows), axis=0) if by == "median" else _heard(rows, in_db).mean(axis=0)


def _ends(kind: str, ours: list[Any], theirs: list[Any], in_db: bool) -> tuple[Any, Any]:
    """The lower and upper end beside a line: the smallest and the largest, or a 95 % interval (Student's t of a mean,
    Welch's of a difference of two means)."""
    from scipy.special import stdtrit

    a = _heard(ours, in_db)
    if kind == "min-max":
        return a.min(axis=0), a.max(axis=0)
    if kind == "mean-95-interval":
        half = stdtrit(len(a) - 1, 0.975) * a.std(axis=0, ddof=1) / np.sqrt(len(a))
        return a.mean(axis=0) - half, a.mean(axis=0) + half
    if kind != "difference-95-interval":
        raise NotCheckedError(f"ends of a kind this script does not know: {kind}")
    b = _heard(theirs, in_db)
    u, v = a.var(axis=0, ddof=1) / len(a), b.var(axis=0, ddof=1) / len(b)
    with np.errstate(divide="ignore", invalid="ignore"):
        freedom = (u + v) ** 2 / (u**2 / (len(a) - 1) + v**2 / (len(b) - 1))
        half = np.where(u + v > 0, stdtrit(freedom, 0.975) * np.sqrt(u + v), 0.0)
    middle = a.mean(axis=0) - b.mean(axis=0)
    return middle - half, middle + half


class Computed:
    """A line of the table computed again: its places, its values, and the ends beside it."""

    def __init__(self, comparison: Comparison, said: dict[str, Any]) -> None:
        sets = [said["of"], *([said["minus"]] if said["minus"] else [])]
        if any(index is None for one in sets for index in one["recordings"]):
            raise NotCheckedError("of a recording that is on screen and is no part of the comparison")
        lines = [[comparison.line(index) for index in one["recordings"]] for one in sets]
        every = [line for one in lines for line in one]
        rows = iter(_shared(every))
        parts = [[next(rows) for _ in one] for one in lines]
        self.in_db = every[0].in_db
        # (The line of a set of one is that recording's own.)
        alone = len(parts[0]) == 1 and not said["minus"]
        ours = _as_one(parts[0], "recording" if alone else said["of"]["by"], self.in_db)
        sides = [ours]
        self.values = ours
        if said["minus"]:
            sides.append(_as_one(parts[1], said["minus"]["by"], self.in_db))
            self.values = ours - sides[1]
        self.xs = every[0].xs[: len(self.values)]
        ends = said.get("ends")
        self.ends = _ends(ends, parts[0], parts[-1], self.in_db) if ends else None
        #: The points where a side holds only what rounding left.
        self.quiet = np.zeros(len(self.values), dtype=bool)
        self.scale = max(float(np.nanmax(np.abs(side), initial=0.0)) for side in sides)
        for line in every:
            self.quiet |= line.quiet[: len(self.values)]
        self.difference = bool(said["minus"])


def _off(told: Any, found: Any, computed: Computed) -> tuple[int, float]:
    """How many of the table's numbers do not match, and by how much the farthest one that counts is off."""
    told, found = np.asarray(told, dtype=np.float64), np.asarray(found, dtype=np.float64)
    gap = np.abs(told - found)
    lacking = np.isnan(told) != np.isnan(found)
    counts = ~computed.quiet
    if computed.in_db and not computed.difference:
        # (Rounding gives another level, never a much louder one.)
        quietest = np.nanmax(found, initial=FLOOR_DB) - ROUNDING_DB
        counts |= told > np.maximum(np.nan_to_num(found, nan=FLOOR_DB) + LOUDER_DB, quietest)
    tolerance = TOLERANCE_DB if computed.in_db else TOLERANCE * computed.scale
    wrong = counts & (lacking | (gap > tolerance))
    seen = gap[counts & ~lacking & ~np.isnan(gap)]
    return int(wrong.sum()), float(seen.max(initial=0.0))


# --- The check ------------------------------------------------------------------------------------------------------


def _table(folder: Path, name: str) -> tuple[list[str], list[list[str]]]:
    with (folder / name).open(encoding="utf-8-sig", newline="") as source:
        header, *rows = csv.reader(source)
    return header, rows


def _column(rows: list[list[str]], at: int) -> Any:
    return np.array([float(row[at]) if at < len(row) and row[at] else math.nan for row in rows])


def check_line(comparison: Comparison, said: dict[str, Any], header: list[str], rows: list[list[str]]) -> bool:
    computed = Computed(comparison, said)
    first = said["column"] - 1
    places = _column(rows, first)
    count = int(np.isfinite(places).sum())
    if count != len(computed.xs) or not np.allclose(places[:count], computed.xs, rtol=1e-6, atol=1e-6):
        print(f"DIFFERS  {header[first + 1]}: other points ({count} in the table, {len(computed.xs)} computed)")
        return False
    if computed.quiet.all():
        raise NotCheckedError(f"{header[first + 1]} is too quiet to tell from rounding")
    told = [(first + 1, computed.values)]
    if computed.ends:
        told += [(first + 2, computed.ends[0]), (first + 3, computed.ends[1])]
    fine = True
    for at, found in told:
        wrong, farthest = _off(_column(rows, at)[:count], found, computed)
        unit = " dB" if computed.in_db else ""
        quiet = int(computed.quiet.sum())
        aside = f"; {quiet} of them too quiet to tell from rounding" if quiet else ""
        said_off = f"{wrong} of {count} values differ" if wrong else f"{count} values"
        print(
            f"{'DIFFERS ' if wrong else 'matches '} {header[at]}: {said_off}, at most {farthest:.2g}{unit} off{aside}"
        )
        fine = fine and not wrong
    return fine


def check_page(comparison: Comparison, said: dict[str, Any]) -> bool:
    """The differences the result page names: the largest, its value at its place, and that none in the range shown is
    larger; and the other ones, each its value at its place."""
    if said["within"] is None:
        raise NotCheckedError("the folder does not say the range the page showed")
    computed = Computed(comparison, {**said, "ends": None})
    fine = _check_largest(computed, said)
    for other in said.get("others") or []:
        at, same = _same_at(computed, other)
        unit = " dB" if computed.in_db else ""
        print(
            f"{'matches ' if same else 'DIFFERS '} another difference on the page: {other['value']:+.4g}{unit} at "
            f"{other['at']:g} (computed {computed.values[at]:+.4g}{unit} there)"
        )
        fine = fine and same
    return fine


def _same_at(computed: Computed, said: dict[str, Any]) -> tuple[int, bool]:
    """The point nearest the place said, and whether it is that place with the value said."""
    at = int(np.argmin(np.abs(computed.xs - said["at"])))
    tolerance = TOLERANCE_DB if computed.in_db else TOLERANCE * computed.scale
    same = abs(computed.values[at] - said["value"]) <= tolerance and math.isclose(
        computed.xs[at], said["at"], rel_tol=1e-6, abs_tol=1e-6
    )
    if not same and computed.quiet[at]:
        raise NotCheckedError(
            f"at {said['at']:g} a recording holds only what rounding left, which another machine has other"
        )
    return at, bool(same)


def _check_largest(computed: Computed, said: dict[str, Any]) -> bool:
    at, same = _same_at(computed, said)
    low, high = said["within"]
    shown = (computed.xs >= low) & (computed.xs <= high) & np.isfinite(computed.values)
    tolerance = TOLERANCE_DB if computed.in_db else TOLERANCE * computed.scale
    largest = float(np.abs(computed.values[shown & ~computed.quiet]).max(initial=0.0))
    fine = same and largest <= abs(said["value"]) + tolerance
    unit = " dB" if computed.in_db else ""
    print(
        f"{'matches ' if fine else 'DIFFERS '} the largest difference on the page: {said['value']:+.4g}{unit} at "
        f"{said['at']:g} (computed {computed.values[at]:+.4g}{unit} there, {largest:.4g}{unit} at most)"
    )
    return fine


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Recompute this comparison's numbers from its recordings.")
    parser.add_argument("recordings", type=Path, help="the folder that holds the recordings compared")
    root = parser.parse_args(argv).recordings
    for stream in (sys.stdout, sys.stderr):
        # (A name the console has no letters for is no reason to stop.)
        getattr(stream, "reconfigure", lambda **_: None)(errors="replace")
    comparison = Comparison(HERE, root)
    said = comparison.said
    wanted = said["wandasVersion"]
    try:
        import wandas
    except ImportError:
        print(f'wandas is not installed: pip install "{said["recomputeRequires"]}"', file=sys.stderr)
        return 2
    if wanted and wandas.__version__ != wanted:
        print(f"note: the export was made with wandas {wanted}, this is {wandas.__version__}")
    warnings.simplefilter("ignore")

    lines, page = said["figureLines"], said["pageDifference"]
    if not lines and not page:
        print("NOT CHECKED: the export holds no number of this figure, only its picture", file=sys.stderr)
        return 2
    named = [one for item in [*lines, *([page] if page else [])] for one in (item["of"], item["minus"]) if one]
    used = dict.fromkeys(index for one in named for index in one["recordings"] if index is not None)
    if comparison.paired:
        used |= dict.fromkeys(at for at, item in enumerate(comparison.recordings) if item["role"] == "base")
    wrong_files = []
    for index in used:
        try:
            find(root, comparison.recordings[index])
        except NotCheckedError as error:
            wrong_files.append(str(error))
    if wrong_files:
        print("STOPPED: nothing was computed.", *dict.fromkeys(wrong_files), sep="\n  ", file=sys.stderr)
        return 2
    print(f"The recordings are the ones compared: {len(used)} of the same content.")

    matched = differed = unchecked = 0
    header, rows = _table(comparison.folder, said["files"]["figureTable"]) if lines else ([], [])
    checks = [(header[item["column"]], item) for item in lines]
    if page:
        checks.append(("the page's largest difference", None))
    for name, item in checks:
        try:
            fine = check_page(comparison, page) if item is None else check_line(comparison, item, header, rows)
        except Exception as error:  # noqa: BLE001 - one line that cannot be computed does not stop the rest.
            why = str(error) if isinstance(error, NotCheckedError) else f"{type(error).__name__}: {error}"
            print(f"NOT CHECKED  {name}: {why}")
            unchecked += 1
            continue
        matched, differed = matched + fine, differed + (not fine)
    print(f"\n{matched} match, {differed} differ, {unchecked} not checked (levels match within {TOLERANCE_DB} dB).")
    return 1 if differed else 2 if unchecked else 0


if __name__ == "__main__":
    sys.exit(main())
