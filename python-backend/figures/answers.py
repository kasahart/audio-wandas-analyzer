"""The figure service's one window on the answers: "鍵で答えを引く" (第 5 節「答えの保持」).

figures/ never imports services/ or transport/ (rule A). It names here what it needs
of the answers and of the layer 1 operations, and transport/ hands it the real ones (transport/figure_answers.py).

Arrays are typed loosely (``Values``) so this file imports no numpy (rule A: numpy only in the five rule files).
"""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from dataclasses import dataclass, replace
from typing import Any, Literal, Protocol, TypeVar, cast

#: A float64 array of answers or of their axis (a numpy array, held as the answer gives it).
Values = Any

#: What answers/ (layer 3) decided of a key before it sent the figure spec (第 5 節「答えの状態を判定するのは
#: answers/」). The figure service never decides freshness itself.
#: ``too-large``: the step's values were over what the answer store keeps (the scan said so): nothing can be drawn
#: of it, and the figure says why (the budget is a cap; a recording that does not fit is refused with its reason).
KeyState = Literal["usable", "pending", "stale", "failed", "evicted", "too-large"]
KEY_STATES: tuple[KeyState, ...] = ("usable", "pending", "stale", "failed", "evicted", "too-large")

#: A level identity: the channel's unit, its reference value and its level reference's label (level_identity.py).
#: Calibration status is not part of it: calibrated and uncalibrated recordings share an axis (仕様 2).
LevelIdentity = tuple[str, float, str]


@dataclass(frozen=True)
class Answer:
    """One recording's answer on a line: its values over its axis, and what they are.

    ``axis`` is a key of the source axis (kind, scale, quantity, unit, count and ends; over time, its first point
    and its step instead): two answers on one axis key are on the same points as far as both reach, so a median and
    a Δ are taken of them point by point (over time, over the part every one of them has)."""

    key: str
    #: The version of the answer the service holds (compared with the version the spec carries for the key).
    version: str
    xs: Values
    values: Values
    identity: LevelIdentity
    axis: str
    #: What the values measure: "level" or "gain" (dB values: the silent floor applies, a Δ is a level Δ), or
    #: "value", "coherence", "cepstrum", "correlation" (plain numbers), "phase" (degrees, −180 to 180).
    quantity: str
    x_scale: Literal["log", "linear"]
    #: The axis's ends across where nothing is specified (a spectrum: 20 Hz to its Nyquist frequency), as the old
    #: picture's ``xLimits``.
    x_limits: tuple[float, float]
    #: The memory the answer's arrays take (for the budget).
    nbytes: int
    #: How many channels its values combine (None: not said). Recordings of other counts are not combined.
    channels: int | None = None
    #: What is across: "frequency", "time", "quefrency", "lag", or "band" (a value per 1/N-octave band at its centre
    #: frequency: drawn as bars from edge to edge of its band, every one of them, never thinned).
    x_kind: str = "frequency"
    #: What layer 3 names the value axis with, passed on as the answer says it (the figure service reads none of
    #: them): the unit the values are written in (None: not said), the measure a series over time is of ("rms",
    #: "timeWeightedRms", "power", "unknown") and the power it is raised to, and the channel pair of a
    #: cross-channel answer.
    unit: str | None = None
    measure: str | None = None
    measure_exponent: float | None = None
    pair: Mapping[str, Any] | None = None
    #: The points layer 1 found as peaks (a spectrum's: their places in ``xs``), lowest first: marked on the line,
    #: and where the screen lets a click start a lane's harmonic lines (spec.py HarmonicsSpec). None is found here.
    peaks: tuple[int, ...] = ()
    #: Where the sound its points over time are of begins (None: over no time), and how many of its first and of its
    #: last points hear the silence outside it: what a median, a Δ and an overlay leave out where recordings begin
    #: apart (``whole_points``).
    begins: float | None = None
    partial: tuple[int, int] = (0, 0)
    #: How many independent looks at the sound each value is the mean power of (stage_view.independent_averages);
    #: None: not such a mean, or not known.
    averages: Values | None = None


#: The image quantities of signed values, pooled by the cell of largest magnitude and coloured about 0: a
#: cepstrogram's coefficients, and a level Δ in dB (a trend's difference from usual, #954).
SIGNED = ("cepstrum", "delta")


