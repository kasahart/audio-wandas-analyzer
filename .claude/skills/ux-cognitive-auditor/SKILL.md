---
name: ux-cognitive-auditor
description: Use when auditing screenshots or live UI for cognitive load, usability friction, and heuristic violations.
---

# Skill: UX Cognitive Auditor (UX認知的負荷監査スキル)

Audit WaveGaze's screens for effort that does not help the user's task, using cognitive-load and Nielsen/Krug heuristics.

## What to look at

- Screenshots: `npm run compile`, then `node scripts/ux-cognitive-audit.js` writes them to `ux-audit-screenshots/`. How it works: [docs/ux-cognitive-audit.md](../../../docs/ux-cognitive-audit.md).
- What the screen is meant to do: [docs/design-spec.md](../../../docs/design-spec.md) and [docs/display-rules.md](../../../docs/display-rules.md). When a finding contradicts a rule there, name the rule and say why it should change.

Points that matter in this app:

- Does the user have to choose settings before seeing a first result?
- Are selections, ranges, or highlights lost when switching views or files?
- Is a long analysis or a wait for Python visible, or does the screen look frozen?
- Can an action be found without knowing its shortcut or drag gesture?
- Does an error say why it failed and what to do next?

## Findings (報告形式)

Classify each issue in `UX_AUDIT_REPORT.md` under:

- **Finding ID**: `UXH-NNN` (e.g., `UXH-001`)
- **Severity**:
  - `P0`: the user cannot continue, loses their work or context, or reads a wrong result.
  - `P1`: the user can continue, but with real difficulty.
  - `P2`: minor: alignment, small discoverability issues.
- **Visual evidence**: what in the screenshot shows it.
- **Explanation**: how it gets in the way of the task.
- **Fix recommendation**: a concrete change.
