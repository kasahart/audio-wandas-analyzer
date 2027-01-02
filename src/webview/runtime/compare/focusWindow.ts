/**
 * The small window over the comparison's spectrum (docs/display-rules.md R6): the spectrogram of the recording whose
 * line is touched. The pointer resting on a line shows it, another line replaces it, and a click pins it, so that the
 * lines crossed on the way to the window leave it as it is. The figure under it never moves. Not pinned, the window
 * takes no pointer, and stands on the other side of the figure from it.
 *
 * It computes nothing: which recordings have such a picture, and its scan, are the comparison's (paint's `at`).
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { rangePopoverStrings } from '../../../shared/i18n/strings';
import { fileOfKey } from '../../../shared/dataset/datasetTable';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import type { FigureAnswers } from '../../answers/figureRequests';
import { createFocusPictureScreen, type FocusRecording } from '../../screens/focusPicture';
import type { PictureGestures } from '../../screens/pictureFrame';
import { keyRouterFor } from '../../shell/keyRouter';
import { hintAttr } from '../common/hintFooter';

/** How long the pointer rests on a line before its recording is asked for (ms): lines passed by ask for nothing. */
export const FOCUS_REST_MS = 120;
/** The room kept between the pointer and the window (CSS px). */
const KEEP_OFF_PX = 16;

/** What the comparison shows: each recording's picture (asked for by being named), or null for a line that is not one recording's. */
export interface FocusAt {
    /** The lines drawn: a recording taken out of the comparison has none, and its window goes with it. */
    lines: ReadonlyArray<unknown>;
    of(path: string): (FocusRecording & { colour: string }) | null;
}

export interface FocusWindowDeps {
    document: Document;
    strings: UiStrings;
    /** The comparison's figure, which the window lies over. */
    host: HTMLElement;
    figures: FigureAnswers;
    ResizeObserver?: typeof ResizeObserver;
    gestures: PictureGestures;
    /** Where the sound of a recording that is no track is (s); null: none of it sounds, and the cursor is the tracks'. */
    cursorOf?(path: string): number | null;
    /** The recording that sounds, a track or not; null: none does. */
    sounding?(): string | null;
    hint(text: string): void;
    pictureHint(): string;
    /** The recording is heard from a time as a press on its picture is; the answer takes it back. */
    touched: (path: string, seconds: number, hz?: number) => (() => void) | void;
    letGo?: (keys: readonly string[]) => void;
    /** Another recording is shown, or none: the comparison is painted again (and asks for its picture). */
    rerender(): void;
}

export interface FocusWindow {
    /** The recording whose line the pointer or the keys read now; null: none's. */
    read(path: string | null): void;
    /** The frequency read there, and where it is in the figure (px from its left). */
    across(hz: number | null, px?: number | null): void;
    /** A click on a recording's line, at a frequency; returns how to take it back. */
    pick(path: string, hz?: number): (() => void) | undefined;
    /** What a click on the line read does, for the hint line; null: none is read. */
    hintNow(): string | null;
    /** Paints the window for what the comparison shows; null: its lines have no spectrograms. */
    paint(at: FocusAt | null): void;
    marks(): void;
    /** ✕ (`stage-focus-close`) and the way to its other side (`stage-focus-side`); false for any other action. */
    act(action: string | null | undefined): boolean;
    dispose(): void;
}

