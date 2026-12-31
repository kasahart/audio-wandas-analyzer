"""Run the bundle's wandas Recipe over every recording in targets.csv, outside the Analyzer.

Written by WaveGaze Audio Analyzer with 「レシピをまとめて書き出す」. Uses only the wandas public API:
``wandas.read`` reads each recording (``wandas.load`` a .wdf one), ``RecipePlan.load`` the Recipe (a channel's
Recipe starts with ``get_channel``), ``RecipePlan.apply`` runs it, and the output Frame is saved with ``save``
(WDF; read it back with ``wandas.load``). A recording calibrated in the Analyzer has its factor, unit and reference in
targets.csv: they are given to it with ``with_calibration`` before the Recipe runs, as the Analyzer does. One recording
that fails does not stop the rest, not even one whose process the system ends (no memory left for it):
``results_index.csv`` says, per recording, whether it ran and why not.

    python run_recipe.py --root /path/to/recordings --out outputs --jobs 4
"""

from __future__ import annotations

import argparse
import csv
import hashlib
import importlib.util
import json
import re
import sys
import time
import traceback
from collections import deque
from concurrent.futures import FIRST_COMPLETED, Future, ProcessPoolExecutor, wait
from concurrent.futures.process import BrokenProcessPool
from pathlib import Path

# The Recipe is written by the Analyzer's wandas: the same range as its own dependency (pyproject.toml).
REQUIRES_WANDAS = (0, 19, 0)
BEFORE_WANDAS = (0, 20, 0)
# wandas' optional packages some operations need: the extra that installs them, a module of it, and how those
# operations' names start. The README's install line is made from this table too (scriptExtras in batchBundle.ts).
EXTRAS = (
    ("psychoacoustic", "mosqito", "loudness_ roughness_ sharpness_ noct_"),
    ("effects", "librosa", "hpss_"),
)
HERE = Path(__file__).resolve().parent


def _version(text: str) -> tuple[int, ...]:
    return tuple(int(part) for part in re.findall(r"\d+", text)[:3])


def _extras(recipe: Path) -> list[tuple[str, str]]:
    """The extras the Recipe's operations need, each with a module it installs; none for a file that does not read
    (its recordings then fail with the reason, one by one)."""
    try:
        nodes = json.loads(recipe.read_text(encoding="utf-8"))["nodes"]
        names = [str(node["operation"]).rsplit(".", 1)[-1] for node in nodes]
    except (OSError, ValueError, KeyError, TypeError):
        return []
    return [
        (extra, module) for extra, module, starts in EXTRAS if any(n.startswith(tuple(starts.split())) for n in names)
    ]


def _check_wandas(recipes: list[Path]) -> None:
    import wandas

    wanted = ".".join(map(str, REQUIRES_WANDAS))
    before = ".".join(map(str, BEFORE_WANDAS))
    # Outputs are saved as WDF, which needs wandas' optional io dependencies.
    needed = dict([("io", "h5netcdf"), *(pair for recipe in recipes for pair in _extras(recipe))])
    install = f'pip install -U "wandas[{",".join(needed)}]>={wanted},<{before}"'
    if not REQUIRES_WANDAS <= _version(wandas.__version__) < BEFORE_WANDAS:
        found = wandas.__version__
        sys.exit(f"wandas {wanted} or later, before {before}, is needed (found {found}): {install}")
    missing = [extra for extra, module in needed.items() if importlib.util.find_spec(module) is None]
    if missing:
        sys.exit(f"This bundle needs wandas[{','.join(missing)}], which is not installed: {install}")


def _output_name(relative: str, channel: str) -> str:
    # The recording's own path below --out, its extension kept: rec.wav and rec.flac, or L1/a.wav and L1__a.wav,
    # never share an output.
    return f"{relative}{f'.ch{channel}' if channel else ''}.wdf"