@dataclass(frozen=True)
class ImageAnswer:
    """One recording's answer as an image: its cells, rows over ``ys``, columns over ``xs`` (s into the file),
    channels combined by layer 1, every cell as it was computed (never pooled to draw). A spectrogram's levels in dB
    over frequency (Hz, a log axis); a roughness's values over Bark bands; a cepstrogram's signed coefficients over
    quefrency (s). What the rule files do differently for each is said here once (``y_log``, ``y_positive``,
    ``pooling``), from ``quantity`` and ``y_kind``."""

    key: str
    version: str
    xs: Values
    ys: Values
    #: rows × columns.
    values: Values
    identity: LevelIdentity
    axis: str
    quantity: str
    #: The axes' ends where nothing is specified: across, the first and last column's time; up, 20 Hz to the Nyquist
    #: frequency.
    x_limits: tuple[float, float]
    y_limits: tuple[float, float]
    nbytes: int
    channels: int | None = None
    #: What the rows are over: "frequency" (Hz), "bark" (a roughness's bands) or "quefrency" (s).
    y_kind: str = "frequency"
    #: The unit the values are written in, for a quantity not in dB (a roughness: "asper/Bark").
    unit: str | None = None
    #: How a frequency axis is drawn: "log" (the comparison bench's heatmaps) or "linear" (a Tracks row's
    #: spectrogram: the display setting of that screen). Said by the answer, as a line's ``x_scale`` is.
    y_scale: str = "log"
    #: The screen pixels one drawn cell takes at least, each way (thinning.drawn_image): 2 for the comparison
    #: bench's heatmaps; 1 for a Tracks row's spectrogram, whose lane is low (a tone is one row of pixels).
    cell_px: int = 2
    #: The lowest and highest value the colour range is decided from, where that is not the cells on screen: a Tracks
    #: row's spectrogram is coloured by its whole recording's levels, so a zoom or a pan keeps the colours. None: the
    #: cells on screen (the comparison bench's heatmaps).
    extent: tuple[float, float] | None = None
    #: Where those whole levels lie (frames/level_spread.py), with ``extent``: what the automatic colours of a sound's
    #: levels are chosen from. None where no sound was found, or the image is not a sound's levels over time.
    spread: tuple[float, float, float] | None = None
    #: What the columns are over: "time" (s into the file) or "date" (the time a recording was made, epoch s: a
    #: column a recording).
    x_kind: str = "time"
    #: A Tracks row's whole-file extent of its bins from 20 Hz up, where ``log_extent_known``
    #: (tracks_answers.keep_track_image_extent): what a spectrum on a log frequency axis shares, which has no 0 Hz.
    log_extent: tuple[float, float] | None = None
    log_extent_known: bool = False
    #: How long (s) a stretch each column holds the largest values of (tracks_answers.ImageData.column_span); None: a
    #: column is of one window.
    column_span: float | None = None
    #: The columns' own edges (one more than the columns), where they are not halfway between neighbouring columns
    #: (``thinning.cell_edges``): columns of unequal width, some of them holding no value (a stretch with no
    #: recording). The one statement of where such a column is drawn, read and counted on screen.
    x_edges: Values | None = None
    #: Whether it was asked for on the timeline the recordings share, one of them having a time offset: two are then
    #: laid over one another over the columns both have, whatever their lengths.
    on_timeline: bool = False
    #: Where the sound its points over time are of begins (None: over no time), and how many of its first and of its
    #: last points hear the silence outside it: what a median, a Δ and an overlay leave out where recordings begin
    #: apart (``whole_points``).
    begins: float | None = None
    partial: tuple[int, int] = (0, 0)

    @property
    def y_log(self) -> bool:
        """The rows' axis is logarithmic: a frequency axis drawn so (Bark bands and quefrencies are placed
        linearly)."""
        return self.y_kind == "frequency" and self.y_scale == "log"

    @property
    def sound_ref(self) -> float | None:
        """The reference of a sound's levels over time (a spectrogram's), whose automatic colours put the background
        near the quiet end (ranges.sound_colour); None for any other image: a gain, a recording's bands a column."""
        return self.identity[1] if self.quantity == "level" and self.x_kind == "time" else None

    @property
    def y_positive(self) -> bool:
        """Only the rows above 0 are placed: a logarithmic frequency axis has no 0 Hz, a cepstrogram no zeroth
        coefficient (as a spectrum's and a cepstrum's lines have no point at or under 0). A linear frequency axis
        places its 0 Hz row."""
        return self.y_log or self.y_kind == "quefrency"

    @property
    def pooling(self) -> str:
        """How cells are pooled to be drawn (thinning.drawn_image): a level by its loudest cell, a signed
        coefficient or a level Δ by the one of largest magnitude (its sign kept), any other value by its highest."""
        return "level" if self.quantity in ("level", "gain") else "signed" if self.quantity in SIGNED else "value"


