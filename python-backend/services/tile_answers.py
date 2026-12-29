"""A recording's tile picture: one channel's STFT levels, thinned once and kept for the figure service.

The entry's tile view shows a folder's recordings as small spectrograms (a tile a recording), most of which are not
tracks. A Tracks row keeps every cell of its STFT (services/tracks_answers.py); a thousand of those would not fit
the store, and a tile is never drawn larger than a few hundred pixels. So a tile keeps a picture of at most
``TILE_COLUMNS`` × ``TILE_ROWS`` cells, each the loudest of the STFT cells it stands for (the rule every heat map is
thinned by, figure-design.md 第 1 節): a click one frame long is still in its cell. What a tile's readout says is
that cell's level, not one frame's; a recording opened as a track is read frame by frame.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, TypedDict

import numpy as np

from frames.level_identity import LevelIdentity
from frames.level_spread import level_spread
from frames.stage_view import floored_db
from services.answer_store import STORE
from services.tracks_answers import (
    ImageData,
    LevelWords,
    XScale,
    _limits,
    answer_key,
    extent_kept,
    keep_track_image_extent,
    level_extent,
)

if TYPE_CHECKING:
    from typing_extensions import NotRequired

#: The most cells a tile's picture is kept with, across and up. A tile on screen, and its larger view, are narrower
#: and lower than this in pixels, so the figure service still thins what it draws.
TILE_COLUMNS = 256
TILE_ROWS = 256


class TileAnswersResult(TypedDict):
    """One recording's tile: the key of its kept picture and of the picture's extent. ``image`` is absent where the
    store could not keep it, or the recording has no STFT (``noLevels``)."""

    filePath: str
    channelIndex: int
    channelCount: int
    level: LevelWords
    #: The unit the samples are in.
    unit: str
    #: Whether the channel is calibrated (R4: the figure's axis says when it is not).
    calibrated: bool
    image: NotRequired[str]
    #: The picture's frequency axis (its lower and upper end, Hz), with ``image``: recordings of other sample rates
    #: end elsewhere, so the tiles of a screen are shown over one range (the view's) to share an axis.
    frequencyLowHz: NotRequired[float]
    frequencyHighHz: NotRequired[float]
    #: The key of the extent of the channel's whole STFT levels: what the other tiles share their colour range with
    #: (the spec's ``scaleWith``).
    imageExtent: NotRequired[str]
    sampleRateHz: float
    durationSeconds: float
    #: The STFT the levels are of.
    windowSize: int
    hopSize: int
    calibrationSignature: str
    sourceVersion: str
    stftSignature: str
    #: "too-short": the recording is shorter than half the STFT's window.
    noLevels: NotRequired[str]


def tile_image_key(input_id: str, signature: str, channel: int, stft: object, scale: XScale) -> str:
    """The key of a tile's picture: the file as read, the calibration, the channel, the STFT, how its frequency axis
    is drawn, and the most cells it is kept with."""
    return answer_key("tile-image", input_id, signature, channel, stft, scale, [TILE_COLUMNS, TILE_ROWS])


def tile_image_extent_key(input_id: str, signature: str, channel: int, stft: object) -> str:
    return answer_key("tile-image-extent", input_id, signature, channel, stft)


def _blocks(count: int, most: int) -> np.ndarray:
    """Where ``count`` cells are cut into at most ``most`` blocks of neighbours: the first cell of each block. Block
    ``i`` of ``n`` starts at cell ``i * count // n``, so no block is more than a cell longer than another."""
    blocks = min(count, most)
    return (np.arange(blocks) * count) // blocks


def _log_blocks(freqs: np.ndarray, most: int) -> np.ndarray:
    """Where the rows at ``freqs`` (ascending, from 0 Hz or above) are cut into at most ``most`` blocks for a log
    axis: the first row of each block. A row at 0 Hz, which a log axis has no place for, is a block of its own; the
    rows above it fall into log-spaced bands from the first of them to the last, and the rows of one band are a
    block. A band no row falls into makes none, so the low rows, further apart than a band is wide, each stay a row
    of their own (the rule the figure service pools a log axis's rows by, figures/thinning.py ``drawn_image``)."""
    zero = int(np.searchsorted(freqs, 0.0, side="right"))
    above = freqs[zero:]
    bands = most - zero
    if above.size <= bands:
        return np.arange(freqs.size)
    span = float(np.log(above[-1] / above[0]))
    band = np.minimum((np.log(above / above[0]) / span * bands).astype(np.int64), bands - 1)
    starts = zero + np.flatnonzero(np.diff(band, prepend=-1) > 0)
    return np.concatenate([np.arange(zero), starts])


def _middles(values: np.ndarray, starts: np.ndarray, log: bool = False) -> np.ndarray:
    """The middle of each block of ``values`` (ascending): halfway between its first and its last, on a log axis
    their geometric mean (a block of one row is at that row)."""
    ends = np.append(starts[1:], values.size) - 1
    first, last = values[starts], values[ends]
    return np.where(ends > starts, np.sqrt(first * last), first) if log else (first + last) / 2.0


def thinned(
    levels_db: np.ndarray, centres: np.ndarray, freqs: np.ndarray, scale: XScale = "linear"
) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """``levels_db`` (rows of frequency × columns of frames) as a tile keeps it: at most ``TILE_ROWS`` ×
    ``TILE_COLUMNS`` cells, each the loudest of a block of neighbouring cells (a cell with no value counts for none);
    with them, each kept column's time and each kept row's frequency (the middle of its block). The rows are cut
    evenly for a linear frequency axis and in log-spaced bands for a log one (``_log_blocks``), so the tile has
    about as many rows to each stretch of its height either way. Levels with fewer cells are kept as they are."""
    levels = np.asarray(levels_db)
    freqs = np.asarray(freqs, dtype=np.float64)
    rows, columns = levels.shape
    log = scale == "log"
    across = _blocks(columns, TILE_COLUMNS)
    up = _log_blocks(freqs, TILE_ROWS) if log else _blocks(rows, TILE_ROWS)
    pooled = levels
    if across.size < columns:
        pooled = np.fmax.reduceat(pooled, across, axis=1)
    if up.size < rows:
        pooled = np.fmax.reduceat(pooled, up, axis=0)
    return pooled, _middles(np.asarray(centres, dtype=np.float64), across), _middles(freqs, up, log)


def keep_tile_image(
    key: str,
    extent_key: str,
    centres: np.ndarray,
    freqs: np.ndarray,
    levels_db: np.ndarray,
    identity: LevelIdentity,
    scale: XScale,
    duration: float,
) -> bool:
    """Keeps a channel's tile picture under ``key`` and the extent of its whole STFT levels under ``extent_key``;
    whether the store holds the picture. Across, the lane is the recording's own length; up, to the highest
    frequency of the STFT."""
    extent, spread = level_extent(levels_db), level_spread(levels_db, identity[1])
    values, xs, ys = thinned(levels_db, centres, freqs, scale)
    nyquist = float(freqs[-1]) if np.asarray(freqs).size else 0.0
    STORE.put(
        key,
        ImageData(
            xs=xs,
            ys=ys,
            values=floored_db(values),
            identity=identity,
            y_scale=scale,
            x_limits=(0.0, float(duration)),
            y_limits=_limits(scale, nyquist),
            extent=extent,
            spread=spread,
        ),
    )
    keep_track_image_extent(extent_key, extent, identity, spread=spread)
    return STORE.has(key)


def tile_kept(key: str, extent_key: str) -> bool:
    return STORE.has(key) and extent_kept(extent_key)
