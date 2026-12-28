/** The one cursor of the tracks' shared time: moved from anywhere on the page, and the time it is at written beside the ruler. */
import { formatClockTime } from '../../../shared/utils/format';
import type { LaneViewState } from './laneViewState';
import type { TrackStore } from './trackStore';

export interface CursorPlaceDeps {
    document: Document;
    store: Pick<TrackStore, 'globalSpan'>;
    view(): Pick<LaneViewState, 'cursor' | 'hover' | 'setCursor'>;
    /** Spectra asked for at the old place are stale. */
    left(): void;
    /** It stands at another place: what shows it follows. */
    moved(): void;
    askAtCursor(): void;
}

export function createCursorPlace(deps: CursorPlaceDeps) {
    const { document, store } = deps;
    const secondsAt = (norm: number): number => { const span = store.globalSpan(); return span.startSec + norm * span.spanSec; };
    /** The readout says the time at `norm`. */
    function show(norm: number): void {
        const readout = document.getElementById('cursor-display');
        if (readout) readout.textContent = formatClockTime(secondsAt(norm));
    }
    /**
     * The cursor moved to `norm` (clamped to the tracks): its readouts follow, and spectra asked for at the old
     * place are stale, except while playing, whose own requests keep up with it.
     */
    function move(norm: number, playing = false): void {
        if (!playing) deps.left();
        deps.view().setCursor(norm, playing ? 'cursor' : 'all');
        deps.moved();
        // Where the cursor is on the lanes' time axis (s), for the test that a lane's click moves it to the time read (R7, R13).
        const lanes = document.getElementById('tracks-wrapper');
        if (lanes) lanes.dataset.cursorAt = String(secondsAt(norm));
    }
    return {
        move, show,
        /** The pointer's time, or the cursor's where there is none. */
        showNow(this: void): void { const view = deps.view(); show(view.hover ?? view.cursor); },
        /** To a place, whose spectra are asked for at once. */
        settle(this: void, norm: number): void { move(norm); deps.askAtCursor(); },
        /** As `settle`, to a time (s), within the tracks. */
        settleAt(this: void, seconds: number): void {
            const span = store.globalSpan();
            if (!(span.spanSec > 0)) return;
            move(Math.min(1, Math.max(0, (seconds - span.startSec) / span.spanSec)));
            deps.askAtCursor();
        },
    };
}
