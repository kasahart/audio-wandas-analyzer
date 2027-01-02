/**
 * The base field over the list (「基準」): a group's median, a condition, or a recording. While the table lists conditions and
 * no base was chosen it asks for one: none is taken unasked (docs/design-spec.md D11; entryBase.ts decides which it is).
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { compareGroupNames, groupLabels } from '../../../shared/dataset/distribution';
import { groupOf, type DatasetRow, type GroupId } from '../../../shared/dataset/datasetTable';
import { conditionKey, isCondition, setOf } from '../../../shared/dataset/conditions';
import type { ComparisonState } from '../../state/comparison';
import { comparedKeys } from '../common/entrySlots';
import type { EntryBase } from './entryBase';
import { baseOptionsHtml } from './entryTableHtml';

/** A median that is the base: its name, and whether the user chose it. */
export interface BaseMedian { name: string; chosen: boolean }

export interface EntryBaseFieldDeps {
    select: HTMLSelectElement;
    strings: UiStrings;
    comparison: ComparisonState;
    base: Pick<EntryBase, 'asked' | 'text'>;
    group(): GroupId;
    groupLabel(id: GroupId): string;
    /** The table lists conditions, not recordings. */
    listsConditions(): boolean;
    /** The recordings a base group is taken of, and those listed. */
    pool(): readonly DatasetRow[];
    /** The sets the user made, by key. */
    sets(): readonly string[];
    listed(): readonly DatasetRow[];
    rowName(key: string): string;
    /** A recording, or a condition, becomes the base; and no recording is the base any more. */
    makeBase(key: string): void;
    noRecording(): void;
    /** Several recordings are to be ticked (entryBasePicker.ts); and whether it has any, whatever the table's filters leave. */
    pick(): void;
    toTick(): boolean;
    /** The base is another: the table and the comparison follow. */
    changed(): void;
    announce(text: string): void;
}

export function createEntryBaseField(deps: EntryBaseFieldDeps) {
    const { select, strings, comparison } = deps;
    let written = '';
    /** The groups a base can be: the one chosen stays offered (and shown) when filters or exclusions leave none of its rows. */
    function groups(): { names: string[]; label: (name: string) => string } {
        const group = deps.group(), chosen = comparison.baseGroup();
        const pool = new Set(group !== 'none' ? deps.pool().map(row => groupOf(row, group)) : []);
        if (chosen !== null && setOf(chosen) === null) pool.add(chosen);
        const names = [...pool].sort(compareGroupNames), labels = groupLabels(names);
        return { names, label: name => labels.get(name) || strings.dsFilterBlank };
    }
    const medianOf = (group: string): string => strings.dsBaseGroupMedian.replace('{group}', () => group);
    /** (With no group to take a median of, it is of every recording. A condition compared has no group of its own beside it.) */
    const autoName = (): string | null => (deps.group() === 'none' ? medianOf(strings.dsDistAll) : isCondition(comparedKeys(comparison.slots())[0] ?? '') ? null : strings.dsBaseAuto);
    /** `text` as the base was before the grouping changed. */
    function regrouped(text: string): void {
        // With slot 0 empty the base is slot 1's group median: a new grouping changes it, which is said (the question says itself).
        const [base, first] = comparison.slots();
        if (!base && first && !deps.base.asked() && deps.base.text() !== text) deps.announce(deps.group() === 'none' ? strings.dsBaseSet.replace('{group}', strings.dsDistAll) : strings.dsBaseReset);
    }
    return {
        regrouped,
        /**
         * The median that is the base, as the field calls it, and whether the user chose it or it is there for want of
         * another. Null with a recording, a condition or a set as the base, or with none chosen and nothing compared.
         */
        median: (): BaseMedian | null => {
            const [base, ...compared] = comparison.slots(), chosen = comparison.baseGroup(), own = comparison.baseOwn() || chosen !== null;
            if (base || deps.base.asked() || (!own && !compared.some(Boolean))) return null;
            const name = chosen === null ? autoName() : setOf(chosen) !== null || deps.listsConditions() ? null : medianOf(`${deps.groupLabel(deps.group())} ${groups().label(chosen)}`);
            return name === null ? null : { name, chosen: own };
        },
        paint(): void {
            const conditions = deps.listsConditions(), { names, label: named } = groups(), grouping = deps.groupLabel(deps.group());
            const chosen = comparison.baseGroup(), [base] = comparison.slots(), asked = deps.base.asked();
            // (A condition is offered by its name: its line is a mean or a median by what it is compared with, as the figure says.)
            const options = names.map(name => ({ name, label: conditions ? named(name) : medianOf(`${grouping} ${named(name)}`) }));
            const sets = deps.sets().map(key => ({ name: key, label: setOf(key) ?? '' }));
            const html = baseOptionsHtml([...sets, ...options], chosen, base ? deps.rowName(base) : null, autoName(), asked, { keys: deps.listed().flatMap(row => (row.key === base ? [] : [row.key])), toTick: deps.toTick(), name: key => deps.rowName(key) }, strings);
            if (written !== html) { select.innerHTML = html; written = html; }
            select.value = base ? 'row' : asked ? 'ask' : chosen === null ? 'auto' : `group:${chosen}`;
        },
        /** The field was changed. */
        chosen(): void {
            const { value } = select;
            if (value === 'row' || value === 'ask') return;
            // (The base is as it was until some are ticked.)
            if (value === 'pick') { this.paint(); deps.pick(); return; }
            if (value.startsWith('row:')) { const key = value.slice('row:'.length); deps.makeBase(key); deps.announce(strings.dsBaseSetRow.replace('{name}', () => deps.rowName(key))); return; }
            const name = value === 'auto' ? null : value.slice('group:'.length);
            // (A condition compared changes places with the base there was, as a recording does.)
            const set = name === null ? null : setOf(name);
            if (name !== null && (set !== null || deps.listsConditions())) deps.makeBase(set === null ? conditionKey(deps.group(), name) : name);
            else {
                if (comparison.slots()[0]) deps.noRecording();
                comparison.setBaseGroup(name, true);
                deps.changed();
            }
            deps.announce(name === null ? (deps.group() === 'none' ? strings.dsBaseSet.replace('{group}', strings.dsDistAll) : strings.dsBaseSetAuto) : set !== null || deps.listsConditions() ? strings.dsBaseSetRow.replace('{name}', () => (set ?? name) || strings.dsFilterBlank)
                : strings.dsBaseSet.replace('{group}', () => `${deps.groupLabel(deps.group())} ${name || strings.dsFilterBlank}`));
        },
    };
}