@dataclass(frozen=True)
class SignalAnswer:
    """One recording's answer as the sound itself (a time signal): every sample, channels combined by layer 1, with
    no array of its samples' times. Sample ``n`` is at ``start + n * (1 / rate)`` seconds into the file, so a drawn
    sample, the sample read and a sample named again are at the same time. ``values`` may be as long as the
    recording (half an hour): the rule files look at the part on screen or around the pointer, a block at a time,
    and never copy it whole."""

    key: str
    version: str
    start: float
    rate: float
    values: Values
    identity: LevelIdentity
    axis: str
    #: What the samples measure ("value") and the unit they are in ("" where it has none, "Pa" once calibrated).
    quantity: str
    unit: str
    nbytes: int
    channels: int | None = None
    #: What its time is counted from: "time" (s into the file), or "triggerTime" (s from the trigger that cut it:
    #: one event of a trigger's). Passed on to name the axis; the figure service reads none of it.
    x_kind: str = "time"


@dataclass(frozen=True)
class ColumnAnswer:
    """One number column of the user's table (CSV), as answers/ handed it: a value per table row (a recording),
    in the table's order; a row left blank has no number (NaN). No answer is made of it: a distribution draws
    these values as they are and counts them (仕様 7)."""

    key: str
    version: str
    #: The table rows' keys, and each one's value.
    rows: tuple[str, ...]
    values: Values
    identity: LevelIdentity
    axis: str
    nbytes: int
    channels: int | None = None


@dataclass(frozen=True)
class EventsAnswer:
    """When a trigger step's events fired in one recording (layer 1's: the step's own cut): each event's number and
    its time (s into the file). No line is drawn of it: a band lane that declares the trigger (spec.py TriggerSpec)
    takes its guide lines from it (目安の線: the firing times, the stretches cut)."""

    key: str
    version: str
    ids: tuple[int, ...]
    times: tuple[float, ...]
    identity: LevelIdentity = ("", 1.0, "")
    axis: str = "events"
    nbytes: int = 0
    channels: int | None = None


#: Whatever is held under a key. 計算ア reads only what they share: version, identity, axis, channels.
AnyAnswer = Answer | ImageAnswer | SignalAnswer | ColumnAnswer | EventsAnswer


def points_of(answer: Answer | ImageAnswer | SignalAnswer) -> tuple[float, float, int]:
    """Where the points across an answer is compared by are: the first, how far apart they are, and how many."""
    if isinstance(answer, SignalAnswer):
        return answer.start, 1 / answer.rate, len(answer.values)
    return float(answer.xs[0]), float(answer.xs[1] - answer.xs[0]), len(answer.xs)


def begin_apart(answers: Sequence[AnyAnswer]) -> bool:
    """Whether recordings begin at other times (a time offset): by over 1/50 of the distance between two points, which
    two sampling rates' nearest samples do not reach."""
    over_time = [
        answer for answer in answers if isinstance(answer, (Answer, ImageAnswer)) and answer.begins is not None
    ]
    begins = [cast(float, answer.begins) for answer in over_time]
    if len(begins) < 2:
        return False
    return max(begins) - min(begins) > float(over_time[0].xs[1] - over_time[0].xs[0]) / 50


_Compared = TypeVar("_Compared", bound=AnyAnswer)


def whole_points(answers: Sequence[_Compared]) -> list[_Compared]:
    """``answers`` over the points they are compared by. The few first and last points of a recording hear the silence
    outside it in part. Where all begin at one time that is left as it is; where they begin apart, those points are of
    less sound than another recording's at that time, and each keeps the ones that hear sound alone."""
    if not begin_apart(answers):
        return list(answers)
    return [_whole_points_of(answer) for answer in answers]


