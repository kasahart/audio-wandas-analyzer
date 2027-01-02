"""The figure service's five requests: draw, read, export, release, count (第 5 節, 第 6 節).

The three steps of 第 5 節, in this order and once per request (draw, read, export and count use the same results,
never another path):

1. what is shown and counted (計算ア, members.py), from the answers looked up by key (answers.py);
2. layer 1 makes the median and the Δ of the sets step 1 decided (answers.LayerOne: services/combine_ops.py today);
3. the picture: the confirmed range (イ, ranges.py), the drawn points (ウ, through picture.py only), the headline
   (オ, headline.py); a read picks its point (エ, pick.py) from what draw held.

This file computes nothing itself (no numpy, rule A): it looks up, calls and holds.

Holdings (第 6 節「取り置きの寿命」): per Figure id, the newest generation's results only. A draw of an older
generation than one already begun is not held; a draw finished after its Figure was released, or after a newer
generation began, is not held (the check runs again when it finishes). Over the budget, the Figure read least
recently loses its holding, and its next read is answered ``no-picture``.

The budget is the process's one (budget.py): a draw reserves its estimate of it before anything is computed and
gives it back when it ends. Over the budget alone it is refused (``too-large``); not fitting beside the requests
running now, it is answered ``busy`` (the Figure asks once more). A time signal's samples are never held by a
Figure: its read looks its answer up by key again and reads the part around the pointer (第 5 節「読み値のための
取り置き」); when the answer is no longer kept, the read is answered ``no-picture`` and the Figure draws again.
"""

from __future__ import annotations

import hashlib
import json
import math
import sys
import threading
from collections import OrderedDict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field, replace
from typing import Any, cast

from figures.answers import (
    Answer,
    AnswerSource,
    AnyAnswer,
    ColumnAnswer,
    EventsAnswer,
    ImageAnswer,
    LayerOne,
    SignalAnswer,
    Values,
    begin_apart,
    on_frequency_axis,
    points_of,
    shared_points,
    whole_points,
)
from figures.budget import Budget, Verdict
from figures.headline import BAND_FLOOR_DB, Headline, delta_peak, peak_band, signal_peak, with_sides
from figures.levels import SILENT_DB
from figures.members import Excluded, Members, bin_counts, laid_over, members, rows_picked, rows_shown
from figures.pick import (
    Ask,
    CellAsk,
    CellNameAsk,
    CellPick,
    CellPointerAsk,
    CellStepAsk,
    NameAsk,
    Pick,
    PickLine,
    PickSignal,
    PointerAsk,
    StepAsk,
    bin_lines,
    bin_under,
    pick,
    pick_cell,
    pick_sample,
)
from figures.picture import (
    AnyPlan,
    BandLine,
    BandPlan,
    BinsMark,
    BinsPlan,
    Fade,
    Guide,
    ImagePlan,
    LanePlan,
    LinePlan,
    assemble,
    axis_json,
    headline_json,
    members_json,
)
from figures.ranges import (
    DB_QUANTITIES,
    ConfirmedRange,
    Ends,
    ImageExtent,
    ImageRange,
    band_range,
    bins_count_axis,
    bins_range,
    confirmed_ends,
    confirmed_range,
    image_axes,
    image_colour,
    image_extent,
    interval_ends,
    mean_interval_ends,
    shared_amplitude,
    value_axis,
    whole_band,
)
from figures.spec import FigureSpec, LaneSpec, LineSpec, SpecError, canonical, parse_spec
from figures.thinning import BAND_WORK_BYTES, DOTS_BELOW, bin_edges, bin_of, bin_width, stacked_levels

#: The Figures' share of the process's one budget (bytes): what transport/figure_answers.py adds to the answers'
#: store's to make the one budget, and the whole budget of a service made without one (the tests').
FIGURE_BUDGET_BYTES = 256 * 1024 * 1024
#: Released Figure ids remembered, so a draw that finishes after its Figure was released is not held.
RELEASED_MEMORY = 4096
#: Band lanes whose whole range is remembered.
WHOLE_BANDS_MEMORY = 16


def log_no_picture(reason: str, **ids: object) -> None:
    """One line on stderr each time a read or an export is answered ``no-picture``, saying why: stderr is the backend's
    log in both hosts (the native backend's output channel, the browser Worker's console), as perf.py writes there."""
    told = " ".join(f"{name}={value}" for name, value in ids.items())
    print(f"[figure] no-picture: {reason} {told}".rstrip(), file=sys.stderr, flush=True)


#: After a lane's id: the image drawn under it where two are laid over one another (never a lane's own id).
_UNDER = "\x00under"


class FigureRequestError(ValueError):
    """A request the service cannot take as it is (transport answers it as an input error)."""


@dataclass(frozen=True)
class _Band:
    """A band lane as held: its signals by name (line id, recording key, the answer's version), never their samples,
    and its confirmed range."""

    lines: tuple[tuple[str, str | None, str], ...]
    range: ConfirmedRange
    #: Per Δ line (no key): its own samples, compare − base, as the picture was drawn of them (a combined answer is
    #: the Figure's to hold, as a median's and a Δ's of a lane of lines are; counted in the holding's bytes).
    made: Mapping[str, SignalAnswer] = field(default_factory=dict)


@dataclass
class _Holding:
    generation: int
    picture_id: str
    data_id: str
    #: Per lane: its pick lines (declared order), its confirmed range and whether across is logarithmic.
    lanes: dict[str, tuple[tuple[PickLine, ...], ConfirmedRange, bool]]
    #: Per image lane: its plan (the recording's answer and the confirmed range a cell is read inside).
    images: dict[str, ImagePlan]
    #: Per line: the recording it is of (None for a median or a Δ) and its role.
    keys: dict[str, str | None]
    roles: dict[str, str | None]
    #: Per line: the version of its answer (of the versions of every recording it is made of): a point's name carries
    #: it, so a step from a point of another answer is refused (``no-point``), never taken on this one.
    versions: dict[str, str]
    nbytes: int
    #: Per band lane: its signals by name (their samples stay with the answers).
    bands: dict[str, _Band] = field(default_factory=dict)
    #: Every recording key the picture is of: their answers are in use (never let go to make room).
    answers: frozenset[str] = frozenset()
    #: Per bins lane: its plan (the rows, their placement and counts: a read's point is named of them).
    bins: dict[str, BinsPlan] = field(default_factory=dict)
    #: Per line that has one: what goes with it at each point, low then high (LinePlan.spread), before any thinning.
    spreads: dict[str, tuple[Values, Values]] = field(default_factory=dict)
    #: The lines whose ends are the 95 % interval of their mean.
    intervals: frozenset[str] = frozenset()
    #: Per line read with another (LineSpec.beside): that other, both ways.
    beside: dict[str, str] = field(default_factory=dict)


@dataclass
class _Prepared:
    """Steps 1 and 2 of one spec, and the confirmed ranges and headlines of step 3."""

    spec: FigureSpec
    found: Members
    lanes: list[AnyPlan]
    headlines: dict[str, Headline]
    data_id: str
    nbytes: int
    answers: dict[str, AnyAnswer] = field(default_factory=dict)
    #: Per line drawn: the version of its answer (_Holding.versions).
    versions: dict[str, str] = field(default_factory=dict)


def _numbers(values: Values) -> list[float | None]:
    """Every value of a line, one with none as None."""
    return [float(value) if math.isfinite(value) else None for value in values.tolist()]


