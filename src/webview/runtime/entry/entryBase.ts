/**
 * What a compared row of the entry table is measured against: the slot-0 recording, else a group's recordings (the
 * group chosen on the base select, else the compared row's) over the table's filters (not the value's own range),
 * of the compared row's channel. The comparison, the report and the base select all ask here, so they name the same
 * base. While the table lists conditions no base is taken unasked: until one is chosen there is none, and no difference
 * (docs/design-spec.md D11). The entry only says which recordings a base is: it holds no answer of them. What is counted, drawn and left
 * out of a base is the figure service's (its picture's set), which a heading is written with.
 */
import { ALL_BASE, isCondition, setOf, subjectOf } from '../../../shared/dataset/conditions';
import type { UiStrings } from '../../../shared/i18n/strings';
import { baseGroupMembers, fileOfKey, groupOf, type DatasetRow, type GroupId, type LineKey } from '../../../shared/dataset/datasetTable';
import { comparedKeys, roleKey } from '../common/entrySlots';
import { setCountText, setExclusionText, type FigureSet } from '../common/figureModel';
import type { BaseDefinition } from '../common/reportRow';

/** A channel row of a recording of several channels is compared as that channel; otherwise the channels together. */
export const channelOfRow = (row: DatasetRow | undefined): number | null => (row && (row.channels ?? 1) > 1 ? row.ch : null);

export interface EntryBaseOf {
    /** The recordings the base asks for and draws with its channel. */
    members: string[];
    /** The group's recordings that cannot be a member: they have fewer channels than the one compared. */
    fewer: string[];
    /** The base's name without a count ("Base · run001", "Base group · line L1 · ch2 (within …)"). */
    name: string;
    /**
     * The base's heading over a figure's set of its members (the figure service's counts of them): its n and what it
     * left out with why; `count`: how the n is said when its recordings are drawn each.
     */
    heading(set: FigureSet, count?: string): string;
    definition: BaseDefinition;
    channel: number | null;
}

export interface EntryBaseDeps {
    strings: UiStrings;
    /** Row keys in slots 0–3. */
    slots(): readonly (LineKey | null)[];
    rows(): readonly DatasetRow[];
    rowOf(key: string | null): DatasetRow | undefined;
    /** The rows a group is taken from: not excluded, through every filter but the one on the value. */
    pool(): readonly DatasetRow[];
    /** A condition's recordings, or a set's; and every row of a set's. */
    members(key: string): readonly DatasetRow[];
    setRows(key: string): readonly DatasetRow[];
    /** The table's grouping, and the group chosen on the base select (null: the compared row's; a set by its key). */
    group(): GroupId;
    baseGroup(): string | null;
    /** The compared row's own group was chosen as the base (`baseGroup` null). */
    baseOwn(): boolean;
    /** The table lists conditions, not recordings. */
    listsConditions(): boolean;
    /** The filters the base is narrowed by (all but the value's own), as their chips say them. */
    narrowedBy(): string[];
    groupLabel(id: GroupId): string;
    rowName(key: string): string;
    /** A recording's name as the table lists it (no row of it: its file's name). */
    fileName(path: string): string;
}

export interface EntryBase {
    /** The slotted row of a file the comparison shows (slots 1–3 first, then 0). */
    slotRowOf(filePath: string): DatasetRow | undefined;
    /**
     * What a compared line is measured against; `byGroup`: a group's recordings even with slot 0 filled. A line is a
     * channel row's key or a file's path (#1027); a file base's member is slot 0's line, a group's are file paths.
     */
    resolve(compared: string, byGroup?: boolean): EntryBaseOf;
    /** The channel a line is drawn and measured with in the comparison of the line `compared`. */
    stageChannel(line: string, compared: string | null, byGroup?: boolean): number | null;
    /** No base is chosen yet, and none is taken unasked: the base field asks for it. */
    asked(): boolean;
    /** The base select's text: slot 0's row, else the group that is the base. */
    text(): string;
    /** The group that is the base: the one chosen, else slot 1's (slot 0 empty, a grouping chosen). */
    groupName(): string | null;
}

