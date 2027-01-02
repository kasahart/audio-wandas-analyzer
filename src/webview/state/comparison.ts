/**
 * What is compared: the one place it is held (docs/figure-design.md 第 8 節). The entry table, the tracks, the
 * comparison, playback and the report read it here and change it here; none keeps a copy. It knows no DOM and draws
 * nothing: who changes it asks for the redraw.
 */

import type { LineKey } from '../../shared/dataset/datasetTable';

/**
 * Row keys (a file, or file#chN for one channel of it) and, compared, conditions' keys (shared/dataset/conditions.ts): slot 0 is the base, the rest the rows compared. Slots 1–3 have
 * a number and may be empty; what is compared beyond them follows, each with no number and none of them empty.
 */
export type Slots = (LineKey | null)[];

/** Those with a number: 0–3. */
export const SLOT_COUNT = 4;

export const emptySlots = (): Slots => Array.from({ length: SLOT_COUNT }, () => null);

/** The slots with no empty place after the numbered ones. */
const closedUp = (slots: readonly (LineKey | null)[]): Slots => slots.filter((key, slot) => slot < SLOT_COUNT || !!key);

/** Which of the new slots is compared now: the same row wherever it went, else what took its place, else the first compared. */
function followedSlot(before: readonly (LineKey | null)[], compared: number, after: readonly (LineKey | null)[]): number {
    const row = before[compared], at = row ? after.indexOf(row, 1) : -1;
    if (at > 0) return at;
    if (after[compared]) return compared;
    return Math.max(1, after.findIndex((key, slot) => slot > 0 && !!key));
}

/** A stretch of the tracks' shared time axis (s). */
export interface Region { start: number; end: number }

export interface ComparisonState {
    /** The recordings in their roles; slot 0 null: the base is a group's median. */
    readonly slots: () => readonly (LineKey | null)[];
    /** The one compared now stays it through the change, while it is still compared. */
    setSlots(next: readonly (LineKey | null)[]): void;
    /** The group (by its name, or a set the user made by its key) whose median is the base while slot 0 is empty; null: slot 1's group, or none chosen yet (`baseOwn`). */
    readonly baseGroup: () => string | null;
    /** Whether slot 1's own group was chosen as the base (`baseGroup` null): while conditions are listed none is taken unasked. */
    readonly baseOwn: () => boolean;
    setBaseGroup(name: string | null, own?: boolean): void;
    /** Whether the base is the group's median though slot 0 is set (the comparison's B). */
    readonly groupBase: () => boolean;
    setGroupBase(on: boolean): void;
    /** The slot compared now (from 1), the current one: the one whose difference, base and spectrogram the comparison shows. */
    readonly compared: () => number;
    setCompared(slot: number): void;
    /**
     * Which recordings are compared, and which two of them are read against each other, whichever is the base: another
     * one once another recording or group is chosen, the same one where the two change places.
     */
    readonly pair: () => string;
    /** Told after each change that makes `pair` another, the user's or not. A gesture can make it several on its way. */
    onPair(listener: () => void): void;
    /**
     * The app's one region (docs/display-rules/R06.md, 区間は一つ), in seconds of the tracks' shared time axis; null: the
     * whole recordings. It is the frame's width in Tracks, the region chip in Compare, what plays, what is computed and
     * what is written out.
     */
    readonly region: () => Region | null;
    /** The region set, or taken away (null), whichever screen it is done on. */
    setRegion(next: Region | null): void;
    /** The region last taken away (a press outside the frame, ×, Play through): Repeat brings it back. */
    readonly regionTakenAway: () => Region | null;
    /** No region, and none to bring back: the recordings it was of are gone. */
    forgetRegion(): void;
    /** Told each time the region is set, to the same one too, or taken away. */
    onRegionSet(listener: () => void): void;
    /** The comparison opened: against slot 0 where it is set, on the one compared now. */
    opened(): void;
    /**
     * What is compared, or how (a band, a time offset, a recording left out of the list), is about to change by the
     * user's hand: ↶ takes it back (compare/comparedEdits.ts). The slots, the base and the region tell it themselves.
     * `goingOn`: a drag that is not let go yet.
     */
    changing(goingOn?: boolean): void;
    /** What `run` changes is not the user's edit: a folder opened, its session back, ↶ itself. */
    quietly<T>(run: () => T): T;
    /** Told before each change made by the user's hand. */
    onChanging(listener: (goingOn: boolean) => void): void;
}

export function createComparisonState(): ComparisonState {
    let slots: readonly (LineKey | null)[] = emptySlots();
    let baseGroup: string | null = null;
    let baseOwn = false;
    let groupBase = false;
    let compared = 1;
    let region: Region | null = null;
    let regionTakenAway: Region | null = null;
    const regionListeners: Array<() => void> = [];
    const changeListeners: Array<(goingOn: boolean) => void> = [];
    let quiet = 0;
    const changing = (goingOn = false): void => { if (!quiet) for (const listener of changeListeners) listener(goingOn); };
    const pair = (): string => {
        const group = groupBase || !slots[0] ? JSON.stringify([baseGroup, baseOwn]) : null;
        return JSON.stringify([slots.filter(Boolean).sort(), group, [group === null ? slots[0] : null, slots[compared] ?? null].sort()]);
    };
    const pairListeners: Array<() => void> = [];
    function repairing(change: () => void): void {
        const before = pair();
        change();
        if (pair() !== before) for (const listener of pairListeners) listener();
    }
    const tellRegion = (): void => { for (const listener of regionListeners) listener(); };
    return {
        slots: () => slots,
        // (A copy: a caller that goes on with its own list changes nothing here.)
        setSlots(next) {
            const before = slots, after = closedUp(next);
            if (after.join('\n') !== before.join('\n')) changing();
            repairing(() => {
                slots = after;
                compared = followedSlot(before, compared, slots);
            });
        },
        baseGroup: () => baseGroup,
        baseOwn: () => baseOwn,
        setBaseGroup(name, own = false) {
            const next = own && name === null;
            if (name !== baseGroup || next !== baseOwn) changing();
            repairing(() => { baseGroup = name; baseOwn = next; });
        },
        groupBase: () => groupBase,
        setGroupBase(on) { if (on !== groupBase) changing(); repairing(() => { groupBase = on; }); },
        compared: () => compared,
        // (Told as a change, though alone it is no edit: what goes with the recording compared, a band read on it, comes back with it.)
        setCompared(slot) { if (slot !== compared) changing(); repairing(() => { compared = slot; }); },
        pair,
        onPair(listener) { pairListeners.push(listener); },
        region: () => region,
        setRegion(next) {
            if (next?.start !== region?.start || next?.end !== region?.end) changing();
            if (!next && region) regionTakenAway = region;
            region = next;
            tellRegion();
        },
        regionTakenAway: () => regionTakenAway,
        forgetRegion() {
            region = null;
            regionTakenAway = null;
            tellRegion();
        },
        onRegionSet(listener) { regionListeners.push(listener); },
        opened() { repairing(() => { groupBase = false; }); },
        changing,
        quietly(run) {
            quiet += 1;
            try { return run(); } finally { quiet -= 1; }
        },
        onChanging(listener) { changeListeners.push(listener); },
    };
}
