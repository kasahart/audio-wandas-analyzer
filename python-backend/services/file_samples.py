"""The samples of a long recording left in its file: an outline of them is kept, and a range is read when it is asked.

A recording opened on its file (``AnalysisEngine.get_file``: a long WAV, AIFF or FLAC) is a wandas frame that reads the
file again for each part taken of it. A Tracks row's waveform is drawn, ranged and read from ``FileSamples``, which
stands where the array of every sample stood (tracks_answers.SignalData, figures.answers.SignalAnswer): it answers the
same numbers, from an outline (each block's lowest and highest sample, and where they are) where that is enough, and
from the file for the rest. Nothing it answers is an average or an estimate.
"""

from __future__ import annotations

import itertools
import threading
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

import numpy as np

from frames.analysis_spec import SAMPLE_BLOCK

#: Samples (a channel) read from the file at a time for a small range: a pointer's next read is mostly in it already.
#: Fewer of a recording with many channels (``RecordingFile.chunk``), so that the budget below holds eight chunks.
CHUNK_SAMPLES = 1 << 17

#: What the chunks read last may take together, of every recording.
CHUNKS_BUDGET_BYTES = 32 * 1024 * 1024

#: Reads one stretch of every channel: channels × samples.
Read = Callable[[int, int], np.ndarray]


class _Chunks:
    """The chunks read last, of every recording, the least recently used let go first."""

    def __init__(self, budget: int) -> None:
        self._budget = budget
        self._items: OrderedDict[tuple[int, int], np.ndarray] = OrderedDict()
        self._bytes = 0
        self._lock = threading.Lock()

    def get(self, key: tuple[int, int]) -> np.ndarray | None:
        with self._lock:
            found = self._items.get(key)
            if found is not None:
                self._items.move_to_end(key)
            return found

    def put(self, key: tuple[int, int], chunk: np.ndarray) -> None:
        with self._lock:
            if key in self._items:
                return
            self._items[key] = chunk
            self._bytes += chunk.nbytes
            while self._bytes > self._budget and self._items:
                self._bytes -= self._items.popitem(last=False)[1].nbytes


_CHUNKS = _Chunks(CHUNKS_BUDGET_BYTES)
_RECORDINGS = itertools.count(1)


