"""Two recordings' spectrograms laid over one another (the comparison's choice beside its lines): the recorded cases
of tests/fixtures/figure_stack_cases.json (test_figure_stack_cases.py: what the comparison answered before this
arrangement) replayed against the image lane that draws both and fades their heights by the Δ.

What is the same as the recorded paths, case by case: the compared recording's cells and edges (``image``), the
base's (``under``), the ranges across, up and of the colours, and the Δ the heights are faded by, point by point
(the fading is worked out again here from the recorded Δ). Nothing recorded was changed.

What is new is drawing only (配置, thinning.fade_rows): how strongly a drawn row is drawn, 0 at or under 3 dB of
|Δ|, 1 at or over 9 dB, in proportion between, with the Δ's sign. A faint row's cells are sent as they are: fading
removes no sound from the picture.
"""

from __future__ import annotations

import math
from typing import Any

import numpy as np
import pytest
import wandas as wd

from figures.headline import height_band
from figures.spec import SpecError, parse_spec
from figures.thinning import FADE_FULL_DB, FADE_GONE_DB, cell_edges, fade_point, fade_rows
from frames import stage_view as sv
from services.stage_combine import STORE, stage_data
from test_figure_heatmap_cases import numbers
from test_figure_stack_cases import (
    HEIGHT,
    HOP,
    N_FFT,
    PAIRS,
    RATE,
    SECONDS,
    ask,
    draw,
    entries,
    forget,
    keep,
    keys_of,
    sound,
    table,
)

LANE = "stack"
#: The Figures the tests drew, released after each (a released id is never drawn again: every draw has its own).
FIGURES: list[str] = []


_DRAWN = iter(range(10**6))


def figure() -> str:
    FIGURES.append(f"stack-fig-{next(_DRAWN)}")
    return FIGURES[-1]


def stack_spec(
    keys: dict[str, str], *, base: list[str] | None = None, states: dict[str, str] | None = None
) -> dict[str, Any]:
    """The lane as charts/compareOverlay.ts declares it: the base's spectrogram below, the compared one's over it,
    faded by the Δ of their average spectra."""
    spectra = base or [keys["base-spectrum"]]
    listed = entries(keys["base-image"], keys["compare-image"], keys["compare-spectrum"], *spectra)
    for entry in listed:
        entry["state"] = (states or {}).get(entry["key"], "usable")
    return {
        "lanes": [
            {
                "id": LANE,
                "kind": "image",
                "lines": [
                    {"id": "base1", "of": {"key": keys["base-image"]}, "role": "base"},
                    {"id": "compare1", "of": {"key": keys["compare-image"]}, "role": "compare1"},
                ],
                "fade": {"compare": keys["compare-spectrum"], "base": spectra},
            }
        ],
        "keys": listed,
    }


def stacked(spec: dict[str, Any]) -> dict[str, Any]:
    picture = draw(figure(), spec, {LANE: HEIGHT})
    assert picture["status"] == "picture"
    (lane,) = picture["lanes"]
    return {**lane, "figureId": FIGURES[-1], "pictureId": picture["pictureId"], "members": picture["members"]}


def expected_rows(delta: dict[str, Any], row_edges: list[float]) -> list[float | None]:
    """The fading of each drawn row, worked out from the recorded Δ by the rule as it is written (no numpy): the Δ
    point of largest magnitude inside the row; with none inside (the low rows of a log axis are narrower than a
    bin), the point whose own cell (half a bin either side) holds the row's geometric middle."""
    xs = delta["xs"]
    points = list(zip(xs, numbers(delta["values"]), strict=True))
    step = xs[1] - xs[0]
    out: list[float | None] = []
    for low, high in zip(row_edges[:-1], row_edges[1:], strict=True):
        inside = [value for x, value in points if low <= x < high and value is not None and math.isfinite(value)]
        if inside:
            value = max(inside, key=abs)
        else:
            middle = math.sqrt(low * high)
            (value,) = [value for x, value in points if x - step / 2 <= middle < x + step / 2]
        share = min(1.0, max(0.0, (abs(value) - 3.0) / 6.0))
        out.append(round(math.copysign(share, value), 3) + 0.0)
    return out


