/** What the cursor spectrum is drawn in: its FFT's lines, or bands of an octave or a third of one, with their buttons. */
import type { UiStrings } from '../../../shared/i18n/strings';
import { buttonMatching } from '../common/domAdapter';
import { setHint } from '../common/hintFooter';
import type { SpectrumBandsSetting } from '../common/types';

export interface SpectrumBandsDeps {
    document: Document;
    strings: Pick<UiStrings, 'hintSpectrumOctave1' | 'hintSpectrumOctave3' | 'hintOctaveDisabledByPair'>;
    /** As saved. */
    initial: unknown;
    /** A pair is shown, which has an FFT axis alone. */
    paired(): boolean;
    /** Set to another, which is saved and asked for. */
    changed(next: SpectrumBandsSetting): void;
}

export function createSpectrumBands(deps: SpectrumBandsDeps) {
    const { document, strings } = deps;
    let shown: SpectrumBandsSetting = deps.initial === 1 || deps.initial === 3 ? deps.initial : 0;
    const button = (action: string): HTMLButtonElement | null => buttonMatching(document, `[data-action="${action}"]`);
    function set(next: SpectrumBandsSetting): void {
        if ((next !== 0 && deps.paired()) || next === shown) return;
        shown = next;
        for (const [action, bands] of [['spectrum-fft', 0], ['spectrum-octave-1', 1], ['spectrum-octave-3', 3]] as const) {
            button(action)?.classList.toggle('is-active', bands === next);
            button(action)?.setAttribute('aria-pressed', String(bands === next));
        }
        deps.changed(next);
    }
    return {
        now: (): SpectrumBandsSetting => shown,
        set,
        /** A pair is shown or left: the bands are off while it is. */
        pairShown(pair: boolean): void {
            if (pair) set(0);
            for (const [action, hint] of [['spectrum-octave-1', strings.hintSpectrumOctave1], ['spectrum-octave-3', strings.hintSpectrumOctave3]] as const) {
                const octave = button(action);
                if (!octave) continue;
                octave.disabled = pair;
                setHint(octave, pair ? strings.hintOctaveDisabledByPair : hint);
            }
        },
    };
}
