/** Compare: its conclusion, its line of controls and its figures. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function compareStyles(narrow: number): string {
    return `
        /* The headline over the panes: both levels where they differ most among what is loud enough to hear. */
        .compare-legend { flex-wrap: wrap; row-gap: 2px; }
        .compare-legend-item { display: inline-flex; align-items: center; gap: 4px; color: var(--muted); }
        .compare-legend-item.is-active { color: var(--text); }
        .compare-legend-item.is-held { outline: 1px solid var(--entry-compare); border-radius: 3px; padding: 0 4px; }
        .compare-pane-head { display: flex; align-items: center; gap: 8px; padding: 2px 8px; font-variant-numeric: tabular-nums; }
        .compare-value { font-family: var(--font-mono); }
        .compare-offset { font-family: var(--font-mono); white-space: nowrap; cursor: help; }
        .compare-memo { color: var(--text); cursor: help; }
        .entry-batch { display: grid; gap: 6px; max-width: 320px; }
        .track-stage-gate { display: inline-flex; align-items: center; gap: 6px; color: var(--muted); margin-left: 8px; }
        .track-stage-gate[hidden] { display: none; }
        .entry-batch-opt { display: flex; align-items: center; gap: 6px; }
        .compare-play { box-sizing: border-box; min-width: 28px; height: 28px; padding: 0 6px !important; background: transparent; color: var(--text); border: 1px solid var(--ctl-line); border-radius: 4px; font-size: 12px; line-height: 16px; cursor: pointer; }
        .compare-legend .compare-play { background: var(--ctl); }
        /* The recording heard for a median, named beside its ▶. */
        .stage-base-nearest { display: inline-flex; align-items: center; gap: 4px; max-width: 32ch; white-space: nowrap; }
        .stage-base-nearest > span { overflow: hidden; text-overflow: ellipsis; }
        .stage-base-nearest[aria-disabled="true"] { color: var(--muted); cursor: default; }
        .compare-play:hover, .compare-legend .compare-play:hover { background: var(--ctl-hover); }
        .entry-side { position: relative; }
        .track-stage-bar[hidden], .track-stage[hidden], .track-stage-panel[hidden] { display: none; }
        .track-stage { position: relative; z-index: 20; display: flex; flex-direction: column; flex-shrink: 0; font-family: var(--font-ui); font-size: 12px; color: var(--text); }
        /* Short of room, the note and the readout take a line of their own under the buttons (still above the plots), never past the row's end; a note coming or going moves no control. */
        .track-stage-controls:focus { outline: none; }
        .track-stage-controls:focus-visible { outline: 1px solid var(--vscode-focusBorder, var(--text)); outline-offset: -1px; }
        .track-stage-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 2px var(--page-side) 4px; }
        /* As wide as the readout and the gap beside the note, which gives way first. */
        .track-stage-words { flex: 1 1 calc(36ch + 10px); min-width: min(100%, calc(36ch + 10px)); max-width: 100%; height: 16px; line-height: 16px; display: flex; align-items: center; gap: 8px; font-size: 12px; font-family: var(--font-mono); }
        .track-stage-words > .plot-readout { justify-content: flex-end; }
        .track-stage-words > .plot-readout[hidden]:not(:has(> .band-missed)) { flex: 0 0 0; min-width: 0; }
        .track-stage.is-step-held .track-stage-panel, .track-stage.is-step-held ~ #stacked-wrap { outline: 2px solid var(--entry-delta); outline-offset: -2px; }
        .track-stage-headline { flex: 0 1 auto; margin-left: 2px; font-size: 12px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        /* The steps: one line of words, or their bar (stepsFold.ts). */
        .track-stage[data-steps="folded"] > .track-stage-bar { display: none; }
        .stage-steps-fold { display: inline-flex; align-items: center; gap: 6px; max-width: min(44ch, 60%); }
        @media (max-width: 1100px) { .stage-steps-fold { max-width: min(28ch, 60%); } }
        .stage-steps-fold > [data-stage-steps-said] { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .stage-steps-mark::before { content: '▾'; }
        .stage-steps-fold[aria-expanded="true"] > .stage-steps-mark::before { content: '▴'; }
        .stage-view, .stage-view-choices { display: contents; }
        .stage-view-open { display: none; }
        .stage-spread { display: inline-flex; align-items: center; flex: none; }
        .stage-spread[hidden] { display: none; }
        .stage-spread-name { margin: 0 6px 0 4px; font-size: 12px; color: var(--muted); white-space: nowrap; }
        .stage-spread > .tb-btn { box-sizing: border-box; border-radius: 0; margin: 0 0 0 -1px; }
        .stage-spread > .tb-btn[aria-disabled="true"] { opacity: 0.5; cursor: default; }
        .track-stage-panel { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 220px; margin: 0 var(--page-side) 4px; position: relative; }
        .stage-base-more { border: none; background: none; color: var(--muted); padding: 0 2px; cursor: pointer; }
        .track-stage-base-info { position: absolute; z-index: 5; left: 8px; top: 28px; padding: 6px 10px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel); font-size: 12px; line-height: 1.7; }
        .track-stage-base-info[hidden] { display: none; }
        .track-stage-base-choice { display: block; margin-top: 4px; }
        .track-stage-base-choice[hidden] { display: none; }
        .track-stage-base-choice select { max-width: 22em; font: inherit; color: var(--text); background: var(--surface); border: 1px solid var(--edge); border-radius: 4px; }
        .track-stage-base-info .tb-link { border: none; background: none; padding: 0; color: var(--accent-text); cursor: pointer; }
        /* Overlaid, the steps view fills the height the lanes leave (the cursor spectrum is folded): both axes in sight. */
        .track-stage[data-layout="overlay"] { flex: 1 1 auto; min-height: 0; }
        /* With the tracks under it (a trigger's events), the plot keeps its own height and the tracks scroll below it. */
        .track-stage[data-layout="overlay"][data-marked="true"] { flex: 0 0 auto; }
        .track-stage-panel > canvas { flex: 1 1 0; width: 100%; min-height: 0; }
        /* The spectrum overlay and its Δ lane on the new path: one Figure drawn at its box's size (screens/compareOverlay.ts). */
        .track-stage-figure { flex: 1 1 0; width: 100%; min-height: 0; position: relative; overflow: hidden; }
        .track-stage-figure > canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
        .track-stage-figure[hidden] { display: none; }
        /* The spectrogram of the recording touched, over the comparison's lines: it takes no room of theirs, and no pointer until it is pinned. */
        /* (Half the figure less the two sides' margins and the room kept to the pointer: its two places never both lie by it.) */
        .stage-focus { position: absolute; z-index: 4; top: 8px; right: 10px; display: flex; flex-direction: column; box-sizing: border-box; width: min(380px, calc(50% - 49px)); height: min(250px, 62%); min-height: 120px; padding: 4px 6px 2px; border: 1px solid var(--edge); border-radius: 6px; background: var(--surface); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35); pointer-events: none; }
        .stage-focus[hidden] { display: none; }
        .stage-focus.is-aside { right: auto; left: 56px; }
        /* (Where there is no room beside it, as wide as the figure, and above or under the pointer.) */
        @media (max-width: 720px) {
            .stage-focus { left: 6px; right: 6px; width: auto; height: min(220px, 44%, calc(50% - 24px)); }
            .stage-focus.is-aside { left: 6px; right: 6px; top: auto; bottom: 8px; }
        }
        .stage-focus.is-pinned { pointer-events: auto; border-color: var(--text); }
        .stage-focus-head { display: flex; align-items: center; gap: 6px; flex: 0 0 auto; height: 28px; font-size: 12px; }
        .stage-focus-head > i { flex: 0 0 auto; width: 10px; height: 10px; border-radius: 2px; }
        .stage-focus-name { flex: 0 1 auto; min-width: 4em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .stage-focus-note { flex: 1 1 0; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; text-align: right; color: var(--muted); font-size: 11px; }
        /* (What is read says the recording's name itself: it takes the name's place, and the picture stays where it is.) */
        .stage-focus-head > .plot-readout { flex: 1 1 0; min-width: 0; overflow: hidden; font-size: 11px; }
        .stage-focus-head > .plot-readout[hidden], .stage-focus-name:has(~ .plot-readout:not([hidden])) { display: none; }
        .stage-focus-head > [data-action="stage-focus-side"] { margin-left: auto; }
        .stage-focus-figure { position: relative; flex: 1 1 0; min-height: 0; overflow: hidden; }
        .stage-focus-figure > canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
        .stage-focus-read { position: absolute; z-index: 2; height: 0; border-top: 1px dashed #fff; mix-blend-mode: difference; pointer-events: none; }
        .stage-focus-read[hidden] { display: none; }
        /* The curve of the filter whose settings are open, and a handle at each cutoff (compare/filterCurve.ts). */
        .track-stage-figure > .filter-curve-layer { z-index: 2; color: var(--text); pointer-events: none; }
        .filter-curve-layer[hidden] { display: none; }
        .filter-handle { position: absolute; z-index: 3; width: 28px; height: 28px; margin: -14px 0 0 -14px; border-radius: 50%; cursor: ew-resize; touch-action: none; user-select: none; }
        .filter-handle::before { content: ''; position: absolute; inset: 7px; box-sizing: border-box; border: 2px solid var(--text); border-radius: 50%; background: var(--surface); }
        .filter-handle:hover::before, .filter-handle:focus-visible::before { inset: 5px; }
        .filter-handle:focus { outline: none; }
        .filter-handle:focus-visible { outline: 2px solid var(--focus); outline-offset: -3px; }
        .filter-handle.is-outside::before { border-style: dashed; }
        .filter-handle > span { position: absolute; left: 26px; top: 5px; padding: 0 4px; border-radius: 3px; background: var(--surface); color: var(--text); font-size: 12px; line-height: 18px; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .filter-handle.is-left > span { left: auto; right: 26px; }
        /* The table under a comparison of conditions: its rows whole up to a few, the rest scrolled; the names stay in sight as the bands scroll. */
        .stage-table { flex: 0 0 auto; padding: 4px 0 2px; font-size: 12px; min-width: 0; }
        /* The plot keeps a height to be read at: in a low window the comparison scrolls rather than squeeze it. */
        .track-stage-panel:has(> .stage-table:not([hidden])) { min-height: min-content; }
        .track-stage-panel:has(> .stage-table:not([hidden])) > [data-stage-figure] { flex: 1.2 0 168px; }
        .stage-table[hidden], .stage-table > [hidden] { display: none; }
        .stage-table > button { border: none; background: none; padding: 0; color: var(--text); cursor: pointer; }
        .stage-table > button::before { content: '▸ '; }
        .stage-table > button[aria-expanded="true"]::before { content: '▾ '; }
        .stage-table > [aria-busy="true"] { opacity: 0.5; }
        .stage-table-caption { margin: 2px 0 4px; color: var(--muted); }
        .stage-table-scroll { overflow: auto; max-height: 164px; }
        .stage-table table { border-collapse: separate; border-spacing: 0; font-variant-numeric: tabular-nums; }
        .stage-table th, .stage-table td { padding: 2px 8px; text-align: right; white-space: nowrap; border-bottom: 1px solid var(--line); font-weight: normal; }
        .stage-table thead > tr > * { position: sticky; top: 0; z-index: 1; background: var(--surface); color: var(--muted); }
        .stage-table tr > :first-child { position: sticky; left: 0; z-index: 2; max-width: 22em; overflow: hidden; text-overflow: ellipsis; text-align: left; background: var(--surface); color: var(--text); }
        .stage-table thead tr > :first-child { z-index: 3; }
        .stage-table td.is-apart { background: color-mix(in srgb, var(--entry-delta) 22%, transparent); }
        .stage-table .sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
        .stage-table-mark { margin-right: 3px; font-size: 10px; }
        /* The two spectrograms laid over one another, above the comparison's lines: its row of words (what is drawn, and the readout, R7), then its Figure. */
        .track-stage-stack { display: flex; flex-direction: column; flex: 1 1 auto; min-height: min-content; }
        .track-stage-stack[hidden] { display: none; }
        /* Both keep a height to be read at: in a low window the comparison scrolls rather than squeeze the two. */
        .track-stage-panel:has(> .track-stage-stack:not([hidden])) { min-height: min-content; }
        /* The spectrogram is 1 to the lines' 1.2 (docs/design-spec.md, D03), from 108 and 128 px of plot (40 px more with their axes). */
        .track-stage-stack > .track-stage-stack-figure { flex: 1 0 148px; }
        .track-stage-panel:has(> .track-stage-stack:not([hidden])) > [data-stage-figure] { flex: 1.2 0 168px; }
        .track-stage-stack-row { display: flex; gap: 8px; flex: 0 0 auto; padding: 3px 8px 2px; }
        .track-stage-stack-note { flex: 1 1 auto; min-width: 0; min-height: 2.7em; color: var(--muted); font-size: 12px; line-height: 1.35; }
        .track-stage-stack-row > .tb-btn { flex: none; }
        /* What is not in the picture, above it; its button, or its menu where there is a choice. */
        .track-stage-stack-missing { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 8px; padding: 4px 8px 0; font-size: 12px; }
        .track-stage-stack-missing[hidden], .track-stage-stack-how[hidden] { display: none; }
        .stack-missing-words { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .stack-choose, .track-stage-stack-how { position: relative; flex: none; }
        .stack-choose > summary, .track-stage-stack-how > summary { list-style: none; cursor: pointer; }
        .stack-choose > summary::after { content: ' ▾'; }
        .stack-menu { position: absolute; z-index: 30; left: 0; top: calc(100% + 2px); display: flex; flex-direction: column; gap: 1px; max-height: 50vh; overflow: auto; padding: 4px; border: 1px solid var(--line); border-radius: 4px; background: var(--surface); }
        .stack-menu > .role-chip-item { min-height: 28px; font-size: 12px; }
        /* The row is one line, and the two levels are under How to read; the PNG says all of it. */
        .track-stage-stack-row { align-items: center; }
        [data-stage-stack-levels] { white-space: pre-line; }
        /* Each figure's name, at the head of its row of words. */
        .stage-figure-title { flex: none; font-size: 13px; font-weight: 600; color: var(--text); white-space: nowrap; }
        .stage-figure-title:empty { display: none; }
        .stage-lines-head { display: flex; align-items: center; gap: 4px 12px; flex: none; padding: 4px 8px 0; }
        .stage-lines-head > .compare-legend { flex: 1 1 auto; min-width: 0; justify-content: flex-end; padding: 0; }
        /* A page with less room: the names short (the steps' row has the settings), at the head of the readout's row over each figure (figureTitle.ts), to which they give way. */
        @media (width < 1360px) { .stage-figure-more { display: none; } }
        @media (width < 840px) {
            .stage-lines-head { padding-top: 0; }
            .track-stage .track-stage-panel { margin-bottom: 0; }
            .stage-lines-head > .compare-legend { justify-content: flex-start; }
            .track-stage-panel > .track-stage-words { flex: none; padding: 0 4px; }
            :is(.track-stage-words, .track-stage-lanes-row) > .stage-figure-title { margin-right: auto; font-family: var(--font-ui); }
            .stage-figure-title:has(~ .plot-readout:not([hidden])) { display: none; }
            .track-stage-stack .track-stage-lanes-row > .plot-readout[hidden]:not(:has(> .band-missed)) { flex: 0 0 0; min-width: 0; }
        }
        /* What is not in the picture stands in the picture's own row where it has the room. */
        @container (width >= 900px) {
            .track-stage-stack-row > .track-stage-stack-missing { padding: 0; }
            .track-stage-stack-row > .track-stage-stack-note { flex: 0 1 auto; }
            .track-stage-stack-row > .track-stage-stack-missing { margin-left: auto; }
        }
        @container (width < 900px) {
            .track-stage-stack-row { flex-wrap: wrap; row-gap: 2px; }
            .track-stage-stack-row > .track-stage-stack-note { flex: 1 1 0; min-width: 0; }
            .track-stage-stack-row > .track-stage-stack-missing { order: 1; flex: 1 0 100%; padding: 0; }
        }
        .track-stage-stack-how > .stack-menu { left: auto; right: 0; width: min(320px, 80cqw); }
        [data-brief="true"] [data-stage-stack-note] { display: none; }
        [data-brief="true"] .track-stage-stack-note { min-height: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .track-stage-stack { container-type: inline-size; }
        /*
         * A narrow page (docs/design-spec.md, D02 and D03): the words around the figures take as few lines as they can, so that
         * both figures stand in the first screen. What leaves the row is one press away: the choices behind 「表示」, the
         * file buttons with the list they fill (the list open), a recording's value in the table and in the readout.
         */
        @media (width < 840px) {
            .stage-view { display: inline-block; position: relative; flex: none; }
            .stage-view-open { display: inline-flex; align-items: center; }
            .stage-view-choices { display: none; }
            /* (Nothing to choose at this step: no button that opens nothing.) */
            .stage-view:not(:has(.stage-view-choices > :not([hidden]))) { display: none; }
            .stage-view-open[aria-expanded="true"] + .stage-view-choices { display: flex; flex-direction: column; align-items: stretch; gap: 4px; position: absolute; z-index: 30; left: 0; top: calc(100% + 4px); padding: 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35); white-space: nowrap; }
        }
        @media (width < 560px) {
            .track-stage .compare-legend-item > .compare-value { display: none; }
            .track-stage .compare-legend { gap: 2px 8px; padding: 2px 4px; }
            .track-stage-stack-missing { flex-wrap: nowrap; padding: 2px 4px 0; }
            .track-stage-stack-row { padding: 2px 4px 0; }
            /* One line of choices: the steps' button without the steps (they are in its bar), and the lanes' choice in short. */
            .track-stage-controls .tb-btn:has(.label-more) { position: relative; }
            /* (Out of sight, not out of the button's name.) */
            .track-stage-controls .label-more { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
        }
        /* Where the Figure draws nothing: the reason, in the plot's place. */
        .track-stage-message { flex: 1 1 0; min-height: 60px; display: flex; align-items: center; justify-content: center; padding: 8px 16px; color: var(--muted); text-align: center; }
        .track-stage-message[hidden] { display: none; }
        /* Under a trigger's events: the lanes' Figure, its readout row above it and each event's controls over it. */
        .track-stage-lanes-row { display: flex; justify-content: flex-end; align-items: center; min-height: 18px; padding: 0 2px; flex: 0 0 auto; }
        .track-stage-lanes-row[hidden] { display: none; }
        /* Whose colour each half of the two-colour bar is, right above it; the readout has what is left of the row. */
        .stack-bar-names { display: flex; gap: 10px; flex: 0 1 auto; min-width: 0; max-width: 60%; font-size: 12px; margin-left: 10px; }
        .stack-bar-names[hidden] { display: none; }
        /* A phone's width: the caution whole, on a second line under what lies over what. */
        @media (width < 560px) { .track-stage-stack [data-stage-stack-short] { white-space: normal; line-height: 15px; display: inline-block; } }
        .stack-bar-name { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
        .stack-bar-name > i { flex: none; width: 10px; height: 10px; border-radius: 2px; forced-color-adjust: none; }
        .stack-bar-name > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .track-stage-lanes-row > .plot-readout { justify-content: flex-end; }
        /* The events' plot and each lane keep a height to be read at; a few fill the window, many grow the view, which scrolls. */
        .track-stage[data-layout="overlay"][data-lanes-figure="true"] { flex: 1 0 auto; }
        .track-stage[data-lanes-figure="true"] [data-stage-figure] { flex: 1 0 220px; }
        .track-stage-lanes-figure { flex: 2 0 auto; }
        /* A lane a recording (the lines not overlaid): each lane keeps a height; a few fill the window, many grow the view. */
        .track-stage[data-figure-rows="true"] { flex: 1 0 auto; }
        .track-stage[data-figure-rows="true"] [data-stage-figure] { flex: 1 0 auto; }
        .stage-lanes-marks > .stage-event-count { transform: translateX(-100%); padding: 2px 5px; background: rgba(0, 0, 0, 0.6); color: #fff; white-space: nowrap; }
        .stage-lanes-marks { position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 2; pointer-events: none; }
        /* The comparison's first line. Its place is kept while its words are on their way: nothing below it moves. */
        .stage-conclusion { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; flex: none; margin: 0; padding: 10px var(--page-side) 2px; container: stage-conclusion / inline-size; }
        .stage-conclusion[hidden]:not(.is-kept) { display: none; }
        .stage-conclusion.is-kept { visibility: hidden; }
        /* (320px: beside less, the buttons go under the words before the names are down to a letter.) */
        .stage-conclusion-words { flex: 1 1 320px; min-width: min(36ch, 100%); }
        .stage-conclusion-words > p { margin: 0; overflow: hidden; }
        /* One line, in which only the recordings' names give way. */
        .stage-conclusion-say { display: flex; height: 30px; font-size: 20px; line-height: 27px; white-space: pre; }
        /* A line less wide (a narrower page, or the list open beside it): the names whole before the size of the words. */
        @container stage-conclusion (width < 1330px) { .stage-conclusion-say { font-size: 17px; } }
        @container stage-conclusion (width < 970px) { .stage-conclusion-say { font-size: 16px; } }
        .stage-conclusion-say > * { flex: none; }
        /* Under both the words and the buttons, and never cut (#1512). Its usual lines are kept while it is empty: nothing below it moves. */
        .stage-conclusion-note { order: 1; flex: 1 0 100%; margin: -6px 0 0; min-height: 1.5em; font-size: 12px; line-height: 1.5; color: var(--muted); }
        .stage-delta-show { display: inline; margin: 0; padding: 0 4px; border: 0; background: none; font: inherit; color: var(--text); text-decoration: underline; cursor: pointer; }
        .stage-delta-show[hidden] { display: none; }
        @container stage-conclusion (width < 860px) { .stage-conclusion-note { min-height: 3em; } }
        /* Each recording's name over a line in its role's colour, as in the table and the legend. */
        .stage-conclusion-say > .stage-conclusion-name { display: flex; flex: 0 1 auto; min-width: 3ch; overflow: hidden; }
        /* A long name gives way around what tells it from the other (nameCuts, conclusionLine.ts): its head first, then the lead, cut at its start. */
        .stage-conclusion-head, .stage-conclusion-tail, .stage-conclusion-lead, .stage-conclusion-differs { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        .stage-conclusion-tail, .stage-conclusion-differs { flex: none; max-width: 100%; }
        .stage-conclusion-tail:has(> .stage-conclusion-lead) { display: flex; }
        .stage-conclusion-lead { direction: rtl; }
        /* What is cut before the part kept says so, however little room there is: an ellipsis and the one character a browser never cuts. */
        .stage-conclusion-head:not(:has(+ * > .stage-conclusion-lead)), .stage-conclusion-lead { min-width: 1.75em; }
        .stage-conclusion-head + .stage-conclusion-tail:not(:has(> .stage-conclusion-lead)), .stage-conclusion-differs { max-width: calc(100% - 1.75em); }
        .stage-conclusion-name[data-slot="0"] { box-shadow: inset 0 -3px 0 var(--entry-base); }
        .stage-conclusion-name[data-slot="1"] { box-shadow: inset 0 -3px 0 var(--entry-compare); }
        .stage-conclusion-name[data-slot="2"] { box-shadow: inset 0 -3px 0 var(--entry-slot-2); }
        .stage-conclusion-name[data-slot="3"] { box-shadow: inset 0 -3px 0 var(--entry-slot-3); }
        /* (As wide as with the ▶ that come once the largest Δ is read: nothing goes to another row, or is cut shorter, for them.) */
        .stage-conclusion-acts { display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 4px; min-width: min(690px, 100%); font-size: 12px; }
        .stage-conclusion-acts > [hidden], .stage-conclusion-pen { display: none; }
        /* They come on the side with room: the button pressed stays under the pointer, and a second press does not play. */
        .stage-conclusion-acts > :is([data-stage-conclusion-listen], .stage-delta-listen) { order: -1; }
        /* A line less wide: the names take the room of the words before ▶, which the buttons say themselves. */
        @container stage-conclusion (width < 1200px) { .stage-conclusion-acts { min-width: min(505px, 100%); } .stage-conclusion-acts > [data-stage-conclusion-listen] { display: none; } }
        /* Under the words: from their left side. */
        @container stage-conclusion (width < 841px) { .stage-conclusion-acts { flex: 1 1 100%; justify-content: flex-start; } .stage-conclusion-acts > .stage-delta-listen { order: 0; } }
        /* On a narrow page the figures keep their room (design-spec.md D03): a line for each part. */
        @media (max-width: ${narrow}px) {
            .stage-conclusion { gap: 0; padding: 0 var(--page-side); }
            .stage-conclusion-say { height: 20px; font-size: 13px; line-height: 20px; }
            .stage-conclusion-note { margin: 0; min-height: 14px; line-height: 14px; }
            .stage-conclusion-acts { flex: 1 1 100%; min-width: 0; flex-wrap: nowrap; }
            .stage-conclusion-acts > :not(button) { display: none; }
            .stage-conclusion-acts > button { flex: none; }
            .stage-conclusion-pen { display: inline; }
            .stage-conclusion-pen-words { display: none; }
            /* (Once pressed it gives its room to the ▶ that come beside it.) */
            .stage-conclusion-acts > [data-action="stage-delta-read"] { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        }
        .stage-conclusion-acts > [aria-disabled="true"] { opacity: 0.5; cursor: default; }
        .stage-delta-listen[aria-pressed="true"] { border-color: #1f6feb; box-shadow: inset 0 0 0 1px #1f6feb; }

        .track-stage-bar { flex-shrink: 0; font-family: var(--font-ui); }
`;
}
