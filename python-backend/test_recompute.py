"""A comparison's folder gives its own numbers again (batch/recompute.py): the folder is written by the webview's own
modules from the answers the backend gives the comparison's figure, and its program, run as its reader runs it, with
the folder, the recordings and wandas alone, finds every line of the table and the page's difference the same."""

from __future__ import annotations

import csv
import itertools
import json
import os
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile as sf
import wandas as wd

from services.analysis_engine import _FLOAT32_EXACT_SUBTYPES, AnalysisEngine
from services.analysis_service import AnalysisService
from transport.command_dispatch import dispatch, validate_request
from transport.protocol_schema import result_violation

REPO = Path(__file__).parents[1]
DIST = REPO / "dist"
ENTRY = json.loads((REPO / "src" / "test" / "fixtures" / "filteredSpectrum.recipe.json").read_text())
RATE = 48000

pytestmark = pytest.mark.skipif(
    not (DIST / "webview" / "runtime" / "compare" / "compareReport.js").exists() or shutil.which("node") is None,
    reason="needs the compiled webview (npm run compile) and node",
)

#: The webview's own modules, asked for what each makes.
WEBVIEW = Path(__file__).parent / "tests" / "comparison_folder.js"


def _webview(make: str, **given: object) -> Any:
    made = subprocess.run(
        ["node", str(WEBVIEW), str(DIST)],
        input=json.dumps({"make": make, **given}),
        capture_output=True,
        encoding="utf-8",
    )
    assert made.returncode == 0, made.stderr
    return json.loads(made.stdout)


_figures = itertools.count()


def _ask(command: str, service: AnalysisService | None, **payload: object) -> dict[str, Any]:
    result = dict(dispatch(validate_request({"cmd": command, "requestId": "r", **payload}), service))  # type: ignore[arg-type]
    assert result_violation(command, result) is None, result_violation(command, result)
    return result


def _node(operation: str, version: int, node_id: str, given: str, **params: object) -> dict[str, Any]:
    entries = [[name, params[name]] for name in sorted(params)]
    return {
        "id": node_id,
        "operation": operation,
        "version": version,
        "inputs": [given],
        "params": {"$type": "map", "entries": entries},
    }


def _steps(*after_slice: dict[str, Any], highpass: bool = True) -> dict[str, Any]:
    recipe = json.loads(json.dumps(ENTRY))
    recipe["nodes"] = [*recipe["nodes"][0 if highpass else 1 : 2], *after_slice]
    if not highpass:
        recipe["nodes"][0]["inputs"] = ["input-0"]
    recipe["output"] = recipe["nodes"][-1]["id"]
    return recipe


def _take(name: str, *, base: bool = False, **said: Any) -> dict[str, Any]:
    return {"file": name, "base": base, "channel": None, "drops": [], "offset": 0.0, **said}


