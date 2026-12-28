/**
 * The keys of the page beside those of its plots and menus: the listened frame's handle, what Esc closes, and the
 * tracks' keys (Space, the arrows, the toolbar's shortcuts), each a context of shell/keyRouter.ts. Each function returns
 * what takes its contexts off again.
 */
import type { KeyRouter } from '../../shell/keyRouter';
import { eventTarget } from '../common/domAdapter';
import { attachGlobalKeyboardListeners, keepAltDragFromMenuBar } from '../common/globalKeyboardEvents';
import type { LayoutSettings } from '../common/layoutSettings';
import { arrowCursorStep, isTextEntryTag, type GlobalShortcutAction } from '../common/shortcuts';
import { plotUnderPointer } from '../common/trackPointerEvents';
import type { TrackId } from '../common/types';
import type { PlaybackController } from '../playback/playbackController';
import type { ListenedFrame } from './listenedFrame';

export interface ClosingKeysDeps {
    document: Document;
    layout: Pick<LayoutSettings, 'listBeside' | 'sidebarCollapsed' | 'spectrumMaximized'>;
    frame: Pick<ListenedFrame, 'key' | 'keyReleased' | 'clear'>;
    playback: Pick<PlaybackController, 'waitingTrackId' | 'stop'>;
    /** The help, the settings or an axis's range lies over the page. */
    covered(): boolean;
    /** The list of recordings open over the figures is folded. */
    foldList(): void;
    /** Ends the toolbar's Zoom; false: it was not on. */
    endZoomDrag(): boolean;
    restoreSpectrum(): void;
}

/** The frame's handle, and what Esc closes, from the front to the back. */
export function attachClosingKeys(router: Pick<KeyRouter, 'add'>, deps: ClosingKeysDeps): () => void {
    const held: Array<() => void> = [];
    // The frame's handle with the focus (frameControls.ts): the arrow keys move the frame, Delete takes it away.
    // In front of the plot under the pointer, as a focused resize edge's keys are.
    held.push(router.add({
        layer: 'widget',
        keydown(e) {
            if (!eventTarget(e)?.closest?.('[data-action="frame-handle"]') || deps.covered() || e.metaKey) return false;
            if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                deps.frame.key(e.key, e.shiftKey ? 'far' : e.ctrlKey || e.altKey ? 'near' : 'whole');
                e.preventDefault();
                return true;
            }
            if (e.key === 'Delete' || e.key === 'Backspace') { deps.frame.clear(); e.preventDefault(); return true; }
            return false;
        },
        keyup(e) {
            if (e.key.startsWith('Arrow')) deps.frame.keyReleased();
            return false;
        },
    }));
    // The list open over the figures is closed by Esc, before a view behind it; its own menus and fields first.
    held.push(router.add({
        layer: 'step-bar',
        keydown(e) {
            if (e.key !== 'Escape' || deps.layout.listBeside || deps.layout.sidebarCollapsed || !!deps.document.querySelector('.entry-screen.is-max:not([hidden])') || deps.covered() || isTextEntryTag(eventTarget(e)?.tagName)) return false;
            deps.foldList();
            return true;
        },
    }));
    // Esc takes back a press whose sound is still being made, before it closes a view (the table, the comparison).
    held.push(router.add({
        layer: 'entry',
        keydown(e) {
            const waiting = deps.playback.waitingTrackId;
            if (e.key !== 'Escape' || waiting === null || isTextEntryTag(eventTarget(e)?.tagName)) return false;
            deps.playback.stop(waiting, { keepCursor: true });
            return true;
        },
    }));
    held.push(router.add({
        layer: 'lanes',
        keydown(e) {
            // A text field (the offset editor) uses Esc to cancel its own edit.
            if (e.key !== 'Escape' || deps.covered() || isTextEntryTag(eventTarget(e)?.tagName)) return false;
            // Esc ends the toolbar's Zoom first, then a maximized spectrum.
            if (deps.endZoomDrag()) return true;
            if (!deps.layout.spectrumMaximized) return false;
            deps.restoreSpectrum();
            return true;
        },
    }));
    return () => { for (const dispose of held) dispose(); };
}

export interface TrackKeysDeps {
    document: Document;
    playback: Pick<PlaybackController, 'toggle'>;
    act: (action: GlobalShortcutAction) => void;
    /** The track that sounds, or whose sound is being made; the one a ▶ that names none plays; the one an element belongs to. */
    sounding(): TrackId | null;
    trackAtHand(): TrackId | undefined;
    trackOf(element: Pick<Element, 'getAttribute'>): TrackId | null;
    /** The tracks' time span (s), and the part of it on screen (0..1). */
    spanSeconds(): number;
    zoom: { readonly start: number; readonly end: number };
    moveCursorBy(norm: number): void;
    /** The spectra at the cursor are asked for at once. */
    askAtCursor(): void;
}

/** The tracks' keys, at the back of every other; and Alt+drag on any plot leaves the keyboard in the page. */
export function attachTrackKeys(router: Pick<KeyRouter, 'add'>, deps: TrackKeysDeps): () => void {
    const view = deps.document.defaultView;
    const releaseAlt = view ? keepAltDragFromMenuBar(view) : undefined;
    const removeKeys = attachGlobalKeyboardListeners(router, deps.document, {
        helpOverlay: () => deps.document.getElementById('help-overlay'),
        runShortcut: deps.act,
        togglePlayback(target, active) {
            // What sounds stops, whichever row has the focus (a frame dragged on another row takes it), as Stop in the bar does.
            // Else the focused canvas's recording, which is named on the row that holds it.
            const trackId = deps.sounding() ?? (target === 'focused-track'
                ? active && deps.trackOf(active.closest?.('[data-track-id]') ?? active)
                : deps.trackAtHand());
            if (trackId) {
                deps.playback.toggle(trackId);
            }
        },
        stepCursor(direction, shiftKey, active) {
            if (!active) {
                return;
            }
            // The pointer on another plot (one showing nothing yet too): the key is that plot's, never the
            // focused lane's time (R7).
            const under = plotUnderPointer(deps.document);
            if (under && under !== active) {
                return;
            }
            const step = arrowCursorStep(shiftKey, deps.spanSeconds(), deps.zoom.start, deps.zoom.end, (active as HTMLCanvasElement).width || 800);
            deps.moveCursorBy(direction * step);
        },
        arrowReleased: () => deps.askAtCursor(),
    });
    return () => { removeKeys(); releaseAlt?.(); };
}
