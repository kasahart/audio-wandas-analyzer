/**
 * Conditions: a set of recordings compared as one (a name and its recordings, #1399). A condition is a group of the
 * table's grouping, so its recordings are those the table lists of it: a filter narrows every condition alike; or a set the
 * user made, which is what it was made of (runtime/entry/entrySets.ts). Its key
 * stands where a row's key does, among the compared slots and the table's lines. Pure, so it is unit-tested.
 */
import { compareGroupNames } from './distribution';
import { fileOfKey, groupOf, natural, valueOf, type ConditionKey, type DatasetRow, type LineKey, type GroupId, type ValueId } from './datasetTable';

const MARK = 'condition:';
/** Stands for a grouping in the key of a set the user made: it is no group of the table. */
const SET = 'set';

/** A condition's key. (It ends in "]", so it is never read as a channel of a file.) */
export const conditionKey = (group: GroupId | typeof SET, name: string): ConditionKey => `${MARK}${JSON.stringify([group, name])}` as ConditionKey;

/** The key of a set the user made, and the name such a key has; null for any other. */
export const setKey = (name: string): ConditionKey => conditionKey(SET, name);
export const setOf = (key: string): string | null => { const of = conditionOf(key); return of?.group === SET ? of.name : null; };

/** Stands for a group's name where the base is the median of every recording though the table is grouped. */
export const ALL_BASE: string = conditionKey('none', '');

export const isCondition = <K extends string>(key: K): key is K & ConditionKey => key.startsWith(MARK);

/** What a line is known by where a file's path is asked for: its recording's file; a condition, which has none, by its own key. */
export const subjectOf = (key: LineKey): string => (isCondition(key) ? key : fileOfKey(key));

/** The grouping and the group a condition's key names (a set the user made: 'set' and its name); null for a recording's key. */
export function conditionOf(key: string): { group: GroupId | typeof SET; name: string } | null {
    if (!isCondition(key)) return null;
    try {
        const read: unknown = JSON.parse(key.slice(MARK.length));
        return Array.isArray(read) && typeof read[0] === 'string' && typeof read[1] === 'string' ? { group: read[0] as GroupId, name: read[1] } : null;
    } catch { return null; }
}

/** Each recording once, by the first of its rows: two channels of one recording are not two of N. */
export function onePerFile(rows: readonly DatasetRow[]): DatasetRow[] {
    const seen = new Set<string>();
    return rows.filter(row => !seen.has(row.filePath) && !!seen.add(row.filePath));
}

/** Recordings in the order of a condition's: by name, the same whatever the table is sorted by. */
export const byName = (rows: DatasetRow[]): DatasetRow[] => rows.sort((a, b) => natural(a.name, b.name));

/** The recordings of a group's condition among `rows`. */
export const conditionRows = (key: string, rows: readonly DatasetRow[]): DatasetRow[] => {
    const of = conditionOf(key);
    if (!of || of.group === SET) return [];
    const { group, name } = of;
    return byName(onePerFile(rows.filter(row => groupOf(row, group) === name)));
};

/** Whether the grouping makes conditions of the recordings: two groups at least (with one, the list is its recordings), and not of channels, which a recording has several of. */
export const makesConditions = (rows: readonly DatasetRow[], group: GroupId): boolean => group !== 'none' && group !== 'ch' && rows.some(row => groupOf(row, group) !== groupOf(rows[0], group));

/** The smallest and the largest of the recordings' values on show; null where none has one. */
function spanOf(rows: readonly DatasetRow[], value: ValueId): { low: number; high: number } | null {
    const values = rows.map(row => valueOf(row, value)).filter((number): number is number => number !== null);
    return values.length ? { low: values.reduce((a, b) => Math.min(a, b)), high: values.reduce((a, b) => Math.max(a, b)) } : null;
}

/** A condition as a line of the table, in place of a recording's row; `rows`: those of the condition. */
export function conditionLine(key: ConditionKey, rows: readonly DatasetRow[], value: ValueId, open: boolean, name: string): DatasetRow {
    const members = onePerFile(rows);
    return { key, filePath: key, name, ch: 1, folders: [], condition: { count: members.length, open, span: spanOf(members, value) } };
}

/**
 * The table's lines while it lists conditions: each with, once opened, its recordings under it. `rows` are the
 * recordings listed, in the table's order (sorted by a value the conditions come as their first recording does, else by
 * their name); `whole`: those each condition is of, more where only what is compared is listed.
 */
export function conditionLines(rows: readonly DatasetRow[], whole: readonly DatasetRow[], group: GroupId, value: ValueId, options: { open: ReadonlySet<string>; byRows: boolean; descending: boolean; nameOf(name: string): string }): DatasetRow[] {
    const gathered = (of: readonly DatasetRow[]): Map<string, DatasetRow[]> => {
        const named = new Map<string, DatasetRow[]>();
        for (const row of of) {
            const name = groupOf(row, group), own = named.get(name);
            if (own) own.push(row); else named.set(name, [row]);
        }
        return named;
    };
    const listed = gathered(rows), all = gathered(whole), names = [...listed.keys()];
    if (!options.byRows) names.sort((a, b) => (options.descending ? -1 : 1) * compareGroupNames(a, b));
    return names.flatMap(name => {
        const key = conditionKey(group, name), open = options.open.has(key);
        return [conditionLine(key, all.get(name) ?? [], value, open, options.nameOf(name)), ...(open ? listed.get(name) ?? [] : [])];
    });
}
