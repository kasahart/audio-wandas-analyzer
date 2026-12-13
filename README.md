# WaveGaze Audio Analyzer

*Formerly Audio Wandas Analyzer: the same extension under a name that says what it is for.*

**English** | [日本語](https://github.com/kasahart/audio-wandas-analyzer/blob/main/README.ja.md)

**Find what sounds different, then see why.** Line up recordings, listen and look on one timeline, and overlay their spectra and other analyses on the same axes.

**[▶ Try it in your browser](https://kasahart.github.io/audio-wandas-analyzer/)**: pick a sample set (**Getting started** first), no files or install needed. Your audio never leaves your device. For long recordings and calibration, install the [VS Code extension](https://marketplace.visualstudio.com/items?itemName=audio-wandas-analyzer.audio-wandas-analyzer).

![Pick the Inspection sample set (12 fans and their anomaly scores); it opens sorted by score, with fan-09 (highest) compared against the normal fan-01 on the averaged spectrum and a one-line note on what to look at; drag a box to zoom in on the bump near 3.5 kHz; switch to Tracks to see the waveforms and spectrograms of the three fans checked (fan-01, fan-04, fan-09), with fan-09's periodic ticking visible](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-demo.gif)

*The bundled samples come in sets by what you want to do: getting started (a normal fan and a whining one), inspection (twelve fans with a CSV of anomaly scores; four have a fault: a whine, an imbalance, ticks, a rub), development (a gearbox run-up), a vibration test (a shaker's input and response) and, in VS Code's **Open the Samples**, maintenance (a calibrator and four months of one fan for the trend view). To do the same with your own recordings, see [what to record](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/own-data.md).*

## How it works

1. **Open** files or a whole folder. Every file is listed in a table; tick ☐ to show it as a track.
2. **Listen and look.** Each track shows its waveform over its spectrogram on one timeline, with the spectrum at the cursor beside it. Play, loop and nudge tracks to line them up.
3. **Compare.** Pick a base and up to three recordings to compare (keys `0`–`3`). Their results are drawn over each other, one colour per role: blue for the base; yellow, purple and magenta for the others.
4. **Analyze as a chain.** The step bar is a [wandas](https://github.com/kasahart/wandas) method chain, such as *Input → HPF 20 Hz → Average spectrum*. **＋** adds a wandas operation anywhere in it; click a step to see its result for every recording.
5. **Take it with you.** Export PNG, CSV, WAV or a Markdown / notebook report, or save the chain as a `.recipe.json` that wandas can run on its own.

![Tracks view: waveform over spectrogram for each recording; fan-04's 2.8 kHz whine and fan-09's 3.5 kHz ticks show in the spectrograms](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-audio-wandas-analyzer_stft.png)

![Compare view: the average spectra of a normal fan and the two highest-scoring fans overlaid, zoomed to 2–4.5 kHz](https://raw.githubusercontent.com/kasahart/audio-wandas-analyzer/main/media/readme-audio-wandas-analyzer.png)

## Also in the box

- **Many files:** the table lists each file's length, sample rate and calibration to sort, filter and group, and takes an attribute CSV (anomaly scores, conditions…) to narrow down the candidates. Nothing is analysed until you pick the recordings to compare.
- **Reference track:** transfer function and coherence from one track to the others.
- **Peaks and harmonics:** the spectrum at the cursor marks its peaks; click one to draw lines at its multiples (1× to 10×).
- **Calibration** to Pa, m/s² or V, with levels in dB SPL (VS Code). **Calibrate all** enters one channel's calibration for the recordings the table shows, at once (a `.wdf` that carries its own is left as it is).
- **Tiles:** **Table | Tiles** shows the listed recordings as small spectrograms on one colour range, to spot the odd one by eye and listen to it.
- **Trend** (VS Code): a folder of recordings named by date and time, such as one machine recorded every morning, drawn as its levels over the months (LAeq and LZeq, a line per channel) above a heatmap of the 1/3-octave band levels. See [change over a long time](https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/own-data.md#5-change-over-a-long-time-sample-set-maintenance-vs-code).
- **● Record** from a microphone, saved as a 32-bit float WAV and shown as a track.
- **Bundled recipes**, including loudness and roughness.
- **Formats:** WAV, FLAC, OGG, OGA, Opus, MP3, AIFF, AIF, AU, SND, CAF, W64, RF64 and CSV (first column = time). Playback covers WAV, FLAC, OGG, OGA, Opus and MP3. The VS Code version also opens a wandas `.wdf` time signal with the calibration saved in it (needs `pip install "wandas[io]"`).
- English and Japanese, following your VS Code or browser language. Press **? Help** for the keys.

## Browser or VS Code

| | Browser | VS Code |
| --- | --- | --- |
| Setup | None: open the page | Python 3.11+ |
| Files | Short files (see [Browser limits](#browser-limits)) | Large and long files |
| Calibration | Not available | Available |
| Recipes | Bundled and your own `.recipe.json`; steps that need Python packages the browser lacks do not run | Anything your Python environment can run |

## Get started in VS Code

1. Install [Python 3.11+](https://www.python.org/downloads/) and this extension.
2. Right-click an audio file or folder in the Explorer and choose **Analyze with Audio Analyzer**.
3. If the Python packages are missing, choose **Create .venv and Install**. The extension creates a virtual environment in your workspace and installs them.

If that button does not appear (an untrusted workspace, or a `.venv` already there), or to use an environment of your own, install the packages into it and run **Audio Analyzer: Select Python Environment**:

```bash
pip install "wandas[psychoacoustic,effects]>=0.15.0,<0.16.0" "numpy>=2.0.2" "scipy>=1.13" "soundfile>=0.12"
```

Recording from a microphone (**● Record** in the folder view) also needs `sounddevice`, which analysis does not: **● Record** offers to install it, or run `pip install sounddevice`. On Ubuntu its PortAudio library comes from the system: `sudo apt install libportaudio2`. In a window opened with Remote-SSH, WSL or a dev container, the extension runs on that machine, so **● Record** records that machine's microphone (it says so when you press it).

Files and folders can also be opened from the **Audio Analyzer** view in the Activity Bar (or by dropping them on it), or with **Audio Analyzer: Analyze File or Folder**.

## Reference

### Settings

| Key | Default | Description |
| --- | --- | --- |
| `audioWandasAnalyzer.pythonCommand` | unset | Python environment folder or executable used for the backend. Unset: the Python extension's environment, else `VIRTUAL_ENV`, else the first of `py -3`, `python` (Windows) or `python3`, `python` (elsewhere) that runs |
| `audioWandasAnalyzer.cacheMemoryMb` | `1024` | Maximum memory (MB) used to cache loaded audio |

In a workspace you have not trusted, the extension runs in limited mode: analysis works, but `audioWandasAnalyzer.pythonCommand` and `audioWandasAnalyzer.debugFilePath` are read from your user settings only, so a folder's `.vscode/settings.json` cannot choose the program the extension starts. Virtual workspaces (such as a GitHub repository opened in the browser) are not supported, because audio is read from the local file system.

Folder listing skips hidden folders (such as `.git` or `.venv`), `node_modules` and symbolic links to folders, and stops after 50,000 entries; open a subfolder to see the rest.

### Troubleshooting

- **No Python interpreter could be run / was not found:** the message lists each interpreter tried and why it failed. Select the environment where the packages are installed, or set `audioWandasAnalyzer.pythonCommand`.
- **Analysis failed:** open **Output: WaveGaze Audio Analyzer** and check the Python error.
- **A file does not load:** check that its format is in the list above. M4A is not supported.
- **Large files feel slow:** the waveform is fetched only for the visible range; for spectrograms, try a smaller FFT size or a lower overlap.

### Browser limits

Audio is analyzed on your device and is not uploaded. Display settings are remembered between visits; files, cursor and offsets are not, so select your files again after reloading.

<!-- browser-limits:start (generated by scripts/check-single-sources.mjs --write) -->
| Limit | Browser version |
| --- | --- |
| Formats | WAV, FLAC, OGG, OGA, Opus, MP3, AIFF, AU, SND, CAF, W64, RF64, CSV |
| Per file | Up to 80 MiB; tried with mono and stereo files |
| Sample rate | 1–96 kHz |
| Comparison | Up to 8 tracks, 256 MiB of input files and about 17 minutes of 48 kHz stereo audio in total |
| WAV export | Uncalibrated PCM16 audio; up to 32 MiB in total |
<!-- browser-limits:end -->

Use a desktop browser for the full set of mouse controls. Exported notebooks refer to the audio by file name, so place copies of the audio beside the notebook.

## Links

- [Issues and feature requests](https://github.com/kasahart/audio-wandas-analyzer/issues)
- [wandas](https://github.com/kasahart/wandas), the signal-analysis library behind every step
