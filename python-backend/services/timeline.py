"""The timeline the tracks share. A recording's place on it is its Frame's ``source_time_offset``: the scan puts the
track's time offset there once (``with_source_time_offset``), wandas carries it through every step, and every time read
of a result is the Frame's own source time. Here is only what wandas leaves to its caller, all in seconds."""

from __future__ import annotations

import math
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from typing import Any, NamedTuple

import numpy as np
import wandas as wd


def span_of(frame: wd.ChannelFrame, guard_s: float = 0.0) -> tuple[float, float]:
    """The source times a recording covers, ``guard_s`` of each of its ends left out."""
    start = float(frame.source_time_offset[0])
    return start + guard_s, start + frame.n_samples / float(frame.sampling_rate) - guard_s


def common_span(
    spans: Iterable[tuple[float, float]], start: float | None = None, end: float | None = None
) -> tuple[float, float]:
    """The part of ``[start, end)`` (None: open) every one of ``spans`` has; it ends before it starts where none."""
    starts, ends = zip(*spans, strict=True)
    return max(*starts, -math.inf if start is None else start), min(*ends, math.inf if end is None else end)


def source_slice(start: float, end: float, offset: float | None) -> dict[str, Any]:
    """The parameters of a ``trim`` to source times ``[start, end)`` of a Frame that starts at ``offset`` (None: to
    seconds from its start). wandas takes no time below 0, not even a source time: such a range is given from the
    Frame's own start, as wandas itself computes it (a time before the Frame's is its start)."""
    if offset is None:
        return {"end": end, "start": start}
    if start < 0:
        return {"end": max(0.0, end - offset), "start": max(0.0, start - offset)}
    return {"end": end, "reference": "source", "start": start}


def sample_time(seconds: float, rate: float) -> float:
    """The time of the sample a ``trim`` at ``seconds`` starts at, of a recording with no offset (wandas' rounding)."""
    return math.floor(round(seconds * rate, 6) + 0.5) / rate


def at_base_sample(start: float, base_at: float, rate: float) -> float:
    """The time of the base recording's first sample from ``start`` on (the base begins at ``base_at``). A pair starts
    there: the other recording's nearest sample is then as far from it wherever the region is, and has begun."""
    return base_at + math.ceil(round((start - base_at) * rate, 6)) / rate


def after_silence(frame: wd.ChannelFrame, grid: float, step: float) -> wd.ChannelFrame:
    """``frame`` with silence before its first sample, so that its columns, ``step`` apart, are at the times of a
    recording that starts at ``grid``: it begins at the last of those times that is not after its start (half a sample
    counts as the same time, and adds nothing). Every sample of ``frame`` stays, at its own time."""
    rate, start = float(frame.sampling_rate), span_of(frame)[0]
    first = grid + math.floor((start - grid) / step + (0.5 + 1e-6) / (step * rate)) * step
    count = round((start - first) * rate)
    if count <= 0:
        return frame
    padded = frame.apply(_silence_before, output_shape_func=lambda shape: (*shape[:-1], shape[-1] + count), count=count)
    return padded.with_source_time_offset(start - count / rate)


def _silence_before(samples: np.ndarray, count: int) -> np.ndarray:
    return np.pad(samples, ((0, 0), (count, 0)))


class Heard(NamedTuple):
    """The sound a step's columns are of, from ``start`` to ``end`` on the timeline, and how far (s) a column hears on
    each side of its time (0.0: not known). A trim after the step takes columns off, and leaves this as it is."""

    start: float
    end: float
    half: float

    def partial(self, xs: Any) -> tuple[int, int]:
        """How many of the first and of the last columns, at ``xs``, hear the silence outside the sound."""
        # (To a thousandth of a column: the times are sums of floats.)
        near = float(xs[1] - xs[0]) / 1000
        return int((xs < self.start + self.half - near).sum()), int((xs > self.end - self.half + near).sum())


class Cut(NamedTuple):
    """Where the sound a step is made of starts on the timeline, where one with no offset would start (``still``), and
    its sampling rate; and the silence put before the sound (`after_silence`), in s."""

    at: float
    still: float
    rate: float
    silence: float = 0.0

    def axis_start(self, first: float, step: float) -> float:
        """Where the points of the recording with no offset start, given this one's first and how far apart they are:
        what says two recordings' points are at the same times. ``first`` itself where they are not to half a sample
        (a step before the slice made columns of its own)."""
        apart = (self.at - self.still) / step
        met = abs(apart - round(apart)) * step * self.rate <= 0.5 + 1e-6
        return self.still + (first - self.at) if met else first


@dataclass
class Place:
    """Where the sound a chain's steps are made of starts, from step to step: the recording's (``sound``), and that of
    one with no offset (``still``). A step that trims moves both alike."""

    sound: float
    still: float
    rate: float

    def on_columns(self, frame: wd.ChannelFrame, step: float) -> tuple[wd.ChannelFrame, Cut]:
        """``frame`` for a step that makes columns ``step`` (s) apart (`after_silence`), and how it is then cut."""
        begun = after_silence(frame, self.still, step)
        at = span_of(begun)[0]
        silence = self.sound - at
        return begun, Cut(at, self.still, self.rate, silence if silence * self.rate > 0.5 else 0.0)

    def after(self, given: Any, result: Any) -> None:
        """A step made ``result`` of ``given``: where it starts, later than it was given (a trim's start)."""
        later = float(result.source_time_offset[0]) - float(given.source_time_offset[0])
        self.sound, self.still = self.sound + later, self.still + later


def region_ends(region: Mapping[str, float] | None) -> tuple[float | None, float | None]:
    return (None, None) if region is None else (float(region["start"]), float(region["end"]))
