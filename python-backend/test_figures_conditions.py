"""Conditions (sets of recordings) compared: a line that is their mean with their spread, the Δ of two conditions' means
with its 95 % interval, and a condition's recordings read without being drawn (figures/spec.py ``mean``, ``meanDelta``,
``spread``, ``quiet``). The numbers are layer 1's (services/combine_ops.py, held to scipy's in test_combine_ops.py).
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import replace
from typing import Any

import numpy as np
import pytest

from figures.answers import Answer, LevelIdentity
from figures.service import FigureRequestError, FigureService
from figures.spec import SpecError, parse_spec
from figures.thinning import drawn_spread
from services import combine_ops
from tests.figure_stand_in import CombineOps

PA: LevelIdentity = ("Pa", 2e-5, "dB SPL")
XS = np.geomspace(20.0, 20000.0, 4000)
RNG = np.random.default_rng(3)


def _rows(level: float, count: int, xs: np.ndarray) -> list[np.ndarray]:
    return [level + RNG.normal(0, 1.5, xs.size) for _ in range(count)]


class _Source:
    def __init__(self, rows: Mapping[str, np.ndarray], xs: np.ndarray, x_kind: str = "frequency") -> None:
        self.held = {
            key: Answer(key, "v", xs, values, PA, "ax", "level", "log", (20.0, 20000.0), 1, x_kind=x_kind)  # type: ignore[arg-type]
            for key, values in rows.items()
        }

    def answer(self, key: str) -> Answer | None:
        return self.held.get(key)


def _figure(rows: Mapping[str, np.ndarray], xs: np.ndarray = XS, x_kind: str = "frequency") -> FigureService:
    return FigureService(_Source(rows, xs, x_kind), CombineOps())


def _spec(lanes: list[list[dict[str, Any]]], keys: list[str], **states: str) -> dict[str, Any]:
    return {
        "lanes": [{"id": f"lane{at}", "kind": "lines", "lines": lines} for at, lines in enumerate(lanes)],
        "keys": [{"key": key, "state": states.get(key, "usable"), "version": "v"} for key in keys],
    }


def _draw(service: FigureService, spec: dict[str, Any], width: float = 400) -> dict[str, Any]:
    return service.draw(
        {"figureId": "f", "generation": 1, "requestNumber": 1, "spec": spec, "width": width, "height": 300}
    )


def _named(service: FigureService, picture: dict[str, Any], lane: str, line: str, x: float) -> dict[str, Any]:
    return service.read(
        {
            "figureId": "f",
            "pictureId": picture["pictureId"],
            "requestNumber": 1,
            "name": {"lane": lane, "line": line, "x": x},
        }
    )


def _two(base: list[str], compare: list[str]) -> list[list[dict[str, Any]]]:
    return [
        [
            {"id": "base", "of": {"mean": base}, "role": "base", "spread": True},
            {"id": "compare1", "of": {"mean": compare}, "role": "compare1", "spread": True},
        ],
        [{"id": "delta", "of": {"meanDelta": {"compare": compare, "base": base}}, "role": "compare1"}],
    ]


def _conditions(xs: np.ndarray, a: int = 3, b: int = 5) -> dict[str, np.ndarray]:
    return {f"a{n}": row for n, row in enumerate(_rows(50, a, xs))} | {
        f"b{n}": row for n, row in enumerate(_rows(56, b, xs))
    }


def test_a_read_says_the_mean_its_spread_and_the_interval_of_the_difference_at_full_resolution() -> None:
    rows = _conditions(XS)
    base, compare = [key for key in rows if key[0] == "a"], [key for key in rows if key[0] == "b"]
    service = _figure(rows)
    picture = _draw(service, _spec(_two(base, compare), list(rows)))
    at = 1234
    ours, theirs = [rows[key] for key in compare], [rows[key] for key in base]
    got = _named(service, picture, "lane0", "compare1", float(XS[at]))["point"]
    assert got["index"] == at and got["value"] == pytest.approx(np.mean([row[at] for row in ours]))
    assert (got["low"], got["high"]) == (min(row[at] for row in ours), max(row[at] for row in ours))
    delta = _named(service, picture, "lane1", "delta", float(XS[at]))["point"]
    interval = combine_ops.mean_difference_interval(ours, theirs)
    assert interval is not None
    assert delta["value"] == pytest.approx(np.mean(ours, axis=0)[at] - np.mean(theirs, axis=0)[at])
    assert (delta["low"], delta["high"]) == (interval[0][at], interval[1][at])


def test_the_drawn_spread_holds_every_recordings_extremes_and_is_thinned() -> None:
    rows = _conditions(XS)
    rows["b2"][777] = 91.0
    keys = [key for key in rows if key[0] == "b"]
    line = {"id": "c", "of": {"mean": keys}, "role": "compare1", "spread": True}
    picture = _draw(_figure(rows), _spec([[line]], keys))
    spread = picture["lanes"][0]["lines"][0]["spread"]
    assert len(spread["xs"]) == len(spread["low"]) == len(spread["high"]) <= 804
    assert max(spread["high"]) == 91.0 and min(spread["low"]) == min(rows[key].min() for key in keys)
    assert spread["xs"] == sorted(spread["xs"]) and spread["xs"][-1] == XS[-1]
    assert picture["lanes"][0]["range"]["y"][1] >= 91.0, "the axis takes the spread in"


@pytest.mark.parametrize("log", [False, True])
def test_every_point_lies_inside_the_band_as_drawn_at_its_own_place(log: bool) -> None:
    low, high = np.sort(RNG.normal(0, 5, (2, XS.size)), axis=0)
    high[[1001, 3001]] = 60.0
    for width in (3, 200, 900):
        (xs, lows), (_, highs) = (
            edge.wire_points() for edge in drawn_spread(XS, low, high, (20.0, 20000.0), width, log)
        )
        across = np.log if log else np.asarray
        at, drawn_at = across(XS), across(np.asarray(xs))
        assert (np.interp(at, drawn_at, np.asarray(highs, float)) >= high - 1e-9).all()
        assert (np.interp(at, drawn_at, np.asarray(lows, float)) <= low + 1e-9).all()


@pytest.mark.parametrize("log", [False, True])
def test_a_place_without_a_value_is_a_gap_in_the_drawn_spread_however_dense_its_neighbours(log: bool) -> None:
    low, high = np.full(XS.size, 10.0), np.full(XS.size, 20.0)
    low[2001] = high[2001] = np.nan
    edges = [edge.wire_points() for edge in drawn_spread(XS, low, high, (20.0, 20000.0), 200, log)]
    for xs, values in edges:
        gaps = [at for at, value in enumerate(values) if value is None]
        assert [xs[at] for at in gaps] == [XS[2001]]
        assert xs[gaps[0] + 1] == XS[2002], "the band goes on right after it"


def test_bands_have_a_pair_a_bar() -> None:
    xs = np.array([100.0, 125.0, 160.0, 200.0])
    rows = _conditions(xs)
    base, compare = [key for key in rows if key[0] == "a"], [key for key in rows if key[0] == "b"]
    picture = _draw(_figure(rows, xs, "band"), _spec(_two(base, compare), list(rows)))
    for lane in picture["lanes"]:
        for line in lane["lines"]:
            assert len(line["edges"]) == 5 and line["spread"]["xs"] == line["xs"]


def test_a_difference_of_conditions_names_no_point_of_its_own_accord() -> None:
    rows = _conditions(XS)
    base, compare = [key for key in rows if key[0] == "a"], [key for key in rows if key[0] == "b"]
    assert _draw(_figure(rows), _spec(_two(base, compare), list(rows)))["headlines"] == []


@pytest.mark.parametrize(
    ("base", "compare"), [(["a0"], ["b0", "b1"]), (["a0", "a1"], ["b0"]), (["a0", "a1"], ["a1", "b0"])]
)
def test_there_is_no_interval_of_one_recording_or_of_conditions_that_share_one(
    base: list[str], compare: list[str]
) -> None:
    rows = _conditions(XS)
    keys = list(dict.fromkeys((*base, *compare)))
    service = _figure(rows)
    picture = _draw(service, _spec(_two(base, compare), keys))
    assert "spread" not in picture["lanes"][1]["lines"][0]
    point = _named(service, picture, "lane1", "delta", float(XS[10]))["point"]
    assert "low" not in point and "high" not in point
    assert point["value"] == pytest.approx(
        np.mean([rows[key][10] for key in compare]) - np.mean([rows[key][10] for key in base])
    )


def test_a_wide_interval_does_not_flatten_the_difference() -> None:
    """Of two recordings 40 dB apart the interval is hundreds of dB wide: the axis takes 30 dB of it."""
    rows = {"a0": np.full(XS.size, 30.0), "a1": np.full(XS.size, 70.0), "b0": np.full(XS.size, 52.0)}
    rows["b1"] = rows["b0"] + 1
    picture = _draw(_figure(rows), _spec(_two(["a0", "a1"], ["b0", "b1"]), list(rows)))
    low, high = picture["lanes"][1]["range"]["y"]
    assert -low == high and 30 <= high <= 40


def test_a_silent_recording_leaves_the_condition_without_a_value_there() -> None:
    rows = _conditions(XS)
    rows["b1"][500] = -300.0
    base, compare = [key for key in rows if key[0] == "a"], [key for key in rows if key[0] == "b"]
    service = _figure(rows)
    picture = _draw(service, _spec(_two(base, compare), list(rows)))
    for lane, line in (("lane0", "compare1"), ("lane1", "delta")):
        assert _named(service, picture, lane, line, float(XS[500])).get("point", {}).get("index") != 500


def test_a_quiet_recording_is_read_and_says_it_is_not_drawn() -> None:
    rows = _conditions(XS)
    rows["b3"] = rows["b3"] + 20
    keys = [key for key in rows if key[0] == "b"]
    lines = [{"id": key, "of": {"key": key}, "role": "compare1", "quiet": True} for key in keys]
    lines.append({"id": "c", "of": {"mean": keys}, "role": "compare1", "spread": True})
    service = _figure(rows)
    picture = _draw(service, _spec([lines], keys))
    drawn = picture["lanes"][0]["lines"]
    assert [line.get("quiet", False) for line in drawn] == [True] * len(keys) + [False]
    got = service.read(
        {
            "figureId": "f",
            "pictureId": picture["pictureId"],
            "requestNumber": 1,
            "pointer": {"lane": "lane0", "x": float(XS[900]), "y": float(rows["b3"][900]), "scale": [58.0, 1000.0]},
        }
    )
    assert got["line"] == "b3" and got["point"]["key"] == "b3"


def test_of_two_quiet_recordings_near_the_pointer_the_nearer_is_read() -> None:
    keys = ["a0", "a1", "a2"]
    rows = {key: np.full(XS.size, level) for key, level in zip(keys, (51.0, 50.0, 70.0), strict=True)}
    lines: list[dict[str, Any]] = [{"id": key, "of": {"key": key}, "quiet": True} for key in keys]
    lines.append({"id": "base", "of": {"mean": keys}, "role": "base", "spread": True})
    service = _figure(rows)
    picture = _draw(service, _spec([lines], keys))
    # 5 px a dB: a0 is 5 px away and first in the list, a1 is under the pointer.
    pointer = {"lane": "lane0", "x": float(XS[900]), "y": 50.0, "scale": [58.0, 5.0]}
    got = service.read({"figureId": "f", "pictureId": picture["pictureId"], "requestNumber": 1, "pointer": pointer})
    assert got["line"] == "a1"


@pytest.mark.parametrize("quiet", [True, False])
def test_the_median_that_is_one_of_its_recordings_is_read_as_the_median(quiet: bool) -> None:
    keys = ["a0", "a1", "a2"]
    rows = {key: np.full(XS.size, 50.0 + 10 * at) for at, key in enumerate(keys)}
    lines: list[dict[str, Any]] = [
        {"id": key, "of": {"key": key}, **({"quiet": True} if quiet else {})} for key in keys
    ]
    lines.append({"id": "base", "of": {"median": keys}, "role": "base", "spread": True})
    service = _figure(rows)
    picture = _draw(service, _spec([lines], keys))
    where = {"lane": "lane0", "x": float(XS[900]), "scale": [58.0, 5.0]}
    ask = {"figureId": "f", "pictureId": picture["pictureId"], "requestNumber": 1}
    on = service.read({**ask, "pointer": {**where, "y": 60.0}})
    assert on["line"] == "base" and (on["point"]["low"], on["point"]["high"]) == (50.0, 70.0)
    assert service.read({**ask, "pointer": {**where, "y": 69.0}})["line"] == "a2"


def test_a_condition_waits_for_its_recordings_on_their_way() -> None:
    rows = _conditions(XS)
    base, compare = [key for key in rows if key[0] == "a"], [key for key in rows if key[0] == "b"]
    picture = _draw(_figure(rows), _spec(_two(base, compare), list(rows), b1="pending"))
    drawn = {line["line"]: line["drawn"] for line in picture["members"]["lines"]}
    assert drawn == {"base": True, "compare1": False, "delta": False}


def test_a_failed_recording_is_left_out_and_counted() -> None:
    rows = _conditions(XS)
    base, compare = [key for key in rows if key[0] == "a"], [key for key in rows if key[0] == "b"]
    service = _figure(rows)
    picture = _draw(service, _spec(_two(base, compare), list(rows), b1="failed"))
    line = next(item for item in picture["members"]["lines"] if item["line"] == "compare1")
    assert line["used"] == ["b0", "b2", "b3", "b4"] and line["excluded"] == [{"key": "b1", "reason": "failed"}]
    got = _named(service, picture, "lane0", "compare1", float(XS[5]))["point"]
    assert got["value"] == pytest.approx(np.mean([rows[key][5] for key in ("b0", "b2", "b3", "b4")]))


def test_a_medians_spread_leaves_the_median_as_it_is() -> None:
    rows = _conditions(XS)
    keys = [key for key in rows if key[0] == "b"]
    service = _figure(rows)
    line = {"id": "base", "of": {"median": keys}, "role": "base", "spread": True}
    point = _named(service, _draw(service, _spec([[line]], keys)), "lane0", "base", float(XS[70]))["point"]
    column = [rows[key][70] for key in keys]
    assert (point["value"], point["low"], point["high"]) == (np.median(column), min(column), max(column))


def test_a_means_interval_is_read_and_exported_as_one_and_the_delta_is_taken_from_that_mean() -> None:
    rows = _conditions(XS)
    keys = [key for key in rows if key[0] == "b"]
    line = {"id": "base", "of": {"mean": keys}, "role": "base", "interval": True}
    delta = {"id": "delta", "of": {"delta": {"compare": "a0", "base": keys, "of": "mean"}}, "role": "delta"}
    service, spec = _figure(rows), _spec([[line], [delta]], ["a0", *keys])
    picture = _draw(service, spec)
    group = [rows[key] for key in keys]
    interval = combine_ops.mean_interval(group)
    assert interval is not None
    point = _named(service, picture, "lane0", "base", float(XS[70]))["point"]
    assert point["value"] == np.mean(group, axis=0)[70] and point["interval"] is True
    assert (point["low"], point["high"]) == (interval[0][70], interval[1][70])
    read = _named(service, picture, "lane1", "delta", float(XS[70]))["point"]
    assert read["value"] == pytest.approx(rows["a0"][70] - np.mean(group, axis=0)[70]) and "low" not in read
    base, taken = service.export({"spec": spec, "dataId": picture["dataId"]})["columns"]
    assert base["interval"] is True and "interval" not in taken
    np.testing.assert_allclose(base["low"], interval[0])


def test_two_recordings_far_apart_do_not_flatten_the_axis_by_their_interval() -> None:
    rows = {"a": np.full(XS.size, -60.0), "b": np.full(XS.size, -30.0)}
    line = {"id": "base", "of": {"mean": ["a", "b"]}, "role": "base", "interval": True}
    low, high = _draw(_figure(rows), _spec([[line]], ["a", "b"]))["lanes"][0]["range"]["y"]
    assert -90 <= low < -45 < high <= 0, "the interval itself is ±190 dB"


def test_an_interval_of_plain_numbers_takes_the_axis_no_further_than_the_recordings() -> None:
    rows = {"a": np.full(XS.size, 0.1), "b": np.full(XS.size, 0.2)}
    source = _Source(rows, XS, "time")
    source.held = {key: replace(answer, quantity="value") for key, answer in source.held.items()}
    service = FigureService(source, CombineOps())
    ranges = []
    for band in ("spread", "interval"):
        line = {"id": "base", "of": {"mean": ["a", "b"]}, "role": "base", band: True}
        ranges.append(_draw(service, _spec([[line]], ["a", "b"]))["lanes"][0]["range"]["y"])
    assert ranges[0] == ranges[1] and ranges[1][0] >= 0, "the interval itself is -0.49 to 0.79"


def test_the_export_writes_the_spread_and_the_interval_unthinned() -> None:
    rows = _conditions(XS)
    base, compare = [key for key in rows if key[0] == "a"], [key for key in rows if key[0] == "b"]
    service, spec = _figure(rows), _spec(_two(base, compare), list(rows))
    out = service.export({"spec": spec, "dataId": _draw(service, spec)["dataId"]})
    for column in out["columns"]:
        assert len(column["low"]) == len(column["high"]) == len(column["values"]) == XS.size
        ends = zip(column["low"], column["values"], column["high"], strict=True)
        assert all(low <= value <= high for low, value, high in ends)


@pytest.mark.parametrize(
    "line",
    [
        {"id": "x", "of": {"key": "a0"}, "spread": True},
        {"id": "x", "of": {"mean": ["a0"]}, "quiet": True},
        {"id": "x", "of": {"mean": ["a0"]}, "spread": True, "interval": True},
        {"id": "x", "of": {"median": ["a0"]}, "interval": True},
        {"id": "x", "of": {"delta": {"compare": "a0", "base": ["a0"], "of": "best"}}},
        {"id": "x", "of": {"mean": []}},
        {"id": "x", "of": {"meanDelta": {"compare": ["a0"]}}},
        {"id": "x", "of": {"key": "a0"}, "role": "base"},
    ],
)
def test_a_spec_that_says_it_otherwise_is_refused(line: dict[str, Any]) -> None:
    rows = _conditions(XS)
    with pytest.raises(FigureRequestError):
        _draw(_figure(rows), _spec([[line]], ["a0"]))


def test_a_line_read_beside_another_says_both_values_at_one_place_and_none_where_the_other_has_none() -> None:
    now, then = _rows(50, 2, XS)
    then[40] = np.nan
    service = _figure({"now": now, "then": then})
    lines = [{"id": "held", "of": {"key": "then"}, "beside": "cursor"}, {"id": "cursor", "of": {"key": "now"}}]
    picture = _draw(service, _spec([lines], ["now", "then"]))

    def read(line: str, key: str, at: int) -> dict[str, Any]:
        name = {"lane": "lane0", "line": line, "key": key, "x": float(XS[at])}
        return service.read({"figureId": "f", "pictureId": picture["pictureId"], "requestNumber": 1, "name": name})[
            "point"
        ]

    held = read("held", "then", 1234)
    assert (held["value"], held["beside"]) == (then[1234], {"line": "cursor", "value": now[1234]})
    cursor = read("cursor", "now", 1234)
    assert (cursor["value"], cursor["beside"]) == (now[1234], {"line": "held", "value": then[1234]})
    assert "beside" not in read("cursor", "now", 40)


@pytest.mark.parametrize("beside", ["held", "elsewhere", 3])
def test_a_line_is_read_beside_another_key_line_of_its_lane_only(beside: object) -> None:
    lines = [{"id": "held", "of": {"key": "a"}, "beside": beside}, {"id": "cursor", "of": {"key": "b"}}]
    with pytest.raises(SpecError, match="beside"):
        parse_spec(_spec([lines], ["a", "b"]))
