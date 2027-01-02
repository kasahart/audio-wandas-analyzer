"""Layer 1 operations across recordings that wandas 0.13 lacks: the point-wise median, the level Δ and the quartiles.

The one entry point for them; they were checked against the values the old code gave before it went. Whether they
go into wandas-extras is decided apart; until then every caller takes them from here, so the swap is one import.

The rules are 第 1 節「答えを作る順序」 of the design:

- every operation computes in float64, whatever the input's precision;
- the median is taken point by point; a point where any recording has no value (NaN) has none; an even count takes
  the mean of the two middle values; one recording is its own values (no median is taken);
- the quartiles are linear (position = (count − 1) × p), none for fewer than three recordings, none where any lacks;
- the line of a condition (a set of recordings) is their mean, point by point: of the dB values where they are
  levels. A point where any recording has no value, or is silent (at the level floor), has none (``mean``);
- how far a condition's recordings lie apart is their lowest and highest value at each point (``extremes``);
- how far a condition's mean may move on measuring again is its 95 % interval, by Student's t: none for fewer than two
  recordings (``mean_interval``);
- how far the difference of two conditions' means may move on measuring again is its 95 % interval, by Welch's
  method (the two sets may spread differently and may be of different sizes): none where either set has fewer than
  two recordings, or where either has no mean (``mean_difference_interval``). It takes the recordings of the two
  sets to be independent: a caller whose sets share a recording asks for none;
- a level Δ is the difference of the dB values, compare − base (never a Frame subtraction, which is of amplitudes);
- a trend's usual is the median per point over the recordings that have a value there, none where fewer than three
  have one (``median_of_present``): a recording that lacks a band does not take that band's usual from the others;
- how far one recording is from another over many points (a trend's recording from the usual) is the root mean
  square of their level Δ over the points that have one (``delta_rms``);
- the recording nearest to the median of several is the one whose level Δ from it has the least mean magnitude over the
  points, the first of several as near (``nearest_to_median``: whose sound stands for a median's, #1561);
- a Δ of plain values (an RMS over time, a coherence, a cepstrum, a correlation) is compare − base of the values;
- over time, recordings of other lengths are combined over the part every one of them has, from their first point
  (``common_length``); on any other axis they are combined only on the same points (the 2 層目 sees to that);
- −300 dB replaces a level's NaN and −inf, +300 dB its +inf (``floored_db``, as stage_view.floored_db): applied to
  each recording's dB values and after a power mean, never to a series already in dB, never to a Δ.

These functions take arrays of answers and return answers. They know nothing of a figure (the 2 層目 decides which
recordings they are given: figures/members.py).
"""

from __future__ import annotations

import warnings
from collections.abc import Sequence

import numpy as np
from scipy.special import stdtrit

#: The design's level floor (第 1 節: NaN and −inf → −300 dB, +inf → +300 dB). The same value as
#: analysis_spec.MIN_LEVEL_DB, which stage_view.floored_db uses when it reads a Frame.
FLOOR_DB = -300.0


def floored_db(levels: np.ndarray) -> np.ndarray:
    """``levels`` (dB) with NaN and −inf at −300 dB and +inf at +300 dB, nothing below −300 dB; float64."""
    values = np.asarray(levels, dtype=np.float64)
    replaced = np.nan_to_num(values, nan=FLOOR_DB, neginf=FLOOR_DB, posinf=-FLOOR_DB)
    return np.maximum(replaced, FLOOR_DB)


def median(rows: Sequence[np.ndarray]) -> np.ndarray:
    """The recordings' point-by-point median (each row one recording, all of one length), float64.

    NaN where any recording has no value; with an even count, the mean of the two middle values; one recording: a
    copy of its own values. The result does not depend on the order of ``rows``."""
    if not rows:
        raise ValueError("a median of no recordings")
    stacked = np.stack([np.asarray(row, dtype=np.float64) for row in rows])
    if stacked.shape[0] == 1:
        return stacked[0].copy()
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        out = np.median(stacked, axis=0)
    out[np.isnan(stacked).any(axis=0)] = np.nan
    return out


def median_of_present(rows: Sequence[np.ndarray], least: int) -> np.ndarray:
    """The recordings' point-by-point median over the recordings that have a value there, float64: NaN where fewer
    than ``least`` have one. A trend's usual (#954): a recording of a lower sample rate lacks the bands above its
    Nyquist frequency and must not take the usual of those bands from every other recording."""
    if not rows:
        raise ValueError("a median of no recordings")
    stacked = np.stack([np.asarray(row, dtype=np.float64) for row in rows])
    present = np.isfinite(stacked)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        out = np.nanmedian(np.where(present, stacked, np.nan), axis=0)
    out[present.sum(axis=0) < least] = np.nan
    return out


def _stacked(rows: Sequence[np.ndarray], silent: float | None) -> np.ndarray:
    """``rows`` as one float64 array, a recording a row; a value at or under ``silent`` is no value (NaN)."""
    if not rows:
        raise ValueError("a mean of no recordings")
    stacked = np.stack([np.asarray(row, dtype=np.float64) for row in rows])
    if silent is not None:
        stacked[stacked <= silent] = np.nan
    return stacked


def mean(rows: Sequence[np.ndarray], silent: float | None = None) -> np.ndarray:
    """The recordings' point-by-point mean, float64: NaN where any has no value. ``silent``: the level at and under
    which a recording has none (``FLOOR_DB`` for levels; one silent recording must not pull the mean to it)."""
    return _stacked(rows, silent).mean(axis=0)


