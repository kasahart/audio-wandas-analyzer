/** A base group of more recordings than this, or more audio (s), is not scanned for the comparison's pictures until the user asks; nothing else reads more unasked. */
export const LARGE_BASE = 30;
export const LARGE_BASE_S = 30 * 60;
/** The first of `rows` that may be read unasked: at most LARGE_BASE recordings, and no more audio than LARGE_BASE_S. */
export function withinUnasked<T extends { seconds?: number }>(rows: readonly T[]): T[] {
    let seconds = 0;
    const past = rows.slice(0, LARGE_BASE).findIndex(row => (seconds += row.seconds ?? 0) > LARGE_BASE_S);
    return rows.slice(0, past < 0 ? LARGE_BASE : past);
}
