import base64
import io
import json
import re
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
import wandas as wd

from browser_service import BrowserService, create_service, end_live_json, keep_live_json
from conftest import cursor_lines
from services.answer_store import STORE
from services.backend_errors import INTERNAL_ERROR
from services.live_answers import LIVE_HELD_SECONDS
from services.tracks_answers import ImageData
from transport.protocol_schema import DEFINITIONS, first_violation

FIXTURE = Path(__file__).resolve().parents[1] / "src/test/fixtures/short-stereo.wav"


def _input_error(reply: str) -> str:
    error = json.loads(reply)["error"]
    assert error["code"] == "input-error", error
    return error["message"]


def test_browser_source_bounds_release_and_stale_identity(monkeypatch) -> None:
    import browser_service as browser

    service = create_service()
    assert isinstance(service, BrowserService)
    with pytest.raises(ValueError, match="non-empty"):
        service.engine.load("selected.wav", b"")
    with pytest.raises(ValueError, match="Unable to read audio"):
        service.engine.load("selected.wav", b"not a wav")
    service.engine.load("selected.wav", FIXTURE.read_bytes())
    source = service.engine.get_file("/sources/selected.wav")
    assert service.engine.get_file(source.path.as_posix()) is source
    service.track_answers(source.path, stft_options={"nFft": 256, "overlapPercent": 75, "window": "hann"})
    assert source.spectrograms
    service.release_track_detail(source.path)
    assert not source.spectrograms
    assert service.engine.get_file(source.path) is source
    with pytest.raises(ValueError, match="too short"):
        service.engine.get_spectrogram(source.path, 16384, 1024, "hann")
    # The fixture is short, so the budget is lowered until a hop-1 STFT no longer fits.
    monkeypatch.setattr(browser, "MAX_ESTIMATED_BYTES", 512 * 1024 * 1024)
    with pytest.raises(ValueError, match="memory budget"):
        service.engine.get_spectrogram(source.path, 1024, 1, "hann")
    service.engine.clear()
    with pytest.raises(ValueError, match="no longer selected"):
        service.engine.get_file(source.path)


def test_cursor_spectrum_transforms_the_stft_frame_nearest_the_cursor() -> None:
    service = create_service()
    changing_fixture = FIXTURE.with_name("changing-stereo.wav")
    service.engine.load("selected.wav", changing_fixture.read_bytes())
    path = "/sources/selected.wav"
    service.engine.get_spectrogram(path, 256, 64, "hann")
    _cached, frame, _resolved = service.engine.get_analysis(path, None)
    cursor = 0.437
    # 75 % overlap of 256 points: frames sit every 64 samples.
    start = int(round(cursor * frame.n_samples / 64)) * 64 - 128
    expected = np.asarray(frame[:, start : start + 256].fft(n_fft=256, window="hann").dB)
    result = cursor_lines(
        service, path, cursor_norm=cursor, stft_options={"nFft": 256, "overlapPercent": 75, "window": "hann"}
    )
    assert result["windowStartNorm"] * frame.n_samples == pytest.approx(start)
    np.testing.assert_allclose(result["channels"][0]["values"], expected[0], atol=1e-4)


def test_multiple_sources_add_failure_remove_and_recompute() -> None:
    service = create_service()
    service.engine.load("first.wav", FIXTURE.read_bytes())
    service.engine.load("second.wav", FIXTURE.with_name("changing-stereo.wav").read_bytes())
    first = service.engine.get_file("/sources/first.wav")
    second = service.engine.get_file("/sources/second.wav")
    with pytest.raises(ValueError, match="Unable to read audio"):
        service.engine.load("bad.wav", b"not a wav")
    with pytest.raises(ValueError, match="already loaded"):
        service.engine.load("first.wav", FIXTURE.read_bytes())
    assert service.engine.get_file(first.path) is first
    service.engine.get_spectrogram(first.path, 256, 64, "hann")
    service.engine.cache_limit_bytes = first.frame_nbytes + second.frame_nbytes
    service.engine.get_spectrogram(second.path, 256, 64, "hann")
    assert service.engine.get_file(first.path) is first
    assert service.engine.get_file(second.path) is second
    assert not first.spectrograms
    service.engine.discard(first.path)
    with pytest.raises(ValueError, match="no longer selected"):
        service.engine.get_file(first.path)
    assert service.engine.get_file(second.path) is second
    service.engine.load("third.wav", FIXTURE.read_bytes())
    assert service.engine.get_file("/sources/third.wav").frame.n_samples == 8000


