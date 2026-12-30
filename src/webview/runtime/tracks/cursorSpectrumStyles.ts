/** The panel under the tracks: the spectrum at the cursor and the pair's figure. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function cursorSpectrumStyles(): string {
    return `
        /* ── Cursor power spectrum section ── */
        /* The steps view draws its own plots: the lanes' time zoom, heights, exports and cursor spectrum do nothing there. */
        body.is-stage-view .tb-track-only, body.is-stage-view #spectrum-section,
        body.is-stage-view [data-action="spectrum-height-drag"] { display: none !important; }
        /* Before anything is open: the side panel says what will be there, and the lanes' controls wait for a track. */
        #directory-selection-layout.is-empty #entry-dock::before { content: attr(data-empty-hint); display: block; padding: 48px 20px; color: var(--muted); text-align: center; line-height: 1.6; }
        /* No empty list and no empty time axis beside the invitation (D19). */
        #directory-selection-layout.lists-nothing :is(#selection-sidebar, .tree-resizer), #directory-selection-layout.is-empty #ruler-row { display: none; }
        #directory-selection-layout.is-empty #toolbar, #directory-selection-layout.is-empty #spectrum-section,
        #directory-selection-layout.is-empty [data-action="spectrum-height-drag"] { display: none !important; }
        /* Export ▾ offers what can be written now: the comparison in the steps view, the table's exports while it is open. */
        /* The table's exports show while the table does: not once the side panel holding it is folded. */
        body:not(.is-stage-view) .tb-stage-only, body:not(:has(#entry-screen:not([hidden]))) .tb-entry-only,
        body:not(:has(#spectrum-section.has-pair)) .tb-pair-only,
        body:has(#directory-selection-layout.sidebar-collapsed):not(:has(.entry-screen.is-max:not([hidden]))) .tb-entry-only { display: none !important; }
        /* Over the maximized table no track and no comparison is on screen: the table's alone. */
        body:has(.entry-screen.is-max:not([hidden])) #export-menu :is(.tb-track-only, .tb-stage-only), #directory-selection-layout.is-empty #export-menu { display: none !important; }
        /* Compare has nothing of its own under "…" but what its row has no room for. */
        body.is-stage-view #tb-more-menu:not(:has([data-cond-over] > [data-cond])):not(:has(.tb-stage-only)) { display: none; }
        #spectrum-section {
            border-top: 1px solid var(--line); background: var(--panel);
            display: flex; flex-direction: column; flex-shrink: 0; position: relative;
        }
        #spectrum-section-header {
            display: flex; align-items: center; gap: 8px; padding: 4px 10px;
            font-size: 12px; color: var(--muted); border-bottom: 1px solid var(--line);
        }
        #spectrum-split { display: flex; align-items: stretch; }
        /* Both halves share one layout: a header row (what was analysed, then the cursor readout at its right end) over the plot. */
        #spectrum-overlay-wrap, #spectrum-section.has-pair #pair-spectrum-wrap {
            display: flex; flex-direction: column; flex: 1 1 0; min-width: 0;
            padding: 2px 10px 6px; background: var(--track-bg); position: relative; overflow: hidden;
        }
        .spectrum-pane-header {
            display: flex; align-items: center; gap: 10px; height: 20px; flex: none;
            font-size: 12px; font-family: var(--font-mono); color: var(--muted); white-space: nowrap; overflow: hidden;
        }
        /* The readout keeps its full width; what was analysed gives way to it. */
        .spectrum-pane-header > * { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        .spectrum-pane-header > .spectrum-readout { flex: none; margin-left: auto; }
        /* What the harmonic lines are, while they are drawn, with their ✕: first in the header. */
        .spectrum-pane-header > .spectrum-harmonics { flex: 0 1 auto; min-width: 0; display: inline-flex; align-items: center; gap: 4px; font-family: var(--font-ui); color: var(--text); }
        .spectrum-pane-header > .spectrum-harmonics[hidden] { display: none; }
        /* In a narrow pane the words give way; the ✕ and the readout stay whole. */
        .spectrum-harmonics-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .spectrum-harmonics .tb-btn { flex: none; }
        /* The line held: its swatch as thick as the line, its name and time, its ✕. */
        .spectrum-pane-header > .spectrum-held { flex: 0 1 auto; min-width: 0; display: inline-flex; align-items: center; gap: 4px; font-family: var(--font-ui); color: var(--text); }
        .spectrum-pane-header > .spectrum-held[hidden] { display: none; }
        .spectrum-held-swatch { flex: none; width: 14px; height: 3px; border-radius: 1px; }
        .spectrum-held-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .spectrum-held .tb-btn { flex: none; }
        #spectrum-hold { display: inline-flex; align-items: center; white-space: pre; max-width: 100%; }
        #spectrum-hold[aria-disabled="true"] { opacity: 0.45; cursor: default; }
        .spectrum-hold-name { max-width: 16em; overflow: hidden; text-overflow: ellipsis; }
        /* A plain drag on a row places what is listened to; with the toolbar's Zoom armed it zooms (FigureOptions.picksRange). */
        /* The frame's controls beside it, in the row's box (frameControls.ts). */
        .frame-controls { position: absolute; z-index: 2; display: inline-flex; gap: 2px; padding: 2px; border: 1px solid var(--line); border-radius: 4px; background: var(--panel); box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35); white-space: nowrap; }
        .frame-controls[hidden] { display: none; }
        .frame-controls button { min-width: 28px; min-height: 28px; font-size: 12px; line-height: 14px; padding: 0 5px; border: 1px solid var(--ctl-line); border-radius: 3px; background: transparent; color: var(--text); cursor: pointer; }
        .frame-controls button:hover { background: var(--surface); }
        .frame-controls button:focus-visible { outline: 2px solid var(--focus); outline-offset: -1px; }
        .frame-controls .frame-handle { cursor: move; padding: 1px 4px; }
        body.zoom-dragging [id^="track-row-figure-"] canvas[data-figure] { cursor: zoom-in; }
        #zoom-drag-tip { display: none; position: absolute; top: calc(100% + 4px); right: 8px; max-width: calc(100% - 16px); padding: 4px 10px; border: 1px solid var(--accent); border-radius: 4px; background: var(--panel); color: var(--text); font-size: 12px; line-height: 1.4; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.35); pointer-events: none; }
        body.zoom-dragging:not(.is-stage-view) #zoom-drag-tip { display: block; }
        /* The pair view against a reference lane takes the right part of the spectrum section. */
        #pair-divider, #pair-spectrum-wrap { display: none; }
        #spectrum-section.has-pair #pair-divider { display: block; flex: none; width: 6px; cursor: col-resize; background: var(--line); }
        #spectrum-section.has-pair #pair-divider:hover,
        body.is-pair-resizing #pair-divider { background: color-mix(in srgb, var(--accent) 45%, transparent); }
        body.is-pair-resizing { cursor: col-resize; user-select: none; }
        #spectrum-section.has-pair #spectrum-overlay-wrap { flex: 0 0 50%; }
        /* The heading is the power spectrum's: with the pair view beside it, it stands over the spectrum's half alone. */
        #spectrum-section.has-pair:not(.is-collapsed) .spectrum-section-title { flex: 0 1 var(--spectrum-half, 50%); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; border-right: 1px solid var(--line); }
        /* The pair figure's own name comes first and is cut last. */
        .spectrum-pane-header > #pair-spectrum-name { flex: 0 1 auto; font-family: var(--font-ui); color: var(--text); }
        .spectrum-pane-header > :is(#pair-spectrum-summary, #pair-spectrum-legend) { flex-shrink: 100000; }
        #pair-spectrum-summary.is-warning { color: var(--vscode-editorWarning-foreground, #c98a00); }
        #pair-spectrum-legend { display: flex; gap: 8px; overflow: hidden; font-family: var(--font-ui); }
        .pair-legend-item { display: inline-flex; align-items: center; gap: 3px; }
        .pair-legend-item.is-empty { opacity: 0.45; }
        .pair-legend-swatch { width: 10px; height: 2px; border-radius: 1px; }
        .pair-legend-item.is-empty .pair-legend-swatch { background: var(--muted) !important; }
        .pair-legend-mark { margin-left: 1px; }
        /* The legend takes what the cursor's time and the readout leave, and cuts its last lines when they do not fit. */
        .spectrum-pane-header > #spectrum-axis-legend { display: flex; flex: 1 1 0; gap: 10px; overflow: hidden; font-family: var(--font-ui); }
        #spectrum-axis-legend[hidden] { display: none; }
        .spectrum-axis-legend-item { display: inline-flex; align-items: center; gap: 3px; white-space: nowrap; min-width: 0; overflow: hidden; }
        .spectrum-axis-legend-swatch { flex: none; width: 10px; height: 2px; border-radius: 1px; }
        /* Whole entries until the row is full: the ones past its end are left out, not each squeezed to a few letters. */
        .spectrum-axis-legend-label { display: inline-flex; flex: none; margin-right: 4px; }
        .spectrum-axis-legend-file { max-width: 10em; overflow: hidden; text-overflow: ellipsis; }
        .spectrum-axis-legend-channel { flex: none; white-space: pre; }
        /* Gain, phase and γ² one above another, the lanes of one Figure (screens/tracksFigure.ts) that fills the box. */
        #pair-spectrum-plot { position: relative; flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
        #pair-spectrum-figure { flex: 1 1 auto; height: auto; min-height: 0; }
        #pair-spectrum-message {
            position: absolute; inset: 0; display: flex; align-items: center; justify-content: center;
            font-size: 12px; color: var(--muted); text-align: center; padding: 0 12px; pointer-events: none;
        }
        .pair-ref-btn { display: inline-flex; align-items: center; gap: 2px; }
        .pair-ref-btn > * { pointer-events: none; }
        .track-channel-lane-header .pair-ref-btn { margin-left: auto; padding: 0 3px; min-height: 0; height: 20px; }
        .pair-ref-badge { font-size: 12px; white-space: nowrap; }
        .pair-ref-btn.is-active { color: var(--accent-text); }
        .spectrum-height-resizer { left: 0; right: 0; top: -3px; height: 6px; }
        /* A Figure of the bottom panel (screens/tracksFigure.ts): its canvas fills the box the panel sizes. */
        .tracks-figure { position: relative; width: 100%; height: 140px; overflow: hidden; }
        .tracks-figure > canvas { position: absolute; left: 0; top: 0; width: 100%; height: 100%; cursor: crosshair; }
        .tracks-figure[hidden], .tracks-figure-empty[hidden] { display: none; }
        .tracks-figure-empty { height: 140px; display: flex; align-items: center; justify-content: center; color: var(--muted); font-size: 12px; }
        #spectrum-section-header .panel-toggle:first-of-type { margin-left: auto; }
        /* Maximized: the tracks keep a strip for moving the cursor and the plot takes the rest; flex-basis 0 lets the runtime size the canvas from the wrap. */
        .spectrum-maximized > #tracks-wrapper { flex: 0 1 auto; max-height: 30%; }
        .spectrum-maximized > #spectrum-section { flex: 1 1 0; min-height: 0; }
        #spectrum-section.is-maximized #spectrum-split { flex: 1 1 0; min-height: 0; overflow: hidden; }
        #spectrum-section.is-maximized #spectrum-overlay-wrap { overflow: hidden; }
        #spectrum-section.is-maximized .spectrum-height-resizer { display: none; }
        /* The zoom toolbar lays itself out with an inline display:flex. */
        #spectrum-section.is-collapsed #spectrum-zoom-toolbar,
        #spectrum-section.is-collapsed #spectrum-split { display: none !important; }
        #spectrum-section.is-collapsed #spectrum-section-header { border-bottom: none; }
        #spectrum-section.is-collapsed .spectrum-height-resizer { cursor: default; }
        #spectrum-section.is-collapsed #spectrum-section-header { cursor: pointer; }
        #spectrum-section.is-collapsed #spectrum-section-header:hover { background: color-mix(in srgb, var(--accent) 18%, transparent); }
        /* Folded beside the tracks, the panel still holds the folder's screen: an arrangement of the folder over the window (the switch at the top) is shown. */
        #directory-selection-layout.sidebar-collapsed #selection-sidebar:not(:has(.entry-screen.is-max)),
        #directory-selection-layout.sidebar-collapsed .tree-resizer { display: none; }
        /* The button that brings the folded list back, first in the top bar. */
        #directory-selection-layout:not(.sidebar-collapsed) #selection-list-button, #directory-selection-layout.is-empty #selection-list-button { display: none; }
        /* In a page too narrow for the list beside the figures it opens over them; a press beside it closes it, and does nothing else. */
        #selection-list-scrim { display: none; }
        .list-over:not(.sidebar-collapsed) #selection-list-scrim { display: block; position: absolute; inset: 0; z-index: 39; background: rgba(0, 0, 0, 0.35); }
        .list-over #selection-sidebar { position: absolute; z-index: 40; left: 0; top: 0; bottom: 0; max-width: calc(100% - 32px); border-right: 1px solid var(--line); box-shadow: 0 0 16px rgba(0, 0, 0, 0.35); }
        .list-over .tree-resizer { display: none; }
        .track-title-row { display: flex; align-items: center; gap: 4px; min-width: 0; }
        .track-title-row .track-name { flex: 1 1 auto; min-width: 0; }
        /* A long name is drawn as runs (trackNameHtml): the kept parts (the run number, the parts where the names of the tracks shown differ: #943) never give way; the runs between take the ellipsis; the extension is not drawn. */
        /* A name whose kept parts alone are too wide for the header (a chip with a role, three ways of differing) loses its start, not the end where a run number is: the runs sit at the end then (flex-end), and at the start (the ::after's auto margin takes the room) when they fit. */
        .track-name.is-split { display: flex; justify-content: flex-end; }
        .track-name.is-split::after { content: ''; margin-right: auto; }
        .track-name-gap, .track-name-keep { white-space: pre; }
        .track-name-gap { flex: 0 1 auto; min-width: 1em; overflow: hidden; text-overflow: ellipsis; }
        .track-name-keep { flex: none; }
        .track-meta .clip-badge, .track-meta .calibration-badge { vertical-align: middle; }
        .track-name-ext { display: none; }
        .track-name-full { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
        .track-drag-handle { cursor: grab; color: var(--muted); font-size: 12px; user-select: none; flex-shrink: 0; padding: 0 2px; line-height: 1; }
        .track-drag-handle:active { cursor: grabbing; }
        /* A role chip (roleChip.ts): the role's colour and number, or the track's own colour and · without one; its menu sets the slot. */
        .role-chip { position: relative; display: inline-block; flex-shrink: 0; }
        .role-chip > summary { list-style: none; cursor: pointer; }
        .role-chip > summary::-webkit-details-marker { display: none; }
        .role-chip-face { display: inline-flex; align-items: center; justify-content: center; min-width: 28px; height: 28px; padding: 0 3px; box-sizing: border-box; border: 1px solid var(--ctl-line); border-radius: 3px; font: 600 12px/1 var(--font-mono); color: #000; white-space: nowrap; }
        .role-chip-face.is-none { background: var(--role-fallback, transparent); color: #000; }
        .role-chip.is-named .role-chip-face { height: 28px; padding: 0 6px; font: 600 12px/1 var(--font-ui); }
        .role-chip.is-named .role-chip-face.is-none { border: 1px solid var(--ctl-line); background: var(--ctl); color: var(--text); }
        .role-chip-face:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
        .role-chip-menu { position: absolute; z-index: 30; left: 0; top: calc(100% + 2px); display: flex; flex-direction: column; gap: 1px; min-width: 120px; padding: 3px; border: 1px solid var(--line); border-radius: 4px; background: var(--surface); }
        .role-chip-other { width: 100%; max-width: 200px; min-height: 28px; font: inherit; font-size: 12px; color: var(--text); background: var(--ctl); border: 1px solid var(--ctl-line); border-radius: 3px; }
        .role-chip-item { display: flex; align-items: center; gap: 6px; min-height: 28px; padding: 1px 5px; border: 1px solid var(--ctl-line); border-radius: 3px; background: transparent; color: var(--text); font: inherit; font-size: 12px; text-align: left; cursor: pointer; white-space: nowrap; }
        .role-chip-item:hover, .role-chip-item:focus-visible, .role-chip-item.is-current { background: var(--rest); }
        .role-chip-item kbd { margin-left: auto; font: 12px var(--font-mono); color: var(--muted); }
        .role-chip-item:hover kbd, .role-chip-item:focus-visible kbd, .role-chip-item.is-current kbd { color: inherit; background: transparent; }
        .role-chip-mark { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; border-radius: 3px; font: 600 12px/1 var(--font-mono); color: #000; }
        .role-chip-mark.is-none { border: 1px dashed var(--muted); color: var(--muted); }
        .track-row.drag-over { outline: 2px solid var(--accent); outline-offset: -2px; }

`;
}