@pytest.fixture
def pair(request: pytest.FixtureRequest) -> Any:
    name = getattr(request, "param", "differs")
    keys = keep(name)
    yield name, keys
    while FIGURES:
        ask("figure-release", {"figureId": FIGURES.pop()})
    forget(name)


# --- The recorded answers, replayed ---------------------------------------------------------------------------------


@pytest.mark.parametrize("pair", list(PAIRS), indirect=True)
def test_the_pictures_laid_over_one_another_are_the_recorded_ones_and_the_fading_is_of_the_recorded_delta(
    pair: Any,
) -> None:
    name, keys = pair
    recorded = table()["pairs"][name]
    lane = stacked(stack_spec(keys))
    stack = lane["stack"]
    assert stack["status"] == "drawn" and (stack["gone"], stack["full"]) == (FADE_GONE_DB, FADE_FULL_DB) == (3.0, 9.0)
    for drawn, was in (
        (lane["image"], recorded["lanes"]["image-compare1"]),
        (stack["under"], recorded["lanes"]["image-base1"]),
    ):
        assert drawn["columnEdges"] == pytest.approx(was["columnEdges"], rel=1e-12)
        assert drawn["rowEdges"] == pytest.approx(was["rowEdges"], rel=1e-12)
        # Every cell as it was drawn a lane a recording: fading removes none and changes none.
        assert drawn["cells"] == was["cells"]
    assert (lane["image"]["line"], lane["image"]["role"], lane["image"]["key"]) == (
        "compare1",
        "compare1",
        keys["compare-image"],
    )
    assert (stack["under"]["line"], stack["under"]["role"], stack["under"]["key"]) == (
        "base1",
        "base",
        keys["base-image"],
    )
    assert lane["range"] == recorded["lanes"]["image-compare1"]["range"] == recorded["lanes"]["image-base1"]["range"]
    assert stack["rows"] == expected_rows(recorded["delta"], lane["image"]["rowEdges"])
    assert len(stack["rows"]) == len(lane["image"]["cells"])
    assert lane["members"]["shown"]["n"] == 2


def test_a_height_that_differs_stays_and_the_rest_is_faint_with_its_cells_whole(pair: Any) -> None:
    _, keys = pair
    lane = stacked(stack_spec(keys))
    edges, rows = lane["image"]["rowEdges"], lane["stack"]["rows"]

    def row_at(hz: float) -> int:
        return next(at for at in range(len(rows)) if edges[at] <= hz < edges[at + 1])

    # 3 kHz: only the compared recording has it (Δ +39.6 dB): its row at full strength, of the compared side.
    assert rows[row_at(3000.0)] == 1.0
    # 1 kHz: the compared recording's tone is 12 dB lower: at full strength, of the base's side.
    assert rows[row_at(1000.0)] == -1.0
    # 200 Hz: the same tone in both (Δ 0): faint, and the tone's cells are still the picture's loudest.
    quiet = row_at(200.0)
    assert rows[quiet] == 0.0
    loudest = max(value for row in lane["image"]["cells"] for value in row if value is not None)
    assert max(lane["image"]["cells"][quiet]) > loudest - 3
    assert sum(1 for value in rows if value not in (0.0, None)) <= 12


@pytest.mark.parametrize("pair", ["same"], indirect=True)
def test_where_nothing_differs_every_height_is_faint_and_none_is_missing(pair: Any) -> None:
    _, keys = pair
    lane = stacked(stack_spec(keys))
    assert lane["stack"]["status"] == "drawn"
    assert set(lane["stack"]["rows"]) == {0.0}
    assert lane["image"]["cells"] == lane["stack"]["under"]["cells"]
    assert all(value is not None for row in lane["image"]["cells"] for value in row)


def test_the_delta_lane_answers_the_same_before_and_after_the_pictures_are_laid_over_one_another(pair: Any) -> None:
    from test_figure_stack_cases import delta_spec

    name, keys = pair
    recorded = table()["pairs"][name]

    def exported() -> list[float | None]:
        picture = draw(figure(), delta_spec(keys), {"overlay": 200.0, "delta": 100.0})
        columns = ask("figure-export", {"spec": delta_spec(keys), "dataId": picture["dataId"]})["columns"]
        return next(column["values"] for column in columns if column["line"] == "delta")

    before = exported()
    stacked(stack_spec(keys))
    assert exported() == before == pytest.approx(numbers(recorded["delta"]["values"]), abs=1e-9)


