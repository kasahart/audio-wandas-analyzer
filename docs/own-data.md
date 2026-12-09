# Doing the same with your own recordings

What to prepare so that what the samples show works on your recordings too. Each part says what to record, how to name and place the files, and how to open them.

## 1. Line up similar recordings and find the odd one (samples: `fans/`)

- **Record:** machines of one kind, one at a time, under the same conditions: the same microphone position and distance, the same recorder gain, length and sample rate. If the conditions differ, a difference between machines cannot be told from a difference in how they were recorded.
- **Place:** in one folder, with as many sub-folders as you like.
- **Open:** open the folder; every recording is listed in the table. Tick ☐ to show one as a track.

### Add scores or conditions to the table (sample: `fans/scores.csv`)

- Make a CSV whose first row names the columns. Name the column that points at the recording `filename` (or `audio_file`, `audio_path`, `wav_path`, `file_path`, `audio`, `path`). Its value is the file name (`fan-04.wav`) or the path below the opened folder.
- The other columns are yours. Number columns (anomaly score, speed, temperature…) sort and fill the distribution; text columns (line, model…) group.
- Read it with **Pick a CSV** above the table. It shows how many recordings matched, such as `15/15`, and how many rows did not.
- Put the scores an anomaly detector gives into this CSV, and you can listen from the highest score down to check them.

## 2. Sound while the speed changes (sample: `run-up.wav`)

- **Record:** the machine speeding up from standstill (or slowing down). Sounds that move with the speed (gear mesh, blades…) draw slanting lines in the spectrogram.
- No tachometer signal is needed. Click a peak in the spectrum at the cursor to draw lines at its multiples (1× to 10×) and check whether sounds come from the same rotation.

## 3. Input and response (samples: `shaker/input.wav`, `shaker/response.wav`)

- **Record:** what you put in (a force or a signal) and the response to it, **at the same time, on the same recorder**, with the same sample rate and start.
- **Place:** one two-channel file or two files; two files must have been started together.
- **Open:** press ◎ (reference) on the input's track: the transfer function and coherence to the other tracks appear.

## 4. Levels in dB SPL and other units (sample: `calibrator-1kHz-94dB.wav`, VS Code)

- **Record:** a sound calibrator (usually 1 kHz at 94 dB = 1 Pa) with **the same microphone, recorder and gain** as the measurements. Record it again whenever the gain changes.
- **Find the factor:** open the calibrator recording and read *Leq A-weighted [dBFS]* in the table (A-weighting leaves 1 kHz unchanged). If it reads L dBFS, a 94 dB (1 Pa) calibrator gives a factor of 10^(−L/20) Pa: −20 dBFS gives 10 Pa. If you know the microphone's sensitivity and the recorder's conversion, you can take the factor from those instead.
- **Enter it:** with **Cal** on the track: the factor, the unit (Pa) and the reference (20 µPa gives dB SPL). For many recordings made the same way, **Calibrate all** above the table enters it at once. Vibration (m/s²) and voltage (V) work the same way.

## 5. Change over a long time (sample: `monitor/`, VS Code)

- **Record:** the same machine, at the same place and under the same conditions, at regular times (every morning at 9, for example).
- **Name:** put the time of recording in the file name, such as `fan-A_20260803_0900.wav`, `mic1_20260305_143000.wav` or `2026-03-05 14.30.00.wav`. The files' own dates are not used, because a copy or a sync rewrites them.
- **Calibrate** as in 4, since the levels are compared. If the microphone or recorder changes during the period, calibrate again from that day.
- **Open:** open the folder and press **Trend** above the table. The first time, **Update summary** computes each recording's levels; later updates compute only new and changed recordings.

## Formats

WAV, FLAC, OGG, Opus, MP3, AIFF, CAF, W64, RF64 and more. A CSV time signal has the time in its first column. The browser version is meant for short files; use the VS Code version for long recordings, calibration and the trend view.
