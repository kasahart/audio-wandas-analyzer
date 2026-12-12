"""Recording from a microphone in the VS Code version (the webview is given no microphone there).

The panel's recording bar and every rule of a take live in the webview (``recordingSession.ts``); this is only the
VS Code version's input, behind the ``record-*`` commands: list the inputs, open one at its own sample rate with no
processing, report what arrived (frames and the peak since the last ask, for the bar's meter), and keep the take as
a 32-bit float WAV (``recording_wav.py``) or drop it.

Recording is input, not an analysis: nothing here is a numeric answer, and wandas is not involved until the file is
opened like any other. python-sounddevice (PortAudio) is optional: analysis never needs it, so ``inputs()`` says
what is missing instead of failing, and the host offers to install it.

PortAudio calls ``_callback`` on its own thread: it only copies the block onto a queue and counts it. A thread of
our own ("awa-recording") writes the blocks to a temporary file, so a long take is not held in memory and the
callback never waits on a disk. The backend's request pipe is not the process's standard input any more
(``backend_server._request_stream``), so PortAudio's thread cannot hang on it on Windows.
"""

from __future__ import annotations

import importlib
import math
import os
import queue
import tempfile
import threading
import time
import uuid
from collections.abc import Callable
from pathlib import Path
from types import ModuleType
from typing import Any

import numpy as np

from services import live_answers
from services.backend_errors import InputError
from services.recording_wav import write_float_wav

# As many as the bar's meter and the strip lay out a row each for (a multichannel interface's first eight inputs).
MAX_CHANNELS = 8


def _dbfs(peak: float) -> float | None:
    """A peak as dBFS for the meter; silence is None."""
    return 20 * math.log10(peak) if peak > 0 else None


def _import_sounddevice() -> ModuleType:
    importlib.invalidate_caches()  # installed while the backend runs: look again
    return importlib.import_module("sounddevice")


def missing_package(load: Callable[[], ModuleType] = _import_sounddevice) -> str | None:
    """'sounddevice' when the package is not installed, 'portaudio' when it is but the PortAudio library is not
    (Ubuntu: ``sudo apt install libportaudio2``), else None."""
    try:
        load()
    except ImportError:
        return "sounddevice"
    except OSError:
        return "portaudio"
    return None


def _device_id(device: dict[str, Any], hostapis: Any) -> str:
    # By name, not index: PortAudio renumbers the devices when one is plugged in or out.
    hostapi = hostapis[device["hostapi"]]["name"] if hostapis is not None else ""
    return f"{hostapi}/{device['name']}"


def _default_input(sd: ModuleType) -> int | None:
    """The default input device's index: sounddevice's ``default.device`` is an input/output pair (indexable, not a
    tuple), or one number when set to one; PortAudio says -1 when there is none."""
    device = sd.default.device
    try:
        index = device[0]
    except TypeError:
        index = device
    return int(index) if index is not None and int(index) >= 0 else None


_RAW_PREFIX = "awa-recording-"
# A take's raw file is written every block (a fraction of a second); one left untouched this long belongs to no
# running take: a backend that was killed mid-take (a restart, VS Code closing) never got to remove it.
_STALE_RAW_SECONDS = 600


def remove_stale_raw_files(folder: str | None = None, now: float | None = None) -> int:
    """Removes the raw files of takes whose backend is gone; how many were removed."""
    removed = 0
    moment = time.time() if now is None else now
    for raw in Path(folder or tempfile.gettempdir()).glob(f"{_RAW_PREFIX}*.f32"):
        try:
            if moment - raw.stat().st_mtime > _STALE_RAW_SECONDS:
                raw.unlink()
                removed += 1
        except OSError:
            continue
    return removed