def test_eviction_drops_pair_spectra_of_other_sources_before_the_one_in_use() -> None:
    engine = create_service().engine
    engine.load("first.wav", FIXTURE.read_bytes())
    engine.load("second.wav", FIXTURE.with_name("changing-stereo.wav").read_bytes())
    first = engine.get_file("/sources/first.wav")
    second = engine.get_file("/sources/second.wav")
    pair_rows = np.zeros((3, 256))
    engine.put_pair_spectrum(first, ("pair",), ("ok", 0.0, 1.0, 4, False, pair_rows, {"unit": "dB"}))
    engine.cache_limit_bytes = first.frame_nbytes + second.frame_nbytes + pair_rows.nbytes
    engine.put_pair_spectrum(second, ("pair",), ("ok", 0.0, 1.0, 4, False, pair_rows.copy(), {"unit": "dB"}))
    assert not first.pair_spectra
    assert second.pair_spectra
    assert engine.cache_bytes <= engine.cache_limit_bytes

    engine.cache_limit_bytes = first.frame_nbytes + second.frame_nbytes
    engine.put_pair_spectrum(second, ("other",), ("ok", 0.0, 1.0, 4, False, pair_rows.copy(), {"unit": "dB"}))
    assert not second.pair_spectra
    assert engine.get_file(first.path) is first
    assert engine.get_file(second.path) is second


def test_aggregate_bounds_reject_before_decode_and_preserve_sources(monkeypatch) -> None:
    import browser_service as browser

    service = create_service()
    payload = FIXTURE.read_bytes()
    for index in range(8):
        service.engine.load(f"source-{index}.wav", payload)
    with pytest.raises(ValueError, match="8 files"):
        service.engine.load("ninth.wav", payload)
    service.engine.discard("/sources/source-0.wav")
    monkeypatch.setattr(browser, "MAX_TOTAL_INPUT_BYTES", len(payload) * 7)
    with pytest.raises(ValueError, match="total input"):
        service.engine.load("over-input.wav", payload)
    monkeypatch.setattr(browser, "MAX_TOTAL_INPUT_BYTES", len(payload) * 9)
    monkeypatch.setattr(browser, "MAX_TOTAL_DECODED_BYTES", 7 * 8000 * 2 * 4)
    with pytest.raises(ValueError, match="decoded audio"):
        service.engine.load("over-decoded.wav", payload)
    monkeypatch.setattr(browser, "MAX_TOTAL_DECODED_BYTES", 9 * 8000 * 2 * 4)
    monkeypatch.setattr(browser, "MAX_ESTIMATED_BYTES", 1)
    with pytest.raises(ValueError, match="memory budget"):
        service.engine.load("over-working.wav", payload)
    assert len(service.engine._files) == 7
    assert service.engine.get_file("/sources/source-1.wav").frame.n_samples == 8000


