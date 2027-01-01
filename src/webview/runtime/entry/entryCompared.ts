/**
 * What the entry table compares, as it is chosen there: a recording pressed is the compared one, ＋ adds one more, ×
 * takes it off, and one of them is the base (docs/design-spec.md D11). The slots themselves are held in
 * state/comparison.ts; the tracks follow them here.
 */
import { conditionKey, conditionOf, setOf, subjectOf } from '../../../shared/dataset/conditions';
import { lineKey, type DatasetRow, type GroupId, type LineKey } from '../../../shared/dataset/datasetTable';
import type { ComparisonState, Slots } from '../../state/comparison';
import { addedSlot, slotFiles, slotsOfFile, trackChanges, withSlot } from '../common/entrySlots';
import type { TracksStand } from '../common/types';
import { rowTaken } from './entryTableHtml';

export interface EntryComparedDeps {
    comparison: Pick<ComparisonState, 'slots' | 'setSlots' | 'compared' | 'setCompared' | 'setGroupBase' | 'baseGroup' | 'setBaseGroup'>;
    saveSlots(slots: Slots): void;
    /** The files shown as tracks now, and what shows or takes off some. */
    shownFiles(): ReadonlySet<string>;
    setShown(filePaths: readonly string[], shown: boolean): void;
    /** How the tracks stand, and `run` putting back recordings that were among them then: each comes back as it stood. */
    stand?: ((this: void) => TracksStand) | undefined;
    puttingBack?: ((this: void, stood: TracksStand, run: () => void) => void) | undefined;
    /** A listed row that can be compared: null for none, or while the table shows another list. */
    rowOf(key: LineKey | null): DatasetRow | null;
    /** The grouping whose groups the table lists as conditions; null: it lists recordings. */
    listed(): GroupId | null;
    /** The slots or the one compared now changed: the table and the comparison are drawn again. */
    changed(): void;
}

/** ↑ ↓ ← → go through rows quickly: the one they stop on is compared, not each on the way. */
const KEY_SETTLE_MS = 150;

