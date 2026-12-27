"""The VS Code version's recording file is byte for byte the browser version's (recordingWav.ts)."""

from __future__ import annotations

import hashlib
import io
import json
from pathlib import Path

import numpy as np
import soundfile as sf

from services.recording_wav import WAV_HEADER_BYTES, float_wav_bytes, write_float_wav

PARITY = Path(__file__).resolve().parents[1] / "src" / "test" / "fixtures" / "recording-wav-parity.json"
FIX = (
    "Fix: python-backend/services/recording_wav.py must write what src/webview/runtime/recording/recordingWav.ts writes"
)


def test_the_python_writer_makes_the_same_bytes_as_the_browser_writer() -> None:
    case = json.loads(PARITY.read_text(encoding="utf-8"))
    data = float_wav_bytes(np.array(case["frames"], dtype=np.float32), case["sampleRate"])
    assert len(data) == case["bytes"], FIX
    assert hashlib.sha256(data).hexdigest() == case["sha256"], (
        f"Rule: both versions record the same 32-bit float WAV (see docs/architecture.md). {FIX}"
    )


def test_a_take_streamed_from_its_raw_file_reads_back_unchanged_and_is_cut_at_its_last_frame() -> None:
    samples = np.random.default_rng(0).uniform(-1, 1, size=(1000, 2)).astype(np.float32)
    out = io.BytesIO()
    write_float_wav(out, io.BytesIO(samples.tobytes()), 600, 2, 44100)
    assert len(out.getvalue()) == WAV_HEADER_BYTES + 600 * 2 * 4
    read, rate = sf.read(io.BytesIO(out.getvalue()), dtype="float32")
    assert rate == 44100
    np.testing.assert_array_equal(read, samples[:600])
    assert out.getvalue() == float_wav_bytes(samples[:600], 44100)
