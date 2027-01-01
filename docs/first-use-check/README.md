# The first-use check

The UI tests know where every control is. This check shows where someone who opens WaveGaze for the first time gets stuck. Run it before each release.

Three AI agents that know nothing about WaveGaze get the page and two recordings, and have to say where the recordings differ and export the result. For each export, another agent that knows nothing gets only that export and the recordings, and tries to get the same numbers. The differences are known, because they were [put in](./answers.md).

**What it does not show:** whether people want the tool, and how it is for people who listen, because the agents cannot hear. Every report says so.

| File | For |
| --- | --- |
| [task.md](./task.md), `recordings/` | the three agents who use the page |
| [task-confirm.md](./task-confirm.md) | the agents who confirm an export |
| [answers.md](./answers.md) | whoever runs the check: never the agents |
| [report-template.md](./report-template.md) | the report of a run |

## Before a run

- **Which page.** The public page, <https://kasahart.github.io/audio-wandas-analyzer/>, is built from `main`. If the version is not what `main` has, build the release branch and serve it as the [developer guide](../developer-guide.md#static-browser-build) says, and use that address.
- **Who may be an agent.** One with a new conversation, no memory of this project, and no instructions that name it. An agent started from a conversation about WaveGaze, or in a folder below this repository, gets instructions that describe WaveGaze: it does not count. Start each in its own folder, outside the repository.
- **What to tell them.** Only: "Read TASK.md in this folder and do what it says." If one asks something, answer "Decide yourself and write it down."
- **The same kind of agent** as in the last run if you can, or the results are hard to compare. Write the model into the report.

## 1. Three agents use the page

Install the development dependencies, then start one browser for each agent, each with a folder and a port of its own:

```bash
node scripts/first-use-browser.mjs https://kasahart.github.io/audio-wandas-analyzer/ ~/first-use/agent-1 8601
node scripts/first-use-browser.mjs https://kasahart.github.io/audio-wandas-analyzer/ ~/first-use/agent-2 8602
node scripts/first-use-browser.mjs https://kasahart.github.io/audio-wandas-analyzer/ ~/first-use/agent-3 8603
```

Each makes the folder with the task and the recordings, and opens the page in a real Chromium. The agent works by sending commands such as `click 700 450`, and sees a picture after each. It gets no way to read the page's source, so it has only what is on screen. Every command is logged beside the folder (`agent-1.log.jsonl`), with its time.

It differs from a person's browser in three ways: there is no sound, a drop-down list is told in words instead of shown, and choosing a folder goes through the page's other folder window (the one of browsers without Chromium's own).

Start the three agents. Stop an agent after 60 minutes. End each browser with Ctrl+C when its agent is done.

## 2. Other agents confirm the exports

For each export, make a folder with only these, and start a new agent in it:

```bash
mkdir -p ~/first-use/confirm-1
cp docs/first-use-check/task-confirm.md ~/first-use/confirm-1/TASK.md
cp -r docs/first-use-check/recordings ~/first-use/confirm-1/recordings
unzip ~/first-use/agent-1/downloads/*.zip -d ~/first-use/confirm-1/export
```

If an agent exported more than once, use the file that its report names.

## 3. Write the report

Copy the [template](./report-template.md), one file for each version, and fill it in. The reports are kept with the maintainer's own notes, not in this repository: nobody who uses WaveGaze needs them. What is to be fixed is public, as issues.

- **Compare the differences** with the [answers](./answers.md). The sizes and ranges accepted are there.
- **Find where they got stuck from the log and the pictures, not from the agents' reports alone.** An agent often does not notice that it went the wrong way. Look for: a command repeated with no change on screen, a view opened and left at once, `Escape` or undo, a long `wait`, the same place clicked at slightly different points.
- **Leave out what only the commands cause**, such as a click that missed by a few pixels, unless the control is too small for a person too.
- An agent that already knew WaveGaze, looked at its source or was helped does not count: run another.
- An agent passes when it compared the two recordings and exported the result without help. An export passes when both curves agree within 0.05 dB and the largest difference between them is the same.
- Open an issue for each place where an agent could not go on, or where two or more hesitated, unless there is one, and link it in the report.

The pictures and logs stay out of the repository. Put those an issue needs into the issue.

Keep the task, the recordings and the accepted ranges as they are from run to run. If one has to change, say so in the next report, under "What was different in this run".
