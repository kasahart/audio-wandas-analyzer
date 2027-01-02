# Doing the same with your own recordings

What to prepare so that what the samples show works on your recordings too. Each part says what to record, how to name and place the files, and how to open them.

## First: how to open, and the browser version or the VS Code version

- **Browser version:** **＋ Add** at the top of the screen opens a folder (**Open Folder**, then **Open another folder**) or files (**Add files**). Up to 2 GiB per file (a CSV up to 48 MiB) and up to 8 tracks to compare; of more added at once, a line names the ones left out, until you close it or the next ones are all added (details: [Browser limits](https://github.com/kasahart/audio-wandas-analyzer/blob/main/README.md#browser-limits) in the README).
- **VS Code version:** right-click a folder or file in VS Code's Explorer and open it with Audio Analyzer, or open it from the Audio Analyzer view. Use this version for long recordings and for folders that keep growing.
- **Formats:** WAV, FLAC, OGG, Opus, MP3, AIFF, CAF, W64, RF64 and more (not .m4a). When the values themselves are compared, as in calibration or transfer functions, use WAV or FLAC rather than a compressed format such as MP3 that changes the sound.
- **CSV time signals:** the first row names the columns, the first column is the time (seconds, evenly spaced), and each further column is one channel. A CSV of any other kind in the folder is no row of the table: **Not listed** above the table (beside the tracks: in the list's **…**) names it, with why.

## 1. Line up recordings and compare them (sample set: Inspection)

- **Record:** what you want to compare (products, design variants, rooms, places…), under the same conditions: the same microphone position and distance, the same recorder input gain (the recording level knob), recording length and sample rate (samples per second, such as 48 kHz). If the conditions differ, a difference between the things compared cannot be told from a difference in how they were recorded. Record one of them two or three times too: it shows how much a repeat alone differs. Roughly the same length is enough.
- **Place:** in one folder; sub-folders inside it are fine.
- **Open:** open the folder; every recording is listed in the table. Press one to see it under the tracks for now; ＋ adds it to them and × takes it off. To compare, press 0 (the base) and 1 to 3 beside the recordings.

### Add scores or conditions to the table (samples: `scores.csv` in Inspection; Design variants)

- Make a CSV whose first row names the columns, saved as UTF-8 (in Excel: "CSV UTF-8"). Name the column that points at the recording `filename` (`audio_file`, `audio_path`, `wav_path`, `file_path`, `audio` and `path` also work). Its value is the file name (`fan-04.wav`). When two sub-folders hold files of the same name, use the path below the opened folder (`line-B/fan-04.wav`).
- The other columns are yours. Number columns (speed, temperature, score…) sort the table and fill **Distribution** in the row of buttons at the top; text columns (design, line, model…) group. With designs A, B and C recorded three times each, put A, B or C in a column `design` and choose it under **Group**: the list then shows A, B and C as groups. Pick A as the base and press B, and **Compare** draws the mean of the three recordings of each and their difference; **＋** adds C. **▸** opens a group to compare its recordings singly. The columns `filename` and `design` alone are enough. Without a CSV, names that begin with the design and `_` (`A_1.wav`, `A_2.wav`, `B_1.wav`…) are grouped by the beginning of the name under **Group**; the sample set Design variants is made that way. Without a column for it, **Make these N one group** in a filter compares any recordings as one.
- Read it with **＋ Add** → **A CSV of values** at the top. The same line of the menu then shows how many recordings matched, such as `12/12`, and how many rows did not. The CSV may sit in the same folder as the recordings.
- Put the scores an anomaly detector gives into this CSV, and you can listen from the highest score down to check them.

### Write findings, and look at those of a program or a colleague

- **Write one yourself:** press **Write a finding** in Compare, say in your own words what differs, and add your name if you like. In VS Code it goes into the `wavegaze-findings.json` of the folder that is open. The browser version keeps it in the browser, by the folder; **Findings** at the top → **List** → **Export findings** makes the file. Where no file can take it (a recording from outside the folder), it stays until the page closes, and the field says so. The region, the steps as far as the one on show and the channel are kept with it, and its comparison opens on them again; two different channels or a time offset cannot be kept, and the field says that too. **Change** and **Remove** are for those a person wrote.
- **In an export:** the first page of **Export this result** has the findings of that comparison, each with who wrote it, and a program's with the verdict given on it. With none it says that none was written.
- A finding is of one recording against one base. A comparison of means cannot have one yet.
- **Look at those of a program or a colleague:** put a file named `wavegaze-findings.json` in the folder that is opened, beside the recordings. **Findings** then appears in the row of buttons at the top; pressing it opens the first finding's comparison.
- Each finding names two recordings by their path below that folder, and says in words what was noticed:

```json
{
  "format": "wavegaze.findings",
  "version": "1.0",
  "findings": [
    {
      "id": "a",
      "text": "fan-09 is higher than fan-01 around 3.5 kHz.",
      "recording": "fan-09.wav",
      "base": "fan-01.wav",
      "author": "my-detector 1.2",
      "authorKind": "program",
      "frequencyHz": 3500,
      "differenceDb": 25.8
    }
  ]
}
```

- `id` (one of its own for each finding), `text`, `recording` and `base` are needed. `frequencyHz` marks a third of an octave around that frequency; `bandHz: [low, high]` marks a band instead. `author` is the name of who wrote it, `authorKind` says whether that is a `person` or a `program` (an AI too), and `writtenAt` when (ISO 8601); a file without them is read as well. `differenceDb` is shown beside the largest difference WaveGaze finds in the marked band.
- `recipe` (a wandas recipe, as Compare saves it) opens the comparison with those steps; without one, the whole recordings are compared with the steps WaveGaze starts with. A difference depends on the steps and the FFT size, so only a finding with a `recipe` is said to be the same or to differ. `recordingContentId` and `baseContentId` (`sha256:` and the file's SHA-256) let WaveGaze say when a recording is no longer the one the finding was written on.
- WaveGaze adds `verdict` (`accepted`, `rejected`, `unsure` or `null`), `reason` and `judgedAt` to a finding, and leaves everything else in the file as it is. A browser cannot write into the folder: there, **List** → **Export findings** saves the file. The words of a finding change only where a person changes one whose `authorKind` is `person`; a program's never do.

## 2. Sound while the speed changes (sample set: Development)

- **Record:** the machine speeding up from standstill (or slowing down). Sounds whose frequency follows the speed (gear mesh, blade pass…) draw slanting lines in the spectrogram. No tachometer signal is needed.
- **Open:** show the recording as a track and click the spectrogram at the time you want to look at (it also plays from there; turn **Touch plays** off in the bar at the bottom to keep it silent). In *Power spectrum at cursor* below, click a peak: lines are drawn at its multiples (1× to 10×), so you can see which other peaks fall on its multiples.

## 3. Input and response (sample set: Vibration test)

- **Record:** what you put in (a force or a signal) and the response to it, **at the same time, on one multichannel recorder**. Recordings from separate recorders, or started together by hand, are not aligned to the sample and cannot be used.
- **Place:** keep the multichannel file as one file, or put the files exported from that recording (starting at the same time) in the same folder.
- **Open:** show the input and the response as tracks. A multichannel file shows its channels inside one track. Press **◎ Set reference** on the input's channel: the transfer function (how much of the input gets through, per frequency) and the coherence (the share of the response linearly related to the input, 0 to 1; it reads high with few averages) to the other channels and tracks appear.

## 4. Levels in dB SPL and other units (sample: `calibrator-1kHz-94dB.wav` in Maintenance, VS Code)

- **Record:** a calibrator with **the same microphone (or sensor), recorder and input gain** as the measurements. Record it again whenever the gain changes. Record only while the calibrator sounds steadily (start after it is on and fitted, stop before removing it): silence or handling noise at either end shifts the value.
- **What the factor is:** how many Pa (or m/s², V) a full-scale value of 1.0 (the largest value the file can hold) stands for. Physical value = value in full scale × factor.
- **Finding it (sound calibrator):** show the calibrator recording as a track (press its row) and read *Max* in the track's header. dBFS puts full scale 1.0 at 0 dB, so the value is usually negative. If it reads Lp, the RMS (average) level of the sine is L = Lp − 3 dB, and the factor is P × 10^(−L/20), where P is the calibrator's pressure: 1 Pa for 94 dB, 10 Pa for 114 dB. A 94 dB calibrator whose Max is −17 dBFS has L = −20 dBFS, which gives a factor of 10 Pa.
- **Other calibrators (159.2 Hz for vibration, for example):** the same formula, with P = the calibrator's RMS value, such as 10 m/s².
- **Without a calibrator:** if you know the voltage that full scale 1.0 stands for (the recorder's specification) and the microphone's or sensor's sensitivity (V per Pa, V per m/s²), the factor is that voltage ÷ the sensitivity. Watch for mV versus V.
- **Entering it:** **Cal** on the track takes the factor, the unit (`Pa`, `m/s^2`, `V`) and the reference (the value taken as 0 dB), in the same unit: `0.00002` (20 µPa) for dB SPL, `0.000001` (1 µm/s²) for vibration, `1` (1 V) for voltage. For many recordings made the same way, **Calibrate all** in the **…** of the row above the table enters it for the recordings the table shows, at once.
- **Where it is kept:** a calibration is not written into the recording. It is kept for the folder (workspace) open in VS Code: open another folder and the same recording is uncalibrated there; open the first one again and it is as it was. The browser version keeps it in the browser, for the file itself (its name, size and time of last change), so it is there whichever folder the file is opened from. Another browser or computer does not have it, a file changed since is uncalibrated, and clearing the site's data removes it.
- **One sound, two numbers:** a sine of 1 Pa (94 dB) reads 97 dB as a track's **Max**, about 97 dB in an FFT or a spectrogram, and 94 dB in 1/3-octave bands and in Trend. The first two are the height of the wave (its amplitude), the last two its average size (RMS); the amplitude is 3 dB above the RMS.

## 5. Change over a long time (sample set: Maintenance, VS Code)

- **Record:** the same thing (a machine, a room, a spot outdoors…), at the same place and under the same conditions, at regular times (every morning at 9, for example).
- **Name:** put the date and time of recording in the file name, such as `fan-A_20260803_0900.wav`, `mic1_20260305_143000.wav` or `2026-03-05 14.30.00.wav`. A date alone (`20260803.wav`) also works. The files' timestamps (created or modified) are not used, because a copy or a sync rewrites them.
- **Place:** one folder for each. Files with no date or time in the name (such as the calibrator recording) are left out of the trend and only counted as "N with no time in the name". With fewer than two such names, Trend says so as it opens, before it reads anything.
- **Calibrate** as in 4, since the levels are compared. If the microphone, recorder or input gain changes during the period, narrow the table to the recordings after the change with ▾ on the file column, then press **…** → **Calibrate all**: the earlier recordings keep their calibration.
- **Open:** open the folder and press **Trend** in the row of buttons at the top. **Update summary** computes each recording's levels; press it again when recordings are added: the VS Code version finds those put into the folder since you opened it; in the browser version, open the folder again first. The first time it computes all of them, later only new recordings and recordings whose content changed. In the browser version the recordings are read one at a time while you go on working; the time left is shown, **Stop** keeps what was read, and the levels are kept in this browser until its site data are cleared. A changed calibration needs no recomputing: the trend uses the current calibration each time it is shown.
- **Read:** each recording is a point at the time its name says. The upper lanes are LAeq and LZeq of the whole recording, a line per channel in the channel's own colour (named in a legend when there are several); a recording far in time from its neighbours is marked with a dot, whatever its level. Where two recordings are more than 1.5 times the median interval between recordings apart, such as a missed day, the line is broken; a start a few seconds late does not break it. Below, a heatmap lane per channel shows the 1/3-octave band levels, a column a recording, about as wide as the median interval; nothing is painted where there is no recording, and where columns are squeezed together the highest value is shown. Recordings calibrated in a unit other than Pa (vibration in m/s², a voltage) have LZeq only: A-weighting follows the ear's sensitivity to sound. Calibrated and uncalibrated recordings are drawn in lanes of their own. The table's filters and exclusions narrow the recordings drawn.
