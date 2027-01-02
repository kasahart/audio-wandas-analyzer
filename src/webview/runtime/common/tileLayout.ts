/**
 * How the tiles lie in their room: their sizes, the lines and headings, and where each tile is. Plain arithmetic of the
 * layout; the tile view draws by it and the arrangements' travel finds the tiles' places with it.
 */

/**
 * A tile of the usual (medium) size where it is smallest: its picture, its caption's line and the line of its tools under it (CSS px; one line for both from `oneLine` wide on), the
 * room between tiles, the frequency axis left of a row, and a group's heading line above its rows.
 */
export const TILE = { width: 192, height: 111, caption: 20, tools: 28, gap: 8, axis: 56, head: 24, oneLine: 400, compact: 232 } as const;
export interface TileSize { width: number; height: number }
/** Whether a tile's tools, name and value share one line under its picture; and whether the cells of its number are narrower, to fit. */
export const tileOneLine = (size: TileSize): boolean => size.width >= TILE.oneLine;
export const tileCompact = (size: TileSize): boolean => size.width < TILE.compact;
/**
 * A size to choose: the least a picture has (`width`, `height`), about how many lie across a wide window (`across`),
 * and the width over which one more is put beside them (`most`). The tiles of a line share its whole width (tileLayout).
 */
export interface TileChoice extends TileSize { across: number; most: number }
/** The sizes a tile can have: small to look over many, large to look into one (the same picture, drawn over more room). */
export const TILE_SIZES = {
    small: { width: 152, height: 74, across: 7, most: 182 }, medium: { width: TILE.width, height: TILE.height, across: 4, most: 340 }, large: { width: 270, height: 165, across: 2, most: 700 },
} as const satisfies Record<string, TileChoice>;
export type TileSizeName = keyof typeof TILE_SIZES;
/** A picture wider than about 1.7 times its height grows in height with its width. */
const TILE_RATIO = 0.58;

/** Tiles that lie together under a heading: so many, in the tiles' order. */
export interface TileSection { label: string; count: number }
/**
 * How the tiles lie in a room `width` wide: `columns` a line, each picture of `size`; each line of tiles with its top, its first tile and how many it holds; each
 * heading with its top. Without sections the lines follow each other; with sections each begins a line of its own
 * under its heading.
 */
export interface TileLayout {
    width: number; columns: number; rows: number; rowHeight: number; height: number; size: TileSize;
    lines: ReadonlyArray<{ top: number; first: number; count: number }>;
    heads: ReadonlyArray<{ top: number; label: string; count: number }>;
}

/**
 * How `count` tiles of a chosen size lie in a room `width` wide: they share the line's whole width, so none of it is
 * left empty at the right. With `sections` (whose counts add up to `count`), a section begins a new line under its heading.
 */
export function tileLayout(width: number, count: number, choice: TileChoice = TILE_SIZES.medium, sections: readonly TileSection[] | null = null): TileLayout {
    const line = width - TILE.axis + TILE.gap;
    const fit = (picture: number): number => Math.floor(line / (picture + TILE.gap));
    const columns = Math.max(1, Math.min(fit(choice.width), Math.max(choice.across, fit(choice.most))));
    const across = Math.max(choice.width, Math.floor(line / columns) - TILE.gap);
    const size: TileSize = { width: across, height: Math.max(choice.height, Math.round(across * TILE_RATIO)) };
    const rowHeight = size.height + (tileOneLine(size) ? 0 : TILE.caption) + TILE.tools + TILE.gap;
    const lines: Array<{ top: number; first: number; count: number }> = [];
    const heads: Array<{ top: number; label: string; count: number }> = [];
    let top = 0;
    let first = 0;
    for (const section of sections ?? [{ label: '', count }]) {
        if (sections) { heads.push({ top, label: section.label, count: section.count }); top += TILE.head; }
        for (let done = 0; done < section.count; done += columns) {
            lines.push({ top, first: first + done, count: Math.min(columns, section.count - done) });
            top += rowHeight;
        }
        first += section.count;
    }
    return { width, columns, rows: lines.length, rowHeight, height: top, size, lines, heads };
}

