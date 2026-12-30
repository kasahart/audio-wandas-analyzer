import { LINE_GAP_PX, LINE_PX } from './entryConditions';

/** The folder's screen: its place beside the tracks or over the window, and its row of conditions. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function entryScreenStyles(): string {
    return `
        .entry-screen {
            position: relative; flex: 1 1 auto; min-height: 0; min-width: 0; display: flex; flex-direction: column; background: var(--surface);
            color: var(--text); font-family: var(--font-ui); font-size: 13px; }
        /* Maximized, the same table covers the window; in the side panel it fills the panel. */
        .entry-screen.is-max { position: fixed; inset: calc(var(--recording-bar-height) + var(--top-row-height)) 0 calc(var(--foot-height) + var(--bottom-controls-height)) 0; z-index: 50; }
        .entry-screen[hidden] { display: none; }
        #entry-dock { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
        /* The side plots need the whole window; in the side panel the table is the name, channel, group and value. */
        .entry-screen:not([data-cols="6"]) .entry-side { display: none; }
        .entry-screen:is([data-cols="1"], [data-cols="2"]) .entry-col-group, .entry-screen:is([data-cols="1"], [data-cols="2"]) col.entry-col-group-w { display: none; }
        /* In the side panel the bar keeps the filter and the progress; the chain is one chip that widens the table. */
        /* Beside the tracks the slotted rows already are tracks: the table's Enter needs no button there. */
        .entry-screen:not(.is-max) [data-action="entry-open"] { display: none; }
        .entry-screen:not(.is-max) [data-step-bar] { display: none; }
        /* The table's own 書き出し while it covers the window; beside the tracks the toolbar's menu has the same. */
        /* The "…" menu at the row's end: the conditions that have no room in the row, then the older switches, the CSV and the exports. */
        .entry-more { position: relative; flex: none; }
        .entry-more > summary { list-style: none; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; min-width: 28px; height: ${LINE_PX}px; border: 1px solid var(--ctl-line); border-radius: 6px; padding: 0 6px; font-weight: 700; letter-spacing: 1px; }
        .entry-more > summary::-webkit-details-marker { display: none; }
        .entry-more > summary:hover, .entry-more[open] > summary { background: var(--rest); }
        /* It holds conditions of this arrangement that the row had no room for. */
        .entry-more:not([open]) > summary.is-holding:not(:hover) { background: var(--ctl); }
        .entry-more-pop { position: absolute; right: 0; top: calc(100% + 2px); z-index: 29; display: flex; flex-direction: column; gap: 8px; padding: 8px; min-width: 220px; max-width: min(360px, calc(100vw - 16px)); max-height: calc(100vh - 140px); overflow-y: auto; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.35); }
        /* Beside the tracks it is no wider than the narrowest panel, so it stays in the window. */
        .entry-screen:not(.is-max) .entry-more-pop { max-width: 224px; }
        .entry-more-over { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
        .entry-more-over:not(:has(> .entry-cond)) { display: none; }
        .entry-more-over > .entry-chips { display: flex; flex-wrap: wrap; gap: 4px 6px; }
        .entry-more-group { display: flex; flex-direction: column; align-items: stretch; gap: 3px; }
        .entry-more-head { color: var(--muted); font-size: 12px; }
        .entry-screen .entry-more-group button { display: inline-flex; align-items: center; text-align: left; white-space: nowrap; }
        #add-menu [data-entry-source] { overflow-wrap: anywhere; white-space: normal; }
        /* In the side panel the bar leaves the panel's own collapse button its corner. */
        .entry-screen:not(.is-max) .entry-bar { padding-right: 40px; }
        /* A recording compared: × in the first column and a bold name, the one compared now marked by its role's badge; a row and its lane light up together under the mouse. */
        .entry-row.is-shown .entry-name { font-weight: 600; }
        .entry-row.is-compared .entry-badge, .entry-tile .is-compared .entry-badge { outline: 2px solid var(--text); outline-offset: 1px; }
        .entry-table col.entry-col-mark-w { width: 28px; }
        .entry-table td.entry-mark, .entry-table th.entry-mark { padding: 0; text-align: center; color: var(--muted); cursor: pointer; }
        .entry-row.is-shown td.entry-mark, .entry-table td.entry-mark:hover { color: var(--text); }
        .entry-row.is-linked td, .track-row.is-linked { background: color-mix(in srgb, var(--text) 8%, transparent); }
        /* The name gives way (ellipsis) so the numbers and the row's buttons always fit the panel. */
        .entry-table td.entry-name { overflow: hidden; text-overflow: ellipsis; }
        /* The base stands over the list, whatever arrangement it is in (the trend compares nothing). */
        .entry-base-row { display: flex; align-items: center; gap: 8px; min-height: ${LINE_PX}px; padding: 4px 10px; border-bottom: 1px solid var(--line); border-left: 3px solid var(--entry-base); background: var(--panel); }
        .entry-base-row > .entry-badge { flex: none; padding: 0 6px; }
        .entry-base-row > select { flex: 0 1 28em; min-width: 0; color: var(--text); }
        .entry-screen.is-trend .entry-base-row { display: none; }
        /* The conditions of the arrangement on screen, one row: short labelled choices, each line LINE_PX tall (entryConditions.ts). */
        .entry-bar { display: flex; align-items: flex-start; gap: 8px; padding: 6px 10px; border-bottom: 1px solid var(--line); background: var(--panel); }
        .entry-cond-items { flex: 1 1 auto; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: ${LINE_GAP_PX}px 12px; min-height: ${LINE_PX}px; }
        .entry-cond-items > .entry-cond, .entry-cond-items > .entry-chips > * { box-sizing: border-box; height: ${LINE_PX}px; }
        .entry-cond { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; flex: none; font-size: 12px; }
        .entry-cond[hidden], .entry-screen .entry-bar [hidden] { display: none; }
        /* Beside the tracks the choices are short, so two stand on a line of the narrow panel. */
        .entry-screen:not(.is-max) .entry-cond-items .entry-cond select { max-width: 8.5em; }
        .entry-screen:not(.is-max) .entry-cond-items { column-gap: 8px; }
        /* At the panel's narrowest a choice's name gives way, then the choice, before either runs under the "…". */
        .entry-screen:not(.is-max) .entry-cond-items > .entry-cond { max-width: 100%; }
        .entry-screen:not(.is-max) .entry-cond-items > .entry-cond > .entry-cond-name { flex: 0 1000 auto; min-width: 0; overflow: hidden; }
        .entry-screen:not(.is-max) .entry-cond-items > .entry-cond > select { min-width: 0; flex: 0 1 auto; }
        .entry-cond-name { color: var(--muted); font-size: 12px; }
        .entry-cond-count { color: var(--muted); font-variant-numeric: tabular-nums; }
        .entry-cond-count:empty { display: none; }
        .entry-screen .entry-filters-brief { background: var(--ctl); border-radius: 12px; font-family: var(--font-mono); }
        ${(['trend', 'distribution', 'table', 'tiles'] as const).map(stop => `.entry-screen[data-row="${stop}"] .entry-cond[data-for]:not([data-for~="${stop}"])`).join(', ')} { display: none; }
        .entry-bar > .entry-primary { flex: none; height: ${LINE_PX}px; white-space: nowrap; }
        @media (max-width: 520px) { .entry-bar > .entry-primary > kbd { display: none; } }
        .entry-confirm:empty { display: none; }
        .entry-confirm { padding: 4px 10px; background: var(--panel); border-bottom: 1px solid var(--line); }
        .entry-spacer { flex: 1; }
        .entry-screen button, .entry-screen select, .track-stage-bar button { box-sizing: border-box; min-height: 28px; min-width: 28px; font: inherit; color: inherit; background: transparent; border: 1px solid var(--edge); border-radius: 4px; padding: 2px 8px; cursor: pointer; }
        .entry-screen kbd { font-family: var(--font-mono); font-size: 12px; opacity: 0.8; }
        .entry-filter[aria-pressed="true"] { border-color: var(--entry-flag); }
        .entry-body { flex: 1; display: flex; min-height: 0; position: relative; }
`;
}
