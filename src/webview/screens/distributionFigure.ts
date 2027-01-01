/**
 * The entry screen's distribution of a table column: a bins lane of the Figure per group, in the
 * screen's own box. It decides nothing of what is drawn: the spec names the column, each group's rows and the rows
 * holding a role, and the figure service bins, counts and reads (python-backend/figures/). The screen's alone: where the
 * Figure is put, how high a lane is, the names (a group's, a row's, the column's), and, where the screen asks for it and
 * the rows in view are few enough, a small picture of each recording at its value in place of the bars and dots.
 */
import type { FigureAnswers } from '../answers/figureRequests';
import { createFigure, type Figure, type FigureColumn, type FigureInspection, type FigureSelection, type FigureSpec, type FigureView, type FigureWords } from '../figure/index';

/** A distribution as the entry screen has it: a number column of its table, its rows by group, the rows holding a role. */
export interface DistributionInput {
    /** The column's values (its key, its version, a value per table row). */
    column: FigureColumn;
    /** The column's name, as its axis writes it. */
    columnName: string;
    /** Each group, in the order they are shown: its name and its rows' keys. */
    groups: ReadonlyArray<{ name: string; rows: readonly string[] }>;
    /** A group's name as the screen writes it (its lane's corner, the readout). */
    groupLabel(name: string): string;
    /** The rows holding a role (a slot's recording). */
    roles: ReadonlyArray<{ row: string; role: string }>;
    rowName(row: string): string;
    /** The range of the value selected in the table (its filter), or none. */
    selection: { low: number; high: number; closed?: boolean } | null;
    /** What the axes are of (the column and the grouping): another one starts whole, its zoom forgotten. */
    axes: string;
    /** Each recording as a picture at its value, where they are few enough and fit (picturesOnAxis); left out: bars and dots. */
    pictures?: boolean;
    /** How high a lane would be with nothing under the distribution (CSS px): whether the pictures fit is decided by that height, so that what stands there when they do not never decides it. */
    pictureLane?: number;
    /** A press or a drag on a lane goes to a recording (`goTo`), not to a bar's range or a zoom. */
    goes?: boolean;
    /** The row chosen in the table (its picture is marked). */
    chosen?: string | null;
}

/** How the rows are shown: as pictures, as dots (one a recording) or as bars; `why`, where pictures were asked for: too many are in view, or their values lie too close together for the room. */
export type RowsShown = { as: 'pictures' | 'dots' | 'counts'; inView: number; why?: 'many' | 'close' };

export interface DistributionFigureDeps {
    document: Document;
    /** The element the Figure is put in (the screen's; shown while a distribution is, hidden otherwise). */
    host: HTMLElement;
    /** The screen's readout row for the distribution. */
    readout?: HTMLElement;
    answers: FigureAnswers;
    words: FigureWords;
    /** A role's colour ('base', 'compare1'…), as every screen paints it (R5): a slot's line is drawn in it. */
    roleColour(role: string | undefined): string | undefined;
    /** A bar or an empty place clicked, or an Alt+drag: the range of the value picked (`closed`: up to the top of the axis, which it takes). */
    pickRange(range: { low: number; high: number; closed?: boolean }): (() => void) | void;
    /** A row's dot, tick, role line or picture clicked (`picture`: its picture). */
    pickRow(row: string, picture: boolean): (() => void) | void;
    /** A lane pressed, or dragged across, where the input says so (`goes`): the value there, or the row read (FigureSignals.scrub). */
    goTo?(at: { group: string; value: number | null; row?: string; done: boolean }): (() => void) | void;
    /** The rows shown as pictures, each with the element its picture goes in (none: no pictures). */
    pictures?(items: ReadonlyArray<{ row: string; host: HTMLElement; size: { width: number; height: number } }>): void;
    /** How the rows are shown changed. */
    shownAs?(shown: RowsShown): void;
    /** A picture was drawn (or none could be): for the screen to put the lanes in view. */
    drawn?(): void;
}

export interface DistributionFigure {
    /** Shows `input` in a Figure `width` wide, each group's lane `lane` high (CSS px). */
    show(input: DistributionInput, width: number, lane: number): void;
    hide(): void;
    /** Whether a distribution is shown now. */
    shown(): boolean;
    inspect(): FigureInspection | null;
    /** The rows shown as pictures, by row: where each is (px from the Figure's top left); empty while none are. */
    pictures(): ReadonlyMap<string, PictureBox>;
    /** Where a row in view is (px from the Figure's top left): its value across, its group's lane up and down. */
    place(row: string): { x: number; top: number; bottom: number } | null;
    dispose(): void;
}

