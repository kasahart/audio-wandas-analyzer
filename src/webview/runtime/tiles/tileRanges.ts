/**
 * The time and frequency ranges the tiles are drawn over: the ends typed for all of them, and what an end left
 * blank or a fit of the recordings' lengths makes of them.
 */

/** How the tiles of recordings of other lengths lie in time: from 0 to the longest one's end, or each over its own length. */
export type TileFit = 'together' | 'own';
/** Ends typed for all tiles (null: that end automatic); null: none typed. */
export type TileEnds = readonly [number | null, number | null] | null;

/** The longest of the tiles' recordings (s), from the table's own lengths; null where none is known. */
export function longestOf(tiles: ReadonlyArray<{ seconds?: number }>): number | null {
    let longest: number | null = null;
    for (const row of tiles) if (row.seconds !== undefined && Number.isFinite(row.seconds) && row.seconds > 0 && (longest === null || row.seconds > longest)) longest = row.seconds;
    return longest;
}

/** Ends typed with a blank one: the blank end is the screen's automatic one, so every tile ends at one place (R4). */
export function filledEnds(typed: TileEnds, auto: TileEnds): TileEnds {
    if (!typed) return auto;
    return [typed[0] ?? auto?.[0] ?? null, typed[1] ?? auto?.[1] ?? null];
}

/** Whether ends lie in order (an end left automatic is in order). */
export const inOrder = (ends: TileEnds): boolean => !ends || ends[0] === null || ends[1] === null || ends[1] > ends[0];

/**
 * The time range every tile is drawn over: one typed for all, else from 0 to the longest recording's end (fit
 * together), else none (each its own). A typed range whose blank end no longer lies after the other (the longest
 * recording went) is not drawn: the fit's own range is, until the typed one fits again.
 */
export function tileAcross(fit: TileFit, typed: TileEnds, longest: number | null): TileEnds {
    const whole: TileEnds = longest !== null ? [0, longest] : null;
    const filled = typed ? filledEnds(typed, whole) : null;
    if (filled && inOrder(filled)) return filled;
    return fit === 'together' ? whole : null;
}

/** Ends of a view as typed for all (null where both ends are automatic). */
export const endsOf = (ends: ReadonlyArray<number | null> | undefined): TileEnds => (ends && ends.some(end => end !== null) ? [ends[0] ?? null, ends[1] ?? null] : null);