/** The line tile `index` lies in (-1: none). */
function lineOf(index: number, layout: TileLayout): number {
    let low = 0;
    let high = layout.lines.length - 1;
    while (low <= high) {
        const middle = (low + high) >> 1;
        const line = layout.lines[middle];
        if (index < line.first) high = middle - 1; else if (index >= line.first + line.count) low = middle + 1; else return middle;
    }
    return -1;
}

/** The tiles on screen for a scroll position (first, and one past the last): whole lines, none beyond the screen. A height not known yet counts as 600 px. */
export function tileWindow(scrollTop: number, clientHeight: number, count: number, layout: TileLayout): { first: number; last: number } {
    const bottom = scrollTop + (clientHeight || 600);
    const seen = layout.lines.filter(line => line.top + layout.rowHeight > scrollTop && line.top < bottom);
    if (!seen.length) return { first: count, last: count };
    const end = seen[seen.length - 1];
    return { first: seen[0].first, last: end.first + end.count };
}

/** The headings on screen for a scroll position. */
export function tileHeads(scrollTop: number, clientHeight: number, layout: TileLayout): TileLayout['heads'] {
    const bottom = scrollTop + (clientHeight || 600);
    return layout.heads.filter(head => head.top + TILE.head > scrollTop && head.top < bottom);
}

/** Where tile `index` lies (CSS px): the first of a line has the frequency axis's room at its left. */
export function tilePlace(index: number, layout: TileLayout): { left: number; top: number; width: number; axis: number } {
    const line = layout.lines[lineOf(index, layout)];
    const column = line ? index - line.first : 0;
    const axis = column === 0 ? TILE.axis : 0;
    return { left: column === 0 ? 0 : TILE.axis + column * (layout.size.width + TILE.gap), top: line?.top ?? 0, width: axis + layout.size.width, axis };
}

/**
 * The scroll position that brings tile `index`'s line wholly on screen by the least scroll (the position it has, if
 * the line is there already). The first line of a group comes with the group's heading.
 */
export function tileFollow(index: number, scrollTop: number, clientHeight: number, layout: TileLayout): number {
    const line = layout.lines[lineOf(index, layout)];
    if (!line) return scrollTop;
    const headed = layout.heads.some(head => head.top + TILE.head === line.top);
    const top = headed ? line.top - TILE.head : line.top;
    const bottom = line.top + layout.rowHeight;
    const height = clientHeight || 600;
    // A room lower than a line shows the line's top (never its lower part alone).
    if (top < scrollTop || bottom - top >= height) return top;
    if (bottom > scrollTop + height) return bottom - height;
    return scrollTop;
}

/** The tile above (`step` -1) or under (+1) tile `index`: the one at its place in the line there, or that line's last; null where no line is. */
export function tileBeside(index: number, step: -1 | 1, layout: TileLayout): number | null {
    const at = lineOf(index, layout);
    const to = layout.lines[at + step];
    if (at < 0 || !to) return null;
    return to.first + Math.min(index - layout.lines[at].first, to.count - 1);
}

/** The height of a picture in the larger view (CSS px), under its caption and over its time axis. */
export const LARGE_HEIGHT = 200;
/** In a narrow panel the larger view's pictures lie one over the other, lower. */
export const LARGE_STACKED_HEIGHT = 130;
/** The narrowest picture side by side, the room between the two, and the room right of a picture for its last time tick (CSS px). */
export const LARGE_MIN_WIDTH = 160;
export const LARGE_GAP = 16;
/** The room under a picture of the larger view for its time axis (CSS px): as tileFigure.ts leaves it. */
export const LARGE_ACROSS = 30;
export const LARGE_RIGHT = 14;
