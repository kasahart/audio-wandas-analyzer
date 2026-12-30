"""The wandas skills (.agents/skills/wandas-*) teach calls that wandas has: their examples run, and the signatures
they list name parameters the real functions take. Not caught: a wrong value in an example's comment, and a misspelt
keyword of a method that takes any (`plot`, `describe`)."""

from __future__ import annotations

import ast
import inspect
import json
import re
import runpy
import textwrap
from pathlib import Path

import matplotlib
import matplotlib.pyplot as plt
import numpy as np
import pytest
import soundfile as sf
import wandas as wd
from wandas.frames.roughness import RoughnessFrame

SKILLS = Path(__file__).resolve().parent.parent / ".agents" / "skills"
DOCUMENTS = sorted(SKILLS.glob("wandas-*/**/*.md"))
RULE = (
    "Rule: a skill teaches only what the pinned wandas does. "
    "Fix: correct it in .agents/skills, then run node scripts/sync-skills.mjs"
)
RATE = 48000
FRAMES = (wd.ChannelFrame, wd.SpectralFrame, wd.SpectrogramFrame, wd.NOctFrame, RoughnessFrame)

#: A listed signature: `.method(...)`, `wd.function(...)` or `ChannelFrame.method(...)`, a type after each name or none.
SIGNATURE = re.compile(r"^(?:(wd|ChannelFrame|frame))?\.(\w+)(\(.*\)) *(?:-> *[^\n]+)?$", re.S)
#: The same in a table: | `.method` | `(...)` |
TABLE_SIGNATURE = re.compile(r"^\| *`(wd)?\.(\w+)` *\| *`(\(.*?\))` *\|", re.M)


def _name(document: Path) -> str:
    return document.relative_to(SKILLS).as_posix()


def _python_blocks(document: Path) -> list[str]:
    text = document.read_text(encoding="utf-8")
    blocks = [textwrap.dedent(code) for code in re.findall(r"^ *```python\n(.*?)^ *```", text, re.M | re.S)]
    # (`{...}` alone is a place in a prompt's template to write code into.)
    return [block for block in blocks if not re.fullmatch(r"\{[^{}]*\}\s*", block)]


def _is_signature(block: str) -> bool:
    return "import " not in block and re.search(r"\) *-> *\w|^\.\w+\($", block, re.M) is not None


def _parameters(listed: str) -> list[str] | None:
    """The names in a listed parameter list; None: it is no parameter list (`(...)`, an example's values)."""
    try:
        arguments = ast.parse(f"def listed{listed}: ...").body[0].args  # type: ignore[attr-defined]
    except SyntaxError:
        return None
    return [argument.arg for argument in (*arguments.posonlyargs, *arguments.args, *arguments.kwonlyargs)]


def _accepts(owner: str | None, method: str, names: list[str]) -> bool:
    owners = (wd,) if owner == "wd" else FRAMES
    for found in (getattr(one, method, None) for one in owners):
        if found is not None and set(names) <= set(inspect.signature(found).parameters):
            return True
    return False


