"""The summary table as lines over time: each recording's whole-recording level at the time its name says.

Behind the ``summary-trend`` command. A line is one channel's recordings of one level identity (unit and reference:
"dBFS" as read, "dB SPL re 20 µPa" once calibrated) for one frequency weighting, a point a recording, across the time
written in its file name (``recording_time.time_in_name``). The lines are kept by key for the figure service
(``answer_store.STORE``), as a Tracks row's answers are; the reply carries the keys and the counts, no value.

Beside the lines, an image per channel and level identity: the recordings' 1/3-octave band levels, a column a
recording (``recording_columns`` says where a column is: as wide as the recordings' usual interval, and a stretch with
no recording is a column of no value, so nothing is painted over it).

Not on a line, and counted instead: a row that failed, a recording whose name says no time, and a silent recording
(every sample 0: its level is no number, only wandas' floor, so it is said apart from the levels).
"""

from __future__ import annotations

from collections.abc import Collection, Mapping
from dataclasses import replace
from pathlib import Path
from typing import TYPE_CHECKING, TypedDict

import numpy as np

from services.answer_store import STORE
from services.combine_ops import delta_rms, level_delta, median_of_present
from services.recording_time import time_in_name
from services.summary_index import DEFAULT_DEFINITION, Row, SummaryIndex, definition_key, levels
from services.summary_rows import listed_rows, resolved_calibration
from services.tracks_answers import ImageData, LineData, answer_key, level_extent

if TYPE_CHECKING:
    from typing_extensions import NotRequired

#: The bands the image is of: 1/N-octave, N of ``DEFAULT_DEFINITION["bands"]``.
IMAGE_BANDS = 3

#: Two recordings are neighbours (their columns meet, no blank between, the line joins them) up to this many times
#: the usual interval. A recorder's start, and so the time in the name, varies by seconds, so about half the
#: intervals of a regular series are a little over their median: with no room every other segment of a daily line
#: was broken (#1010). Half an interval more keeps a regular series whole and still breaks at one missed recording
#: (2×) and at a weekend in a weekday series (3×). Where the line and the image are drawn, never a value.
GAP_FACTOR = 1.5


#: The fewest recordings a usual is taken of (a median of two is their mean: neither is far from it in any sense).
SPREAD_MIN = 3

#: How many of the recordings farthest from usual the reply names.
FARTHEST = 20

#: How many recordings' names and times the reply shows, so that the reader can check how the names were read.
EXAMPLES = 3

#: How many failed recordings the reply names, each with why (all are counted).
FAILURES = 100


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


class TrendFar(TypedDict):
    """A recording far from the usual levels of its channel (#954)."""

    path: str
    #: The time read from the name, as "YYYY-MM-DD hh:mm:ss".
    time: str
    #: The root mean square over the bands of its difference from usual [dB].
    distance: float
    #: The band farthest from usual: its centre [Hz] and its difference [dB] (signed).
    band: float
    difference: float
    #: Where its column is marked across (s since 1970, inside the image's column of it: ``_mark_place``).
    at: float
    #: Its band levels kept as a line for a figure (a value a band, at its centre), the usual's beside them
    #: (``TrendSpread.usualKey``): a figure draws its difference from usual band by band. Absent where the store
    #: could not keep it.
    key: NotRequired[str]


class TrendSpread(TypedDict):
    """How far each recording of an image is from the usual (#954): usual is, band by band, the median of the band
    levels of the image's recordings (the folder as the table narrows it); a recording's difference is its band level
    − usual (dB); its distance the root mean square of that over the bands."""

    #: The kept image of the differences for a figure (a column a recording, as the levels' image). Absent where the
    #: store could not keep it.
    key: NotRequired[str]
    #: The usual's band levels kept as a line (a value a band, NaN where fewer than ``SPREAD_MIN`` recordings have
    #: the band): the base a recording's line (``TrendFar.key``) is drawn the difference from. Absent where the store
    #: could not keep it.
    usualKey: NotRequired[str]
    #: Recordings the usual is taken of: each band's usual is the median of those of them that have the band (a
    #: recording of a lower sample rate lacks the bands above its Nyquist frequency).
    usualOf: int
    #: The recordings farthest from usual, farthest first (at most ``FARTHEST``).
    farthest: list[TrendFar]


