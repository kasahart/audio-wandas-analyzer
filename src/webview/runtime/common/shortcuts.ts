import type { UiStrings } from '../../../shared/i18n/strings';

export type GlobalShortcutAction = 'zoom-in' | 'zoom-out' | 'zoom-reset' | 'toggle-follow-cursor' | 'zoom-to-selection';
export type EntryKeyAction = 'row-up' | 'row-down' | 'tile-left' | 'tile-right' | 'slot' | 'open' | 'play' | 'track' | 'memo' | 'exclude';
export type CompareKeyAction = 'slot' | 'toggle-base' | 'zoom-in' | 'zoom-out' | 'zoom-reset' | 'play' | 'back';

/**
 * A row of the help and, with `bind`, the keys (KeyboardEvent.key) that run its action. The help lists
 * what the router runs: each context looks its keys up in its own table.
 */
export interface KeyRow<A extends string = string> {
    readonly shortcut: string;
    readonly labelKey: keyof UiStrings;
    /** For a row whose "key" is a button's name, said in the UI's language instead of `shortcut`. */
    readonly shortcutKey?: keyof UiStrings;
    readonly bind?: Readonly<Record<string, A>>;
}

// + / − / R over a plot: shell/zoomKeys.ts's (one table for the old plots and the Figure), bound here as the actions.
export { zoomKeyAction } from '../../shell/zoomKeys';
import { ZOOM_KEYS } from '../../shell/zoomKeys';
const ZOOM_BINDINGS = Object.fromEntries(Object.entries(ZOOM_KEYS).map(([key, action]) => [key, `zoom-${action}` as const])) as Readonly<Record<string, 'zoom-in' | 'zoom-out' | 'zoom-reset'>>;

/** Switches the region and the band listened through off and on, in every arrangement (bottomControls.ts). */
export const LISTEN_SWITCH_KEY = 'A';

export const GENERAL_KEYS: readonly KeyRow[] = [
    { shortcut: '? / F1', labelKey: 'helpRowQuestion' },
    { shortcut: 'Esc', labelKey: 'helpRowEsc' },
    { shortcut: '[ / ]', labelKey: 'helpRowArrange' },
    { shortcut: LISTEN_SWITCH_KEY, labelKey: 'helpRowListenSwitch' },
    { shortcut: '← / → (over a plot)', labelKey: 'helpRowPlotStep' },
    { shortcut: '+ / − / R (over a plot)', labelKey: 'helpRowPlotZoom' },
];

export const LANE_KEYS: readonly KeyRow<GlobalShortcutAction>[] = [
    { shortcut: 'Space', labelKey: 'helpRowSpace' },
    { shortcut: '← / →', labelKey: 'helpRowArrow' },
    { shortcut: '+ / − / R', labelKey: 'helpRowZoomKeys', bind: ZOOM_BINDINGS },
    { shortcut: 'F', labelKey: 'helpRowFollowCursor', bind: { f: 'toggle-follow-cursor', F: 'toggle-follow-cursor' } },
    { shortcut: 'L', labelKey: 'helpRowZoomToSelection', bind: { l: 'zoom-to-selection', L: 'zoom-to-selection' } },
    { shortcut: 'Wheel', labelKey: 'helpRowWheel' },
    { shortcut: 'Ctrl+Wheel', labelKey: 'helpRowCtrlWheel' },
    { shortcut: 'Click', labelKey: 'helpRowTouch' },
    { shortcut: 'Drag', labelKey: 'helpRowWaveRectZoom' },
    { shortcut: 'Alt+Drag', labelKey: 'helpRowDrag' },
    { shortcut: 'Shift+Drag', labelKey: 'helpRowShiftDrag' },
    { shortcut: 'Arrows (frame handle)', labelKey: 'helpRowFrameKeys' },
    { shortcut: 'Double-click (resize edge)', labelKey: 'helpRowDoubleClickEdge' },
    { shortcut: 'Arrows (resize edge)', labelKey: 'helpRowResizeKeys' },
    { shortcut: 'Click (on a line of the cursor spectrum)', shortcutKey: 'helpRowHarmonicsKey', labelKey: 'helpRowHarmonics' },
];

