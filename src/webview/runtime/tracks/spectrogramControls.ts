/**
 * The spectrogram's settings as the page changes them (the ⚙ popover, an axis' range), and the analysis asked for again
 * when what the spectra are made of changed, with what the footer says while it runs.
 */
import type { SpectrogramDisplaySettings, SpectrogramSettings } from '../../../shared/analysis/analysisTypes';
import type { UiStrings } from '../../../shared/i18n/strings';
import { buttonById } from '../common/domAdapter';
import { installReanalyzeOverlay } from './reanalyzeOverlay';
import { installSpectrogramSettingsPopover } from './spectrogramSettingsPopover';
import type { SpectrogramSettingsStore } from './spectrogramSettingsStore';

export interface SpectrogramControlsDeps {
    document: Document;
    strings: UiStrings;
    store: SpectrogramSettingsStore;
    post(message: { type: 'update-spectrogram-settings' | 'request-reanalyze'; settings: SpectrogramSettings }): void;
    announce(text: string): void;
    /** The box zoom's frequency band gives way to a range set. */
    forgetBand(this: void): void;
    /** The user's way to try a failed row again. */
    retryRows(): void;
    /** Spectra and reads asked for under the old STFT are stale. */
    forgetAnswers(): void;
    /** The rows and the cursor spectrum are drawn on the new range. */
    redraw(): void;
    /** After a range set (test bridge). */
    published(): void;
}

const otherFrequencies = (a: SpectrogramDisplaySettings, b: SpectrogramDisplaySettings): boolean => a.minFrequencyHz !== b.minFrequencyHz || a.maxFrequencyHz !== b.maxFrequencyHz;

export function createSpectrogramControls(deps: SpectrogramControlsDeps) {
    const { document, strings, store } = deps;
    const overlay = installReanalyzeOverlay(document, {
        defaultMessage: strings.reanalyzingDefault,
        onShow: message => deps.announce((strings.announceAnalyzing || 'Analyzing: {msg}').replace('{msg}', message || '')),
    });
    function setBusy(busy: boolean, message?: string): void {
        store.setReanalyzeBusy(busy);
        overlay.setBusy(busy, message);
        const apply = buttonById(document, 'spec-apply');
        if (apply) apply.disabled = busy;
    }
    function setDisplay(given: SpectrogramDisplaySettings): void {
        const before = store.display;
        // The typed dB ends are every row's: no level identity is kept with them (a saved one is let go).
        const display: SpectrogramDisplaySettings = { ...given, dbLevelKey: null };
        // A frequency range set (here, the axis' popover or ⚙) replaces the box zoom's band; a level range keeps it.
        if (otherFrequencies(display, before)) deps.forgetBand();
        store.setDisplay(display);
        deps.post({ type: 'update-spectrogram-settings', settings: store.settings });
        deps.retryRows();
        deps.redraw();
        deps.published();
    }
    /**
     * The STFT the spectra are made of changed (⚙ Apply, or Reset back from another): every track is analysed again
     * with it, and spectra and reads asked for under the old one are stale, so lanes, readouts and the cursor spectrum
     * stay of one STFT. The only way the settings' data signature changes. A file changed on disk after it was
     * analysed is analysed again the same way (its "analyse again" button).
     */
    function reanalyze(busy: string = strings.reanalyzingStft): void {
        deps.forgetAnswers();
        setBusy(true, busy);
        deps.post({ type: 'request-reanalyze', settings: store.settings });
    }
    const popover = installSpectrogramSettingsPopover(document, {
        strings,
        getSettings: () => store.settings,
        onDisplayChange: setDisplay,
        onReset() {
            const before = store.display;
            if (store.reset()) { deps.forgetBand(); reanalyze(); return; }
            // The STFT is as it was: only the display range goes back (the box zoom's band with a frequency range).
            if (otherFrequencies(before, store.display)) deps.forgetBand();
            deps.post({ type: 'update-spectrogram-settings', settings: store.settings });
            deps.redraw();
        },
        onApply(settings) {
            store.applyStft(settings);
            reanalyze();
        },
    });
    return { setDisplay, reanalyze, setBusy, popover };
}
