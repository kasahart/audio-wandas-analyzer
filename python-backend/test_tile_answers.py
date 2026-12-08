"""A recording's tile picture (tile_answers.py): one channel's STFT levels, thinned once and kept by key.

- A recording that is not a track is answered: the command needs the file alone.
- The STFT is the one a Tracks row of the whole recording shows; levels with no more cells than a tile keeps are
  kept cell for cell.
- Levels with more cells are thinned: each kept cell is the loudest of its block, at the block's middle.
- For a log frequency axis the rows are cut in log-spaced bands: the low rows stay apart.
- A picture the store holds is not made again; the extent kept beside it is the whole STFT's.
- The figure service draws the picture as an image lane, and tiles share a colour range by their extents.
- A recording shorter than half the STFT's window names no picture and says why; a channel it has not is refused.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile as sf

from services import tile_answers
from services.analysis_engine import AnalysisEngine, compute_spectrogram
from services.analysis_service import AnalysisService
from services.analyzer import resolve_stft_params
from services.answer_store import EXTENTS, STORE
from services.backend_errors import AnalysisSettingsError
from services.tile_answers import thinned
from services.tracks_answers import ImageData, level_extent
from transport.command_dispatch import dispatch, validate_request
from transport.protocol_schema import result_violation

SOUND = Path(__file__).resolve().parents[1] / "src" / "test" / "fixtures" / "changing-stereo.wav"


@pytest.fixture
def service() -> AnalysisService:
    return AnalysisService(AnalysisEngine())


def _levels(service: AnalysisService, channel: int) -> tuple[np.ndarray, np.ndarray]:
    _, frame, _ = service.engine.get_analysis(SOUND)
    n_fft, hop, window = resolve_stft_params(int(frame.n_samples), None)
    stft = compute_spectrogram(frame.get_channel(channel), n_fft, hop, window)
    levels = np.asarray(stft.dB)
    return (levels[0] if levels.ndim == 3 else levels), np.asarray(stft.freqs, dtype=np.float64)


def test_a_recording_that_is_no_track_is_answered_through_the_command(service: AnalysisService) -> None:
    command = {"cmd": "tile-answers", "requestId": "r", "filePath": str(SOUND), "channel": 1}
    answers = dict(dispatch(validate_request(command), service))
    assert result_violation("tile-answers", {"requestId": "r", **answers}) is None
    assert (answers["channelIndex"], answers["channelCount"]) == (1, 2)
    assert answers["calibrated"] is False
    assert isinstance(STORE.get(str(answers["image"])), ImageData)
    assert EXTENTS.has(str(answers["imageExtent"]))


def test_few_cells_are_kept_cell_for_cell_and_the_extent_is_the_whole_stfts(
    service: AnalysisService, monkeypatch: pytest.MonkeyPatch
) -> None:
    levels, freqs = _levels(service, 0)
    monkeypatch.setattr(tile_answers, "TILE_COLUMNS", levels.shape[1])
    monkeypatch.setattr(tile_answers, "TILE_ROWS", levels.shape[0])
    answers = service.tile_answers(SOUND)
    image = STORE.get(answers["image"])
    assert isinstance(image, ImageData)
    np.testing.assert_allclose(image.values, np.maximum(levels, -300.0))
    np.testing.assert_array_equal(image.ys, freqs)
    assert image.extent == level_extent(levels)
    assert image.x_limits == (0.0, answers["durationSeconds"]) and image.y_limits == (0.0, float(freqs[-1]))
    # The answer says the picture's frequency axis: tiles of other sample rates are shown over one range by it.
    assert (answers["frequencyLowHz"], answers["frequencyHighHz"]) == (0.0, float(freqs[-1]))


def test_more_cells_are_thinned_to_the_loudest_of_each_block() -> None:
    levels = np.random.default_rng(3).normal(-60.0, 10.0, (300, 700))
    levels[5, 7] = 40.0  # one cell far above its neighbours: a click a frame long
    centres, freqs = np.arange(700) * 0.01, np.arange(300) * 10.0
    pooled, xs, ys = thinned(levels, centres, freqs)
    assert pooled.shape == (tile_answers.TILE_ROWS, tile_answers.TILE_COLUMNS) and xs.size == 256 and ys.size == 256
    # Block i of n cells in 256 blocks starts at cell i * n // 256: blocks of neighbours, none more than a cell
    # longer than another.
    rows = np.split(np.arange(300), (np.arange(1, 256) * 300) // 256)
    columns = np.split(np.arange(700), (np.arange(1, 256) * 700) // 256)
    assert {len(row) for row in rows} == {1, 2} and {len(column) for column in columns} == {2, 3}
    expected = np.array([[levels[np.ix_(row, column)].max() for column in columns] for row in rows])
    np.testing.assert_array_equal(pooled, expected)
    assert pooled.max() == 40.0
    np.testing.assert_allclose(xs, [(centres[column[0]] + centres[column[-1]]) / 2 for column in columns])
    np.testing.assert_allclose(ys, [(freqs[row[0]] + freqs[row[-1]]) / 2 for row in rows])


def test_blocks_are_cut_evenly_and_a_cell_without_a_value_counts_for_none(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(tile_answers, "TILE_COLUMNS", 4)
    monkeypatch.setattr(tile_answers, "TILE_ROWS", 3)
    levels = np.arange(6 * 10, dtype=np.float64).reshape(6, 10)
    levels[1, 1] = np.nan
    levels[0, 0] = 500.0
    centres, freqs = np.arange(10) * 0.5, np.arange(6) * 100.0
    pooled, xs, ys = thinned(levels, centres, freqs)
    # Columns 0-1, 2-4, 5-6, 7-9; rows 0-1, 2-3, 4-5.
    assert pooled.shape == (3, 4)
    assert pooled[0, 0] == 500.0
    np.testing.assert_array_equal(pooled[:, 3], [19.0, 39.0, 59.0])
    np.testing.assert_array_equal(pooled[1], [31.0, 34.0, 36.0, 39.0])
    np.testing.assert_array_equal(xs, [0.25, 1.5, 2.75, 4.0])
    np.testing.assert_array_equal(ys, [50.0, 250.0, 450.0])


def test_for_a_log_axis_the_low_rows_stay_apart_and_the_high_ones_share_log_spaced_bands() -> None:
    # A 2048-point STFT at 48 kHz: 1025 rows, 23.4 Hz apart. Cut evenly, rows 0-3 (0 to 70 Hz) would be one cell,
    # a sixth of a log axis's height from 20 Hz.
    freqs = np.arange(1025) * 48000 / 2048
    levels = np.full((1025, 4), -80.0)
    levels[1, :2] = -6.0  # 23 Hz in the first half
    levels[3, 2:] = -6.0  # 70 Hz in the second
    levels[1000, 1] = -3.0
    pooled, _, ys = thinned(levels, np.arange(4.0), freqs, "log")
    assert pooled.shape[0] == ys.size <= tile_answers.TILE_ROWS
    np.testing.assert_array_equal(ys[:5], freqs[:5])
    np.testing.assert_array_equal(pooled[1], [-6.0, -6.0, -80.0, -80.0])
    np.testing.assert_array_equal(pooled[3], [-80.0, -80.0, -6.0, -6.0])
    # Above, rows of one band are a cell at their geometric middle, the loudest of them kept; the cells' places are
    # log-spaced: no cell is more than two bands from the next.
    assert pooled.max() == -3.0 and np.all(np.diff(ys) > 0)
    band = np.log(freqs[-1] / freqs[1]) / (tile_answers.TILE_ROWS - 1)
    high = ys > 2000
    assert high.sum() > 80 and np.all(np.diff(np.log(ys[high])) < 2 * band)
    # The same levels for a linear axis are cut evenly.
    assert thinned(levels, np.arange(4.0), freqs)[2][0] == pytest.approx(freqs[:5].mean(), abs=30)


def test_a_kept_picture_is_not_made_again(service: AnalysisService) -> None:
    first = service.tile_answers(SOUND)
    held = STORE.get(first["image"])
    again = service.tile_answers(SOUND)
    assert again == first and STORE.get(again["image"]) is held
    # Another channel, another frequency axis: other pictures.
    assert service.tile_answers(SOUND, channel=1)["image"] != first["image"]
    assert service.tile_answers(SOUND, scale="log")["image"] != first["image"]


def _draw(figure: str, key: str, others: list[str]) -> dict[str, Any]:
    lane = {"id": "tile", "kind": "image", "lines": [{"id": "i", "of": {"key": key}}], "scaleWith": others}
    keys = [{"key": name, "state": "usable", "version": name} for name in [key, *others]]
    command = {
        "cmd": "figure-draw",
        "requestId": "r",
        "figureId": figure,
        "generation": 1,
        "requestNumber": 1,
        "spec": {"lanes": [lane], "keys": keys},
        "width": 180,
        "height": 120,
        "view": {},
        "selection": None,
    }
    try:
        return dict(dispatch(validate_request(command), None))  # type: ignore[arg-type]
    finally:
        dispatch(validate_request({"cmd": "figure-release", "requestId": "r", "figureId": figure}), None)  # type: ignore[arg-type]


def test_the_figure_service_draws_tiles_that_share_a_colour_range(service: AnalysisService) -> None:
    tiles = [service.tile_answers(SOUND, channel=index) for index in (0, 1)]
    extents = [tile["imageExtent"] for tile in tiles]
    pictures = [
        _draw(f"tile-test-{index}", tile["image"], [extent for extent in extents if extent != tile["imageExtent"]])
        for index, tile in enumerate(tiles)
    ]
    assert [picture["status"] for picture in pictures] == ["picture", "picture"], pictures
    first, second = (picture["lanes"][0] for picture in pictures)
    whole = [STORE.get(tile["image"]).extent for tile in tiles]  # type: ignore[union-attr]
    assert whole[0] != whole[1]
    assert first["range"]["colour"] == second["range"]["colour"]
    assert first["range"]["x"] == [0.0, tiles[0]["durationSeconds"]]
    assert first["range"]["y"] == [0.0, tiles[0]["sampleRateHz"] / 2]
    # No more cells than the tile has pixels: the figure service thins the kept picture again for the screen.
    assert len(first["image"]["cells"]) <= 120


def test_a_recording_too_short_names_no_picture_and_a_missing_channel_is_refused(
    service: AnalysisService, tmp_path: Path
) -> None:
    short = tmp_path / "short.wav"
    samples = (0.25 * np.sin(2 * np.pi * 440 * np.arange(1000) / 8000)).astype(np.float32)
    sf.write(short, samples, 8000, subtype="FLOAT")
    # An FFT size set by hand for longer recordings: 1000 samples are under half a window of 4096.
    answers = service.tile_answers(short, stft_options={"nFft": 4096, "overlapPercent": 50, "window": "hann"})
    assert answers.get("noLevels") == "too-short" and "image" not in answers and "imageExtent" not in answers
    assert "image" in service.tile_answers(short, stft_options={"nFft": 256, "overlapPercent": 50, "window": "hann"})
    with pytest.raises(AnalysisSettingsError):
        service.tile_answers(SOUND, channel=2)
