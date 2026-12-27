"""Where a recording's levels lie: its ordinary level, its loud one and its highest, as a spectrogram shows them.

The one definition of the numbers a spectrogram's automatic colours are chosen from (docs/display-rules.md R9;
figures/ranges.py ``sound_colour`` makes a range of them): ``services/`` takes them of a recording's whole STFT when
it is made, ``figures/`` of the cells on screen where that was not done before. They choose colours and nothing
else: no number a person reads is one of them.
"""

from __future__ import annotations

import math

import numpy as np

#: The ordinary level (the median block), the loud one (the level 98 % of the blocks are at or under) and the highest
#: one, dB.
LevelSpread = tuple[float, float, float]

#: A level at or under this (dB re one unit of the samples) is no sound at all: digital silence, which wandas writes as
#: −240 dB. It is counted in none of them, or a recording half of zeros would have silence for its ordinary level.
NO_SOUND_DB = -190.0
#: The part of the blocks at or under the loud level.
LOUD_PART = 0.98
#: The blocks the levels are counted in, up and across: about what a row or a tile draws.
_ROWS, _COLUMNS = 128, 512


def level_spread(levels_db: np.ndarray, ref: float) -> LevelSpread | None:
    """The ordinary, the loud and the highest level of ``levels_db`` (rows × columns, dB against ``ref``); None with
    no sound in it.

    A picture has far fewer pixels than an STFT has cells, and each shows the loudest cell it stands for (R2), so a
    steady noise is drawn well above the median of its cells. The levels are therefore counted as they are drawn: every
    cell, in at most ``_ROWS`` × ``_COLUMNS`` blocks of neighbours, each at its loudest cell."""
    levels = np.asarray(levels_db)
    if not levels.size:
        return None
    for axis, most in ((1, _COLUMNS), (0, _ROWS)):
        count = levels.shape[axis]
        if count > most:
            levels = np.fmax.reduceat(levels, np.arange(most) * count // most, axis=axis)
    floor = NO_SOUND_DB - (20.0 * math.log10(ref) if ref > 0 else 0.0)
    heard = np.sort(levels[(levels > floor) & (levels < np.inf)], axis=None)
    if not heard.size:
        return None
    ordinary, loud = heard[(heard.size - 1) // 2], heard[math.ceil(heard.size * LOUD_PART) - 1]
    return float(ordinary), float(loud), float(heard[-1])
