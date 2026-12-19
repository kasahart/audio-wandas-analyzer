"""The frequency axis setting (issue #879): one display setting, log or linear, for every figure's frequency axis.
The spec carries it (``frequencyScale``, figures/spec.py) and the figure service applies it in one place
(figures/answers.py ``on_frequency_axis``) to every answer over frequency: a spectrum's line and a spectrogram's rows.
Every rule file then follows the answer's scale (thinning, cell edges, picking, ranges), so the picture is drawn on
the setting whatever scale the answer was kept with. 1/N-octave bands stay on their log axis, and an axis that is not
a frequency keeps its own.
"""

from __future__ import annotations

from dataclasses import replace
from typing import Any

import numpy as np
import pytest

from figures.answers import Answer, ImageAnswer, on_frequency_axis
from figures.service import FigureService
from figures.spec import SpecError, parse_spec
from transport.figure_answers import CombineOps

FS: tuple[str, float, str] = ("FS", 1.0, "dBFS")
XS = np.linspace(0.0, 8000.0, 1025)


def _line(key: str, scale: str = "log", x_kind: str = "frequency") -> Answer:
    low = 20.0 if scale == "log" else 0.0
    values = np.full(XS.size, -40.0)
    values[400] = -10.0
    return Answer(key, key, XS, values, FS, "ax", "level", scale, (low, 8000.0), values.nbytes * 2, x_kind=x_kind)  # type: ignore[arg-type]


def _image(key: str, scale: str = "linear") -> ImageAnswer:
    xs = np.arange(0.0, 1.0, 0.1)
    ys = np.linspace(0.0, 8000.0, 65)
    values = np.full((ys.size, xs.size), -60.0)
    return ImageAnswer(
        key=key,
        version=key,
        xs=xs,
        ys=ys,
        values=values,
        identity=FS,
        axis="spectrogram",
        quantity="level",
        x_limits=(float(xs[0]), float(xs[-1])),
        y_limits=(0.0 if scale == "linear" else 20.0, 8000.0),
        nbytes=int(values.nbytes),
        y_scale=scale,
    )


class Source:
    def __init__(self, answers: dict[str, Any]) -> None:
        self.answers = answers

    def answer(self, key: str) -> Any:
        return self.answers.get(key)


def _spec(kind: str, keys: list[str], scale: str | None) -> dict[str, Any]:
    lines = [{"id": key, "of": {"key": key}} for key in keys]
    lanes = (
        [{"id": "lines", "kind": "lines", "lines": lines}]
        if kind == "lines"
        else [{"id": key, "kind": "image", "lines": [line]} for key, line in zip(keys, lines, strict=True)]
    )
    return {
        "lanes": lanes,
        "keys": [{"key": key, "state": "usable", "version": key} for key in keys],
        **({"frequencyScale": scale} if scale is not None else {}),
    }


def _draw(answers: dict[str, Any], spec: dict[str, Any]) -> dict[str, Any]:
    service = FigureService(Source(answers), CombineOps())
    heights = [{"lane": lane["id"], "height": 120} for lane in spec["lanes"] if lane["kind"] == "image"]
    picture = service.draw(
        {
            "figureId": "f",
            "generation": 1,
            "requestNumber": 1,
            "spec": spec,
            "width": 600,
            "height": 240,
            **({"laneHeights": heights} if heights else {}),
        }
    )
    assert picture["status"] == "picture", picture
    return picture


@pytest.mark.parametrize("kept", ["log", "linear"])
@pytest.mark.parametrize("setting", ["log", "linear"])
def test_a_spectrum_is_drawn_on_the_setting_whatever_scale_it_was_kept_with(kept: str, setting: str) -> None:
    picture = _draw({"a": _line("a", kept)}, _spec("lines", ["a"], setting))
    (lane,) = picture["lanes"]
    assert lane["axis"]["xScale"] == setting
    # Nothing specified: a log axis starts at 20 Hz, a linear one at 0 Hz; both end at the Nyquist frequency.
    assert lane["range"]["x"] == pytest.approx([20.0 if setting == "log" else 0.0, 8000.0])


@pytest.mark.parametrize("kept", ["log", "linear"])
@pytest.mark.parametrize("setting", ["log", "linear"])
def test_a_spectrogram_s_rows_are_drawn_on_the_setting(kept: str, setting: str) -> None:
    picture = _draw({"s": _image("s", kept)}, _spec("image", ["s"], setting))
    (lane,) = picture["lanes"]
    assert lane["axis"]["yScale"] == setting
    assert lane["range"]["y"][0] == pytest.approx(20.0 if setting == "log" else 0.0)


def test_a_low_rate_recording_s_log_axis_spans_two_decades_under_its_nyquist_frequency() -> None:
    # A 10 Hz-rate CSV: Nyquist 5 Hz is under the log axis's usual 20 Hz start, so the axis is 0.05–5 Hz, never [20, 5].
    low_rate = Answer(
        "c",
        "c",
        np.linspace(0.0, 5.0, 33),
        np.full(33, -40.0),
        FS,
        "ax",
        "level",
        "linear",
        (0.0, 5.0),
        528,
        x_kind="frequency",
    )
    assert on_frequency_axis(low_rate, "log").x_limits == pytest.approx((0.05, 5.0))  # type: ignore[union-attr]
    picture = _draw({"c": low_rate}, _spec("lines", ["c"], "log"))
    low, high = picture["lanes"][0]["range"]["x"]
    assert 0 < low < high <= 5.0


