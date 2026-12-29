from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from wandas.frames import NOctFrame, TransferFunctionFrame
from wandas.pipeline import RecipePlan
from wandas.pipeline.errors import RecipeExecutionError

from conftest import cursor_lines
from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.backend_errors import InputError, error_kind
from transport.command_dispatch import dispatch, validate_request

STFT = {"nFft": 1024, "overlapPercent": 75, "window": "hamming"}


def _write(path: Path, channels: list[np.ndarray], sr: int) -> str:
    sf.write(path, np.stack(channels, axis=1), sr, subtype="FLOAT")
    return str(path)


def _tone(amplitude: float, sr: int, seconds: float = 1.0) -> np.ndarray:
    t = np.arange(int(sr * seconds)) / sr
    rng = np.random.default_rng(0)
    # Broadband noise keeps every bin's cross spectrum defined; the tone marks the gain to read.
    return amplitude * (0.3 * np.sin(2 * np.pi * 1000 * t) + 0.05 * rng.standard_normal(t.size))


def _replay(service: AnalysisService, recipe: dict, **inputs: str):
    """The Recipe's output Frame on these files, as wandas replays it (computed)."""
    frames = {name: service.engine.get_analysis(path, None)[1] for name, path in inputs.items()}
    result = RecipePlan.from_dict(recipe).apply(frames)
    np.asarray(result.data)
    return result


def _gain_db(frame: TransferFunctionFrame, hz: float) -> list[float]:
    at = int(np.argmin(np.abs(np.asarray(frame.freqs) - hz)))
    return [float(20 * np.log10(abs(value))) for value in np.atleast_2d(np.asarray(frame.data))[:, at]]


def _operations(recipe: dict) -> list[tuple[str, dict]]:
    return [(node["operation"], dict(node["params"]["entries"])) for node in recipe["nodes"]]


def test_spectrum_recipe_keeps_the_panel_stft_settings_and_replays_on_the_file(tmp_path: Path) -> None:
    service = AnalysisService(AnalysisEngine())
    path = _write(tmp_path / "a.wav", [_tone(1.0, 16000), _tone(0.5, 16000)], 16000)

    built = dispatch(
        validate_request({"cmd": "build-recipe", "requestId": "r", "filePath": path, "stftOptions": STFT}), service
    )

    assert built["name"] == "spectrum"
    assert _operations(built["recipe"]) == [
        ("wandas.audio.welch", {"n_fft": 1024, "hop_length": 256, "window": "hamming"})
    ]
    assert _replay(service, built["recipe"], signal=path).n_channels == 2


def test_octave_recipe_uses_the_bands_the_panel_shows(tmp_path: Path) -> None:
    service = AnalysisService(AnalysisEngine())
    path = _write(tmp_path / "a.wav", [_tone(1.0, 16000)], 16000)

    built = service.build_recipe(path, bands_per_octave=3)

    assert built["name"] == "octave-3"
    [(operation, params)] = _operations(built["recipe"])
    assert operation == "wandas.audio.noct_spectrum"
    assert params["n"] == 3
    # 16 kHz files stop at the 6.3 kHz band, as in the panel.
    assert cursor_lines(service, path, cursor_norm=0.5, bands_per_octave=3)["bandCentersHz"][-1] == 6300.0
    assert isinstance(_replay(service, built["recipe"], signal=path), NOctFrame)


def test_transfer_recipe_names_one_input_per_file_and_replays_every_shown_pair(tmp_path: Path) -> None:
    service = AnalysisService(AnalysisEngine())
    reference = _write(tmp_path / "ref.wav", [_tone(3.0, 16000), _tone(1.0, 16000)], 16000)
    response = _write(tmp_path / "resp.wav", [_tone(2.0, 8000)], 8000)

    built = service.build_recipe(
        reference,
        stft_options=STFT,
        reference_channel=1,
        responses=[{"filePath": reference, "channelIndex": 0}, {"filePath": response, "channelIndex": 0}],
    )

    assert built["name"] == "transfer-function"
    plan = RecipePlan.from_dict(built["recipe"])
    assert [item.name for item in plan.inputs] == ["reference", "response"]
    assert "wandas.audio.resampling" in [operation for operation, _ in _operations(built["recipe"])]
    result = _replay(service, built["recipe"], reference=reference, response=response)
    assert isinstance(result, TransferFunctionFrame)
    assert _gain_db(result, 1000) == pytest.approx([20 * np.log10(3), 20 * np.log10(2)], abs=0.2)


