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
callback never waits on a disk. A note beside that file says what it holds (``_Note``), so a take whose process ended
under it is stopped and saved by the next process, as if it were its own. The backend's request pipe is not the
process's standard input any more (``backend_server._request_stream``), so PortAudio's thread cannot hang on it on
Windows.
"""

from __future__ import annotations

import contextlib
import importlib
import json
import math
import os
import queue
import stat
import sys
import tempfile
import threading
import time
import uuid
from collections.abc import Callable
from pathlib import Path
from types import ModuleType
from typing import Any, BinaryIO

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
# running take. Without a note nothing says how to read it, so it is removed.
_STALE_RAW_SECONDS = 600
# Windows lets go of an ended process's locks and files a moment after it ended.
_LET_GO_SECONDS = 2.0
# Past any note's text: Windows refuses to read a byte another process holds.
_HELD_BYTE = 1 << 20


# The raw files of this process's own takes, from when each note is held until it is removed. Their notes are not opened
# again: the locks of POSIX are the process's, so a second handle would get one, and closing it lets go of them all.
_OWN: set[Path] = set()


def _hold(note: BinaryIO) -> bool:
    """Holds a take's note for this process, until it is closed or the process ends however it ends; False when
    another process holds it."""
    try:
        if sys.platform == "win32":
            import msvcrt

            note.seek(_HELD_BYTE)
            msvcrt.locking(note.fileno(), msvcrt.LK_NBLCK, 1)
        else:
            import fcntl

            fcntl.lockf(note, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except OSError:
        return False
    return True


def _remove(path: Path) -> None:
    """Removes a take's file, trying again for a moment: Windows refuses while another program has it open (its ended
    process, a virus scan). One held for longer stays, and the take is saved or dropped all the same: what is left in
    the temporary folder goes at a later Record (``remove_stale_raw_files``)."""
    until = time.monotonic() + _LET_GO_SECONDS
    while True:
        try:
            path.unlink(missing_ok=True)
            return
        except PermissionError as error:
            if time.monotonic() > until:
                print(f"[recorder] a temporary file stays for now: {error}", file=sys.stderr)
                return
        time.sleep(0.05)


def _own_file(path: Path) -> bool:
    """A plain file of this user's: the temporary folder may be shared with others."""
    found = path.lstat()
    return stat.S_ISREG(found.st_mode) and (sys.platform == "win32" or found.st_uid == os.getuid())


class _Note:
    """What a take's raw file holds, beside it as ``<raw>.json``, held by the process that records it."""

    def __init__(self, file: BinaryIO, raw: Path, take_id: str, rate: int, channels: int, started: float) -> None:
        self.file, self.raw = file, raw
        self.take_id, self.rate, self.channels, self.started = take_id, rate, channels, started

    @staticmethod
    def path(raw: Path) -> Path:
        return raw.with_suffix(".json")

    @classmethod
    def write(cls, raw: Path, take_id: str, rate: int, channels: int) -> _Note:
        file = open(cls.path(raw), "x+b", opener=lambda name, flags: os.open(name, flags, 0o600))  # noqa: SIM115
        note = cls(file, raw, take_id, rate, channels, time.time())
        try:
            # Held before it can be read: another process takes a note that nobody holds for one that was left. (Where
            # the disk has no locks the other process gets none either, and takes nothing.)
            _hold(file)
            _OWN.add(raw)
            said = {"takeId": take_id, "rate": rate, "channels": channels, "started": note.started}
            file.seek(0)
            file.write(json.dumps(said).encode())
            file.flush()
        except OSError:
            note.remove()
            raise
        return note

    @staticmethod
    def _said(file: BinaryIO) -> tuple[str, int, int, float] | None:
        """A note's take id, rate, channels and start; None when it does not say how to read the raw file."""
        try:
            said = json.loads(file.read())
            take_id, rate, channels = str(said["takeId"]), int(said["rate"]), int(said["channels"])
            started = float(said["started"])
        except (ValueError, KeyError, TypeError):
            return None
        return (take_id, rate, channels, started) if rate > 0 and 0 < channels <= MAX_CHANNELS else None

    @classmethod
    def readable(cls, raw: Path) -> bool:
        try:
            with cls.path(raw).open("rb") as file:
                return cls._said(file) is not None
        except FileNotFoundError:
            return False

    @classmethod
    def of_ended_process(cls, raw: Path) -> _Note | None:
        """The note of a raw file whose process is gone, now held by this one; None while its process runs (or it is
        this one), or when there is no note to read."""
        if raw in _OWN:
            return None
        try:
            if not (_own_file(raw) and _own_file(cls.path(raw))):
                return None
            file = open(cls.path(raw), "r+b")  # noqa: SIM115
        except OSError:
            return None
        try:
            if (said := cls._said(file)) is not None and _hold(file):
                return cls(file, raw, *said)
        except OSError:
            pass
        file.close()
        return None

    @classmethod
    def exists(cls, take_id: str) -> bool:
        """Whether a raw file is there for ``take_id``, whoever holds its note."""
        for raw in _raw_files():
            try:
                with cls.path(raw).open("rb") as file:
                    if (said := cls._said(file)) is not None and said[0] == take_id:
                        return True
            except OSError:
                continue
        return False

    def leave(self) -> None:
        """Lets go of the take without removing it, as when its process ends."""
        self.file.close()
        _OWN.discard(self.raw)

    def remove(self) -> None:
        try:
            # Emptied first: a note that cannot be removed yet must not offer the take again.
            with contextlib.suppress(OSError):
                self.file.truncate(0)
            self.file.close()
        finally:
            _remove(self.path(self.raw))
            _OWN.discard(self.raw)


