"""The summary table: one row of level answers per recording and channel, kept between sessions.

The 推移 screen draws many recordings over time from this table, never from the recordings themselves. A row
holds wandas' answers for the whole recording as read, before calibration, as linear values in the unit the file
is read in: the A- and flat-weighted RMS (``rms``) and the RMS of each 1/3- and 1/1-octave band
(``noct_spectrum``). They are not levels: a calibration is a constant factor per recording and channel, so the
calibrated value is ``factor x value`` and wandas turns it into a level (``level_reference.to_level``) without
the sound being read again. A silent recording is ``0.0`` here, not a floor level a factor could be added to.

Nothing here runs by itself: ``plan`` only compares what the folder holds with what the table holds, and
``build`` computes the rows it is handed, one recording per task, writing each row as soon as it is done so a
stopped build keeps them. A recording that cannot be read is a row too (``failed`` with its reason), so it is
not tried again until the file changes.
"""

from __future__ import annotations

import json
import logging
import math
import multiprocessing
import sqlite3
import time
from collections.abc import Callable, Iterable, Sequence
from concurrent.futures import FIRST_COMPLETED, Future, ProcessPoolExecutor, wait
from dataclasses import dataclass
from pathlib import Path
from typing import TypedDict, TypeVar

import numpy as np
import wandas as wd

from services.analysis_engine import file_content_id, file_version, read_source
from services.calibration_profile import ResolvedChannelCalibration, finite_source_channel_peaks

LOG = logging.getLogger(__name__)
Answer = TypeVar("Answer")

#: Bump when the table's columns or the shape of a row's JSON (``Summary``) change; a table of another version is
#: not read, so no row of an older shape is taken for an answer. 2: linear values, file version, ``contentId``.
SCHEMA_VERSION = 4
#: How far a level made from a stored row may be from the level wandas computes from the calibrated recording [dB]:
#: the overall levels, measured at most 1.05e-6 off, and the bands, at most 1.1e-4 off (``noct_spectrum``
#: accumulates in float32). Each leaves about ten times that.
LEVEL_TOLERANCE_DB = 1e-5
BAND_LEVEL_TOLERANCE_DB = 1e-3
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
    #: Each band's RMS, linear, in ``Summary.unit``.
    rms: list[float]


class Summary(TypedDict):
    #: What the file holds (``analysis_engine.file_content_id``): the content a stored calibration is entered for.
    contentId: str
    durationS: float
    fs: int
    #: The unit, the level reference value and its label (``level_reference``) of the channel as read.
    unit: str
    ref: float
    levelLabel: str
    #: Every channel's name as wandas reads the file: a calibration profile names them all (``expectedLabel``).
    labels: list[str]
    #: Every channel's largest absolute sample as read: what a calibration profile's factors are checked against.
    peaks: list[float]
    #: RMS of the whole recording per weighting in ``Definition.levels``, linear, in ``unit``.
    rms: dict[str, float]
    bands: list[Bands]


@dataclass(frozen=True)
class Target:
    """One recording as the folder holds it now: its path below the root and its file version.

    A recording is read once and every channel of it becomes a row: how many it has is known only once it is read.
    """

    path: str
    #: ``analysis_engine.file_version``: the same version a calibration of the file is confirmed against.
    version: tuple[int, int, int, int]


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


def _weighted_rms(frame: wd.ChannelFrame, weighting: str) -> float:
    if weighting == "Z":
        return float(np.asarray(frame.rms).ravel()[0])
    if weighting == "A":
        return float(np.asarray(frame.a_weighting().rms).ravel()[0])
    raise ValueError(f"unknown level weighting {weighting!r}")


def summarize(file: str | Path, channel: int, definition: Definition) -> Summary:
    """wandas' answers for one channel of one recording, as read (before calibration)."""
    source = read_source(Path(file))
    return _channel_summary(source, channel, definition, _recording_facts(source, file))


def summarize_recording(file: str | Path, definition: Definition) -> list[tuple[Summary | None, str]]:
    """Every channel of one recording, read once: its answers, or why that channel has none.

    Raises when the recording itself cannot be read (or holds a sample that is not a number: its peaks are every
    row's): the recording is then one failed row.
    """
    source = read_source(Path(file))
    facts = _recording_facts(source, file)
    made: list[tuple[Summary | None, str]] = []
    for channel in range(len(facts["labels"])):
        try:
            made.append((_channel_summary(source, channel, definition, facts), ""))
        except Exception as error:  # noqa: BLE001 - a channel that cannot be summarised is a row, not a failed build
            made.append((None, _reason(error)))
    return made


