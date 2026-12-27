"""The shared test data of the spectrograms laid over one another: tests/fixtures/figure_stack_cases.json, recorded
from the figure service before that arrangement was added. Of two pairs of recordings (one where a band clearly
differs, one where nothing does) it holds what the comparison answered then and still answers: the Δ of their average
spectra (compare − base, every point, as the export writes it) with its headline, and the two spectrograms drawn a
lane a recording (their cells, edges and the one colour range).

This file holds the scenes the cases are of and replays the paths they were recorded from, which the arrangement
leaves as they were; test_figures_stack.py replays the same data against the arrangement itself. A case changes only
by hand, on purpose. ``AWA_RECORD_STACK=1`` writes the file again from the paths replayed here.
"""

from __future__ import annotations

import json
import os
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import wandas as wd

from frames import stage_view as sv
from services.stage_combine import STORE, stage_data
from test_figure_heatmap_cases import _close, as_json
from transport.command_dispatch import dispatch, validate_request
from transport.protocol_schema import result_violation

FIXTURE = Path(__file__).parent / "tests" / "fixtures" / "figure_stack_cases.json"
#: The frame the recorded pictures are drawn in (CSS px).
WIDTH, HEIGHT = 200.0, 128.0
RATE, SECONDS, N_FFT, HOP = 8000, 1.0, 256, 64
#: The pairs: what the compared recording has that the base has not.
PAIRS: dict[str, dict[str, float]] = {
    # A tone the base has not (3 kHz), and the base's 1 kHz tone 12 dB lower.
    "differs": {"extra_hz": 3000.0, "extra_amplitude": 0.15, "tone_gain": 0.25},
    # The very same sound.
    "same": {"extra_hz": 0.0, "extra_amplitude": 0.0, "tone_gain": 1.0},
}

FIX = (
    "The comparison no longer answers this recorded case of python-backend/tests/fixtures/figure_stack_cases.json "
    "(the Δ of two average spectra, or two spectrograms a lane a recording). The spectrograms laid over one another "
    "are drawn from these answers and change none of them (docs/display-rules.md R6): fix the figure service."
)


def sound(pair: str, compared: bool) -> Any:
    """One recording of a pair: two tones over a little noise (the same noise in both); the compared one as PAIRS
    says."""
    t = np.arange(int(RATE * SECONDS)) / RATE
    noise = 0.01 * np.random.default_rng(7).standard_normal(t.size)
    of = PAIRS[pair] if compared else {"extra_hz": 0.0, "extra_amplitude": 0.0, "tone_gain": 1.0}
    samples = (
        0.2 * np.sin(2 * np.pi * 200 * t)
        + 0.1 * of["tone_gain"] * np.sin(2 * np.pi * 1000 * t)
        + of["extra_amplitude"] * np.sin(2 * np.pi * of["extra_hz"] * t)
        + noise
    )
    return wd.from_numpy(samples[None, :], sampling_rate=RATE)


def keys_of(pair: str) -> dict[str, str]:
    return {
        name: f"stack-{pair}-{name}" for name in ("base-spectrum", "compare-spectrum", "base-image", "compare-image")
    }


def keep(pair: str) -> dict[str, str]:
    """The pair's four answers kept as a scan keeps them (each recording's average spectrum and its spectrogram);
    their keys."""
    keys = keys_of(pair)
    for name, compared in (("base", False), ("compare", True)):
        signal = sound(pair, compared)
        for kind, frame in (
            ("spectrum", signal.welch(n_fft=N_FFT)),
            ("image", signal.stft(n_fft=N_FFT, hop_length=HOP)),
        ):
            data = stage_data(frame, dict(sv.stage_view(frame, SECONDS)), SECONDS)
            assert data is not None
            STORE.put(keys[f"{name}-{kind}"], data)
    return keys


def forget(pair: str) -> None:
    for key in keys_of(pair).values():
        STORE.drop(key)


def ask(command: str, payload: dict[str, Any]) -> dict[str, Any]:
    result = dict(dispatch(validate_request({"cmd": command, "requestId": "r", **payload}), None))  # type: ignore[arg-type]
    assert result_violation(command, result) is None, (command, result_violation(command, result))
    return result


def entries(*keys: str) -> list[dict[str, str]]:
    return [{"key": key, "state": "usable", "version": key} for key in keys]


