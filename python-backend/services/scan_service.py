"""``scan``: one step of a Recipe over one file, as the comparison asks for it.

The host scans files one at a time. The Recipe is one chain: its steps up to its time slice run as one plan
with the slice set to the region the user picked (the Recipe's own slice bounds never apply), and each
step after it runs on the frame the step before gave, so a step that fails is named (``failedStep``).
``stage`` names the step whose Frame the result describes (stage_view.py) and whose full values are kept for
the figure service (stage_combine.STORE). Nothing else is measured of the file.

A file that cannot be scanned is a result, not an error: ``{"ok": false, "reason": "<one line>"}`` lets
the screen keep a ✕ row while the scan moves on to the next file. (``error`` would read as the error
envelope every host checks replies for.)
"""

from __future__ import annotations

import contextvars
import functools
import gc
import hashlib
import json
import math
import re
import sys
import threading
import time
import traceback
from collections.abc import Collection, Iterator, Mapping, Sequence
from contextlib import contextmanager
from typing import TYPE_CHECKING, Any, Literal, TypedDict

import dask.array as da
import dask.config
import dask.local
import dask.threaded
import numpy as np
import soundfile as sf
import wandas as wd
from wandas.core.base_frame import BaseFrame
from wandas.frames.cepstrogram import CepstrogramFrame
from wandas.frames.pairwise import PairwiseFrame
from wandas.frames.roughness import RoughnessFrame
from wandas.frames.segments import FrameSegments
from wandas.frames.spectrogram import SpectrogramFrame
from wandas.pipeline import RecipeExecutionError, RecipePlan, default_recipe_registry
from wandas.pipeline.model import RecipeNode
from wandas.processing.semantic import thaw_params

from frames import analysis_spec as spec
from frames.level_identity import level_identity
from frames.stage_view import (
    SIGNAL_VALUE_BYTES,
    FrameReading,
    StageView,
    channel_unit,
    describe,
    first_is_silence,
    half_window_s,
    is_time_signal,
    read_frame,
    without_first,
)
from services.analyzer import has_full_scale
from services.backend_errors import InputError, MemoryBudgetError, lasting_failure
from services.calibration_profile import CalibrationStatus, resolve_calibration_profile
from services.cut_region import region_from_surroundings
from services.free_memory import MEMORY_IS_SHORT, free_memory_bytes
from services.machine_turn import LARGE_COMPUTATION
from services.stage_combine import STORE, stage_data
from services.timeline import (
    Cut,
    Heard,
    Place,
    at_base_sample,
    common_span,
    region_ends,
    sample_time,
    source_slice,
    span_of,
)

if TYPE_CHECKING:
    from typing_extensions import NotRequired

    from services.analysis_engine import AnalysisEngine, CachedAnalysis

TIME_SLICE_OPERATION = "wandas.frame.time_slice"


class ScanReference(TypedDict):
    """Another recording a cross-channel step pairs each scanned one with (the comparison's base slot)."""

    #: The cross-channel step (node id) whose input is the pair: the reference's channel, then the scanned one's.
    step: str
    #: The reference's own Recipe (its channel row's get_channel), run like the scanned one's up to that step.
    recipe: Mapping[str, object]
    #: The reference recording's own calibration (None: uncalibrated).
    calibration: NotRequired[object]
    #: The reference recording's own place on the tracks' timeline (its Frame's source_time_offset), s; 0 without one.
    offsetSeconds: NotRequired[float]


class ScanRegionEcho(TypedDict):
    start: float
    end: float


class ScanInput(TypedDict):
    id: str
    fs: int
    channels: list[int]
    durationS: float
    unit: str
    ref: float
    #: wandas' name for the channels' level reference: "dBFS", "dB re 1 input unit" (a CSV), "dB SPL re 20 µPa"…
    levelReferenceLabel: str
    calibrationStatus: CalibrationStatus
    fullScale: bool
    #: Each channel's own status (in ``channels``' order): a channel taken alone names its own calibration.
    channelCalibration: NotRequired[list[CalibrationStatus]]
    #: The region the scan was asked for (seconds, exact as sent; null = the whole file), for display and for the
    #: webview to tell requests apart.
    region: NotRequired[ScanRegionEcho | None]
    #: Scanned against the base slot's recording: the status of the base channel the pair is made with.
    baseCalibrationStatus: NotRequired[CalibrationStatus]
    #: Scanned against the base slot's recording: that recording as it was read for the pair (its level is of the
    #: channel the pair is made with). It is asked for in no scan of its own.
    base: NotRequired[ScanInput]
    #: The file's content as read (``CachedAnalysis.content_id``); absent where it is not known.
    sourceContentId: NotRequired[str]


class ScanResult(TypedDict):
    ok: bool
    reason: NotRequired[str]
    input: NotRequired[ScanInput]
    specVersion: NotRequired[int]
    wandasVersion: NotRequired[str]
    elapsedMs: NotRequired[float]
    stage: NotRequired[StageView]
    #: With ``stage``: the step's full-resolution values are over the store's budget, so they are not kept (no
    #: ``data`` key) and nothing is combined of them; the comparison says the base is too large.
    stageDataTooLarge: NotRequired[bool]
    failedStep: NotRequired[str]
    #: With ``ok: false``: the request does not fit this file (its region, channels or Recipe), so asking again
    #: for the same file version, calibration, Recipe and region gives the same answer. Other failures may pass.
    lasting: NotRequired[bool]
    #: With ``lasting``: what does not fit, where the screen has words of its own for it.
    misfit: NotRequired[Misfit]


#: The region ends after the file; less than the average spectrum's FFT is left of the file or region; the average
#: spectrum stands before the steps that need the sound (nothing cuts the region before it); at its time offset the
#: recording has no part of the region; at theirs, it and the base recording have no common part. The
#: sound ends before the step's calculation settles (SETTLING_MARK), so no value of it is left. The computer has no
#: memory free for it (services/free_memory.py).
Misfit = Literal["region-end", "too-short", "order", "region-outside", "no-overlap", "unsettled", "no-memory"]

#: A step whose first values are of a calculation still settling comes as two nodes: the calculation, named by the
#: step's id and this mark, and wandas' trim of its start, which has the step's id (src/shared/recipe/settledStart.ts).
SETTLING_MARK = "-settling"


class MisfitError(InputError):
    """The request does not fit this file in a way the screen words itself (``ScanResult.misfit``)."""

    def __init__(self, misfit: Misfit, message: str) -> None:
        super().__init__(message)
        self.misfit: Misfit = misfit


#: What computing the steps before the slice takes at most for each sample of the recording: 14 bytes measured (a
#: high-pass over 60 min stereo at 48 kHz, 4.5 GiB beside the recording), and the recording's own 4, which are read for
#: it (a long one is left in its file: analysis_engine.left_in_file). Without such steps the region alone is
#: computed and kept: its float32 samples, twice for a moment.
STEP_BYTES_PER_SAMPLE = 18
SLICE_BYTES_PER_SAMPLE = 8

#: Steps that take less than this (20 minutes of stereo at 48 kHz) are computed without asking how much memory is
#: free, beside any other (but where memory is short: the browser version).
SMALL_STEPS_BYTES = 2 << 30


@contextmanager
def _room_for_steps(needed: int) -> Iterator[None]:
    """Around computing a long recording's steps: raises MemoryBudgetError before anything is computed where the free
    memory is not enough (issue #1264): the system ends a process that takes more than there is. One at a time, since
    each is held to the memory free now."""
    if needed <= SMALL_STEPS_BYTES and not MEMORY_IS_SHORT:
        yield
        return
    with LARGE_COMPUTATION.taken():
        free = free_memory_bytes()
        if free is not None and needed > free:
            gc.collect()  # what earlier answers left behind
            free = free_memory_bytes()
        if free is not None and needed > free:
            raise MemoryBudgetError(
                f"The steps of this recording need about {needed / 2**30:.1f} GiB of memory;"
                f" {free / 2**30:.1f} GiB is free"
            )
        yield