class _Take:
    def __init__(self, stream: Any, rate: int, channels: int, input_id: str) -> None:
        # Every step after start names its take: a step meant for an earlier one never reaches this one.
        self.take_id = uuid.uuid4().hex[:12]
        self.stream = stream
        self.rate = rate
        self.channels = channels
        self.input_id = input_id
        self.blocks: queue.Queue[np.ndarray | None] = queue.Queue()
        self.lock = threading.Lock()
        self.frames = 0
        # The largest |sample| of each channel since the last ask (status), for the bar's meter.
        self.peaks = np.zeros(channels)
        # Blocks PortAudio dropped because they were not taken in time (input_overflow): gaps in the take.
        self.overflows = 0
        # Why the raw file could not be written (a full disk): the take stops taking samples and says so.
        self.failure: str | None = None
        # The input is stopped (``stop`` without a path): the take waits for where to save it, or to be dropped.
        self.ended = False
        # The newest seconds, for the strip that shows the take while it is made (live_answers.py).
        self.window = live_answers.LiveWindow(rate, channels)
        self.raw = tempfile.NamedTemporaryFile(prefix=_RAW_PREFIX, suffix=".f32", delete=False)  # noqa: SIM115
        self.writer = threading.Thread(target=self._write, name="awa-recording", daemon=True)
        self.writer.start()

    def _write(self) -> None:
        while (block := self.blocks.get()) is not None:
            if self.failure is not None:
                continue
            try:
                self.raw.write(np.ascontiguousarray(block, dtype="<f4").tobytes())
            except OSError as error:
                with self.lock:
                    self.failure = str(error) or type(error).__name__

    def callback(self, indata: np.ndarray, frames: int, _time: object, status: object) -> None:
        with self.lock:
            if self.failure is not None:
                return  # nothing more is kept once the file cannot be written; status() says why
            if getattr(status, "input_overflow", False):
                self.overflows += 1
        block = np.array(indata[:, : self.channels], dtype=np.float32, copy=True)
        peaks = np.max(np.abs(block), axis=0) if block.size else np.zeros(self.channels)
        with self.lock:
            self.frames += frames
            self.peaks = np.maximum(self.peaks, peaks)
        self.blocks.put(block)
        self.window.append(block)

    def close(self) -> None:
        """Stops the input and the writer, once; the raw file stays until ``discard_raw``."""
        if self.ended:
            return
        self.ended = True
        try:
            self.stream.stop()
        finally:
            self.stream.close()
            self.blocks.put(None)
            self.writer.join()
            self.raw.flush()

    def discard_raw(self) -> None:
        live_answers.let_go(self.take_id)
        try:
            self.raw.close()  # may fail on a full disk, flushing what was buffered: the file still goes
        finally:
            Path(self.raw.name).unlink(missing_ok=True)