export function createFocusWindow(deps: FocusWindowDeps): FocusWindow {
    const { document, host, strings } = deps, window = document.defaultView;
    let at: FocusAt | null = null;
    let shown: string | null = null, pinned = false, reading: string | null = null, hz: number | null = null;
    /** Where the frequency read is (px from the figure's left), and the recording that sounded when it was last looked at. */
    let readPx: number | null = null, heard: string | null = null;
    let rest: number | undefined;
    /** The pointer left the figure, whose readout keeps the line last read: coming back to that line says nothing new, and shows it again. */
    let away = false;
    /** The pointer is on the figure: the window keeps off it, and is not placed by what is read. */
    let over = false;
    const box = document.createElement('div');
    box.className = 'stage-focus';
    box.hidden = true;
    box.setAttribute('role', 'group');
    box.innerHTML = `<div class="stage-focus-head"><i data-focus-colour></i><span class="stage-focus-name" data-focus-name></span><span class="plot-readout" data-plot-readout data-focus-readout hidden><span class="plot-readout-name"></span><span class="plot-readout-values"></span></span><span class="stage-focus-note" data-focus-note>${escapeHtml(strings.stageFocusPin)}</span>`
        + `<button type="button" class="tb-btn" data-action="stage-focus-side" aria-label="${escapeHtml(strings.stageFocusSide)}"${hintAttr(strings.stageFocusSide)}>⇄</button>`
        + `<button type="button" class="tb-btn" data-action="stage-focus-close" aria-label="${escapeHtml(strings.stageFocusClose)}"${hintAttr(strings.stageFocusClose)}>✕</button></div><div class="stage-focus-figure" data-focus-figure></div>`;
    const part = <T extends HTMLElement>(name: string): T => box.querySelector<T>(`[data-focus-${name}]`) as T;
    const buttons = box.querySelectorAll<HTMLButtonElement>('button');
    /** Another recording sounds than the one shown: where it is says nothing of this picture. */
    const otherSounds = (): boolean => { const now = deps.sounding?.() ?? null; return now !== null && shown !== null && now !== fileOfKey(shown); };
    const screen = createFocusPictureScreen({
        document, host: part('figure'), readout: part('readout'), answers: deps.figures, words: { ...strings, range: rangePopoverStrings(strings) }, label: strings.stageFocusLabel, waiting: strings.stageFocusWaiting,
        gestures: { ...deps.gestures, cursor: () => (otherSounds() ? null : (shown !== null ? deps.cursorOf?.(shown) ?? null : null) ?? deps.gestures.cursor()), touched: (path, seconds, hz) => deps.touched(path, seconds, hz) ?? ((): void => undefined) },
        hint: where => { if (where) deps.hint(where === 'plot' ? deps.pictureHint() : strings.compareHintAxis); },
        ...(deps.ResizeObserver ? { ResizeObserver: deps.ResizeObserver } : {}), ...(deps.letGo ? { letGo: deps.letGo } : {}),
    });
    const still = (): void => { if (rest !== undefined) window?.clearTimeout(rest); rest = undefined; };
    const sync = (): void => {
        box.classList.toggle('is-pinned', pinned);
        for (const button of buttons) button.hidden = !pinned;
        part('note').hidden = pinned;
        if (reading === shown) screen.follow(hz);
    };
    const show = (path: string | null, pin: boolean): void => {
        still();
        const other = path !== shown;
        shown = path;
        pinned = pin && path !== null;
        sync();
        if (other) deps.rerender();
    };
    /** Shows the recording read once the pointer has rested on its line. */
    const askAtRest = (): void => {
        still();
        if (reading === null || pinned || reading === shown) return;
        const next = reading;
        rest = window?.setTimeout(() => { rest = undefined; if (reading === next && !pinned) show(next, false); }, FOCUS_REST_MS);
    };
    const keepOff = (event: PointerEvent): void => {
        over = true;
        if (away) { away = false; askAtRest(); }
        if (pinned || box.hidden) return;
        /** How far the pointer is from the window where it stands now (CSS px); 0: under it. */
        const gap = (): number => {
            const own = box.getBoundingClientRect();
            return Math.hypot(Math.max(own.left - event.clientX, event.clientX - own.right, 0), Math.max(own.top - event.clientY, event.clientY - own.bottom, 0));
        };
        const here = gap();
        if (here >= KEEP_OFF_PX) return;
        // (Only to a side that is farther from the pointer: where neither is, in a small figure, it stays and does not flicker.)
        box.classList.toggle('is-aside');
        if (gap() <= here) box.classList.toggle('is-aside');
    };
    /** Shown, it stands off the frequency read, where its other place does (a button reads one with no pointer on the figure). */
    const offRead = (): void => {
        if (readPx === null || box.hidden) return;
        const covers = (): boolean => { const own = box.getBoundingClientRect(), x = host.getBoundingClientRect().left + (readPx ?? 0); return x > own.left - KEEP_OFF_PX && x < own.right + KEEP_OFF_PX; };
        if (!covers()) return;
        box.classList.toggle('is-aside');
        if (covers()) box.classList.toggle('is-aside');
    };
    /** A kept window goes to the recording that begins to sound, where the comparison has its picture: what is heard is what is seen. */
    const followSound = (): void => {
        const now = deps.sounding?.() ?? null;
        if (now === heard) return;
        heard = now;
        if (!pinned || !otherSounds() || now === null || shown === null) return;
        // (Of a file's channels in the comparison, the one seen of the recording before.)
        const own = at?.lines.filter((line): line is string => typeof line === 'string' && fileOfKey(line) === now) ?? [], channel = shown.slice(fileOfKey(shown).length);
        const next = own.find(line => line.slice(now.length) === channel) ?? own[0];
        if (next !== undefined && at?.of(next)) show(next, true);
    };
    const left = (): void => { still(); away = true; over = false; if (!pinned && shown !== null) show(null, false); };
    host.addEventListener('pointermove', keepOff);
    host.addEventListener('pointerleave', left);
    // One Esc takes the pin off: in front of the comparison's own Esc, which leaves it.
    const removeKeys = window ? keyRouterFor(window).add({
        layer: 'popover',
        keydown(event) {
            if (event.key !== 'Escape' || !pinned || box.hidden || box.closest('[hidden]')) return false;
            event.preventDefault();
            show(null, false);
            return true;
        },
    }) : () => undefined;
    return {
        read(path) {
            reading = path !== null && at ? path : null;
            sync();
            askAtRest();
        },
        across(next, px = null) { readPx = px; if (!pinned && !over) offRead(); if (next !== null) { hz = next; if (reading !== null && reading === shown) screen.follow(hz); } },
        pick(path, pressed) {
            if (!at) return undefined;
            const before = { shown, pinned };
            reading = path;
            show(path, true);
            const quiet = deps.touched(path, deps.gestures.region()?.start ?? 0, pressed);
            return () => { quiet?.(); show(before.shown, before.pinned); };
        },
        hintNow: () => (reading === null ? null : strings.hintStageFocus),
        paint(next) {
            at = next;
            const of = shown !== null && next?.lines.includes(shown) ? next.of(shown) : null;
            const came = box.hidden && !!of;
            box.hidden = !of;
            box.dataset.path = of?.path ?? '';
            if (!of) {
                shown = null;
                pinned = false;
                // (A line the pointer rests on already is still asked for: this paint can be the one of the window going.)
                if (!next) { still(); reading = null; }
                screen.hide();
                return;
            }
            if (box.parentElement !== host) host.append(box);
            if (came) offRead();
            part('colour').style.background = of.colour;
            const name = part('name');
            if (name.textContent !== of.name) { name.textContent = of.name; name.title = of.name; }
            box.setAttribute('aria-label', `${strings.stageFocusLabel}: ${of.name}`);
            sync();
            screen.show(of);
            sync();
        },
        marks() { followSound(); screen.marks(); },
        act(action) {
            if (action === 'stage-focus-side') { box.classList.toggle('is-aside'); return true; }
            if (action !== 'stage-focus-close') return false;
            show(null, false);
            return true;
        },
        dispose() { still(); removeKeys(); host.removeEventListener('pointermove', keepOff); host.removeEventListener('pointerleave', left); screen.hide(); box.remove(); },
    };
}
