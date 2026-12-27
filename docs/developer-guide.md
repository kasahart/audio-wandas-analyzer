# Developer Guide

**English** | [日本語](./developer-guide.ja.md)

This guide is for developers who are new to this repository and want the shortest path from setup to safe changes.

## 1. What this project is

WaveGaze Audio Analyzer is a VS Code extension.

- **TypeScript extension host** handles commands, file picking, VS Code integration, and Webview messaging.
- **Python backend** does the heavy audio analysis with `wandas`.
- **Webview UI** renders the comparison panel for waveform, spectrogram, and power spectrum views.

Start here for the bigger picture:

- Product/user overview: [`README.md`](../README.md)
- Architecture details: [`docs/architecture.md`](./architecture.md)
- Repository guardrails and canonical commands: [`AGENTS.md`](../AGENTS.md)

## 2. Supported dev environment

- **Node.js**: 22
- **Python**: 3.11
- **Recommended environment**: the repository devcontainer

Fresh setup:

```bash
npm install
python -m venv .venv
source .venv/bin/activate
pip install -c python-backend/constraints.txt -e ".[dev]"
```

## 3. The daily workflow

The normal loop is:

1. Make changes in `src/` or `python-backend/`.
2. Run the smallest relevant check while iterating.
3. Finish with `npm run verify`.
4. If the change affects runtime Webview behavior, also run `npm run test:ui`.

Canonical commands:

```bash
npm run compile
npm test
npm run verify
npm run test:ui
npm run verify:e2e
```

`npm run verify` is the completion bar for normal development. It runs the TypeScript build, Webview static checks, unit tests, Ruff, and Pytest.

## 4. Where to edit for common tasks

| Task | Main files |
| --- | --- |
| Register commands / wire VS Code actions | `src/extension/extensionContributions.ts` (commands, menus), `src/extension/index.ts` (activation, wiring) |
| Comparison panel shell / HTML container | `src/webview/panels/ComparisonPanel.ts` |
| Webview interaction logic | `src/webview/runtime/` |
| Drawing a figure | `src/webview/figure/figure.ts`, `src/webview/charts/`, `python-backend/figures/` |
| Shared data contracts | `python-backend/transport/protocol_schema.py` (generated into `src/shared/protocol/generated/`), `src/shared/analysis/analysisTypes.ts` |
| Full-file backend analysis | `python-backend/services/analyzer.py` |
| Thinning the points drawn | `python-backend/figures/thinning.py` |
| The answers kept for the Tracks figures | `python-backend/services/analysis_service.py`, `python-backend/services/tracks_answers.py` |
| TS unit tests | `src/test/` |
| Webview browser smoke tests | `src/test/uiSmoke/` |
| VS Code E2E | `src/e2e/` |

## 5. Browser preview and UI work

For Webview work, you usually do not need to launch the full extension host first.

VS Code tasks:

- **Preview ComparisonPanel (Results)**
- **Preview ComparisonPanel (Selection)**

These generate standalone browser previews from `dist/tools/openComparisonPreview.js`.

Use them when:

- you are changing ComparisonPanel layout or interaction
- you want a quick reproduction outside VS Code
- you need to inspect preview-only behavior

Use the **results** preview for waveform / graph motion. The **selection** preview is for the file-selection state.

### Static browser build

After installing the development dependencies, prepare the browser runtime and build the standalone app:

```bash
npm run prepare:browser
npm run build:browser
python3 -m http.server 8080 --directory browser-dist
```

Open `http://localhost:8080` over HTTP. Runtime preparation downloads hash-locked assets and upstream notices; the build writes relative URLs into `browser-dist/`.

Run `AWA_VERIFY_BROWSER=1 npm run verify` after preparation to include browser asset integrity and native/Worker numerical parity checks. Use `npm run test:ui` for Chromium UI tests and `npm run verify:e2e` for VS Code extension-host tests.

The [Pages workflow](../.github/workflows/pages.yml) builds pull requests and deploys the exact main commit after its CI succeeds. Only `browser-dist/`, including public runtime assets and notices, is published. See [architecture.md](./architecture.md) for shared host contracts and runtime ownership.

## 6. Important repository rules

- Do **not** edit generated output in `dist/`.
- Do **not** edit vendored or environment-local paths such as `node_modules/`, `.venv/`, `.vscode-test/`, or `.worktrees/`.
- Prefer editing existing files over creating new ones.
- Keep TypeScript strict; do not introduce `any` unless unavoidable at an external boundary.
- Use Ruff for Python formatting and linting.
- Keep behavior changes covered by existing test layers instead of inventing one-off checks.

## 7. Webview-specific gotchas

- Every chart is drawn by the one Figure (`src/webview/figure/figure.ts`) from a picture of the figure service (`python-backend/figures/`).
- `npm run compile` rebuilds `dist/webview/comparisonRuntime.js` through `scripts/build-webview.js`.
- If you add or change a user-facing GUI action, update the GUI triggerability inventory in `src/shared/gui/guiTriggerabilityInventory.ts` and keep the matching regression coverage in sync.
- If a bug only shows up in a real browser, use `npm run test:ui` instead of relying only on jsdom-based tests.

## 8. Python/backend notes

- Prefer existing `wandas`-based paths in `python-backend/services/` (`analyzer.py`, `analysis_service.py`, `analysis_engine.py`) over reimplementing DSP logic.
- Python tests live next to the backend modules as `python-backend/test_*.py`.
- The extension host and backend communicate through JSON over child-process stdio; keep that boundary explicit and small.

## 9. Before opening a PR

Use this checklist:

1. `npm run verify`
2. `npm run test:ui` if the change affects Webview runtime behavior
3. `npm run verify:e2e` if the change affects full extension-host flows
4. Confirm you did not modify generated or read-only paths
5. Confirm docs changed if behavior or workflow changed (a changed word or gesture on screen also changes the steps and expected results of the [end-to-end scenarios](./e2e-scenarios.ja.md), in Japanese)

Before a release, run the [end-to-end scenarios](./e2e-scenarios.ja.md) in a real VS Code and record the results. The finer manual checks, feature by feature, are in [manual-check.ja.md](./manual-check.ja.md).

## 10. If you are unsure where to start

Use this order:

1. Read [`README.md`](../README.md) for the product and user-facing flow.
2. Read [`AGENTS.md`](../AGENTS.md) for the repository rules and canonical commands.
3. Read [`docs/architecture.md`](./architecture.md) for the component boundaries.
4. Then inspect the specific files listed in section 4 for the area you want to change.