class Recorder:
    """At most one take at a time, for the one backend process."""

    def __init__(self, load: Callable[[], ModuleType] = _import_sounddevice) -> None:
        self._load = load
        self._take: _Take | None = None
        self._lock = threading.Lock()

    def _sounddevice(self) -> ModuleType:
        missing = missing_package(self._load)
        if missing is not None:
            raise InputError(f"recording needs {missing}")
        return self._load()

    def inputs(self) -> dict[str, object]:
        missing = missing_package(self._load)
        if missing is not None:
            return {"missing": missing, "inputs": []}
        sd = self._load()
        hostapis = sd.query_hostapis()
        devices = [dict(device, index=index) for index, device in enumerate(sd.query_devices())]
        default_index = _default_input(sd)
        listed: list[dict[str, str]] = []
        default_id: str | None = None
        for device in devices:
            if int(device.get("max_input_channels", 0)) < 1:
                continue
            device_id = _device_id(device, hostapis)
            if any(item["id"] == device_id for item in listed):
                continue
            label = f"{device['name']} ({hostapis[device['hostapi']]['name']})"
            listed.append({"id": device_id, "label": label})
            if device["index"] == default_index:
                default_id = device_id
        return {"inputs": listed, **({"defaultId": default_id} if default_id else {})}

    def start(self, input_id: str | None) -> dict[str, object]:
        sd = self._sounddevice()
        remove_stale_raw_files()
        with self._lock:
            if self._take is not None:
                self._drop(self._take)
                self._take = None
            hostapis = sd.query_hostapis()
            devices = list(enumerate(sd.query_devices()))
            chosen = next(
                (
                    (index, device)
                    for index, device in devices
                    if input_id is not None
                    and int(device.get("max_input_channels", 0)) > 0
                    and _device_id(device, hostapis) == input_id
                ),
                None,
            )
            if chosen is None:
                # The input chosen last time is gone (unplugged): the default input instead.
                index = _default_input(sd)
                if index is None:
                    raise InputError("no microphone input was found")
                chosen = (index, sd.query_devices(index))
            index, device = chosen
            channels = max(1, min(MAX_CHANNELS, int(device["max_input_channels"])))
            rate = int(round(float(device["default_samplerate"])))
            holder: dict[str, _Take] = {}
            stream = sd.InputStream(
                device=index,
                channels=channels,
                samplerate=rate,
                dtype="float32",
                callback=lambda indata, frames, time, status: holder["take"].callback(indata, frames, time, status),
            )
            take = _Take(stream, rate, channels, _device_id(device, hostapis))
            holder["take"] = take
            try:
                stream.start()
            except Exception:
                self._drop(take)
                raise
            self._take = take
            return {"rate": rate, "channels": channels, "inputId": take.input_id, "takeId": take.take_id}

    def status(self, take_id: str) -> dict[str, object]:
        take = self._current(take_id)
        with take.lock:
            frames, peaks, failure = take.frames, take.peaks, take.failure
            take.peaks = np.zeros(take.channels)
        if failure is not None:
            raise InputError(f"the recording could not be written to a temporary file: {failure}")
        return {
            "frames": frames,
            "channels": take.channels,
            "peakDbfs": _dbfs(float(np.max(peaks))),
            "channelPeaksDbfs": [_dbfs(float(peak)) for peak in peaks],
        }

    def live(self, take_id: str) -> live_answers.LiveAnswers:
        """The answers of the take's newest seconds, for the strip under the recording bar (#874)."""
        take = self._current(take_id)
        start_frame, samples = take.window.snapshot()
        answers = live_answers.keep_live(take.take_id, start_frame, samples, take.rate)
        if take.ended and self._take is not take:
            live_answers.let_go(take.take_id)  # the take ended while this was made: nothing will ask for these
        return answers

    def stop(self, take_id: str, path: str | None, max_frames: int, *, overwrite: bool = False) -> dict[str, object]:
        """Ends the take and writes at most ``max_frames`` frames of it to ``path``.

        Without ``path`` the input is only stopped, at once: the take then waits, frozen, while the person picks where
        it goes, and a second ``stop`` with the path saves it (or ``cancel`` drops it).

        ``path`` must not exist yet, unless ``overwrite``: the person chose to replace that file in a save dialog. The
        take is then written beside it first and moved over it, so the old file stays whole until the new one is. A
        file this call created and could not finish (a full disk) is removed: no cut-short take under its name.
        """
        with self._lock:
            take = self._current(take_id)
            if path is not None:
                self._take = None
        waiting = False
        try:
            take.close()
            with take.lock:
                frames, overflows, failure = min(take.frames, max_frames), take.overflows, take.failure
            if failure is not None:
                raise InputError(f"the recording could not be written to a temporary file: {failure}")
            if path is None:
                waiting = True  # nothing written yet: the take is kept for the second stop
                return {"frames": frames, "overflows": overflows}
            if frames == 0:
                return {"frames": 0, "overflows": 0}
            target = Path(path)
            written = target.with_name(f".{target.name}.recording") if overwrite else target
            created = False
            try:
                # Read through the take's own handle, not by name: a frozen take left waiting long in a save dialog
                # looks stale to another window's cleanup (remove_stale_raw_files), and on Linux and macOS the open
                # handle still reads a file unlinked by name (Windows refuses to remove an open file).
                take.raw.seek(0)
                with written.open("wb" if overwrite else "xb") as out:
                    created = True
                    write_float_wav(out, take.raw, frames, take.channels, take.rate)
                if overwrite:
                    os.replace(written, target)
            except BaseException:
                if created:
                    written.unlink(missing_ok=True)
                raise
            return {"frames": frames, "overflows": overflows}
        finally:
            if not waiting:
                with self._lock:
                    if self._take is take:
                        self._take = None
                take.discard_raw()

    def cancel(self, take_id: str | None = None) -> dict[str, object]:
        """Drops the take named ``take_id`` (any take when None, as on reset); another take is left running."""
        with self._lock:
            take = self._take
            if take is None or (take_id is not None and take.take_id != take_id):
                return {"cancelled": False}
            self._take = None
        self._drop(take)
        return {"cancelled": True}

    def _current(self, take_id: str) -> _Take:
        take = self._take
        if take is None or take.take_id != take_id:
            raise InputError("no recording is running")
        return take

    @staticmethod
    def _drop(take: _Take) -> None:
        try:
            take.close()
        finally:
            take.discard_raw()


RECORDER = Recorder()


def reset_for_tests(load: Callable[[], ModuleType]) -> Recorder:
    """A fresh recorder on ``load`` (a stand-in sounddevice); the module's own is cancelled first."""
    global RECORDER
    RECORDER.cancel()
    RECORDER = Recorder(load)
    return RECORDER


def recorder() -> Recorder:
    return RECORDER
