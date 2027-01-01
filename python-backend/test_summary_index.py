from __future__ import annotations

import os
import sqlite3
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
import wandas as wd

from services import summary_index
from services.analysis_engine import file_content_id, file_version, source_dtype
from services.analysis_service import octave_bands
from services.calibration_profile import ResolvedChannelCalibration, resolve_calibration_profile, source_channel_peaks
from services.summary_index import (
    BAND_CENTRE_LIMIT,
    BAND_LEVEL_TOLERANCE_DB,
    DEFAULT_DEFINITION,
    LEVEL_TOLERANCE_DB,
    SummaryIndex,
    Target,
    band_fmax,
    exact_centre,
    levels,
    summarize,
)


def _write(path: Path, fs: int = 16000, seconds: float = 1.0, freq: float = 1000.0, amplitude: float = 0.25) -> Path:
    t = np.arange(int(fs * seconds)) / fs
    tone = amplitude * np.sin(2 * np.pi * freq * t)
    sf.write(path, np.stack([tone, 0.5 * tone], axis=1), fs, subtype="PCM_16")
    return path


def _target(root: Path, name: str) -> Target:
    return Target(name, file_version((root / name).stat()))


def test_a_row_holds_wandas_own_answers_for_the_channel_as_read(tmp_path: Path) -> None:
    file = _write(tmp_path / "a.wav")
    summary = summarize(file, 1, DEFAULT_DEFINITION)

    frame = wd.read(file, dtype=source_dtype(file)).get_channel(1)
    assert summary["rms"] == {"A": float(frame.a_weighting().rms[0]), "Z": float(frame.rms[0])}
    third = frame.noct_spectrum(fmin=25.0, fmax=6300.0, n=3)
    assert summary["bands"][0]["freqs"] == [float(f) for f in third.freqs]
    assert summary["bands"][0]["rms"] == [float(v) for v in np.asarray(third.data).ravel()]
    assert (summary["fs"], summary["durationS"]) == (16000, 1.0)
    channel = frame.channels[0]
    assert (summary["unit"], summary["ref"], summary["levelLabel"]) == (
        channel.unit,
        channel.ref,
        channel.level_reference.label,
    )


def test_a_silent_recording_is_zero_not_a_floor_level(tmp_path: Path) -> None:
    sf.write(tmp_path / "silent.wav", np.zeros((16000, 2)), 16000, subtype="PCM_16")
    summary = summarize(tmp_path / "silent.wav", 0, DEFAULT_DEFINITION)

    assert summary["rms"] == {"A": 0.0, "Z": 0.0}
    assert set(summary["bands"][0]["rms"]) == {0.0}
    assert summary["peaks"] == [0.0, 0.0]


def test_a_copy_that_keeps_size_and_modification_time_is_a_changed_recording(tmp_path: Path) -> None:
    _write(tmp_path / "a.wav")
    index = SummaryIndex(tmp_path / "summary.sqlite")
    index.build(tmp_path, [_target(tmp_path, "a.wav")])
    stat = (tmp_path / "a.wav").stat()

    _write(tmp_path / "other.wav", amplitude=0.5)
    os.replace(tmp_path / "other.wav", tmp_path / "a.wav")
    os.utime(tmp_path / "a.wav", ns=(stat.st_atime_ns, stat.st_mtime_ns))

    after = (tmp_path / "a.wav").stat()
    assert (after.st_size, after.st_mtime_ns) == (stat.st_size, stat.st_mtime_ns)
    assert [t.path for t in index.plan([_target(tmp_path, "a.wav")]).changed] == ["a.wav"]


def test_a_row_holds_what_a_calibration_profile_of_the_file_is_checked_against(tmp_path: Path) -> None:
    file = _write(tmp_path / "a.wav")
    summary = summarize(file, 1, DEFAULT_DEFINITION)

    source = wd.read(file, dtype=source_dtype(file))
    assert summary["labels"] == [str(label) for label in source.labels]
    assert len(summary["labels"]) == source.n_channels
    assert summary["peaks"] == list(source_channel_peaks(source)) and min(summary["peaks"]) > 0.0


