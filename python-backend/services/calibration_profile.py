from __future__ import annotations

import hashlib
import json
import math
import numbers
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Literal

import numpy as np
import wandas as wd

from services.backend_errors import InputError, StaleCalibrationError

CalibrationStatus = Literal["uncalibrated", "calibrated"]
CalibrationSource = Literal["default", "manual", "derived", "embedded"]

_ALLOWED_STATUSES = frozenset({"uncalibrated", "calibrated"})
_ALLOWED_SOURCES = frozenset({"default", "manual", "derived", "embedded"})
_MIN_SAFE_CALIBRATION_VALUE = 1e-150
_MAX_SAFE_CALIBRATION_VALUE = 1e150
# The largest supported STFT has 16384 samples; a source of a float32 format is cached in float32 (source_dtype).
_MAX_SAFE_CALIBRATED_SAMPLE = 1e34
# Below float32's smallest normal number a float32 source's calibrated samples flush the peak to zero, which then
# reads as the -240 dB floor instead of being rejected.
_MIN_SAFE_CALIBRATED_PEAK = float(np.finfo(np.float32).tiny)


@dataclass(frozen=True, slots=True)
class ResolvedChannelCalibration:
    channel_index: int
    expected_label: str
    status: CalibrationStatus
    source: CalibrationSource
    factor: float
    unit: str
    reference_value: float
    #: The profile holds a calibration of this channel made for a file of other content, so it is not applied.
    source_changed: bool = False

    def to_dict(self) -> dict[str, object]:
        return {
            "channelIndex": self.channel_index,
            "expectedLabel": self.expected_label,
            "status": self.status,
            "source": self.source,
            "factor": self.factor,
            "unit": self.unit,
            "referenceValue": self.reference_value,
        }

    def to_wandas(self) -> wd.ChannelCalibration:
        return wd.ChannelCalibration(
            factor=self.factor,
            unit=self.unit,
            ref=self.reference_value,
        )


@dataclass(frozen=True, slots=True)
class ResolvedCalibrationProfile:
    schema_version: int
    channels: tuple[ResolvedChannelCalibration, ...]
    signature: str

    @property
    def is_identity(self) -> bool:
        return all(channel.status == "uncalibrated" for channel in self.channels)

    def apply(self, frame: wd.ChannelFrame) -> wd.ChannelFrame:
        # An embedded calibration is the frame's own (a .wdf holds it): the frame already carries it.
        entered: dict[str | int, float | wd.ChannelCalibration] = {
            channel.channel_index: _entered_on(frame, channel)
            for channel in self.channels
            if channel.status == "calibrated" and channel.source != "embedded"
        }
        return frame.with_calibration(entered) if entered else frame

    def to_dict(self) -> dict[str, object]:
        return {
            "schemaVersion": self.schema_version,
            "channels": [channel.to_dict() for channel in self.channels],
        }


def _finite_positive(value: object, *, name: str) -> float:
    if isinstance(value, bool) or not isinstance(value, numbers.Real):
        raise InputError(f"{name} must be a positive finite number")
    normalized = float(value)
    if (
        not math.isfinite(normalized)
        or normalized < _MIN_SAFE_CALIBRATION_VALUE
        or normalized > _MAX_SAFE_CALIBRATION_VALUE
    ):
        raise InputError(f"{name} must be between 1e-150 and 1e150")
    return normalized


def _uncalibrated_channel(
    frame: wd.ChannelFrame,
    index: int,
    label: str,
    *,
    source_changed: bool = False,
) -> ResolvedChannelCalibration:
    calibration = frame.channels[index].calibration
    return ResolvedChannelCalibration(
        channel_index=index,
        expected_label=label,
        status="uncalibrated",
        source="default",
        factor=float(calibration.factor),
        unit=str(calibration.unit),
        reference_value=float(calibration.ref),
        source_changed=source_changed,
    )


#: The units wandas gives a source read without a calibration: an audio file's full scale, a CSV's unnamed input unit.
_UNCALIBRATED_UNITS = frozenset({"FS", ""})


def has_embedded_calibration(frame: wd.ChannelFrame, index: int) -> bool:
    """Whether the frame as read already holds a calibration of the channel: a .wdf saved from a calibrated frame
    does (its unit, factor and reference are in the file), an audio file or a CSV does not."""
    calibration = frame.channels[index].calibration
    return (
        str(calibration.unit) not in _UNCALIBRATED_UNITS
        or float(calibration.factor) != 1.0
        or float(calibration.ref) != 1.0
    )


