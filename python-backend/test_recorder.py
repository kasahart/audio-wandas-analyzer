"""Recording in the VS Code version (services/recorder.py) on a stand-in sounddevice: what opens, what is kept, and
that every way out releases the input."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from types import ModuleType, SimpleNamespace
from typing import Any

import numpy as np
import pytest
import soundfile as sf

from services import recorder as recorder_module
from services.backend_errors import InputError
from services.recorder import Recorder, missing_package

RATE = 48000


class _Stream:
    def __init__(self, device: int, channels: int, samplerate: int, dtype: str, callback: Any) -> None:
        self.device, self.channels, self.samplerate, self.callback = device, channels, samplerate, callback
        self.started = self.stopped = self.closed = False
        assert dtype == "float32"

    def start(self) -> None:
        self.started = True

    def stop(self) -> None:
        self.stopped = True

    def close(self) -> None:
        self.closed = True

    def feed(self, seconds: float, value: float, channels: int = 2, status: object = None) -> None:
        """PortAudio's thread delivering a block (the device may deliver more channels than asked: cut to them)."""
        frames = int(RATE * seconds)
        thread = threading.Thread(
            target=self.callback, args=(np.full((frames, channels), value, dtype=np.float32), frames, None, status)
        )
        thread.start()
        thread.join()


class _Pair:
    """sounddevice's ``default.device``: an input/output pair that is indexed, not a list or a tuple."""

    def __init__(self, input_index: int, output_index: int) -> None:
        self._pair = (input_index, output_index)

    def __getitem__(self, index: int | str) -> int:
        return self._pair[{"input": 0, "output": 1}.get(index, index) if isinstance(index, str) else index]


def _sounddevice(devices: list[dict[str, Any]] | None = None, default: int = 1) -> tuple[ModuleType, list[_Stream]]:
    streams: list[_Stream] = []
    listed = devices or [
        {"name": "Speakers", "hostapi": 0, "max_input_channels": 0, "default_samplerate": 48000.0},
        {"name": "Mic", "hostapi": 0, "max_input_channels": 2, "default_samplerate": float(RATE)},
        {"name": "Interface", "hostapi": 0, "max_input_channels": 8, "default_samplerate": 96000.0},
    ]
    module = ModuleType("sounddevice")

    def make(**kwargs: Any) -> _Stream:
        stream = _Stream(**kwargs)
        streams.append(stream)
        return stream

    module.__dict__.update(
        query_devices=lambda index=None: listed if index is None else listed[index],
        query_hostapis=lambda: [{"name": "ALSA"}],
        default=SimpleNamespace(device=_Pair(default, 0)),
        InputStream=make,
    )
    return module, streams


def test_what_is_missing_is_named_not_raised() -> None:
    def no_package() -> ModuleType:
        raise ModuleNotFoundError("No module named 'sounddevice'")

    def no_portaudio() -> ModuleType:
        raise OSError("PortAudio library not found")

    assert missing_package(no_package) == "sounddevice"
    assert missing_package(no_portaudio) == "portaudio", "Ubuntu: sudo apt install libportaudio2"
    assert Recorder(no_portaudio).inputs() == {"missing": "portaudio", "inputs": []}
    with pytest.raises(InputError):
        Recorder(no_package).start(None)


def test_inputs_lists_only_devices_with_input_channels_and_names_the_default() -> None:
    module, _ = _sounddevice()
    listed = Recorder(lambda: module).inputs()
    assert listed == {
        "inputs": [{"id": "ALSA/Mic", "label": "Mic (ALSA)"}, {"id": "ALSA/Interface", "label": "Interface (ALSA)"}],
        "defaultId": "ALSA/Mic",
    }


