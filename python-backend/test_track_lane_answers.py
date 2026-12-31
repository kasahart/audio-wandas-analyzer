"""A Tracks row's kept answers (tracks_answers.py): each channel's samples and its STFT's levels.

- The samples kept are the recording's own, every one, and are made once (an answer under a key never changes).
- The levels kept are every STFT cell's, never averaged to be drawn: against wandas directly.
- With the automatic settings a time window's levels are of the window's own STFT (R3); with settings given they are
  the whole file's.
- The figure service draws the two as a band lane and an image lane on a linear frequency axis from 0 Hz.
- A channel's extents are named beside them, and asked alone they are kept without the samples and levels.
- A recording shorter than the STFT's window keeps its samples and says why it names no levels.
"""

from __future__ import annotations

import subprocess
import sys
import threading
from pathlib import Path
from typing import Any, cast

import numpy as np
import pytest
import soundfile as sf
import wandas as wd

from services import analysis_engine
from services.analysis_engine import AnalysisEngine, compute_spectrogram
from services.analysis_service import AnalysisService
from services.analyzer import resolve_stft_params
from services.answer_store import EXTENTS, STORE
from services.tracks_answers import ImageData, SignalData
from transport.command_dispatch import dispatch, validate_request

SOUND = Path(__file__).resolve().parents[1] / "src" / "test" / "fixtures" / "changing-stereo.wav"


@pytest.fixture
def service() -> AnalysisService:
    return AnalysisService(AnalysisEngine())


def test_the_samples_kept_are_the_recordings_own_and_are_made_once(service: AnalysisService) -> None:
    answers = service.track_answers(SOUND, spectrogram=False)
    _, frame, _ = service.engine.get_analysis(SOUND)
    samples = np.asarray(frame.data)
    assert [channel["channelIndex"] for channel in answers["channels"]] == [0, 1]
    assert all("image" not in channel for channel in answers["channels"])
    kept = [STORE.get(channel["signal"]) for channel in answers["channels"]]
    for index, signal in enumerate(kept):
        assert isinstance(signal, SignalData)
        assert signal.rate == frame.sampling_rate
        np.testing.assert_array_equal(signal.values, samples[index])
    assert answers["durationSeconds"] == frame.n_samples / frame.sampling_rate
    # Asked again: the same keys, and the arrays the store holds already (nothing is read or copied again).
    again = service.track_answers(SOUND, spectrogram=False)
    assert again["channels"] == answers["channels"]
    assert all(STORE.get(channel["signal"]) is kept[index] for index, channel in enumerate(again["channels"]))