class TrendImage(TypedDict):
    #: The kept image's key for a figure. Absent where there is none to draw: fewer than two recordings at different
    #: times (no usual interval), fewer than two bands, or the store could not keep it.
    key: NotRequired[str]
    channel: int
    #: The bands are 1/``bands``-octave.
    bands: int
    unit: str
    ref: float
    label: str
    calibrated: bool
    #: Recordings in the image (a column each).
    count: int
    #: How far the recordings are from usual; absent where there is no image or fewer than ``SPREAD_MIN`` recordings.
    spread: NotRequired[TrendSpread]


class TrendExample(TypedDict):
    path: str
    #: The time read from the name, as "YYYY-MM-DD hh:mm:ss".
    time: str


class TrendFailure(TypedDict):
    path: str
    #: Why, as the update stored it.
    reason: str


class Trend(TypedDict):
    lines: list[TrendLine]
    images: list[TrendImage]
    #: Rows of the table (one per recording and channel), and how many RECORDINGS: failed (no channel has answers,
    #: as a plan counts them), have no time in the name, have a silent channel. A recording is counted once.
    rows: int
    failed: int
    #: The first of the failed recordings by name (at most ``FAILURES``), each with why.
    failures: list[TrendFailure]
    untimed: int
    silent: int
    #: Recordings whose stored calibration is for other content, or cannot be applied: drawn as read (uncalibrated).
    sourceChanged: int
    invalid: int
    #: Recordings of a channel whose recordings hold different 1/3-octave bands: its band image is left out (its
    #: lines are drawn).
    bandsDiffer: int
    examples: list[TrendExample]


def weightings_shown(unit: str, calibrated: bool) -> list[str]:
    """The frequency weightings a line is drawn for. A-weighting follows the ear's sensitivity to sound, so of a
    calibrated recording it is only of a sound pressure (Pa); without a calibration the quantity is not known, and it
    stays (#1411). The table keeps every weighting, so a calibration entered later needs no recording read again."""
    return [name for name in DEFAULT_DEFINITION["levels"] if name != "A" or not calibrated or unit == "Pa"]


def _text(seconds: float) -> str:
    return str(np.datetime64(int(seconds), "s")).replace("T", " ")


def usual_interval(times: np.ndarray) -> float | None:
    """The recordings' usual interval [s]: the median of the intervals between consecutive recordings (``times``
    ascending; two at one time are no interval). None with no interval. Where a recording's column is drawn from,
    never a value of the recordings."""
    steps = np.diff(np.asarray(times, dtype=np.float64))
    steps = steps[steps > 0]
    return float(np.median(steps)) if steps.size else None


def recording_columns(times: np.ndarray, width: float) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """Where each recording's column is across the time axis (``times`` ascending, epoch s; ``width`` the usual
    interval): ``width`` wide around its time; two recordings no further apart than ``GAP_FACTOR`` × ``width``
    meet halfway; between two further apart lies a column of no recording. Recordings at one time (names that say
    only the day) share that time's column in equal parts, in their order, so each has a column to be seen and
    read in. Returns every column's place (a blank one's: the middle of its stretch), the columns' edges (one more,
    ascending), and which columns are recordings (in the order of ``times``)."""
    moments, counts = np.unique(np.asarray(times, dtype=np.float64), return_counts=True)
    half = width / 2
    places: list[float] = []
    edges: list[float] = []
    recorded: list[bool] = []
    left = float(moments[0]) - half
    for at, (moment, count) in enumerate(zip(moments.tolist(), counts.tolist(), strict=True)):
        after = float(moments[at + 1]) if at + 1 < moments.size else None
        gap = after is not None and after - moment > width * GAP_FACTOR
        right = moment + half if after is None or gap else (moment + after) / 2
        edges.extend(np.linspace(left, right, count + 1)[:-1].tolist())
        places.extend([moment] * count)
        recorded.extend([True] * count)
        left = right
        if after is not None and gap:
            edges.append(right)
            places.append((moment + after) / 2)
            recorded.append(False)
            left = after - half
    edges.append(left)
    return np.asarray(places), np.asarray(edges), np.asarray(recorded, dtype=bool)


