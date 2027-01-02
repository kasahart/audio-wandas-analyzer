/**
 * Where the parts of each arrangement stand on the page: read from the screen where the arrangement is laid out
 * (`read`), else worked out by the rules the screens lay themselves out by (`guess`). What is worked out is a place to
 * move to until the arrangement is there to be read; nothing on screen is measured from it.
 */
import type { FigureInspection } from '../../figure/index';
import type { ArrangeStop } from './arrangeSwitch';
import { columnWidth, tracksOf, type Box, type Dock, type Geometry, type SheetRow } from './arrangeLayout';
import { ENTRY_HEAD_LINE_PX, ENTRY_HEAD_LINES, ENTRY_ROW_HEIGHT } from '../common/listSizes';
import { THUMB, THUMB_COLUMN_PX } from '../common/rowThumbs';
import { TILE_SIZES, tileLayout, type TileChoice, type TileSection } from '../common/tileLayout';

export type InspectedCanvas = HTMLCanvasElement & { __figureInspect?: () => FigureInspection };
type Lane = FigureInspection['lanes'][number];

export const boxOf = (element: Element): Box => { const rect = element.getBoundingClientRect(); return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }; };
const laid = (element: Element | null): element is HTMLElement => !!element && element.getClientRects().length > 0;
const laneBox = (canvas: Element, lane: Lane): Box => { const own = canvas.getBoundingClientRect(); return { left: own.left + lane.frame.left, top: own.top + lane.frame.top, width: lane.frame.width, height: lane.frame.height }; };

/** The picture a Figure has drawn on its canvas: its image lane, and the lane's place on the page; null while there is none. */
export function drawnPicture(canvas: InspectedCanvas | null): { box: Box; lane: Lane; waiting: boolean } | null {
    const figure = canvas?.__figureInspect?.();
    const lane = figure?.lanes.find(item => item.image && item.range);
    return canvas && figure && lane ? { box: laneBox(canvas, lane), lane, waiting: figure.waiting } : null;
}

const canvasIn = (element: ParentNode | null): InspectedCanvas | null => element?.querySelector<InspectedCanvas>('canvas[data-figure]') ?? null;

/** What the tiles are laid out by: the size chosen, their groups where each has rows of its own, and whether the distribution stands beside them. */
export interface TilesNow { size: TileChoice; sections: readonly TileSection[] | null; beside?: boolean }

export interface ArrangeGeometry {
    /** The arrangement as it stands on the screen; null while it is not laid out there. */
    read(stop: ArrangeStop): Geometry | null;
    /** The arrangement as it would stand, for the window as it is. */
    guess(stop: ArrangeStop, rows: readonly SheetRow[]): Geometry;
    /** The last arrangement read, where the window is as it was then; else as worked out. */
    expected(stop: ArrangeStop, rows: readonly SheetRow[]): Geometry;
    /** From where the page belongs to the arrangement on screen (under its row of conditions). */
    top(stop: ArrangeStop): number;
    /** The top of the bar of controls: the arrangements end there. */
    bottom(): number;
}

/** Where the entry's own parts stand from its row of conditions (CSS px): entryScreenStyles.ts, distributionStyles.ts and tilesStyles.ts lay them out so (around the tiles: their padding and the scroll bar's room). */
const BAR = 41, SIDE = 420, NARROW = 960, TILES_UNDER_BAR = 60, TILES_AROUND = 20 + 15, DIST_UNDER_BAR = 56;
/** A lane of the distribution alone over the window: its room around, between two lanes, its lowest and its highest (entryRuntime.ts, screens/distributionFigure.ts). */
const DIST = { around: 46, between: 22, least: 64, most: 360, above: 16 } as const;
/** Where the list stands under the top of the panel docked beside the tracks, under its conditions, and the least height it is shown in (CSS px). */
const DOCK = { list: 160, least: 60 } as const;
/** The two spectrograms over one another in Compare: the Figure's room over, under and right of them (with their colour bar), the rows of words above it, and their share of the panel's height. */
const STACK = { above: 10, below: 30, right: 80, words: 53, share: 1.2 / 2.2 } as const;
/** A Figure's room left of its lanes (its value axis), and the ruled room right of them. */
const AXIS = 56;
/** A track's row: its header, its waveform lane over its picture, and the row's whole height. */
const TRACK = { header: 168, axis: 64, wave: 69, picture: 96, row: 166, right: 66 } as const;
/** Up to this window width a track's header stands over its figures, this high (trackStyles.ts). */
export const TRACK_NARROW = { width: 600, header: 69 } as const;
/** The room beside a track's figures its header takes, in a window `width` wide: none where it stands over them. */
export const trackHeaderBeside = (width: number): number => (width > 0 && width <= TRACK_NARROW.width ? 0 : TRACK.header);

