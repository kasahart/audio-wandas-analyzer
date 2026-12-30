import type { UiStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { isTextEntryTarget, type KeyRouter } from '../../shell/keyRouter';
import { setHint } from '../common/hintFooter';

/**
 * The switch at the top: the ways the same recordings are arranged, as a row of named segments (stops) under what each is
 * for (find a recording, examine it, follow it over time), the one shown lying on a raised plate. It shows where the screen is and
 * goes to another stop, by a press or by the plate dragged sideways; it holds no state of its own and draws no data: the
 * screens keep what they keep (zoom, cursor, loop, filters) and nothing is read again.
 */
export const ARRANGE_STOPS = ['table', 'tiles', 'distribution', 'tracks', 'compare', 'trend'] as const;
export type ArrangeStop = typeof ARRANGE_STOPS[number];
/** The class of the canvas the recordings are drawn on while they go from one arrangement to another (arrangeTravel.ts; listed among the canvases that are no plots: src/test/uiSmoke/plotRegistry.ts). */
export const TRAVEL_LAYER_CLASS = 'arrange-travel';

type ArrangeStrings = Pick<UiStrings, 'arrangeLabel' | 'arrangeFind' | 'arrangeExamine' | 'arrangeFollow' | 'trendOpen' | 'arrangeDistribution' | 'tilesViewTable' | 'tilesViewTiles' | 'arrangeTracks' | 'arrangeCompare'
    | 'hintArrangeTrend' | 'hintArrangeDistribution' | 'hintArrangeTable' | 'hintArrangeTiles' | 'hintArrangeTracks' | 'hintArrangeCompare'>;

/** What the stops from this one on are for, said before it; a line stands between two of them. */
const HEADS: Partial<Record<ArrangeStop, 'arrangeFind' | 'arrangeExamine' | 'arrangeFollow'>> = { table: 'arrangeFind', tracks: 'arrangeExamine', trend: 'arrangeFollow' };

/** Each stop's picture (a 16 × 16 view box, drawn in the text's colour); left out where the window has no room (arrangeStyles.ts). */
const ICONS: Readonly<Record<ArrangeStop, string>> = {
    trend: 'M1 12l4-5 3 2 6-7',
    distribution: 'M2 14V9M6 14V4M10 14V7M14 14v-3',
    table: 'M1 3h14M1 8h14M1 13h14M6 3v10',
    tiles: 'M2 2h5v5H2zM9 2h5v5H9zM2 9h5v5H2zM9 9h5v5H9z',
    tracks: 'M1 3h14v3H1zM1 10h14v3H1z',
    compare: 'M1 11c3 0 3-8 6-8s3 8 8 8M1 13c4 0 5-5 8-5s3 3 6 3',
};

/** A stop's name on the switch. */
export function arrangeStopName(stop: ArrangeStop, strings: ArrangeStrings): string {
    return { trend: strings.trendOpen, distribution: strings.arrangeDistribution, table: strings.tilesViewTable, tiles: strings.tilesViewTiles, tracks: strings.arrangeTracks, compare: strings.arrangeCompare }[stop];
}

function arrangeStopHint(stop: ArrangeStop, strings: ArrangeStrings): string {
    return { trend: strings.hintArrangeTrend, distribution: strings.hintArrangeDistribution, table: strings.hintArrangeTable, tiles: strings.hintArrangeTiles, tracks: strings.hintArrangeTracks, compare: strings.hintArrangeCompare }[stop];
}

/** The next stop from `from` towards `direction` that can be gone to (the ones that cannot are passed over); null where none is. */
export function neighbourStop(from: ArrangeStop, direction: -1 | 1, usable: (stop: ArrangeStop) => boolean): ArrangeStop | null {
    for (let at = ARRANGE_STOPS.indexOf(from) + direction; at >= 0 && at < ARRANGE_STOPS.length; at += direction) {
        if (usable(ARRANGE_STOPS[at])) return ARRANGE_STOPS[at];
    }
    return null;
}

export function arrangeSwitchHtml(strings: ArrangeStrings): string {
    // (The heads are for the eye: a screen reader hears each stop's own hint, which says what it shows.)
    const headOf = (stop: ArrangeStop, at: number): string => { const head = HEADS[stop]; return head ? `${at ? '<span class="arrange-line" aria-hidden="true"></span>' : ''}<span class="arrange-head" aria-hidden="true">${escapeHtml(strings[head])}</span>` : ''; };
    const stops = ARRANGE_STOPS.map((stop, at) => headOf(stop, at)
        + `<button type="button" role="radio" aria-checked="false" tabindex="-1" data-action="arrange-stop" data-stop="${stop}">`
        + `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${ICONS[stop]}"/></svg><span>${escapeHtml(arrangeStopName(stop, strings))}</span></button>`).join('');
    return `<div class="arrange-stops" role="radiogroup" aria-label="${escapeHtml(strings.arrangeLabel)}"><span class="arrange-plate" data-arrange-plate aria-hidden="true"></span>${stops}</div>`
        + '<div class="arrange-note" data-arrange-note aria-hidden="true" hidden></div>';
}

export interface ArrangeSwitchDeps {
    document: Document;
    window: Pick<Window, 'setTimeout' | 'clearTimeout' | 'addEventListener' | 'removeEventListener'>;
    strings: ArrangeStrings;
    /** The row of the file buttons at the top of the page: the switch stands at its right end, and what covers the page below starts under it. */
    row: HTMLElement;
    /** The page's key router: `[` and `]` go to the stop on the left and on the right from anywhere but a text field. */
    keys: Pick<KeyRouter, 'add'>;
    ResizeObserver?: typeof ResizeObserver;
    /** The stop the screen is on now. */
    current(): ArrangeStop;
    /** The stop the screen is on its way to while that one is not open yet: the next key steps on from there. */
    goal?(): ArrangeStop | null;
    /** Why a stop cannot be gone to now (said when it is pressed), or null. */
    refused(stop: ArrangeStop): string | null;
    /** Goes to a stop that is not refused (the one on screen too: back from half-way). */
    go(stop: ArrangeStop): void;
    /** The plate is dragged: the position (0 the first stop, 1 the second …) it stands at. */
    drag(position: number): void;
    /** Says a line to screen readers and in the hint footer. `heard`: to screen readers alone, for what the page shows by itself. */
    say(text: string, heard?: boolean): void;
    /** Whether a view over the page (the help) has the keys. */
    covered?(): boolean;
}

export interface ArrangeSwitch {
    element: HTMLElement;
    /** The screen may be on another stop, or a stop usable or not: the plate and the names follow. */
    sync(): void;
    /** Goes to a stop as a press on its name does; a stop that cannot be gone to says why instead. */
    request(stop: ArrangeStop): void;
    /** Puts the plate at a position between the stops while the recordings are on their way; null: on the arrangement's own stop. */
    place(position: number | null): void;
    inspect(): { current: ArrangeStop; position: number; refused: Partial<Record<ArrangeStop, string>>; note: string };
    dispose(): void;
}

/** How long a refused stop's reason stays under the switch. */
const NOTE_MS = 5000;
/** A press that moved less than this is a press, not a drag of the plate. */
const DRAG_PX = 3;
/** The plate taken up within this much of a stop of where it stands keeps that much from the pointer; farther off it comes to the pointer. */
const GRAB = 0.35;

/** The position on the switch (0 the first stop, 1 the second …) of a place along it: even between any two stops, wherever their names put them. */
export function positionAt(x: number, centres: readonly number[]): number {
    const last = centres.length - 1;
    if (last < 1 || x <= centres[0]) return 0;
    for (let at = 0; at < last; at++) if (x < centres[at + 1]) return at + (x - centres[at]) / Math.max(1e-6, centres[at + 1] - centres[at]);
    return last;
}
/** The place along the switch (px) of a position. */
export function placeAlong(position: number, centres: readonly number[]): number {
    const at = Math.max(0, Math.min(centres.length - 1, position)), first = Math.floor(at), next = Math.min(centres.length - 1, first + 1);
    return centres[first] + (centres[next] - centres[first]) * (at - first);
}
/** The stop nearest a position of those that can be gone to; null where none can. */
export function nearestUsable(position: number, usable: (stop: ArrangeStop) => boolean): ArrangeStop | null {
    let best: ArrangeStop | null = null;
    ARRANGE_STOPS.forEach((stop, at) => { if (usable(stop) && (best === null || Math.abs(at - position) < Math.abs(ARRANGE_STOPS.indexOf(best) - position))) best = stop; });
    return best;
}

export function createArrangeSwitch(deps: ArrangeSwitchDeps): ArrangeSwitch {
    const { document, strings, keys, row } = deps;
    const element = document.createElement('nav');
    element.id = 'arrange-switch';
    element.className = 'arrange-switch';
    element.setAttribute('aria-label', strings.arrangeLabel);
    element.innerHTML = arrangeSwitchHtml(strings);
    row.append(element);
    const part = <T extends HTMLElement>(selector: string): T => {
        const found = element.querySelector<T>(selector);
        if (!found) throw new Error(`arrange switch: no ${selector}`);
        return found;
    };
    const group = part('[role="radiogroup"]');
    const plate = part('[data-arrange-plate]');
    const note = part('[data-arrange-note]');
    const buttons = ARRANGE_STOPS.map(stop => part<HTMLButtonElement>(`[data-stop="${stop}"]`));
    const button = (stop: ArrangeStop): HTMLButtonElement => buttons[ARRANGE_STOPS.indexOf(stop)];

    /** The segments' middles and widths (px from the group's left). */
    let centres: number[] = ARRANGE_STOPS.map(() => 0), widths: number[] = ARRANGE_STOPS.map(() => 0);
    let shown: ArrangeStop | null = null;
    /** The plate follows the pointer while it is dragged (`grab`: how far from the pointer it was taken up); released, it goes to the nearest stop. */
    let drag: { id: number; from: number; moved: boolean; grab: number } | null = null;
    /** The click the browser sends after a drag is no press on the segment the pointer was let go over. */
    let afterDrag = false;
    /** Where the plate stands while the recordings are on their way; null: on the arrangement's stop. */
    let between: number | null = null;
    const position = (): number => between ?? ARRANGE_STOPS.indexOf(shown ?? deps.current());
    let noteTimer: number | undefined;

    /** The plate at its position, as wide as the segments it lies between, and the name it is nearest while it moves. */
    const placePlate = (): void => {
        const at = position(), first = Math.floor(at), next = Math.min(widths.length - 1, first + 1);
        const width = widths[first] + (widths[next] - widths[first]) * (at - first);
        plate.style.width = `${width}px`;
        plate.style.left = `${placeAlong(at, centres) - width / 2}px`;
        const near = between === null ? -1 : Math.round(at);
        buttons.forEach((item, index) => { if (item.classList.contains('is-near') !== (index === near)) item.classList.toggle('is-near', index === near); });
        element.classList.toggle('is-moving', between !== null);
    };
    /** The plate lies on its segment, wherever the names' widths put it; and the page below knows how high the row is. */
    const layout = (): void => {
        const origin = group.getBoundingClientRect().left, boxes = buttons.map(item => item.getBoundingClientRect());
        centres = boxes.map(box => box.left + box.width / 2 - origin);
        widths = boxes.map(box => box.width);
        placePlate();
        document.documentElement.style.setProperty('--top-row-height', `${row.getBoundingClientRect().height}px`);
    };
    const hideNote = (): void => {
        if (noteTimer !== undefined) deps.window.clearTimeout(noteTimer);
        noteTimer = undefined;
        note.hidden = true;
        note.textContent = '';
    };
    /** A refused stop's reason, under the stop: the footer's line alone is easy to miss at the other end of the window. */
    const showNote = (stop: ArrangeStop, text: string): void => {
        hideNote();
        note.textContent = text;
        note.hidden = false;
        // (In the window, 4 px from its edges: the reason may be wider than the switch.)
        const width = document.documentElement.clientWidth, own = note.offsetWidth, left = element.getBoundingClientRect().left;
        const centre = left + group.offsetLeft + centres[ARRANGE_STOPS.indexOf(stop)];
        note.style.left = `${Math.max(4, Math.min(width - own - 4, centre - own / 2)) - left}px`;
        noteTimer = deps.window.setTimeout(hideNote, NOTE_MS);
    };

    const sync = (): void => {
        const current = deps.current();
        for (const stop of ARRANGE_STOPS) {
            const item = button(stop), on = stop === current, reason = on ? null : deps.refused(stop);
            if (item.getAttribute('aria-checked') !== String(on)) {
                item.setAttribute('aria-checked', String(on));
                item.tabIndex = on ? 0 : -1;
            }
            if ((item.getAttribute('aria-disabled') === 'true') !== !!reason) {
                if (reason) item.setAttribute('aria-disabled', 'true'); else item.removeAttribute('aria-disabled');
            }
            const hint = reason ?? arrangeStopHint(stop, strings);
            if (item.dataset.hint !== hint) setHint(item, hint);
        }
        if (current !== shown) {
            shown = current;
            element.dataset.stop = current;
            placePlate();
        }
    };
    const heading = (): ArrangeStop => deps.goal?.() ?? deps.current();
    const request = (stop: ArrangeStop): void => {
        const from = heading();
        if (stop === from) { hideNote(); if (between !== null) deps.go(stop); sync(); return; }
        const reason = deps.refused(stop);
        if (reason) {
            deps.say(reason);
            sync();
            showNote(stop, reason);
            return;
        }
        hideNote();
        deps.go(stop);
        sync();
        if (heading() === stop) deps.say(arrangeStopName(stop, strings), true);
    };
    const step = (direction: -1 | 1): ArrangeStop | null => {
        const next = neighbourStop(heading(), direction, stop => !deps.refused(stop));
        if (next) request(next);
        return next;
    };

    const onClick = (event: Event): void => {
        if (afterDrag) return;
        const stop = (event.target as Element | null)?.closest<HTMLElement>('button[data-stop]')?.dataset.stop as ArrangeStop | undefined;
        if (stop) request(stop);
    };
    /** The plate let go: on the nearest stop, or, where that one cannot be gone to (it says why), on the nearest that can. */
    const settle = (at: number): void => {
        const nearest = ARRANGE_STOPS[Math.round(at)], reason = nearest === deps.current() ? null : deps.refused(nearest);
        if (!reason) { if (nearest === deps.current()) { hideNote(); deps.go(nearest); sync(); } else request(nearest); return; }
        deps.say(reason);
        showNote(nearest, reason);
        const instead = nearestUsable(at, stop => stop === deps.current() || !deps.refused(stop)) ?? deps.current();
        deps.go(instead);
        sync();
    };
    const positionOf = (event: PointerEvent): number => positionAt(event.clientX - group.getBoundingClientRect().left, centres);
    const onDown = (event: PointerEvent): void => {
        if (event.button !== 0) return;
        // A new press: its click is its own, however busy the page is with the arrangement the drag went to (a timer waits then).
        afterDrag = false;
        const grab = positionOf(event) - position();
        drag = { id: event.pointerId, from: event.clientX, moved: false, grab: Math.abs(grab) > GRAB ? 0 : grab };
    };
    const onMove = (event: PointerEvent): void => {
        if (!drag || event.pointerId !== drag.id) return;
        // (Let go outside the switch before it was a drag: the release was not told here.)
        if (!drag.moved && event.buttons === 0) { drag = null; return; }
        if (!drag.moved && Math.abs(event.clientX - drag.from) < DRAG_PX) return;
        if (!drag.moved) { drag.moved = true; group.setPointerCapture?.(event.pointerId); hideNote(); element.classList.add('is-dragging'); }
        between = Math.max(0, Math.min(ARRANGE_STOPS.length - 1, positionOf(event) - drag.grab));
        placePlate();
        deps.drag(between);
    };
    /** A press that was no drag yet is over once the pointer is let go, or presses again, anywhere else on the page: a later drag of something else that crosses the switch is not its own. */
    const onElsewhere = (event: PointerEvent): void => {
        if (drag && !drag.moved && event.pointerId === drag.id && !group.contains(event.target as Node | null)) drag = null;
    };
    const onUp = (event: PointerEvent): void => {
        if (!drag || event.pointerId !== drag.id) return;
        const { moved } = drag, at = position(), cancelled = event.type === 'pointercancel';
        drag = null;
        element.classList.remove('is-dragging');
        // (A press without a drag is the click's: onClick.)
        if (!moved) return;
        afterDrag = true;
        deps.window.setTimeout(() => { afterDrag = false; }, 0);
        // Where nothing travels (reduced motion) the plate goes to its stop at once; else the motion moves it on.
        between = null;
        if (cancelled) { deps.go(deps.current()); sync(); } else settle(at);
        placePlate();
    };
    // A press of the pointer keeps the focus where it was: Space then plays, and the arrows are the arrangement's, not the stop's.
    element.addEventListener('mousedown', event => event.preventDefault());
    element.addEventListener('click', onClick);
    group.addEventListener('pointerdown', onDown);
    group.addEventListener('pointermove', onMove);
    group.addEventListener('pointerup', onUp);
    group.addEventListener('pointercancel', onUp);
    const ELSEWHERE = ['pointerdown', 'pointerup', 'pointercancel'] as const;
    for (const type of ELSEWHERE) deps.window.addEventListener(type, onElsewhere, true);

    const removeKeys = keys.add({
        // In front of the plots: an arrow on a focused stop is the switch's, whatever plot the pointer rests on.
        layer: 'widget',
        keydown(event) {
            if (event.ctrlKey || event.metaKey || event.altKey || deps.covered?.()) return false;
            const onStops = group.contains(event.target as Node | null);
            let direction: -1 | 1 | null = null;
            if ((event.key === '[' || event.key === ']') && !isTextEntryTarget(event.target)) direction = event.key === '[' ? -1 : 1;
            else if (onStops && (event.key === 'ArrowLeft' || event.key === 'ArrowUp')) direction = -1;
            else if (onStops && (event.key === 'ArrowRight' || event.key === 'ArrowDown')) direction = 1;
            if (direction === null) return false;
            event.preventDefault();
            const next = step(direction);
            // The focus goes with the choice, as in any group of radio buttons.
            if (next && onStops) button(next).focus();
            return true;
        },
    });
    const observer = deps.ResizeObserver ? new deps.ResizeObserver(layout) : null;
    observer?.observe(element);
    observer?.observe(row);
    sync();
    layout();

    return {
        element,
        sync,
        request,
        place(at) {
            if (drag?.moved || at === between) return;
            between = at;
            placePlate();
        },
        inspect: () => ({
            current: deps.current(),
            position: position(),
            refused: Object.fromEntries(ARRANGE_STOPS.flatMap(stop => { const reason = deps.refused(stop); return reason ? [[stop, reason]] : []; })),
            note: note.hidden ? '' : note.textContent ?? '',
        }),
        dispose() {
            removeKeys();
            for (const type of ELSEWHERE) deps.window.removeEventListener(type, onElsewhere, true);
            observer?.disconnect();
            hideNote();
            element.remove();
        },
    };
}
