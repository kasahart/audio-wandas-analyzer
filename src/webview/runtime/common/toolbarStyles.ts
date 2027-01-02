/** The row of conditions of Tracks and Compare, its buttons and menus, and the plots' readout. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function toolbarStyles(line: { height: number; gap: number }): string {
    return `
        /* ── Toolbar ── */
        /* The Tracks' and Compare's row of conditions (toolbarHtml.ts, conditionRow.ts): its conditions and readouts, each line ${line.height} px, and the "…" menu at its end. */
        #toolbar {
            display: flex; align-items: flex-start; gap: 8px; padding: 6px var(--page-side);
            background: var(--panel); border-bottom: 1px solid var(--line);
            flex-shrink: 0; overflow: visible; position: relative; z-index: 25;
        }
        .tb-conds { flex: 1 1 auto; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: ${line.gap}px 12px; min-height: ${line.height}px; }
        .tb-cond { flex: none; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
        .tb-conds > .tb-cond:not(.plot-readout) { height: ${line.height}px; }
        #toolbar .tb-btn, .track-stage-controls > .tb-btn, .stage-conclusion-acts > .tb-btn, .stage-view .tb-btn, .track-stage-gate > .tb-btn { box-sizing: border-box; height: ${line.height}px; padding: 0 10px; border-radius: 6px; font-size: 12px; }
        #toolbar .tb-cond > .tb-btn { padding: 0 8px; }
        /* Only what applies to the arrangement on screen. */
        #toolbar[data-stop="tracks"] [data-cond][data-for]:not([data-for~="tracks"]), #toolbar[data-stop="compare"] [data-cond][data-for]:not([data-for~="compare"]) { display: none; }
        #toolbar .tb-more { flex: none; }
        #toolbar .tb-more > summary { display: inline-flex; align-items: center; justify-content: center; min-width: 28px; padding: 0 6px; font-weight: 700; letter-spacing: 1px; cursor: pointer; }
        /* It holds conditions of this arrangement that the row had no room for. */
        #toolbar .tb-more:where(:not([open])) > summary.is-holding:where(:not(:hover)) { background: var(--ctl); }
        .tb-menu-over { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
        .tb-menu-over:not(:has(> [data-cond])) { display: none; }
        .tb-menu-popover .tb-menu-over .tb-btn { width: auto; }
        .tb-menu-group { display: flex; flex-direction: column; align-items: stretch; gap: 3px; }
        .tb-menu-head { color: var(--muted); font-size: 12px; }
        /* In Compare the row lies in the comparison's own line of controls: one line for both. */
        .track-stage-controls > #toolbar, .track-stage-controls > #toolbar > .tb-conds { display: contents; }
        .tb-label { font-size: 12px; color: var(--muted); white-space: nowrap; }
        /* A condition in the menu that is not as the page starts with it (box zoom on, linked axes off) stays in sight once the menu closes. */
        #tb-more-menu:has([data-cond-over] :is([aria-pressed="true"], .is-active):not([data-action="link-scales"])) > summary,
        #tb-more-menu:has([data-cond-over] [data-action="link-scales"][aria-pressed="false"]) > summary { background: var(--ctl-hover); box-shadow: var(--on-line); }
        summary.tb-btn, summary.track-btn { display: inline-flex; align-items: center; }
        .tb-btn {
            box-sizing: border-box; min-height: 28px; min-width: 28px; font-size: 12px; padding: 2px 8px; border-radius: 3px;
            border: 1px solid var(--ctl-line); background: var(--ctl);
            color: var(--text); cursor: pointer; white-space: nowrap;
        }
        .tb-btn.is-warning {
            background: var(--vscode-statusBarItem-warningBackground, #b89500);
            color: var(--vscode-statusBarItem-warningForeground, #111111);
            border-color: transparent;
        }
        .tb-btn:hover:not(:disabled, .is-warning, .is-recording) { background: var(--ctl-hover); }
        /* In a bar, whose own ground holds them together, buttons have none. */
        #selection-toolbar .tb-btn:not(:hover, .is-warning, .is-recording, :where(.tb-menu[open] > summary)), #toolbar:not([data-stop="compare"]) .tb-btn:not(:hover, .is-active, .is-holding, [aria-pressed="true"], :where(.tb-menu[open] > summary)) { background: transparent; }
        .tb-btn.is-active, .tb-btn[aria-pressed="true"] { background: var(--ctl-hover); color: var(--text); box-shadow: var(--on-line); }
        /* ● Record while a take is open: pressed, in the recording colour, so it does not look ready to start another. */
        .tb-btn.is-recording { background: var(--recording); color: var(--recording-ink); border-color: transparent; }
        .tb-btn:disabled { opacity: 0.4; cursor: not-allowed; }
        .tb-menu { position: relative; display: inline-flex; }
        .tb-menu > summary { list-style: none; }
        .tb-menu > summary::-webkit-details-marker { display: none; }
        .tb-menu[open] > summary { background: var(--ctl-hover); }
        .tb-menu-popover {
            position: absolute; top: calc(100% + 4px); left: 0; z-index: 30;
            min-width: 190px; max-width: min(320px, 90vw); max-height: calc(100vh - 160px); overflow-y: auto; padding: 8px;
            display: flex; flex-direction: column; gap: 8px;
            background: var(--panel); border: 1px solid var(--line); border-radius: 4px;
            box-shadow: 0 6px 16px rgba(0, 0, 0, 0.24);
        }
        .tb-menu-popover .tb-btn { width: 100%; text-align: left; }
        .tb-menu[hidden] { display: none; }
        /* The comparisons kept under a name: each its name over what it is of, with its two buttons beside it. */
        #kept-menu > .tb-menu-popover { width: min(420px, 90vw); max-width: none; box-sizing: border-box; }
        .kept-row { display: flex; align-items: center; gap: 4px; }
        .tb-menu-popover .kept-row > .tb-btn:not(.kept-go) { width: auto; flex: none; text-align: center; }
        .tb-menu-popover .kept-go { flex: 1; width: auto; min-width: 0; display: flex; flex-direction: column; align-items: stretch; }
        .kept-title, .kept-what { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .kept-title { font-weight: 600; }
        .kept-what { color: var(--muted); }
        .kept-what.is-missing { color: var(--text); white-space: normal; overflow-wrap: anywhere; }
        .kept-go[aria-disabled="true"] > .kept-title { opacity: 0.6; }
        .kept-name { flex: 1; min-width: 0; box-sizing: border-box; height: 28px; padding: 0 8px; border: 1px solid var(--ctl-line); border-radius: 3px; background: var(--surface); color: var(--text); font: 12px var(--font-ui); }
        .kept-new { padding-top: 8px; border-top: 1px solid var(--line); }
        #cursor-display { font-size: 12px; font-family: var(--font-mono); color: var(--muted); min-width: 80px; }
        /* The plots' readout (R7) keeps its room in the toolbar whether shown or not (hidden only from sight), so a hover
           never wraps the toolbar and moves the plots under the pointer: the toolbar wraps by its basis, never by its
           text, so a long name does not either. Short of room, the name is cut, never the values: its least room holds the
           longest values, a spectrogram cell's ' / 12.345 s / 12.3 kHz / −123.4 dBFS', so they never run past the window. */
        .plot-readout { display: flex; flex: 1 1 36ch; min-width: 36ch; max-width: 100%; height: 16px; line-height: 16px; font-size: 12px; font-family: var(--font-mono); white-space: nowrap; pointer-events: none; }
        .plot-readout[hidden] { visibility: hidden; }
        .plot-readout-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        .plot-readout-values { flex-shrink: 0; white-space: pre; }
        /* What the press's sound lacks (playback/bandMissed.ts): in the readout's own room, which it keeps while nothing is read; what was read gives way first, as the words name the frequency. */
        .plot-readout:has(> .band-missed) > .plot-readout-values { flex-shrink: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        .band-missed { height: 16px; display: inline-flex; flex: 0 0.01 auto; align-items: center; gap: 6px; min-width: 0; margin-left: 10px; color: var(--text); font-family: var(--font-ui); visibility: visible; pointer-events: auto; }
        .band-missed-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        /* (Of the buttons' own height, taller than the row of words, which it does not stretch.) */
        .band-missed > .tb-btn { flex: none; margin: -6px 0; }
        #playback-display { display: none; }

        #app { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
`;
}
