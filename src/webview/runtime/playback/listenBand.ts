/**
 * The band every ▶ plays through (an Alt+drag on the cursor spectrum, a drag on a picture or a typed one picks it),
 * and how its sound is coming along. The one place that holds it: the screens read it here and are told of a change.
 * It can be switched off and stay placed: `now` is the band placed (what is drawn and moved), `heard` the one listened through.
 */
import type { BandAudio, ListenBand } from './bandAudio';

export interface ListenBandDeps {
    /** The clips made through the band: of no use once it changes. */
    audio: Pick<BandAudio, 'clear'>;
    /** Before the band changes: what sounds through the one before still does. */
    changing(next: ListenBand | null): void;
    /** The band has changed: what plays through the old one stops, and what shows it is drawn again. */
    changed(): void;
}

/** The sound of a press: being made, or not to be had (`why`). */
export interface ListenBandSound { state: 'making' | 'failed'; why?: string }

export type ListenBandState = ReturnType<typeof createListenBand>;

export function createListenBand(deps: ListenBandDeps) {
    let band: ListenBand | null = null;
    let sound: ListenBandSound | null = null;
    /** Whether the band placed is listened through. */
    let through = true;

    const same = (next: ListenBand | null): boolean => next?.low === band?.low && next?.high === band?.high;
    /** A band set is listened through, also the one placed already and switched off (`on`: an undo puts it back as it was). */
    function set(next: ListenBand | null, on = true): void {
        if (same(next) && (next === null || on === through)) return;
        deps.changing(next);
        band = next;
        through = next === null || on;
        sound = null;
        deps.audio.clear();
        deps.changed();
    }
    /** The frequency an edge is kept to: 10 Hz over 1 kHz, 1 Hz under. */
    const round = (hz: number): number => (hz >= 1000 ? Math.round(hz / 10) * 10 : Math.round(hz));

    return {
        /** The band; null: the recordings as they are. */
        now: (): ListenBand | null => band,
        /** The band listened through; null: none is placed, or it is switched off. */
        heard: (): ListenBand | null => (through ? band : null),
        off: (): boolean => !through,
        /** Listens through the band placed, or not; it stays placed. Who switches tells what plays (bottomBar.ts). */
        listenThrough(on: boolean): void {
            if (band === null || on === through) return;
            through = on;
            sound = null;
        },
        set: (next: ListenBand | null): void => set(next),
        /** The band between two frequencies dragged over, in either order; the answer takes it back (a double click's first press). */
        pick(x: readonly [number, number]): () => void {
            const before = band, beforeOn = through;
            const low = round(Math.max(0, Math.min(x[0], x[1]))), high = round(Math.max(x[0], x[1]));
            // (Dragged to where it is, it stays as it is, switched off too.)
            if (high > low && !same({ low, high })) set({ low, high });
            return () => set(before, beforeOn);
        },
        /** A press waits for the band's sound, or could not have it; null: neither. */
        sounding(next: ListenBandSound | null): void { sound = next; },
        making: (): boolean => sound?.state === 'making',
    };
}
