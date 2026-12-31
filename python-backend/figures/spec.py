"""The figure spec (図の宣言): data only, as the Figure sends it. Read here into frozen records; nothing is computed.

A spec lists lanes (段) and, in each, lines in their declared order. The declared order is the draw order (仕様 1)
and the order a tie of the pick goes by (第 5 節 エ). A line is of one of three things:

- ``{"key": k}``: one recording's answer;
- ``{"median": [k, ...]}``: the point-by-point median of the recordings' answers (layer 1);
- ``{"delta": {"compare": k, "base": [k, ...]}}``: compare − the base's median (layer 1); with ``"of": "mean"`` − its
  mean (where the base's line is drawn as its mean);
- ``{"mean": [k, ...]}``: a condition (a set of recordings) as the point-by-point mean of its recordings (layer 1);
- ``{"meanDelta": {"compare": [k, ...], "base": [k, ...]}}``: the compared condition's mean − the base's, with the
  95 % interval of that difference where both have two recordings or more and share none (layer 1).

A ``mean`` or ``median`` line may say ``"spread": true``: its recordings' lowest and highest value at each point go
with it. A ``mean`` line may say ``"interval": true`` instead: the 95 % interval of the mean goes with it (none of one
recording). A ``key`` line may say ``"quiet": true``: it is drawn only while it is the line read, and read
where no drawn line is pointed at (pick.py; a condition's recordings behind the band of their spread: which recording is
where can still be asked). It may say ``"beside": id`` too, another ``key`` line of its lane: a read of either says the
other's value at the same place (one recording at two times).

``keys`` lists every key the spec names, each once, with the state answers/ decided for it and the version of the
answer it was decided of. ``level`` is the key's level identity when answers/ knows it before the answer is usable
(its track's input): a recording known to be of another reference is said so even while its answer is pending.
``channel`` is the channel the recording is compared as (1 is the first; none: its channels together) and
``channels`` how many channels its file has: a recording without the channel compared has no answer of it, and
the figure service says so (``no-channel``) from these two.

A ``lines`` lane may say ``"axis": "own"``: its lines are on a value axis of their own (段ごとの値の軸: a gain in
dB above a phase in degrees above a coherence; a lane a unit and reference). What its lines are matched against
(計算ア: one unit and reference, one axis) is then decided among its own keys, apart from the figure's other lanes,
and none of its keys is named by another lane. Every lane still shares the axis across.

A ``bins`` lane (a distribution, one lane per group) draws a column of the user's table: ``column`` is the
column's key (listed in ``keys`` as every answer's is: its values are handed once, by key and version, never
in the spec), ``rows`` the table rows of the lane's group (each counted once). Its ``lines`` are the rows
that hold a role (``{"key": row}``), each drawn as a line at its value; a figure of bins lanes has no other
kind of lane (they share the value axis).

``frequencyScale`` (``"log"`` or ``"linear"``) is how every frequency axis of the figure is drawn: the user's one
display setting, the same for every figure. Absent, each answer's own scale is kept.

A ``band``, ``image`` or ``lines`` lane may say ``"scaleWith": [k, ...]``: the answers of other figures' lanes its
automatic scale is shared with (the Tracks rows' linked scales: a row a figure; the cursor spectrum's level axis: the
whole-file STFT extent of each recording it shows, so the axis stays still as the cursor moves). They are no line and
no member of 計算ア; each is listed in ``keys``. The figure service takes of them only those of the lane's own unit
and reference (a lines lane: the image extents of its level's identity). With ``"scaleOwn": false`` an image lane's
scale is of those alone, not of its own levels too: the tiles and small pictures that come one by one are all drawn
over the one colour range their screen has settled on. Where none of them is of its unit and reference, it is its own.

A ``lines`` lane may say ``"harmonics": {"line": id, "at": x}``: the harmonic lines of a point the user picked
on one of its lines of a key (the cursor spectrum's; HarmonicsSpec), and ``"peaks": false``: its lines' peak marks are
not drawn (the user turned them off; the answers' peaks are the same).
An ``image`` lane may say ``"fade": {"compare": k, "base": [k, ...]}`` and then has two lines of a key: two
recordings' spectrograms laid over one another, the first (the base's) below, the second (the compared one's) over
it (FadeSpec). The keys ``fade`` names are the answers of the Δ the heights are faded by (the comparison's own Δ
lane's: lines over frequency); they are no line of this figure and are counted apart, by the same 計算ア. Each is
listed in ``keys``.
The Tracks rows name each recording's extent (tracks_answers.py: the smallest signal or image with the recording's
least and most), so a recording counts whether its samples and levels are kept or not.
"""