def _reason(error: Exception) -> str:
    return f"{type(error).__name__}: {error}".splitlines()[0]


class _RecordingFacts(TypedDict):
    contentId: str
    labels: list[str]
    peaks: list[float]


def _recording_facts(source: wd.ChannelFrame, file: str | Path) -> _RecordingFacts:
    """What every row of a recording holds alike: its content, its channels' names and their peaks."""
    return {
        "contentId": file_content_id(Path(file)),
        "labels": [str(label) for label in source.labels],
        "peaks": list(finite_source_channel_peaks(source)),
    }


def _channel_summary(source: wd.ChannelFrame, channel: int, definition: Definition, facts: _RecordingFacts) -> Summary:
    frame = source.get_channel(channel)
    fs = int(frame.sampling_rate)
    bands: list[Bands] = []
    for spec in definition["bands"]:
        fmax = band_fmax(frame, spec)
        if fmax is None:
            bands.append({"n": spec["n"], "freqs": [], "rms": []})
            continue
        octave = frame.noct_spectrum(fmin=spec["fmin"], fmax=fmax, n=spec["n"])
        band_rms = np.asarray(octave.data, dtype=float).ravel()
        bands.append({"n": spec["n"], "freqs": [float(f) for f in octave.freqs], "rms": [float(v) for v in band_rms]})
    rms = {weighting: _weighted_rms(frame, weighting) for weighting in definition["levels"]}
    values = [*rms.values(), *(value for band in bands for value in band["rms"])]
    if not all(math.isfinite(value) for value in values):
        # A NaN or inf sample makes every answer NaN; such a row could not be stored or sent as JSON.
        raise ValueError("the answers are not finite numbers (the recording holds NaN or inf samples)")
    return {
        "contentId": facts["contentId"],
        "durationS": float(frame.duration),
        "fs": fs,
        "unit": frame.channels[0].unit,
        "ref": float(frame.channels[0].ref),
        "levelLabel": frame.channels[0].level_reference.label,
        "labels": facts["labels"],
        "peaks": facts["peaks"],
        "rms": rms,
        "bands": bands,
    }


class BandLevels(TypedDict):
    n: int
    freqs: list[float]
    #: Each band's equivalent level [dB re ``Levels.levelLabel``].
    db: list[float]


class Levels(TypedDict):
    """A row's answers as levels, in the channel's calibration when one applies."""

    calibrated: bool
    #: The linear unit the levels are of, and wandas' label of their reference ("dBFS", "dB SPL re 20 µPa").
    unit: str
    levelLabel: str
    #: Equivalent level of the whole recording per weighting [dB].
    leq: dict[str, float]
    bands: list[BandLevels]


def levels(summary: Summary, calibration: ResolvedChannelCalibration | None = None) -> Levels:
    """The row's levels, without reading the sound again.

    A calibration is a constant factor, so the calibrated RMS is ``factor x`` the stored one, and wandas' own
    ``LevelReference.to_level`` turns it into a level (its floor for silence included). The result equals the levels
    wandas computes from the recording calibrated with ``with_calibration`` to within ``LEVEL_TOLERANCE_DB``, the
    bands to within ``BAND_LEVEL_TOLERANCE_DB`` (test_summary_index.py). ``calibration`` is the channel as
    ``resolve_calibration_profile`` resolved it for the file of this row's ``contentId``; None or an uncalibrated
    one gives the levels of the file as read. A file's own calibration (``embedded``, a .wdf) is in the stored
    values already: its factor is not applied again.
    """
    applied = calibration is not None and calibration.status == "calibrated"
    entered = calibration is not None and applied and calibration.source != "embedded"
    factor = calibration.factor if calibration is not None and entered else 1.0
    reference = (
        wd.LevelReference(calibration.reference_value, calibration.unit)
        if calibration is not None and applied
        else wd.LevelReference(summary["ref"], summary["unit"])
    )

    def level(rms: float) -> float:
        return float(reference.to_level(factor * rms))

    return {
        "calibrated": applied,
        "unit": reference.reference_unit,
        "levelLabel": reference.label,
        "leq": {weighting: level(rms) for weighting, rms in summary["rms"].items()},
        "bands": [
            {"n": band["n"], "freqs": band["freqs"], "db": [level(rms) for rms in band["rms"]]}
            for band in summary["bands"]
        ],
    }


#: A recording's rows as a build made them: a channel's answers, or why it has none. A recording that could not be
#: read at all is one such row, of channel 0.
Made = list[tuple[Summary | None, str]]