def test_without_the_setting_each_answer_keeps_its_own_scale() -> None:
    lines = _draw({"a": _line("a", "linear")}, _spec("lines", ["a"], None))
    image = _draw({"s": _image("s", "log")}, _spec("image", ["s"], None))
    assert lines["lanes"][0]["axis"]["xScale"] == "linear"
    assert image["lanes"][0]["axis"]["yScale"] == "log"


def test_octave_bands_and_other_axes_are_not_changed_by_the_setting() -> None:
    bands = _line("b", "log", x_kind="band")
    quefrency = _line("q", "linear", x_kind="quefrency")
    assert on_frequency_axis(bands, "linear") is bands
    assert on_frequency_axis(quefrency, "log") is quefrency
    assert on_frequency_axis(None, "log") is None


def test_the_long_term_trend_s_band_rows_stay_on_their_log_axis() -> None:
    # The trend's heatmap (an image over recordings, services/summary_trend.py) has one row per 1/3-octave band:
    # on a linear axis its low bands would be squeezed into a few pixels at the bottom (R18).
    centres = 1000.0 * 2.0 ** (np.arange(-10, 11) / 3)
    half_band = 10 ** (0.15 / 3)
    trend = replace(
        _image("t", "log"),
        ys=centres,
        values=np.full((centres.size, 10), -60.0),
        y_limits=(float(centres[0] / half_band), float(centres[-1] * half_band)),
        x_kind="date",
    )
    assert on_frequency_axis(trend, "linear") is trend
    picture = _draw({"t": trend}, _spec("image", ["t"], "linear"))
    assert picture["lanes"][0]["axis"]["yScale"] == "log"


def test_the_setting_changes_the_axis_only_never_the_values() -> None:
    kept = _line("a", "log")
    drawn = on_frequency_axis(kept, "linear")
    assert isinstance(drawn, Answer)
    assert drawn.xs is kept.xs and drawn.values is kept.values
    assert (drawn.x_scale, drawn.x_limits) == ("linear", (0.0, 8000.0))


def test_a_spec_with_another_frequency_scale_is_refused() -> None:
    with pytest.raises(SpecError, match="frequencyScale"):
        parse_spec(_spec("lines", ["a"], "mel"))


@pytest.mark.parametrize("kind", ["lines", "image"])
def test_a_range_from_0_hz_drawn_on_a_log_axis_starts_at_the_axis_s_own_low_end(kind: str) -> None:
    """A range typed or zoomed from 0 Hz on a linear axis (or a row zoomed with its low edge kept) has no place on a
    log axis: the 0 counts as not specified, the high end is kept (R18)."""
    if kind == "lines":
        spec, view = _spec("lines", ["a"], "log"), {"x": [0.0, 4000.0], "lanes": []}
        answers: dict[str, Any] = {"a": _line("a", "linear")}
    else:
        spec, view = _spec("image", ["s"], "log"), {"lanes": [{"lane": "s", "y": [0.0, 4000.0]}]}
        answers = {"s": _image("s", "linear")}
    service = FigureService(Source(answers), CombineOps())
    heights = [{"lane": "s", "height": 120}] if kind == "image" else []
    picture = service.draw(
        {
            "figureId": "f",
            "generation": 1,
            "requestNumber": 1,
            "spec": spec,
            "view": view,
            "width": 600,
            "height": 240,
            **({"laneHeights": heights} if heights else {}),
        }
    )
    assert picture["status"] == "picture", picture
    (lane,) = picture["lanes"]
    ends = lane["range"]["x" if kind == "lines" else "y"]
    assert ends == pytest.approx([20.0, 4000.0])


@pytest.mark.parametrize("scale", ["log", "linear"])
def test_the_band_listened_to_is_a_line_across_a_spectrogram_at_each_edge_inside_its_range(scale: str) -> None:
    spec = _spec("image", ["a"], scale)
    spec["lanes"][0]["listen"] = {"low": 1000.0, "high": 3000.0}
    (lane,) = _draw({"a": _image("a", scale)}, spec)["lanes"]
    assert [(guide["axis"], guide["id"], guide["at"]) for guide in lane["guides"]] == [
        ("y", "listen:low", 1000.0),
        ("y", "listen:high", 3000.0),
    ]
    # An edge past the frequencies shown (the top is 8 kHz) is not drawn; with no band there is no line.
    spec["lanes"][0]["listen"] = {"low": 1000.0, "high": 9000.0}
    (lane,) = _draw({"a": _image("a", scale)}, spec)["lanes"]
    assert [guide["id"] for guide in lane["guides"]] == ["listen:low"]
    (lane,) = _draw({"a": _image("a", scale)}, _spec("image", ["a"], scale))["lanes"]
    assert lane["guides"] == []


def test_the_band_listened_to_is_no_line_on_an_image_whose_axis_up_is_not_frequency() -> None:
    spec = _spec("image", ["a"], None)
    spec["lanes"][0]["listen"] = {"low": 1.0, "high": 3.0}
    image = replace(_image("a"), y_kind="bark", ys=np.linspace(0.0, 24.0, 65), y_limits=(0.0, 24.0))
    (lane,) = _draw({"a": image}, spec)["lanes"]
    assert lane["guides"] == []
