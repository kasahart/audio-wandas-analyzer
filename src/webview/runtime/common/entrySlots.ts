/**
 * The entry table's slots as row keys (a file, or file#chN for one channel of it): slot 0 is the base (null: a
 * group's median), slots 1–3 the rows compared with a number, the rest those compared without one. A file's role (its
 * number and colour) is read compared slots first, then the base; one without a number has none.
 */
import { fileOfKey, lineKey, rowKey, type LineKey } from '../../../shared/dataset/datasetTable';
import { isCondition, subjectOf } from '../../../shared/dataset/conditions';
import { ownColor, ROLE_COLORS } from '../../../shared/gui/roleColors';
import { hasNumber } from '../../../shared/gui/roleNames';
import { emptySlots, SLOT_COUNT, type Slots } from '../../state/comparison';
import { LARGE_BASE } from './unaskedLimit';

export const ROLE_ORDER = [1, 2, 3, 0] as const;

/** The file of each slot (a condition is no file, and no track). */
export const slotFiles = (slots: readonly (LineKey | null)[]): (string | null)[] => slots.map(key => (key && !isCondition(key) ? fileOfKey(key) : null));

/** Puts `key` in `slot`, out of any other; the key already there takes it out. A negative slot only takes it out. */
export function withSlot(slots: readonly (LineKey | null)[], slot: number, key: LineKey | null): Slots {
    const next = slots.map(item => (item === key ? null : item));
    if (slot >= 0) next[slot] = slots[slot] === key ? null : key;
    return next;
}

/** Every slot that holds a row of `filePath` emptied. */
export const withoutFile = (slots: readonly (LineKey | null)[], filePath: string): Slots => slots.map(key => (key && subjectOf(key) === filePath ? null : key));

/** The slots that hold a row of `filePath`, in slot order. */
export const slotsOfFile = (slots: readonly (LineKey | null)[], filePath: string): number[] => slots.flatMap((key, slot) => (key && subjectOf(key) === filePath ? [slot] : []));

/** The slot that gives `filePath` its role (compared slots first, then the base), if any. */
export function roleSlot(slots: readonly (LineKey | null)[], filePath: string): number | undefined {
    return ROLE_ORDER.find(slot => { const key = slots[slot]; return !!key && subjectOf(key) === filePath; });
}

/**
 * The colour a recording is drawn in beside the table, as the comparison draws it (R5): its role's, else its track's
 * own colour, else (a file not shown as a track) the first own colour.
 */
export function recordingColor(slots: readonly (LineKey | null)[], filePath: string, trackColor: string | undefined): string {
    const role = roleSlot(slots, filePath);
    // (A condition is no track: one without a number has the own colour of its place among those, from the last: the tracks take them from the first.)
    if (role === undefined && isCondition(filePath)) return ownColor(-1 - Math.max(0, slots.indexOf(lineKey(filePath)) - SLOT_COUNT));
    return (role !== undefined ? ROLE_COLORS[role] : undefined) ?? trackColor ?? ownColor(0);
}

/** The row key in the slot that gives `filePath` its role. */
export function roleKey(slots: readonly (LineKey | null)[], filePath: string): LineKey | undefined {
    const slot = roleSlot(slots, filePath);
    return slot === undefined ? undefined : slots[slot] ?? undefined;
}

/** The slot whose comparison shows a recording: the row `line`'s, else the one compared now where it is of it, else its first. */
export function slotShowing(slots: readonly (LineKey | null)[], filePath: string, line: string | undefined, compared: number): number | undefined {
    const at = slotsOfFile(slots, filePath).filter(slot => slot > 0);
    return at.find(slot => slots[slot] === line) ?? at.find(slot => slot === compared) ?? at[0];
}

/** The slot that holds a line's own row, and its role: that slot where it has a number and a colour of its own. */
export const slotOfLine = (slots: readonly (LineKey | null)[], line: string): number | undefined => { const at = slots.indexOf(lineKey(line)); return at < 0 ? undefined : at; };
export const roleOfLine = (slots: readonly (LineKey | null)[], line: string): number | undefined => { const at = slotOfLine(slots, line); return at !== undefined && hasNumber(at) ? at : undefined; };

/** The rows compared, with a number or without. */
export const comparedKeys = (slots: readonly (LineKey | null)[]): LineKey[] => slots.slice(1).filter((key): key is LineKey => !!key);

/** Where one more is compared: the first empty numbered slot, else after all of them. */
export const addedSlot = (slots: readonly (LineKey | null)[]): number => [1, 2, 3].find(slot => !slots[slot]) ?? slots.length;

/**
 * Slots kept from before (a saved state, a stored session): a key whose file is not listed any more is dropped. They
 * are read as tracks at once, so of more than may be read unasked only the numbered ones come back.
 */
export function restoredSlots(saved: readonly unknown[], listed: (filePath: string) => boolean): Slots {
    const kept = (key: unknown): LineKey | null => (typeof key === 'string' && (isCondition(key) || listed(fileOfKey(key))) ? lineKey(key) : null);
    const numbered = emptySlots().map((_, slot) => kept(saved[slot]));
    const more = saved.slice(numbered.length).map(kept).filter((key): key is LineKey => key !== null && !numbered.includes(key));
    return more.length + numbered.length > LARGE_BASE ? numbered : [...numbered, ...new Set(more)];
}

const slashed = (path: string): string => path.replaceAll('\\', '/');

/**
 * The slots that may come back at open: any listed one, or, where a sample set just opened as `folder`, only its own.
 * Those of the set opened before it would show their recordings as tracks beside the new set's.
 */
export function slotsOfFolder(): { folder: string | null; back(kept: Readonly<Slots>): Slots } {
    return {
        folder: null,
        back(kept) {
            if (this.folder === null) return [...kept];
            // Windows paths come with "\\" in VS Code.
            const inside = `${slashed(this.folder)}/`;
            return restoredSlots(kept, path => slashed(path).startsWith(inside));
        },
    };
}

/**
 * The tracks a change of slots shows and takes off: a file that comes into a slot is shown, one that leaves every
 * slot is taken off (once per slot it comes into or left, as the slots say it).
 */
export function trackChanges(before: readonly (string | null)[], after: readonly (string | null)[]): { show: string[]; hide: string[] } {
    return {
        show: after.filter((path): path is string => !!path && !before.includes(path)),
        hide: before.filter((path): path is string => !!path && !after.includes(path)),
    };
}

/**
 * Where a key taken of a file goes once the file's channel count is known (`channels`: by file, absent until its
 * header is read): itself while it is a row, or while the file has no rows to go to; the file's ch 1 row under its
 * other spelling (a file of one channel is keyed by its path, of more by `#ch1`); null when the file is read and
 * no longer has that channel (rewritten with fewer): the channel is gone, and no other stands for it.
 */
export function settledKey(key: LineKey, keys: { has(key: string): boolean }, channels: ReadonlyMap<string, number>): LineKey | null {
    if (keys.has(key) || isCondition(key)) return key;
    const file = fileOfKey(key);
    if (!channels.has(file)) return key;
    const first = keys.has(file) ? lineKey(file) : keys.has(rowKey(file, 1, 2)) ? rowKey(file, 1, 2) : null;
    if (first === null) return key;
    return key === file || key === rowKey(file, 1, 2) ? first : null;
}
