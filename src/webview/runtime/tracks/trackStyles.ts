import { TRACKS_MIN_VISIBLE } from '../common/pageLayout';

/** The tracks: their headers, lanes and menus. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function trackStyles(narrow: number, headerWidth: number): string {
    return `
        /* ── Track layout ── */
        #tracks-wrapper { flex: 1; overflow-y: auto; overflow-x: hidden; display: flex; flex-direction: column; background: var(--track-bg); }
        #ruler-row { display: flex; border-bottom: 1px solid var(--line); flex-shrink: 0; }
        #ruler-spacer { width: ${headerWidth}px; flex-shrink: 0; border-right: 1px solid var(--line); background: var(--track-header-bg); }
        /* What takes the tracks without a number off stands over their headers; the ruler keeps to the tracks under it. */
        #ruler-spacer.has-loose { box-sizing: border-box; padding: 2px 6px; }
        #ruler-spacer > .track-btn { max-width: 100%; }
        .tracks-count { display: block; padding: 2px 0; font-size: 12px; color: var(--text); }
        /* One shown for a look is no track yet: a dashed frame, the word, and what keeps it. What only a track has (its place, its offset, the base of a pair) is not offered. */
        .track-row.is-passing { outline: 2px dashed var(--muted); outline-offset: -2px; }
        .track-passing-word { flex: none; margin-left: auto; padding: 0 5px; border: 1px dashed var(--muted); border-radius: 4px; font-size: 12px; font-weight: 600; color: var(--text); }
        .track-row.is-passing :is(.track-drag-handle, .track-more, [data-action="set-pair-reference"]) { display: none; }
        #ruler-canvas { flex: 1; height: 20px; display: block; align-self: flex-end; }

        /*
         * A short window (200 % zoom, an editor over an open terminal) with the cursor spectrum open: the tracks keep
         * the room pageLayout.ts TRACKS_MIN_VISIBLE names, and what does not fit is scrolled to, the bars going out of
         * view first. In a higher window the menus of the bars may reach over the list beside, so nothing is cut there.
         */
        @media (max-height: 620px) {
            body:not(.is-stage-view) :is(#app, #selection-results-pane):has(> #spectrum-section:not(.is-collapsed, .is-maximized)) { overflow: hidden auto; }
            body:not(.is-stage-view) :is(#app, #selection-results-pane):has(> #spectrum-section:not(.is-collapsed, .is-maximized)) > #tracks-wrapper { min-height: ${TRACKS_MIN_VISIBLE}px; }
            body:not(.is-stage-view) :is(#app, #selection-results-pane):has(> #spectrum-section:not(.is-collapsed, .is-maximized)) > :is(#selection-toolbar, #toolbar) { flex-shrink: 0; }
        }

        .track-row { display: flex; border-bottom: 1px solid var(--line); flex-shrink: 0; position: relative; }
        /* The recording chosen (the table's picked row, its tile): a bar at its header's edge, in the text's colour (no role's). */
        .track-row.is-chosen > .track-header { box-shadow: inset 3px 0 0 var(--text); }
        .track-header {
            width: ${headerWidth}px; flex-shrink: 0; border-right: 1px solid var(--line);
            padding: 5px 6px; display: flex; flex-direction: column; gap: 2px; font-size: 12px; background: var(--track-header-bg);
        }
        .track-channel-lanes { flex: 1; display: flex; flex-direction: column; min-width: 0; }
        .track-channel-lane { display: flex; flex-direction: column; min-height: 0; border-bottom: 1px solid rgba(128, 128, 128, 0.18); }
        .track-channel-lane:last-child { border-bottom: 0; }
        .track-channel-lane-header {
            height: 20px; display: flex; align-items: center; gap: 10px; padding: 0 6px;
            color: var(--muted); font-size: 12px; background: rgba(128, 128, 128, 0.06); white-space: nowrap; overflow: hidden;
        }
        .track-channel-lane-body { display: flex; min-width: 0; }
        .track-channel-lane-label { color: var(--text); font-weight: 600; min-width: 92px; overflow: hidden; text-overflow: ellipsis; }
        .track-name { color: var(--text); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12px; font-weight: 600; }
        .clip-badge { display: inline-block; background: #d32f2f; color: #fff; font-size: 12px; font-weight: 700; border-radius: 2px; padding: 0px 3px; margin-left: 4px; vertical-align: middle; letter-spacing: 0.5px; cursor: default; }
        .clip-badge.is-unsure { background: transparent; color: var(--text); box-shadow: inset 0 0 0 1px #d32f2f; }
        .track-meta { color: var(--muted); }
        .track-btns { display: flex; flex-wrap: wrap; gap: 3px; margin-top: 2px; align-items: center; }
        .track-btn {
            box-sizing: border-box; min-width: 28px; min-height: 28px; font-size: 12px; padding: 1px 6px; border-radius: 3px;
            border: 1px solid var(--ctl-line); background: var(--ctl);
            color: var(--text); cursor: pointer;
        }
        .track-btn:disabled { opacity: 0.4; cursor: not-allowed; }
        .track-btn:hover:not(:disabled) { background: var(--ctl-hover); }
        .track-header .role-cells > .role-cell { min-width: 20px; padding: 0 1px; }
        .track-roles { display: inline-flex; align-items: center; gap: 4px; }
        .track-roles-ch { color: var(--muted); }
        .track-mark { padding: 0; border-color: transparent; background: transparent; color: var(--text); }
        .track-btn.is-playing, .track-btn.is-playing:hover:not(:disabled) { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
        .track-offset { display: none; align-items: center; gap: 2px; margin-top: 3px; }
        .track-row:is(.is-shifted, :has(.track-offset-input)) .track-offset { display: flex; }
        .track-more { position: relative; display: inline-block; }
        .track-more > summary { list-style: none; cursor: pointer; }
        .track-more > summary::-webkit-details-marker { display: none; }
        .track-more-menu { position: absolute; z-index: 20; left: 0; top: calc(100% + 2px); display: flex; flex-direction: column; gap: 2px; min-width: 150px; padding: 4px; border: 1px solid var(--line); border-radius: 4px; background: var(--surface); }
        .track-more-menu .track-btn { width: 100%; text-align: left; white-space: nowrap; }
        .track-offset-val {
            font-size: 12px; font-family: var(--font-mono);
            background: var(--surface); border: 1px solid var(--edge);
            border-radius: 2px; padding: 1px 3px; width: 56px; text-align: right;
            cursor: text;
        }
        .track-offset-input { width: 5em; font-size: inherit; font-family: var(--font-mono); text-align: right; background: var(--vscode-input-background, var(--surface)); color: var(--vscode-input-foreground, var(--text)); border: 1px solid var(--vscode-input-border, var(--edge)); border-radius: 2px; }
        .track-canvas-stack { flex: 1; position: relative; min-width: 0; }
        /* A trigger's tracks: a mark per event over the lane (▶ plays it, × leaves it out), the lane's count in its corner. */
        .stage-event-mark { position: absolute; top: 2px; transform: translateX(-50%); display: flex; gap: 1px; pointer-events: auto; }
        .stage-event-mark button { box-sizing: border-box; min-width: 24px; height: 24px; font: 12px/1 sans-serif; padding: 0 3px; border: 1px solid var(--edge); border-radius: 3px; background: var(--track-bg); color: var(--text); cursor: pointer; }
        .stage-event-mark.is-out [data-action="stage-event-play"] { opacity: 0.5; }
        .stage-event-count { position: absolute; font: 12px sans-serif; color: var(--muted); }
        .track-split { position: absolute; left: 0; right: 0; top: var(--row-wave, 60px); z-index: 2; height: 5px; cursor: row-resize; background: var(--line); opacity: 0.5; }
        /* A channel's waveform and spectrogram are one Figure in one box; the split lies over the room between its lanes. */
        .track-row-figure { position: relative; overflow: hidden; background: var(--track-bg); height: calc(var(--row-wave, 60px) + var(--row-spec, 60px) + 5px); }
        /* The Figure draws its bitmap at the device's pixels (fill: true); this rule keeps the canvas at its row's size. */
        .track-row-figure > canvas[data-figure] { display: block; width: 100%; height: 100%; outline: none; cursor: crosshair; }
        .track-row-figure > canvas[data-figure]:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
        .track-row-layer, .picture-frame-layer { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; z-index: 1; }
        .track-row-says { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: var(--muted); font-size: 12px; pointer-events: none; z-index: 1; white-space: pre-line; text-align: center; }
        .track-row-says[hidden] { display: none; }
        /* The keyboard's place: a focused lane, the cursor spectrum or a resize edge has a ring in the theme's focus colour (the mouse's focus has none). */
        .tracks-figure > canvas { outline: none; }
        .tracks-figure > canvas:focus-visible, .entry-table td.entry-mark:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
        [role="separator"] { touch-action: none; }
        [role="separator"]:focus { outline: none; }
        [role="separator"]:focus-visible { outline: 2px solid var(--accent); outline-offset: -1px; background: color-mix(in srgb, var(--accent) 45%, transparent); opacity: 1; }
        .track-split:hover, body.is-split-resizing .track-split { opacity: 1; background: color-mix(in srgb, var(--accent) 45%, transparent); }
        /* The steps view draws its own plots over the rows: a row keeps its header and an empty box of the rows' height. */
        body.is-stage-view .track-split, body.is-stage-view .track-row-figure > * { display: none; }
        body.is-stage-view .track-row-figure { height: calc(var(--row-wave, 60px) + var(--row-spec, 60px)); }
        /* A step's picture is one per recording (the channel its role compares, R11): drawn on the first lane, the
           others are left out rather than empty, and the channel names over the lanes with them. */
        body.is-stage-view .track-channel-lane:not([data-channel-index="0"]), body.is-stage-view .track-channel-lane-header { display: none; }
        .height-resizer { position: absolute; z-index: 5; cursor: row-resize; background: transparent; }
        .height-resizer:hover,
        body.is-height-resizing .height-resizer { background: color-mix(in srgb, var(--accent) 45%, transparent); }
        .track-height-resizer { left: ${headerWidth}px; right: 0; bottom: -3px; height: 6px; }
        /* In a narrow window a track's name and buttons stand over its figures, not beside them: beside, 390 px left the figures 90 px. (arrangeGeometry.ts TRACK_NARROW.) */
        @media (max-width: ${narrow}px) {
            #ruler-row:has(> .has-loose) { flex-wrap: wrap; }
            #ruler-spacer.has-loose { flex: 1 0 100%; border-right: 0; }
            #ruler-spacer:not(.has-loose) { display: none; }
            .track-row { flex-direction: column; }
            .track-header { width: auto; flex-flow: row wrap; align-items: center; gap: 2px 10px; border-right: 0; border-bottom: 1px solid var(--line); }
            .track-header .track-btns { flex: 1 0 100%; margin-top: 0; }
            .track-channel-lanes { flex: none; }
            .track-height-resizer { left: 0; }
        }

`;
}
