/** Trend. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function trendStyles(): string {
    return `
        /* The trend view takes the table's place while it is open (its chip pressed). */
        .entry-screen.is-trend .entry-body { display: none; }
        .entry-trend { flex: 1; display: flex; flex-direction: column; min-height: 0; padding: 4px 10px 8px; gap: 6px; overflow: auto; }
        .entry-trend[hidden], .entry-trend [hidden] { display: none; }
        .entry-trend-bar { gap: 8px; }
        /* In a narrow window the state's words give way, so its button is never under the row's end. */
        .entry-cond-items > .entry-trend-bar { flex: 0 1 auto; min-width: 0; }
        .entry-trend-state { white-space: nowrap; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        .entry-trend-bar > button { flex: none; }
        .entry-trend-notes { color: var(--muted); font-size: 12px; white-space: pre-line; }
        .entry-trend-notes:empty { display: none; }
        .entry-trend-failures { color: var(--muted); font-size: 12px; } .entry-trend-failures summary { cursor: pointer; width: fit-content; }
        .entry-trend-failures ul { margin: 2px 0; padding-left: 20px; max-height: 96px; overflow-y: auto; }
        .entry-trend-empty { color: var(--muted); padding: 24px 0; text-align: center; }
        .entry-trend-figure { position: relative; }
        .entry-trend-readout { min-height: 16px; font-size: 12px; color: var(--muted); display: flex; flex-wrap: wrap; gap: 4px 12px; }
        .entry-trend-legend { display: inline-flex; flex-wrap: wrap; gap: 4px 10px; }
        /* Many channels in a narrow pane go to a second line; a mark is never parted from its name. */
        .entry-trend-legend-item { white-space: nowrap; }
        .entry-trend-legend:empty { display: none; }
        .entry-trend-legend-mark { display: inline-block; width: 18px; margin-right: 4px; vertical-align: middle; border-top: 2px solid currentColor; }
        .entry-trend-bands { gap: 6px; }
        /* What "usual" is and its colours: over the plots it is about, not in the row, where its length would push the switch into the "…" menu. */
        .entry-trend-usual { color: var(--muted); font-size: 12px; }
        .entry-trend-far { font-size: 12px; }
        .entry-trend-far h4 { margin: 6px 0 2px; font-size: 12px; font-weight: 600; }
        .entry-trend-far h4 small { margin-left: 8px; font-weight: normal; color: var(--muted); }
        .entry-trend-far table { border-collapse: collapse; }
        .entry-trend-far th, .entry-trend-far td { padding: 1px 10px 1px 0; text-align: left; white-space: nowrap; }
        .entry-trend-far th { color: var(--muted); font-weight: normal; }
        .entry-trend-far td.num { text-align: right; font-variant-numeric: tabular-nums; }
        /* A row is pressed to mark its recording and draw its difference band by band (#954); the one picked stays lit. */
        .entry-trend-far tr[data-trend-far-row] { cursor: pointer; }
        .entry-trend-far tr[data-trend-far-row]:hover, .entry-trend-far tr.is-picked { background: var(--rest); }
        .entry-trend-far tr.is-picked { font-weight: 600; }
        .entry-screen .entry-trend-far td button, .entry-screen .entry-trend-far td button:hover:not(:disabled):not([aria-pressed="true"]) { min-height: 0; padding: 0; border: 0; font: inherit; background: transparent; }
        .entry-trend-far p { margin: 0 0 2px; color: var(--muted); }
        .entry-trend-diff-title { margin: 4px 0 0; font-size: 12px; }
`;
}
