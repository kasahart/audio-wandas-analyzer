/**
 * The entry table's column filter, like a spreadsheet's ▾: sort, clear, and a search with a check list (a column
 * of text) or a range (a column of numbers), then OK / Cancel; or, in place of OK, a set of the recordings it would leave,
 * the table's own filters as they were. It keeps the draft while it is open, over the columns gone through in it; the screen
 * owns the one popover box it is drawn in, and what the user chose (the filters and the order).
 */
import { columnValues, isInfo, valueOf, type ColumnId, type DatasetCsv, type DatasetFilter, type DatasetRow, type GroupId, type InfoId, type ValueId } from '../../../shared/dataset/datasetTable';
import { checkListHtml, filterPopHtml, filterSetHtml, filterSetName, type DatasetColumn, type DatasetScreenView, type EntryStrings } from './entryTableHtml';

type SortColumn = DatasetScreenView['sort']['column'];

/** The filter open: its column, whether it hangs from that column's header, and its draft (search, checked values). */
export interface FilterDraft {
    column: ColumnId;
    anchored: boolean;
    search: string;
    /** The values ticked in the check list; null until the list is first drawn (then every value is). */
    checked: Set<string> | null;
    /** The filters this one is among: the table's, and those set in here on another column before this one. */
    filters: readonly DatasetFilter[];
    /** The words searched for, by the column whose filter is all they find: what a set made of it is called by. */
    words: ReadonlyMap<ColumnId, string>;
}

export interface FilterPopoverDeps {
    screen: HTMLElement;
    /** The table's head (a header's ▾) and the chips' box (＋ filter): what the popover hangs from. */
    head: HTMLElement;
    chipsBox: HTMLElement;
    text: EntryStrings;
    /** Every row of the table. */
    rows(): readonly DatasetRow[];
    excluded: ReadonlySet<string>;
    /** The columns of a file's own information (length, sample rate, calibration), as the table names them. */
    infoColumns(): DatasetColumn[];
    csv(): DatasetCsv | null;
    groupOptions(): Array<{ id: GroupId; label: string }>;
    /** What the user chose: the filters, the order, and the columns the table groups by and shows as the value. */
    filters(): readonly DatasetFilter[];
    sort(): DatasetScreenView['sort'];
    group(): GroupId;
    value(): ValueId;
    columnLabel(column: ColumnId): string;
    numericColumn(column: ColumnId): boolean;
    formatColumn(column: ColumnId, number: number): string;
    /** A new filter or order: the rows are listed again (from the top). */
    choose(patch: { filters?: DatasetFilter[]; sort?: DatasetScreenView['sort']; mode?: 'all' }, toTop?: boolean): void;
    /** Runs once the table is drawn again. */
    after(fn: () => void): void;
    /** Draws the screen's open popover again (this one, while it is open). */
    renderPopovers(): void;
    announce(text: string): void;
    /** How many rows the table shows now. */
    shownCount(): number;
    /** The rows other filters than the table's would leave, and what makes one set of them, by that name. */
    through(filters: readonly DatasetFilter[]): readonly DatasetRow[];
    makeSet(name: string, rows: readonly DatasetRow[]): void;
}

export interface FilterPopover {
    /** The filter open, or null. */
    draft(): FilterDraft | null;
    /** Opens the filter on a column (the values it filters by already ticked); the screen draws it. */
    open(column: ColumnId, anchored: boolean): void;
    close(): void;
    /** The first column without a filter (not the file name), which ＋ opens on. */
    nextColumn(): ColumnId;
    /** The filter's markup, for the screen's popover box. */
    html(): string;
    /** What the open filter hangs from: its column's header, or ＋ among the chips. */
    anchor(): HTMLElement | null;
    /** OK: the draft becomes the column's filter (none when it keeps every value). */
    apply(): void;
    /** The recordings the draft would leave become one set, compared; the filters stay as they were. */
    makeSet(): void;
    /** ⊘ or a chip's ×: the column's filter goes. */
    clear(column: ColumnId): void;
    setSort(column: SortColumn, descending: boolean): void;
    /** A change inside the popover (its column, a tick, "all"); false for anything else. */
    change(target: HTMLElement): boolean;
    /** Typing in its search; false for anything else. */
    input(target: HTMLInputElement): boolean;
}

