"""The cursor spectrum's peak marks and harmonic lines: wandas finds the peaks (services), the figure service places
the marks and the lines (figures/service.py ``_line_guides``), and neither is read."""

from __future__ import annotations

import itertools
import math
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile as sf

from figures.spec import SpecError, parse_spec
from services.analysis_engine import AnalysisEngine
from services.analysis_service import PEAK_COUNT, AnalysisService, spectral_peaks
from services.answer_store import STORE
from services.tracks_answers import LineData
from transport.command_dispatch import dispatch, validate_request

RATE = 8000
#: 512 samples a window: a bin every 15.625 Hz, so each tone is on a bin (250 Hz is bin 16).
STFT = {"nFft": 512, "overlapPercent": 75, "window": "hann"}
BIN_HZ = RATE / 512
#: A 250 Hz tone and two of its harmonics; the second channel has one tone, off the first's.
TONES = ([(250.0, 0.3), (500.0, 0.1), (750.0, 0.05)], [(1000.0, 0.2)])
_FIGURES = itertools.count()


@pytest.fixture(autouse=True)
def _empty_store() -> Any:
    STORE.clear()
    yield
    STORE.clear()


def _sound(folder: Path) -> str:
    time = np.arange(RATE * 2) / RATE
    # Over a noise floor (the same on every run), as a recording has: the floor's own bumps are no peak marked.
    noise = np.random.default_rng(7).normal(0.0, 1e-4, (len(TONES), time.size))
    tones_and_noise = zip(TONES, noise, strict=True)
    rows = [sum((a * np.sin(2 * math.pi * hz * time) for hz, a in tones), row) for tones, row in tones_and_noise]
    path = folder / "tones.wav"
    sf.write(path, np.stack(rows, axis=1), RATE, subtype="FLOAT")
    return str(path)


def _ask(command: str, **payload: Any) -> dict[str, Any]:
    return dict(dispatch(validate_request({"cmd": command, "requestId": "r", **payload}), None))  # type: ignore[arg-type]


def _draw(keys: list[str], view: dict[str, Any] | None = None, **lane: Any) -> list[dict[str, Any]]:
    """The guides of the one lane of ``keys``' lines (a line's id is its channel: ``ch0``, ``ch1``)."""
    return _drawn_lane(keys, view, **lane)["guides"]


def _drawn_lane(keys: list[str], view: dict[str, Any] | None = None, **lane: Any) -> dict[str, Any]:
    """The one lane of ``keys``' lines as the picture draws it."""
    lines = [{"id": f"ch{at}", "of": {"key": key}} for at, key in enumerate(keys)]
    figure = f"harmonic-guides-{next(_FIGURES)}"
    try:
        picture = _ask(
            "figure-draw",
            figureId=figure,
            generation=1,
            requestNumber=1,
            spec={
                "lanes": [{"id": "spectrum", "kind": "lines", "lines": lines, **lane}],
                "keys": [{"key": key, "state": "usable", "version": key} for key in keys],
            },
            width=900,
            height=160,
            view=view,
            selection=None,
        )
    finally:
        _ask("figure-release", figureId=figure)
    assert picture["status"] == "picture", picture
    return picture["lanes"][0]


def _keys(folder: Path, **more: Any) -> list[str]:
    service = AnalysisService(AnalysisEngine())
    found = service.cursor_answers(_sound(folder), cursor_norm=0.5, scale="linear", stft_options=STFT, **more)
    return [channel["key"] for channel in found["channels"]]


def _harmonics(guides: list[dict[str, Any]]) -> dict[str, float]:
    return {guide["id"]: guide["at"] for guide in guides if guide["id"].startswith("harmonic:")}


def test_wandas_peaks_of_a_cursor_line_are_its_tones_and_nothing_of_its_floor(tmp_path: Path) -> None:
    keys = _keys(tmp_path)
    kept = [STORE.get(key) for key in keys]
    assert all(isinstance(line, LineData) for line in kept)

    assert [[float(line.xs[at]) for at in line.peaks] for line in kept] == [[250.0, 500.0, 750.0], [1000.0]]  # type: ignore[union-attr]


def test_the_peaks_marked_are_the_highest_few_lowest_first() -> None:
    freqs = np.arange(257) * BIN_HZ
    levels = np.full(257, -100.0)
    tones = list(range(10, 250, 20))
    # Twelve tones, each one a little higher than the one under it.
    for rank, at in enumerate(tones):
        levels[at] = -40.0 + rank

    assert spectral_peaks(levels, freqs) == tuple(tones[-PEAK_COUNT:])
    assert spectral_peaks(levels[:2], freqs[:2]) == ()


