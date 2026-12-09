"""Tile pictures kept on disk (tile_store.py): a folder's tiles are not made again each time it is opened.

- A picture made is kept in the folder's file; asked again (the backend restarted, the memory store emptied), it is
  answered from the file without the recording being read, with the same answer and cells.
- A recording changed since, or other STFT settings or calibration, make the picture again; the file keeps one
  picture a recording, channel and axis.
- A recording too short for a picture is kept as such.
- A file that cannot be opened or written makes the tile without it; a file of another version is emptied.
"""

from __future__ import annotations

import sqlite3
from contextlib import closing
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

from services.analysis_engine import AnalysisEngine
from services.analysis_service import AnalysisService
from services.answer_store import EXTENTS, STORE
from services.tile_store import SCHEMA_VERSION, TileStore
from services.tracks_answers import ImageData
from transport.command_dispatch import dispatch, validate_request
from transport.protocol_schema import result_violation


def _sound(path: Path, frequency: float = 440.0, seconds: float = 1.0) -> Path:
    rate = 8000
    t = np.arange(int(rate * seconds)) / rate
    sf.write(path, (0.25 * np.sin(2 * np.pi * frequency * t)).astype(np.float32), rate, subtype="FLOAT")
    return path


def _fresh(monkeypatch: pytest.MonkeyPatch | None = None) -> AnalysisService:
    """A backend started afresh: nothing in memory; with ``monkeypatch``, one that cannot read a recording."""
    STORE.clear()
    EXTENTS.clear()
    service = AnalysisService(AnalysisEngine())
    if monkeypatch is not None:

        def unread(*_args: object, **_kwargs: object) -> object:
            raise AssertionError("the recording was read: the kept picture was not used")

        monkeypatch.setattr(service.engine, "get_analysis", unread)
        monkeypatch.setattr(service.engine, "get_file", unread)
    return service


def _rows(store: Path) -> int:
    with closing(sqlite3.connect(store)) as db, db:
        return int(db.execute("SELECT COUNT(*) FROM tiles").fetchone()[0])


