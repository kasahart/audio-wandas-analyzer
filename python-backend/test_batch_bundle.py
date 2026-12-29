from __future__ import annotations

import csv
import importlib.util
import json
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
import wandas as wd
from wandas.pipeline import RecipePlan

from services.analysis_engine import file_content_id
from services.calibration_profile import resolve_calibration_profile

REPO = Path(__file__).parents[1]
BUNDLE_JS = REPO / "dist" / "shared" / "batch" / "batchBundle.js"
DATASET_JS = REPO / "dist" / "shared" / "dataset" / "datasetTable.js"
RECIPE = REPO / "python-backend" / "recipes" / "entry-scan.recipe.json"

# The webview's own bundle builder (compiled TypeScript), given rows as the entry table has them.
EXPORT = """
const { batchBundle } = require(process.argv[1]);
const { datasetRows } = require(process.argv[2]);
const input = JSON.parse(require('fs').readFileSync(0, 'utf8'));
const attributes = new Map(Object.entries(input.attributes));
const all = datasetRows(input.files, input.root, attributes, new Map(Object.entries(input.channels)));
const rows = all.filter(row => input.keep.includes(row.key));
const bundle = batchBundle({
    recipe: input.recipe, recipeName: 'Standard', rows, allRows: all, rootPath: input.root,
    idColumn: 'sample_id', now: new Date(), calibrations: path => (input.calibrations ?? {})[path] ?? [],
});
process.stdout.write(JSON.stringify(bundle));
"""


@pytest.mark.skipif(
    not BUNDLE_JS.exists() or shutil.which("node") is None,
    reason="needs the compiled webview (npm run compile) and node",
)
def test_an_exported_bundle_runs_its_recipe_over_its_targets_and_the_outputs_load_back(tmp_path: Path) -> None:
    root = tmp_path / "recordings"
    (root / "L1").mkdir(parents=True)
    rate = 16000
    t = np.arange(2 * rate) / rate
    sf.write(root / "L1" / "mono.wav", 0.3 * np.sin(2 * np.pi * 440 * t), rate, subtype="FLOAT")
    two = np.stack([0.5 * np.sin(2 * np.pi * 1000 * t), 0.1 * np.sin(2 * np.pi * 3150 * t)], axis=1)
    sf.write(root / "two.wav", two, rate, subtype="FLOAT")
    files = [str(root / "L1" / "mono.wav"), str(root / "two.wav")]
    payload = {
        "files": files,
        "root": str(root),
        "attributes": {files[0]: {"sample_id": "S1"}, files[1]: {"sample_id": "S2"}},
        "channels": {files[0]: 1, files[1]: 2},
        # The table narrowed to ch 2 of the two-channel recording, and the mono one.
        "keep": [files[0], f"{files[1]}#ch2"],
        "recipe": json.loads(RECIPE.read_text()),
    }
    made = subprocess.run(
        ["node", "-e", EXPORT, str(BUNDLE_JS), str(DATASET_JS)],
        input=json.dumps(payload),
        capture_output=True,
        # Node writes UTF-8 (the bundle has Japanese text); text=True alone decodes with the locale (cp1252 on Windows).
        encoding="utf-8",
        check=True,
    )
    bundle = json.loads(made.stdout)
    folder = tmp_path / bundle["folder"]
    folder.mkdir()
    for file in bundle["files"]:
        (folder / file["name"]).write_text(file["text"], encoding="utf-8")
    assert sorted(file["name"] for file in bundle["files"]) == [
        "README.txt",
        "Standard.ch2.recipe.json",
        "Standard.recipe.json",
        "csv_source.py",
        "run_recipe.py",
        "targets.csv",
    ]
    # A missing recording is written down and does not stop the rest.
    with open(folder / "targets.csv", "a", encoding="utf-8", newline="") as targets:
        targets.write("gone.wav,,Standard.recipe.json,,,,,S9\r\n")
    out = tmp_path / "out"
    run = subprocess.run(
        [sys.executable, str(folder / "run_recipe.py"), "--root", str(root), "--out", str(out), "--jobs", "2"],
        capture_output=True,
        encoding="utf-8",
        errors="replace",
    )
    assert run.returncode == 1, run.stderr
    # The format of every CSV the Analyzer writes (src/shared/utils/csv.ts): UTF-8 with a BOM, CRLF after each record.
    written = (out / "results_index.csv").read_bytes()
    assert written.startswith(b"\xef\xbb\xbf"), written[:8]
    assert written.endswith(b"\r\n") and written.count(b"\n") == written.count(b"\r\n") == 4, written
    with open(out / "results_index.csv", encoding="utf-8-sig", newline="") as index:
        results = {row["path"]: row for row in csv.DictReader(index)}
    assert [results[path]["status"] for path in ("L1/mono.wav", "two.wav", "gone.wav")] == ["ok", "ok", "error"]
    assert results["two.wav"]["channel"] == "2"
    assert results["gone.wav"]["error"]
    # The outputs load back as wandas Frames; the channel's Recipe gave one channel: the 3.15 kHz one.
    mono = wd.load(out / results["L1/mono.wav"]["output"])
    ch2 = wd.load(out / results["two.wav"]["output"])
    assert type(mono).__name__ == type(ch2).__name__ == "SpectralFrame"
    assert ch2.n_channels == 1
    levels = np.atleast_2d(np.asarray(ch2.data))[0]
    peak = ch2.freqs[int(np.argmax(np.abs(levels)))]
    assert 3000 < peak < 3300