def test_a_bin_under_the_silent_floor_is_no_peak() -> None:
    # Most of the spectrum is silent (a stop band, floored at -300 dB) with numerical residue 35 dB over it, still
    # under the floor nothing is drawn or read below; the tones are over a floor at -90 dB.
    freqs = np.arange(257) * BIN_HZ
    levels = np.full(257, -300.0)
    levels[150:250:10] = -265.0
    levels[:100] = -90.0
    levels[[20, 60]] = -30.0

    assert spectral_peaks(levels, freqs) == (20, 60)
    assert spectral_peaks(np.full(257, -300.0), freqs) == ()
    # A pure tone with no noise: every other bin is silent, and the tone is still its peak (with its window's
    # skirt beside it, as a periodic Hann window leaves).
    tone = np.full(257, -300.0)
    tone[[15, 16, 17]] = [-36.0, -30.0, -36.0]
    assert spectral_peaks(tone, freqs) == (16,)


def test_bands_have_no_peak(tmp_path: Path) -> None:
    keys = _keys(tmp_path, bands_per_octave=3)

    assert [STORE.get(key).peaks for key in keys] == [(), ()]  # type: ignore[union-attr]
    assert _draw(keys) == []


def test_each_peak_of_each_line_is_marked_at_its_point(tmp_path: Path) -> None:
    keys = _keys(tmp_path)
    line = STORE.get(keys[0])
    assert isinstance(line, LineData)

    guides = _draw(keys)

    assert [(guide["id"], guide["line"], guide["at"]) for guide in guides] == [
        ("peak:ch0:1", "ch0", 250.0),
        ("peak:ch0:2", "ch0", 500.0),
        ("peak:ch0:3", "ch0", 750.0),
        ("peak:ch1:1", "ch1", 1000.0),
    ]
    assert all(guide["axis"] == "x" for guide in guides)
    # A mark is at the line's own value of that bin.
    assert guides[0]["up"] == pytest.approx(float(line.values[16]))


def test_a_harmonic_line_is_at_each_whole_multiple_of_the_place_asked(tmp_path: Path) -> None:
    keys = _keys(tmp_path)

    guides = _draw(keys, harmonics={"line": "ch0", "at": 250.0})

    assert _harmonics(guides) == {f"harmonic:{multiple}": 250.0 * multiple for multiple in range(1, 11)}
    # Each says the line it is of, and none is at a point (no ``up``): it is drawn down the lane.
    assert all(guide["line"] == "ch0" and "up" not in guide for guide in guides if guide["id"].startswith("harmonic:"))


def test_multiples_past_the_axis_s_end_have_no_line(tmp_path: Path) -> None:
    keys = _keys(tmp_path)

    # The place asked is taken as it is (no peak of this line is at 1010 Hz); the axis ends at 4000 Hz.
    found = _harmonics(_draw(keys, harmonics={"line": "ch0", "at": 1010.0}))

    assert found == {f"harmonic:{multiple}": 1010.0 * multiple for multiple in range(1, 4)}


def test_marks_and_lines_outside_the_range_shown_are_not_drawn(tmp_path: Path) -> None:
    keys = _keys(tmp_path)

    guides = _draw(keys, view={"x": [400.0, 800.0]}, harmonics={"line": "ch0", "at": 500.0})

    assert [guide["id"] for guide in guides] == ["peak:ch0:2", "peak:ch0:3", "harmonic:1"]


def test_a_lane_beside_a_wider_one_has_its_marks_and_lines_over_the_range_it_shows() -> None:
    # Two lanes on value axes of their own (a calibrated recording beside an uncalibrated one) share the axis across:
    # the 8 kHz recording's lane shows 0 to 24 kHz beside the 48 kHz one's, past its own Nyquist frequency.
    def keep(key: str, rate: int, peak_hz: float, identity: tuple[str, float, str]) -> None:
        xs = np.linspace(0.0, rate / 2, 513)
        values = np.full(513, -80.0)
        at = int(np.argmin(np.abs(xs - peak_hz)))
        values[at] = -20.0
        line = LineData(xs, values, identity, "level", None, "frequency", "linear", (0.0, rate / 2), peaks=(at,))
        STORE.put(key, line)

    keep("narrow", 8000, 1000.0, ("FS", 1.0, "dBFS"))
    keep("wide", 48000, 6000.0, ("Pa", 2e-5, "dB SPL"))
    figure = f"harmonic-guides-{next(_FIGURES)}"
    lanes = [
        {"id": "l0", "kind": "lines", "axis": "own", "lines": [{"id": "a", "of": {"key": "narrow"}}]},
        {"id": "l1", "kind": "lines", "axis": "own", "lines": [{"id": "b", "of": {"key": "wide"}}]},
    ]
    lanes[0]["harmonics"] = {"line": "a", "at": 1000.0}
    try:
        picture = _ask(
            "figure-draw",
            figureId=figure,
            generation=1,
            requestNumber=1,
            spec={
                "lanes": lanes,
                "keys": [{"key": key, "state": "usable", "version": key} for key in ("narrow", "wide")],
            },
            width=900,
            height=320,
            view=None,
            selection=None,
        )
    finally:
        _ask("figure-release", figureId=figure)
    assert picture["status"] == "picture", picture
    first, second = picture["lanes"]

    assert first["range"]["x"] == second["range"]["x"] == [0.0, 24000.0]
    assert _harmonics(first["guides"]) == {f"harmonic:{multiple}": 1000.0 * multiple for multiple in range(1, 11)}
    assert [guide["id"] for guide in second["guides"]] == ["peak:b:1"]


