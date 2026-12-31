"""What a calibration entered for many recordings at once is checked against (the folder table's Calibrate all).

One file at a time, read whole and not kept: the content id a calibration is entered for, every channel's label,
and per channel the factors it may take (``safe_factor_range`` of the channel's peak as read) and whether the file
holds a calibration of it already (a .wdf: ``embedded``, which Calibrate all leaves as it is), and the time the
file's name says it was recorded (``timeInName``, by the trend view's rule in ``recording_time``; left out when the
name says none). The host decides which recordings get the calibration and writes it; the numbers come from
here, by the same rules a track uses.
"""

from __future__ import annotations

from collections.abc import Sequence
from pathlib import Path

import soundfile as sf
import wandas as wd

from services.analysis_engine import read_source, read_with_content_id
from services.backend_errors import InputError, UnreadableFileError
from services.calibration_profile import finite_source_channel_peaks, has_embedded_calibration, safe_factor_range
from services.recording_time import time_in_name


def _read_with_peaks(path: Path) -> tuple[wd.ChannelFrame, tuple[float, ...]]:
    frame = read_source(path)
    return frame, finite_source_channel_peaks(frame)


def survey_calibration_source(file_path: str) -> dict[str, object]:
    path = Path(file_path).expanduser().resolve()
    if not path.is_file():
        raise UnreadableFileError(f"Audio file not found: {path}")
    try:
        # The peaks are taken inside the read: wandas reads the samples only when they are asked for.
        (frame, peaks), content_id, _version = read_with_content_id(path, _read_with_peaks)
    except InputError:
        raise
    except sf.LibsndfileError as error:
        raise UnreadableFileError(f"Unable to read audio: {error.error_string}") from error
    except (OSError, RuntimeError, ValueError) as error:
        raise UnreadableFileError(f"Unable to read {path.name}: {error}") from error
    return survey_answer(frame, peaks, content_id, path.name)


def survey_answer(
    frame: wd.ChannelFrame, source_peaks: Sequence[float], content_id: str, file_name: str
) -> dict[str, object]:
    """The survey of a recording that is read already (the browser version holds it: browser_service.py)."""
    channels: list[dict[str, object]] = []
    for index, (label, peak) in enumerate(zip(frame.labels, source_peaks, strict=True)):
        factor_min, factor_max = safe_factor_range(peak)
        channels.append(
            {
                "label": str(label),
                "peak": peak,
                "factorMin": factor_min,
                "factorMax": factor_max,
                "embedded": has_embedded_calibration(frame, index),
            }
        )
    answer: dict[str, object] = {"contentId": content_id, "channels": channels}
    recorded = time_in_name(file_name)
    if recorded is not None:
        answer["timeInName"] = recorded
    return answer


__all__ = ["survey_answer", "survey_calibration_source"]
