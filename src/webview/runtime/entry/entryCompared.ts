/**
 * What the entry table compares and shows as tracks, as it is chosen there: ＋ adds a recording to the tracks, × takes
 * it off, a press beside the tracks shows it for a look, and its number (0 the base, 1–3, or compared without one) is given by hand,
 * by its cells or its key (docs/design-spec.md D11). Nothing is given a number by itself. The slots themselves are held
 * in state/comparison.ts; what is compared is always shown as a track, and one that loses its number stays one.
 */
import { ALL_BASE, conditionKey, conditionOf, setOf, subjectOf } from '../../../shared/dataset/conditions';
import { lineKey, type DatasetRow, type GroupId, type LineKey } from '../../../shared/dataset/datasetTable';
import type { ComparisonState, Slots } from '../../state/comparison';
import { addedSlot, slotFiles, slotsOfFile, withoutFile, withSlot } from '../common/entrySlots';
import { OTHER_CELL } from '../common/roleCells';
import type { TracksStand } from '../common/types';
import { rowTaken } from './entryTableHtml';

export interface EntryComparedDeps {
    comparison: Pick<ComparisonState, 'changing' | 'quietly' | 'slots' | 'setSlots' | 'compared' | 'setCompared' | 'groupBase' | 'setGroupBase' | 'baseGroup' | 'baseOwn' | 'setBaseGroup'>;
    saveSlots(slots: Slots): void;
    /** The files shown as tracks now, and what shows or takes off some. */
    shownFiles(): ReadonlySet<string>;
    setShown(filePaths: readonly string[], shown: boolean): void;
    /** Shows a recording for a look beside the tracks, in the place of the one before. */
    look?: ((this: void, filePath: string) => void) | undefined;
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

export function createEntryCompared(deps: EntryComparedDeps) {
    const { comparison, stand = () => ({ files: [], offsets: [] }), puttingBack = (_stood, run) => { run(); } } = deps, { slots } = comparison;
    /** What was compared and shown before rows were taken out of the list and after it, to be taken back. */
    let handed: { before: Slots; compared: number; after: string; off: string[]; stood: TracksStand } | null = null;
    /** How the comparison stood before each change that asked for recordings that are no tracks yet (`files`): with one of them not added, it stands so again. */
    interface Stood { slots: Slots; compared: number; groupBase: boolean; baseGroup: string | null; baseOwn: boolean }
    let asked: Array<{ was: Stood; files: string[]; after: Stood }> = [], noting = false;
    const stood = (): Stood => ({ slots: [...slots()], compared: comparison.compared(), groupBase: comparison.groupBase(), baseGroup: comparison.baseGroup(), baseOwn: comparison.baseOwn() });
    /** What was asked for while every track was taken, until the host adds all it is asked for: with the place it was to have (from OTHER_CELL on: none of its own; null: a track alone). */
    let waiting: Array<{ key: LineKey; slot: number | null }> = [];
    const filesWaiting = (): string[] => [...new Set(waiting.map(({ key }) => subjectOf(key)))];
    const slotsNow = (): string => slots().join('\n');
    /** A change of what is compared, kept until the recordings it asks for are tracks, or are not added (`notAdded`). `key`: what is given a place by it; null: whatever comes into one. */
    function noted<T>(key: LineKey | null, change: () => T): T {
        if (noting) return change();
        const was = stood(), waited = new Set(asked.flatMap(({ files }) => files)), there = new Set([...deps.shownFiles()].filter(file => !waited.has(file)));
        noting = true;
        try { return change(); } finally {
            noting = false;
            const placed = key === null ? slotFiles(slots()).filter(file => !slotFiles(was.slots).includes(file)) : slotFiles([key]);
            const files = placed.filter((file): file is string => file !== null && !there.has(file));
            // (Where the host says nothing of what it did not add, VS Code, only the last are kept.)
            if (files.length && was.slots.join('\n') !== slotsNow()) asked = [...asked.slice(-7), { was, files, after: stood() }];
        }
    }
    /** Back to how it stood before a change; what was chosen since (`since`: the one compared now, the median as the base, the group that is the base) stays. `slots`: what the roles hold then. */
    function standAgain({ was, after }: { was: Stood; after: Stood }, since: Partial<Record<keyof Stood, boolean>>, slots = was.slots): void {
        const now = stood();
        if (now.compared !== after.compared) since.compared = true;
        if (now.groupBase !== after.groupBase) since.groupBase = true;
        if (now.baseGroup !== after.baseGroup || now.baseOwn !== after.baseOwn) since.baseGroup = true;
        const own = (field: keyof Stood): Stood => (since[field] ? now : was), group = own('baseGroup');
        comparison.setGroupBase(own('groupBase').groupBase);
        comparison.setBaseGroup(group.baseGroup, group.baseOwn);
        comparison.setSlots(slots);
        comparison.setCompared(own('compared').compared);
    }
    /**
     * The host is done with what was asked for, and did not add these files: none of them is compared, and a place one of them
     * took is its recording's again, as is the base. `full`: those of them for which no track was left. No edit of the user's: ↶ would only ask for them again.
     */
    function notAdded(files: readonly string[], full: readonly string[] = []): void {
        // (Each place it was given: two channels of one recording can be compared with one another.)
        for (const file of full) {
            const places = slots().flatMap((key, at) => (key && subjectOf(key) === file ? [{ key, slot: Math.min(at, OTHER_CELL) }] : []));
            for (const { key, slot } of places) waiting = [...waiting.filter(other => other.key !== key && (slot === OTHER_CELL || other.slot !== slot) && (other.slot !== null || subjectOf(other.key) !== file)), { key, slot }];
            if (!places.length && !filesWaiting().includes(file)) waiting = [...waiting, { key: lineKey(file), slot: null }];
        }
        // (What came in of the others waits no longer, nor does anything once all that was asked for is there.)
        waiting = files.length ? waiting.filter(({ key }) => files.includes(subjectOf(key)) || !deps.shownFiles().has(subjectOf(key))) : [];
        const isOut = (key: LineKey | null | undefined): boolean => !!key && files.includes(subjectOf(key)), before = slotsNow(), requests = asked, since = {};
        asked = [];
        if (!slots().some(isOut)) return;
        comparison.quietly(() => {
            for (let last = requests.at(-1); last && last.after.slots.join('\n') === slotsNow() && last.files.every(file => files.includes(file)); last = requests.at(-1)) { standAgain(last, since); requests.pop(); }
            // (Something else was changed since: each place by itself, where the one that had it has no other by now.)
            // (From the last: the ones without a number close up as one goes.)
            for (let slot = slots().length - 1; slot >= 0; slot -= 1) {
                if (!isOut(slots()[slot])) continue;
                const had = requests.filter(({ was, files: of }) => of.some(file => files.includes(file)) && !isOut(was.slots[slot])).at(-1)?.was.slots[slot] ?? null;
                comparison.setSlots(slots().map((own, at) => (at === slot ? (had && !slots().includes(had) ? had : null) : own)));
            }
            // (What the presses changed beside the places, the base from a median to a recording, goes back with them.)
            for (const last of requests.reverse()) if (last.files.every(file => files.includes(file))) standAgain(last, since, [...slots()]);
        });
        if (slotsNow() === before) return;
        deps.saveSlots([...slots()]);
        deps.changed();
    }
    /** Files that are no tracks yet are, or tracks are taken off. */
    function show(filePaths: readonly (string | null)[], on: boolean): void {
        const shown = deps.shownFiles(), files = [...new Set(filePaths)].filter((file): file is string => file !== null && shown.has(file) !== on);
        if (!files.length) return;
        comparison.changing();
        deps.setShown(files, on);
    }
    /** New slots, kept for the next session; what comes into one is shown as a track. `now`: the slot compared now, else as it was. The comparison open follows, and stays open. */
    const set = (next: Slots, now = 0): void => { noted(null, () => { change(next, now); }); };
    function change(next: Slots, now: number): void {
        const before = slotFiles(slots());
        comparison.setSlots(next);
        // (A recording took the base's place and the condition that was it is compared by now: with that recording gone, or Compare set to a group's base, the base is chosen again.)
        const base = groupBase();
        if (base !== null && slots().includes(base)) comparison.setBaseGroup(null);
        if (now > 0 && slots()[now]) comparison.setCompared(now);
        deps.saveSlots([...slots()]);
        show(slotFiles(slots()).filter(file => !before.includes(file)), true);
        deps.changed();
    }
    /** The condition or the set that is the base of what is measured against a group, by its key; and that is the base now. */
    function groupBase(): LineKey | null {
        const group = deps.listed(), name = comparison.baseGroup();
        if (name === null || name === ALL_BASE) return null;
        if (setOf(name) !== null) return lineKey(name);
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
        set(slots().map((own, slot) => (slot === 0 ? (group ? null : key) : own === key ? before : own)));
    }
    /** The slot a row is compared in, or any row of its recording (`any`: a tile stands for all of them). */
    const comparedAt = (row: DatasetRow, any: boolean): number => slots().findIndex((own, slot) => slot > 0 && (own === row.key || (any && own !== null && subjectOf(own) === row.filePath)));
    /**
     * A row pressed: one that is compared is the one compared now. `beside`, in the list beside the tracks: one that is
     * no track is shown there for a look, or (`keep`) becomes one, without a number; the others stay. A condition is no track.
     */
    function press(key: LineKey | null, any = false, beside: false | 'look' | 'keep' = false): 'added' | 'looked' | 'there' | 'compared' | 'chosen' {
        const row = deps.rowOf(key);
        if (!row) return 'chosen';
        const at = comparedAt(row, any), there = deps.shownFiles().has(row.filePath);
        if (at > 0) { comparison.setCompared(at); deps.changed(); }
        if (beside && conditionOf(row.key) === null) {
            if (there) return 'there';
            if (beside === 'look') { deps.look?.(row.filePath); return 'looked'; }
            show([row.filePath], true);
            return 'added';
        }
        return at > 0 ? 'compared' : 'chosen';
    }
    /**
     * A row's number given by hand (`slot` 0 the base, 1–3, or from OTHER_CELL on compared without one): out of any
     * other, and the one that had it keeps its track. A number it has already is taken off, but the base's, which
     * another recording takes. Null: no recording has that role.
     */
    const put = (slot: number, key: LineKey | null): 'given' | 'taken' | 'base' => noted(key, () => give(slot, key));
    function give(slot: number, key: LineKey | null): 'given' | 'taken' | 'base' {
        if (key === null) { set(slots().map((own, at) => (at === slot ? null : own))); return 'taken'; }
        const at = slots().indexOf(key);
        if (slot === 0) {
            if (at === 0 || key === baseCondition()) return 'base';
            makeBase(key);
            return 'given';
        }
        if (slot < 0 || at === slot || (slot >= OTHER_CELL && at >= OTHER_CELL)) { set(withSlot(slots(), -1, key)); return 'taken'; }
        // (The base condition given a number is compared, and the base is to be chosen again.)
        if (key === baseCondition()) comparison.setBaseGroup(null);
        const to = slot >= OTHER_CELL ? slots().length : slot;
        set(withSlot(slots(), to, key), to);
        return 'given';
    }
    /** The tracks that are compared in no place, in their order. */
    const loose = (): string[] => stand().files.filter(file => deps.shownFiles().has(file) && !slotsOfFile(slots(), file).length);
    /** The tracks without a number go, and what was waiting for one comes, as many as there is room for, each in the place it was asked for. */
    function makeRoom(): number {
        const gone = loose(), files = filesWaiting().slice(0, gone.length), coming = waiting.filter(({ key }) => files.includes(subjectOf(key)));
        waiting = [];
        show(gone, false);
        for (const { key, slot } of coming) if (slot === null) show([subjectOf(key)], true); else put(slot, key);
        return gone.length;
    }
    /** What was compared, and which of it was the one compared now. */
    function restore(before: Slots, compared: number): void {
        if (before.join('\n') !== slots().join('\n')) { set(before, compared); return; }
        comparison.setCompared(compared);
        deps.changed();
    }
    /** A recording off the tracks, and compared in no place. */
    function takeOff(row: DatasetRow): void {
        if (slotsOfFile(slots(), row.filePath).length) set(withoutFile(slots(), row.filePath));
        show([row.filePath], false);
    }
    return {
        set, put, press, restore, notAdded,
        /** The list is gone through beside the tracks: the recording rested on is shown for a look, where it is no track. */
        restOn(key: LineKey | null): boolean {
            const row = deps.rowOf(key);
            if (!row || conditionOf(row.key) !== null || deps.shownFiles().has(row.filePath)) return false;
            deps.look?.(row.filePath);
            return true;
        },
        /** What is compared and shown now, to be put back by the answer. */
        asNow(): () => void {
            const before = [...slots()], compared = comparison.compared(), stood = stand();
            return () => {
                puttingBack(stood, () => { restore(before, compared); show(stood.files, true); });
                show([...deps.shownFiles()].filter(file => !stood.files.includes(file)), false);
            };
        },
        /**
         * Rows taken out of the list are compared in no place, and a recording with none left there (`files`) is no
         * track. None takes their place. (The base stays the base: it was chosen by itself, and is changed in its field.)
         */
        handOver(gone: ReadonlySet<string>, files: readonly string[]): void {
            const before = [...slots()], compared = comparison.compared(), stood = stand(), out = (key: LineKey | null | undefined): boolean => !!key && gone.has(key);
            const base = slotFiles(before)[0], off = files.filter(file => file !== base && deps.shownFiles().has(file));
            handed = null;
            if (!before.slice(1).some(out) && !off.length) return;
            if (before.slice(1).some(out)) set(slots().map((key, slot) => (slot > 0 && out(key) ? null : key)));
            show(off, false);
            handed = { before, compared, after: slots().join('\n'), off, stood };
        },
        /** They are back in the list: compared and shown as they were, or, with others compared since, tracks without a number. */
        takeBack(): void {
            const was = handed;
            handed = null;
            if (was) puttingBack(was.stood, () => { if (was.after === slots().join('\n')) restore(was.before, was.compared); show(was.off, true); });
        },
        /** ＋ or ×: the recording is a track, or no longer one (and compared in no place). A condition is compared, without a number, or not. */
        toggle(key: LineKey): void {
            const row = deps.rowOf(key);
            if (!row || key === baseCondition()) return;
            if (conditionOf(key)) { if (slots().includes(key)) set(withSlot(slots(), -1, key)); else put(OTHER_CELL, key); return; }
            if (rowTaken(row, slots(), deps.shownFiles().has(row.filePath))) takeOff(row); else show([row.filePath], true);
        },
        /** One more, and the one compared now; one compared already is that. */
        add(key: LineKey): void {
            const at = slots().indexOf(key), slot = addedSlot(slots());
            if (at > 0) { comparison.setCompared(at); deps.changed(); }
            else if (key !== baseCondition()) set(withSlot(slots(), slot, key), slot);
        },
        /** Each of these files is a track, without a number. */
        addAll(filePaths: readonly string[]): void { show(filePaths, true); },
        loose, makeRoom,
        /** The recordings that wait for a track, as many as the tracks without a number would leave room for. */
        waiting: (): string[] => filesWaiting().slice(0, loose().length),
        /** These are no tracks any more; they are compared in no place. */
        drop(filePaths: readonly string[]): void { show(filePaths, false); },
        /** One more of each of these conditions, or, all of them compared, none of them. */
        toggleConditions(keys: readonly LineKey[]): void {
            const next = [...slots()], missing = keys.filter(key => !next.includes(key) && key !== baseCondition());
            set(missing.length ? [...next, ...missing] : next.map(own => (own && keys.includes(own) ? null : own)));
        },
        makeBase: (key: LineKey): void => { noted(key, () => { makeBase(key); }); }, baseCondition, groupBase,
        /** Another in the place of what is compared in `slot`, and the one compared now. */
        replace(slot: number, key: LineKey): void {
            if (deps.rowOf(key) && key !== baseCondition() && !slots().includes(key)) set(withSlot(slots(), slot, key), slot);
        },
    };
}

/** How long ↑ or ↓ rests on a recording before it is shown for a look: the ones gone past are not read. */
const REST_MS = 200;
/** What the keys rest on, told once they have rested. */
export function createRest(rested: (key: LineKey) => void): { on(key: LineKey): void; stop(): void } {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = (): void => { clearTimeout(timer); };
    return { stop, on(key) { stop(); timer = setTimeout(() => { rested(key); }, REST_MS); } };
}
