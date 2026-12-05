"""The strip under the recording bar (#874, services/live_answers.py): the newest seconds of a take, kept as the
answers a Tracks row is drawn from. Its rule: a full window's picture is the one a row draws of the same seconds
saved as a file, only placed at the window's time in the take."""

from __future__ import annotations

from pathlib import Path

import numpy as np
import soundfile as sf

from services import live_answers
from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.answer_store import STORE
from services.live_answers import LIVE_HELD_SECONDS, LIVE_SECONDS, LiveWindow, keep_live
from services.tracks_answers import ImageData, SignalData
from transport.figure_answers import track_signal_answer_of

RATE = 16000
FIX = "Fix: python-backend/services/live_answers.py"


def _take(seconds: float, channels: int = 2) -> np.ndarray:
    """frames × channels: a tone per channel and a click every second, as the input delivers it."""
    t = np.arange(int(seconds * RATE)) / RATE
    data = np.stack([0.3 * np.sin(2 * np.pi * (440 * (c + 1)) * t) for c in range(channels)], axis=1)
    data[(np.arange(t.size) % RATE) < 8] += 0.5
    return data.astype(np.float32)


def test_the_window_holds_the_newest_seconds_in_order_whatever_the_blocks() -> None:
    window = LiveWindow(RATE, 2, seconds=1.0)
    take = _take(2.5)
    for at in range(0, take.shape[0], 999):
        window.append(take[at : at + 999])
    start, samples = window.snapshot()
    assert start == take.shape[0] - RATE, f"{FIX}: the window starts {RATE} frames before the newest"
    np.testing.assert_array_equal(samples, take[-RATE:].T)
    big = LiveWindow(RATE, 2, seconds=1.0)
    big.append(take)  # one block longer than the window: its newest part
    np.testing.assert_array_equal(big.snapshot()[1], take[-RATE:].T)
    short = LiveWindow(RATE, 2, seconds=1.0)
    short.append(take[:100])
    assert short.snapshot()[0] == 0 and short.snapshot()[1].shape == (2, 100), "a window not full yet starts at 0"


def test_a_full_window_is_drawn_as_a_row_draws_the_same_seconds_saved_as_a_file(tmp_path: Path) -> None:
    take = _take(LIVE_HELD_SECONDS + 3.2)
    window = LiveWindow(RATE, 2)
    for at in range(0, take.shape[0], 1024):
        window.append(take[at : at + 1024])
    start_frame, samples = window.snapshot()
    live = keep_live("take-a", start_frame, samples, RATE)
    start = start_frame / RATE
    assert live["fromSeconds"] == start and abs(live["toSeconds"] - (start + LIVE_HELD_SECONDS)) < 1e-9
    assert live["windowSeconds"] == LIVE_SECONDS, "the strip shows the newest LIVE_SECONDS of what it holds"

    saved = tmp_path / "window.wav"
    sf.write(saved, samples.T, RATE, subtype="FLOAT")
    row = AnalysisService(AnalysisEngine()).track_answers(saved)
    for index, channel in enumerate(live["channels"]):
        mine, its = STORE.get(channel["signal"]), STORE.get(row["channels"][index]["signal"])
        assert isinstance(mine, SignalData) and isinstance(its, SignalData)
        np.testing.assert_array_equal(mine.values, its.values, err_msg=f"{FIX}: the samples are the file's")
        assert mine.identity == its.identity and mine.unit == its.unit, f"{FIX}: dBFS like an uncalibrated file"
        assert mine.start == start
        mine_image, its_image = STORE.get(channel["image"]), STORE.get(row["channels"][index]["image"])
        assert isinstance(mine_image, ImageData) and isinstance(its_image, ImageData)
        np.testing.assert_array_equal(
            mine_image.values, its_image.values, err_msg=f"{FIX}: the levels are wandas' STFT a row is drawn of"
        )
        np.testing.assert_allclose(mine_image.xs, its_image.xs + start, atol=1e-12)
        assert mine_image.x_limits == (start, start + LIVE_HELD_SECONDS)
        signal = track_signal_answer_of(channel["signal"], mine)
        assert signal is not None and signal.start == start, "the figure service places the samples at the take's time"


def test_the_first_moments_show_the_waveform_alone_and_old_snapshots_are_let_go() -> None:
    window = LiveWindow(RATE, 1)
    window.append(_take(0.02, channels=1))
    first = keep_live("take-b", *window.snapshot(), RATE)
    assert "signal" in first["channels"][0] and "image" not in first["channels"][0], (
        f"{FIX}: shorter than half the STFT window, the strip shows the waveform alone"
    )
    kept = []
    for _ in range(3):
        window.append(_take(0.5, channels=1))
        kept.append(keep_live("take-b", *window.snapshot(), RATE)["channels"][0])
    assert not STORE.has(kept[0]["signal"]), f"{FIX}: answers older than the last two snapshots are let go"
    assert STORE.has(kept[1]["signal"]) and STORE.has(kept[2]["image"])
    live_answers.let_go("take-b")
    assert not STORE.has(kept[2]["signal"]), f"{FIX}: an ended take's answers are let go"