def _export(
    folder: Path,
    root: Path,
    takes: list[dict[str, Any]],
    recipe: dict[str, Any],
    *,
    region: dict[str, float] | None = None,
    calibrations: dict[str, dict[str, Any]] | None = None,
    embedded: dict[str, dict[str, Any]] | None = None,
    condition: bool = False,
    paired: bool = False,
    language: str = "en",
    **overlay: Any,
) -> Path:
    """The comparison's folder, as 「報告に」 writes it."""
    service = AnalysisService(AnalysisEngine())
    offsets = [{"path": str(root / take["file"]), "seconds": take["offset"]} for take in takes if take["offset"]]
    lines = [
        {**take, "row": str(root / take["file"]) + (f"#ch{take['channel']}" if take["channel"] else "")}
        for take in takes
    ]
    recipes = _webview("recipes", recipe=recipe, lines=lines, paired=paired)
    base_at = next((at for at, take in enumerate(takes) if take["base"]), None)
    for take, line, run in zip(takes, lines, recipes, strict=True):
        if paired and take["base"]:
            continue
        over: dict[str, Any] = {"offsetSeconds": take["offset"]} if offsets else {}
        if region:
            over["region"] = region
        if calibrations and take["file"] in calibrations:
            over["calibration"] = {"schemaVersion": 1, "channels": [calibrations[take["file"]]]}
        if paired:
            assert base_at is not None
            over["reference"] = {
                "filePath": str(root / takes[base_at]["file"]),
                "step": recipe["output"],
                "recipe": recipes[base_at],
                **({"offsetSeconds": takes[base_at]["offset"]} if offsets else {}),
            }
        answer = _ask("scan", service, filePath=str(root / take["file"]), recipe=run, stage=recipe["output"], **over)
        assert answer["ok"], answer.get("reason")
        line.update(answer=answer, key=answer["stage"]["data"])
    if paired:
        assert base_at is not None
        lines[base_at]["answer"] = {**lines[-1]["answer"], "input": lines[-1]["answer"]["input"]["base"]}
    bases = [line["key"] for line in lines if line["base"] and "key" in line]
    compared = [line["key"] for line in lines if not line["base"]]
    keys = [{"key": key, "state": "usable", "version": key} for key in dict.fromkeys([*bases, *compared])]
    spec = _webview(
        "spec",
        overlay={
            "others": [],
            "base": bases,
            "compare": [compared] if condition else compared,
            "delta": bool(bases),
            "keys": keys,
            **overlay,
        },
    )
    draw = {"figureId": f"recompute-{next(_figures)}", "generation": 1, "requestNumber": 1, "spec": spec}
    picture = _ask("figure-draw", None, **draw, width=640, height=240, view=None, selection=None)
    reply = _ask("figure-export", None, spec=spec, dataId=picture["dataId"])
    lane = next((lane for lane in picture["lanes"] if lane["id"] == "delta"), None)
    peak = next(({**item, "within": lane["range"]["x"]} for item in picture["headlines"]), None) if lane else None
    files = _webview(
        "folder",
        language=language,
        recipe=recipe,
        lines=lines,
        spec=spec,
        reply=reply,
        peak=peak,
        region=region,
        offsets=offsets,
        root=str(root),
        conditions=[["condition:A", {"name": "A", "members": [line["row"] for line in lines if not line["base"]]}]]
        if condition
        else [],
        slotReference=[recipe["output"]] if paired else [],
        calibrations=[
            {
                "path": str(root / name),
                "channels": [given],
            }
            for name, given in (calibrations or {}).items()
        ]
        + [
            {"path": str(root / name), "channels": [{**given, "source": "embedded"}]}
            for name, given in (embedded or {}).items()
        ]
        + [
            {"path": str(root / name), "channels": []}
            for name in {take["file"] for take in takes} - {*(calibrations or {}), *(embedded or {})}
        ],
    )
    folder.mkdir()
    for file in files:
        if "text" in file:
            (folder / file["name"]).write_text(file["text"], encoding="utf-8", newline="")
    return folder


def _run(folder: Path, recordings: Path) -> subprocess.CompletedProcess[str]:
    """The program as its reader runs it, from elsewhere, and without the app's modules to import."""
    environment = {name: value for name, value in os.environ.items() if name != "PYTHONPATH"}
    return subprocess.run(
        [sys.executable, str(folder / "recompute.py"), str(recordings)],
        cwd=folder.parent,
        env=environment,
        capture_output=True,
        encoding="utf-8",
        errors="replace",
    )


def _said(ran: subprocess.CompletedProcess[str]) -> tuple[int, str]:
    """How it ended, and its last words."""
    print(ran.stdout, ran.stderr)
    return ran.returncode, (ran.stdout.strip().splitlines() or [""])[-1]


def _matches(count: int) -> tuple[int, str]:
    return 0, f"{count} match, 0 differ, 0 not checked (levels match within 0.01 dB)."