def test_export_plan_is_bounded_and_releases_only_recomputable_detail(monkeypatch) -> None:
    import json

    import browser_service as browser

    service = create_service()
    monkeypatch.setattr(browser, "service", service)
    service.engine.load("first.wav", FIXTURE.read_bytes())
    service.engine.load("second.wav", FIXTURE.with_name("changing-stereo.wav").read_bytes())
    first = service.engine.get_file("/sources/first.wav")
    service.engine.get_spectrogram(first.path, 256, 64, "hann")
    commands = [
        {"cmd": "export-wav-loop", "filePath": "/sources/first.wav", "startNorm": 0.5, "endNorm": 1},
        {"cmd": "export-wav-loop", "filePath": "/sources/second.wav", "startNorm": 0.2, "endNorm": 0.6},
    ]
    assert browser.prepare_export_json(json.dumps(commands)) == "{}"
    assert not first.spectrograms
    assert service.engine.get_file(first.path) is first
    assert "8 sources" in _input_error(browser.prepare_export_json("[]"))
    assert "Invalid export" in _input_error(browser.prepare_export_json("[null]"))
    monkeypatch.setattr(browser, "MAX_ESTIMATED_BYTES", 1)
    assert "Export exceeds" in _input_error(browser.prepare_export_json(json.dumps(commands)))
    assert len(service.engine._files) == 2


def test_auto_stft_valid_high_rate_wav_matches_native(tmp_path) -> None:
    import soundfile as sf

    from services.analysis_engine import AnalysisEngine
    from services.analysis_service import AnalysisService
    from services.analyzer import resolve_stft_params

    rate = 96000
    samples = np.sin(2 * np.pi * 500 * np.arange(16 * rate) / rate) * 0.4
    file_path = tmp_path / "auto-96k.wav"
    sf.write(file_path, samples, rate, subtype="PCM_16")
    browser = create_service()
    browser.engine.load("auto-96k.wav", file_path.read_bytes())
    native = AnalysisService(AnalysisEngine())
    assert resolve_stft_params(len(samples), None) == (2048, 2134, "hann")
    browser_result = browser.track_answers("/sources/auto-96k.wav")
    native_result = native.track_answers(file_path)
    assert browser_result["hopSize"] == native_result["hopSize"] == 2134
    browser_image = STORE.get(browser_result["channels"][0]["image"])
    native_image = STORE.get(native_result["channels"][0]["image"])
    assert isinstance(browser_image, ImageData) and isinstance(native_image, ImageData)
    np.testing.assert_array_equal(browser_image.values, native_image.values)
    np.testing.assert_array_equal(browser_image.xs, native_image.xs)


@pytest.mark.parametrize("payload", [b"", b"not a WAV", b"RIFF" + b"\0" * 4 + b"WAVE"])
def test_expected_browser_input_rejection_has_no_traceback(monkeypatch, payload) -> None:

    import browser_service

    monkeypatch.setattr(browser_service, "service", create_service())
    message = _input_error(browser_service.load_source("bad.wav", payload))
    assert message
    assert "Traceback" not in message
    assert "\n" not in message
    assert not browser_service.service.engine._files


def test_browser_unexpected_load_failure_is_not_hidden(monkeypatch) -> None:
    import browser_service

    def fail(*args):
        raise RuntimeError("unexpected internal failure")

    monkeypatch.setattr(browser_service, "service", create_service())
    monkeypatch.setattr(browser_service.service.engine, "load", fail)
    reply = json.loads(browser_service.load_source("selected.wav", FIXTURE.read_bytes()))
    assert reply == {
        "error": {"code": "internal-error", "kind": "analysis-failed", "message": "unexpected internal failure"}
    }


def test_release_all_sources_lets_the_same_identity_load_again() -> None:
    import browser_service

    browser_service.release_all_sources()
    assert "filePath" in json.loads(browser_service.load_source("selected.wav", FIXTURE.read_bytes()))
    assert json.loads(browser_service.release_all_sources()) == {}
    assert "filePath" in json.loads(browser_service.load_source("selected.wav", FIXTURE.read_bytes()))
    browser_service.release_all_sources()


def test_browser_internal_errors_log_the_traceback(monkeypatch, capsys) -> None:
    import browser_service

    def fail(*args):
        raise RuntimeError("unexpected internal failure")

    monkeypatch.setattr(browser_service, "service", create_service())
    monkeypatch.setattr(browser_service.service.engine, "load", fail)
    browser_service.load_source("selected.wav", FIXTURE.read_bytes())
    assert "Traceback" in capsys.readouterr().err

    monkeypatch.undo()
    _input_error(browser_service.load_source("bad.wav", b"not a wav"))
    assert capsys.readouterr().err == "", "input errors are expected and stay quiet"