def _own_channel(
    frame: wd.ChannelFrame,
    index: int,
    label: str,
    *,
    source_changed: bool = False,
) -> ResolvedChannelCalibration:
    """The channel as the file gives it, with no calibration entered: the file's own calibration where it holds one
    (``embedded``), else uncalibrated."""
    channel = _uncalibrated_channel(frame, index, label, source_changed=source_changed)
    if not has_embedded_calibration(frame, index):
        return channel
    return ResolvedChannelCalibration(
        channel_index=index,
        expected_label=label,
        status="calibrated",
        source="embedded",
        factor=channel.factor,
        unit=channel.unit,
        reference_value=channel.reference_value,
        source_changed=source_changed,
    )


def _entered_on(frame: wd.ChannelFrame, channel: ResolvedChannelCalibration) -> wd.ChannelCalibration:
    """The calibration entered for a channel, as wandas takes it for ``frame``.

    The factor entered is of the values the file gives (the samples the app shows and checks the factor against):
    physical value = the file's value x the factor. wandas' ``with_calibration`` replaces a frame's factor, which for
    a .wdf that still holds its own (not yet applied by an operation) is the factor of its stored samples: the two
    are multiplied, so a factor entered means the same for every file, however it was saved."""
    entered = channel.to_wandas()
    own = float(frame.channels[channel.channel_index].calibration.factor)
    if own == 1.0:
        return entered
    return wd.ChannelCalibration(factor=own * channel.factor, unit=channel.unit, ref=channel.reference_value)


def safe_factor_range(source_peak: float) -> tuple[float, float]:
    """The calibration factors a channel whose largest |sample| as read is ``source_peak`` may take: the one rule a
    factor is checked by, whether entered on a track or for many recordings at once (calibration_survey.py), with
    no Frame needed. A silent channel (peak 0) takes any factor of the safe scalar range. Raises ``InputError`` for
    a non-finite peak: the channel holds non-finite samples, which no factor makes usable."""
    if not math.isfinite(source_peak):
        raise InputError("Source channel contains non-finite samples")
    if source_peak == 0.0:
        return _MIN_SAFE_CALIBRATION_VALUE, _MAX_SAFE_CALIBRATION_VALUE
    maximum = min(_MAX_SAFE_CALIBRATION_VALUE, _MAX_SAFE_CALIBRATED_SAMPLE / source_peak)
    minimum = max(_MIN_SAFE_CALIBRATION_VALUE, _MIN_SAFE_CALIBRATED_PEAK / source_peak)
    return minimum, maximum


def _validate_factor_for_source(
    factor: float,
    channel_index: int,
    source_peak: float,
) -> None:
    if not math.isfinite(source_peak):
        raise InputError(f"Source channel {channel_index} contains non-finite samples")
    minimum, maximum = safe_factor_range(source_peak)
    if factor > maximum:
        raise StaleCalibrationError(
            f"Calibration factor for channel {channel_index} exceeds the safe limit "
            f"{maximum:.6g} for source peak {source_peak:.6g}"
        )
    if factor < minimum:
        raise StaleCalibrationError(
            f"Calibration factor for channel {channel_index} is below the safe limit "
            f"{minimum:.6g} for source peak {source_peak:.6g}"
        )


def source_channel_peaks(frame: wd.ChannelFrame) -> tuple[float, ...]:
    return tuple(
        float(np.max(np.abs(np.asarray(frame[index].data, dtype=np.float64)), initial=0.0))
        for index in range(int(frame.n_channels))
    )


def finite_source_channel_peaks(frame: wd.ChannelFrame, part_samples: int | None = None) -> tuple[float, ...]:
    """Each channel's largest absolute sample from one max and one min reduction, which also reject non-finite samples.

    Equal to ``source_channel_peaks``; NaN and infinity carry through the max and min, so a non-finite
    peak means a non-finite sample. ``part_samples``: how many samples of a channel are looked at together, for a
    frame that reads any part of its file alone (all at once otherwise: such a file is read again for each part).
    """
    channels, count = int(frame.n_channels), int(frame.n_samples)
    if count == 0:
        return tuple(0.0 for _ in range(channels))
    peaks = np.zeros(channels)
    for first in range(0, count, part_samples or count):
        part = frame if part_samples is None else frame[:, first : first + part_samples]
        samples = np.asarray(part.data).reshape(channels, -1)
        # (np.maximum keeps a NaN of either side.)
        peaks = np.maximum(peaks, np.maximum(np.max(samples, axis=1), -np.min(samples, axis=1)))
    if not np.isfinite(peaks).all():
        # A CSV can hold blanks or NaN, which would only fail later as non-JSON analysis output.
        raise InputError("Source contains non-finite samples")
    # Adding 0.0 turns the -0.0 of an all-zero channel into 0.0.
    return tuple(float(peak) + 0.0 for peak in peaks)