def _pascal(factor: float, channel: int = 0) -> dict[str, Any]:
    return {
        "channelIndex": channel,
        "expectedLabel": f"ch{channel}",
        "status": "calibrated",
        "source": "manual",
        "factor": factor,
        "unit": "Pa",
        "referenceValue": 2e-5,
    }


@pytest.fixture(scope="module")
def root(tmp_path_factory: pytest.TempPathFactory) -> Path:
    folder = tmp_path_factory.mktemp("recordings") / "録音"
    (folder / "L1").mkdir(parents=True)
    made = np.random.default_rng(3)
    t = np.arange(3 * RATE) / RATE
    for at, name in enumerate(("a", "b", "c", "L1/d")):
        sound = (0.05 + 0.02 * at) * made.standard_normal(len(t)) + 0.1 * np.sin(2 * np.pi * (400 + 300 * at) * t)
        sf.write(folder / f"{name}.wav", sound, RATE, subtype="PCM_24" if at % 2 else "PCM_16")
    sf.write(folder / "two.wav", 0.1 * made.standard_normal((2 * RATE, 2)), RATE, subtype="FLOAT")
    hits = 0.001 * made.standard_normal(3 * RATE)
    for at, moment in enumerate((0.5, 1.1, 1.7, 2.3)):
        start = int(moment * RATE)
        hits[start : start + 2400] += (0.4 + 0.1 * at) * np.exp(-np.arange(2400) / 300) * np.cos(np.arange(2400) / 5)
    sf.write(folder / "hits.wav", hits, RATE, subtype="FLOAT")
    wd.read(folder / "a.wav").with_calibration({0: wd.ChannelCalibration(factor=4.0, unit="Pa", ref=2e-5)}).save(
        folder / "own.wdf"
    )
    with (folder / "sensor.csv").open("w", encoding="utf-8", newline="") as file:
        table = csv.writer(file)
        table.writerow(["Time", "x"])
        table.writerows(zip(t[:RATE] * 10, 0.2 * np.sin(t[:RATE] * 300) + made.standard_normal(RATE), strict=True))
    return folder


WELCH = _node("wandas.audio.welch", 3, "node-2", "node-1", n_fft=4096)
REGION = {"start": 0.5, "end": 2.2}


