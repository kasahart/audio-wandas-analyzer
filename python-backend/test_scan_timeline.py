"""The comparison on the timeline Tracks shows: a recording with a time offset is drawn, combined and paired at its own
place, its Frame's source_time_offset (services/timeline.py), through the protocol as the comparison asks it.

B is A half as loud and 100 ms late, so an offset of −100 ms puts the same sound at the same time: every expected
value below follows from that, never from what the code answered before.
"""

from __future__ import annotations

import copy
import itertools
import json
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile as sf
import wandas as wd
from wandas.pipeline import RecipePlan

from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.scan_service import _at_slice
from services.stage_combine import STORE, StageData
from transport.command_dispatch import dispatch, validate_request
from transport.protocol_schema import result_violation

RATE = 48000
LATE = 4800
HALF_DB = 20 * np.log10(0.5)
ENTRY = json.loads(
    (Path(__file__).parents[1] / "src" / "test" / "fixtures" / "filteredSpectrum.recipe.json").read_text()
)


def _node(operation: str, version: int, node_id: str = "node-9", given: str = "node-1", **params: object) -> dict:
    entries = sorted([name, value] for name, value in params.items())
    return {
        "id": node_id,
        "operation": operation,
        "version": version,
        "inputs": [given],
        "params": {"$type": "map", "entries": entries},
    }


def _recipe(*steps: dict) -> dict:
    """The entry table's chain up to its time slice (without its highpass: the pair view has none), then ``steps``."""
    recipe = copy.deepcopy(ENTRY)
    [time_slice] = [node for node in recipe["nodes"] if node["id"] == "node-1"]
    recipe["nodes"] = [{**time_slice, "inputs": ["input-0"]}, *steps]
    recipe["output"] = recipe["nodes"][-1]["id"]
    return recipe


STFT = _recipe(_node("wandas.audio.stft", 2, n_fft=1024))
TREND = _recipe(_node("wandas.audio.rms_trend", 3, dB=True))
WELCH = _recipe(_node("wandas.audio.welch", 3, n_fft=1024))
TRANSFER = _recipe(_node("wandas.audio.transfer_function", 2, n_fft=2048, hop_length=1024))
COHERENCE = _recipe(_node("wandas.audio.coherence", 2, n_fft=2048, hop_length=1024))
CORRELATION = _recipe(_node("wandas.audio.cross_correlation", 1, max_lag=0.2))
SOUND = _recipe()
INPUT = "node-input"


