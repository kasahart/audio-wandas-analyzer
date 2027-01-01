/**
 * The sets of recordings the user made (「この N 本を 1 つの組にする」 of a filter): a name and the rows it is of. The table's
 * filters narrow the conditions of its grouping, not these: a set is what it was made of, so it can stand beside recordings
 * the filters now leave out. A recording taken out (「除外」) is in none. Sets may share recordings. Their keys and lines
 * are the conditions' own (shared/dataset/conditions.ts), so everything that takes a condition takes a set.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { onePerFile, setKey, setOf } from '../../../shared/dataset/conditions';
import { fileOfKey, type DatasetRow } from '../../../shared/dataset/datasetTable';

export interface StoredSet { name: string; rows: string[] }

export interface EntrySetsDeps {
    /** A row of the table, by its key. */
    rowOf(key: string): DatasetRow | undefined;
    /** The rows of the recordings that could not be read: still members, which the figure says failed. */
    unread(): readonly DatasetRow[];
    excluded: ReadonlySet<string>;
    /** Every row of the table. */
    rows(): readonly DatasetRow[];
}

export function createEntrySets(deps: EntrySetsDeps) {
    /** By key, in the order they were made. */
    let sets = new Map<string, StoredSet>();
    /** Its rows in this folder now. (Until a file's channels are known its one row stands for each of them.) */
    function found(key: string): DatasetRow[] {
        const unread = new Map(deps.unread().map(row => [row.filePath, row]));
        return (sets.get(key)?.rows ?? []).flatMap(own => {
            const whole = deps.rowOf(fileOfKey(own));
            const row = deps.rowOf(own) ?? (whole && whole.channels === undefined ? whole : undefined) ?? unread.get(fileOfKey(own));
            return row ? [row] : [];
        });
    }
    const members = (key: string): DatasetRow[] => onePerFile(found(key).filter(row => !deps.excluded.has(row.key)));
    return {
        /** The sets with a recording left in this folder, by key. (A set is kept for when its files are back, or are taken out no more.) */
        keys: (): string[] => [...sets.keys()].filter(key => members(key).length > 0),
        has: (key: string): boolean => members(key).length > 0,
        members,
        /** Every row of its recordings, for a base: that is of the channel it is compared with. */
        channelRows(key: string): DatasetRow[] {
            const own = found(key).filter(row => !deps.excluded.has(row.key)), files = new Set(own.map(row => row.filePath));
            const listed = deps.rows().filter(row => files.has(row.filePath) && !deps.excluded.has(row.key)), read = new Set(listed.map(row => row.filePath));
            return [...listed, ...own.filter(row => !read.has(row.filePath))];
        },
        /** Makes a set of these rows and says its key: of a set of the very same rows and name, that one; of another by that name, the name with a number. */
        make(name: string, rows: ReadonlyArray<Pick<DatasetRow, 'key'>>): string {
            const own = rows.map(row => row.key), same = (key: string): boolean => sets.get(key)?.rows.join('\n') === own.join('\n');
            let free = name;
            for (let n = 2; sets.has(setKey(free)) && !same(setKey(free)); n += 1) free = `${name} (${n})`;
            sets.set(setKey(free), { name: free, rows: own });
            return setKey(free);
        },
        dissolve: (key: string): boolean => sets.delete(key),
        clear(): void { sets = new Map(); },
        /** Rows named before their file's channels were known follow it (null: the channel is gone). */
        settle(settled: (key: string) => string | null): void {
            for (const set of sets.values()) set.rows = [...new Set(set.rows.map(settled).filter((key): key is string => key !== null))];
        },
        stored: (): StoredSet[] => [...sets.values()],
        restore(stored: readonly StoredSet[]): void { sets = new Map(stored.map(set => [setKey(set.name), { name: set.name, rows: [...set.rows] }])); },
    };
}

/** The sets a session holds; anything else in their place is none. */
export function readStoredSets(stored: unknown): StoredSet[] {
    return (Array.isArray(stored) ? stored as unknown[] : []).flatMap(item => {
        const set = item as { name?: unknown; rows?: unknown } | null;
        if (typeof set?.name !== 'string' || !Array.isArray(set.rows)) return [];
        const rows = (set.rows as unknown[]).filter((key): key is string => typeof key === 'string');
        return rows.length ? [{ name: set.name, rows }] : [];
    });
}

export interface SetActionsDeps {
    sets: ReturnType<typeof createEntrySets>;
    strings: UiStrings;
    /** What is compared may change: before it does. */
    changing(): void;
    /** What is compared and the base (entryCompared.ts). */
    picking: { add(key: string): void; makeBase(key: string): void };
    rowName(key: string): string;
    /** The table is listed again with the sets as they are now; its focus on a row, or on the table. */
    rebuild(): void;
    focusRow(key: string): void;
    focusList(): void;
    announce(text: string): void;
}

/** What is done with sets on the screen. */
export function createSetActions(deps: SetActionsDeps) {
    const { sets, strings } = deps;
    return {
        /** The recordings a filter would leave are one set, listed and compared beside the others; the table's filters stay. */
        make(name: string, rows: readonly DatasetRow[]): void {
            const key = sets.make(name, rows);
            deps.rebuild();
            deps.picking.add(key);
            deps.focusRow(key);
            deps.announce(strings.dsSetMade.replace('{n}', String(sets.members(key).length)).replace('{name}', () => setOf(key) ?? ''));
        },
        /** The recordings ticked in the base field are the base: one by itself, several as a set of their own, listed as the others. */
        makeBase(name: string, rows: readonly DatasetRow[]): void {
            const key = new Set(rows.map(row => row.filePath)).size === 1 ? rows[0].key : sets.make(name, rows);
            deps.rebuild();
            deps.picking.makeBase(key);
            deps.focusList();
            deps.announce(strings.dsBaseSetRow.replace('{name}', () => deps.rowName(key)));
        },
        /** (Compared, or the base, it is that no more: entryRuntime.ts dropGone.) */
        dissolve(key: string): void {
            deps.changing();
            sets.dissolve(key);
            deps.rebuild();
            deps.focusList();
            deps.announce(strings.dsSetDissolved.replace('{name}', () => setOf(key) ?? ''));
        },
    };
}
