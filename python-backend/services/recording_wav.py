"""The file a microphone recording becomes in the VS Code version: the same 32-bit float WAV as the browser version.

The bytes match ``src/webview/runtime/recording/recordingWav.ts`` exactly (RIFF, a 16-byte fmt chunk of
WAVE_FORMAT_IEEE_FLOAT, the data chunk, channels interleaved), so a take is the same file whichever version
recorded it. ``src/test/fixtures/recording-wav-parity.json`` pins both writers to one digest
(``test_recording_wav.py`` and ``recordingWav.test.ts``).
"""

from __future__ import annotations

import struct
from typing import BinaryIO, Protocol

import numpy as np

WAV_HEADER_BYTES = 44
_FLOAT_BYTES = 4
_FORMAT_FLOAT = 3


class _Readable(Protocol):
    def read(self, size: int = -1, /) -> bytes: ...


def float_wav_header(frames: int, channels: int, sample_rate: int) -> bytes:
    """The 44-byte header of a float WAV holding ``frames`` frames of ``channels`` channels."""
    if channels < 1:
        raise ValueError("A recording needs at least one channel")
    data_bytes = frames * channels * _FLOAT_BYTES
    return b"".join(
        (
            b"RIFF",
            struct.pack("<I", 36 + data_bytes),
            b"WAVE",
            b"fmt ",
            struct.pack(
                "<IHHIIHH",
                16,
                _FORMAT_FLOAT,
                channels,
                sample_rate,
                sample_rate * channels * _FLOAT_BYTES,
                channels * _FLOAT_BYTES,
                32,
            ),
            b"data",
            struct.pack("<I", data_bytes),
        )
    )


def float_wav_bytes(samples: np.ndarray, sample_rate: int) -> bytes:
    """A whole float WAV of ``samples`` (frames x channels), the samples unchanged."""
    block = np.ascontiguousarray(samples, dtype="<f4")
    if block.ndim != 2:
        raise ValueError("samples are frames x channels")
    return float_wav_header(block.shape[0], block.shape[1], sample_rate) + block.tobytes()


def write_float_wav(target: BinaryIO, raw: _Readable, frames: int, channels: int, sample_rate: int) -> None:
    """Writes the header, then ``frames`` interleaved float32 frames copied from ``raw`` (a take as it arrived)."""
    target.write(float_wav_header(frames, channels, sample_rate))
    left = frames * channels * _FLOAT_BYTES
    while left > 0:
        chunk = raw.read(min(left, 1 << 20))
        if not chunk:
            raise ValueError("the recording ended before its last frame")
        target.write(chunk)
        left -= len(chunk)
