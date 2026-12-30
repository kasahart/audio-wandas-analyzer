# CLAUDE.md

> **Start with [AGENTS.md](AGENTS.md).** It is the single source of truth for setup, commands, architecture, conventions, and guardrails. This file lists only Claude-Code-specific additions.

## Skills available in this repo

The `.claude/skills/` tree is a copy of `.agents/skills/` (edit there, then run `node scripts/sync-skills.mjs`; verify checks the copy). Invoke them via the Skill tool when the task matches:

| Skill | Use when |
|-------|----------|
| `wandas-getting-started` | Loading audio/CSV, creating signals, inspecting metadata, setting units |
| `wandas-signal-processing` | Filters, resampling, RMS, dB/A-weighting, psychoacoustic metrics |
| `wandas-spectral-analysis` | FFT, STFT, averaged spectra, octave bands, coherence, transfer functions |
| `wandas-visualization` | Waveform / spectrogram / octave plots, `describe()` configuration |
| `wandas-analyst` | End-to-end analysis reports, multi-condition comparison, anomaly detection |
| `pr-review-watch` | Post-PR review/CI monitoring loops, review-thread replies, and bounded no-review wait windows |
| `ui-smoke-agent` | Real-browser Webview smoke checks, Playwright regression reproduction, and L1/L2 dogfooding for runtime-only UI bugs |
| `ux-cognitive-auditor` | Screenshot-based UX cognitive-load and heuristics audits |

Prefer these over recreating DSP code by hand.

## Permissions and hooks

- `.claude/settings.json` (committed) holds the **shared** allowlist needed for the standard verify loop (npm, ruff, pytest, git read-only, the wandas skills). Treat it as the minimum every contributor agrees to.
- `.claude/settings.local.json` (gitignored) is for personal additions only.

## Working style in this repo

- Before any code change, work in a git worktree made with `bash scripts/worktree-new.sh <feature-slug>` (AGENTS.md §3). It shares `node_modules` and `.venv` with the primary checkout, which a worktree made another way does not have.
- Before declaring done, run `npm run verify`. If the change touches Webview runtime behavior, also run `npm run test:ui`. If either command can't run in your sandbox, say so explicitly rather than claiming success.
- Edit TS sources, not generated JS under `dist/`. For GUI work, keep command/action/shortcut entry points in `src/shared/gui/guiTriggerabilityInventory.ts` and pair them with visible feedback plus a real regression layer. `planned` is not allowed.
