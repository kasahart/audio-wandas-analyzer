/** The controls of the folder's screen and of Compare: buttons, settings pop-ups, tags and step chips. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function controlStyles(): string {
    return `
        /* ── Controls of the entry table and the comparison (the approved chip design) ──
           Anything one can press is 28 px high with 12 px text; information that cannot be pressed is a
           20 px tag without a border. Colour keeps to roles; focus is a white ring. Greys derive from the
           theme's text and surface, so the light and high-contrast themes follow. */
        .entry-screen, .track-stage-bar, .spec-pop {
            --chip-bg: var(--ctl);
            --chip-line: var(--ctl-line);
            --chip-hover-bg: var(--ctl-hover);
            --chip-hover-line: var(--ctl-line);
            --dim: color-mix(in srgb, var(--text) 32%, var(--surface));
            --dim-line: var(--ctl-line);
            --ring: 0 0 0 2px var(--surface), 0 0 0 4px var(--focus);
        }
        /* The spectrogram / spectrum ⚙: the same chips, 12 px text, a row per setting (label left, control right). */
        .spec-pop { position: absolute; z-index: 63; width: 280px; display: grid; gap: 8px; padding: 10px; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 4px 16px rgba(0,0,0,0.35); color: var(--text); font: 12px var(--font-ui); }
        .spec-pop[hidden] { display: none; }
        .spec-pop-check { display: flex; align-items: center; gap: 6px; cursor: pointer; }
        .spec-pop-check input { accent-color: var(--text); margin: 0; }
        .spec-pop-group { border: 0; border-top: 1px solid var(--line); padding: 6px 0 0; display: grid; gap: 6px; min-width: 0; }
        .spec-pop-group:disabled .spec-pop-row { color: var(--dim); }
        .spec-pop-group legend { padding: 0 6px 0 0; color: var(--muted); font-size: 12px; }
        .spec-pop-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
        .spec-pop-pair { display: inline-flex; align-items: center; gap: 4px; color: var(--muted); }
        .spec-pop-pair .spec-pop-field { width: 64px; }
        .spec-pop-field { min-height: 28px; width: 120px; box-sizing: border-box; padding: 0 8px; border: 1px solid var(--edge); border-radius: 6px; background: var(--chip-bg); color: var(--text); font: 12px var(--font-mono); }
        .spec-pop-field:hover:not(:disabled) { border-color: var(--text); }
        .spec-pop-field:focus-visible { outline: none; box-shadow: var(--ring); }
        .spec-pop-field:disabled { color: var(--dim); border-color: var(--line); cursor: not-allowed; }
        .spec-pop-field::placeholder { color: var(--dim); }
        .spec-pop-note { color: var(--muted); font-size: 12px; }
        .spec-pop-bar { display: flex; gap: 6px; justify-content: flex-end; }
        .spec-pop-bar .tb-btn { min-height: 28px; padding: 0 10px; border-radius: 6px; font-size: 12px; }
        .spec-pop-bar .spec-pop-apply { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); font-weight: 600; }
        .entry-screen button, .entry-screen select, .track-stage-bar button {
            min-height: 28px; box-sizing: border-box; font-size: 12px; border-color: var(--chip-line); border-radius: 6px; padding: 0 10px;
        }
        /* A choice says what it is by its value and ▾, on a quiet ground. */
        .entry-screen select, .tb-menu-row select { background: var(--ctl); }
        .entry-screen select option { background: var(--panel); color: var(--text); }
        /* A pressed toggle keeps its pressed look under the pointer: greyed on hover it read as off. */
        .entry-screen button:hover:not(:disabled):not([aria-pressed="true"]), .track-stage-bar button:hover:not(:disabled):not([aria-pressed="true"]) { background: var(--chip-hover-bg); border-color: var(--chip-hover-line); }
        .entry-screen button:focus-visible, .entry-screen select:focus-visible, .track-stage-bar button:focus-visible, .track-stage-bar input:focus-visible { outline: 2px solid var(--focus); outline-offset: 1px; }
        .entry-screen button:disabled, .track-stage-bar button:disabled { color: var(--dim); border-color: var(--dim-line); cursor: not-allowed; }
        /* The next step of a screen is on the accent, not blue: blue is the base's colour (docs/design-spec.md, D06). */
        .entry-screen .entry-primary { background: var(--accent); border-color: var(--accent); color: var(--accent-ink); font-weight: 600; }
        .entry-screen .entry-primary:hover:not(:disabled):not([aria-disabled="true"]) { background: var(--accent); filter: brightness(0.9); }
        .entry-screen .entry-primary[aria-disabled="true"] { background: var(--chip-hover-bg); border-color: transparent; color: var(--dim); cursor: not-allowed; }
        .entry-screen .entry-primary:disabled { background: var(--chip-hover-bg); border-color: transparent; color: var(--dim); opacity: 1; }
        /* The key in a frame of its own, so "Open Compare Enter" reads as a button and its key (as the notes' keys and the menus').
           In the button's own ink: VS Code gives every kbd of a webview its keybinding colours, meant for the page's ground, not a filled button's. */
        .entry-screen .entry-primary kbd { opacity: 1; margin-left: 4px; padding: 0 4px; color: inherit; background: transparent; box-shadow: none; border: 1px solid currentColor; border-radius: 3px; line-height: 14px; }
        /* The filters are one segmented control; on is the white inverse. */
        .entry-screen button.entry-filter[aria-pressed="true"] { background: var(--text); color: var(--surface); border-color: var(--chip-line); }
        /* Information one cannot press. */
        .awa-tag { display: inline-flex; align-items: center; min-height: 20px; padding: 0 6px; border-radius: 3px; background: var(--chip-bg); color: var(--muted); font-size: 12px; white-space: nowrap; }
        /* Step bar = the wandas Recipe (the early plan's form): square chips joined by ">", folded to the stage
           the screen answers with (white frame). A chip's body is held to see its step's effect; ⚙ is a
           button of its own; a step that offers nothing to press is a tag. */
        .step-bar { display: block; padding: 6px var(--page-side); }
        .step-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
        .step-chip { display: inline-flex; align-items: stretch; min-height: 28px; box-sizing: border-box; border: 1px solid var(--chip-line); border-radius: 6px; background: var(--chip-bg); color: var(--text); font-size: 12px; white-space: nowrap; overflow: hidden; }
        .entry-screen .step-chip > button, .track-stage-bar .step-chip > button { min-height: 26px; border: 0; border-radius: 0; background: transparent; color: inherit; padding: 0 10px; }
        /* A chip that is one button (update the summary, make the rest of the tiles): its words stand in its middle. */
        button.step-chip { align-items: center; }
        .step-chip > .step-body { display: inline-flex; align-items: center; min-width: 28px; padding: 0 10px; }
        .entry-screen .step-chip > button.step-body:hover, .track-stage-bar .step-chip > button.step-body:hover { background: var(--chip-hover-bg); }
        .step-chip.is-held > .step-body { background: color-mix(in srgb, var(--entry-delta) 18%, transparent) !important; }
        .entry-screen .step-chip > .step-gear, .entry-screen .step-chip > .step-reset, .track-stage-bar .step-chip > .step-gear, .track-stage-bar .step-chip > .step-reset { padding: 0 8px; border-left: 1px solid var(--chip-line); display: inline-flex; align-items: center; }
        .entry-screen .step-chip > .step-gear:hover, .track-stage-bar .step-chip > .step-gear:hover { background: var(--chip-hover-bg); }
        .step-icon { width: 12px; height: 12px; stroke: var(--muted); fill: none; stroke-width: 1.6; flex: none; }
        .step-chip.is-open { border-color: var(--text); }
        .step-chip.is-open .step-icon { stroke: var(--text); }
        .step-chip.is-invalid { border-color: var(--entry-flag); color: var(--entry-flag); }
        .step-chip.is-invalid .step-icon { stroke: var(--entry-flag); }
        .step-chip.is-differs { border-style: dashed; border-color: var(--text); }
        .step-reset { color: var(--muted) !important; }
        .entry-screen .step-add, .track-stage-bar .step-add { min-height: 28px; padding: 0 10px; color: var(--muted); }
        .step-menu { position: absolute; top: 100%; left: 10px; z-index: 4; width: 300px; max-height: 360px; display: flex; flex-direction: column; gap: 6px; padding: 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 4px 16px rgba(0,0,0,0.35); }
        .step-menu-title { font-size: 12px; color: var(--muted); }
        .step-menu input { font: inherit; color: inherit; background: var(--surface); border: 1px solid var(--edge); border-radius: 3px; padding: 2px 6px; }
        .step-menu-list { overflow: auto; display: flex; flex-direction: column; }
        .entry-screen .step-menu-item, .track-stage-bar .step-menu-item { display: flex; align-items: baseline; gap: 8px; min-height: 28px; padding: 0 5px; border: 1px solid var(--ctl-line); border-radius: 4px; background: transparent; color: var(--text); text-align: left; }
        .entry-screen .step-menu-item:hover, .step-menu-item:focus-visible, .track-stage-bar .step-menu-item:hover { background: var(--chip-hover-bg); }
        .step-menu-item.is-off { color: var(--dim); cursor: not-allowed; }
        .step-preset { display: inline-flex; align-items: center; gap: 4px; margin-right: 6px; padding: 1px 6px 1px 8px; border: 1px solid var(--chip-line); border-radius: 4px; background: transparent; color: var(--text); font: inherit; font-size: 12px; font-weight: 600; white-space: nowrap; cursor: pointer; }
        .step-preset:hover, .step-preset[aria-expanded="true"] { background: var(--chip-hover-bg); }
        .step-preset-menu { width: 280px; max-height: none; gap: 2px; }
        .step-preset-menu .step-menu-sep { height: 1px; margin: 4px 2px; background: var(--line); }
        .track-stage-bar .step-preset-item { flex-direction: row; justify-content: space-between; align-items: baseline; gap: 12px; padding: 3px 7px; border: 1px solid var(--ctl-line); background: transparent; }
        .track-stage-bar .step-preset-item[aria-checked="true"] .step-preset-name::after { content: " ✓"; }
        .step-preset-graph { font-size: 12px; color: var(--muted); white-space: nowrap; }
        .step-menu-id { font: 12px var(--font-mono); color: var(--muted); }
        .step-menu-tag { margin-left: auto; font-size: 12px; color: var(--muted); border: 1px solid var(--chip-line); border-radius: 4px; padding: 0 4px; }
        .step-form-title { font: 12px var(--font-mono); color: var(--muted); }
        .step-form-why { max-width: 280px; color: var(--entry-flag); }
        .step-form-note { max-width: 260px; color: var(--muted); }
        .step-form-bar { display: flex; gap: 6px; justify-content: flex-end; }
        /* What takes the step away stands apart from what sets it (docs/design-spec.md D11). */
        .step-form-bar > .step-form-remove { margin-right: auto; }
`;
}