/** The most recordings in view shown as pictures: more are bars, whose heights tell a crowd better. */
export const PICTURED_MOST = 60;
/** The room over a lane's highest picture, and between two pictures (CSS px). */
const STACK_ROOM = 12, STACK_GAP = 2;
/** A picture's widths (CSS px), by the lane's length at first, and its height by its width; the least a picture shows of itself under the next one. */
const PICTURE = { most: 66, least: 30, high: 0.64, shows: 7 } as const;

export interface PictureBox { left: number; top: number; width: number; height: number }

/**
 * Where each row's picture stands (配置: places on the canvas alone): its middle at the row's place `x` across, on the
 * lane's foot, or on the lowest picture it would not cover part of. All are of one size, by the lane's length; stacks
 * higher than a lane take smaller pictures, then lie over one another in part. Null: they have no room even so.
 */
export function picturesOnAxis(lanes: ReadonlyArray<{ frame: PictureBox; rows: ReadonlyArray<{ key: string; x: number }> }>): { size: { width: number; height: number }; boxes: Map<string, PictureBox> } | null {
    const first = Math.round(Math.max(PICTURE.least, Math.min(PICTURE.most, Math.min(...lanes.map(lane => lane.frame.width)) / 10)));
    for (let width = first; ; width = Math.max(PICTURE.least, width - 4)) {
        const height = Math.round(width * PICTURE.high);
        const stacked = lanes.map(({ frame, rows }) => {
            const tops: number[] = [];
            const levels = [...rows].sort((a, b) => a.x - b.x).map(row => {
                const free = tops.findIndex(last => row.x - last >= width + STACK_GAP), level = free < 0 ? tops.length : free;
                tops[level] = row.x;
                return { ...row, level };
            });
            const room = frame.height - STACK_ROOM - height;
            return { frame, levels, rise: tops.length > 1 ? Math.min(height + STACK_GAP, room / (tops.length - 1)) : height + STACK_GAP };
        });
        const whole = stacked.every(lane => lane.rise >= height + STACK_GAP - 0.01);
        if (!whole && width > PICTURE.least) continue;
        if (stacked.some(lane => lane.rise < PICTURE.shows)) return null;
        const boxes = new Map(stacked.flatMap(({ frame, levels, rise }) => levels.map(({ key, x, level }) => [key, { left: x - width / 2, top: frame.top + frame.height - height - level * rise, width, height }] as const)));
        return { size: { width, height }, boxes };
    }
}

/** Before a group's name in its lane's id: a lane's id is never empty, and a group's name can be (ungrouped, or a blank cell). */
export const BINS_LANE_ID = 'group:';
/** How the figure service ends the name of a lane's rows (its bars', its role lines' names end otherwise). */
const BINS_ROWS = ':rows';
/** The Figure's own room around its lanes (its axis below, the gap between two lanes): figure.ts MARGIN and LANE_GAP. */
const AROUND = 46, BETWEEN = 22;

/** How high a Figure of `groups` lanes `lane` high is. */
export const distributionHeight = (groups: number, lane: number): number => AROUND + groups * lane + Math.max(0, groups - 1) * BETWEEN;

/** How high each of `groups` lanes is in a Figure `height` high. */
export const distributionLane = (height: number, groups: number): number => Math.floor((height - AROUND - Math.max(0, groups - 1) * BETWEEN) / Math.max(1, groups));