export const ENTRY_KEYS: readonly KeyRow<EntryKeyAction>[] = [
    { shortcut: '↑ / ↓', labelKey: 'helpEntryRows', bind: { ArrowUp: 'row-up', ArrowDown: 'row-down' } },
    { shortcut: '← / →', labelKey: 'helpEntryTiles', bind: { ArrowLeft: 'tile-left', ArrowRight: 'tile-right' } },
    { shortcut: '1–3', labelKey: 'helpEntrySlot', bind: { 1: 'slot', 2: 'slot', 3: 'slot' } },
    { shortcut: '0', labelKey: 'helpEntryBase', bind: { 0: 'slot' } },
    { shortcut: 'Enter', labelKey: 'helpEntryOpen', bind: { Enter: 'open' } },
    { shortcut: 'Space', labelKey: 'helpEntryPlay', bind: { ' ': 'play' } },
    { shortcut: 'Click (tile)', labelKey: 'helpEntryTouch' },
    { shortcut: 'T', labelKey: 'helpEntryTrack', bind: { t: 'track', T: 'track' } },
    { shortcut: 'M', labelKey: 'helpEntryMemo', bind: { m: 'memo', M: 'memo' } },
    { shortcut: 'Delete / Backspace', labelKey: 'helpEntryExclude', bind: { Delete: 'exclude', Backspace: 'exclude' } },
    { shortcut: 'Esc', labelKey: 'helpEntryEsc' },
];

export const COMPARE_KEYS: readonly KeyRow<CompareKeyAction>[] = [
    { shortcut: '1–3', labelKey: 'helpCompareSlot', bind: { 1: 'slot', 2: 'slot', 3: 'slot' } },
    { shortcut: 'B', labelKey: 'helpCompareBase', bind: { b: 'toggle-base', B: 'toggle-base' } },
    { shortcut: '+ / − / R', labelKey: 'helpCompareZoom', bind: ZOOM_BINDINGS },
    { shortcut: 'Space', labelKey: 'helpComparePlay', bind: { ' ': 'play' } },
    { shortcut: 'Esc', labelKey: 'helpCompareEsc', bind: { Escape: 'back' } },
    { shortcut: 'Compare / Overlay', shortcutKey: 'helpCompareLayoutKey', labelKey: 'helpCompareLayout' },
    { shortcut: 'Show Δ', shortcutKey: 'compareDiffShow', labelKey: 'helpCompareDiff' },
    { shortcut: 'Click (event line)', shortcutKey: 'helpCompareEventKey', labelKey: 'helpCompareEvent' },
];

export const STEP_KEYS: readonly KeyRow[] = [
    { shortcut: 'Delete (step chip)', labelKey: 'helpRowStepKeys' },
    { shortcut: 'Drag (step chip)', labelKey: 'helpRowStepDrag' },
    { shortcut: 'M (step chip)', labelKey: 'helpRowStepBypass' },
    { shortcut: 'Ctrl+Z / Ctrl+Shift+Z (step bar)', labelKey: 'helpRowStepUndo' },
    { shortcut: 'Enter (operation filter)', labelKey: 'helpRowStepMenuEnter' },
];

export type HelpView = 'lanes' | 'entry' | 'compare' | 'steps';

/** The help's sections, one per view; the view on show comes first. */
export const HELP_SECTIONS: ReadonlyArray<{ readonly view: HelpView | 'general'; readonly titleKey: keyof UiStrings; readonly rows: readonly KeyRow[] }> = [
    { view: 'entry', titleKey: 'helpSectionEntry', rows: ENTRY_KEYS },
    { view: 'compare', titleKey: 'helpSectionCompare', rows: COMPARE_KEYS },
    { view: 'lanes', titleKey: 'helpSectionLanes', rows: LANE_KEYS },
    { view: 'steps', titleKey: 'helpSectionSteps', rows: STEP_KEYS },
    { view: 'general', titleKey: 'helpSectionGeneral', rows: GENERAL_KEYS },
];