# 22,250 and 44,250–44,750 Hz: rates where wandas alone would name one 1/1-octave band more.
@pytest.mark.parametrize("rate", [8000, 16000, 22050, 22250, 44100, 44250, 44500, 44750, 48000, 96000])
def test_the_highest_band_is_the_one_the_band_view_of_the_recording_ends_at(rate: int) -> None:
    frame = wd.ChannelFrame.from_numpy(np.zeros((1, rate)), sampling_rate=rate)
    ends = {spec["n"]: band_fmax(frame, spec) for spec in DEFAULT_DEFINITION["bands"]}
    assert ends == {n: octave_bands(n, rate).centers_hz[-1] for n in (1, 3)}, (
        "Rule: a recording has the same bands in Trend and in the band view. "
        "Fix: band_fmax (services/summary_index.py), octave_bands (services/analysis_service.py)"
    )


def test_bands_above_what_the_rate_can_hold_are_absent_not_low(tmp_path: Path) -> None:
    low = summarize(_write(tmp_path / "low.wav", fs=16000), 0, DEFAULT_DEFINITION)
    high = summarize(_write(tmp_path / "high.wav", fs=48000), 0, DEFAULT_DEFINITION)

    for low_bands, high_bands in zip(low["bands"], high["bands"], strict=True):
        n = low_bands["n"]
        assert max(exact_centre(f, n) for f in low_bands["freqs"]) <= BAND_CENTRE_LIMIT * 8000
        assert len(low_bands["freqs"]) < len(high_bands["freqs"])
        assert high_bands["freqs"][: len(low_bands["freqs"])] == low_bands["freqs"]
    assert low["bands"][1]["freqs"][-1] == 4000.0  # the 8 kHz octave's exact centre (7943 Hz) is above 0.88 x 8 kHz


def test_the_plan_names_new_changed_unchanged_failed_and_missing_recordings(tmp_path: Path) -> None:
    for name in ("a.wav", "b.wav", "gone.wav"):
        _write(tmp_path / name)
    (tmp_path / "bad.wav").write_bytes(b"not audio")
    index = SummaryIndex(tmp_path / "summary.sqlite")
    first = [_target(tmp_path, name) for name in ("a.wav", "b.wav", "gone.wav", "bad.wav")]
    assert len(index.plan(first).todo) == 4
    index.build(tmp_path, first)

    _write(tmp_path / "b.wav", amplitude=0.5)
    os.utime(tmp_path / "b.wav", ns=(1, 1))
    _write(tmp_path / "c.wav")
    now = [_target(tmp_path, name) for name in ("a.wav", "b.wav", "bad.wav", "c.wav")]
    plan = index.plan(now)

    assert [t.path for t in plan.new] == ["c.wav"]
    assert [t.path for t in plan.changed] == ["b.wav"]
    assert (plan.unchanged, plan.failed, plan.missing) == (1, 1, 1)


def test_a_recording_that_cannot_be_read_is_a_failed_row_with_its_reason(tmp_path: Path) -> None:
    (tmp_path / "bad.wav").write_bytes(b"not audio")
    index = SummaryIndex(tmp_path / "summary.sqlite")
    index.build(tmp_path, [_target(tmp_path, "bad.wav")])

    [row] = index.rows()
    assert row["status"] == "failed" and row["summary"] is None
    assert row["reason"]


def test_a_stopped_build_keeps_the_rows_it_wrote_and_the_next_plan_asks_only_the_rest(tmp_path: Path) -> None:
    names = [f"r{i}.wav" for i in range(4)]
    for name in names:
        _write(tmp_path / name)
    targets = [_target(tmp_path, name) for name in names]
    index = SummaryIndex(tmp_path / "summary.sqlite")
    written: list[int] = []
    index.build(
        tmp_path, targets, should_stop=lambda: len(written) >= 2, on_row=lambda done, total: written.append(done)
    )

    index.close()
    reopened = SummaryIndex(tmp_path / "summary.sqlite")
    assert [(row["path"], row["channel"]) for row in reopened.rows()] == [(n, ch) for n in names[:2] for ch in (0, 1)]
    assert [t.path for t in reopened.plan(targets).todo] == names[2:]


def test_rows_built_in_parallel_are_the_rows_built_one_by_one(tmp_path: Path) -> None:
    names = [f"r{i}.wav" for i in range(3)]
    for i, name in enumerate(names):
        _write(tmp_path / name, freq=500.0 * (i + 1))
    targets = [_target(tmp_path, name) for name in names]
    serial = SummaryIndex(tmp_path / "serial.sqlite")
    serial.build(tmp_path, targets)
    parallel = SummaryIndex(tmp_path / "parallel.sqlite")
    parallel.build(tmp_path, targets, jobs=2)

    assert [row["summary"] for row in parallel.rows()] == [row["summary"] for row in serial.rows()]


