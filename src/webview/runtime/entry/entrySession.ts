/**
 * The folder's session, kept by the host (its workspace storage, IndexedDB on the Web): what the user chose on the
 * entry table, saved a moment after each change once the stored one has come back at open (so the defaults of a
 * fresh open never overwrite it), and read back with anything that no longer fits the folder's files left out. What was
 * typed or marked on a file not there this time (a drive not mounted, a file being replaced) is set aside, not dropped.
 */
import { INFO_COLUMNS, type DatasetFilter, type GroupId, type ValueId } from '../../../shared/dataset/datasetTable';
import { readStoredSets, type StoredSet } from './entrySets';
import type { StoredNotes } from './rowNotes';
import { isRecipeChain } from '../../../shared/recipe/recipeSteps';
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import type { DatasetScreenView } from './entryTableHtml';
import { restoredSlots } from '../common/entrySlots';
import type { Slots } from '../../state/comparison';

export const SESSION_VERSION = 1;

/** A stored session's parts that still fit the folder; a part not stored (or unreadable) is absent. */
export interface StoredSession {
    value?: ValueId;
    group?: GroupId;
    filters?: DatasetFilter[];
    sort?: DatasetScreenView['sort'];
    baseGroup: string | null;
    /** Compare 1's own group was chosen as the base. */
    baseOwn?: boolean;
    /** The user chose the grouping: its conditions are listed closed. */
    groupPicked?: boolean;
    /** The table's small pictures were turned off. */
    pictures?: boolean;
    /** The distribution stands beside the tiles. */
    distBeside?: boolean;
    slots?: Slots;
    /** The sets of recordings the user made. */
    sets?: StoredSet[];
    /** Every memo and row left out, those of files not listed now among them (rowNotes.ts sets these aside). */
    notes: StoredNotes;
    recipe?: RecipeDocument;
}

const SORT_COLUMNS: ReadonlyArray<DatasetScreenView['sort']['column']> = ['name', 'ch', ...INFO_COLUMNS, 'group', 'value'];

/**
 * A stored filter, or null when it is not one. A range open at one end (only "from" or only "to" typed) is kept
 * with ±Infinity, which JSON stores as null: it comes back as the open end it was.
 */
function readFilter(stored: unknown): DatasetFilter | null {
    const filter = stored as { column?: unknown; kind?: unknown; values?: unknown; low?: unknown; high?: unknown } | null | undefined;
    if (!filter || typeof filter.column !== 'string') return null;
    if (filter.kind === 'values') return Array.isArray(filter.values) ? stored as DatasetFilter : null;
    if (filter.kind !== 'range') return null;
    const end = (value: unknown, open: number): number | null => (value === null ? open : typeof value === 'number' ? value : null);
    const low = end(filter.low, -Infinity), high = end(filter.high, Infinity);
    if (low === null || high === null || (low === -Infinity && high === Infinity)) return null;
    return { ...(stored as DatasetFilter), low, high } as DatasetFilter;
}

/** A session as it came back from the host, of the folder's `files`; null when there is none of this version. */
export function readStoredSession(session: Record<string, unknown> | undefined, files: ReadonlySet<string>): StoredSession | null {
    if (!session || session['version'] !== SESSION_VERSION) return null;
    const items = (value: unknown): unknown[] => (Array.isArray(value) ? value as unknown[] : []);
    const notes: StoredNotes = {
        memo: items(session['memo']).filter((item): item is [string, string] => Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'string').map(([key, note]) => [key, note]),
        excluded: items(session['excluded']).filter((key): key is string => typeof key === 'string'),
    };
    const stored: StoredSession = { baseGroup: typeof session['baseGroup'] === 'string' ? session['baseGroup'] : null, notes };
    const sets = readStoredSets(session['sets']);
    if (sets.length) stored.sets = sets;
    if (session['baseOwn'] === true) stored.baseOwn = true;
    if (session['groupPicked'] === true) stored.groupPicked = true;
    if (typeof session['value'] === 'string') stored.value = session['value'] as ValueId;
    if (typeof session['group'] === 'string') stored.group = session['group'] as GroupId;
    if (Array.isArray(session['filters'])) stored.filters = (session['filters'] as unknown[]).map(readFilter).filter((filter): filter is DatasetFilter => filter !== null);
    const sort = session['sort'] as DatasetScreenView['sort'] | undefined;
    if (sort && SORT_COLUMNS.includes(sort.column)) stored.sort = { column: sort.column, descending: !!sort.descending };
    if (Array.isArray(session['slots'])) stored.slots = restoredSlots(session['slots'], path => files.has(path));
    if (isRecipeChain(session['recipe'])) stored.recipe = session['recipe'];
    if (typeof session['pictures'] === 'boolean') stored.pictures = session['pictures'];
    if (typeof session['distBeside'] === 'boolean') stored.distBeside = session['distBeside'];
    return stored;
}

export interface SessionSaver {
    /** The stored session has come back and the table settled on it: from now on a change is saved. */
    readonly loaded: boolean;
    /** Another folder: nothing is saved until its stored session is back. */
    reset(): void;
    /** What the table shows now is what is stored. */
    markLoaded(): void;
    /** The CSV to save with the next session (null: forget the stored one; undefined: unchanged). */
    keepCsv(csv: { name: string; text: string } | null | undefined): void;
    /** Saves a moment after the last change, when anything changed since the last save. */
    schedule(): void;
}

export function createSessionSaver(
    timers: Pick<Window, 'setTimeout' | 'clearTimeout'>, delayMs: number, snapshot: () => Record<string, unknown>,
    save: (session: Record<string, unknown>, csv: { name: string; text: string } | null | undefined) => void,
): SessionSaver {
    let loaded = false;
    let timer: number | undefined;
    let saved = '';
    let csvToSave: { name: string; text: string } | null | undefined;
    return {
        get loaded() { return loaded; },
        reset() {
            loaded = false; saved = ''; csvToSave = undefined;
            if (timer !== undefined) { timers.clearTimeout(timer); timer = undefined; }
        },
        markLoaded() {
            saved = JSON.stringify(snapshot());
            loaded = true;
        },
        keepCsv(csv) { csvToSave = csv; },
        schedule() {
            if (!loaded || timer !== undefined) return;
            timer = timers.setTimeout(() => {
                timer = undefined;
                const session = snapshot();
                const text = JSON.stringify(session);
                if (text === saved && csvToSave === undefined) return;
                saved = text;
                save(session, csvToSave);
                csvToSave = undefined;
            }, delayMs);
        },
    };
}