def line_with_gaps(times: np.ndarray, values: np.ndarray, width: float | None) -> tuple[np.ndarray, np.ndarray]:
    """A line's points with a point of no value (NaN) in the middle of every stretch with no recording: between two
    recordings further apart than ``GAP_FACTOR`` × the usual interval ``width``, the stretch where
    ``recording_columns`` lays a blank column. The figure draws a line broken at a point of no value, so the line
    is not drawn where the image below it is not painted. ``times`` ascending; with no usual interval (None)
    nothing is added. No value is changed."""
    xs, ys = np.asarray(times, dtype=np.float64), np.asarray(values, dtype=np.float64)
    if width is None or xs.size < 2:
        return xs, ys
    after = np.flatnonzero(np.diff(xs) > width * GAP_FACTOR)
    if not after.size:
        return xs, ys
    middles = (xs[after] + xs[after + 1]) / 2
    return np.insert(xs, after + 1, middles), np.insert(ys, after + 1, np.nan)


def _band_image(
    times: np.ndarray, columns: list[list[float]], centres: list[float], identity: tuple[str, float, str]
) -> ImageData | None:
    """The image of one channel's recordings (``times`` ascending, each with its bands' levels, lowest band first;
    a recording at a low sample rate has fewer bands and no value above them)."""
    width = usual_interval(times)
    if width is None or len(centres) < 2:
        return None
    places, edges, recorded = recording_columns(times, width)
    values = np.full((len(centres), places.size), np.nan)
    for column, levels_db in zip(np.flatnonzero(recorded).tolist(), columns, strict=True):
        values[: len(levels_db), column] = levels_db
    ys = np.asarray(centres, dtype=np.float64)
    # Up, the bands' own outer edges: half a band (1/6 octave for 1/3-octave bands) past the first and last centre.
    half_band = 10 ** (0.15 / IMAGE_BANDS)
    return ImageData(
        xs=places,
        ys=ys,
        values=values,
        identity=identity,
        y_scale="log",
        x_limits=(float(edges[0]), float(edges[-1])),
        y_limits=(float(ys[0] / half_band), float(ys[-1] * half_band)),
        extent=level_extent(values),
        x_kind="date",
        x_edges=edges,
    )


def _mark_place(image: ImageData, column: int) -> float:
    """Where a recording's column of ``image`` is marked across: at its time, or, where its column is only a part of
    that time's (recordings at one time share it) and its time is not inside it, in the middle of its own part."""
    assert image.x_edges is not None  # a trend's image says its columns' edges
    place, left, right = float(image.xs[column]), float(image.x_edges[column]), float(image.x_edges[column + 1])
    return place if left < place < right else (left + right) / 2


def _keep_bands(key: str, image: ImageData, levels_db: np.ndarray) -> bool:
    """Keeps one column of band levels of ``image`` (a recording's, or the usual's) as a line across the bands under
    ``key``: a value a band at its centre, on the image's frequency axis; whether the store holds it."""
    line = LineData(
        xs=image.ys,
        # A copy: a view of a column would keep the whole image in memory after the store let the image go.
        values=np.array(levels_db, dtype=np.float64),
        identity=image.identity,
        quantity="level",
        unit=None,
        x_kind="band",
        x_scale="log",
        x_limits=image.y_limits,
    )
    STORE.put(key, line)
    return STORE.has(key)