def test_browser_dispatch_errors_carry_codes(monkeypatch) -> None:
    import browser_service

    monkeypatch.setattr(browser_service, "service", create_service())
    assert "filePath" in _input_error(browser_service.dispatch_json('{"cmd": "analyze", "requestId": "r"}'))
    assert "no longer selected" in _input_error(
        browser_service.dispatch_json('{"cmd": "analyze", "requestId": "r", "filePath": "/sources/gone.wav"}')
    )


def test_browser_limits_are_published_from_the_python_constants() -> None:
    import browser_service as browser

    limits = browser.browser_limits()
    assert first_violation(DEFINITIONS["BrowserLimits"], limits) is None
    assert limits == {
        "maxInputBytes": 80 * 1024 * 1024,
        "maxChannels": 8,
        "minSampleRateHz": 1000,
        "maxSampleRateHz": 96000,
        "maxSources": 8,
        "maxTotalInputBytes": 256 * 1024 * 1024,
        "maxExportBytes": 64 * 1024 * 1024,
    }
    with pytest.raises(ValueError, match="up to 80 MiB"):
        browser.create_service().engine.load("selected.wav", b"")


@pytest.mark.parametrize(("channels", "sample_bytes"), [(1, 2), (2, 2), (8, 4)])
def test_the_largest_file_loads_and_shows_its_spectrogram_on_its_own(channels: int, sample_bytes: int) -> None:
    import browser_service as browser
    from services.analyzer import resolve_stft_params

    # A 16-bit file decodes to float32 at twice its size; the published per-file limit must load and draw alone.
    # Eight channels: the longest take the browser records (32-bit float, recordingWav.ts) loads and draws alone.
    engine = create_service().engine
    payload = browser.MAX_INPUT_BYTES
    length = payload // sample_bytes // channels
    frame = length * channels * 4
    assert engine.estimated_bytes(payload * 2 + frame * 8) <= browser.MAX_ESTIMATED_BYTES
    n_fft, hop_length, _ = resolve_stft_params(length, None)
    # Once loaded, the payload counts as session input and the frame as retained detail.
    stft = browser.stft_working_bytes(length, channels, n_fft, hop_length)
    assert engine.estimated_bytes(0) + payload + frame * 2 + stft <= browser.MAX_ESTIMATED_BYTES


def test_a_file_that_loads_but_cannot_draw_its_spectrogram_is_refused_as_too_large(monkeypatch) -> None:
    import browser_service as browser

    # #1025: a 16-bit file of eight channels at the size limit passes the decode estimate, but its default STFT does
    # not fit; it is refused when it is opened, not drawn with "lower the overlap" the person never set.
    engine = create_service().engine
    channels, length = 8, browser.MAX_INPUT_BYTES // 2 // 8
    monkeypatch.setattr(
        browser.wd, "inspect", lambda payload, file_type: {"frames": length, "channels": channels, "samplerate": 48000}
    )
    payload = b"\0" * browser.MAX_INPUT_BYTES
    with pytest.raises(ValueError, match="File is too large") as refused:
        engine.load("eight.wav", payload)
    assert not engine.is_loaded("/sources/eight.wav"), (
        "Rule: a browser file whose default spectrogram is over the memory estimate is refused when it is opened "
        "(see python-backend/browser_service.py BrowserEngine.load). Fix: keep the default-STFT check in load()."
    )
    assert "VS Code" in str(refused.value)


def test_an_over_budget_file_alone_is_told_it_is_too_large(monkeypatch) -> None:
    import browser_service as browser

    engine = create_service().engine
    monkeypatch.setattr(browser, "MAX_ESTIMATED_BYTES", engine.estimated_bytes(0))
    with pytest.raises(ValueError, match="File is too large"):
        engine.load("selected.wav", FIXTURE.read_bytes())
    monkeypatch.undo()
    engine.load("selected.wav", FIXTURE.read_bytes())
    monkeypatch.setattr(browser, "MAX_ESTIMATED_BYTES", engine.estimated_bytes(0))
    with pytest.raises(ValueError, match="remove another track"):
        engine.load("other.wav", FIXTURE.read_bytes())


