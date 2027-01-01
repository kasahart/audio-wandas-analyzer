# Task

A colleague compared two recordings with a program and sent you what it exported. This folder has:

- `export/`: everything they sent
- `recordings/`: the two recordings

They say that the export is enough to get the same numbers again without that program. **Is it?**

1. Read what is in `export/`. Say in one sentence each: what was compared with what, over which part of the recordings, and by which steps.
2. Make a new Python environment, install what the export says it was computed with, and compute the two curves of the figure again from the recordings.
3. Compare your curves with the values in the export at every frequency, and find where your two curves differ most.
4. Write **REPORT.md** in this folder (see below).

Stop after 60 minutes, or when you can get no further. Not finishing is a useful answer too: say where you stopped.

## Rules

- Use only this folder, the Python packages you install, and the documents of those packages.
- Do not look up the program that made the export, or its source code.
- Do not ask anyone. If something is unclear, choose, and write down that it was unclear.
- If your numbers differ, say so. Do not change the calculation until they agree without saying what you changed and where the export told you to.

## REPORT.md

1. **Before I started**: what you already knew about the program that made the export. "Nothing" is fine.
2. **What the export says**: the sentences of step 1.
3. **The same numbers or not**: the version of each package, the largest disagreement of each curve in dB, and the largest difference between the two curves (frequency and dB) in the values of the export and in yours.
4. **What the export did not tell me**: each thing you had to guess, or found only by trying.
5. **The code** you ran, whole.
