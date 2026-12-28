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
        .compare-play { box-sizing: border-box; min-width: 28px; height: 28px; padding: 0 6px !important; background: transparent; color: var(--text); border: 1px solid var(--edge); border-radius: 4px; font-size: 12px; line-height: 16px; cursor: pointer; }
        .compare-play:hover { border-color: var(--accent); color: var(--accent-text); }
        .compare-zoom-box { position: absolute; border: 1px dashed var(--text); pointer-events: none; }
        .compare-zoom-box[hidden] { display: none; }
        .entry-side { position: relative; }
        .track-stage-bar[hidden], .track-stage[hidden], .track-stage-panel[hidden], .track-stage-diff[hidden] { display: none; }
        .track-stage { position: relative; z-index: 20; display: flex; flex-direction: column; flex-shrink: 0; font-family: var(--font-ui); font-size: 12px; color: var(--text); }
        /* Short of room, the note and the readout take a line of their own under the buttons (still above the plots), never past the row's end; a note coming or going moves no control. */
        .track-stage-controls:focus { outline: none; }
        .track-stage-controls:focus-visible { outline: 1px solid var(--vscode-focusBorder, var(--text)); outline-offset: -1px; }
        .track-stage-controls { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 2px var(--page-side) 4px; }
        /* As wide as the readout and the gap beside the note, which gives way first. */
        .track-stage-words { flex: 1 1 calc(36ch + 10px); min-width: min(100%, calc(36ch + 10px)); max-width: 100%; height: 16px; line-height: 16px; display: flex; align-items: center; gap: 8px; font-size: 12px; font-family: var(--font-mono); }
        .track-stage-words > .plot-readout { justify-content: flex-end; }
        .track-stage-words > .plot-readout[hidden] { flex: 0 0 0; min-width: 0; }
        .track-stage.is-step-held .track-stage-panel, .track-stage.is-step-held ~ #stacked-wrap { outline: 2px solid var(--entry-delta); outline-offset: -2px; }
        .track-stage-headline { flex: 0 1 auto; margin-left: 2px; font-size: 12px; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        /* The steps: one line of words, or their bar (stepsFold.ts). */
        .track-stage[data-steps="folded"] > .track-stage-bar { display: none; }
        .stage-steps-fold { display: inline-flex; align-items: center; gap: 6px; max-width: min(44ch, 60%); border-style: dashed; }
        @media (max-width: 1100px) { .stage-steps-fold { max-width: min(28ch, 60%); } }
        .stage-steps-fold > [data-stage-steps-said] { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .stage-steps-mark::before { content: '▾'; }
        .stage-steps-fold[aria-expanded="true"] > .stage-steps-mark::before { content: '▴'; }
        .stage-view, .stage-view-choices { display: contents; }
        .stage-view-open { display: none; }
        .track-stage-panel { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 220px; margin: 0 var(--page-side) 8px; border: 1px solid var(--line); border-radius: 4px; position: relative; }
        .stage-base-more { border: none; background: none; color: var(--muted); padding: 0 2px; cursor: pointer; }
        .track-stage-base-info { position: absolute; z-index: 5; left: 8px; top: 28px; padding: 6px 10px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel, var(--bg)); font-size: 12px; line-height: 1.7; }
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
        .track-stage-figure[hidden], .track-stage-figure-head[hidden] { display: none; }
        /* The two spectrograms laid over one another, above the comparison's lines: its row of words (what is drawn, and the readout, R7), then its Figure. */
        .track-stage-stack { display: flex; flex-direction: column; flex: 1 1 auto; min-height: min-content; border-bottom: 1px solid var(--line); }
        .track-stage-stack[hidden] { display: none; }
        /* Both keep a height to be read at: in a low window the comparison scrolls rather than squeeze the two. */
        .track-stage-panel:has(> .track-stage-stack:not([hidden])) { min-height: min-content; }
        /* The spectrogram is 1 to the lines' 1.2 (docs/design-spec.md, D03), from 108 and 128 px of plot (40 px more with their axes). */
        .track-stage-stack > .track-stage-stack-figure { flex: 1 0 148px; }
        .track-stage-stack:not([hidden]) + .track-stage-figure { flex: 1.2 0 168px; }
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
            /* The row's words after its buttons, so that the buttons are one line. */
            .track-stage-words { order: 1; }
            .stage-view-choices { display: none; }
            .stage-view-open[aria-expanded="true"] + .stage-view-choices { display: flex; flex-direction: column; align-items: stretch; gap: 4px; position: absolute; z-index: 30; left: 0; top: calc(100% + 4px); padding: 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35); white-space: nowrap; }
        }
        @media (width < 560px) {
            .track-stage .compare-legend-item > .compare-value { display: none; }
            .track-stage .compare-legend { gap: 2px 8px; padding: 2px 4px; }
            .track-stage-stack-missing { flex-wrap: nowrap; padding: 2px 4px 0; }
            .track-stage-stack-row { padding: 2px 4px 0; }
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
        .stack-bar-name { display: inline-flex; align-items: center; gap: 4px; min-width: 0; }
        .stack-bar-name > i { flex: none; width: 10px; height: 10px; border-radius: 2px; }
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
        .stage-conclusion { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; flex: none; margin: 6px var(--page-side) 2px; padding: 6px 12px; border-left: 3px solid var(--accent); background: var(--panel); border-radius: 4px; }
        .stage-conclusion[hidden]:not(.is-kept) { display: none; }
        .stage-conclusion.is-kept { visibility: hidden; }
        .stage-conclusion-words { flex: 1 1 36ch; min-width: min(36ch, 100%); }
        .stage-conclusion-words > p { margin: 0; overflow: hidden; }
        /* One line, in which only the recordings' names give way: the numbers are never cut. */
        .stage-conclusion-say { display: flex; height: 1.6em; font-size: 16px; line-height: 1.5; white-space: pre; }
        .stage-conclusion-say > * { flex: none; }
        .stage-conclusion-note { height: 3em; font-size: 12px; line-height: 1.5; color: var(--muted); }
        /* The sentence has said it: the Δ as the Figure words it stands only where no sentence can be made. */
        .stage-conclusion:has([data-stage-conclusion]:not(:empty)) [data-stage-figure-headline] { display: none; }
        /* Each recording's name in its role's colour, as in the table and the legend. */
        .stage-conclusion-say > .stage-conclusion-name { flex: 0 1 auto; min-width: 3ch; overflow: hidden; text-overflow: ellipsis; }
        .stage-conclusion-name[data-slot="0"] { color: var(--entry-base); }
        .stage-conclusion-name[data-slot="1"] { color: var(--entry-compare); }
        .stage-conclusion-name[data-slot="2"] { color: var(--entry-slot-2); }
        .stage-conclusion-name[data-slot="3"] { color: var(--entry-slot-3); }
        .stage-conclusion-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: 12px; }
        .stage-conclusion-acts > [hidden] { display: none; }
        /* On a narrow page the figures keep their room (design-spec.md D03): a line for each part. */
        @media (max-width: ${narrow}px) {
            .stage-conclusion { gap: 0; margin: 0 var(--page-side); padding: 0 8px; }
            .stage-conclusion-say { height: 20px; font-size: 13px; line-height: 20px; }
            .stage-conclusion-note { height: 16px; line-height: 16px; text-overflow: ellipsis; white-space: nowrap; }
            .stage-conclusion-acts { flex-wrap: nowrap; }
            .stage-conclusion-acts > :not(button) { display: none; }
        }
        .stage-delta-listen[aria-disabled="true"] { opacity: 0.5; cursor: default; }
        .stage-delta-listen[aria-pressed="true"] { border-color: #1f6feb; box-shadow: inset 0 0 0 1px #1f6feb; }

        .track-stage-diff { display: flex; flex-direction: column; flex: 0 0 35%; min-height: 0; border-top: 1px solid var(--line); }
        .track-stage-diff > canvas { flex: 1 1 0; width: 100%; min-height: 0; }
        .track-stage-diff-head { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 6px; padding: 0 2px; }
        .track-stage-diff-head > [data-stage-diff-headline] { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .track-stage-diff-head > .plot-readout { justify-content: flex-end; }
        /* Only while the lanes sit under a trigger's events plot; its room is kept while empty so the lanes stay put. */
        .track-stage-lanes-head { display: none; min-height: 18px; padding: 0 12px 2px; justify-content: flex-end; align-items: center; }
        .track-stage[data-layout="overlay"][data-marked="true"] .track-stage-lanes-head { display: flex; }
        .track-stage-lanes-head > .plot-readout { justify-content: flex-end; }
        .track-stage-bar { flex-shrink: 0; font-family: var(--font-ui); }
        .entry-zoom-box { position: absolute; border: 1px dashed var(--text); pointer-events: none; z-index: 2; }
        .entry-zoom-box[hidden] { display: none; }
`;
}
