/**
 * Which of the folder's recordings the table's filters leave for what is made of them: the distribution, a base group, and
 * the conditions (a set of recordings each). Each is made once for a drawing of the table (`reset`).
 */
import { datasetRows, filteredRows, type DatasetFilter, type DatasetRow, type ValueId } from '../../../shared/dataset/datasetTable';

export interface EntryPoolsDeps {
    rows(): DatasetRow[];
    filters(): readonly DatasetFilter[];
    value(): ValueId;
    excluded: ReadonlySet<string>;
    /** The table lists conditions, not recordings. */
    listsConditions(): boolean;
    /** The recordings whose header could not be read: no rows of the table. */
    unread(): readonly string[];
    rootPath(): string;
    attributes(): Parameters<typeof datasetRows>[2];
    channels: ReadonlyMap<string, number>;
}

/** What a base group is narrowed by: all but the value's own, and that too where the table lists conditions, so that a base is the recordings listed. */
export const baseFiltersOf = (filters: readonly DatasetFilter[], value: ValueId, listsConditions: boolean): DatasetFilter[] => filters.filter(filter => listsConditions || filter.column !== value);

export function createEntryPools(deps: EntryPoolsDeps) {
    let distribution: DatasetRow[] | null = null, filtered: DatasetRow[] | null = null;
    const left = (filters: readonly DatasetFilter[]): DatasetRow[] => filteredRows({ rows: deps.rows(), filters: [...filters], excluded: deps.excluded });
    const butValue = (): DatasetFilter[] => deps.filters().filter(filter => filter.column !== deps.value());
    /** What the distribution draws from: not excluded, through every filter but the one on the value itself. */
    const distributionPool = (): DatasetRow[] => (distribution ??= left(butValue()));
    /** The recordings through every filter: those of the conditions. */
    const filteredPool = (): DatasetRow[] => (filtered ??= left(deps.filters()));
    const baseFilters = (): DatasetFilter[] => baseFiltersOf(deps.filters(), deps.value(), deps.listsConditions());
    const unreadRows = (): DatasetRow[] => { const paths = deps.unread(); return paths.length ? datasetRows(paths, deps.rootPath(), deps.attributes(), deps.channels) : []; };
    function withUnread(read: DatasetRow[], filters: readonly DatasetFilter[]): DatasetRow[] {
        // A recording that could not be read is no row of the table, but still a member of its group: the
        // comparison says it failed, with the rest (R4), never leaves it out unsaid. Its rows are made here, held nowhere.
        // The filters an unreadable recording can answer: its name, its folders, its CSV row. Its channels and its
        // header's information are unknown, so a filter on those does not drop it.
        const answers = (column: string): boolean => column === 'name' || column === 'prefix' || column.startsWith('folder:') || column.startsWith('csv:');
        const unread = unreadRows();
        if (!unread.length) return read;
        const failed = filteredRows({ rows: unread, filters: filters.filter(filter => answers(filter.column)), excluded: deps.excluded });
        return failed.length ? [...read, ...failed] : read;
    }
    /** The conditions' pool, the same array while neither the rows nor the unreadable recordings are others: their members are kept by it (entryLines.ts). */
    let conditions: { read: DatasetRow[]; unread: string; rows: DatasetRow[] } | null = null;
    function conditionPool(): DatasetRow[] {
        const read = filteredPool(), unread = deps.unread().join('\n');
        if (conditions?.read !== read || conditions.unread !== unread) conditions = { read, unread, rows: withUnread(read, deps.filters()) };
        return conditions.rows;
    }
    return {
        reset(): void { distribution = filtered = null; },
        distributionPool, filteredPool, baseFilters,
        /** A base group's pool, and the conditions': with the unreadable recordings of its filters. */
        basePool: (): DatasetRow[] => withUnread(deps.listsConditions() ? filteredPool() : distributionPool(), baseFilters()),
        /** What other filters than the table's would leave. */
        through: (filters: readonly DatasetFilter[]): DatasetRow[] => withUnread(left(filters), filters),
        unreadRows,
        conditionPool,
    };
}