export function createDistributionFigure(deps: DistributionFigureDeps): DistributionFigure {
    // A filter with one end (score ≥ 0.5) is sent with the largest number as its other: the request has no infinite ones.
    const finite = (end: number): number => Math.max(-Number.MAX_VALUE, Math.min(Number.MAX_VALUE, end));
    const selectionOf = (input: DistributionInput): FigureSelection | null => (input.selection ? [finite(input.selection.low), finite(input.selection.high), input.selection.closed === true] : null);
    let figure: Figure | null = null;
    let view: FigureView | null = null;
    let shown: { spec: FigureSpec; input: DistributionInput } | null = null;
    // ---- the rows as pictures: a layer over the canvas that takes no input (the Figure's gestures go on through it)
    const layer = deps.document.createElement('div');
    layer.className = 'entry-dist-pictures';
    layer.setAttribute('aria-hidden', 'true');
    const hosts = new Map<string, HTMLElement>();
    let boxes = new Map<string, PictureBox>();
    let places = new Map<string, { x: number; top: number; bottom: number }>();
    let laneHigh = 0;
    let readRow: string | null = null, told = '';
    const tellShown = (now: RowsShown): void => { const text = `${now.as} ${now.inView} ${now.why ?? ''}`; if (text !== told) { told = text; deps.shownAs?.(now); } };
    const drop = (keep: ReadonlySet<string>): void => { for (const [key, host] of [...hosts]) if (!keep.has(key)) { host.remove(); hosts.delete(key); } };
    /** The row whose picture is at a place of the canvas: the one on top where they lie over one another. */
    const pictureAt = (x: number, y: number): string | null => {
        let found: string | null = null, top = Infinity;
        for (const [key, box] of boxes) if (x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height && box.top < top) { found = key; top = box.top; }
        return found;
    };
    const mark = (): void => {
        for (const [key, host] of hosts) {
            host.classList.toggle('is-read', key === readRow);
            host.classList.toggle('is-chosen', key === shown?.input.chosen);
        }
    };
    /** Lays the pictures at the places the picture on screen gives, or takes them off where they are too many. */
    const place = (): void => {
        const lanes = figure?.inspect().lanes ?? [];
        // (On its way with nothing to show meanwhile: the pictures stay as they are.)
        if (shown?.input.pictures && !lanes.length && figure?.inspect().waiting) return;
        places = new Map(shown?.input.goes ? lanes.flatMap(({ bins, frame }) => (bins ? [...bins.dots, ...bins.ticks].filter(row => row.px >= frame.left - 0.5 && row.px <= frame.left + frame.width + 0.5).map(row => [row.key, { x: row.px, top: frame.top, bottom: frame.top + frame.height }] as const) : [])) : []);
        const seen = shown?.input.pictures ? lanes.flatMap(lane => {
            if (!lane.bins) return [];
            const { left, width } = lane.frame;
            return [{ frame: lane.frame, rows: [...lane.bins.dots, ...lane.bins.ticks].filter(row => row.px >= left - 0.5 && row.px <= left + width + 0.5) }];
        }) : [];
        const inView = seen.reduce((sum, lane) => sum + lane.rows.length, 0);
        const lay = (more: number): ReturnType<typeof picturesOnAxis> => picturesOnAxis(seen.map(lane => ({ frame: { ...lane.frame, height: lane.frame.height + more }, rows: lane.rows.map(row => ({ key: row.key, x: row.px })) })));
        // (They fit by the height the lanes have without the row under them; until the lanes have it, there are none yet.)
        const more = Math.max(0, (shown?.input.pictureLane ?? laneHigh) - laneHigh);
        const few = seen.length > 0 && inView <= PICTURED_MOST, fit = few && lay(more) !== null;
        const laid = fit ? lay(0) : null;
        const was = boxes.size > 0;
        boxes = laid?.boxes ?? new Map<string, PictureBox>();
        // (Those a selected range does not take are faint, as their dots are.)
        const out = new Set(lanes.flatMap(lane => (lane.bins?.nPicked === undefined ? [] : [...lane.bins.dots, ...lane.bins.ticks].filter(row => row.picked !== true).map(row => row.key))));
        const roles = new Map(shown?.input.roles.map(item => [item.row, item.role]) ?? []);
        drop(new Set(boxes.keys()));
        layer.hidden = !boxes.size;
        const items = [...boxes].map(([key, box]) => {
            let host = hosts.get(key);
            if (!host) {
                host = deps.document.createElement('div');
                host.className = 'entry-dist-picture';
                host.dataset.key = key;
                hosts.set(key, host);
                layer.append(host);
            }
            host.style.left = `${box.left}px`;
            host.style.top = `${box.top}px`;
            host.style.width = `${box.width}px`;
            host.style.height = `${box.height}px`;
            // (The upper of two that lie over one another in part covers the lower.)
            host.style.zIndex = String(Math.round(10_000 - box.top));
            const colour = roles.has(key) ? deps.roleColour(roles.get(key)) : undefined;
            if (colour) host.style.setProperty('--role', colour); else host.style.removeProperty('--role');
            host.classList.toggle('has-role', !!colour);
            host.classList.toggle('is-out', out.has(key));
            return { row: key, host, size: { width: box.width, height: box.height } };
        });
        mark();
        deps.pictures?.(items);
        const drawnAs = lanes.some(lane => lane.bins?.dots.length) ? 'dots' : 'counts';
        tellShown(fit && inView ? { as: 'pictures', inView } : { as: drawnAs, inView, ...(shown?.input.pictures && inView ? { why: few ? 'close' : 'many' } : {}) });
        // (The bars and dots go as the pictures come, and come back as they go.)
        if (was !== boxes.size > 0 && shown) figure?.show(shown.spec, view, selectionOf(shown.input));
    };
    /** The distribution on its way is the one shown, with another recording in a role: it stays drawn meanwhile. */
    let sameRows = false;
    const distributed = (spec: FigureSpec): string => JSON.stringify([spec.keys, spec.lanes.map(lane => [lane.id, 'rows' in lane ? lane.rows : null])]);
    const leave = (): void => {
        boxes = new Map();
        readRow = null;
        told = '';
        places = new Map();
        drop(new Set());
        layer.remove();
        deps.pictures?.([]);
        figure?.dispose();
        figure = null;
        view = null;
        shown = null;
        deps.host.hidden = true;
    };
    return {
        show(input, width, lane) {
            const height = distributionHeight(input.groups.length, lane);
            laneHigh = lane;
            deps.host.hidden = false;
            if (shown && shown.input.axes !== input.axes) view = null;
            if (!figure) {
                figure = createFigure({
                    document: deps.document, host: deps.host, requests: deps.answers.figure(), words: deps.words, waitingWords: true, size: { width, height }, label: input.columnName,
                    ...(deps.readout ? { readout: deps.readout } : {}),
                    laneLabel: id => shown?.input.groupLabel(id.slice(BINS_LANE_ID.length)) ?? id.slice(BINS_LANE_ID.length),
                    lineLabel: line => (line.key !== undefined ? shown?.input.rowName(line.key) ?? line.key : line.id),
                    columnName: () => shown?.input.columnName ?? '',
                    // A slot's line in its role's colour, as its badge and the comparison's legend (R5): the Figure has none of its own.
                    lineStyle: line => ({ colour: deps.roleColour(line.role) ?? '#7f7f7f', width: 1.25 }),
                    scrubs: () => shown?.input.goes === true, keepWhileWaiting: () => sameRows,
                    rowPictures: () => (boxes.size ? { at: (_lane, x, y) => pictureAt(x, y) } : null),
                });
                deps.host.append(layer);
                // (The pictures go with the axis at once: the last picture is shown on the range asked for meanwhile.)
                figure.on('view', next => { view = next; if (shown) { figure?.show(shown.spec, view, selectionOf(shown.input)); place(); } });
                figure.on('read', line => { readRow = line?.row ?? null; mark(); });
                figure.on('range', range => deps.pickRange({ low: range.x[0], high: range.x[1], ...(range.closed ? { closed: true } : {}) }));
                figure.on('scrub', at => deps.goTo?.({ group: at.lane.slice(BINS_LANE_ID.length), value: at.x, ...(at.row !== undefined ? { row: at.row } : {}), done: at.done }));
                figure.on('pick', read => (read.point.key !== undefined ? deps.pickRow(read.point.key, boxes.has(read.point.key) && read.line.endsWith(BINS_ROWS)) : undefined));
                figure.on('picture', () => { place(); deps.drawn?.(); });
            } else figure.resize(width, height);
            deps.answers.column(input.column);
            const spec: FigureSpec = {
                lanes: input.groups.map(group => ({
                    id: BINS_LANE_ID + group.name, kind: 'bins' as const, column: input.column.key, rows: [...group.rows],
                    lines: input.roles.filter(item => group.rows.includes(item.row)).map(item => ({ id: `${group.name}:${item.role}`, role: item.role, of: { key: item.row } })),
                })),
                keys: [{ key: input.column.key, state: 'usable', version: input.column.version }],
            };
            sameRows = !!shown && distributed(shown.spec) === distributed(spec);
            shown = { spec, input };
            figure.show(spec, view, selectionOf(input));
            place();
        },
        hide: leave,
        shown: () => shown !== null,
        inspect: () => figure?.inspect() ?? null,
        pictures: () => boxes,
        place: row => places.get(row) ?? null,
        dispose: leave,
    };
}
