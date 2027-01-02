/**
 * The comparisons kept under a name (#1479): what is compared and against what, with the region, the band listened to
 * and the steps it was looked at with. They are the folder's (its session holds them) and are gone back to from the top
 * row (compare/keptComparisons.ts); here is the table's part of one: read from what is compared now, checked against
 * the recordings listed now, and put back. A recording is known by its row's key, a set the user made by its rows.
 */
import { ALL_BASE, conditionKey, conditionOf, conditionRows, isCondition, makesConditions, setKey, setOf } from '../../../shared/dataset/conditions';
import { fileOfKey, groupOf, lineKey, type DatasetFilter, type DatasetRow, type GroupId, type LineKey, type ValueId } from '../../../shared/dataset/datasetTable';
import { isRecipeChain } from '../../../shared/recipe/recipeSteps';
import type { ComparisonState } from '../../state/comparison';
import { comparedKeys } from '../common/entrySlots';
import type { ComparedPlace, KeptComparison, KeptComparisonList, KeptTable, KeptView, NotHere } from '../common/keptComparison';
import { baseFiltersOf } from './entryPools';
import { readStoredSets, type createEntrySets } from './entrySets';

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const items = (value: unknown): unknown[] => (Array.isArray(value) ? value as unknown[] : []);
const texts = (value: unknown): string[] => items(value).filter((item): item is string => typeof item === 'string');
const spanOf = (value: unknown, low: string, high: string): [number, number] | null => {
    const from = isRecord(value) ? value[low] : null, to = isRecord(value) ? value[high] : null;
    return typeof from === 'number' && typeof to === 'number' && to > from ? [from, to] : null;
};

/**
 * A stored filter, or null when it is not one. A range open at one end (only "from" or only "to" typed) is kept
 * with ±Infinity, which JSON stores as null: it comes back as the open end it was.
 */
export function readFilter(stored: unknown): DatasetFilter | null {
    const filter = stored as { column?: unknown; kind?: unknown; values?: unknown; low?: unknown; high?: unknown } | null | undefined;
    if (!filter || typeof filter.column !== 'string') return null;
    if (filter.kind === 'values') return Array.isArray(filter.values) ? stored as DatasetFilter : null;
    if (filter.kind !== 'range') return null;
    const end = (value: unknown, open: number): number | null => (value === null ? open : typeof value === 'number' ? value : null);
    const low = end(filter.low, -Infinity), high = end(filter.high, Infinity);
    if (low === null || high === null || (low === -Infinity && high === Infinity)) return null;
    return { ...(stored as DatasetFilter), low, high } as DatasetFilter;
}

/** The comparisons a session holds; anything else in their place is none. */
export function readKept(stored: unknown): KeptComparison[] {
    return items(stored).flatMap(item => {
        if (!isRecord(item) || typeof item.name !== 'string' || !isRecord(item.place) || !isRecord(item.view)) return [];
        const { place, view } = item, { recipe } = view, base = place.base, table = place.table, band = spanOf(view.band, 'low', 'high'), region = spanOf(view.region, 'start', 'end');
        const slots = items(place.slots).map(key => (typeof key === 'string' ? lineKey(key) : null));
        if (!isRecipeChain(recipe) || !comparedKeys(slots).length) return [];
        return [{
            name: item.name,
            place: {
                slots, compared: typeof place.compared === 'number' && slots[place.compared] ? place.compared : Math.max(1, slots.findIndex((key, slot) => slot > 0 && !!key)),
                base: isRecord(base) ? { group: typeof base.group === 'string' ? base.group : null, own: base.own === true } : null,
                groupBase: place.groupBase === true, sets: readStoredSets(place.sets),
                table: isRecord(table) && typeof table.group === 'string' && typeof table.value === 'string'
                    ? { value: table.value as ValueId, group: table.group as GroupId, groupPicked: table.groupPicked === true, filters: items(table.filters).map(readFilter).filter((filter): filter is DatasetFilter => filter !== null) } : null,
                members: items(place.members).flatMap((own): Array<[string, string[]]> => (Array.isArray(own) && typeof own[0] === 'string' ? [[own[0], texts(own[1])]] : [])),
            },
            view: {
                region: region && { start: region[0], end: region[1] },
                band: band && { low: band[0], high: band[1], ...(isRecord(view.band) && view.band.without === true ? { without: true } : {}), ...(isRecord(view.band) && view.band.off === true ? { off: true } : {}), ...(isRecord(view.band) && view.band.read === true ? { read: true } : {}) },
                offsets: items(view.offsets).filter((own): own is [string, number] => Array.isArray(own) && typeof own[0] === 'string' && typeof own[1] === 'number'),
                recipe, stage: typeof view.stage === 'string' ? view.stage : null,
            },
        }];
    });
}

