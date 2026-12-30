import { PICTURED_FROM_PX } from '../common/bottomStyles';

/** The switch at the top. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function arrangeStyles(): string {
    return `
        /* The switch at the top (arrangeSwitch.ts): the arrangements as named segments at the right end of the file buttons' row, where nothing beside it moves it. */
        .arrange-switch { position: relative; flex: none; margin-left: auto; user-select: none; -webkit-user-select: none; }
        .arrange-stops { position: relative; display: flex; align-items: center; height: 32px; padding: 2px; box-sizing: border-box; border-radius: 8px; overflow-x: clip; touch-action: none; }
        /* What the stops after it are for, and the line between two of these. */
        .arrange-head { flex: none; margin-right: 6px; color: var(--muted); font-size: 12px; white-space: nowrap; }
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
        @media (width < ${PICTURED_FROM_PX}px) { .arrange-stops > button { min-width: 56px; padding: 0 8px; } .arrange-stops svg { display: none; } .arrange-line { margin: 0 4px; } .arrange-head { margin-right: 2px; } }
        /* No room beside the file buttons: a row of its own over them; over the maximized table too. */
        @media (width < 840px) {
            .arrange-head { display: none; }
            .arrange-switch { order: -1; flex: 1 0 100%; margin: 0; }
            .arrange-stops > button { flex: 1 1 auto; min-width: 36px; padding: 0 2px; font-size: 12px; }
            .arrange-line { margin: 0 3px; }
        }
        @media (width < 360px) { .arrange-stops > button { padding: 0; } .arrange-line { margin: 0 1px; } }
        body:is(.vscode-high-contrast, .vscode-high-contrast-light) .arrange-stops > button { border: 1px solid var(--ctl-line); }
        @media (forced-colors: active) { .arrange-stops > button { border: 1px solid ButtonBorder; } .arrange-plate { border: 2px solid Highlight; } .arrange-switch:not(.is-moving, .is-dragging) .arrange-stops > button[aria-checked="true"] { forced-color-adjust: none; background: Highlight; color: HighlightText; } }
`;
}
