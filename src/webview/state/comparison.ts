/**
 * What is compared: the one place it is held (docs/figure-design.md 第 8 節). The entry table, the tracks, the
 * comparison, playback and the report read it here and change it here; none keeps a copy. It knows no DOM and draws
 * nothing: who changes it asks for the redraw.
 */

/** Slots 0–3 as row keys (a file, or file#chN for one channel of it): slot 0 is the base, slots 1–3 the rows compared. */
export type Slots = (string | null)[];

export const SLOT_COUNT = 4;

export const emptySlots = (): Slots => Array.from({ length: SLOT_COUNT }, () => null);

/** A stretch of the tracks' shared time axis (s). */
export interface Region { start: number; end: number }

export interface ComparisonState {
    /** The recordings in their roles; slot 0 null: the base is a group's median. */
    readonly slots: () => readonly (string | null)[];
    setSlots(next: readonly (string | null)[]): void;
    /** The group whose median is the base while slot 0 is empty; null: slot 1's group. */
    readonly baseGroup: () => string | null;
    setBaseGroup(name: string | null): void;
    /** Whether the base is the group's median though slot 0 is set (the comparison's B). */
    readonly groupBase: () => boolean;
    setGroupBase(on: boolean): void;
    /** The slot compared now (1–3): the one whose difference, base and spectrogram the comparison shows. */
    readonly compared: () => number;
    setCompared(slot: number): void;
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
    /** The comparison opened: it begins on slot 1, against slot 0 where it is set. */
    opened(): void;
}

export function createComparisonState(): ComparisonState {
    let slots: readonly (string | null)[] = emptySlots();
    let baseGroup: string | null = null;
    let groupBase = false;
    let compared = 1;
    let region: Region | null = null;
    let regionTakenAway: Region | null = null;
    const regionListeners: Array<() => void> = [];
    const tellRegion = (): void => { for (const listener of regionListeners) listener(); };
    return {
        slots: () => slots,
        // (A copy: a caller that goes on with its own list changes nothing here.)
        setSlots(next) { slots = [...next]; },
        baseGroup: () => baseGroup,
        setBaseGroup(name) { baseGroup = name; },
        groupBase: () => groupBase,
        setGroupBase(on) { groupBase = on; },
        compared: () => compared,
        setCompared(slot) { compared = slot; },
        region: () => region,
        setRegion(next) {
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
        opened() { compared = 1; groupBase = false; },
    };
}