/** Every row of the help, as the GUI triggerability audit reads them. */
export const SHORTCUT_ROWS: readonly KeyRow[] = HELP_SECTIONS.flatMap(section => section.rows);

/** The action a table binds to a key, if any. */
export function keyAction<A extends string>(table: readonly KeyRow<A>[], key: string): A | null {
    for (const row of table) {
        if (row.bind && Object.prototype.hasOwnProperty.call(row.bind, key)) return row.bind[key];
    }
    return null;
}

export function globalShortcutAction(key: string): GlobalShortcutAction | null {
    return keyAction(LANE_KEYS, key);
}

export function isTextEntryTag(tagName: string | null | undefined): boolean {
    const tag = tagName ? tagName.toUpperCase() : '';
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

export function arrowCursorStep(shiftKey: boolean, spanSec: number, zoomStart: number, zoomEnd: number, canvasWidth: number): number {
    if (shiftKey) {
        return spanSec > 0 ? 0.1 / spanSec : 0.001;
    }
    return (zoomEnd - zoomStart) / canvasWidth;
}

export type KeydownIntent =
    | { kind: 'shortcut'; action: GlobalShortcutAction }
    | { kind: 'toggle-playback'; target: 'focused-track' | 'current' }
    | { kind: 'cursor-step'; direction: -1 | 1 };

export interface KeydownEventLike {
    key: string;
    code: string;
    ctrlKey: boolean;
    metaKey: boolean;
    altKey: boolean;
}

export interface KeydownContext {
    helpOpen: boolean;
    textEntryFocused: boolean;
    /** A button or a menu's item has the focus: Space is its own press (docs/design-spec.md D17). */
    pressableFocused: boolean;
    trackCanvasFocused: boolean;
}

export interface FocusedElementLike {
    id: string;
    tagName: string;
    classList: { contains(token: string): boolean };
    closest?(selector: string): unknown;
}

/** What Space presses while it has the focus (not a link, which only Enter opens). */
export const PRESSABLE = 'button, summary, [role="button"], [role^="menuitem"], [role="option"], [role="checkbox"], [role="switch"], [role="tab"]';

export function keydownContextFor(active: FocusedElementLike | null, helpOverlay: { hidden: boolean } | null): KeydownContext {
    return {
        helpOpen: !!(helpOverlay && !helpOverlay.hidden),
        textEntryFocused: isTextEntryTag(active && active.tagName),
        pressableFocused: !!active?.closest?.(PRESSABLE),
        // The canvas of a row's Figure.
        trackCanvasFocused: !!(active && active.tagName === 'CANVAS' && !!active.closest?.('.track-row-figure')),
    };
}

function arrowDirection(code: string): -1 | 1 | null {
    return code === 'ArrowLeft' ? -1 : code === 'ArrowRight' ? 1 : null;
}

export function keydownIntent(e: KeydownEventLike, ctx: KeydownContext): KeydownIntent | null {
    if (e.ctrlKey || e.metaKey || e.altKey) {
        return null;
    }
    const arrow = arrowDirection(e.code);
    if (ctx.helpOpen) {
        return null;
    }
    const action = ctx.textEntryFocused ? null : globalShortcutAction(e.key);
    if (action) {
        return { kind: 'shortcut', action };
    }
    if (e.code === 'Space' && !ctx.textEntryFocused && !ctx.pressableFocused) {
        return { kind: 'toggle-playback', target: ctx.trackCanvasFocused ? 'focused-track' : 'current' };
    }
    if (ctx.trackCanvasFocused && arrow !== null) {
        return { kind: 'cursor-step', direction: arrow };
    }
    return null;
}