def test_a_recording_read_in_parts_gives_the_same_samples_extents_and_facts(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    samples = np.random.default_rng(3).uniform(-0.9, 0.9, (30_011, 2)).astype(np.float32)
    samples[[100, 9_000, 9_001, 30_010], 0] = 1.0  # at full scale in three parts of the four
    samples[20_000, 1] = -0.95
    sf.write(tmp_path / "long.wav", samples, 8000, subtype="FLOAT")

    def answers() -> tuple[object, list[SignalData]]:
        STORE.clear()
        EXTENTS.clear()
        service = AnalysisService(AnalysisEngine())
        channels = service.track_answers(tmp_path / "long.wav")["channels"]
        signals = [STORE.get(channel["signal"]) for channel in channels]
        extents = [EXTENTS.get(channel["signalExtent"]) for channel in channels]
        held = [answer for answer in (*signals, *extents) if isinstance(answer, SignalData)]
        assert len(held) == 4
        return service.analyze(tmp_path / "long.wav")["channels"], held

    facts, whole = answers()
    monkeypatch.setattr(analysis_engine, "PART_SAMPLES", 2 * 8_000)
    facts_of_parts, parts = answers()
    assert facts_of_parts == facts
    for one, other in zip(parts, whole, strict=True):
        assert one.values.dtype == other.values.dtype and one.values.tobytes() == other.values.tobytes()
    np.testing.assert_array_equal(parts[0].values, samples[:, 0])
    np.testing.assert_array_equal(parts[3].values, [samples[:, 1].min(), samples[:, 1].max()])


def test_the_levels_kept_are_every_cell_of_the_whole_files_stft(service: AnalysisService) -> None:
    answers = service.track_answers(SOUND)
    _, frame, _ = service.engine.get_analysis(SOUND)
    n_fft, hop, window = resolve_stft_params(int(frame.n_samples), None)
    assert (answers["windowSize"], answers["hopSize"], answers["windowed"]) == (n_fft, hop, False)
    stft = compute_spectrogram(frame, n_fft, hop, window)
    levels = np.asarray(stft.dB)
    for index, channel in enumerate(answers["channels"]):
        image = STORE.get(channel["image"])
        assert isinstance(image, ImageData)
        assert image.values.shape == (n_fft // 2 + 1, stft.n_frames)
        np.testing.assert_allclose(image.values, np.maximum(levels[index], -300.0), atol=1e-4)
        np.testing.assert_allclose(image.ys, np.asarray(stft.freqs))
        assert image.xs.size == stft.n_frames
        assert (image.x_limits, image.y_limits) == ((0.0, answers["durationSeconds"]), (0.0, frame.sampling_rate / 2))


def test_a_time_windows_levels_are_of_its_own_stft_with_the_automatic_settings(service: AnalysisService) -> None:
    window = (0.4, 0.5)
    whole = service.track_answers(SOUND)
    zoomed = service.track_answers(SOUND, time_window=window)
    assert zoomed["windowed"] is True
    assert zoomed["hopSize"] < whole["hopSize"]
    # The answer names the STFT of the analysis the row shows, not the window's finer hop: the screen takes a row's
    # answer only when it is of the analysis it shows (lazyResponses.ts isOfShownVersion), and would drop this one.
    assert zoomed["stftSignature"] == whole["stftSignature"] == service.analyze(SOUND)["stftSignature"]
    assert zoomed["channels"][0]["image"] != whole["channels"][0]["image"]
    # The samples are the whole recording's either way.
    assert zoomed["channels"][0]["signal"] == whole["channels"][0]["signal"]
    for channel in zoomed["channels"]:
        image = STORE.get(channel["image"])
        assert isinstance(image, ImageData)
        # The frames in the window, and one beside each end.
        seconds = whole["durationSeconds"]
        inside = (image.xs >= window[0] * seconds) & (image.xs <= window[1] * seconds)
        assert inside[1:-1].all() and inside.sum() >= image.xs.size - 2
    # The colours are the whole recording's: the window's own STFT says the whole file's lowest and highest level.
    for index, channel in enumerate(zoomed["channels"]):
        of_whole, of_window = STORE.get(whole["channels"][index]["image"]), STORE.get(channel["image"])
        assert isinstance(of_whole, ImageData) and isinstance(of_window, ImageData)
        assert of_whole.extent == (float(of_whole.values.min()), float(of_whole.values.max()))
        assert of_window.extent == of_whole.extent
    # Asked again, with the hop the window's STFT has (not made again).
    assert service.track_answers(SOUND, time_window=window) == zoomed


def test_with_stft_settings_given_the_levels_are_the_whole_files_whatever_the_window(service: AnalysisService) -> None:
    options = {"nFft": 256, "overlapPercent": 50, "window": "hann"}
    whole = service.track_answers(SOUND, stft_options=options)
    zoomed = service.track_answers(SOUND, stft_options=options, time_window=(0.4, 0.5))
    assert zoomed["windowed"] is False
    assert zoomed["channels"] == whole["channels"]
    assert (whole["windowSize"], whole["hopSize"]) == (256, 128)


def _ask(command: str, **payload: Any) -> dict[str, Any]:
    return dict(dispatch(validate_request({"cmd": command, "requestId": "r", **payload}), None))  # type: ignore[arg-type]


def test_a_row_is_drawn_as_a_band_lane_and_an_image_lane_on_a_linear_frequency_axis(service: AnalysisService) -> None:
    answers = service.track_answers(SOUND)
    channel = answers["channels"][0]
    keys = [channel["signal"], channel["image"]]
    try:
        picture = _ask(
            "figure-draw",
            figureId="track-row-test",
            generation=1,
            requestNumber=1,
            spec={
                "lanes": [
                    {"id": "wave", "kind": "band", "lines": [{"id": "s", "of": {"key": keys[0]}}]},
                    {"id": "spec", "kind": "image", "lines": [{"id": "i", "of": {"key": keys[1]}}]},
                ],
                "keys": [{"key": key, "state": "usable", "version": key} for key in keys],
            },
            width=900,
            height=240,
            view={"x": [0.0, answers["durationSeconds"]]},
            selection=None,
        )
    finally:
        _ask("figure-release", figureId="track-row-test")
    assert picture["status"] == "picture", picture
    wave, image = picture["lanes"]
    # As fine as the old lane drew it, a cell per pixel: more rows than one per two pixels of a lane that is at most
    # half the figure's 240 px (the comparison bench's heatmaps keep one cell per two pixels).
    assert len(image["image"]["cells"]) > 240 / 2 / 2
    assert image["axis"]["yScale"] == "linear"
    assert image["range"]["y"] == [0.0, answers["sampleRateHz"] / 2]
    # A zoom or a pan keeps the colours: the colour range is of the whole recording's levels, not of the cells on
    # screen (a quiet stretch on screen is not brightened).
    try:
        zoomed = _ask(
            "figure-draw",
            figureId="track-row-zoom",
            generation=1,
            requestNumber=1,
            spec={
                "lanes": [{"id": "spec", "kind": "image", "lines": [{"id": "i", "of": {"key": keys[1]}}]}],
                "keys": [{"key": keys[1], "state": "usable", "version": keys[1]}],
            },
            width=900,
            height=240,
            view={"x": [0.0, 0.2], "lanes": [{"lane": "spec", "y": [3000.0, 4000.0]}]},
            selection=None,
        )
    finally:
        _ask("figure-release", figureId="track-row-zoom")
    assert zoomed["lanes"][0]["range"]["colour"] == image["range"]["colour"] == image["whole"]["colour"]
    # Both lanes are drawn over the time the screen asks for (the rows share one time axis).
    assert wave["range"]["x"] == image["range"]["x"] == [0.0, answers["durationSeconds"]]


def test_the_command_answers_the_keys_and_no_value(service: AnalysisService) -> None:
    asked = {"cmd": "track-answers", "requestId": "r", "filePath": str(SOUND), "startNorm": 0.4, "endNorm": 0.5}
    reply = dict(dispatch(validate_request(asked), service))
    assert reply == service.track_answers(SOUND, time_window=(0.4, 0.5))
    assert reply["windowed"] is True
    names = {"channelIndex", "level", "unit", "signal", "image", "signalExtent", "imageExtent"}
    assert all(set(channel) == names for channel in reply["channels"])
    # A row that shows no spectrogram asks for the samples alone.
    alone = dict(dispatch(validate_request({**asked, "spectrogram": False}), service))
    assert all("image" not in channel and "signal" in channel for channel in alone["channels"])


def test_a_channels_extents_are_named_beside_its_answers_and_alone_without_them(service: AnalysisService) -> None:
    STORE.clear()
    EXTENTS.clear()
    # Asked alone (a recording that is not on screen, for the rows' linked scale): no sample and no level is kept.
    alone = service.track_answers(SOUND, extents=True)
    assert STORE.nbytes() == 0
    assert all("signal" not in channel and "image" not in channel for channel in alone["channels"])
    _, frame, _ = service.engine.get_analysis(SOUND)
    samples = np.asarray(frame.data)
    n_fft, hop, window = resolve_stft_params(int(frame.n_samples), None)
    levels = np.asarray(compute_spectrogram(frame, n_fft, hop, window).dB)
    for index, channel in enumerate(alone["channels"]):
        signal, image = EXTENTS.get(channel["signalExtent"]), EXTENTS.get(channel["imageExtent"])
        assert isinstance(signal, SignalData) and isinstance(image, ImageData)
        assert list(signal.values) == [float(samples[index].min()), float(samples[index].max())]
        above = levels[index][levels[index] > -300.0]
        assert image.extent is not None
        np.testing.assert_allclose(image.extent, (above.min(), above.max()), atol=1e-4)
    # With the row's own answers the same extents are named; a window's answers name the whole file's too.
    whole = service.track_answers(SOUND)
    windowed = service.track_answers(SOUND, time_window=(0.4, 0.5))
    for reply in (whole, windowed):
        assert [(c["signalExtent"], c["imageExtent"]) for c in reply["channels"]] == [
            (c["signalExtent"], c["imageExtent"]) for c in alone["channels"]
        ]
    # Without a spectrogram, the samples' extents alone.
    plain = service.track_answers(SOUND, spectrogram=False, extents=True)
    assert all("imageExtent" not in channel and "signalExtent" in channel for channel in plain["channels"])


def test_a_recording_shorter_than_the_stft_window_keeps_its_samples_and_says_why_it_has_no_levels(
    service: AnalysisService, tmp_path: Path
) -> None:
    import soundfile as sf

    short = tmp_path / "short.wav"
    samples = (0.25 * np.sin(2 * np.pi * 440 * np.arange(1000) / 8000)).astype(np.float32)
    sf.write(short, samples, 8000, subtype="FLOAT")
    # An FFT size set by hand for longer recordings: 1000 samples are under half a window of 4096.
    options = {"nFft": 4096, "overlapPercent": 50, "window": "hann"}
    answers = service.track_answers(short, stft_options=options)
    assert answers["noLevels"] == "too-short"
    (channel,) = answers["channels"]
    assert "image" not in channel and "imageExtent" not in channel
    kept = STORE.get(channel["signal"])
    assert isinstance(kept, SignalData)
    np.testing.assert_array_equal(kept.values, samples)
    assert "signalExtent" in channel
    # Its extents alone say the same; with a window that fits, the levels are there and nothing is said.
    assert service.track_answers(short, stft_options=options, extents=True)["noLevels"] == "too-short"
    fits = service.track_answers(short, stft_options={"nFft": 256, "overlapPercent": 50, "window": "hann"})
    assert "noLevels" not in fits and "image" in fits["channels"][0]


def test_an_stft_that_does_not_fit_in_the_memory_is_refused_before_it_is_computed_and_a_fitting_overlap_is_named(
    service: AnalysisService, monkeypatch: pytest.MonkeyPatch
) -> None:
    rule = (
        "Rule: with settings given by hand the memory of an STFT is estimated before it is computed (issue #1220)."
        " Fix: room_for_stft, stft_fits (services/analysis_engine.py)"
    )
    count = int(service.engine.get_file(SOUND).frame.n_samples)
    channels = int(service.engine.get_file(SOUND).frame.n_channels)
    per_cell = analysis_engine.STFT_BYTES_PER_CELL

    def needs(overlap: int) -> int:
        return (count // round(256 * (1 - overlap / 100)) + 2) * 129 * channels * per_cell

    monkeypatch.setattr(analysis_engine, "SMALL_STFT_BYTES", 0)
    monkeypatch.setattr("services.free_memory.free_memory_bytes", lambda: needs(60))
    computed: list[int] = []
    compute = analysis_engine.compute_spectrogram

    def counted(frame: object, n_fft: int, hop: int, window: str) -> object:
        computed.append(hop)
        return compute(frame, n_fft, hop, window)  # type: ignore[arg-type]

    monkeypatch.setattr(analysis_engine, "compute_spectrogram", counted)

    def answers(overlap: int) -> dict[str, object]:
        options = {"nFft": 256, "overlapPercent": overlap, "window": "hann"}
        return dict(service.track_answers(SOUND, stft_options=options))

    refused = answers(75)
    assert (refused.get("noLevels"), refused.get("fittingOverlapPercent"), computed) == ("no-memory", 60, []), rule
    channel = cast(list[dict[str, object]], refused["channels"])[0]
    assert "signal" in channel and "image" not in channel, "the waveform is drawn all the same. " + rule
    fits = answers(50)
    assert "noLevels" not in fits and "image" in cast(list[dict[str, object]], fits["channels"])[0]
    # One that is small enough to be computed without asking is recommended only where it fits too.
    monkeypatch.setattr(analysis_engine, "SMALL_STFT_BYTES", needs(60))
    monkeypatch.setattr("services.free_memory.free_memory_bytes", lambda: needs(55))
    named = answers(75).get("fittingOverlapPercent")
    assert isinstance(named, int) and needs(named) <= needs(55), rule
    monkeypatch.setattr(analysis_engine, "SMALL_STFT_BYTES", 0)
    # The automatic settings name none: they are what "use the default analysis" would say.
    monkeypatch.setattr("services.free_memory.free_memory_bytes", lambda: 1000)
    automatic = dict(service.track_answers(SOUND, scale="log"))
    assert "noLevels" not in automatic and "fittingOverlapPercent" not in automatic, rule
    assert all("image" not in channel for channel in cast(list[dict[str, object]], automatic["channels"])), rule
    # The memory would do, and nothing could keep the levels.
    monkeypatch.setattr("services.free_memory.free_memory_bytes", lambda: None)
    monkeypatch.setattr(type(STORE), "has_room", lambda _store, _nbytes: False)
    unkept = answers(67)
    assert all("image" not in channel for channel in cast(list[dict[str, object]], unkept["channels"])), rule
    assert "noLevels" not in unkept, rule


def test_the_default_analysis_is_recommended_only_where_it_fits(
    service: AnalysisService, monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    count = 8000 * 400
    path = tmp_path / "long.wav"
    sf.write(path, np.zeros(count, dtype=np.float32), 8000, subtype="FLOAT")
    n_fft, hop, _window = resolve_stft_params(count, None)
    default = (count // hop + 2) * (n_fft // 2 + 1) * analysis_engine.STFT_BYTES_PER_CELL
    monkeypatch.setattr(analysis_engine, "SMALL_STFT_BYTES", 0)
    for free, said in ((default, "no-memory"), (default - 1, None)):
        monkeypatch.setattr("services.free_memory.free_memory_bytes", lambda free=free: free)
        options = {"nFft": 256, "overlapPercent": 50, "window": "hann"}
        refused = dict(service.track_answers(path, stft_options=options))
        assert (refused.get("noLevels"), "fittingOverlapPercent" in refused) == (said, False), (
            "Rule: a row never recommends settings that are refused next (issue #1220)."
            " Fix: track_answers (services/analysis_service.py)"
        )


def test_large_stfts_are_computed_one_after_another_with_their_levels(
    service: AnalysisService, monkeypatch: pytest.MonkeyPatch
) -> None:
    rule = (
        "Rule: a large STFT is held to the memory free now, so the next one waits until the levels of the one before"
        " are made and kept too (issue #1220). Fix: large_stft around all that is made of a whole STFT"
        " (services/analysis_engine.py, analysis_service.py)"
    )
    from services import tracks_answers

    monkeypatch.setattr(analysis_engine, "SMALL_STFT_BYTES", 0)
    service.engine.get_file(SOUND)
    keeping, go_on, second = threading.Event(), threading.Event(), threading.Event()
    keep, compute = tracks_answers.keep_track_image, analysis_engine.compute_spectrogram

    def held(*args: object, **named: object) -> object:
        keeping.set()
        assert go_on.wait(30)
        return keep(*args, **named)  # type: ignore[arg-type]

    def counted(frame: object, n_fft: int, hop: int, window: str) -> object:
        if n_fft == 512:
            second.set()
        return compute(frame, n_fft, hop, window)  # type: ignore[arg-type]

    monkeypatch.setattr(tracks_answers, "keep_track_image", held)
    monkeypatch.setattr(analysis_engine, "compute_spectrogram", counted)
    replies: dict[int, dict[str, object]] = {}

    def ask(n_fft: int) -> None:
        # An overlap no other test asks for: levels kept already would not be computed.
        options = {"nFft": n_fft, "overlapPercent": 37, "window": "hann"}
        replies[n_fft] = dict(service.track_answers(SOUND, stft_options=options))

    threads = [threading.Thread(target=ask, args=(n_fft,), daemon=True) for n_fft in (256, 512)]
    threads[0].start()
    assert keeping.wait(30)
    threads[1].start()
    assert not second.wait(0.5), rule
    go_on.set()
    for thread in threads:
        thread.join(30)
    assert second.is_set() and sorted(replies) == [256, 512], rule
    assert all("noLevels" not in reply for reply in replies.values())


def test_a_large_stft_waits_for_another_process_of_the_app(tmp_path: Path) -> None:
    from services.machine_turn import MachineTurn

    rule = (
        "Rule: the tiles' worker processes and the panel's process take turns at large STFTs (issue #1220)."
        " Fix: services/machine_turn.py"
    )
    lock = tmp_path / "turn.lock"
    code = (
        "import sys, time; from pathlib import Path; from services.machine_turn import MachineTurn\n"
        "with MachineTurn(Path(sys.argv[1])).taken():\n    print('taken', flush=True); sys.stdin.read()"
    )
    other = subprocess.Popen(  # noqa: S603 - this Python, on the code above.
        [sys.executable, "-c", code, str(lock)],
        cwd=Path(__file__).parent,
        stdin=subprocess.PIPE,
        stdout=subprocess.PIPE,
        text=True,
    )
    assert other.stdin is not None and other.stdout is not None
    taken = threading.Event()

    def take() -> None:
        turn = MachineTurn(lock)
        with turn.taken(), turn.taken():  # A thread that has it may take it again.
            taken.set()

    try:
        assert other.stdout.readline().strip() == "taken"
        waiting = threading.Thread(target=take, daemon=True)
        waiting.start()
        assert not taken.wait(0.5), rule
        other.kill()  # A process that is ended gives its turn back too.
        assert taken.wait(30), rule
        waiting.join(30)
    finally:
        other.kill()
        other.communicate()


def test_an_overviews_cells_say_the_stretch_they_are_the_largest_of_and_the_cursor_spectrum_is_of_its_own_window(
    service: AnalysisService, tmp_path: Path
) -> None:
    rate = 8000
    samples = np.random.default_rng(2).normal(0, 0.01, rate * 400).astype(np.float32)
    path = tmp_path / "long.wav"
    sf.write(path, samples, rate, subtype="FLOAT")
    n_fft, hop, window = resolve_stft_params(samples.size, None)
    assert hop > n_fft

    def image(reply: object) -> ImageData:
        kept = STORE.get(cast(Any, reply)["channels"][0]["image"])
        assert isinstance(kept, ImageData)
        return kept

    assert image(service.track_answers(path)).column_span == hop / rate
    # Zoomed until its windows touch, a column is one window's again.
    assert image(service.track_answers(path, time_window=(0.4, 0.41))).column_span is None
    # The overview is kept now: the spectrum at the cursor is still of the window there, not of its column.
    found = service.slice_rows(path, cursor_norm=0.5)
    alone = wd.read(path)[:, found.start_sample : found.end_sample].astype(np.float64).fft(n_fft=n_fft, window=window)
    (
        np.testing.assert_array_equal(found.rows, np.asarray(alone.dB).reshape(1, -1)),
        (
            "Rule: a column that is the largest of a stretch is no spectrum at a time (issue #1299)."
            " Fix: slice_rows (services/analysis_service.py)"
        ),
    )