def _spread(image: ImageData, times: np.ndarray, paths: list[str], image_key: str) -> TrendSpread:
    """How far each recording of ``image`` (its recordings' columns, in the order of ``times`` and ``paths``) is
    from the usual; the differences kept as an image of their own."""
    width = usual_interval(times)
    assert width is not None  # the image exists, so the recordings have an interval
    recorded = np.flatnonzero(recording_columns(times, width)[2]).tolist()
    # The recordings' band levels, one row each (a band a recording lacks, above its Nyquist frequency, is NaN).
    rows = [image.values[:, column] for column in recorded]
    # The usual of a band: the median of the recordings that have it (at least SPREAD_MIN of them).
    usual = median_of_present(rows, SPREAD_MIN)
    differences = np.full_like(image.values, np.nan)
    farthest: list[tuple[TrendFar, int, np.ndarray]] = []
    for at, (column, row) in enumerate(zip(recorded, rows, strict=True)):
        delta = level_delta(row, usual)
        differences[:, column] = delta
        if not np.isfinite(delta).any():
            continue
        top = int(np.nanargmax(np.abs(delta)))
        far: TrendFar = {
            "path": paths[at],
            "time": _text(float(times[at])),
            "distance": delta_rms(delta),
            "band": float(image.ys[top]),
            "difference": float(delta[top]),
            "at": _mark_place(image, column),
        }
        farthest.append((far, column, row))
    farthest.sort(key=lambda item: -item[0]["distance"])
    named: list[TrendFar] = []
    usual_key = answer_key("summary-trend-usual", image_key)
    kept_usual = _keep_bands(usual_key, image, usual)
    for far, column, row in farthest[:FARTHEST]:
        # Its levels beside the usual's: the figure service draws the difference of the two (level − usual, the
        # numbers of its column of the differences' image), a bar a band.
        key = answer_key("summary-trend-recording", image_key, column)
        if kept_usual and _keep_bands(key, image, row):
            far["key"] = key
        named.append(far)
    kept = replace(image, values=differences, extent=None, quantity="delta")
    key = answer_key("summary-trend-spread", image_key)
    STORE.put(key, kept)
    spread: TrendSpread = {"usualOf": len(rows), "farthest": named}
    if STORE.has(key):
        spread["key"] = key
    if kept_usual:
        spread["usualKey"] = usual_key
    return spread


def trend(
    index_path: str | Path,
    calibrations: Mapping[str, object],
    files: Collection[str] | None = None,
    channels: Mapping[str, Collection[int]] | None = None,
) -> Trend:
    """Keep the table's lines over time and say what they hold; the arguments are as for ``level_rows``."""
    rows: list[Row] = []
    if Path(index_path).is_file():  # (no update yet otherwise: reading must not create the table)
        index = SummaryIndex(index_path)
        try:
            rows = index.rows()
        finally:
            index.close()
    return trend_of(rows, calibrations, files, channels)


