/**
 * Where a recording's sheet (its picture with its name and value) lies in each of the six arrangements, and where it
 * is between two of them: numbers only, no element and no canvas. arrangeGeometry.ts says where an arrangement's
 * parts stand (read from the screen, or worked out while it is not on screen); arrangeTravel.ts draws the sheets.
 *
 * The position is a number from 0 (Table) to 5 (Trend): the switch at the top. Between two stops a sheet is on
 * the straight way from its place in the one to its place in the other.
 */
import { ARRANGE_STOPS, type ArrangeStop } from './arrangeSwitch';
import { TILE, tilePlace, type TileLayout } from '../common/tileLayout';
import { PICTURED_MOST, picturesOnAxis } from '../../screens/distributionFigure';

/** A box on the page (CSS px, from the window's top left). */
export interface Box { left: number; top: number; width: number; height: number }

/** A recording as the arrangements place it. */
export interface SheetRow {
    file: string;
    /** Its row's key in the table (its path, or a channel of it). */
    key: string;
    /** The channel that row is of (from 0); a recording listed whole: 0. */
    channel: number;
    name: string;
    /** The value on show, as the table writes it, and as a number where it is one. */
    value: string;
    number: number | null;
    group: string;
    /** Which row of the table it is; null: not listed there. */
    line: number | null;
    /** Which tile it is; null: none. */
    tile: number | null;
    /** The time its name says it was made (s since 1970); null where the name says none. */
    at: number | null;
    /** The role it holds (0–3), else -1. */
    slot: number;
    /** Which of the tracks it is; null: none of them. */
    track: number | null;
    /**
     * A second sheet of a track, for its place in the list docked beside the tracks (where it is listed too): the
     * recording it is of. It has no place of its own in any other arrangement.
     */
    copyOf?: string;
}

/**
 * A sheet's place: its picture, how strongly its name and value are written under it (0–1) and from which part of its
 * width on, how strongly the sheet itself is shown, and whether it is in the list docked beside the tracks (0–1).
 */
export interface Place { picture: Box; said: number; wordsFrom: number; shown: number; docked: number }

/** The folder's list docked beside the tracks and the comparison: its panel, and the table in it. */
export interface Dock { frame: Box; list: Extract<Geometry, { stop: 'table' }> }

/** What an arrangement's places are worked out from. `room`: the part of the page its recordings are shown in, from where to where down the page. */
export type Geometry = { room: { top: number; bottom: number } } & (
    | { stop: 'trend'; plot: Box; times: [number, number] }
    | { stop: 'distribution'; lanes: ReadonlyArray<{ group: string; frame: Box; values: [number, number] }>; dots: ReadonlyMap<string, { x: number; y: number }>; pictured: boolean; pictures?: ReadonlyMap<string, Box> }
    | { stop: 'table'; first: number; rowHeight: number; picture: { left: number; width: number; height: number }; name: number; right: number; drawn: boolean; tops?: ReadonlyMap<string, number> }
    | { stop: 'tiles'; left: number; top: number; tiles: TileLayout }
    | { stop: 'tracks'; rows: ReadonlyMap<string, Box>; dock: Dock | null }
    | { stop: 'compare'; plot: Box; lines?: Box; dock: Dock | null }
);

export const lerp = (from: number, to: number, part: number): number => from + (to - from) * part;
export const clamp = (value: number, low: number, high: number): number => Math.max(low, Math.min(high, value));
/** From 0 to 1 with no edge at either end. */
export const smooth = (part: number): number => { const t = clamp(part, 0, 1); return t * t * (3 - 2 * t); };
/** The motion's own pace: slow off, quick in the middle, slow in. */
export const ease = (part: number): number => { const t = clamp(part, 0, 1); return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2; };

export const boxBetween = (from: Box, to: Box, part: number): Box => ({
    left: lerp(from.left, to.left, part), top: lerp(from.top, to.top, part), width: lerp(from.width, to.width, part), height: lerp(from.height, to.height, part),
});

/** How long the way from one position to another takes (ms), and how much later than the first sheet the last one sets off. */
export function travelTime(from: number, to: number): { each: number; stagger: number } {
    const far = Math.abs(to - from);
    return { each: 420 * Math.min(1.6, Math.sqrt(Math.max(1, far))), stagger: far > 0.5 ? 110 : 0 };
}

/** The position of sheet `index` of `count`, `elapsed` ms into the way from `from` to `to`: each sets off a little after the one before. */
export function sheetPosition(from: number, to: number, elapsed: number, index: number, count: number, time: { each: number; stagger: number }): number {
    const late = count > 1 ? index / (count - 1) * time.stagger : 0;
    return lerp(from, to, ease((elapsed - late) / time.each));
}

/** How much of an arrangement's own marks (its rules, its frames, its words) shows at a position: whole on its stop, none from six tenths of a stop away. */
export const stopWeight = (position: number, stop: number): number => clamp(1 - Math.abs(position - stop) * 1.7, 0, 1);

