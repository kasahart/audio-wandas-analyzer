"""What a recording looks like while it is being made: the waveform and spectrogram of its last seconds (#874).

The strip under the recording bar shows ``LIVE_SECONDS`` of a take, its right edge just behind the newest sample, a
new picture a few times a second. Its two lanes are a Tracks row's (charts/trackRow.ts): this file keeps the same
two answers a row is drawn from (tracks_answers.py: each channel's samples, and the levels of its STFT made by
wandas), of the window's samples, under keys the figure service finds. Nothing here is drawn or picked.

- ``LiveWindow`` holds the newest samples as they arrive (PortAudio's thread in VS Code, the page's blocks in the
  browser version), at most ``LIVE_HELD_SECONDS`` of them: what the strip can show, never the take (the take is the raw
  file, recorder.py).
- ``keep_live`` keeps one snapshot's answers. The STFT's settings are those a Tracks row picks for a recording
  ``LIVE_HELD_SECONDS`` long (analyzer.resolve_stft_params), whatever has arrived yet, so the strip's picture does not
  change its settings as it fills; once full, the picture is the one a row draws of the same seconds saved as a
  file (test_live_answers.py holds that). Times are the take's: the window starts ``start`` seconds into it.
- Each snapshot's answers are kept under new keys; the owner's answers older than the last two are let go at once
  (the store would let them go anyway, but only after the answers of the open files).
"""

from __future__ import annotations

import threading
from dataclasses import dataclass, field
from typing import TypedDict

import numpy as np

from services.answer_store import STORE

#: How much of the take the strip shows (s): the newest.
LIVE_SECONDS = 10.0
#: How much of the take a snapshot holds (s): the seconds shown and a little before them. The strip's right edge moves
#: on smoothly a little behind the newest sample (recordingLiveFigure.ts LIVE_LAG_SECONDS), so its left edge is
#: that much before the newest ``LIVE_SECONDS``: the picture must hold sound there too.
LIVE_HELD_SECONDS = LIVE_SECONDS + 2.0
#: The unit of an uncalibrated recording's samples, as wandas names a WAV file's (dBFS levels).
_FILE_UNIT = "FS"
#: Snapshots of one owner whose answers stay kept: the one drawn and the one on its way.
_KEPT_SNAPSHOTS = 2


class LiveChannel(TypedDict, total=False):
    signal: str
    image: str


class LiveAnswers(TypedDict):
    #: The window's first and last instant, s into the take.
    fromSeconds: float
    toSeconds: float
    windowSeconds: float
    channels: list[LiveChannel]


class LiveWindow:
    """The newest ``seconds`` of a take's samples, channels first. ``append`` is called from the input's thread."""

    def __init__(self, rate: int, channels: int, seconds: float = LIVE_HELD_SECONDS) -> None:
        self.rate = rate
        self.size = max(1, int(round(seconds * rate)))
        self._ring = np.zeros((channels, self.size), dtype=np.float32)
        self._total = 0
        self._lock = threading.Lock()

    def append(self, block: np.ndarray) -> None:
        """``block``: frames × channels, as the input delivers them."""
        frames = int(block.shape[0])
        if frames == 0:
            return
        data = np.asarray(block, dtype=np.float32).T
        if frames > self.size:
            data, skipped = data[:, -self.size :], frames - self.size
        else:
            skipped = 0
        with self._lock:
            at = (self._total + skipped) % self.size
            first = min(self.size - at, data.shape[1])
            self._ring[:, at : at + first] = data[:, :first]
            if first < data.shape[1]:
                self._ring[:, : data.shape[1] - first] = data[:, first:]
            self._total += frames

    def snapshot(self) -> tuple[int, np.ndarray]:
        """The frame of the take the window starts at, and its samples (a copy, channels × frames, oldest first)."""
        with self._lock:
            total = self._total
            count = min(total, self.size)
            at = total % self.size
            if count < self.size:
                samples = self._ring[:, :count].copy()
            else:
                samples = np.concatenate((self._ring[:, at:], self._ring[:, :at]), axis=1)
        return total - count, samples