from __future__ import annotations

import json
import math
from collections.abc import Mapping
from dataclasses import dataclass
from typing import Literal, cast

from figures.answers import KEY_STATES, KeyState, LevelIdentity

LineOf = Literal["key", "median", "delta", "mean", "meanDelta"]
LaneKind = Literal["lines", "image", "band", "bins"]
LANE_KINDS: tuple[LaneKind, ...] = ("lines", "image", "band", "bins")
FrequencyScale = Literal["log", "linear"]


class SpecError(ValueError):
    """The spec is not one this service draws."""


@dataclass(frozen=True)
class KeyEntry:
    key: str
    state: KeyState
    version: str
    level: LevelIdentity | None = None
    #: Whether the recording is calibrated (None: not said). Calibrated and uncalibrated share an axis (仕様 2).
    calibrated: bool | None = None
    #: The channel it is compared as (1 is the first; None: its channels together), and its file's channel count.
    channel: int | None = None
    channels: int | None = None


@dataclass(frozen=True)
class LineSpec:
    id: str
    of: LineOf
    role: str | None
    #: The recording of a ``key`` line, the compared recording of a ``delta`` line.
    key: str | None = None
    #: The recordings of a ``median`` or ``mean`` line, the base's of a ``delta`` or ``meanDelta`` one, in declared
    #: order.
    base: tuple[str, ...] = ()
    #: The compared condition's recordings of a ``meanDelta`` line, in declared order.
    compared: tuple[str, ...] = ()
    #: A ``median`` or ``mean`` line's: its recordings' lowest and highest values go with it.
    spread: bool = False
    #: A ``mean`` line's: the 95 % interval of the mean goes with it.
    interval: bool = False
    #: A ``delta`` line's: it is taken from the base's mean, not its median.
    of_mean: bool = False
    #: A ``key`` line's: drawn only while it is the line read.
    quiet: bool = False
    #: A ``key`` line's: the line of its lane read with it (and it with that one), at the same place across.
    beside: str | None = None


@dataclass(frozen=True)
class TriggerSpec:
    """The trigger a band lane's signal is taken by (the lane shows the recording as the trigger takes it): the key
    of the trigger step's events of this recording, the level it fires at, how long before its firing an event
    begins and how long it is (s), and the events the user left out. The figure service makes the lane's guide
    lines of it (目安の線): the level, each firing time, each stretch cut."""

    events: str
    threshold: float
    pre: float
    duration: float
    out: tuple[int, ...] = ()


@dataclass(frozen=True)
class HarmonicsSpec:
    """The harmonic lines of a lines lane (高調波の目安線): the line the user picked a point of (one of the lane's
    lines of a key) and the place across they start from (the screen's: the peak mark clicked, or the place clicked
    itself). The figure service makes a guide line at each whole multiple of it."""

    line: str
    at: float


@dataclass(frozen=True)
class ListenSpec:
    """The frequency band a lane's recordings are listened to through (the ▶ band): its two edges, low then high.
    On a lines lane (the cursor spectrum) they are across: the figure service shades the band and draws a guide line
    at each edge. On an image lane (a spectrogram, frequency up) they are up: a guide line across at each edge.
    ``without``: everything but the band is heard, and so shaded."""

    low: float
    high: float
    without: bool = False


@dataclass(frozen=True)
class FadeSpec:
    """The Δ an image lane of two recordings' spectrograms is faded by (two pictures laid over one another, the
    base's below): the compared recording's answer and the base's recordings', as a Δ line names them (lines over
    frequency, compare − the base's median). The figure service fades the heights where that Δ is small; it makes
    no Δ of the images."""

    compare: str
    base: tuple[str, ...]