# --- The rule -------------------------------------------------------------------------------------------------------


def test_a_height_is_faded_by_its_largest_delta_the_first_at_a_tie_and_by_the_cell_it_lies_in_with_none_inside() -> (
    None
):
    xs = np.array([100.0, 200.0, 300.0, 400.0, 500.0])
    values = np.array([1.0, -8.0, 8.0, np.nan, 2.0])
    of = {"log_cells": False, "log_rows": False}
    # Of the points inside (the low edge in, the high edge out): the largest |Δ|, the first at a tie.
    assert fade_point(xs, values, 100.0, 350.0, **of) == 1
    assert fade_point(xs, values, 250.0, 350.0, **of) == 2
    assert fade_point(xs, values, 100.0, 200.0, **of) == 0
    # None inside: the point whose cell holds the middle (210–230 is in 200 Hz's cell, 150 to 250).
    assert fade_point(xs, values, 210.0, 230.0, **of) == 1
    # No value there, or past the Δ's own cells: none.
    assert fade_point(xs, values, 390.0, 395.0, **of) == -1
    assert fade_point(xs, values, 600.0, 700.0, **of) == -1 and fade_point(xs, values, 10.0, 20.0, **of) == -1
    rows = fade_rows(xs, values, np.array([50.0, 150.0, 350.0, 450.0, 560.0]), **of)
    assert rows[0] == 0.0 and rows[1] == pytest.approx(-5 / 6) and math.isnan(rows[2]) and rows[3] == 0.0


def test_bands_fade_the_rows_between_their_own_edges() -> None:
    centres = np.array([250.0, 500.0, 1000.0, 2000.0])
    values = np.array([0.0, 6.0, -20.0, 0.0])
    edges = cell_edges(centres, True)
    assert fade_point(centres, values, 360.0, 380.0, log_cells=True, log_rows=True) == 1
    assert fade_point(centres, values, float(edges[2]) + 1, float(edges[2]) + 2, log_cells=True, log_rows=True) == 2
    rows = fade_rows(centres, values, np.array([360.0, 380.0, 900.0, 1100.0]), log_cells=True, log_rows=True)
    assert rows.tolist() == [0.5, 0.5, -1.0]


def test_the_fading_follows_the_two_levels_for_any_delta() -> None:
    rng = np.random.default_rng(11)
    for _ in range(200):
        count = int(rng.integers(8, 60))
        xs = np.sort(rng.uniform(30.0, 4000.0, count))
        values = rng.uniform(-15.0, 15.0, count)
        values[rng.random(count) < 0.1] = np.nan
        edges = np.sort(rng.uniform(20.0, 4200.0, int(rng.integers(3, 30))))
        rows = fade_rows(xs, values, edges, log_cells=False, log_rows=True)
        for row, strength in enumerate(rows.tolist()):
            at = fade_point(xs, values, float(edges[row]), float(edges[row + 1]), log_cells=False, log_rows=True)
            if at < 0:
                assert math.isnan(strength)
                continue
            inside = (xs >= edges[row]) & (xs < edges[row + 1]) & np.isfinite(values)
            if inside.any():
                assert abs(values[at]) == np.abs(values[inside]).max()
            delta = float(values[at])
            assert -1.0 <= strength <= 1.0
            assert (abs(strength) == 0.0) == (abs(delta) <= 3.0) and (abs(strength) == 1.0) == (abs(delta) >= 9.0)
            assert strength == 0.0 or (strength > 0) == (delta > 0)


