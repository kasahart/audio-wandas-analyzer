"""計算オ: the point a Δ lane's headline names (見出しに出す点を選ぶ), ``delta_peak``, the frequency band that point
stands in, ``peak_band``, and where else the two differ, ``other_peaks``.

The rule for a line's Δ: of the Δ's answer before any thinning (rule B:
never drawn points), inside the confirmed range across, leaving out the points with no value and, where across is
a frequency or a quefrency, every point at or under 0 (0 Hz, a cepstrum's first coefficient), the point of the
largest |Δ|; a tie goes to the first point (第 1 節: 先の点). It returns the point's name; the picture carries the
point as a read does (line, index, place across, the step of the data there and its unrounded answer).

The rule for the peak's band (a Δ over frequency only: FFT bins or 1/N-octave bands): out from the peak's own point
on each side, over every neighbouring point whose Δ has the peak's sign and is at least half the peak's height;
for a Δ in dB never under ``BAND_FLOOR_DB`` (a peak smaller than that: its own height). A point with no value, or
at or under 0 Hz, ends it. The band's ends are the outer edges of the first and last such point's cells
(``thinning.cell_edges``, the edges the bars are drawn between: a 1/N-octave band's own edges; an FFT bin's, half
a bin either side). Points are chosen and their places said: no value is made.

The rule for where else they differ (a Δ of levels over frequency, whose scatter is known): of the points at least
``OTHER_LEAST_DB`` and ``OTHER_SCATTERS`` times the Δ's scatter there, the one of the largest |Δ| that is more than
``APART`` (1/3 octave) from the band of every point named before it, the headline's first; then the next, until none is
left. Largest first; the first ``OTHER_NAMED`` are named, the rest counted. Each with its own band, and the stretch to
look at it in (``near``), where no |Δ| is larger than its own.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from figures.pick import data_step
from figures.thinning import cell_edges

#: A Δ in dB under this is not part of its peak's band, however low half the peak's height is.
BAND_FLOOR_DB = 3.0

#: Where else two recordings differ: at least this far (dB), as where their overlaid spectrograms are drawn faint
#: (``thinning.FADE_GONE_DB``) and no less than this many times the scatter of a Δ of two steady noises that do not
#: differ: over a spectrum's thousands of points the largest stays under it.
OTHER_LEAST_DB = 3.0
OTHER_SCATTERS = 5.0
#: Two places closer than this ratio of frequencies are one (1/3 octave).
APART = 2 ** (1 / 3)
#: How many are named.
OTHER_NAMED = 3


@dataclass(frozen=True)
class OtherPeak:
    index: int
    x: float
    x_step: float | None
    value: float
    band: tuple[float, float]
    #: The range across that shows it, in which it is the largest Δ.
    near: tuple[float, float]


@dataclass(frozen=True)
class Others:
    named: tuple[OtherPeak, ...]
    #: How many more there are.
    more: int


@dataclass(frozen=True)
class Headline:
    line: str
    index: int
    x: float
    x_step: float | None
    value: float
    #: The frequency band the peak stands in, low then high (``peak_band``); None where there is none (a Δ not
    #: over frequency).
    band: tuple[float, float] | None = None
    #: Where else the Δ is large (``other_peaks``); None where that cannot be told.
    others: Others | None = None


def signal_peak(
    line: str, start: float, rate: float, values: np.ndarray, x_range: tuple[float, float]
) -> Headline | None:
    """The Δ headline's point of a time signal's Δ ``line`` (sample n at ``start + n / rate``) inside ``x_range``: of
    its highest and its lowest sample there (the first of each), the one of the larger magnitude, the highest at a
    tie. Only the samples in the range are looked at, where they lie.
    None with no value there."""
    count = int(len(values))
    if not count or not rate > 0:
        return None
    first = max(0, min(count, int(math.ceil((min(x_range) - start) * rate - 1e-9))))
    after = max(first, min(count, int(math.floor((max(x_range) - start) * rate + 1e-9)) + 1))
    part = np.asarray(values)[first:after]
    if not part.size:
        return None
    if np.isnan(part.max()):
        if np.all(np.isnan(part)):
            return None
        high, low = int(np.nanargmax(part)), int(np.nanargmin(part))
    else:
        high, low = int(part.argmax()), int(part.argmin())
    index = high if abs(float(part[high])) >= abs(float(part[low])) else low
    at = first + index
    return Headline(line, at, start + at * (1.0 / rate), 1.0 / rate, float(part[index]))


def delta_peak(
    line: str, xs: np.ndarray, values: np.ndarray, x_range: tuple[float, float], positive: bool
) -> Headline | None:
    """The Δ headline's point of the Δ ``line`` (its answer ``xs``, ``values``) inside ``x_range`` (計算オ); None
    with no value there. ``positive``: a point at or under 0 across is left out (a frequency, a quefrency)."""
    xs = np.asarray(xs, dtype=np.float64)
    values = np.asarray(values, dtype=np.float64)
    keep = (xs >= min(x_range)) & (xs <= max(x_range)) & np.isfinite(values)
    if positive:
        keep &= xs > 0
    at = np.flatnonzero(keep)
    if not at.size:
        return None
    index = int(at[int(np.argmax(np.abs(values[at])))])
    return Headline(line, index, float(xs[index]), data_step(xs, index), float(values[index]))


def peak_band(
    xs: np.ndarray, values: np.ndarray, index: int, *, log_cells: bool, floor: float | None
) -> tuple[float, float] | None:
    """The frequency band the peak at ``index`` of a Δ (its answer ``xs``, ``values``) stands in, low then high
    (the module's rule); None where the peak has no value or no height. ``log_cells``: the points' cells meet at
    their geometric mean (1/N-octave bands on their log axis), not halfway (FFT bins). ``floor``: the least height
    a point of the band keeps (``BAND_FLOOR_DB`` for a Δ in dB), None for none."""
    xs = np.asarray(xs, dtype=np.float64)
    values = np.asarray(values, dtype=np.float64)
    peak = float(values[index])
    if not math.isfinite(peak) or peak == 0.0:
        return None
    least = abs(peak) / 2
    if floor is not None:
        least = max(least, min(floor, abs(peak)))
    finite = np.isfinite(values)
    part = finite & (xs > 0) & (np.where(finite, values, 0.0) * math.copysign(1.0, peak) >= least)
    first = last = index
    while first > 0 and part[first - 1]:
        first -= 1
    while last < xs.size - 1 and part[last + 1]:
        last += 1
    edges = cell_edges(xs, log_cells)
    low, high = max(float(edges[first]), 0.0), float(edges[last + 1])
    return (low, high) if math.isfinite(low) and math.isfinite(high) and high > low else None


def other_peaks(
    xs: np.ndarray,
    values: np.ndarray,
    scatter: np.ndarray,
    first: Headline,
    x_range: tuple[float, float],
    *,
    log_cells: bool,
) -> Others | None:
    """Where else than at ``first`` the Δ of levels (its answer ``xs``, ``values``; ``scatter``: its standard deviation
    at each point where the two do not differ) is large inside ``x_range`` (the module's rule); None where ``first``
    stands in no band."""
    if first.band is None:
        return None
    xs = np.asarray(xs, dtype=np.float64)
    low, high = min(x_range), max(x_range)
    height = np.where(np.isfinite(values), np.abs(values), 0.0)
    shown = (xs >= low) & (xs <= high) & (xs > 0)
    free = shown & (height >= np.maximum(OTHER_LEAST_DB, OTHER_SCATTERS * np.asarray(scatter, dtype=np.float64)))
    found: list[OtherPeak] = []
    band = first.band
    while True:
        free &= (xs < band[0] / APART) | (xs > band[1] * APART)
        if not free.any():
            break
        index = int(np.argmax(np.where(free, height, 0.0)))
        stands = peak_band(xs, values, index, log_cells=log_cells, floor=BAND_FLOOR_DB)
        if stands is None:
            break
        band = stands
        found.append(
            OtherPeak(
                index,
                float(xs[index]),
                data_step(xs, index),
                float(values[index]),
                band,
                _near(xs, np.where(shown, height, 0.0), index, band, (low, high)),
            )
        )
    return Others(tuple(found[:OTHER_NAMED]), max(0, len(found) - OTHER_NAMED))


def _near(
    xs: np.ndarray, height: np.ndarray, index: int, band: tuple[float, float], x_range: tuple[float, float]
) -> tuple[float, float]:
    """``band`` and ``APART`` on each side of it, inside ``x_range``, cut short of any point of a larger |Δ| (and of an
    equal one before it, which would be taken first)."""
    low, high = max(band[0] / APART, x_range[0]), min(band[1] * APART, x_range[1])
    before = np.flatnonzero((xs[:index] >= low) & (height[:index] >= height[index]))
    after = np.flatnonzero((xs[index + 1 :] <= high) & (height[index + 1 :] > height[index]))
    if before.size:
        low = float(xs[before[-1]] + xs[before[-1] + 1]) / 2
    if after.size:
        high = float(xs[index + after[0]] + xs[index + 1 + after[0]]) / 2
    return low, high