@pytest.mark.parametrize(
    ("takes", "recipe", "over", "count"),
    [
        pytest.param([_take("a.wav", base=True), _take("b.wav")], _steps(WELCH), {}, 4, id="whole recordings"),
        pytest.param(
            [_take("a.wav", base=True), _take("two.wav", channel=2), _take("two.wav", channel=1)],
            _steps(WELCH),
            {"region": {"start": 0.5, "end": 1.8}},
            5,
            id="a region, two channels of one file",
        ),
        pytest.param(
            [_take("own.wdf", base=True), _take("b.wav")],
            _steps(WELCH),
            {"calibrations": {"b.wav": _pascal(7.3)}, "embedded": {"own.wdf": _pascal(4.0)}, "region": REGION},
            4,
            id="calibrated, one by its own file",
        ),
        pytest.param(
            [_take("a.wav", base=True), _take("b.wav", offset=-0.25), _take("c.wav", offset=0.4)],
            _steps(WELCH),
            {"region": {"start": 0.1, "end": 2.0}},
            5,
            id="time offsets",
        ),
        pytest.param(
            [_take("a.wav", base=True), _take("b.wav", offset=-2.0)],
            _steps(WELCH),
            {"region": {"start": -1.5, "end": 0.9}},
            4,
            id="a region before 0",
        ),
        pytest.param(
            [*(_take(name, base=True) for name in ("a.wav", "b.wav", "c.wav")), _take("L1/d.wav")],
            _steps(WELCH),
            {"spread": "both", "region": REGION},
            7,
            id="a group's median and its range",
        ),
        pytest.param(
            [*(_take(name, base=True) for name in ("a.wav", "b.wav", "c.wav")), _take("L1/d.wav")],
            _steps(WELCH),
            {"spread": "band", "bandOf": "interval"},
            7,
            id="a group's mean and its interval",
        ),
        pytest.param(
            [*(_take(name, base=True) for name in ("a.wav", "b.wav")), *map(_take, ("c.wav", "L1/d.wav"))],
            _steps(WELCH),
            {"condition": True, "spread": "both", "bandOf": "interval"},
            7,
            id="a condition against a group",
        ),
        pytest.param(
            [
                _take("hits.wav", base=True),
                _take("hits.wav", channel=1, drops=[{"trigger": "node-t", "ids": [0, 2]}]),
            ],
            _steps(
                _node("wandas.audio.trigger", 1, "node-t", "node-1", threshold=0.2, duration=0.05, pre=0.01, channel=0),
                _node("wandas.segments.average", 1, "node-m", "node-t"),
                _node("wandas.audio.welch", 3, "node-2", "node-m", n_fft=1024),
            ),
            {"region": {"start": 0.3, "end": 2.6}},
            4,
            id="events left out",
        ),
        pytest.param(
            [_take("a.wav", base=True), _take("b.wav")],
            _steps(_node("wandas.audio.transfer_function", 2, "node-2", "node-1", n_fft=2048, hop_length=1024)),
            {"paired": True, "region": REGION},
            1,
            id="measured against the base",
        ),
        pytest.param(
            [_take("a.wav", base=True, offset=0.01), _take("b.wav", offset=-0.123)],
            _steps(_node("wandas.audio.coherence", 2, "node-2", "node-1", n_fft=2048, hop_length=1024), highpass=False),
            {"paired": True},
            1,
            id="measured against the base at its offset",
        ),
        *(
            pytest.param(
                [_take("two.wav", base=True, channel=2), _take("b.wav", offset=offset)],
                _steps(
                    _node("wandas.audio.lowpass_filter", 2, "node-l", "node-1", cutoff=100.0),
                    _node("wandas.audio.transfer_function", 2, "node-2", "node-l", n_fft=2048, hop_length=1024),
                ),
                {"paired": True},
                1,
                id=f"measured against a shorter base after a filter, {offset} s off",
            )
            for offset in (0.0, 0.3)
        ),
        pytest.param(
            [_take("a.wav", base=True), _take("b.wav")],
            _steps(_node("wandas.audio.rms_trend", 3, "node-2", "node-1", dB=True)),
            {"region": REGION},
            4,
            id="a level over time",
        ),
        pytest.param(
            [_take("a.wav", base=True), _take("two.wav")],
            _steps(_node("wandas.audio.noct_spectrum", 1, "node-2", "node-1", fmin=25.0, fmax=12500.0, n=3)),
            {},
            2,
            id="octave bands, a file's channels together",
        ),
        pytest.param(
            [_take("a.wav", base=True), _take("b.wav")],
            {
                **_steps(_node("wandas.audio.sharpness_din", 1, "node-2", "node-1")),
            },
            {"region": {"start": 0.5, "end": 1.6}},
            4,
            id="a sharpness over time, its start trimmed",
        ),
        pytest.param([_take("sensor.csv", base=True), _take("sensor.csv")], _steps(WELCH), {}, 4, id="a CSV"),
    ],
)
def test_the_folder_gives_its_numbers_again(
    tmp_path: Path, root: Path, takes: list[dict[str, Any]], recipe: dict[str, Any], over: dict[str, Any], count: int
) -> None:
    ran = _run(_export(tmp_path / "out", root, takes, recipe, **over), root)
    assert _said(ran) == _matches(count)


@pytest.fixture(scope="module")
def exported(tmp_path_factory: pytest.TempPathFactory, root: Path) -> Path:
    """A group's comparison of a recording in a folder below."""
    takes = [_take("a.wav", base=True), _take("b.wav", base=True), _take("L1/d.wav")]
    return _export(tmp_path_factory.mktemp("exported") / "out", root, takes, _steps(WELCH), region=REGION)


