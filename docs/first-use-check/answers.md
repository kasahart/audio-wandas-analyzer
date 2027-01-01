# The known answers

**Not for the agents of a run.** `scripts/make-first-use-recordings.py` put these differences in.

| | `recording-2.wav` against `recording-1.wav` | Accepted as found |
| --- | --- | --- |
| Main difference | 12 dB higher from 2.0 to 2.8 kHz (edges of 100 Hz outside that) | "higher", a frequency or range within 1.9–2.9 kHz, 10.5–13.5 dB |
| Second difference | the 500 Hz tone is 8 dB lower | "lower", 450–550 Hz, 6.5–9.5 dB |

Nothing else was changed: the same hum (100, 200 and 300 Hz), the same length (10 s), no calibration, no shift in time. The background noise is a new one in each recording, as in two real takes, so the curves differ by some tenths of a dB everywhere. A difference reported anywhere else is a **false** one.

The noise is also why a single point reads a little more than 12 dB. What WaveGaze showed on 2027-01-01 (`291a9a9`, wandas 0.19.0, its first steps left as they are: Average spectrum 1024):

- Largest Δ (read with **Read the largest Δ**) at 2.156 kHz: `recording-2.wav` is 12.4 dB higher than `recording-1.wav`
- At 515.625 Hz, the frequency nearest the tone: 7.7 dB lower
- Away from both: 0.7 dB at most

Computed again with wandas 0.19.0 from that export and the recordings, each curve agrees within 0.00001 dB when the first and last 0.15 s of each recording are left out, as the export says. With the ends left in, it is off by up to 0.12 dB.

The recordings have these SHA-256 sums, which the export names too:

- `recording-1.wav`: `76c3ebd7fb80a479e58b44051744fdad24f528c3a868a8c7ea7c9d0a79f67f55`
- `recording-2.wav`: `46041d82d36a287b329c930f6f0eb4981ae6dadebdfbd208518537cc88db8303`
