"""What a calibration entered for many recordings at once is checked against (the folder table's Calibrate all).

One file at a time, read whole and not kept: the content id a calibration is entered for, every channel's label,
and per channel the factors it may take (``safe_factor_range`` of the channel's peak as read). The extension decides
which recordings get the calibration and writes it; the numbers come from here, by the same rules a track uses.
"""

from __future__ import annotations

from pathlib import Path

import soundfile as sf
import wandas as wd

from services.analysis_engine import file_content_id, source_dtype
from services.backend_errors import UnreadableFileError
from services.calibration_profile import finite_source_channel_peaks, safe_factor_range


def survey_calibration_source(file_path: str) -> dict[str, object]:
    path = Path(file_path).expanduser().resolve()
    if not path.is_file():
        raise UnreadableFileError(f"Audio file not found: {path}")
    try:
        frame = wd.read(path, dtype=source_dtype(path))
        peaks = finite_source_channel_peaks(frame)
        content_id = file_content_id(path)
    except sf.LibsndfileError as error:
        raise UnreadableFileError(f"Unable to read audio: {error.error_string}") from error
    except (OSError, RuntimeError, ValueError) as error:
        raise UnreadableFileError(f"Unable to read {path.name}: {error}") from error
    channels: list[dict[str, object]] = []
    for label, peak in zip(frame.labels, peaks, strict=True):
        factor_min, factor_max = safe_factor_range(peak)
        channels.append({"label": str(label), "peak": peak, "factorMin": factor_min, "factorMax": factor_max})
    return {"contentId": content_id, "channels": channels}


__all__ = ["survey_calibration_source"]