def _read(path: Path):  # noqa: ANN202 - a wandas Frame; wandas is imported only where it is used.
    """The recording as the Analyzer reads it: a .wdf is a Frame wandas saved whole (``wandas.read`` refuses it), and
    ``csv_source.py`` beside this script tells how a CSV is laid out."""
    import wandas

    if path.suffix.lower() == ".csv":
        from csv_source import read_csv  # pyright: ignore[reportMissingImports] - beside the script in the bundle

        return read_csv(path)
    return wandas.load(path) if path.suffix.lower() == ".wdf" else wandas.read(path)


def _per_channel(cell: str) -> list[str]:
    """A cell's values, one a channel: joined with ``;``, and quoted as in a CSV where one has a ``;`` in it."""
    return next(csv.reader([cell], delimiter=";"), [""])


def _calibrated(frame, row: dict[str, str], path: Path):  # noqa: ANN001, ANN202 - wandas Frames, as _read's.
    """The recording with the calibration targets.csv gives it: one factor, unit and reference, or one per channel
    joined with ``;`` (a blank one: that channel is as the file gives it). A calibration is of the recording it was
    entered for (``content_id``): a file with other content is refused, as its factor is of another sound.

    A factor is of the values the file gives, so the factor a .wdf already holds for its stored samples is multiplied
    by it, as the Analyzer does (``with_calibration`` replaces the factor).
    """
    if not (row.get("factor") or "").strip(";, "):
        return frame
    import wandas

    cells = [row.get(column) or "" for column in ("factor", "unit", "reference")]
    channel = row.get("channel") or ""
    columns = [[cell] if channel or ";" not in cells[0] else _per_channel(cell) for cell in cells]
    if len({len(column) for column in columns}) != 1:
        raise ValueError(f"targets.csv has another number of factors, units and references: {cells}")
    contents = {row.get("content_id") or ""} if len(columns[0]) == 1 else set(_per_channel(row.get("content_id") or ""))
    if contents - {""}:
        digest = hashlib.sha256()
        with path.open("rb") as source:
            while part := source.read(1 << 20):
                digest.update(part)
        content = f"sha256:{digest.hexdigest()}"
        if contents - {"", content}:
            raise ValueError("The file has changed since it was calibrated: calibrate it again and export again")
    entered = {}
    for index, (factor, unit, reference) in enumerate(zip(*columns, strict=True), start=int(channel or 1) - 1):
        if not factor.strip():
            continue
        if index >= frame.n_channels:
            raise ValueError(f"targets.csv has a factor for channel {index + 1}; the recording has {frame.n_channels}")
        own = float(frame.channels[index].calibration.factor)
        entered[index] = wandas.ChannelCalibration(factor=own * float(factor), unit=unit, ref=float(reference))
    return frame.with_calibration(entered)


def _why(failure: BaseException) -> str:
    """The failure and what caused it on one line: wandas wraps the cause ("Recipe operation failed" from "... needs
    'mosqito'"), and only the cause says what to do."""
    said: list[str] = []
    seen: set[int] = set()
    link: BaseException | None = failure
    while link is not None and id(link) not in seen:
        seen.add(id(link))
        said.append(" ".join(f"{type(link).__name__}: {link}".split()))
        link = link.__cause__ or (None if link.__suppress_context__ else link.__context__)
    return "; caused by ".join(said)


def run_one(root: str, out: str, row: dict[str, str]) -> dict[str, str]:
    """Runs the row's Recipe on its recording and saves the output; an error is returned, not raised."""
    from wandas.pipeline import RecipePlan

    started = time.perf_counter()
    relative, channel = row["path"], row.get("channel", "")
    output = Path(out) / _output_name(relative, channel)
    try:
        plan = RecipePlan.load(HERE / row["recipe"])
        recording = Path(root) / relative
        frame = _calibrated(_read(recording), row, recording)
        result = plan.apply({plan.inputs[0].name: frame})
        output.parent.mkdir(parents=True, exist_ok=True)
        result.save(output, overwrite=True)
        status, error = "ok", ""
    except Exception as failure:  # noqa: BLE001 - one recording's failure is written down, the rest go on.
        status, error = "error", _why(failure)
        traceback.print_exc(file=sys.stderr)
    return {
        **row,
        "status": status,
        "output": Path(_output_name(relative, channel)).as_posix() if status == "ok" else "",
        "error": error,
        "seconds": f"{time.perf_counter() - started:.2f}",
    }


