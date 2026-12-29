"""The summary table read as levels: every row's answers in its recording's calibration, without reading a sound.

Behind the ``summary-rows`` command. The table keeps linear RMS values of the files as read
(``summary_index.Summary``); the host hands the calibration profile it stores per recording, and each row's levels are
``summary_index.levels`` of the channel as ``calibration_profile.resolve_channel_from_summary`` resolves it: the same
rules as an analysis of the file (the content the calibration was confirmed for, the channel names, the safe range of
the factor), from what the row kept of the file. A profile that cannot be applied to its row is said on the row
(``calibration`` "invalid" with the reason) and the row answers as read: one bad profile does not hide a year.
"""

from __future__ import annotations

from collections.abc import Collection, Mapping
from pathlib import Path
from typing import TYPE_CHECKING, Literal, TypedDict

from services.backend_errors import InputError
from services.calibration_profile import ResolvedChannelCalibration, resolve_channel_from_summary
from services.summary_index import DEFAULT_DEFINITION, Row, Summary, SummaryIndex, levels

if TYPE_CHECKING:
    from typing_extensions import NotRequired

#: calibrated: the levels are in the profile's unit. uncalibrated: as read. sourceChanged: the profile's calibration
#: was confirmed for other content, so the levels are as read. invalid: the profile cannot be applied (``reason``).
CalibrationState = Literal["calibrated", "uncalibrated", "sourceChanged", "invalid"]


class BandAxis(TypedDict):
    n: int
    #: The centres [Hz] of the bands any row has, low to high; a row's ``bands`` entry covers the first of them.
    freqs: list[float]


class LevelRow(TypedDict):
    path: str
    channel: int
    #: "ok", or "failed" with ``reason``: the recording could not be summarized, and the row has nothing else.
    status: str
    reason: str
    durationS: NotRequired[float]
    fs: NotRequired[int]
    calibration: NotRequired[CalibrationState]
    calibrationReason: NotRequired[str]
    unit: NotRequired[str]
    levelLabel: NotRequired[str]
    #: Equivalent level of the whole recording [dB re ``levelLabel``] per entry of ``LevelRows.weightings``.
    leq: NotRequired[list[float]]
    #: Per entry of ``LevelRows.bands``, the levels [dB] of its first ``len`` bands (a low sample rate has fewer).
    bands: NotRequired[list[list[float]]]


class LevelRows(TypedDict):
    #: The frequency weightings the rows' ``leq`` are of, in its order ("A", "Z").
    weightings: list[str]
    bands: list[BandAxis]
    rows: list[LevelRow]


def resolved_calibration(
    summary: Summary, channel: int, profile: object
) -> tuple[ResolvedChannelCalibration | None, CalibrationState, str]:
    """The calibration ``profile`` gives the row's channel (None: answer as read), how it applied, and why not."""
    try:
        resolved = resolve_channel_from_summary(
            profile,
            channel=channel,
            labels=summary["labels"],
            source_peaks=summary["peaks"],
            unit=summary["unit"],
            reference_value=summary["ref"],
            source_content_id=summary["contentId"],
        )
    except InputError as error:  # StaleCalibrationError is one: the profile is of another file's channels
        # Answered as read, which for a file with a calibration of its own (a .wdf) is that calibration.
        return _as_read(summary, channel), "invalid", str(error).splitlines()[0]
    if resolved.status != "calibrated":
        return None, "sourceChanged" if resolved.source_changed else "uncalibrated", ""
    # A calibration entered for other content is not applied; what applies then may be the file's own (a .wdf),
    # and the row still says the entered one was left out.
    return resolved, "sourceChanged" if resolved.source_changed else "calibrated", ""


def _as_read(summary: Summary, channel: int) -> ResolvedChannelCalibration | None:
    """The file's own calibration of the row's channel, None when it has none (the levels are then as read)."""
    try:
        own = resolve_channel_from_summary(
            None,
            channel=channel,
            labels=summary["labels"],
            source_peaks=summary["peaks"],
            unit=summary["unit"],
            reference_value=summary["ref"],
            source_content_id=summary["contentId"],
        )
    except InputError:
        return None
    return own if own.status == "calibrated" else None


def listed_rows(
    rows: list[Row], files: Collection[str] | None, channels: Mapping[str, Collection[int]] | None = None
) -> list[Row]:
    """The rows of the recordings named in ``files`` (paths below the folder); every row when none are named.

    ``channels`` names, for some recordings, the channels to read (from 0); a recording it does not name is read
    in every channel. It is how a screen narrowed to some channels of a recording reads only those.

    The table keeps a recording that left the folder (its file may come back). A screen showing the folder as it is
    listed now names its recordings, so one that left is neither drawn nor counted — and never read without the
    calibration only a listed recording is given.
    """
    wanted = None if files is None else set(files)
    only = {path: set(of) for path, of in (channels or {}).items()}
    return [
        row
        for row in rows
        if (wanted is None or row["path"] in wanted)
        and (row["path"] not in only or row["channel"] in only[row["path"]])
    ]


def level_rows(
    index_path: str | Path,
    calibrations: Mapping[str, object],
    files: Collection[str] | None = None,
    channels: Mapping[str, Collection[int]] | None = None,
) -> LevelRows:
    """The table's rows as levels; ``calibrations`` maps a recording's path below the folder to its profile.

    ``files`` names the recordings to read and ``channels`` the channels of some of them (see ``listed_rows``).
    """
    if not Path(index_path).is_file():
        return {"weightings": [], "bands": [], "rows": []}  # no update yet: reading must not create the table
    index = SummaryIndex(index_path)
    try:
        stored = listed_rows(index.rows(), files, channels)
        weightings = list(DEFAULT_DEFINITION["levels"])
    finally:
        index.close()

    axes: dict[int, list[float]] = {}
    for row in stored:
        for band in row["summary"]["bands"] if row["summary"] is not None else []:
            if len(band["freqs"]) > len(axes.get(band["n"], [])):
                axes[band["n"]] = band["freqs"]
    order = sorted(axes)

    rows: list[LevelRow] = []
    for row in stored:
        summary = row["summary"]
        answer: LevelRow = {
            "path": row["path"],
            "channel": row["channel"],
            "status": row["status"],
            "reason": row["reason"],
        }
        if summary is None or row["status"] != "ok":
            rows.append(answer)
            continue
        calibration, state, why = resolved_calibration(summary, row["channel"], calibrations.get(row["path"]))
        answers = levels(summary, calibration)
        by_n = {band["n"]: band for band in answers["bands"]}
        for n in order:
            band = by_n.get(n)
            if band is not None and band["freqs"] != axes[n][: len(band["freqs"])]:
                raise InputError(f"The summary rows of {row['path']!r} hold other 1/{n}-octave bands than the table's")
        answer.update(
            durationS=summary["durationS"],
            fs=summary["fs"],
            calibration=state,
            calibrationReason=why,
            unit=answers["unit"],
            levelLabel=answers["levelLabel"],
            leq=[answers["leq"][weighting] for weighting in weightings],
            bands=[by_n[n]["db"] if n in by_n else [] for n in order],
        )
        rows.append(answer)
    return {"weightings": weightings, "bands": [{"n": n, "freqs": axes[n]} for n in order], "rows": rows}