def test_estimated_bytes_counts_session_inputs_and_retained_detail() -> None:
    import browser_service as browser

    engine = create_service().engine
    baseline = browser.PYODIDE_BASELINE_BYTES + browser.DISPLAY_EXPORT_RESERVE
    assert engine.estimated_bytes(0) == baseline
    payload = FIXTURE.read_bytes()
    engine.load("selected.wav", payload)
    assert engine.is_loaded("/sources/selected.wav")
    assert not engine.is_loaded("/sources/other.wav")
    assert engine.estimated_bytes(10) == baseline + len(payload) + engine.cache_bytes * 2 + 10


@pytest.mark.parametrize("source_id", ["/etc/a.wav", "a/../b.wav", "a//b.wav", "a/./b.wav"])
def test_source_identity_rejects_paths_outside_sources(source_id: str) -> None:
    with pytest.raises(ValueError, match="Invalid source identity"):
        create_service().engine.load(source_id, FIXTURE.read_bytes())


def test_folder_sources_keep_their_relative_path() -> None:
    service = create_service()
    assert service.engine.load("rec/day1/A.WAV", FIXTURE.read_bytes()) == {"filePath": "/sources/rec/day1/A.WAV"}
    assert service.engine.get_file("/sources/rec/day1/A.WAV").path.name == "A.WAV"


@pytest.mark.parametrize("source_id", ["a.txt", "a/", "a.m4a"])
def test_load_rejects_types_wandas_cannot_read(source_id: str) -> None:
    with pytest.raises(ValueError, match="Unsupported file type"):
        create_service().engine.load(source_id, FIXTURE.read_bytes())


def _encoded(extension: str, data: np.ndarray, rate: int) -> bytes:
    if extension == ".csv":
        time = np.arange(len(data)) / rate
        rows = "\n".join(",".join(str(float(value)) for value in (t, *row)) for t, row in zip(time, data, strict=True))
        return f"time,left,right\n{rows}\n".encode()
    formats = {
        ".flac": ("FLAC", "PCM_16"),
        ".ogg": ("OGG", "VORBIS"),
        ".oga": ("OGG", "VORBIS"),
        ".opus": ("OGG", "OPUS"),
        ".mp3": ("MP3", "MPEG_LAYER_III"),
        ".aiff": ("AIFF", "PCM_16"),
        ".aif": ("AIFF", "PCM_16"),
        ".au": ("AU", "PCM_16"),
        ".snd": ("AU", "PCM_16"),
        ".caf": ("CAF", "PCM_16"),
        ".rf64": ("RF64", "PCM_16"),
        ".w64": ("W64", "PCM_16"),
        ".wav": ("WAV", "PCM_16"),
    }
    assert extension in formats, f"add an encoder for {extension}, which the bundled wandas now reads"
    container, subtype = formats[extension]
    buffer = io.BytesIO()
    sf.write(buffer, data, rate, format=container, subtype=subtype)
    return buffer.getvalue()


@pytest.mark.parametrize("extension", wd.supported_formats())
def test_load_accepts_every_format_wandas_reads(extension: str) -> None:
    rate = 8000
    time = np.arange(800) / rate
    data = np.column_stack([0.5 * np.sin(2 * np.pi * 440 * time), 0.25 * np.sin(2 * np.pi * 880 * time)])
    service = create_service()
    payload = _encoded(extension, data, rate)

    path = service.engine.load(f"folder/tone{extension}", payload)["filePath"]

    frame = service.engine.get_file(path).frame
    assert frame.sampling_rate == rate
    assert frame.shape == (2, 800)
    # Lossy codecs do not give the samples back exactly.
    if extension not in {".ogg", ".oga", ".opus", ".mp3"}:
        np.testing.assert_allclose(frame.data, data.T, atol=1e-4)


