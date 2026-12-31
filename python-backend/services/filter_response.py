"""The curve of a filter step: how much of each frequency it lets through, as wandas' own filter answers it."""

from __future__ import annotations

from collections.abc import Mapping, Sequence
from typing import Any, TypedDict

from wandas.utils.util import amplitude_to_db

from services.backend_errors import InputError
from services.cut_region import FILTERS


class FilterResponseResult(TypedDict):
    gainDb: list[float]


def filter_response(
    operation: str, params: Mapping[str, Any], sample_rate: float, frequencies: Sequence[float]
) -> FilterResponseResult:
    """The gain [dB] (0: unchanged) at each frequency [Hz] of the filter a step of these settings runs."""
    made = FILTERS.get((operation, 2))
    if made is None:
        raise InputError(f"no filter with a curve: {operation!r}")
    try:
        gain = made(sample_rate, **params).magnitude_response(frequencies)
    except (TypeError, ValueError) as error:
        raise InputError(str(error)) from error
    return {"gainDb": amplitude_to_db(gain, ref=1.0).tolist()}
