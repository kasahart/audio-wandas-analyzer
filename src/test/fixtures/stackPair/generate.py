"""Write the fixture for two spectrograms laid over one another: ``python generate.py <out-dir>``.

Four 3 s, 16 kHz, one-channel recordings (the seed is fixed and the WAVs are not committed: the UI test writes them
each run):

- ``base.wav``: a quiet noise floor, a tone at 300 Hz and one at 1200 Hz.
- ``differs.wav``: the same sound, but its 1200 Hz tone 12 dB lower and a band of noise from 2.5 to 3.5 kHz the base
  has not: two heights clearly differ (one where the base has more, one where this recording has).
- ``same.wav``: the base with one short click at 1.5 s. Its average spectrum is within 3 dB of the base's at every
  frequency, so nothing differs on average, while the click is there for an instant.
- ``shorter.wav``: the first 2 s of ``differs.wav``: of another length than the base.
"""

from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import soundfile as sf

SAMPLE_RATE = 16000
SECONDS = 3.0
BAND_HZ = (2500.0, 3500.0)
CLICK = {"at_s": 1.5, "samples": 8, "amplitude": 0.05}


def generate(out_dir: Path) -> list[Path]:
    rng = np.random.default_rng(20261224)
    out_dir.mkdir(parents=True, exist_ok=True)
    count = int(SECONDS * SAMPLE_RATE)
    t = np.arange(count) / SAMPLE_RATE
    floor = 0.004 * rng.standard_normal(count)
    low = 0.08 * np.sin(2 * np.pi * 300.0 * t)
    tone = 0.05 * np.sin(2 * np.pi * 1200.0 * t)
    base = floor + low + tone
    spectrum = np.fft.rfft(rng.standard_normal(count))
    freqs = np.fft.rfftfreq(count, 1 / SAMPLE_RATE)
    spectrum[(freqs < BAND_HZ[0]) | (freqs > BAND_HZ[1])] = 0.0
    band = np.fft.irfft(spectrum, count)
    differs = floor + low + 0.25 * tone + 0.03 * band / np.sqrt(np.mean(band**2))
    same = base.copy()
    start = int(CLICK["at_s"] * SAMPLE_RATE)
    same[start : start + int(CLICK["samples"])] += CLICK["amplitude"]
    shorter = differs[: int(2.0 * SAMPLE_RATE)]
    written = []
    for name, samples in (("base.wav", base), ("differs.wav", differs), ("same.wav", same), ("shorter.wav", shorter)):
        path = out_dir / name
        sf.write(path, samples.astype(np.float32), SAMPLE_RATE, subtype="FLOAT")
        written.append(path)
    return written


if __name__ == "__main__":
    for path in generate(Path(sys.argv[1])):
        print(path)
