"""The Tracks screen's two bottom figures as the figure service draws their kept lines (tracks_answers.py): what the
axes are named of and where they end with nothing specified. Each test keeps lines of known values and draws them
through the backend's own command.

- A gain between two units is a transfer level: its axis says the units' ratio.
- Recordings of different sample rates on one lane: the axis across reaches the highest Nyquist frequency.
- 1/N-octave bands: the axis across reaches the outer edges of the first and last band, so every bar is whole.
- A spectrum on a linear axis is drawn from 0 Hz, so its 0 Hz bin counts in the automatic range up.
- The cursor spectrum's level axis is of the whole recording (its STFT's extent, or its band levels' across it), not
  of the window at the cursor: it stays still as the cursor moves, in every mode (#1060, #1062). Of that extent only
  the bins on the axis count: a DC offset is no point of a log frequency axis.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile as sf

from frames.level_identity import level_identity
from services.analysis_engine import AnalysisEngine, compute_spectrogram
from services.analysis_service import AnalysisService
from services.analyzer import resolve_stft_params
from services.answer_store import EXTENTS, STORE
from services.tracks_answers import ImageData, LineData, keep_pair_lines, keep_track_image_extent
from transport.command_dispatch import dispatch, validate_request

FS = level_identity("FS", 1.0, "dBFS")


def _ask(command: str, **payload: Any) -> dict[str, Any]:
    return dict(dispatch(validate_request({"cmd": command, "requestId": "r", **payload}), None))  # type: ignore[arg-type]


_drawn = iter(range(1_000_000))


def _draw(name: str, lanes: list[dict[str, Any]], view: dict[str, Any] | None = None) -> dict[str, Any]:
    # A figure id is drawn once: a released figure's id is not taken again.
    figure = f"{name}-{next(_drawn)}"
    keys = [line["of"]["key"] for lane in lanes for line in lane["lines"]]
    keys += [key for lane in lanes for key in lane.get("scaleWith", []) if key not in keys]
    try:
        picture = _ask(
            "figure-draw",
            figureId=figure,
            generation=1,
            requestNumber=1,
            spec={"lanes": lanes, "keys": [{"key": key, "state": "usable", "version": key} for key in keys]},
            width=900,
            height=240,
            view=view,
            selection=None,
        )
    finally:
        _ask("figure-release", figureId=figure)
    assert picture["status"] == "picture", picture
    return picture


def _lane(name: str, keys: list[str], **more: Any) -> dict[str, Any]:
    return {"id": name, "kind": "lines", "lines": [{"id": key, "of": {"key": key}} for key in keys], **more}


def _keep(key: str, line: LineData) -> str:
    STORE.put(key, line)
    assert STORE.has(key)
    return key


def _spectrum(key: str, rate: float, values: np.ndarray, scale: str = "log") -> str:
    xs = np.fft.rfftfreq(2 * (values.size - 1), 1.0 / rate)
    limits = (20.0 if scale == "log" else 0.0, rate / 2)
    return _keep(key, LineData(xs, values, FS, "level", None, "frequency", scale, limits))  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("identity", "unit"),
    [(level_identity("Pa*s^2/m", 1.0, ""), "Pa*s^2/m"), (level_identity("1", 1.0, ""), None)],
)
def test_a_gain_between_two_units_is_drawn_as_a_transfer_level_of_their_ratio(identity: Any, unit: str | None) -> None:
    rows = np.vstack([np.linspace(-20.0, 0.0, 129), np.zeros(129), np.ones(129)])
    keys = keep_pair_lines({"test": f"transfer-unit-{unit}"}, rows, identity, 8000.0, 256, "log")
    assert keys is not None
    picture = _draw("tracks-ranges-gain", [_lane("gain", [keys["gain"]], axis="own")])
    axis = picture["lanes"][0]["axis"]
    assert axis["of"] == "gain"
    # The page names the axis 伝達レベル [unit] where the picture says a unit, 利得 [dB] where it says none
    # (src/webview/figure/axisNames.ts).
    assert axis.get("valueUnit") == unit


@pytest.mark.parametrize("order", [("low", "high"), ("high", "low")])
def test_recordings_of_two_sample_rates_are_drawn_to_the_higher_nyquist_frequency(order: tuple[str, str]) -> None:
    keys = {
        "low": _spectrum("tracks-ranges-8k", 8000.0, np.full(129, -40.0)),
        "high": _spectrum("tracks-ranges-48k", 48000.0, np.full(129, -30.0)),
    }
    picture = _draw("tracks-ranges-rates", [_lane("spectrum", [keys[name] for name in order])])
    assert len(picture["lanes"][0]["lines"]) == 2
    assert picture["lanes"][0]["range"]["x"] == [20.0, 24000.0]


def test_octave_bands_are_drawn_to_the_outer_edges_of_the_first_and_last_band() -> None:
    centres = np.array([125.0, 250.0, 500.0, 1000.0, 2000.0])
    edges = (125.0 / 2**0.5, 2000.0 * 2**0.5)
    key = _keep(
        "tracks-ranges-bands",
        LineData(centres, np.array([-30.0, -20.0, -10.0, -20.0, -30.0]), FS, "level", None, "band", "log", edges),
    )
    picture = _draw("tracks-ranges-bands", [_lane("spectrum", [key])])
    assert picture["lanes"][0]["range"]["x"] == pytest.approx(list(edges))


def test_a_linear_spectrum_counts_its_0_hz_bin_in_the_range_up_and_a_log_one_does_not() -> None:
    values = np.full(129, -80.0)
    values[0] = -10.0  # a DC offset far above everything else
    linear = _draw(
        "tracks-ranges-dc", [_lane("spectrum", [_spectrum("tracks-ranges-dc-linear", 8000.0, values, "linear")])]
    )
    assert linear["lanes"][0]["range"]["x"][0] == 0.0
    assert linear["lanes"][0]["range"]["y"][1] >= -10.0
    # On a log axis 0 Hz is not on the axis: it is neither drawn nor counted.
    log = _draw("tracks-ranges-dc", [_lane("spectrum", [_spectrum("tracks-ranges-dc-log", 8000.0, values, "log")])])
    assert log["lanes"][0]["range"]["y"][1] < -10.0


def test_the_cursor_spectrums_level_axis_is_of_the_whole_recording_and_stays_still_as_the_cursor_moves() -> None:
    # Two windows of one recording: a quiet one and a loud one. The whole file's STFT reaches from -95 to -12 dBFS.
    extent = "tracks-ranges-whole-extent"
    assert keep_track_image_extent(extent, (-95.0, -12.0), FS)
    quiet = np.full(129, -90.0)
    quiet[20] = -60.0
    loud = np.full(129, -70.0)
    loud[40] = -15.0
    axes = []
    for name, values in (("quiet", quiet), ("loud", loud)):
        key = _spectrum(f"tracks-ranges-cursor-{name}", 8000.0, values, "linear")
        alone = _draw("tracks-ranges-cursor", [_lane("spectrum", [key])])["lanes"][0]["range"]["y"]
        shared = _draw("tracks-ranges-cursor", [_lane("spectrum", [key], scaleWith=[extent])])["lanes"][0]["range"]["y"]
        # Of the window alone the axis is that window's; with the whole recording's extent it reaches it.
        assert shared[0] <= -95.0 and shared[1] >= -12.0, shared
        assert alone != shared
        axes.append(shared)
    # The same axis at both places: the cursor moved, the axis did not.
    assert axes[0] == axes[1]


def test_the_cursor_spectrums_level_axis_leaves_out_another_references_extent_and_a_typed_range_still_wins() -> None:
    other = "tracks-ranges-other-extent"
    assert keep_track_image_extent(other, (-200.0, 40.0), level_identity("Pa", 2e-5, "dB SPL"))
    values = np.full(129, -60.0)
    values[10] = -30.0
    key = _spectrum("tracks-ranges-cursor-other", 8000.0, values, "linear")
    alone = _draw("tracks-ranges-cursor", [_lane("spectrum", [key])])["lanes"][0]["range"]["y"]
    shared = _draw("tracks-ranges-cursor", [_lane("spectrum", [key], scaleWith=[other])])["lanes"][0]["range"]["y"]
    assert shared == alone
    extent = "tracks-ranges-typed-extent"
    assert keep_track_image_extent(extent, (-95.0, -12.0), FS)
    typed = _draw(
        "tracks-ranges-cursor",
        [_lane("spectrum", [key], scaleWith=[extent])],
        view={"lanes": [{"lane": "spectrum", "y": [-50.0, -20.0]}]},
    )["lanes"][0]["range"]["y"]
    assert typed == [-50.0, -20.0]


def test_a_dc_offset_off_the_log_frequency_axis_does_not_set_the_cursor_spectrums_level_axis(tmp_path: Path) -> None:
    # A 440 Hz tone 54 dB under a DC offset (an accelerometer with gravity, a biased microphone). On a log frequency
    # axis 0 Hz is no point of the line, so the whole-file extent the axis shares counts only the bins on that axis.
    rate = 16000
    t = np.arange(rate) / rate
    path = tmp_path / "dc-offset.wav"
    # The offset rises and falls slowly (a quarter second each way): no step at the file's ends spreads it over the
    # bins on the axis.
    ramp = np.clip(np.minimum(t, t[-1] - t) / 0.25, 0.0, 1.0)
    offset = 0.5 * (1 - np.cos(np.pi * ramp)) / 2
    sf.write(path, offset + 0.001 * np.sin(2 * np.pi * 440 * t), rate, subtype="FLOAT")
    service = AnalysisService(AnalysisEngine())
    (channel,) = service.track_answers(path, extents=True)["channels"]
    extent = channel["imageExtent"]
    image = EXTENTS.get(extent)
    assert isinstance(image, ImageData) and image.log_extent_known
    _, frame, _ = service.engine.get_analysis(path)
    n_fft, hop, window = resolve_stft_params(int(frame.n_samples), None)
    stft = compute_spectrogram(frame, n_fft, hop, window)
    column = np.asarray(stft.dB)[..., np.asarray(stft.dB).shape[-1] // 2].reshape(-1)
    freqs = np.asarray(stft.freqs, dtype=np.float64)
    shown = column[freqs >= 20.0].max()
    levels = np.asarray(stft.dB).reshape(freqs.size, -1)
    on_axis = levels[freqs >= 20.0].max()
    assert column[0] > on_axis + 30.0, "the test's DC bin is far above every bin on the log axis, at any time"
    for scale in ("log", "linear"):
        key = _keep(
            f"tracks-ranges-dc-cursor-{scale}",
            LineData(freqs, column, FS, "level", None, "frequency", scale, (20.0 if scale == "log" else 0.0, rate / 2)),  # type: ignore[arg-type]
        )
        alone = _draw("tracks-ranges-dc-cursor", [_lane("spectrum", [key])])["lanes"][0]["range"]["y"]
        shared = _draw("tracks-ranges-dc-cursor", [_lane("spectrum", [key], scaleWith=[extent])])["lanes"][0]["range"]
        if scale == "log":
            # Of the bins on the axis only: the line's own top, not the DC bin's.
            assert shared["y"][1] < column[0] - 20.0, shared
            assert shared["y"][1] >= on_axis >= shown, (shared, alone)
        else:
            # A linear axis draws 0 Hz: its bin counts, as the line's own does.
            assert shared["y"][1] >= column[0], shared


def _louder_end(path: Path, rate: int = 16000, seconds: float = 6.0) -> Path:
    # Quiet noise throughout, and a 1 kHz tone 40 dB over it in the last third: a cursor at the start reads levels
    # far under those at the end.
    t = np.arange(int(rate * seconds)) / rate
    noise = 0.001 * np.random.default_rng(1062).standard_normal(t.size)
    tone = np.where(t >= seconds * 2 / 3, 0.3, 0.0) * np.sin(2 * np.pi * 1000 * t)
    sf.write(path, noise + tone, rate, subtype="FLOAT")
    return path


@pytest.mark.parametrize("bands", [None, 1, 3])
def test_every_cursor_answer_names_its_whole_recordings_extent_and_the_level_axis_stays_still(
    tmp_path: Path, bands: int | None
) -> None:
    # The cursor answers name the whole recording's level extent of what their lines are, in every mode (FFT, 1/1
    # and 1/3 octave), with no row asked first (#1062): drawn with it, the axis is the same wherever the cursor is.
    path = _louder_end(tmp_path / "louder-end.wav")
    service = AnalysisService(AnalysisEngine())
    more: dict[str, Any] = {"bands_per_octave": bands} if bands else {}
    axes, alone_axes, peaks = [], [], []
    for cursor in (0.1, 0.5, 0.9):
        (channel,) = service.cursor_answers(path, cursor_norm=cursor, **more)["channels"]
        assert "extent" in channel, channel
        image = EXTENTS.get(channel["extent"])
        assert isinstance(image, ImageData) and image.log_extent_known
        line = STORE.get(channel["key"])
        assert isinstance(line, LineData)
        peaks.append(float(line.values.max()))
        lane = _lane("spectrum", [channel["key"]])
        alone_axes.append(_draw("tracks-ranges-every-mode", [lane])["lanes"][0]["range"]["y"])
        lane = _lane("spectrum", [channel["key"]], scaleWith=[channel["extent"]])
        axes.append(_draw("tracks-ranges-every-mode", [lane])["lanes"][0]["range"]["y"])
    assert alone_axes[0] != alone_axes[2], "the test's start and end are far apart: of the lines alone the axis jumps"
    assert axes[0] == axes[1] == axes[2], axes
    assert axes[0][1] >= max(peaks), (axes, peaks)
    if bands is None:
        # A spectrum's extent is its row's: one key, whichever asked first.
        (row,) = service.track_answers(path, extents=True)["channels"]
        assert row["imageExtent"] == channel["extent"]


def test_the_band_extent_is_of_windows_side_by_side_and_of_a_bounded_number_on_a_long_recording() -> None:
    from services.analysis_service import BAND_EXTENT_MAX_WINDOWS, band_window_starts

    # Every sample is in a window: side by side from the start, the last one ending at the file end.
    assert band_window_starts(1000, 300) == [0, 300, 600, 700]
    assert band_window_starts(200, 300) == [0]
    long = band_window_starts(10_000_000, 1000)
    assert len(long) == BAND_EXTENT_MAX_WINDOWS
    assert long[0] == 0 and long[-1] == 10_000_000 - 1000


def test_a_silent_channels_band_extent_is_kept_too_and_not_made_again_as_the_cursor_moves(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # A stereo file with a muted channel: its extent is kept like any other (its bands at wandas' floor), so a cursor
    # move asks only the bands of the line, never the whole recording again.
    import services.analysis_service as analysis_service

    rate = 16000
    t = np.arange(rate * 3) / rate
    path = tmp_path / "one-muted.wav"
    sf.write(path, np.stack([0.1 * np.sin(2 * np.pi * 1000 * t), np.zeros_like(t)], axis=1), rate, subtype="FLOAT")
    service = AnalysisService(AnalysisEngine())
    asked: list[int] = []
    band_rows = analysis_service._band_rows

    def counted(*args: Any) -> np.ndarray:
        asked.append(1)
        return band_rows(*args)

    monkeypatch.setattr(analysis_service, "_band_rows", counted)
    first = service.cursor_answers(path, cursor_norm=0.2, bands_per_octave=3)["channels"]
    made = len(asked)
    assert made > 2, "the first answer makes the whole recording's band extent"
    second = service.cursor_answers(path, cursor_norm=0.8, bands_per_octave=3)["channels"]
    assert len(asked) == made + 1, "a later cursor asks the line's bands alone"
    assert [channel.get("extent") for channel in first] == [channel.get("extent") for channel in second]
    muted = EXTENTS.get(second[1]["extent"])
    assert isinstance(muted, ImageData) and muted.log_extent_known


def test_a_short_event_between_the_thinned_band_windows_widens_the_axis_once_and_it_never_narrows(
    tmp_path: Path,
) -> None:
    # A long recording's band extent is of at most BAND_EXTENT_MAX_WINDOWS windows: a short loud event between them
    # is in no window. The line on it widens the kept extent, and the axis stays that wide wherever the cursor goes.
    from services.analysis_service import band_window_starts

    rate, seconds = 16000, 60.0
    t = np.arange(int(rate * seconds)) / rate
    service = AnalysisService(AnalysisEngine())
    noise = 0.001 * np.random.default_rng(10621).standard_normal(t.size)
    path = tmp_path / "quiet.wav"
    sf.write(path, noise, rate, subtype="FLOAT")
    found = service.cursor_answers(path, cursor_norm=0.1, bands_per_octave=1)
    window = round((found["windowEndNorm"] - found["windowStartNorm"]) * t.size)
    starts = band_window_starts(t.size, window)
    assert len(starts) == 48 and starts[1] - starts[0] > 2 * window, "the windows are thinned on this recording"
    # The event sits between the first two windows, wholly outside both.
    begin = starts[0] + window + (starts[1] - starts[0] - window) // 4
    event = (t >= begin / rate) & (t < (begin + window) / rate)
    path = tmp_path / "event.wav"
    sf.write(path, noise + np.where(event, 0.3, 0.0) * np.sin(2 * np.pi * 1000 * t), rate, subtype="FLOAT")
    on_event = (begin + window / 2) / t.size

    def axis(cursor: float) -> tuple[list[float], float]:
        (channel,) = service.cursor_answers(path, cursor_norm=cursor, bands_per_octave=1)["channels"]
        line = STORE.get(channel["key"])
        assert isinstance(line, LineData)
        lane = _lane("spectrum", [channel["key"]], scaleWith=[channel["extent"]])
        return _draw("tracks-ranges-thinned", [lane])["lanes"][0]["range"]["y"], float(line.values.max())

    quiet_before, quiet_peak = axis(0.9)
    event_axis, event_peak = axis(on_event)
    assert event_peak > quiet_peak + 30.0, "the event is far above the rest and in no thinned window"
    assert event_axis[1] >= event_peak
    # Once seen, the event stays in the axis: back on the quiet part it does not narrow again.
    for cursor in (0.9, 0.5, 0.1):
        assert axis(cursor)[0] == event_axis
    assert quiet_before != event_axis


def test_without_a_whole_stft_the_cursor_spectrum_still_answers_and_its_lines_widen_the_axis(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    # The browser's Worker refuses a whole STFT over its memory budget: the cursor's line is still answered (one
    # window's FFT), and the lines seen make the extent the axis is of.
    from services.backend_errors import MemoryBudgetError

    path = _louder_end(tmp_path / "over-budget.wav")
    service = AnalysisService(AnalysisEngine())

    def over_budget(*_args: Any, **_kwargs: Any) -> Any:
        raise MemoryBudgetError("STFT exceeds prototype estimated memory budget; lower the overlap")

    monkeypatch.setattr(service.engine, "get_spectrogram", over_budget)
    axes = []
    for cursor in (0.9, 0.1):
        (channel,) = service.cursor_answers(path, cursor_norm=cursor)["channels"]
        assert "key" in channel and "extent" in channel
        lane = _lane("spectrum", [channel["key"]], scaleWith=[channel["extent"]])
        axes.append(_draw("tracks-ranges-over-budget", [lane])["lanes"][0]["range"]["y"])
    # The loud end was seen first: the quiet start keeps its axis.
    assert axes[0] == axes[1]