@dataclass(frozen=True)
class LaneSpec:
    id: str
    #: What the lane draws of its lines' answers: ``lines`` (a line each), ``image`` (one recording's image: a
    #: spectrogram), ``band`` (each recording's time signal as its lowest and highest samples), ``bins`` (a
    #: table column's values of the lane's rows, counted per bin).
    kind: LaneKind
    #: A bins lane's: the rows holding a role (a line of a row's key each); it may have none.
    lines: tuple[LineSpec, ...]
    #: A bins lane's column (its key) and the table rows of its group, in the table's order, each once.
    column: str | None = None
    rows: tuple[str, ...] = ()
    #: A band lane's: the trigger its signal is taken by (its guide lines).
    trigger: TriggerSpec | None = None
    #: A lines or an image lane on a value axis of its own (``"axis": "own"``): matched among its own keys.
    own_axis: bool = False
    #: A band, image or lines lane's: the keys of other figures' answers its automatic scale is shared with.
    scale_with: tuple[str, ...] = ()
    #: An image lane's: whether its own levels count for that shared scale (``"scaleOwn": false``: they do not).
    scale_own: bool = True
    #: A lines lane's: the harmonic lines the user asked for (its guide lines).
    harmonics: HarmonicsSpec | None = None
    #: A lines lane's: whether its lines' peak marks are drawn (``"peaks": false``: the user turned them off).
    peaks: bool = True
    #: A lines or an image lane's: the band its recordings are listened to through (ListenSpec).
    listen: ListenSpec | None = None
    #: An image lane's of two recordings laid over one another: the Δ its heights are faded by (FadeSpec).
    fade: FadeSpec | None = None
    #: A lines lane's over time: how much of the start its answers leave out (s; their calculation had not settled).
    #: The axis begins there all the same, and that stretch is shaded.
    settling: float | None = None


def keys_of(lanes: tuple[LaneSpec, ...]) -> tuple[str, ...]:
    """Every key of an answer ``lanes`` name (the lines' recordings, a bins lane's column), in the order they are
    first declared. A bins lane's lines name table rows, not answers."""
    seen: dict[str, None] = {}
    for lane in lanes:
        if lane.column is not None:
            seen.setdefault(lane.column, None)
            continue
        for line in lane.lines:
            for key in (*((line.key,) if line.key is not None and line.of != "delta" else ()), *line.base):
                seen.setdefault(key, None)
            if line.of == "delta" and line.key is not None:
                seen.setdefault(line.key, None)
            for key in line.compared:
                seen.setdefault(key, None)
    return tuple(seen)


@dataclass(frozen=True)
class FigureSpec:
    lanes: tuple[LaneSpec, ...]
    keys: Mapping[str, KeyEntry]
    #: How the figure draws a frequency axis (the user's one display setting, shared by every figure): "log" or
    #: "linear". None: as each answer says (answers.on_frequency_axis).
    frequency_scale: FrequencyScale | None = None

    def lane(self, lane_id: str) -> LaneSpec | None:
        return next((lane for lane in self.lanes if lane.id == lane_id), None)

    def line(self, line_id: str) -> tuple[LaneSpec, LineSpec] | None:
        for lane in self.lanes:
            for line in lane.lines:
                if line.id == line_id:
                    return lane, line
        return None

    def keys_in_order(self) -> tuple[str, ...]:
        """Every key of an answer the spec names, in the order they are first declared (keys_of)."""
        return keys_of(self.lanes)

    def groups(self) -> tuple[tuple[LaneSpec, ...], ...]:
        """The lanes matched together (計算ア): the lanes on the figure's axis as one group, then each lane on an
        axis of its own."""
        shared = tuple(lane for lane in self.lanes if not lane.own_axis)
        return (*((shared,) if shared else ()), *((lane,) for lane in self.lanes if lane.own_axis))

    def guide_keys(self) -> tuple[str, ...]:
        """The keys of the answers guide lines are made of (a trigger's events): no line, no member of 計算ア."""
        return tuple(dict.fromkeys(lane.trigger.events for lane in self.lanes if lane.trigger is not None))

    def fade_keys(self) -> tuple[str, ...]:
        """The keys of the answers the lanes' heights are faded by (a Δ's): no line of this figure."""
        return tuple(
            dict.fromkeys(
                key for lane in self.lanes if lane.fade is not None for key in (lane.fade.compare, *lane.fade.base)
            )
        )

    def scale_keys(self) -> tuple[str, ...]:
        """The keys of the answers the lanes' automatic scales are shared with: no line, no member of 計算ア."""
        return tuple(dict.fromkeys(key for lane in self.lanes for key in lane.scale_with))


