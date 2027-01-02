/** The step bar and the menu of steps. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function stepBarStyles(): string {
    return `
        /* ── The step bar as the 手順バー prototype: "Steps", the input, round chips joined by →, a dot per Frame kind ── */
        .step-bar { --step-accent: var(--text); --step-err: #ef6b6b; --kind-channel: var(--muted); --kind-spectrogram: var(--muted); --kind-spectrum: var(--muted); --kind-other: var(--muted); }
        /* One row at any width: what does not fit is behind "Steps: N" (stepBar.ts, fit), and the recipe's name is cut last. */
        .step-bar .step-row { flex-wrap: nowrap; gap: 4px; align-items: center; min-width: 0; }
        .step-bar .step-row > * { flex: none; }
        .step-bar .step-row > .step-preset { flex: 0 1 auto; min-width: 7em; }
        .step-preset-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        .step-chip-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        /* The step on screen alone: the recipe's button is its first word, and adding a step is in the list and in the step's …. */
        .step-bar .step-row[data-short="one"] > .step-preset { flex: none; min-width: 0; margin: 0; }
        .step-row[data-short="one"] > .step-preset::before { content: attr(data-brief); }
        .step-row[data-short="one"] > .step-preset > .step-preset-label, .step-row[data-short="one"] > .step-end { display: none; }
        .step-row[data-short="one"] > .step-history { margin: 0; padding: 0; border: 0; }
        .step-bar .step-row[data-short="one"] > .step-chip.is-current { flex: 0 1 auto; min-width: 0; }
        .step-row[data-short="one"] > .step-chip.is-current > .step-body { min-width: 28px; }
        .step-row[data-short="one"] > .step-chip.is-current > .step-gear { flex: none; }
        .step-row:not([data-short="pair"]):not([data-short="one"]) > .step-list { display: none; }
        .step-row[data-short="pair"] > .step-chip:not(.is-current):not(.is-before), .step-row[data-short="one"] > .step-chip:not(.is-current),
        .step-row[data-short="pair"] > .step-arrow:has(+ .step-chip:not(.is-current):not(.is-before)), .step-row[data-short="one"] > .step-arrow { display: none; }
        .step-bar .step-list { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
        .step-menu.step-list-menu { width: auto; min-width: 200px; gap: 2px; overflow: auto; }
        .step-list-item { display: flex; align-items: stretch; gap: 4px; }
        .step-bar .step-list-body { flex: 1 1 auto; text-align: left; border-color: transparent; background: transparent; white-space: nowrap; }
        .step-bar .step-list-body[aria-current] { border-color: var(--text); font-weight: 600; }
        .step-bar .step-list-item > .step-gear { display: inline-flex; align-items: center; justify-content: center; width: 32px; padding: 0; border-color: transparent; background: transparent; }
        .step-icon.step-dots { fill: var(--text); stroke: none; }
        /* What is done to a step besides its settings (stepForm.ts, toolsHtml). */
        .step-form-tools { display: flex; flex-wrap: wrap; gap: 4px; max-width: 320px; padding-top: 6px; border-top: 1px solid var(--line); }
        .step-label { color: var(--muted); font-size: 12px; letter-spacing: 0.06em; margin-right: 6px; }
        .step-arrow { color: var(--muted); font-size: 12px; padding: 0 1px; user-select: none; }
        .step-input, .step-bar .step-chip { position: relative; display: inline-flex; align-items: center; gap: 4px; height: 32px; box-sizing: border-box; padding: 0 12px; border-radius: 16px; border: 1px solid var(--chip-line); background: var(--chip-bg); color: var(--text); font-size: 12px; white-space: nowrap; overflow: visible; transition: opacity 0.12s, background 0.12s, border-color 0.12s; }
        .step-bar .step-chip:hover { background: var(--ctl-hover); }
        .entry-screen .step-bar .step-chip > button, .step-bar.track-stage-bar .step-chip > button { min-height: 0; height: 100%; min-width: 0; padding: 0; border: 0; border-radius: 0; background: transparent; }
        .entry-screen .step-bar .step-chip > button.step-body:hover, .step-bar.track-stage-bar .step-chip > button.step-body:hover { background: transparent; }
        .step-bar .step-chip > .step-body { gap: 6px; }
        .step-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--kind-other); }
        .step-dot[data-kind="ChannelFrame"] { background: var(--kind-channel); }
        .step-dot[data-kind="SpectrogramFrame"], .step-dot[data-kind="CepstrogramFrame"], .step-dot[data-kind="RoughnessFrame"] { background: var(--kind-spectrogram); border-radius: 1px; }
        /* Colour belongs to the roles (base, slots): a Frame's kind is told by the dot's shape (time ●, image ■, spectrum ◆). */
        .step-dot[data-kind="SpectralFrame"], .step-dot[data-kind="NOctFrame"] { background: var(--kind-spectrum); border-radius: 1px; transform: rotate(45deg) scale(0.85); }
        .step-dot[data-kind=""] { background: var(--step-err); }
        /* The stage on screen: a soft fill, a double border, and its ⚙ inside the chip. */
        .step-bar .step-chip.is-current { background: color-mix(in srgb, var(--step-accent) 24%, transparent); font-weight: 600; box-shadow: inset 0 -2px 0 var(--step-accent); }
        .step-bar .step-chip.is-after { opacity: 0.6; }
        /* A step that cannot run stays in place: dashed in the warning colour (not a role colour), muted, its dot a ⚠. */
        .step-bar .step-chip.is-invalid { border: 1px dashed var(--entry-flag); background: transparent; color: var(--text); }
        .step-bar .step-chip.is-invalid > .step-body { color: var(--muted); }
        .step-bar .step-dot[data-kind=""] { width: auto; height: auto; border-radius: 0; background: none; color: var(--entry-flag); font-size: 12px; line-height: 1; }
        .step-bar .step-dot[data-kind=""]::before { content: '⚠'; }
        .step-bar .step-chip.is-invalid .step-icon { stroke: var(--step-err); }
        .step-bar .step-chip.is-differs { border-style: dashed; }
        .entry-screen .step-bar .step-chip > .step-gear, .entry-screen .step-bar .step-chip > .step-reset, .step-bar.track-stage-bar .step-chip > .step-gear, .step-bar.track-stage-bar .step-chip > .step-reset { border-left: 0; justify-content: center; width: 28px; margin-right: -8px; }
        /* … shows on the chip on screen, and while a chip is pointed at or has focus. */
        .step-bar .step-chip > .step-gear { opacity: 0; }
        .step-bar .step-chip.is-current > .step-gear, .step-bar .step-chip.is-open > .step-gear, .step-bar .step-chip.is-invalid > .step-gear, .step-bar .step-chip:hover > .step-gear, .step-bar .step-chip:focus-within > .step-gear { opacity: 1; }
        .step-bar .step-chip.is-dragging { opacity: 0.3; }
        /* ↶ ↷ at the bar's start: undo and redo the bar's edits. */
        .step-bar .step-history { display: inline-flex; margin-right: 6px; padding-right: 6px; border-right: 1px solid var(--line); }
        .entry-screen .step-bar .step-history > button, .step-bar.track-stage-bar .step-history > button { min-height: 32px; width: 32px; padding: 0; border: 1px solid var(--ctl-line); border-radius: 6px; background: transparent; color: var(--text); font-size: 15px; }
        .step-bar .step-history > button:disabled { color: var(--dim); opacity: 0.5; cursor: default; }
        .step-bar .step-history > button:not(:disabled):hover { border-color: var(--muted); }
        .step-bar .step-chip.is-bypassed { border: 1px dashed var(--edge); background: transparent; }
        .step-bar .step-chip.is-bypassed > .step-body { color: var(--dim); text-decoration: line-through; }
        /* The input is a chip on the comparison: pressed, the files' waveforms. */
        .step-bar .step-chip.step-input > .step-body { cursor: pointer; }
        .step-menu-item.is-earlier .step-menu-hint { color: var(--text); }
        .step-drop { position: absolute; width: 3px; border-radius: 2px; background: var(--step-accent); pointer-events: none; }
        .entry-screen .step-bar .step-add, .step-bar.track-stage-bar .step-add { height: 32px; min-height: 32px; min-width: 32px; padding: 0 10px; border-radius: 16px; border: 1px solid var(--chip-line); background: transparent; color: var(--muted); }
        .step-bar .step-add:hover, .step-bar .step-add[aria-expanded="true"] { border-color: var(--step-accent); color: var(--step-accent); }
        .step-bar .step-end { display: inline-flex; align-items: center; gap: 4px; }
        .step-menu { width: 520px; max-width: calc(100vw - 24px); max-height: 440px; }
        .step-menu-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
        .step-menu-group { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
        /* The list scrolls: a fade at its bottom edge says there is more, and is empty space once scrolled to the end (no item ends half cut). */
        .step-menu-list::after { content: ""; grid-column: 1 / -1; position: sticky; bottom: 0; height: 18px; margin-top: -12px; background: linear-gradient(transparent, var(--panel)); pointer-events: none; }
        .step-menu-group-name { color: var(--muted); font-size: 12px; letter-spacing: 0.04em; }
        .entry-screen .step-menu-item, .track-stage-bar .step-menu-item { flex-direction: column; align-items: stretch; gap: 1px; padding: 5px 8px; border: 1px solid var(--chip-line); border-radius: 6px; background: var(--chip-bg); }
        .entry-screen .step-menu-item:hover, .step-menu-item:focus-visible, .track-stage-bar .step-menu-item:hover { border-color: var(--step-accent, var(--text)); }
        .step-menu-line { display: flex; flex-wrap: wrap; align-items: center; gap: 0 6px; min-width: 0; }
        .step-menu-name { max-width: calc(100% - 14px); overflow-wrap: anywhere; }
        .step-menu-line .step-menu-tag { margin-left: auto; white-space: nowrap; }
        .step-menu-hint { color: var(--muted); font-size: 12px; }
        /* Rows of an earlier chain: greyed, their outlier marks too, until scanned again. */
        .entry-row.is-stale td { color: var(--dim); }
        .entry-filter.is-stale [data-entry-count] { color: var(--dim); }
`;
}
