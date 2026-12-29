import { escapeHtml, serializeForScript } from '../../shared/utils/webviewEscaping';
import { getStrings, pickLocale } from '../../shared/i18n/strings';
import type { ComparisonState } from '../runtime/common/types';
import { createNonce } from './nonce';
import { TRAVEL_LAYER_CLASS } from '../runtime/arrange/arrangeSwitch';
import { TRACK_NARROW, trackHeaderBeside } from '../runtime/arrange/arrangeGeometry';
import { BOTTOM_CONTROLS_HEIGHT_PX } from '../runtime/common/bottomControls';
import { LINE_GAP_PX, LINE_PX } from '../runtime/entry/entryConditions';
import { THUMB, THUMB_COLUMN_PX } from '../runtime/common/rowThumbs';
import { ENTRY_HEAD_LINE_PX, ENTRY_HEAD_LINES, ENTRY_ROW_HEIGHT } from '../runtime/common/listSizes';
import { DIFF_COLOR, FLAG_COLOR, LIGHT_DIFF_COLOR, LIGHT_FLAG_COLOR, LIGHT_ROLE_COLORS, LIGHT_THEME_BODY_SELECTORS, ROLE_COLORS } from '../../shared/gui/roleColors';
import { DARK_LEVEL_COLORS, LIGHT_LEVEL_COLORS, levelGradient } from '../shell/levelColours';

export interface ComparisonAssets {
    runtimeScriptUri: string;
    hostScriptUri?: string;
    cspSource: string;
    language: string;
    appVersion: string;
    /** The runtime publishes its rendered UI for the tests (the VS Code host in its test mode). */
    testHooks?: boolean;
    /**
     * Names this document in each snapshot it publishes (with testHooks). A panel's html can be replaced while the old
     * document's snapshots are still on their way; the host keeps only the snapshots of the document it rendered last.
     */
    testDocumentId?: string;
}

export function renderComparisonDocument(state: ComparisonState, assets: ComparisonAssets): string {
    const nonce = createNonce();
    const locale = pickLocale(assets.language);
    const strings = getStrings(assets.language);
    return `<!DOCTYPE html>
<html lang="${locale}">
<head>
    <meta charset="UTF-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}' ${assets.cspSource}; media-src ${assets.cspSource} blob:; worker-src 'self'; connect-src 'self';">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>${escapeHtml(strings.panelTitle)}</title>
    <style>${renderComparisonStyles()}</style>
</head>
<body>
    <div id="a11y-announce" role="status" aria-live="polite" aria-atomic="true" style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0"></div>
    <div id="app"></div>
    <footer id="app-footer">
        <div id="hint-footer" aria-hidden="true"></div>
        <span id="task-status" aria-hidden="true" hidden></span>
        <span id="app-version" hidden>v${escapeHtml(assets.appVersion)}</span>
    </footer>
    <script nonce="${nonce}">
        const __AWA_NATIVE_ACQUIRE_VSCODE_API__ = window.acquireVsCodeApi;
        if (__AWA_NATIVE_ACQUIRE_VSCODE_API__) window.acquireVsCodeApi = function() {
            if (!window.__AWA_VSCODE_API__) {
                window.__AWA_VSCODE_API__ = __AWA_NATIVE_ACQUIRE_VSCODE_API__();
            }
            return window.__AWA_VSCODE_API__;
        };
        window.__APP_STATE__ = ${serializeForScript(state)};
        window.__APP_STRINGS__ = ${serializeForScript(strings)};
        window.__APP_LOCALE__ = ${serializeForScript(locale)};${assets.testHooks ? '\n        window.__AWA_TEST_HOOKS__ = true;' : ''}${assets.testHooks && assets.testDocumentId ? `\n        window.__AWA_TEST_DOCUMENT__ = ${serializeForScript(assets.testDocumentId)};` : ''}
    </script>
    ${assets.hostScriptUri ? `<script src="${assets.hostScriptUri}"></script>` : ''}
    <script src="${assets.runtimeScriptUri}"></script>
</body>
</html>`;
}