@pytest.mark.parametrize(("extension", "full_scale", "clipping"), [(".wav", True, "clipped"), (".csv", False, None)])
def test_browser_flags_clipping_only_for_sources_with_a_full_scale(
    extension: str, full_scale: bool, clipping: str | None
) -> None:
    rate = 8000
    time = np.arange(800) / rate
    amplitude = 1.0 if extension == ".wav" else np.sqrt(2)
    data = np.column_stack([amplitude * np.sin(2 * np.pi * 80 * time)] * 2)
    service = create_service()
    path = service.engine.load(f"tone{extension}", _encoded(extension, data, rate))["filePath"]

    channels = service.analyze(path)["channels"]

    assert [channel["fullScale"] for channel in channels] == [full_scale, full_scale]
    assert [channel["clipping"] for channel in channels] == [clipping, clipping]


def test_typescript_extension_list_matches_wandas() -> None:
    source = (Path(__file__).resolve().parents[1] / "src/shared/utils/audioTarget.ts").read_text(encoding="utf-8")
    listed = re.search(r"SUPPORTED_AUDIO_FILE_EXTENSIONS = new Set\(\[([^\]]*)\]\)", source)
    assert listed
    assert sorted(re.findall(r"'([^']+)'", listed[1])) == wd.supported_formats()


@pytest.mark.parametrize(
    ("payload", "reason"),
    [
        (b"time,x\n", "Cannot derive a sampling rate"),
        ("time,x\n" + "".join(f"{i / 1000},abc\n" for i in range(100)), "must be numeric"),
        ("time,x\n" + "".join(f"{(i % 10) / 1000},{i}\n" for i in range(100)), "Cannot derive a sampling rate"),
    ],
    ids=["header-only", "non-numeric", "non-monotonic-time"],
)
def test_unreadable_csv_is_an_input_error_on_one_line(monkeypatch, payload, reason: str) -> None:
    import browser_service

    monkeypatch.setattr(browser_service, "service", create_service())
    data = payload if isinstance(payload, bytes) else payload.encode()
    message = _input_error(browser_service.load_source("bad.csv", data))
    assert message.startswith("Unable to read CSV:")
    assert reason in message
    assert "\n" not in message
    assert not browser_service.service.engine._files


def test_csv_is_bounded_before_it_is_parsed(monkeypatch) -> None:
    import browser_service as browser

    def unexpected_read(*_args: object, **_kwargs: object) -> None:
        raise AssertionError("parsed a CSV that exceeds the memory budget")

    service = create_service()
    monkeypatch.setattr(browser, "MAX_ESTIMATED_BYTES", 1)
    monkeypatch.setattr(browser.wd, "read", unexpected_read)
    with pytest.raises(ValueError, match="memory budget"):
        service.engine.load("big.csv", b"time,x\n0,0\n")


def test_the_page_s_newest_seconds_become_the_strip_s_answers_and_go_when_the_take_ends() -> None:
    """The Web version's strip (#874): the page sends a take's newest samples, channel after channel; the Worker keeps
    only the newest LIVE_HELD_SECONDS of them as a Tracks row's answers, placed at their time in the take."""
    rate = 8000
    sent = int((LIVE_HELD_SECONDS + 1) * rate)
    t = np.arange(sent) / rate
    samples = np.stack([0.3 * np.sin(2 * np.pi * 440 * t), 0.2 * np.sin(2 * np.pi * 880 * t)]).astype("<f4")
    start = 5 * rate
    live = json.loads(keep_live_json("take-9", start, rate, 2, samples.tobytes()))
    held = int(round(LIVE_HELD_SECONDS * rate))
    fix = "Fix: python-backend/browser_service.py keep_live_json"
    assert first_violation(DEFINITIONS["RecordLiveResult"], live) is None, fix
    assert live["fromSeconds"] == (start + sent - held) / rate, f"{fix}: only the newest held seconds are kept"
    assert abs(live["toSeconds"] - (start + sent) / rate) < 1e-9
    keys = [key for channel in live["channels"] for key in channel.values()]
    assert len(live["channels"]) == 2 and len(keys) == 4 and all(STORE.get(key) is not None for key in keys)
    assert json.loads(end_live_json("take-9")) == {}
    assert all(STORE.get(key) is None for key in keys), f"{fix}: end_live_json lets the take's answers go"

    for bad in [(3, samples.tobytes()), (2, b"\0\0\0")]:
        reply = json.loads(keep_live_json("take-9", 0, rate, *bad))
        assert reply["error"]["code"] != INTERNAL_ERROR, "a malformed snapshot is turned down as input"


