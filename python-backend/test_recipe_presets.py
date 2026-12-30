from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
import wandas as wd

from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.recipe_builder import entry_scan_recipe
from services.recipe_presets import PRESETS, TS_TARGET, presets, typescript
from services.stage_combine import STORE
from transport.command_dispatch import dispatch, validate_request
from transport.protocol_schema import DEFINITIONS, first_violation

#: What each preset's last step shows on the comparison: the Frame, its picture and its unit.
EXPECTED = {
    "spectrum": ("SpectralFrame", "line", "level", None),
    "octave": ("NOctFrame", "bar", "level", None),
    "spectrogram": ("SpectrogramFrame", "heatmap", "level", None),
    # rms_trend in dB is a level (its own dB values): compared with the audible floor, drawn on the level axis.
    "level": ("ChannelFrame", "line", "level", "dB re 1 FS"),
    "loudness": ("ChannelFrame", "line", "value", "sone"),
    "roughness": ("ChannelFrame", "line", "value", "asper"),
}


def test_the_generated_presets_are_these_recipes() -> None:
    # Regenerate with `python -m services.recipe_presets --write` in python-backend/.
    assert TS_TARGET.read_text(encoding="utf-8") == typescript(presets())


def test_the_first_preset_is_the_entry_recipe_and_every_preset_slices_before_it_converts() -> None:
    assert list(PRESETS) == list(EXPECTED)
    assert PRESETS["spectrum"]() == entry_scan_recipe()
    for item in presets():
        recipe = item["recipe"]
        operations = [node["operation"] for node in recipe["nodes"]]
        assert [i["name"] for i in recipe["inputs"]] == ["signal"]
        # The region is the sound's, as recorded: nothing comes before the slice.
        assert operations.index("wandas.frame.time_slice") == 0, item["id"]
        assert operations.count("wandas.frame.time_slice") == 1, item["id"]


def test_no_preset_takes_a_part_of_the_recording_away() -> None:
    filters = {
        item["id"]: [node["operation"] for node in item["recipe"]["nodes"] if node["operation"].endswith("_filter")]
        for item in presets()
    }
    assert filters == dict.fromkeys(EXPECTED, []), (
        "Rule: a preset shows what was recorded, at every frequency; a filter is the user's to add"
        " (see docs/display-rules.md R1). Fix: python-backend/services/recipe_presets.py (--write)"
    )


def _scan(service: AnalysisService, path: str, recipe: dict, **payload: object) -> dict:
    request = validate_request(
        {"cmd": "scan", "requestId": "r", "filePath": path, "recipe": recipe, "stage": recipe["output"], **payload}
    )
    result = dispatch(request, service)
    assert first_violation(DEFINITIONS["ScanResult"], result) is None
    return result


#: The chain Compare started with up to version 0.5.0, as people have it saved: never regenerated.
SAVED_WITH_FILTER = Path(__file__).parents[1] / "src" / "test" / "fixtures" / "filteredSpectrum.recipe.json"


def test_a_sound_below_20_hz_keeps_its_level_and_a_saved_recipe_with_the_filter_its_values(tmp_path: Path) -> None:
    rate, amplitude = 1024, 0.08
    # 6 Hz is on a bin of the 1024-point FFT at this rate, so its level is the sine's amplitude.
    sway = amplitude * np.sin(2 * np.pi * 6 * np.arange(rate * 10) / rate)
    path = str(tmp_path / "sway.wav")
    sf.write(path, sway, rate, subtype="DOUBLE")
    service = AnalysisService(AnalysisEngine())

    def values(recipe: dict) -> tuple[np.ndarray, np.ndarray]:
        kept = STORE.get(_scan(service, path, recipe, region={"start": 1.0, "end": 9.0})["stage"]["data"])
        assert kept is not None
        return np.asarray(kept.xs), np.ravel(kept.values)

    hz, shown = values(PRESETS["spectrum"]())
    assert shown[hz == 6.0] == pytest.approx(20 * np.log10(amplitude), abs=0.01)

    _, filtered = values(json.loads(SAVED_WITH_FILTER.read_text()))
    by_wandas = wd.read(path).high_pass_filter(20.0).trim(start=1.0, end=9.0).welch(n_fft=1024)
    np.testing.assert_allclose(filtered, np.ravel(by_wandas.dB), atol=1e-6)
    assert filtered[hz == 6.0] < -80


@pytest.mark.parametrize("rate", [16000, 48000])
@pytest.mark.parametrize("preset_id", list(EXPECTED))
def test_every_preset_runs_and_its_last_step_is_described_with_a_unit(
    tmp_path: Path, preset_id: str, rate: int
) -> None:
    # Longer than 2048 loudness samples (500 Hz), so a metric series is not mistaken for a sound's level.
    seconds = 5.0
    noise = np.random.default_rng(3).normal(0.0, 0.05, int(seconds * rate))
    path = str(tmp_path / "noise.wav")
    sf.write(path, noise, rate, subtype="FLOAT")
    recipe = PRESETS[preset_id]()
    service = AnalysisService(AnalysisEngine())

    result = _scan(service, path, recipe)
    view = _scan(service, path, recipe, region={"start": 0.5, "end": 4.5})["stage"]

    assert result["ok"] is True, result
    frame, kind, quantity, unit = EXPECTED[preset_id]
    assert (view["frame"], view["kind"], view["quantity"]) == (frame, kind, quantity)
    if unit is not None:
        assert view["unit"] == unit
    kept = STORE.get(view["data"])
    assert kept is not None and kept.values.size and bool(np.all(np.isfinite(kept.values)))
    if kind == "line" and view["x"] == "time":
        assert kept.mode == "series" and kept.xs[0] >= 0.5 and kept.xs[-1] <= 4.5
