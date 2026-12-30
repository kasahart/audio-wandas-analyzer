---
name: ui-smoke-agent
description: Use when reproducing or preventing runtime-only Webview UI bugs with real Chromium checks, Playwright smoke specs, static HTML-pattern linting, or dogfooding the UI smoke layers against a suspected regression.
---

# ui-smoke-agent

For a Webview bug that jsdom and unit tests let through: focus and Escape, `hidden` / `display` / `aria-modal`, popovers, `console.error`, and anything that depends on real layout.

## The two layers

- **L1, static**: `node scripts/lint-webview-patterns.js` finds risky generated markup, such as `hidden` / `aria-hidden` mixed with an inline `display`, or a dialog with no Escape path.
- **L2, Chromium**: `npm run test:ui` (Playwright, `src/test/uiSmoke/*.spec.ts`). It compiles first. To run one case after `npm run compile`: `node scripts/playwright.mjs test <spec file> -g "<title>"`.

Pages come from `src/test/uiSmoke/buildHtml.ts`, which opens the compiled runtime on known recordings (`knownRecording.ts`). Pictures come from the figure service: `figureStandIn.ts` when the test hands it each picture, `realBackend.ts` when the Python backend reads real audio.

## Fixing a bug

1. **Contract before fix**: capture the failing runtime values first (one concrete pair, for example the overview's peak against the range's), then name what the fix must preserve. For waveform and audio bugs that includes scale and unit, and how much of the file a hot path reads.
2. **See the test fail**: write a focused case from the shape of the bug, on data of the size that shows it, and confirm it fails on the bug before fixing. For a guardrail, recreate the bug for a moment and confirm L1 or L2 catches it. Remove the recreation afterwards.
3. **Cover each way in and out separately** when they can break separately: toggle, Escape, close button, backdrop click.
4. Report which layer caught it, with a screenshot when the look changed.

The completion bar is in AGENTS.md. `test-results/` and `playwright-report/` stay out of git.
