# WaveGaze Audio Analyzer

**English** | [日本語](https://github.com/kasahart/audio-wandas-analyzer/blob/main/README.ja.md)

**Where do two recordings differ, and by how much? Hear it in your browser, and hand over the answer with its evidence.**

For anyone who compares recordings and has to explain the difference to someone else. Open a folder of sound or vibration recordings and see them all as pictures. Pick the one that catches your eye and compare it with your base: their spectra and spectrograms are laid over each other. One press reads the point where they differ most, with both levels and the difference in dB, and plays you just that band of each. Then export the figure, the values and the conditions together.

**[▶ Try it in your browser](https://kasahart.github.io/audio-wandas-analyzer/)** with the built-in samples. Free, nothing to install, and your audio never leaves your device. For long recordings and folders that keep growing there is the [VS Code extension](https://marketplace.visualstudio.com/items?itemName=audio-wandas-analyzer.audio-wandas-analyzer).

![The Inspection sample's twelve fans as spectrogram tiles on one color scale, with fan-09's ticks and fan-04's whine in sight; a press on fan-09's tile plays it and takes it into the comparison with the base, fan-01; Compare, in the row of buttons at the top, says above the figures what is compared with what; a press on Read the largest Δ marks 3.5 kHz and gives both levels and the difference, 25.8 dB; the two spectrograms, laid over each other, keep the color of the band near 3.5 kHz where they differ](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-hero.gif)

*Twelve synthetic fan sounds, from pictures to a number: 25.8 dB at 3.5 kHz. The recordings are not calibrated, so a different recording gain would be part of that difference.*

## What you can do with it

### Hear exactly the part you see

Drag a frame on the spectrogram. Its width loops, and its height is the only band you hear. Or turn it round and listen to everything **without** that band. Click a peak, and lines at its multiples show which other peaks fall on them.

![Tracks: a gearbox run-up as waveform over spectrogram, its orders rising with the speed; clicking the 500 Hz peak of the spectrum below draws lines at 1× to 10× that line up with the orders; clicking a time plays from there; a dragged frame loops its width and plays only the band of its height; Without, in the bar at the bottom, plays everything but that band](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-tracks.gif)

### See a difference next to the spread between takes

Recorded each design, setting or day several times? Group the recordings by folder, by file name or by a column of a CSV. WaveGaze draws the mean of each group with its takes behind it, and the difference of the means with its 95 % interval.

![Compare with three designs of three takes each: the thick lines are the means of designs A, B and C, the thin lines their takes; B dips near 500 Hz and C rises near 2 kHz; below, the difference of B from A reaches about −6 dB near 500 Hz, where its 95 % interval leaves 0, and stays around 0 elsewhere](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-groups.png)

*The sample **Design variants**: B was made 6 dB lower than A around 500 Hz, and the rest the same.*

### Hand over the difference with its evidence

**Export this result** makes one folder. Its first page has what you, or an AI, wrote about the difference, the figure, the recordings compared, the region, the steps, and whether the levels were calibrated. It opens in any browser, so whoever receives it does not need WaveGaze. A CSV with every value of the figure's lines and a file of the conditions for a script or an AI agent are in it too, and a small program, `recompute.py`, that computes the same values again from the recordings with Python and wandas alone and says whether they match. The recordings themselves are not.

![The first page of an exported folder, headed fan-09.wav compared with fan-01.wav; below it a note that the recordings are not calibrated, the finding an analyst wrote (ticks every 0.25 s near 3.5 kHz), the figure of the average spectra, a table of the recordings compared, and the region, steps and calibration](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-report.png)

### Carry the steps on in Python

Add a filter, drag its curve on the spectrum, and every recording is computed again. Each step stays in view, and you can look at the result of any of them.

![Step bar: Input → Average spectrum; ＋ adds a high-pass filter before the spectrum; from its settings, its curve is laid over the spectrum and dragged from 20 Hz to 2 kHz, and the average spectrum is computed again; pressing the filter's step shows the filtered waveforms of the recordings, with fan-09's ticks standing out](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-steps.gif)

The steps are computed by [wandas](https://github.com/kasahart/wandas), a Python library. Save the steps you settled on as a recipe and the same steps run without WaveGaze, in a notebook or over a whole folder of files:

```python
import wandas as wd
from wandas.pipeline import RecipePlan

spectrum = RecipePlan.load("my-analysis.recipe.json").apply(wd.read("fan-09.wav"))
```

### And also

- **Follow one machine or place over months:** its levels and 1/3-octave bands, drawn from a folder of dated recordings.
- **Measure input and response:** transfer function and coherence between channels or recordings.
- **Read real units:** calibrate to Pa, m/s² or V and get dB SPL.
- **Write what you noticed, and check what a program or a colleague did:** yours is kept with your name; each of theirs opens the comparison it is about, and you record whether you agree ([how to write them](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/own-data.md#write-findings-and-look-at-those-of-a-program-or-a-colleague)).

How each control works: [User guide](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/user-guide.md).

## Pick a sample and try

All of them are synthetic, so you know what was put in and can check that you find it. Each name opens its sample in the browser; the links stay the same, so an article can use them.

| Sample | What you try |
| --- | --- |
| **[Inspection](https://kasahart.github.io/audio-wandas-analyzer/?sample=inspect)** (start here) | A sound was added to four of twelve fans. Find them by eye, listen, compare, export; a line at the top says the next step |
| **[Getting started](https://kasahart.github.io/audio-wandas-analyzer/?sample=start)** | Two fan sounds, one with a high tone added: listen and look |
| **[Design variants](https://kasahart.github.io/audio-wandas-analyzer/?sample=designs)** | Designs A, B and C, three takes each, compared by their means |
| **[Development](https://kasahart.github.io/audio-wandas-analyzer/?sample=run-up)** | A gearbox speeding up: sounds that follow the speed, and a resonance |
| **[Vibration test](https://kasahart.github.io/audio-wandas-analyzer/?sample=shaker)** | A shaker's input and the response: transfer function and coherence |
| **Maintenance** (VS Code) | Four months of one fan and a calibrator: calibration and the trend |

**[▶ Open the samples in your browser](https://kasahart.github.io/audio-wandas-analyzer/)**. Ready for your own? [What to record, and how to name it](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/own-data.md).

## Browser or VS Code

| | Browser | VS Code |
| --- | --- | --- |
| Setup | None: open the page | Python 3.11+ (3.10 also runs, without official support) |
| Files | Up to the [Browser limits](#browser-limits) | Large and long files |
| Calibration | Available; kept in this browser | Available; kept with the workspace |
| Trend over months | Available; recordings are read one at a time, and new ones are found when the folder is opened again | Available; several are read at once, and new ones are found while the folder is open |
| Recipes | Bundled and your own `.recipe.json`; steps that need Python packages the browser lacks do not run | Anything your Python environment can run |

**Formats:** WAV, FLAC, OGG, OGA, Opus, MP3, AIFF, AIF, AU, SND, CAF, W64, RF64 and CSV (M4A is not supported). Which of them play, and how a CSV is read: [User guide](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/user-guide.md#more-functions). The app is in English and Japanese.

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

The browser version is published together with Pyodide and Python packages: [their licenses and sources](https://kasahart.github.io/audio-wandas-analyzer/runtime/licenses/).

## Links

*WaveGaze Audio Analyzer was formerly published as Audio Wandas Analyzer: the same extension under a name that says what it is for.*

- [Issues and feature requests](https://github.com/kasahart/audio-wandas-analyzer/issues)
- [wandas](https://github.com/kasahart/wandas), the signal-analysis library behind every step