def _summarize_task(root: str, target: Target, definition: Definition) -> tuple[Target, Made]:
    file = Path(root) / target.path
    try:
        made = summarize_recording(file, definition)
        # Read again after the answers: a file moved or deleted meanwhile is this row's failure, not the build's.
        stat = file.stat()
    except Exception as error:  # noqa: BLE001 - a recording that cannot be summarised is a row, not a failed build
        return target, [(None, _reason(error))]
    if file_version(stat) != target.version:
        # Answers of a file that is not the version planned: the next plan sees it as changed and asks again.
        return target, [(None, "the file changed while it was read")]
    return target, made


class Row(TypedDict):
    path: str
    channel: int
    status: str
    reason: str
    summary: Summary | None
    computedAt: float
    wandas: str


def _damaged(error: sqlite3.DatabaseError) -> bool:
    """Whether the file itself is at fault: not a database, or cut short or overwritten in places."""
    # The extended code holds the kind of error in its lowest byte. A locked file, or one not writable, is no damage.
    return (getattr(error, "sqlite_errorcode", 0) & 0xFF) in (sqlite3.SQLITE_CORRUPT, sqlite3.SQLITE_NOTADB)


class SummaryIndex:
    """The table in one SQLite file. One writer at a time: the backend that builds it.

    Every row can be computed again, so a damaged file holds nothing worth keeping: the step that meets the damage
    (opening it, or a part that is only read later) removes the file and goes on with an empty table, and the next
    ``plan`` asks for every recording.
    """

    def __init__(self, file: str | Path, definition: Definition = DEFAULT_DEFINITION) -> None:
        self._file = str(file)
        self._definition = definition
        self._key = definition_key(definition)
        self._db = sqlite3.connect(self._file)
        try:
            self._prepare()
        except sqlite3.DatabaseError as error:
            self._start_afresh(error)

    def _start_afresh(self, error: sqlite3.DatabaseError) -> None:
        if not _damaged(error):
            raise error
        self._db.close()
        try:
            for name in (self._file, f"{self._file}-journal", f"{self._file}-wal", f"{self._file}-shm"):
                Path(name).unlink(missing_ok=True)
        except OSError as removing:
            raise error from removing
        LOG.warning("a damaged summary table is made afresh (%s): %s", self._file, error)
        self._db = sqlite3.connect(self._file)
        self._prepare()

    def _with_table(self, step: Callable[[sqlite3.Connection], Answer]) -> Answer:
        try:
            return step(self._db)
        except sqlite3.DatabaseError as error:
            if getattr(error, "sqlite_errorcode", 0) == sqlite3.SQLITE_READONLY_DBMOVED:
                # Another connection made the file afresh meanwhile (a screen read the table during an update): on
                # with the new file.
                self._db.close()
                self._db = sqlite3.connect(self._file)
                self._prepare()
            else:
                self._start_afresh(error)
            return step(self._db)

    def _prepare(self) -> None:
        self._db.executescript(
            """
            CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS rows (
                path TEXT NOT NULL, channel INTEGER NOT NULL, definition TEXT NOT NULL,
                size INTEGER NOT NULL, mtime_ns INTEGER NOT NULL, ctime_ns INTEGER NOT NULL, inode INTEGER NOT NULL,
                status TEXT NOT NULL, reason TEXT NOT NULL, summary TEXT,
                computed_at REAL NOT NULL, wandas TEXT NOT NULL,
                PRIMARY KEY (path, channel, definition)
            );
            """
        )
        found = self._db.execute("SELECT value FROM meta WHERE key = 'schema'").fetchone()
        if found is None:
            # (Two connections may prepare the same new file at once: the first one's row stands.)
            self._db.execute("INSERT OR IGNORE INTO meta VALUES ('schema', ?)", (str(SCHEMA_VERSION),))
            self._db.commit()
        elif found[0] == "3":
            # Schema 3 held one channel of each recording. The table only keeps what the recordings answer: its rows
            # are dropped and the next update reads every channel.
            self._db.execute("DELETE FROM rows")
            # Timed when a row was one channel: a recording of several channels takes about that many times longer.
            self._db.execute("DELETE FROM meta WHERE key = 'seconds_per_row'")
            self._db.execute("UPDATE meta SET value = ? WHERE key = 'schema'", (str(SCHEMA_VERSION),))
            self._db.commit()
        elif found[0] != str(SCHEMA_VERSION):
            raise ValueError(
                f"summary table schema {found[0]} is not {SCHEMA_VERSION}; it was written by another version"
            )

    def close(self) -> None:
        self._db.close()

    def plan(self, targets: Iterable[Target]) -> Plan:
        # Per recording: the version its rows were read at (one build writes them all), and whether any has answers.
        held: dict[str, tuple[tuple[int, int, int, int], bool]] = {}
        rows = self._with_table(
            lambda db: db.execute(
                "SELECT path, size, mtime_ns, ctime_ns, inode, status FROM rows WHERE definition = ?", (self._key,)
            ).fetchall()
        )
        for path, size, mtime_ns, ctime_ns, inode, status in rows:
            answered = status != "failed" or held.get(path, ((0, 0, 0, 0), False))[1]
            held[path] = ((size, mtime_ns, ctime_ns, inode), answered)
        new: list[Target] = []
        changed: list[Target] = []
        unchanged = failed = 0
        seen: set[str] = set()
        for target in targets:
            seen.add(target.path)
            row = held.get(target.path)
            if row is None:
                new.append(target)
            elif row[0] != target.version:
                changed.append(target)
            elif not row[1]:
                failed += 1
            else:
                unchanged += 1
        return Plan(new, changed, unchanged, sum(1 for path in held if path not in seen), failed)

    def build(
        self,
        root: str | Path,
        targets: Sequence[Target],
        jobs: int = 1,
        should_stop: Callable[[], bool] = lambda: False,
        on_row: Callable[[int, int], None] = lambda done, total: None,
        on_result: Callable[[Target, bool], None] = lambda target, ok: None,
    ) -> int:
        """Computes ``targets`` (``jobs`` processes at a time) and writes each recording's rows when it is done.

        Returns how many recordings were written. ``should_stop`` is asked between rows: the rows written stay.
        """
        written = 0
        root_text = str(root)
        if jobs <= 1:
            for target in targets:
                if should_stop():
                    break
                done_target, made = _summarize_task(root_text, target, self._definition)
                self._write(done_target, made)
                written += 1
                on_result(done_target, any(summary is not None for summary, _reason_why in made))
                on_row(written, len(targets))
            return written
        # spawn, not fork: a forked child of a process running dask's threads can wait forever on a lock.
        with ProcessPoolExecutor(max_workers=jobs, mp_context=multiprocessing.get_context("spawn")) as pool:
            pending: set[Future[tuple[Target, Made]]] = set()
            queue = list(targets)
            while queue or pending:
                while queue and len(pending) < jobs * 2 and not should_stop():
                    pending.add(pool.submit(_summarize_task, root_text, queue.pop(0), self._definition))
                if not pending:
                    break
                done, pending = wait(pending, return_when=FIRST_COMPLETED)
                for future in done:
                    done_target, made = future.result()
                    self._write(done_target, made)
                    written += 1
                    on_result(done_target, any(summary is not None for summary, _reason_why in made))
                    on_row(written, len(targets))
                if should_stop():
                    queue.clear()
        return written

    def _write(self, target: Target, made: Made) -> None:
        now = time.time()
        rows = [
            (
                target.path,
                channel,
                self._key,
                *target.version,
                "ok" if summary is not None else "failed",
                reason,
                json.dumps(summary, allow_nan=False) if summary is not None else None,
                now,
                wd.__version__,
            )
            for channel, (summary, reason) in enumerate(made)
        ]

        def replace(db: sqlite3.Connection) -> None:
            # The recording's rows are replaced together: a channel it no longer has leaves no row behind.
            db.execute("DELETE FROM rows WHERE path = ? AND definition = ?", (target.path, self._key))
            db.executemany("INSERT INTO rows VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)", rows)
            db.commit()

        self._with_table(replace)

    def seconds_per_row(self) -> float | None:
        """Seconds of one process one recording (all its channels) took in the last update; None before one."""
        found = self._with_table(
            lambda db: db.execute("SELECT value FROM meta WHERE key = 'seconds_per_row'").fetchone()
        )
        return float(found[0]) if found is not None else None

    def keep_seconds_per_row(self, seconds: float) -> None:
        def keep(db: sqlite3.Connection) -> None:
            db.execute("INSERT OR REPLACE INTO meta VALUES ('seconds_per_row', ?)", (repr(float(seconds)),))
            db.commit()

        self._with_table(keep)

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
            for path, channel, status, reason, summary, computed_at, version in self._with_table(
                lambda db: db.execute(
                    "SELECT path, channel, status, reason, summary, computed_at, wandas FROM rows"
                    " WHERE definition = ? ORDER BY path, channel",
                    (self._key,),
                ).fetchall()
            )
        ]
