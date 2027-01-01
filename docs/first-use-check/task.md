# Task

A colleague recorded the same machine twice, with the same microphone, at the same place and with the same settings. The recordings are in `recordings/`:

- `recording-1.wav`: the first one. Measure from this one.
- `recording-2.wav`: the later one.

They ask you: **where do the two recordings differ, and by how much?** They were told that the web page in front of you, WaveGaze, can answer this.

1. Open the two recordings in the page and compare them.
2. Find where `recording-2.wav` differs from `recording-1.wav`, and by how much. Name every difference that you would tell your colleague about.
3. Export the result from the page, so that your colleague can check it.
4. Write **REPORT.md** in this folder (see below).

Stop after 60 minutes, or when you can get no further. Not finishing is a useful answer too: say where you stopped.

## The browser

The page is open already. You use it with commands, and each one answers with the name of a new picture of the page:

```
curl -s --data 'look' http://127.0.0.1:{port}
curl -s --data 'click 700 450' http://127.0.0.1:{port}
curl -s --data 'help' http://127.0.0.1:{port}
```

`help` lists the other commands. Look at the picture after each command, as a person looks at the screen: positions are its pixels, from the top left. The page has no sound here, so you cannot listen.

## Rules

- Use only this folder and the page. Use whatever help the page itself shows.
- Do not look up WaveGaze, its source code or its documents, on the web or on this computer.
- Get the differences from the page, not by analyzing the recordings with a program of your own.
- Do not ask anyone. If something is unclear, choose, and write down that it was unclear.

## REPORT.md

Write down what happened while it happens, not from memory at the end. Use these headings:

1. **Before I started**: what you already knew about WaveGaze, and from where. "Nothing" is fine.
2. **The differences**: one line for each, the largest first: at which frequency or in which range, higher or lower in `recording-2.wav`, by how many dB.
3. **The export**: the name of the file in `downloads/`, or why there is none.
4. **Where I got stuck**: one line for each time you hesitated, went the wrong way or needed more than one try. Say the number of the picture, what you wanted, what you tried, and what helped in the end.
5. **Words I did not understand**: as the page wrote them.
6. **How sure I am** of each difference, and why.
