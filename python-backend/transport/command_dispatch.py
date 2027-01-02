"""Transport-independent analysis command validation and dispatch."""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from typing import TYPE_CHECKING, Any, cast

from services.backend_errors import ChangedWhileReadError, InputError
from services.recorder import recorder
from services.steady_read import steady
from transport.protocol_schema import COMMANDS as SCHEMA_COMMANDS
from transport.protocol_schema import payload_violation

if TYPE_CHECKING:
    from services.analysis_service import AnalysisService
    from services.summary_builds import SummaryBuilds
    from services.tile_builds import TileBuilds, TileItem
    from services.tracks_answers import XScale

Command = dict[str, Any]
CommandHandler = Callable[[Any, Command], Mapping[str, object]]
FieldValidator = Callable[[object], bool]


def _is_string(value: object) -> bool:
    return isinstance(value, str)


def _is_integer(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _is_number(value: object) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _validate_stft_options(value: object) -> None:
    if not isinstance(value, dict):
        raise InputError("invalid request field 'stftOptions': expected object")
    fields: dict[str, FieldValidator] = {
        "nFft": _is_integer,
        "overlapPercent": _is_number,
        "window": _is_string,
    }
    for key, validator in fields.items():
        if key not in value or not validator(value[key]):
            raise InputError(f"invalid request field 'stftOptions.{key}'")


def validate_request(value: object) -> Command:
    if not isinstance(value, dict):
        raise InputError("request must be a JSON object")
    request_id = value.get("requestId")
    if not isinstance(request_id, str):
        raise InputError("invalid request field 'requestId'")
    name = value.get("cmd")
    if not isinstance(name, str):
        raise InputError("invalid request field 'cmd'")
    if name not in SCHEMA_COMMANDS:
        raise InputError(f"unknown cmd: {name!r}")
    violation = payload_violation(name, value)
    if violation is not None:
        raise InputError(f"invalid request field {violation!r} for command {name!r}")
    if "stftOptions" in value:
        _validate_stft_options(value["stftOptions"])
    return value


def _stft_options(command: Command) -> Mapping[str, object] | None:
    raw = command.get("stftOptions")
    if raw is None:
        return None
    if not isinstance(raw, dict):
        raise InputError("stftOptions must be an object")
    return raw


def _calibration_profile(command: Command) -> object:
    return command.get("calibrationProfile")


def _analysis_revision(command: Command) -> object:
    return command.get("analysisRevision", 0)


def _source_version(command: Command) -> object:
    # The version of the file the asking track was drawn from (sourceVersion of its analysis); absent asks of
    # the file as it is now.
    return command.get("sourceVersion")


def handle_analyze(service: AnalysisService, command: Command) -> Mapping[str, object]:
    return service.analyze(
        str(command["filePath"]),
        stft_options=_stft_options(command),
        calibration_profile=_calibration_profile(command),
        analysis_revision=_analysis_revision(command),
    )


def handle_cursor_answers(service: AnalysisService, command: Command) -> Mapping[str, object]:
    return service.cursor_answers(
        str(command["filePath"]),
        cursor_norm=float(command["cursorNorm"]),
        scale="linear" if command.get("scale") == "linear" else "log",
        stft_options=_stft_options(command),
        calibration_profile=_calibration_profile(command),
        analysis_revision=_analysis_revision(command),
        source_version=_source_version(command),
        bands_per_octave=int(command["bandsPerOctave"]) if "bandsPerOctave" in command else None,
    )


def handle_track_answers(service: AnalysisService, command: Command) -> Mapping[str, object]:
    return service.track_answers(
        str(command["filePath"]),
        scale="log" if command.get("scale") == "log" else "linear",
        stft_options=_stft_options(command),
        calibration_profile=_calibration_profile(command),
        analysis_revision=_analysis_revision(command),
        source_version=_source_version(command),
        time_window=(
            (float(command["startNorm"]), float(command["endNorm"]))
            if "startNorm" in command and "endNorm" in command
            else None
        ),
        spectrogram=command.get("spectrogram") is not False,
        extents=command.get("extents") is True,
    )


def handle_tile_answers(service: AnalysisService, command: Command) -> Mapping[str, object]:
    return service.tile_answers(
        str(command["filePath"]),
        channel=int(command.get("channel", 0)),
        scale="log" if command.get("scale") == "log" else "linear",
        stft_options=_stft_options(command),
        calibration_profile=_calibration_profile(command),
        source_version=_source_version(command),
        store_path=str(command["storePath"]) if command.get("storePath") else None,
    )


def handle_pair_answers(service: AnalysisService, command: Command) -> Mapping[str, object]:
    return service.pair_answers(
        command["reference"],
        command["responses"],
        scale="linear" if command.get("scale") == "linear" else "log",
        start_seconds=float(command["startSeconds"]) if "startSeconds" in command else None,
        end_seconds=float(command["endSeconds"]) if "endSeconds" in command else None,
        stft_options=_stft_options(command),
    )


def handle_region_peak(service: AnalysisService, command: Command) -> Mapping[str, object]:
    return service.region_peak(command["sources"])


def handle_filter_response(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    from services.filter_response import filter_response

    return filter_response(
        str(command["operation"]), command["params"], float(command["sampleRate"]), command["frequencies"]
    )


def handle_band_audio(service: AnalysisService, command: Command) -> Mapping[str, object]:
    return service.band_audio(
        str(command["filePath"]),
        start_norm=float(command["startNorm"]),
        end_norm=float(command["endNorm"]),
        low_hz=float(command["lowHz"]),
        high_hz=float(command["highHz"]),
        without=command.get("without") is True,
        source_version=command.get("sourceVersion"),
        wav_path=command.get("wavPath"),
    )


def handle_export_wav_loop(service: AnalysisService, command: Command) -> Mapping[str, object]:
    return service.export_wav_loop(
        str(command["filePath"]),
        start_norm=float(command["startNorm"]),
        end_norm=float(command["endNorm"]),
        wav_path=command.get("wavPath"),
    )


def handle_release_track_detail(service: AnalysisService, command: Command) -> Mapping[str, object]:
    return service.release_track_detail(str(command["filePath"]))


def handle_build_recipe(service: AnalysisService, command: Command) -> Mapping[str, object]:
    return service.build_recipe(
        str(command["filePath"]),
        stft_options=_stft_options(command),
        bands_per_octave=int(command["bandsPerOctave"]) if "bandsPerOctave" in command else None,
        reference_channel=int(command["referenceChannel"]) if "referenceChannel" in command else None,
        responses=command.get("responses", []),
    )


def handle_scan(service: AnalysisService, command: Command) -> Mapping[str, object]:
    return service.scan(
        str(command["filePath"]),
        recipe=command["recipe"],
        region=command.get("region"),
        channels=command.get("channels"),
        calibration_profile=command.get("calibration"),
        stage=str(command["stage"]),
        reference=command.get("reference"),
        offset=command.get("offsetSeconds"),
    )


def _figure(request: Callable[[Any], Mapping[str, object]], command: Command) -> Mapping[str, object]:
    """One request of the figure service (figures/service.py), through its one instance and its answers from the old
    path's store (transport/figure_answers.py: the adapter that implements figures/answers.py). A request the
    service cannot take is an input error, as a payload the schema refuses is."""
    from figures.service import FigureRequestError

    try:
        return request(command)
    except FigureRequestError as error:
        raise InputError(str(error)) from error


def handle_figure_draw(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    from transport.figure_answers import COLUMNS, FIGURES

    COLUMNS.keep(command.get("columns"))
    return _figure(FIGURES.draw, command)


def handle_figure_read(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    from transport.figure_answers import FIGURES

    return _figure(FIGURES.read, command)


def handle_figure_export(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    from transport.figure_answers import COLUMNS, FIGURES

    COLUMNS.keep(command.get("columns"))
    return _figure(FIGURES.export, command)


def handle_figure_release(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    from transport.figure_answers import FIGURES

    return _figure(FIGURES.release, command)


def handle_figure_count(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    from transport.figure_answers import COLUMNS, FIGURES

    COLUMNS.keep(command.get("columns"))
    return _figure(FIGURES.count, command)


def handle_figure_nearest(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    from transport.figure_answers import FIGURES

    return _figure(FIGURES.nearest, command)


# Calibrate all (the folder table): one file's content id and channels' factor ranges, outside the analysis cache.
def handle_calibration_survey(service: AnalysisService, command: Command) -> Mapping[str, object]:
    return service.calibration_survey(str(command["filePath"]))


# Recording (services/recorder.py): input for the VS Code version, outside the analysis service.
def handle_record_inputs(_service: AnalysisService, _command: Command) -> Mapping[str, object]:
    return recorder().inputs()


def handle_record_start(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    input_id = command.get("inputId")
    return recorder().start(input_id if isinstance(input_id, str) else None)


def handle_record_status(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    return recorder().status(str(command["takeId"]))


def handle_record_stop(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    return recorder().stop(
        str(command["takeId"]),
        str(command["path"]) if "path" in command else None,
        int(command["maxFrames"]),
        overwrite=command.get("overwrite") is True,
    )


def handle_record_cancel(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    return recorder().cancel(str(command["takeId"]))


def handle_record_live(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    return recorder().live(str(command["takeId"]))


# The summary table (services/summary_builds.py): rows of whole-recording answers, computed only when asked.
def builds() -> SummaryBuilds:
    # Imported when first asked: the table's modules (sqlite3, process pools) are no part of starting the backend.
    from services.summary_builds import builds as summary_builds

    return summary_builds()


def _summary_request(command: Command) -> tuple[str, str, list[str]]:
    return (
        str(command["indexPath"]),
        str(command["root"]),
        [str(name) for name in command["files"]],  # type: ignore[union-attr]
    )


def tile_builds() -> TileBuilds:
    # Imported when first asked, as the summary table's builds are.
    from services.tile_builds import builds as made

    return made()


def _tile_request(command: Command) -> tuple[str, list[TileItem], XScale, Mapping[str, object] | None]:
    tiles = cast(Sequence[Mapping[str, object]], command["tiles"])
    items: list[TileItem] = []
    for tile in tiles:
        item: TileItem = {"filePath": str(tile["filePath"]), "channel": int(cast(int, tile["channel"]))}
        if tile.get("calibrationProfile") is not None:
            item["calibrationProfile"] = tile["calibrationProfile"]
        items.append(item)
    scale: XScale = "log" if command.get("scale") == "log" else "linear"
    return str(command["storePath"]), items, scale, _stft_options(command)


def handle_tile_plan(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    return tile_builds().plan(*_tile_request(command))


def handle_tile_start(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    jobs = command.get("jobs")
    return tile_builds().start(*_tile_request(command), jobs=jobs if isinstance(jobs, int) else None)


def handle_tile_status(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    return tile_builds().status(str(command["buildId"]))


def handle_tile_stop(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    return tile_builds().stop(str(command["buildId"]))


def handle_summary_plan(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    return builds().plan(*_summary_request(command))


def handle_summary_start(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    jobs = command.get("jobs")
    return builds().start(*_summary_request(command), jobs=jobs if isinstance(jobs, int) else None)


def handle_summary_status(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    return builds().status(str(command["buildId"]))


def handle_summary_stop(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    return builds().stop(str(command["buildId"]))


def handle_summary_rows(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    # Imported when first asked, as the table's other modules are (builds).
    from services.summary_rows import level_rows

    return level_rows(
        str(command["indexPath"]), _named_calibrations(command), _listed_files(command), _listed_channels(command)
    )


def _named_calibrations(command: Command) -> dict[str, object]:
    named = command.get("calibrations")
    return {str(entry["path"]): entry["profile"] for entry in named} if isinstance(named, list) else {}


def _listed_files(command: Command) -> list[str] | None:
    files = command.get("files")
    return [str(name) for name in files] if isinstance(files, list) else None


def _listed_channels(command: Command) -> dict[str, list[int]] | None:
    named = command.get("channels")
    if not isinstance(named, list):
        return None
    return {str(entry["path"]): [int(channel) for channel in entry["channels"]] for entry in named}


def handle_summary_trend(_service: AnalysisService, command: Command) -> Mapping[str, object]:
    from services.summary_trend import trend

    return trend(
        str(command["indexPath"]), _named_calibrations(command), _listed_files(command), _listed_channels(command)
    )


COMMANDS: dict[str, CommandHandler] = {
    "analyze": handle_analyze,
    "release-track-detail": handle_release_track_detail,
    "cursor-answers": handle_cursor_answers,
    "track-answers": handle_track_answers,
    "tile-answers": handle_tile_answers,
    "pair-answers": handle_pair_answers,
    "region-peak": handle_region_peak,
    "filter-response": handle_filter_response,
    "export-wav-loop": handle_export_wav_loop,
    "band-audio": handle_band_audio,
    "build-recipe": handle_build_recipe,
    "scan": handle_scan,
    "figure-draw": handle_figure_draw,
    "figure-read": handle_figure_read,
    "figure-export": handle_figure_export,
    "figure-release": handle_figure_release,
    "figure-count": handle_figure_count,
    "figure-nearest": handle_figure_nearest,
    "calibration-survey": handle_calibration_survey,
    "record-inputs": handle_record_inputs,
    "record-start": handle_record_start,
    "record-status": handle_record_status,
    "record-stop": handle_record_stop,
    "record-cancel": handle_record_cancel,
    "record-live": handle_record_live,
    "tile-plan": handle_tile_plan,
    "tile-start": handle_tile_start,
    "tile-status": handle_tile_status,
    "tile-stop": handle_tile_stop,
    "summary-plan": handle_summary_plan,
    "summary-start": handle_summary_start,
    "summary-status": handle_summary_status,
    "summary-stop": handle_summary_stop,
    "summary-rows": handle_summary_rows,
    "summary-trend": handle_summary_trend,
}


def dispatch(command: Command, service: AnalysisService) -> Mapping[str, object]:
    name = command.get("cmd")
    handler = COMMANDS.get(name) if isinstance(name, str) else None
    if handler is None:
        raise InputError(f"unknown cmd: {name!r}")
    try:
        with steady():
            return handler(service, command)
    except ChangedWhileReadError:
        # Once more, of the file as it is now (refused there where the request names the version it is of).
        with steady():
            return handler(service, command)