def test_a_height_pressed_stands_in_the_band_the_delta_stands_out_in_and_a_faint_one_in_none(pair: Any) -> None:
    name, keys = pair
    recorded = table()["pairs"][name]
    lane = stacked(stack_spec(keys))

    def read(hz: float) -> dict[str, Any]:
        asked = {"figureId": lane["figureId"], "pictureId": lane["pictureId"], "requestNumber": 1}
        return ask("figure-read", {**asked, "pointer": {"lane": LANE, "x": 0.5, "y": hz, "scale": [1, 1]}})

    loud = read(3000.0)
    # The cell read is the compared recording's own (never a drawn one), and its height's band is the headline's.
    assert loud["status"] == "point" and (loud["line"], loud["role"]) == ("compare1", "compare1")
    assert loud["point"]["key"] == keys["compare-image"] and loud["point"]["y"] == 3000.0
    assert loud["point"]["band"] == recorded["headline"]["band"]
    lower = read(1000.0)["point"]["band"]
    assert lower["low"] < 1000.0 < lower["high"]
    assert "band" not in read(200.0)["point"]
    xs, values = np.array(recorded["delta"]["xs"]), np.array(numbers(recorded["delta"]["values"]), dtype=float)
    assert height_band(xs, values, 3000.0, 3000.0, log_cells=False, log_rows=False) == (2953.125, 3046.875)
    assert height_band(xs, values, 200.0, 200.0, log_cells=False, log_rows=False) is None


def test_a_drawn_row_that_stands_out_gives_its_band_wherever_in_the_row_it_is_pressed(pair: Any) -> None:
    """A low figure draws several frequencies in one row, coloured by the one with the largest |Δ|: a press anywhere in
    the row plays that one's band, and a press in a faint row plays none."""
    _, keys = pair
    lane = stacked(stack_spec(keys))
    edges, strengths = lane["image"]["rowEdges"], lane["stack"]["rows"]
    asked = {"figureId": lane["figureId"], "pictureId": lane["pictureId"], "requestNumber": 1}
    several = 0
    for low, high, strength in zip(edges[:-1], edges[1:], strengths, strict=True):
        bands = []
        for share in (0.05, 0.5, 0.95):
            pointer = {"lane": LANE, "x": 0.5, "y": low + share * (high - low), "scale": [1, 1]}
            point = ask("figure-read", {**asked, "pointer": pointer})["point"]
            bands.append(point.get("band"))
        assert bands[0] == bands[1] == bands[2]
        assert (bands[0] is None) == (not strength)
        several += bands[0] is not None
    assert several


def test_a_spectrum_the_rows_are_faded_by_that_was_let_go_is_named_to_be_asked_for_again(pair: Any) -> None:
    _, keys = pair
    STORE.drop(keys["compare-spectrum"])
    lane = stacked(stack_spec(keys))
    assert lane["stack"]["status"] == "waiting"
    assert {"key": keys["compare-spectrum"], "reason": "evicted"} in lane["members"]["shown"]["excluded"]


# --- Where they are not laid over one another: said, never drawn so ---------------------------------------------------


def _own(pair: str, name: str, signal: Any, n_fft: int = N_FFT, seconds: float = SECONDS) -> dict[str, str]:
    """The pair's keys with the compared recording's two answers made of ``signal`` instead."""
    keys = keys_of(pair)
    for kind, frame in (("spectrum", signal.welch(n_fft=n_fft)), ("image", signal.stft(n_fft=n_fft, hop_length=HOP))):
        data = stage_data(frame, dict(sv.stage_view(frame, seconds)), seconds)
        assert data is not None
        STORE.drop(keys[f"{name}-{kind}"])
        STORE.put(keys[f"{name}-{kind}"], data)
    return keys


def _status(spec: dict[str, Any]) -> str:
    lane = stacked(spec)
    assert "image" not in lane and "under" not in lane["stack"] and "rows" not in lane["stack"]
    return lane["stack"]["status"]