def _recordings(root: Path, to: Path, *, flat: bool = False) -> Path:
    to.mkdir()
    for name in ("a.wav", "b.wav", "L1/d.wav"):
        target = to / (Path(name).name if flat else name)
        target.parent.mkdir(exist_ok=True)
        shutil.copy(root / name, target)
    return to


def test_a_recording_that_is_missing_or_is_another_stops_it_by_name_before_any_number(
    tmp_path: Path, root: Path, exported: Path
) -> None:
    # Handed over without their folders, the recordings are still found.
    given = _recordings(root, tmp_path / "given", flat=True)
    assert _said(_run(exported, given)) == _matches(4)
    shutil.copy(root / "c.wav", given / "b.wav")
    (given / "d.wav").unlink()
    ran = _run(exported, given)
    assert ran.returncode == 2, ran.stdout
    assert "match" not in ran.stdout and "STOPPED" in ran.stderr
    assert "b.wav: its content is not the one compared" in ran.stderr
    assert "L1/d.wav: missing" in ran.stderr
    assert "a.wav" not in ran.stderr


def test_the_base_a_step_measures_against_is_checked_too(tmp_path: Path, root: Path) -> None:
    transfer = _node("wandas.audio.transfer_function", 2, "node-2", "node-1", n_fft=2048, hop_length=1024)
    takes = [_take("a.wav", base=True), _take("b.wav")]
    folder = _export(tmp_path / "out", root, takes, _steps(transfer), paired=True)
    given = _recordings(root, tmp_path / "given")
    shutil.copy(root / "c.wav", given / "a.wav")
    ran = _run(folder, given)
    assert ran.returncode == 2 and "a.wav: its content is not the one compared" in ran.stderr, ran.stderr


def _changed(folder: Path, to: Path, name: str, change: Any) -> Path:
    shutil.copytree(folder, to)
    (to / name).write_text(change((to / name).read_text(encoding="utf-8-sig")), encoding="utf-8", newline="")
    return to


def test_a_number_that_is_not_the_recordings_is_said_to_differ(tmp_path: Path, root: Path, exported: Path) -> None:
    def other_cell(text: str) -> str:
        rows = list(csv.reader(text.splitlines()))
        rows[200][3] = str(float(rows[200][3]) + 0.02)
        return "\n".join(",".join(f'"{cell}"' for cell in row) for row in rows)

    ran = _run(_changed(exported, tmp_path / "cell", "figure.csv", other_cell), root)
    assert ran.returncode == 1, ran.stdout + ran.stderr
    assert "DIFFERS  compare1: 1 of 2049 values differ, at most 0.02 dB off" in ran.stdout, ran.stdout
    assert "3 match, 1 differ, 0 not checked" in ran.stdout, ran.stdout

    def other_peak(text: str) -> str:
        said = json.loads(text)
        said["pageDifference"]["value"] -= 0.1
        return json.dumps(said)

    ran = _run(_changed(exported, tmp_path / "peak", "wavegaze-compare.json", other_peak), root)
    assert ran.returncode == 1 and "DIFFERS  the largest difference on the page" in ran.stdout, ran.stdout

    def other_place(text: str) -> str:
        said = json.loads(text)
        assert said["pageDifference"]["others"], "the recordings differ in more places than one"
        said["pageDifference"]["others"][0]["value"] -= 0.1
        return json.dumps(said)

    ran = _run(_changed(exported, tmp_path / "place", "wavegaze-compare.json", other_place), root)
    assert ran.returncode == 1 and "matches  the largest difference on the page" in ran.stdout, ran.stdout
    assert "DIFFERS  another difference on the page" in ran.stdout, ran.stdout


def test_a_difference_named_without_its_range_is_said_not_to_be_checked(
    tmp_path: Path, root: Path, exported: Path
) -> None:
    def no_range(text: str) -> str:
        said = json.loads(text)
        said["pageDifference"]["within"] = None
        return json.dumps(said)

    ran = _run(_changed(exported, tmp_path / "range", "wavegaze-compare.json", no_range), root)
    assert ran.returncode == 2 and "does not say the range" in ran.stdout, ran.stdout


