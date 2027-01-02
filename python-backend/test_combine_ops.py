"""The operations across recordings (services/combine_ops.py) keep float64 whatever the recordings' precision.

The figure service's medians and differences are made of these (transport/figure_answers.py). The rule is 第 1 節
「答えを作る順序」 of docs/figure-design.md: every operation computes in float64.
"""

from __future__ import annotations

import numpy as np
import pytest
from scipy import stats

from services.combine_ops import (
    FLOOR_DB,
    delta_rms,
    difference,
    extremes,
    level_delta,
    mean,
    mean_difference_interval,
    mean_interval,
    median,
    median_of_present,
    nearest_to_median,
)

STEP = 2.0**-24


def test_a_median_of_float32_recordings_is_taken_in_float64() -> None:
    """Of 0.5 and 0.5 + 2⁻²⁴ (a float32 step apart) the median is 0.5 + 2⁻²⁵, which float32 rounds to one of them."""
    low, high = np.full(8, 0.5, dtype=np.float32), np.full(8, 0.5 + STEP, dtype=np.float32)
    assert float(np.float32(0.5 + STEP / 2)) != 0.5 + STEP / 2, "float32 holds the median, or this test shows nothing"
    found = median([low, high])
    assert found.dtype == np.float64 and found.tolist() == [0.5 + STEP / 2] * 8


def test_a_difference_from_that_median_is_not_zero() -> None:
    """The Δ of 0.5 + 2⁻²⁴ from the median 0.5 + 2⁻²⁵ is 2⁻²⁵, never 0: of plain values and of levels alike."""
    low, high = np.full(8, 0.5, dtype=np.float32), np.full(8, 0.5 + STEP, dtype=np.float32)
    middle = median([low, high])
    for delta in (difference, level_delta):
        found = delta(high, middle)
        assert found.dtype == np.float64 and found.tolist() == [STEP / 2] * 8, delta.__name__


def test_delta_rms_is_the_root_mean_square_over_the_points_that_have_a_delta() -> None:
    assert delta_rms(np.array([3.0, -4.0, np.nan])) == pytest.approx(np.sqrt((9 + 16) / 2))
    assert delta_rms(np.array([12.0, 12.0, 12.0])) == 12.0
    assert np.isnan(delta_rms(np.array([np.nan, np.nan])))


def test_median_of_present_takes_each_point_of_the_recordings_that_have_it() -> None:
    nan = np.nan
    rows = [np.array([1.0, nan, 5.0]), np.array([2.0, 4.0, nan]), np.array([3.0, 6.0, nan]), np.array([9.0, 8.0, 7.0])]
    out = median_of_present(rows, 3)
    assert out[0] == 2.5 and out[1] == 6.0 and np.isnan(out[2])  # the last point: two recordings, fewer than three


def test_a_conditions_mean_and_extremes_have_no_value_where_a_recording_is_silent_or_has_none() -> None:
    rows = [np.array([-40.0, FLOOR_DB, np.nan]), np.array([-50.0, -50.0, -50.0]), np.array([-45.0, -51.0, -52.0])]
    low, high = extremes(rows, FLOOR_DB)
    assert mean(rows, FLOOR_DB)[0] == -45.0 and (low[0], high[0]) == (-50.0, -40.0)
    for found in (mean(rows, FLOOR_DB), low, high):
        assert found.dtype == np.float64 and np.isnan(found[1:]).all()
    assert rows[0][1] == FLOOR_DB, "the recordings themselves are not changed"


@pytest.mark.parametrize(("ours", "theirs"), [(2, 2), (3, 3), (3, 8), (20, 5)])
def test_the_interval_of_a_difference_of_means_is_welchs(ours: int, theirs: int) -> None:
    """Checked against scipy's own Welch t-test, on sets of other sizes and other spreads."""
    rng = np.random.default_rng(ours * 100 + theirs)
    compare, base = rng.normal(-42, 3, (ours, 50)), rng.normal(-45, 0.7, (theirs, 50))
    found = mean_difference_interval(list(compare), list(base), FLOOR_DB)
    assert found is not None
    known = stats.ttest_ind(compare, base, equal_var=False).confidence_interval(0.95)
    np.testing.assert_allclose(found[0], known.low, rtol=1e-9)
    np.testing.assert_allclose(found[1], known.high, rtol=1e-9)