def test_recordings_of_other_lengths_are_not_laid_over_one_another(pair: Any) -> None:
    name, _ = pair
    samples = np.asarray(sound(name, True).data).reshape(-1)[: RATE // 2]
    keys = _own(name, "compare", wd.from_numpy(samples[None, :], sampling_rate=RATE), seconds=0.5)
    assert _status(stack_spec(keys)) == "other-length"


def test_recordings_of_other_sampling_rates_are_not_laid_over_one_another(pair: Any) -> None:
    name, _ = pair
    samples = np.asarray(sound(name, True).data).reshape(-1)[::2]
    keys = _own(name, "compare", wd.from_numpy(samples[None, :], sampling_rate=RATE // 2))
    # (Their Δ is of other points too: the Δ lane leaves it out for the same reason.)
    assert _status(stack_spec(keys)) == "other-axis"


def test_recordings_against_other_references_are_not_laid_over_one_another(pair: Any) -> None:
    name, keys = pair
    signal = sound(name, True)
    for kind, frame in (("spectrum", signal.welch(n_fft=N_FFT)), ("image", signal.stft(n_fft=N_FFT, hop_length=HOP))):
        data = stage_data(frame, dict(sv.stage_view(frame, SECONDS)), SECONDS)
        assert data is not None
        STORE.drop(keys[f"compare-{kind}"])
        STORE.put(keys[f"compare-{kind}"], type(data)(**{**data.__dict__, "calibration": ("Pa", 2e-5, "20 µPa")}))
    assert _status(stack_spec(keys)) == "other-reference"


def test_while_an_answer_is_on_its_way_nothing_is_decided_and_one_failed_says_so(pair: Any) -> None:
    _, keys = pair
    assert _status(stack_spec(keys, states={keys["compare-spectrum"]: "pending"})) == "waiting"
    assert _status(stack_spec(keys, states={keys["base-image"]: "pending"})) == "waiting"
    assert _status(stack_spec(keys, states={keys["compare-image"]: "failed"})) == "failed"
    assert _status(stack_spec(keys, states={keys["base-spectrum"]: "too-large"})) == "too-large"


def test_with_no_level_delta_over_frequency_nothing_is_faded(pair: Any) -> None:
    _, keys = pair
    # The Δ named is of the images themselves: no line over frequency.
    spec = stack_spec(keys)
    spec["lanes"][0]["fade"] = {"compare": keys["compare-image"], "base": [keys["base-image"]]}
    spec["keys"] = entries(keys["base-image"], keys["compare-image"])
    assert _status(spec) == "no-delta"


def test_against_a_base_group_the_fading_is_of_the_delta_from_its_median(pair: Any) -> None:
    name, keys = pair
    third = "stack-third-spectrum"
    louder = sound(name, False) * 2.0
    frame = louder.welch(n_fft=N_FFT)
    data = stage_data(frame, dict(sv.stage_view(frame, SECONDS)), SECONDS)
    assert data is not None
    STORE.put(third, data)
    try:
        group = [keys["base-spectrum"], third]
        lane = stacked(stack_spec(keys, base=group))
        lines = {
            "lanes": [
                {
                    "id": "delta",
                    "kind": "lines",
                    "lines": [
                        {
                            "id": "delta",
                            "of": {"delta": {"compare": keys["compare-spectrum"], "base": group}},
                            "role": "compare1",
                        }
                    ],
                }
            ],
            "keys": entries(keys["compare-spectrum"], *group),
        }
        picture = draw(figure(), lines, {"delta": 100.0})
        (column,) = ask("figure-export", {"spec": lines, "dataId": picture["dataId"]})["columns"]
        assert lane["stack"]["rows"] == expected_rows(
            {"xs": column["xs"], "values": column["values"]}, lane["image"]["rowEdges"]
        )
        # (The median of the base and one 6 dB louder is 3 dB over the base: 200 Hz is no longer within 3 dB.)
        assert any(value not in (0.0, None) for value in lane["stack"]["rows"])
    finally:
        STORE.drop(third)


# --- The declaration ------------------------------------------------------------------------------------------------


def test_only_an_image_lane_of_two_recordings_is_faded() -> None:
    keys = keys_of("differs")
    spec = stack_spec(keys)
    parse_spec(spec)
    one = {**spec, "lanes": [{**spec["lanes"][0], "lines": spec["lanes"][0]["lines"][:1]}]}
    with pytest.raises(SpecError, match="two recordings"):
        parse_spec(one)
    unfaded = {**spec, "lanes": [{key: value for key, value in spec["lanes"][0].items() if key != "fade"}]}
    with pytest.raises(SpecError, match="one recording's image"):
        parse_spec(unfaded)
    band = {**spec, "lanes": [{**spec["lanes"][0], "kind": "band"}]}
    with pytest.raises(SpecError, match="only an image lane"):
        parse_spec(band)
    unlisted = {**spec, "keys": spec["keys"][:2]}
    with pytest.raises(SpecError, match="no state and version"):
        parse_spec(unlisted)