def _hash(*parts: object) -> str:
    return hashlib.sha256(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()[:32]


def _ends(raw: object, where: str) -> Ends:
    if raw is None:
        return Ends(None, None)
    if not isinstance(raw, list) or len(raw) != 2:
        raise FigureRequestError(f"{where}: expected [low, high] (null for an end not specified)")
    low, high = (None if value is None else float(value) for value in raw)
    for value in (low, high):
        if value is not None and not math.isfinite(value):
            raise FigureRequestError(f"{where}: an end must be finite")
    if low is not None and high is not None and not high > low:
        raise FigureRequestError(f"{where}: the high end must be above the low end")
    return Ends(low, high)


def _view(raw: object, spec: FigureSpec) -> tuple[Ends, dict[str, Ends], dict[str, Ends]]:
    """The specified range: ``x`` (shared by the lanes) and, per lane, ``y`` and (an image's) ``colour``; an end not
    specified is null."""
    view = cast(dict[str, object], raw) if isinstance(raw, dict) else {}
    lanes_raw = view.get("lanes") or []
    if not isinstance(lanes_raw, list):
        raise FigureRequestError("view.lanes: expected a list of {lane, y}")
    ups: dict[str, Ends] = {lane.id: Ends(None, None) for lane in spec.lanes}
    colours: dict[str, Ends] = dict(ups)
    for index, item in enumerate(cast(list[object], lanes_raw)):
        entry = cast(dict[str, object], item) if isinstance(item, dict) else {}
        lane = entry.get("lane")
        if not isinstance(lane, str) or lane not in ups:
            raise FigureRequestError(f"view.lanes[{index}].lane: no such lane {lane!r}")
        ups[lane] = _ends(entry.get("y"), f"view.lanes[{index}].y")
        colours[lane] = _ends(entry.get("colour"), f"view.lanes[{index}].colour")
    return _ends(view.get("x"), "view.x"), ups, colours


def _selection(raw: object, closed: object = False) -> tuple[float, float, bool] | None:
    """The selected value range of a distribution (範囲の選択): both ends and whether it takes the values on its
    high end (``selectionClosed``), or none."""
    ends = _ends(raw, "selection")
    if ends.low is None and ends.high is None:
        return None
    if ends.low is None or ends.high is None:
        raise FigureRequestError("selection: expected both ends of the selected range, or none")
    return ends.low, ends.high, closed is True


#: How many harmonic lines a picked point has: the point's own (1×) and its multiples up to this.
HARMONICS = 10


def _line_guides(lane: LaneSpec, lines: Sequence[LinePlan], answers: Mapping[str, Answer]) -> tuple[Guide, ...]:
    """目安の線 of a lines lane: a mark on each peak layer 1 found of its lines of one recording (Answer.peaks: nothing
    is found here), and the harmonic lines the spec asks for, one at each whole multiple of the place they start
    from, the first HARMONICS of them (none while their line is not drawn). Every one of them, wherever it is: those
    outside the range the lane shows in the end are left out once that range is decided (_guides_shown). With the
    lane's peak marks turned off (LaneSpec.peaks) no peak mark is drawn; harmonic lines the spec asks for still are
    (the screen asks for none then)."""
    guides: list[Guide] = []
    for plan in lines if lane.peaks else ():
        answer = answers.get(plan.key) if plan.key is not None else None
        if answer is None or plan.xs is not answer.xs:
            continue
        found = [(float(answer.xs[at]), float(answer.values[at])) for at in answer.peaks]
        guides.extend(
            Guide("x", x, f"peak:{plan.id}:{number}", up=y, line=plan.id) for number, (x, y) in enumerate(found, 1)
        )
    asked = lane.harmonics
    if asked is not None and any(plan.id == asked.line for plan in lines):
        guides.extend(
            Guide("x", asked.at * multiple, f"harmonic:{multiple}", line=asked.line)
            for multiple in range(1, HARMONICS + 1)
        )
    if lane.listen is not None:
        guides.extend((Guide("x", lane.listen.low, "listen:low"), Guide("x", lane.listen.high, "listen:high")))
    return tuple(guides)


def _image_guides(lane: LaneSpec, answer: ImageAnswer, confirmed: ImageRange) -> tuple[Guide, ...]:
    """An image lane's guide lines across: the ▶ band's edges up its frequency axis (``listen:low`` / ``listen:high``),
    each only where it is inside the range shown up. An image whose axis up is not frequency in Hz (Bark, quefrency)
    has none: the band's Hz are no place on it."""
    if lane.listen is None or answer.y_kind != "frequency":
        return ()
    low, high = sorted(confirmed.y)
    edges = ((lane.listen.low, "listen:low"), (lane.listen.high, "listen:high"))
    return tuple(Guide("y", at, name) for at, name in edges if low <= at <= high)


def _guides_shown(plans: list[AnyPlan]) -> list[AnyPlan]:
    """Each lines lane with only the guide lines across that are inside the range it shows. Called once the lanes'
    ranges are final: a lane beside another shows the widest range of them all (_recording_lanes_together), which
    may reach further than its own answers do."""
    shown: list[AnyPlan] = []
    for plan in plans:
        if isinstance(plan, LanePlan) and plan.guides and plan.range is not None:
            low, high = min(plan.range.x), max(plan.range.x)
            kept = tuple(guide for guide in plan.guides if guide.axis != "x" or low <= guide.at <= high)
            plan = replace(plan, guides=kept)
        shown.append(plan)
    return shown


def whole_extent(other: ImageAnswer) -> ImageExtent | None:
    """An image's extent of its whole recording: the one it keeps (a Tracks row's, its whole-file STFT); else of every
    cell it has. What another figure's lane shares its automatic scale with (``scaleWith``)."""
    if other.extent is not None:
        return ImageExtent(*other.extent, spread=other.spread)
    return image_extent(
        other.xs,
        other.ys,
        other.values,
        other.x_limits,
        other.y_limits,
        quantity=other.quantity,
        log=other.y_log,
        positive=other.y_positive,
        x_edges=other.x_edges,
        sound_ref=other.sound_ref,
    )


def _recording_lanes_together(plans: list[AnyPlan], spec: FigureSpec, ups: Mapping[str, Ends]) -> list[AnyPlan]:
    """The lanes that show recordings' own answers, a lane a recording (the recordings as a trigger takes them; the
    comparison's lines or sounds shown a lane a recording), are looked at together (計算イ), as an image's lanes
    are: across they show the same part (from the earliest first point to the latest last one), and up the lanes of
    one unit and reference share one range (the widest of theirs), a lane whose range up is specified apart. A Δ
    lane is no recording's own: it keeps its range. A lane on a value axis of its own (the spec's ``axis``: of another
    quantity or reference than its neighbours) shows the same part across and keeps its own range up."""
    own = {lane.id for lane in spec.lanes if all(line.of not in ("delta", "meanDelta") for line in lane.lines)}
    apart = {lane.id for lane in spec.lanes if lane.own_axis}
    nothing = Ends(None, None)

    def widest(ends: Sequence[tuple[float, float]]) -> tuple[float, float]:
        return min(low for low, _ in ends), max(high for _, high in ends)

    lines = [
        (plan, plan.range, plan.whole)
        for plan in plans
        if isinstance(plan, LanePlan) and plan.id in own and plan.range is not None and plan.whole is not None
    ]
    together: dict[str, LanePlan] = {}
    if len(lines) >= 2:
        # (The lines of one figure are of one unit and reference: 計算ア draws no other.)
        across, whole_across = widest([at.x for _, at, _ in lines]), widest([whole.x for _, _, whole in lines])
        free = [at.y for plan, at, _ in lines if ups.get(plan.id, nothing) == nothing and plan.id not in apart]
        shared_whole = [whole.y for plan, _, whole in lines if plan.id not in apart]
        for plan, at, whole in lines:
            alone = plan.id in apart
            up = widest(free) if free and not alone and ups.get(plan.id, nothing) == nothing else at.y
            together[plan.id] = replace(
                plan,
                range=ConfirmedRange(across, up),
                whole=ConfirmedRange(whole_across, whole.y if alone else widest(shared_whole)),
            )
    plans = [together.get(plan.id, plan) if isinstance(plan, LanePlan) else plan for plan in plans]
    bands = [plan for plan in plans if isinstance(plan, BandPlan) and plan.id in own]
    if len(bands) < 2:
        return plans

    x, whole_x = widest([plan.range.x for plan in bands]), widest([plan.whole.x for plan in bands])
    shared: dict[str, BandPlan] = {}
    for plan in bands:
        first = plan.lines[0].answer
        same = [
            other
            for other in bands
            if (other.lines[0].answer.identity, other.lines[0].answer.unit) == (first.identity, first.unit)
        ]
        free = [other.range.y for other in same if ups.get(other.id, Ends(None, None)) == Ends(None, None)]
        y = widest(free) if free and ups.get(plan.id, Ends(None, None)) == Ends(None, None) else plan.range.y
        whole = ConfirmedRange(whole_x, widest([other.whole.y for other in same]))
        shared[plan.id] = replace(plan, range=ConfirmedRange(x, y), whole=whole)
    return [shared.get(plan.id, plan) if isinstance(plan, BandPlan) else plan for plan in plans]


def _dates_together(plans: list[AnyPlan], across: Ends) -> list[AnyPlan]:
    """The lanes over the recordings' times (a trend's level lines above its heatmaps) show the same part across,
    whatever their kind: the line lanes are ranged together and the image lanes are, and here the two kinds are
    (from the earliest first time to the latest last one), so a point is above the column of its own recording and
    the one row of date ticks is every lane's. An end across that is specified is already every lane's: only the
    ends left open are taken of the whole."""
    lines = [
        plan
        for plan in plans
        if isinstance(plan, LanePlan)
        and plan.range is not None
        and plan.whole is not None
        and plan.named is not None
        and plan.named.x_kind == "date"
    ]
    images = [plan for plan in plans if isinstance(plan, ImagePlan) and plan.answer.x_kind == "date"]
    if not lines or not images:
        return plans
    ends = [*(cast(ConfirmedRange, plan.whole).x for plan in lines), *(plan.whole.x for plan in images)]
    whole = (min(low for low, _ in ends), max(high for _, high in ends))

    # The part shown, by the rule each lane's own range is decided by (a specified end exactly, an end left open
    # the whole's, never inverted): one end alone may be specified, and it may be outside the whole.
    shown = confirmed_ends(across, whole)

    together: list[AnyPlan] = []
    for plan in plans:
        if isinstance(plan, LanePlan) and any(plan is line for line in lines):
            at, all_of = cast(ConfirmedRange, plan.range), cast(ConfirmedRange, plan.whole)
            plan = replace(plan, range=replace(at, x=shown), whole=replace(all_of, x=whole))
        elif isinstance(plan, ImagePlan) and any(plan is image for image in images):
            plan = replace(plan, range=replace(plan.range, x=shown), whole=replace(plan.whole, x=whole))
        together.append(plan)
    return together


def _delta_lanes_across(plans: list[AnyPlan], spec: FigureSpec) -> list[AnyPlan]:
    """A Δ lane shows the same part across as the lanes of the recordings it is of (計算イ). A Δ over time ends
    where the shorter recording does, and the lanes are drawn one under another over one width with the ticks
    under the last: left to its own range, the Δ and the lines above it would be at different times at the same
    place across. Past its last point the Δ lane is empty."""
    delta = {lane.id for lane in spec.lanes if any(line.of in ("delta", "meanDelta") for line in lane.lines)}
    drawn = [plan for plan in plans if isinstance(plan, (LanePlan, BandPlan)) and plan.range is not None]
    own = [plan for plan in drawn if plan.id not in delta and plan.whole is not None]
    if not own or len(own) == len(drawn):
        return plans

    def widest(ends: Sequence[tuple[float, float]]) -> tuple[float, float]:
        return min(low for low, _ in ends), max(high for _, high in ends)

    x = widest([cast(ConfirmedRange, plan.range).x for plan in own])
    whole_x = widest([cast(ConfirmedRange, plan.whole).x for plan in own])
    out: list[AnyPlan] = []
    for plan in plans:
        if isinstance(plan, (LanePlan, BandPlan)) and plan.id in delta and plan.range is not None:
            whole = ConfirmedRange(whole_x, plan.whole.y) if plan.whole is not None else None
            plan = replace(plan, range=ConfirmedRange(x, plan.range.y), whole=whole)
        out.append(plan)
    return out


#: Why a recording is left out (計算ア) where its answer is still on its way or asked again: two spectrograms are
#: not laid over one another yet, and no other arrangement is chosen for them meanwhile.
_WAITING = ("pending", "stale", "evicted", "version", "no-identity")


def _over_shared_columns(images: Sequence[ImageAnswer]) -> list[ImageAnswer]:
    """Images laid over one another, each over the columns all have, where a time offset moved one of them."""
    if not any(image.on_timeline for image in images):
        return list(images)
    images = whole_points(images)
    starts, count = shared_points([points_of(image) for image in images])
    out: list[ImageAnswer] = []
    for image, start in zip(images, starts, strict=True):
        xs = image.xs[start : start + count]
        limits = (float(xs[0]), float(xs[-1]))
        out.append(replace(image, xs=xs, values=image.values[:, start : start + count], x_limits=limits))
    return out


def _stack_status(excluded: Sequence[Excluded]) -> str:
    """What is said of two spectrograms not laid over one another because of the recordings ``excluded``:
    ``waiting`` while any of them is on its way, else the first one's reason."""
    reasons = [item.reason for item in excluded]
    if any(reason in _WAITING for reason in reasons):
        return "waiting"
    return reasons[0] if reasons else "no-delta"


#: The most of a range's length a picture is drawn past each end (``ahead``): three screens of points in all.
MAX_AHEAD = 1.0


def _pick_lines(plan: LanePlan) -> tuple[PickLine, ...]:
    """The lane's lines as a read looks at them (計算エ): a set's one line before its recordings' own, so a tie of the
    two (the median of an odd number of recordings is one of them) is the set's; else as declared."""
    members = {key for line in plan.lines for key in line.of}
    lines = sorted(plan.lines, key=lambda line: line.key in members)
    return tuple(PickLine(line.id, line.xs, line.values, line.silent_floor, line.quiet) for line in lines)


def _ahead(raw: object) -> float:
    """How much of the range's length the time lanes are drawn past each end, as the request says (``ahead``): none
    where it says nothing, never more than ``MAX_AHEAD``."""
    if raw is None:
        return 0.0
    if isinstance(raw, bool) or not isinstance(raw, (int, float)) or not math.isfinite(raw) or raw < 0:
        raise FigureRequestError("ahead: expected a number from 0")
    return min(float(raw), MAX_AHEAD)


def _lane_heights(raw: object, spec: FigureSpec, height: float) -> dict[str, float]:
    """Each lane's frame height (CSS px): as the request says (``laneHeights``), else the frame's height shared."""
    heights = {lane.id: height / len(spec.lanes) for lane in spec.lanes}
    for item in cast(list[object], raw) if isinstance(raw, list) else []:
        entry = cast(dict[str, object], item) if isinstance(item, dict) else {}
        lane, value = entry.get("lane"), entry.get("height")
        if isinstance(lane, str) and lane in heights and isinstance(value, (int, float)) and value > 0:
            heights[lane] = float(value)
    return heights


class FigureService:
    def __init__(self, source: AnswerSource, ops: LayerOne, budget: int | Budget = FIGURE_BUDGET_BYTES) -> None:
        self._source = source
        self._ops = ops
        self._budget = budget if isinstance(budget, Budget) else Budget(budget)
        self._lock = threading.Lock()
        self._holdings: OrderedDict[str, _Holding] = OrderedDict()
        #: The keys of the answers the holdings are of, made anew with each change of them (_holdings_changed).
        self._in_use: frozenset[str] = frozenset()
        self._latest: dict[str, int] = {}
        self._released: OrderedDict[str, None] = OrderedDict()
        #: Figures whose holding was let go over the budget, remembered so a read of them says so (log_no_picture).
        self._evicted: OrderedDict[str, None] = OrderedDict()
        #: The whole range of the band lanes drawn last, by the answers (key, version) they are of: two pairs of
        #: numbers each, no sample.
        self._whole_bands: OrderedDict[tuple[tuple[str, str], ...], ConfirmedRange] = OrderedDict()

    # --- Steps 1 and 2, and step 3's ranges and headline --------------------------------------------------------

    def _prepare(self, spec_raw: object, view_raw: object, selection_raw: object, closed: object = False) -> _Prepared:
        try:
            spec = parse_spec(spec_raw)
        except SpecError as error:
            raise FigureRequestError(str(error)) from error
        across, ups, colours = _view(view_raw, spec)
        keys = spec.keys_in_order()
        # Every answer as this figure draws it: a frequency axis on the user's one setting (spec.frequencyScale).
        scale = spec.frequency_scale
        looked = {key: on_frequency_axis(self._source.answer(key), scale) for key in keys}
        # The answers guide lines are made of (a trigger's events): no line and no member of 計算ア.
        guiding = {key: self._source.answer(key) for key in spec.guide_keys()}
        # The answers of other figures' lanes a lane's automatic scale is shared with: no line, no member either.
        scaling = {key: on_frequency_axis(self._source.answer(key), scale) for key in spec.scale_keys()}
        found = members(spec, looked)
        held = {key: answer for key, answer in looked.items() if answer is not None and key in found.shown.used}
        # The answers of the line lanes: lines over one axis (a spectrum).
        answers = {key: answer for key, answer in held.items() if isinstance(answer, Answer)}
        line_keys = {
            key
            for lane in spec.lanes
            if lane.kind == "lines"
            for line in lane.lines
            for key in (line.key, *line.compared, *line.base)
        }
        shared_keys = {
            key
            for lane in spec.lanes
            if lane.kind == "lines" and not lane.own_axis
            for line in lane.lines
            for key in (line.key, *line.compared, *line.base)
        }

        def target_of(lane: LaneSpec) -> Answer | None:
            """The answer a lines lane's axes are named and ranged by: the first combined one of the lanes on the
            figure's axis, or, for a lane on an axis of its own, of its own keys."""
            own = {key for line in lane.lines for key in (line.key, *line.compared, *line.base)}
            keys = own if lane.own_axis else shared_keys
            return next((answers[key] for key in found.combined.used if key in answers and key in keys), None)

        if any(key in line_keys and not isinstance(answer, Answer) for key, answer in held.items()):
            raise FigureRequestError("a lines lane draws answers that are lines (a spectrum), not images")
        medians: dict[tuple[frozenset[str], bool], tuple[Values, Values]] = {}

        def median_of(used: tuple[str, ...], beside: tuple[str, ...] = ()) -> tuple[Values, Values]:
            """The group's median: where its points are, and its values. ``beside``: what it is taken from in a Δ."""
            # Over the part every recording of the group has (over time they may be of other lengths; on any other
            # axis the ones combined are on the same points, 計算ア).
            compared = [answers[key] for key in (*used, *beside)]
            group = frozenset(used), begin_apart(compared)
            if group not in medians:
                xs, rows = self._common([(own.xs, own.values) for own in whole_points(compared)[: len(used)]])
                medians[group] = xs, self._ops.median(rows)
            return medians[group]

        def rows_of(used: tuple[str, ...]) -> tuple[Values, Sequence[Values]]:
            """Recordings' values, a row each, over the points all of them have."""
            return self._common([(own.xs, own.values) for own in whole_points([answers[key] for key in used])])

        plans: list[AnyPlan] = []
        headlines: dict[str, Headline] = {}
        nbytes = 0
        selection = _selection(selection_raw, closed)
        bins = self._bins_plans(spec, found, held, across, selection)
        fades, gone = self._fades(spec)
        if gone:
            # (An answer the Δ is made of was let go: said with the figure's own, so that it is asked for again.)
            found = replace(found, shown=replace(found.shown, excluded=(*found.shown.excluded, *gone)))
        images, stacks = self._image_plans(spec, found, held, across, ups, colours, scaling, fades)
        for lane in spec.lanes:
            if lane.kind == "bins":
                counted = bins.get(lane.id)
                plans.append(counted if counted is not None else LanePlan(lane.id, "level", None, "linear", None, ()))
                nbytes += 4 * int(getattr(counted.values, "nbytes", 0)) if counted is not None else 0
                continue
            if lane.kind == "image":
                image = images.get(lane.id)
                nothing_drawn = LanePlan(lane.id, "level", None, "linear", None, (), stack=stacks.get(lane.id))
                plans.append(image if image is not None else nothing_drawn)
                # The holding keeps the recording's cells (a read is of them), whatever the store does after.
                nbytes += image.answer.nbytes if image is not None else 0
                nbytes += image.under.answer.nbytes if image is not None and image.under is not None else 0
                continue
            if lane.kind == "band":
                band = self._band_plan(lane, found, held, across, ups[lane.id], guiding, spec, scaling)
                plans.append(band if band is not None else LanePlan(lane.id, "level", None, "linear", None, ()))
                if band is None:
                    continue
                for made in band.lines:
                    if made.key is not None:
                        continue
                    # A Δ of two signals: held by the Figure (a read is of it), and headed by its largest sample.
                    nbytes += made.answer.nbytes
                    of = made.answer
                    peak = signal_peak(made.id, of.start, of.rate, of.values, band.range.x)
                    if peak is not None:
                        headlines.setdefault(lane.id, with_sides(peak, *made.sides) if made.sides else peak)
                continue
            delta = any(line.of in ("delta", "meanDelta") for line in lane.lines)
            target = target_of(lane)
            # A level and a gain are in dB: under the silent floor is no value, and their Δ is a level Δ.
            in_db = target is not None and target.quantity in DB_QUANTITIES
            silent = SILENT_DB if in_db else None
            # Across, a frequency and a quefrency have no point at or under 0 (0 Hz, a cepstrum's first coefficient)
            # on a log axis. A spectrum on a linear axis is drawn and read from 0 Hz, so its 0 Hz bin counts in the
            # range up as well.
            positive = (
                target is not None
                and target.x_kind in ("frequency", "quefrency", "band")
                and not (target.x_kind == "frequency" and target.x_scale == "linear")
            )
            lines: list[LinePlan] = []
            reaches: dict[str, tuple[Values, Values]] = {}
            delta_sides: dict[str, tuple[Values, Values]] = {}
            for line in lane.lines:
                drawn = found.lines[line.id]
                if not drawn.drawn:
                    continue
                if line.of == "key":
                    answer = answers[drawn.used[0]]
                    lines.append(
                        LinePlan(line.id, line.role, line.key, answer.xs, answer.values, in_db, quiet=line.quiet)
                    )
                elif line.of in ("median", "mean") and len(line.base) == 1:
                    # The base of one recording (計算ア said so): its own answer, and the line is of its key.
                    answer = answers[drawn.used[0]]
                    lines.append(LinePlan(line.id, line.role, drawn.used[0], answer.xs, answer.values, in_db))
                elif line.of == "median":
                    xs, values = median_of(drawn.used)
                    apart = self._ops.extremes(rows_of(drawn.used)[1], silent) if line.spread else None
                    lines.append(LinePlan(line.id, line.role, None, xs, values, in_db, apart, of=drawn.used))
                elif line.of == "mean":
                    xs, rows = rows_of(drawn.used)
                    apart = self._ops.extremes(rows, silent) if line.spread else None
                    apart = self._ops.mean_interval(rows, silent) if line.interval else apart
                    if line.interval and not in_db:
                        reaches[line.id] = self._ops.extremes(rows, silent)
                    mean = self._ops.mean(rows, silent)
                    plan = LinePlan(line.id, line.role, None, xs, mean, in_db, apart, line.interval, of=drawn.used)
                    lines.append(plan)
                elif line.of == "meanDelta":
                    xs, rows = rows_of(drawn.used)
                    row = dict(zip(drawn.used, rows, strict=True))
                    ours, theirs = ([row[key] for key in part if key in row] for part in (line.compared, line.base))
                    means = self._ops.mean(ours, silent), self._ops.mean(theirs, silent)
                    values = self._ops.level_delta(*means) if in_db else self._ops.difference(*means)
                    # The interval takes the two conditions' recordings to be independent: none where they share one.
                    alone = set(line.compared).isdisjoint(line.base)
                    interval = self._ops.mean_difference_interval(ours, theirs, silent) if alone else None
                    lines.append(LinePlan(line.id, line.role, None, xs, values, False, interval))
                else:
                    key, group = drawn.used[0], drawn.used[1:]
                    compare = whole_points([answers[name] for name in drawn.used])[0]
                    if line.of_mean:
                        # (The base's line is its mean: the Δ is the difference of the two lines drawn.)
                        parts = whole_points([answers[name] for name in drawn.used])
                        xs, (compared, *rows) = self._common([(own.xs, own.values) for own in parts])
                        base = self._ops.mean(rows, silent)
                    else:
                        xs, (compared, base) = self._common([(compare.xs, compare.values), median_of(group, (key,))])
                    values = self._ops.level_delta(compared, base) if in_db else self._ops.difference(compared, base)
                    delta_sides[line.id] = compared, base
                    lines.append(LinePlan(line.id, line.role, None, xs, values, False))
                nbytes += int(getattr(lines[-1].values, "nbytes", 0)) + int(getattr(lines[-1].xs, "nbytes", 0))
                nbytes += sum(int(getattr(part, "nbytes", 0)) for part in lines[-1].spread or ())
            confirmed = whole = None
            spans = ((lane.listen.low, lane.listen.high),) if lane.listen is not None else ()
            if target is not None:
                answered = [(plan.xs, plan.values) for plan in lines]
                for plan in lines:
                    if plan.spread is not None:
                        ends = interval_ends(*plan.spread) if delta and in_db else plan.spread
                        if plan.interval:
                            # (Of plain numbers, no further than the recordings themselves: two recordings' interval is
                            # nine times as wide as they are apart, and goes under 0 where no value can.)
                            ends = mean_interval_ends(*plan.spread, plan.values) if in_db else reaches[plan.id]
                        answered += [(plan.xs, end) for end in ends]
                limits = target.x_limits
                shown = [answers[plan.key] for plan in lines if plan.key is not None and plan.key in answers]
                if target.x_kind in ("frequency", "band", "date"):
                    # A spectrum keeps its answers' own limits (20 Hz to the Nyquist frequency; bands: the outer
                    # edges of the first and last band, where the answer says them), of every line drawn: a
                    # recording of a higher sample rate is drawn to its own Nyquist frequency beside a lower one.
                    # A trend's line too (half the usual interval past its first and last recording: the stretch
                    # the image of the same recordings is drawn over, so the two lanes' times are one above the
                    # other).
                    limits = (
                        min([limits[0], *(answer.x_limits[0] for answer in shown)]),
                        max([limits[1], *(answer.x_limits[1] for answer in shown)]),
                    )
                elif lines:
                    # Any other axis: from the first to the last point of any line drawn.
                    limits = (min(float(plan.xs[0]) for plan in lines), max(float(plan.xs[-1]) for plan in lines))
                    if lane.settling is not None and target.x_kind == "time":
                        spans = ((limits[0] - lane.settling, limits[0]),)
                        limits = (spans[0][0], limits[1])
                if lane.listen is not None and lane.listen.without:
                    # Everything but the band is heard: the axis on both sides of it.
                    sides = ((limits[0], lane.listen.low), (lane.listen.high, limits[1]))
                    spans = tuple((start, end) for start, end in sides if end > start)
                log = target.x_scale == "log"
                nothing = Ends(None, None)
                # The whole recordings' level extents the lane's scale is shared with (``scaleWith``: the cursor
                # spectrum names each recording's whole-file STFT extent): those of its own level and identity.
                # A spectrum on a log frequency axis counts no 0 Hz bin and nothing under 20 Hz (``positive``): of
                # an extent that knows its part from 20 Hz up, that part, as the lines' own points are counted (a DC
                # offset is no point of a log axis).
                extents = [
                    (ImageExtent(*other.log_extent) if other.log_extent is not None else None)
                    if positive and other.log_extent_known
                    else whole_extent(other)
                    for other in (scaling.get(key) for key in lane.scale_with)
                    if isinstance(other, ImageAnswer)
                    and (other.quantity, other.identity) == (target.quantity, target.identity)
                ]
                shared = [(extent.low, extent.high) for extent in extents if extent is not None]
                confirmed = confirmed_range(
                    answered,
                    target.quantity,
                    delta,
                    limits,
                    across,
                    ups[lane.id],
                    log=log,
                    positive=positive,
                    shared=shared,
                )
                whole = confirmed_range(
                    answered,
                    target.quantity,
                    delta,
                    limits,
                    nothing,
                    nothing,
                    log=log,
                    positive=positive,
                    shared=shared,
                )
                # (A Δ of two conditions' means names no point of its own accord: its numbers are read where asked.)
                named = {line.id for line in lane.lines if line.of == "delta"}
                for plan in (plan for plan in lines if plan.id in named):
                    # Over frequency the point is looked for in the same frequencies on both scales of the axis (every
                    # one above 0 Hz, or the range the person chose): a log axis is only drawn from 20 Hz (R18).
                    searched = (
                        confirmed_ends(across, (0.0, float(limits[1]))) if target.x_kind == "frequency" else confirmed.x
                    )
                    peak = delta_peak(plan.id, plan.xs, plan.values, searched, positive or target.x_kind == "frequency")
                    if peak is not None and target.x_kind in ("frequency", "band"):
                        # Over frequency the peak stands in a band (what its sound is listened to through).
                        band = peak_band(
                            plan.xs,
                            plan.values,
                            peak.index,
                            log_cells=target.x_kind == "band" and log,
                            floor=BAND_FLOOR_DB if in_db else None,
                        )
                        peak = replace(peak, band=band)
                    if peak is not None:
                        headlines.setdefault(lane.id, with_sides(peak, *delta_sides[plan.id]))
            plans.append(
                LanePlan(
                    lane.id,
                    "delta" if delta else "level" if in_db or target is None else "value",
                    target.identity if target is not None else None,
                    target.x_scale if target is not None else "log",
                    confirmed,
                    tuple(lines),
                    guides=_line_guides(lane, lines, answers) if confirmed is not None else (),
                    whole=whole,
                    named=target,
                    spans=spans if confirmed is not None else (),
                )
            )
        plans = _recording_lanes_together(plans, spec, ups)
        plans = _dates_together(plans, across)
        plans = _guides_shown(_delta_lanes_across(plans, spec))
        versions = {key: spec.keys[key].version for key in found.shown.used}
        ranges = {
            plan.id: None
            if plan.range is None
            else [plan.range.x, plan.range.y, *([plan.range.colour] if isinstance(plan, ImagePlan) else [])]
            for plan in plans
        }
        # (Whether two spectrograms are laid over one another, or why not, is of the data too: the Δ they are faded
        # by is of answers the spec names with their versions.)
        laid = {lane: stacks.get(lane, status) for lane, (status, _) in fades.items()}
        data_id = _hash(canonical(spec_raw), versions, ranges, selection, *([laid] if laid else []))
        drawn_lines = [
            line_id
            for plan in plans
            if not isinstance(plan, BinsPlan)
            for line_id in ([plan.line] if isinstance(plan, ImagePlan) else [line.id for line in plan.lines])
        ]
        line_versions = {
            line_id: _hash([(key, spec.keys[key].version) for key in found.lines[line_id].used])
            for line_id in drawn_lines
        }
        for plan in plans:
            if isinstance(plan, BinsPlan):
                # Every line of a bins lane is of its column: a point's name carries the column's version.
                version = _hash([(plan.column, spec.keys[plan.column].version)])
                line_versions.update({line: version for line in (plan.bars, plan.rows, *(m.id for m in plan.marks))})
        return _Prepared(spec, found, plans, headlines, data_id, nbytes, held, line_versions)

    def _common(self, lines: Sequence[tuple[Values, Values]]) -> tuple[Values, Sequence[Values]]:
        """Lines (where their points are, their values) over the points all have (answers.shared_points): those of the
        first line, and each one's values."""
        starts, count = shared_points([(float(xs[0]), float(xs[1] - xs[0]), len(values)) for xs, values in lines])
        rows = self._ops.common_length([values[start:] for (_, values), start in zip(lines, starts, strict=True)])
        return lines[0][0][starts[0] :][:count], rows

    @staticmethod
    def _image_plans(
        spec: FigureSpec,
        found: Members,
        held: Mapping[str, AnyAnswer],
        across: Ends,
        ups: Mapping[str, Ends],
        colours: Mapping[str, Ends],
        scaling: Mapping[str, AnyAnswer | None],
        fades: Mapping[str, tuple[str, Fade | None]] | None = None,
    ) -> tuple[dict[str, ImagePlan], dict[str, str]]:
        """The image lanes' plans: each lane's one recording, if 計算ア shows it, with its confirmed range (計算イ).
        The images of one figure are looked at together (基準、比較の熱図の間で範囲がずれない): with nothing
        specified they show the same part across (from the earliest first column to the latest last one) and up
        (of the same rows' axis), and share one colour range, taken of all their cells on screen (計算ア shows
        together only recordings on one axis against one reference: one against another is left out, with why).
        A lane on a value axis of its own (the spec's ``axis``: a trend's lane a channel) is matched apart, so it
        may be of another unit and reference: it shows the same part, and shares its colour range with the images
        of its own quantity, unit and reference only.
        A lane whose scale is shared with other figures' images (``scaleWith``) takes their whole extents into its
        colour range too: those of its own quantity, unit and reference that keep one.
        A lane of two spectrograms laid over one another (the spec's ``fade``) is two images of one lane, ranged
        as two lanes are: the second line's over the first's (``ImagePlan.under``). Where they are not laid over
        one another (a recording left out, another reference, rows or length, no Δ to fade them by) the lane
        draws nothing and says why (the second result, by lane)."""
        shown: dict[str, tuple[LaneSpec, ImageAnswer]] = {}
        line_of: dict[str, LineSpec] = {}
        stacks: dict[str, str] = {}

        def image_of(line: LineSpec) -> ImageAnswer:
            answer = held[found.lines[line.id].used[0]]
            if not isinstance(answer, ImageAnswer):
                raise FigureRequestError("an image lane draws an answer that is an image (a spectrogram)")
            return answer

        for lane in spec.lanes:
            if lane.kind != "image":
                continue
            if lane.fade is not None:
                below, over = lane.lines
                left = [
                    item
                    for line in lane.lines
                    if not found.lines[line.id].drawn
                    for item in found.lines[line.id].excluded
                ]
                status, fade = (fades or {}).get(lane.id, ("no-delta", None))
                if left:
                    stacks[lane.id] = _stack_status(left)
                elif (reason := laid_over(image_of(below), image_of(over))) is not None:
                    stacks[lane.id] = reason
                elif fade is None:
                    stacks[lane.id] = status
                else:
                    top, bottom = _over_shared_columns([image_of(over), image_of(below)])
                    shown[lane.id], line_of[lane.id] = (lane, top), over
                    shown[lane.id + _UNDER], line_of[lane.id + _UNDER] = (lane, bottom), below
                continue
            (line,) = lane.lines
            if not found.lines[line.id].drawn:
                continue
            shown[lane.id], line_of[lane.id] = (lane, image_of(line)), line
        if not shown:
            return {}, stacks
        answers = [answer for _, answer in shown.values()]
        x_limits = (min(a.x_limits[0] for a in answers), max(a.x_limits[1] for a in answers))

        def y_limits(kind: str) -> tuple[float, float]:
            same = [a.y_limits for a in answers if a.y_kind == kind]
            return min(low for low, _ in same), max(high for _, high in same)

        nothing = Ends(None, None)

        linked = {
            lane_id: [
                whole_extent(other)
                for other in (scaling.get(key) for key in lane.scale_with)
                if isinstance(other, ImageAnswer) and (other.quantity, other.identity) == (a.quantity, a.identity)
            ]
            for lane_id, (lane, a) in shown.items()
        }

        def ranged(specified: bool) -> dict[str, ImageRange]:
            axes = {
                lane_id: image_axes(
                    x_limits,
                    y_limits(a.y_kind),
                    across if specified else nothing,
                    ups[lane.id] if specified else nothing,
                    a.y_log,
                )
                for lane_id, (lane, a) in shown.items()
            }
            extents = {
                lane_id: ImageExtent(*a.extent, spread=a.spread)
                if a.extent is not None
                else image_extent(
                    a.xs,
                    a.ys,
                    a.values,
                    *axes[lane_id],
                    quantity=a.quantity,
                    log=a.y_log,
                    positive=a.y_positive,
                    x_edges=a.x_edges,
                    sound_ref=a.sound_ref,
                )
                for lane_id, (_, a) in shown.items()
            }
            return {
                lane_id: ImageRange(
                    *axes[lane_id],
                    image_colour(
                        a.quantity,
                        # (A lane on an axis of its own may be of another unit and reference than its neighbours:
                        # a colour range is shared only by the images of one, and of one quantity: a trend's
                        # differences from usual beside another channel's levels share none with them.)
                        [
                            *(
                                extents[other]
                                for other, (_, b) in shown.items()
                                if (b.quantity, b.identity) == (a.quantity, a.identity)
                                # (A lane whose scale is of the answers it names alone: its own levels are left out.)
                                and (lane.scale_own or not linked[lane_id])
                            ),
                            *linked[lane_id],
                        ],
                        colours[lane.id] if specified else nothing,
                    ),
                )
                for lane_id, (lane, a) in shown.items()
            }

        confirmed = ranged(True)
        # With nothing specified the confirmed range is the whole one: every cell is looked at once, not twice.
        plain = across == nothing and all(
            ups[lane.id] == nothing and colours[lane.id] == nothing for lane, _ in shown.values()
        )
        whole = confirmed if plain else ranged(False)
        plans = {
            lane_id: ImagePlan(
                lane.id,
                line_of[lane_id].id,
                line_of[lane_id].role,
                answer.key,
                answer,
                confirmed[lane_id],
                whole[lane_id],
                guides=_image_guides(lane, answer, confirmed[lane_id]),
            )
            for lane_id, (lane, answer) in shown.items()
        }
        return {
            lane_id: replace(plan, under=plans[lane_id + _UNDER], fade=(fades or {})[lane_id][1])
            if lane_id + _UNDER in plans
            else plan
            for lane_id, plan in plans.items()
            if not lane_id.endswith(_UNDER)
        }, stacks

    def _fades(self, spec: FigureSpec) -> tuple[dict[str, tuple[str, Fade | None]], tuple[Excluded, ...]]:
        """Per lane of two spectrograms laid over one another: the Δ its heights are faded by, or why there is none;
        and the answers such a Δ lacks because they were let go (the least recently used first, over the budget).
        The Δ is the comparison's own Δ lane's, made the same way of the same answers: 計算ア of the lines as that
        figure declares them (the base's recordings as a set, the compared one), then layer 1's median and level Δ
        (steps 1 and 2 of this file, for these keys alone). A Δ not in dB or not over frequency fades nothing."""
        out: dict[str, tuple[str, Fade | None]] = {}
        gone: list[Excluded] = []
        for lane in spec.lanes:
            if lane.fade is None:
                continue
            compare, base = lane.fade.compare, lane.fade.base
            lines = FigureSpec(
                (
                    LaneSpec(
                        "overlay",
                        "lines",
                        (
                            LineSpec("base", "median", "base", base=base),
                            LineSpec("compare1", "key", "compare1", compare),
                        ),
                    ),
                    LaneSpec("delta", "lines", (LineSpec("delta", "delta", "compare1", compare, base),)),
                ),
                {key: spec.keys[key] for key in dict.fromkeys((compare, *base))},
            )
            looked = {key: self._source.answer(key) for key in lines.keys}
            line = members(lines, looked).lines["delta"]
            # (One of a base group too: the Δ is drawn without it meanwhile.)
            gone.extend(item for item in line.excluded if item.reason == "evicted")
            if not line.drawn:
                out[lane.id] = (_stack_status(line.excluded), None)
                continue
            answers = [looked[key] for key in line.used]
            compared = answers[0]
            if (
                not isinstance(compared, Answer)
                or any(not isinstance(answer, Answer) for answer in answers)
                or compared.quantity not in DB_QUANTITIES
                or compared.x_kind not in ("frequency", "band")
            ):
                out[lane.id] = ("no-delta", None)
                continue
            median = self._ops.median(self._ops.common_length([cast(Answer, answer).values for answer in answers[1:]]))
            values, under = self._ops.common_length([compared.values, median])
            delta = self._ops.level_delta(values, under)
            log_cells = compared.x_kind == "band" and compared.x_scale == "log"
            out[lane.id] = ("drawn", Fade(compared.xs[: len(delta)], delta, log_cells))
        return out, tuple(gone)

    def _band_plan(
        self,
        lane: LaneSpec,
        found: Members,
        held: Mapping[str, AnyAnswer],
        across: Ends,
        up: Ends,
        guiding: Mapping[str, AnyAnswer | None],
        spec: FigureSpec,
        scaling: Mapping[str, AnyAnswer | None],
    ) -> BandPlan | None:
        """A band lane's plan: the signals of its lines 計算ア shows, with their confirmed range (計算イ). A Δ line's
        signal is compare − base, sample by sample (layer 1), from the compared recording's first sample."""
        lines: list[BandLine] = []
        for line in lane.lines:
            drawn = found.lines[line.id]
            if not drawn.drawn:
                continue
            used = [held[key] for key in drawn.used]
            if not all(isinstance(answer, SignalAnswer) for answer in used):
                raise FigureRequestError("a band lane draws answers that are time signals")
            answer = cast(SignalAnswer, used[0])
            if line.of == "key":
                lines.append(BandLine(line.id, line.role, answer.key, answer))
                continue
            if line.of == "median":
                # A base group of a trigger's events: the median, sample by sample, of each recording's events'
                # mean (layer 1; 第 1 節の表「トリガーのイベント」). No median is taken of recordings' sounds.
                signals = [cast(SignalAnswer, item) for item in used]
                if any(item.x_kind != "triggerTime" for item in signals):
                    raise FigureRequestError(
                        "a band lane draws recordings' own signals: a median only of a trigger's events' means"
                    )
                if len(signals) == 1:
                    lines.append(BandLine(line.id, line.role, answer.key, answer))
                    continue
                middle = self._ops.median(self._ops.common_length([item.values for item in signals]))
                of_all = _hash([(item.key, item.version) for item in used])
                median = replace(answer, key=line.id, version=of_all, values=middle, nbytes=int(middle.nbytes))
                lines.append(BandLine(line.id, line.role, None, median))
                continue
            base = cast(SignalAnswer, used[1])
            (first, under), _ = shared_points([points_of(answer), points_of(base)])
            values = self._ops.signal_difference(answer.values[first:], base.values[under:])
            version = _hash([(item.key, item.version) for item in used])
            start = answer.start + first / answer.rate
            difference = replace(
                answer, key=line.id, version=version, start=start, values=values, nbytes=int(values.nbytes)
            )
            lines.append(BandLine(line.id, line.role, None, difference, (answer.values[first:], base.values[under:])))
        if not lines:
            return None
        signals = [(line.answer.start, line.answer.rate, line.answer.values) for line in lines]
        nothing = Ends(None, None)
        # The whole range (every sample of every signal looked at) is remembered by the answers it is of: a zoom or a
        # pan of a long recording takes its range up from it, never from the part on screen (規則 R16).
        trigger = lane.trigger
        level = trigger.threshold if trigger is not None else None
        of = tuple((line.answer.key, line.answer.version) for line in lines)
        if level is not None:
            of = (*of, ("#level", repr(level)))
        # The lanes of other figures its scale is shared with (``scaleWith``): the signals of its own unit and
        # reference. Their range up, of every sample of them all, is remembered as a whole range is.
        first = lines[0].answer
        others = [
            other
            for other in (scaling.get(key) for key in lane.scale_with)
            if isinstance(other, SignalAnswer) and (other.unit, other.identity) == (first.unit, first.identity)
        ]
        shared = None
        if others:
            every = {(item.key, item.version): item for item in (*(line.answer for line in lines), *others)}
            shared_of = (("#shared", ""), *sorted(every))
            with self._lock:
                remembered = self._whole_bands.get(shared_of)
            if remembered is None:
                reach = shared_amplitude([(item.start, item.rate, item.values) for item in every.values()])
                remembered = ConfirmedRange((0.0, 0.0), reach)
                with self._lock:
                    self._whole_bands[shared_of] = remembered
            shared = remembered.y
            of = (*of, ("#shared", repr(shared)))
        with self._lock:
            whole = self._whole_bands.get(of)
        if whole is None:
            whole = whole_band(signals, level, shared)
            with self._lock:
                self._whole_bands[of] = whole
                while len(self._whole_bands) > WHOLE_BANDS_MEMORY:
                    self._whole_bands.popitem(last=False)
        confirmed = whole if (across, up) == (nothing, nothing) else band_range(signals, across, up, whole=whole)
        deltas = {line.id for line in lane.lines if line.of == "delta"}
        plan = BandPlan(lane.id, tuple(lines), confirmed, whole, any(line.id in deltas for line in lines))
        if trigger is None:
            return plan
        # 目安の線: the level the trigger fires at, each event's firing time and the stretch each event used was cut
        # over (from ``pre`` before its firing, ``duration`` long). The events are layer 1's (the step's own cut).
        events = guiding.get(trigger.events)
        fired = list(zip(events.ids, events.times, strict=True)) if isinstance(events, EventsAnswer) else []
        # No events' answer is held: said so with why (its key's state; a usable key's answer let go is ``evicted``),
        # never counted as a trigger that fired 0 times of 0.
        state = spec.keys[trigger.events].state
        missing = None if isinstance(events, EventsAnswer) else "evicted" if state == "usable" else state
        out = set(trigger.out)
        guides = (
            Guide("y", trigger.threshold, "threshold"),
            *(Guide("x", time, f"event:{number}", number in out) for number, time in fired),
        )
        spans = tuple(
            (time - trigger.pre, time - trigger.pre + trigger.duration) for number, time in fired if number not in out
        )
        return replace(plan, guides=guides, spans=spans, events=(len(spans), len(fired)), events_missing=missing)

    @staticmethod
    def _bins_plans(
        spec: FigureSpec,
        found: Members,
        held: Mapping[str, AnyAnswer],
        across: Ends,
        selection: tuple[float, float, bool] | None,
    ) -> dict[str, BinsPlan]:
        """The bins lanes' plans, in the order 第 1 節 gives a distribution: the rows shown (ア), the value axis
        they share (イ), the bins' edges and the dots' levels (配置), the rows per bin (ア), each lane's count
        axis (イ). A lane whose column 計算ア does not show has no plan."""
        shown = {}
        for lane in spec.lanes:
            if lane.kind != "bins" or lane.column not in found.shown.used:
                continue
            column = held[lane.column]
            if not isinstance(column, ColumnAnswer):
                raise FigureRequestError("a bins lane draws a column of the table")
            shown[lane.id] = (lane, rows_shown(lane.rows, column.rows, column.values))
        if not shown:
            return {}
        low, high = value_axis([rows.values for _, rows in shown.values()])
        edges = bin_edges(low, high)
        plans: dict[str, BinsPlan] = {}
        for lane, rows in shown.values():
            picked = rows_picked(rows.values, selection) if selection is not None else None
            counts = counts_picked = levels = None
            if len(rows.keys) < DOTS_BELOW:
                levels = stacked_levels(rows.values, low, high)
            else:
                counts, counts_picked = bin_counts(bin_of(edges, rows.values), len(edges) - 1, picked)
            count_ends = bins_count_axis(counts, levels)
            value_of = dict(zip(rows.keys, rows.values.tolist(), strict=True))
            # A row holding a role is drawn where the lane shows it: a row of another group, or without a
            # number, has no line here.
            marks = tuple(
                BinsMark(line.id, line.role, line.key, float(value_of[line.key]))
                for line in lane.lines
                if line.key is not None and line.key in value_of
            )
            plans[lane.id] = BinsPlan(
                lane.id,
                cast(str, lane.column),
                f"{lane.id}:bars",
                f"{lane.id}:rows",
                edges,
                bin_width(edges),
                rows.keys,
                rows.values,
                rows.blank,
                counts,
                counts_picked,
                picked,
                levels,
                marks,
                bins_range((low, high), count_ends, across),
                bins_range((low, high), count_ends, Ends(None, None)),
            )
        return plans

    def _estimate(self, spec_raw: object) -> int:
        """Bytes a draw will hold and stack, before anything is computed: every looked-up answer's arrays twice over
        (the median stacks its rows) and one more line per line declared; an image once; of a time signal, its
        drawn points only (its samples stay with the answer and are looked at where they lie, never copied)."""
        try:
            spec = parse_spec(spec_raw)
        except SpecError as error:
            raise FigureRequestError(str(error)) from error
        looked = {key: self._source.answer(key) for key in dict.fromkeys((*spec.keys_in_order(), *spec.fade_keys()))}
        sizes = [answer.nbytes for answer in looked.values() if isinstance(answer, Answer)]
        largest = max(sizes, default=0)
        # (A line with a spread, or a Δ of means with its interval, holds two more rows.)
        lines = sum(
            3 if line.spread or line.interval or line.of == "meanDelta" else 1
            for lane in spec.lanes
            if lane.kind == "lines"
            for line in lane.lines
        )
        # An image is held as its answer is (nothing is stacked or combined of it): once.
        images = sum(answer.nbytes for answer in looked.values() if isinstance(answer, ImageAnswer))
        band = BAND_WORK_BYTES * sum(isinstance(answer, SignalAnswer) for answer in looked.values())
        # A time signal's Δ is made whole (compare − base) and held: once, the size of the compared recording's.
        for lane in spec.lanes:
            for line in lane.lines if lane.kind == "band" else ():
                compared = looked.get(line.key) if line.of == "delta" and line.key is not None else None
                band += compared.nbytes if isinstance(compared, SignalAnswer) else 0
                if line.of == "median":
                    # A median of signals (a base group's event means) stacks every one whole as float64, np.median
                    # works on a copy of the stack, and the median is held: twice the stack and one more row.
                    rows = [
                        8 * len(item.values) for key in line.base if isinstance(item := looked.get(key), SignalAnswer)
                    ]
                    band += 2 * sum(rows) + max(rows, default=0)
        # A table column: its rows sorted, counted and placed (a few arrays of its length).
        columns = 4 * sum(answer.nbytes for answer in looked.values() if isinstance(answer, ColumnAnswer))
        return 2 * sum(sizes) + lines * largest + images + band + columns

    def _reserve(self, figure_id: str, spec_raw: object, nbytes: int) -> Verdict:
        """Reserve a draw's estimate of the one budget. Where it does not fit, room is made first of the answers no
        Figure uses (the budget's own), then of the other Figures' holdings, the least recently read first (第 5 節
        「使用中の印」)."""
        try:
            spec = parse_spec(spec_raw)
            named = frozenset((*spec.keys_in_order(), *spec.fade_keys()))
        except SpecError as error:
            raise FigureRequestError(str(error)) from error
        with self._lock:
            while True:
                # The Figure's own holding is not counted: this draw's takes its place.
                held = sum(item.nbytes for key, item in self._holdings.items() if key != figure_id)
                in_use = named | self._in_use
                verdict = self._budget.reserve(nbytes, held, in_use)
                other = next((key for key in self._holdings if key != figure_id), None)
                if verdict == "ok" or other is None or nbytes > self._budget.limit:
                    return verdict
                self._let_go(other)

    def _holdings_changed(self) -> None:
        """After every change of the holdings, under the lock."""
        self._in_use = frozenset[str]().union(*(item.answers for item in self._holdings.values()))

    def answers_in_use(self) -> frozenset[str]:
        """The keys of the answers the Figures are drawn from now: what the answers' store never lets go of. Without
        the lock: a draw that makes room holds it while a gigabyte is written to disk, and an answer computed
        meanwhile need not wait for that."""
        return self._in_use

    def _let_go(self, figure_id: str) -> None:
        """Drop a Figure's holding over the budget (the lock is held): its next read is answered ``no-picture``."""
        self._holdings.pop(figure_id)
        self._holdings_changed()
        self._evicted[figure_id] = None
        while len(self._evicted) > RELEASED_MEMORY:
            self._evicted.popitem(last=False)

    # --- Holdings -----------------------------------------------------------------------------------------------

    def _begin(self, figure_id: str, generation: int) -> bool:
        with self._lock:
            if figure_id in self._released or generation < self._latest.get(figure_id, generation):
                return False
            self._latest[figure_id] = generation
            return True

    def _keep(self, figure_id: str, holding: _Holding) -> bool:
        """Hold ``holding`` for its Figure, checked again now that it is made (第 6 節)."""
        with self._lock:
            if figure_id in self._released or self._latest.get(figure_id) != holding.generation:
                return False
            self._holdings.pop(figure_id, None)
            self._evicted.pop(figure_id, None)
            self._holdings[figure_id] = holding
            self._holdings_changed()
            total = sum(item.nbytes for item in self._holdings.values())
            room = self._budget.limit - self._budget.kept()
            for other in list(self._holdings):
                if total <= room or other == figure_id:
                    continue
                total -= self._holdings[other].nbytes
                self._let_go(other)
            return True

    def held(self) -> dict[str, tuple[int, str]]:
        """The Figures holding results: their generation and picture id (for tests and measurements)."""
        with self._lock:
            return {key: (item.generation, item.picture_id) for key, item in self._holdings.items()}

    # --- The five requests --------------------------------------------------------------------------------------

    def draw(self, request: Mapping[str, Any]) -> dict[str, Any]:
        figure_id, generation = str(request["figureId"]), int(request["generation"])
        number = int(request["requestNumber"])
        echo = {"figureId": figure_id, "generation": generation, "requestNumber": number}
        width, height = float(request["width"]), float(request["height"])
        if not (width > 0 and height > 0 and math.isfinite(width) and math.isfinite(height)):
            raise FigureRequestError("width and height: expected positive CSS pixels")
        if not self._begin(figure_id, generation):
            return {"status": "superseded", **echo}
        estimate = self._estimate(request["spec"])
        verdict = self._reserve(figure_id, request["spec"], estimate)
        if verdict != "ok":
            return {"status": verdict, **echo}
        try:
            return self._draw(request, echo, width, height)
        finally:
            self._budget.release(estimate)

    def _draw(self, request: Mapping[str, Any], echo: dict[str, Any], width: float, height: float) -> dict[str, Any]:
        figure_id, generation, number = str(echo["figureId"]), int(echo["generation"]), int(echo["requestNumber"])
        prepared = self._prepare(
            request["spec"], request.get("view"), request.get("selection"), request.get("selectionClosed")
        )
        ahead = _ahead(request.get("ahead"))
        picture_id = _hash(prepared.data_id, width, height, ahead) if ahead else _hash(prepared.data_id, width, height)
        picture = assemble(
            figure_id=figure_id,
            generation=generation,
            request_number=number,
            picture_id=picture_id,
            data_id=prepared.data_id,
            lanes=prepared.lanes,
            headlines=prepared.headlines,
            found=prepared.found,
            width=width,
            heights=_lane_heights(request.get("laneHeights"), prepared.spec, height),
            ahead=ahead,
        )
        holding = _Holding(
            generation,
            picture_id,
            prepared.data_id,
            {
                plan.id: (
                    _pick_lines(plan),
                    plan.range,
                    plan.x_scale == "log",
                )
                for plan in prepared.lanes
                if isinstance(plan, LanePlan) and plan.range is not None
            }
            | {
                plan.id: (
                    bin_lines(
                        plan.bars,
                        plan.rows,
                        plan.edges,
                        plan.counts,
                        plan.values,
                        plan.levels,
                        [(mark.id, mark.value) for mark in plan.marks],
                        plan.range.y[1],
                        plan.range.x,
                    ),
                    plan.range,
                    False,
                )
                for plan in prepared.lanes
                if isinstance(plan, BinsPlan)
            },
            {plan.id: plan for plan in prepared.lanes if isinstance(plan, ImagePlan)},
            {
                **{
                    line.id: line.key
                    for plan in prepared.lanes
                    if not isinstance(plan, (ImagePlan, BinsPlan))
                    for line in plan.lines
                },
                **{plan.line: plan.key for plan in prepared.lanes if isinstance(plan, ImagePlan)},
                **{mark.id: mark.key for plan in prepared.lanes if isinstance(plan, BinsPlan) for mark in plan.marks},
            },
            {
                **{
                    line.id: line.role
                    for plan in prepared.lanes
                    if not isinstance(plan, (ImagePlan, BinsPlan))
                    for line in plan.lines
                },
                **{plan.line: plan.role for plan in prepared.lanes if isinstance(plan, ImagePlan)},
                **{mark.id: mark.role for plan in prepared.lanes if isinstance(plan, BinsPlan) for mark in plan.marks},
            },
            prepared.versions,
            prepared.nbytes,
            {
                plan.id: _Band(
                    tuple((line.id, line.key, line.answer.version) for line in plan.lines),
                    plan.range,
                    {line.id: line.answer for line in plan.lines if line.key is None},
                )
                for plan in prepared.lanes
                if isinstance(plan, BandPlan)
            },
            frozenset((*prepared.found.shown.used, *prepared.spec.fade_keys())),
            {plan.id: plan for plan in prepared.lanes if isinstance(plan, BinsPlan)},
            {
                line.id: line.spread
                for plan in prepared.lanes
                if isinstance(plan, LanePlan)
                for line in plan.lines
                if line.spread is not None
            },
            frozenset(
                line.id for plan in prepared.lanes if isinstance(plan, LanePlan) for line in plan.lines if line.interval
            ),
            {
                one: other
                for lane in prepared.spec.lanes
                for line in lane.lines
                if line.beside is not None
                for one, other in ((line.id, line.beside), (line.beside, line.id))
            },
        )
        if not self._keep(figure_id, holding):
            return {"status": "superseded", **echo}
        return picture

    def read(self, request: Mapping[str, Any]) -> dict[str, Any]:
        figure_id, picture_id = str(request["figureId"]), str(request["pictureId"])
        echo = {"figureId": figure_id, "pictureId": picture_id, "requestNumber": int(request["requestNumber"])}
        with self._lock:
            holding = self._holdings.get(figure_id)
            if holding is None or holding.picture_id != picture_id:
                reason = (
                    "the Figure was released"
                    if figure_id in self._released
                    else "its holding was let go over the budget"
                    if figure_id in self._evicted
                    else "nothing is held for the Figure"
                    if holding is None
                    else "the picture held is another (a newer draw)"
                )
                log_no_picture(reason, figure=figure_id, picture=picture_id)
                return {"status": "no-picture", **echo}
            self._holdings.move_to_end(figure_id)
        image = holding.images.get(self._lane_of(request, holding))
        if image is not None:
            return {**echo, **self._read_image(request, image, holding)}
        ask, lane_id = self._ask(request, holding)
        counted = holding.bins.get(lane_id)
        if counted is not None:
            return {**echo, **self._read_bins(request, ask, counted, holding)}
        if not self._names_a_point_here(request, ask, lane_id, holding):
            return {"status": "no-point", **echo}
        band = holding.bands.get(lane_id)
        if band is not None:
            signals = self._signals(band)
            if signals is None:
                log_no_picture("a time signal's answer is no longer kept", figure=figure_id, picture=picture_id)
                return {"status": "no-picture", **echo}
            got = pick_sample(signals, ask, band.range.x, band.range.y)
        else:
            lines, confirmed, log = holding.lanes[lane_id]
            got = pick(lines, ask, confirmed.x, confirmed.y, log)
            other = holding.beside.get(got.point.line) if got.point is not None else None
            if got.point is not None and other is not None:
                # The other line's own point at the same place: none where it has no value there, never a near one.
                there = pick(lines, NameAsk(other, got.point.x), confirmed.x, confirmed.y, log).point
                if there is not None:
                    out = self._read_json(got, lane_id, holding)
                    out["point"]["beside"] = {"line": other, "value": there.value}
                    return {**echo, **out}
        return {**echo, **self._read_json(got, lane_id, holding)}

    @staticmethod
    def _read_bins(request: Mapping[str, Any], ask: Ask, plan: BinsPlan, holding: _Holding) -> dict[str, Any]:
        """A read of a bins lane (計算エ, the lines' own ``pick`` over its bars, rows and role lines). A row's
        point is named by its row's key (rows of one value are told apart by it): a step is from that row, a
        name is that row wherever it now is. A pointer's read of no point says the bin under the pointer
        (``bin``), which a click there picks."""
        lines, confirmed, log = holding.lanes[plan.id]
        if not isinstance(ask, PointerAsk):
            asked = cast(Mapping[str, Any], request.get("step") if isinstance(ask, StepAsk) else request.get("name"))
            if ask.line not in (line.id for line in lines):
                return {"status": "no-point", "lane": plan.id}
            if ask.line == plan.rows:
                if asked.get("key") not in plan.keys:
                    return {"status": "no-point", "lane": plan.id}
                index = plan.keys.index(asked["key"])
                if isinstance(ask, StepAsk):
                    ask = StepAsk(ask.line, index, ask.steps)
                elif not (min(confirmed.x) <= float(plan.values[index]) <= max(confirmed.x)):
                    # The row named is off the lane's range now (a zoom): not read, as a pointer would not read it.
                    return {"status": "outside", "lane": plan.id}
                else:
                    # The row named: its own point, wherever it now is among the rows.
                    return {
                        "status": "point",
                        "lane": plan.id,
                        "line": plan.rows,
                        "version": holding.versions[plan.rows],
                        "point": {
                            "index": index,
                            "x": float(plan.values[index]),
                            "value": float(next(line for line in lines if line.id == plan.rows).values[index]),
                            "key": plan.keys[index],
                        },
                    }
            elif asked.get("key") != holding.keys.get(ask.line):
                return {"status": "no-point", "lane": plan.id}
            if isinstance(ask, StepAsk) and (
                asked.get("version") != holding.versions.get(ask.line)
                or request.get("dataId") != holding.data_id
                or request.get("generation") != holding.generation
            ):
                return {"status": "no-point", "lane": plan.id}
        got = pick(lines, ask, confirmed.x, confirmed.y, log)
        out = FigureService._read_json(got, plan.id, holding)
        if got.point is not None and got.point.line == plan.rows:
            out["point"]["key"] = plan.keys[got.point.index]
        if got.point is None and isinstance(ask, PointerAsk):
            under = bin_under(plan.edges, ask.x)
            if under is not None:
                out["bin"] = {"index": under, "low": float(plan.edges[under]), "high": float(plan.edges[under + 1])}
        return out

    def _signals(self, band: _Band) -> Sequence[PickSignal] | None:
        """A held band lane's signals, looked up by key again (a Figure holds none of their samples); None when one
        is no longer kept, or is another answer than the picture was drawn of."""
        signals: list[PickSignal] = []
        for line, key, version in band.lines:
            if key is None:
                made = band.made[line]
                signals.append(PickSignal(line, made.start, made.rate, made.values))
                continue
            answer = self._source.answer(key)
            if not isinstance(answer, SignalAnswer) or answer.version != version:
                return None
            signals.append(PickSignal(line, answer.start, answer.rate, answer.values))
        return signals

    @staticmethod
    def _lines_of(holding: _Holding, lane_id: str) -> tuple[str, ...] | None:
        """The ids of the lines a held lane of lines or band holds (None: no such lane)."""
        band = holding.bands.get(lane_id)
        if band is not None:
            return tuple(line for line, _, _ in band.lines)
        held = holding.lanes.get(lane_id)
        return tuple(line.id for line in held[0]) if held is not None else None

    @staticmethod
    def _lane_of(request: Mapping[str, Any], holding: _Holding) -> str:
        """The lane a read names (a name without its lane: the image lane holding its line, if one does)."""
        asked = request.get("pointer") or request.get("step") or request.get("name") or {}
        lane = asked.get("lane")
        if lane is None:
            lane = next((plan.id for plan in holding.images.values() if plan.line == asked.get("line")), "")
        return str(lane)

    @staticmethod
    def _read_image(request: Mapping[str, Any], plan: ImagePlan, holding: _Holding) -> dict[str, Any]:
        """A read of an image lane (計算エ, pick_cell): by the pointer's place, a step from a cell, or a cell's name.
        A step and a name are of this picture's recording (and a step of this very answer), as a line's are."""
        pointer, step, name = request.get("pointer"), request.get("step"), request.get("name")
        if sum(value is not None for value in (pointer, step, name)) != 1:
            raise FigureRequestError("a read asks by exactly one of pointer, step or name")
        ask: CellAsk
        if pointer is not None:
            ask = CellPointerAsk(float(pointer["x"]), float(pointer["y"]))
        else:
            asked = cast(Mapping[str, Any], step if step is not None else name)
            if asked.get("line") != plan.line or asked.get("key") != plan.key:
                return {"status": "no-point", "lane": plan.id}
            if step is not None:
                if (
                    asked.get("version") != holding.versions.get(plan.line)
                    or request.get("dataId") != holding.data_id
                    or request.get("generation") != holding.generation
                ):
                    return {"status": "no-point", "lane": plan.id}
                columns, rows = int(step.get("steps", 0)), int(step.get("rows", 0))
                if columns == 0 and rows == 0:
                    raise FigureRequestError("step: expected a signed count of cells across (steps) or up (rows)")
                ask = CellStepAsk(int(step["index"]), int(step["row"]), columns, rows)
            else:
                column = asked.get("column")
                ask = CellNameAsk(float(asked["x"]), float(asked["y"]), int(column) if column is not None else None)
        answer = plan.answer
        got: CellPick = pick_cell(
            answer.xs,
            answer.ys,
            answer.values,
            ask,
            plan.range.x,
            plan.range.y,
            answer.y_log,
            answer.y_positive,
            answer.x_edges,
        )
        if got.cell is None:
            return {"status": got.status, "lane": plan.id}
        cell = got.cell
        return {
            "status": "point",
            "lane": plan.id,
            "line": plan.line,
            **({"role": plan.role} if plan.role is not None else {}),
            "version": holding.versions[plan.line],
            "point": {
                "index": cell.column,
                "row": cell.row,
                "x": cell.x,
                "y": cell.y,
                "value": cell.value,
                **({"xStep": cell.x_step} if cell.x_step is not None else {}),
                **({"yStep": cell.y_step} if cell.y_step is not None else {}),
                **({"xSpan": answer.column_span} if answer.column_span is not None else {}),
                "key": plan.key,
            },
        }

    @staticmethod
    def _ask(request: Mapping[str, Any], holding: _Holding) -> tuple[Ask, str]:
        pointer, step, name = request.get("pointer"), request.get("step"), request.get("name")
        if sum(value is not None for value in (pointer, step, name)) != 1:
            raise FigureRequestError("a read asks by exactly one of pointer, step or name")
        if pointer is not None:
            scale = pointer["scale"]
            ask: Ask = PointerAsk(float(pointer["x"]), float(pointer["y"]), float(scale[0]), float(scale[1]))
            return ask, str(pointer["lane"])
        if step is not None:
            steps = int(step["steps"])
            if steps == 0:
                raise FigureRequestError("step.steps: expected a signed count of points, never 0")
            return StepAsk(str(step["line"]), int(step["index"]), steps), str(step["lane"])
        asked = cast(Mapping[str, Any], name)
        line = str(asked["line"])
        lane = asked.get("lane")
        if lane is None:
            # A name without its lane: the lane holding the line (a headline's point, read by its line and place).
            lane = next(
                (
                    lane
                    for lane in (*holding.lanes, *holding.bands)
                    if line in (FigureService._lines_of(holding, lane) or ())
                ),
                "",
            )
        return NameAsk(line, float(asked["x"])), str(lane)

    @staticmethod
    def _names_a_point_here(request: Mapping[str, Any], ask: Ask, lane_id: str, holding: _Holding) -> bool:
        """Whether a read names a point of this picture: its lane holds the line, and a step's or a name's recording
        key is the line's here. A step is from a point of this very answer (its version, the data id and the
        generation it was read from); a name may be of the answer before (the point read again after a redraw)."""
        held = FigureService._lines_of(holding, lane_id)
        if held is None:
            return False
        if isinstance(ask, PointerAsk):
            return True
        if ask.line not in held:
            return False
        asked = cast(Mapping[str, Any], request.get("step") if isinstance(ask, StepAsk) else request.get("name"))
        if asked.get("key") != holding.keys.get(ask.line):
            return False
        if isinstance(ask, NameAsk):
            return True
        return (
            asked.get("version") == holding.versions.get(ask.line)
            and request.get("dataId") == holding.data_id
            and request.get("generation") == holding.generation
        )

    @staticmethod
    def _read_json(got: Pick, lane: str, holding: _Holding) -> dict[str, Any]:
        if got.point is None:
            return {"status": got.status, "lane": lane}

        def point(item: Any) -> dict[str, Any]:
            key = holding.keys.get(item.line)
            spread = holding.spreads.get(item.line)
            ends = [float(part[item.index]) for part in spread] if spread is not None else []
            return {
                "index": item.index,
                "x": item.x,
                "value": item.value,
                **({"xStep": item.x_step} if item.x_step is not None else {}),
                **({"key": key} if key is not None else {}),
                **(
                    {"low": ends[0], "high": ends[1], **({"interval": True} if item.line in holding.intervals else {})}
                    if ends and all(map(math.isfinite, ends))
                    else {}
                ),
            }

        role = holding.roles.get(got.point.line)
        return {
            "status": "point",
            "lane": lane,
            "line": got.point.line,
            **({"role": role} if role is not None else {}),
            "version": holding.versions[got.point.line],
            "point": point(got.point),
            # The pointer is on the point (within the radius), not only over its place across: what a click on a
            # line itself acts on (a trigger's event left out).
            **({"near": True} if got.by == "near" else {}),
        }

    def export(self, request: Mapping[str, Any]) -> dict[str, Any]:
        number = request.get("requestNumber")
        echo = {"requestNumber": int(number)} if number is not None else {}
        if self._estimate(request["spec"]) > self._budget.limit:
            return {"status": "too-large", **echo}
        prepared = self._prepare(
            request["spec"], request.get("view"), request.get("selection"), request.get("selectionClosed")
        )
        if prepared.data_id != str(request["dataId"]):
            log_no_picture("the data id changed (an answer's version)", asked=request["dataId"], now=prepared.data_id)
            return {"status": "no-picture", "dataId": prepared.data_id, **echo}
        columns: list[dict[str, Any]] = []
        # Line lanes only: an image's table (its every cell), a time signal's (its every sample) and a
        # distribution's (the rows of the user's own table) are not written by this request yet.
        line_lanes = [plan for plan in prepared.lanes if isinstance(plan, LanePlan)]
        for plan in line_lanes:
            for line in plan.lines:
                columns.append(
                    {
                        "lane": plan.id,
                        "line": line.id,
                        **({"role": line.role} if line.role is not None else {}),
                        **({"key": line.key} if line.key is not None else {}),
                        "quantity": plan.quantity,
                        "xs": [float(x) for x in line.xs.tolist()],
                        "values": _numbers(line.values),
                        **(
                            {"low": _numbers(line.spread[0]), "high": _numbers(line.spread[1])}
                            if line.spread is not None
                            else {}
                        ),
                        **({"interval": True} if line.interval and line.spread is not None else {}),
                    }
                )
        return {
            "status": "rows",
            "dataId": prepared.data_id,
            **echo,
            "axes": [
                {"lane": plan.id, **axis_json(plan, prepared.found.calibration_of(plan.id))} for plan in line_lanes
            ],
            "columns": columns,
            "headlines": [headline_json(lane, headline) for lane, headline in prepared.headlines.items()],
            "members": members_json(prepared.found),
        }

    def release(self, request: Mapping[str, Any]) -> dict[str, Any]:
        figure_id = str(request["figureId"])
        with self._lock:
            self._holdings.pop(figure_id, None)
            self._holdings_changed()
            self._latest.pop(figure_id, None)
            self._released[figure_id] = None
            while len(self._released) > RELEASED_MEMORY:
                self._released.popitem(last=False)
        return {}

    def count(self, request: Mapping[str, Any]) -> dict[str, Any]:
        try:
            spec = parse_spec(request["spec"])
        except SpecError as error:
            raise FigureRequestError(str(error)) from error
        looked = {key: self._source.answer(key) for key in spec.keys_in_order()}
        return {"members": members_json(members(spec, looked))}

    def nearest(self, request: Mapping[str, Any]) -> dict[str, Any]:
        """Of the recordings the spec's median line is taken of, the one whose levels lie nearest to it (layer 1), and
        by how much; no ``nearest`` where the line is not drawn (``members`` says why)."""
        try:
            spec = parse_spec(request["spec"])
        except SpecError as error:
            raise FigureRequestError(str(error)) from error
        looked = {key: self._source.answer(key) for key in spec.keys_in_order()}
        found = members(spec, looked)
        lines = [line for lane in spec.lanes if lane.kind == "lines" for line in lane.lines if line.of == "median"]
        if len(lines) != 1:
            raise FigureRequestError("the nearest recording is asked of one median line")
        used = found.lines[lines[0].id].used if found.lines[lines[0].id].drawn else ()
        answers = [answer for key in used if isinstance(answer := looked[key], Answer)]
        if len(answers) != len(used):
            raise FigureRequestError("the nearest recording is taken of lines of levels (a spectrum)")
        near = (
            self._ops.nearest_to_median(self._common([(own.xs, own.values) for own in answers])[1]) if answers else None
        )
        out: dict[str, Any] = {"members": members_json(found)}
        if near is not None:
            out["nearest"] = {"key": used[near[0]], "differenceDb": near[1]}
        return out