def _number(value: object, where: str) -> float:
    if not isinstance(value, (int, float)) or isinstance(value, bool) or not math.isfinite(value):
        raise SpecError(f"{where}: expected a number")
    return float(value)


def _trigger(raw: object, where: str) -> TriggerSpec:
    if not isinstance(raw, dict):
        raise SpecError(f"{where}: expected {{events, threshold, pre, duration, out}}")
    given = cast(dict[str, object], raw)
    out = given.get("out", [])
    if not isinstance(out, list) or any(isinstance(item, bool) or not isinstance(item, int) for item in out):
        raise SpecError(f"{where}.out: expected the numbers of the events left out")
    return TriggerSpec(
        _text(given.get("events"), f"{where}.events"),
        _number(given.get("threshold"), f"{where}.threshold"),
        _number(given.get("pre"), f"{where}.pre"),
        _number(given.get("duration"), f"{where}.duration"),
        tuple(cast(list[int], out)),
    )


def _harmonics(raw: object, where: str) -> HarmonicsSpec:
    if not isinstance(raw, dict):
        raise SpecError(f"{where}: expected {{line, at}}")
    given = cast(dict[str, object], raw)
    at = _number(given.get("at"), f"{where}.at")
    if at <= 0:
        raise SpecError(f"{where}.at: expected a place above 0")
    return HarmonicsSpec(_text(given.get("line"), f"{where}.line"), at)


def _listen(raw: object, where: str) -> ListenSpec:
    if not isinstance(raw, dict):
        raise SpecError(f"{where}: expected {{low, high}}")
    given = cast(dict[str, object], raw)
    low, high = _number(given.get("low"), f"{where}.low"), _number(given.get("high"), f"{where}.high")
    if not 0 <= low < high:
        raise SpecError(f"{where}: expected 0 <= low < high")
    without = given.get("without", False)
    if not isinstance(without, bool):
        raise SpecError(f"{where}.without: true or false")
    return ListenSpec(low, high, without)


def _fade(raw: object, where: str) -> FadeSpec:
    if not isinstance(raw, dict):
        raise SpecError(f"{where}: expected {{compare, base}}")
    given = cast(dict[str, object], raw)
    return FadeSpec(_text(given.get("compare"), f"{where}.compare"), _keys(given.get("base"), f"{where}.base"))


def _text(value: object, where: str) -> str:
    if not isinstance(value, str) or not value:
        raise SpecError(f"{where}: expected a non-empty string")
    return value


def _keys(value: object, where: str) -> tuple[str, ...]:
    if not isinstance(value, list) or not value:
        raise SpecError(f"{where}: expected a non-empty list of keys")
    return tuple(_text(item, f"{where}[]") for item in value)


def _level(value: object, where: str) -> LevelIdentity | None:
    if value is None:
        return None
    if not isinstance(value, dict):
        raise SpecError(f"{where}: expected {{unit, ref, label}}")
    raw = cast(dict[str, object], value)
    ref = raw.get("ref")
    if not isinstance(ref, (int, float)) or isinstance(ref, bool) or not math.isfinite(ref):
        raise SpecError(f"{where}.ref: expected a number")
    return (str(raw.get("unit", "")), float(ref), str(raw.get("label", "")))


