"""The summary table: one row of level answers per recording and channel, kept between sessions.

The 推移 screen draws many recordings over time from this table, never from the recordings themselves. A row
holds wandas' answers for the whole recording as read, before calibration: the A- and flat-weighted equivalent
levels (``leq``) and the 1/3- and 1/1-octave band levels (``noct_spectrum``). Calibration is a constant factor
per recording and channel, so it is applied to these answers later without reading the sound again.

Nothing here runs by itself: ``plan`` only compares what the folder holds with what the table holds, and
``build`` computes the rows it is handed, one recording per task, writing each row as soon as it is done so a
stopped build keeps them. A recording that cannot be read is a row too (``failed`` with its reason), so it is
not tried again until the file changes.
"""

from __future__ import annotations

import json
import math
import multiprocessing
import sqlite3
import time
from collections.abc import Callable, Iterable, Sequence
from concurrent.futures import FIRST_COMPLETED, Future, ProcessPoolExecutor, wait
from dataclasses import dataclass
from pathlib import Path
from typing import TypedDict

import wandas as wd

from services.analysis_engine import source_dtype
from services.calibration_profile import source_channel_peaks

#: Bump when the table's columns change; a table of another version is not read.
SCHEMA_VERSION = 1
#: ``noct_spectrum`` cannot design a band whose centre is above this share of the Nyquist frequency.
BAND_CENTRE_LIMIT = 0.88


class BandSpec(TypedDict):
    n: int
    fmin: float
    fmax: float


class Definition(TypedDict):
    """What a row is the answer to. Two rows are comparable only under the same definition."""

    levels: list[str]
    bands: list[BandSpec]


DEFAULT_DEFINITION: Definition = {
    "levels": ["A", "Z"],
    "bands": [{"n": 3, "fmin": 25.0, "fmax": 20000.0}, {"n": 1, "fmin": 31.5, "fmax": 16000.0}],
}


class Bands(TypedDict):
    n: int
    #: The bands' centres as wandas gives them [Hz].
    freqs: list[float]
    #: Each band's level [dB re the channel's reference as read].
    db: list[float]


class Summary(TypedDict):
    durationS: float
    fs: int
    unit: str
    #: Every channel's name as wandas reads the file: a calibration profile names them all (``expectedLabel``).
    labels: list[str]
    #: The summarized channel's largest absolute sample as read: what a calibration factor is checked against.
    peak: float
    #: Equivalent level per weighting in ``Definition.levels`` [dB re the channel's reference as read].
    leq: dict[str, float]
    bands: list[Bands]


@dataclass(frozen=True)
class Target:
    """One recording's channel as the folder holds it now: its path below the root and its file version."""

    path: str
    channel: int
    size: int
    mtime_ns: int


@dataclass(frozen=True)
class Plan:
    new: list[Target]
    changed: list[Target]
    unchanged: int
    #: Rows whose recording is no longer in the folder; kept, never deleted by a build.
    missing: int
    #: Failed before and unchanged since: not tried again.
    failed: int

    @property
    def todo(self) -> list[Target]:
        return [*self.new, *self.changed]


def definition_key(definition: Definition) -> str:
    return json.dumps(definition, sort_keys=True, separators=(",", ":"))


def exact_centre(nominal: float, n: int) -> float:
    """The base-10 exact centre (re 1 kHz, wandas' default ``G=10``) of the 1/n-octave band named ``nominal``."""
    step = round(n * math.log10(nominal / 1000.0) / 0.3)
    return 1000.0 * 10 ** (0.3 * step / n)


def band_fmax(frame: wd.ChannelFrame, spec: BandSpec) -> float | None:
    """The highest nominal centre to ask ``noct_spectrum`` for at the frame's rate, or None when no band fits.

    wandas cannot design a band whose exact centre is above ``BAND_CENTRE_LIMIT`` of the Nyquist frequency or whose
    upper edge reaches it (the same two limits as ``analysis_service.octave_bands``), and it rounds ``fmax`` to the
    nearest band, so the limits are applied to the exact centres of the bands it names.
    """
    nyquist = frame.sampling_rate / 2
    half_band = 10 ** (0.15 / spec["n"])

    def fits(nominal: float) -> bool:
        centre = exact_centre(nominal, spec["n"])
        return centre <= BAND_CENTRE_LIMIT * nyquist and centre * half_band < nyquist

    named = frame.noct_spectrum(fmin=spec["fmin"], fmax=spec["fmax"], n=spec["n"]).freqs
    fitting = [float(f) for f in named if fits(float(f))]
    return fitting[-1] if fitting else None


def summarize(file: str | Path, channel: int, definition: Definition) -> Summary:
    """wandas' answers for one channel of one recording, as read (before calibration)."""
    source = wd.read(file, dtype=source_dtype(file))
    labels = [str(label) for label in source.labels]
    frame = source.get_channel(channel)
    fs = int(frame.sampling_rate)
    bands: list[Bands] = []
    for spec in definition["bands"]:
        fmax = band_fmax(frame, spec)
        if fmax is None:
            bands.append({"n": spec["n"], "freqs": [], "db": []})
            continue
        octave = frame.noct_spectrum(fmin=spec["fmin"], fmax=fmax, n=spec["n"])
        bands.append(
            {"n": spec["n"], "freqs": [float(f) for f in octave.freqs], "db": [float(v) for v in octave.dB[0]]}
        )
    leq = {weighting: float(frame.leq(weighting)[0]) for weighting in definition["levels"]}  # pyright: ignore[reportArgumentType]
    values = [*leq.values(), *(value for band in bands for value in band["db"])]
    if not all(math.isfinite(value) for value in values):
        # A NaN or inf sample makes every answer NaN; such a row could not be stored or sent as JSON.
        raise ValueError("the answers are not finite numbers (the recording holds NaN or inf samples)")
    return {
        "durationS": float(frame.duration),
        "fs": fs,
        "unit": frame.channels[0].unit,
        "labels": labels,
        "peak": source_channel_peaks(frame)[0],
        "leq": leq,
        "bands": bands,
    }


