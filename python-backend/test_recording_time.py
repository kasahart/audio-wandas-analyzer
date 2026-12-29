from __future__ import annotations

from datetime import datetime, timezone

import pytest

from services.recording_time import time_in_name


def _at(*parts: int) -> float:
    return datetime(*parts, tzinfo=timezone.utc).timestamp()  # type: ignore[arg-type]


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("mic1_20260305_143000.wav", _at(2026, 3, 5, 14, 30, 0)),
        ("20260305T143000.wav", _at(2026, 3, 5, 14, 30, 0)),
        ("2026-03-05 14.30.00.wav", _at(2026, 3, 5, 14, 30, 0)),
        ("2026-03-05_14-30.wav", _at(2026, 3, 5, 14, 30, 0)),
        ("line2/pump_2026.03.05.wav", _at(2026, 3, 5)),
        ("rec-20260305-ch1.wav", _at(2026, 3, 5)),
        # The folder's date is not the recording's: only the file's own name is read.
        ("20250101/take_20260305_010203.wav", _at(2026, 3, 5, 1, 2, 3)),
        # Digits after the date that are no time of day (a serial number) leave the date.
        ("rec_20260305_2401.wav", _at(2026, 3, 5)),
        ("rec_20260305_7001.wav", _at(2026, 3, 5)),
        ("pump_20260305_1460.wav", _at(2026, 3, 5)),
        # Digits that can be a time of day are read as one: the name cannot say that a serial number was meant.
        ("rec_20260305_0001.wav", _at(2026, 3, 5, 0, 1)),
        # Not a date (month 13), then one that is.
        ("id20261305_20260305.wav", _at(2026, 3, 5)),
    ],
)
def test_the_first_date_in_the_name_is_the_recording_s_time(name: str, expected: float) -> None:
    assert time_in_name(name) == expected


@pytest.mark.parametrize("name", ["take1.wav", "serial123456789012.wav", "20261305.wav", "19690101.wav", ""])
def test_a_name_without_a_real_date_has_no_time(name: str) -> None:
    assert time_in_name(name) is None


def test_the_time_does_not_depend_on_the_machine_s_zone(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("TZ", "Asia/Tokyo")
    assert time_in_name("a_20260305_000000.wav") == _at(2026, 3, 5)