def test_a_table_written_under_another_schema_is_refused(tmp_path: Path) -> None:
    index = SummaryIndex(tmp_path / "summary.sqlite")
    index._db.execute("UPDATE meta SET value = '0' WHERE key = 'schema'")
    index._db.commit()
    index.close()

    with pytest.raises(ValueError, match="schema 0"):
        SummaryIndex(tmp_path / "summary.sqlite")


def test_a_file_changed_after_it_was_planned_is_not_kept_as_its_answer(tmp_path: Path) -> None:
    file = _write(tmp_path / "a.wav")
    planned = _target(tmp_path, "a.wav")
    _write(file, amplitude=0.5)
    os.utime(file, ns=(planned.version[1] + 10**9, planned.version[1] + 10**9))
    index = SummaryIndex(tmp_path / "summary.sqlite")
    index.build(tmp_path, [planned])

    [row] = index.rows()
    assert (row["status"], row["summary"]) == ("failed", None)
    assert [t.path for t in index.plan([_target(tmp_path, "a.wav")]).changed] == ["a.wav"]


def test_a_band_whose_upper_edge_reaches_nyquist_is_absent(tmp_path: Path) -> None:
    # At 44.1 kHz the 16 kHz octave's centre (15849 Hz) is below 0.88 x Nyquist but its upper edge (22387 Hz) is not.
    summary = summarize(_write(tmp_path / "cd.wav", fs=44100), 0, DEFAULT_DEFINITION)

    assert summary["bands"][1]["freqs"][-1] == 8000.0
    assert len(summary["bands"][1]["rms"]) == len(summary["bands"][1]["freqs"])