def _signature(profile_payload: dict[str, object]) -> str:
    canonical = json.dumps(profile_payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _channel_entries(payload: object, labels: Sequence[str]) -> list[object]:
    """The profile's channel entries, for a file of these channels."""
    if not isinstance(payload, dict):
        raise InputError("calibrationProfile must be an object")
    if payload.get("schemaVersion") != 1:
        raise InputError("calibrationProfile.schemaVersion must be 1")
    raw_channels = payload.get("channels")
    if not isinstance(raw_channels, list):
        raise InputError("calibrationProfile.channels must be an array")
    if len(raw_channels) != len(labels):
        raise StaleCalibrationError(
            "Calibration channel count mismatch\n"
            f"  Got: {len(raw_channels)} channels\n"
            f"  Expected: {len(labels)} channels"
        )
    return raw_channels


def _entry_index(raw: object, labels: Sequence[str]) -> int:
    if not isinstance(raw, dict):
        raise InputError("Each calibration channel must be an object")
    index = raw.get("channelIndex")
    if isinstance(index, bool) or not isinstance(index, int):
        raise InputError("Calibration channelIndex must be an integer")
    if index < 0 or index >= len(labels):
        raise InputError(f"Calibration channelIndex out of range: {index}")
    return index


def _resolve_entry(
    raw: object,
    index: int,
    label: str,
    source_peak: float,
    uncalibrated: Callable[[int, str, bool], ResolvedChannelCalibration],
    source_content_id: str | None,
) -> ResolvedChannelCalibration:
    """One channel's entry of a profile as it applies to the channel ``index`` named ``label`` of the file read."""
    if not isinstance(raw, dict):
        raise InputError("Each calibration channel must be an object")
    expected_label = raw.get("expectedLabel")
    if not isinstance(expected_label, str):
        raise InputError("Calibration expectedLabel must be a string")
    if expected_label != label:
        raise StaleCalibrationError(
            f"Calibration channel label mismatch\n  Channel: {index}\n  Profile: {expected_label!r}\n  Audio: {label!r}"
        )

    status = raw.get("status")
    if status not in _ALLOWED_STATUSES:
        raise InputError(f"Unsupported calibration status: {status!r}")
    source = raw.get("source", "manual" if status == "calibrated" else "default")
    if source not in _ALLOWED_SOURCES:
        raise InputError(f"Unsupported calibration source: {source!r}")

    if status == "uncalibrated" or source == "embedded":
        # The file's own: an embedded calibration is read from the file every time, never from the stored profile.
        return uncalibrated(index, expected_label, False)
    confirmed_for = raw.get("sourceContentId")
    if confirmed_for is not None and not isinstance(confirmed_for, str):
        raise InputError("Calibration sourceContentId must be a string")
    if confirmed_for and source_content_id and confirmed_for != source_content_id:
        # Not checked against this file's peak either: the factor is not applied to it.
        return uncalibrated(index, expected_label, True)

    factor = _finite_positive(raw.get("factor"), name="Calibration factor")
    _validate_factor_for_source(factor, index, source_peak)
    unit = raw.get("unit")
    if not isinstance(unit, str):
        raise InputError("Calibration unit must be a string")
    normalized_unit = unit.strip()
    if not normalized_unit:
        raise InputError("Calibrated channels require a unit; use '1' for a dimensionless quantity")
    reference_value = _finite_positive(raw.get("referenceValue"), name="Calibration referenceValue")
    return ResolvedChannelCalibration(
        channel_index=index,
        expected_label=expected_label,
        status="calibrated",
        source=source,
        factor=factor,
        unit=normalized_unit,
        reference_value=reference_value,
    )


def _resolve_entries(
    raw_channels: Sequence[object],
    labels: Sequence[str],
    source_peaks: Sequence[float],
    uncalibrated: Callable[[int, str, bool], ResolvedChannelCalibration],
    source_content_id: str | None,
) -> dict[int, ResolvedChannelCalibration]:
    """Every entry of a profile resolved for the file's channels: one entry per channel, each checked."""
    resolved_by_index: dict[int, ResolvedChannelCalibration] = {}
    for raw in raw_channels:
        index = _entry_index(raw, labels)
        if index in resolved_by_index:
            raise InputError(f"Duplicate calibration channelIndex: {index}")
        resolved_by_index[index] = _resolve_entry(
            raw, index, labels[index], source_peaks[index], uncalibrated, source_content_id
        )
    return resolved_by_index


def resolve_channel_from_summary(
    payload: object,
    *,
    channel: int,
    labels: Sequence[str],
    source_peaks: Sequence[float],
    unit: str,
    reference_value: float,
    source_content_id: str,
) -> ResolvedChannelCalibration:
    """The calibration the profile gives one channel of a file known only by what a summary row kept of it.

    The same checks as ``resolve_calibration_profile`` (both run ``_resolve_entries``), without reading the file: the
    row holds every channel's name and peak, the summarized channel's unit and reference as read, and the content
    the row is of. Every entry is checked, so a profile an analysis of the file refuses is refused here with the same
    error; only ``channel``'s answer is returned (the other channels' units as read are not in the row).

    A channel with no calibration entered whose unit or reference as read is a physical one (a .wdf's own
    calibration) is ``embedded``, as ``resolve_calibration_profile`` answers it. Its factor here is 1: the row's
    values are as read, the file's own factor already in them, and the row does not keep that factor. (A .wdf whose
    own calibration is a factor alone, in "FS" with reference 1, cannot be told from the row and is uncalibrated
    here; its values are the same either way.)
    """
    own_is_embedded = unit not in _UNCALIBRATED_UNITS or float(reference_value) != 1.0

    def uncalibrated(index: int, label: str, source_changed: bool) -> ResolvedChannelCalibration:
        # Only ``channel``'s unit and reference are in the row: the other channels' answers are not returned.
        embedded = own_is_embedded and index == channel
        return ResolvedChannelCalibration(
            channel_index=index,
            expected_label=label,
            status="calibrated" if embedded else "uncalibrated",
            source="embedded" if embedded else "default",
            factor=1.0,
            unit=unit,
            reference_value=reference_value,
            source_changed=source_changed,
        )

    if channel < 0 or channel >= len(labels) or len(source_peaks) != len(labels):
        raise InputError(f"The summary row holds no channel {channel} of {len(labels)} with a peak each")
    if payload is None:
        return uncalibrated(channel, labels[channel], False)
    raw_channels = _channel_entries(payload, labels)
    return _resolve_entries(raw_channels, labels, source_peaks, uncalibrated, source_content_id)[channel]


def resolve_calibration_profile(
    payload: object,
    frame: wd.ChannelFrame,
    *,
    source_peaks: tuple[float, ...] | None = None,
    source_content_id: str | None = None,
) -> ResolvedCalibrationProfile:
    """The calibration the profile gives each channel of ``frame``: the one place a stored calibration is looked up.

    A calibrated channel names the content of the file it was confirmed for (``sourceContentId``, the SHA-256 of the
    file's bytes). When the file read holds other content (``source_content_id``), that channel is uncalibrated and
    marked ``source_changed``: its factor was measured for other sound. The file's name, times and permissions are
    not part of it. A channel without a ``sourceContentId`` (stored before it was kept) applies.

    A channel with no calibration entered is as the file gives it: uncalibrated for an audio file or a CSV, and the
    file's own calibration (``source`` "embedded") for a .wdf that holds one. A factor entered is of the values the
    file gives, the file's own calibration included (``_entered_on``).
    """
    labels = [str(label) for label in frame.labels]
    if payload is None:
        channels = tuple(_own_channel(frame, index, label) for index, label in enumerate(labels))
        normalized = {"schemaVersion": 1, "channels": [channel.to_dict() for channel in channels]}
        return ResolvedCalibrationProfile(1, channels, _signature(normalized))

    raw_channels = _channel_entries(payload, labels)
    peaks = (
        source_peaks if source_peaks is not None and len(source_peaks) == len(labels) else source_channel_peaks(frame)
    )

    def own(index: int, label: str, source_changed: bool) -> ResolvedChannelCalibration:
        return _own_channel(frame, index, label, source_changed=source_changed)

    resolved_by_index = _resolve_entries(raw_channels, labels, peaks, own, source_content_id)
    channels = tuple(resolved_by_index[index] for index in range(len(labels)))
    normalized = {"schemaVersion": 1, "channels": [channel.to_dict() for channel in channels]}
    return ResolvedCalibrationProfile(1, channels, _signature(normalized))


__all__ = [
    "ResolvedCalibrationProfile",
    "ResolvedChannelCalibration",
    "resolve_calibration_profile",
    "resolve_channel_from_summary",
    "safe_factor_range",
    "finite_source_channel_peaks",
    "source_channel_peaks",
]