def _summarize_task(root: str, target: Target, definition: Definition) -> tuple[Target, Summary | None, str]:
    file = Path(root) / target.path
    try:
        summary = summarize(file, target.channel, definition)
        # Read again after the answers: a file moved or deleted meanwhile is this row's failure, not the build's.
        stat = file.stat()
    except Exception as error:  # noqa: BLE001 - a recording that cannot be summarised is a row, not a failed build
        return target, None, f"{type(error).__name__}: {error}".splitlines()[0]
    if (stat.st_size, stat.st_mtime_ns) != (target.size, target.mtime_ns):
        # Answers of a file that is not the version planned: the next plan sees it as changed and asks again.
        return target, None, "the file changed while it was read"
    return target, summary, ""


class Row(TypedDict):
    path: str
    channel: int
    status: str
    reason: str
    summary: Summary | None
    computedAt: float
    wandas: str


class SummaryIndex:
    """The table in one SQLite file. One writer at a time: the backend that builds it."""

    def __init__(self, file: str | Path, definition: Definition = DEFAULT_DEFINITION) -> None:
        self._db = sqlite3.connect(str(file))
        self._definition = definition
        self._key = definition_key(definition)
        self._db.executescript(
            """
            CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS rows (
                path TEXT NOT NULL, channel INTEGER NOT NULL, definition TEXT NOT NULL,
                size INTEGER NOT NULL, mtime_ns INTEGER NOT NULL,
                status TEXT NOT NULL, reason TEXT NOT NULL, summary TEXT,
                computed_at REAL NOT NULL, wandas TEXT NOT NULL,
                PRIMARY KEY (path, channel, definition)
            );
            """
        )
        found = self._db.execute("SELECT value FROM meta WHERE key = 'schema'").fetchone()
        if found is None:
            self._db.execute("INSERT INTO meta VALUES ('schema', ?)", (str(SCHEMA_VERSION),))
            self._db.commit()
        elif found[0] != str(SCHEMA_VERSION):
            raise ValueError(
                f"summary table schema {found[0]} is not {SCHEMA_VERSION}; it was written by another version"
            )

    def close(self) -> None:
        self._db.close()

    def plan(self, targets: Iterable[Target]) -> Plan:
        held = {
            (path, channel): (size, mtime_ns, status)
            for path, channel, size, mtime_ns, status in self._db.execute(
                "SELECT path, channel, size, mtime_ns, status FROM rows WHERE definition = ?", (self._key,)
            )
        }
        new: list[Target] = []
        changed: list[Target] = []
        unchanged = failed = 0
        seen: set[tuple[str, int]] = set()
        for target in targets:
            seen.add((target.path, target.channel))
            row = held.get((target.path, target.channel))
            if row is None:
                new.append(target)
            elif row[:2] != (target.size, target.mtime_ns):
                changed.append(target)
            elif row[2] == "failed":
                failed += 1
            else:
                unchanged += 1
        return Plan(new, changed, unchanged, sum(1 for key in held if key not in seen), failed)

    def build(
        self,
        root: str | Path,
        targets: Sequence[Target],
        jobs: int = 1,
        should_stop: Callable[[], bool] = lambda: False,
        on_row: Callable[[int, int], None] = lambda done, total: None,
    ) -> int:
        """Computes ``targets`` (``jobs`` processes at a time) and writes each row when it is done.

        Returns how many rows were written. ``should_stop`` is asked between rows: the rows written stay.
        """
        written = 0
        root_text = str(root)
        if jobs <= 1:
            for target in targets:
                if should_stop():
                    break
                self._write(*_summarize_task(root_text, target, self._definition))
                written += 1
                on_row(written, len(targets))
            return written
        # spawn, not fork: a forked child of a process running dask's threads can wait forever on a lock.
        with ProcessPoolExecutor(max_workers=jobs, mp_context=multiprocessing.get_context("spawn")) as pool:
            pending: set[Future[tuple[Target, Summary | None, str]]] = set()
            queue = list(targets)
            while queue or pending:
                while queue and len(pending) < jobs * 2 and not should_stop():
                    pending.add(pool.submit(_summarize_task, root_text, queue.pop(0), self._definition))
                if not pending:
                    break
                done, pending = wait(pending, return_when=FIRST_COMPLETED)
                for future in done:
                    self._write(*future.result())
                    written += 1
                    on_row(written, len(targets))
                if should_stop():
                    queue.clear()
        return written

    def _write(self, target: Target, summary: Summary | None, reason: str) -> None:
        self._db.execute(
            "INSERT OR REPLACE INTO rows VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
            (
                target.path,
                target.channel,
                self._key,
                target.size,
                target.mtime_ns,
                "ok" if summary is not None else "failed",
                reason,
                json.dumps(summary, allow_nan=False) if summary is not None else None,
                time.time(),
                wd.__version__,
            ),
        )
        self._db.commit()

    def rows(self) -> list[Row]:
        return [
            {
                "path": path,
                "channel": channel,
                "status": status,
                "reason": reason,
                "summary": json.loads(summary) if summary is not None else None,
                "computedAt": computed_at,
                "wandas": version,
            }
            for path, channel, status, reason, summary, computed_at, version in self._db.execute(
                "SELECT path, channel, status, reason, summary, computed_at, wandas FROM rows"
                " WHERE definition = ? ORDER BY path, channel",
                (self._key,),
            )
        ]