def extremes(rows: Sequence[np.ndarray], silent: float | None = None) -> tuple[np.ndarray, np.ndarray]:
    """The recordings' lowest and highest value at each point, float64: NaN where any has no value (as ``mean``)."""
    stacked = _stacked(rows, silent)
    return stacked.min(axis=0), stacked.max(axis=0)


def mean_interval(rows: Sequence[np.ndarray], silent: float | None = None) -> tuple[np.ndarray, np.ndarray] | None:
    """The two ends (low, high) of the 95 % interval of the recordings' mean at each point, float64, by Student's t;
    None for fewer than two recordings. NaN where there is no mean (as ``mean``). Where no recording differs, both ends
    are the mean itself."""
    stacked = _stacked(rows, silent)
    if len(stacked) < 2:
        return None
    middle = stacked.mean(axis=0)
    half = stdtrit(len(stacked) - 1, 0.975) * stacked.std(axis=0, ddof=1) / np.sqrt(len(stacked))
    return middle - half, middle + half


def mean_difference_interval(
    compare: Sequence[np.ndarray], base: Sequence[np.ndarray], silent: float | None = None
) -> tuple[np.ndarray, np.ndarray] | None:
    """The two ends (low, high) of the 95 % interval of mean(compare) − mean(base) at each point, float64, by Welch's
    method; None where either set has fewer than two recordings. NaN where either has no mean. Where no recording of
    either set differs from its own set, both ends are the difference itself."""
    ours, theirs = _stacked(compare, silent), _stacked(base, silent)
    if len(ours) < 2 or len(theirs) < 2:
        return None
    delta = ours.mean(axis=0) - theirs.mean(axis=0)
    a, b = ours.var(axis=0, ddof=1) / len(ours), theirs.var(axis=0, ddof=1) / len(theirs)
    spread = a + b
    with np.errstate(divide="ignore", invalid="ignore"):
        freedom = spread**2 / (a**2 / (len(ours) - 1) + b**2 / (len(theirs) - 1))
        half = np.where(spread > 0, stdtrit(freedom, 0.975) * np.sqrt(spread), 0.0)
    half[np.isnan(spread)] = np.nan
    return delta - half, delta + half


def level_delta(compare: np.ndarray, base: np.ndarray) -> np.ndarray:
    """The level Δ in dB, compare − base, point by point (NaN where either has none), float64. Not floored."""
    return np.asarray(compare, dtype=np.float64) - np.asarray(base, dtype=np.float64)


def delta_rms(delta: np.ndarray) -> float:
    """The root mean square of a level Δ (dB) over the points that have one (NaN where none has), float64: how far a
    recording is from another, or from the usual of several, over all its bands at once (#954)."""
    values = np.asarray(delta, dtype=np.float64)
    keep = np.isfinite(values)
    return float(np.sqrt(np.mean(np.square(values[keep])))) if keep.any() else float("nan")


def difference(compare: np.ndarray, base: np.ndarray) -> np.ndarray:
    """The Δ of plain values, compare − base, point by point (NaN where either has none), float64. The arithmetic
    is ``level_delta``'s; the name says what is subtracted (values, not levels)."""
    return np.asarray(compare, dtype=np.float64) - np.asarray(base, dtype=np.float64)


#: Two recordings whose mean differences are this close (dB) are as near as one another: between them only the last
#: digits of the arithmetic differ (of two recordings, each lies as far from their median as the other).
AS_NEAR_DB = 1e-9


def nearest_to_median(rows: Sequence[np.ndarray]) -> tuple[int, float] | None:
    """Which of the recordings' levels (dB, a row each) lies nearest to their point-by-point median, and how far: the
    mean of the absolute level Δ over the points that have a median. The first in order of several as near; None where
    no point has a median."""
    middle = median(rows)
    keep = np.isfinite(middle)
    if not keep.any():
        return None
    apart = [float(np.mean(np.abs(level_delta(np.asarray(row)[keep], middle[keep])))) for row in rows]
    least = min(apart)
    index = next(at for at, value in enumerate(apart) if value <= least + AS_NEAR_DB)
    return index, apart[index]


def signal_difference(compare: np.ndarray, base: np.ndarray) -> np.ndarray:
    """The Δ of two time signals, compare − base, sample by sample over the samples both have, in the samples' own
    type (never the whole recording as float64; the old ``combine``'s ``compare.values - base.values``). The caller
    has said they are sample for sample (the same rate, starts within half a sample, one unit and reference)."""
    count = min(len(compare), len(base))
    return np.asarray(compare)[:count] - np.asarray(base)[:count]


def common_length(rows: Sequence[np.ndarray]) -> list[np.ndarray]:
    """Each recording's values over the part every one of them has: their first points, as many as the shortest
    has (no copy). Recordings over time of other lengths are combined over it."""
    count = min((len(row) for row in rows), default=0)
    return [row[:count] for row in rows]


def quartiles(rows: Sequence[np.ndarray]) -> np.ndarray | None:
    """(lower, upper) quartile per point, linear; None for fewer than three recordings; NaN where any lacks."""
    stacked = np.stack([np.asarray(row, dtype=np.float64) for row in rows])
    if stacked.shape[0] < 3:
        return None
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        out = np.quantile(stacked, [0.25, 0.75], axis=0, method="linear")
    out[:, np.isnan(stacked).any(axis=0)] = np.nan
    return out