def delta_spec(keys: dict[str, str]) -> dict[str, Any]:
    """The comparison's lines with their Δ lane, as charts/compareOverlay.ts declares them."""
    base, compare = keys["base-spectrum"], keys["compare-spectrum"]
    return {
        "lanes": [
            {
                "id": "overlay",
                "kind": "lines",
                "lines": [
                    {"id": "base", "of": {"median": [base]}, "role": "base"},
                    {"id": "compare1", "of": {"key": compare}, "role": "compare1"},
                ],
            },
            {
                "id": "delta",
                "kind": "lines",
                "lines": [{"id": "delta", "of": {"delta": {"compare": compare, "base": [base]}}, "role": "compare1"}],
            },
        ],
        "keys": entries(base, compare),
    }


def lanes_spec(keys: dict[str, str]) -> dict[str, Any]:
    """The two spectrograms a lane a recording, as charts/compareOverlay.ts declares images."""
    base, compare = keys["base-image"], keys["compare-image"]
    return {
        "lanes": [
            {"id": "image-base1", "kind": "image", "lines": [{"id": "base1", "of": {"key": base}, "role": "base"}]},
            {
                "id": "image-compare1",
                "kind": "image",
                "lines": [{"id": "compare1", "of": {"key": compare}, "role": "compare1"}],
            },
        ],
        "keys": entries(base, compare),
    }


def draw(figure: str, spec: dict[str, Any], heights: dict[str, float]) -> dict[str, Any]:
    return ask(
        "figure-draw",
        {
            "figureId": figure,
            "generation": 0,
            "requestNumber": 0,
            "spec": spec,
            "width": WIDTH,
            "height": sum(heights.values()),
            "laneHeights": [{"lane": lane, "height": height} for lane, height in heights.items()],
            "view": None,
            "selection": None,
        },
    )


def answered(pair: str) -> dict[str, Any]:
    """What the comparison answers of the pair on the paths the arrangement is drawn from."""
    keys = keep(pair)
    try:
        lines = delta_spec(keys)
        picture = draw(f"stack-cases-lines-{pair}", lines, {"overlay": 200.0, "delta": 100.0})
        exported = ask("figure-export", {"spec": lines, "dataId": picture["dataId"]})
        (delta,) = [column for column in exported["columns"] if column["line"] == "delta"]
        (headline,) = picture["headlines"] or [None]
        images = draw(f"stack-cases-images-{pair}", lanes_spec(keys), {"image-base1": HEIGHT, "image-compare1": HEIGHT})
        return as_json(
            {
                "delta": {"xs": delta["xs"], "values": delta["values"]},
                "headline": headline and {name: headline.get(name) for name in ("index", "x", "value", "band")},
                "lanes": {
                    lane["id"]: {
                        "range": lane["range"],
                        "columnEdges": lane["image"]["columnEdges"],
                        "rowEdges": lane["image"]["rowEdges"],
                        "cells": lane["image"]["cells"],
                    }
                    for lane in images["lanes"]
                },
            }
        )
    finally:
        for figure in ("lines", "images"):
            ask("figure-release", {"figureId": f"stack-cases-{figure}-{pair}"})
        forget(pair)


def table() -> dict[str, Any]:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


if os.environ.get("AWA_RECORD_STACK") == "1":  # pragma: no cover - run by hand
    FIXTURE.write_text(
        json.dumps(
            {
                "about": "Recorded from the figure service before the spectrograms were laid over one another: "
                "each pair's Δ of average spectra (every point, with its headline) and its two spectrograms "
                "a lane a recording. See python-backend/test_figure_stack_cases.py.",
                "frame": {"width": WIDTH, "height": HEIGHT},
                "pairs": {pair: answered(pair) for pair in PAIRS},
            },
            ensure_ascii=False,
            separators=(",", ":"),
        )
        + "\n",
        encoding="utf-8",
    )


@pytest.mark.parametrize("pair", list(PAIRS))
def test_the_comparison_still_answers_the_recorded_delta_and_the_recorded_spectrograms(pair: str) -> None:
    got, recorded = answered(pair), table()["pairs"][pair]
    assert got.keys() == recorded.keys() == {"delta", "headline", "lanes"}
    try:
        _close(got, recorded, pair)
    except AssertionError as error:
        raise AssertionError(f"{pair}: {error} {FIX}") from error


def test_the_recorded_pairs_are_one_that_differs_in_a_band_and_one_that_does_not() -> None:
    pairs = table()["pairs"]
    differs = [value for value in pairs["differs"]["delta"]["values"] if isinstance(value, float)]
    same = [value for value in pairs["same"]["delta"]["values"] if isinstance(value, float)]
    assert max(abs(value) for value in differs) > 30 and pairs["differs"]["headline"]["x"] == 3000.0
    assert max(abs(value) for value in same) == 0.0
