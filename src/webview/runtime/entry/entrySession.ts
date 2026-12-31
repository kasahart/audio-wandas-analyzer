/**
 * The folder's session, kept by the host (its workspace storage, IndexedDB on the Web): what the user chose on the
 * entry table, saved a moment after each change once the stored one has come back at open (so the defaults of a
 * fresh open never overwrite it), and read back with anything that no longer fits the folder's files left out. What was
 * typed or marked on a file not there this time (a drive not mounted, a file being replaced) is set aside, not dropped.
 */
import { INFO_COLUMNS, type DatasetFilter, type GroupId, type ValueId } from '../../../shared/dataset/datasetTable';
import type { createEntryLines } from './entryLines';
import { readStoredSets, type createEntrySets, type StoredSet } from './entrySets';
import { readFilter, readKept, type EntryKept } from './entryKept';
import type { KeptComparison } from '../common/keptComparison';
import type { RowNotes, StoredNotes } from './rowNotes';
import { isRecipeChain, recipeKey } from '../../../shared/recipe/recipeSteps';
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import type { DatasetScreenView } from './entryTableHtml';
import { restoredSlots } from '../common/entrySlots';
import type { ComparisonState, Slots } from '../../state/comparison';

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
    /** The comparisons kept under a name, whether or not their recordings are listed now. */
    kept: KeptComparison[];
}

const SORT_COLUMNS: ReadonlyArray<DatasetScreenView['sort']['column']> = ['name', 'ch', ...INFO_COLUMNS, 'group', 'value'];

/** A session as it came back from the host, of the folder's `files`; null when there is none of this version. */
export function readStoredSession(session: Record<string, unknown> | undefined, files: ReadonlySet<string>): StoredSession | null {
    if (!session || session['version'] !== SESSION_VERSION) return null;
    const items = (value: unknown): unknown[] => (Array.isArray(value) ? value as unknown[] : []);
    const notes: StoredNotes = {
        memo: items(session['memo']).filter((item): item is [string, string] => Array.isArray(item) && typeof item[0] === 'string' && typeof item[1] === 'string').map(([key, note]) => [key, note]),
        excluded: items(session['excluded']).filter((key): key is string => typeof key === 'string'),
    };
    const stored: StoredSession = { baseGroup: typeof session['baseGroup'] === 'string' ? session['baseGroup'] : null, notes, kept: readKept(session['kept']) };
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

export interface TableSessionDeps {
    chosen: { value: ValueId; group: GroupId; filters: DatasetFilter[]; sort: DatasetScreenView['sort'] };
    comparison: Pick<ComparisonState, 'slots' | 'setSlots' | 'baseGroup' | 'baseOwn' | 'setBaseGroup'>;
    lines: Pick<ReturnType<typeof createEntryLines>, 'picked' | 'pick'>;
    sets: Pick<ReturnType<typeof createEntrySets>, 'stored' | 'restore'>;
    kept: Pick<EntryKept, 'list' | 'restore'>;
    notes: Pick<RowNotes, 'stored' | 'restore'>;
    steps: { edited(): RecipeDocument | null; restore(recipe: RecipeDocument): void };
    files(): readonly string[];
    csvFromBefore(): boolean;
    /** The table's pictures, and the distribution beside the tiles (null: never chosen). */
    looks(): { pictures: boolean; distBeside: boolean | null };
    setLooks(pictures: boolean, distBeside: boolean | null): void;
    /** Those of its slots that may come back. */
    slotsBack(slots: Slots): Slots;
    saveSlots(slots: Slots): void;
    saveRecipe?(recipe: RecipeDocument): void;
}

/** What the table shows as its stored session, and a stored one put on the table again. */
export function createTableSession(deps: TableSessionDeps) {
    const { chosen, comparison, lines, sets, kept, notes, steps } = deps;
    return {
        now(): Record<string, unknown> {
            const edited = steps.edited(), { pictures, distBeside } = deps.looks();
            return {
                version: SESSION_VERSION, value: chosen.value, group: chosen.group, ...(lines.picked() ? { groupPicked: true } : {}), filters: chosen.filters, sort: chosen.sort, baseGroup: comparison.baseGroup(), ...(comparison.baseOwn() ? { baseOwn: true } : {}), slots: comparison.slots(), ...notes.stored(),
                ...(edited ? { recipe: edited } : {}), ...(sets.stored().length ? { sets: sets.stored() } : {}), ...(kept.list().length ? { kept: kept.list() } : {}),
                ...(pictures ? {} : { pictures: false }), ...(deps.csvFromBefore() ? { csvFromBefore: true } : {}),
                ...(distBeside === null ? {} : { distBeside }),
            };
        },
        /** Anything that no longer fits the folder's files is left out. */
        apply(session: Record<string, unknown> | undefined): void {
            const files = new Set(deps.files()), stored = readStoredSession(session, files);
            if (!stored) return;
            if (stored.value !== undefined) chosen.value = stored.value;
            if (stored.group !== undefined) chosen.group = lines.pick(stored.group, stored.groupPicked === true);
            if (stored.filters) chosen.filters = stored.filters;
            if (stored.sort) chosen.sort = stored.sort;
            sets.restore(stored.sets ?? []); kept.restore(stored.kept); comparison.setBaseGroup(stored.baseGroup, stored.baseOwn);
            deps.setLooks(stored.pictures !== false, stored.distBeside ?? null);
            if (stored.slots) { const back = deps.slotsBack(stored.slots); comparison.setSlots(back); deps.saveSlots(back); }
            notes.restore(stored.notes, files);
            // A chain saved with the session is the one the comparison opens with.
            const recipe = stored.recipe;
            if (recipe && recipeKey(recipe) !== recipeKey(steps.edited() ?? undefined)) { steps.restore(recipe); deps.saveRecipe?.(recipe); }
        },
    };
}

/** What was stored, with the CSV to attach: the one a folder brings wins over one only carried over from before, not over one picked for it. */
export function withCsvToAttach<T extends { session?: Record<string, unknown>; csv?: unknown }>(stored: T, brought: boolean): T {
    return brought && stored.session?.['csvFromBefore'] === true ? { ...stored, csv: undefined } : stored;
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
