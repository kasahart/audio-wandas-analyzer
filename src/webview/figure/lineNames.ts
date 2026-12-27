/**
 * Where the names written beside a lane's lines go (docs/display-rules.md R6, 線のそばの名前). Colour alone does not say
 * whose a line is to everyone, so each line's name stands in the plot, next to it and away from the others. Places only:
 * nothing here is read or counted, and it does not know which line the pointer reads, so a name stays put under it.
 */
export interface NameFrame { left: number; top: number; width: number; height: number }
/** One line as drawn: its points (px), or the bars of a line of bands (left edge, right edge, height). */
export interface NamedLine {
    id: string;
    points: ReadonlyArray<readonly [number, number] | null>;
    bars?: ReadonlyArray<readonly [number, number, number] | null>;
    /** The width its name takes, its colour mark and its padding with it. */
    width: number;
}
export interface PlacedName extends NameFrame {
    line: string;
    /** Where on the line the name points, when it could not stand beside it (a thin line joins the two); absent beside its line. */
    joined?: { x: number; y: number };
}

export const NAME_HEIGHT = 16;
/** How far a name stands from its own line. */
const GAP = 5;
/** Every other line is at least this much farther from the name than its own, or the name could be read as the other's. */
const CLEARER = 7;
/** Farther than this from the other lines is no better. */
const FAR = 40;
/** Clear columns at a name's left and right. */
const SIDE = 3;
/** The step between the places tried across, and up for a joined name. */
const STEP = 6;
const JOIN = 14;
/** A line that rises this far out of the others (a peak only it has) is named there, at the peak's side. */
const STANDS_OUT = 28;
/** The farthest a name at a peak's side is from the peak's top across. */
const PEAK_REACH = 40;

/** A line's highest and lowest place in each pixel column of the frame (Infinity, -Infinity where it is not). */
interface Extent { top: Float64Array; bottom: Float64Array; peak: number }

function extentOf(line: NamedLine, frame: NameFrame): Extent {
    const columns = Math.max(1, Math.ceil(frame.width));
    const top = new Float64Array(columns).fill(Infinity), bottom = new Float64Array(columns).fill(-Infinity);
    const end = frame.top + frame.height;
    /** A part of the line in one column, as the canvas shows it: cut to the frame, none where all of it is over or under. */
    const mark = (column: number, from: number, to: number): void => {
        const high = Math.min(from, to), low = Math.max(from, to);
        if (column < 0 || column >= columns || low < frame.top || high > end) return;
        top[column] = Math.min(top[column], Math.max(frame.top, high));
        bottom[column] = Math.max(bottom[column], Math.min(end, low));
    };
    const segment = (x0: number, y0: number, x1: number, y1: number): void => {
        const [fromX, fromY, toX, toY] = x0 <= x1 ? [x0, y0, x1, y1] : [x1, y1, x0, y0];
        const at = (x: number): number => (toX > fromX ? fromY + (toY - fromY) * (Math.max(fromX, Math.min(toX, x)) - fromX) / (toX - fromX) : fromY);
        const first = Math.max(0, Math.floor(fromX - frame.left)), last = Math.min(columns - 1, Math.floor(toX - frame.left));
        for (let column = first; column <= last; column += 1) mark(column, at(frame.left + column), at(frame.left + column + 1));
        if (toX - fromX < 1) { mark(Math.floor(fromX - frame.left), fromY, toY); mark(Math.floor(toX - frame.left), fromY, toY); }
    };
    let before: readonly [number, number] | null = null;
    if (line.bars) for (const bar of line.bars) {
        if (!bar) { before = null; continue; }
        if (before) segment(before[0], before[1], bar[0], bar[2]);
        segment(bar[0], bar[2], bar[1], bar[2]);
        before = [bar[1], bar[2]];
    } else for (const point of line.points) {
        if (!point) { before = null; continue; }
        segment((before ?? point)[0], (before ?? point)[1], point[0], point[1]);
        before = point;
    }
    let peak = -1;
    for (let column = 0; column < columns; column += 1) if (top[column] < (peak < 0 ? Infinity : top[peak])) peak = column;
    return { top, bottom, peak };
}

/** Over the columns [from, to): the highest and the lowest place of a line there. */
function over(extent: Extent, from: number, to: number): { top: number; bottom: number } {
    let top = Infinity, bottom = -Infinity;
    for (let column = Math.max(0, from); column < Math.min(extent.top.length, to); column += 1) {
        if (extent.top[column] < top) top = extent.top[column];
        if (extent.bottom[column] > bottom) bottom = extent.bottom[column];
    }
    return { top, bottom };
}

/** How far up or down a box is from a line over the box's columns: 0 where the line passes through it, Infinity where there is none. */
function apart(box: { top: number; bottom: number }, line: { top: number; bottom: number }): number {
    if (line.top === Infinity) return Infinity;
    return line.bottom < box.top ? box.top - line.bottom : line.top > box.bottom ? line.top - box.bottom : 0;
}

const meet = (one: NameFrame, other: NameFrame): boolean =>
    one.left < other.left + other.width + 4 && other.left < one.left + one.width + 4 && one.top < other.top + other.height + 2 && other.top < one.top + one.height + 2;

/**
 * The places at the side of the peak a line has alone, right of it first: the peak is what is looked at, and without
 * colour nothing else there says whose it is. Scored over every place along the line.
 */
