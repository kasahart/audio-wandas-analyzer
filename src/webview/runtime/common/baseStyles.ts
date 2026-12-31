import { DIFF_COLOR, FLAG_COLOR, LIGHT_DIFF_COLOR, LIGHT_FLAG_COLOR, LIGHT_ROLE_COLORS, LIGHT_THEME_BODY_SELECTORS, ROLE_COLORS } from '../../../shared/gui/roleColors';

/** The page's colours in each theme, its type and its sizes. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function baseStyles(): string {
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
            /* The line on a sample set under the top row, as sampleNote.ts measures it. */
            --sample-note-height: 0px;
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
            --entry-base: ${LIGHT_ROLE_COLORS[0]}; --entry-compare: ${LIGHT_ROLE_COLORS[1]}; --entry-slot-2: ${LIGHT_ROLE_COLORS[2]}; --entry-slot-2-ink: #fff; --entry-slot-3: ${LIGHT_ROLE_COLORS[3]}; --entry-delta: ${LIGHT_DIFF_COLOR}; --entry-flag: ${LIGHT_FLAG_COLOR};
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
            .step-bar .step-chip.is-current, .entry-more[open] > summary, .tb-menu[open] > summary, .role-chip-item.is-current { forced-color-adjust: none; background: Highlight !important; color: HighlightText !important; }
            :is(.tb-btn, .track-btn, .bottom-controls button:not(.bc-play), .entry-screen button)[aria-pressed="true"] *, .step-bar .step-chip.is-current > * { color: HighlightText !important; }
            .step-bar .step-chip.is-current .step-dots { fill: HighlightText !important; }
            .step-bar .step-chip.is-current .step-dot { background: HighlightText !important; }
            /* (Words on a ground of the page's own get a backing here that hides them.) */
            :is(.bottom-controls .bc-play, .entry-screen .entry-primary, #empty-state .empty-add, .track-btn.is-playing) { background: ButtonFace !important; color: ButtonText !important; }
            :is(.entry-screen .entry-primary, #empty-state .empty-add):is(:disabled, [aria-disabled="true"]) { color: GrayText !important; }
            .entry-table .entry-row.is-focused { outline: 2px solid Highlight; outline-offset: -2px; }
            /* What says something by its colour keeps it: the level key, the lines' samples. */
            :is(.entry-tiles-key-bar, .pair-legend-swatch, .spectrum-axis-legend-swatch, .spectrum-held-swatch, .entry-dist-swatch) { forced-color-adjust: none; }
            #empty-state .sample-set.is-start { border-left: 4px solid Highlight; }
            /* (A clear border is drawn here, over the tools' frames: the picked tile's name is filled instead.) */
            .entry-tile > .entry-tile-caption { border-bottom-color: Canvas !important; }
            .entry-tile.is-picked > .entry-tile-caption { forced-color-adjust: none; background: Highlight !important; border-bottom-color: Highlight !important; }
            .entry-tile.is-picked > .entry-tile-caption, .entry-tile.is-picked > .entry-tile-caption * { color: HighlightText !important; }
            :is(button, summary, select, input, a, canvas, [tabindex]):focus-visible { outline: 2px solid Highlight !important; outline-offset: 2px !important; }
            /* (A plot fills a box that cuts what is outside it.) */
            :is(canvas, .entry-mark):focus-visible { outline-offset: -2px !important; }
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

`;
}
