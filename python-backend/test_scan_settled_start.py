"""A sharpness scanned with the trim the app puts after it (src/shared/recipe/settledStart.ts): what is kept, where it
is in time, and what is said where nothing is left."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
import wandas as wd

from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.scan_service import SETTLING_MARK
from test_scan_service import _kept, _scan, _span

RATE = 48000
SETTLING_S = 0.3
#: MoSQITo gives a value every 2 ms.
STEP_S = 0.002


def _recipe(sliced_first: bool = True, slice_params: list | None = None) -> dict:
    """The time slice and a sharpness with its start trimmed, in either order (``sharp`` is the step's id)."""

    def node(id_: str, operation: str, version: int, entries: list) -> dict:
        return {"id": id_, "operation": operation, "version": version, "params": {"$type": "map", "entries": entries}}

    cut = [node("cut", "wandas.frame.time_slice", 2, slice_params or [["end", None], ["start", 0.0]])]
    sharp = [
        node(f"sharp{SETTLING_MARK}", "wandas.audio.sharpness_din", 1, []),
        node("sharp", "wandas.audio.trim", 1, [["start", SETTLING_S]]),
    ]
    nodes = [*cut, *sharp] if sliced_first else [*sharp, *cut]
    for before, item in zip([{"id": "input-0"}, *nodes], nodes, strict=False):
        item["inputs"] = [before["id"]]
    return {
        "schema": "wandas.recipe",
        "version": 3,
        "inputs": [{"id": "input-0", "name": "signal", "kind": "frame"}],
        "nodes": nodes,
        "output": nodes[-1]["id"],
    }


@pytest.fixture(scope="module")
def service() -> AnalysisService:
    return AnalysisService(AnalysisEngine())


@pytest.fixture(scope="module")
def noise(tmp_path_factory: pytest.TempPathFactory) -> str:
    path = tmp_path_factory.mktemp("settled") / "noise.wav"
    sf.write(path, 0.1 * np.random.default_rng(1).standard_normal(int(1.5 * RATE)), RATE, subtype="FLOAT")
    return str(path)


def test_the_start_is_left_out_and_the_rest_stands_at_its_own_time(service: AnalysisService, noise: str) -> None:
    region = {"start": 0.4, "end": 1.2}

    result = _scan(service, noise, recipe=_recipe(), stage="sharp", region=region)

    whole = wd.read(noise).trim(0.4, 1.2).sharpness_din().data.ravel()
    left_out = round(SETTLING_S / STEP_S)
    kept = _kept(result["stage"])
    np.testing.assert_allclose(np.asarray(kept.values).ravel(), whole[left_out:], rtol=1e-6)
    assert _span(result["stage"])[0] == pytest.approx(0.7, abs=STEP_S / 2)
    # What is left out is the calculation's own start, many times the sound's.
    assert whole[:left_out].max() > 3 * whole[left_out:].max()


def test_the_recipe_of_the_scan_gives_the_same_values_in_wandas(service: AnalysisService, noise: str) -> None:
    result = _scan(service, noise, recipe=_recipe(), stage="sharp", region={"start": 0.4, "end": 1.2})

    written = wd.pipeline.RecipePlan.from_dict(_recipe(slice_params=[["end", 1.2], ["start", 0.4]]))
    replayed = written.apply({"signal": wd.read(noise)})

    kept = _kept(result["stage"])
    np.testing.assert_allclose(np.asarray(kept.values).ravel(), replayed.data.ravel(), rtol=1e-6)


@pytest.mark.parametrize("seconds", [0.2, 0.3, 0.302])
@pytest.mark.parametrize("sliced_first", [True, False])
def test_a_part_that_ends_before_the_calculation_settles_says_so(
    service: AnalysisService, noise: str, sliced_first: bool, seconds: float
) -> None:
    start = 0.4 if sliced_first else 0.0
    recipe = _recipe(sliced_first)

    result = _scan(
        service, noise, recipe=recipe, stage=recipe["output"], region={"start": start, "end": start + seconds}
    )

    # Not the step's failure: the step is right for a longer part, so the step bar keeps it.
    assert (result["ok"], result.get("misfit"), result.get("lasting")) == (False, "unsettled", True), result
    assert "failedStep" not in result


def test_a_recording_that_ends_before_the_calculation_settles_says_so_for_a_step_before_the_slice(
    service: AnalysisService, tmp_path: Path
) -> None:
    path = tmp_path / "short.wav"
    sf.write(path, 0.1 * np.random.default_rng(1).standard_normal(int(0.25 * RATE)), RATE, subtype="FLOAT")

    result = _scan(service, str(path), recipe=_recipe(sliced_first=False), stage="sharp")

    assert (result["ok"], result.get("misfit")) == (False, "unsettled"), result
    assert "failedStep" not in result


def test_a_region_after_the_sharpness_is_of_the_recordings_own_times(service: AnalysisService, noise: str) -> None:
    recipe = _recipe(sliced_first=False)

    later = _scan(service, noise, recipe=recipe, stage="cut", region={"start": 0.6, "end": 1.0})
    over_the_start = _scan(service, noise, recipe=recipe, stage="cut", region={"start": 0.0, "end": 1.0})
    whole = _scan(service, noise, recipe=recipe, stage="cut")

    assert _span(later["stage"])[0] == pytest.approx(0.6, abs=STEP_S)
    assert _span(over_the_start["stage"]) == pytest.approx((0.3, 1.0), abs=2 * STEP_S)
    assert _span(whole["stage"])[0] == pytest.approx(0.3, abs=STEP_S)
    # As the exported Recipe cuts it: at source times.
    written = _recipe(False, [["end", 1.0], ["reference", "source"], ["start", 0.6]])
    replayed = wd.pipeline.RecipePlan.from_dict(json.loads(json.dumps(written))).apply({"signal": wd.read(noise)})
    kept = _kept(later["stage"])
    np.testing.assert_allclose(np.asarray(kept.values).ravel(), replayed.data.ravel(), rtol=1e-6)


def test_a_recording_at_a_time_offset_leaves_out_its_own_start(service: AnalysisService, noise: str) -> None:
    offset = 0.35
    plain = _scan(service, noise, recipe=_recipe(), stage="sharp")
    moved = _scan(service, noise, recipe=_recipe(), stage="sharp", offsetSeconds=offset)

    assert _span(moved["stage"])[0] == pytest.approx(_span(plain["stage"])[0] + offset, abs=STEP_S)
    # Not the start's values, which are many times the sound's.
    assert np.max(_kept(moved["stage"]).values) < 1.1 * np.max(_kept(plain["stage"]).values)