def _script():  # noqa: ANN202 - the module of the bundle's script.
    spec = importlib.util.spec_from_file_location("run_recipe", REPO / "python-backend" / "batch" / "run_recipe.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _entered(index: int, factor: float) -> dict[str, object]:
    return {"channelIndex": index, "source": "manual", "factor": factor, "unit": "Pa", "referenceValue": 2e-5}


@pytest.mark.skipif(
    not BUNDLE_JS.exists() or shutil.which("node") is None,
    reason="needs the compiled webview (npm run compile) and node",
)
@pytest.mark.parametrize("preset", ["loudness", "octave"])
def test_a_bundles_output_is_the_apps_for_calibrated_recordings(tmp_path: Path, preset: str) -> None:
    root = tmp_path / "recordings"
    root.mkdir()
    rate = 48000
    t = np.arange(rate) / rate
    tone = 0.05 * np.sin(2 * np.pi * 1000 * t)
    sf.write(root / "mono.wav", tone, rate, subtype="FLOAT")
    sf.write(root / "two.wav", np.stack([tone, 0.5 * tone], axis=1), rate, subtype="FLOAT")
    # A .wdf holding its own factor for its stored samples: one as it is, and one with a factor entered on top.
    own = wd.ChannelCalibration(factor=4.0, unit="Pa", ref=2e-5)
    wd.read(root / "mono.wav").with_calibration({0: own}).save(root / "own.wdf")
    shutil.copy(root / "own.wdf", root / "again.wdf")
    channels = {"mono.wav": 1, "two.wav": 2, "own.wdf": 1, "again.wdf": 1}
    # The second channel of two.wav alone is calibrated.
    entered = {
        "mono.wav": [_entered(0, 10.0)],
        "two.wav": [_entered(1, 7.3)],
        "own.wdf": [],
        "again.wdf": [_entered(0, 2.5)],
    }
    files = [str(root / name) for name in channels]
    recipe = json.loads((REPO / "python-backend" / "recipes" / f"{preset}.recipe.json").read_text(encoding="utf-8"))
    made = subprocess.run(
        ["node", "-e", EXPORT, str(BUNDLE_JS), str(DATASET_JS)],
        input=json.dumps(
            {
                "files": files,
                "root": str(root),
                "attributes": {},
                "channels": {str(root / name): count for name, count in channels.items()},
                "keep": [
                    *(file for file in files if "two" not in file),
                    *(f"{root / 'two.wav'}#ch{ch}" for ch in (1, 2)),
                ],
                "recipe": recipe,
                "calibrations": {str(root / name): given for name, given in entered.items()},
            }
        ),
        capture_output=True,
        encoding="utf-8",
        check=True,
    )
    bundle = json.loads(made.stdout)
    for file in bundle["files"]:
        (tmp_path / file["name"]).write_text(file["text"], encoding="utf-8", newline="")
    out = tmp_path / "out"
    run = subprocess.run(
        [sys.executable, str(tmp_path / "run_recipe.py"), "--root", str(root), "--out", str(out)],
        capture_output=True,
        encoding="utf-8",
        errors="replace",
    )
    assert run.returncode == 0, run.stdout + run.stderr

    plan = RecipePlan.load(tmp_path / "Standard.recipe.json")
    for name, given in entered.items():
        frame = wd.load(root / name) if name.endswith(".wdf") else wd.read(root / name)
        stored = {
            "schemaVersion": 1,
            "channels": [
                {"channelIndex": index, "expectedLabel": label, "status": "uncalibrated"}
                | next(({"status": "calibrated"} | item for item in given if item["channelIndex"] == index), {})
                for index, label in enumerate(frame.labels)
            ],
        }
        # What an analysis of the app runs its Recipe on.
        app = plan.apply({plan.inputs[0].name: resolve_calibration_profile(stored, frame).apply(frame)})
        bundled = wd.load(out / f"{name}.wdf")
        np.testing.assert_allclose(np.asarray(bundled.data), np.asarray(app.data), rtol=1e-6, err_msg=name)
        assert [channel.calibration.unit for channel in bundled.channels] == [
            channel.calibration.unit for channel in app.channels
        ]
        assert [channel.calibration.ref for channel in bundled.channels] == [
            channel.calibration.ref for channel in app.channels
        ]


def test_a_calibration_that_does_not_fit_the_recording_is_an_error_not_an_uncalibrated_value(tmp_path: Path) -> None:
    module = _script()
    sf.write(tmp_path / "a.wav", np.zeros(100), 8000)
    frame = wd.read(tmp_path / "a.wav")
    assert module._calibrated(frame, {"path": "a.wav", "channel": "", "recipe": "r"}, tmp_path / "a.wav") is frame, (
        "a list without the columns"
    )
    with pytest.raises(ValueError, match="channel 2; the recording has 1"):
        module._calibrated(frame, {"factor": ";2", "unit": ";Pa", "reference": ";2e-5"}, tmp_path / "a.wav")
    with pytest.raises(ValueError, match="another number"):
        module._calibrated(frame, {"factor": "1;2", "unit": "Pa", "reference": "2e-5;2e-5"}, tmp_path / "a.wav")


def test_a_calibration_keeps_a_unit_with_a_semicolon_and_is_of_the_content_it_was_entered_for(tmp_path: Path) -> None:
    module = _script()
    path = tmp_path / "two.wav"
    sf.write(path, np.full((100, 2), 0.25), 8000)
    frame = wd.read(path)
    content = file_content_id(path)
    row = {"factor": "2;3", "unit": '"V;rms";Pa', "reference": "1;2e-5", "content_id": f"{content};"}
    calibrated = module._calibrated(frame, row, path)
    assert [(item.calibration.factor, item.calibration.unit) for item in calibrated.channels] == [
        (2, "V;rms"),
        (3, "Pa"),
    ]
    of_one = {"channel": "2", "factor": "3", "unit": "V;rms", "reference": "1", "content_id": content}
    assert module._calibrated(frame, of_one, path).channels[1].calibration.unit == "V;rms"
    # Recorded again under its name: the factor is of another sound.
    sf.write(path, np.full((100, 2), 0.5), 8000)
    for given in (row, of_one):
        with pytest.raises(ValueError, match="changed since it was calibrated"):
            module._calibrated(wd.read(path), given, path)


def test_the_index_says_what_caused_a_failure_and_the_script_asks_for_the_extras_the_recipe_needs(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    module = _script()
    try:
        try:
            raise ImportError("needs 'mosqito'.\nInstall it")
        except ImportError as cause:
            raise ValueError("Recipe operation failed\n  Step: 1") from cause
    except ValueError as failure:
        said = module._why(failure)
    assert said == "ValueError: Recipe operation failed Step: 1; caused by ImportError: needs 'mosqito'. Install it"

    recipes = REPO / "python-backend" / "recipes"
    found = importlib.util.find_spec
    monkeypatch.setattr(module.importlib.util, "find_spec", lambda name: None if name == "mosqito" else found(name))
    module._check_wandas([recipes / "filter-welch.recipe.json", tmp_path / "gone.recipe.json"])
    with pytest.raises(SystemExit, match=r"wandas\[psychoacoustic\].*wandas\[io,psychoacoustic\]>="):
        module._check_wandas([recipes / "loudness.recipe.json"])


@pytest.mark.parametrize("jobs", [1, 3])
def test_a_recording_whose_process_the_system_ends_does_not_stop_the_others(tmp_path: Path, jobs: int) -> None:
    script = (REPO / "python-backend" / "batch" / "run_recipe.py").read_text(encoding="utf-8")
    start = "    started = time.perf_counter()\n"
    assert script.count(start) == 1
    # As the system ends it when the memory is out: at once, with nothing raised.
    ended = script.replace(
        start, start + '    if row["path"].startswith("long"):\n        __import__("os")._exit(137)\n'
    )
    (tmp_path / "run_recipe.py").write_text(ended, encoding="utf-8")
    shutil.copy(REPO / "python-backend" / "recipes" / "filter-welch.recipe.json", tmp_path / "r.recipe.json")
    names = ["a.wav", "long1.wav", "b.wav", "c.wav", "long2.wav", "d.wav"]
    for name in names:
        sf.write(tmp_path / name, 0.1 * np.sin(np.arange(48000) / 5), 48000)
    (tmp_path / "targets.csv").write_text(
        "path,channel,recipe\n" + "".join(f"{name},,r.recipe.json\n" for name in names), encoding="utf-8"
    )
    run = subprocess.run(
        [sys.executable, "run_recipe.py", "--root", ".", "--out", "out", "--jobs", str(jobs)],
        cwd=tmp_path,
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        timeout=300,
    )
    rule = "Rule: one lost recording never stops the others (#1279). Fix: run_all in python-backend/batch/run_recipe.py"
    assert run.returncode == 1 and "4 ok, 2 failed" in run.stdout, f"{rule}\n{run.stdout}{run.stderr}"
    with open(tmp_path / "out" / "results_index.csv", encoding="utf-8-sig", newline="") as index:
        rows = list(csv.DictReader(index))
    assert [(row["path"], row["status"]) for row in rows] == [
        (name, "error" if name.startswith("long") else "ok") for name in names
    ], rule
    assert all("memory" in row["error"] for row in rows if row["status"] == "error"), rule
    assert all((tmp_path / "out" / row["output"]).exists() for row in rows if row["status"] == "ok"), rule


def test_a_recording_that_ran_beside_idle_processes_is_run_again_alone_before_it_is_lost(tmp_path: Path) -> None:
    script = (REPO / "python-backend" / "batch" / "run_recipe.py").read_text(encoding="utf-8")
    start = "    started = time.perf_counter()\n"
    # Its process is ended the first time only: alone, it has the memory the idle ones held.
    first = '    if not Path("ended").exists():\n        Path("ended").touch()\n        __import__("os")._exit(137)\n'
    (tmp_path / "run_recipe.py").write_text(script.replace(start, start + first), encoding="utf-8")
    shutil.copy(REPO / "python-backend" / "recipes" / "filter-welch.recipe.json", tmp_path / "r.recipe.json")
    sf.write(tmp_path / "a.wav", 0.1 * np.sin(np.arange(48000) / 5), 48000)
    (tmp_path / "targets.csv").write_text("path,channel,recipe\na.wav,,r.recipe.json\n", encoding="utf-8")
    run = subprocess.run(
        [sys.executable, "run_recipe.py", "--root", ".", "--out", "out", "--jobs", "3"],
        cwd=tmp_path,
        capture_output=True,
        encoding="utf-8",
        errors="replace",
        timeout=300,
    )
    assert run.returncode == 0 and "1 ok, 0 failed" in run.stdout, (
        "Rule: only a recording that ends its process in a pool of one is lost (#1279)."
        f" Fix: run_all in python-backend/batch/run_recipe.py\n{run.stdout}{run.stderr}"
    )


def test_the_scripts_extras_cover_every_operation_that_needs_an_optional_package() -> None:
    module = _script()
    import wandas.processing.effects as effects
    import wandas.processing.psychoacoustic as psychoacoustic

    def named(source: object, base: type) -> set[str]:
        return {
            item.name
            for item in vars(source).values()
            if isinstance(item, type) and issubclass(item, base) and isinstance(getattr(item, "name", None), str)
        }

    needing = {
        "psychoacoustic": named(psychoacoustic, psychoacoustic._PsychoacousticOperation)
        | {"noct_spectrum", "noct_synthesis"},
        "effects": named(effects, effects._HpssBase),
    }
    starts = {extra: tuple(names.split()) for extra, _, names in module.EXTRAS}
    for extra, names in needing.items():
        missed = sorted(name for name in names if name and not name.startswith(starts[extra]))
        assert not missed, (
            f"Rule: a bundle's install line has every extra its Recipe needs (#1290). Missing: {missed} ({extra}). "
            "Fix: EXTRAS in python-backend/batch/run_recipe.py, then node scripts/generate-run-recipe-script.mjs"
        )


def test_a_wdf_recording_is_read_as_the_analyzer_reads_it(tmp_path: Path) -> None:
    # wandas.read refuses a .wdf ("WDF files are loaded with wd.load()"): the runner loads it, calibration and all.
    spec = importlib.util.spec_from_file_location("run_recipe", REPO / "python-backend" / "batch" / "run_recipe.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    rate = 16000
    sf.write(tmp_path / "a.wav", 0.25 * np.sin(2 * np.pi * 1000 * np.arange(rate) / rate), rate, subtype="FLOAT")
    pascal = wd.ChannelCalibration(factor=20.0, unit="Pa", ref=2e-5)
    wd.read(tmp_path / "a.wav").with_calibration({0: pascal}).save(tmp_path / "rec.wdf")
    # The extension as some recorders and file systems write it.
    (tmp_path / "rec.wdf").rename(tmp_path / "REC.WDF")

    frame = module._read(tmp_path / "REC.WDF")

    assert frame.channels[0].calibration.unit == "Pa"
    assert np.isclose(float(np.max(np.abs(np.asarray(frame.data)))), 5.0, rtol=1e-6)
    assert module._read(tmp_path / "a.wav").channels[0].calibration.unit == "FS"


def test_outputs_keep_the_recordings_path_and_extension_so_no_two_share_one() -> None:
    spec = importlib.util.spec_from_file_location("run_recipe", REPO / "python-backend" / "batch" / "run_recipe.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    names = [module._output_name(path, "") for path in ("rec.wav", "rec.flac", "L1/a.wav", "L1__a.wav")]
    assert names == ["rec.wav.wdf", "rec.flac.wdf", "L1/a.wav.wdf", "L1__a.wav.wdf"]
    assert module._output_name("two.wav", "2") == "two.wav.ch2.wdf"


def test_the_bundles_wandas_range_is_the_analyzers() -> None:
    import re

    # Python 3.10 has no tomllib; pytest brings tomli there.
    tomllib = importlib.import_module("tomllib" if sys.version_info >= (3, 11) else "tomli")

    spec = importlib.util.spec_from_file_location("run_recipe", REPO / "python-backend" / "batch" / "run_recipe.py")
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    dependencies = tomllib.loads((REPO / "pyproject.toml").read_text(encoding="utf-8"))["project"]["dependencies"]
    wandas = next(item for item in dependencies if item.startswith("wandas"))
    low, high = (tuple(int(part) for part in version.split(".")) for version in re.findall(r"[<>]=?([\d.]+)", wandas))
    assert module.REQUIRES_WANDAS[: len(low)] == low
    assert module.BEFORE_WANDAS[: len(high)] == high


def test_the_bundle_s_script_reads_a_csv_as_the_analyzer_does(tmp_path: Path) -> None:
    backend = REPO / "python-backend"
    for script in (backend / "batch" / "run_recipe.py", backend / "services" / "csv_source.py"):
        shutil.copy(script, tmp_path)
    (tmp_path / "x.csv").write_bytes("logger\n時刻;加速度\nms;V\n0;1\n1;2\n".encode("cp932"))
    read = "from run_recipe import _read, Path; f = _read(Path('x.csv')); print(f.sampling_rate, ascii(f.labels))"
    done = subprocess.run([sys.executable, "-c", read], cwd=tmp_path, capture_output=True, text=True, check=False)
    assert done.stdout.split(maxsplit=1) == ["1000.0", ascii(["加速度 [V]"]) + "\n"], done.stderr