export interface EntryKeptDeps {
    comparison: ComparisonState;
    sets: Pick<ReturnType<typeof createEntrySets>, 'make' | 'stored' | 'dissolve'>;
    /** Every row of the table, and those some filters leave (one that could not be read among them). */
    rows(): readonly DatasetRow[];
    through(filters: readonly DatasetFilter[]): readonly DatasetRow[];
    excluded: ReadonlySet<string>;
    isListed(filePath: string): boolean;
    /** The row a key taken earlier is now; null: its channel is gone. */
    settled(this: void, key: string): string | null;
    groups(): readonly GroupId[];
    table(): KeptTable;
    /** The table grouped and filtered so, its lines and the sets listed anew. */
    list(table: KeptTable | null): void;
    /** The recordings compared, the one compared now among them, with their tracks. */
    compare(slots: (LineKey | null)[], compared: number): void;
    conditionFiles(key: string): string[];
    /** The recordings of the base's group a compared line is measured against. */
    baseFiles(this: void, compared: string): string[];
    nameOf(key: string): string;
    fileTitle(filePath: string): string;
    /** What stands for a group with no name. */
    blank: string;
    /** The list is another: it is saved, and shown so. */
    changed(): void;
}

export interface EntryKept extends KeptComparisonList {
    /** Those of the folder's session, as it came back. */
    restore(stored: readonly KeptComparison[]): void;
}

