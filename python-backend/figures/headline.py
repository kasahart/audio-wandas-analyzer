"""計算オ: the point a Δ lane's headline names (見出しに出す点を選ぶ), ``delta_peak``, and the frequency band that point
stands in, ``peak_band``.

The rule for a line's Δ: of the Δ's answer before any thinning (rule B:
never drawn points), inside the confirmed range across, leaving out the points with no value and, where across is
a frequency or a quefrency, every point at or under 0 (0 Hz, a cepstrum's first coefficient), the point of the
largest |Δ|; a tie goes to the first point (第 1 節: 先の点). It returns the point's name; the picture carries the
point as a read does (line, index, place across, the step of the data there and its unrounded answer).

Of a Δ of two levels, a point at which both lie more than ``ROUNDING_DB`` under the highest level of the two lines is
left out as one with no value is (``heard``): it holds what the arithmetic's and the file's rounding left, whose
ratio says nothing of the sounds (after a low-pass filter, most of the frequencies above it).

The rule for the peak's band (a Δ over frequency only: FFT bins or 1/N-octave bands): out from the peak's own point
on each side, over every neighbouring point whose Δ has the peak's sign and is at least half the peak's height;
for a Δ in dB never under ``BAND_FLOOR_DB`` (a peak smaller than that: its own height). A point with no value, or
at or under 0 Hz, ends it. The band's ends are the outer edges of the first and last such point's cells
(``thinning.cell_edges``, the edges the bars are drawn between: a 1/N-octave band's own edges; an FFT bin's, half
a bin either side). Points are chosen and their places said: no value is made.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from figures.pick import data_step
from figures.thinning import cell_edges

#: A Δ in dB under this is not part of its peak's band, however low half the peak's height is.
BAND_FLOOR_DB = 3.0
#: Levels this far (dB) under the highest hold what rounding left. The same number as an exported comparison's
#: recompute.py, which does not check them either (batch/recompute.py ``ROUNDING_DB``).
ROUNDING_DB = 120.0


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


def heard(xs: np.ndarray, values: np.ndarray, compared: np.ndarray, base: np.ndarray, positive: bool) -> np.ndarray:
    """The Δ ``values`` of the levels ``compared`` and ``base``, with no value (NaN) where both are more than
    ``ROUNDING_DB`` under the highest level of the two lines. ``positive``: as in ``delta_peak``, a point at or under
    0 across does not count, so it is not the highest either."""
    louder = np.fmax(np.asarray(compared, dtype=np.float64), np.asarray(base, dtype=np.float64))
    counted = louder[np.isfinite(louder) & (np.asarray(xs) > 0 if positive else True)]
    highest = float(counted.max()) if counted.size else math.inf
    return np.where(louder >= highest - ROUNDING_DB, values, np.nan)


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