def test_transfer_recipe_needs_a_response_and_valid_channels(tmp_path: Path) -> None:
    service = AnalysisService(AnalysisEngine())
    path = _write(tmp_path / "a.wav", [_tone(1.0, 16000)], 16000)
    with pytest.raises(InputError, match="at least one response"):
        service.build_recipe(path, reference_channel=0)
    with pytest.raises(InputError, match="channelIndex 1 is out of range"):
        service.build_recipe(path, reference_channel=1, responses=[{"filePath": path, "channelIndex": 0}])
    with pytest.raises(InputError, match="invalid request field"):
        validate_request({"cmd": "build-recipe", "requestId": "r", "filePath": path, "offsetSeconds": 0})


def test_an_octave_recipe_above_a_file_nyquist_fails_and_one_saved_at_the_lowest_rate_runs_on_all(
    tmp_path: Path,
) -> None:
    service = AnalysisService(AnalysisEngine())
    high = _write(tmp_path / "high.wav", [_tone(1.0, 48000)], 48000)
    low = _write(tmp_path / "low.wav", [_tone(1.0, 16000)], 16000)
    recipe = service.build_recipe(high, bands_per_octave=1)["recipe"]
    with pytest.raises(RecipeExecutionError) as refused:
        _replay(service, recipe, signal=low)
    assert error_kind(refused.value) == "analysis-settings"
    # Saved from the lowest rate shown, the same bands run on both files.
    recipe = service.build_recipe(low, bands_per_octave=1)["recipe"]
    for path in (high, low):
        assert isinstance(_replay(service, recipe, signal=path), NOctFrame)


def test_a_transfer_recipe_saved_from_equal_rates_runs_on_files_at_other_rates(tmp_path: Path) -> None:
    service = AnalysisService(AnalysisEngine())
    reference = _write(tmp_path / "ref.wav", [_tone(1.0, 16000)], 16000)
    response = _write(tmp_path / "resp.wav", [_tone(2.0, 16000)], 16000)
    recipe = service.build_recipe(reference, reference_channel=0, responses=[{"filePath": response, "channelIndex": 0}])
    slow = _write(tmp_path / "slow.wav", [_tone(2.0, 8000)], 8000)
    fast = _write(tmp_path / "fast.wav", [_tone(1.0, 48000)], 48000)

    result = _replay(service, recipe["recipe"], reference=fast, response=slow)

    assert _gain_db(result, 1000)[0] == pytest.approx(20 * np.log10(2), abs=0.2)


@pytest.mark.parametrize("response_rate", [8000, 96000])
def test_a_transfer_recipe_is_saved_whatever_the_rates_of_its_files(tmp_path: Path, response_rate: int) -> None:
    # A stand-in at a high rate has far fewer samples at the reference's rate: it must still fill the window.
    service = AnalysisService(AnalysisEngine())
    reference = _write(tmp_path / "ref.wav", [_tone(1.0, 16000)], 16000)
    response = _write(tmp_path / "resp.wav", [_tone(2.0, response_rate)], response_rate)

    recipe = service.build_recipe(reference, reference_channel=0, responses=[{"filePath": response, "channelIndex": 0}])

    result = _replay(service, recipe["recipe"], reference=reference, response=response)
    assert _gain_db(result, 1000)[0] == pytest.approx(20 * np.log10(2), abs=0.2)


def test_entry_scan_recipe_file_is_the_generated_recipe() -> None:
    from services.recipe_builder import entry_scan_recipe

    path = Path(__file__).parent / "recipes" / "entry-scan.recipe.json"
    assert json.loads(path.read_text()) == entry_scan_recipe()
    assert [operation for operation, _ in _operations(entry_scan_recipe())] == [
        "wandas.audio.highpass_filter",
        "wandas.frame.time_slice",
        "wandas.audio.welch",
    ]


def test_the_saved_transfer_fixture_the_step_bar_opens_is_what_save_as_recipe_writes() -> None:
    from services.recipe_builder import RecipeSource, transfer_recipe

    path = Path(__file__).resolve().parents[1] / "src" / "test" / "fixtures" / "savedTransfer.recipe.json"
    sources = [RecipeSource(1, 16000.0), RecipeSource(1, 16000.0)]
    built = transfer_recipe(sources, 0, [(1, 0)], n_fft=1024, hop_length=256, window="hann")
    assert json.loads(path.read_text()) == built
