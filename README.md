# WaveGaze Audio Analyzer

**English** | [日本語](https://github.com/kasahart/audio-wandas-analyzer/blob/main/README.ja.md)

**Hear, see and measure how recordings differ.** A free browser app and VS Code extension for comparing sound and vibration recordings: design variants, tests, inspection, maintenance, research. Listen and look on one timeline, and overlay spectra and other analyses to see when and at which frequencies recordings differ.

**[▶ Try it in your browser](https://kasahart.github.io/audio-wandas-analyzer/)**: pick a sample set (**Inspection** first), no files or install needed. Your audio never leaves your device. For long recordings and folders that keep growing, install the [VS Code extension](https://marketplace.visualstudio.com/items?itemName=audio-wandas-analyzer.audio-wandas-analyzer).

![The Inspection sample's twelve fans as spectrogram tiles on one color scale, with fan-09's ticks and fan-04's whine in sight; a press on fan-09's tile plays it and takes it into the comparison with the base, fan-01; Compare, in the row of buttons at the top, says above the figures that the largest difference is 25.8 dB at 3.5 kHz; the two spectrograms, laid over each other, keep the color of the band near 3.5 kHz where they differ](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-hero.gif)

*The demo uses the bundled synthetic samples; the scores are made-up numbers given in a CSV, as designs, conditions or measured values can be. The samples come in sets: inspection (twelve fan sounds with a CSV of values; four have a sound added that imitates a whine, an imbalance, ticks or a rub), getting started (two fan sounds, one with a high tone added), design variants (synthetic noise of designs A, B and C, three takes each), development (a gearbox run-up), a vibration test (a shaker's input and response) and, in VS Code's **Open the Samples**, maintenance (a calibrator and four months of one fan for the trend view). To do the same with your own recordings, see [what to record](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/own-data.md).*

## How it works

1. **Open** files or a whole folder. Every file is listed in a table; press one to show it as a track, **＋** to add another.
2. **Change the arrangement.** The row of buttons at the top right goes between the arrangements of the same recordings: **Table, Tiles, Distribution** to find one, **Tracks, Compare** to examine it, **Trend** to follow it over time (keys `[` and `]`).
3. **Listen and look.** In Tracks each recording shows its waveform over its spectrogram on one timeline, with the spectrum at the cursor below. Click a track to play it from there. Drag on it to place a **frame**: its width is the loop, its height on the spectrogram is the band you hear; click inside it to play it.
4. **Compare.** Press a recording to compare it, **＋** to add more, and pick the base over the list (keys `0`–`3` do the same). With several recordings of each condition, set **Group** to the folder or a CSV column to compare the conditions by their means. The first line of Compare gives the point where the two differ most in the frequency range shown, such as *Largest Δ at 3.5 kHz: fan-09 is 25.8 dB higher than fan-01*, and **▶** beside it plays only the band there of either recording. Below it, their results are drawn over each other, one color per role: blue for the base; yellow, purple and magenta for the others. On a spectrum, the two spectrograms are laid over each other above the lines, with the frequencies whose average levels hardly differ drawn faint.
5. **Analyze as a chain.** Compare's button **Steps: …** names the steps behind the figure; press it to open the step bar, a [wandas](https://github.com/kasahart/wandas) method chain such as *Input → LPF 2000 Hz → Average spectrum*. **＋** adds a wandas operation at the end, and a step's **…** adds one right after it; click a step to see its result for every recording.
6. **Take it with you.** From **Export** at the top, take PNG, CSV, WAV or a Markdown / notebook report. **Save this recipe…** in the step bar's **Recipe** menu saves the chain as a `.recipe.json` that wandas can run on its own. To hand a comparison to someone, use Compare's **Export this result**: the figure, the values, the conditions and the chain together. (The chain run by itself also uses the first and last 0.15 s of each recording, which Compare leaves out, so its numbers can differ.)

The bar at the bottom is the same everywhere: **Play**, **Repeat**, the roles 0–3, and **Touch plays**, which turns off the sound of a click. To zoom, use Ctrl+wheel, **+ −**, Alt+drag, or **Box zoom** and one drag; on the line plots (the spectra, the lines of Compare) a plain drag zooms. The mouse is the same on every spectrogram: a frame can also be placed in Compare and on a tile.

**Tracks:** check a peak's harmonics, play from any moment, and listen to one part of the picture, or to all but one band.

![Tracks: a gearbox run-up as waveform over spectrogram, its orders rising with the speed; clicking the 500 Hz peak of the spectrum below draws lines at 1× to 10× that line up with the orders; clicking a time plays from there; a dragged frame loops its width and plays only the band of its height; Without, in the bar at the bottom, plays everything but that band](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-tracks.gif)

**Step bar:** run the same analysis on every recording, set a filter by its curve on the spectrum, and compare each step's result.

![Step bar: Input → Average spectrum; ＋ adds a high-pass filter before the spectrum; from its settings, its curve is laid over the spectrum and dragged from 20 Hz to 2 kHz, and the average spectrum is computed again; pressing the filter's step shows the filtered waveforms of the recordings, with fan-09's ticks standing out](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-steps.gif)

## Also in the box

- **Many files:** the table lists each file's length, sample rate and calibration to sort, filter and group, and takes an attribute CSV (designs, conditions, measured values, scores…) to narrow the list; **Distribution** shows how a column's values spread by group, each recording as a small picture at its value, and Alt+drag on it picks a range. Nothing is analyzed until you pick the recordings to compare.
- **Reference track:** transfer function and coherence from one track to the others.
- **Peaks and harmonics:** the spectrum at the cursor marks its peaks; click one to draw lines at its multiples (1× to 10×).
- **Listen to one band:** the frame's height, or Alt+drag across the spectrum at the cursor, picks the only frequency band ▶ plays (made by wandas). **Without**, beside the band in the bar at the bottom, plays everything but it.
- **Calibration** to Pa, m/s² or V, with levels in dB SPL. **Calibrate all** (in the table's **…**) enters one channel's calibration for the recordings the table shows, at once (a `.wdf` that carries its own is left as it is).
- **Tiles:** **Tiles** at the top shows the listed recordings as small spectrograms on one color range, to compare them by eye; click a tile to play it.
- **Trend** at the top: a folder of recordings named by date and time, such as one machine or one place recorded every morning, drawn as its levels over the months (LAeq and LZeq, a line per channel; LZeq alone for vibration and other quantities than sound) above a heatmap of the 1/3-octave band levels. See [change over a long time](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/own-data.md#5-change-over-a-long-time-sample-set-maintenance-vs-code).
- **● Record** from a microphone, saved as a 32-bit float WAV and shown as a track.
- **Bundled recipes**, including loudness and roughness.
- **Formats:** WAV, FLAC, OGG, OGA, Opus, MP3, AIFF, AIF, AU, SND, CAF, W64, RF64 and CSV (first column = time, in seconds, ms, µs or as a date and time; UTF-8 or Shift_JIS; commas, semicolons or tabs; lines above the names are skipped). Playback covers WAV, FLAC, OGG, OGA, Opus and MP3. The VS Code version also opens a wandas `.wdf` time signal with the calibration saved in it (needs `pip install "wandas[io]"`).
- English and Japanese, following your VS Code or browser language. Press **? Help** for the keys.

**[▶ Try the samples in your browser](https://kasahart.github.io/audio-wandas-analyzer/)**: choose **Inspection**, and a line at the top says the next step from the twelve pictures to an exported comparison.

## Browser or VS Code

| | Browser | VS Code |
| --- | --- | --- |
| Setup | None: open the page | Python 3.11+ (3.10 also runs, without official support) |
| Files | Short files (see [Browser limits](#browser-limits)) | Large and long files |
| Calibration | Available; kept in this browser | Available; kept with the workspace |
| Trend over months | Available; recordings are read one at a time, and new ones are found when the folder is opened again | Available; several are read at once, and new ones are found while the folder is open |
| Recipes | Bundled and your own `.recipe.json`; steps that need Python packages the browser lacks do not run | Anything your Python environment can run |

## Get started in VS Code

1. Install [Python 3.11+](https://www.python.org/downloads/) and this extension. Python 3.10 also runs, but is not officially supported: some of its packages no longer get security fixes.
2. Right-click an audio file or folder in the Explorer and choose **Analyze with Audio Analyzer**.
3. If the Python packages are missing, choose **Create Environment (about 570 MB)**. The extension makes one Python environment in its own storage, once, and uses it for every folder. Uninstalling the extension leaves it there. To remove it, delete the folder named `python-env`; the setting `audioWandasAnalyzer.pythonCommand` shows where it is while this environment is selected.

**Audio Analyzer: Select Python Environment** has the other ways: a `.venv` in the folder you have open, or an environment of your own. Install the packages into your own first:

```bash
pip install "wandas[psychoacoustic,effects]>=0.19.0,<0.20.0" "numpy>=2.0.2" "scipy>=1.13" "soundfile>=0.12" --prefer-binary
```

Recording from a microphone (**● Record** in the folder view) also needs `sounddevice`, which analysis does not: **● Record** offers to install it, or run `pip install sounddevice`. On Ubuntu its PortAudio library comes from the system: `sudo apt install libportaudio2`. In a window opened with Remote-SSH, WSL or a dev container, the extension runs on that machine, so **● Record** records that machine's microphone (it says so when you press it).

Files and folders can also be opened from the **Audio Analyzer** view in the Activity Bar (or by dropping them on it), or with **Audio Analyzer: Analyze File or Folder**.

No recordings at hand? **Get started with WaveGaze**, the page VS Code opens after an install (later on its Welcome page), and **Open the samples** in the same view open synthetic ones: pick a set and a folder to write it into. With a folder open, they are in **＋ Add** at the top.

## Reference

### Settings

| Key | Default | Description |
| --- | --- | --- |
| `audioWandasAnalyzer.pythonCommand` | unset | Python environment folder or executable used for the backend. Unset: the Python extension's environment, else `VIRTUAL_ENV`, else the first of `py -3`, `python` (Windows) or `python3`, `python` (elsewhere) that runs |
| `audioWandasAnalyzer.cacheMemoryMb` | `1024` | Maximum memory (MB) used to cache loaded audio |

In a workspace you have not trusted, the extension runs in limited mode: analysis works, but `audioWandasAnalyzer.pythonCommand` is read from your user settings only, so a folder's `.vscode/settings.json` cannot choose the program the extension starts. Virtual workspaces (such as a GitHub repository opened in the browser) are not supported, because audio is read from the local file system.

Folder listing skips hidden folders (such as `.git` or `.venv`), `node_modules` and symbolic links to folders, and stops after 50,000 entries; open a subfolder to see the rest.

### Troubleshooting

- **Python was not found:** install [Python 3.11 or later](https://www.python.org/downloads/) (64-bit), restart VS Code and open the recording again. If it is installed and still not found, choose its folder with **Browse...** in **Audio Analyzer: Select Python Environment**; the message lists what was tried.
- **The packages were not installed:** the message says why where pip tells (no network, a full disk, a Python they are not made for). Once that is solved, press **Try Again**.
- **Analysis failed:** open **Output: WaveGaze Audio Analyzer** and check the Python error.
- **A file does not load:** check that its format is in the list above. M4A is not supported.
- **Large files feel slow:** the waveform is fetched only for the visible range; for spectrograms, try a smaller FFT size or a lower overlap.

### Browser limits

Audio is analyzed on your device and is not uploaded. Display settings are remembered between visits; files, cursor and offsets are not, so select your files again after reloading.

<!-- browser-limits:start (generated by scripts/check-single-sources.mjs --write) -->
| Limit | Browser version |
| --- | --- |
| Formats | WAV, FLAC, OGG, OGA, Opus, MP3, AIFF, AU, SND, CAF, W64, RF64, CSV |
| Per file | WAV, RF64, W64, AIFF and FLAC up to 2 GiB, CSV up to 48 MiB; the other formats are read whole, as far as the memory allows (about 30 minutes of 48 kHz stereo) |
| Steps over a whole recording, such as a filter | About 20 minutes of 48 kHz stereo; choose a region of a longer recording |
| Sample rate | 1–96 kHz |
| Comparison | Up to 8 tracks |
| WAV export | Uncalibrated audio, 16-bit PCM of a file of 16 bits or less, else 32-bit float. Chrome and Edge on a computer write it to a file you pick, of any length up to 4 GiB; in another browser it is a download of up to 64 MiB in total |
<!-- browser-limits:end -->

A long WAV, RF64, W64, AIFF or FLAC (samples over 32 MiB in memory: about 90 seconds of 48 kHz stereo) stays in its file: only an outline of its waveform is kept in memory, and what you zoom into, read or play is read from the file, with the same values. CSV, MP3, OGG, Opus, AU, CAF and `.wdf` cannot be read a part at a time and are kept in memory whole, so prefer WAV or FLAC for long recordings.

Use a desktop browser for the full set of mouse controls. Exported notebooks refer to the audio by file name, so place copies of the audio beside the notebook.

## Links

*WaveGaze Audio Analyzer was formerly published as Audio Wandas Analyzer: the same extension under a name that says what it is for.*

- [Issues and feature requests](https://github.com/kasahart/audio-wandas-analyzer/issues)
- [wandas](https://github.com/kasahart/wandas), the signal-analysis library behind every step
