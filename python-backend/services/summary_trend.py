"""The summary table as lines over time: each recording's whole-recording level at the time its name says.

Behind the ``summary-trend`` command. A line is one channel's recordings of one level identity (unit and reference:
"dBFS" as read, "dB SPL re 20 µPa" once calibrated) for one frequency weighting, a point a recording, across the time
written in its file name (``recording_time.time_in_name``). The lines are kept by key for the figure service
(``answer_store.STORE``), as a Tracks row's answers are; the reply carries the keys and the counts, no value.

Not on a line, and counted instead: a row that failed, a recording whose name says no time, and a silent recording
(every sample 0: its level is no number, only wandas' floor, so it is said apart from the levels).
"""

from __future__ import annotations

from collections.abc import Collection, Mapping
from pathlib import Path
from typing import NotRequired, TypedDict

import numpy as np

from services.answer_store import STORE
from services.recording_time import time_in_name
from services.summary_index import DEFAULT_DEFINITION, SummaryIndex, definition_key, levels
from services.summary_rows import listed_rows, resolved_calibration
from services.tracks_answers import LineData, answer_key

#: How many recordings' names and times the reply shows, so that the reader can check how the names were read.
EXAMPLES = 3


class TrendLine(TypedDict):
    #: The kept line's key for a figure. Absent for a line of one recording (a line is drawn through two points or
    #: more; ``count`` says the one) and when the store could not keep it (larger than its budget).
    key: NotRequired[str]
    #: The channel of the recordings the line is of: two channels summarized of one folder are two lines.
    channel: int
    weighting: str
    #: The level identity of the line's recordings: the linear unit, the reference value and its label.
    unit: str
    ref: float
    label: str
    calibrated: bool
    #: Recordings on the line.
    count: int


class TrendExample(TypedDict):
    path: str
    #: The time read from the name, as "YYYY-MM-DD hh:mm:ss".
    time: str


class Trend(TypedDict):
    lines: list[TrendLine]
    #: Rows of the table (one per recording and channel), and how many RECORDINGS: failed (no channel has answers,
    #: as a plan counts them), have no time in the name, have a silent channel. A recording is counted once.
    rows: int
    failed: int
    untimed: int
    silent: int
    #: Recordings whose stored calibration is for other content, or cannot be applied: drawn as read (uncalibrated).
    sourceChanged: int
    invalid: int
    examples: list[TrendExample]


def _text(seconds: float) -> str:
    return str(np.datetime64(int(seconds), "s")).replace("T", " ")


def trend(
    index_path: str | Path,
    calibrations: Mapping[str, object],
    files: Collection[str] | None = None,
    channels: Mapping[str, Collection[int]] | None = None,
) -> Trend:
    """Keep the table's lines over time and say what they hold; the arguments are as for ``level_rows``."""
    answer: Trend = {
        "lines": [],
        "rows": 0,
        "failed": 0,
        "untimed": 0,
        "silent": 0,
        "sourceChanged": 0,
        "invalid": 0,
        "examples": [],
    }
    if not Path(index_path).is_file():
        return answer  # no update yet: reading must not create the table
    index = SummaryIndex(index_path)
    try:
        stored = listed_rows(index.rows(), files, channels)
    finally:
        index.close()

    weightings = list(DEFAULT_DEFINITION["levels"])
    # Per channel, level identity and whether it is a calibration's: the recordings' times, and their levels per
    # weighting.
    groups: dict[tuple[int, str, float, str, bool], tuple[list[float], dict[str, list[float]], list[str]]] = {}
    answer["rows"] = len(stored)
    counted: dict[str, set[str]] = {name: set() for name in ("failed", "untimed", "silent", "sourceChanged", "invalid")}
    answered = {row["path"] for row in stored if row["summary"] is not None and row["status"] == "ok"}
    for row in stored:
        summary = row["summary"]
        if summary is None or row["status"] != "ok":
            if row["path"] not in answered:
                counted["failed"].add(row["path"])
            continue
        calibration, state, _why = resolved_calibration(summary, row["channel"], calibrations.get(row["path"]))
        if state in ("sourceChanged", "invalid"):
            counted[state].add(row["path"])
        at = time_in_name(row["path"])
        if at is None:
            counted["untimed"].add(row["path"])
            continue
        if len(answer["examples"]) < EXAMPLES and all(example["path"] != row["path"] for example in answer["examples"]):
            answer["examples"].append({"path": row["path"], "time": _text(at)})
        if all(value == 0.0 for value in summary["rms"].values()):
            counted["silent"].add(row["path"])
            continue
        made = levels(summary, calibration)
        reference = calibration.reference_value if calibration is not None else summary["ref"]
        identity = (row["channel"], made["unit"], float(reference), made["levelLabel"], made["calibrated"])
        times, by_weighting, signature = groups.setdefault(identity, ([], {name: [] for name in weightings}, []))
        times.append(at)
        signature.append(f"{row['path']}|{summary['contentId']}|{made['leq']}")
        for name in weightings:
            by_weighting[name].append(made["leq"][name])

    for (channel, unit, ref, label, calibrated), (times, by_weighting, signature) in sorted(groups.items()):
        order = np.argsort(np.asarray(times, dtype=np.float64), kind="stable")
        xs = np.asarray(times, dtype=np.float64)[order]
        for name in weightings:
            key = answer_key(
                "summary-trend", definition_key(DEFAULT_DEFINITION), channel, name, unit, ref, label, signature
            )
            line = LineData(
                xs=xs,
                values=np.asarray(by_weighting[name], dtype=np.float64)[order],
                identity=(unit, ref, label),
                quantity="level",
                unit=None,
                x_kind="date",
                x_scale="linear",
                x_limits=(float(xs[0]), float(xs[-1])),
            )
            if xs.size >= 2:
                STORE.put(key, line)
            said: TrendLine = {
                "channel": channel,
                "weighting": name,
                "unit": unit,
                "ref": ref,
                "label": label,
                "calibrated": calibrated,
                "count": int(xs.size),
            }
            if STORE.has(key):
                said["key"] = key
            answer["lines"].append(said)
    answer["failed"] = len(counted["failed"])
    answer["untimed"] = len(counted["untimed"])
    answer["silent"] = len(counted["silent"])
    answer["sourceChanged"] = len(counted["sourceChanged"])
    answer["invalid"] = len(counted["invalid"])
    return answer
