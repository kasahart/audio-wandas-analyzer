"""A region cut out of a recording after its filters, without filtering the whole recording.

A filter answers one instant from the sound around it, and its answer dies away within a time that follows from the
filter itself (its slowest pole). So a region cut after filters is computed from the region and that much sound on both
sides, which is cut off again: the same values as filtering the whole recording, at the cost of the region."""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from typing import Any

import numpy as np
import wandas as wd
from wandas.pipeline import RecipePlan
from wandas.processing.filters import BandPassFilter, BandStopFilter, HighPassFilter, LowPassFilter

#: What is left at the region's edge of an answer that starts where the sound read starts: 240 dB under it, beyond what
#: float32 sound holds.
LEFT_OF_AN_ANSWER = 1e-12
#: The filters read over the region and its surroundings, with the Recipe version whose kernel `sos` describes.
_FILTERS = {
    ("wandas.audio.highpass_filter", 2): HighPassFilter,
    ("wandas.audio.lowpass_filter", 2): LowPassFilter,
    ("wandas.audio.bandpass_filter", 2): BandPassFilter,
    ("wandas.audio.bandstop_filter", 1): BandStopFilter,
}
_A_WEIGHTING = ("wandas.audio.a_weighting", 2)
#: The A curve's lowest pole (IEC 61672-1), which is a double one.
_A_LOWEST_HZ = 20.598997
#: A step that picks channels reads nothing around the region.
_CHANNELS = "wandas.frame.get_channel"
#: The least sound read on each side (samples): what the filters' own padding at the ends of the sound takes, and more.
_LEAST = 1024


def _dies_after(radius: float) -> int | None:
    """The samples after which an answer with this slowest pole is LEFT_OF_AN_ANSWER; None: it does not die away."""
    if not 0 <= radius < 1:
        return None
    return _LEAST if radius == 0 else _LEAST + math.ceil(math.log(LEFT_OF_AN_ANSWER) / math.log(radius))


def surroundings(steps: Sequence[tuple[str, int, Mapping[str, Any]]], rate: float) -> int | None:
    """The samples each side of a region these steps (operation, version, parameters) are to be given, so that the
    region comes out as from the whole recording. None: one of them is no such filter, and needs the whole of it."""
    total = 0
    for operation, version, params in steps:
        if operation == _CHANNELS:
            continue
        if (operation, version) == _A_WEIGHTING:
            # Its poles are double: their answer falls a little later than a single one's, so twice the time is given.
            one = _dies_after(math.exp(-2 * math.pi * _A_LOWEST_HZ / rate))
            samples = None if one is None else 2 * one
        elif made := _FILTERS.get((operation, version)):
            sections = made(rate, **params).sos
            samples = _dies_after(max(float(np.abs(np.roots(section[3:])).max(initial=0.0)) for section in sections))
        else:
            return None
        if samples is None:
            return None
        total += samples
    return total


def region_from_surroundings(
    before: RecipePlan,
    steps: Sequence[tuple[str, int, Mapping[str, Any]]],
    recording: wd.ChannelFrame,
    region: object,
) -> tuple[wd.ChannelFrame, int] | None:
    """``region`` (the whole recording's, not computed) made of the sound around it, and the samples that reads; None
    where the whole recording is to be read. ``before``: the steps before the cut, as a plan of their own."""
    if not isinstance(region, wd.ChannelFrame) or region.n_samples == 0:
        return None
    rate = float(recording.sampling_rate)
    around = surroundings(steps, rate)
    if around is None or float(region.sampling_rate) != rate:
        return None
    first = round((float(region.source_time_offset[0]) - float(recording.source_time_offset[0])) * rate)
    start, end = max(0, first - around), min(recording.n_samples, first + region.n_samples + around)
    if end - start >= recording.n_samples:
        return None
    filtered = before.apply({before.inputs[0].name: recording[:, start:end]})
    return filtered[:, first - start : first - start + region.n_samples], end - start
