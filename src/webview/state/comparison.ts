/**
 * What is compared: the one place it is held (docs/figure-design.md 第 8 節). The entry table, the tracks, the
 * comparison, playback and the report read it here and change it here; none keeps a copy. It knows no DOM and draws
 * nothing: who changes it asks for the redraw.
 */

/** Slots 0–3 as row keys (a file, or file#chN for one channel of it): slot 0 is the base, slots 1–3 the rows compared. */
export type Slots = (string | null)[];

export const SLOT_COUNT = 4;

export const emptySlots = (): Slots => Array.from({ length: SLOT_COUNT }, () => null);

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
    /** The comparison opened: it begins on slot 1, against slot 0 where it is set. */
    opened(): void;
}

export function createComparisonState(): ComparisonState {
    let slots: readonly (string | null)[] = emptySlots();
    let baseGroup: string | null = null;
    let groupBase = false;
    let compared = 1;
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
        opened() { compared = 1; groupBase = false; },
    };
}
