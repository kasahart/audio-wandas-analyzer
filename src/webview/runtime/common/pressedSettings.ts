/** Two settings of the page that a button shows: a plain drag that zooms (the next one alone), and the scale of every frequency axis. */
import type { UiStrings } from '../../../shared/i18n/strings';

const buttons = (document: Document, action: string): HTMLElement[] => Array.from(document.querySelectorAll<HTMLElement>(`[data-action="${action}"]`));

/**
 * A plain drag on a row places what is listened to (its loop, and on the spectrogram its band); the toolbar's Zoom
 * is armed while this is on: the next plain drag on a row zooms into its box instead, as an Alt+drag does at any
 * time. The zoom ends it, as do Esc and the button again. The rows ask it at each press.
 */
export function createZoomDrag(document: Document, changed: (on: boolean) => void) {
    let on = false;
    function set(next: boolean): void {
        if (on === next) return;
        on = next;
        document.body.classList.toggle('zoom-dragging', next);
        for (const button of buttons(document, 'zoom-drag')) {
            button.classList.toggle('is-active', next);
            button.setAttribute('aria-pressed', String(next));
        }
        changed(next);
    }
    return {
        on: (): boolean => on,
        toggle: (): void => set(!on),
        /** Whether it was on. */
        end(this: void): boolean { const was = on; set(false); return was; },
    };
}

export type FrequencyScale = 'log' | 'linear';

/** Every figure's frequency axis to the other scale: each Figure draws again on it, and the setting is kept. */
export function toggleFrequencyScale(document: Document, strings: Pick<UiStrings, 'btnFrequencyLinear' | 'btnFrequencyLog'>, now: FrequencyScale, set: (next: FrequencyScale) => void): void {
    const next = now === 'log' ? 'linear' : 'log';
    set(next);
    showFrequencyScale(document, strings, next);
}

/** The tiles' button among the folder's conditions: it names the setting from the start, and a press is one on the toolbar's. */
export function attachFrequencyScale(document: Document, strings: Pick<UiStrings, 'btnFrequencyLinear' | 'btnFrequencyLog'>, now: FrequencyScale, press: () => void): void {
    showFrequencyScale(document, strings, now);
    document.querySelector('[data-entry-conds] [data-action="frequency-scale"]')?.addEventListener('click', press);
}

/** The scale, written on every button for it. */
function showFrequencyScale(document: Document, strings: Pick<UiStrings, 'btnFrequencyLinear' | 'btnFrequencyLog'>, scale: FrequencyScale): void {
    for (const button of buttons(document, 'frequency-scale')) {
        button.setAttribute('data-frequency-scale', scale);
        button.textContent = scale === 'linear' ? strings.btnFrequencyLinear : strings.btnFrequencyLog;
    }
}
