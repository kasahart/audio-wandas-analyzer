"""A long recording left in its file (services/file_samples.py, analysis_engine.left_in_file; issue #1472).

- Every number answered of it is the one answered of the same recording held in memory: the waveform drawn, its
  ranges, the samples read and what is exported or played, at the start, the end and across the edges of the blocks
  and chunks it is read by.
- Its samples are never held whole, and a whole-length answer reads no more than a part at a time.
- One answer is of one version of the file.
"""

from __future__ import annotations

import base64
import io
import tracemalloc
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile as sf

from browser_service import create_service
from conftest import cursor_lines
from figures.pick import NameAsk, PickSignal, PointerAsk, StepAsk, pick_sample
from figures.ranges import whole_band
from figures.thinning import drawn_band
from services import analysis_engine, file_samples
from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.answer_store import EXTENTS, STORE
from services.backend_errors import StaleSourceError
from services.disk_arrays import DiskArrays
from services.file_samples import FileSamples, OutlineMaker, RecordingFile
from services.tracks_answers import SignalData, signal_kept
from transport.command_dispatch import dispatch, validate_request

RATE = 8000
CHUNK = 4096  # of so few channels: RecordingFile.chunk
COUNT = 5 * CHUNK + 1_003  # neither whole chunks nor whole blocks of 256