def _line(raw: object, where: str, band: bool = False) -> LineSpec:
    if not isinstance(raw, dict):
        raise SpecError(f"{where}: expected an object")
    line = cast(dict[str, object], raw)
    line_id = _text(line.get("id"), f"{where}.id")
    role = line.get("role")
    if role is not None and not isinstance(role, str):
        raise SpecError(f"{where}.role: expected a string")
    of = line.get("of")
    if not isinstance(of, dict) or len(of) != 1:
        raise SpecError(f"{where}.of: expected one of key, median, delta, mean, meanDelta")
    ((kind, what),) = cast(dict[str, object], of).items()
    spread, quiet = line.get("spread", False), line.get("quiet", False)
    if not isinstance(spread, bool) or (spread and (kind not in ("median", "mean") or band)):
        raise SpecError(f"{where}.spread: true or false, and only of a lines lane's median or mean")
    interval = line.get("interval", False)
    if not isinstance(interval, bool) or (interval and (kind != "mean" or band or spread)):
        raise SpecError(f"{where}.interval: true or false, and only of a lines lane's mean that has no spread")
    if not isinstance(quiet, bool) or (quiet and (kind != "key" or band)):
        raise SpecError(f"{where}.quiet: true or false, and only of a lines lane's line of one recording (a key)")
    beside = line.get("beside")
    if beside is not None and (kind != "key" or band):
        raise SpecError(f"{where}.beside: only of a lines lane's line of one recording (a key)")
    if role == "base" and kind not in ("median", "mean") and not band:
        # The base is declared as its set of recordings: whether its line is one recording or their median is 計算ア's
        # (members.py), never the screen's. (A band lane draws each base recording's own signal, an image lane one
        # recording's image: no median is taken of time signals or of images.)
        raise SpecError(f"{where}.of: the base is declared as its recordings' set (median), not {kind!r}")
    if kind == "key":
        return LineSpec(
            line_id,
            "key",
            role,
            key=_text(what, f"{where}.of.key"),
            quiet=quiet,
            beside=None if beside is None else _text(beside, f"{where}.beside"),
        )
    if kind in ("median", "mean"):
        keys = _keys(what, f"{where}.of.{kind}")
        return LineSpec(line_id, cast(LineOf, kind), role, base=keys, spread=spread, interval=interval)
    if kind == "meanDelta":
        if not isinstance(what, dict) or band:
            raise SpecError(f"{where}.of.meanDelta: expected {{compare, base}}, on a lines lane")
        sets = cast(dict[str, object], what)
        return LineSpec(
            line_id,
            "meanDelta",
            role,
            base=_keys(sets.get("base"), f"{where}.of.meanDelta.base"),
            compared=_keys(sets.get("compare"), f"{where}.of.meanDelta.compare"),
        )
    if kind == "delta":
        if not isinstance(what, dict):
            raise SpecError(f"{where}.of.delta: expected {{compare, base}}")
        delta = cast(dict[str, object], what)
        if delta.get("of", "median") not in ("median", "mean") or (band and "of" in delta):
            raise SpecError(f"{where}.of.delta.of: expected median or mean, on a lines lane")
        return LineSpec(
            line_id,
            "delta",
            role,
            key=_text(delta.get("compare"), f"{where}.of.delta.compare"),
            base=_keys(delta.get("base"), f"{where}.of.delta.base"),
            of_mean=delta.get("of") == "mean",
        )
    raise SpecError(f"{where}.of: unknown line kind {kind!r}")


