"""Error codes and kinds shared by the desktop backend and the browser Worker.

Every failed request is answered with ``{"error": {"code": ..., "kind": ..., "message": ...}}`` so the hosts
branch on ``code`` and word the user's summary from ``kind`` instead of matching exception text.
"""

from __future__ import annotations

from collections.abc import Mapping

INPUT_ERROR = "input-error"
STALE_CALIBRATION = "stale-calibration"
STALE_SOURCE = "stale-source"
INTERNAL_ERROR = "internal-error"

ANALYSIS_SETTINGS = "analysis-settings"
UNREADABLE_FILE = "unreadable-file"
OUT_OF_MEMORY = "out-of-memory"
INVALID_INPUT = "invalid-input"
ANALYSIS_FAILED = "analysis-failed"
# Said by the browser version's Worker alone: a package it downloads on demand did not come, and may the next time.
NOT_DOWNLOADED = "not-downloaded"

# Where a ValueError means an operation's parameters do not fit this signal: wandas' operations check
# cutoffs, bands and lengths against it; scipy's ShortTimeFFT ("Parameter n must be >= ceil(m_num/2)")
# and Welch, CSD and coherence ("noverlap must be less than nperseg") check the window and hop, its
# window functions the window name, and its zero-phase filters the length ("must be greater than
# padlen"). Other scipy.signal modules are left as faults.
_SETTINGS_MODULES = (
    "wandas.processing",
    "scipy.signal._short_time_fft",
    "scipy.signal._spectral_py",
    "scipy.signal.windows",
    "scipy.signal._signaltools",
)
# MoSQITo, which wandas' psychoacoustic operations call, does not check its input against what the metric
# needs, so a signal that does not fit fails deep inside it or NumPy: roughness_dw splits the signal into
# 200 ms windows and a shorter file reaches numpy.fft with 0 points. Such an error is recognised by the
# operation it was raised under rather than by the module that raised it, so numpy.fft stays a fault elsewhere.
_SETTINGS_OPERATION_MODULES = ("wandas.processing.psychoacoustic",)


class InputError(ValueError):
    """The request, the audio or a Recipe is invalid; the user can fix it.

    Only this class (and its subclasses) maps to ``input-error``. Any other exception, including a bare
    ``ValueError`` or ``KeyError`` from library code, is a backend fault and maps to ``internal-error``.
    """

    code = INPUT_ERROR
    kind = INVALID_INPUT


class StaleCalibrationError(InputError):
    """The stored calibration profile no longer fits the audio (channel layout or safe range)."""

    code = STALE_CALIBRATION


class StaleSourceError(InputError):
    """The file changed on disk since the track a request is of was analysed: its answer would be of another
    version than the picture it is drawn over, so the request is refused until the file is analysed again."""

    code = STALE_SOURCE


class ChangedWhileReadError(StaleSourceError):
    """A recording read from its file in parts was written meanwhile: the answer would be of two versions of it."""


class AnalysisSettingsError(InputError):
    """The analysis settings do not fit this file, e.g. an STFT window longer than the audio."""

    kind = ANALYSIS_SETTINGS


class UnreadableFileError(InputError):
    """Reading the file failed: it is missing, unsupported or not decodable. Raised only where a file is read."""

    kind = UNREADABLE_FILE


class CsvRecordingError(InputError):
    """A CSV that is no recording as it is written: ``fault`` and ``values`` (``csv_source.CsvFaultError``) say which
    row to change, and the screen words them in the user's language."""

    def __init__(self, message: str, fault: str, values: Mapping[str, str | int]) -> None:
        super().__init__(message)
        self.fault = fault
        self.values = values


class MemoryBudgetError(InputError):
    """The request would exceed a memory budget. ``fitting_overlap``: of an STFT, the largest overlap [%] that would
    fit; None where none does."""

    kind = OUT_OF_MEMORY

    def __init__(self, message: str, fitting_overlap: int | None = None) -> None:
        super().__init__(message)
        self.fitting_overlap = fitting_overlap


def _raised_in(error: BaseException, modules: tuple[str, ...]) -> bool:
    traceback = error.__traceback__
    if traceback is None:
        return False
    while traceback.tb_next is not None:
        traceback = traceback.tb_next
    module = str(traceback.tb_frame.f_globals.get("__name__", ""))
    return _in_modules(module, modules)


def _raised_under(error: BaseException, modules: tuple[str, ...]) -> bool:
    traceback = error.__traceback__
    while traceback is not None:
        if _in_modules(str(traceback.tb_frame.f_globals.get("__name__", "")), modules):
            return True
        traceback = traceback.tb_next
    return False


def _in_modules(module: str, modules: tuple[str, ...]) -> bool:
    return any(module == name or module.startswith(name + ".") for name in modules)


def _link_kind(error: BaseException) -> str | None:
    if isinstance(error, MemoryError):
        return OUT_OF_MEMORY
    if isinstance(error, InputError) and error.kind != INVALID_INPUT:
        return error.kind
    if isinstance(error, ValueError) and (
        _raised_in(error, _SETTINGS_MODULES) or _raised_under(error, _SETTINGS_OPERATION_MODULES)
    ):
        return ANALYSIS_SETTINGS
    return None


def error_kind(error: BaseException) -> str:
    """What the user is told went wrong: the first recognised cause along the ``raise ... from`` chain."""
    seen: set[int] = set()
    current: BaseException | None = error
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        kind = _link_kind(current)
        if kind is not None:
            return kind
        current = (
            current.__cause__ if current.__cause__ is not None or current.__suppress_context__ else current.__context__
        )
    return INVALID_INPUT if isinstance(error, InputError) else ANALYSIS_FAILED


def lasting_failure(error: BaseException) -> bool:
    """Whether asking again for the same file and request fails the same way: the request does not fit the file
    (invalid input or analysis settings) at every link of the ``raise ... from`` chain. A link that may pass (memory,
    an unreadable or stale file) or a fault (an exception that is no InputError and no settings error) is not lasting,
    even under an InputError that wraps it."""
    if error_kind(error) not in (INVALID_INPUT, ANALYSIS_SETTINGS):
        return False
    seen: set[int] = set()
    current: BaseException | None = error
    while current is not None and id(current) not in seen:
        seen.add(id(current))
        if isinstance(current, InputError):
            if current.code != INPUT_ERROR or current.kind not in (INVALID_INPUT, ANALYSIS_SETTINGS):
                return False
        elif _link_kind(current) != ANALYSIS_SETTINGS:
            return False
        current = (
            current.__cause__ if current.__cause__ is not None or current.__suppress_context__ else current.__context__
        )
    return True


def error_payload(error: BaseException) -> dict[str, object]:
    code = error.code if isinstance(error, InputError) else INTERNAL_ERROR
    payload: dict[str, object] = {
        "code": code,
        "kind": error_kind(error),
        "message": str(error) or type(error).__name__,
    }
    if isinstance(error, CsvRecordingError):
        payload["csv"] = {"fault": error.fault, **error.values}
    return payload
