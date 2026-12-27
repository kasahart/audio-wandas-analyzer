/**
 * Which recordings the pictures of a folder (its tiles, its table's small pictures) take their one colour range from:
 * those of the list whose pictures are kept. The range itself is the figure service's (python-backend/figures/ranges.py
 * sound_colour), of the extents named here; this module holds their keys and decides only when the pictures move on to
 * a larger set, so that they do not change colour, or are asked for again, with every picture that comes.
 *
 * Every picture is drawn over the set held. It is taken anew when all that is on screen has come (or failed); before
 * that only when four times as many recordings are known (1, 4, 16, …), or a level comes that none held is in. So a
 * picture is drawn a few times however many recordings a folder has, and one already seen again is not drawn anew.
 */
export interface ScaleExtent { key: string; calibrated: boolean; /** The unit and reference its levels are in. */ level: string }

/** The most recordings a range is of: the last ones that came (each is named in every picture's request). */
export const SCALE_MOST = 256;
/** The set grows before the screen is whole only by this much at a time. */
const GROWS_BY = 4;

export interface SharedScale {
    /** A recording's picture came (`id`: the recording and its channel). */
    add(id: string, file: string, extent: ScaleExtent): void;
    /** A recording has no part in the range any more. */
    drop(id: string): void;
    /** The list of recordings may have changed (a filter, a recording left out). */
    listChanged(): void;
    clear(): void;
    /** Takes the set anew where it is time to: `whole` when nothing on screen waits for its picture; `files` the recordings of the list. */
    settle(whole: boolean, files: () => ReadonlySet<string>): void;
    /** The extents every picture is drawn over, in one order. */
    held(): ReadonlyArray<{ key: string; calibrated: boolean }>;
}

export function createSharedScale(): SharedScale {
    const known = new Map<string, { file: string; extent: ScaleExtent }>();
    let held: ScaleExtent[] = [];
    let changed = false;
    return {
        add(id, file, extent) {
            if (known.get(id)?.extent.key === extent.key) return;
            known.delete(id);
            known.set(id, { file, extent });
            while (known.size > SCALE_MOST) known.delete(known.keys().next().value as string);
            changed = true;
        },
        drop(id) { if (known.delete(id)) changed = true; },
        listChanged() { changed = true; },
        clear() { known.clear(); held = []; changed = false; },
        settle(whole, files) {
            if (!changed) return;
            const list = files(), listed = [...known.values()].filter(({ file }) => list.has(file)).map(({ extent }) => extent);
            if (!whole && listed.length < GROWS_BY * held.length && listed.every(extent => held.some(one => one.level === extent.level))) return;
            changed = false;
            held = listed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
        },
        held: () => held.map(({ key, calibrated }) => ({ key, calibrated })),
    };
}