def test_the_ends_the_app_skips_count(tmp_path: Path, root: Path, exported: Path) -> None:
    def whole(text: str) -> str:
        said = json.loads(text)
        said["skippedEndsS"], said["region"] = 0, None
        return json.dumps(said)

    ran = _run(_changed(exported, tmp_path / "whole", "wavegaze-compare.json", whole), root)
    assert ran.returncode == 1 and "4 differ" in ran.stdout, ran.stdout


def test_the_folder_says_the_precision_the_app_reads_in(exported: Path) -> None:
    said = json.loads((exported / "wavegaze-compare.json").read_text(encoding="utf-8"))["readAs"]
    assert said["precision"] == "float32"
    rule = "Rule: the folder says how its samples are read. Fix: READ_AS in compareManifest.ts"
    wide = {*said["float64Formats"]}
    assert not wide & _FLOAT32_EXACT_SUBTYPES and {*sf.available_subtypes()} <= wide | _FLOAT32_EXACT_SUBTYPES, rule


def test_what_it_does_not_compute_is_never_said_to_match(tmp_path: Path, root: Path) -> None:
    trend = _steps(_node("wandas.audio.rms_trend", 3, "node-2", "node-1", dB=True))
    takes = [_take("a.wav", base=True), _take("b.wav", offset=0.1)]
    ran = _run(_export(tmp_path / "out", root, takes, trend, region=REGION), root)
    assert ran.returncode == 2, ran.stdout
    assert "0 match, 0 differ" in ran.stdout and "time offsets are not computed" in ran.stdout, ran.stdout


def test_a_sound_filtered_to_rounding_matches_where_it_sounds(tmp_path: Path) -> None:
    # Tones alone under a low-pass: most of the spectrum is what the filter's arithmetic left, in the app's precision.
    root = tmp_path / "tones"
    root.mkdir()
    t = np.arange(2 * RATE) / RATE
    for name, level in (("one", 0.1), ("other", 0.2)):
        sf.write(root / f"{name}.wav", level * np.sin(2 * np.pi * 1000 * t), RATE, subtype="PCM_16")
    low = _node("wandas.audio.lowpass_filter", 2, "node-l", "node-1", cutoff=2000.0)
    recipe = _steps(low, _node("wandas.audio.welch", 3, "node-2", "node-l", n_fft=1024))
    folder = _export(tmp_path / "out", root, [_take("one.wav", base=True), _take("other.wav")], recipe)
    ran = _run(folder, root)
    assert _said(ran) == _matches(4)
    assert "too quiet to tell from rounding" in ran.stdout


def test_a_channel_outside_the_pair_shown_excuses_no_value(tmp_path: Path) -> None:
    root = tmp_path / "three"
    root.mkdir()
    t = np.arange(2 * RATE) / RATE
    for seed, name in enumerate(("one", "other")):
        noise = 0.1 * np.random.default_rng(seed).standard_normal((len(t), 2))
        tone = 0.1 * np.sin(2 * np.pi * 375 * t)
        sf.write(root / f"{name}.wav", np.column_stack([noise, tone]), RATE, subtype="DOUBLE")
    pair = _node("wandas.audio.transfer_function", 2, "node-2", "node-1", n_fft=1024, hop_length=512)
    folder = _export(tmp_path / "out", root, [_take("one.wav", base=True), _take("other.wav")], _steps(pair))
    ran = _run(folder, root)
    assert _said(ran) == _matches(4)
    assert "too quiet" not in ran.stdout, ran.stdout


def test_the_tables_language_does_not_matter(tmp_path: Path, root: Path) -> None:
    takes = [_take("a.wav", base=True), _take("b.wav")]
    folder = _export(tmp_path / "out", root, takes, _steps(WELCH), language="ja")
    assert (folder / "図.csv").exists()
    assert _said(_run(folder, root)) == _matches(4)
