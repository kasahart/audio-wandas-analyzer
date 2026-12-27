"""The automatic colours of a sound's levels (docs/display-rules.md R9): the ordinary background near the quiet end of
the range, the loud parts near the other, one range for the pictures looked at together.

The rule is figures/ranges.py ``sound_colour`` of what frames/level_spread.py counts of each recording. It chooses
colours and nothing else: the last tests hold a picture's cells, axes and readouts, and the axes that share a
recording's extent, to what they are with a range typed.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile as sf

from figures.ranges import SOUND_LEAST_SPAN_DB, SOUND_MOST_SPAN_DB, sound_colour
from frames.level_spread import level_spread
from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.answer_store import EXTENTS
from transport.command_dispatch import dispatch, validate_request

RATE, SECONDS = 16000, 3
FIX = (
    "Rule: the automatic colours of a sound's levels put the ordinary background near the quiet end and the loud parts "
    "near the other (docs/display-rules.md R9). Fix: figures/ranges.py sound_colour, frames/level_spread.py."
)


def _noise(amplitude: float, seed: int = 1) -> np.ndarray:
    return np.random.default_rng(seed).normal(0.0, amplitude, RATE * SECONDS)


def _fan(seed: int = 1, gain: float = 1.0) -> np.ndarray:
    """A steady machine: a quiet broad noise and a strong hum with its harmonics."""
    t = np.arange(RATE * SECONDS) / RATE
    hum = sum(np.sin(2 * np.pi * 120 * n * t) / n for n in range(1, 9))
    return gain * (0.003 * np.random.default_rng(seed).normal(size=t.size) + 0.1 * hum)


def _write(folder: Path, name: str, samples: np.ndarray) -> Path:
    path = folder / f"{name}.wav"
    sf.write(path, samples.astype(np.float32), RATE, subtype="FLOAT")
    return path


@pytest.fixture
def service() -> AnalysisService:
    return AnalysisService(AnalysisEngine())


def _ask(command: str, payload: dict[str, Any]) -> dict[str, Any]:
    return dict(dispatch(validate_request({"cmd": command, "requestId": "r", **payload}), None))  # type: ignore[arg-type]


def _draw(key: str, scale: list[str], *, own: bool = False, colour: list[float] | None = None) -> dict[str, Any]:
    lane: dict[str, Any] = {"id": "tile", "kind": "image", "lines": [{"id": "i", "of": {"key": key}}]}
    if scale:
        lane.update(scaleWith=scale, scaleOwn=own)
    picture = _ask(
        "figure-draw",
        {
            "figureId": "sound-colour",
            "generation": 1,
            "requestNumber": 1,
            "spec": {"lanes": [lane], "keys": [{"key": k, "state": "usable", "version": k} for k in [key, *scale]]},
            "width": 300,
            "height": 160,
            "view": {"lanes": [{"lane": "tile", "y": [None, None], "colour": colour}]} if colour else {},
            "selection": None,
        },
    )
    assert picture["status"] == "picture"
    return picture


def _shade(level: float, colour: list[float]) -> float:
    return min(1.0, max(0.0, (level - colour[0]) / (colour[1] - colour[0])))


def test_a_steady_background_is_near_the_quiet_end_and_the_loud_part_near_the_other(
    service: AnalysisService, tmp_path: Path
) -> None:
    tile = service.tile_answers(_write(tmp_path, "fan", _fan()))
    lane = _draw(tile["image"], [])["lanes"][0]
    colour, cells = lane["range"]["colour"], np.asarray(lane["image"]["cells"], dtype=float)
    shades = np.clip((cells - colour[0]) / (colour[1] - colour[0]), 0, 1)
    assert np.median(shades) < 0.25, FIX
    assert shades.max() > 0.9, FIX
    # Round ends: even dB.
    assert all(end % 2 == 0 for end in colour), FIX


@pytest.mark.parametrize(
    "name",
    [
        "silent",
        "very quiet",
        "a thin tone in a noise",
        "one loud click",
        "a click in digital silence",
        "a tone",
        "half silent",
    ],
)
def test_the_hard_recordings_still_have_a_picture_to_read(service: AnalysisService, tmp_path: Path, name: str) -> None:
    t = np.arange(RATE * SECONDS) / RATE
    click = np.zeros(t.size)
    click[RATE : RATE + 20] = 0.9
    half = np.where(t > SECONDS / 2, _fan(), 0.0)
    samples = {
        "silent": np.zeros(t.size),
        "very quiet": _noise(3e-6),
        "a thin tone in a noise": _noise(1e-3) + 0.03 * np.sin(2 * np.pi * 3000 * t),
        "one loud click": _noise(1e-4) + click,
        "a click in digital silence": click,
        "a tone": 0.5 * np.sin(2 * np.pi * 1000 * t),
        "half silent": half,
    }[name]
    tile = service.tile_answers(_write(tmp_path, "r", samples))
    lane = _draw(tile["image"], [])["lanes"][0]
    low, high = lane["range"]["colour"]
    cells = np.asarray(lane["image"]["cells"], dtype=float)
    if name == "silent":
        # No sound at all: every cell at the quiet end.
        assert np.all(cells <= low), FIX
        return
    assert SOUND_LEAST_SPAN_DB <= high - low <= SOUND_MOST_SPAN_DB + 4, FIX
    # What sounds stands out from what does not: some of the picture dark, some of it at the quiet end or near it.
    shades = np.clip((cells - low) / (high - low), 0, 1)
    assert shades.max() > 0.9 and shades.min() < 0.3, FIX
    if name in ("one loud click", "a thin tone in a noise"):
        assert np.median(shades) < 0.25, FIX


def test_one_range_for_the_recordings_together_whatever_their_order(service: AnalysisService, tmp_path: Path) -> None:
    files = [_write(tmp_path, f"fan-{at}", _fan(at, gain)) for at, gain in enumerate((1.0, 1.1, 0.9, 1.0, 30.0))]
    tiles = [service.tile_answers(file) for file in files]
    extents = [tile["imageExtent"] for tile in tiles]
    whole = {
        tuple(_draw(tile["image"], order)["lanes"][0]["range"]["colour"])
        for tile in tiles
        for order in (extents, extents[::-1])
    }
    assert len(whole) == 1, FIX
    # One recording 30 dB louder than the rest raises the top and leaves the background where the others have it.
    (low, high), alone = next(iter(whole)), _draw(tiles[0]["image"], [])["lanes"][0]["range"]["colour"]
    assert abs(low - alone[0]) <= 4 and high > alone[1] + 20, FIX


def test_a_lane_may_take_its_scale_from_the_named_answers_alone(service: AnalysisService, tmp_path: Path) -> None:
    quiet, loud = (service.tile_answers(_write(tmp_path, n, _fan(gain=g))) for n, g in (("quiet", 1.0), ("loud", 30.0)))
    of_quiet = _draw(quiet["image"], [])["lanes"][0]["range"]["colour"]
    assert _draw(loud["image"], [quiet["imageExtent"]])["lanes"][0]["range"]["colour"] == of_quiet
    assert _draw(loud["image"], [quiet["imageExtent"]], own=True)["lanes"][0]["range"]["colour"] != of_quiet
    # None of the named answers kept: its own levels, never no range.
    own = _draw(loud["image"], [])["lanes"][0]["range"]["colour"]
    assert _draw(loud["image"], ["never-kept"])["lanes"][0]["range"]["colour"] == own


def test_a_calibrated_recording_is_coloured_as_it_is_uncalibrated() -> None:
    """Calibrating moves every level by one number of dB, digital silence apart: the range moves with them."""
    levels = np.random.default_rng(5).normal(-70.0, 6.0, (200, 300))
    levels[10], levels[:, 200:] = -30.0, -240.0
    shift = 128.0  # a gain of 34 dB against 20 µPa (94 dB)
    calibrated = np.where(levels > -200, levels + shift, -240.0 + 94.0)
    plain, moved = level_spread(levels, 1.0), level_spread(calibrated, 2e-5)
    assert plain is not None and moved is not None
    assert moved == pytest.approx([at + shift for at in plain]), FIX
    assert sound_colour([moved]) == tuple(at + shift for at in sound_colour([plain]))


def test_a_typed_range_is_the_range_and_changes_no_cell_axis_or_name(service: AnalysisService, tmp_path: Path) -> None:
    """The range chooses colours alone: with the former automatic one typed, everything else a picture says is equal."""
    tile = service.tile_answers(_write(tmp_path, "fan", _fan()))

    def said(picture: dict[str, Any]) -> dict[str, Any]:
        (lane,) = picture["lanes"]
        lane = {**lane, "range": {**lane["range"], "colour": None}, "whole": {**lane["whole"], "colour": None}}
        return {**{k: v for k, v in picture.items() if k not in ("pictureId", "dataId")}, "lanes": [lane]}

    automatic, typed = _draw(tile["image"], []), _draw(tile["image"], [], colour=[-115.0, -15.0])
    assert typed["lanes"][0]["range"]["colour"] == [-115.0, -15.0]
    assert said(automatic) == said(typed)


def test_the_extent_other_axes_share_is_still_the_lowest_and_highest_level(
    service: AnalysisService, tmp_path: Path
) -> None:
    file = _write(tmp_path, "fan", _fan())
    tile = service.tile_answers(file)
    row = service.track_answers(file)["channels"][0]
    whole, tiled = EXTENTS.get(row["imageExtent"]), EXTENTS.get(tile["imageExtent"])  # type: ignore[typeddict-item]
    assert whole.extent == tiled.extent and whole.spread == tiled.spread
    assert whole.extent[0] < whole.spread[0] < whole.spread[1] <= whole.extent[1]