def test_a_kept_picture_is_answered_from_the_file_without_reading_the_recording(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sound, store = _sound(tmp_path / "a.wav"), tmp_path / "tiles.sqlite"
    made = _fresh().tile_answers(sound, scale="log", store_path=str(store))
    picture = STORE.get(made["image"])
    assert isinstance(picture, ImageData)
    assert _rows(store) == 1

    again = _fresh(monkeypatch).tile_answers(sound, scale="log", store_path=str(store))
    assert again == made
    kept = STORE.get(again["image"])
    assert isinstance(kept, ImageData)
    np.testing.assert_array_equal(kept.values, picture.values)
    np.testing.assert_array_equal(kept.xs, picture.xs)
    np.testing.assert_array_equal(kept.ys, picture.ys)
    assert (kept.identity, kept.y_scale, kept.x_limits, kept.y_limits, kept.extent) == (
        picture.identity,
        picture.y_scale,
        picture.x_limits,
        picture.y_limits,
        picture.extent,
    )
    assert EXTENTS.has(str(again["imageExtent"]))


def test_through_the_command_the_store_is_named_by_store_path(tmp_path: Path) -> None:
    sound, store = _sound(tmp_path / "a.wav"), tmp_path / "tiles.sqlite"
    command = {"cmd": "tile-answers", "requestId": "r", "filePath": str(sound), "storePath": str(store)}
    answers = dict(dispatch(validate_request(command), _fresh()))
    assert result_violation("tile-answers", {"requestId": "r", **answers}) is None
    assert _rows(store) == 1


def test_a_changed_recording_or_other_settings_make_the_picture_again_in_place_of_the_old(tmp_path: Path) -> None:
    sound, store = _sound(tmp_path / "a.wav"), tmp_path / "tiles.sqlite"
    first = _fresh().tile_answers(sound, store_path=str(store))
    _sound(sound, frequency=1500.0, seconds=1.5)
    changed = _fresh().tile_answers(sound, store_path=str(store))
    assert changed["sourceVersion"] != first["sourceVersion"]
    assert changed["durationSeconds"] == pytest.approx(1.5)
    other = _fresh().tile_answers(
        sound, store_path=str(store), stft_options={"nFft": 256, "overlapPercent": 50, "window": "hann"}
    )
    assert other["windowSize"] == 256
    assert _rows(store) == 1, "one picture a recording, channel and axis"
    # Another axis is a picture of its own.
    _fresh().tile_answers(sound, scale="log", store_path=str(store))
    assert _rows(store) == 2


def test_a_recording_too_short_for_a_picture_is_kept_as_such(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    sound, store = _sound(tmp_path / "short.wav", seconds=0.1), tmp_path / "tiles.sqlite"
    options = {"nFft": 4096, "overlapPercent": 50, "window": "hann"}
    made = _fresh().tile_answers(sound, stft_options=options, store_path=str(store))
    assert made.get("noLevels") == "too-short"
    assert _fresh(monkeypatch).tile_answers(sound, stft_options=options, store_path=str(store)) == made


def test_a_file_that_cannot_be_opened_makes_the_tile_without_it(tmp_path: Path) -> None:
    sound = _sound(tmp_path / "a.wav")
    # A folder where the file should be: SQLite cannot open it.
    answers = _fresh().tile_answers(sound, store_path=str(tmp_path))
    assert isinstance(STORE.get(answers["image"]), ImageData)


def test_a_file_of_another_version_is_emptied(tmp_path: Path) -> None:
    sound, store = _sound(tmp_path / "a.wav"), tmp_path / "tiles.sqlite"
    _fresh().tile_answers(sound, store_path=str(store))
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("UPDATE meta SET value = ? WHERE key = 'schema'", (str(SCHEMA_VERSION + 1),))
    TileStore(store).close()
    assert _rows(store) == 0


def test_a_picture_made_by_other_code_is_made_again(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    from services import tile_answers, tile_store

    sound, store = _sound(tmp_path / "a.wav", seconds=3.0), tmp_path / "tiles.sqlite"
    _fresh().tile_answers(sound, store_path=str(store))
    # Another rule of thinning (an update of the backend or of wandas): the kept picture is not the answer any more.
    monkeypatch.setattr(tile_answers, "TILE_COLUMNS", 8)
    monkeypatch.setattr(tile_store, "maker", lambda: "another")
    again = _fresh().tile_answers(sound, store_path=str(store))
    picture = STORE.get(again["image"])
    assert isinstance(picture, ImageData)
    assert picture.values.shape[1] <= 8
    assert _rows(store) == 1


def test_a_row_that_cannot_be_read_or_a_damaged_file_is_made_again(tmp_path: Path) -> None:
    sound, store = _sound(tmp_path / "a.wav"), tmp_path / "tiles.sqlite"
    made = _fresh().tile_answers(sound, store_path=str(store))
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("UPDATE tiles SET picture = ?", (b"PK not a zip",))
    assert _fresh().tile_answers(sound, store_path=str(store)) == made
    with closing(sqlite3.connect(store)) as db, db:
        db.execute("UPDATE tiles SET answer = 'null'")
    assert _fresh().tile_answers(sound, store_path=str(store)) == made
    for name in (store, Path(f"{store}-wal"), Path(f"{store}-shm")):
        name.unlink(missing_ok=True)
    store.write_bytes(b"this is not a database at all, just some bytes" * 100)
    assert _fresh().tile_answers(sound, store_path=str(store)) == made
    assert _rows(store) == 1, "the damaged file is made afresh and keeps the picture"


def test_several_openers_at_once_keep_every_picture(tmp_path: Path) -> None:
    import threading

    sounds = [_sound(tmp_path / f"s{i}.wav", 300.0 + 50 * i) for i in range(6)]
    store = tmp_path / "tiles.sqlite"
    service = _fresh()
    errors: list[BaseException] = []

    def ask(path: Path) -> None:
        try:
            service.tile_answers(path, store_path=str(store))
        except BaseException as error:  # noqa: BLE001 - reported by the assert below
            errors.append(error)

    threads = [threading.Thread(target=ask, args=(path,)) for path in sounds]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(60)
    assert errors == []
    assert _rows(store) == len(sounds), "a first opener never empties a picture another one has just written"


def test_the_maker_covers_every_backend_file_a_picture_may_be_made_by() -> None:
    from services import tile_store

    root = Path(tile_store.__file__).resolve().parents[1]
    covered = {path for folder in tile_store._MAKERS for path in (root / folder).rglob("*.py")}
    for needed in ("services/tile_answers.py", "services/calibration_profile.py", "frames/level_identity.py"):
        assert root / needed in covered, f"Fix: tile_store._MAKERS must cover {needed} (it decides a picture's values)"


def test_a_damaged_file_that_cannot_be_removed_keeps_pictures_in_memory_only(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    sound, store = _sound(tmp_path / "a.wav"), tmp_path / "tiles.sqlite"
    store.write_bytes(b"this is not a database at all, just some bytes" * 100)

    def refuse(*_args: object, **_kwargs: object) -> None:
        raise PermissionError("held by another process")

    monkeypatch.setattr(Path, "unlink", refuse)
    answers = _fresh().tile_answers(sound, store_path=str(store))
    assert isinstance(STORE.get(answers["image"]), ImageData)