function besidePeak(line: NamedLine, extents: ReadonlyMap<string, Extent>, shown: readonly NamedLine[], frame: NameFrame): Array<{ box: NameFrame; score: number }> {
    const own = extents.get(line.id) as Extent, others = shown.filter(other => other !== line).map(other => extents.get(other.id) as Extent);
    if (!others.length) return [];
    let at = -1, out = STANDS_OUT;
    for (let column = 0; column < own.top.length; column += 1) {
        const rise = Math.min(frame.top + frame.height, ...others.map(other => other.top[column])) - own.top[column];
        if (rise > out) { out = rise; at = column; }
    }
    if (at < 0) return [];
    const places: Array<{ box: NameFrame; score: number }> = [];
    for (let top = own.top[at] + 2; top + NAME_HEIGHT < own.top[at] + out - GAP; top += STEP) {
        for (const side of [1, -1]) for (let away = GAP; away <= PEAK_REACH; away += 2) {
            const left = frame.left + at + (side > 0 ? away : -away - line.width);
            if (left < frame.left + 4 || left + line.width > frame.left + frame.width - 4) break;
            const from = Math.floor(left - frame.left) - SIDE, to = Math.ceil(left - frame.left + line.width) + SIDE;
            const box = { top, bottom: top + NAME_HEIGHT };
            if (apart(box, over(own, from, to)) === 0) continue;
            if (others.every(other => apart(box, over(other, from, to)) >= GAP + CLEARER)) places.push({ box: { left, top, width: line.width, height: NAME_HEIGHT }, score: 1000 - 2 * away + (side > 0 ? 5 : 0) });
            break;
        }
    }
    return places;
}

/** The place of each line's name. A line with nothing in the frame has none, and neither has one a small frame has no room for. */
export function placeLineNames(lines: readonly NamedLine[], frame: NameFrame): PlacedName[] {
    const right = frame.left + frame.width, end = frame.top + frame.height;
    const extents = new Map(lines.map(line => [line.id, extentOf(line, frame)]));
    const shown = lines.filter(line => (extents.get(line.id)?.peak ?? -1) >= 0 && line.width + 8 <= frame.width);
    const beside = shown.map(line => {
        const own = extents.get(line.id) as Extent;
        const places: Array<{ box: NameFrame; score: number }> = [];
        for (let left = frame.left + 4; left + line.width <= right - 4; left += STEP) {
            const from = Math.floor(left - frame.left) - SIDE, to = Math.ceil(left - frame.left + line.width) + SIDE;
            const mine = over(own, from, to);
            if (mine.top === Infinity) continue;
            const others = shown.filter(other => other !== line).map(other => over(extents.get(other.id) as Extent, from, to));
            for (const top of [mine.top - GAP - NAME_HEIGHT, mine.bottom + GAP]) {
                if (top < frame.top + 2 || top + NAME_HEIGHT > end - 2) continue;
                const clear = Math.min(FAR, ...others.map(other => apart({ top, bottom: top + NAME_HEIGHT }, other)));
                if (clear < GAP + CLEARER) continue;
                // Away from the others first, then where the line is level under it (the whole name is near it), then to the right.
                places.push({ box: { left, top, width: line.width, height: NAME_HEIGHT }, score: clear - 0.6 * (mine.bottom - mine.top) + 6 * (left - frame.left) / frame.width });
            }
        }
        places.push(...besidePeak(line, extents, shown, frame));
        return { line, places: places.sort((one, other) => other.score - one.score) };
    });
    const placed = new Map<string, PlacedName>();
    const free = (box: NameFrame): boolean => ![...placed.values()].some(item => meet(item, box));
    // The line with the fewest places first, so another's name does not take its only one.
    for (const { line, places } of [...beside].sort((one, other) => one.places.length - other.places.length)) {
        const place = places.find(item => free(item.box));
        if (place) placed.set(line.id, { line: line.id, ...place.box });
    }
    // With no place beside its line, a name stands at the frame's right end, joined to its line.
    for (const line of shown) {
        if (placed.has(line.id)) continue;
        const own = extents.get(line.id) as Extent;
        const left = right - 6 - line.width;
        const from = Math.floor(left - frame.left) - SIDE, to = Math.ceil(right - frame.left);
        let column = Math.max(0, Math.floor(left - frame.left - JOIN));
        while (column > 0 && own.top[column] === Infinity) column -= 1;
        if (own.top[column] === Infinity) column = own.peak;
        const target = { x: frame.left + column, y: (own.top[column] + own.bottom[column]) / 2 };
        let best: { box: NameFrame; cost: number } | null = null;
        for (let top = frame.top + 4; top + NAME_HEIGHT <= end - 4; top += STEP / 2) {
            const box = { left, top, width: line.width, height: NAME_HEIGHT };
            if (!free(box)) continue;
            let cost = 0.2 * Math.abs(top + NAME_HEIGHT / 2 - target.y);
            for (const other of shown) {
                const extent = extents.get(other.id) as Extent;
                if (apart({ top, bottom: top + NAME_HEIGHT }, over(extent, from, to)) === 0) cost += 60;
                if (extent.peak >= from && extent.peak < to && extent.top[extent.peak] >= top - 2 && extent.top[extent.peak] <= top + NAME_HEIGHT + 2) cost += 1000;
            }
            if (!best || cost < best.cost) best = { box, cost };
        }
        if (best) placed.set(line.id, { line: line.id, ...best.box, joined: target });
    }
    return lines.flatMap(line => placed.get(line.id) ?? []);
}