def _whole_need(frame: wd.ChannelFrame, steps: Collection[str]) -> int:
    """What ``steps`` take over the whole of ``frame``, in bytes."""
    channels = 1 if CHANNEL_NODE in steps else int(frame.n_channels)
    return int(frame.n_samples) * channels * STEP_BYTES_PER_SAMPLE


def _computed(frame: Any) -> Any:
    """A recording after its steps, computed once and kept: what the memory is asked for first (``_room_for_steps``)."""
    return frame.cache()


def _region_need(frame: wd.ChannelFrame, upstream: Collection[str], region: Any) -> int:
    """What the region of ``frame`` takes, in bytes: with steps before the slice, those over the whole recording."""
    if all(step == CHANNEL_NODE for step in upstream):
        return int(region.n_samples) * int(region.n_channels) * SLICE_BYTES_PER_SAMPLE
    return _whole_need(frame, upstream)


def _cut_region(recipe: Mapping[str, object], plans: ScanPlans, frame: wd.ChannelFrame, region: Any) -> tuple[Any, int]:
    """``region`` of ``frame`` to compute, and what that takes in bytes. After filters alone it is made of the sound
    around it (services/cut_region.py), so that a short region of a long recording costs what the region does."""
    whole = _region_need(frame, plans["upstream"], region)
    filters = [step for step in plans["upstream"] if step != CHANNEL_NODE]
    if not filters:
        return region, whole
    steps = {node.id: (node.operation, node.version, params) for node, params in _decoded_nodes(recipe)}
    near = region_from_surroundings(
        upstream_plan(recipe, filters[-1]), [steps[step] for step in plans["upstream"]], frame, region
    )
    return (region, whole) if near is None else (near[0], math.ceil(whole * near[1] / frame.n_samples))


def _base_need(reference: tuple[CachedAnalysis, ScanReference]) -> int:
    """What the base recording's steps before a pair over both whole files take, in bytes."""
    cached, described = reference
    nodes = RecipePlan.from_dict(dict(described["recipe"])).to_dict()["nodes"]
    return _whole_need(cached.frame, [str(node["id"]) for node in nodes])


def _unsettled() -> MisfitError:
    return MisfitError("unsettled", "The sound ends before the calculation settles: no value is left")


def _check_settled(frame: object) -> None:
    """A line needs two values: a sound that ends before, or as, the calculation settles leaves none to show."""
    if isinstance(frame, wd.ChannelFrame) and frame.n_samples < 2:
        raise _unsettled()


def _named_node(error: BaseException) -> str:
    """The Recipe node wandas names in ``error`` ("" for none)."""
    named = re.search(r"Node: '([^']+)'", str(error))
    return named.group(1) if named else ""


def _settled_steps(recipe: Mapping[str, object]) -> set[str]:
    """The steps that trim the start of a calculation still settling (SETTLING_MARK)."""
    nodes = RecipePlan.from_dict(dict(recipe)).to_dict()["nodes"]
    return {str(node["id"]) for node in nodes if node["inputs"] and node["inputs"][0] == f"{node['id']}{SETTLING_MARK}"}


class StepFailure(InputError):
    """A step of the Recipe failed on this file: the result names it, so the step bar can leave it out."""

    def __init__(self, step: str, error: BaseException) -> None:
        super().__init__(wandas_cause(error))
        self.step = step


def wandas_cause(error: BaseException) -> str:
    """The line that says why: wandas' "Recipe operation failed" errors give it as "Cause: …"."""
    text = str(error).strip()
    for line in text.splitlines():
        if line.strip().startswith("Cause:"):
            return line.strip()[len("Cause:") :].strip()
    return text.splitlines()[0] if text else type(error).__name__


WELCH_OPERATION = "wandas.audio.welch"
# The input as the comparison draws it: the files' signals as they come in, before any step.
INPUT_STAGE = "node-input"
#: The step the webview puts at a chain's head to pick the channel a file is compared as (channelSelection.ts).
CHANNEL_NODE = "node-channel"


def _decoded_nodes(recipe: Mapping[str, object]) -> list[tuple[RecipeNode, dict[str, Any]]]:
    """The Recipe's nodes, each with its parameters as wandas decodes them."""
    return [(node, thaw_params(node.params)) for node in RecipePlan.from_dict(dict(recipe)).nodes]


def welch_params(recipe: Mapping[str, object]) -> dict[str, object]:
    """The FFT length and window of the Recipe's average-spectrum step (without one, the analysis spec's): the
    shortest region a scan takes is one FFT of it, and a long region's Welch step is computed in parts of it."""
    params: dict[str, object] = {"n_fft": spec.WELCH_N_FFT, "window": "hann"}
    for node, values in _decoded_nodes(recipe):
        if node.operation == WELCH_OPERATION:
            params.update({name: values[name] for name in ("n_fft", "window") if name in values})
    return params


def _python_float(value: float) -> float:
    """A float as a schema-3 Recipe (wandas 0.10) writes it: a plain JSON number."""
    return float(value)


def _single_node_plan(node: Mapping[str, object], input_name: str) -> RecipePlan:
    """One Recipe node as a plan of its own, applied to the frame the shared steps produced."""
    return RecipePlan.from_dict(
        {
            "schema": "wandas.recipe",
            # The node comes from RecipePlan.to_dict, which writes schema 3 (plain floats).
            "version": 3,
            "inputs": [{"id": "input-0", "name": input_name, "kind": "frame"}],
            "nodes": [{**node, "id": "node-0", "inputs": ["input-0"]}],
            "output": "node-0",
        }
    )


@functools.cache
def _gives_segments(operation: str, version: int) -> bool:
    returns = next(
        (
            described.returns
            for described in default_recipe_registry().describe()
            if described.operation_id == operation and described.version == version
        ),
        None,
    )
    return isinstance(returns, type) and issubclass(returns, FrameSegments)


def apply_step(plan: RecipePlan, current: object) -> Any:
    """A one-node plan (``_single_node_plan``) applied to the Frame before it, or to the segments a trigger gave.

    A Recipe's input and output are Frames, and a trigger's segments only sit between its nodes: a step that gives
    them, or takes them, is invoked as the Recipe would invoke it, through wandas' registry. A Frame is cached
    (every later step reads it); segments stay lazy slices of the Frame they were cut from.
    """
    [node] = plan.nodes
    if isinstance(current, BaseFrame) and not _gives_segments(node.operation, node.version):
        return _computed(plan.apply({plan.inputs[0].name: current}))
    operation = default_recipe_registry().require(node.operation, node.version)
    result = operation.invoke((current,), node.params)
    return _computed(result) if isinstance(result, BaseFrame) else result


class ScanPlans(TypedDict):
    """The Recipe as the scan runs it: the steps up to the region and each step after it."""

    region: RecipePlan
    #: The chain's steps after the time slice, in order, each a plan over the frame the step before gave.
    steps: list[tuple[str, RecipePlan]]
    #: The steps before the slice (they run over the whole file), by id.
    upstream: list[str]


def _upstream(nodes: Sequence[Mapping[str, object]], target: str) -> set[str]:
    """The ids of `target` and every node it is computed from."""
    by_id = {str(node["id"]): node for node in nodes}
    keep: set[str] = set()
    pending = [target]
    while pending:
        node_id = pending.pop()
        if node_id in by_id and node_id not in keep:
            keep.add(node_id)
            pending.extend(by_id[node_id]["inputs"])  # type: ignore[arg-type]
    return keep