@pytest.fixture(scope="module")
def files(tmp_path_factory: pytest.TempPathFactory) -> dict[str, str]:
    folder = tmp_path_factory.mktemp("timeline")
    noise = 0.2 * np.random.default_rng(7).standard_normal(3 * RATE)
    paths = {}
    for name, sound in {
        "a": noise,
        "b": np.concatenate([np.zeros(LATE), noise[:-LATE]]) * 0.5,
        "short": noise[: RATE // 2],
    }.items():
        paths[name] = str(folder / f"{name}.wav")
        sf.write(paths[name], sound, RATE, subtype="FLOAT")
    return paths


@pytest.fixture(scope="module")
def service() -> AnalysisService:
    return AnalysisService(AnalysisEngine())


def _scan(service: AnalysisService, path: str, recipe: dict, stage: str | None = None, **payload: object) -> dict:
    request = {"cmd": "scan", "requestId": "r", "filePath": path, "recipe": recipe, "stage": stage or recipe["output"]}
    result = dict(dispatch(validate_request({**request, **payload}), service))
    assert result_violation("scan", result) is None
    return result


def _kept(result: dict) -> StageData:
    assert result["ok"], result.get("reason")
    kept = STORE.get(result["stage"]["data"])
    assert kept is not None
    return kept


_numbers = itertools.count()


def _figure(kind: str, lines: list[dict], keys: list[str], **lane: object) -> dict[str, Any]:
    """A figure of one lane drawn, then its lines whole (figure-export)."""
    spec = {
        "lanes": [{"id": "lane", "kind": kind, "lines": lines, **lane}],
        "keys": [{"key": key, "state": "usable", "version": key} for key in keys],
    }
    figure = f"timeline-{next(_numbers)}"
    draw = {"figureId": figure, "generation": 1, "requestNumber": 1, "spec": spec, "width": 640, "height": 240}
    asked = validate_request({"cmd": "figure-draw", "requestId": "r", **draw, "view": None, "selection": None})
    picture = dict(dispatch(asked, None))  # type: ignore[arg-type]
    assert result_violation("figure-draw", picture) is None
    return picture


def _delta(kind: str, compare: str, base: list[str]) -> dict[str, Any]:
    lines = [{"id": "delta", "of": {"delta": {"compare": compare, "base": base}}}]
    return _figure(kind, lines, [compare, *base])


def test_with_no_offset_a_scan_on_the_timeline_is_the_scan_of_the_files_own_seconds(files, service) -> None:
    region = {"start": 0.5, "end": 2.25}
    for recipe in (SOUND, STFT, TREND, WELCH):
        for over in ({}, {"region": region}):
            plain = _scan(service, files["a"], recipe, **over)
            moved = _scan(service, files["a"], recipe, offsetSeconds=0, **over)
            assert {**moved, "elapsedMs": 0} == {**plain, "elapsedMs": 0}
    for recipe in (TRANSFER, CORRELATION):
        base = {"filePath": files["a"], "step": "node-9", "recipe": recipe}
        plain = _scan(service, files["b"], recipe, reference=base)
        moved = _scan(service, files["b"], recipe, reference={**base, "offsetSeconds": 0}, offsetSeconds=0)
        assert {**moved, "elapsedMs": 0} == {**plain, "elapsedMs": 0}


def test_an_offset_that_aligns_two_recordings_moves_their_correlation_peak_to_lag_0(files, service) -> None:
    def peak(**payload: object) -> tuple[float, float]:
        base = {"filePath": files["a"], "step": "node-9", "recipe": CORRELATION}
        kept = _kept(_scan(service, files["b"], CORRELATION, reference=base, **payload))
        at = int(np.argmax(np.abs(kept.values)))
        return float(kept.xs[at]), float(kept.values[at])

    late, _ = peak()
    assert late == pytest.approx(0.1, abs=0.5 / RATE)
    lag, coefficient = peak(offsetSeconds=-0.1)
    assert lag == 0 and coefficient == pytest.approx(1, abs=1e-4)
    # The sign is the tracks': 95 ms earlier leaves 5 ms of the delay.
    lag, _ = peak(offsetSeconds=-0.095)
    assert lag == pytest.approx(0.005, abs=0.5 / RATE)


def test_the_lag_between_two_recordings_is_the_same_wherever_the_region_starts(files, service) -> None:
    # An offset between two samples: each recording cut at its own nearest one would now and then be a sample apart.
    base = {"filePath": files["a"], "step": "node-9", "recipe": CORRELATION}
    lags = set()
    for step in range(12):
        region = {"start": 1.0 + step * 0.3 / RATE, "end": 2.0}
        offset = -0.1 + 0.4 / RATE
        kept = _kept(_scan(service, files["b"], CORRELATION, reference=base, offsetSeconds=offset, region=region))
        lags.add(round(float(kept.xs[int(np.argmax(kept.values))]) * RATE))
    assert len(lags) == 1, (
        f"lags of {sorted(lags)} samples. Rule: moving the region leaves the pair as it is (docs/display-rules/R06.md, "
        "時間オフセット). Fix: at_base_sample in python-backend/services/timeline.py"
    )


def test_the_lag_stays_after_a_resampling_before_the_slice(files, service) -> None:
    # The pair starts at a sample of the sound the slice cuts, which is at another rate than the file's.
    recipe = _recipe()
    recipe["nodes"] = [
        _node("wandas.audio.resampling", 1, "node-8", "input-0", target_sr=22050.0),
        _node("wandas.frame.time_slice", 2, "node-7", "node-8", start=0.0, end=1.0),
        {**CORRELATION["nodes"][-1], "inputs": ["node-7"]},
    ]
    recipe["output"] = "node-9"
    base = {"filePath": files["a"], "step": "node-9", "recipe": recipe}
    lags = set()
    for step in range(40):
        region = {"start": 1.0002 + step * 5e-6, "end": 2.0}
        kept = _kept(_scan(service, files["b"], recipe, "node-9", reference=base, offsetSeconds=0.001, region=region))
        lags.add(round(float(kept.xs[int(np.argmax(kept.values))]) * 22050))
    assert len(lags) == 1, (
        f"lags of {sorted(lags)} samples. Rule: moving the region leaves the pair as it is (docs/display-rules/R06.md, "
        "時間オフセット). Fix: _at_slice in python-backend/services/scan_service.py"
    )


@pytest.mark.parametrize("offsets", [(0.0, -0.1), (0.0333, -0.0667), (0.0, -0.09801), (0.4, 0.3)])
@pytest.mark.parametrize("region", [(1.0, 2.5), (1.01234, 2.48765)])
def test_a_recording_over_the_base_gives_the_numbers_of_the_pair_view_under_the_tracks(
    files, service, offsets, region
) -> None:
    ends = {"start": region[0], "end": region[1]}
    channel = {"channelIndex": 0}
    _, params, [(_, pair, _)] = service.pair_rows(
        {"filePath": files["a"], **channel, "offsetSeconds": offsets[0]},
        [{"filePath": files["b"], **channel, "offsetSeconds": offsets[1]}],
        start_seconds=region[0],
        end_seconds=region[1],
        stft_options={"n_fft": 2048, "overlap_percent": 50.0, "window": "hann"},
    )
    assert params == (2048, 1024, "hann") and pair.status == "ok"
    for recipe, row in ((TRANSFER, 0), (COHERENCE, 2)):
        base = {"filePath": files["a"], "step": "node-9", "recipe": recipe, "offsetSeconds": offsets[0]}
        kept = _kept(_scan(service, files["b"], recipe, reference=base, offsetSeconds=offsets[1], region=ends))
        # (The two are computed by other wandas calls: float32 against float64, a millionth of a dB apart.)
        np.testing.assert_allclose(kept.values, pair.rows[row], atol=1e-4)
    if offsets[1] - offsets[0] == pytest.approx(-0.1):
        assert float(np.median(pair.rows[0])) == pytest.approx(HALF_DB, abs=1e-3)


def test_a_pair_made_before_the_slice_is_of_the_time_both_have_at_the_rate_it_is_made_at(files, service) -> None:
    # Resampled first: the two are cut by their times, whatever samples they are then in.
    recipe = _recipe()
    recipe["nodes"] = [
        _node("wandas.audio.resampling", 1, "node-8", "input-0", target_sr=16000.0),
        _node("wandas.audio.coherence", 2, given="node-8", n_fft=1024),
    ]
    recipe["output"] = "node-9"
    base = {"filePath": files["a"], "step": "node-9", "recipe": recipe}
    apart = _kept(_scan(service, files["b"], recipe, "node-9", reference=base))
    kept = _kept(_scan(service, files["b"], recipe, "node-9", reference=base, offsetSeconds=-0.1))
    inside = kept.xs < 7000
    assert np.max(apart.values[inside]) < 0.5 and np.min(kept.values[inside]) > 0.999


@pytest.mark.parametrize("recipe", [STFT, TREND], ids=["spectrogram", "level over time"])
def test_a_step_in_columns_is_computed_at_the_columns_of_a_recording_with_no_offset(files, service, recipe) -> None:
    base, moved = (
        _kept(_scan(service, files["a"], recipe)),
        _kept(_scan(service, files["b"], recipe, offsetSeconds=-0.1)),
    )
    step = base.xs[1] - base.xs[0]
    assert LATE % round(step * RATE) != 0  # 100 ms is no whole number of columns here
    later = round((moved.xs[0] - base.xs[0]) / step)
    first = max(0, later)
    count = min(base.values.shape[-1], moved.values.shape[-1] + later) - first
    np.testing.assert_allclose(moved.xs[first - later :][:count], base.xs[first:][:count], atol=1e-9)
    # Away from the ends (whose windows reach past the sound) each column is A's, half as loud.
    ours, theirs = moved.values[..., first - later :][..., 5 : count - 5], base.values[..., first:][..., 5 : count - 5]
    loud = theirs > -110
    np.testing.assert_allclose((ours - theirs)[loud], HALF_DB, atol=0.05)


def test_the_sound_and_its_events_stand_at_the_recordings_place(files, service) -> None:
    for stage in ("node-input", "node-1"):
        plain = _kept(_scan(service, files["b"], SOUND, stage))
        moved = _kept(_scan(service, files["b"], SOUND, stage, offsetSeconds=-0.1))
        assert moved.start == pytest.approx(plain.start - 0.1, abs=1e-12)
        np.testing.assert_array_equal(moved.values, plain.values)
    trigger = _recipe(_node("wandas.audio.trigger", 1, threshold=0.3, duration=0.05, pre=0.01, channel=0))
    plain = _scan(service, files["b"], trigger)["stage"]["events"]
    moved = _scan(service, files["b"], trigger, offsetSeconds=-0.1)["stage"]["events"]
    assert len(plain) > 0
    assert [event["time"] for event in moved] == pytest.approx([event["time"] - 0.1 for event in plain], abs=1e-9)


def test_a_step_with_no_time_axis_is_of_the_whole_recording_whatever_its_offset(files, service) -> None:
    plain, moved = (_kept(_scan(service, files["b"], WELCH, **over)) for over in ({}, {"offsetSeconds": -0.1}))
    np.testing.assert_array_equal(moved.values, plain.values)
    np.testing.assert_array_equal(moved.xs, plain.xs)


def test_a_region_is_of_the_timeline_and_each_recording_gives_its_own_part(files, service) -> None:
    region = {"start": 1.0, "end": 2.0}
    base = _kept(_scan(service, files["a"], SOUND, region=region))
    moved = _kept(_scan(service, files["b"], SOUND, region=region, offsetSeconds=-0.1))
    assert (moved.start, moved.values.size) == (pytest.approx(1.0), RATE) == (pytest.approx(base.start), RATE)
    np.testing.assert_allclose(moved.values, base.values * 0.5, atol=1e-6)
    # Past its end, or before its start on the timeline, a recording gives what it has (0.15 s of its ends left out).
    ended = _kept(_scan(service, files["b"], SOUND, region={"start": 2.0, "end": 3.0}, offsetSeconds=-0.1))
    assert ended.start == pytest.approx(2.0) and ended.values.size == round((2.9 - 0.15 - 2.0) * RATE)
    begun = _kept(_scan(service, files["b"], SOUND, region={"start": -0.1, "end": 1.0}, offsetSeconds=-0.1))
    assert begun.start == pytest.approx(0.05)
    # The recording with no offset beside it does the same, and refuses it of its own seconds as before.
    still = _kept(_scan(service, files["a"], SOUND, region={"start": -0.1, "end": 1.0}, offsetSeconds=0))
    assert still.start == pytest.approx(0.15)
    assert _scan(service, files["a"], SOUND, region={"start": 2.0, "end": 3.5})["misfit"] == "region-end"


def test_the_lag_is_right_after_a_trim_before_the_slice(files, service) -> None:
    # A trim takes the recordings' own seconds, which an offset puts at two times: the pair is of what both have left.
    recipe = _recipe()
    recipe["nodes"] = [
        _node("wandas.audio.trim", 1, "node-8", "input-0", start=0.5, end=2.5),
        _node("wandas.frame.time_slice", 2, "node-7", "node-8", start=0.0, end=1.0),
        {**CORRELATION["nodes"][-1], "inputs": ["node-7"]},
    ]
    recipe["output"] = "node-9"
    base = {"filePath": files["a"], "step": "node-9", "recipe": recipe}
    for region in ({}, {"region": {"start": 0.3, "end": 2.0}}, {"region": {"start": 1.0, "end": 2.0}}):
        kept = _kept(_scan(service, files["b"], recipe, "node-9", reference=base, offsetSeconds=-0.0665, **region))
        lag = round(float(kept.xs[int(np.argmax(kept.values))]) * RATE)
        assert lag == LATE - 3192, (
            f"{lag} samples with {region or 'no region'}. Rule: a pair is of the same times ("
            "docs/display-rules/R06.md, 時間オフセット). Fix: _at_slice in python-backend/services/scan_service.py"
        )


def test_a_region_before_0_s_is_of_its_own_times_after_a_trim(files, service) -> None:
    # The recording stands at -1 s and keeps its seconds 0.5-2.5: from -0.5 s on the timeline. wandas takes no time
    # before 0, so the slice is given from the start of what the trim left, not of the recording.
    recipe = _recipe()
    recipe["nodes"] = [
        _node("wandas.audio.trim", 1, "node-8", "input-0", start=0.5, end=2.5),
        _node("wandas.frame.time_slice", 2, "node-7", "node-8", start=0.0, end=1.0),
    ]
    recipe["output"] = "node-7"
    noise, _ = sf.read(files["a"], dtype="float32")
    # (Asked from before what is left, the first is all of it from its start on.)
    for asked, start in ((-0.8, -0.5), (-0.4, -0.4), (0.1, 0.1)):
        kept = _kept(_scan(service, files["a"], recipe, offsetSeconds=-1.0, region={"start": asked, "end": 0.6}))
        first = round((start + 1) * RATE)
        np.testing.assert_allclose(
            np.asarray(kept.values).reshape(-1),
            noise[first : first + round((0.6 - start) * RATE)],
            atol=1e-6,
            err_msg="Rule: a region is of the tracks' times (docs/display-rules/R06.md, 時間オフセット). "
            "Fix: _slice_begins in python-backend/services/scan_service.py",
        )


def test_a_region_in_what_a_trim_left_out_answers_alike_before_and_after_0_s(files, service) -> None:
    recipe = _recipe()
    recipe["nodes"] = [
        _node("wandas.audio.trim", 1, "node-8", "input-0", start=0.5, end=2.5),
        _node("wandas.frame.time_slice", 2, "node-7", "node-8", start=0.0, end=1.0),
    ]
    recipe["output"] = "node-7"
    before, after = (
        _scan(service, files["a"], recipe, offsetSeconds=at, region={"start": at + 0.2, "end": at + 0.4})
        for at in (-1.0, 1.0)
    )
    keys = ("ok", "reason", "failedStep")
    assert [before.get(key) for key in keys] == [after.get(key) for key in keys], (
        "Rule: a region is of the tracks' times (docs/display-rules/R06.md, 時間オフセット). "
        "Fix: source_slice in python-backend/services/timeline.py"
    )


def test_the_sound_the_slice_cuts_is_read_after_the_steps_before_it() -> None:
    frame = wd.from_numpy(np.zeros((1, RATE)), RATE).with_source_time_offset(0.2)
    trend = _recipe()
    trend["nodes"] = [
        _node("wandas.audio.rms_trend", 3, "node-8", "input-0", frame_length=2048, hop_length=512),
        _node("wandas.frame.time_slice", 2, "node-7", "node-8", start=0.0, end=1.0),
    ]
    trend["output"] = "node-7"
    fix = "Fix: _at_slice in python-backend/services/scan_service.py"
    assert _at_slice(trend, frame).sampling_rate == RATE / 512, f"a pair starts at a point of the trend. {fix}"
    assert _at_slice(SOUND, frame) is frame, fix


def test_a_region_past_a_short_recordings_end_says_nothing_of_the_steps_before_the_slice(files, service) -> None:
    past = {"start": 100.0, "end": 101.0}
    whole = _kept(_scan(service, files["a"], SOUND, INPUT, region=past))
    np.testing.assert_array_equal(whole.values, _kept(_scan(service, files["a"], SOUND, INPUT)).values)
    assert _scan(service, files["a"], SOUND, region=past)["misfit"] == "region-end"


def test_with_no_common_part_the_scan_says_so_for_good(files, service) -> None:
    beyond = _scan(service, files["b"], SOUND, region={"start": 0.0, "end": 1.0}, offsetSeconds=5.0)
    assert (beyond["ok"], beyond["misfit"], beyond["lasting"]) == (False, "region-outside", True)
    base = {"filePath": files["a"], "step": "node-9", "recipe": COHERENCE}
    apart = _scan(service, files["b"], COHERENCE, reference=base, offsetSeconds=5.0)
    assert (apart["ok"], apart["misfit"], apart["lasting"]) == (False, "no-overlap", True)


def test_a_part_of_the_first_or_last_015_s_alone_is_too_short_not_missing(files, service) -> None:
    rule = (
        "Rule: a refusal says its own reason: the first and last 0.15 s are there and not used "
        "(docs/display-rules.md R1). Fix: whole_spans in python-backend/services/scan_service.py"
    )
    length = _scan(service, files["b"], SOUND, INPUT)["input"]["durationS"]
    # Of a recording 5 s later, the region has its first, then its last, 0.1 s.
    for region in ({"start": 4.0, "end": 5.1}, {"start": 5 + length - 0.1, "end": 6 + length}):
        edge = _scan(service, files["b"], SOUND, region=region, offsetSeconds=5.0)
        assert (edge["ok"], edge.get("misfit"), edge.get("lasting")) == (False, "too-short", True), rule
    # A pair whose recordings meet in the last 0.1 s of the one and the first 0.1 s of the other.
    base = {"filePath": files["a"], "step": "node-9", "recipe": COHERENCE}
    meets = _scan(service, files["a"], SOUND, INPUT)["input"]["durationS"] - 0.1
    pair = _scan(service, files["b"], COHERENCE, reference=base, offsetSeconds=meets)
    assert (pair["ok"], pair.get("misfit"), pair.get("lasting")) == (False, "too-short", True), rule


def test_what_is_before_the_slice_is_of_the_whole_recording_wherever_the_region_is(files, service) -> None:
    """The input and the steps before the slice are drawn whole, also of a recording that has no part of the region."""
    before = _node("wandas.audio.rms_trend", 3, "node-0", "input-0", dB=True)
    recipe = {**SOUND, "nodes": [before, {**SOUND["nodes"][0], "inputs": ["node-0"]}]}
    for stage in ("node-input", "node-0"):
        whole = _kept(_scan(service, files["b"], recipe, stage, offsetSeconds=5.0))
        region = {"start": 0.0, "end": 1.0}
        beside = _kept(_scan(service, files["b"], recipe, stage, region=region, offsetSeconds=5.0))
        np.testing.assert_array_equal(beside.values, whole.values)


@pytest.mark.parametrize("columns", [-3, -6, -7, 3, 7])
@pytest.mark.parametrize("over", [0.0, 0.3 / RATE, 1e-12])
def test_a_step_before_the_slice_starts_with_the_recording_where_that_is_at_a_column(
    files, service, columns, over
) -> None:
    """An offset of whole columns, to half a sample: no sound before the recording's first sample is asked for."""
    before = _node("wandas.audio.rms_trend", 3, "node-0", "input-0", dB=True, hop_length=4800)
    recipe = {**SOUND, "nodes": [before, {**SOUND["nodes"][0], "inputs": ["node-0"]}]}
    plain = _kept(_scan(service, files["a"], recipe, "node-0"))
    moved = _kept(_scan(service, files["a"], recipe, "node-0", offsetSeconds=columns * 0.1 + over))
    np.testing.assert_array_equal(moved.values, plain.values)


def _with_a_click(folder: Path, at: float) -> tuple[str, str]:
    """A recording of a faint noise with a click ``at`` s from its start, and the same with 1 ms of silence before it:
    what that recording is on the timeline with an offset of 1 ms."""
    sound = 1e-4 * np.random.default_rng(0).standard_normal(RATE)
    first, count = round(at * RATE), round(0.003 * RATE)
    sound[first : first + count] += 0.8 * np.sin(2 * np.pi * 6000 * np.arange(count) / RATE) * np.hanning(count)
    paths = str(folder / "click.wav"), str(folder / "later.wav")
    for path, samples in zip(paths, (sound, np.concatenate([np.zeros(48), sound])), strict=True):
        sf.write(path, samples, RATE, subtype="FLOAT")
    return paths


@pytest.mark.parametrize("filtered", [False, True], ids=["alone", "after a filter"])
@pytest.mark.parametrize("at", [0.002, 0.009])
def test_an_offset_loses_no_sound_at_the_start_of_the_recording(tmp_path, service, at, filtered) -> None:
    """A level over time before the slice is of the whole recording: the click at its start is in it at any offset, and
    a filter before it runs from the recording's first sample, not from a later one."""
    path, later = _with_a_click(tmp_path, at)
    steps = [_node("wandas.audio.highpass_filter", 1, "node-7", "input-0", cutoff=100.0, order=4)] if filtered else []
    before = _node("wandas.audio.rms_trend", 3, "node-0", "node-7" if filtered else "input-0", dB=True)
    recipe = {**SOUND, "nodes": [*steps, before, {**SOUND["nodes"][0], "inputs": ["node-0"]}]}
    moved = _kept(_scan(service, path, recipe, "node-0", offsetSeconds=0.001))
    expected = _kept(_scan(service, later, recipe, "node-0"))
    plain = _kept(_scan(service, path, recipe, "node-0"))
    np.testing.assert_allclose(moved.xs, expected.xs, atol=1e-9)
    # (The filter meets the added silence in the file and not at the offset: its own ends, far under the click.)
    np.testing.assert_allclose(moved.values, expected.values, atol=0.05 if filtered else 1e-4)
    assert moved.values.max() == pytest.approx(plain.values.max(), abs=1.0) and plain.values.max() > -30


def test_a_spectrogram_has_the_sound_its_average_spectrum_is_made_of(tmp_path, service) -> None:
    """Of the part analysed too (from 0.15 s on): a click 2.5 ms into it is in the picture and in the spectrum."""
    path, _ = _with_a_click(tmp_path, 0.1525)
    row = round(6000 / (RATE / 1024))
    levels = {}
    for offset in (0.0, 0.001):
        levels[offset] = [
            float(np.max(_kept(_scan(service, path, recipe, offsetSeconds=offset)).values.reshape(513, -1)[row]))
            for recipe in (STFT, WELCH)
        ]
    np.testing.assert_allclose(levels[0.001], levels[0.0], atol=1.5)


@pytest.mark.parametrize("offset", [-0.005, 0.001, 0.005, 0.01, 512 / RATE])
def test_columns_that_hear_the_silence_before_a_recording_are_in_no_comparison(files, service, offset) -> None:
    """The first columns of a recording hear less than a whole window of it. Where two begin at one time that is alike
    in both; where a time offset has them begin apart it is not, and the same steady noise would differ by over 10 dB
    there. The columns are drawn, and a median, a Δ and an overlay are of those that hear sound alone in both."""
    late = {"offsetSeconds": offset}
    still, moved = (_kept(_scan(service, files["a"], TREND, **over)) for over in ({}, late))
    base, compare = (_scan(service, files["a"], TREND, **over)["stage"]["data"] for over in ({}, late))
    [delta] = _delta("lines", compare, [base])["lanes"][0]["lines"]
    of_two = [{"id": "m", "of": {"median": [base, compare]}, "role": "base"}]
    [median] = _figure("lines", of_two, [base, compare])["lanes"][0]["lines"]
    begins = 0.15 + max(0.0, offset)
    window = 2048 / 2 / RATE
    for line in (delta, median):
        assert begins + window - 1e-4 <= line["xs"][0] < begins + window + 512 / RATE
    assert np.abs(delta["values"]).max() < 0.4
    assert min(still.xs[0], moved.xs[0]) < begins + 1e-4  # drawn from its first column all the same

    images = [_scan(service, files["a"], STFT, **over)["stage"]["data"] for over in ({}, late)]
    spectra = _scan(service, files["a"], WELCH)["stage"]["data"]
    lines = [
        {"id": "base1", "of": {"key": images[0]}, "role": "base"},
        {"id": "compare1", "of": {"key": images[1]}, "role": "compare1"},
    ]
    laid = _figure("image", lines, [*images, spectra], fade={"compare": spectra, "base": [spectra]})["lanes"][0]
    assert laid["stack"]["status"] == "drawn"
    assert begins + 512 / RATE - 1e-4 <= laid["range"]["x"][0] < begins + 768 / RATE + 1e-4


def test_recordings_that_begin_at_one_time_are_compared_from_their_first_column(files, service) -> None:
    """With no offset, and where a region cuts a moved recording at the time it cuts the others."""
    for over, late in (({}, {}), ({"region": {"start": 0.5, "end": 1.5}}, {"offsetSeconds": 0.005})):
        base = _scan(service, files["a"], TREND, **over)["stage"]["data"]
        compare = _scan(service, files["b"], TREND, **over, **late)["stage"]["data"]
        [delta] = _delta("lines", compare, [base])["lanes"][0]["lines"]
        first = STORE.get(base)
        assert first is not None and delta["xs"][0] == pytest.approx(first.xs[0], abs=1e-9)


def test_a_trim_after_the_columns_keeps_what_they_hear(files, service) -> None:
    """A trim takes columns off, not the windows of the ones left: a steady noise is as loud in every column compared,
    and a column that hears sound alone is not left out."""
    for trimmed, left_out in (({"start": 0.02}, True), ({"start": 0.1}, False), ({"end": 0.5}, True)):
        trim = _node("wandas.audio.trim", 1, "node-10", "node-9", **trimmed)
        recipe = {**TREND, "nodes": [*TREND["nodes"], trim], "output": "node-10"}
        base, compare = (
            _scan(service, files["a"], recipe, **over)["stage"]["data"] for over in ({}, {"offsetSeconds": 0.01})
        )
        [delta] = _delta("lines", compare, [base])["lanes"][0]["lines"]
        assert np.abs(delta["values"]).max() < 0.4, trimmed
        both = [STORE.get(key) for key in (base, compare)]
        assert all(data is not None for data in both)
        assert bool(delta["xs"][0] > max(data.xs[0] for data in both if data) + 1e-6) == left_out, trimmed


def test_a_window_shorter_than_its_fft_is_what_a_column_hears(files, service) -> None:
    """The zeros an FFT is filled up with are no sound: a column whose window is all in the silence is not drawn."""
    recipe = _recipe(_node("wandas.audio.stft", 2, n_fft=4096, win_length=512, hop_length=512))
    kept = _kept(_scan(service, files["a"], recipe, offsetSeconds=400 / RATE))
    assert kept.xs[0] == pytest.approx(0.15 + 512 / RATE, abs=1e-6)
    assert kept.partial[0] == 1 and np.asarray(kept.values).max(axis=0).min() > -100


def test_a_spectrum_made_of_columns_keeps_all_its_frequencies_at_an_offset(files, service) -> None:
    """A spectrum is over no time: the silence before the recording takes no first point (0 Hz) off it."""
    trend = _node("wandas.audio.rms_trend", 3, "node-8")
    recipe = _recipe(trend, _node("wandas.audio.fft", 2, "node-9", "node-8", n_fft=128))
    plain, moved = (_kept(_scan(service, files["a"], recipe, **over)) for over in ({}, {"offsetSeconds": 0.005}))
    np.testing.assert_allclose(moved.xs, plain.xs)
    assert moved.xs[0] == 0.0 and moved.partial == (0, 0)


def test_a_first_column_at_the_reference_level_is_no_silence(tmp_path, service) -> None:
    """0 dB is a level: the column is drawn where its window has some of the sound."""
    path = str(tmp_path / "loud.wav")
    sf.write(path, np.full(RATE, 2.0), RATE, subtype="FLOAT")
    before = _node("wandas.audio.rms_trend", 3, "node-0", "input-0", dB=True, frame_length=512, hop_length=512)
    recipe = {**SOUND, "nodes": [before, {**SOUND["nodes"][0], "inputs": ["node-0"]}]}
    moved = _kept(_scan(service, path, recipe, "node-0", offsetSeconds=128 / RATE))
    assert moved.xs[0] == pytest.approx(0.0, abs=1e-9) and np.ravel(moved.values)[0] == pytest.approx(0.0, abs=1e-3)


@pytest.mark.parametrize("level", [True, False], ids=["dB", "linear"])
def test_a_column_of_silence_alone_is_not_drawn(files, service, level) -> None:
    """Columns further apart than they are long: the one before a recording that starts between two hears none of it."""
    before = _node("wandas.audio.rms_trend", 3, "node-0", "input-0", dB=level, hop_length=4800)
    recipe = {**SOUND, "nodes": [before, {**SOUND["nodes"][0], "inputs": ["node-0"]}]}
    plain, moved = (
        _kept(_scan(service, files["a"], recipe, "node-0", **over)) for over in ({}, {"offsetSeconds": 0.05})
    )
    np.testing.assert_allclose(moved.xs[:3], plain.xs[1:4], atol=1e-9)
    np.testing.assert_allclose(moved.values[:5], plain.values[1:6], atol=1.0 if level else 0.02)
    assert moved.axis_start == pytest.approx(plain.xs[0], abs=1e-9)


def test_every_step_in_columns_after_another_is_at_the_columns_of_a_recording_with_no_offset(files, service) -> None:
    """Columns of columns: a spectrogram of a level over time is moved by whole columns of its own."""
    recipe = _recipe(
        _node("wandas.audio.rms_trend", 3, "node-8", "node-1", frame_length=256, hop_length=64),
        _node("wandas.audio.stft", 2, "node-9", "node-8", n_fft=128),
    )
    base = _kept(_scan(service, files["a"], recipe))
    step = base.xs[1] - base.xs[0]
    for offset in (0.0377, 0.0877, -0.0377):
        moved = _kept(_scan(service, files["a"], recipe, offsetSeconds=offset))
        apart = moved.xs[0] - base.xs[0]
        assert apart == pytest.approx(np.floor(offset / step) * step, abs=0.5 / RATE + 1e-9)  # (to half a sample)


def test_a_part_of_one_point_is_none(files, service) -> None:
    """Moved so far that the last point of one is the first of the other: a line and a picture need two points."""
    trend, picture = (_kept(_scan(service, files["a"], recipe)) for recipe in (TREND, STFT))
    ends = [float(kept.xs[-1] - kept.xs[0]) for kept in (trend, picture)]
    base = _scan(service, files["a"], TREND)["stage"]["data"]
    moved = _scan(service, files["a"], TREND, offsetSeconds=ends[0])["stage"]["data"]
    one, two = STORE.get(base), STORE.get(moved)
    assert one is not None and two is not None and two.xs[0] == pytest.approx(one.xs[-1])
    line = [{"id": "delta", "of": {"delta": {"compare": base, "base": [base, moved]}}}]
    drawn = _figure("lines", line, [base, moved])
    assert drawn["status"] == "picture" and drawn["lanes"][0]["lines"] == []
    images = [_scan(service, files["a"], STFT, **over)["stage"]["data"] for over in ({}, {"offsetSeconds": ends[1]})]
    spectra = _scan(service, files["a"], WELCH)["stage"]["data"]
    lines = [
        {"id": "base1", "of": {"key": images[0]}, "role": "base"},
        {"id": "compare1", "of": {"key": images[1]}, "role": "compare1"},
    ]
    laid = _figure("image", lines, [*images, spectra], fade={"compare": spectra, "base": [spectra]})["lanes"][0]
    assert laid["stack"]["status"] == "no-overlap"


# (Between two samples too: the same samples are the nearest.)
@pytest.mark.parametrize("offset", [-0.1, -0.1 + 0.3 / RATE, -0.1 - 0.4 / RATE])
def test_a_difference_over_time_is_of_the_same_times(files, service, offset) -> None:
    for kind, recipe, expected in (("lines", TREND, HALF_DB), ("band", SOUND, None)):
        base = _scan(service, files["a"], recipe)["stage"]["data"]
        moved = _scan(service, files["b"], recipe, offsetSeconds=offset)["stage"]["data"]
        picture = _delta(kind, moved, [base])
        [line] = picture["lanes"][0]["lines"]
        drawn = np.array([value for value in line["values"] if value is not None], dtype=float)
        if expected is not None:
            np.testing.assert_allclose(drawn[2:-2], expected, atol=0.05)
        else:
            # Half as loud, sample by sample: the Δ is −0.5 × A, never the difference of two unlike noises.
            samples = STORE.get(base)
            assert samples is not None and np.max(np.abs(drawn)) <= 0.5 * np.max(np.abs(samples.values)) + 1e-6


def test_a_median_over_time_is_of_the_part_every_recording_has_and_none_without_one(files, service) -> None:
    base = _scan(service, files["a"], TREND)["stage"]["data"]
    moved = _scan(service, files["b"], TREND, offsetSeconds=-0.1)["stage"]["data"]
    far = _scan(service, files["b"], TREND, offsetSeconds=60.0)["stage"]["data"]
    line = [{"id": "base", "of": {"median": [base, moved]}, "role": "base"}]
    [drawn] = _figure("lines", line, [base, moved])["lanes"][0]["lines"]
    one, two = STORE.get(base), STORE.get(moved)
    assert one is not None and two is not None
    # From the first column whose window (2048 samples, every 512) is inside both: the third of A, which begins later.
    assert drawn["xs"][0] == pytest.approx(one.xs[2])
    # The mean of two levels 6 dB apart, at A's own times.
    np.testing.assert_allclose(drawn["values"][:20], one.values[2:22] + HALF_DB / 2, atol=0.05)
    apart = _figure("lines", [{"id": "base", "of": {"median": [base, far]}, "role": "base"}], [base, far])
    assert apart["lanes"][0]["lines"] == []
    [counted] = [item for item in apart["members"]["lines"] if item["line"] == "base"]
    assert [item["reason"] for item in counted["excluded"]] == ["other-axis", "other-axis"]


def test_two_spectrograms_are_laid_over_one_another_over_the_part_both_have(files, service) -> None:
    def stack(offset: float) -> dict[str, Any]:
        moved = {"offsetSeconds": offset} if offset else {}
        images = [_scan(service, files["a"], STFT), _scan(service, files["b"], STFT, **moved)]
        spectra = [_scan(service, files[name], WELCH) for name in "ab"]
        base, compare, under, over = (item["stage"]["data"] for item in [*images, *spectra])
        lines = [
            {"id": "base1", "of": {"key": base}, "role": "base"},
            {"id": "compare1", "of": {"key": compare}, "role": "compare1"},
        ]
        fade = {"compare": over, "base": [under]}
        return _figure("image", lines, [base, compare, under, over], fade=fade)["lanes"][0]

    laid = stack(-0.1)
    assert laid["stack"]["status"] == "drawn"
    base = _kept(_scan(service, files["a"], STFT))
    moved = _kept(_scan(service, files["b"], STFT, offsetSeconds=-0.1))
    # The columns whose window (1024 samples) is inside both: B's sound ends at 3 − 0.15 − 0.1 s.
    half = 512 / RATE - 1e-9
    whole = [x for x in base.xs if x >= 0.15 + half], [x for x in moved.xs if x <= 2.75 - half]
    assert laid["range"]["x"] == pytest.approx([whole[0][0], whole[1][-1]])
    assert stack(60.0)["stack"]["status"] == "no-overlap"
    assert stack(0.0)["stack"]["status"] == "drawn"


def test_a_part_is_whole_samples_of_the_recording(files, service) -> None:
    # 1.00001 s at 48 kHz is sample 48000.48; 4704 samples earlier, B gives the same instants, sample for sample.
    region = {"start": 1.00001, "end": 2.00001}
    sound = sf.read(files["b"])[0]
    for offset, first in ((0.0, 48000), (-4704 / RATE, 52704)):
        kept = _kept(_scan(service, files["b"], SOUND, region=region, offsetSeconds=offset))
        assert kept.start == pytest.approx(1.0, abs=1e-12)
        np.testing.assert_array_equal(kept.values, sound[first : first + RATE])
    whole = _kept(_scan(service, files["b"], SOUND, offsetSeconds=-4704 / RATE))
    assert whole.start == pytest.approx((7200 - 4704) / RATE, abs=1e-12)


# --- Against plain wandas: the offset on the Frame, a trim of source times, the operation ---------------------------

GUARD = 0.15  # the ends of a recording its filters ring in, which a scan leaves out


def _draws(count: int) -> list[tuple[float, float, dict[str, float] | None]]:
    """Offsets of the base and of the recording, and a region (None: none), at random."""
    draw = np.random.default_rng(20261225)
    cases = []
    for index in range(count):
        base, own = (float(value) for value in draw.uniform(-0.45, 0.45, 2))
        start = float(draw.uniform(0.0, 1.5))
        region = {"start": start, "end": start + float(draw.uniform(0.3, 1.0))}
        cases.append((0.0 if index % 3 == 0 else base, own, None if index % 5 == 4 else region))
    return cases


def _placed(path: str, offset: float) -> wd.ChannelFrame:
    return wd.read(path).with_source_time_offset(offset)


def _between(frame: wd.ChannelFrame, start: float, end: float) -> wd.ChannelFrame:
    """A trim of source times (from the Frame's own start where they begin before 0, which wandas refuses)."""
    at = float(frame.source_time_offset[0])
    return frame.trim(start, end, reference="source") if start >= 0 else frame.trim(start - at, end - at)


def _after_silence(frame: wd.ChannelFrame, count: int) -> wd.ChannelFrame:
    sound = np.pad(np.asarray(frame.data, dtype=np.float32).reshape(1, -1), ((0, 0), (count, 0)))
    return wd.from_numpy(sound, RATE).with_source_time_offset(frame.source_time[0, 0] - count / RATE)


def _ends(frame: wd.ChannelFrame, region: dict[str, float] | None) -> tuple[float, float]:
    times = frame.source_time[0]
    ends = region or {"start": -np.inf, "end": np.inf}
    return max(times[0] + GUARD, ends["start"]), min(times[-1] + 1 / RATE - GUARD, ends["end"])


@pytest.mark.parametrize(("base_offset", "offset", "region"), _draws(20))
def test_a_scan_is_plain_wandas_on_the_frame_with_the_offset(files, service, base_offset, offset, region) -> None:
    over = {"offsetSeconds": offset, **({"region": region} if region else {})}
    own, base = _placed(files["b"], offset), _placed(files["a"], base_offset)
    start, end = _ends(own, region)
    cut = _between(own, start, end)

    sound = _kept(_scan(service, files["b"], SOUND, **over))
    np.testing.assert_array_equal(sound.values, cut.data.astype(float).reshape(-1))
    assert sound.start == cut.source_time[0, 0]
    spectrum = _kept(_scan(service, files["b"], WELCH, **over))
    np.testing.assert_allclose(spectrum.values, np.asarray(cut.welch(n_fft=1024).dB).reshape(-1), atol=1e-9)

    # A step in columns: with silence before it, from the last of the times a recording with no offset has columns at.
    still = wd.from_numpy(np.zeros((1, 10 * RATE)), RATE).trim(max(GUARD, region["start"] if region else GUARD))
    for recipe, hop, step in ((STFT, 256, "stft"), (TREND, 512, "rms_trend")):
        grid = still.source_time[0, 0] + np.arange(-400, 1200) * hop / RATE
        first = float(grid[grid <= start + 0.5 / RATE][-1])
        begun = _between(own, first, end) if abs(start - first) <= 0.5 / RATE else cut
        columns = _after_silence(begun, max(0, round((begun.source_time[0, 0] - first) * RATE)))
        plain = columns.stft(n_fft=1024) if step == "stft" else columns.rms_trend(dB=True)
        kept = _kept(_scan(service, files["b"], recipe, **over))
        levels = np.asarray(plain.dB if step == "stft" else plain.data).reshape(kept.values.shape)
        np.testing.assert_allclose(kept.values, np.maximum(levels, -300), atol=1e-9)
        times = plain.source_time[0] if step == "rms_trend" else plain.source_time_offset[0] + plain.times
        np.testing.assert_allclose(kept.xs, times, atol=1e-12)
        off_grid = (kept.xs[0] - grid) * RATE
        assert np.min(np.abs(off_grid)) <= 0.5 + 1e-6

    # A pair: what both have, by their own source times.
    (first, last), (other_first, other_last) = _ends(base, region), (start, end)
    first, last = max(first, other_first), min(last, other_last)
    # (From a sample of the base on: the part of the other is then as far from it wherever the region is.)
    first = float(base.source_time[0][base.source_time[0] >= first - 1e-6 / RATE][0])
    theirs, ours = _between(base, first, last), _between(own, first, last)
    count = min(theirs.n_samples, ours.n_samples)
    pair = theirs[:, :count].concat_frame(ours[:, :count], suffix_on_dup="_b")
    settings = {"n_fft": 2048, "hop_length": 1024}
    for recipe, plain in (
        (TRANSFER, pair.transfer_function(**settings).select_pair(1, 0).gain_db),
        (COHERENCE, pair.coherence(**settings).select_pair(1, 0).coherence),
        (CORRELATION, pair.cross_correlation(max_lag=0.2).select_pair(1, 0).coefficients),
    ):
        reference = {"filePath": files["a"], "step": "node-9", "recipe": recipe, "offsetSeconds": base_offset}
        kept = _kept(_scan(service, files["b"], recipe, reference=reference, **over))
        # (wandas computes a pair in float32: a gain is compared as the ratio it is, so that the one at 0 Hz, of which
        # the detrending leaves only the rounding, says no more than its size.)
        expected = np.asarray(plain).reshape(-1)
        if recipe is TRANSFER:
            np.testing.assert_allclose(10 ** (kept.values / 20), 10 ** (expected / 20), rtol=0, atol=5e-6)
        else:
            np.testing.assert_allclose(kept.values, expected, atol=1e-6)


def test_the_reports_recipe_on_frames_with_their_offsets_gives_the_numbers_of_the_comparison(files, service) -> None:
    region = {"start": 0.61237, "end": 2.04321}
    recipe = copy.deepcopy(WELCH)
    recipe["nodes"][0]["params"]["entries"] = [
        ["end", region["end"]],
        ["reference", "source"],
        ["start", region["start"]],
    ]
    plan = RecipePlan.from_dict(recipe)
    for name, offset in (("a", 0.0), ("b", -0.0987)):
        plain = plan.apply({plan.inputs[0].name: _placed(files[name], offset)})
        kept = _kept(_scan(service, files[name], WELCH, region=region, offsetSeconds=offset))
        np.testing.assert_allclose(kept.values, np.asarray(plain.dB).reshape(-1), atol=1e-9)
        # Opened again in the comparison, it is the same step: no offset is applied by it, and none twice.
        again = _kept(_scan(service, files[name], recipe, region=region, offsetSeconds=offset))
        np.testing.assert_array_equal(again.values, kept.values)