class RecordingFile:
    """One recording's samples in its file, shared by its channels. ``read`` answers a stretch of all of them, and
    raises where the file is no longer the one opened; ``changed`` says so beforehand."""

    def __init__(self, read: Read, count: int, changed: Callable[[], bool], sample_bytes: int) -> None:
        """``sample_bytes``: what one sample of every channel takes together."""
        self._read = read
        self.count = count
        self.chunk = min(CHUNK_SAMPLES, max(SAMPLE_BLOCK, CHUNKS_BUDGET_BYTES // 8 // sample_bytes))
        self.changed = changed
        self._id = next(_RECORDINGS)

    def samples(self, channel: int, first: int, after: int) -> np.ndarray:
        """The channel's samples ``first`` … ``after`` (not in)."""
        chunk = self.chunk
        low, high = first // chunk, (after - 1) // chunk + 1
        if after - first > 4 * chunk:
            # A long stretch is asked once (a picture of it): it would only push the chunks out.
            return np.array(self._read(first, after)[channel])
        parts = [_CHUNKS.get((self._id, at)) for at in range(low, high)]
        if any(part is None for part in parts):
            read = self._read(low * chunk, min(self.count, high * chunk))
            parts = [np.array(read[:, begin : begin + chunk]) for begin in range(0, read.shape[1], chunk)]
            for at, part in zip(range(low, high), parts, strict=True):
                _CHUNKS.put((self._id, at), part)
        rows = [part[channel] for part in parts if part is not None]
        whole = rows[0] if len(rows) == 1 else np.concatenate(rows)
        return whole[first - low * chunk : after - low * chunk]


def _outline_type(dtype: np.dtype) -> np.dtype:
    #: ``lowest_at``, ``highest_at``: the sample's place in its block (the first of equal ones).
    return np.dtype([("lowest", dtype), ("highest", dtype), ("lowest_at", np.uint16), ("highest_at", np.uint16)])


class OutlineMaker:
    """Makes one channel's outline from its samples, handed in order in parts of any length."""

    def __init__(self, count: int, dtype: np.dtype) -> None:
        self._outline = np.empty(-(-count // SAMPLE_BLOCK), dtype=_outline_type(dtype))
        self._made = 0
        self._rest = np.empty(0, dtype=dtype)

    def add(self, samples: np.ndarray) -> None:
        held = np.concatenate([self._rest, samples]) if self._rest.size else samples
        whole = held.size // SAMPLE_BLOCK
        self._put(held[: whole * SAMPLE_BLOCK], whole)
        self._rest = np.array(held[whole * SAMPLE_BLOCK :])

    def _put(self, samples: np.ndarray, blocks: int) -> None:
        if not blocks:
            return
        table = samples.reshape(blocks, -1)
        made, rows = self._outline[self._made : self._made + blocks], np.arange(blocks)
        lowest, highest = table.argmin(axis=1), table.argmax(axis=1)
        made["lowest"], made["highest"] = table[rows, lowest], table[rows, highest]
        made["lowest_at"], made["highest_at"] = lowest, highest
        self._made += blocks

    def done(self) -> np.ndarray:
        self._put(self._rest, 1 if self._rest.size else 0)
        return self._outline


class FileSamples:
    """One channel's samples, in its file (``recording``) and outlined (``outline``). It is indexed as the array of
    them is; ``np.asarray`` of it reads the whole recording."""

    ndim = 1

    def __init__(self, recording: RecordingFile, channel: int, outline: np.ndarray) -> None:
        self.recording = recording
        self.channel = channel
        self.outline = outline
        self.dtype: np.dtype = outline.dtype["lowest"]
        self.size = recording.count
        self.shape = (self.size,)

    @property
    def nbytes(self) -> int:
        """What it takes of memory: its outline."""
        return int(self.outline.nbytes)

    def with_outline(self, outline: np.ndarray) -> FileSamples:
        return FileSamples(self.recording, self.channel, outline)

    def __len__(self) -> int:
        return self.size

    def __getitem__(self, at: Any) -> Any:
        if isinstance(at, slice):
            first, after, step = at.indices(self.size)
            if step != 1:
                raise IndexError("the samples of a file are read in order")
            if after <= first:
                return np.empty(0, dtype=self.dtype)
            return self.recording.samples(self.channel, first, after)
        if isinstance(at, (int, np.integer)):
            index = int(at) + (self.size if at < 0 else 0)
            if not 0 <= index < self.size:
                raise IndexError(f"sample {int(at)} is not one of {self.size}")
            return self.recording.samples(self.channel, index, index + 1)[0]
        return self._at(np.asarray(at, dtype=np.int64))

    def _at(self, places: np.ndarray) -> np.ndarray:
        """The samples at ``places``: a block's extremes from the outline, the others from the file."""
        found = np.empty(places.size, dtype=self.dtype)
        blocks, within = np.divmod(places, SAMPLE_BLOCK)
        rows = self.outline[blocks]
        lowest, highest = rows["lowest_at"] == within, rows["highest_at"] == within
        found[highest] = rows["highest"][highest]
        found[lowest] = rows["lowest"][lowest]
        others = np.flatnonzero(~(lowest | highest))
        size = self.recording.chunk
        chunks = places[others] // size
        for chunk in np.unique(chunks):
            of = others[chunks == chunk]
            first = int(chunk) * size
            samples = self.recording.samples(self.channel, first, min(self.size, first + size))
            found[of] = samples[places[of] - first]
        return found

    def __array__(self, dtype: Any = None, copy: bool | None = None) -> np.ndarray:
        if copy is False:
            raise ValueError("the samples are in their file: an array of them is a copy")
        whole = self[:]
        return whole if dtype is None else whole.astype(dtype, copy=False)