def _chain(full: Mapping[str, object]) -> list[Mapping[str, object]]:
    """The nodes from the input to the output, following each node's first input: the step bar's chain."""
    nodes: list[Mapping[str, object]] = full["nodes"]  # type: ignore[assignment]
    by_id = {node["id"]: node for node in nodes}
    chain: list[Mapping[str, object]] = []
    node_id = full["output"]
    while node_id in by_id:
        chain.insert(0, by_id[node_id])
        node_id = by_id[node_id]["inputs"][0]  # type: ignore[index]
    return chain


def _path(recipe: Mapping[str, object], stage: str) -> list[Mapping[str, object]]:
    """The nodes from the input to ``stage``, in order."""
    return _chain({**RecipePlan.from_dict(dict(recipe)).to_dict(), "output": stage})


def _steps_until(recipe: Mapping[str, object], stage: str, input_name: str) -> list[tuple[str, RecipePlan]]:
    """The steps from the input to ``stage``, each as a plan of its own."""
    return [(str(node["id"]), _single_node_plan(node, input_name)) for node in _path(recipe, stage)]


def _upstream_step(recipe: Mapping[str, object], stage: str, input_name: str, picked: object) -> Any:
    """A step before the slice over the whole file. A trigger there gives segments, which a Recipe cannot output:
    up to the first step giving segments the chain runs as a plan, and from it each step as the scan runs a step
    after the slice (apply_step), so the trigger and what takes its segments (select, drop, average) are drawn."""
    path = _path(recipe, stage)
    first = next(
        (index for index, node in enumerate(path) if _gives_segments(str(node["operation"]), int(node["version"]))),  # type: ignore[call-overload]
        None,
    )
    if first is None:
        return upstream_plan(recipe, stage).apply({input_name: picked})
    before = path[first]["inputs"][0]  # type: ignore[index]
    current: Any = picked if first == 0 else _computed(upstream_plan(recipe, str(before)).apply({input_name: picked}))
    for node in path[first:]:
        current = apply_step(_single_node_plan(node, input_name), current)
    return current


def upstream_plan(recipe: Mapping[str, object], target: str) -> RecipePlan:
    """The Recipe up to one of its steps, which is then its output: that step's Frame over the whole file."""
    full = RecipePlan.from_dict(dict(recipe)).to_dict()
    keep = _upstream(full["nodes"], target)
    return RecipePlan.from_dict(
        {**full, "nodes": [node for node in full["nodes"] if node["id"] in keep], "output": target}
    )


def scan_plans(
    recipe: Mapping[str, object], start: float, end: float, sampling_rate: float, offset: float | None = None
) -> ScanPlans:
    """The Recipe's steps up to its time slice, with the slice set to the region, and each step after it as a plan
    of its own over the frame the step before gave. A Recipe without a slice must end in a time signal and gets a
    slice after its output. ``offset``: where the sound the slice cuts starts on the tracks' timeline, which the region
    is then of (`_slice_begins`)."""
    full = RecipePlan.from_dict(dict(recipe)).to_dict()
    if len([item for item in full["inputs"] if item["kind"] == "frame"]) != 1 or len(full["inputs"]) != 1:
        raise InputError("A scan Recipe needs exactly one frame input")
    slices = [node for node in full["nodes"] if node["operation"] == TIME_SLICE_OPERATION]
    if len(slices) > 1:
        raise InputError("A scan Recipe may slice its input only once")
    times = source_slice(_python_float(start), _python_float(end), offset)
    region_params = {"$type": "map", "entries": [[name, value] for name, value in times.items()]}
    by_id = {node["id"]: node for node in full["nodes"]}
    chain = _chain(full)
    after: list[Mapping[str, object]] = []
    if slices:
        target = slices[0]["id"]
        keep = _upstream(full["nodes"], target)
        ids = [node["id"] for node in chain]
        after = chain[ids.index(target) + 1 :] if target in ids else []
        nodes = [
            # (A slice of source times is version 2's; a saved version 1 keeps its rounding without an offset.)
            {**node, **({"version": 2} if offset is not None else {}), "params": region_params}
            if node["id"] == target
            else node
            for node in full["nodes"]
            if node["id"] in keep
        ]
    else:
        target = "node-region"
        if by_id.get(full["output"], {}).get("operation") == WELCH_OPERATION:
            raise MisfitError("order", "The Recipe must give a time signal before its slice, not a SpectralFrame")
        nodes = list(full["nodes"])
        tail = nodes[-1]["id"] if nodes else full["inputs"][0]["id"]
        nodes.append(
            {"id": target, "operation": TIME_SLICE_OPERATION, "version": 2, "inputs": [tail], "params": region_params}
        )
    region = RecipePlan.from_dict({**full, "nodes": nodes, "output": target})
    return {
        "region": region,
        "steps": [(str(node["id"]), _single_node_plan(node, "region")) for node in after],
        "upstream": [
            str(node["id"]) for node in chain if node["id"] in _upstream(nodes, target) and node["id"] != target
        ],
    }


# A Welch step over a long region runs over parts of this many segments: scipy windows and transforms every
# segment at once, so a 10-minute 48 kHz stereo file would hold about 3.5 GB; a part holds about 130 MB.
WELCH_PART_SEGMENTS = 4096