@pytest.fixture(autouse=True)
def small_chunks(monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    monkeypatch.setattr(file_samples, "CHUNK_SAMPLES", CHUNK)
    yield
    STORE.clear()
    EXTENTS.clear()


def _sound(count: int = COUNT) -> np.ndarray:
    random = np.random.default_rng(7)
    samples = random.uniform(-0.5, 0.5, (count, 2)) * np.linspace(0.2, 1.0, count)[:, None]
    samples[[0, CHUNK - 1, CHUNK, count - 1], 0] = [0.7, -0.8, 0.9, -0.95]
    samples[300:700, 1] = 0.25  # equal samples: the first of them is the one named
    return samples


def _served(path: Path, in_file: bool, monkeypatch: pytest.MonkeyPatch) -> tuple[AnalysisService, list[SignalData]]:
    monkeypatch.setattr(analysis_engine, "HELD_FRAME_BYTES", 0 if in_file else 1 << 40)
    STORE.clear()
    EXTENTS.clear()
    service = AnalysisService(AnalysisEngine())
    channels = service.track_answers(path, calibration_profile=CALIBRATED, spectrogram=False)["channels"]
    signals = [STORE.get(channel["signal"]) for channel in channels]
    kept = [signal for signal in signals if isinstance(signal, SignalData)]
    assert len(kept) == 2
    assert all(isinstance(signal.values, FileSamples) is in_file for signal in kept)
    return service, kept


CALIBRATED = {
    "schemaVersion": 1,
    "channels": [
        {
            "channelIndex": index,
            "expectedLabel": f"ch{index}",
            "status": "calibrated",
            "source": "manual",
            "factor": factor,
            "unit": "Pa",
            "referenceValue": 2e-5,
        }
        for index, factor in enumerate((1.37, 0.61))
    ],
}

FORMATS = [
    ("take.wav", "WAV", "PCM_16"),
    ("take.wav", "WAV", "PCM_24"),
    ("take.wav", "WAV", "PCM_32"),
    ("take.wav", "WAV", "FLOAT"),
    ("take.wav", "WAV", "DOUBLE"),
    ("take.wav", "RF64", "PCM_16"),
    ("take.w64", "W64", "PCM_24"),
    ("take.aiff", "AIFF", "PCM_16"),
    ("take.flac", "FLAC", "PCM_24"),
]


@pytest.mark.parametrize(("name", "kind", "subtype"), FORMATS, ids=[f"{kind}-{sub}" for _, kind, sub in FORMATS])
def test_every_answer_of_a_recording_left_in_its_file_is_the_one_of_it_in_memory(
    name: str, kind: str, subtype: str, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / name
    sf.write(path, _sound(), RATE, format=kind, subtype=subtype)
    held_service, held = _served(path, False, monkeypatch)
    ranges = [(0.0, 1.0), (0.0, 0.01), (0.99, 1.0), (0.18, 0.2), (0.3, 0.9), (0.0, 0.5)]

    def asked(service: AnalysisService) -> list[object]:
        found: list[object] = [service.analyze(path)["channels"]]
        for a, b in ranges:
            whole = {"filePath": str(path), "channels": [], "startNorm": a, "endNorm": b}
            found.append(service.region_peak([{**whole, "calibrationProfile": CALIBRATED}]))
            found.append(_samples_of(service.export_wav_loop(path, start_norm=a, end_norm=b)))
            found.append(_samples_of(service.band_audio(path, start_norm=a, end_norm=b, low_hz=200, high_hz=900)))
        for at in (0.0, 0.2, 1.0):
            lines = cursor_lines(service, path, cursor_norm=at, calibration_profile=CALIBRATED)["channels"]
            found.append([line["values"] for line in lines])
        return found

    of_memory = asked(held_service)
    service, left = _served(path, True, monkeypatch)
    assert asked(service) == of_memory
    for one, other in zip(left, held, strict=True):
        _same_samples(one.values, np.asarray(other.values))


def _samples_of(wav: Any) -> tuple[int, str, list[list[float]]]:
    """A WAV's rate, sample format and samples (a float one's header holds the time it was written)."""
    with sf.SoundFile(io.BytesIO(base64.b64decode(wav["wavBase64"]))) as file:
        return file.samplerate, file.subtype, file.read(dtype="float64").tolist()


def _same_samples(left: Any, whole: np.ndarray) -> None:
    assert left.dtype == whole.dtype and len(left) == len(whole)
    np.testing.assert_array_equal(np.asarray(left), whole)
    edges = [0, 1, 255, 256, 257, CHUNK - 1, CHUNK, CHUNK + 1, 3 * CHUNK, COUNT - 257, COUNT - 1, COUNT]
    for first in edges:
        for after in edges:
            np.testing.assert_array_equal(left[first:after], whole[first:after])
    for index in (*edges[:-1], -1, -COUNT):
        assert left[index] == whole[index]
    places = np.random.default_rng(1).integers(0, COUNT, 500)
    np.testing.assert_array_equal(left[places], whole[places])
    with pytest.raises(IndexError):
        left[COUNT]

    end = (COUNT - 1) / RATE
    assert whole_band([(0.0, RATE, left)]) == whole_band([(0.0, RATE, whole)])
    for x_range in [(0.0, end), (0.0, 0.3), (end - 0.4, end), (0.4, 0.62), (0.501, 0.514), (-1.0, 9.0), (0.03, 2.4)]:
        for width in (3.0, 40.0, 700.0):
            (xs, drawn), expected = (
                drawn_band(0.0, RATE, values, x_range, width).wire_points() for values in (left, whole)
            )
            assert (xs, drawn) == expected
            # Of the samples themselves, the stretch's lowest and highest among them.
            assert drawn == whole[np.rint(np.asarray(xs) * RATE).astype(int)].tolist()
            first, after = max(0, int(np.ceil(x_range[0] * RATE))), min(COUNT, int(np.floor(x_range[1] * RATE)) + 1)
            assert {float(whole[first:after].min()), float(whole[first:after].max())} <= set(drawn)

    for x_range in [(0.0, end), (0.5, 0.53)]:
        for x in (x_range[0], 0.512, 0.51203, x_range[1]):
            asks: list[Any] = [PointerAsk(x, y, 700 / (x_range[1] - x_range[0]), 100.0) for y in (-0.9, 0.0, 0.25, 0.9)]
            index = round(x * RATE)
            asks += [StepAsk("s", index, steps) for steps in (-3, 1, 300)] + [NameAsk("s", index * (1 / RATE))]
            for ask in asks:
                read, wanted = (
                    pick_sample([PickSignal("s", 0.0, RATE, values)], ask, x_range, (-1.0, 1.0))
                    for values in (left, whole)
                )
                assert read == wanted, ask


def test_the_formats_that_cannot_be_read_by_range_stay_in_memory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(analysis_engine, "HELD_FRAME_BYTES", 0)
    sf.write(tmp_path / "a.ogg", _sound(), RATE)
    sf.write(tmp_path / "a.mp3", _sound(), RATE)
    rows = "".join(f"{index / 100},{index}\n" for index in range(400))
    (tmp_path / "a.csv").write_text("t,a\n" + rows)
    sf.write(tmp_path / "a.wav", _sound(), RATE, subtype="ULAW")
    engine = AnalysisEngine()
    for name in ("a.ogg", "a.mp3", "a.csv", "a.wav"):
        cached = engine.get_file(tmp_path / name)
        assert cached.changed is None and cached.frame_nbytes > 0, name


@pytest.mark.parametrize("parts", [[COUNT], [1, 255, 256, 300, 5_000], [100] * 10])
def test_an_outline_is_the_same_whatever_parts_its_samples_come_in(parts: list[int]) -> None:
    samples = _sound()[:, 0].astype(np.float32)
    maker, at = OutlineMaker(COUNT, samples.dtype), 0
    for part in [*parts, COUNT]:
        maker.add(samples[at : at + part])
        at += part
    outline = maker.done()
    assert outline.size == -(-COUNT // 256)
    for index, block in enumerate(outline):
        of = samples[index * 256 : (index + 1) * 256]
        assert (block["lowest"], block["highest"]) == (of.min(), of.max())
        assert (block["lowest_at"], block["highest_at"]) == (of.argmin(), of.argmax())


def test_an_outline_put_on_disk_answers_the_same(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    path = tmp_path / "a.wav"
    sf.write(path, _sound(), RATE)
    _service, (left, _other) = _served(path, True, monkeypatch)
    disk = DiskArrays(1 << 20)
    moved = left.to_disk(disk.hold)
    assert moved is not None and moved.on_disk and moved.nbytes == 0
    _same_samples(moved.values, np.asarray(left.values))


def _track(service: AnalysisService, path: Path, **more: object) -> dict[str, Any]:
    command = {"cmd": "track-answers", "requestId": "r", "filePath": str(path), "scale": "log", **more}
    return dict(dispatch(validate_request(command), service))


def test_a_file_written_after_its_answers_is_answered_of_the_new_samples_or_refused(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "a.wav"
    sf.write(path, _sound(), RATE, subtype="FLOAT")
    content = path.read_bytes()
    monkeypatch.setattr(analysis_engine, "HELD_FRAME_BYTES", 0)
    service = AnalysisService(AnalysisEngine())
    before = _track(service, path)
    key = before["channels"][0]["signal"]
    assert signal_kept(key)
    kept = STORE.get(key)
    assert isinstance(kept, SignalData)
    sf.write(path, _sound(COUNT + 500) / 2, RATE, subtype="FLOAT")
    with pytest.raises(StaleSourceError):
        kept.values[COUNT - 10 : COUNT]
    # Its waveform can no longer be read: it is let go, and never drawn of the file as it is now.
    assert not signal_kept(key) and STORE.get(key) is None
    with pytest.raises(StaleSourceError):
        _track(service, path, sourceVersion=before["sourceVersion"])
    now = _track(service, path)
    assert now["channels"][0]["signal"] != key
    fresh = STORE.get(now["channels"][0]["signal"])
    assert isinstance(fresh, SignalData)
    np.testing.assert_array_equal(np.asarray(fresh.values), (_sound(COUNT + 500)[:, 0] / 2).astype(np.float32))
    # Put back as it was, it is read again.
    path.write_bytes(content)
    back = STORE.get(_track(service, path)["channels"][0]["signal"])
    assert isinstance(back, SignalData)
    np.testing.assert_array_equal(np.asarray(back.values), _sound()[:, 0].astype(np.float32))


def test_a_file_written_while_it_is_answered_is_answered_again_of_one_version(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    from services import analysis_service

    path = tmp_path / "a.wav"
    sf.write(path, _sound(), RATE, subtype="FLOAT")
    monkeypatch.setattr(analysis_engine, "HELD_FRAME_BYTES", 0)
    service = AnalysisService(AnalysisEngine())
    service.analyze(path)
    written: list[bool] = []
    region = analysis_service.sample_range

    def write_first(*args: Any) -> Any:
        if not written:
            written.append(True)
            sf.write(path, _sound() / 2, RATE, subtype="FLOAT")
        return region(*args)

    monkeypatch.setattr(analysis_service, "sample_range", write_first)
    command = {
        "cmd": "export-wav-loop",
        "requestId": "r",
        "filePath": str(path),
        "startNorm": 0,
        "endNorm": 1,
        "wavPath": str(tmp_path / "out.wav"),
    }
    dispatch(validate_request(command), service)
    np.testing.assert_array_equal(sf.read(tmp_path / "out.wav", dtype="float32")[0], (_sound() / 2).astype(np.float32))


def test_a_long_recordings_samples_are_not_held_and_are_read_a_part_at_a_time(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    rule = (
        "Rule: a long recording is left in its file, and an outline of it is kept (issue #1472)."
        " Fix: left_in_file (services/analysis_engine.py), track_answers (services/analysis_service.py)"
    )
    path, count = tmp_path / "long.wav", 12_000_000
    with sf.SoundFile(path, "w", 48_000, 1, "PCM_16") as file:
        for _ in range(12):
            file.write(np.random.default_rng(0).uniform(-0.5, 0.5, 1_000_000))
    whole = count * 4
    monkeypatch.setattr(analysis_engine, "PART_SAMPLES", 1 << 20)
    assert whole > analysis_engine.HELD_FRAME_BYTES
    service = AnalysisService(AnalysisEngine())
    tracemalloc.start()
    try:
        (channel,) = service.track_answers(path, spectrogram=False)["channels"]
        signal = STORE.get(channel["signal"])
        assert isinstance(signal, SignalData)
        whole_band([(0.0, signal.rate, signal.values)])  # type: ignore[list-item]
        drawn_band(0.0, signal.rate, signal.values, (0.0, 250.0), 1000.0)  # type: ignore[arg-type]
        held, peak = tracemalloc.get_traced_memory()
    finally:
        tracemalloc.stop()
    assert service.engine.get_file(path).frame_nbytes == 0
    assert signal.nbytes < whole / 50, rule
    assert held < whole / 8, f"{held / 1e6:.1f} MB held of a {whole / 1e6:.0f} MB recording. " + rule
    assert peak < whole / 2, f"{peak / 1e6:.1f} MB at most of a {whole / 1e6:.0f} MB recording. " + rule


def test_the_chunks_read_last_stay_within_their_budget(monkeypatch: pytest.MonkeyPatch) -> None:
    samples, reads = np.arange(2 * COUNT, dtype=np.float32).reshape(2, -1), []

    def read(first: int, after: int) -> np.ndarray:
        reads.append((first, after))
        return samples[:, first:after]

    chunks = file_samples._Chunks(3 * 2 * CHUNK * 4)
    monkeypatch.setattr(file_samples, "_CHUNKS", chunks)
    recording = RecordingFile(read, COUNT, lambda: False, 2 * 4)
    for channel in (0, 1):
        np.testing.assert_array_equal(recording.samples(channel, 10, 20), samples[channel, 10:20])
    assert reads == [(0, CHUNK)]  # a chunk is read once, for every channel
    for at in range(5):
        recording.samples(0, at * CHUNK, at * CHUNK + 1)
    assert chunks._bytes <= 3 * 2 * CHUNK * 4 and len(chunks._items) == 3


@pytest.mark.parametrize("channels", [48, 1_024])
def test_a_recording_of_many_channels_is_not_read_again_for_every_sample(channels: int) -> None:
    count, reads = 300_000, []

    def read(first: int, after: int) -> np.ndarray:
        reads.append(after - first)
        return np.broadcast_to(np.arange(first, after, dtype=np.float64), (channels, after - first))

    recording = RecordingFile(read, count, lambda: False, channels * 8)
    maker = OutlineMaker(count, np.dtype(np.float64))
    maker.add(np.arange(count, dtype=np.float64))
    values = FileSamples(recording, channels - 1, maker.done())
    assert [values[index] for index in range(1_000, 1_300)] == list(range(1_000, 1_300))
    rule = "Rule: the chunks read last fit in their budget together (file_samples.py). Fix: RecordingFile.chunk"
    assert len(reads) <= 2, f"{len(reads)} reads for 300 neighbouring samples. {rule}"
    assert 8 * recording.chunk * channels * 8 <= file_samples.CHUNKS_BUDGET_BYTES, rule


def test_the_browser_leaves_a_long_recording_in_its_file_until_its_source_is_let_go(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    path = tmp_path / "picked-1"
    sf.write(path, _sound(), RATE, format="WAV", subtype="FLOAT")
    service = create_service()
    assert "leftInFile" not in service.engine.load("short.wav", path)
    monkeypatch.setattr(analysis_engine, "HELD_FRAME_BYTES", 0)
    loaded = service.engine.load("long.wav", path)
    assert loaded == {"filePath": "/sources/long.wav", "leftInFile": True}
    key = service.track_answers("/sources/long.wav", spectrogram=False)["channels"][0]["signal"]
    kept = STORE.get(key)
    assert isinstance(kept, SignalData)
    np.testing.assert_array_equal(np.asarray(kept.values), _sound()[:, 0].astype(np.float32))
    service.engine.discard("/sources/long.wav")
    assert not signal_kept(key)
    # The same recording picked again, placed elsewhere: read from there.
    moved = path.rename(tmp_path / "picked-2")
    service.engine.load("long.wav", moved)
    assert service.track_answers("/sources/long.wav", spectrogram=False)["channels"][0]["signal"] == key
    again = STORE.get(key)
    assert isinstance(again, SignalData)
    np.testing.assert_array_equal(again.values[5:900], _sound()[5:900, 0].astype(np.float32))