def _recordings(folder: Path, blocks: list[str]) -> None:
    """The files the examples name: half a second of a tone in noise (12 s of it in a CSV), with its time."""
    random = np.random.default_rng(0)
    time = np.arange(12 * RATE) / RATE
    samples = 0.25 * np.sin(2 * np.pi * 1000 * time) + 0.01 * random.standard_normal(time.size)
    for name in set(re.findall(r"""["']([\w./-]+\.(?:wav|csv))["']""", "\n".join(blocks))):
        path = folder / name
        path.parent.mkdir(parents=True, exist_ok=True)
        if path.suffix == ".wav":
            sf.write(path, samples[: RATE // 2], RATE, subtype="PCM_16")
        else:
            rows = np.column_stack([time, samples])[::6]
            np.savetxt(path, rows, delimiter=",", header="Time,Accel", comments="", fmt="%.9f")


@pytest.mark.parametrize("document", DOCUMENTS, ids=_name)
def test_the_examples_run(document: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    blocks = [block for block in _python_blocks(document) if not _is_signature(block)]
    _recordings(tmp_path, blocks)
    (tmp_path / "measurements").mkdir()
    sf.write(tmp_path / "measurements" / "a.wav", np.zeros(RATE), RATE)
    monkeypatch.chdir(tmp_path)
    matplotlib.use("Agg")
    tone = np.sin(2 * np.pi * 1000 * np.arange(RATE // 2) / RATE)
    frame = wd.from_numpy(tone, sampling_rate=RATE, ch_labels=["a"])
    other = wd.from_numpy(0.5 * tone, sampling_rate=RATE, ch_labels=["b"])
    # What an example without its own import goes on from, with what the examples before it in the document made.
    given = {"wd": wd, "np": np, "plt": plt, "signal": frame, "frame": frame, "frame_a": frame, "frame_b": other}
    given |= {
        "ref": frame,
        "meas": other,
        "input_sig": frame,
        "output_sig": other,
        "signal_pa": tone,
        "sr": RATE,
        "path": "out.wav",
    }
    try:
        for block in blocks:
            try:
                exec(compile(block, _name(document), "exec"), given)
            except Exception as error:
                pytest.fail(f"{_name(document)}: {type(error).__name__}: {error}\n{RULE}\n\n{block}")
            plt.close("all")
    finally:
        plt.close("all")


@pytest.mark.parametrize("document", DOCUMENTS, ids=_name)
def test_the_listed_signatures_name_real_parameters(document: Path) -> None:
    listed = [match.groups() for match in TABLE_SIGNATURE.finditer(document.read_text(encoding="utf-8"))]
    for block in filter(_is_signature, _python_blocks(document)):
        for part in re.split(r"\n\s*\n", re.sub(r" *#.*", "", block)):
            match = SIGNATURE.match(part.strip())
            if match:
                listed.append(match.groups())
    for owner, method, parameters in listed:
        names = _parameters(parameters)
        if names is not None:
            assert _accepts(owner, method, names), f"{_name(document)}: {method}{parameters}\n{RULE}"


def test_what_the_skills_say_of_scale_and_references(tmp_path: Path) -> None:
    sf.write(tmp_path / "half.wav", np.array([0.0, 0.5, -0.5]), 8000, subtype="PCM_16")
    read = wd.read_wav(str(tmp_path / "half.wav"))
    assert np.abs(read.data).max() == pytest.approx(0.5, abs=1e-4), f"read_wav gives full scale as 1.\n{RULE}"
    sf.write(tmp_path / "float.wav", np.array([0.0, 2.0, -2.0]), 8000, subtype="FLOAT")
    assert np.abs(wd.read_wav(str(tmp_path / "float.wav")).data).max() == 2.0, f"A float WAV keeps its values.\n{RULE}"
    references = [wd.from_numpy(np.ones(8), 8000, ch_units=[unit]).channels[0].ref for unit in ("Pa", "m/s²", "V")]
    assert references == [2e-5, 1.0, 1.0], f"Only Pa has a reference of its own.\n{RULE}"


def test_the_report_kit_fills_values_from_the_files(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    kit = runpy.run_path(str(SKILLS / "wandas-analyst" / "scripts" / "report_kit.py"))
    monkeypatch.chdir(tmp_path)
    Path("results").mkdir()
    values = {"level": {"value": 69.55, "unit": "dB"}, "small": {"value": 0.041, "unit": ""}}
    values |= {"count": {"value": 71, "unit": "回"}, "band": {"value": "125 Hz", "unit": ""}}
    Path("results/round_1.json").write_text(json.dumps(values), encoding="utf-8")
    fill = kit["fill"]
    assert fill("{round_1.level:0} {round_1.level:2} {round_1.small} {round_1.count}") == "70 dB 69.55 dB 0.041 71 回"
    assert fill("{round_1.band}") == "125 Hz"
    for wrong in ("{round_1.levle}", "{round_1.band:1}", "{round_2.level}", "{round_1.level:.1f}"):
        with pytest.raises((KeyError, FileNotFoundError, ValueError)):
            fill(wrong)
    kit["write"]([kit["text"]("# {round_1.count}"), kit["code"]("1 + 1")])
    cells = json.loads(Path("analysis_report.ipynb").read_text(encoding="utf-8"))["cells"]
    assert [cell["source"] for cell in cells] == ["# 71 回", "1 + 1"]
