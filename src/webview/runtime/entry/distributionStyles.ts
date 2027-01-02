/** The distribution: on its own, beside the table and folded to a strip. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function distributionStyles(): string {
    return `
        /* In a narrow window the distribution goes below the table, so the table keeps its value column in sight. */
        @media (max-width: 960px) {
            .entry-screen.is-max .entry-body { flex-direction: column; }
            .entry-screen.is-max .entry-main { flex: 1 1 0; min-height: 120px; }
            .entry-screen.is-max .entry-side { width: auto; height: clamp(180px, 40vh, 300px); border-left: 0; border-top: 1px solid var(--line); flex-direction: row; }
            .entry-screen.is-max .entry-side > * { flex: 1 1 0; min-width: 0; }
        }
        /* The recordings come first: the distribution stands with them where there is room for both or it is asked for (it has an arrangement of its own). */
        .entry-screen:not(.is-dist-beside) .entry-side, .entry-screen.is-dist-strip:not(.is-dist-beside) .entry-dist { display: none; }
        /* The distribution on its own: the table is out of the way and the distribution takes the window (wide or narrow). */
        .entry-screen.is-max.is-dist-only .entry-main { display: none; }
        .entry-screen.is-max.is-dist-only .entry-side { flex: 1 1 auto; width: auto; height: auto; min-width: 0; border-left: 0; border-top: 0; }
        .entry-side { width: 420px; flex-shrink: 0; display: flex; flex-direction: column; gap: 6px; padding: 8px; border-left: 1px solid var(--line); background: var(--panel); }
        /* The distribution: neutral bars (lighter where a picked range takes them), the slots as ticks in their role colours. */
        .entry-dist-area { position: relative; flex: 1; display: flex; flex-direction: column; min-height: 160px; }
        .entry-dist { display: flex; flex-direction: column; min-height: 0; flex: 1; --dist-bar: #5b6470; --dist-bar-in: #aab3be; }
        .entry-dist-head { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; min-height: 28px; color: var(--muted); font-size: 12px; }
        .entry-dist-n { font-variant-numeric: tabular-nums; }
        .entry-dist-legend { display: inline-flex; flex-wrap: wrap; gap: 10px; color: var(--text); }
        .entry-dist-key { display: inline-flex; align-items: center; gap: 4px; }
        .entry-dist-swatch { display: inline-block; width: 0; height: 12px; border-left: 2px solid var(--entry-compare); }
        .entry-dist-swatch.slot-0 { border-left-color: var(--entry-base); }
        .entry-dist-swatch.slot-2 { border-left-color: var(--entry-slot-2); }
        .entry-dist-swatch.slot-3 { border-left-color: var(--entry-slot-3); }
        .entry-dist-note { display: flex; gap: 8px; align-items: center; min-height: 16px; color: var(--muted); font-size: 12px; }
        /* What a drag does, on one line: it gives way to the readout while a point is read, so the plots never move. */
        .entry-dist-note > [data-entry-dist-note] { flex: 0 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        /* (Over the line's own height, so that it moves nothing as it comes.) */
        .entry-dist-note > button { flex: none; height: 24px; margin: -4px 0; padding: 0 8px; }
        .entry-dist-note > button[hidden] { display: none; }
        .entry-dist-note > .plot-readout { justify-content: flex-end; }
        .entry-dist-note > .plot-readout[hidden] { flex: 0 0 0; min-width: 0; }
        .entry-dist-figure { position: relative; margin-top: 4px; overflow-y: auto; overflow-x: hidden; scrollbar-gutter: stable; flex: 0 1 auto; }
        .entry-dist-figure[hidden] { display: none; }
        /* The distribution alone: each recording's small picture at its value, over the plot; the plot's gestures go on through them. */
        .entry-dist-pictures { position: absolute; left: 0; top: 0; pointer-events: none; }
        .entry-dist-picture { position: absolute; box-sizing: border-box; background: var(--panel); box-shadow: 0 0 0 1px var(--line); }
        .entry-dist-picture.has-role { box-shadow: 0 0 0 2px var(--role); }
        .entry-dist-picture.is-chosen { box-shadow: 0 0 0 2px var(--text); }
        .entry-dist-picture.is-chosen.has-role { box-shadow: 0 0 0 2px var(--text), 0 0 0 4px var(--role); }
        .entry-dist-picture.is-read { outline: 2px solid var(--accent); outline-offset: 2px; }
        .entry-dist-picture.is-out { opacity: 0.3; }
        .entry-dist-picture:not(.is-drawn) canvas { visibility: hidden; }
        /* The recordings leafed through under the distribution (distributionRow.ts): each picture is as large as the middle one, the others scaled. */
        .entry-leaf-row { position: relative; flex: none; overflow: hidden; }
        .entry-leaf-row[hidden] { display: none; }
        .entry-leaf-link { display: block; width: 100%; height: 20px; overflow: hidden; }
        .entry-leaf-link path { stroke: var(--text); stroke-width: 2; }
        .entry-leaf-link path[hidden] { display: none; }
        .entry-leaf-tray { position: relative; overflow: hidden; touch-action: pan-y; cursor: grab; user-select: none; }
        .entry-leaf { position: absolute; left: 50%; top: 8px; box-sizing: border-box; background: var(--surface); box-shadow: 0 0 0 1px var(--line); }
        .entry-leaf.has-role { box-shadow: 0 0 0 2px var(--role); }
        .entry-leaf.is-chosen { box-shadow: 0 0 0 2px var(--text); cursor: pointer; }
        .entry-leaf.is-chosen.has-role { box-shadow: 0 0 0 2px var(--text), 0 0 0 5px var(--role); }
        .entry-leaf-picture { position: absolute; inset: 0; pointer-events: none; }
        /* Until its picture is there (a recording too long to be read unasked has none), its name stands in its place. */
        .entry-leaf:not(:has(.is-drawn))::after { content: attr(data-name); position: absolute; inset: 0; display: grid; place-items: center; padding: 8px; color: var(--muted); text-align: center; overflow-wrap: anywhere; overflow: hidden; }
        .entry-leaf-picture:not(.is-drawn) canvas { visibility: hidden; }
        .entry-leaf > i { position: absolute; top: 0; bottom: 0; width: 2px; margin-left: -1px; background: #fff; box-shadow: 0 0 2px #000; pointer-events: none; }
        .entry-leaf > i[hidden] { display: none; }
        .entry-leaf-row .entry-leaf-end { position: absolute; top: 28px; bottom: 52px; width: 44px; padding: 0; border: 2px solid transparent; border-radius: 6px; background: rgba(16, 20, 26, 0.72); color: #fff; font-size: 32px; line-height: 1; }
        .entry-leaf-row .entry-leaf-end[hidden] { display: none; }
        .entry-leaf-end.is-back { left: 0; }
        .entry-leaf-end.is-on { right: 0; }
        .entry-leaf-row .entry-leaf-end:hover:not(:disabled):not([aria-pressed]), .entry-leaf-row .entry-leaf-end:focus-visible { border-color: #fff; background: rgba(16, 20, 26, 0.72); }
        .entry-leaf-name, .entry-leaf-words { padding: 0 8px; text-align: center; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .entry-leaf-name { height: 22px; font-weight: 600; line-height: 22px; }
        .entry-leaf-words { height: 20px; color: var(--muted); font-size: 12px; line-height: 20px; font-variant-numeric: tabular-nums; }
        .entry-leaf-marks { position: absolute; left: 0; top: 0; pointer-events: none; }
        .entry-leaf-marks i { position: absolute; width: 1px; background: var(--muted); }
        .entry-leaf-marks i.is-chosen { width: 2px; margin-left: -1px; background: var(--text); }
        .entry-leaf-marks i[hidden] { display: none; }
        .entry-dist-empty { display: grid; place-items: center; min-height: 120px; color: var(--muted); text-align: center; padding: 8px; }
        .entry-dist-empty[hidden] { display: none; }
        /* While a comparison is open the distribution folds into a low strip above the table, with a way back. */
        .entry-screen.is-dist-strip .entry-dist { flex: none; padding: 4px 10px 2px; border-bottom: 1px solid var(--line); background: var(--panel); }
        .entry-screen.is-dist-strip .entry-dist-empty { min-height: 0; padding: 2px; }
        /* Above the table its head is one line of one height, so the table under it does not move as values arrive (#781). */
        .entry-screen.is-dist-strip .entry-dist-head { flex-wrap: nowrap; height: 24px; min-height: 0; overflow: hidden; }
        .entry-screen.is-dist-strip .entry-dist-n { flex: 0 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .entry-screen.is-dist-strip .entry-dist-legend { flex: none; flex-wrap: nowrap; white-space: nowrap; }
`;
}