export function createFilterPopover(deps: FilterPopoverDeps): FilterPopover {
    const { screen, text } = deps;
    let draft: FilterDraft | null = null;
    /** The rows the check list counts and offers: every row not excluded. */
    const pool = (): DatasetRow[] => deps.rows().filter(row => !deps.excluded.has(row.key));
    const valuesOf = (column: ColumnId): Array<[string, number]> => columnValues(pool(), column);
    const needleOf = (search: string): string => search.trim().toLowerCase();
    const sortKeyOf = (column: ColumnId): SortColumn | undefined => (column === 'name' ? 'name' : column === 'ch' ? 'ch' : isInfo(column) ? column : column === deps.group() ? 'group' : column === deps.value() ? 'value' : undefined);

    function columns(): DatasetColumn[] {
        const csv = deps.csv();
        const own = (csv?.attributes ?? []).map(column => ({ id: `csv:${column}` as ColumnId, label: column, numeric: !!csv?.numeric[column] }));
        const folders = deps.groupOptions().filter(option => option.id.startsWith('folder:')).map(option => ({ id: option.id, label: option.label, numeric: false }));
        return [{ id: 'name', label: text.entryColFile, numeric: false }, { id: 'ch', label: text.dsCh, numeric: false }, ...own, ...folders, ...deps.infoColumns()];
    }
    function open(column: ColumnId, anchored: boolean, filters = deps.filters(), words: FilterDraft['words'] = new Map()): void {
        const existing = filters.find(filter => filter.column === column);
        draft = { column, anchored, search: '', checked: existing?.kind === 'values' ? new Set(existing.values) : null, filters, words };
    }
    /** The draft as its column's filter: null when it keeps every value, undefined with nothing ticked. */
    function drafted({ column, search, checked }: FilterDraft): DatasetFilter | null | undefined {
        if (deps.numericColumn(column)) {
            const low = parseFloat(screen.querySelector<HTMLInputElement>('[data-entry-flow]')?.value ?? ''), high = parseFloat(screen.querySelector<HTMLInputElement>('[data-entry-fhigh]')?.value ?? '');
            if (Number.isNaN(low) && Number.isNaN(high)) return null;
            const next: DatasetFilter = { column, kind: 'range', low: Number.isNaN(low) ? -Infinity : low, high: Number.isNaN(high) ? Infinity : high };
            if (next.low > next.high) [next.low, next.high] = [next.high, next.low];
            // A range typed up to the column's largest value takes it, as one picked up to the top of the
            // distribution's axis does (datasetTable.ts inValueRange).
            const numbers = pool().map(row => valueOf(row, column as ValueId | InfoId)).filter((item): item is number => item !== null);
            return numbers.length && next.high >= numbers.reduce((most, item) => Math.max(most, item)) ? { ...next, closed: true } : next;
        }
        const all = valuesOf(column).map(([item]) => item), needle = needleOf(search);
        const keep = all.filter(item => (!needle || item.toLowerCase().includes(needle)) && (!checked || checked.has(item)));
        return !keep.length ? undefined : keep.length < all.length ? { column, kind: 'values', values: keep } : null;
    }
    /** Every filter as the draft has them. */
    const staged = (of: FilterDraft, own: DatasetFilter | null): DatasetFilter[] => [...of.filters.filter(filter => filter.column !== of.column), ...(own ? [own] : [])];
    /** The words searched for, this column's among them while all they find is ticked. */
    function wordsOf({ column, search, checked, words }: FilterDraft): Map<ColumnId, string> {
        const next = new Map(words), needle = needleOf(search);
        if (needle && valuesOf(column).every(([item]) => !item.toLowerCase().includes(needle) || !checked || checked.has(item))) next.set(column, search.trim());
        else next.delete(column);
        return next;
    }
    /** What a set made now would be of; null with no filter, or nothing ticked. */
    function setNow(): { name: string; rows: readonly DatasetRow[] } | null {
        const own = draft && drafted(draft), filters = draft && own !== undefined ? staged(draft, own) : [];
        return draft && filters.length ? { name: filterSetName(filters, wordsOf(draft), column => deps.columnLabel(column), (column, number) => deps.formatColumn(column, number), text), rows: deps.through(filters) } : null;
    }
    const setHtml = (rows = setNow()?.rows): string => filterSetHtml(rows ? new Set(rows.map(row => row.filePath)).size : null, text);
    function redrawSet(): void {
        const box = screen.querySelector('[data-entry-fset]');
        if (box) box.innerHTML = setHtml();
    }
    function redrawCheckList(): void {
        if (!draft?.checked) return;
        redrawSet();
        const list = screen.querySelector('[data-entry-flist]');
        if (list) list.innerHTML = checkListHtml(valuesOf(draft.column), draft.checked, draft.search, text);
        const all = screen.querySelector<HTMLInputElement>('[data-entry-fall]');
        if (all) all.indeterminate = all.getAttribute('aria-checked') === 'mixed';
    }
    /** The filter changed or went: listed again, then the popover drawn again and what happened said. */
    function settle(patch: Parameters<FilterPopoverDeps['choose']>[0], toTop: boolean, said?: () => string): void {
        draft = null;
        deps.choose(patch, toTop);
        deps.after(() => {
            deps.renderPopovers();
            if (said) deps.announce(said());
        });
    }
    /** (Of the table's own: what was set in here on other columns waits for OK, as ever.) */
    const without = (column: ColumnId): DatasetFilter[] => deps.filters().filter(filter => filter.column !== column);

    return {
        draft: () => draft,
        open: (column, anchored) => open(column, anchored),
        close() { draft = null; },
        nextColumn: () => columns().find(column => !deps.filters().some(filter => filter.column === column.id) && column.id !== 'name')?.id ?? 'name',
        html(): string {
            if (!draft) return '';
            const { column: id } = draft;
            const column = columns().find(item => item.id === id) ?? { id, label: deps.columnLabel(id), numeric: deps.numericColumn(id) };
            const existing = draft.filters.find(item => item.column === id);
            const common = { column, anchored: draft.anchored, columns: columns(), sortKey: sortKeyOf(id), sort: deps.sort(), filter: existing };
            if (column.numeric) {
                const numbers = pool().map(row => valueOf(row, id as ValueId | InfoId)).filter((item): item is number => item !== null);
                const min = numbers.length ? deps.formatColumn(id, numbers.reduce((least, item) => Math.min(least, item))) : '', max = numbers.length ? deps.formatColumn(id, numbers.reduce((most, item) => Math.max(most, item))) : '';
                return filterPopHtml({ ...common, search: '', setHtml: setHtml(draft.filters.length ? deps.through(draft.filters) : []),
                    range: { low: existing?.kind === 'range' ? deps.formatColumn(id, existing.low) : '', high: existing?.kind === 'range' ? deps.formatColumn(id, existing.high) : '', min, max } }, text);
            }
            const values = valuesOf(id);
            draft.checked ??= new Set(values.map(([item]) => item));
            return filterPopHtml({ ...common, search: draft.search, values, checked: draft.checked, setHtml: setHtml() }, text);
        },
        anchor(): HTMLElement | null {
            if (!draft) return null;
            return draft.anchored ? deps.head.querySelector<HTMLElement>(`th[data-column="${CSS.escape(draft.column)}"]`) : deps.chipsBox.querySelector<HTMLElement>('[data-action="entry-fadd"]');
        },
        apply(): void {
            if (!draft) return;
            const { column } = draft, applied = drafted(draft);
            if (applied === undefined) { deps.announce(text.dsFilterPickOne); return; }
            settle({ filters: staged(draft, applied), mode: 'all' }, true,
                () => (applied ? text.dsFilterApplied.replace('{n}', String(deps.shownCount())) : text.dsFilterRemoved.replace('{col}', deps.columnLabel(column))));
        },
        makeSet(): void {
            const now = setNow();
            if (!now) return;
            draft = null;
            deps.renderPopovers();
            deps.makeSet(now.name, now.rows);
        },
        clear(column: ColumnId): void {
            settle({ filters: without(column) }, false, () => text.dsFilterRemoved.replace('{col}', deps.columnLabel(column)));
        },
        setSort(column: SortColumn, descending: boolean): void {
            settle({ sort: { column, descending } }, true);
        },
        change(target: HTMLElement): boolean {
            if (target.matches('[data-action="entry-fcol"]') && draft) {
                // (What was set on the column left is kept, to be applied with this one.)
                const own = drafted(draft);
                open((target as HTMLSelectElement).value as ColumnId, false, own === undefined ? draft.filters : staged(draft, own), wordsOf(draft));
                deps.renderPopovers();
                return true;
            }
            const checked = draft?.checked;
            if (target.matches('[data-entry-fall]') && draft && checked) {
                const needle = needleOf(draft.search);
                for (const [item] of valuesOf(draft.column)) {
                    if (needle && !item.toLowerCase().includes(needle)) continue;
                    if ((target as HTMLInputElement).checked) checked.add(item); else checked.delete(item);
                }
                redrawCheckList();
                return true;
            }
            const item = target.getAttribute('data-entry-fvalue');
            if (item !== null && checked) {
                if ((target as HTMLInputElement).checked) checked.add(item); else checked.delete(item);
                redrawCheckList();
                return true;
            }
            return false;
        },
        // The search narrows the check list to what it finds, all of it checked, as a spreadsheet's does.
        input(target: HTMLInputElement): boolean {
            if (target.matches('[data-entry-flow], [data-entry-fhigh]') && draft) { redrawSet(); return true; }
            if (!target.matches('[data-entry-fsearch]') || !draft) return false;
            draft.search = target.value;
            const needle = needleOf(draft.search);
            const values = valuesOf(draft.column).map(([item]) => item);
            draft.checked = new Set(needle ? values.filter(item => item.toLowerCase().includes(needle)) : values);
            redrawCheckList();
            return true;
        },
    };
}
