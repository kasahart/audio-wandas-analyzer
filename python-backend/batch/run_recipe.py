"""Run the bundle's wandas Recipe over every recording in targets.csv, outside the Analyzer.

Written by WaveGaze Audio Analyzer with 「レシピをまとめて書き出す」. Uses only the wandas public API:
``wandas.read`` reads each recording (``wandas.load`` a .wdf one), ``RecipePlan.load`` the Recipe (a channel's
Recipe starts with ``get_channel``), ``RecipePlan.apply`` runs it, and the output Frame is saved with ``save``
(WDF; read it back with ``wandas.load``). One recording that fails does not stop the rest: ``results_index.csv``
says, per recording, whether it ran and why not.

    python run_recipe.py --root /path/to/recordings --out outputs --jobs 4
"""

from __future__ import annotations

import argparse
import csv
import re
import sys
import time
import traceback
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

# The Recipe is written by the Analyzer's wandas: the same range as its own dependency (pyproject.toml).
REQUIRES_WANDAS = (0, 15, 0)
BEFORE_WANDAS = (0, 16, 0)
HERE = Path(__file__).resolve().parent


def _version(text: str) -> tuple[int, ...]:
    return tuple(int(part) for part in re.findall(r"\d+", text)[:3])


def _check_wandas() -> None:
    import wandas

    wanted = ".".join(map(str, REQUIRES_WANDAS))
    before = ".".join(map(str, BEFORE_WANDAS))
    if not REQUIRES_WANDAS <= _version(wandas.__version__) < BEFORE_WANDAS:
        found = wandas.__version__
        sys.exit(
            f"wandas {wanted} or later, before {before}, is needed (found {found}): "
            f'pip install -U "wandas[io]>={wanted},<{before}"'
        )
    # Outputs are saved as WDF, which needs wandas' optional io dependencies.
    try:
        import h5netcdf  # noqa: F401
    except ImportError:
        sys.exit(f'Saving WDF needs wandas[io]: pip install -U "wandas[io]>={wanted},<{before}"')


def _output_name(relative: str, channel: str) -> str:
    # The recording's own path below --out, its extension kept: rec.wav and rec.flac, or L1/a.wav and L1__a.wav,
    # never share an output.
    return f"{relative}{f'.ch{channel}' if channel else ''}.wdf"


def _read(path: Path):  # noqa: ANN202 - a wandas Frame; wandas is imported only where it is used.
    """The recording as the Analyzer reads it: a .wdf is a Frame wandas saved whole (``wandas.read`` refuses it)."""
    import wandas

    return wandas.load(path) if path.suffix.lower() == ".wdf" else wandas.read(path)


def run_one(root: str, out: str, row: dict[str, str]) -> dict[str, str]:
    """Runs the row's Recipe on its recording and saves the output; an error is returned, not raised."""
    from wandas.pipeline import RecipePlan

    started = time.perf_counter()
    relative, channel = row["path"], row.get("channel", "")
    output = Path(out) / _output_name(relative, channel)
    try:
        plan = RecipePlan.load(HERE / row["recipe"])
        frame = _read(Path(root) / relative)
        result = plan.apply({plan.inputs[0].name: frame})
        output.parent.mkdir(parents=True, exist_ok=True)
        result.save(output, overwrite=True)
        status, error = "ok", ""
    except Exception as failure:  # noqa: BLE001 - one recording's failure is written down, the rest go on.
        status, error = "error", f"{type(failure).__name__}: {failure}".splitlines()[0]
        traceback.print_exc(file=sys.stderr)
    return {
        **row,
        "status": status,
        "output": Path(_output_name(relative, channel)).as_posix() if status == "ok" else "",
        "error": error,
        "seconds": f"{time.perf_counter() - started:.2f}",
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Run the bundle's wandas Recipe over the recordings in targets.csv.")
    parser.add_argument("--root", required=True, help="the folder the paths in targets.csv are relative to")
    parser.add_argument("--out", default="outputs", help="where the outputs and results_index.csv go")
    parser.add_argument("--jobs", type=int, default=1, help="recordings run at the same time (processes)")
    parser.add_argument("--targets", default=str(HERE / "targets.csv"), help="the list of recordings")
    args = parser.parse_args(argv)
    _check_wandas()
    with open(args.targets, encoding="utf-8-sig", newline="") as source:
        rows = list(csv.DictReader(source))
    Path(args.out).mkdir(parents=True, exist_ok=True)
    if args.jobs > 1:
        with ProcessPoolExecutor(max_workers=args.jobs) as pool:
            results = list(pool.map(run_one, [args.root] * len(rows), [args.out] * len(rows), rows))
    else:
        results = [run_one(args.root, args.out, row) for row in rows]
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