@dataclass
class _Owner:
    snapshots: list[list[str]] = field(default_factory=list)


_OWNERS: dict[str, _Owner] = {}
_OWNERS_LOCK = threading.Lock()


# A take of more channels shows each channel's waveform only: a row of eight spectrograms would cover the page,
# and its STFT would make the strip's pictures four times slower (recordingLiveFigure.ts lays the rows out alike).
LIVE_SPECTROGRAM_CHANNELS = 2


def keep_live(owner: str, start_frame: int, samples: np.ndarray, rate: int) -> LiveAnswers:
    """Keeps the answers of one snapshot of ``owner``'s window (``samples``: channels × frames, the first one
    ``start_frame`` frames into the take) and names them."""
    channels, count = int(samples.shape[0]), int(samples.shape[1])
    start = start_frame / rate
    answers: LiveAnswers = {
        "fromSeconds": start,
        "toSeconds": start + count / rate,
        "windowSeconds": LIVE_SECONDS,
        "channels": [],
    }
    if count == 0:
        return answers
    # Imported here: the recorder holds the window and loads with the backend; wandas is needed once a picture is asked.
    import wandas as wd

    from frames.level_spread import level_spread
    from services.analysis_engine import column_span, compute_spectrogram
    from services.analyzer import resolve_stft_params, spectrogram_frame_centers
    from services.stage_combine import _channel_identity
    from services.tracks_answers import answer_key, keep_track_image, keep_track_signal, level_extent

    frame = wd.ChannelFrame.from_numpy(samples, sampling_rate=rate, ch_units=_FILE_UNIT)
    identities = [_channel_identity(channel) for channel in frame.channels]
    n_fft, hop, window = resolve_stft_params(int(round(LIVE_HELD_SECONDS * rate)), None)
    levels: np.ndarray | None = None
    centres: np.ndarray | None = None
    freqs: np.ndarray | None = None
    # SciPy's padded STFT needs at least half a window of samples: the first moments of a take show the waveform alone.
    if count >= n_fft // 2 and channels <= LIVE_SPECTROGRAM_CHANNELS:
        stft = compute_spectrogram(frame, n_fft, hop, window)
        levels = np.asarray(stft.dB)
        levels = levels[np.newaxis] if levels.ndim == 2 else levels
        freqs = np.asarray(stft.freqs, dtype=np.float64)
        found = spectrogram_frame_centers(stft)
        centres = (found if found is not None else np.arange(stft.n_frames) * hop / rate) + start
    made: list[str] = []
    for index in range(channels):
        channel: LiveChannel = {}
        signal_key = answer_key("live-signal", owner, start_frame, count, index)
        if keep_track_signal(signal_key, float(rate), samples[index].copy(), identities[index], _FILE_UNIT, start):
            channel["signal"] = signal_key
            made.append(signal_key)
        if levels is not None and centres is not None and freqs is not None:
            image_key = answer_key("live-image", owner, start_frame, count, index, n_fft, hop, window)
            kept = keep_track_image(
                image_key,
                centres,
                freqs,
                levels[index],
                identities[index],
                "linear",
                count / rate,
                level_extent(levels[index]),
                start,
                level_spread(levels[index], identities[index][1]),
                column_span(n_fft, hop, rate),
            )
            if kept:
                channel["image"] = image_key
                made.append(image_key)
        answers["channels"].append(channel)
    _remember(owner, made)
    return answers


def _remember(owner: str, keys: list[str]) -> None:
    with _OWNERS_LOCK:
        held = _OWNERS.setdefault(owner, _Owner())
        held.snapshots.append(keys)
        old = held.snapshots[:-_KEPT_SNAPSHOTS]
        del held.snapshots[:-_KEPT_SNAPSHOTS]
    for keys_of in old:
        for key in keys_of:
            if not any(key in kept for kept in held.snapshots):
                STORE.drop(key)


def let_go(owner: str) -> None:
    """The take ended: its window's answers are let go."""
    with _OWNERS_LOCK:
        held = _OWNERS.pop(owner, None)
    for keys in held.snapshots if held else []:
        for key in keys:
            STORE.drop(key)
