/**
 * What the entry table lists: its recordings, or, grouped by something that sets them apart, the conditions they make,
 * each opened (▸) to its recordings (docs/design-spec.md D11); over them, the sets the user made (entrySets.ts). Also the recordings a condition is, for whoever compares it:
 * those that pass every filter of the table, one that could not be read among them (the figure says it failed).
 */
import { byName, conditionKey, conditionLine, conditionLines, conditionOf, conditionRows, isCondition, makesConditions, setOf } from '../../../shared/dataset/conditions';
import { groupOf, type DatasetRow, type GroupId, type ValueId } from '../../../shared/dataset/datasetTable';
import type { createEntrySets } from './entrySets';
import type { DatasetScreenView } from './entryTableHtml';

export interface EntryLinesDeps {
    chosen(): { group: GroupId; value: ValueId; sort: DatasetScreenView['sort']; mode: DatasetScreenView['mode']; tracksOnly: boolean };
    sets: Pick<ReturnType<typeof createEntrySets>, 'keys' | 'has' | 'members'>;
    /** Every recording of the folder; those of its that could not be read; those that pass every filter; and with them those that could not be read. */
    all(): readonly DatasetRow[];
    unread(): readonly DatasetRow[];
    filtered(): readonly DatasetRow[];
    pool(): readonly DatasetRow[];
    /** Those listed: the filtered ones, or of them only what is compared. */
    shown(): readonly DatasetRow[];
    /** What is compared and the base, by their rows' keys; and the condition or set that is the base. */
    slots(): readonly (string | null)[];
    baseCondition(): string | null;
    /** What stands for a group with no name. */
    blank: string;
}

export function createEntryLines(deps: EntryLinesDeps) {
    /** The conditions opened, by key. */
    const open = new Set<string>();
    /** Those listed before. */
    const seen = new Set<string>();
    /** The grouping the user chose: its conditions are what they want listed. */
    let picked: GroupId | null = null;
    let listed: GroupId | null | undefined, lines: DatasetRow[] | null | undefined;
    const kept = new Map<string, DatasetRow | null>();
    /** The recordings, the filters or the order are others: made again when next asked for. */
    function reset(): void {
        listed = lines = undefined;
        kept.clear();
    }
    /** The grouping whose groups are listed; null: the table lists recordings. */
    function grouping(): GroupId | null {
        const { group } = deps.chosen();
        if (listed !== undefined) return listed;
        listed = makesConditions(deps.all(), group) ? group : null;
        if (listed === null) return listed;
        // (A condition listed for the first time: open, so that the recordings are what a folder opens on; grouped by the
        // user, closed but for one that holds a recording compared, or the base, which is still listed.)
        for (const row of deps.all()) {
            const key = conditionKey(listed, groupOf(row, listed));
            if (!seen.has(key) && (listed !== picked || deps.slots().includes(row.key))) open.add(key);
        }
        for (const row of deps.all()) seen.add(conditionKey(listed, groupOf(row, listed)));
        return listed;
    }
    const nameOf = (name: string): string => name || deps.blank;
    /** A condition's recordings, sorted out once of a pool: every picture of a comparison asks for them (its region's part). */
    let sorted: { pool: readonly DatasetRow[]; of: Map<string, DatasetRow[]> } | null = null;
    function members(key: string): readonly DatasetRow[] {
        // (A set the user made is of its own recordings, whatever the pool.)
        if (setOf(key) !== null) return byName(deps.sets.members(key));
        const pool = deps.pool();
        if (sorted?.pool !== pool) sorted = { pool, of: new Map() };
        const known = sorted.of.get(key) ?? conditionRows(key, pool);
        sorted.of.set(key, known);
        return known;
    }
    /** The sets, each with, once opened, its recordings under it: over the rest of the list, where one just made is in sight. */
    function setLines(): DatasetRow[] {
        const { value, tracksOnly } = deps.chosen(), compared = [deps.baseCondition(), ...deps.slots()];
        return deps.sets.keys().filter(isCondition).filter(key => !tracksOnly || compared.includes(key)).flatMap(key => {
            const rows = members(key);
            return [conditionLine(key, rows, value, open.has(key), setOf(key) ?? ''), ...(open.has(key) ? rows.map(row => ({ ...row, inSet: key })) : [])];
        });
    }
    return {
        reset, grouping, members,
        /** The user groups by this, now or as the folder's session has it. */
        pick(group: GroupId, own = true): GroupId {
            picked = own ? group : null;
            seen.clear();
            open.clear();
            reset();
            return group;
        },
        /** Whether the grouping in effect is the user's own choice, for the session; and whether it lists conditions, which the head's ＋ then adds. */
        picked: (): boolean => picked === deps.chosen().group,
        byCondition: (): boolean => picked === grouping() && picked !== null,
        /** The table's lines while it lists conditions or sets, else null: they are its recordings. */
        lines(): readonly DatasetRow[] | null {
            if (lines !== undefined) return lines;
            const { value, sort, mode } = deps.chosen(), group = grouping(), sets = mode === 'all' ? setLines() : [];
            lines = mode !== 'all' || (!group && !sets.length) ? null
                : [...sets, ...(group ? conditionLines(deps.shown(), deps.filtered(), group, value, { open, byRows: sort.column !== 'name' && sort.column !== 'group', descending: sort.descending, nameOf }) : deps.shown())];
            return lines;
        },
        /** A condition as a row, listed now or not; undefined with none of its recordings left. */
        row(key: string): DatasetRow | undefined {
            const of = conditionOf(key);
            if (of && isCondition(key) && !kept.has(key)) {
                const rows = members(key);
                kept.set(key, rows.length ? conditionLine(key, rows, deps.chosen().value, open.has(key), nameOf(of.name)) : null);
            }
            return kept.get(key) ?? undefined;
        },
        /** The channel word of a condition: its recordings have several, and it is of one of them. */
        channel(key: string): string {
            const [first] = members(key);
            return first && (first.channels ?? 1) > 1 ? ` ch${first.ch}` : '';
        },
        toggle(key: string): void {
            if (!open.delete(key)) open.add(key);
            reset();
        },
        /** Opens the condition a recording is in, so that its row is listed. */
        reveal(row: DatasetRow | undefined): void {
            const group = grouping();
            if (!row || !group || isCondition(row.key)) return;
            open.add(conditionKey(group, groupOf(row, group)));
            reset();
        },
        /** A compared condition the folder no longer has: its column gone, or every recording of it (one that could not be read is still there, and the figure says so); or a set dissolved. */
        gone(key: string, groups: readonly GroupId[]): boolean {
            const of = conditionOf(key);
            if (!of) return false;
            const { group, name } = of;
            return group === 'set' ? !deps.sets.has(key) : !groups.includes(group) || ![...deps.all(), ...deps.unread()].some(row => groupOf(row, group) === name);
        },
    };
}
