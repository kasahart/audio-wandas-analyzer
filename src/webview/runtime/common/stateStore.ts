import type { UiStrings } from '../../../shared/i18n/strings';
import type { SpectrogramSettings } from '../../../shared/analysis/analysisTypes';
import { savedViewSettings, type ViewSettings } from '../../../shared/analysis/savedViewSettings';
import type {
    ComparisonState,
    ComparisonTrackState,
    PersistedWebviewState,
    PythonEnvironmentState,
    WebviewHostApi,
} from './types';

export interface RuntimeState {
    mode: ComparisonState['mode'];
    /** What the page was opened with; the analyses shown from then on are the tracks' (TrackStore). */
    readonly results: readonly ComparisonTrackState[];
    spectrogramSettings: SpectrogramSettings;
    viewSettings?: ViewSettings;
    rootPath: string;
    allFilePaths: string[];
    selectedFilePaths: string[];
    pythonEnvironmentState: PythonEnvironmentState;
    entry: boolean;
    /** A CSV the folder brings (a sample set's scores), for the entry table: not the user's kept CSV (`entryCsv`). */
    folderCsv?: { name: string; text: string };
}

export function normalizeRuntimeState(state: ComparisonState): RuntimeState {
    const selection = state.mode === 'directory-selection' ? state : undefined;
    return {
        mode: state.mode,
        results: state.results,
        spectrogramSettings: state.spectrogramSettings,
        ...(state.viewSettings ? { viewSettings: state.viewSettings } : {}),
        rootPath: selection?.rootPath ?? '',
        allFilePaths: selection?.allFilePaths ?? [],
        selectedFilePaths: selection?.selectedFilePaths ?? [],
        entry: selection?.entry === true,
        ...(selection?.folderCsv ? { folderCsv: selection.folderCsv } : {}),
        pythonEnvironmentState: selection?.pythonEnvironmentState ?? {
            pythonCommand: 'python3',
            status: 'normal',
            tooltip: 'Click to select Python environment',
        },
    };
}

/** The view state as it was saved, each field kept only when it still has its type (a newer or older build's is dropped). */
export function sanitizePersistedState(saved: unknown): PersistedWebviewState {
    const raw = (saved && typeof saved === 'object' ? saved : {}) as Record<string, unknown>;
    const csv = raw['entryCsv'] as { name?: unknown; text?: unknown } | undefined;
    const slots = raw['entrySlots'];
    return {
        ...(typeof raw['waveShare'] === 'number' && Number.isFinite(raw['waveShare']) ? { waveShare: raw['waveShare'] } : {}),
        ...(raw['spectrumBandsPerOctave'] === 0 || raw['spectrumBandsPerOctave'] === 1 || raw['spectrumBandsPerOctave'] === 3 ? { spectrumBandsPerOctave: raw['spectrumBandsPerOctave'] } : {}),
        ...(typeof raw['sidebarCollapsed'] === 'boolean' ? { sidebarCollapsed: raw['sidebarCollapsed'] } : {}),
        ...(typeof raw['spectrumCollapsed'] === 'boolean' ? { spectrumCollapsed: raw['spectrumCollapsed'] } : {}),
        ...(typeof raw['linkScales'] === 'boolean' ? { linkScales: raw['linkScales'] } : {}),
        ...savedViewSettings(raw),
        ...(Array.isArray(slots) && slots.every(slot => slot === null || typeof slot === 'string') ? { entrySlots: slots as (string | null)[] } : {}),
        ...(raw['entryRecipe'] !== undefined && raw['entryRecipe'] !== null ? { entryRecipe: raw['entryRecipe'] } : {}),
        ...(csv && typeof csv.name === 'string' && typeof csv.text === 'string' ? { entryCsv: { name: csv.name, text: csv.text } } : {}),
    };
}

export class PersistedStateStore {
    private state: PersistedWebviewState;

    /**
     * `kept`: the settings the host kept (they outlive the panel), for a page with no state of its own yet. The page's
     * state goes first: a hidden panel is drawn again from the document it was opened with, whose `kept` is older.
     */
    constructor(private readonly host: WebviewHostApi, kept?: ViewSettings) {
        const page = host.getState();
        this.state = page && Object.keys(page).length ? sanitizePersistedState(page) : savedViewSettings(kept);
    }

    get snapshot(): PersistedWebviewState {
        return this.state;
    }

    update(patch: Partial<PersistedWebviewState>): void {
        this.state = { ...this.state, ...patch };
        this.host.setState(this.state);
    }
}

export interface RuntimeResources {
    state: RuntimeState;
    strings: UiStrings;
    persisted: PersistedStateStore;
}

export function reorderInPlace(order: number[], fromStateIndex: number, toStateIndex: number): number[] {
    const fromPosition = order.indexOf(fromStateIndex);
    const toPosition = order.indexOf(toStateIndex);
    if (fromPosition === -1 || toPosition === -1) {
        return order;
    }
    order.splice(fromPosition, 1);
    order.splice(toPosition, 0, fromStateIndex);
    return order;
}
