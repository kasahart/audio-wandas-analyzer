# Doing the same with your own recordings

What to prepare so that what the samples show works on your recordings too. Each part says what to record, how to name and place the files, and how to open them.

## First: how to open, and the browser version or the VS Code version

- **Browser version:** **Open another folder** at the bottom of the screen opens a folder, **＋ Add files** opens files. Up to 80 MiB per file and up to 8 tracks to compare (details: [Browser limits](https://github.com/kasahart/audio-wandas-analyzer/blob/main/README.md#browser-limits) in the README). Calibration (4) and the trend view (5) are not available in the browser version.
- **VS Code version:** right-click a folder or file in the Explorer and open it with Audio Analyzer, or open it from the Audio Analyzer view. Use this version for long recordings, calibration and the trend view.
- **Formats:** WAV, FLAC, OGG, Opus, MP3, AIFF, CAF, W64, RF64 and more (not .m4a). When the values themselves are compared, as in calibration or transfer functions, use WAV or FLAC rather than a compressed format such as MP3 that changes the sound.
- **CSV time signals:** the first row names the columns, the first column is the time (seconds, evenly spaced), and each further column is one channel.

## 1. Line up similar recordings and find the odd one (samples: `fans/`)

- **Record:** machines of one kind, one at a time, under the same conditions: the same microphone position and distance, the same recorder input gain, recording length and sample rate. If the conditions differ, a difference between machines cannot be told from a difference in how they were recorded. Roughly the same length is enough.
- **Place:** in one folder; sub-folders inside it are fine.
- **Open:** open the folder; every recording is listed in the table. Tick ☐ to show one as a track.

### Add scores or conditions to the table (sample: `fans/scores.csv`)

- Make a CSV whose first row names the columns, saved as UTF-8 (in Excel: "CSV UTF-8"). Name the column that points at the recording `filename` (`audio_file`, `audio_path`, `wav_path`, `file_path`, `audio` and `path` also work). Its value is the file name (`fan-04.wav`). When two sub-folders hold files of the same name, use the path below the opened folder (`line-B/fan-04.wav`).
- The other columns are yours. Number columns (anomaly score, speed, temperature…) sort the table and fill the distribution figure beside it; text columns (line, model…) group.
- Read it with **Pick a CSV** above the table. It shows how many recordings matched, such as `15/15`, and how many rows did not. The CSV may sit in the same folder as the recordings.
- Put the scores an anomaly detector gives into this CSV, and you can listen from the highest score down to check them.

## 2. Sound while the speed changes (sample: `run-up.wav`)

- **Record:** the machine speeding up from standstill (or slowing down). Sounds whose frequency follows the speed (gear mesh, blade pass…) draw slanting lines in the spectrogram. No tachometer signal is needed.
- **Open:** show the recording as a track and click the spectrogram at the time you want to look at. In *Power spectrum at cursor* below, click a peak: lines are drawn at its multiples (1× to 10×), so you can check whether sounds come from the same rotation.

## 3. Input and response (samples: `shaker/input.wav`, `shaker/response.wav`)

- **Record:** what you put in (a force or a signal) and the response to it, **at the same time, on one multichannel recorder**. Recordings from separate recorders, or started together by hand, are not aligned to the sample and cannot be used.
- **Place:** keep the two-channel file as one file, or put two files exported from that recording (starting at the same time) in the same folder.
- **Open:** show the input and the response as tracks. A two-channel file shows its channels inside one track. Press ◎ (reference) on the input's channel: the transfer function and coherence to the other channels and tracks appear.

## 4. Levels in dB SPL and other units (sample: `calibrator-1kHz-94dB.wav`, VS Code)

- **Record:** a calibrator with **the same microphone, recorder and input gain** as the measurements. Record it again whenever the gain changes.
- **What the factor is:** how many Pa (or m/s², V) a full-scale value of 1.0 stands for. Physical value = value in full scale × factor.
- **Finding it (1 kHz sound calibrator):** put the calibrator recording in the folder with the measurements, open it and read *Leq A-weighted [dBFS]* in the table (A-weighting leaves 1 kHz unchanged). If it reads L (usually negative), the factor is P × 10^(−L/20), where P is the calibrator's pressure: 1 Pa for 94 dB, 10 Pa for 114 dB. A 94 dB calibrator reading L = −20 dBFS gives a factor of 10 Pa.
- **Calibrators at other frequencies (159.2 Hz for vibration, for example):** A-weighting changes the value, so the table's Leq cannot be used. Read the *Peak* value on the track as Lp dBFS; for a sine, the RMS level is L = Lp − 3 dB. Put this L in the formula above (P = the calibrator's RMS value, such as 10 m/s²). If you know the microphone's sensitivity and the recorder's conversion, you can take the factor from those instead.
- **Entering it:** **Cal** on the track takes the factor, the unit (`Pa`, `m/s^2`, `V`) and the reference, in the same unit: `0.00002` (20 µPa) for dB SPL, `0.000001` (1 µm/s²) for vibration, `1` (1 V) for voltage. For many recordings made the same way, **Calibrate all** above the table enters it for the recordings the table shows, at once.

## 5. Change over a long time (sample: `monitor/`, VS Code)

- **Record:** the same machine, at the same place and under the same conditions, at regular times (every morning at 9, for example).
- **Name:** put the time of recording in the file name, such as `fan-A_20260803_0900.wav`, `mic1_20260305_143000.wav` or `2026-03-05 14.30.00.wav`. A date alone (`20260803.wav`) also works. The files' timestamps (created or modified) are not used, because a copy or a sync rewrites them.
- **Place:** one folder per machine. Files with no time in the name (such as the calibrator recording) are left out of the trend and only counted as "N with no time in the name".
- **Calibrate** as in 4, since the levels are compared. If the microphone or recorder changes during the period, narrow the table to the recordings after the change with ▾ on the file column, then press **Calibrate all**: the earlier recordings keep their calibration.
- **Open:** open the folder and press **Trend** above the table. The first time, **Update summary** computes each recording's levels; later updates compute only new recordings and recordings whose content changed. A changed calibration needs no recomputing: the trend uses the current calibration each time it is shown.