export function renderComparisonStyles(): string {
    return `
        /* The room at the page's sides (docs/design-spec.md, D02). */
        body { --page-side: 16px; }
        @media (width < 840px) { body { --page-side: 8px; } }
        :root {
            color-scheme: light dark;
            /* Role colours (roleColors.ts): blue base and primary, yellow compare, green Δ, orange failure. */
            --entry-base: ${ROLE_COLORS[0]}; --entry-compare: ${ROLE_COLORS[1]}; --entry-slot-2: ${ROLE_COLORS[2]}; --entry-slot-3: ${ROLE_COLORS[3]}; --entry-delta: ${DIFF_COLOR}; --entry-flag: ${FLAG_COLOR};
            /* The height of the row at the top (file buttons, switch of arrangement), as arrangeSwitch.ts measures it: the maximized table starts under it. */
            --top-row-height: 45px;
            /* The bar of a recording under way, over everything (recordingSession.ts sets it on the page's body). */
            --recording-bar-height: 0px;
            --bottom-controls-height: 0px;
            --font-ui: var(--vscode-font-family, "Aptos", "Segoe UI", sans-serif);
            --font-mono: var(--vscode-editor-font-family, "Cascadia Mono", "SFMono-Regular", Consolas, monospace);
            --surface: #16181c;
            --panel: #1d2025;
            --line: #343942;
            /* The edge of what is pressed or typed in: 3:1 or more on every ground (docs/design-spec.md, D08); --line only parts the page. */
            --edge: #8394a7;
            --focus: var(--vscode-focusBorder, #80caff);
            /* What is pressed has no line of its own (docs/design-spec.md, D08): its words say it, on a quiet ground where it stands by a figure and on none in a bar. High contrast draws the line again. */
            --ctl-line: transparent;
            --foot-height: 28px;
            --text: #edf3fa;
            --muted: #b4c3d3;
            --accent: #08766c;
            /* The accent as words: --accent is a ground for white ones, too dark to be read on a dark panel. */
            --accent-text: #35b39e;
            /* What is written on the accent, and on the ground of a take being recorded: a control that is on. */
            --accent-ink: #ffffff;
            --recording: color-mix(in srgb, var(--vscode-errorForeground, #f14c4c) 75%, #000000);
            --recording-ink: #ffffff;
            --track-bg: #10151c;
            --track-header-bg: #14171c;
        }
        /* The quiet ground under words pointed at, or on without the accent (of the body: it follows the theme's line). */
        body {
            --rest: var(--line);
            --ctl: color-mix(in srgb, var(--text) 9%, transparent);
            --ctl-hover: color-mix(in srgb, var(--text) 16%, transparent);
            /* On: a ground and a line under the words. */
            --on-line: inset 0 -2px 0 var(--accent-text);
        }
        body.vscode-dark, body[data-theme-kind="dark"] {
            --surface: #1e1e1e;
            --panel: #252526;
            --line: #3c3c3c;
            --text: #cccccc;
            --muted: #9a9a9a;
            --accent-text: #35b39e;
            --track-bg: #0b0d10;
            --track-header-bg: #171a1f;
        }
        body.vscode-light, body[data-theme-kind="light"] {
            --surface: #ffffff;
            --panel: #f3f3f3;
            --line: #d4d4d4;
            --edge: #788693;
            --text: #1e1e1e;
            --muted: #5f6772;
            --accent: #006e63;
            --accent-text: #0c6b5e;
            --track-bg: #f5f5f5;
            --track-header-bg: #ebebeb;
        }
        /* The browser version, which has no VS Code theme: the spec's own light colours (D06). Its dark ones are :root's. */
        body[data-theme-kind="light"] {
            --focus: #005db4;
            --text: #192a39;
            --muted: #506274;
            --track-bg: #ffffff;
        }
        /* The light role colours wherever the canvases take them (High Contrast Light too), so one role keeps one colour. */
        ${LIGHT_THEME_BODY_SELECTORS.map(function (selector) { return 'body' + selector; }).join(', ')} {
            --entry-base: ${LIGHT_ROLE_COLORS[0]}; --entry-compare: ${LIGHT_ROLE_COLORS[1]}; --entry-slot-2: ${LIGHT_ROLE_COLORS[2]}; --entry-slot-3: ${LIGHT_ROLE_COLORS[3]}; --entry-delta: ${LIGHT_DIFF_COLOR}; --entry-flag: ${LIGHT_FLAG_COLOR};
        }
        body.vscode-high-contrast,
        body.vscode-high-contrast-light {
            --surface:         var(--vscode-editor-background);
            --panel:           var(--vscode-sideBar-background, var(--vscode-editor-background));
            --line:            var(--vscode-contrastBorder);
            --edge:            var(--vscode-contrastBorder);
            --ctl-line:        var(--vscode-contrastBorder);
            --ctl:             transparent;
            --text:            var(--vscode-editor-foreground);
            --muted:           var(--vscode-descriptionForeground);
            --accent:          var(--vscode-focusBorder);
            --accent-text:     var(--vscode-focusBorder);
            /* The theme picks its bright colours to stand out from its own ground, so that ground is the ink that reads on them (white did not on the dark one's orange). */
            --accent-ink:      var(--surface);
            --recording:       var(--vscode-errorForeground);
            --recording-ink:   var(--surface);
            /* (The line is the contrast border here, as bright as the words: no ground for them.) */
            --rest:            color-mix(in srgb, var(--text) 20%, var(--surface));
            --track-bg:        var(--vscode-editor-background);
            --track-header-bg: var(--vscode-sideBar-background, var(--vscode-editor-background));
        }
        @media (forced-colors: active) {
            :root,
            body,
            body.vscode-dark, body.vscode-light,
            body.vscode-high-contrast, body.vscode-high-contrast-light,
            body[data-theme-kind] {
                --line:            ButtonBorder;
                --edge:            ButtonBorder;
                --ctl-line:        ButtonBorder;
                --ctl:             ButtonFace;
                --focus:           Highlight;
                --text:            ButtonText;
                --muted:           GrayText;
                --surface:         Canvas;
                --panel:           Canvas;
                --track-bg:        Canvas;
                --track-header-bg: Canvas;
                --accent:          Highlight;
                --accent-text:     ButtonText;
                --accent-ink:      HighlightText;
                --rest:            Canvas;
            }
            /* (A shadow is not drawn here: what is on is filled, and the frame outside it is left to the focus.) */
            :is(.tb-btn, .track-btn, .bottom-controls button:not(.bc-play), .entry-screen button)[aria-pressed="true"], .tb-btn.is-active, .entry-screen .entry-ftracks.is-on,
            .step-bar .step-chip.is-current, .entry-more[open] > summary, .role-chip-item.is-current { forced-color-adjust: none; background: Highlight !important; color: HighlightText !important; }
            :is(.tb-btn, .track-btn, .bottom-controls button:not(.bc-play), .entry-screen button)[aria-pressed="true"] *, .step-bar .step-chip.is-current > * { color: HighlightText !important; }
            /* (Words on a ground of the page's own get a backing here that hides them.) */
            :is(.bottom-controls .bc-play, .entry-screen .entry-primary, #empty-state .empty-add, .track-btn.is-playing) { background: ButtonFace !important; color: ButtonText !important; }
            :is(.entry-screen .entry-primary, #empty-state .empty-add):is(:disabled, [aria-disabled="true"]) { color: GrayText !important; }
            .entry-table .entry-row.is-focused { outline: 2px solid Highlight; outline-offset: -2px; }
            /* What says something by its colour keeps it: the level key, the lines' samples. */
            :is(.entry-tiles-key-bar, .pair-legend-swatch, .spectrum-axis-legend-swatch, .entry-dist-swatch) { forced-color-adjust: none; }
            #empty-state .sample-set.is-start { border-left: 4px solid Highlight; }
            /* (A clear border is drawn here, over the tools' frames: the picked tile's name is filled instead.) */
            .entry-tile > .entry-tile-caption { border-bottom-color: Canvas !important; }
            .entry-tile.is-picked > .entry-tile-caption { forced-color-adjust: none; background: Highlight !important; border-bottom-color: Highlight !important; }
            .entry-tile.is-picked > .entry-tile-caption, .entry-tile.is-picked > .entry-tile-caption * { color: HighlightText !important; }
            :is(button, summary, select, input, a, canvas, [tabindex]):focus-visible { outline: 2px solid Highlight !important; outline-offset: 2px !important; }
        }
        body.vscode-high-contrast .tb-btn,
        body.vscode-high-contrast .track-btn,
        body.vscode-high-contrast-light .tb-btn,
        body.vscode-high-contrast-light .track-btn {
            border-color: var(--vscode-contrastBorder) !important;
        }
        /* A quiet ground alone is too little to say "on" where every control has the same bright border: a frame in the words' colour too. */
        body.vscode-high-contrast :is(.entry-more[open] > summary, .role-chip-item.is-current, .bc-role[aria-pressed="true"]) { box-shadow: inset 0 0 0 2px var(--text); }
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { background: var(--surface); color: var(--text); font-family: var(--font-ui); overflow: hidden; height: 100vh; display: flex; flex-direction: column; }

        /* ── Toolbar ── */
        /* The Tracks' and Compare's row of conditions (toolbarHtml.ts, conditionRow.ts): its conditions and readouts, each line ${LINE_PX} px, and the "…" menu at its end. */
        #toolbar {
            display: flex; align-items: flex-start; gap: 8px; padding: 6px var(--page-side);
            background: var(--panel); border-bottom: 1px solid var(--line);
            flex-shrink: 0; overflow: visible; position: relative; z-index: 25;
        }
        .tb-conds { flex: 1 1 auto; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: ${LINE_GAP_PX}px 12px; min-height: ${LINE_PX}px; }
        .tb-cond { flex: none; display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
        .tb-conds > .tb-cond:not(.plot-readout) { height: ${LINE_PX}px; }
        #toolbar .tb-btn, .track-stage-controls > .tb-btn, .stage-conclusion-acts > .tb-btn, .stage-view .tb-btn, .track-stage-gate > .tb-btn { box-sizing: border-box; height: ${LINE_PX}px; padding: 0 10px; border-radius: 6px; font-size: 12px; }
        #toolbar .tb-cond > .tb-btn { padding: 0 8px; }
        /* Only what applies to the arrangement on screen. */
        #toolbar[data-stop="tracks"] [data-cond][data-for]:not([data-for~="tracks"]), #toolbar[data-stop="compare"] [data-cond][data-for]:not([data-for~="compare"]) { display: none; }
        #toolbar .tb-more { flex: none; }
        #toolbar .tb-more > summary { display: inline-flex; align-items: center; justify-content: center; min-width: 28px; padding: 0 6px; font-weight: 700; letter-spacing: 1px; cursor: pointer; }
        /* It holds conditions of this arrangement that the row had no room for. */
        #toolbar .tb-more > summary.is-holding { background: var(--ctl); }
        .tb-menu-over { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
        .tb-menu-over:not(:has(> [data-cond])) { display: none; }
        .tb-menu-popover .tb-menu-over .tb-btn, .tb-menu-popover .tb-menu-line .tb-btn { width: auto; }
        .tb-menu-group { display: flex; flex-direction: column; align-items: stretch; gap: 3px; }
        .tb-menu-head { color: var(--muted); font-size: 12px; }
        .tb-menu-line { display: flex; flex-wrap: wrap; gap: 6px; }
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
        .tb-btn:hover:not(:disabled) { background: var(--ctl-hover); }
        /* In a bar, whose own ground holds them together, buttons have none. */
        #selection-toolbar .tb-btn:not(:hover, .is-warning, .is-recording), #toolbar:not([data-stop="compare"]) .tb-btn:not(:hover, .is-active, [aria-pressed="true"]) { background: transparent; }
        .tb-btn.is-active, .tb-btn[aria-pressed="true"] { background: var(--ctl-hover); color: var(--text); box-shadow: var(--on-line); }
        /* ● Record while a take is open: pressed, in the recording colour, so it does not look ready to start another. */
        .tb-btn.is-recording { background: var(--recording); color: var(--recording-ink); border-color: transparent; }
        .tb-btn:disabled { opacity: 0.4; cursor: not-allowed; }
        .tb-sep { width: 1px; height: 16px; background: var(--line); margin: 0 2px; }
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
        .tb-menu-row { display: flex; align-items: center; gap: 6px; }
        .tb-menu-row .tb-label:first-child { width: 58px; }
        .tb-menu-row .tb-btn { width: auto; }
        .tb-menu-row select {
            flex: 1; min-width: 0; min-height: 28px; font-size: 12px; padding: 2px 4px; border-radius: 3px;
            border: 1px solid var(--edge); background: var(--surface); color: var(--text);
        }
        #cursor-display { font-size: 12px; font-family: var(--font-mono); color: var(--muted); min-width: 80px; }
        /* The plots' readout (R7) keeps its room in the toolbar whether shown or not (hidden only from sight), so a hover
           never wraps the toolbar and moves the plots under the pointer: the toolbar wraps by its basis, never by its
           text, so a long name does not either. Short of room, the name is cut, never the values: its least room holds the
           longest values, a spectrogram cell's ' / 12.345 s / 12.3 kHz / −123.4 dBFS', so they never run past the window. */
        .plot-readout { display: flex; flex: 1 1 36ch; min-width: 36ch; max-width: 100%; height: 16px; line-height: 16px; font-size: 12px; font-family: var(--font-mono); white-space: nowrap; pointer-events: none; }
        .plot-readout[hidden] { visibility: hidden; }
        .plot-readout-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        .plot-readout-values { flex-shrink: 0; white-space: pre; }
        #playback-display { display: none; }

        #app { flex: 1 1 auto; min-height: 0; display: flex; flex-direction: column; }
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
        .entry-more > summary.is-holding { background: var(--ctl); }
        .entry-more-pop { position: absolute; right: 0; top: calc(100% + 2px); z-index: 29; display: flex; flex-direction: column; gap: 8px; padding: 8px; min-width: 220px; max-width: min(360px, calc(100vw - 16px)); max-height: calc(100vh - 140px); overflow-y: auto; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.35); }
        /* Beside the tracks it is no wider than the narrowest panel, so it stays in the window. */
        .entry-screen:not(.is-max) .entry-more-pop { max-width: 224px; }
        .entry-more-over { display: flex; flex-direction: column; align-items: flex-start; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
        .entry-more-over:not(:has(> .entry-cond)) { display: none; }
        .entry-more-over > .entry-chips { display: flex; flex-wrap: wrap; gap: 4px 6px; }
        .entry-more-group { display: flex; flex-direction: column; align-items: stretch; gap: 3px; }
        .entry-more-head { color: var(--muted); font-size: 12px; }
        .entry-more-line { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
        .entry-screen .entry-more-group button { display: inline-flex; align-items: center; text-align: left; white-space: nowrap; }
        #add-menu [data-entry-source] { overflow-wrap: anywhere; white-space: normal; }
        /* In the side panel the bar leaves the panel's own collapse button its corner. */
        .entry-screen:not(.is-max) .entry-bar { padding-right: 40px; }
        /* A file shown as a track: ● in the first column and a bold name; a row and its lane light up together under the mouse. */
        .entry-row.is-shown .entry-name { font-weight: 600; }
        .entry-table col.entry-col-mark-w { width: 28px; }
        .entry-table td.entry-mark, .entry-table th.entry-mark { padding: 0; text-align: center; color: var(--muted); cursor: pointer; }
        .entry-row.is-shown td.entry-mark, .entry-table td.entry-mark:hover { color: var(--text); }
        .entry-row.is-linked td, .track-row.is-linked { background: color-mix(in srgb, var(--text) 8%, transparent); }
        /* The name gives way (ellipsis) so the numbers and the row's buttons always fit the panel. */
        .entry-table td.entry-name { overflow: hidden; text-overflow: ellipsis; }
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
        .entry-main { position: relative; flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
        /* The recordings on their way between two arrangements (arrangeTravel.ts): over the page as far as the bar of controls, taking no input. */
        .${TRAVEL_LAYER_CLASS} { position: fixed; left: 0; top: 0; z-index: 70; pointer-events: none; }
        .entry-table-wrap { position: relative; flex: 1; overflow: auto; min-width: 0; container: entry-table / inline-size; }
        /* A row's small picture (rowThumbs.ts): laid over its column, under the head that stays, and not in the pointer's way.
           Until its picture is drawn a row has a quiet frame in its place. */
        .entry-table col.entry-col-thumb-w { width: ${THUMB_COLUMN_PX}px; }
        .entry-table td.entry-thumb-cell, .entry-table th.entry-thumb-h { padding: 0; }
        .entry-table thead th { z-index: 2; }
        .entry-thumbs { position: absolute; left: 0; top: 0; z-index: 1; pointer-events: none; }
        .entry-thumbs[hidden] { display: none; }
        .entry-thumb { position: absolute; box-sizing: border-box; width: ${THUMB.width}px; height: ${THUMB.height}px; overflow: hidden; border-radius: 2px; }
        .entry-thumb:not(.is-drawn) { border: 1px solid var(--line); opacity: 0.6; }
        .entry-thumb:not(.is-drawn) canvas { visibility: hidden; }
        /* [Table | Tiles]: two presentations of the same rows, switched right above them. */
        .entry-view-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 2px 10px 0; }
        /* The line over the tiles: what the colours mean and the readout. The table has no such line. */
        .entry-screen:not(.is-tiles) .entry-view-row { display: none; }
        /* Beside the tracks the readout has a line of its own under the key: no more room than its line. */
        .entry-screen.is-tiles:not(.is-max) .entry-view-row { row-gap: 0; padding-bottom: 2px; }
        /* A narrow side panel never breaks a switch's words letter by letter: the row wraps instead. */
        .entry-view-switch { display: inline-flex; flex: none; }
        .entry-view-switch > button { white-space: nowrap; }
        /* The tiles' readout keeps its room while the pointer is off the tiles: the row wraps once, not at each hover. */
        .is-tiles .entry-tiles-readout[hidden] { display: flex; visibility: hidden; }
        /* The range buttons hold room for their numbers, so the conditions after them stay where they are when the numbers come (#1039). */
        button.entry-tiles-range[data-axis="x"] { min-width: 8em; }
        button.entry-tiles-range[data-axis="y"] { min-width: 12em; }
        .entry-tiles-key { display: inline-flex; flex-wrap: wrap; gap: 2px 14px; font-size: 12px; color: var(--muted); }
        .entry-tiles-key[hidden], .entry-tiles-ranges[hidden] { display: none; }
        button.entry-tiles-key-item, button.entry-tiles-range { background: none; border: 1px solid var(--ctl-line); border-radius: 3px; padding: 1px 4px; color: var(--muted); font: inherit; font-size: 12px; cursor: pointer; white-space: nowrap; }
        button.entry-tiles-key-item:hover, button.entry-tiles-range:hover, button.entry-tiles-key-item:focus-visible, button.entry-tiles-range:focus-visible { border-color: var(--edge); color: var(--text); }
        .entry-tiles-ranges { display: inline-flex; gap: 4px; }
        .entry-tiles-key-item { display: inline-flex; align-items: center; gap: 5px; white-space: nowrap; }
        /* Waiting, as tall as the key's buttons that take its place. */
        .entry-tiles-key-item[data-tiles-key-waiting] { min-height: 28px; padding: 0 5px; }
        .entry-tiles-key-end { font-variant-numeric: tabular-nums; }
        /* The tiles' palette (shell/levelColours.ts: the theme's level colours), low to high. */
        .entry-tiles-key-bar { width: 72px; height: 8px; border-radius: 2px; border: 1px solid var(--line); background: ${levelGradient(DARK_LEVEL_COLORS)}; }
        ${LIGHT_THEME_BODY_SELECTORS.map(function (selector) { return 'body' + selector + ' .entry-tiles-key-bar'; }).join(', ')} { background: ${levelGradient(LIGHT_LEVEL_COLORS)}; }
        .entry-screen .entry-view-switch button { border-radius: 0; }
        .entry-screen .entry-view-switch button:first-child { border-radius: 4px 0 0 4px; }
        .entry-screen .entry-view-switch button:last-child { border-radius: 0 4px 4px 0; border-left: 0; }
        .entry-screen .entry-view-switch button[aria-pressed="true"] { background: var(--ctl-hover); box-shadow: var(--on-line); }
        .entry-screen.is-tiles .entry-table-wrap { display: none; }
        /* The tiles are as wide as their room and as high as that makes them: the scroll bar has its room always, or its coming would make the tiles lower and take it away again. */
        .entry-tiles { flex: 1 1 0; min-height: 120px; overflow: auto; position: relative; padding: 4px 10px 8px; scrollbar-gutter: stable; }
        .entry-tiles[hidden] { display: none; }
        .entry-tiles-inner { position: relative; }
        .entry-screen.is-max .entry-list-width { display: none; }
        .entry-none { flex: none; display: flex; align-items: center; justify-content: center; gap: 12px; padding: 16px; color: var(--text); font-size: 13px; }
        .entry-none[hidden] { display: none; }
        .entry-tiles-empty { color: var(--muted); padding: 24px 0; text-align: center; }
        .entry-tiles-empty[hidden] { display: none; }
        .entry-tiles-make { flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; padding: 2px 10px; font-size: 12px; color: var(--muted); }
        .entry-tiles-make[hidden], .entry-tiles-make [hidden] { display: none; }
        .entry-tiles-make-state { min-width: 0; overflow-wrap: anywhere; }
        /* Before the count is known the line keeps its height ("…"), so the tiles do not move down when it comes (#1039). */
        .entry-tiles-make-state:empty::before { content: "…"; }
        .entry-tiles-large { flex: none; border-top: 1px solid var(--line); padding: 4px 10px 8px; max-height: 60%; overflow-y: auto; }
        .entry-tiles-large[hidden] { display: none; }
        .entry-tiles-large-head { display: flex; align-items: center; gap: 8px; color: var(--muted); font-size: 12px; }
        .entry-tiles-large-title { flex: 1 1 auto; min-width: 0; }
        button.entry-tiles-large-close { flex: none; }
        button.entry-tiles-large-close { background: none; border: 1px solid var(--ctl-line); border-radius: 3px; color: var(--muted); font: inherit; font-size: 14px; line-height: 1; padding: 1px 6px; cursor: pointer; }
        button.entry-tiles-large-close:hover, button.entry-tiles-large-close:focus-visible { border-color: var(--edge); color: var(--text); }
        .entry-tiles-large-figures { display: flex; gap: 16px; align-items: flex-start; }
        .entry-tiles-large-figures.is-stacked { flex-direction: column; gap: 8px; }
        [data-large-figure] { position: relative; }
        .entry-tiles-large-part { flex: 1 1 0; min-width: 0; }
        .entry-tiles-large-caption { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; padding: 2px 0 2px 56px; }
        /* The base's name in the text colour (the base blue on the dark ground read poorly), its role a blue mark before it. */
        .entry-tiles-large-part.slot-0 .entry-tiles-large-caption::before { content: ''; display: inline-block; width: 8px; height: 8px; margin-right: 6px; border-radius: 2px; background: var(--entry-base); vertical-align: 0; }
        .entry-tiles-large-note { color: var(--muted); font-size: 12px; padding: 24px 0 24px 56px; }
        .entry-tiles-sizes[hidden], .entry-tiles-groups[hidden] { display: none; }
        .entry-tiles-groups { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; white-space: nowrap; }
        .entry-tile-head { position: absolute; left: 0; right: 0; box-sizing: border-box; line-height: 24px; font-size: 12px; font-weight: 600; color: var(--muted); border-bottom: 1px solid var(--line); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .entry-tile { position: absolute; box-sizing: border-box; cursor: pointer; }
        /* Its tools, its name and its value: one line where the tile has the room, two in a small one (tileLayout.ts). */
        .entry-tile.is-one-line { display: flex; flex-wrap: wrap; }
        .entry-tile.is-one-line > .entry-tile-figure { flex: 0 0 100%; }
        .entry-tile.is-one-line > .entry-tile-caption { order: 1; flex: 1 1 0; min-width: 0; margin-left: 0 !important; height: 28px; line-height: 28px; border-bottom: 0; }
        .entry-tile.is-one-line > .entry-tile-tools { flex: none; padding-right: 8px; }
        /* (The line is a shadow: a border would take its height from the tools and cut their frames.) */
        .entry-tile.is-one-line.is-picked > :is(.entry-tile-tools, .entry-tile-caption) { background: var(--ctl); box-shadow: inset 0 -2px 0 var(--text); }
        .entry-tile-figure { position: relative; transform-origin: 0 0; }
        .entry-tile-note { position: absolute; top: 0; right: 0; display: flex; align-items: center; justify-content: center; text-align: center; padding: 0 6px; color: var(--muted); font-size: 12px; border: 1px dashed var(--line); box-sizing: border-box; }
        .entry-tile-note[hidden] { display: none; }
        .entry-tile-caption { display: flex; gap: 6px; height: 20px; line-height: 20px; font-size: 12px; white-space: nowrap; border-bottom: 2px solid transparent; }
        .entry-tile-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        .entry-tile-name.is-split { display: flex; }
        .entry-tile-name-head { min-width: 1.5em; overflow: hidden; text-overflow: ellipsis; }
        .entry-tile-name-tail { flex: none; }
        .entry-tile-value { color: var(--muted); }
        .entry-tile-memo { color: var(--muted); cursor: help; }
        .entry-tile-playing { color: var(--text); font-weight: 600; flex: none; }
        .entry-tile-playing::before { content: '▶ '; }
        .entry-tile-caption .entry-badge { align-self: center; }
        /* ☑, role and ▶ under every tile's name; what is used less on the picked one, as far as there is room. */
        .entry-tile-tools { display: flex; flex-wrap: wrap; gap: 0 2px; height: 28px; overflow: hidden; align-items: center; white-space: nowrap; }
        .entry-tile-tools > .entry-lead { margin-left: 0; }
        .entry-screen .entry-tile-tools > .entry-rbtn-mark { margin-left: -7px; font-size: 16px; }
        .entry-tile:not(.is-picked) .entry-tile-tools > :is([data-action="entry-row-memo"].is-hover, [data-action="entry-row-exclude"]) { display: none; }
        .entry-tiles:focus { outline: none; }
        .entry-tiles:focus-visible .entry-tile.is-picked .entry-tile-figure { outline: 2px solid var(--text); outline-offset: 1px; }
        .entry-tile.is-playing .entry-tile-figure { outline: 3px solid var(--accent); outline-offset: 0; }
        /* Picked with the keys on the tiles and playing: both are seen, the picked tile's outline around the playing one's. */
        .entry-tiles:focus-visible .entry-tile.is-picked.is-playing .entry-tile-figure { outline: 3px solid var(--accent); outline-offset: 0; box-shadow: 0 0 0 5px var(--text); }
        .entry-tile.is-picked .entry-tile-caption { border-bottom-color: var(--text); font-weight: 600; }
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
        .entry-dist-empty { display: grid; place-items: center; min-height: 120px; color: var(--muted); text-align: center; padding: 8px; }
        .entry-dist-empty[hidden] { display: none; }
        /* While a comparison is open the distribution folds into a low strip above the table, with a way back. */
        .entry-screen.is-dist-strip .entry-dist { flex: none; padding: 4px 10px 2px; border-bottom: 1px solid var(--line); background: var(--panel); }
        .entry-screen.is-dist-strip .entry-dist-empty { min-height: 0; padding: 2px; }
        /* Above the table its head is one line of one height, so the table under it does not move as values arrive (#781). */
        .entry-screen.is-dist-strip .entry-dist-head { flex-wrap: nowrap; height: 24px; min-height: 0; overflow: hidden; }
        .entry-screen.is-dist-strip .entry-dist-n { flex: 0 1 auto; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .entry-screen.is-dist-strip .entry-dist-legend { flex: none; flex-wrap: nowrap; white-space: nowrap; }
        /* A held slot's Δ spectrum takes the distribution's frame while it is held, so nothing else moves. */
        .entry-table { border-collapse: collapse; width: 100%; outline: 1px solid transparent; outline-offset: -1px; }
        .entry-table th { position: sticky; top: 0; background: var(--panel); text-align: left; font-weight: 600; padding: 4px 8px; border-bottom: 1px solid var(--line); white-space: nowrap; }
        .entry-table td { padding: 3px 8px; border-bottom: 1px solid color-mix(in srgb, var(--line) 45%, transparent); white-space: nowrap; }
        .entry-table .entry-num { text-align: right; font-family: var(--font-mono); font-variant-numeric: tabular-nums; }
        .entry-row { cursor: pointer; }
        /* Focus is not a role, so it is drawn without a role's colour. */
        .entry-row.is-focused { background: color-mix(in srgb, var(--text) 10%, transparent); box-shadow: inset 2px 0 0 var(--text); }
        .entry-badge { display: inline-block; min-width: 16px; border: 1px solid var(--muted); border-radius: 3px; font-size: 12px; text-align: center; }
        /* The role's colour is the badge's ground, its number black on it, as on the role's chip beside a track. */
        .entry-badge.entry-slot-0 { border-color: transparent; background: var(--entry-base); color: #000; font-weight: 700; }
        .entry-badge.entry-slot-1 { border-color: transparent; background: var(--entry-compare); color: #000; font-weight: 700; }
        .entry-badge.entry-slot-2 { border-color: transparent; background: var(--entry-slot-2); color: #000; font-weight: 700; }
        .entry-badge.entry-slot-3 { border-color: transparent; background: var(--entry-slot-3); color: #000; font-weight: 700; }
        /* The dataset table: four fixed columns (nothing scrolls sideways); a row's tools right after its name. */
        .entry-table { table-layout: fixed; }
        /* The name takes the width the other columns leave (the filler at the right end then takes none). */
        .entry-table col.entry-col-name-w { width: auto; }
        .entry-table col.entry-col-fill-w { width: 0; }
        .entry-row > td:last-child:empty, .entry-table thead th:last-child:empty { padding: 0; }
        .entry-table col.entry-col-ch-w { width: 5.2em; }
        .entry-table col.entry-col-group-w { width: 8em; }
        /* Wide enough that the usual value names ("Leq A-weighted, uncalibrated [dB SPL re 20 µPa]", "1 kHz 帯 未校正 [dB SPL re 20 µPa]") take at most the head's ENTRY_HEAD_LINES lines. */
        .entry-table col.entry-col-duration-w { width: 9.7em; }
        .entry-table col.entry-col-fs-w { width: 7.6em; }
        .entry-table col.entry-col-calibration-w { width: 8.4em; }
        .entry-col-info { color: var(--muted); white-space: nowrap; }
        .entry-table col.entry-col-value-w { width: 11.5em; }
        .entry-table col.entry-col-reason-w { width: 7em; }
        /* Beside the tracks the table is for finding a file: its name and the value picked (a CSV's score); the file's own numbers show over the whole window. */
        .entry-screen:not(.is-max) .entry-table :is(col.entry-col-info-w, .entry-col-info) { display: none; }
        /* A narrow window shows the same columns: with the file's own numbers beside a value and a group, its name had no width left. */
        @media (max-width: 760px) {
            .entry-screen.is-max .entry-table :is(col.entry-col-info-w, .entry-col-info) { display: none; }
            .entry-screen.is-max .entry-table col.entry-col-value-w { width: 6.5em; }
            .entry-screen.is-max .entry-table col.entry-col-group-w { width: 5.2em; }
            .entry-screen.is-max .entry-table td.entry-name { padding-right: 2px; }
            .entry-screen.is-max .entry-ncell { gap: 0; }
            .entry-screen.is-max .entry-table col.entry-col-ch-w { width: 2.8em; }
            .entry-screen.is-max th[data-column="ch"] .entry-fbtn:not(.is-on) { display: none; }
        }
        /* The name's column has what the others leave, so they give way by the width of the table's own box, not of the window: beside
           the distribution a window of 970–1150 px left it nothing. First the wide columns narrow, then the file's own numbers go. */
        @container entry-table (max-width: 1000px) {
            .entry-screen.is-max .entry-table col.entry-col-value-w { width: 6.5em; }
            .entry-screen.is-max .entry-table col.entry-col-group-w { width: 5.2em; }
        }
        @container entry-table (max-width: 880px) {
            .entry-screen.is-max .entry-table:has(:is(col.entry-col-value-w, col.entry-col-group-w)) :is(col.entry-col-info-w, .entry-col-info) { display: none; }
        }
        @container entry-table (max-width: 680px) {
            .entry-screen.is-max .entry-table :is(col.entry-col-info-w, .entry-col-info) { display: none; }
        }
        /* The name keeps the room of a short file name beside ▶ and the role of the row under the mouse. */
        .entry-screen:not(.is-max) .entry-table col.entry-col-value-w { width: 6.5em; }
        .entry-screen:not(.is-max) .entry-table td.entry-name { padding-right: 2px; }
        .entry-screen:not(.is-max) .entry-ncell { gap: 0; }
        /* The channel is a digit or two there, and the value's name needs the width of its numbers: a ▾ would take the room of either (＋ in the conditions filters by them). */
        .entry-screen:not(.is-max) .entry-table col.entry-col-ch-w { width: 2.8em; }
        .entry-screen:not(.is-max) th.entry-num .entry-fbtn:not(.is-on), .entry-screen:not(.is-max) th[data-column="ch"] .entry-fbtn:not(.is-on) { display: none; }
        .entry-screen:not(.is-max) th.entry-num .entry-th-label { display: block; white-space: nowrap; }
        .entry-screen:not(.is-max) .entry-table col.entry-col-group-w { width: 5.2em; }
        /* A row's height and the head's are set before any value arrives and never change (#781, ENTRY_ROW_HEIGHT and
           ENTRY_HEAD_LINES in listSizes.ts): nothing in a row is taller than it, so the rows under the pointer stay put. */
        .entry-table tr.entry-row { height: ${ENTRY_ROW_HEIGHT}px; }
        /* Its head's lines plus its padding and half its collapsed border; beside the tracks the value column is not shown and the head is one row. */
        .entry-screen.is-max .entry-table thead tr { height: ${ENTRY_HEAD_LINES * ENTRY_HEAD_LINE_PX + 5}px; }
        .entry-screen:not(.is-max) .entry-table thead tr { height: ${ENTRY_ROW_HEIGHT}px; }
        .entry-table td { padding: 0 8px; overflow: hidden; text-overflow: ellipsis; }
        .entry-table th { padding: 0 4px 0 8px; line-height: ${ENTRY_HEAD_LINE_PX}px; vertical-align: bottom; }
        .entry-th { display: inline-flex; align-items: center; gap: 2px; max-width: 100%; }
        th.entry-num .entry-th { justify-content: flex-end; width: 100%; }
        .entry-th-label { overflow: hidden; text-overflow: ellipsis; }
        .entry-screen .entry-table button.entry-th-label { min-height: 28px; min-width: 28px; padding: 0; border: 0; background: none; color: inherit; font: inherit; text-align: inherit; line-height: inherit; cursor: pointer; }
        .entry-screen .entry-table button.entry-th-label:hover { text-decoration: underline; }
        /* The value's name and unit wrap between words rather than being cut: "A特性" stays whole; only a word wider than the column breaks, at its edge.
           It has the head's ENTRY_HEAD_LINES lines; a longer name is clamped there, and its hint is the whole name. */
        .entry-table th.entry-num { white-space: normal; }
        th.entry-num .entry-th-label { min-width: 0; word-break: keep-all; overflow-wrap: break-word; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: ${ENTRY_HEAD_LINES}; overflow: hidden; }
        /* The ▾ and the place it keeps while the value is not computed are one size, so the name wraps the same either way:
           the place holds an unseen ▾ in the ▾'s own font and padding. Neither is wider than its glyph, so a short head
           ("ch" in its narrow column) keeps the room it had in every font. */
        .entry-screen .entry-table .entry-fbtn, .entry-table .entry-fbtn-slot { flex: none; box-sizing: border-box; min-width: 28px; min-height: 0; height: 28px; padding: 0 3px; border: 0; font-size: 12px; line-height: 28px; }
        .entry-table .entry-fbtn-slot { visibility: hidden; }
        .entry-table .entry-fbtn-slot::before { content: '▾'; }
        .entry-th-count { color: var(--muted); font-weight: normal; }
        /* A narrow window: under the name, whole, not cut beside it. */
        @media (max-width: 480px) { .entry-th-count { display: block; } }
        .entry-screen .entry-fbtn { border: 0; padding: 0 3px; color: var(--muted); }
        .entry-screen .entry-fbtn:hover:not(:disabled) { color: var(--text); background: var(--rest); }
        .entry-screen .entry-fbtn.is-on { color: var(--panel); background: var(--text); }
        .entry-screen .entry-fbtn:disabled { opacity: 0.4; cursor: default; }
        .entry-ncell { display: flex; align-items: center; gap: 6px; min-width: 0; }
        .entry-nm { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
        /* The name gives way in its middle: the head takes the ellipsis, the end (…run009.wav) stays in sight. */
        .entry-nm.is-split { display: inline-flex; }
        .entry-nm-head { overflow: hidden; text-overflow: ellipsis; min-width: 1.5em; }
        .entry-nm-tail { flex: none; }
        .entry-nm-full { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
        /* The tools follow the name; 除外 stands apart at the cell's right end, so a press meant for the row does not take it out. */
        .entry-rowtools { display: inline-flex; gap: 1px; flex: 1 0 auto; }
        .entry-rbtn-exclude { margin-left: auto; }
        .entry-undo { position: absolute; left: 8px; right: 8px; bottom: 8px; z-index: 5; width: fit-content; max-width: calc(100% - 16px); margin: 0 auto; display: flex; align-items: center; gap: 10px; padding: 4px 6px 4px 12px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); box-shadow: 0 2px 10px rgba(0, 0, 0, 0.4); }
        .entry-undo[hidden] { display: none; }
        .entry-undo-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .entry-undo > button { flex: none; }
        .entry-screen .entry-rbtn { min-width: 28px; min-height: 0; height: 28px; padding: 0 4px; border-color: var(--ctl-line); font-family: var(--font-mono); font-size: 12px; line-height: 1; }
        .entry-screen .entry-rbtn-exclude { font-family: var(--font-ui); }
        /* Beside the tracks the tools stand close, so the name of the row under the mouse can still be read. */
        .entry-screen:not(.is-max) .entry-rowtools { gap: 0; }
        .entry-screen:not(.is-max) .entry-rbtn { padding: 0 1px; }
        /* Its memo (until there is one) and taking it out are in the 0–3 menu there (slotMenuHtml). */
        .entry-screen:not(.is-max) .entry-rowtools > :is([data-action="entry-row-memo"].is-hover, [data-action="entry-row-exclude"]) { display: none !important; }
        .entry-screen .entry-rbtn:hover { background: var(--ctl-hover); }
        /* A row's hidden tools take no room at any width, so its name has it: they left "fan-01.wav" to "fan-12.wav" all reading "f…". */
        .entry-screen .entry-row:not(:hover):not(.is-focused) .entry-rbtn.is-hover { display: none; }
        /* The selected row looks like the others: its tools come under the mouse, yet stay in Tab's reach and show while one has the keyboard. */
        .entry-screen .entry-row.is-focused:not(:hover) .entry-rowtools:not(:focus-within) .entry-rbtn.is-hover { position: absolute; width: 1px; min-width: 0; height: 1px; padding: 0; border: 0; overflow: hidden; clip-path: inset(50%); }
        /* Over a narrow window the row under the mouse keeps its name too: the memo and Exclude are in the 0–3 menu. */
        @media (max-width: 760px) {
            .entry-screen .entry-rowtools { gap: 0; }
            .entry-screen .entry-rbtn { padding: 0 1px; }
            .entry-screen .entry-rowtools > :is([data-action="entry-row-memo"].is-hover, [data-action="entry-row-exclude"]) { display: none !important; }
        }
        /* What leads a name (its role and ▶) is always there, quiet where it says nothing yet: a role nobody gave, a ▶ not playing. */
        .entry-lead { display: inline-flex; flex: none; margin-left: -8px; }
        .entry-screen .entry-rbtn-slot, .entry-screen .entry-rbtn-play, .entry-screen .entry-rbtn-mark { padding: 0; color: var(--muted); }
        .entry-screen .entry-rbtn-play.is-on, .entry-screen .entry-rbtn-mark.is-on, .entry-row:is(:hover, .is-focused) .entry-lead > .entry-rbtn, .entry-tile:is(:hover, .is-picked) .entry-lead > .entry-rbtn { color: var(--text); }
        .entry-col-ch.is-single { color: var(--muted); }
        .entry-row.is-stale td:not(.entry-name) { color: var(--muted); }
        .entry-row.is-excluded .entry-nm { color: var(--muted); }
        .entry-why { color: var(--entry-flag); }
        .entry-why-detail { color: var(--muted); }
        .entry-spacer-row, .entry-spacer-row td { border: 0; padding: 0; }
        .entry-pick { display: inline-flex; align-items: center; gap: 4px; color: var(--muted); }
        .entry-pick[hidden] { display: none; }
        .entry-pick select { color: var(--text); max-width: 14em; }
        .entry-pick select[data-action="entry-base"] { max-width: 18em; }
        /* Reading the headers says so over the foot of the list, so nothing moves as it comes and goes (#781); above Undo while that is there. */
        .entry-probe { position: absolute; left: 8px; bottom: 8px; z-index: 5; display: flex; align-items: center; gap: 6px; padding: 4px 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 4px; }
        .entry-probe:empty { display: none; }
        .entry-main:has(.entry-undo:not([hidden])) ~ .entry-probe { bottom: 48px; }
        /* The last rows can be scrolled out from under it. */
        .entry-main:has(~ .entry-probe:not(:empty)) :is(.entry-table-wrap, .entry-tiles) { padding-bottom: 48px; }
        /* In the row the filters are the row's own items (each chip wraps as one); in the menu they are a block. */
        .entry-cond-items > .entry-chips { display: contents; }
        .entry-chips:empty { display: none; }
        .entry-fchip { display: inline-flex; align-items: center; gap: 2px; border: 1px solid var(--ctl-line); background: var(--ctl); border-radius: 12px; padding: 0 2px 0 8px; font-family: var(--font-mono); }
        .entry-screen .entry-fchip button { border: 0; padding: 0 4px; max-width: 26em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .entry-screen .entry-fadd { color: var(--muted); }
        .entry-screen .entry-ftracks { color: var(--muted); }
        .entry-screen .entry-ftracks.is-on { background: var(--ctl-hover); box-shadow: var(--on-line); color: var(--text); }
        .entry-table .entry-mark-all { min-height: 28px; font: inherit; color: inherit; background: none; border: 0; padding: 0; width: 100%; cursor: pointer; }
        .entry-table th.entry-mark.is-some, .entry-table th.entry-mark.is-all, .entry-table .entry-mark-all:hover { color: var(--text); }
        .entry-screen .entry-tracks-confirm { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
        .entry-screen .entry-tracks-confirm .is-primary { border-color: var(--text); font-weight: 600; }
        .entry-pop { position: absolute; z-index: 30; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.45); padding: 8px; }
        .entry-fpop, .entry-slotmenu, .entry-memo { display: grid; gap: 4px; width: 280px; }
        .entry-slotmenu { width: 190px; }
        .entry-screen .entry-mi { display: flex; align-items: center; gap: 8px; border: 1px solid var(--ctl-line); text-align: left; padding: 2px 5px; }
        .entry-screen .entry-mi:hover:not(:disabled) { background: var(--surface); }
        .entry-screen .entry-mi:disabled { color: var(--muted); cursor: default; }
        .entry-mi-ic { width: 18px; font-family: var(--font-mono); font-size: 12px; color: var(--muted); }
        .entry-mi kbd { margin-left: auto; }
        /* Another thing than the role: a line between them. */
        .entry-screen .entry-mi-apart { border-top: 1px solid var(--line); border-radius: 0; margin-top: 4px; padding-top: 7px; }
        .entry-pop hr { border: 0; border-top: 1px solid var(--line); margin: 2px 0; width: 100%; }
        .entry-pop input[type=search], .entry-pop input[type=number], .entry-pop textarea { font: inherit; color: var(--text); background: var(--surface); border: 1px solid var(--edge); border-radius: 4px; padding: 2px 6px; }
        .entry-pop textarea { min-height: 64px; resize: vertical; }
        .entry-frange { display: flex; align-items: center; gap: 6px; }
        .entry-frange input { width: 7em; }
        .entry-fpop-label { color: var(--muted); }
        .entry-flist { height: 170px; overflow-y: auto; border: 1px solid var(--line); border-radius: 4px; padding: 4px; }
        .entry-ck { display: flex; align-items: center; gap: 6px; height: 28px; white-space: nowrap; cursor: pointer; }
        .entry-ck-v { overflow: hidden; text-overflow: ellipsis; min-width: 0; }
        .entry-ck-n { margin-left: auto; color: var(--muted); font-family: var(--font-mono); font-size: 12px; }
        .entry-ck-more { color: var(--muted); font-size: 12px; padding: 4px 2px; }
        .entry-fpop-bar { display: flex; justify-content: flex-end; gap: 6px; margin-top: 4px; }
        /* Step bar: the scan Recipe's chips; red = a step left out for invalid settings. */
        .step-bar { position: relative; display: flex; flex-wrap: wrap; align-items: center; gap: 4px; padding: 4px 10px; border-bottom: 1px solid var(--line); background: var(--panel); font-size: 12px; }
        .step-field.is-invalid input, .step-field.is-invalid select { border-color: var(--entry-flag) !important; color: var(--entry-flag); }
        /* A condition column that groups the rows reads as checked. */
        .step-form { position: absolute; top: 100%; left: 10px; z-index: 3; display: grid; gap: 6px; padding: 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 4px 16px rgba(0,0,0,0.35); }
        .step-field.is-invalid { color: var(--entry-flag); }
        .step-form [data-action="step-apply"]:disabled { opacity: 0.4; cursor: not-allowed; }
        .step-field input, .step-field select { box-sizing: border-box; min-height: 28px; width: 90px; font: inherit; color: inherit; background: var(--surface); border: 1px solid var(--edge); border-radius: 3px; }
        .step-field input[type="checkbox"] { width: auto; min-height: 0; }
        .step-field { display: flex; align-items: center; gap: 8px; min-height: 28px; }
        .step-field > :is(input, select) { margin-left: auto; }
        .step-form summary { min-height: 28px; line-height: 28px; cursor: pointer; }
        .step-menu [data-step-menu-filter] { box-sizing: border-box; min-height: 28px; }
        .step-field input::placeholder { color: var(--muted); }
        /* A value other than wandas' default: its name in bold (colour is the recordings' roles). */
        .step-field.is-changed { font-weight: 600; }
        .step-field-name { font: 12px var(--font-mono); color: var(--muted); }
        .step-more { display: grid; gap: 6px; }
        .step-more > summary { cursor: pointer; color: var(--muted); max-width: 340px; }
        /* A refused key or a new card lights up once. */
        @keyframes awa-flash { 0%, 60% { box-shadow: 0 0 0 2px var(--entry-flag); } 100% { box-shadow: none; } }
        /* 0.9 s: entryRuntime's FLASH_MS, which lights a row's button again where it was when the rows are drawn again. */
        .is-flash { animation: awa-flash 0.9s ease-out; }
        .screen-help { position: fixed; inset: 0; z-index: 80; display: flex; align-items: center; justify-content: center; background: rgba(0,0,0,0.45); font-family: var(--font-ui); font-size: 12px; color: var(--text); }
        .screen-help[hidden] { display: none; }
        .screen-help-box { max-width: min(900px, 94vw); max-height: 88vh; overflow: auto; background: var(--panel); border: 1px solid var(--line); border-radius: 8px; padding: 16px 20px; box-shadow: 0 4px 24px rgba(0,0,0,0.4); }
        .screen-help-head { display: flex; justify-content: space-between; align-items: center; gap: 16px; margin-bottom: 10px; }
        .screen-help-head > [data-screen-help-version] { margin-right: auto; color: var(--muted); font-family: var(--font-mono); font-size: 12px; }
        .screen-help-flow { margin: 0 0 14px; padding-left: 20px; font-size: 13px; line-height: 1.6; }
        .screen-help-reading { margin: 0 0 14px; }
        .screen-help-reading ul { margin: 0; padding-left: 20px; line-height: 1.6; }
        .screen-help-tables { display: flex; flex-wrap: wrap; gap: 24px; }
        .screen-help table { border-collapse: collapse; }
        .screen-help th { text-align: left; padding: 2px 12px 2px 0; font-family: var(--font-mono); font-weight: normal; white-space: nowrap; color: var(--accent-text); }
        .screen-help td { padding: 2px 0; }
        .screen-help section { flex: 1 1 300px; }
        .screen-help h3 { margin: 0 0 4px; font-size: 12px; color: var(--muted); }
        .screen-help section[aria-current] h3 { color: var(--text); }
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
        .compare-play:hover, .compare-legend .compare-play:hover { background: var(--ctl-hover); }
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
        .stage-steps-fold { display: inline-flex; align-items: center; gap: 6px; max-width: min(44ch, 60%); }
        @media (max-width: 1100px) { .stage-steps-fold { max-width: min(28ch, 60%); } }
        .stage-steps-fold > [data-stage-steps-said] { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .stage-steps-mark::before { content: '▾'; }
        .stage-steps-fold[aria-expanded="true"] > .stage-steps-mark::before { content: '▴'; }
        .stage-view, .stage-view-choices { display: contents; }
        .stage-view-open { display: none; }
        .track-stage-panel { display: flex; flex-direction: column; flex: 1 1 auto; min-height: 220px; margin: 0 var(--page-side) 4px; position: relative; }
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
            .track-stage-stack .track-stage-lanes-row > .plot-readout { min-width: 0; }
            .track-stage-stack .track-stage-lanes-row > .plot-readout[hidden] { flex: 0 0 0; }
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
            .stage-view-open[aria-expanded="true"] + .stage-view-choices { display: flex; flex-direction: column; align-items: stretch; gap: 4px; position: absolute; z-index: 30; left: 0; top: calc(100% + 4px); padding: 8px; border: 1px solid var(--line); border-radius: 6px; background: var(--panel); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.35); white-space: nowrap; }
        }
        @media (width < 560px) {
            .track-stage .compare-legend-item > .compare-value { display: none; }
            .track-stage .compare-legend { gap: 2px 8px; padding: 2px 4px; }
            .track-stage-stack-missing { flex-wrap: nowrap; padding: 2px 4px 0; }
            .track-stage-stack-row { padding: 2px 4px 0; }
            /* One line of choices: the steps' button without the steps (they are in its bar), and the lanes' choice in short. */
            .track-stage-controls .label-more { display: none; }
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
        .stage-conclusion { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 16px; flex: none; margin: 0; padding: 10px var(--page-side) 2px; }
        .stage-conclusion[hidden]:not(.is-kept) { display: none; }
        .stage-conclusion.is-kept { visibility: hidden; }
        .stage-conclusion-words { flex: 1 1 36ch; min-width: min(36ch, 100%); }
        .stage-conclusion-words > p { margin: 0; overflow: hidden; }
        /* One line, in which only the recordings' names give way: the numbers are never cut. */
        .stage-conclusion-say { display: flex; height: 30px; font-size: 20px; line-height: 27px; white-space: pre; }
        /* A page less wide: the names whole before the size of the words. */
        @media (width < 1360px) { .stage-conclusion-say { font-size: 17px; } }
        @media (width < 1000px) { .stage-conclusion-say { font-size: 16px; } }
        .stage-conclusion-say > * { flex: none; }
        .stage-conclusion-note { height: 1.5em; font-size: 12px; line-height: 1.5; color: var(--muted); text-overflow: ellipsis; white-space: nowrap; }
        /* The sentence has said it: the Δ as the Figure words it stands only where no sentence can be made. */
        .stage-conclusion:has([data-stage-conclusion]:not(:empty)) [data-stage-figure-headline] { display: none; }
        /* Each recording's name over a line in its role's colour, as in the table and the legend. */
        .stage-conclusion-say > .stage-conclusion-name { display: flex; flex: 0 1 auto; min-width: 3ch; overflow: hidden; }
        /* A long name's end tells it from its neighbours: its head gives way first. */
        .stage-conclusion-head, .stage-conclusion-tail { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        .stage-conclusion-tail { flex: none; max-width: 100%; }
        .stage-conclusion-name[data-slot="0"] { box-shadow: inset 0 -3px 0 var(--entry-base); }
        .stage-conclusion-name[data-slot="1"] { box-shadow: inset 0 -3px 0 var(--entry-compare); }
        .stage-conclusion-name[data-slot="2"] { box-shadow: inset 0 -3px 0 var(--entry-slot-2); }
        .stage-conclusion-name[data-slot="3"] { box-shadow: inset 0 -3px 0 var(--entry-slot-3); }
        .stage-conclusion-acts { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; font-size: 12px; }
        .stage-conclusion-acts > [hidden] { display: none; }
        /* A page less wide: the names take the room of the words before ▶, which the buttons say themselves. */
        @media (width < 1000px) { .stage-conclusion-acts > [data-stage-conclusion-listen] { display: none; } }
        /* On a narrow page the figures keep their room (design-spec.md D03): a line for each part. */
        @media (max-width: ${TRACK_NARROW.width}px) {
            .stage-conclusion { gap: 0; padding: 0 var(--page-side); }
            .stage-conclusion-say { height: 20px; font-size: 13px; line-height: 20px; }
            /* No room for two long names: the recordings by their roles, whose names the legend under it says. */
            .stage-conclusion-name:has(> .stage-conclusion-head)::before { content: attr(data-role); }
            .stage-conclusion-name:has(> .stage-conclusion-head) > span { display: none; }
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
        /* ── The step bar as the 手順バー prototype: "Steps", the input, round chips joined by →, a dot per Frame kind ── */
        .step-bar { --step-accent: var(--text); --step-err: #ef6b6b; --kind-channel: var(--muted); --kind-spectrogram: var(--muted); --kind-spectrum: var(--muted); --kind-other: var(--muted); }
        /* One row at any width: what does not fit is behind "Steps: N" (stepBar.ts, fit), and the recipe's name is cut last. */
        .step-bar .step-row { flex-wrap: nowrap; gap: 4px; align-items: center; min-width: 0; }
        .step-bar .step-row > * { flex: none; }
        .step-bar .step-row > .step-preset { flex: 0 1 auto; min-width: 7em; }
        .step-preset-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        .step-chip-text { min-width: 0; overflow: hidden; text-overflow: ellipsis; }
        /* The step on screen alone: the recipe's button is its first word, and adding a step is in the list and in the step's …. */
        .step-bar .step-row[data-short="one"] > .step-preset { flex: none; min-width: 0; margin: 0; }
        .step-row[data-short="one"] > .step-preset::before { content: attr(data-brief); }
        .step-row[data-short="one"] > .step-preset > .step-preset-label, .step-row[data-short="one"] > .step-end { display: none; }
        .step-row[data-short="one"] > .step-history { margin: 0; padding: 0; border: 0; }
        .step-bar .step-row[data-short="one"] > .step-chip.is-current { flex: 0 1 auto; min-width: 0; }
        .step-row[data-short="one"] > .step-chip.is-current > .step-body { min-width: 28px; }
        .step-row[data-short="one"] > .step-chip.is-current > .step-gear { flex: none; }
        .step-row:not([data-short="pair"]):not([data-short="one"]) > .step-list { display: none; }
        .step-row[data-short="pair"] > .step-chip:not(.is-current):not(.is-before), .step-row[data-short="one"] > .step-chip:not(.is-current),
        .step-row[data-short="pair"] > .step-arrow:has(+ .step-chip:not(.is-current):not(.is-before)), .step-row[data-short="one"] > .step-arrow { display: none; }
        .step-bar .step-list { display: inline-flex; align-items: center; gap: 4px; white-space: nowrap; }
        .step-menu.step-list-menu { width: auto; min-width: 200px; gap: 2px; overflow: auto; }
        .step-list-item { display: flex; align-items: stretch; gap: 4px; }
        .step-bar .step-list-body { flex: 1 1 auto; text-align: left; border-color: transparent; background: transparent; white-space: nowrap; }
        .step-bar .step-list-body[aria-current] { border-color: var(--text); font-weight: 600; }
        .step-bar .step-list-item > .step-gear { display: inline-flex; align-items: center; justify-content: center; width: 32px; padding: 0; border-color: transparent; background: transparent; }
        .step-icon.step-dots { fill: var(--text); stroke: none; }
        /* What is done to a step besides its settings (stepForm.ts, toolsHtml). */
        .step-form-tools { display: flex; flex-wrap: wrap; gap: 4px; max-width: 320px; padding-top: 6px; border-top: 1px solid var(--line); }
        .step-label { color: var(--muted); font-size: 12px; letter-spacing: 0.06em; margin-right: 6px; }
        .step-arrow { color: var(--muted); font-size: 12px; padding: 0 1px; user-select: none; }
        .step-input, .step-bar .step-chip { position: relative; display: inline-flex; align-items: center; gap: 4px; height: 32px; box-sizing: border-box; padding: 0 12px; border-radius: 16px; border: 1px solid var(--chip-line); background: var(--chip-bg); color: var(--text); font-size: 12px; white-space: nowrap; overflow: visible; transition: opacity 0.12s, background 0.12s, border-color 0.12s; }
        .step-bar .step-chip:hover { background: var(--ctl-hover); }
        .entry-screen .step-bar .step-chip > button, .step-bar.track-stage-bar .step-chip > button { min-height: 0; height: 100%; min-width: 0; padding: 0; border: 0; border-radius: 0; background: transparent; }
        .entry-screen .step-bar .step-chip > button.step-body:hover, .step-bar.track-stage-bar .step-chip > button.step-body:hover { background: transparent; }
        .step-bar .step-chip > .step-body { gap: 6px; }
        .step-dot { width: 7px; height: 7px; border-radius: 50%; flex: none; background: var(--kind-other); }
        .step-dot[data-kind="ChannelFrame"] { background: var(--kind-channel); }
        .step-dot[data-kind="SpectrogramFrame"], .step-dot[data-kind="CepstrogramFrame"], .step-dot[data-kind="RoughnessFrame"] { background: var(--kind-spectrogram); border-radius: 1px; }
        /* Colour belongs to the roles (base, slots): a Frame's kind is told by the dot's shape (time ●, image ■, spectrum ◆). */
        .step-dot[data-kind="SpectralFrame"], .step-dot[data-kind="NOctFrame"] { background: var(--kind-spectrum); border-radius: 1px; transform: rotate(45deg) scale(0.85); }
        .step-dot[data-kind=""] { background: var(--step-err); }
        /* The stage on screen: a soft fill, a double border, and its ⚙ inside the chip. */
        .step-bar .step-chip.is-current { background: color-mix(in srgb, var(--step-accent) 24%, transparent); font-weight: 600; box-shadow: inset 0 -2px 0 var(--step-accent); }
        .step-bar .step-chip.is-after { opacity: 0.6; }
        /* A step that cannot run stays in place: dashed in the warning colour (not a role colour), muted, its dot a ⚠. */
        .step-bar .step-chip.is-invalid { border: 1px dashed var(--entry-flag); background: transparent; color: var(--text); }
        .step-bar .step-chip.is-invalid > .step-body { color: var(--muted); }
        .step-bar .step-dot[data-kind=""] { width: auto; height: auto; border-radius: 0; background: none; color: var(--entry-flag); font-size: 12px; line-height: 1; }
        .step-bar .step-dot[data-kind=""]::before { content: '⚠'; }
        .step-bar .step-chip.is-invalid .step-icon { stroke: var(--step-err); }
        .step-bar .step-chip.is-differs { border-style: dashed; }
        .entry-screen .step-bar .step-chip > .step-gear, .entry-screen .step-bar .step-chip > .step-reset, .step-bar.track-stage-bar .step-chip > .step-gear, .step-bar.track-stage-bar .step-chip > .step-reset { border-left: 0; justify-content: center; width: 28px; margin-right: -8px; }
        /* … shows on the chip on screen, and while a chip is pointed at or has focus. */
        .step-bar .step-chip > .step-gear { opacity: 0; }
        .step-bar .step-chip.is-current > .step-gear, .step-bar .step-chip.is-open > .step-gear, .step-bar .step-chip.is-invalid > .step-gear, .step-bar .step-chip:hover > .step-gear, .step-bar .step-chip:focus-within > .step-gear { opacity: 1; }
        .step-bar .step-chip.is-dragging { opacity: 0.3; }
        /* ↶ ↷ at the bar's start: undo and redo the bar's edits. */
        .step-bar .step-history { display: inline-flex; margin-right: 6px; padding-right: 6px; border-right: 1px solid var(--line); }
        .entry-screen .step-bar .step-history > button, .step-bar.track-stage-bar .step-history > button { min-height: 32px; width: 32px; padding: 0; border: 1px solid var(--ctl-line); border-radius: 6px; background: transparent; color: var(--text); font-size: 15px; }
        .step-bar .step-history > button:disabled { color: var(--dim); opacity: 0.5; cursor: default; }
        .step-bar .step-history > button:not(:disabled):hover { border-color: var(--muted); }
        .step-bar .step-chip.is-bypassed { border: 1px dashed var(--edge); background: transparent; }
        .step-bar .step-chip.is-bypassed > .step-body { color: var(--dim); text-decoration: line-through; }
        /* The input is a chip on the comparison: pressed, the files' waveforms. */
        .step-bar .step-chip.step-input > .step-body { cursor: pointer; }
        .step-menu-item.is-earlier .step-menu-hint { color: var(--text); }
        .step-drop { position: absolute; width: 3px; border-radius: 2px; background: var(--step-accent); pointer-events: none; }
        .entry-screen .step-bar .step-add, .step-bar.track-stage-bar .step-add { height: 32px; min-height: 32px; min-width: 32px; padding: 0 10px; border-radius: 16px; border: 1px solid var(--chip-line); background: transparent; color: var(--muted); }
        .step-bar .step-add:hover, .step-bar .step-add[aria-expanded="true"] { border-color: var(--step-accent); color: var(--step-accent); }
        .step-bar .step-end { display: inline-flex; align-items: center; gap: 4px; }
        .step-menu { width: 520px; max-width: calc(100vw - 24px); max-height: 440px; }
        .step-menu-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; align-items: start; }
        .step-menu-group { display: flex; flex-direction: column; gap: 4px; min-width: 0; }
        /* The list scrolls: a fade at its bottom edge says there is more, and is empty space once scrolled to the end (no item ends half cut). */
        .step-menu-list::after { content: ""; grid-column: 1 / -1; position: sticky; bottom: 0; height: 18px; margin-top: -12px; background: linear-gradient(transparent, var(--panel)); pointer-events: none; }
        .step-menu-group-name { color: var(--muted); font-size: 12px; letter-spacing: 0.04em; }
        .entry-screen .step-menu-item, .track-stage-bar .step-menu-item { flex-direction: column; align-items: stretch; gap: 1px; padding: 5px 8px; border: 1px solid var(--chip-line); border-radius: 6px; background: var(--chip-bg); }
        .entry-screen .step-menu-item:hover, .step-menu-item:focus-visible, .track-stage-bar .step-menu-item:hover { border-color: var(--step-accent, var(--text)); }
        .step-menu-line { display: flex; align-items: center; gap: 6px; min-width: 0; }
        .step-menu-name { overflow-wrap: anywhere; }
        .step-menu-line .step-menu-tag { margin-left: auto; white-space: nowrap; }
        .step-menu-hint { color: var(--muted); font-size: 12px; }
        /* Rows of an earlier chain: greyed, their outlier marks too, until scanned again. */
        .entry-row.is-stale td { color: var(--dim); }
        .entry-filter.is-stale [data-entry-count] { color: var(--dim); }
        /* The switch at the top (arrangeSwitch.ts): the arrangements as named segments at the right end of the file buttons' row, where nothing beside it moves it. */
        .arrange-switch { position: relative; flex: none; margin-left: auto; user-select: none; -webkit-user-select: none; }
        .arrange-stops { position: relative; display: flex; align-items: center; height: 32px; padding: 2px; box-sizing: border-box; border-radius: 8px; overflow-x: clip; touch-action: none; }
        /* The line between looking at the recordings and setting them against one another. */
        .arrange-line { flex: none; width: 1px; height: 18px; margin: 0 7px; background: var(--line); }
        /* The plate under the chosen name: a ground with a line under it (colours are the roles'). */
        .arrange-plate { position: absolute; top: 2px; bottom: 2px; box-sizing: border-box; border: 1px solid var(--ctl-line); border-radius: 6px; background: var(--ctl-hover); box-shadow: var(--on-line); pointer-events: none; }
        .arrange-stops > button { position: relative; display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-width: 96px; height: 28px; padding: 0 12px; border: 0; border-radius: 6px; background: transparent; color: var(--muted); font: inherit; font-size: 13px; line-height: 1; white-space: nowrap; cursor: pointer; }
        .arrange-stops > button:hover { color: var(--text); }
        .arrange-switch:not(.is-moving) .arrange-stops > button[aria-checked="true"], .arrange-stops > button.is-near { color: var(--text); }
        .arrange-stops > button[aria-checked="true"] { cursor: grab; }
        .arrange-switch.is-dragging .arrange-stops > button { cursor: grabbing; }
        .arrange-stops > button[aria-disabled="true"] { opacity: 0.45; }
        .arrange-stops > button:focus-visible { outline: 2px solid var(--vscode-focusBorder, var(--text)); outline-offset: -2px; }
        .arrange-stops svg { flex: none; width: 14px; height: 14px; fill: none; stroke: currentColor; stroke-width: 1.4; }
        .arrange-note { position: absolute; top: calc(100% + 6px); left: 0; z-index: 60; width: max-content; max-width: min(420px, calc(100vw - 8px)); padding: 4px 10px; border: 1px solid var(--edge); border-radius: 4px; background: var(--panel); color: var(--text); box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3); font-size: 12px; white-space: normal; }
        .arrange-note[hidden] { display: none; }
        @media (width < 1200px) { .arrange-stops > button { min-width: 56px; padding: 0 8px; } .arrange-stops svg { display: none; } .arrange-line { margin: 0 4px; } }
        /* No room beside the file buttons: a row of its own over them; over the maximized table too. */
        @media (width < 840px) {
            .arrange-switch { order: -1; flex: 1 0 100%; margin: 0; }
            .arrange-stops > button { flex: 1 1 auto; min-width: 36px; padding: 0 2px; font-size: 12px; }
            .arrange-line { margin: 0 3px; }
        }
        @media (width < 360px) { .arrange-stops > button { padding: 0; } .arrange-line { margin: 0 1px; } }
        body:is(.vscode-high-contrast, .vscode-high-contrast-light) .arrange-stops > button { border: 1px solid var(--ctl-line); }
        @media (forced-colors: active) { .arrange-stops > button { border: 1px solid ButtonBorder; } .arrange-plate { border: 2px solid Highlight; } .arrange-switch:not(.is-moving, .is-dragging) .arrange-stops > button[aria-checked="true"] { forced-color-adjust: none; background: Highlight; color: HighlightText; } }
        /* The bottom row: hints on the left, the version small at the right end. */
        /* The controls at hand (bottomControls.ts): one line over the footer, the same in every arrangement. */
        .bottom-controls { position: relative; z-index: 61; flex: none; display: flex; align-items: center; gap: 8px; height: var(--bottom-controls-height); padding: 0 10px; background: var(--panel); border-top: 1px solid var(--line); font-family: var(--font-ui); font-size: 12px; color: var(--text); }
        .bottom-controls[hidden] { display: none; }
        body.has-bottom-controls { --bottom-controls-height: ${BOTTOM_CONTROLS_HEIGHT_PX}px; }
        /* (The margin shows a focus frame whole; a second line of controls begins just past it.) */
        .bc-items { flex: 1 1 auto; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; height: 28px; overflow: clip; overflow-clip-margin: 4px; }
        .bc-items > * { flex: none; height: 28px; }
        .bottom-controls button { box-sizing: border-box; min-width: 28px; height: 28px; padding: 0 8px; border: 1px solid var(--ctl-line); border-radius: 6px; background: transparent; color: var(--text); font: inherit; white-space: nowrap; cursor: pointer; }
        .bottom-controls button:hover:not(:disabled) { background: var(--ctl-hover); }
        .bottom-controls button:focus-visible, .bc-more > summary:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
        .bottom-controls button:disabled { opacity: 0.45; cursor: not-allowed; }
        .bottom-controls button[aria-disabled="true"] { opacity: 0.5; }
        .bottom-controls .bc-play { display: inline-flex; align-items: center; gap: 6px; min-width: 84px; justify-content: center; border-color: var(--accent); background: var(--accent); color: var(--accent-ink); font-weight: 700; }
        .bottom-controls .bc-play:hover:not(:disabled):not([aria-pressed="true"]) { background: var(--accent); filter: brightness(0.9); }
        .bottom-controls .bc-play[aria-pressed="true"] { background: transparent; color: var(--text); }
        .bc-play-mark { font-size: 12px; }
        .bc-modes { display: inline-flex; }
        .bottom-controls .bc-modes > button { border-radius: 0; margin-left: -1px; color: var(--muted); }
        .bottom-controls .bc-modes > button:first-child { margin-left: 0; border-radius: 6px 0 0 6px; }
        .bottom-controls .bc-modes > button:last-child { border-radius: 0 6px 6px 0; }
        .bottom-controls .bc-modes > button[aria-pressed="true"] { position: relative; z-index: 1; color: var(--text); font-weight: 700; background: var(--ctl); box-shadow: var(--on-line); }
        .bottom-controls .bc-touch { color: var(--muted); }
        .bottom-controls .bc-touch::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 6px; border: 1px solid currentColor; border-radius: 50%; vertical-align: -1px; }
        .bottom-controls .bc-touch[aria-pressed="true"] { color: var(--text); background: var(--ctl); box-shadow: var(--on-line); }
        .bottom-controls .bc-touch[aria-pressed="true"]::before { background: var(--accent); border-color: var(--accent); }
        /* The roles keep their numbers whatever the width, and room for the end of each filled one's name where the window has it: the playing position goes into Details before the names do. */
        .bc-roles { flex: 1 1 124px; min-width: max(124px, min(124px + 56px * var(--bc-filled, 0), 100vw - 134px)); max-width: 760px; display: flex; gap: 4px; }
        /* A filled role takes the room before an empty one gives its word up; each chip shows its name while it has about 70 px for it (a container of its own). */
        .bottom-controls .bc-role { flex: 1 1 160px; min-width: 28px; max-width: 240px; display: inline-flex; align-items: center; justify-content: center; gap: 5px; padding: 0 6px 0 6px; border-left: 4px solid var(--entry-base); background: var(--ctl); overflow: hidden; container-type: inline-size; }
        .bottom-controls .bc-role.slot-1 { border-left-color: var(--entry-compare); }
        .bottom-controls .bc-role.slot-2 { border-left-color: var(--entry-slot-2); }
        .bottom-controls .bc-role.slot-3 { border-left-color: var(--entry-slot-3); }
        .bc-role > b { flex: none; font-variant-numeric: tabular-nums; }
        .bc-role-name { flex: 1 1 auto; min-width: 0; display: flex; overflow: hidden; }
        /* Cut at its start, so what stays is the part next to the name's end. */
        .bc-role-head { flex: 0 1000 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; direction: rtl; white-space: nowrap; }
        .bc-role-head:empty { display: none; }
        .bc-role-tail { flex: 0 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .bottom-controls .bc-role.is-empty { flex: 0 1 100px; background: transparent; color: var(--muted); }
        .bottom-controls .bc-role[aria-pressed="true"] { background: var(--ctl-hover); box-shadow: var(--on-line); font-weight: 700; }
        /* A narrow chip keeps the end that tells its recording from the others, and gives up the head before it. */
        @container (max-width: 130px) { .bc-role-head { display: none; } }
        @container (max-width: 54px) { .bc-role-name { display: none; } }
        /* What ▶ is of, and where it is. The position's room is kept while nothing plays, so a start never moves what stands beside it. */
        .bc-at { display: inline-flex; align-items: center; gap: 6px; max-width: 260px; font-size: 12px; white-space: nowrap; }
        .bc-at-name { display: inline-flex; flex: 0 1 auto; min-width: 0; overflow: hidden; }
        .bc-at.is-playing > .bc-at-name { font-weight: 700; }
        .bc-at > #playback-display { flex: none; font-family: var(--font-mono); color: var(--muted); }
        /* The region and the band every ▶ plays. Quiet while none is set; set, the frame's own colour stands at its edge, as a role's does. */
        .bc-chip { display: inline-flex; border: 1px solid var(--ctl-line); border-radius: 6px; color: var(--muted); white-space: nowrap; }
        .bc-chip.is-set { background: var(--ctl); color: var(--text); }
        .bottom-controls .bc-chip > button { height: 28px; margin: -1px 0; border: 0; color: inherit; }
        .bottom-controls .bc-chip > .bc-chip-body { display: inline-flex; align-items: center; gap: 6px; }
        .bottom-controls .bc-chip > .bc-chip-body:hover { color: var(--text); }
        .bc-chip-name { color: var(--muted); }
        .bottom-controls .bc-chip > .bc-chip-on { width: 24px; padding: 0 0 0 7px; }
        .bc-chip-on::before { content: ''; display: block; box-sizing: border-box; width: 15px; height: 15px; border: 1.5px solid currentColor; border-radius: 3px; font-size: 11px; font-weight: 700; line-height: 12px; text-align: center; }
        .bc-chip-on[aria-checked="true"]::before { content: '✓'; }
        .bc-chip.is-off { background: transparent; color: var(--muted); }
        .bc-chip.is-off .bc-chip-said { text-decoration: line-through; }
        .bc-chip-said { font-family: var(--font-mono); }
        .bc-chip.is-set .bc-chip-whole, .bc-chip:not(.is-set) .bc-chip-said { display: none !important; }
        .bottom-controls .bc-chip > .bc-chip-x { padding: 0; border-left: 1px solid var(--line); border-radius: 0 5px 5px 0; }
        .bottom-controls [hidden] { display: none; }
        .bc-more { position: relative; flex: none; }
        .bc-more > summary { list-style: none; display: inline-flex; align-items: center; box-sizing: border-box; height: 28px; padding: 0 10px; border: 1px solid var(--ctl-line); border-radius: 6px; color: var(--muted); white-space: nowrap; cursor: pointer; }
        .bc-more > summary::-webkit-details-marker { display: none; }
        .bc-more > summary:hover, .bc-more[open] > summary { color: var(--text); background: var(--ctl-hover); }
        .bc-more > summary.is-holding { color: var(--text); }
        .bc-more > summary.is-limiting::after { content: ''; width: 7px; height: 7px; margin-left: 6px; border-radius: 50%; background: var(--accent); }
        .bc-pop { position: absolute; right: 0; bottom: calc(100% + 6px); z-index: 62; display: flex; flex-direction: column; align-items: flex-start; gap: 8px; min-width: 220px; max-width: min(360px, calc(100vw - 16px)); max-height: calc(100vh - 36px - var(--bottom-controls-height)); overflow-y: auto; padding: 8px; background: var(--panel); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 8px 24px rgba(0,0,0,0.35); }
        .bc-over { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding-bottom: 8px; border-bottom: 1px solid var(--line); }
        .bc-over:empty { display: none; }
        .bc-chain { display: inline-flex; align-items: center; gap: 6px; }
        .bc-chain[hidden] { display: none; }
        .bc-stretch { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
        .bc-stretch-name { flex: 1 0 100%; color: var(--muted); }
        .bc-stretch-ends { display: inline-flex; align-items: center; gap: 4px; }
        .bc-stretch input { box-sizing: border-box; width: 64px; height: 28px; padding: 0 6px; border: 1px solid var(--edge); border-radius: 4px; background: var(--surface); color: var(--text); font: 12px var(--font-mono); text-align: right; }
        .bc-stretch input[aria-invalid="true"] { border-color: var(--entry-flag); }
        .bc-stretch-wrong { flex: 1 0 100%; color: var(--entry-flag); }
        .bc-stretch-wrong[hidden] { display: none; }
        .bc-loudness { margin: 0; color: var(--muted); }
        @media (max-width: 520px) { .bottom-controls { gap: 6px; padding: 0 6px; } .bottom-controls .bc-play { min-width: 28px; } .bc-play-word { display: none; } }

        /* (Over the panel beside the tracks, whose parts can reach under it for the frame in which it takes its place.) */
        #app-footer {
            position: relative; z-index: 1; display: flex; align-items: center; flex-shrink: 0; height: 28px; overflow: hidden;
            font-size: 12px; color: var(--muted); background: var(--panel); border-top: 1px solid var(--line);
        }
        #hint-footer {
            flex: 1; align-self: stretch; min-width: 0; line-height: 27px; padding: 0 10px;
            white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
        }
        #task-status { flex: none; padding: 0 10px; white-space: nowrap; color: var(--text); }
        #task-status[hidden] { display: none; }
        #task-status[data-state="busy"]::before { content: ""; display: inline-block; width: 8px; height: 8px; margin-right: 6px; border: 1.5px solid var(--muted); border-top-color: transparent; border-radius: 50%; vertical-align: -1px; animation: awa-spin 0.8s linear infinite; }
        #task-status[data-state="failed"] { color: var(--entry-flag); }
        @keyframes awa-spin { to { transform: rotate(360deg); } }
        #help-open-btn { flex: none; height: 28px; margin: 0 4px; padding: 0 8px; font: inherit; color: var(--text); background: transparent; border: 1px solid var(--ctl-line); border-radius: 6px; cursor: pointer; white-space: nowrap; }
        #help-open-btn:hover { background: var(--rest); }
        /*
         * A page wide enough for all of both (docs/design-spec.md, D01): one bar at the bottom. The footer's buttons and a long task's state end the bar of
         * controls, and what the pointer is on, and the host's own line, are said in the empty middle of the top row.
         */
        @media (width >= 1360px) {
            body.has-bottom-controls { --bottom-controls-height: 44px; --foot-height: 0px; --foot-room: 200px; }
            body.has-bottom-controls:has(#app-footer [data-browser-about]) { --foot-room: 320px; }
            body.has-bottom-controls .bottom-controls { padding-right: var(--foot-room); }
            body.has-bottom-controls #app-footer { position: fixed; right: 0; bottom: 0; z-index: 62; width: calc(var(--foot-room) - 8px); height: 43px; overflow: visible; justify-content: flex-end; border-top: 0; background: transparent; }
            body.has-bottom-controls #app-footer > #task-status { min-width: 0; overflow: hidden; text-overflow: ellipsis; margin-right: auto; }
            body.has-bottom-controls :is(#hint-footer, #app-footer [data-browser-about-bar] > [role="status"]) { position: fixed; top: var(--recording-bar-height); left: 272px; right: 664px; height: 44px; padding: 6px 0; line-height: 16px; font-size: 12px; color: var(--muted); white-space: normal; align-content: safe center; overflow: clip; overflow-clip-margin: content-box; pointer-events: none; }
            /* (With the list closed, its button leads the row.) */
            body.has-bottom-controls:has(#directory-selection-layout.sidebar-collapsed):not(:has(.entry-screen.is-max:not([hidden]))) :is(#hint-footer, #app-footer [data-browser-about-bar] > [role="status"]) { left: 348px; }
            body.has-bottom-controls:has(#selection-python-environment.is-warning) :is(#hint-footer, #app-footer [role="status"]) { right: 1032px; }
            /* "All is ready" is seen on the page: said to a screen reader alone. */
            body.has-bottom-controls #app-footer [data-browser-about-bar] > [role="status"][data-quiet="true"] { clip-path: inset(50%); }
            body.has-bottom-controls #app-footer [data-browser-about-bar] > [role="status"][data-quiet="false"] { color: var(--entry-flag); }
            /* What the host said (a failure) and a hint at once: a line each, neither hides the other. */
            body.has-bottom-controls #hint-footer:not(:empty):has(~ [data-browser-about-bar] > [role="status"]:not(:empty, [data-quiet="true"])) { height: 22px; padding: 5px 0 1px; white-space: nowrap; text-overflow: ellipsis; }
            body.has-bottom-controls #hint-footer:not(:empty) ~ [data-browser-about-bar] > [role="status"]:not(:empty, [data-quiet="true"]) { top: calc(var(--recording-bar-height) + 22px); height: 22px; padding: 1px 0 5px; white-space: nowrap; text-overflow: ellipsis; }
        }
        /* On the entry table and the comparison the footer is where symbols explain themselves, so it reads as text, not as a status line. */
        body:has(#entry-screen:not([hidden])) #hint-footer { color: var(--text); font-size: 12px; }

        /* ── Track layout ── */
        #tracks-wrapper { flex: 1; overflow-y: auto; overflow-x: hidden; display: flex; flex-direction: column; background: var(--track-bg); }
        #ruler-row { display: flex; border-bottom: 1px solid var(--line); flex-shrink: 0; }
        #ruler-spacer { width: ${trackHeaderBeside(Infinity)}px; flex-shrink: 0; border-right: 1px solid var(--line); background: var(--track-header-bg); }
        #ruler-canvas { flex: 1; height: 20px; display: block; }

        .track-row { display: flex; border-bottom: 1px solid var(--line); flex-shrink: 0; position: relative; }
        /* The recording chosen (the table's picked row, its tile): a bar at its header's edge, in the text's colour (no role's). */
        .track-row.is-chosen > .track-header { box-shadow: inset 3px 0 0 var(--text); }
        .track-header {
            width: ${trackHeaderBeside(Infinity)}px; flex-shrink: 0; border-right: 1px solid var(--line);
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
        .track-mark { padding: 0; border-color: transparent; background: transparent; color: var(--text); }
        .track-btn.is-playing, .track-btn.is-playing:hover:not(:disabled) { background: var(--accent); color: var(--accent-ink); border-color: var(--accent); }
        .track-offset { display: none; align-items: center; gap: 2px; margin-top: 3px; }
        .track-row.is-shifted .track-offset { display: flex; }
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
        .stage-event-marks { position: absolute; top: 0; pointer-events: none; }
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
        body.is-stage-view .track-row-figure { height: var(--row-wave, 60px); }
        /* A step's picture is one per recording (the channel its role compares, R11): drawn on the first lane, the
           others are left out rather than empty, and the channel names over the lanes with them. */
        body.is-stage-view .track-channel-lane:not([data-channel-index="0"]), body.is-stage-view .track-channel-lane-header { display: none; }
        .height-resizer { position: absolute; z-index: 5; cursor: row-resize; background: transparent; }
        .height-resizer:hover,
        body.is-height-resizing .height-resizer { background: color-mix(in srgb, var(--accent) 45%, transparent); }
        .track-height-resizer { left: ${trackHeaderBeside(Infinity)}px; right: 0; bottom: -3px; height: 6px; }
        /* In a narrow window a track's name and buttons stand over its figures, not beside them: beside, 390 px left the figures 90 px. (arrangeGeometry.ts TRACK_NARROW.) */
        @media (max-width: ${TRACK_NARROW.width}px) {
            #ruler-spacer { display: none; }
            .track-row { flex-direction: column; }
            .track-header { width: auto; flex-flow: row wrap; align-items: center; gap: 2px 10px; border-right: 0; border-bottom: 1px solid var(--line); }
            .track-header .track-btns { flex: 1 0 100%; margin-top: 0; }
            .track-channel-lanes { flex: none; }
            .track-height-resizer { left: 0; }
        }

        /* ── Cursor power spectrum section ── */
        /* The steps view draws its own plots: the lanes' time zoom, heights, exports and cursor spectrum do nothing there. */
        body.is-stage-view .tb-track-only, body.is-stage-view #spectrum-section,
        body.is-stage-view [data-action="spectrum-height-drag"] { display: none !important; }
        /* Before anything is open: the side panel says what will be there, and the lanes' controls wait for a track. */
        #directory-selection-layout.is-empty #entry-dock::before { content: attr(data-empty-hint); display: block; padding: 48px 20px; color: var(--muted); text-align: center; line-height: 1.6; }
        /* No empty list and no empty time axis beside the invitation (D19). */
        #directory-selection-layout.is-empty :is(#selection-sidebar, .tree-resizer, #ruler-row) { display: none; }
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
        .spectrum-axis-legend-mark { color: var(--muted); }
        /* Whole entries until the row is full: the ones past its end are left out, not each squeezed to a few letters. */
        .spectrum-axis-legend-label { display: inline-flex; flex: none; margin-right: 4px; }
        .spectrum-axis-legend-file { max-width: 10em; overflow: hidden; text-overflow: ellipsis; }
        .spectrum-axis-legend-channel { flex: none; white-space: pre; }
        .spectrum-axis-legend-reference { color: var(--muted); flex: none; margin-right: 4px; }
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
        .role-chip-item { display: flex; align-items: center; gap: 6px; min-height: 28px; padding: 1px 5px; border: 1px solid var(--ctl-line); border-radius: 3px; background: transparent; color: var(--text); font: inherit; font-size: 12px; text-align: left; cursor: pointer; white-space: nowrap; }
        .role-chip-item:hover, .role-chip-item:focus-visible, .role-chip-item.is-current { background: var(--rest); }
        .role-chip-item kbd { margin-left: auto; font: 12px var(--font-mono); color: var(--muted); }
        .role-chip-item:hover kbd, .role-chip-item:focus-visible kbd, .role-chip-item.is-current kbd { color: inherit; background: transparent; }
        .role-chip-mark { display: inline-flex; align-items: center; justify-content: center; width: 16px; height: 16px; border-radius: 3px; font: 600 12px/1 var(--font-mono); color: #000; }
        .role-chip-mark.is-none { border: 1px dashed var(--muted); color: var(--muted); }
        .track-row.drag-over { outline: 2px solid var(--accent); outline-offset: -2px; }

        /* ── Empty state ── */
        #empty-state {
            display: none; flex: 1; align-items: center; justify-content: center;
            flex-direction: column; gap: 12px; color: var(--muted); font-size: 14px;
        }
        #empty-state.is-visible { display: flex; }
        /* The samples are the way to start for a visitor with no audio: a button of the prompt's size, not a toolbar one. */
        #empty-state .sample-sets { width: min(820px, 92%); margin: 6px auto 4px; }
        #empty-state #sample-sets-heading { margin: 0 0 8px; }
        #empty-state .sample-set-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 8px; text-align: left; }
        #empty-state .sample-set { display: flex; flex-direction: column; gap: 3px; padding: 12px 14px; border: 1px solid var(--ctl-line); border-radius: 6px; background: var(--ctl); color: var(--text); font: inherit; text-align: left; cursor: pointer; }
        #empty-state .sample-set:hover { background: var(--ctl-hover); }
        #empty-state .sample-set.is-start { box-shadow: inset 3px 0 0 var(--accent); }
        #empty-state .sample-set-tag { font-size: 12px; color: var(--muted); }
        #empty-state .sample-set.is-start .sample-set-tag { color: var(--accent-text); }
        #empty-state .sample-set-title { font-size: 13px; font-weight: 600; }
        #empty-state .sample-set-text { font-size: 12px; color: var(--muted); line-height: 1.45; }
        /* Once something is listed, the empty view no longer offers them; nor has a page without a list of its own the button. */
        #empty-state > p { font-size: 20px; color: var(--text); }
        #empty-state .empty-add { display: none; }
        #directory-selection-layout.is-empty #empty-state .empty-add { display: block; padding: 0 20px; height: 36px; font-size: 13px; font-weight: 600; background: var(--accent); color: var(--accent-ink); }
        #directory-selection-layout:not(.is-empty) #empty-state .sample-sets, #directory-selection-layout:not(.is-empty) #empty-state .own-data-guide { display: none; }
        #empty-state .own-data-guide { font-size: 12px; color: var(--muted); }
        /* A sample set just opened says in one line what it shows (sampleSetText look), until its ✕ or another set or folder. */
        #sample-note { background: var(--track-bg); flex: none; display: flex; align-items: flex-start; gap: 8px; padding: 5px 10px; padding-inline: var(--page-side); color: var(--text); font-size: 12px; line-height: 1.45; }
        #sample-note[hidden] { display: none; }
        #sample-note .sample-note-label { flex: none; font-weight: 600; color: var(--accent-text); }
        #sample-note .sample-note-text { flex: 1; min-width: 0; }
        #sample-note .sample-note-close { flex: none; min-width: 28px; min-height: 28px; margin: -5px -6px -5px 0; padding: 0 4px; border: 1px solid var(--ctl-line); border-radius: 6px; background: none; color: var(--muted); font: inherit; cursor: pointer; }
        #sample-note .sample-note-close:hover, #sample-note .sample-note-close:focus-visible { color: var(--text); }
        #audio-host { display: none; }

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
