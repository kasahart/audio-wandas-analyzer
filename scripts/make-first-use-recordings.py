"""Write the two recordings of docs/first-use-check/, whose differences are known because they were put in.

Usage: python scripts/make-first-use-recordings.py [OUTPUT_DIR]

The two files are committed, and every run uses those, so that runs can be compared. Run this only to change them, and
then work out docs/first-use-check/answers.md again. What was put in is in the constants below.
Needs numpy and soundfile.
"""

from __future__ import annotations

import argparse
from pathlib import Path

import numpy as np
import soundfile as sf

RATE = 48_000
SECONDS = 10
# The main difference: recording-2's noise is this much higher in this band, with edges EDGE_HZ wide outside it.
BAND_HZ = (2000.0, 2800.0)
BAND_DB = 12.0
EDGE_HZ = 100.0
# The second difference: this tone is this much lower in recording-2.
TONE_HZ = 500.0
TONE_DB = -8.0
# The same in both: a hum and its multiples.
HUM_HZ = (100.0, 200.0, 300.0)


def noise(seed: int, band_db: float) -> np.ndarray:
    """Noise falling 3 dB an octave above 100 Hz, `band_db` higher in BAND_HZ. Each recording has noise of its own."""
    count = RATE * SECONDS
    freqs = np.fft.rfftfreq(count, 1 / RATE)
    low, high = BAND_HZ
    share = np.interp(freqs, [low - EDGE_HZ, low, high, high + EDGE_HZ], [0.0, 1.0, 1.0, 0.0])
    gain = 10 ** (band_db * share / 20) / np.sqrt(np.maximum(freqs, 100.0) / 100.0)
    return np.fft.irfft(np.fft.rfft(np.random.default_rng(seed).standard_normal(count)) * gain, count)


def recording(seed: int, band_db: float, tone_db: float) -> np.ndarray:
    t = np.arange(RATE * SECONDS) / RATE
    hum = sum(0.02 / (n + 1) * np.sin(2 * np.pi * hz * t + n) for n, hz in enumerate(HUM_HZ))
    tone = 0.03 * 10 ** (tone_db / 20) * np.sin(2 * np.pi * TONE_HZ * t)
    return 0.1 * noise(seed, band_db) + hum + tone


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("output", nargs="?", type=Path, default=Path("docs/first-use-check/recordings"))
    out: Path = parser.parse_args().output
    out.mkdir(parents=True, exist_ok=True)
    sf.write(out / "recording-1.wav", recording(1, 0.0, 0.0), RATE, subtype="PCM_16")
    sf.write(out / "recording-2.wav", recording(2, BAND_DB, TONE_DB), RATE, subtype="PCM_16")


if __name__ == "__main__":
    main()
