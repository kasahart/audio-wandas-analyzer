# AGENTS.md

Canonical project guide for any AI coding agent (Claude Code, GitHub Copilot, Cursor, Codex, etc.) working in this repository. Human contributors should also read this first.

> Agent-specific addenda live in:
> - [CODEX.md](CODEX.md) — Codex only (project config, skills, hooks, permissions)
> - [CLAUDE.md](CLAUDE.md) — Claude Code only (skills, hooks, permissions)
> - [.github/copilot-instructions.md](.github/copilot-instructions.md) — GitHub Copilot only

---

## 1. Project overview

VS Code extension that analyzes audio files. The extension host is TypeScript; the heavy DSP runs in a Python child process powered by [wandas](https://github.com/kasahart/wandas).

```
User picks audio file
  → src/extension/extensionContributions.ts (command handler; wired up in index.ts)
  → AnalysisClient → PythonBackendServer (persistent child process, NDJSON IPC)
  → python-backend/backend_server.py → transport/command_dispatch.py → AnalysisService
  → src/webview/panels/ComparisonPanel.ts renders Webview
```

A Tracks row's picture (when opened, and again at each zoom):

```
Webview postMessage("request-track-detail", answers)   the row asks its answers once
  → ComparisonSessionController → AnalysisClient → PythonBackendServer (TS)
  → backend_server.py → AnalysisService.track_answers() keeps the samples and STFT levels by key
  → postMessage("track-answers-result") back to the Webview: keys, no values
Webview postMessage("figure-request", figure-draw)     the row's Figure asks for one picture of those keys
  → python-backend/figures/ (the figure service) → postMessage("figure-result")
```

See [docs/architecture.md](docs/architecture.md) for full detail.

---

## 2. Setup

The repository ships with a working devcontainer. Use it whenever possible.

**Fresh local setup**

```bash
npm install
python -m venv .venv && source .venv/bin/activate
pip install -c python-backend/constraints.txt -e ".[dev]"   # ruff, pyright, pytest and the runtime deps, at the versions CI uses
```

Node 22 (`.nvmrc`, `engines.node`) and Python 3.11 are the supported versions (matches `.devcontainer/Dockerfile` and CI). The `-c python-backend/constraints.txt` pins every Python package to the version CI installs; without it `pyproject.toml` only gives lower bounds, and a newer ruff or pyright can pass or fail differently from CI. `scripts/check-single-sources.mjs` (part of verify) fails if a documented setup command drops it.

---

## 3. Canonical commands — the completion bar

**An agent's work is "done" only when `npm run verify` exits 0.** This is the single source of truth for correctness. `scripts/verify.mjs` (plain Node, runs on Windows/macOS/Linux) lists every step in its `lanes`: compile, ESLint, Webview pattern lint, generated protocol types, single-source check, skills-copy check, GUI triggerability audit, node:test, ruff check, ruff format --check, pyright, the figure service import check (`scripts/check_figure_imports.py`), pytest, and the skip gate (`scripts/test-skips.mjs`). Other docs point here instead of copying this list.

pytest opt-ins: `AWA_SLOW=1` runs the slow operation-catalog probe (CI sets it on Linux); `AWA_PERF=1` holds wall-clock budgets in pytest, node:test and the Playwright smoke, which are otherwise only reported. Without its variable an opt-in test is deselected, not skipped.

No silent skips in CI: with `CI=true` (GitHub Actions sets it) a node:test or pytest test that skips fails verify, and a Playwright test that does not run fails `npm run test:ui`, unless `scripts/test-skip-allowlist.json` lists it for its runner and OS with its reason and the issue that ends it. Every form counts: a skip mark or option, a skip called inside a test, a skipped suite, module or file, node:test's todo and Playwright's fixme. The allowlist only shrinks (an entry whose test runs fails too, and `src/test/testSkipGate.test.ts` holds its size to a ceiling). Why: tests that looked for `.venv/bin/python` only skipped in CI on every OS, unseen. A test that needs Python finds it by one rule (`WANDAS_PYTHON`, the workspace venv, `VIRTUAL_ENV`, then the OS's fallback commands): `pythonCandidates` in `src/extension/pythonInterpreter.ts` for the tests, and `scripts/python-candidates.mjs` for verify and the protocol-type generator, which run before `tsc compile` and so cannot import it; `src/test/pythonInterpreter.test.ts` fails when the two differ. The fallback commands are decided in one place, `fallbackPythonCommands` in that file, for the extension too: `py -3` then `python` on Windows (where `python3` usually does not exist), `python3` then `python` elsewhere. A candidate is a command and its own arguments (`{ command: 'py', args: ['-3'] }`) wherever it is started, never a string to split. The extension starts each candidate with its dependency check and uses the first that runs; when none runs, one message names every candidate with why it failed and the `audioWandasAnalyzer.pythonCommand` setting (`src/test/pythonEnvironment.test.ts`, issue #789). A test that needs a link uses a directory junction, which Windows allows without extra rights. `scripts/test-skips.mjs` says how the gate works.

No silent second tries in CI either: `npm run test:ui` runs a failed test once more there, and a test that passes only then is written to the job's summary with why its first try failed. It fails the run unless `scripts/test-flaky-list.json` names it with the issue that ends it. The list only shrinks (`src/test/testFlakyGate.test.ts` holds its size to a ceiling), so a new one is fixed, not added. `scripts/playwright-flaky-reporter.mjs` says how.

A verify step waits for every process it starts: one still running a moment after the step exited fails the step and is ended (its process group on POSIX; on Windows each step runs in a job object, `scripts/verify-job.ps1`, as Windows cannot find such a process by process tree). Where PowerShell's Constrained Language Mode blocks the helper's Add-Type, verify says so and asks for an unrestricted shell. Held by `src/test/verifyRunner.test.ts`.

Speed: verify runs three lanes at once (TypeScript, ESLint, Python; `AWA_VERIFY_SERIAL=1` runs them one by one with live output; the first failed step stops every lane with its whole process tree and verify exits non-zero at once, `scripts/verify-runner.mjs`) and pytest across the CPU cores (pytest-xdist `-n auto`). The Playwright smoke uses one worker per core (`AWA_UI_WORKERS` overrides it) and runs `plotContract.spec.ts` in parallel inside the file. `AWA_PERF=1` turns both back to serial pytest and Playwright's default workers, so its budgets see the load they were set under.

```bash
npm run verify        # see scripts/verify.mjs
npm run test:ui       # Playwright Chromium smoke for real-browser Webview regressions
npm run verify:e2e    # VS Code extension-host E2E (uses xvfb-run on Linux)
```

Other useful commands:

```bash
npm run compile       # tsc → dist/
npm run watch         # tsc --watch + esbuild watch of the Webview bundles
npm test              # node:test only (subset of verify)
npm run lint          # ESLint (typescript-eslint, type-aware) over src/ and scripts/ (subset of verify)
npm run lint:gui-triggerability   # static audit: every user-facing GUI feature must stay mapped
ruff check python-backend
ruff format python-backend
python -m pytest python-backend -q
```

Do **not** invent ad-hoc verification recipes. If a check is worth running, add it to `scripts/verify.mjs`.

### 並行作業用ハーネス

複数エージェントで並行に PR を進める／PR スタック中に独立した作業領域が必要なときは worktree を使う:

```bash
scripts/worktree-new.sh <feature-slug> [base-branch]   # base 既定: main
# .worktrees/<slug>/ に worktree が作られ、新規ブランチ <slug> が切られる。
# node_modules と .venv は symlink で共有、dist と .vscode-test は worktree 専有。
```

`npm run compile` は実行前に `scripts/clean-dist.js` で **対応する `src/**/*.ts` が存在しない tsc 出力 (`.js` / `.js.map`)** を自動削除する。ブランチ切替や rebase 後に古いテスト .js が node:test に拾われる事故 (stale dist) を防ぐ。`.json` や画像など tsc が emit しないファイルは対象外で誤削除されない。`scripts/build-webview.js` が生成する `dist/webview/comparisonRuntime.js`・`dist/webview/staticHost.js` は `PROTECTED_RELATIVE` で保護する。

TS/JS の役割分担は `src/**/*.ts` が編集対象のソース、`dist/**/*.js` が compile で生成される実行物。Webview のバンドル生成物も手で編集せず、元の TS と build script を直す。

---

## 4. Architecture — key files

| File | Role |
|------|------|
| `src/extension/index.ts` | `activate`: wires the backend, panels, flows and status bar together |
| `src/extension/extensionContributions.ts` | Command, explorer-menu and welcome-view registration |
| `src/extension/pythonBackendServer.ts` | Persistent Python child process for analysis requests; NDJSON IPC |
| `src/webview/panels/ComparisonPanel.ts` | Multi-track comparison Webview shell and CSP-safe bootstrap data |
| `src/webview/runtime/comparisonEntry.ts` | Strict TypeScript entry for the modular Comparison Webview runtime |
| `src/shared/analysis/analysisTypes.ts` | Shared `AnalysisResult` / `DirectoryTreeNode` contracts |
| `src/webview/charts/`, `src/webview/screens/` | A chart's declaration (which answers, which lanes) and the screen that hosts it |
| `src/webview/figure/figure.ts` | The Figure: the one component that draws a picture of the figure service and takes its gestures |
| `python-backend/figures/` | The figure service: one picture per request (ranges, points drawn, the point a read reads) |
| `python-backend/services/analyzer.py` | `analyze_from_frame()` — a recording's summary (length, rate, each channel's peak and calibration) from calibrated wandas frames |
| `python-backend/frames/stage_view.py` | `read_frame()` — the one place a wandas Frame is read: its values at full resolution and its axes; `describe()` says what a step's result is |
| `python-backend/transport/` | The protocol's schema, the validation and routing of a request, and the answers handed to the figure service |
| `python-backend/services/analysis_service.py` | Initial summary, the answers kept for the Tracks figures, region peak, WAV export and Recipe |
| `python-backend/services/analysis_engine.py` | Cached audio frames and STFT by calibration/settings |
| `python-backend/backend_server.py` | Persistent NDJSON server; dispatches the validated commands in `transport/command_dispatch.py` `COMMANDS` |

### How a Tracks row is drawn

A row is one Figure per channel (`src/webview/charts/trackRow.ts`): a waveform lane above a spectrogram lane. The
backend keeps the channel's samples and its spectrogram levels under keys (`python-backend/services/tracks_answers.py`); the
row's declaration names the keys, the figure service answers with one picture thinned for the lane's width
(`python-backend/figures/thinning.py`: each bucket's lowest and highest sample), and the Figure draws it. The webview
holds no envelope and no spectrogram cells.

Multi-track global span:

```
globalStartSec = min(offsetSeconds[i])
globalEndSec   = max(offsetSeconds[i] + durationSeconds[i])
trackStart     = (offsetSec - globalStartSec) / globalSpanSec   → offsetNorm
trackDurRatio  = durationSeconds / globalSpanSec
```

`zoomStart/zoomEnd ∈ [0,1]` refer to the global span. A row's Figure is asked for the part of its own file that span shows.

---

## 5. Conventions

A check that guards a rule (a structural test, a lint script, a verify step) fails with a message a newcomer can act on: `Rule:` the rule and where it is written (a doc and its section, e.g. docs/display-rules.md R4), then `Fix:` what to change and in which file. A bare list or `expected true` is not enough.

Line endings: every text file is LF in the repository and in every checkout, on every OS (`.gitattributes`, which overrides `core.autocrlf`), so tests compare files byte for byte and never normalise `\r\n`; a file that must be CRLF is named in `.gitattributes` with its reason.

### TypeScript

- `tsconfig` strict mode. No `any` unless interfacing with untyped third-party code.
- ESLint (`eslint.config.mjs`) must pass; `no-non-null-assertion` holds in every source file (tests may keep `!`).
- Comments only when *why* is non-obvious; never restate *what*.
- The extension opens notifications, modals, input boxes, pick lists and progress through `src/extension/notify.ts` alone, which shows their text as plain text: it often carries the name of a user's file. ESLint refuses the `vscode.window` calls elsewhere in `src/extension/`.
- Edit existing files in preference to creating new ones.
- Tests live in `src/test/` and `src/e2e/` and use `node:test` (no Jest, no Mocha).

### Python

- Lint/format: **Ruff** (config in `pyproject.toml`). Run `ruff format` before committing.
- Types: **pyright** basic mode over the non-test modules (`[tool.pyright]` in `pyproject.toml`). Silence a finding only where wandas' own annotations are wrong, with a narrow `# pyright: ignore[rule]` and the reason.
- Prefer wandas APIs over reimplementing DSP. See `python-backend/services/analyzer.py` for the canonical entry point.
- Tests use `pytest` and live alongside the module they test (`python-backend/test_*.py`).
- The backend never leaves its request or reply pipe as a standard handle of the process. `backend_server._request_stream` reads requests through a private fd and points fd 0 and the Win32 standard input handle at the null device, because on Windows a thread loading a DLL (a lazy scipy import) queries the standard input and would wait for the main thread's pending read on the pipe, that is for the host's next request. `backend_server._reply_stream` writes replies through a private fd and points fd 1, the Win32 standard output handle and `sys.stdout` where stderr goes, because anything else written to the standard output (a library's `print`, C code, a child process) would otherwise land inside the JSON-lines protocol; there it lands in the log. stderr stays the pipe the host reads: the host reads it continuously, so a write there waits a moment at most. Held by `test_the_backends_standard_input_is_not_its_request_pipe` and `test_what_a_request_writes_to_the_standard_output_lands_in_the_log_and_never_in_the_reply_stream`.

### Charts

- What stands around the charts (layout by width, colours, sizes, words, states) follows [docs/design-spec.md](docs/design-spec.md), D01–D23; where the two differ, the display rules win.
- Every chart follows the numbered rules in [docs/display-rules.md](docs/display-rules.md): short, what and why. How each screen keeps a rule, and every test of it, is in the rule's own file under `docs/display-rules/`; read those of the rules your change touches. A change that decides a detail adds it to the rule's own file, one that decides a new rule to both, with the test that checks it; the main file's length has a ceiling; `src/test/displayRules.test.ts` fails when a listed test is missing or any rule is marked 未.
- A figure (every chart on screen) is one picture of the figure service put on screen by the Figure; its values are held by the figure service's tests (`python-backend/test_figures_*.py`) and the Figure's (`src/test/figureComponent.test.ts`, `src/test/uiSmoke/plotContract.spec.ts`), not by the contract table. The contract table (`src/test/plotContracts/charts/<chart>.ts`, one file per chart, rendered to [docs/plot-contracts.md](docs/plot-contracts.md)) lists what the screens write themselves: the numbers of the track headers, the toolbar, the tables and the files written. `src/test/plotContracts.test.ts` fails when a function of `runtime/` or `shared/` that writes a number (`toFixed`… or a `VALUE_HELPERS` call) or a numeric protocol field (`schema.ts`) is missing from it; when a named test or function does not exist; or when the gaps differ from each chart's `knownGaps` or from `GAP_CEILING`, which only goes down. Regenerate the doc with `npm run compile && node dist/test/plotContracts/render.js`. See [docs/plot-contracts-guide.md](docs/plot-contracts-guide.md).
- A number a user reads comes from the full data, never from points thinned to draw. The webview holds no measured data: every number it writes is one the backend answered. Points thinned to be drawn exist only in a figure's picture: Python `Drawn` / `DrawnImage` are made in `python-backend/figures/thinning.py` and sent by `figures/picture.py` alone (`scripts/check_figure_imports.py`, rule B), and the generated TypeScript type `FigureDrawn` cannot be computed with and is imported by `src/webview/figure/` alone (ESLint). The backend's folders import one way: entries → `transport/` → `figures/`, `services/` → `frames/` (same script, rule F). Which layer decides what: [docs/plot-layers.md](docs/plot-layers.md).
- Adding a chart, a number a user reads, or a canvas/SVG: read [docs/plot-contracts-guide.md](docs/plot-contracts-guide.md) first. It says what the contract tests will ask of you (rows, `NOT_CHART_VALUES`, `surfaces.ts`, proof tests with `assertNotDrawn` / `assert_not_drawn`, `scripts/check_test_proofs.py`).
- Adding a kind of figure to the new path (the figure service and the Figure component): read [docs/figure-kinds-guide.md](docs/figure-kinds-guide.md). It lists the steps as they were done for the heatmap, the time signal and the distribution.

---

## 6. Testing strategy

| Layer | Runner | Files |
|-------|--------|-------|
| TS unit | `node:test` (compiled to `dist/test/`) | `src/test/*.test.ts` |
| TS webview-script integration | `node:test` + jsdom | `src/test/renderScript.integration.test.ts` |
| TS webview browser smoke | `@playwright/test` + Chromium | `src/test/uiSmoke/*.spec.ts` |
| Python unit | `pytest` | `python-backend/test_*.py` |
| VS Code E2E | `@vscode/test-electron` (xvfb on Linux) | `src/e2e/suite/index.ts` |
| Browser build: Worker/native parity and the user journey | Playwright library + Pyodide Worker (`npm run test:browser`) | `scripts/test-browser-*.js` |

`npm run verify` runs the static lint plus the unit layers above except Playwright browser smoke and VS Code E2E. `npm run test:ui` is the real-browser smoke layer for Webview regressions. VS Code E2E remains separate (`npm run verify:e2e`) because it needs a full extension host and is slower; CI runs both as separate jobs. In CI the UI tests run in parts at the same time (`test-ui-part`, Playwright's `--shard`), and the `test:ui` job, the check main requires, passes only when every part has.

The user journey (`scripts/test-browser-journey.js`, part of `npm run test:browser`) walks the main workflow in one test on the browser build, with only what a user clicks: open a folder, put two recordings in slots 0 and 1, Compare, add a lowpass step in the step bar, Export (comparison folder), then checks the zip (the step in the Recipe, the filtered peak in figure.csv) and runs the exported Recipe in native wandas. Each step's failure names the step, what the user did, and the file to look at, with `test-results/journey-failure.png`. Run it alone with `npm run build:browser && node scripts/test-browser-journey.js` (about 20 s). When the workflow itself changes (a button renamed or moved), change the journey with it.

Every browser layer runs in a pinned locale, never the machine's: headless Chromium takes `navigator.language` (the static page's UI language) and its `Intl` from `LANG`, so a Japanese desktop once passed a check that failed in CI's English. `playwright.config.ts` sets `locale: 'en-US'`; `scripts/test-browser-parity.js` opens every page in `en-US` (`AWA_BROWSER_LOCALE=ja npm run test:browser` runs the same checks on the Japanese page). Tests read a CSV the Analyzer wrote with `csvRecords` (`src/shared/utils/csv.ts`), never by splitting a line on `,`: an English header has commas in it ("Level, uncalibrated [dBFS]"). Every CSV the Analyzer writes (spectrum export, entry table, 報告.csv, notes CSV, targets.csv; the VS Code panel and the browser build alike) is one file format: UTF-8 with a BOM, CRLF after every record, fields quoted by `csvField`. Only `csvFile` in that module writes it: an export hands it the header and rows, never joins fields or adds the BOM itself (a Japanese header without the BOM is garbled in Excel; the spectrum CSV once had neither). The batch's `results_index.csv` (`python-backend/batch/run_recipe.py`) keeps the same format. Held by `src/test/csvExports.test.ts` › every CSV file is UTF-8 with a BOM and CRLF, written whole by csvFile: no export builds CSV text without it (and the bytes of each export there). A number the UI writes in a sentence ("1,234 rows") is formatted in the UI's language, never the machine's or browser's locale: through `uiNumber(value, strings.uiLocale)` in `src/shared/utils/format.ts`, the only place webview and shared code call `toLocaleString` / `Intl.NumberFormat` / `Intl.DateTimeFormat` (a bare `toLocaleString()` showed "1.234" in an English UI on a German machine). Held by `src/test/uiLocale.test.ts`. The VS Code E2E pins the webview's locale too (`--locale=en-US --lang=en-US`, `src/e2e/runnerHelpers.ts` `LOCALE_LAUNCH_ARGS`), and its single-track check reads `intlLocale` back.

### GUI triggerability audit boundary

- `scripts/verify-gui-triggerability.js` compares the declared GUI inventory against:
  - contributed VS Code commands in `package.json`
  - `data-action` buttons in any `src/webview/**/*.ts` (a literal attribute or a `setAttribute('data-action', …)` call)
  - shortcut rows exported from `src/webview/runtime/common/shortcuts.ts`
- The source of truth for the inventory lives in `src/shared/gui/guiTriggerabilityInventory.ts`
- Scope is **user-facing GUI features only**
- Explicitly excluded from this audit:
  - environment-variable-only flows
  - test-only actions / snapshots / internal diagnostics
- When adding a new GUI feature, update the inventory and the matching regression layer in the same change
- A user-facing GUI feature is not complete until it has a reachable entry point, a perceptible result or feedback, and at least one real regression layer: `node:test`, `ui-smoke`, or `vscode-e2e`
- `planned` is not a valid regression layer; temporary uncovered work must carry `coverageDebt: { issue, reason }` with `issue` as `#123` or a GitHub issue URL

---

## 7. Agent guardrails (applies to every agent)

1. **Read this file before any non-trivial change.**
2. **Don't create new files** unless the task genuinely requires it. Prefer editing existing files. No new markdown docs unless the user asks.
   A doc names files and code only as they are now: `src/test/docNames.test.ts` fails on a backticked path or a camelCase or snake_case name in AGENTS.md, the READMEs, `.github/` or `docs/` that is not in the repository. When you move or rename something, fix the docs in the same change.
3. **Read-only paths**: `dist/`, `.venv/`, `node_modules/`, `.vscode-test/`, `.worktrees/`. Never edit or stage them.
4. **Completion bar**: `npm run verify` must pass before claiming the task is done. If you can't run it, say so explicitly — don't claim success.
5. **No comments restating what the code does.** No multi-paragraph docstrings. No "added for issue #X" notes.
6. **Don't add fallback/error handling for impossible cases.** Validate at boundaries (user input, IPC payloads), trust internal code.
7. **Don't bypass quality gates**: never use `--no-verify`, `--no-gpg-sign`, `git push --force` to main, or `pytest --noconftest` to silence a failure. Diagnose the root cause.
8. **Review follows the change; Codex reads twice.** A pull request gets an independent review when it opens (`@codex review`, unless it changes only documents, tests or a version number; the Claude review of `.github/workflows/claude-code-review.yml` runs by itself then, and only then; another reviewer where one is set up). After a fix of a blocking finding, or a merge that changed code paths, ask Claude again with a PR comment (`@claude review`), until a round finds nothing blocking. Ask Codex a second and last time when every blocking finding of every reviewer is fixed or answered and CI is green on that commit; its reviews have a usage limit, and a pull request read after each small fix uses it up for all the others. A pull request that changes computed results is the exception: Codex reads it until it finds nothing blocking. A fix of a nit, a wording change, or a merge with no conflict in changed code needs no new round. A review tells of the commit it read: say in the PR which commit each round read and what was done about each finding.
9. **A check that did not run is not a pass.** Merge on the CI result of the pull request's last commit. `verify (macos-latest)` does not run on pull requests or pushes to `main`, because GitHub often has no hosted macOS runner free; it runs weekly on `main`, on demand (Actions > CI > Run workflow), and on a release tag, which it must pass before the release is published (`.github/workflows/ci.yml`). When a job was cancelled because no runner took it (the job has no runner and no steps), re-run the failed jobs once. If it is cancelled again, say in the PR which job did not run on which commit, and read that job on `main` after the merge: on `main` every commit keeps a CI run of its own, which a later merge does not cancel (`concurrency` in `.github/workflows/ci.yml`). A job that ran and failed is never passed over this way. When the weekly run fails, `.github/workflows/report-scheduled-ci.yml` opens an issue that names its failed jobs, and closes it when a later weekly run passes.
10. **Every pull request belongs to an issue of this repository.** The issue says what is wrong or missing and why, for whoever reads the change years later; open it before the work. Write `Closes #<number>` in the description, or `Part of #<number>` when more is to come. `scripts/check-pr-issue.mjs` fails `verify (ubuntu-latest)` without it; Dependabot and the weekly `python-pins.yml` are exempt.
11. **A version is published from `release/vX.Y.Z`, never from `main`.** The steps are in [docs/developer-guide.md](docs/developer-guide.md) §10. Merges into `main` go on meanwhile. Pushing a `v*` tag publishes to the Marketplace: only the maintainer decides it, and no tag is pushed as a trial.
12. **Find what a change reaches before making it.** A review finds one or two places a round; it does not stand in for this.
    - **Before**: write in one sentence which fact that held until now stops holding, then find every place that relies on it. Callers are not enough: a fact has no name to search for. Conditions became comparable beside recordings, and five places that took "what is compared has a track" for granted (distribution, lanes, region, filter, trigger) were found one review at a time (#1420).
    - **Where the answer depends on the state of the screen**: list the states (what is compared, the steps, the channel, the region, the tracks' offsets) and decide each, in one function that every caller asks (#1413 found five of them one by one).
    - **While**: turn the places and states into tests, and see them fail before the change. A list in the description is no substitute.
    - **On a finding**: do not fix the one place yet. Look for the same cause everywhere, and for a place an earlier fix of it left out, then fix all of it in one commit.
    - **An ambiguous input**: refuse it and say why, rather than guess. Each rule added to a guess brings its own exceptions (#1402).

    A change of wording needs none of this. For one that ends inside one function, the sentence and a look at what relies on it are enough. Fix what happens in normal use; name the rest in the PR with the reason it is left.

---

## 8. Agent-specific notes

- **Claude Code**: also read [CLAUDE.md](CLAUDE.md). It documents the available `wandas-*` skills and `.claude/settings.json` permissions.
- **Codex**: also read [CODEX.md](CODEX.md). It documents the project `.codex/config.toml`, repo skills under `.agents/skills/`, and the worktree edit hook.
- **GitHub Copilot**: also read [.github/copilot-instructions.md](.github/copilot-instructions.md). It restates the completion bar in a form Copilot picks up automatically.