def parse_spec(raw: object) -> FigureSpec:
    """The spec of ``raw`` (the request's JSON), checked for what this service needs; SpecError otherwise."""
    if not isinstance(raw, dict):
        raise SpecError("spec: expected an object")
    spec = cast(dict[str, object], raw)
    lanes_raw = spec.get("lanes")
    if not isinstance(lanes_raw, list) or not lanes_raw:
        raise SpecError("spec.lanes: expected a non-empty list")
    lanes: list[LaneSpec] = []
    line_ids: set[str] = set()
    for index, lane_raw in enumerate(lanes_raw):
        where = f"spec.lanes[{index}]"
        if not isinstance(lane_raw, dict):
            raise SpecError(f"{where}: expected an object")
        lane = cast(dict[str, object], lane_raw)
        kind = lane.get("kind")
        if kind not in LANE_KINDS:
            raise SpecError(f"{where}.kind: expected one of {', '.join(LANE_KINDS)}")
        lines_raw = lane.get("lines")
        if not isinstance(lines_raw, list) or not (lines_raw or kind == "bins"):
            raise SpecError(f"{where}.lines: expected a non-empty list")
        own = kind in ("band", "bins", "image")
        lines = tuple(_line(item, f"{where}.lines[{at}]", own) for at, item in enumerate(lines_raw))
        for line in lines:
            if line.id in line_ids:
                raise SpecError(f"{where}: line id {line.id!r} is declared twice")
            line_ids.add(line.id)
            if line.beside is not None and not any(
                other.id == line.beside and other.of == "key" and other is not line for other in lines
            ):
                raise SpecError(
                    f"{where}: line {line.id!r} is read beside {line.beside!r}, no other key line of its lane"
                )
        fade = None
        if lane.get("fade") is not None:
            if kind != "image":
                raise SpecError(f"{where}.fade: only an image lane's heights are faded")
            fade = _fade(lane.get("fade"), f"{where}.fade")
        if kind == "image" and fade is not None and (len(lines) != 2 or any(line.of != "key" for line in lines)):
            raise SpecError(
                f"{where}.lines: a faded image lane lays two recordings' images over one another (two keys)"
            )
        if kind == "image" and fade is None and (len(lines) != 1 or lines[0].of != "key"):
            raise SpecError(f"{where}.lines: an image lane draws one recording's image (one line of a key)")
        if kind == "band" and any(line.of == "delta" and len(line.base) != 1 for line in lines):
            # A Δ is of two recordings, sample by sample. (A median is taken only of a trigger's events' means,
            # which the service checks of the answers: no median is taken of recordings' sounds.)
            raise SpecError(
                f"{where}.lines: a band lane draws recordings' own signals (lines of a key each), or the Δ of two"
            )
        column, rows = None, ()
        if kind == "bins":
            if any(line.of != "key" for line in lines):
                raise SpecError(f"{where}.lines: a bins lane's lines are rows holding a role (a key each)")
            column = _text(lane.get("column"), f"{where}.column")
            rows_raw = lane.get("rows")
            if not isinstance(rows_raw, list):
                raise SpecError(f"{where}.rows: expected the list of the group's rows")
            rows = tuple(dict.fromkeys(_text(item, f"{where}.rows[]") for item in rows_raw))
        trigger = None
        if lane.get("trigger") is not None:
            if kind != "band":
                raise SpecError(f"{where}.trigger: only a band lane shows a recording as a trigger takes it")
            trigger = _trigger(lane.get("trigger"), f"{where}.trigger")
        axis = lane.get("axis")
        if axis is not None and (axis != "own" or kind not in ("lines", "image")):
            raise SpecError(f'{where}.axis: only a lines or an image lane is on an axis of its own ("own")')
        scale_raw = lane.get("scaleWith")
        if scale_raw is not None and (not isinstance(scale_raw, list) or kind not in ("band", "image", "lines")):
            raise SpecError(
                f"{where}.scaleWith: only a band, an image or a lines lane shares its scale (a list of keys)"
            )
        scale_with = tuple(
            dict.fromkeys(_text(item, f"{where}.scaleWith[]") for item in cast(list[object], scale_raw or []))
        )
        scale_own = lane.get("scaleOwn", True)
        if not isinstance(scale_own, bool) or (not scale_own and (kind != "image" or not scale_with)):
            raise SpecError(
                f"{where}.scaleOwn: true or false, and only an image lane with scaleWith leaves its own out"
            )
        harmonics = None
        if lane.get("harmonics") is not None:
            harmonics = _harmonics(lane.get("harmonics"), f"{where}.harmonics")
            if kind != "lines" or not any(line.id == harmonics.line and line.of == "key" for line in lines):
                raise SpecError(f"{where}.harmonics: only of a lines lane's own line of one recording (a key)")
        listen = None
        if lane.get("listen") is not None:
            if kind not in ("lines", "image"):
                raise SpecError(f"{where}.listen: only a lines or an image lane shows the band it is listened to")
            listen = _listen(lane.get("listen"), f"{where}.listen")
        settling = None
        if lane.get("settling") is not None:
            settling = _number(lane.get("settling"), f"{where}.settling")
            if kind != "lines" or settling <= 0:
                raise SpecError(f"{where}.settling: seconds over 0, and only a lines lane leaves out its start")
        peaks = lane.get("peaks", True)
        if not isinstance(peaks, bool) or (not peaks and kind != "lines"):
            raise SpecError(f"{where}.peaks: true or false, and only a lines lane's marks are turned off")
        lanes.append(
            LaneSpec(
                _text(lane.get("id"), f"{where}.id"),
                cast(LaneKind, kind),
                lines,
                column,
                rows,
                trigger,
                axis == "own",
                scale_with,
                scale_own,
                harmonics,
                peaks,
                listen,
                fade,
                settling,
            )
        )
    if any(lane.kind == "bins" for lane in lanes) and any(lane.kind != "bins" for lane in lanes):
        raise SpecError("spec.lanes: a figure of bins lanes has no other kind of lane (one value axis)")
    if len({lane.id for lane in lanes}) != len(lanes):
        raise SpecError("spec.lanes: a lane id is declared twice")
    keys_raw = spec.get("keys")
    if not isinstance(keys_raw, list):
        raise SpecError("spec.keys: expected a list of every key's state and version")
    keys: dict[str, KeyEntry] = {}
    for index, entry_raw in enumerate(keys_raw):
        where = f"spec.keys[{index}]"
        if not isinstance(entry_raw, dict):
            raise SpecError(f"{where}: expected {{key, state, version}}")
        key = _text(cast(dict[str, object], entry_raw).get("key"), f"{where}.key")
        if key in keys:
            raise SpecError(f"{where}: key {key!r} is listed twice")
        entry = cast(dict[str, object], entry_raw)
        state = entry.get("state")
        if state not in KEY_STATES:
            raise SpecError(f"{where}.state: expected one of {', '.join(KEY_STATES)}")
        calibrated = entry.get("calibrated")
        if calibrated is not None and not isinstance(calibrated, bool):
            raise SpecError(f"{where}.calibrated: expected a boolean")
        counts: dict[str, int | None] = {}
        for name in ("channel", "channels"):
            value = entry.get(name)
            if value is not None and (isinstance(value, bool) or not isinstance(value, int) or value < 1):
                raise SpecError(f"{where}.{name}: expected a whole number from 1")
            counts[name] = cast(int | None, value)
        keys[key] = KeyEntry(
            key,
            cast(KeyState, state),
            _text(entry.get("version"), f"{where}.version"),
            _level(entry.get("level"), f"{where}.level"),
            calibrated,
            counts["channel"],
            counts["channels"],
        )
    scale = spec.get("frequencyScale")
    if scale is not None and scale not in ("log", "linear"):
        raise SpecError("spec.frequencyScale: expected log or linear")
    figure = FigureSpec(tuple(lanes), keys, cast(FrequencyScale | None, scale))
    for lane in figure.lanes:
        others = tuple(other for other in figure.lanes if other is not lane)
        shared = set(keys_of((lane,))) & set(keys_of(others)) if lane.own_axis else set()
        if shared:
            raise SpecError(
                f"spec.lanes: lane {lane.id!r} is on an axis of its own, but {sorted(shared)} is named elsewhere"
            )
    named = (*figure.keys_in_order(), *figure.guide_keys(), *figure.scale_keys(), *figure.fade_keys())
    missing = [key for key in named if key not in keys]
    if missing:
        raise SpecError(f"spec.keys: no state and version for {missing}")
    return figure


def canonical(raw: object) -> str:
    """The spec as one string (keys sorted), for the data id: two equal specs give the same string."""
    return json.dumps(raw, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
