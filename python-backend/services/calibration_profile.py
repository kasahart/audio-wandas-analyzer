from __future__ import annotations

import hashlib
import json
import math
import numbers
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
            channel.channel_index: channel.to_wandas()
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


def _validate_factor_for_source(
    factor: float,
    channel_index: int,
    source_peak: float,
) -> None:
    if not math.isfinite(source_peak):
        raise InputError(f"Source channel {channel_index} contains non-finite samples")
    if source_peak == 0.0:
        return
    maximum = min(_MAX_SAFE_CALIBRATION_VALUE, _MAX_SAFE_CALIBRATED_SAMPLE / source_peak)
    if factor > maximum:
        raise StaleCalibrationError(
            f"Calibration factor for channel {channel_index} exceeds the safe limit "
            f"{maximum:.6g} for source peak {source_peak:.6g}"
        )
    minimum = _MIN_SAFE_CALIBRATED_PEAK / source_peak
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


def finite_source_channel_peaks(frame: wd.ChannelFrame) -> tuple[float, ...]:
    """Each channel's largest absolute sample from one max and one min reduction, which also reject non-finite samples.

    Equal to ``source_channel_peaks``; NaN and infinity carry through the max and min, so a non-finite
    peak means a non-finite sample.
    """
    samples = np.asarray(frame.data).reshape(int(frame.n_channels), -1)
    if samples.shape[1] == 0:
        return tuple(0.0 for _ in range(samples.shape[0]))
    peaks = np.maximum(np.max(samples, axis=1), -np.min(samples, axis=1))
    if not np.isfinite(peaks).all():
        # A CSV can hold blanks or NaN, which would only fail later as non-JSON analysis output.
        raise InputError("Source contains non-finite samples")
    # Adding 0.0 turns the -0.0 of an all-zero channel into 0.0.
    return tuple(float(peak) + 0.0 for peak in peaks)


def _signature(profile_payload: dict[str, object]) -> str:
    canonical = json.dumps(profile_payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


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
    file's own calibration (``source`` "embedded") for a .wdf that holds one. A calibration entered replaces it.
    """
    labels = [str(label) for label in frame.labels]
    if payload is None:
        channels = tuple(_own_channel(frame, index, label) for index, label in enumerate(labels))
        normalized = {"schemaVersion": 1, "channels": [channel.to_dict() for channel in channels]}
        return ResolvedCalibrationProfile(1, channels, _signature(normalized))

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
    peaks = (
        source_peaks if source_peaks is not None and len(source_peaks) == len(labels) else source_channel_peaks(frame)
    )

    resolved_by_index: dict[int, ResolvedChannelCalibration] = {}
    for raw in raw_channels:
        if not isinstance(raw, dict):
            raise InputError("Each calibration channel must be an object")
        index = raw.get("channelIndex")
        if isinstance(index, bool) or not isinstance(index, int):
            raise InputError("Calibration channelIndex must be an integer")
        if index < 0 or index >= len(labels):
            raise InputError(f"Calibration channelIndex out of range: {index}")
        if index in resolved_by_index:
            raise InputError(f"Duplicate calibration channelIndex: {index}")

        expected_label = raw.get("expectedLabel")
        if not isinstance(expected_label, str):
            raise InputError("Calibration expectedLabel must be a string")
        if expected_label != labels[index]:
            raise StaleCalibrationError(
                "Calibration channel label mismatch\n"
                f"  Channel: {index}\n"
                f"  Profile: {expected_label!r}\n"
                f"  Audio: {labels[index]!r}"
            )

        status = raw.get("status")
        if status not in _ALLOWED_STATUSES:
            raise InputError(f"Unsupported calibration status: {status!r}")
        source = raw.get("source", "manual" if status == "calibrated" else "default")
        if source not in _ALLOWED_SOURCES:
            raise InputError(f"Unsupported calibration source: {source!r}")

        if status == "uncalibrated" or source == "embedded":
            # An embedded calibration is read from the file every time, never from the stored profile.
            resolved_by_index[index] = _own_channel(frame, index, expected_label)
            continue
        confirmed_for = raw.get("sourceContentId")
        if confirmed_for is not None and not isinstance(confirmed_for, str):
            raise InputError("Calibration sourceContentId must be a string")
        if confirmed_for and source_content_id and confirmed_for != source_content_id:
            # Not checked against this file's peak either: the factor is not applied to it.
            resolved_by_index[index] = _own_channel(frame, index, expected_label, source_changed=True)
            continue

        factor = _finite_positive(raw.get("factor"), name="Calibration factor")
        _validate_factor_for_source(factor, index, peaks[index])
        unit = raw.get("unit")
        if not isinstance(unit, str):
            raise InputError("Calibration unit must be a string")
        normalized_unit = unit.strip()
        if not normalized_unit:
            raise InputError("Calibrated channels require a unit; use '1' for a dimensionless quantity")
        reference_value = _finite_positive(raw.get("referenceValue"), name="Calibration referenceValue")
        resolved_by_index[index] = ResolvedChannelCalibration(
            channel_index=index,
            expected_label=expected_label,
            status="calibrated",
            source=source,
            factor=factor,
            unit=normalized_unit,
            reference_value=reference_value,
        )

    channels = tuple(resolved_by_index[index] for index in range(len(labels)))
    normalized = {"schemaVersion": 1, "channels": [channel.to_dict() for channel in channels]}
    return ResolvedCalibrationProfile(1, channels, _signature(normalized))


__all__ = [
    "ResolvedCalibrationProfile",
    "ResolvedChannelCalibration",
    "resolve_calibration_profile",
    "finite_source_channel_peaks",
    "source_channel_peaks",
]