def _raw_files(folder: str | None = None) -> list[Path]:
    return sorted(Path(folder or tempfile.gettempdir()).glob(f"{_RAW_PREFIX}*.f32"))


def remove_stale_raw_files(folder: str | None = None, now: float | None = None) -> int:
    """Removes the raw files nothing can be saved of (no note beside them that says how to read them), and the notes
    left without a raw file; how many raw files were removed."""
    removed = 0
    moment = time.time() if now is None else now
    for raw in _raw_files(folder):
        try:
            if raw in _OWN or moment - raw.stat().st_mtime <= _STALE_RAW_SECONDS or _Note.readable(raw):
                continue
            raw.unlink()
            _Note.path(raw).unlink(missing_ok=True)
            removed += 1
        except OSError:
            continue
    for note in Path(folder or tempfile.gettempdir()).glob(f"{_RAW_PREFIX}*.json"):
        try:
            if not note.with_suffix(".f32").exists() and moment - note.stat().st_mtime > _STALE_RAW_SECONDS:
                note.unlink()
        except OSError:
            continue
    return removed


def _whole_frames(raw: Any, channels: int) -> int:
    """The whole frames a raw file holds: its writing may have ended within one."""
    return os.fstat(raw.fileno()).st_size // (4 * channels)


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
        # Unbuffered: what a full disk refused is not kept back and tried again, so the file still reads and closes.
        self.raw = tempfile.NamedTemporaryFile(buffering=0, prefix=_RAW_PREFIX, suffix=".f32", delete=False)  # noqa: SIM115
        try:
            self.note = _Note.write(Path(self.raw.name), self.take_id, rate, channels)
        except OSError:
            self.raw.close()
            _remove(Path(self.raw.name))
            raise
        self.writer = threading.Thread(target=self._write, name="awa-recording", daemon=True)
        self.writer.start()

    def _write(self) -> None:
        while (block := self.blocks.get()) is not None:
            if self.failure is not None:
                continue
            try:
                left = memoryview(np.ascontiguousarray(block, dtype="<f4").tobytes())
                while left:
                    left = left[self.raw.write(left) :]  # a disk about to be full takes a part
            except OSError as error:
                with self.lock:
                    self.failure = error.strerror or str(error) or type(error).__name__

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
            try:
                self.stream.stop()
            finally:
                self.stream.close()
        finally:
            self.blocks.put(None)
            self.writer.join()
            if self.failure is not None:
                self.frames = _whole_frames(self.raw, self.channels)

    def discard_raw(self) -> None:
        live_answers.let_go(self.take_id)
        try:
            self.raw.close()  # may fail on a full disk, flushing what was buffered: the file still goes
        finally:
            _remove(Path(self.raw.name))
            self.note.remove()


class _LeftTake:
    """A take whose process ended while it was made: what reached its raw file, stopped, to be saved or dropped."""

    def __init__(self, note: _Note) -> None:
        self.note = note
        self.take_id, self.rate, self.channels = note.take_id, note.rate, note.channels
        self.raw = open(note.raw, "rb")  # noqa: SIM115
        _OWN.add(note.raw)
        self.lock = threading.Lock()
        self.frames = _whole_frames(self.raw, self.channels)
        self.overflows = 0
        self.failure: str | None = None
        self.ended = True

    def close(self) -> None:
        pass

    def discard_raw(self) -> None:
        self.raw.close()
        _remove(self.note.raw)
        self.note.remove()


