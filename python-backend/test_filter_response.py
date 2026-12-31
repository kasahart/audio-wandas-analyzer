"""The curve of a filter step is what the step does to a sound (services/filter_response.py)."""

from __future__ import annotations

import numpy as np
import pytest
import wandas as wd

from services.backend_errors import InputError
from services.filter_response import filter_response
from transport.command_dispatch import dispatch
from transport.protocol_schema import result_violation

RATE = 16000

CASES = [
    ("highpass_filter", "high_pass_filter", {"cutoff": 500.0, "order": 4}, [500.0]),
    ("lowpass_filter", "low_pass_filter", {"cutoff": 1000.0, "order": 2}, [1000.0]),
    ("bandpass_filter", "band_pass_filter", {"low_cutoff": 300.0, "high_cutoff": 2000.0, "order": 4}, [300.0, 2000.0]),
    ("bandstop_filter", "band_stop_filter", {"low_cutoff": 300.0, "high_cutoff": 2000.0, "order": 2}, [300.0, 2000.0]),
]


@pytest.mark.parametrize(("name", "method", "params", "cutoffs"), CASES, ids=[case[0] for case in CASES])
def test_the_curve_is_the_level_the_step_leaves_of_a_tone(name, method, params, cutoffs):
    asked = [*cutoffs, 250.0, 800.0, 1500.0, 3000.0]
    curve = filter_response(f"wandas.audio.{name}", params, RATE, asked)["gainDb"]
    time = np.arange(4 * RATE) / RATE
    for hz, gain in zip(asked, curve, strict=True):
        tone = wd.from_numpy(np.sin(2 * np.pi * hz * time)[None, :], sampling_rate=RATE)
        left = getattr(tone, method)(**params).data
        # The middle of the sound: the filter's own start and end are no part of a steady tone.
        middle = np.asarray(left).ravel()[RATE : 3 * RATE]
        assert 20 * np.log10(np.sqrt(np.mean(middle**2)) * np.sqrt(2)) == pytest.approx(gain, abs=0.01), hz
    assert curve[: len(cutoffs)] == pytest.approx([20 * np.log10(0.5)] * len(cutoffs), abs=1e-6)


def test_the_command_answers_every_frequency_asked_for_with_a_finite_number():
    command = {
        "cmd": "filter-response",
        "requestId": "r",
        "operation": "wandas.audio.highpass_filter",
        "params": {"cutoff": 20, "order": 4},
        "sampleRate": RATE,
        "frequencies": [0, 20, RATE / 2],
    }
    reply = dispatch(command, None)
    assert result_violation("filter-response", reply) is None
    assert len(reply["gainDb"]) == 3
    assert np.isfinite(reply["gainDb"]).all()


@pytest.mark.parametrize(
    ("operation", "params", "frequencies"),
    [
        ("wandas.audio.highpass_filter", {"cutoff": RATE}, [100]),
        ("wandas.audio.highpass_filter", {"low_cutoff": 100}, [100]),
        ("wandas.audio.highpass_filter", {"cutoff": 100}, [RATE]),
        ("wandas.audio.normalize", {}, [100]),
    ],
)
def test_settings_that_make_no_filter_are_the_askers_mistake(operation, params, frequencies):
    with pytest.raises(InputError):
        filter_response(operation, params, RATE, frequencies)