export function createEntryCompared(deps: EntryComparedDeps) {
    const { comparison, stand = () => ({ files: [], offsets: [] }), puttingBack = (_stood, run) => { run(); } } = deps, { slots } = comparison;
    let settling: { key: LineKey | null; timer: ReturnType<typeof setTimeout>; run(): void } | null = null;
    /** What was compared before rows were taken out of the list and after it, to be taken back. */
    let handed: { before: Slots; compared: number; after: string; stood: TracksStand } | null = null;
    /** Going through recordings, each takes the place of the one before: the place, the one there at the start, the last, whether the keys only came to rest on that, and how the tracks stood at the start. */
    let passing: { slot: number; from: LineKey | null; last: LineKey; byKeys: boolean; stood: TracksStand } | null = null;
    /**
     * New slots, kept for the next session; with `follow`, the tracks follow them: a slotted file is shown, a file
     * that leaves every slot leaves the tracks; `now`: the slot compared now, else as it was. The comparison open follows, and stays open.
     */
    function set(next: Slots, follow = false, now = 0): void {
        // (What the keys were going through is as it was before this: they compare nothing over it.)
        cancel();
        const before = slotFiles(slots());
        comparison.setSlots(next);
        // (A recording took the base's place and the condition that was it is compared by now: with that recording gone, or Compare set to a group's base, the base is chosen again.)
        const base = groupBase();
        if (base !== null && slots().includes(base)) comparison.setBaseGroup(null);
        if (now > 0) comparison.setCompared(now);
        deps.saveSlots([...slots()]);
        if (follow) {
            const { show, hide } = trackChanges(before, slotFiles(slots()));
            if (show.length) deps.setShown(show, true);
            if (hide.length) deps.setShown(hide, false);
        }
        deps.changed();
    }
    /** The condition or the set that is the base of what is measured against a group, by its key; and that is the base now. */
    function groupBase(): LineKey | null {
        const group = deps.listed(), name = comparison.baseGroup();
        if (name === null || setOf(name) !== null) return name === null ? null : lineKey(name);
        return group && conditionKey(group, name);
    }
    const baseCondition = (): LineKey | null => (slots()[0] ? null : groupBase());
    /**
     * A recording or a condition becomes the base; one compared changes places with the base there was.
     */
    function makeBase(key: LineKey): void {
        const before = slots()[0] ?? baseCondition(), group = conditionOf(key);
        // (A condition of another grouping is no group of the table's now: it stays compared.)
        if (group && group.group !== 'set' && group.group !== deps.listed()) return;
        // (Chosen by name: it is the base from now on, not the group B switched to.)
        comparison.setGroupBase(false);
        if (group) comparison.setBaseGroup(group.group === 'set' ? key : group.name);
        set(slots().map((own, slot) => (slot === 0 ? (group ? null : key) : own === key ? before : own)), true);
    }
    /**
     * A recording (or, all through here, a condition) pressed becomes the compared one: in the place of the one compared now, which leaves; any others stay.
     * One that is among them already is the one compared now, and none leaves. The base stays the base. `any`: any row
     * of its recording will do (a tile stands for all of them). `byKeys`: ↑ or ↓ came to rest on it.
     */
    function press(key: LineKey | null, any = false, byKeys = false): void {
        const row = deps.rowOf(key);
        if (!row) return;
        const same = (own: LineKey | null): boolean => own === row.key || (any && own !== null && subjectOf(own) === row.filePath);
        const at = slots().findIndex((own, slot) => slot > 0 && same(own));
        if (at > 0) { comparison.setCompared(at); deps.changed(); return; }
        if (same(slots()[0]) || row.key === baseCondition()) return;
        const slot = slots()[comparison.compared()] ? comparison.compared() : addedSlot(slots()), before = slots()[slot] ?? null;
        // (One pressed was meant: only what the keys rested on is passed by.)
        const going = passing?.slot === slot && passing.last === before && passing.byKeys ? passing : { from: before, stood: stand() };
        passing = { slot, from: going.from, last: row.key, byKeys, stood: going.stood };
        set(withSlot(slots(), slot, row.key), true);
    }
    /**
     * A recording put in a slot by its number (none: taken out). The one just gone to by ↓ or a press leaves the place it
     * had there to the one there before: 1, ↓, 2 is two recordings compared, however long ↓ took.
     */
    function put(slot: number, key: LineKey | null, follow: boolean): void {
        if (key && conditionOf(key) && slot === 0) { makeBase(key); return; }
        // (The base condition given a number is compared, and the base is to be chosen again.)
        if (key && key === baseCondition()) comparison.setBaseGroup(null);
        const next = [...withSlot(slots(), slot, key)], from = passing;
        // (Pressed before the keys came to rest on it, the one they rested on before it is the one passed by.)
        const passed = !!from && slots()[from.slot] === from.last && (from.last === key || (from.byKeys && settling?.key === key));
        const back = key && slot >= 0 && passed && from.from && from.slot !== slot && !next.includes(from.from) ? from.from : null;
        if (back && from) next[from.slot] = back;
        passing = null;
        const give = (): void => {
            set(next, follow, follow && next[slot] ? slot : 0);
            // (Its track went as the other took its place: compared again, it is shown again, also where the role is given at the figure or the bar.)
            if (back && !follow && !deps.shownFiles().has(subjectOf(back))) deps.setShown([subjectOf(back)], true);
        };
        if (back && from) puttingBack(from.stood, give); else give();
    }
    /** Its number pressed on one that has it already: it was not only passed by. */
    function pin(): void { passing = null; cancel(); }
    function cancel(): void {
        if (settling) clearTimeout(settling.timer);
        settling = null;
    }
    /** What was compared before a change taken back, and which of it was the one compared now. */
    function restore(before: Slots, compared: number): void {
        if (before.join('\n') !== slots().join('\n')) { set(before, true, compared); return; }
        comparison.setCompared(compared);
        deps.changed();
    }
    return {
        set, put, press, pin, cancel, restore,
        /** What is compared now, to be put back by the answer. */
        asNow(): () => void {
            const before = [...slots()], compared = comparison.compared(), stood = stand();
            return () => { puttingBack(stood, () => restore(before, compared)); };
        },
        /**
         * Rows taken out of the list are compared in no place. With the one compared now among them, `next` is compared
         * in its place, or, with that one compared already (or the base), the place is left empty. It is not one passed
         * by: a number given to the next brings back none taken out. (The base stays the base: it was chosen by itself, and is changed in its field.)
         */
        handOver(gone: ReadonlySet<string>, next: LineKey | null, any: boolean): void {
            const before = [...slots()], compared = comparison.compared(), stood = stand(), out = (key: LineKey | null | undefined): boolean => !!key && gone.has(key);
            handed = null;
            if (!before.slice(1).some(out)) return;
            if (out(before[compared])) press(next, any);
            pin();
            if (slots().slice(1).some(out)) set(slots().map((key, slot) => (slot > 0 && out(key) ? null : key)), true);
            handed = { before, compared, after: slots().join('\n'), stood };
        },
        /** They are back in the list: compared as they were, or, with others chosen since, `key` in the place of the one compared now. */
        takeBack(key: LineKey | null): void {
            const was = handed;
            if (was?.after === slots().join('\n')) puttingBack(was.stood, () => restore(was.before, was.compared)); else press(key);
            pin();
            handed = null;
        },
        /** ＋ or ×: the row is one more of what is compared, or no longer one. */
        toggle(key: LineKey): void {
            const row = deps.rowOf(key);
            if (!row) return;
            if (key === baseCondition()) return;
            cancel();
            if (!rowTaken(row, slots(), deps.shownFiles().has(row.filePath))) set(withSlot(slots(), addedSlot(slots()), key), true);
            // (The last slot a recording leaves takes its track off; a track in no slot is only taken off.)
            else if (slots().includes(key)) set(withSlot(slots(), -1, key), true);
            else deps.setShown([row.filePath], false);
        },
        /** One more, and the one compared now; one compared already is that. */
        add(key: LineKey): void {
            const at = slots().indexOf(key), slot = addedSlot(slots());
            if (at > 0) { comparison.setCompared(at); deps.changed(); }
            else if (key !== baseCondition()) set(withSlot(slots(), slot, key), true, slot);
        },
        /** One more of each of these files, by the first of its rows. */
        addAll(filePaths: readonly string[], rows: readonly DatasetRow[]): void {
            const next = [...slots()], wanted = new Set(filePaths);
            for (const row of rows) if (wanted.delete(row.filePath) && !slotsOfFile(next, row.filePath).length) next[addedSlot(next)] = row.key;
            set(next, true);
        },
        /** One more of each of these conditions, or, all of them compared, none of them. */
        toggleConditions(keys: readonly LineKey[]): void {
            const next = [...slots()], missing = keys.filter(key => !next.includes(key) && key !== baseCondition());
            for (const key of missing) next[addedSlot(next)] = key;
            set(missing.length ? next : next.map(own => (own && keys.includes(own) ? null : own)), true);
        },
        makeBase, baseCondition, groupBase,
        /** Another in the place of what is compared in `slot`, and the one compared now. */
        replace(slot: number, key: LineKey): void {
            passing = null;
            if (deps.rowOf(key) && key !== baseCondition() && !slots().includes(key)) set(withSlot(slots(), slot, key), true, slot);
        },
        /** `run` (which compares `key`, the row the keys are on) once the keys have stopped. */
        settle(key: LineKey | null, run: () => void): void {
            cancel();
            settling = { key, run, timer: setTimeout(() => { settling = null; run(); }, KEY_SETTLE_MS) };
        },
        /** Not waiting for it. */
        settleNow(): void {
            const waiting = settling;
            cancel();
            waiting?.run();
        },
    };
}