def _welch_shape(params: Mapping[str, object]) -> tuple[int, int]:
    """The segment length and hop of a Welch step, as wandas defaults them (win_length = n_fft, hop = win // 4)."""
    n_fft = int(params.get("n_fft", spec.WELCH_N_FFT))  # type: ignore[call-overload]
    win = int(params.get("win_length") or n_fft)  # type: ignore[call-overload]
    return win, int(params.get("hop_length") or win // 4)  # type: ignore[call-overload]


def welch_in_parts(plan: RecipePlan, frame: wd.ChannelFrame, params: Mapping[str, object]) -> wd.SpectralFrame | None:
    """The Welch step's result over a long frame, computed over parts of whole segments; None when short.

    Welch is the mean of the segments' power spectra, and each part holds whole segments of the same grid
    (a part starts at its first segment), so the segment-weighted mean of the parts' power is the result over
    the whole frame. Only memory changes: the parts are computed one after another. A median of the
    segments is not the parts' mean, so any other average is computed whole.
    """
    if str(params.get("average", "mean")) != "mean":
        return None
    win, hop = _welch_shape(params)
    total = (frame.n_samples - win) // hop + 1 if frame.n_samples >= win else 0
    if total <= WELCH_PART_SEGMENTS:
        return None
    power: np.ndarray | None = None
    first: wd.SpectralFrame | None = None
    history: list[Mapping[str, object]] = []
    for start_segment in range(0, total, WELCH_PART_SEGMENTS):
        count = min(WELCH_PART_SEGMENTS, total - start_segment)
        start = start_segment * hop
        region = frame[:, start : start + (count - 1) * hop + win]
        part = plan.apply({"region": region})
        amplitude = np.asarray(part.data).reshape(frame.n_channels, -1)
        if first is None:
            # The steps of the result: the frame's own, then the plan's (without the cut into parts).
            first, history = part, [*frame.operation_history, *part.operation_history[len(region.operation_history) :]]
        # The step's spectrum is an amplitude whose square is proportional to the segments' mean power.
        weighted = np.abs(amplitude) ** 2 * count
        power = weighted if power is None else power + weighted
    assert first is not None and power is not None
    return wd.SpectralFrame(
        data=da.from_array(np.sqrt(power / total).astype(np.asarray(first.data).dtype)),
        sampling_rate=first.sampling_rate,
        n_fft=first.n_fft,
        window=first.window,
        label=first.label,
        metadata=dict(first.metadata),
        channel_metadata=list(first.channels),
        operation_history_prefix=history,
        win_length=getattr(first, "win_length", None),
    )


def _node_params(recipe: Mapping[str, object], node_id: str) -> dict[str, object]:
    return next((values for node, values in _decoded_nodes(recipe) if node.id == node_id), {})


def _selected_channels(channels: Sequence[int] | None, count: int) -> list[int]:
    if channels is None:
        return list(range(count))
    if not channels or len(set(channels)) != len(channels) or any(not 0 <= index < count for index in channels):
        raise InputError(f"channels must be distinct indices below {count}")
    return list(channels)


def _compared_channels(recipe: Mapping[str, object], selected: Sequence[int]) -> list[int]:
    """The file's channels a scan's step is of: the one a get_channel step at the chain's head picks, else all."""
    try:
        params = _node_params(recipe, CHANNEL_NODE)
    except Exception:  # noqa: BLE001 - a Recipe wandas cannot read fails where it is planned, with its own reason.
        return list(selected)
    index = params.get("channel_idx")
    if isinstance(index, int) and not isinstance(index, bool) and 0 <= index < len(selected):
        return [selected[index]]
    return list(selected)


def _welch_until(recipe: Mapping[str, object], stage: str) -> bool:
    """Whether the chain has an average spectrum at ``stage`` or before it."""
    chain = _chain(RecipePlan.from_dict(dict(recipe)).to_dict())
    ids = [str(node["id"]) for node in chain]
    until = chain[: ids.index(stage) + 1] if stage in ids else chain
    return any(node["operation"] == WELCH_OPERATION for node in until)


def _slice_begins(recipe: Mapping[str, object], picked: wd.ChannelFrame, placed: bool) -> float | None:
    """`scan_plans`' ``offset``: where the sound the time slice cuts starts, later than the recording after a trim. Also
    where the start of a calculation before it is left out: the region stays of the recording's own times."""
    return span_of(_at_slice(recipe, picked))[0] if placed or _settles_before_slice(recipe) else None


def _settles_before_slice(recipe: Mapping[str, object]) -> bool:
    ids = [
        TIME_SLICE_OPERATION if node["operation"] == TIME_SLICE_OPERATION else str(node["id"])
        for node in _chain(RecipePlan.from_dict(dict(recipe)).to_dict())
    ]
    before = ids[: ids.index(TIME_SLICE_OPERATION)] if TIME_SLICE_OPERATION in ids else []
    return not _settled_steps(recipe).isdisjoint(before)


def _at_slice(recipe: Mapping[str, object], picked: wd.ChannelFrame) -> wd.ChannelFrame:
    """The sound the time slice cuts, lazy (no value is computed): a step before it may have trimmed the recording, or
    given it another rate (a resampling, a trend). ``picked`` itself without such steps, and where one of them fails on
    this file, which the scan says where it runs it."""
    full = RecipePlan.from_dict(dict(recipe)).to_dict()
    by_id = {node["id"]: node for node in full["nodes"]}
    cut = next((node for node in _chain(full) if node["operation"] == TIME_SLICE_OPERATION), None)
    target = cut["inputs"][0] if cut is not None else None  # type: ignore[index]
    if target not in by_id:
        return picked
    try:
        plan = upstream_plan(recipe, str(target))
        frame = plan.apply({plan.inputs[0].name: picked})
    except Exception:  # noqa: BLE001 - named where the scan runs the step.
        return picked
    return frame if isinstance(frame, wd.ChannelFrame) else picked


def _check_region(region: Mapping[str, float] | None, placed: bool) -> None:
    """``placed``: a region of the tracks' timeline, which may start before 0 (a recording moved earlier)."""
    if region is None:
        return
    start, end = float(region["start"]), float(region["end"])
    if not (math.isfinite(start) and math.isfinite(end)) or (start < 0 and not placed) or end <= start:
        raise InputError("region must satisfy 0 <= start < end")


def scan_cached(
    cached: CachedAnalysis,
    *,
    recipe: Mapping[str, object],
    region: Mapping[str, float] | None,
    channels: Sequence[int] | None,
    calibration_profile: object,
    stage: str,
    reference: tuple[CachedAnalysis, ScanReference] | None = None,
    offset: float | None = None,
) -> ScanResult:
    """One step of the Recipe over one file: what its result is (``stage``) and what it is of. The step's own values
    are kept for the figure service (``_stage_result``); nothing else is measured of the file.

    ``offset``: the recording's time offset on the timeline the tracks share (s). It is put on the recording's Frame,
    and wandas carries it: the region and every time of the result are then of that timeline. None: of the file."""
    source = cached.frame
    sampling_rate = float(source.sampling_rate)
    duration = source.n_samples / sampling_rate
    if offset is not None and _unmoved(offset, reference, region, duration):
        offset = None
    _check_region(region, offset is not None)
    selected = _selected_channels(channels, source.n_channels)
    resolved = resolve_calibration_profile(
        calibration_profile, source, source_peaks=cached.source_peaks, source_content_id=cached.content_id
    )
    calibrated = resolved.apply(source)
    picked = calibrated if selected == list(range(source.n_channels)) else calibrated.get_channel(selected)
    if offset is not None:
        picked = picked.with_source_time_offset(offset)
    # The channels the step is of: the one the chain's head picks (the webview's withChannel), else all selected.
    # The other channels of the file take no part, so their units need not agree with it.
    compared = _compared_channels(recipe, selected)
    references = {
        (*level_identity(channel.unit, channel.ref, channel.level_reference.label), has_full_scale(source, index))
        for index, channel in zip(selected, picked.channels, strict=True)
        if index in compared
    }
    if len(references) != 1:
        raise InputError("Selected channels have different units or level references; scan them separately")
    [(unit, ref, level_label, full_scale)] = references
    # Channels on one reference compare whatever their status (a gain correction keeps FS): calibrated only if all are.
    status: CalibrationStatus = (
        "calibrated" if all(resolved.channels[index].status == "calibrated" for index in compared) else "uncalibrated"
    )

    # The Recipe's filters ring where the file starts and ends, so its time slice skips those ends of a region.
    spans = [
        (spec.EDGE_GUARD_S, duration - spec.EDGE_GUARD_S) if offset is None else span_of(picked, spec.EDGE_GUARD_S)
    ]
    # The same with those ends: whether there is a part at all, where what is left without them is none.
    whole_spans = [span_of(picked)]
    if offset is not None and reference is not None:
        # Two recordings are paired over what both have on the timeline, and still have where the slice cuts them.
        base = _reference_frame(reference, sampling_rate, True)
        base_cut = _at_slice(reference[1]["recipe"], base)
        cuts = [span_of(_at_slice(recipe, picked)), span_of(base_cut)]
        spans += [span_of(base, spec.EDGE_GUARD_S), *cuts]
        whole_spans += [span_of(base), *cuts]
        start, end = common_span(spans, *region_ends(region))
        start = at_base_sample(start, span_of(base_cut)[0], float(base_cut.sampling_rate))
    else:
        start, end = common_span(spans, *region_ends(region))
    begins = _slice_begins(recipe, picked, offset is not None)
    plans = scan_plans(recipe, start, end, sampling_rate, begins)
    # The input and the steps before the slice are of the whole file: where the region is says nothing of them.
    whole_file = stage == INPUT_STAGE or stage in plans["upstream"]
    if offset is None and region is not None and not whole_file and float(region["end"]) > duration + 1 / sampling_rate:
        raise MisfitError("region-end", f"region ends after the file ({duration:.3f} s)")
    if end <= start and not whole_file and offset is not None:
        first, last = common_span(whole_spans, *region_ends(region))
        if last > first:
            raise _too_short()
        if len(spans) > 1:
            raise _no_overlap()
    if end <= start and not whole_file and offset is not None and region is not None:
        raise MisfitError("region-outside", f"At its offset the file ({duration:.3f} s) has no part of the region")
    # Where a recording with no offset is cut: a step over time is computed at the same times for every recording.
    grid = sample_time(common_span([(spec.EDGE_GUARD_S, math.inf)], *region_ends(region))[0], sampling_rate)
    # (Not of a pair, whose result is over no time, nor after a trigger, whose events are counted from their own.)
    after_events = offset is not None and _after_events(recipe, stage)
    # A step that makes columns gets silence before the sound, so that they are at the times of a recording with no
    # offset. (After a step before the slice that made columns of its own, none: the slice cannot move those.)
    spacings: dict[str, float] = {}
    if offset is not None and reference is None and not after_events:
        spacings = _column_spacings([(plans["region"].output, plans["region"]), *plans["steps"]], picked, stage)
        if plans["region"].output in spacings:
            spacings = {}
        elif spacings and abs(start - grid) <= 0.5 / sampling_rate:
            # The sample nearest that recording's, not nearest the region's start between two samples.
            start, plans = grid, scan_plans(recipe, grid, end, sampling_rate, begins)
    if not whole_file:
        # The shortest region is one FFT of the average spectrum at or before the step; without one, one sample. A
        # step after the one asked for says nothing of it: the step's result is the same with and without them.
        averaged = _welch_until(recipe, stage)
        shortest = int(welch_params(recipe)["n_fft"]) if averaged else 1  # type: ignore[call-overload]
        if (end - start) * sampling_rate < shortest:
            raise _too_short()
    input_name = plans["region"].inputs[0].name
    described: ScanInput = {
        "id": cached.input_id,
        "fs": int(round(sampling_rate)),
        "channels": selected,
        "durationS": round(duration, 6),
        "unit": unit,
        "ref": ref,
        "levelReferenceLabel": level_label,
        "calibrationStatus": status,
        "fullScale": full_scale,
        "channelCalibration": [resolved.channels[index].status for index in selected],
        # The region as it was asked for, its ends exact, so a reader keys it as it was sent (compareBasics.regionKey).
        "region": None if region is None else {"start": float(region["start"]), "end": float(region["end"])},
    }
    if cached.content_id:
        # The content scanned, so the host binds a calibration stored before contents were named to it (#901).
        described["sourceContentId"] = cached.content_id
    if reference is not None:
        base_read = _reference_input(reference)
        described["baseCalibrationStatus"] = "uncalibrated" if base_read is None else base_read["calibrationStatus"]
        if base_read is not None:
            described["base"] = base_read
    known = {*plans["upstream"], plans["region"].output, *(step for step, _ in plans["steps"])}
    # The step's full-resolution values are kept under this key for the comparison's medians and differences.
    data_key = _data_key(cached, recipe, region, selected, calibration_profile, stage, reference, offset)

    def cut_of(frame: wd.ChannelFrame, still: float | None) -> Cut | None:
        """Where ``frame``, the sound the step is made of, starts, and where a recording with no offset would
        (``still``; None: the result is on no other recording's axis)."""
        at = span_of(frame)[0]
        return None if offset is None else Cut(at, at if still is None else still, sampling_rate)

    if stage == INPUT_STAGE:
        # The channel the comparison draws a file as is the get_channel step at the chain's head (withChannel):
        # the input is drawn as that channel, as every step after it is, not as all the file's channels.
        shown = picked
        if CHANNEL_NODE in plans["upstream"]:
            try:
                shown = upstream_plan(recipe, CHANNEL_NODE).apply({input_name: picked})
            except Exception as error:  # noqa: BLE001 - named as the step's failure, as a step before the slice is.
                raise StepFailure(CHANNEL_NODE, error) from error
        return _stage_result(described, shown, _length_s(picked), data_key, cut=cut_of(picked, 0.0))
    if stage not in known:
        raise InputError(f"The Recipe has no step {stage!r}")
    # A step paired with the base slot's recording before the slice: the pair is made over both whole files there.
    paired_upstream = reference is not None and reference[1]["step"] in plans["upstream"]
    settled = _settled_steps(recipe)
    if paired_upstream and stage not in plans["upstream"]:
        raise InputError("A step paired with the base recording before the time slice gives no time signal to slice")
    # What the steps before the slice take: they run over the whole recording.
    steps_need = _whole_need(picked, plans["upstream"])
    if stage in plans["upstream"]:
        # A step before the slice runs over the whole file; nothing after it is needed.
        paired_here = paired_upstream and reference is not None and _on_path(recipe, stage, reference[1]["step"])
        try:
            # Making a pair computes both recordings up to it, and a trigger the signal it watches: they have their
            # room before that. The others are not computed yet when they are applied.
            base_need = _base_need(reference) if paired_here and reference is not None else 0
            at_once = paired_here or _after_events(recipe, stage)
            with _room_for_steps(steps_need + base_need if at_once else 0):
                alone = not (paired_here or after_events)
                steps = _steps_until(recipe, stage, input_name) if offset is not None and alone else []
                made = _column_spacings(steps, picked, stage)
                cut, heard = cut_of(picked, 0.0 if alone else None), None
                if made:
                    upstream, place = picked, Place(span_of(picked)[0], 0.0, sampling_rate)
                    for step, plan in steps:
                        given = upstream
                        if step in made:
                            picked, cut = place.on_columns(upstream, made[step])
                            given = picked
                        upstream = plan.apply({input_name: given})
                        heard = _heard_after(heard, given, upstream, cut.silence if cut and step in made else 0.0)
                        place.after(given, upstream)
                elif paired_here and reference is not None:
                    upstream = _paired_upstream_step(recipe, stage, input_name, picked, reference, offset is not None)
                else:
                    upstream = _upstream_step(recipe, stage, input_name, picked)
                    heard = _heard_until(recipe, stage, input_name, picked) if alone else None
                if stage in settled:
                    _check_settled(upstream)
                length = _length_s(picked)
                # (A signal too large to be kept is not computed: it needs no room.)
                with _room_for_steps(0 if at_once or _signal_too_large(upstream) else steps_need):
                    return _stage_result(
                        described, upstream, length, data_key, vs_base=paired_here, cut=cut, heard=heard
                    )
        except MemoryBudgetError:
            raise
        except Exception as error:  # noqa: BLE001 - a step that fails on this file is named, whatever it raised.
            if paired_here and isinstance(error, InputError):
                # The base's own failures (another rate, shorter than the pair needs) are not this recording's step.
                raise
            if isinstance(error, MisfitError):
                raise
            if _named_node(error) in settled:
                raise _unsettled() from None
            raise StepFailure(stage, error) from error
    try:
        result = plans["region"].apply({input_name: picked})
        if stage == plans["region"].output and _signal_too_large(result):
            return _stage_result(described, result, None, data_key)
        # Computed once: every later step and branch reads it, and a lazy frame would rerun the steps before.
        near, need = _cut_region(recipe, plans, picked, result)
        with _room_for_steps(need):
            region_frame = _computed(near)
    except (RecipeExecutionError, ValueError) as error:
        named = _named_node(error)
        if named in settled:
            raise _unsettled() from None
        if named in {*plans["upstream"], plans["region"].output}:
            raise StepFailure(named, error) from error
        raise
    if not isinstance(region_frame, wd.ChannelFrame):
        raise InputError(f"The Recipe must give a time signal before its slice, not a {type(region_frame).__name__}")
    if not settled.isdisjoint(plans["upstream"]):
        _check_settled(region_frame)
    # The columns a step before the slice made.
    heard = _heard_until(recipe, plans["region"].output, input_name, picked) if plans["upstream"] else None
    if stage == plans["region"].output:
        cut = cut_of(region_frame, grid if reference is None else None)
        return _stage_result(described, region_frame, None, data_key, cut=cut, heard=heard)
    current = region_frame
    # The last time signal in the chain: what an STFT after it was taken of, for its columns' windows.
    timed = region_frame
    welch_steps = {
        str(node["id"])
        for node in RecipePlan.from_dict(dict(recipe)).to_dict()["nodes"]
        if node["operation"] == WELCH_OPERATION
    }
    # With a reference, its own frame goes through the same steps until the cross-channel step pairs the two.
    paired_at = reference[1]["step"] if reference is not None else None
    ref_current, ref_steps = (
        _reference_region(reference, start, end, sampling_rate, offset is not None)
        if reference is not None
        else (None, {})
    )
    cut = cut_of(region_frame, grid if reference is None and not after_events else None)
    place = Place(span_of(region_frame)[0], grid, sampling_rate)
    vs_base = False
    # A CSD keeps its auto-spectra for the cross-spectral steps after it; its picture draws the recording over the
    # base (ch2 / ch1) all the same.
    paired_csd = paired_at is not None and any(
        str(node["id"]) == paired_at and str(node["operation"]).endswith(".csd")
        for node in RecipePlan.from_dict(dict(recipe)).to_dict()["nodes"]
    )
    # Where the base is shorter than this recording's region, the pair is as long as the base: a step that then
    # fails says so, rather than failing as this recording's. (With time offsets both are cut to what both have.)
    short_base: float | None = None
    for step, plan in plans["steps"]:
        if step == paired_at and ref_current is not None:
            if (
                offset is None
                and isinstance(ref_current, wd.ChannelFrame)
                and isinstance(current, wd.ChannelFrame)
                and ref_current.n_samples < current.n_samples
            ):
                short_base = _length_s(ref_current)
            current = _paired(ref_current, current)
        try:
            if step in spacings and isinstance(current, wd.ChannelFrame):
                timed, cut = place.on_columns(current, spacings[step])
                current = timed
            given = current
            parts = (
                welch_in_parts(plan, current, _node_params(recipe, step))
                if step in welch_steps and isinstance(current, wd.ChannelFrame)
                else None
            )
            current = parts.cache() if parts is not None else apply_step(plan, current)
            if step in settled:
                _check_settled(current)
            heard = _heard_after(heard, given, current, cut.silence if cut and step in spacings else 0.0)
            if step == paired_at:
                # The scanned recording over the reference: the pair's one row.
                if not paired_csd:
                    if not isinstance(current, PairwiseFrame):
                        raise TypeError(f"{step} gives a {type(current).__name__}, not a cross-channel Frame")
                    current = current.select_pair(1, 0).cache()
                ref_current, vs_base = None, True
            elif ref_current is not None:
                ref_current = _reference_step(ref_steps, step, ref_current)
            # A step's picture needs nothing after it.
            if step == stage:
                return _stage_result(
                    described,
                    current,
                    _length_s(timed),
                    data_key,
                    watched=timed,
                    vs_base=vs_base,
                    cut=cut,
                    heard=None if reference is not None or after_events else heard,
                )
        except Exception as error:  # noqa: BLE001 - as above.
            if step == paired_at and short_base is not None:
                raise InputError(f"The base recording gives only {short_base:.2f} s of this region: {error}") from error
            if step in settled:
                raise _unsettled() from None
            raise StepFailure(step, error) from error
        if spacings:
            place.after(given, current)
        if isinstance(current, wd.ChannelFrame):
            timed = current
    raise InputError(f"The Recipe has no step {stage!r}")


def _unmoved(
    offset: float,
    reference: tuple[CachedAnalysis, ScanReference] | None,
    region: Mapping[str, float] | None,
    duration: float,
) -> bool:
    """Whether a scan on the tracks' timeline is the scan of the files' own seconds: neither recording has an offset,
    and each has the whole region."""
    if offset or (reference is not None and reference[1].get("offsetSeconds")):
        return False
    base = reference[0].frame if reference is not None else None
    shortest = min(duration, base.n_samples / float(base.sampling_rate)) if base is not None else duration
    return region is None or (float(region["start"]) >= 0 and float(region["end"]) <= shortest)


def _after_events(recipe: Mapping[str, object], stage: str) -> bool:
    """Whether ``stage`` or a step before it cuts events (a trigger)."""
    nodes = RecipePlan.from_dict(dict(recipe)).to_dict()["nodes"]
    before = _upstream(nodes, stage)
    return any(_gives_segments(str(node["operation"]), int(node["version"])) for node in nodes if node["id"] in before)


def _column_spacing(frame: object, sampling_rate: float) -> float | None:
    """How far apart (s) the columns of a step over time are; None for a Frame with no time axis, and for a signal at
    the recording's own rate (its samples are where they are)."""
    if isinstance(frame, (SpectrogramFrame, CepstrogramFrame)):
        return frame.hop_length / float(frame.sampling_rate)
    if isinstance(frame, (wd.ChannelFrame, RoughnessFrame)) and float(frame.sampling_rate) < sampling_rate:
        return 1 / float(frame.sampling_rate)
    return None


def _column_spacings(steps: Sequence[tuple[str, RecipePlan]], frame: Any, stage: str) -> dict[str, float]:
    """The steps up to ``stage`` that make columns of the sound they are given, each with how far apart (s) its columns
    are: what a time offset is kept to. From the lazy Frames alone: no value is computed. {} where the result of
    ``stage`` is not over columns: it is then of the sound as it is."""
    spacings: dict[str, float] = {}
    rate = float(frame.sampling_rate)
    try:
        for step, plan in steps:
            given, frame = frame, plan.apply({plan.inputs[0].name: frame})
            spacing = _column_spacing(frame, float(given.sampling_rate))
            if spacing is not None and isinstance(given, wd.ChannelFrame):
                spacings[step] = spacing
            if step == stage:
                return spacings if _column_spacing(frame, rate) is not None else {}
    except Exception:  # noqa: BLE001 - a step that fails on this file is named where the scan runs it.
        pass
    return {}


def _heard_after(heard: Heard | None, given: object, result: object, silence: float = 0.0) -> Heard | None:
    """The sound the columns of ``result`` are of, made of ``given`` (``silence`` s of it put before the sound), of
    whose own columns ``heard`` says that. Columns of columns hear as far as both windows."""
    if not isinstance(given, wd.ChannelFrame) or _column_spacing(result, float(given.sampling_rate)) is None:
        return heard
    half = half_window_s(result)
    if heard is not None and heard.half:
        return heard._replace(half=heard.half + half)
    start, end = span_of(given)
    return Heard(start + silence, end, half)


def _heard_until(recipe: Mapping[str, object], stage: str, input_name: str, frame: Any) -> Heard | None:
    """The sound the columns of ``stage``, a step before the slice, are of. From the lazy Frames alone."""
    heard: Heard | None = None
    try:
        for _, plan in _steps_until(recipe, stage, input_name):
            given, frame = frame, plan.apply({input_name: frame})
            heard = _heard_after(heard, given, frame)
    except Exception:  # noqa: BLE001 - a step that fails on this file is named where the scan runs it.
        return None
    return heard


def _hears_nothing(frame: object, reading: FrameReading, heard: Heard) -> bool:
    """Whether the first of a step's columns stands before the sound and has none of it: by its window, or where that
    is not known by its values."""
    if reading.xs.size < 3:
        return False
    before = heard.start - float(reading.xs[0])
    if before <= float(reading.xs[1] - reading.xs[0]) / 1000:
        return False
    return heard.half <= before if heard.half else first_is_silence(frame, reading)


def _too_short() -> MisfitError:
    return MisfitError(
        "too-short", f"Region is too short once the file's first and last {spec.EDGE_GUARD_S:g} s are skipped"
    )


def _no_overlap() -> MisfitError:
    return MisfitError("no-overlap", "At their offsets the two recordings have no common part here")


def _on_path(recipe: Mapping[str, object], stage: str, step: str) -> bool:
    """Whether `step` is `stage` or one of the steps `stage` is computed from (along each node's first input)."""
    by_id = {node["id"]: node for node in RecipePlan.from_dict(dict(recipe)).to_dict()["nodes"]}
    node_id: object = stage
    while node_id in by_id:
        if node_id == step:
            return True
        node_id = by_id[node_id]["inputs"][0]  # type: ignore[index]
    return False


def _paired_upstream_step(
    recipe: Mapping[str, object],
    stage: str,
    input_name: str,
    picked: wd.ChannelFrame,
    reference: tuple[CachedAnalysis, ScanReference],
    placed: bool = False,
) -> Any:
    """A step before the slice that is paired with the base slot's recording, over both whole files: each recording
    through its own Recipe up to the paired step, the pair made there (the base first, as after the slice), the step
    and its pair (the recording over the base), then the steps after it up to `stage`. Where the base is the shorter
    recording and a step fails, the failure is the base's (an InputError), as after the slice. ``placed``: over the
    time both have on the tracks' timeline."""
    described = reference[1]
    paired_at = described["step"]
    path = _path(recipe, stage)
    at = next(index for index, node in enumerate(path) if node["id"] == paired_at)
    before = str(path[at]["inputs"][0])  # type: ignore[index]
    own = picked if at == 0 else _computed(upstream_plan(recipe, before).apply({input_name: picked}))
    calibrated = _reference_frame(reference, float(picked.sampling_rate), placed)
    # The base runs its own Recipe up to the step: its steps before it may differ (its row's channel selection).
    theirs_recipe = described["recipe"]
    theirs_full = RecipePlan.from_dict(dict(theirs_recipe)).to_dict()
    theirs_by_id = {node["id"]: node for node in theirs_full["nodes"]}
    if paired_at not in theirs_by_id:
        raise InputError(f"The base recording's Recipe has no step {paired_at!r}")
    theirs_before = str(theirs_by_id[paired_at]["inputs"][0])  # type: ignore[index]
    theirs_input = theirs_full["inputs"][0]["name"]
    try:
        theirs = (
            calibrated
            if theirs_before not in theirs_by_id
            else _computed(upstream_plan(theirs_recipe, theirs_before).apply({theirs_input: calibrated}))
        )
    except Exception as error:  # noqa: BLE001 - the base's own steps failed: the base's, not this recording's step.
        raise InputError(f"The base recording fails before it is paired: {wandas_cause(error)}") from error
    short_base: float | None = None
    if isinstance(theirs, wd.ChannelFrame) and isinstance(own, wd.ChannelFrame):
        if placed:
            first, last = common_span([span_of(theirs), span_of(own)])
            if last <= first:
                raise _no_overlap()
            theirs, own = (item.trim(**source_slice(first, last, span_of(item)[0])) for item in (theirs, own))
        elif theirs.n_samples < own.n_samples:
            short_base = _length_s(theirs)
    csd = str(path[at]["operation"]).endswith(".csd")

    current: Any = _paired(theirs, own)
    try:
        for node in path[at:]:
            current = apply_step(_single_node_plan(node, input_name), current)
            if node["id"] == paired_at and not csd:
                if not isinstance(current, PairwiseFrame):
                    raise TypeError(f"{paired_at} gives a {type(current).__name__}, not a cross-channel Frame")
                current = current.select_pair(1, 0).cache()
    except Exception as error:  # noqa: BLE001 - as after the slice: a pair as short as the base is the base's failure.
        if short_base is not None:
            raise InputError(f"The base recording gives only {short_base:.2f} s of this recording: {error}") from error
        raise
    return current


def _reference_input(reference: tuple[CachedAnalysis, ScanReference]) -> ScanInput | None:
    """The base slot's recording as it was read. Its unit, reference and status are those of the channel a pair is
    made with (its Recipe's get_channel, else ch1); None: it has no such channel, which the pair then fails on."""
    cached, described = reference
    source = cached.frame
    resolved = resolve_calibration_profile(
        described.get("calibration"), source, source_peaks=cached.source_peaks, source_content_id=cached.content_id
    )
    try:
        index = int(_node_params(described["recipe"], CHANNEL_NODE).get("channel_idx", 0))  # type: ignore[call-overload]
    except Exception:  # noqa: BLE001 - a Recipe that names no channel pairs the base's first.
        index = 0
    if not 0 <= index < source.n_channels:
        return None
    channel = resolved.apply(source).channels[index]
    unit, ref, level_label = level_identity(channel.unit, channel.ref, channel.level_reference.label)
    read: ScanInput = {
        "id": cached.input_id,
        "fs": int(round(float(source.sampling_rate))),
        "channels": list(range(source.n_channels)),
        "durationS": round(source.n_samples / float(source.sampling_rate), 6),
        "unit": unit,
        "ref": ref,
        "levelReferenceLabel": level_label,
        "calibrationStatus": resolved.channels[index].status,
        "fullScale": has_full_scale(source, index),
        "channelCalibration": [item.status for item in resolved.channels],
    }
    if cached.content_id:
        read["sourceContentId"] = cached.content_id
    return read


def _reference_frame(
    reference: tuple[CachedAnalysis, ScanReference], sampling_rate: float, placed: bool
) -> wd.ChannelFrame:
    """The reference recording as its Recipe takes it: calibrated, and (``placed``) at its own time offset."""
    cached, described = reference
    source = cached.frame
    if float(source.sampling_rate) != sampling_rate:
        raise InputError(
            f"The base recording is at {source.sampling_rate:g} Hz and this one at {sampling_rate:g} Hz:"
            " they cannot be paired"
        )
    calibrated = resolve_calibration_profile(
        described.get("calibration"), source, source_peaks=cached.source_peaks, source_content_id=cached.content_id
    ).apply(source)
    return calibrated.with_source_time_offset(described.get("offsetSeconds") or 0.0) if placed else calibrated


def _reference_region(
    reference: tuple[CachedAnalysis, ScanReference], start: float, end: float, sampling_rate: float, placed: bool
) -> tuple[wd.ChannelFrame, dict[str, RecipePlan]]:
    """The reference recording over the same region, through its Recipe's steps up to the slice; its later steps.
    ``placed``: the region is of the tracks' timeline, and both recordings have it."""
    calibrated = _reference_frame(reference, sampling_rate, placed)
    duration = calibrated.n_samples / sampling_rate
    if not placed:
        end = min(end, duration - spec.EDGE_GUARD_S)
    if end <= start:
        raise InputError(
            f"The base recording ({duration:.2f} s) does not reach this region, which starts at {start:.2f} s"
        )
    begins = _slice_begins(reference[1]["recipe"], calibrated, placed)
    plans = scan_plans(reference[1]["recipe"], start, end, sampling_rate, begins)
    region = plans["region"].apply({plans["region"].inputs[0].name: calibrated})
    near, need = _cut_region(reference[1]["recipe"], plans, calibrated, region)
    with _room_for_steps(need):
        return _computed(near), dict(plans["steps"])


def _reference_step(steps: Mapping[str, RecipePlan], step: str, frame: wd.ChannelFrame) -> wd.ChannelFrame:
    if step not in steps:
        raise InputError(f"The base recording's Recipe has no step {step!r}")
    return apply_step(steps[step], frame)


def _paired(reference: object, frame: object) -> wd.ChannelFrame:
    """The reference's first channel and the scanned recording's, over their common length, as one frame."""
    if not isinstance(reference, wd.ChannelFrame) or not isinstance(frame, wd.ChannelFrame):
        raise InputError("A recording is paired with the base as a time signal")
    first = reference if reference.n_channels == 1 else reference.get_channel(0)
    second = frame if frame.n_channels == 1 else frame.get_channel(0)
    length = min(first.n_samples, second.n_samples)
    if first.n_samples != length:
        first = first.fix_length(length=length)
    if second.n_samples != length:
        second = second.fix_length(length=length)
    return first.concat_frame(second, label_prefix="compare", suffix_on_dup="_compare")


def _against_base(view: StageView, vs_base: bool) -> StageView:
    """A picture past the step that paired the recording with the base slot's: that is its pair, not two channels."""
    if vs_base and "pair" in view:
        view["pair"] = {**view["pair"], "base": True}
    return view


def _length_s(frame: wd.ChannelFrame) -> float:
    return float(frame.n_samples) / float(frame.sampling_rate)


def _data_key(
    cached: CachedAnalysis,
    recipe: Mapping[str, object],
    region: Mapping[str, float] | None,
    channels: list[int],
    calibration_profile: object,
    stage: str | None,
    reference: tuple[CachedAnalysis, ScanReference] | None,
    offset: float | None,
) -> str:
    """What one scan's step is of: the file as read, the Recipe, region, channels, calibration and step, the
    recording a cross-channel step pairs it with, and the time offsets where the scan is of the tracks' timeline."""
    paired = (
        [reference[0].input_id, reference[1]["step"], reference[1]["recipe"], reference[1].get("calibration")]
        if reference is not None
        else None
    )
    identity = [cached.input_id, recipe, region, channels, calibration_profile, stage, paired]
    if offset is not None:
        identity.append([offset, reference[1].get("offsetSeconds") if reference is not None else None])
    return hashlib.sha256(json.dumps(identity, sort_keys=True, default=str).encode()).hexdigest()


def _signal_too_large(frame: object) -> bool:
    """Whether ``frame`` is a time signal of more samples than the store ever keeps of one step."""
    return is_time_signal(frame) and int(frame.n_samples) * SIGNAL_VALUE_BYTES > STORE.budget


def _stage_result(
    described: ScanInput,
    frame: object,
    signal_s: float | None,
    data_key: str,
    *,
    watched: object = None,
    vs_base: bool = False,
    cut: Cut | None = None,
    heard: Heard | None = None,
) -> ScanResult:
    """What a step's result is (stage_view.describe), as the comparison asks for it per step. The Frame is read once:
    its description and its kept values are of that one reading.

    The step's own values are kept (stage_combine) and the description names them (``data``) only once the store
    holds them: a key the store refused (over its budget) would be asked for, answered missing and scanned again,
    over and over. Refused, the result says so (``stageDataTooLarge``) and the comparison draws no median or Δ of it.
    A time signal's size is known before it is computed: one too large is not computed to be thrown away.

    ``watched``: the time signal a trigger watched, which names the unit when no event was found. ``vs_base``: the
    step's pair is the recording over the base slot's. ``cut``: how the recording was cut on the tracks' timeline.
    ``heard``: the sound its columns are of.
    """
    too_large = _signal_too_large(frame) and not STORE.has(data_key)
    if too_large:
        reading = FrameReading("signal", np.empty(0), np.empty(0))
    else:
        reading = read_frame(frame, signal_s, 0.0 if cut is None else cut.silence)
    view = describe(frame, reading)
    if reading is None or view.get("x") != "time":
        # What is made of columns over time and is over no time itself (a spectrum of a trend) has none to leave out.
        heard = None
    elif cut is not None and heard is not None and _hears_nothing(frame, reading, heard):
        # Columns further apart than they are long: the one that stands before the recording has none of its sound.
        cut = cut._replace(at=cut.at + float(reading.xs[1] - reading.xs[0]), silence=0.0)
        reading = without_first(reading)
        view = describe(frame, reading)
    # A trigger that found no event has no segment to name its unit: the signal it watched does.
    if watched is not None and view.get("events") == [] and not view.get("unit"):
        view["unit"] = channel_unit(watched)
    view = _against_base(view, vs_base)
    if STORE.has(data_key):
        view["data"] = data_key
    elif not too_large:
        data = stage_data(frame, view, signal_s, reading, cut=cut, heard=heard)
        if data is not None:
            STORE.put(data_key, data)
            if STORE.has(data_key):
                view["data"] = data_key
            else:
                too_large = True
    result: ScanResult = {
        "ok": True,
        "input": described,
        "stage": view,
        "specVersion": spec.ANALYSIS_SPEC_VERSION,
        "wandasVersion": wd.__version__,
    }
    if too_large:
        result["stageDataTooLarge"] = True
    return result


def _first_line(error: BaseException) -> str:
    text = str(error).strip()
    line = text.splitlines()[0] if text else type(error).__name__
    return line if isinstance(error, (InputError, OSError)) else f"{type(error).__name__}: {line}"


_synchronous = contextvars.ContextVar("synchronous_dask", default=False)


def _per_thread_scheduler(dsk: Any, keys: Any, **kwargs: Any) -> Any:
    """dask's default threaded scheduler, except for computes on a thread that is running a scan."""
    if _synchronous.get():
        return dask.local.get_sync(dsk, keys, **kwargs)
    return dask.threaded.get(dsk, keys, **kwargs)


_scheduler_lock = threading.Lock()


@contextmanager
def _synchronous_dask() -> Iterator[None]:
    """Run this thread's dask computes synchronously, leaving other threads' computes threaded.

    Wandas computes inside ``cache()`` and array conversions, where no ``scheduler=`` can be passed, so the
    choice is made per compute by a scheduler installed once. dask's config is process-wide and ``config.set``
    is not thread-safe, so it is written only when no scheduler is configured yet: a configured one (the
    browser's synchronous scheduler, or the user's) is left as it is.
    """
    with _scheduler_lock:
        if dask.config.get("scheduler", None) is None:
            dask.config.set(scheduler=_per_thread_scheduler)
    token = _synchronous.set(True)
    try:
        yield
    finally:
        _synchronous.reset(token)


def scan(
    engine: AnalysisEngine,
    file_path: str,
    *,
    recipe: Mapping[str, object],
    region: Mapping[str, float] | None = None,
    channels: Sequence[int] | None = None,
    calibration_profile: object = None,
    stage: str,
    reference: tuple[str, ScanReference] | None = None,
    offset: float | None = None,
) -> ScanResult:
    started = time.perf_counter()
    was_cached = engine.is_cached(file_path)
    cached = None
    paired: CachedAnalysis | None = None
    paired_was_cached = reference is None or engine.is_cached(reference[0])
    try:
        cached = engine.get_file(file_path)
        if reference is not None:
            paired = engine.get_file(reference[0])
        # One short file's graph gains nothing from threads, which only add scheduling overhead.
        with _synchronous_dask():
            result = scan_cached(
                cached,
                recipe=recipe,
                region=region,
                channels=channels,
                calibration_profile=calibration_profile,
                stage=stage,
                reference=(paired, reference[1]) if paired is not None and reference is not None else None,
                offset=offset,
            )
    except Exception as error:  # noqa: BLE001 - every failure becomes this file's ✕ row.
        if not isinstance(error, (InputError, OSError, sf.LibsndfileError)):
            traceback.print_exc(file=sys.stderr)
        result: ScanResult = {"ok": False, "reason": _first_line(error)}
        if isinstance(error, StepFailure):
            result["failedStep"] = error.step
        elif isinstance(error, MemoryBudgetError):
            result["misfit"] = "no-memory"
        elif lasting_failure(error):
            result["lasting"] = True
            if isinstance(error, MisfitError):
                result["misfit"] = error.misfit
    finally:
        # Files opened only for the scan are not kept: a 100-file scan must not hold 100 frames.
        if cached is not None and not was_cached:
            engine.discard(cached.path)
        if paired is not None and not paired_was_cached and paired.path != (cached.path if cached else None):
            engine.discard(paired.path)
    if result["ok"]:
        result["elapsedMs"] = round((time.perf_counter() - started) * 1000, 1)
    return result
