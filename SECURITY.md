# Security and privacy

## Report a problem

Please report a security problem privately: [**Report a vulnerability**](https://github.com/kasahart/audio-wandas-analyzer/security/advisories/new). Do not open a public issue for it. Fixes go into the next release; only the latest version is kept up to date.

## What leaves your machine

Nothing you analyze does. Recordings, file names, results and settings are not sent anywhere, and there is no usage reporting.

- **VS Code:** the analysis runs in a Python process on the machine that holds the files. The extension uses the network only when you ask it to install the Python packages, which `pip` then downloads. A link you click opens in your browser.
- **Browser version:** the page downloads itself, its Python runtime and its sample recordings from the site it is on. The analysis then runs inside the page.

## What is kept, and where

| | VS Code | Browser version |
| --- | --- | --- |
| Display settings | VS Code's storage for the workspace | the browser's storage for the site |
| Calibration | VS Code's storage for the workspace | the browser's storage for the site, for each file |
| What you chose for a folder: roles, filters, the recipe, notes by file name, and the table of conditions you picked | files in the extension's storage for the workspace, or its own storage when no folder is open | the browser's storage for the site |
| A folder's tile pictures and summaries | files in the extension's storage for the workspace, or its own storage when no folder is open | pictures: not kept; summaries: the browser's storage for the site |
| A recording while it is made | a temporary file, removed once the recording is saved or dropped; one cut off by a crash is offered for saving at the next Record | the page's memory |
| The Python environment made for you | the extension's own storage, or `.venv` in your folder if you choose that; it stays when the extension is uninstalled | the browser's cache for the site, so the next visit does not download it again |
| Working copies of the sound: long recordings, and sound made for playback | temporary files, removed after use; after a crash, sound made for playback can stay in the system's temporary folder | the page's memory; a long WAV, AIFF or FLAC stays in its file and is read from there |
| Recordings, reports and exports you save | where you choose | your downloads, or the file you pick for a WAV in Chrome and Edge on a computer |

The recordings you open are only read.
