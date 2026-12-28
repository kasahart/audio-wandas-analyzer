import type { SpectrogramDisplaySettings, SpectrogramSettings } from '../../../shared/analysis/analysisTypes';
import type { SettingsRange } from '../../screens/tracksFigure';

function defaultSpectrogramSettings(): SpectrogramSettings {
    return { auto: true, stft: { nFft: 1024, overlapPercent: 75, window: 'hann' }, display: { dbMin: null, dbMax: null, maxFrequencyHz: null } };
}

function numberOrNull(value: number | null): number | null {
    return value == null ? null : Number(value);
}

/**
 * The spectrogram's STFT and display settings, as the ⚙ popover and the axis range popovers change them, and
 * whether a re-analysis they asked for is still running.
 */
export class SpectrogramSettingsStore {
    private current: SpectrogramSettings;
    private reanalyzing = false;

    constructor(initial: SpectrogramSettings | null | undefined) {
        this.current = initial || defaultSpectrogramSettings();
    }

    get settings(): SpectrogramSettings { return this.current; }
    get display(): SpectrogramDisplaySettings { return this.current.display; }
    get reanalyzeBusy(): boolean { return this.reanalyzing; }

    /** What the host's spectrum data depends on (not the display range): a cached spectrum is current while it matches. */
    get dataSignature(): string {
        return JSON.stringify({ auto: this.current.auto, stft: this.current.stft });
    }

    /** The range the display settings give the spectra too: a typed dB range (the first level's), a top frequency. */
    spectraRange(): SettingsRange {
        const { maxFrequencyHz: top, dbMin, dbMax } = this.display;
        return {
            ...(top != null && Number.isFinite(top) && top > 0 ? { across: [null, top] as const } : {}),
            ...(dbMin != null || dbMax != null ? { up: [dbMin ?? null, dbMax ?? null] as const } : {}),
        };
    }

    /** The display range as set; the ⚙ popover has no lower frequency, so leaving it out keeps the one set on the axis. */
    setDisplay(display: SpectrogramDisplaySettings): void {
        this.current.display = {
            dbMin: numberOrNull(display.dbMin),
            dbMax: numberOrNull(display.dbMax),
            maxFrequencyHz: numberOrNull(display.maxFrequencyHz),
            minFrequencyHz: display.minFrequencyHz !== undefined ? numberOrNull(display.minFrequencyHz) : numberOrNull(this.current.display.minFrequencyHz ?? null),
        };
    }

    /**
     * Back to the defaults. True when that changes what the host's spectra are made of (dataSignature): the caller must
     * then analyse again (as Apply does), or the lanes, the readouts and the cursor spectrum use different STFTs.
     */
    reset(): boolean {
        const before = this.dataSignature;
        this.current = defaultSpectrogramSettings();
        return this.dataSignature !== before;
    }

    /** New STFT settings from the ⚙ popover; the lower frequency set on the axis survives them. True when the data signature changed. */
    applyStft(settings: SpectrogramSettings): boolean {
        const before = this.dataSignature;
        this.current = { ...settings, display: { ...settings.display, minFrequencyHz: this.current.display.minFrequencyHz ?? null } };
        return this.dataSignature !== before;
    }

    setReanalyzeBusy(busy: boolean): void {
        this.reanalyzing = busy;
    }
}