class Recorder:
    """At most one take at a time, for the one backend process."""

    def __init__(self, load: Callable[[], ModuleType] = _import_sounddevice) -> None:
        self._load = load
        self._take: _Take | _LeftTake | None = None
        self._lock = threading.Lock()

    def _sounddevice(self) -> ModuleType:
        missing = missing_package(self._load)
        if missing is not None:
            raise InputError(f"recording needs {missing}")
        return self._load()

    def left(self) -> list[dict[str, object]]:
        """The takes whose process ended while they were made and that nobody saved: ``stop`` saves one by its id."""
        listed: list[dict[str, object]] = []
        with self._lock:
            for raw in _raw_files():
                if (note := _Note.of_ended_process(raw)) is None:
                    continue
                note.file.close()
                listed.append(
                    {
                        "takeId": note.take_id,
                        "rate": note.rate,
                        "channels": note.channels,
                        "startedMs": int(note.started * 1000),
                    }
                )
        return listed

    def inputs(self) -> dict[str, object]:
        left = self.left()
        missing = missing_package(self._load)
        if missing is not None:
            return {"missing": missing, "inputs": [], **({"left": left} if left else {})}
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
        return {
            "inputs": listed,
            **({"defaultId": default_id} if default_id else {}),
            **({"left": left} if left else {}),
        }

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

        A ``path`` that cannot be written is told in ``notWritten`` (why), and the take waits on for another one: the
        only copy of what was recorded is never dropped for that (issue #1228).

        A take cut short, because its temporary file could not be written any more, is saved as far as it was, and
        ``cut`` says why. One whose process ended while it was made is saved the same way.
        """
        with self._lock:
            take = self._current_or_left(take_id)
            if path is not None:
                self._take = None
        saved = False
        try:
            try:
                take.close()
            except Exception as error:  # an input that is gone cannot be stopped; what it sent is in the raw file
                print(f"[recorder] the input did not stop: {error}", file=sys.stderr)
            with take.lock:
                frames, overflows, failure = min(take.frames, max_frames), take.overflows, take.failure
            answer: dict[str, object] = {"frames": frames, "overflows": overflows}
            if failure is not None:
                answer["cut"] = failure
            if path is not None and frames:
                try:
                    self._save(take, Path(path), frames, overwrite=overwrite)
                except OSError as error:
                    return {**answer, "notWritten": error.strerror or str(error) or type(error).__name__}
            saved = path is not None
            return answer
        finally:
            if saved:
                take.discard_raw()
            elif path is not None:
                with self._lock:
                    if self._take is None:
                        self._take = take
                    else:  # another take began meanwhile: the next Record finds this one
                        live_answers.let_go(take.take_id)
                        take.raw.close()
                        take.note.leave()

    @staticmethod
    def _save(take: _Take | _LeftTake, target: Path, frames: int, *, overwrite: bool) -> None:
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
                _remove(written)
            raise

    def cancel(self, take_id: str | None = None) -> dict[str, object]:
        """Drops the take named ``take_id`` (any take when None, as on reset); another take is left running."""
        with self._lock:
            take = self._take
            if take is None or (take_id is not None and take.take_id != take_id):
                left = None if take_id is None else self._left_take_let_go(take_id)
                if left is not None:
                    left.discard_raw()
                return {"cancelled": left is not None}
            self._take = None
        self._drop(take)
        return {"cancelled": True}

    def _current(self, take_id: str) -> _Take:
        take = self._take
        if not isinstance(take, _Take) or take.take_id != take_id:
            raise InputError("no recording is running")
        return take

    def _current_or_left(self, take_id: str) -> _Take | _LeftTake:
        """The take ``take_id``: this process's, or one its own process left, which is this one's from now on."""
        if self._take is not None and self._take.take_id == take_id:
            return self._take
        take = None if self._take is not None else self._left_take_let_go(take_id)
        if take is None:
            raise InputError("no recording is running")
        self._take = take
        return take

    def _left_take_let_go(self, take_id: str) -> _LeftTake | None:
        """``_left_take``, waiting a moment for the locks of a process that has just died (``_LET_GO_SECONDS``)."""
        until = time.monotonic() + _LET_GO_SECONDS
        while (take := self._left_take(take_id)) is None:
            if time.monotonic() > until or not _Note.exists(take_id):
                return None
            time.sleep(0.05)
        return take

    def _left_take(self, take_id: str) -> _LeftTake | None:
        for raw in _raw_files():
            if (note := _Note.of_ended_process(raw)) is None:
                continue
            if note.take_id == take_id:
                return _LeftTake(note)
            note.file.close()
        return None

    @staticmethod
    def _drop(take: _Take | _LeftTake) -> None:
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
