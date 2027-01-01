"""A region of a recording as the WAV it is exported to, made a piece at a time.

What libsndfile writes of the samples handed to it in pieces is, byte for byte, what it writes of them at once
(``test_wav_pieces.py``), so a region of any length is written without being held whole. It writes the header first,
then the samples one after another, and the header again at the end (the sizes, and a float WAV's peaks).
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import BinaryIO, cast

import numpy as np
import soundfile as sf
import wandas as wd

from services.analyzer import channels_first
from services.backend_errors import InputError

#: The samples of a piece, in bytes of the file: what is read from the recording and handed on at once.
PIECE_BYTES = 8 * 1024 * 1024
#: A WAV's sizes are 32-bit numbers. The header's room besides the samples: a float WAV's has a peak a channel in it.
MAX_WAV_BYTES = 2**32 - 1


def sample_bytes(subtype: str) -> int:
    return 2 if subtype == "PCM_16" else 4


def wav_bytes_at_most(frames: int, channels: int, subtype: str) -> int:
    """The samples, and at most this much header."""
    return (frames * sample_bytes(subtype) + 8) * channels + 128


def region_pieces(frame: wd.ChannelFrame, start: int, end: int, subtype: str) -> Iterator[np.ndarray]:
    """The samples ``[start, end)``, frames x channels, about PIECE_BYTES of the file at a time."""
    channels = int(frame.n_channels)
    step = max(1, PIECE_BYTES // (channels * sample_bytes(subtype)))
    for first in range(start, end, step):
        after = min(end, first + step)
        yield channels_first(frame[:, first:after].data, channels, after - first).T


class _Written:
    """The file libsndfile believes it writes: what it wrote where, until it is taken."""

    def __init__(self) -> None:
        self._at = self._size = 0
        self._writes: list[tuple[int, bytearray]] = []

    def write(self, data: bytes | memoryview) -> int:
        part = bytes(data)
        last = self._writes[-1] if self._writes else None
        if last is not None and last[0] + len(last[1]) == self._at:
            last[1].extend(part)
        else:
            self._writes.append((self._at, bytearray(part)))
        self._at += len(part)
        self._size = max(self._size, self._at)
        return len(part)

    def seek(self, offset: int, whence: int = 0) -> int:
        self._at = offset + (0 if whence == 0 else self._at if whence == 1 else self._size)
        return self._at

    def tell(self) -> int:
        return self._at

    def take(self) -> list[tuple[int, bytearray]]:
        taken, self._writes = self._writes, []
        return taken


class WavPieces:
    """The WAV of ``[start, end)``: each ``next_writes`` is the next of its bytes, as (position, bytes)."""

    def __init__(self, frame: wd.ChannelFrame, start: int, end: int, rate: int, subtype: str) -> None:
        if wav_bytes_at_most(end - start, int(frame.n_channels), subtype) > MAX_WAV_BYTES:
            raise InputError("The region is longer than a WAV file can hold (4 GiB); choose a shorter one")
        self._file = _Written()
        self._pieces = region_pieces(frame, start, end, subtype)
        self._frames, self._done = end - start, 0
        self._sound = sf.SoundFile(
            cast(BinaryIO, self._file),
            "w",
            samplerate=rate,
            channels=int(frame.n_channels),
            format="WAV",
            subtype=subtype,
        )
        self.ended = False

    @property
    def share(self) -> float:
        return self._done / self._frames

    def next_writes(self) -> list[tuple[int, bytearray]]:
        piece = next(self._pieces, None)
        if piece is not None:
            self._sound.write(piece)
            self._done += len(piece)
        if self._done >= self._frames and not self.ended:
            self._sound.close()
            self.ended = True
        return self._file.take()
