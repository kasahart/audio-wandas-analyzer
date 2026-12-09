"""Tile pictures kept on disk between sessions: a folder's tiles are not made again each time it is opened.

A tile's picture (services/tile_answers.py) is kept in memory for the figure service, which forgets it when the
backend ends or the store is full. This file keeps each one too, in one SQLite file a folder (the host names it),
so a tile is drawn from it without the recording being read again. Nothing here decides a value: a row is a
picture made by ``AnalysisService.tile_answers`` and its answer, as they were made.

A row is one recording's channel on one frequency axis (log or linear): the version of the file it was made from
(``source``: the path and ``file_version``, as the engine names a read of the file) and the settings it was asked
with (``asked``: the STFT settings and the calibration given) say whether it is still the answer. A row of another
version or other settings is replaced by the next picture made, so the file holds at most one picture a recording,
channel and axis.

The file is only a store: one written by another version of this file is emptied, not read, and a file that cannot
be read or written makes the tile without it (``TileStore.open`` answers None).
"""

from __future__ import annotations

import io
import json
import logging
import sqlite3
import time
from collections.abc import Mapping
from pathlib import Path
from typing import cast

import numpy as np

from services.analysis_engine import file_version
from services.tracks_answers import ImageData, XScale, answer_key

LOG = logging.getLogger(__name__)

#: Bump when a row's columns, its answer's JSON or its picture's arrays change: a file of another version is emptied.
SCHEMA_VERSION = 1


def source_of(file_path: str | Path) -> tuple[str, str]:
    """A recording's path as the store names it and the version of the file there now (the engine's ``input_id``:
    a picture made from this read of it says the same). Raises OSError when the file is not there."""
    path = Path(file_path).expanduser().resolve()
    return str(path), json.dumps([str(path), *file_version(path.stat())])


def asked_of(stft_options: Mapping[str, object] | None, calibration_profile: object) -> str:
    """The settings a picture was asked with, as one key: the STFT settings and the calibration as given."""
    return answer_key("tile-asked", dict(stft_options) if stft_options else None, calibration_profile or None)


def _picture_bytes(picture: ImageData) -> bytes:
    meta = {
        "identity": list(picture.identity),
        "yScale": picture.y_scale,
        "xLimits": list(picture.x_limits),
        "yLimits": list(picture.y_limits),
        "extent": list(picture.extent) if picture.extent is not None else None,
    }
    out = io.BytesIO()
    np.savez_compressed(
        out,
        xs=picture.xs,
        ys=picture.ys,
        values=picture.values,
        meta=np.frombuffer(json.dumps(meta).encode(), np.uint8),
    )
    return out.getvalue()


def _picture_of(data: bytes) -> ImageData:
    with np.load(io.BytesIO(data), allow_pickle=False) as arrays:
        meta = json.loads(bytes(arrays["meta"]).decode())
        unit, ref, label = meta["identity"]
        extent = meta["extent"]
        return ImageData(
            xs=np.array(arrays["xs"]),
            ys=np.array(arrays["ys"]),
            values=np.array(arrays["values"]),
            identity=(str(unit), float(ref), str(label)),
            y_scale=cast(XScale, meta["yScale"]),
            x_limits=(float(meta["xLimits"][0]), float(meta["xLimits"][1])),
            y_limits=(float(meta["yLimits"][0]), float(meta["yLimits"][1])),
            extent=(float(extent[0]), float(extent[1])) if extent is not None else None,
        )


class TileStore:
    """One folder's tile pictures in one SQLite file."""

    def __init__(self, file: str | Path) -> None:
        self._db = sqlite3.connect(str(file), timeout=5.0)
        self._db.executescript(
            """
            CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS tiles (
                path TEXT NOT NULL, channel INTEGER NOT NULL, scale TEXT NOT NULL,
                source TEXT NOT NULL, asked TEXT NOT NULL, answer TEXT NOT NULL, picture BLOB,
                made REAL NOT NULL,
                PRIMARY KEY (path, channel, scale)
            );
            """
        )
        found = self._db.execute("SELECT value FROM meta WHERE key = 'schema'").fetchone()
        if found is None or found[0] != str(SCHEMA_VERSION):
            # Pictures can be made again: a file of another version is emptied rather than read.
            self._db.execute("DELETE FROM tiles")
            self._db.execute("INSERT OR REPLACE INTO meta VALUES ('schema', ?)", (str(SCHEMA_VERSION),))
            self._db.commit()

    @classmethod
    def open(cls, file: str | Path | None) -> TileStore | None:
        """The store in ``file``, or None (no file named, or one that cannot be opened): the tile is made without."""
        if not file:
            return None
        try:
            return cls(file)
        except (sqlite3.Error, OSError) as error:
            LOG.warning("tile pictures are not kept on disk (%s): %s", file, error)
            return None

    def close(self) -> None:
        self._db.close()

    def load(
        self, path: str, source: str, asked: str, channel: int, scale: XScale
    ) -> tuple[dict[str, object], ImageData | None] | None:
        """The answer and picture kept for this version of the recording and these settings; None without one (or
        when the row cannot be read)."""
        try:
            row = self._db.execute(
                "SELECT answer, picture FROM tiles WHERE path = ? AND channel = ? AND scale = ? AND source = ?"
                " AND asked = ?",
                (path, channel, scale, source, asked),
            ).fetchone()
            if row is None:
                return None
            answer = cast(dict[str, object], json.loads(row[0]))
            return answer, (_picture_of(row[1]) if row[1] is not None else None)
        except (sqlite3.Error, OSError, ValueError, KeyError) as error:
            LOG.warning("a kept tile picture could not be read: %s", error)
            return None

    def keep(
        self,
        path: str,
        source: str,
        asked: str,
        channel: int,
        scale: XScale,
        answer: Mapping[str, object],
        picture: ImageData | None,
    ) -> bool:
        """Keeps a picture made (None: an answer with no picture, a recording too short for one) in place of the
        recording's channel's picture on this axis; whether it was written."""
        try:
            self._db.execute(
                "INSERT OR REPLACE INTO tiles VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    path,
                    channel,
                    scale,
                    source,
                    asked,
                    json.dumps(answer),
                    _picture_bytes(picture) if picture is not None else None,
                    time.time(),
                ),
            )
            self._db.commit()
            return True
        except (sqlite3.Error, OSError) as error:
            LOG.warning("a tile picture could not be kept on disk: %s", error)
            return False
