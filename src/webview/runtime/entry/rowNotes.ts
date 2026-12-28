/**
 * What the person typed or marked on the table's rows: the memos and the rows left out. Those of files the folder has
 * not now (a drive not mounted, a file being replaced) are set aside: stored with the rest, shown nowhere, and back
 * when their file is.
 */
import { fileOfKey } from '../../../shared/dataset/datasetTable';

/** Memos and rows left out, by row key, as the session stores them. */
export interface StoredNotes { memo: Array<[string, string]>; excluded: string[] }

/** What of `notes` is of `files`, and what is of files not among them. */
function splitNotes(notes: StoredNotes, files: ReadonlySet<string>): { here: StoredNotes; away: StoredNotes } {
    const listed = (key: string): boolean => files.has(fileOfKey(key));
    return {
        here: { memo: notes.memo.filter(([key]) => listed(key)), excluded: notes.excluded.filter(listed) },
        away: { memo: notes.memo.filter(([key]) => !listed(key)), excluded: notes.excluded.filter(key => !listed(key)) },
    };
}

export interface RowNotes {
    readonly memo: Map<string, string>;
    readonly excluded: Set<string>;
    /** Everything there is, the notes set aside among it: what the session stores. */
    stored(): StoredNotes;
    /** The stored notes in place of those there are, shown on the rows of `files`. */
    restore(notes: StoredNotes, files: ReadonlySet<string>): void;
    /** Files came to the table: the notes set aside for them are back. */
    filesCame(files: readonly string[]): void;
    /**
     * Each row's note goes where `settled` says its row is now. A row that is no more (null) is no longer left out;
     * its memo stays, shown again if the row comes back.
     */
    settle(settled: (key: string) => string | null): void;
    clear(): void;
}

export function createRowNotes(): RowNotes {
    const memo = new Map<string, string>();
    const excluded = new Set<string>();
    let away: StoredNotes = { memo: [], excluded: [] };
    const show = (notes: StoredNotes, files: ReadonlySet<string>): void => {
        const split = splitNotes(notes, files);
        for (const [key, note] of split.here.memo) memo.set(key, note);
        for (const key of split.here.excluded) excluded.add(key);
        away = split.away;
    };
    const clear = (): void => { memo.clear(); excluded.clear(); away = { memo: [], excluded: [] }; };
    return {
        memo, excluded, clear,
        stored: () => ({ memo: [...memo, ...away.memo], excluded: [...excluded, ...away.excluded] }),
        restore(notes, files) { clear(); show(notes, files); },
        filesCame(files) { show(away, new Set(files)); },
        settle(settled) {
            for (const key of [...excluded]) { const to = settled(key); if (to !== key) { excluded.delete(key); if (to) excluded.add(to); } }
            for (const [key, note] of [...memo]) { const to = settled(key); if (to && to !== key) { memo.delete(key); if (!memo.has(to)) memo.set(to, note); } }
        },
    };
}