/** The size of a sheet on the value axis, by the axis's length. */
const onAxis = (length: number): { width: number; height: number } => { const width = clamp(length / 10, 30, 66); return { width, height: width * 0.64 }; };
/** The room over a stack of sheets in a lane of the distribution. */
const STACK_ROOM = 12;
/** The height of the line under a sheet with its name and value. */
export const WORDS_HEIGHT = TILE.caption;

/** The recordings that lie over one another in Compare: the base (role 0), under, and the one compared, over. */
export function comparedPair(rows: readonly SheetRow[], compared: string | null): { base: string | null; over: string | null } {
    const base = rows.find(row => row.slot === 0)?.file ?? null;
    const shown = rows.find(row => row.file === compared && row.slot > 0) ?? [...rows].filter(row => row.slot > 0).sort((a, b) => a.slot - b.slot)[0] ?? null;
    if (base !== null || shown) return { base, over: shown?.file ?? null };
    const tracks = tracksOf(rows);
    return { base: tracks[0]?.file ?? null, over: tracks[1]?.file ?? null };
}

/** The tracks, in the order they lie in. */
export const tracksOf = (rows: readonly SheetRow[]): SheetRow[] => rows.filter(row => row.track !== null).sort((a, b) => (a.track ?? 0) - (b.track ?? 0));

/** The place of every recording that has one in an arrangement. */
export function placesOf(geometry: Geometry, all: readonly SheetRow[], compared: string | null = null): Map<string, Place> {
    const places = new Map<string, Place>(), rows = all.filter(row => row.copyOf === undefined);
    const put = (file: string, picture: Box, said: number, wordsFrom = 0): void => { places.set(file, { picture, said, wordsFrom, shown: 1, docked: 0 }); };
    // What is no track lies in the docked list, and so does the second sheet of what is one.
    if ((geometry.stop === 'tracks' || geometry.stop === 'compare') && geometry.dock) {
        const listed = all.filter(row => row.track === null).map(({ copyOf: _copyOf, ...row }) => row);
        for (const [file, place] of placesOf(geometry.dock.list, listed)) places.set(file, { ...place, docked: 1 });
    }
    if (geometry.stop === 'trend') {
        const { plot, times: [low, high] } = geometry;
        const dated = rows.flatMap(row => (row.at !== null ? [{ row, at: row.at }] : [])).sort((a, b) => a.at - b.at);
        if (dated.length < 2 || !(high > low)) return places;
        const wide = Math.max(2, plot.width * columnWidth(dated.map(item => item.at)) / (high - low));
        for (const { row, at } of dated) {
            const picture = { left: plot.left + (at - low) / (high - low) * plot.width - wide / 2, top: plot.top, width: wide, height: plot.height };
            put(row.file, picture, 0);
        }
    } else if (geometry.stop === 'distribution') {
        // As the distribution lays its pictures itself (screens/distributionFigure.ts), read or worked out by its own rule.
        const onLanes = geometry.lanes.filter(lane => lane.values[1] > lane.values[0]).map(({ group, frame, values: [low, high] }) => ({
            frame, rows: rows.flatMap(row => (row.number !== null && row.group === group ? [{ key: row.file, x: frame.left + (row.number - low) / (high - low) * frame.width }] : [])),
        }));
        const count = onLanes.reduce((sum, lane) => sum + lane.rows.length, 0);
        const laid = geometry.pictures ?? (count && count <= PICTURED_MOST ? picturesOnAxis(onLanes)?.boxes : undefined);
        if (laid) { for (const row of rows) { const box = laid.get(row.file); if (box) put(row.file, box, 0); } return places; }
        for (const lane of geometry.lanes) {
            const [low, high] = lane.values;
            if (!(high > low)) continue;
            const size = onAxis(lane.frame.width), step = size.width + 2;
            const own = rows.filter(row => row.number !== null && row.group === lane.group);
            const x = (row: SheetRow): number => lane.frame.left + ((row.number ?? low) - low) / (high - low) * lane.frame.width;
            const stacks = new Map<number, number>();
            for (const row of own) { const at = Math.round((x(row) - lane.frame.left) / step); stacks.set(at, (stacks.get(at) ?? 0) + 1); }
            const room = Math.min(1, (lane.frame.height - STACK_ROOM) / (Math.max(1, ...stacks.values()) * (size.height + 2)));
            const rise = (size.height + 2) * room, height = size.height * room, up = new Map<number, number>();
            for (const row of own) {
                const at = Math.round((x(row) - lane.frame.left) / step), over = (up.get(at) ?? 0) + 1;
                up.set(at, over);
                const picture = { left: x(row) - size.width / 2, top: lane.frame.top + lane.frame.height - over * rise, width: size.width, height };
                put(row.file, picture, 0);
            }
        }
    } else if (geometry.stop === 'table') {
        for (const row of rows) {
            const top = geometry.tops?.get(row.file) ?? (row.line === null ? null : geometry.first + row.line * geometry.rowHeight);
            if (top === null) continue;
            put(row.file, { left: geometry.picture.left, top: top + Math.floor((geometry.rowHeight - geometry.picture.height) / 2), width: geometry.picture.width, height: geometry.picture.height }, 0);
        }
    } else if (geometry.stop === 'tiles') {
        for (const row of rows) {
            if (row.tile === null) continue;
            const place = tilePlace(row.tile, geometry.tiles);
            const picture = { left: geometry.left + place.left + place.axis, top: geometry.top + place.top, width: geometry.tiles.size.width, height: geometry.tiles.size.height };
            put(row.file, picture, 1);
        }
    } else if (geometry.stop === 'tracks') {
        for (const row of rows) { const own = geometry.rows.get(row.file); if (own) put(row.file, own, 1); }
    } else {
        const { base, over } = comparedPair(rows, compared);
        for (const file of [base, over]) {
            // (The two lie in one place: the base's words left, the other's right.)
            if (file !== null) put(file, geometry.plot, 1, file === over && base !== null ? 0.5 : 0);
        }
    }
    return places;
}

