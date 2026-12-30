"""Builds and runs the notebook of an analysis report, with every number in its text taken from results/*.json.

Copy it beside the analysis and import it from the script that builds the report. The notebook does not need it.
It needs nbconvert and ipykernel in the Python that has wandas.
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import sys
from pathlib import Path
from uuid import uuid4

RESULTS = Path("results")
NOTEBOOK = Path("analysis_report.ipynb")
PLACE = re.compile(r"\{(\w+)\.(\w+)(?::(\d+))?\}")


def fill(text: str) -> str:
    """Puts values into the text: {round_1.lmax_a} is lmax_a of results/round_1.json, {round_1.lmax_a:2} with two
    decimals. A value is a number, or a text put in as it is ("125 Hz"). A name that no file holds stops here with a
    KeyError or FileNotFoundError."""

    def value(match: re.Match[str]) -> str:
        entry = json.loads((RESULTS / f"{match[1]}.json").read_text(encoding="utf-8"))[match[2]]
        number = entry["value"]
        if isinstance(number, str) and match[3] is None:
            shown = number
        elif not isinstance(number, (int, float)):
            raise ValueError(f"{match[0]} cannot be shown as a number: {number!r}")
        elif match[3] is not None:
            shown = f"{number:.{int(match[3])}f}"
        elif isinstance(number, int):
            shown = str(number)
        else:
            # 0.04 stays 0.04, not 0.0
            shown = f"{number:.1f}" if abs(number) >= 1 else f"{number:.3g}"
        return f"{shown} {entry['unit']}".rstrip()

    filled = PLACE.sub(value, text)
    left = re.findall(r"\{\w+\.\w+[^}]*\}", filled)
    if left:
        raise ValueError(f"not a place for a value: {left}")
    return filled


def text(source: str) -> dict:
    return {"cell_type": "markdown", "id": uuid4().hex[:8], "metadata": {}, "source": fill(source)}


def code(source: str) -> dict:
    return {
        "cell_type": "code",
        "id": uuid4().hex[:8],
        "metadata": {},
        "execution_count": None,
        "outputs": [],
        "source": source,
    }


def write(cells: list[dict]) -> None:
    kernel = {"display_name": "Python 3", "language": "python", "name": "python3"}
    notebook = {"nbformat": 4, "nbformat_minor": 5, "metadata": {"kernelspec": kernel}, "cells": cells}
    NOTEBOOK.write_text(json.dumps(notebook, ensure_ascii=False, indent=2), encoding="utf-8")


def run() -> None:
    """Runs the notebook from its first cell without results/, then compares what it wrote with what the text shows.
    When it stops, results/ is as it was before: correct the cells or the text and build again."""
    shown = Path("results_in_text")
    if shown.exists():
        raise FileExistsError(f"{shown} is left from a run that was cut off: check it, then move it back or delete it")
    RESULTS.rename(shown)
    try:
        subprocess.run(
            [sys.executable, "-m", "nbconvert", "--to", "notebook", "--execute", "--inplace", str(NOTEBOOK)],
            check=True,
        )
        for file in sorted(shown.glob("*.json")):
            again = RESULTS / file.name
            if not again.exists():
                raise ValueError(f"no cell of the notebook writes {again}")
            # As text: a nan equals itself there.
            made, was = (json.dumps(json.loads(one.read_text(encoding="utf-8"))) for one in (again, file))
            if made != was:
                raise ValueError(f"the notebook gives other values than the text shows: {again}")
    finally:
        shutil.rmtree(RESULTS, ignore_errors=True)
        shown.rename(RESULTS)
