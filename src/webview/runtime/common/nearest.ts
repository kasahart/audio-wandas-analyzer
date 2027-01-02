/**
 * The recording whose sound stands for a median's: of the recordings the median is taken from, the one whose averaged
 * spectrum is nearest to it (compare/nearestRecording.ts finds it). A median is a calculated line and has no sound, so
 * what is heard for it is always named beside the button that plays it.
 */
import type { UiStrings } from '../../../shared/i18n/strings';

export type Nearest =
    /** It is known: its file, and its name as the list says it. */
    | { state: 'ready'; file: string; name: string }
    /** The recordings are being read. */
    | { state: 'reading' }
    /** More recordings than are read unasked (common/unaskedLimit.ts): a press asks for them. */
    | { state: 'held'; count: number }
    /** There is none, and why. */
    | { state: 'none'; why: string };

export type NearestStrings = Pick<UiStrings, 'nearestName' | 'nearestReading' | 'nearestHeld' | 'nearestNone' | 'hintNearest' | 'hintNearestReading' | 'hintNearestHeld'>;

/** What is written beside ▶, and what the button's hint says. */
export function nearestWords(near: Nearest, strings: NearestStrings): { label: string; hint: string } {
    switch (near.state) {
        case 'ready': return { label: strings.nearestName.replace('{name}', () => near.name), hint: strings.hintNearest.replace('{name}', () => near.name) };
        case 'reading': return { label: strings.nearestReading, hint: strings.hintNearestReading };
        case 'held': return { label: strings.nearestHeld.replace('{n}', String(near.count)), hint: strings.hintNearestHeld.replace('{n}', String(near.count)) };
        case 'none': return { label: strings.nearestNone, hint: near.why };
    }
}