def trend_of(
    rows: list[Row],
    calibrations: Mapping[str, object],
    files: Collection[str] | None = None,
    channels: Mapping[str, Collection[int]] | None = None,
) -> Trend:
    """``trend`` of rows at hand, in the order of their paths and channels."""
    answer: Trend = {
        "lines": [],
        "images": [],
        "rows": 0,
        "failed": 0,
        "failures": [],
        "untimed": 0,
        "silent": 0,
        "sourceChanged": 0,
        "invalid": 0,
        "bandsDiffer": 0,
        "examples": [],
    }
    stored = listed_rows(rows, files, channels)

    weightings = list(DEFAULT_DEFINITION["levels"])
    # Per channel, level identity and whether it is a calibration's: the recordings' times, and their levels per
    # weighting.
    groups: dict[
        tuple[int, str, float, str, bool], tuple[list[float], dict[str, list[float]], list[str], list[str]]
    ] = {}
    # Per the same, each recording's band levels (in the order of the group's times) and the bands' centres.
    banded: dict[tuple[int, str, float, str, bool], tuple[list[list[float]], list[float]]] = {}
    answer["rows"] = len(stored)
    counted: dict[str, set[str]] = {name: set() for name in ("failed", "untimed", "silent", "sourceChanged", "invalid")}
    failures: list[TrendFailure] = []
    unbanded: set[tuple[int, str, float, str, bool]] = set()
    # Per the same, its recordings: a recording of several channels left out is counted once.
    paths: dict[tuple[int, str, float, str, bool], set[str]] = {}
    answered = {row["path"] for row in stored if row["summary"] is not None and row["status"] == "ok"}
    for row in stored:
        summary = row["summary"]
        if summary is None or row["status"] != "ok":
            if row["path"] not in answered and row["path"] not in counted["failed"]:
                counted["failed"].add(row["path"])
                failures.append({"path": row["path"], "reason": row["reason"]})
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
        times, by_weighting, signature, names = groups.setdefault(
            identity, ([], {name: [] for name in weightings}, [], [])
        )
        times.append(at)
        names.append(row["path"])
        signature.append(f"{row['path']}|{summary['contentId']}|{made['leq']}")
        for name in weightings:
            by_weighting[name].append(made["leq"][name])
        columns, centres = banded.setdefault(identity, ([], []))
        paths.setdefault(identity, set()).add(row["path"])
        band = next((item for item in made["bands"] if item["n"] == IMAGE_BANDS), None)
        freqs = band["freqs"] if band is not None else []
        if freqs != centres[: len(freqs)] and centres != freqs[: len(centres)]:
            # Rare (a table built by another definition's rows): the lines are still drawn, only the image is left
            # out, and its recordings are counted.
            unbanded.add(identity)
        elif len(freqs) > len(centres):
            centres[:] = freqs
        columns.append(band["db"] if band is not None else [])

    answer["bandsDiffer"] = len(set().union(*(paths[identity] for identity in unbanded)))
    for (channel, unit, ref, label, calibrated), (times, by_weighting, signature, names) in sorted(groups.items()):
        order = np.argsort(np.asarray(times, dtype=np.float64), kind="stable")
        xs = np.asarray(times, dtype=np.float64)[order]
        # Across, half the usual interval past the first and last recording: the first and last column whole, and
        # the lines' lanes over the same stretch as the image's.
        width = usual_interval(xs)
        x_limits = (
            (float(xs[0]), float(xs[-1])) if width is None else (float(xs[0]) - width / 2, float(xs[-1]) + width / 2)
        )
        columns, centres = banded[(channel, unit, ref, label, calibrated)]
        ordered = [columns[at] for at in order.tolist()]
        image_key = answer_key(
            "summary-trend-bands",
            definition_key(DEFAULT_DEFINITION),
            channel,
            IMAGE_BANDS,
            unit,
            ref,
            label,
            signature,
            ordered,
        )
        identity = (channel, unit, ref, label, calibrated)
        image = None if identity in unbanded else _band_image(xs, ordered, centres, (unit, ref, label))
        if image is not None:
            STORE.put(image_key, image)
        shown: TrendImage = {
            "channel": channel,
            "bands": IMAGE_BANDS,
            "unit": unit,
            "ref": ref,
            "label": label,
            "calibrated": calibrated,
            "count": int(xs.size),
        }
        if image is not None and STORE.has(image_key):
            shown["key"] = image_key
        if image is not None and xs.size >= SPREAD_MIN:
            shown["spread"] = _spread(image, xs, [names[at] for at in order.tolist()], image_key)
        answer["images"].append(shown)
        for name in weightings_shown(unit, calibrated):
            key = answer_key(
                "summary-trend", definition_key(DEFAULT_DEFINITION), channel, name, unit, ref, label, signature
            )
            # (The kept line has a point of no value where no recording is: the count said is of recordings.)
            line_xs, line_values = line_with_gaps(xs, np.asarray(by_weighting[name], dtype=np.float64)[order], width)
            line = LineData(
                xs=line_xs,
                values=line_values,
                identity=(unit, ref, label),
                quantity="level",
                unit=None,
                x_kind="date",
                x_scale="linear",
                x_limits=x_limits,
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
    answer["failures"] = sorted(failures, key=lambda item: item["path"])[:FAILURES]
    answer["untimed"] = len(counted["untimed"])
    answer["silent"] = len(counted["silent"])
    answer["sourceChanged"] = len(counted["sourceChanged"])
    answer["invalid"] = len(counted["invalid"])
    return answer