def _whole_points_of(answer: _Compared) -> _Compared:
    if not isinstance(answer, (Answer, ImageAnswer)):
        return answer
    early, late = answer.partial
    kept = slice(early, len(answer.xs) - late)
    # (Fewer than two points are no axis: a part too short to hold a whole window keeps them all.)
    if kept.stop - kept.start < 2:
        return answer
    return cast(_Compared, replace(answer, xs=answer.xs[kept], values=answer.values[..., kept], partial=(0, 0)))


def shared_points(points: Sequence[tuple[float, float, int]]) -> tuple[list[int], int]:
    """The points several answers of one axis all have (``points_of``), matched by where they are: which of its own
    points each one's part starts at, and how many there are (0: none, and so where they meet in one point only: as an
    answer is, their part is drawn from two points on). Recordings start at one place unless a time offset moved them;
    the times are the recordings' own (wandas' source time), so the nearest point is the same one."""
    latest = max(first for first, _, _ in points)
    starts = [round((latest - first) / step) for first, step, _ in points]
    count = min(count - start for start, (_, _, count) in zip(starts, points, strict=True))
    return starts, count if count > 1 else 0


#: A frequency axis's lower end where nothing is specified, by scale: a log axis starts at 20 Hz (it has no 0 Hz), a
#: linear one at 0 Hz.
FREQUENCY_FLOOR_HZ: Mapping[str, float] = {"log": 20.0, "linear": 0.0}


def on_frequency_axis(answer: AnyAnswer | None, scale: Literal["log", "linear"] | None) -> AnyAnswer | None:
    """``answer`` as a figure drawing its frequency axes on ``scale`` (the user's display setting) holds it: a line
    over frequency, or an image whose rows are over frequency, takes that scale and that scale's lower end (20 Hz
    log, 0 Hz linear). Its values are untouched. 1/N-octave bands stay on their log axis (their bars are a band's
    width on it), and so do the rows of an image over recordings (``x_kind`` "date": the long-term trend's 1/3-octave
    bands, each row a band as wide as the next on a log axis, services/summary_trend.py); an axis other than a
    frequency keeps its own. None: every answer as it is."""
    if scale is None or answer is None:
        return answer
    if isinstance(answer, Answer) and answer.x_kind == "frequency" and answer.x_scale != scale:
        return replace(answer, x_scale=scale, x_limits=(_floor(scale, answer.x_limits[1]), answer.x_limits[1]))
    if isinstance(answer, ImageAnswer) and answer.x_kind == "date":
        return answer
    if isinstance(answer, ImageAnswer) and answer.y_kind == "frequency" and answer.y_scale != scale:
        return replace(answer, y_scale=scale, y_limits=(_floor(scale, answer.y_limits[1]), answer.y_limits[1]))
    return answer


def _floor(scale: Literal["log", "linear"], top: float) -> float:
    """A frequency axis's lower end on ``scale`` under its upper end ``top``: 20 Hz log, 0 Hz linear; a low-rate
    recording's log axis (Nyquist at or under 20 Hz) spans the two decades under its top."""
    floor = FREQUENCY_FLOOR_HZ[scale]
    return top / 100 if scale == "log" and 0 < top <= floor else floor


class AnswerSource(Protocol):
    """Answers by key. None: no answer is held under the key (it was evicted, or never made)."""

    def answer(self, key: str) -> AnyAnswer | None: ...


class LayerOne(Protocol):
    """The layer 1 operations the figure asks for (wandas-extras' candidates, services/combine_ops.py today)."""

    def median(self, rows: Sequence[Values]) -> Values: ...

    def mean(self, rows: Sequence[Values], silent: float | None) -> Values: ...

    def extremes(self, rows: Sequence[Values], silent: float | None) -> tuple[Values, Values]: ...

    def mean_interval(self, rows: Sequence[Values], silent: float | None) -> tuple[Values, Values] | None: ...

    def mean_difference_interval(
        self, compare: Sequence[Values], base: Sequence[Values], silent: float | None
    ) -> tuple[Values, Values] | None: ...

    def level_delta(self, compare: Values, base: Values) -> Values: ...

    def delta_scatter(self, compare: Values, base: Sequence[Values]) -> Values: ...

    def difference(self, compare: Values, base: Values) -> Values: ...

    def common_length(self, rows: Sequence[Values]) -> Sequence[Values]: ...

    def signal_difference(self, compare: Values, base: Values) -> Values: ...
