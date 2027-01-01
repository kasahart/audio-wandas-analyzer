/**
 * The ways of showing and listening the user sets once for every recording: kept by the host like the spectrogram
 * settings, because a VS Code webview's own state goes with its panel. The browser build keeps them with its page state.
 */
import type { SpectrogramSettingsContext } from './savedSpectrogramSettings';

export const VIEW_SETTINGS_KEY = 'audioWandasAnalyzer.viewSettings';

export interface ViewSettings {
    /** A press on a recording's picture (a track's row, a tile) plays it from there; absent: it does. */
    touchPlays?: boolean;
    /** Compare lays the compared recording's spectrogram over the base's, where the two can be laid so; absent: it does. */
    stackSpectrograms?: boolean;
    /** Compare shows its bar of steps; absent: folded to one line. */
    stepsOpen?: boolean;
    /** The cursor spectrum's peak marks (and the harmonic lines a click on one draws); absent: shown. */
    peakMarks?: boolean;
    /** How every figure draws a frequency axis (one setting for all of them); absent: linear. */
    frequencyScale?: 'log' | 'linear';
    /** The figures' places (track-rows, cursor-spectrum, compare) with a frequency scale of their own (#882). */
    frequencyScaleOwn?: Record<string, 'log' | 'linear'>;
    /** The name last written under a finding of the page's own (#1531); absent: none. */
    findingAuthor?: string;
}

const VIEW_SETTING_NAMES: ReadonlyArray<keyof ViewSettings> = ['touchPlays', 'stackSpectrograms', 'stepsOpen', 'peakMarks', 'frequencyScale', 'frequencyScaleOwn', 'findingAuthor'];

/** Whether a change of the page's state is of one of them. */
export const changesViewSettings = (patch: object): boolean => VIEW_SETTING_NAMES.some(name => name in patch);

/** The webview's settings after one of them changed. */
export interface UpdateViewSettingsMessage {
    type: 'update-view-settings';
    settings: ViewSettings;
}

/** The places' own frequency scales as saved: each entry kept only when it is log or linear; none kept, undefined. */
function ownScales(saved: unknown): Record<string, 'log' | 'linear'> | undefined {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return undefined;
    const kept = Object.entries(saved as Record<string, unknown>).filter((entry): entry is [string, 'log' | 'linear'] => entry[1] === 'log' || entry[1] === 'linear');
    return kept.length ? Object.fromEntries(kept) : undefined;
}

/** The settings out of `saved`, each kept only when it still has its type (a newer or older build's is dropped). */
export function savedViewSettings(saved: unknown): ViewSettings {
    const raw = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
    const own = ownScales(raw['frequencyScaleOwn']);
    return {
        ...(typeof raw['touchPlays'] === 'boolean' ? { touchPlays: raw['touchPlays'] } : {}),
        ...(typeof raw['stackSpectrograms'] === 'boolean' ? { stackSpectrograms: raw['stackSpectrograms'] } : {}),
        ...(typeof raw['stepsOpen'] === 'boolean' ? { stepsOpen: raw['stepsOpen'] } : {}),
        ...(typeof raw['peakMarks'] === 'boolean' ? { peakMarks: raw['peakMarks'] } : {}),
        ...(raw['frequencyScale'] === 'log' || raw['frequencyScale'] === 'linear' ? { frequencyScale: raw['frequencyScale'] } : {}),
        ...(own ? { frequencyScaleOwn: own } : {}),
        ...(typeof raw['findingAuthor'] === 'string' && raw['findingAuthor'].length <= 80 ? { findingAuthor: raw['findingAuthor'] } : {}),
    };
}

export function loadViewSettings(context: SpectrogramSettingsContext): ViewSettings {
    return savedViewSettings(context.workspaceState.get(VIEW_SETTINGS_KEY));
}

export function saveViewSettings(context: SpectrogramSettingsContext, settings: ViewSettings): PromiseLike<void> {
    return context.workspaceState.update(VIEW_SETTINGS_KEY, savedViewSettings(settings));
}