/** The canvas of a track's row that shows `channel` of its recording: a row has one Figure for each channel. */
export const trackCanvas = (row: ParentNode, channel: number): InspectedCanvas | null => { const figures = row.querySelectorAll('.track-row-figure'); return canvasIn(figures.length ? figures[channel] ?? null : row); };

/**
 * `of`: the channel a recording stands for (its first row's in the table: the lane of its track a sheet goes to), and
 * the column of values the distribution shows.
 */
export function createArrangeGeometry(document: Document, tilesNow: () => TilesNow, overlaid: () => boolean = () => false, tableBeside: () => boolean = () => false, of: { channel?(file: string): number; column?(): string } = {}): ArrangeGeometry {
    const view = document.defaultView;
    const find = <T extends Element = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
    const wide = (): number => view?.innerWidth ?? 0;
    const bottom = (): number => {
        const bar = find('#bottom-controls'), under = laid(bar) ? bar : find('#app-footer');
        return laid(under) ? under.getBoundingClientRect().top : view?.innerHeight ?? 0;
    };
    const entry = (stop: ArrangeStop): HTMLElement | null => { const screen = find('.entry-screen.is-max'); return laid(screen) && screen.dataset.stop === stop ? screen : null; };
    /** Where the row at the top (the file buttons, the switch) ends, with the line on a sample set under it. */
    const topRow = (): number => { const row = [find('#sample-note'), find('#left-out-note')].find(laid) ?? find('#selection-toolbar'); return laid(row) ? row.getBoundingClientRect().bottom : 0; };
    /** The end of the row of conditions, by arrangement, as last seen at a window's width. */
    const bars = new Map<string, number>();
    const barOf = (stop: ArrangeStop): number => {
        const bar = entry(stop)?.querySelector('.entry-bar');
        if (laid(bar ?? null)) { const height = (bar as Element).getBoundingClientRect().bottom; bars.set(`${stop}|${wide()}`, height); return height; }
        return bars.get(`${stop}|${wide()}`) ?? topRow() + BAR;
    };
    const top = (stop: ArrangeStop): number => {
        if (stop !== 'tracks' && stop !== 'compare') return barOf(stop);
        return topRow();
    };
    const roomIn = (element: Element, from = 0): { top: number; bottom: number } => { const box = element.getBoundingClientRect(); return { top: Math.max(0, box.top + from), bottom: Math.min(box.bottom, bottom()) }; };
    /** The room of `element` under a place of the window (the end of its row of conditions). */
    const roomUnder = (element: Element, top: number): { top: number; bottom: number } => roomIn(element, top - element.getBoundingClientRect().top);

    const lanesOf = (canvas: InspectedCanvas | null): Lane[] => canvas?.__figureInspect?.().lanes ?? [];
    /** The distribution's lanes as a Figure of it on screen has them (alone, or beside the table). */
    const distribution = (): InspectedCanvas | null => { const canvas = canvasIn(find('[data-entry-dist-figure]')); return laid(canvas) ? canvas : null; };
    const GROUP = 'group:';

    /** The table as `screen` (the folder's, over the window or docked) has it; null while it is not laid out. */
    const tableIn = (screen: HTMLElement): Dock['list'] | null => {
        const wrap = screen.querySelector<HTMLElement>('.entry-table-wrap'), head = screen.querySelector<HTMLElement>('[data-entry-head]');
        if (!wrap || !head || !laid(wrap)) return null;
        const own = wrap.getBoundingClientRect(), place = screen.querySelector<HTMLElement>('[data-entry-thumb-head]'), name = screen.querySelector<HTMLElement>('th[data-column="name"]');
        const drawn = laid(place) && !screen.querySelector<HTMLElement>('[data-entry-thumbs]')?.hidden;
        const nameLeft = (name?.getBoundingClientRect().left ?? own.left + 23) + 8;
        const value = [...screen.querySelectorAll('th.entry-num')].filter(laid).at(-1);
        const tops = new Map<string, number>();
        for (const row of screen.querySelectorAll<HTMLElement>('tr.entry-row[data-file-path]')) { const file = row.dataset.filePath ?? ''; if (!tops.has(file)) tops.set(file, row.getBoundingClientRect().top); }
        return {
            stop: 'table', tops, first: own.top + head.offsetHeight - wrap.scrollTop, rowHeight: ENTRY_ROW_HEIGHT, drawn,
            picture: { left: drawn ? place.getBoundingClientRect().left : nameLeft, ...THUMB }, name: nameLeft + (drawn ? 0 : THUMB_COLUMN_PX),
            right: value ? value.getBoundingClientRect().right - 8 : own.right - 8, room: roomIn(wrap, head.offsetHeight),
        };
    };
    /** The tiles over the window. */
    const tilesIn = (screen: HTMLElement): Geometry | null => {
        const box = screen.querySelector<HTMLElement>('[data-entry-tiles]'), inner = screen.querySelector<HTMLElement>('[data-entry-tiles-inner]');
        if (!box || !inner || !laid(box)) return null;
        const own = inner.getBoundingClientRect(), now = tilesNow();
        return { stop: 'tiles', left: own.left, top: own.top, tiles: tileLayout(own.width, tilesCount, now.size, now.sections), room: roomIn(box) };
    };
    /** The list docked beside the tracks, by the window's size, as last seen there. */
    const docks = new Map<string, Dock>();
    const dock = (rows: readonly SheetRow[] | null): Dock | null => {
        const panel = find('#entry-dock'), screen = find('.entry-screen');
        if (!laid(panel) || !screen) return null;
        const frame = boxOf(panel), key = `${windowNow()}|${Math.round(frame.width)}`;
        if (laid(screen) && !screen.classList.contains('is-max')) {
            const list = tableIn(screen);
            if (!list || list.room.bottom - list.room.top < DOCK.least) return null;
            docks.set(key, { frame, list });
            return { frame, list };
        }
        if (!screen.classList.contains('is-max')) return null;
        // (Over the window now: as it was last docked at this size, or as it would be.)
        const last = docks.get(key);
        if (last) { const { tops: _tops, ...list } = last.list; return { frame, list }; }
        const room = { top: frame.top + DOCK.list, bottom: Math.min(frame.top + frame.height, bottom()) };
        if (room.bottom - room.top < DOCK.least) return null;
        const line = rows?.find(row => row.line !== null) ? ENTRY_ROW_HEIGHT : 0;
        return line ? { frame, list: { stop: 'table', room: { top: room.top + ENTRY_HEAD_LINE_PX, bottom: room.bottom }, first: room.top + ENTRY_HEAD_LINE_PX, rowHeight: line, drawn: false, picture: { left: frame.left + 31, ...THUMB }, name: frame.left + 31 + THUMB_COLUMN_PX, right: frame.left + frame.width - 8 } } : null;
    };

    /** The room a track's header takes of its row: beside its figures, or over them in a narrow window. */
    const header = (): { beside: number; over: number } => ({ beside: trackHeaderBeside(wide()), over: wide() <= TRACK_NARROW.width ? TRACK_NARROW.header : 0 });

    const read = (stop: ArrangeStop): Geometry | null => {
        if (stop === 'tracks') {
            const rows = new Map<string, Box>();
            for (const row of document.querySelectorAll<HTMLElement>('.track-row[data-file-path]')) {
                const file = row.dataset.filePath ?? '';
                if (rows.has(file) || !laid(row)) continue;
                const canvas = trackCanvas(row, of.channel?.(file) ?? 0), lane = lanesOf(canvas).find(item => item.image) ?? lanesOf(canvas).at(-1);
                const own = boxOf(row), { beside, over } = header();
                rows.set(file, canvas && lane && lane.frame.width > 2 ? laneBox(canvas, lane)
                    : { left: own.left + beside + TRACK.axis, top: own.top + over + TRACK.wave, width: Math.max(10, own.width - beside - TRACK.axis - TRACK.right), height: TRACK.picture });
            }
            const pane = find('#tracks-wrapper');
            return rows.size ? { stop, rows, dock: dock(null), room: laid(pane) ? roomIn(pane) : { top: top(stop), bottom: bottom() } } : null;
        }
        if (stop === 'compare') {
            // (Where the two spectrograms are laid over one another, their place: worked out from their box while they are on their way.)
            const canvas = canvasIn(find('[data-stage-figure]:not([hidden])')), lanes = lanesOf(canvas);
            const lane = lanes.find(item => item.image) ?? lanes[0];
            const lines = canvas && laid(canvas) && lane && lane.frame.width >= 2 ? laneBox(canvas, lane) : null;
            const stack = canvasIn(find('[data-stage-stack-figure]:not([hidden])'));
            if (stack && laid(stack)) {
                const own = boxOf(stack), lane = lanesOf(stack).find(item => item.image);
                const plot = lane ? laneBox(stack, lane) : { left: own.left + AXIS, top: own.top + STACK.above, width: own.width - AXIS - STACK.right, height: own.height - STACK.above - STACK.below };
                return plot.width > 2 && plot.height > 2 ? { stop, plot, ...(lines ? { lines } : {}), dock: dock(null), room: { top: top(stop), bottom: bottom() } } : null;
            }
            if (!lines) return null;
            return { stop, plot: lines, dock: dock(null), room: { top: top(stop), bottom: bottom() } };
        }
        const screen = entry(stop);
        if (!screen) return null;
        if (stop === 'trend') {
            const canvas = canvasIn(screen.querySelector('[data-trend-figure]')), lanes = lanesOf(canvas);
            const lane = lanes.find(item => item.image) ?? lanes[0];
            if (!canvas || !laid(canvas) || !lane?.range) return null;
            return { stop, plot: laneBox(canvas, lane), times: [...lane.range.x], room: roomUnder(screen, barOf(stop)) };
        }
        if (stop === 'distribution') {
            const canvas = distribution(), lanes = lanesOf(canvas).filter(lane => lane.range);
            // (Still as wide as it was beside the table: it is about to be drawn over the window.)
            if (!canvas || !lanes.length || !canvas.parentElement || Math.abs(canvas.getBoundingClientRect().width - canvas.parentElement.clientWidth) > 24) return null;
            const own = canvas.getBoundingClientRect(), dots = new Map<string, { x: number; y: number }>();
            for (const lane of lanes) for (const dot of lane.bins?.dots ?? []) dots.set(dot.key, { x: own.left + dot.px, y: own.top + dot.py });
            const pictures = new Map([...screen.querySelectorAll<HTMLElement>('.entry-dist-picture[data-file-path]')].map(picture => [picture.dataset.filePath ?? '', boxOf(picture)] as const));
            return { stop, pictured: pictures.size > 0, ...(pictures.size ? { pictures } : {}), lanes: lanes.map(lane => ({ group: lane.id.startsWith(GROUP) ? lane.id.slice(GROUP.length) : lane.id, frame: laneBox(canvas, lane), values: [...(lane.range?.x ?? [0, 1])] as [number, number] })), dots, room: roomUnder(screen, barOf(stop)) };
        }
        return stop === 'table' ? tableIn(screen) : tilesIn(screen);
    };
    /** How many tiles there are (the layout's own count), as last told by the rows. */
    let tilesCount = 0;

    const guess = (stop: ArrangeStop, rows: readonly SheetRow[]): Geometry => {
        // (A row of conditions never seen at this width is taken to be as high as the one on screen.)
        const shown = find('.entry-screen.is-max .entry-bar');
        const width = wide(), foot = bottom(), bar = Math.max(top(stop), stop !== 'tracks' && stop !== 'compare' && !bars.has(`${stop}|${wide()}`) && laid(shown) ? shown.getBoundingClientRect().bottom : 0), room = { top: bar, bottom: foot };
        const beside = (on: boolean | undefined): number => (width > NARROW && on ? width - SIDE : width);
        const pane = find('#selection-results-pane'), across = laid(pane) ? pane.getBoundingClientRect() : { left: 0, right: width };
        if (stop === 'trend') {
            const times = rows.flatMap(row => (row.at !== null ? [row.at] : [])).sort((a, b) => a - b), half = columnWidth(times) / 2;
            return { stop, room, plot: { left: 10 + AXIS, top: bar + 92, width: Math.max(40, width - 156), height: Math.max(60, foot - bar - 150) }, times: times.length ? [times[0] - half, times[times.length - 1] + half] : [0, 1] };
        }
        if (stop === 'distribution') {
            const live = distribution();
            const values = new Map(lanesOf(live).flatMap(lane => (lane.range ? [[lane.id.startsWith(GROUP) ? lane.id.slice(GROUP.length) : lane.id, [...lane.range.x] as [number, number]] as const] : [])));
            const numbers = rows.flatMap(row => (row.number !== null ? [row.number] : []));
            const ends = roundEnds(Math.min(...numbers), Math.max(...numbers));
            const groups = values.size ? [...values.keys()] : [...new Set(rows.filter(row => row.number !== null).map(row => row.group))];
            const first = bar + DIST_UNDER_BAR, room2 = foot - first - 13;
            const lane = Math.max(DIST.least, Math.min(DIST.most, Math.floor((room2 - DIST.around - Math.max(0, groups.length - 1) * DIST.between) / Math.max(1, groups.length))));
            return { stop, room, dots: new Map(), pictured: false, lanes: groups.map((group, index) => ({ group, values: values.get(group) ?? ends, frame: { left: 8 + AXIS, top: first + DIST.above + index * (lane + DIST.between), width: Math.max(40, width - 101), height: lane } })) };
        }
        if (stop === 'table') {
            // With room for the pictures' column beside the name's (rowThumbs.ts THUMB_NAME_LEAST_PX) the name stands after it.
            const main = beside(tableBeside()), drawn = main >= NARROW - 40;
            return { stop, room: { top: bar + HEAD, bottom: width > NARROW || !tableBeside() ? foot : foot - sideHeight(view) }, first: bar + HEAD, rowHeight: ENTRY_ROW_HEIGHT, drawn, picture: { left: drawn ? 23 : 31, ...THUMB }, name: 31 + THUMB_COLUMN_PX, right: main - 8 };
        }
        if (stop === 'tiles') {
            const now = tilesNow(), first = bar + TILES_UNDER_BAR;
            return { stop, room: { top: first, bottom: width > NARROW || !now.beside ? foot : foot - sideHeight(view) }, left: 10, top: first + 8, tiles: tileLayout(beside(now.beside) - TILES_AROUND, tilesCount, now.size, now.sections) };
        }
        if (stop === 'compare') {
            const first = bar + 146, left = across.left + 11 + AXIS, width = across.right - across.left - 22 - AXIS, pair = rows.some(row => row.slot === 0) && rows.some(row => row.slot > 0);
            // The two over one another take their share of the panel, over the lines (compareStyles.ts .track-stage-stack).
            const share = Math.max(150, (foot - 9 - (first - STACK.above)) * STACK.share);
            const plot = overlaid() && pair ? { left, top: first + STACK.words, width: Math.max(40, width - STACK.right), height: Math.max(40, share - STACK.words - STACK.above - STACK.below - 1) }
                : { left, top: first, width: Math.max(40, width - 14), height: Math.max(60, foot - first - 39) };
            const under = plot.top + plot.height + STACK.below + STACK.above + 1;
            return { stop, room, plot, ...(overlaid() && pair ? { lines: { left, top: under, width: Math.max(40, width - 14), height: Math.max(20, foot - 39 - under) } } : {}), dock: dock(rows) };
        }
        const own = new Map<string, Box>();
        tracksOf(rows).forEach((row, index) => {
            const { beside, over } = header(), first = bar + 90 + over + index * (TRACK.row + over), left = across.left + beside;
            own.set(row.file, { left: left + TRACK.axis, top: first + TRACK.wave, width: Math.max(40, across.right - left - TRACK.axis - TRACK.right), height: TRACK.picture });
        });
        return { stop, rows: own, room, dock: dock(rows) };
    };

    /** The arrangements as last read, each with the window it was read in. */
    const kept = new Map<ArrangeStop, { window: string; column: string; geometry: Geometry }>();
    const columnNow = (): string => of.column?.() ?? '';
    const windowNow = (): string => `${wide()}|${Math.round(bottom())}|${tilesCount}`;
    const count = (rows: readonly SheetRow[]): void => { tilesCount = rows.reduce((most, row) => (row.tile === null ? most : Math.max(most, row.tile + 1)), 0); };
    return {
        read(stop) {
            const geometry = read(stop);
            if (geometry) kept.set(stop, { window: windowNow(), column: columnNow(), geometry });
            return geometry;
        },
        guess(stop, rows) { count(rows); return guess(stop, rows); },
        expected(stop, rows) {
            count(rows);
            const last = kept.get(stop);
            if (last?.window !== windowNow()) return guess(stop, rows);
            const was = last.geometry;
            // (Other tracks, other groups or another column since: nothing kept says where they are. Another column's axis is another, also where it holds the new numbers.)
            if (was.stop === 'tracks' && tracksOf(rows).some(row => !was.rows.has(row.file))) return guess(stop, rows);
            if (was.stop === 'distribution' && (last.column !== columnNow() || rows.some(row => row.number !== null && !was.lanes.some(lane => lane.group === row.group && lane.values[0] <= (row.number as number) && (row.number as number) <= lane.values[1])))) return guess(stop, rows);
            if (was.stop === 'tracks' || was.stop === 'compare') return { ...was, dock: dock(rows) };
            // (The distribution's pictures are laid anew from the values: another column or another group may be shown now.)
            if (was.stop === 'distribution') { const { pictures: _pictures, ...lanes } = was; return lanes; }
            // (The table's rows lie in the order they have now, which may be another than when it was read.)
            if (was.stop === 'table') { const { tops: _tops, ...table } = was; return table; }
            return stop === 'tiles' && last.geometry.stop === 'tiles' ? { ...last.geometry, tiles: tileLayout(last.geometry.tiles.width, tilesCount, tilesNow().size, tilesNow().sections) } : last.geometry;
        },
        top,
        bottom,
    };
}

const HEAD = ENTRY_HEAD_LINES * ENTRY_HEAD_LINE_PX + 5;
const sideHeight = (view: Window | null): number => Math.max(180, Math.min(300, (view?.innerHeight ?? 0) * 0.4));

/** The ends of an axis over numbers from `low` to `high`, on round numbers. */
export function roundEnds(low: number, high: number): [number, number] {
    if (!Number.isFinite(low) || !Number.isFinite(high)) return [0, 1];
    if (high === low) return [low - 0.5, high + 0.5];
    const rough = (high - low) / 5, unit = 10 ** Math.floor(Math.log10(rough)), step = [1, 2, 5, 10].map(times => times * unit).find(size => size >= rough) ?? unit * 10;
    return [Math.floor(low / step) * step, Math.ceil(high / step) * step];
}

export const DEFAULT_TILES: TilesNow = { size: TILE_SIZES.medium, sections: null };