/** How wide one recording's column is on the time axis (s): the usual (middle) step between recordings that follow one another. */
export function columnWidth(times: readonly number[]): number {
    const steps = times.slice(1).map((time, index) => time - times[index]).filter(step => step > 0).sort((a, b) => a - b);
    return steps.length ? steps[steps.length >> 1] : 1;
}

const between = (from: Place, to: Place, part: number): Place => ({
    picture: boxBetween(from.picture, to.picture, part), said: lerp(from.said, to.said, part), wordsFrom: lerp(from.wordsFrom, to.wordsFrom, part), shown: lerp(from.shown, to.shown, part), docked: lerp(from.docked, to.docked, part),
});

/**
 * A sheet's place at a position between the first and the last of `stops` (the places of the arrangements it passes,
 * by their number). In an arrangement it has no place in, it passes through between the places it has on both sides, or
 * fades out where it is in the nearest one it has; null: it has a place in none.
 */
export function placeAt(stops: ReadonlyMap<number, ReadonlyMap<string, Place>>, file: string, position: number): Place | null {
    const own = (stop: number): Place | null => {
        const here = stops.get(stop)?.get(file);
        if (here) return here;
        // With a place on both sides (a recording compared that is no track) it goes straight from the one to the other.
        const [before, after] = [-1, 1].map(step => { for (let at = stop + step; at >= 0 && at < ARRANGE_STOPS.length; at += step) { const place = stops.get(at)?.get(file); if (place) return { at, place }; } return null; });
        if (before && after) return between(before.place, after.place, (stop - before.at) / (after.at - before.at));
        for (let far = 1; far < ARRANGE_STOPS.length; far++) {
            const near = stops.get(stop - far)?.get(file) ?? stops.get(stop + far)?.get(file);
            if (near) return { ...near, shown: 0 };
        }
        return null;
    };
    const first = clamp(Math.floor(position), 0, ARRANGE_STOPS.length - 1), next = Math.min(first + 1, ARRANGE_STOPS.length - 1);
    const part = position - first;
    const from = own(first);
    if (!from || part <= 0 || first === next) return from;
    const to = own(next);
    return to ? between(from, to, part) : from;
}

/** The first date (and time of day) a file's name says, as services/recording_time.py reads it (s since 1970, as if the name were UTC): for the place of a column that is still to be drawn, never for a value read. */
export function timeInName(name: string): number | null {
    for (const found of name.matchAll(/(?<!\d)(\d{4})[-_.]?(\d{2})[-_.]?(\d{2})(?:[-_T ]?(\d{2})[-_.:h]?(\d{2})(?:[-_.:m]?(\d{2}))?)?(?!\d)/gu)) {
        const [year, month, day, hour, minute, second] = found.slice(1).map(part => Number(part ?? 0));
        const midnight = Date.UTC(year, month - 1, day), date = new Date(midnight);
        if (year < 1970 || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) continue;
        const clock = hour < 24 && minute < 60 && second < 60 ? hour * 3600 + minute * 60 + second : 0;
        return midnight / 1000 + clock;
    }
    return null;
}

/** How many of these files have a time in their names: the trend draws a line through two of them or more. */
export function namesWithTime(filePaths: readonly string[]): { named: number; all: number } {
    const files = [...new Set(filePaths)];
    return { named: files.filter(file => timeInName(file.split(/[\\/]/u).pop() ?? '') !== null).length, all: files.length };
}

export const stopIndex = (stop: ArrangeStop): number => ARRANGE_STOPS.indexOf(stop);