export function createEntryBase(deps: EntryBaseDeps): EntryBase {
    const { strings } = deps;
    const slotRowOf = (filePath: string): DatasetRow | undefined => deps.rowOf(roleKey(deps.slots(), filePath) ?? null);
    /**
     * The row a line of the comparison is (#1027): a channel row's key is that row, so two channels of one file are two
     * lines; a file's path is its slot's row, else the table's first of that file (a focused, unslotted one).
     */
    const compareRowOf = (line: string): DatasetRow | undefined => (isCondition(line) ? deps.members(line)[0] : undefined) ?? (line !== fileOfKey(line) ? deps.rowOf(line) : undefined) ?? slotRowOf(fileOfKey(line)) ?? deps.rows().find(row => row.filePath === line);
    /** The recording the comparison is of: slot 1, else the first of slots 2–3 compared (the anchor of a group base). */
    const anchorSlot = (): LineKey | null => deps.slots().slice(1).find((key): key is LineKey => !!key) ?? null;
    /** With `compared` measured against a group, whether which one is still to be chosen (a condition is not measured against itself). */
    const undecided = (compared: string | null, byGroup = false): boolean => {
        if ((deps.slots()[0] && !byGroup) || deps.baseGroup() !== null) return false;
        if (compared !== null && isCondition(compared)) return deps.group() !== 'none' || !deps.baseOwn();
        return deps.listsConditions() && !deps.baseOwn() && !byGroup;
    };
    /** The base is every recording's median, whatever the table is grouped by. */
    const ofAll = (): boolean => deps.baseGroup() === ALL_BASE;
    /** The set the user made that is the base, by its key. */
    const baseSet = (): string | null => { const chosen = deps.baseGroup(); return chosen !== null && setOf(chosen) !== null ? chosen : null; };
    function resolve(compared: string, byGroup = false): EntryBaseOf {
        const slots = deps.slots();
        const comparePath = fileOfKey(compared);
        // (A set the user made is what it was made of: no grouping and no filter of the table is in it.)
        const setBase = deps.slots()[0] && !byGroup ? null : baseSet(), group = setBase === null && !ofAll() ? deps.group() : 'none';
        const compareRow = compareRowOf(compared);
        const channel = channelOfRow(compareRow);
        const pool = setBase === null ? deps.pool() : deps.setRows(setBase), narrowedBy = setBase === null ? deps.narrowedBy() : [];
        const within = narrowedBy.length ? strings.dsBaseNarrowed.replace('{filters}', narrowedBy.join('・')) : '';
        const single = slots[0];
        if (single && !byGroup) {
            const ch = channelOfRow(deps.rowOf(single));
            const path = subjectOf(single);
            const name = `${strings.entryBase} · ${deps.rowName(single)}`;
            // The base slot's line is its row (its key): a channel row of the compared file is a line of its own.
            return {
                members: [single], fewer: [], name, heading: of => name + setExclusionText(of, strings), channel: ch,
                definition: { kind: 'file', file: deps.rowName(single), channel: ch, filters: narrowedBy, files: [deps.fileName(path)] },
            };
        }
        if (undecided(compared, byGroup)) {
            return { members: [], fewer: [], name: '', heading: () => '', channel, definition: { kind: 'none', channel, filters: narrowedBy, files: [] } };
        }
        const name = group === 'none' ? '' : deps.baseGroup() ?? (compareRow ? groupOf(compareRow, group) : '');
        // The group's rows of the pool (every row when not grouped), of the channel compared, without the compared
        // recording and the other compared slots (1–3).
        // (A condition compared is not taken out of the base: it is a set beside it.)
        const comparedFiles = new Set(comparedKeys(slots).filter(key => !isCondition(key)).map(fileOfKey));
        const members = baseGroupMembers(pool.filter(row => row.filePath === comparePath || !comparedFiles.has(row.filePath)), comparePath, group, name, channel);
        // The group's own compared recordings are not in its median: the heading says how many, so "median of 5" of a
        // group of 6 is not read as one lost.
        if (!isCondition(comparePath)) comparedFiles.add(comparePath);
        const comparedInGroup = new Set(pool.filter(row => comparedFiles.has(row.filePath) && (group === 'none' || groupOf(row, group) === name)).map(row => row.filePath)).size;
        const setName = setBase === null ? null : setOf(setBase), where = setName ?? (group === 'none' ? strings.dsDistAll : named(group, name));
        const comparedOut = comparedInGroup ? strings.dsBaseCompared.replace('{n}', String(comparedInGroup)) : '';
        const tail = `${channel ? ` · ${strings.dsCh}${channel}` : ''}${within}`;
        return {
            members: members.paths, fewer: members.fewerPaths, name: `${strings.entryBaseGroup} ${where}${tail}`, channel,
            heading: (of, count) => `${strings.entryBaseGroup} ${where} · ${setCountText(of, strings, count, channel)}${comparedOut}${tail}`,
            definition: { kind: 'group', group: { column: group === 'none' ? '' : deps.groupLabel(group), name: setName ?? name }, channel, filters: narrowedBy, files: members.paths.map(path => deps.fileName(path)) },
        };
    }
    /** A group by name; listed as conditions they are known by it alone, as the compared ones are. */
    function named(group: GroupId, name: string): string {
        return deps.listsConditions() ? name || strings.dsFilterBlank : `${deps.groupLabel(group)} ${name || '—'}`;
    }
    function groupName(): string | null {
        const slots = deps.slots();
        const group = deps.group();
        if (slots[0] || group === 'none' || ofAll() || baseSet() !== null) return null;
        const chosen = deps.baseGroup();
        if (chosen !== null) return chosen;
        const line = anchorSlot();
        if (undecided(line)) return null;
        const anchor = deps.rowOf(line);
        return anchor ? groupOf(anchor, group) : null;
    }

    return {
        slotRowOf,
        resolve,
        asked: () => undecided(anchorSlot()),
        stageChannel(line: string, compared: string | null, byGroup = false): number | null {
            if (compared && line !== compared) {
                const base = resolve(compared, byGroup);
                if (base.members.includes(line)) return base.channel;
            }
            // A channel row is its own channel; a recording without a role is drawn as the row its legend names (the
            // table's first of that file).
            return channelOfRow(compareRowOf(line));
        },
        text(): string {
            const slots = deps.slots();
            if (slots[0]) return deps.rowName(slots[0]);
            if (undecided(anchorSlot())) return '';
            if (slots[1]) return resolve(subjectOf(slots[1])).name;
            if (ofAll()) return strings.dsDistAll;
            const set = baseSet(), name = groupName();
            if (set !== null) return setOf(set) ?? '';
            return name === null ? strings.entryBaseGroup : named(deps.group(), name);
        },
        groupName,
    };
}