def _lost(row: dict[str, str]) -> dict[str, str]:
    error = "The system ended the process that ran this recording: most often the memory was not enough for it"
    print(f"{row['path']}: {error}", file=sys.stderr)
    return {**row, "status": "error", "output": "", "error": error, "seconds": ""}


def run_all(root: str, out: str, rows: list[dict[str, str]], jobs: int) -> list[dict[str, str]]:
    """``run_one`` of every row, ``jobs`` at a time, each in a process of its own pool (one job too: a recording that
    has its process ended by the system must not end the script).

    A process that ends breaks the whole pool, and nothing tells which of the recordings running then ended it. Those
    are run again one at a time, in a new pool: the one that ends its process alone is the one that failed, and the
    others only shared the memory with it.
    """
    results: dict[int, dict[str, str]] = {}
    waiting, alone = deque(range(len(rows))), deque[int]()
    while waiting or alone:
        queue, width = (alone, 1) if alone else (waiting, max(1, jobs))
        running: dict[Future[dict[str, str]], int] = {}
        with ProcessPoolExecutor(max_workers=width) as pool:
            try:
                while queue or running:
                    while queue and len(running) < width:
                        running[pool.submit(run_one, root, out, rows[queue[0]])] = queue[0]
                        queue.popleft()
                    # Those that came to an end by themselves first: a broken pool's other futures raise.
                    done = sorted(
                        wait(running, return_when=FIRST_COMPLETED).done, key=lambda it: it.exception() is not None
                    )
                    for future in done:
                        results[running[future]] = future.result()
                        del running[future]
            except BrokenProcessPool:
                # (With other processes in the pool, idle ones too, the last recording running did not run alone.)
                if width == 1 and running:
                    index = next(iter(running.values()))
                    results[index] = _lost(rows[index])
                else:
                    alone.extend(sorted(running.values()))
    return [results[index] for index in range(len(rows))]


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run the bundle's wandas Recipe over the recordings in targets.csv.")
    parser.add_argument("--root", required=True, help="the folder the paths in targets.csv are relative to")
    parser.add_argument("--out", default="outputs", help="where the outputs and results_index.csv go")
    parser.add_argument("--jobs", type=int, default=1, help="recordings run at the same time (processes)")
    parser.add_argument("--targets", default=str(HERE / "targets.csv"), help="the list of recordings")
    args = parser.parse_args(argv)
    with open(args.targets, encoding="utf-8-sig", newline="") as source:
        rows = list(csv.DictReader(source))
    _check_wandas([HERE / name for name in dict.fromkeys(row["recipe"] for row in rows)])
    Path(args.out).mkdir(parents=True, exist_ok=True)
    results = run_all(args.root, args.out, rows, args.jobs)
    fields = [*(rows[0].keys() if rows else ["path", "channel", "recipe"]), "status", "output", "error", "seconds"]
    # As every CSV the Analyzer writes (src/shared/utils/csv.ts): UTF-8 with a BOM, CRLF (the csv module's line end).
    with open(Path(args.out) / "results_index.csv", "w", encoding="utf-8-sig", newline="") as index:
        writer = csv.DictWriter(index, fieldnames=fields)
        writer.writeheader()
        writer.writerows(results)
    failed = sum(result["status"] != "ok" for result in results)
    print(f"{len(results) - failed} ok, {failed} failed -> {Path(args.out) / 'results_index.csv'}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