def test_a_file_read_for_one_answer_is_no_track_and_needs_no_room_among_them() -> None:
    """#993: with every track place taken, a tile's picture (or a scan) still reads its file; it counts in memory
    only."""
    import browser_service as browser

    service = create_service()
    payload = FIXTURE.read_bytes()
    for index in range(browser.MAX_SOURCES):
        service.engine.load(f"track-{index}.wav", payload)
    with pytest.raises(ValueError, match="session limit"):
        service.engine.load("one-more.wav", payload)
    path = service.engine.load("tile.wav", payload, passing=True)["filePath"]
    answers = service.tile_answers(path)
    assert answers["image"]
    service.engine.discard(path)
    # Let go, it leaves no place behind: the tracks are still full, and a passing read may come again.
    with pytest.raises(ValueError, match="session limit"):
        service.engine.load("one-more.wav", payload)
    service.engine.load("tile.wav", payload, passing=True)


def test_a_tile_s_stft_is_held_to_the_browser_budget_as_a_track_s_is(monkeypatch) -> None:
    """#993: a tile's picture is made from a whole STFT too: refused before it is computed where it would not fit."""
    import browser_service as browser

    service = create_service()
    # A picture kept already (another test's of the same fixture) is not made again.
    STORE.clear()
    path = service.engine.load("tile.wav", FIXTURE.read_bytes(), passing=True)["filePath"]
    # The fixture is short, so the budget is lowered until no STFT of it fits beside what is loaded.
    monkeypatch.setattr(browser, "MAX_ESTIMATED_BYTES", service.engine.estimated_bytes(0) + 1)
    with pytest.raises(ValueError, match="memory budget"):
        service.tile_answers(path)


@pytest.mark.parametrize(("source_format", "written"), [("PCM_16", "PCM_16"), ("PCM_24", "FLOAT"), ("FLOAT", "FLOAT")])
def test_a_region_is_written_and_counted_in_the_form_that_keeps_its_source_s_values(
    monkeypatch, source_format: str, written: str
) -> None:
    import browser_service as browser

    rule = "Rule: a region is written with the values of its source (#1291). Fix: load, prepare_export_json"
    samples = 0.5 * np.sin(np.arange(8000) / 7)
    encoded = io.BytesIO()
    sf.write(encoded, samples, 8000, format="WAV", subtype=source_format)
    service = create_service()
    monkeypatch.setattr(browser, "service", service)
    service.engine.load("a.wav", encoded.getvalue())
    command = {"cmd": "export-wav-loop", "filePath": "/sources/a.wav", "startNorm": 0.0, "endNorm": 1.0}
    payload = base64.b64decode(service.export_wav_loop("/sources/a.wav", start_norm=0.0, end_norm=1.0)["wavBase64"])
    assert sf.info(io.BytesIO(payload)).subtype == written, rule
    np.testing.assert_array_equal(sf.read(io.BytesIO(payload))[0], sf.read(io.BytesIO(encoded.getvalue()))[0], rule)
    # Room for exactly 16-bit samples: a float region is told to be too large before it is made.
    monkeypatch.setattr(browser, "MAX_EXPORT_BYTES", 8000 * 2 + 8 + 128)
    assert (browser.prepare_export_json(json.dumps([command])) == "{}") == (written == "PCM_16"), rule
