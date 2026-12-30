/**
 * The two spectra asked of the backend for the cursor spectrum's figure: every shown track's at the time cursor
 * (cursorAnswers.ts), and the one held at a time of its own (heldSpectrum.ts).
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import type { HostInboundMessage } from '../common/hostMessaging';
import { createCursorAnswers, type CursorAnswersDeps } from './cursorAnswers';
import { createHeldSpectrum } from './heldSpectrum';
import type { TrackRecord, TrackStore } from './trackStore';

export function createCursorSpectra(deps: CursorAnswersDeps & { strings: UiStrings }) {
    const cursorAnswers = createCursorAnswers(deps);
    const heldSpectrum = createHeldSpectrum({
        strings: deps.strings, now: deps.now, messaging: deps.messaging, trackStore: deps.trackStore, answers: cursorAnswers,
        analysisId: () => deps.analysisId(), folded: () => deps.folded(), trackOf: (index, answer) => deps.trackOf(index, answer),
        bandsPerOctave: () => deps.settings().bandsPerOctave,
        redraw() { cursorAnswers.repaint(); deps.drawLanes('all'); deps.answered(); },
    });
    return {
        cursorAnswers, heldSpectrum,
        /** Asks for every track's spectrum at a cursor and the held line's; whether one is still on its way. */
        askEverySpectrum: (cursor: number): boolean => {
            cursorAnswers.askEvery(cursor);
            heldSpectrum.ask();
            return cursorAnswers.waiting() || heldSpectrum.waiting();
        },
        takeSpectrum: (msg: HostInboundMessage): void => { cursorAnswers.handle(msg); heldSpectrum.handle(msg); },
    };
}

/** The track whose line the hold button holds: the chosen recording's, or the first on show. */
export function trackToHold(store: Pick<TrackStore, 'displayOrder' | 'require'>, chosen: TrackRecord | null | undefined): TrackRecord | null {
    if (chosen) return chosen;
    const first = store.displayOrder.find(id => !store.require(id).runtime.hidden);
    return first === undefined ? null : store.require(first);
}
