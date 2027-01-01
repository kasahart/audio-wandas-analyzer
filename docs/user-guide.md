# User guide

**English** | [日本語](user-guide.ja.md)

What each control does, in the browser version and in VS Code. What to record, and how to name and place the files, is in [Your own recordings](own-data.md); installing, settings and limits are in the [README](../README.md).

## How it works

1. **Open** files or a whole folder. Every file is listed in a table; press one to show it as a track, **＋** to add another.
2. **Change the arrangement.** The row of buttons at the top right goes between the arrangements of the same recordings: **Table, Tiles, Distribution** to find one, **Tracks, Compare** to examine it, **Trend** to follow it over time (keys `[` and `]`).
3. **Listen and look.** In Tracks each recording shows its waveform over its spectrogram on one timeline, with the spectrum at the cursor below. Click a track to play it from there. Drag on it to place a **frame**: its width is the loop, its height on the spectrogram is the band you hear; click inside it to play it.
4. **Compare.** Press a recording to compare it, **＋** to add more, and pick the base over the list (keys `0`–`3` do the same). With several recordings of each condition, set **Group** to the folder or a CSV column to compare the conditions by their means. The first line of Compare says what is compared with what. Press **Read the largest Δ** beside it, and the point where the two differ most in the range shown is marked in the figure and read: both levels and the difference, such as *Largest Δ: 3.5 kHz · Base −68.4 dBFS · Compare 1 −42.6 dBFS · Δ +25.8 dB*. **▶** then plays only the band there of either recording. The largest difference is not always the one that matters: see both levels, and the rest of the figure. Below the line, their results are drawn over each other, one color per role: blue for the base; yellow, purple and magenta for the others. On a spectrum, the two spectrograms are laid over each other above the lines, with the frequencies whose average levels hardly differ drawn faint.
5. **Analyze as a chain.** Compare's button **Steps: …** names the steps behind the figure; press it to open the step bar, a [wandas](https://github.com/kasahart/wandas) method chain such as *Input → LPF 2000 Hz → Average spectrum*. **＋** adds a wandas operation at the end, and a step's **…** adds one right after it; click a step to see its result for every recording.
6. **Take it with you.** From **Export** at the top, take PNG, CSV, WAV or a Markdown / notebook report. **Save this recipe…** in the step bar's **Recipe** menu saves the chain as a `.recipe.json` that wandas can run on its own. To hand a comparison to someone, use Compare's **Export this result**: the figure, the values, the conditions, the chain and a program that computes the same values again from the recordings together. (The chain run by itself also uses the first and last 0.15 s of each recording, which Compare leaves out, so its numbers can differ.)

The bar at the bottom is the same everywhere: **Play**, **Repeat**, the roles 0–3, and **Touch plays**, which turns off the sound of a click. To zoom, use Ctrl+wheel, **+ −**, Alt+drag, or **Box zoom** and one drag; on the line plots (the spectra, the lines of Compare) a plain drag zooms. The mouse is the same on every spectrogram: a frame can also be placed in Compare and on a tile.

## More functions

- **Many files:** the table lists each file's length, sample rate and calibration to sort, filter and group, and takes an attribute CSV (designs, conditions, measured values, scores…) to narrow the list; **Distribution** shows how a column's values spread by group, each recording as a small picture at its value, and Alt+drag on it picks a range. With many recordings, and in the browser version, the pictures stand in a row under it in the order of the value: press or drag across the distribution, flick the row or press `←` / `→`, and the recording it stops at plays. Nothing is analyzed until you pick the recordings to compare.
- **Reference track:** transfer function and coherence from one track to the others.
- **Peaks and harmonics:** the spectrum at the cursor marks its peaks; click one to draw lines at its multiples (1× to 10×).
- **Listen to one band:** the frame's height, or Alt+drag across the spectrum at the cursor, picks the only frequency band ▶ plays (made by wandas). **Without**, beside the band in the bar at the bottom, plays everything but it.
- **Calibration** to Pa, m/s² or V, with levels in dB SPL. **Calibrate all** (in the table's **…**) enters one channel's calibration for the recordings the table shows, at once (a `.wdf` that carries its own is left as it is).
- **Tiles:** **Tiles** at the top shows the listed recordings as small spectrograms on one color range, to compare them by eye; click a tile to play it.
- **Trend** at the top: a folder of recordings named by date and time, such as one machine or one place recorded every morning, drawn as its levels over the months (LAeq and LZeq, a line per channel; LZeq alone for vibration and other quantities than sound) above a heatmap of the 1/3-octave band levels. See [change over a long time](own-data.md#5-change-over-a-long-time-sample-set-maintenance-vs-code).
- **Findings** at the top: the findings of a program or a colleague, one comparison each, with **Accept**, **Reject** or **Cannot tell**. See [how to write them](own-data.md#look-at-the-findings-of-a-program-or-a-colleague).
- **● Record** from a microphone, saved as a 32-bit float WAV and shown as a track.
- **Bundled recipes**, including loudness and roughness.
- **Formats:** WAV, FLAC, OGG, OGA, Opus, MP3, AIFF, AIF, AU, SND, CAF, W64, RF64 and CSV (first column = time, in seconds, ms, µs or as a date and time; UTF-8 or Shift_JIS; commas, semicolons or tabs; lines above the names are skipped). Playback covers WAV, FLAC, OGG, OGA, Opus and MP3. The VS Code version also opens a wandas `.wdf` time signal with the calibration saved in it (needs `pip install "wandas[io]"`).
- English and Japanese, following your VS Code or browser language. Press **? Help** for the keys.