def test_a_recording_removed_after_it_was_read_is_a_failed_row_and_the_build_goes_on(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    _write(tmp_path / "gone.wav")
    _write(tmp_path / "kept.wav")
    targets = [_target(tmp_path, "gone.wav"), _target(tmp_path, "kept.wav")]
    original = summary_index.summarize_recording

    def summarize_then_remove(file: str | Path, definition: summary_index.Definition) -> summary_index.Made:
        made = original(file, definition)
        if Path(file).name == "gone.wav":
            Path(file).unlink()
        return made

    monkeypatch.setattr(summary_index, "summarize_recording", summarize_then_remove)
    index = SummaryIndex(tmp_path / "table.sqlite")
    index.build(tmp_path, targets)

    rows = {row["path"]: row for row in index.rows() if row["channel"] == 0}
    assert [row["path"] for row in index.rows()] == ["gone.wav", "kept.wav", "kept.wav"]  # one row says why
    assert rows["gone.wav"]["status"] == "failed"
    assert rows["gone.wav"]["reason"].startswith("FileNotFoundError")
    assert rows["kept.wav"]["status"] == "ok"


def test_a_recording_with_a_nan_sample_is_a_failed_row_not_nan_answers(tmp_path: Path) -> None:
    tone = 0.25 * np.sin(2 * np.pi * 1000 * np.arange(16000) / 16000)
    tone[100] = np.nan
    sf.write(tmp_path / "nan.wav", tone, 16000, subtype="FLOAT")
    index = SummaryIndex(tmp_path / "table.sqlite")
    index.build(tmp_path, [_target(tmp_path, "nan.wav")])

    (row,) = index.rows()
    assert (row["status"], row["summary"]) == ("failed", None)
    assert "finite" in row["reason"]


def test_a_long_recording_left_in_its_file_has_the_levels_of_one_in_memory(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    noise = np.random.default_rng(1474).normal(0, 0.1, (12 * 48000, 2)) * [1.0, 0.3]
    sf.write(tmp_path / "long.wav", noise, 48000, subtype="PCM_16")
    held = summary_index.summarize_recording(tmp_path / "long.wav", DEFAULT_DEFINITION)
    monkeypatch.setattr("services.analysis_engine.HELD_FRAME_BYTES", 1024)
    longest: list[int] = []
    read = sf.SoundFile.read

    def counted(self: sf.SoundFile, frames: int = -1, *args: object, **options: object) -> np.ndarray:
        got = read(self, frames, *args, **options)
        longest.append(len(got))
        return got

    monkeypatch.setattr(sf.SoundFile, "read", counted)
    monkeypatch.setattr("services.analysis_engine.PART_SAMPLES", 1 << 18)
    parts = summary_index.summarize_recording(tmp_path / "long.wav", DEFAULT_DEFINITION)
    assert longest and max(longest) < len(noise), (
        f"{max(longest, default=0)} of {len(noise)} samples were read at once. Rule: a long recording is summarized"
        " part by part (docs/architecture.md). Fix: summarize_recording (services/summary_index.py)"
    )
    for (one, _), (other, _) in zip(held, parts, strict=True):
        assert one is not None and other is not None
        assert (one["labels"], one["peaks"], one["contentId"]) == (other["labels"], other["peaks"], other["contentId"])
        made, expected = levels(other), levels(one)
        assert made["leq"] == pytest.approx(expected["leq"], abs=summary_index.LEVEL_TOLERANCE_DB)
        for bands, wanted in zip(made["bands"], expected["bands"], strict=True):
            assert bands["freqs"] == wanted["freqs"]
            assert bands["db"] == pytest.approx(wanted["db"], abs=summary_index.BAND_LEVEL_TOLERANCE_DB)


def test_a_channel_without_an_answer_leaves_the_others_theirs(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    file = _write(tmp_path / "a.wav")
    whole = summary_index.summarize_recording(file, DEFAULT_DEFINITION)
    weighted = summary_index._weighted_rms

    def refusing(frame: wd.ChannelFrame, weighting: str) -> list[float]:
        if whole[0][0] is not None and whole[0][0]["labels"][0] in [str(label) for label in frame.labels]:
            raise ValueError("this channel has no level")
        return weighted(frame, weighting)

    monkeypatch.setattr(summary_index, "_weighted_rms", refusing)
    made = summary_index.summarize_recording(file, DEFAULT_DEFINITION)
    assert made[0] == (None, "ValueError: this channel has no level")
    assert made[1:] == whole[1:] and len(made) > 1


def _calibration(factor: float, unit: str = "Pa", ref: float = 2e-5) -> ResolvedChannelCalibration:
    return ResolvedChannelCalibration(0, "ch", "calibrated", "manual", factor, unit, ref)


def _wandas_levels(file: Path, channel: int, calibration: ResolvedChannelCalibration | None, fmax: float):
    """The levels wandas computes from the recording itself, calibrated first."""
    frame = wd.read(file, dtype=source_dtype(file)).get_channel(channel)
    if calibration is not None:
        frame = frame.with_calibration({0: calibration.to_wandas()})
    third = frame.noct_spectrum(fmin=25.0, fmax=fmax, n=3)
    return (
        {"A": float(frame.leq("A")[0]), "Z": float(frame.leq("Z")[0])},
        [float(v) for v in np.asarray(third.dB).ravel()],
        frame.channels[0].level_reference,
    )


@pytest.mark.parametrize("subtype", ["PCM_16", "PCM_24", "FLOAT"])
@pytest.mark.parametrize("amplitude", [0.25, 1e-4])
@pytest.mark.parametrize("factor", [None, 20.0, 1e-6, 1e6])
def test_levels_from_a_row_are_the_levels_wandas_computes_from_the_calibrated_recording(
    tmp_path: Path, subtype: str, amplitude: float, factor: float | None
) -> None:
    rng = np.random.default_rng(3)
    noise = amplitude * rng.uniform(-1.0, 1.0, size=(16000, 2))
    file = tmp_path / "noise.wav"
    sf.write(file, noise, 16000, subtype=subtype)
    calibration = None if factor is None else _calibration(factor)

    made = levels(summarize(file, 1, DEFAULT_DEFINITION), calibration)
    leq, bands, reference = _wandas_levels(file, 1, calibration, fmax=6300.0)

    assert made["calibrated"] is (factor is not None)
    assert (made["unit"], made["levelLabel"]) == (reference.reference_unit, reference.label)
    for weighting, expected in leq.items():
        assert abs(made["leq"][weighting] - expected) <= LEVEL_TOLERANCE_DB, weighting
    assert len(made["bands"][0]["db"]) == len(bands)
    assert max(abs(a - b) for a, b in zip(made["bands"][0]["db"], bands, strict=True)) <= BAND_LEVEL_TOLERANCE_DB


@pytest.mark.parametrize(
    ("calibration", "expected"),
    [
        # A full-scale sine's RMS is 1/sqrt(2): 20 log10(1/sqrt(2)) = -10 log10(2).
        (None, -3.010299956639812),
        # 20 Pa at full scale re 20 uPa is 120 dB more.
        ((20.0, "Pa", 2e-5), 116.98970004336019),
        # A factor of 1e6 or 1e-6 with a reference of 1 is 120 dB more or less.
        ((1e6, "V", 1.0), 116.98970004336019),
        ((1e-6, "V", 1.0), -123.01029995663981),
    ],
)
def test_levels_of_a_full_scale_sine_are_the_hand_derived_ones(
    tmp_path: Path, calibration: tuple[float, str, float] | None, expected: float
) -> None:
    summary = summarize(_write(tmp_path / "a.wav"), 0, DEFAULT_DEFINITION)
    rms = 0.5**0.5
    summary["rms"] = {"A": rms, "Z": rms}
    summary["bands"] = [{"n": 3, "freqs": [1000.0], "rms": [rms]}]

    made = levels(summary, None if calibration is None else _calibration(*calibration))

    # No sound is read here, so only float64 rounding is allowed for.
    assert [made["leq"]["A"], made["leq"]["Z"], *made["bands"][0]["db"]] == pytest.approx(
        [expected] * 3, rel=0, abs=1e-9
    )


@pytest.mark.parametrize("factor", [None, 20.0])
def test_levels_of_a_silent_row_are_wandas_floor_whatever_the_factor(tmp_path: Path, factor: float | None) -> None:
    file = tmp_path / "silent.wav"
    sf.write(file, np.zeros((16000, 2)), 16000, subtype="PCM_16")
    calibration = None if factor is None else _calibration(factor)

    made = levels(summarize(file, 0, DEFAULT_DEFINITION), calibration)
    leq, bands, _reference = _wandas_levels(file, 0, calibration, fmax=6300.0)

    assert made["leq"] == leq
    assert made["bands"][0]["db"] == bands


def test_a_row_names_the_content_a_calibration_of_the_file_is_entered_for(tmp_path: Path) -> None:
    file = _write(tmp_path / "a.wav")
    summary = summarize(file, 0, DEFAULT_DEFINITION)

    assert summary["contentId"] == file_content_id(file)
    # The calibration the track screen stores for this content resolves for the row as it does for the track.
    source = wd.read(file, dtype=source_dtype(file))
    profile = {
        "schemaVersion": 1,
        "channels": [
            {
                "channelIndex": index,
                "expectedLabel": label,
                "status": "calibrated",
                "source": "manual",
                "factor": 20.0,
                "unit": "Pa",
                "referenceValue": 2e-5,
                "sourceContentId": summary["contentId"] if index == 0 else "sha256:other",
            }
            for index, label in enumerate(summary["labels"])
        ],
    }
    resolved = resolve_calibration_profile(profile, source, source_content_id=summary["contentId"])
    assert levels(summary, resolved.channels[0])["calibrated"] is True
    assert levels(summary, resolved.channels[1])["calibrated"] is False


def test_a_build_reads_a_recording_once_and_writes_a_row_for_every_channel_of_it(tmp_path: Path) -> None:
    file = _write(tmp_path / "a.wav")  # two channels, the second at half the first
    index = SummaryIndex(tmp_path / "summary.sqlite")
    target = _target(tmp_path, "a.wav")
    assert index.build(tmp_path, [target]) == 1  # one recording

    rows = index.rows()
    assert [(row["path"], row["channel"], row["status"]) for row in rows] == [("a.wav", 0, "ok"), ("a.wav", 1, "ok")]
    for row in rows:
        assert row["summary"] == summarize(file, row["channel"], DEFAULT_DEFINITION)
    # The plan counts recordings, not their channels.
    plan = index.plan([target])
    assert (plan.todo, plan.unchanged, plan.missing) == ([], 1, 0)


def test_a_recording_read_again_with_fewer_channels_leaves_no_row_of_the_channel_it_lost(tmp_path: Path) -> None:
    _write(tmp_path / "a.wav")
    index = SummaryIndex(tmp_path / "summary.sqlite")
    index.build(tmp_path, [_target(tmp_path, "a.wav")])
    tone = 0.25 * np.sin(2 * np.pi * 1000 * np.arange(8000) / 16000)
    sf.write(tmp_path / "a.wav", tone, 16000, subtype="PCM_16")
    index.build(tmp_path, index.plan([_target(tmp_path, "a.wav")]).todo)

    assert [row["channel"] for row in index.rows()] == [0]


def test_a_table_of_the_schema_that_held_one_channel_is_emptied_so_every_channel_is_read(tmp_path: Path) -> None:
    _write(tmp_path / "a.wav")
    index = SummaryIndex(tmp_path / "summary.sqlite")
    index.build(tmp_path, [_target(tmp_path, "a.wav")])
    index._db.execute("DELETE FROM rows WHERE channel > 0")
    index._db.execute("UPDATE meta SET value = '3' WHERE key = 'schema'")
    index._db.execute("INSERT OR REPLACE INTO meta VALUES ('seconds_per_row', '0.5')")
    index._db.commit()
    index.close()

    reopened = SummaryIndex(tmp_path / "summary.sqlite")
    assert reopened.rows() == []
    assert reopened.seconds_per_row() is None  # timed for one channel: no estimate until an update times a recording
    assert [t.path for t in reopened.plan([_target(tmp_path, "a.wav")]).new] == ["a.wav"]


def _cut_in_half(file: Path) -> None:
    held = file.read_bytes()
    file.write_bytes(held[: len(held) // 2])


def _overwrite(file: Path) -> None:
    file.write_bytes(b"not a database" * 1000)


def _spoil_all_but_the_first_page(file: Path) -> None:
    held = file.read_bytes()
    file.write_bytes(held[:4096] + b"\xa5" * (len(held) - 4096))


@pytest.mark.parametrize("damage", [_cut_in_half, _overwrite, _spoil_all_but_the_first_page])
@pytest.mark.parametrize("first", ["plan", "rows", "build"])
def test_a_damaged_table_is_made_afresh_by_whichever_step_meets_it(tmp_path: Path, damage, first: str) -> None:
    file = tmp_path / "t.sqlite"
    names = [f"r{i}.wav" for i in range(4)]
    for name in names:
        _write(tmp_path / name, seconds=0.3)
    targets = [_target(tmp_path, name) for name in names]
    index = SummaryIndex(file)
    index.build(tmp_path, targets)
    index.close()
    damage(file)

    index = SummaryIndex(file)
    if first == "plan":
        assert len(index.plan(targets).new) == 4
    elif first == "rows":
        assert index.rows() == []
    index.build(tmp_path, targets)
    assert {row["path"] for row in index.rows()} == set(names)
    index.close()
    reopened = SummaryIndex(file)
    assert reopened.plan(targets).unchanged == 4, "the table made afresh is kept like any other"


def test_a_table_that_is_locked_is_not_taken_for_a_damaged_one(tmp_path: Path) -> None:
    file = tmp_path / "t.sqlite"
    _write(tmp_path / "a.wav", seconds=0.3)
    index = SummaryIndex(file)
    index.build(tmp_path, [_target(tmp_path, "a.wav")])
    with sqlite3.connect(file) as other:
        other.execute("BEGIN EXCLUSIVE")
        index._db.execute("PRAGMA busy_timeout = 0")  # noqa: SLF001 - no need to wait for the refusal
        with pytest.raises(sqlite3.OperationalError, match="locked"):
            index.rows()
        other.rollback()
    assert len(index.rows()) == 2


def test_an_update_goes_on_when_another_connection_makes_the_damaged_table_afresh(tmp_path: Path) -> None:
    file = tmp_path / "t.sqlite"
    names = [f"r{i}.wav" for i in range(3)]
    for name in names:
        _write(tmp_path / name, seconds=0.3)
    targets = [_target(tmp_path, name) for name in names]
    update = SummaryIndex(file)
    update.build(tmp_path, targets)
    held = file.read_bytes()
    # The last page, of the last rows: a screen that reads them all meets it, the update's first row does not.
    file.write_bytes(held[:-4096] + b"\xa5" * 4096)
    if os.name == "nt":
        with pytest.raises(sqlite3.DatabaseError):  # a file an update holds open cannot be removed there
            SummaryIndex(file).rows()
        return
    assert SummaryIndex(file).rows() == []
    update.build(tmp_path, targets[:1])
    update.keep_seconds_per_row(2.0)
    assert {row["path"] for row in SummaryIndex(file).rows()} == {"r0.wav"}
    assert update.seconds_per_row() == 2.0


def test_a_table_that_cannot_be_opened_says_so(tmp_path: Path) -> None:
    with pytest.raises(sqlite3.OperationalError, match="unable to open database file"):
        SummaryIndex(tmp_path / "no-such-folder" / "t.sqlite")
