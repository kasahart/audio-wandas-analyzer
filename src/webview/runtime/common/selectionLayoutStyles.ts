/** The folder's panel beside the figures, and the focus rings. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function selectionLayoutStyles(): string {
    return `
        /* ── Directory selection ── */
        #directory-selection-layout {
            display: flex;
            flex-direction: column;
            flex: 1 1 auto;
            min-width: 0;
            min-height: 0;
        }
        #selection-toolbar {
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 6px var(--page-side);
            border-bottom: 1px solid var(--line);
            background: var(--panel);
            flex-wrap: wrap;
            /* Its menu and the switch's reason open over the maximized table under it. */
            position: relative;
            z-index: 55;
        }
        /* Over the maximized table there is no list beside the figures to open. */
        body:has(.entry-screen.is-max:not([hidden])) #selection-list-button { display: none; }
        /* The interpreter is named only when it needs attention; the command palette chooses another any time. */
        #selection-python-environment:not(.is-warning) { display: none; }
        #selection-python-environment {
            margin-left: auto;
            max-width: min(360px, 45vw);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
        }
        #selection-body {
            display: flex;
            position: relative;
            flex-direction: row;
            flex: 1;
            min-height: 0;
        }
        #selection-sidebar {
            display: flex;
            flex-direction: column;
            min-height: 0;
            width: 288px;
            min-width: 240px;
            flex-shrink: 0;
            position: relative;
            background: var(--panel);
        }
        .tree-resizer {
            width: 4px;
            flex-shrink: 0;
            background: var(--line);
            cursor: col-resize;
            transition: background 0.15s;
            position: relative;
        }
        .tree-resizer:hover,
        .tree-resizer.is-dragging {
            background: var(--accent);
        }
        /* The collapse button sits in the panel's own top-right corner, like the spectrum's in its header. */
        #selection-sidebar > .panel-toggle { position: absolute; top: 8px; right: 8px; z-index: 1; }
        #selection-sidebar > .panel-toggle:not(:hover) { background: transparent; }

        #selection-results-pane {
            display: flex;
            flex: 1 1 auto;
            flex-direction: column;
            min-width: 0;
            min-height: 0;
            background:
                radial-gradient(circle at top right, rgba(15,123,108,0.14), transparent 34%),
                linear-gradient(160deg, rgba(255,255,255,0.6), rgba(15,123,108,0.05));
        }
        /* Accessibility: visible focus rings */
        .tb-btn:focus-visible,
        .track-btn:focus-visible {
            outline: 2px solid var(--vscode-focusBorder, #007fd4);
            outline-offset: 2px;
        }
        /* Suppress browser default outline on mouse/touch focus (non-keyboard) */
        .tb-btn:focus:not(:focus-visible),
        .track-btn:focus:not(:focus-visible) {
            outline: none;
        }
`;
}
