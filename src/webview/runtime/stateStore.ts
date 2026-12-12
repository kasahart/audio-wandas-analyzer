import type { UiStrings } from '../../shared/i18n/strings';
import type { SpectrogramSettings } from '../../shared/analysis/analysisTypes';
import type {
    ComparisonState,
    ComparisonTrackState,
    PersistedWebviewState,
    PythonEnvironmentState,
    WebviewHostApi,
} from './types';

export interface RuntimeState {
    mode: ComparisonState['mode'];
    results: ComparisonTrackState[];
    spectrogramSettings: SpectrogramSettings;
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

/** The places' own frequency scales as saved: each entry kept only when it is log or linear; none kept, undefined. */
function ownScales(saved: unknown): Record<string, 'log' | 'linear'> | undefined {
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) return undefined;
    const kept = Object.entries(saved as Record<string, unknown>).filter((entry): entry is [string, 'log' | 'linear'] => entry[1] === 'log' || entry[1] === 'linear');
    return kept.length ? Object.fromEntries(kept) : undefined;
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
        ...(raw['frequencyScale'] === 'log' || raw['frequencyScale'] === 'linear' ? { frequencyScale: raw['frequencyScale'] } : {}),
        ...((own => (own ? { frequencyScaleOwn: own } : {}))(ownScales(raw['frequencyScaleOwn']))),
        ...(typeof raw['peakMarks'] === 'boolean' ? { peakMarks: raw['peakMarks'] } : {}),
        ...(Array.isArray(slots) && slots.every(slot => slot === null || typeof slot === 'string') ? { entrySlots: slots as (string | null)[] } : {}),
        ...(raw['entryRecipe'] !== undefined && raw['entryRecipe'] !== null ? { entryRecipe: raw['entryRecipe'] } : {}),
        ...(csv && typeof csv.name === 'string' && typeof csv.text === 'string' ? { entryCsv: { name: csv.name, text: csv.text } } : {}),
    };
}

export class PersistedStateStore {
    private state: PersistedWebviewState;

    constructor(private readonly host: WebviewHostApi) {
        this.state = sanitizePersistedState(host.getState());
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