def test_harmonics_are_of_a_lines_lane_s_own_line_of_one_recording() -> None:
    def spec(lane: dict[str, Any]) -> dict[str, Any]:
        return {"lanes": [lane], "keys": [{"key": "k", "state": "usable", "version": "k"}]}

    lines = [{"id": "a", "of": {"key": "k"}}]
    assert parse_spec(spec({"id": "s", "kind": "lines", "lines": lines, "harmonics": {"line": "a", "at": 100}}))
    for harmonics, kind in (
        ({"line": "b", "at": 100}, "lines"),
        ({"line": "a", "at": 0}, "lines"),
        ({"line": "a"}, "lines"),
        ({"line": "a", "at": 100}, "band"),
    ):
        with pytest.raises(SpecError, match="harmonics"):
            parse_spec(spec({"id": "s", "kind": kind, "lines": lines, "harmonics": harmonics}))


def test_a_lane_with_its_peak_marks_turned_off_draws_none_and_keeps_its_harmonic_lines(tmp_path: Path) -> None:
    keys = _keys(tmp_path)

    assert _draw(keys, peaks=False) == []
    # Only the marks are turned off: harmonic lines a spec asks for are drawn (the screen asks for none while off).
    guides = _draw(keys, peaks=False, harmonics={"line": "ch0", "at": 250.0})
    assert all(guide["id"].startswith("harmonic:") for guide in guides)
    assert len(guides) == 10


def test_only_a_lines_lane_s_marks_are_turned_off_and_peaks_is_true_or_false() -> None:
    def spec(lane: dict[str, Any]) -> dict[str, Any]:
        return {"lanes": [lane], "keys": [{"key": "k", "state": "usable", "version": "k"}]}

    lines = [{"id": "a", "of": {"key": "k"}}]
    assert parse_spec(spec({"id": "s", "kind": "lines", "lines": lines, "peaks": False})).lanes[0].peaks is False
    assert parse_spec(spec({"id": "s", "kind": "lines", "lines": lines})).lanes[0].peaks is True
    for kind, peaks in (("lines", "no"), ("lines", 0), ("band", False)):
        with pytest.raises(SpecError, match="peaks"):
            parse_spec(spec({"id": "s", "kind": kind, "lines": lines, "peaks": peaks}))


def test_the_band_listened_to_is_shaded_with_a_line_at_each_edge(tmp_path: Path) -> None:
    keys = _keys(tmp_path)
    lane = _drawn_lane(keys, listen={"low": 400.0, "high": 900.0}, peaks=False)
    assert [(guide["id"], guide["at"]) for guide in lane["guides"]] == [("listen:low", 400.0), ("listen:high", 900.0)]
    assert lane["spans"] == [{"start": 400.0, "end": 900.0}]
    # Everything but the band is heard: the axis on both sides of it is shaded, to its ends.
    around = _drawn_lane(keys, listen={"low": 400.0, "high": 900.0, "without": True}, peaks=False)
    axis = around["range"]["x"]
    assert around["guides"] == lane["guides"]
    assert around["spans"] == [{"start": axis[0], "end": 400.0}, {"start": 900.0, "end": axis[1]}]
    # Without a band there is no shade.
    assert "spans" not in _drawn_lane(keys, peaks=False)


def test_a_band_is_only_of_a_lines_or_an_image_lane_and_has_its_low_edge_first() -> None:
    lines = [{"id": "ch0", "of": {"key": "k"}}]
    keys = [{"key": "k", "state": "usable", "version": "k"}]
    for listen in (
        {"low": 900.0, "high": 400.0},
        {"low": -1.0, "high": 400.0},
        {"low": 400.0},
        {"low": 1, "high": 2, "without": 1},
    ):
        with pytest.raises(SpecError):
            parse_spec({"lanes": [{"id": "s", "kind": "lines", "lines": lines, "listen": listen}], "keys": keys})
    with pytest.raises(SpecError, match="only a lines or an image lane"):
        parse_spec(
            {"lanes": [{"id": "s", "kind": "band", "lines": lines, "listen": {"low": 1, "high": 2}}], "keys": keys}
        )