def test_each_channel_has_its_own_peak_for_the_meter_up_to_eight_channels() -> None:
    from services.recorder import MAX_CHANNELS
    from transport.protocol_schema import RECORDING_MAX_CHANNELS

    assert MAX_CHANNELS == RECORDING_MAX_CHANNELS, (
        "Rule: the recorder and the protocol allow the same channel count (see transport/protocol_schema.py)."
        " Fix: change services/recorder.py MAX_CHANNELS and RECORDING_MAX_CHANNELS together."
    )
    listed = [{"name": "Wide", "hostapi": 0, "max_input_channels": 12, "default_samplerate": float(RATE)}]
    module, streams = _sounddevice(listed, default=0)
    recorder = Recorder(lambda: module)
    opened = recorder.start(None)
    # A device with more inputs than that gives its first eight.
    assert opened["channels"] == MAX_CHANNELS
    block = np.zeros((RATE // 10, 12), dtype=np.float32)
    block[:, 2] = 0.5
    block[:, 7] = -0.25
    block[:, 9] = 1.0  # past the eighth input: not taken
    streams[-1].callback(block, block.shape[0], None, None)
    status = recorder.status(str(opened["takeId"]))
    peaks = status["channelPeaksDbfs"]
    assert (
        len(peaks) == 8
        and peaks[2] == pytest.approx(20 * np.log10(0.5))
        and peaks[7] == pytest.approx(20 * np.log10(0.25))
    )
    assert all(peak is None for index, peak in enumerate(peaks) if index not in (2, 7)), "a silent input says so"
    assert status["peakDbfs"] == pytest.approx(20 * np.log10(0.5))
    recorder.cancel(str(opened["takeId"]))


def test_a_take_is_kept_at_the_device_rate_as_float_wav_cut_at_max_frames(tmp_path: Path) -> None:
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    first = recorder.start("ALSA/Interface")
    # An eight-input interface is taken whole (MAX_CHANNELS).
    assert {key: first[key] for key in ("rate", "channels", "inputId")} == {
        "rate": 96000,
        "channels": 8,
        "inputId": "ALSA/Interface",
    }
    recorder.cancel(str(first["takeId"]))
    opened = recorder.start("ALSA/Mic")
    take = str(opened["takeId"])
    assert {key: opened[key] for key in ("rate", "channels", "inputId")} == {
        "rate": RATE,
        "channels": 2,
        "inputId": "ALSA/Mic",
    }
    stream = streams[-1]
    stream.feed(1.0, 0.5)
    status = recorder.status(take)
    assert status["frames"] == RATE and status["channels"] == 2
    assert status["peakDbfs"] == pytest.approx(20 * np.log10(0.5))
    assert status["channelPeaksDbfs"] == [pytest.approx(20 * np.log10(0.5))] * 2
    assert recorder.status(take)["peakDbfs"] is None, "the peak is the one since the last ask"
    stream.feed(1.0, -0.25)
    target = tmp_path / "rec.wav"
    assert recorder.stop(take, str(target), int(RATE * 1.5)) == {"frames": int(RATE * 1.5), "overflows": 0}
    assert stream.stopped and stream.closed, "Fix: recorder.py stop closes the stream"
    samples, rate = sf.read(target, dtype="float32")
    assert rate == RATE and samples.shape == (int(RATE * 1.5), 2)
    assert sf.info(target).subtype == "FLOAT"
    np.testing.assert_array_equal(samples[:RATE], 0.5)
    np.testing.assert_array_equal(samples[RATE:], -0.25)
    assert not any(thread.name == "awa-recording" for thread in threading.enumerate())


def test_cancel_and_a_new_start_release_the_input_and_leave_no_file(tmp_path: Path) -> None:
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    first = str(recorder.start(None)["takeId"])
    streams[0].feed(0.1, 0.1)
    raw = Path(recorder._current(first).raw.name)
    second = str(recorder.start(None)["takeId"])
    assert streams[0].closed, "a second start releases the first input"
    assert not raw.exists(), "and drops its samples"
    assert recorder.cancel(first) == {"cancelled": False}, "a step meant for an earlier take never reaches this one"
    assert not streams[1].closed
    with pytest.raises(InputError):
        recorder.status(first)
    assert recorder.cancel(second) == {"cancelled": True}
    assert streams[1].closed
    assert recorder.cancel(second) == {"cancelled": False}
    with pytest.raises(InputError):
        recorder.status(second)


def test_an_input_that_is_gone_falls_back_to_the_default_and_an_existing_file_is_never_overwritten(
    tmp_path: Path,
) -> None:
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    opened = recorder.start("ALSA/Unplugged")
    assert opened["inputId"] == "ALSA/Mic"
    streams[0].feed(0.1, 0.1)
    target = tmp_path / "rec.wav"
    target.write_bytes(b"mine")
    assert "notWritten" in recorder.stop(str(opened["takeId"]), str(target), RATE)
    assert target.read_bytes() == b"mine"
    assert streams[0].closed


def test_a_stream_that_fails_to_start_is_released() -> None:
    module, streams = _sounddevice()

    def broken(**kwargs: Any) -> _Stream:
        stream = _Stream(**kwargs)
        streams.append(stream)

        def refuse() -> None:
            raise RuntimeError("Device unavailable")

        stream.start = refuse  # type: ignore[method-assign]
        return stream

    module.InputStream = broken  # type: ignore[attr-defined]
    recorder = Recorder(lambda: module)
    with pytest.raises(RuntimeError):
        recorder.start(None)
    assert streams[0].closed
    assert recorder.cancel() == {"cancelled": False}, "no take was left behind"


def test_the_backend_has_one_recorder() -> None:
    assert isinstance(recorder_module.recorder(), Recorder)


def test_a_file_the_person_chose_to_replace_is_replaced_whole_and_nothing_is_left_beside_it(tmp_path: Path) -> None:
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    take = str(recorder.start(None)["takeId"])
    streams[0].feed(1.0, 0.25)
    target = tmp_path / "existing.wav"
    target.write_bytes(b"old")
    assert recorder.stop(take, str(target), 10**9, overwrite=True) == {"frames": RATE, "overflows": 0}, (
        "Fix: recorder.py stop(overwrite=True) replaces the file chosen in the save dialog"
    )
    samples, _ = sf.read(target, dtype="float32")
    np.testing.assert_array_equal(samples, 0.25)
    assert sorted(path.name for path in tmp_path.iterdir()) == ["existing.wav"]


def test_input_overflows_are_counted_and_reported_when_the_take_is_kept(tmp_path: Path) -> None:
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    take = str(recorder.start(None)["takeId"])
    streams[0].feed(0.1, 0.1)
    streams[0].feed(0.1, 0.1, status=SimpleNamespace(input_overflow=True))
    assert recorder.stop(take, str(tmp_path / "rec.wav"), 10**9) == {"frames": int(RATE * 0.2), "overflows": 1}, (
        "Fix: recorder.py _Take.callback counts input_overflow, and stop reports it"
    )


class _FullAfter:
    """The take's raw file on a disk with room for ``room`` more bytes."""

    def __init__(self, raw: Any, room: int) -> None:
        self.raw, self.room = raw, room

    def __getattr__(self, name: str) -> Any:
        return getattr(self.raw, name)

    def write(self, data: bytes) -> int:
        if self.room == 0:
            raise OSError(28, "No space left on device")
        taken = min(self.room, len(data))
        self.room -= taken
        return int(self.raw.write(data[:taken]))


def test_a_take_whose_temporary_file_is_full_stops_says_why_and_is_saved_as_far_as_it_was_written(
    tmp_path: Path,
) -> None:
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    take_id = str(recorder.start(None)["takeId"])
    take = recorder._current(take_id)
    channels, fitting = take.channels, int(RATE * 0.1) + 7
    take.raw = _FullAfter(take.raw, fitting * 4 * channels + 3)  # type: ignore[assignment]
    streams[0].feed(0.1, 0.1)
    streams[0].feed(0.1, 0.2)
    for _ in range(100):
        if take.failure:
            break
        threading.Event().wait(0.01)
    taken = take.frames
    streams[0].feed(0.1, 0.1)
    with pytest.raises(InputError, match="No space left"):
        recorder.status(take_id)
    assert take.frames == taken, "nothing more is taken once the file cannot be written"
    stopped = recorder.stop(take_id, None, 10**9)
    assert (stopped["frames"], streams[0].closed) == (fitting, True)
    assert "No space left" in str(stopped["cut"]) and "[Errno" not in str(stopped["cut"])
    target = tmp_path / "rec.wav"
    assert recorder.stop(take_id, str(target), 10**9) == stopped
    samples = sf.read(target, dtype="float32", always_2d=True)[0]
    assert samples.shape == (fitting, channels), "Fix: recorder.py: the whole frames of the raw file are saved (#1228)"
    np.testing.assert_array_equal(samples[-8:, 0], np.float32([0.1] + [0.2] * 7))


def test_an_input_that_is_gone_when_the_take_is_stopped_loses_nothing(tmp_path: Path) -> None:
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    take_id = str(recorder.start(None)["takeId"])
    streams[0].feed(0.5, 0.25)

    def unplugged() -> None:
        raise RuntimeError("Unanticipated host error")

    streams[0].stop = unplugged
    streams[0].close = unplugged
    target = tmp_path / "rec.wav"
    assert recorder.stop(take_id, str(target), 10**9)["frames"] == RATE // 2
    np.testing.assert_array_equal(sf.read(target, dtype="float32")[0], 0.25)


def test_raw_files_left_by_a_killed_backend_are_removed_and_a_running_take_s_is_not(tmp_path: Path) -> None:
    stale = tmp_path / "awa-recording-old.f32"
    live = tmp_path / "awa-recording-live.f32"
    other = tmp_path / "keep-me.f32"
    for path in (stale, live, other):
        path.write_bytes(b"x")
    now = live.stat().st_mtime
    os.utime(stale, (now - 3600, now - 3600))
    os.utime(other, (now - 3600, now - 3600))
    assert recorder_module.remove_stale_raw_files(str(tmp_path), now=now) == 1
    assert sorted(path.name for path in tmp_path.iterdir()) == ["awa-recording-live.f32", "keep-me.f32"]


def test_stop_without_a_path_stops_the_input_at_once_and_the_take_waits_frozen_for_where_it_goes(
    tmp_path: Path,
) -> None:
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    take = str(recorder.start(None)["takeId"])
    streams[0].feed(1.0, 0.25)
    assert recorder.stop(take, None, 10**9) == {"frames": RATE, "overflows": 0}
    assert streams[0].stopped and streams[0].closed, (
        "Fix: recorder.py stop(path=None) releases the input before the save dialog waits"
    )
    target = tmp_path / "rec.wav"
    assert recorder.stop(take, str(target), 10**9) == {"frames": RATE, "overflows": 0}
    assert sf.info(target).frames == RATE, "Fix: recorder.py: the second stop saves the frozen take"
    assert recorder.cancel(take) == {"cancelled": False}, "the take is gone once saved"


def test_a_frozen_take_can_still_be_dropped(tmp_path: Path) -> None:
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    take = str(recorder.start(None)["takeId"])
    streams[0].feed(0.1, 0.1)
    recorder.stop(take, None, 10**9)
    assert recorder.cancel(take) == {"cancelled": True}, "Fix: recorder.py: cancel drops a take waiting for its path"


def test_a_take_that_could_not_be_written_waits_for_another_path_and_leaves_no_half_file(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    take = str(recorder.start(None)["takeId"])
    streams[0].feed(0.1, 0.1)

    def full_disk(out: Any, *_args: Any) -> None:
        out.write(b"RIFF")
        raise OSError(28, "No space left on device")

    fix = "Fix: recorder.py stop keeps the take when its path cannot be written (#1228)"
    target = tmp_path / "rec.wav"
    with monkeypatch.context() as patched:
        patched.setattr(recorder_module, "write_float_wav", full_disk)
        assert "No space left" in str(recorder.stop(take, str(target), 10**9)["notWritten"]), fix
    assert not target.exists(), "Fix: recorder.py _save removes a file it created and could not finish"
    assert "notWritten" in recorder.stop(take, str(tmp_path / "no-such-folder" / "rec.wav"), 10**9), fix
    existing = tmp_path / "existing.wav"
    existing.write_bytes(b"old")
    assert "notWritten" in recorder.stop(take, str(existing), 10**9), fix
    assert existing.read_bytes() == b"old", "a file that was already there is never removed"
    assert recorder.stop(take, str(target), 10**9) == {"frames": RATE // 10, "overflows": 0}, fix
    np.testing.assert_array_equal(sf.read(target, dtype="float32")[0], np.float32(0.1))
    assert recorder.cancel(take) == {"cancelled": False}, "the take is gone once saved"


def test_a_frozen_take_is_saved_through_its_own_handle_not_by_name(tmp_path: Path) -> None:
    """Another window's cleanup may unlink a frozen take's name while the save dialog waits 10+ minutes; on Linux
    and macOS the open handle still reads it (Windows refuses to remove an open file). Here the name points nowhere."""
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    take_id = str(recorder.start(None)["takeId"])
    streams[0].feed(0.5, 0.25)
    recorder.stop(take_id, None, 10**9)
    take = recorder._take
    assert take is not None
    real_name = take.raw.name
    take.raw.name = str(tmp_path / "removed-by-another-window.f32")
    target = tmp_path / "rec.wav"
    try:
        assert recorder.stop(take_id, str(target), 10**9)["frames"] == RATE // 2, (
            "Fix: recorder.py stop reads the take through its open handle, not by name"
        )
    finally:
        Path(real_name).unlink(missing_ok=True)
    np.testing.assert_array_equal(sf.read(target, dtype="float32")[0], 0.25)


def test_the_raw_file_goes_even_when_closing_it_fails() -> None:
    module, _streams = _sounddevice()
    recorder = Recorder(lambda: module)
    take_id = str(recorder.start(None)["takeId"])
    take = recorder._take
    assert take is not None
    name = take.raw.name
    real_close = take.raw.close

    def full_disk() -> None:
        real_close()
        raise OSError(28, "No space left on device")

    take.raw.close = full_disk  # type: ignore[method-assign]
    with pytest.raises(OSError):
        recorder.cancel(take_id)
    assert not Path(name).exists(), "Fix: recorder.py _Take.discard_raw unlinks in a finally"


def test_the_strip_s_picture_is_of_the_take_s_newest_seconds_and_goes_with_the_take(tmp_path: Path) -> None:
    # #874: record-live keeps the window's answers under keys the figure service finds; a take that ends lets them go.
    from services import live_answers
    from services.answer_store import STORE

    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    take = str(recorder.start("ALSA/Mic")["takeId"])
    streams[-1].feed(14.0, 0.25)
    live = recorder.live(take)
    assert live["fromSeconds"] == pytest.approx(14.0 - live_answers.LIVE_HELD_SECONDS)
    assert live["toSeconds"] == pytest.approx(14.0)
    assert len(live["channels"]) == 2 and all("signal" in c and "image" in c for c in live["channels"])
    keys = [key for channel in live["channels"] for key in channel.values()]
    assert all(STORE.get(key) is not None for key in keys)
    recorder.stop(take, str(tmp_path / "rec.wav"), RATE * 20)
    assert all(STORE.get(key) is None for key in keys), (
        "Fix: services/recorder.py _Take.discard_raw lets the take's live answers go (live_answers.let_go)"
    )
    with pytest.raises(InputError):
        recorder.live(take)


def test_a_take_of_more_than_two_channels_shows_each_channels_waveform_only() -> None:
    from services.live_answers import LIVE_SPECTROGRAM_CHANNELS, keep_live, let_go

    samples = np.random.default_rng(3).standard_normal((8, RATE)).astype(np.float32) * 0.1
    live = keep_live("eight", 0, samples, RATE)
    assert len(live["channels"]) == 8, "Rule: one strip row per channel. Fix: live_answers.keep_live"
    assert all("signal" in channel and "image" not in channel for channel in live["channels"]), (
        f"Rule: above {LIVE_SPECTROGRAM_CHANNELS} channels the strip shows waveforms only (recordingLiveFigure.ts)."
        " Fix: live_answers.keep_live computes no spectrogram then"
    )
    two = keep_live("two", 0, samples[:2], RATE)
    assert all("image" in channel for channel in two["channels"])
    let_go("eight")
    let_go("two")


_TAKE_IN_ANOTHER_PROCESS = """
import json, os, sys, time
sys.path.insert(0, sys.argv[1])
from test_recorder import RATE, _sounddevice
from services.recorder import Recorder
module, streams = _sounddevice()
recorder = Recorder(lambda: module)
opened = recorder.start("ALSA/Mic")
streams[0].feed(1.0, 0.25)
# In the file, not only off the queue: the writing thread takes a block off it before it writes it.
# (A block that cannot be written never gets there: the tests then say how much did.)
until = time.monotonic() + 30
while os.path.getsize(recorder._take.raw.name) < RATE * opened["channels"] * 4 and time.monotonic() < until:
    time.sleep(0.01)
print(json.dumps(opened), flush=True)
time.sleep(60)
"""


@pytest.fixture(autouse=True)
def temporary(tmp_path_factory: pytest.TempPathFactory, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A temporary folder of the test's own: takes other tests, or a running Analyzer, left are not in it."""
    folder = tmp_path_factory.mktemp("temporary")
    monkeypatch.setattr(tempfile, "tempdir", str(folder))
    return folder


@pytest.fixture
def other_process(temporary: Path) -> Any:
    """A backend of its own with one second of a take recorded, still running."""
    environment = {**os.environ, "TMPDIR": str(temporary), "TEMP": str(temporary), "TMP": str(temporary)}
    process = subprocess.Popen(
        [sys.executable, "-c", _TAKE_IN_ANOTHER_PROCESS, str(Path(__file__).parent)],
        stdout=subprocess.PIPE,
        text=True,
        env=environment,
    )
    assert process.stdout is not None
    try:
        yield process, json.loads(process.stdout.readline())
    finally:
        process.kill()
        process.wait()
        process.stdout.close()


def _left_once_let_go(recorder: Recorder) -> Any:
    """What was left, once the system has let go of the ended process's locks (on Windows a moment later)."""
    for _ in range(100):
        if left := recorder.inputs().get("left"):
            return left
        threading.Event().wait(0.05)
    return []


@pytest.mark.parametrize("step", ["stop", "cancel"])
def test_a_take_is_saved_or_dropped_though_the_locks_of_its_ended_process_go_a_moment_later(
    step: str, other_process: Any, temporary: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    process, opened = other_process
    process.kill()
    process.wait()
    module, _ = _sounddevice()
    hold, asked = recorder_module._hold, []

    def held_a_moment_longer(note: Any) -> bool:
        asked.append(note)
        return len(asked) > 3 and hold(note)

    monkeypatch.setattr(recorder_module, "_hold", held_a_moment_longer)
    recorder = Recorder(lambda: module)
    fix = "Fix: recorder.py _left_take_let_go waits for the lock (_LET_GO_SECONDS)"
    if step == "stop":
        assert recorder.stop(opened["takeId"], str(tmp_path / "rec.wav"), 10**9)["frames"] == RATE, fix
    else:
        assert recorder.cancel(opened["takeId"]) == {"cancelled": True}, fix
        assert not list(temporary.glob("awa-recording-*")), "a cancelled take does not come back at the next Record"


def test_a_take_whose_process_ended_is_saved_by_the_next_one(
    other_process: Any, temporary: Path, tmp_path: Path
) -> None:
    process, opened = other_process
    module, _ = _sounddevice()
    recorder = Recorder(lambda: module)
    assert "left" not in recorder.inputs(), "a take still running in another window is its own"
    with pytest.raises(InputError, match="no recording is running"):
        recorder.stop(opened["takeId"], None, 10**9)
    process.kill()
    process.wait()

    [left] = _left_once_let_go(recorder)
    assert {key: left[key] for key in ("takeId", "rate", "channels")} == {
        "takeId": opened["takeId"],
        "rate": RATE,
        "channels": 2,
    }
    with pytest.raises(InputError):
        recorder.status(opened["takeId"])
    assert recorder.stop(opened["takeId"], None, 10**9) == {"frames": RATE, "overflows": 0}
    target = tmp_path / "rec.wav"
    assert recorder.stop(opened["takeId"], str(target), 10**9) == {"frames": RATE, "overflows": 0}
    samples, rate = sf.read(target, dtype="float32")
    assert rate == RATE and samples.shape == (RATE, 2)
    np.testing.assert_array_equal(samples, 0.25)
    assert list(temporary.iterdir()) == [], "Fix: recorder.py _LeftTake.discard_raw removes the raw file and its note"


def test_a_take_whose_process_ended_can_be_dropped_and_a_new_start_leaves_it(
    other_process: Any, temporary: Path
) -> None:
    process, opened = other_process
    process.kill()
    process.wait()
    for path in temporary.iterdir():
        os.utime(path, (0, 0))
    module, _ = _sounddevice()
    recorder = Recorder(lambda: module)
    new = str(recorder.start(None)["takeId"])
    assert recorder.cancel(new) == {"cancelled": True}
    assert len(_left_once_let_go(recorder)) == 1, "Rule: a take is never removed before it was saved. Fix: recorder.py"
    assert recorder.cancel(opened["takeId"]) == {"cancelled": True}
    assert list(temporary.iterdir()) == []


class _HeldFile:
    """A file another program has open. On Windows such a file cannot be removed, so it is really opened there;
    elsewhere it could be, so the refusal Windows gives is raised instead."""

    def __init__(self, path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
        self.refused = 0
        self._file = path.open("rb")
        unlink = Path.unlink

        def refused_while_held(target: Path, missing_ok: bool = False) -> None:
            try:
                if sys.platform != "win32" and target == path and not self._file.closed:
                    raise PermissionError(13, "The process cannot access the file", str(target))
                unlink(target, missing_ok=missing_ok)
            except PermissionError:
                self.refused += 1
                raise

        monkeypatch.setattr(Path, "unlink", refused_while_held)

    def let_go(self) -> None:
        self._file.close()


def _waiting_take(whose: str, temporary: Path) -> tuple[Recorder, str]:
    """A recorder and the id of a take to save or drop: its own, or one an ended process left."""
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    if whose == "own":
        take_id = str(recorder.start(None)["takeId"])
        streams[0].feed(0.5, 0.25)
        return recorder, take_id
    (temporary / "awa-recording-a.f32").write_bytes(b"\0" * 4 * 2 * (RATE // 2))
    note = {"takeId": "a", "rate": RATE, "channels": 2, "started": 0}
    (temporary / "awa-recording-a.json").write_text(json.dumps(note))
    return recorder, "a"


@pytest.mark.parametrize("whose", ["own", "left"])
@pytest.mark.parametrize("suffix", ["f32", "json"])
def test_a_dropped_take_goes_though_another_program_holds_its_file_a_moment_longer(
    whose: str, suffix: str, temporary: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    recorder, take_id = _waiting_take(whose, temporary)
    [path] = temporary.glob(f"*.{suffix}")
    held = _HeldFile(path, monkeypatch)
    letting_go = threading.Timer(0.3, held.let_go)
    letting_go.start()
    try:
        assert recorder.cancel(take_id) == {"cancelled": True}
    finally:
        letting_go.join()
    assert held.refused, "the file could be removed at once: this test showed nothing"
    assert list(temporary.iterdir()) == [], "Fix: recorder.py _remove tries again while a program holds the file"


@pytest.mark.parametrize("whose", ["own", "left"])
@pytest.mark.parametrize("stay", [["f32"], ["f32", "json"]])
def test_a_take_is_saved_though_its_files_stay_held_and_is_not_offered_again(
    whose: str, stay: list[str], temporary: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(recorder_module, "_LET_GO_SECONDS", 0.1)
    recorder, take_id = _waiting_take(whose, temporary)
    [raw] = temporary.glob("*.f32")
    held = [_HeldFile(raw.with_suffix(f".{suffix}"), monkeypatch) for suffix in stay]
    target = tmp_path / "rec.wav"
    try:
        assert recorder.stop(take_id, str(target), 10**9) == {"frames": RATE // 2, "overflows": 0}, (
            "Rule: a take that was saved is not told as failed. Fix: recorder.py _remove leaves a file held for long"
        )
        assert recorder.left() == [], "Fix: recorder.py _Note.remove empties the note, which may stay as well"
        assert all(file.refused for file in held), "the files could be removed at once: this test showed nothing"
    finally:
        for file in held:
            file.let_go()
    assert sf.info(target).frames == RATE // 2
    assert recorder.left() == [], "Fix: recorder.py discard_raw removes the note though the raw file stays"
    for path in temporary.iterdir():
        os.utime(path, (0, 0))
    assert recorder_module.remove_stale_raw_files() == 1, "the next Record removes what stayed"
    assert list(temporary.iterdir()) == []


def test_a_note_that_cannot_be_read_stops_nothing(temporary: Path) -> None:
    for name, text in (("a", "{"), ("b", "[]"), ("c", '{"takeId": "c", "rate": 0, "channels": 1, "started": 0}')):
        (temporary / f"awa-recording-{name}.f32").write_bytes(b"\0" * 8)
        (temporary / f"awa-recording-{name}.json").write_text(text)
    module, _ = _sounddevice()
    assert "left" not in Recorder(lambda: module).inputs()
    (temporary / "awa-recording-d.json").write_text("{}")
    assert recorder_module.remove_stale_raw_files() == 0, "a file just written may be a take that is starting"
    for path in temporary.iterdir():
        os.utime(path, (0, 0))
    assert recorder_module.remove_stale_raw_files() == 3
    assert list(temporary.iterdir()) == [], "Fix: recorder.py: nothing could ever save or drop these"


def test_a_take_being_saved_is_not_one_that_was_left(
    temporary: Path, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Another panel's Record asks for what was left while this take's file is written (#1225)."""
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    take_id = str(recorder.start(None)["takeId"])
    streams[0].feed(0.5, 0.25)
    write = recorder_module.write_float_wav
    seen: list[object] = []
    ask = "from services.recorder import Recorder; print(Recorder().left())"

    def asked_while_writing(*arguments: Any) -> None:
        seen.append(recorder.left())
        environment = {**os.environ, "TMPDIR": str(temporary), "TEMP": str(temporary), "TMP": str(temporary)}
        other = [sys.executable, "-c", ask]
        folder = Path(__file__).parent
        seen.append(json.loads(subprocess.check_output(other, env=environment, cwd=folder, text=True)))
        write(*arguments)

    monkeypatch.setattr(recorder_module, "write_float_wav", asked_while_writing)
    assert recorder.stop(take_id, str(tmp_path / "rec.wav"), 10**9)["frames"] == RATE // 2
    assert seen == [[], []], (
        "Rule: a take is its process's until it is saved or dropped. Fix: recorder.py _OWN keeps its note from being"
        " opened again, which would let go of its lock"
    )
    assert list(temporary.iterdir()) == []


def test_a_take_that_could_not_be_written_while_another_began_is_found_by_the_next_record(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    module, streams = _sounddevice()
    recorder = Recorder(lambda: module)
    first = str(recorder.start(None)["takeId"])
    streams[0].feed(0.5, 0.25)

    def begun_meanwhile(*_args: Any) -> None:
        recorder.start(None)
        raise OSError(28, "No space left on device")

    with monkeypatch.context() as patched:
        patched.setattr(recorder_module, "write_float_wav", begun_meanwhile)
        assert "notWritten" in recorder.stop(first, str(tmp_path / "rec.wav"), 10**9)
    assert [left["takeId"] for left in recorder.left()] == [first]
    recorder.cancel()
    assert recorder.stop(first, str(tmp_path / "rec.wav"), 10**9)["frames"] == RATE // 2
