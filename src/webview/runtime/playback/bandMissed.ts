/**
 * A frequency pressed that the band ▶ plays through leaves out (#1580): the sound of that press lacks what was pressed.
 * It is said at the pointer's readout, in the room the readout has (so nothing moves), with the way to switch the band
 * off. The band is the user's: nothing switches it off by itself. The words go with the next press, or once the
 * frequency is heard.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { frequencyText } from '../../../shared/utils/numberText';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { hintAttr } from '../common/hintFooter';
import { heardBandText, type HeardBand } from './bandAudio';

/** Whether a sound through the band lacks the frequency: outside the band alone, or inside the one left out. */
export function bandLacks(band: HeardBand | null, hz: number): boolean {
    return !!band && (hz < band.low || hz > band.high) !== !!band.without;
}

export interface BandMissedDeps {
    document: Document;
    strings: Pick<UiStrings, 'bandMissed' | 'bandMissedOff' | 'hintBandMissedOff' | 'bandWithout'>;
    heard(): HeardBand | null;
    /** The readout of the arrangement on screen (R7). */
    readout(): HTMLElement | null;
    /** The band is listened through no more; it stays placed. */
    switchOff(): void;
    announce(text: string): void;
}

export interface BandMissed {
    /**
     * A press on a picture: the sound it began is at that frequency (Hz), null where it has none (a waveform) or began
     * no sound. `readout`: the figure's own, where it is not the arrangement's. Returns how to take its words back.
     */
    pressed(this: void, hz: number | null, readout?: HTMLElement): () => void;
    /** The band, or how it is heard, has changed. */
    sync(this: void): void;
}

export function createBandMissed(deps: BandMissedDeps): BandMissed {
    const { strings } = deps;
    let at: number | null = null;
    /** The readout of the figure pressed, for as long as the arrangement is the one it was pressed in. */
    let own: { readout: HTMLElement; beside: HTMLElement | null } | null = null;
    const note = deps.document.createElement('span');
    note.className = 'band-missed';
    note.innerHTML = `<span class="band-missed-text"></span><button type="button" class="tb-btn" data-action="band-missed-off"${hintAttr(strings.hintBandMissedOff)}>${escapeHtml(strings.bandMissedOff)}</button>`;
    const words = note.firstElementChild as HTMLElement;
    note.querySelector('button')?.addEventListener('click', () => deps.switchOff());
    const sync = (): void => {
        const band = deps.heard();
        if (at === null || !band || !bandLacks(band, at)) { at = null; note.remove(); return; }
        const text = strings.bandMissed.replace('{hz}', () => frequencyText(at ?? 0)).replace('{band}', () => heardBandText(band, strings.bandWithout));
        const usual = deps.readout(), host = own && own.beside === usual && !own.readout.parentElement?.closest('[hidden]') ? own.readout : usual;
        // (After the name and the values, which the Figure writes by their places.)
        if (host && note.parentElement !== host) host.append(note);
        if (words.textContent === text) return;
        words.textContent = text;
        words.title = text;
        deps.announce(text);
    };
    const pressed = (hz: number | null, readout?: HTMLElement): (() => void) => {
        at = hz;
        own = readout ? { readout, beside: deps.readout() } : null;
        words.textContent = '';
        sync();
        return () => { at = null; note.remove(); };
    };
    return { pressed, sync };
}
