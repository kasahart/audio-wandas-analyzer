"""A region cut after filters is computed from the sound around it (services/cut_region.py): the values are those of
filtering the whole recording (#1418)."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
import wandas as wd

from services import cut_region, scan_service
from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.operation_catalog import catalog
from test_scan_service import _scan, _write

RATE = 8000
RULE = (
    "Rule: a region cut after filters has the values of the whole recording filtered, then cut (issue #1418)."
    " Fix: surroundings (services/cut_region.py)"
)
VERSIONS = {entry["id"]: entry["version"] for entry in catalog()}
Step = tuple[str, dict[str, float]]
CHAINS: list[list[Step]] = [
    [("highpass_filter", {"cutoff": 20.0})],
    [("highpass_filter", {"cutoff": 1.0})],
    [("highpass_filter", {"cutoff": 20.0, "order": 10})],
    [("lowpass_filter", {"cutoff": 5.0})],
    [("lowpass_filter", {"cutoff": 3000.0})],
    [("bandpass_filter", {"low_cutoff": 100.0, "high_cutoff": 110.0})],
    [("bandstop_filter", {"low_cutoff": 100.0, "high_cutoff": 110.0})],
    [("a_weighting", {})],
    [
        ("highpass_filter", {"cutoff": 20.0}),
        ("bandpass_filter", {"low_cutoff": 50.0, "high_cutoff": 900.0}),
        ("a_weighting", {}),
    ],
]


def _recipe(steps: list[Step]) -> dict:
    """The steps, then the region's cut, then a spectrum of it."""
    chain = [
        *((f"wandas.audio.{name}", params) for name, params in steps),
        ("wandas.frame.time_slice", {"end": None, "start": 0.0}),
        ("wandas.audio.welch", {"n_fft": 1024}),
    ]
    nodes = [
        {
            "id": f"node-{index}",
            "operation": operation,
            "version": VERSIONS[operation],
            "inputs": [f"node-{index - 1}" if index else "input-0"],
            "params": {"$type": "map", "entries": sorted([name, value] for name, value in params.items())},
        }
        for index, (operation, params) in enumerate(chain)
    ]
    return {
        "schema": "wandas.recipe",
        "version": 3,
        "inputs": [{"id": "input-0", "name": "signal", "kind": "frame"}],
        "nodes": nodes,
        "output": nodes[-1]["id"],
    }


def _sound(seconds: float = 40.0) -> np.ndarray:
    """A drifting sound with a steady offset, and a click far louder than it just before 20 s and just after 20.2 s."""
    noise = np.random.default_rng(3).standard_normal(int(seconds * RATE))
    drift = np.cumsum(noise)
    sound = 0.2 * drift / np.abs(drift).max() + 0.02 * noise + 0.1
    sound[[int(19.99 * RATE), int(20.21 * RATE)]] = 0.99
    return sound.astype(np.float32)


@pytest.mark.parametrize("offset", [None, 0.337])
@pytest.mark.parametrize("steps", CHAINS, ids=lambda steps: "+".join(name for name, _ in steps))
def test_a_region_after_filters_is_the_whole_recording_filtered_then_cut(
    steps: list[Step], offset: float | None
) -> None:
    recipe = _recipe(steps)
    recording = wd.from_numpy(_sound()[np.newaxis], RATE)
    if offset is not None:
        recording = recording.with_source_time_offset(offset)
    # In the middle, and where the sound around it is cut short by either end of the recording.
    for start, end in ((20.0, 20.2), (0.5, 0.9), (39.0, 39.8)):
        plans = scan_service.scan_plans(recipe, start, end, RATE, offset)
        region = plans["region"].apply({"signal": recording})
        near, need = scan_service._cut_region(recipe, plans, recording, region)
        assert near is not region and need < scan_service._whole_need(recording, plans["upstream"])
        assert near.n_samples == region.n_samples
        assert near.source_time_offset[0] == pytest.approx(region.source_time_offset[0], abs=1e-9)
        whole = np.asarray(region.data)
        np.testing.assert_allclose(np.asarray(near.data), whole, rtol=0, atol=3e-7 * np.abs(whole).max(), err_msg=RULE)


def test_every_filter_of_wandas_is_read_over_the_region_and_its_surroundings() -> None:
    filters = {(operation, version) for operation, version in VERSIONS.items() if operation.endswith("_filter")}
    assert filters == set(cut_region._FILTERS), (
        "Rule: a filter before a region's cut reads the sound around the region, not the whole recording (#1418)."
        " Fix: _FILTERS (services/cut_region.py), and FILTERS_BEFORE_REGION (src/shared/recipe/recipeSteps.ts)"
    )


def test_the_whole_recording_is_read_where_a_step_before_the_cut_needs_it_or_the_surroundings_reach_its_ends() -> None:
    assert cut_region.surroundings([("wandas.audio.normalize", 2, {})], RATE) is None
    assert cut_region.surroundings([("wandas.audio.hpss_harmonic", 1, {})], RATE) is None
    # A filter of an earlier wandas (another kernel) is run as it was.
    assert cut_region.surroundings([("wandas.audio.highpass_filter", 1, {"cutoff": 20.0})], RATE) is None
    # A lower cutoff rings for longer.
    around = [
        cut_region.surroundings([("wandas.audio.highpass_filter", 2, {"cutoff": hz})], RATE) for hz in (1.0, 20.0)
    ]
    assert around[0] is not None and around[1] is not None and around[0] > 10 * (around[1] - 1024)
    recipe = _recipe([("highpass_filter", {"cutoff": 0.1})])
    recording = wd.from_numpy(_sound()[np.newaxis], RATE)
    plans = scan_service.scan_plans(recipe, 20.0, 20.2, RATE)
    region = plans["region"].apply({"signal": recording})
    assert scan_service._cut_region(recipe, plans, recording, region)[0] is region


def test_a_long_recordings_region_after_a_filter_asks_for_the_memory_of_the_sound_it_reads(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = _write(tmp_path / "long.wav", [_sound()], RATE)
    recipe = _recipe([("highpass_filter", {"cutoff": 20.0})])
    whole = 40 * RATE * scan_service.STEP_BYTES_PER_SAMPLE
    monkeypatch.setattr(scan_service, "SMALL_STEPS_BYTES", 0)
    monkeypatch.setattr(scan_service, "free_memory_bytes", lambda: whole // 8)
    service = AnalysisService(AnalysisEngine())
    short = _scan(service, path, recipe=recipe, region={"start": 20.0, "end": 20.5})
    assert short["ok"], f"{short.get('error')}. {RULE}"
    assert not _scan(service, path, recipe=recipe, region=None)["ok"], "the whole recording has not that room"