@pytest.mark.parametrize("count", [2, 3, 10])
def test_the_interval_of_a_mean_is_students(count: int) -> None:
    """Checked against scipy's own one-sample t-test."""
    rows = np.random.default_rng(count).normal(-45, 2, (count, 50))
    found = mean_interval(list(rows), FLOOR_DB)
    assert found is not None
    known = stats.ttest_1samp(rows, 0.0).confidence_interval(0.95)
    np.testing.assert_allclose(found[0], known.low, rtol=1e-9)
    np.testing.assert_allclose(found[1], known.high, rtol=1e-9)


def test_a_mean_has_no_interval_of_one_recording_or_where_a_recording_is_silent_or_has_none() -> None:
    assert mean_interval([np.array([1.0])]) is None
    found = mean_interval([np.array([-40.0, -40.0, np.nan]), np.array([-40.0, FLOOR_DB, -40.0])], FLOOR_DB)
    assert found is not None and (found[0][0], found[1][0]) == (-40.0, -40.0)
    assert np.isnan(found[0][1:]).all() and np.isnan(found[1][1:]).all()


def test_the_interval_holds_the_true_difference_in_about_95_of_100_measurements() -> None:
    rng = np.random.default_rng(1)
    compare, base = rng.normal(3, 2, (3, 20000)), rng.normal(0, 2, (3, 20000))
    found = mean_difference_interval(list(compare), list(base))
    assert found is not None
    assert 0.945 <= np.mean((found[0] <= 3) & (found[1] >= 3)) <= 0.975


def test_there_is_no_interval_of_one_recording_and_none_where_a_set_has_no_mean() -> None:
    one, two = [np.array([1.0, 2.0])], [np.array([1.0, np.nan]), np.array([2.0, 5.0])]
    assert mean_difference_interval(one, two) is None and mean_difference_interval(two, one) is None
    found = mean_difference_interval(two, [np.array([0.0, 0.0]), np.array([0.5, 0.5])])
    assert found is not None and np.isfinite(found[0][0]) and np.isnan(found[0][1]) and np.isnan(found[1][1])


def test_the_interval_of_recordings_that_do_not_differ_is_the_difference_itself() -> None:
    found = mean_difference_interval([np.array([3.0])] * 2, [np.array([1.0])] * 2)
    assert found is not None and (found[0][0], found[1][0]) == (2.0, 2.0)


def test_the_nearest_to_a_median_is_the_least_mean_absolute_difference_in_db_over_the_bins() -> None:
    """Three hand-checked levels: the median is [-40, -50, -60]; the recordings lie 10/3, 5/3 and 20/3 dB from it."""
    rows = [np.array([-40.0, -40.0, -60.0]), np.array([-35.0, -50.0, -60.0]), np.array([-50.0, -55.0, -65.0])]
    np.testing.assert_array_equal(median(rows), [-40.0, -50.0, -60.0])
    found = nearest_to_median(rows)
    assert found is not None and found[0] == 1
    assert found[1] == pytest.approx(5 / 3, rel=1e-12)
    # By the mean of the magnitudes, not of their squares, which one bin far off would rule.
    far = [
        np.zeros(4),
        np.array([8.0, 0.0, 0.0, 0.0]),
        np.array([3.0, 3.0, 3.0, 3.0]),
        np.array([-9.0, -1.0, -1.0, -1.0]),
    ]
    middle = np.median(np.stack(far), axis=0)
    apart = np.abs(np.stack(far) - middle).mean(axis=1)
    found = nearest_to_median(far)
    assert found is not None and found == (int(np.argmin(apart)), pytest.approx(float(apart.min())))


@pytest.mark.parametrize("seed", range(5))
def test_of_two_recordings_as_near_the_first_in_the_list_is_the_nearest(seed: int) -> None:
    """Two recordings lie as far from their median as one another, whatever the last digits of the arithmetic say."""
    rows = list(np.random.default_rng(seed).normal(-60, 9, (2, 513)))
    for order in (rows, rows[::-1]):
        found = nearest_to_median(order)
        assert found is not None and found[0] == 0


def test_bins_without_a_median_are_left_out_and_with_none_nothing_is_nearest() -> None:
    found = nearest_to_median([np.array([0.0, np.nan]), np.array([1.0, 50.0]), np.array([5.0, 5.0])])
    assert found is not None and found == (1, 0.0)
    assert nearest_to_median([np.array([np.nan]), np.array([1.0])]) is None
    assert nearest_to_median([np.array([-20.0, -30.0])]) == (0, 0.0)