export function createEntryKept(deps: EntryKeptDeps): EntryKept {
    const { comparison } = deps;
    let kept: KeptComparison[] = [];
    function set(next: KeptComparison[]): void { kept = next; deps.changed(); }
    /** The name, with a number where another comparison has it. */
    function free(name: string, but?: KeptComparison): string {
        const taken = new Set(kept.filter(item => item !== but).map(item => item.name));
        let own = name;
        for (let n = 2; taken.has(own); n += 1) own = `${name} (${n})`;
        return own;
    }
    function now(whole = false): ComparedPlace {
        const slots = [...comparison.slots()], group = comparison.baseGroup(), byGroup = !slots[0] || comparison.groupBase();
        const setBase = group !== null && setOf(group) !== null, named = new Set([...slots, byGroup || whole ? group : null]);
        const ofTable = whole || (byGroup && !setBase) || slots.some(key => key && isCondition(key) && setOf(key) === null);
        const members = slots.flatMap((key): Array<[string, string[]]> => (key && isCondition(key) ? [[key, deps.conditionFiles(key)]] : []));
        if (byGroup) members.push(['', [...new Set(comparedKeys(slots).flatMap(deps.baseFiles))]]);
        return {
            slots, compared: comparison.compared(), base: byGroup || whole ? { group, own: comparison.baseOwn() } : null, groupBase: comparison.groupBase(),
            sets: deps.sets.stored().filter(own => named.has(setKey(own.name))).map(own => ({ name: own.name, rows: [...own.rows] })), table: ofTable ? deps.table() : null, members,
        };
    }
    const baseFilters = (table: KeptTable): DatasetFilter[] => baseFiltersOf(table.filters, table.value, makesConditions(deps.rows(), table.group));
    function notHere(place: ComparedPlace): NotHere[] {
        const out = new Map<string, NotHere>();
        const missing = (name: string, why: NotHere['why'] = 'gone'): void => { out.set(name, out.get(name) ?? { name, why }); };
        const setHere = (key: string): boolean => !!place.sets.find(own => setKey(own.name) === key)?.rows.some(own => { const row = deps.settled(own); return row !== null && deps.isListed(fileOfKey(row)) && !deps.excluded.has(row); });
        const groupHere = (key: string, filters: readonly DatasetFilter[]): boolean => {
            const of = conditionOf(key);
            return !!of && deps.groups().includes(of.group as GroupId) && conditionRows(key, deps.through(filters)).length > 0;
        };
        place.slots.forEach((key, slot) => {
            if (!key) return;
            if (setOf(key) !== null) { if (!setHere(key)) missing(setOf(key) ?? ''); return; }
            if (isCondition(key)) { if (!groupHere(key, place.table?.filters ?? [])) missing(conditionOf(key)?.name || deps.blank); return; }
            const row = deps.isListed(fileOfKey(key)) ? deps.settled(key) : null;
            if (row === null) missing(deps.isListed(fileOfKey(key)) ? `${deps.fileTitle(fileOfKey(key))} ch${key.slice(key.lastIndexOf('#ch') + 3)}` : deps.fileTitle(fileOfKey(key)));
            // (The base is chosen by itself: a recording left out of the list can be it.)
            else if (slot > 0 && deps.excluded.has(row)) missing(deps.nameOf(row), 'excluded');
        });
        const group = place.base?.group ?? null;
        if (group !== null && setOf(group) !== null) { if (!setHere(group)) missing(setOf(group) ?? ''); }
        else if (group !== null && group !== ALL_BASE && place.table && place.table.group !== 'none') {
            const by = place.table.group;
            const left = deps.rows().some(row => groupOf(row, by) === group) && groupHere(conditionKey(by, group), baseFilters(place.table));
            if (!left) missing(group || deps.blank);
        }
        return [...out.values()];
    }
    function put(place: ComparedPlace): string[] {
        const names = new Map<string, string>(), made: string[] = [];
        for (const own of place.sets) {
            const before = new Set(deps.sets.stored().map(item => item.name));
            const key = deps.sets.make(own.name, own.rows.map(deps.settled).filter((row): row is string => row !== null).map(row => ({ key: lineKey(row) })));
            names.set(setKey(own.name), key);
            if (!before.has(setOf(key) ?? '')) made.push(key);
        }
        const named = (key: string): string => names.get(key) ?? key;
        if (place.table || made.length) deps.list(place.table);
        if (place.base) comparison.setBaseGroup(place.base.group === null ? null : named(place.base.group), place.base.own);
        deps.compare(place.slots.map(key => {
            const own = key && (isCondition(key) ? named(key) : deps.isListed(fileOfKey(key)) ? deps.settled(key) : null);
            return own ? lineKey(own) : null;
        }), place.compared);
        return made;
    }
    return {
        list: (): readonly KeptComparison[] => kept,
        restore(stored: readonly KeptComparison[]): void { kept = [...stored]; },
        add(name: string, view: KeptView): string {
            const own = free(name);
            set([...kept, { name: own, place: now(), view }]);
            return own;
        },
        rename(item: KeptComparison, name: string): string {
            const own = free(name, item);
            if (own !== item.name) set(kept.map(other => (other === item ? { ...item, name: own } : other)));
            return own;
        },
        remove(item: KeptComparison): () => void {
            const at = kept.indexOf(item);
            set(kept.filter(other => other !== item));
            return () => set([...kept.slice(0, at), { ...item, name: free(item.name) }, ...kept.slice(at)]);
        },
        now, notHere, put,
        dissolve(keys: readonly string[]): void {
            for (const key of keys) deps.sets.dissolve(key);
            if (keys.length) deps.list(null);
        },
        changes(before: ComparedPlace, place: ComparedPlace): { gone: string[]; more: number } {
            const gone = new Set<string>(), more = new Set<string>();
            before.members.forEach(([, was], at) => {
                const files = place.members[at]?.[1] ?? [];
                for (const file of was) if (!files.includes(file)) gone.add(deps.fileTitle(file));
                for (const file of files) if (!was.includes(file)) more.add(file);
            });
            return { gone: [...gone], more: more.size };
        },
        same(one: ComparedPlace, other: ComparedPlace): boolean {
            const said = (place: ComparedPlace): string => {
                const slots = place.slots.map(key => key && deps.settled(key));
                while (slots.length && !slots.at(-1)) slots.pop();
                return JSON.stringify([slots, place.base, place.groupBase, place.sets.map(own => [own.name, own.rows.map(deps.settled)]), place.table && [place.table.group, place.table.filters, baseFilters(place.table)]]);
            };
            return said(one) === said(other);
        },
    };
}
