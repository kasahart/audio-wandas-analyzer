/**
 * The trend view's lanes: the levels of a folder's recordings over the time each was made, a lane per weighting and
 * level identity (unit, reference and whether calibrated: two of them never share an axis) and a line per channel. It decides nothing of what is drawn: the lines are kept by the backend under their keys
 * (python-backend/services/summary_trend.py) and the figure service draws and reads them. The screen's alone: where
 * the Figure is put, how high a lane is, and the names. Under the level lanes, a lane per kept image: one channel's
 * 1/3-octave band levels, a column a recording (where a column is, and that a stretch with no recording is not
 * painted, is the backend's: summary_trend.recording_columns).
 */
import type { FigureAnswers } from '../answers/figureRequests';
import { createFigure, type Figure, type FigureInspection, type FigureSpec, type FigureView, type FigureWords } from '../figure/index';

/** A line of the trend as the summary says it (the backend's `summary-trend` reply): its key where it can be drawn. */
export interface TrendLine {
    key?: string;
    channel: number;
    weighting: string;
    unit: string;
    ref: number;
    label: string;
    calibrated: boolean;
    count: number;
}

/** A recording far from the usual, as the summary names it (#954): its band farthest away and that band's difference. */
export interface TrendFar {
    path: string;
    time: string;
    distance: number;
    band: number;
    difference: number;
    /** Where its column is across (s since 1970): the trend marks it there when it is picked. */
    at: number;
    /** Its band levels kept as a line: with the usual's (TrendSpread.usualKey), its difference band by band is drawn. */
    key?: string;
}

/** How far each recording of a band image is from the usual: the differences' own image (its key) and the farthest. */
export interface TrendSpread {
    key?: string;
    /** The usual's band levels kept as a line: the base a recording's difference is drawn from. */
    usualKey?: string;
    usualOf: number;
    farthest: TrendFar[];
}

/** A band image of the trend as the summary says it: its key where it can be drawn. */
export interface TrendImage {
    key?: string;
    channel: number;
    bands: number;
    unit: string;
    ref: number;
    label: string;
    calibrated: boolean;
    count: number;
    spread?: TrendSpread;
}

/** What a band image lane shows: the band levels, or each recording's difference from the usual (#954). */
export type TrendBands = 'level' | 'spread';

/** An image as a lane draws it: the key drawn (its levels' or its differences'), and which. */
export type TrendShown = TrendImage & { key: string; shows: TrendBands; of: string };

/**
 * The images drawn, in the order they came: each is a lane of its own (its id: its key). Under `spread`, an image
 * whose differences are kept is drawn as them (the key of its spread); one without (fewer than three recordings)
 * keeps its levels.
 */
export const trendImages = (images: readonly TrendImage[], bands: TrendBands = 'level'): TrendShown[] => images.flatMap((image): TrendShown[] => {
    const spread = bands === 'spread' ? image.spread?.key : undefined;
    // `of`: the image whichever it shows (its levels' key): the place of its lane.
    if (spread !== undefined) return [{ ...image, key: spread, shows: 'spread', of: image.key ?? spread }];
    return image.key === undefined ? [] : [{ ...image, key: image.key, shows: 'level', of: image.key }];
});

/** Whether any image of a trend can be shown as its differences from the usual. */
export const hasSpread = (images: readonly TrendImage[]): boolean => images.some(image => image.spread?.key !== undefined);

/** A lane of the trend: the lines of one weighting and level identity, which may share an axis. */
export interface TrendLane {
    id: string;
    weighting: string;
    unit: string;
    label: string;
    calibrated: boolean;
    lines: Array<TrendLine & { key: string }>;
}

/**
 * The lanes of a trend, in the order its lines came: the lines with a key (two recordings or more), by weighting
 * and level identity. A line of one recording has no key and no lane: the screen says how many there are.
 */
export function trendLanes(lines: readonly TrendLine[]): TrendLane[] {
    const lanes = new Map<string, TrendLane>();
    for (const line of lines) {
        const { key } = line;
        if (key === undefined) continue;
        const id = JSON.stringify([line.weighting, line.unit, line.ref, line.label, line.calibrated]);
        const lane = lanes.get(id) ?? { id, weighting: line.weighting, unit: line.unit, label: line.label, calibrated: line.calibrated, lines: [] };
        lane.lines.push({ ...line, key });
        lanes.set(id, lane);
    }
    return [...lanes.values()];
}

/**
 * The spec the figure service draws a trend from: a lane of lines per weighting and level identity, each line its kept
 * answer. Each lane is on a value axis of its own (`axis: 'own'`): the figure service would otherwise match all the
 * lanes as one group, keep one level identity and leave the others' lines out. A heatmap lane likewise: a channel of
 * another unit or reference than the others (one calibrated, one not) would be left out.
 */
export function trendSpec(lanes: readonly TrendLane[], images: ReadonlyArray<TrendImage & { key: string }> = []): FigureSpec {
    return {
        lanes: [
            ...lanes.map(lane => ({ id: lane.id, kind: 'lines' as const, axis: 'own' as const, lines: lane.lines.map(line => ({ id: line.key, of: { key: line.key } })) })),
            ...images.map(image => ({ id: image.key, kind: 'image' as const, axis: 'own' as const, lines: [{ id: image.key, of: { key: image.key } }] })),
        ],
        keys: [
            ...lanes.flatMap(lane => lane.lines.map(line => ({ key: line.key, state: 'usable' as const, version: line.key, calibrated: line.calibrated }))),
            ...images.map(image => ({ key: image.key, state: 'usable' as const, version: image.key, calibrated: image.calibrated })),
        ],
    };
}

export interface TrendFigureDeps {
    document: Document;
    /** The element the Figure is put in (the screen's; shown while a trend is, hidden otherwise). */
    host: HTMLElement;
    readout?: HTMLElement;
    answers: FigureAnswers;
    words: FigureWords;
    /** The Figure's name for assistive technology. */
    label: string;
    /** A line's name as the screen writes it ("LAeq ch1"). */
    lineName(line: TrendLine): string;
    /** How a line is drawn: the screen's legend shows the same (a channel's own, shared/gui/trendChannelStyle.ts; R5). */
    lineMark(of: { channel: number }): TrendLineMark;
    /** A lane's name in its corner ("LAeq"). */
    laneName(lane: TrendLane): string;
    /** A band image's name, in its lane's corner and in the readout ("1/3 oct ch1"; its differences': "1/3 oct ch1 − usual"). */
    imageName(image: TrendImage, shows: TrendBands): string;
}

export interface TrendFigure {
    /**
     * Shows `lines` and, under them, `images` (as `bands` says) in a Figure `width` wide, its lanes in sight in a
     * `room` so high where they can be (CSS px); no lane at all hides it.
     */
    show(lines: readonly TrendLine[], images: readonly TrendImage[], width: number, room: number, bands?: TrendBands): void;
    /** The room changed: the Figure shown is made to fit it. */
    fit(width: number, room: number): void;
    /** Paints the Figure shown once more, asking for nothing: its lines' marks changed (the theme's colours). */
    repaint(): void;
    /** Marks a place across (a picked recording's column, s since 1970) with a line down every lane, or takes it away (null). */
    mark(at: number | null): void;
    /** Moves a zoom across so that the place `at` is in it, no wider or narrower (panned); nothing where it is already. */
    bring(at: number): void;
    hide(): void;
    shown(): boolean;
    inspect(): FigureInspection | null;
    dispose(): void;
}

/** The Figure's own room around its lanes (its axis below, the gap between two lanes): figure.ts MARGIN and LANE_GAP. */
const AROUND = 46, BETWEEN = 22;
/** A lane's height: as high as the room lets all of them stand in sight with the dates under them, between these (CSS px). */
const LANE_LEAST = 90, LANE_MOST = 150;

/** A line before its colour is known (none is drawn then), and a line's width as the Figure draws one by itself. */
const NO_COLOUR = '#7f7f7f', LINE_WIDTH = 1.25;

/** How a line is drawn: its colour, and how it is broken (`dash`, lengths on and off in CSS px; none is a whole line). */
export interface TrendLineMark { colour: string; dash: readonly number[] }

/** How high a Figure of `lanes` lanes `lane` high is. */
export const trendHeight = (lanes: number, lane: number): number => AROUND + lanes * lane + Math.max(0, lanes - 1) * BETWEEN;
/** How high each of `lanes` lanes is in a `room` so high (0: not known, as high as they get). */
export const trendLaneIn = (lanes: number, room: number): number => (room > 0 && lanes ? Math.max(LANE_LEAST, Math.min(LANE_MOST, Math.floor((room - trendHeight(lanes, 0)) / lanes))) : LANE_MOST);

/**
 * A zoom kept as the same images change what they show (levels ↔ differences from usual): each lane's own range goes
 * to the lane in the same place (its id is the key it draws); the frequency range stays, the colour range is left
 * behind where the lane now shows another quantity (dBFS → Δ dB). A lane no longer drawn takes nothing (the figure
 * service refuses a range of a lane its spec does not hold).
 */
export function movedView(view: FigureView, before: FigureSpec, after: FigureSpec): FigureView {
    if (!view.lanes) return view;
    const to = new Map(before.lanes.map((lane, at) => [lane.id, after.lanes[at]?.id]));
    const lanes = view.lanes.flatMap(item => {
        const lane = to.get(item.lane);
        if (lane === undefined) return [];
        return [lane === item.lane ? item : { lane, y: item.y }];
    });
    return { ...view, lanes };
}

/** `view` moved across, as wide as it was, so that `at` is in it (in the middle, or as near as the whole axis's ends let it). */
export function panned(view: FigureView, at: number, whole: readonly [number, number]): FigureView {
    if (!view.x) return view;
    const low = view.x[0] ?? whole[0], high = view.x[1] ?? whole[1];
    if (at >= low && at <= high) return view;
    const wide = high - low;
    const from = Math.max(whole[0], Math.min(whole[1] - wide, at - wide / 2));
    return { ...view, x: [from, from + wide] };
}

export function createTrendFigure(deps: TrendFigureDeps): TrendFigure {
    let figure: Figure | null = null;
    let view: FigureView | null = null;
    let shown: { spec: FigureSpec; places: string; names: Map<string, string>; marks: Map<string, { channel: number }>; lanes: Map<string, string>; width: number; height: number } | null = null;
    const leave = (): void => {
        figure?.dispose();
        figure = null;
        view = null;
        shown = null;
        deps.host.hidden = true;
    };
    return {
        show(lines, images, width, room, bands = 'level') {
            const lanes = trendLanes(lines);
            const pictures = trendImages(images, bands);
            if (!lanes.length && !pictures.length) { leave(); return; }
            const count = lanes.length + pictures.length, height = trendHeight(count, trendLaneIn(count, room));
            deps.host.hidden = false;
            if (!figure) {
                figure = createFigure({
                    document: deps.document, host: deps.host, requests: deps.answers.figure(), words: deps.words, waitingWords: true, size: { width, height }, label: deps.label,
                    ...(deps.readout ? { readout: deps.readout } : {}),
                    // A recording is a point: where recordings are far apart the line between them is only a join.
                    pointMarks: true,
                    lineStyle: line => {
                        // Asked as it is painted: the theme's colours when it is (roleColors.ts switches them in place).
                        const of = shown?.marks.get(line.id);
                        const own = of ? deps.lineMark(of) : undefined;
                        return { colour: own?.colour ?? NO_COLOUR, width: LINE_WIDTH, ...(own?.dash.length ? { dash: own.dash } : {}) };
                    },
                    lineLabel: line => shown?.names.get(line.id) ?? line.id,
                    laneTitle: id => shown?.lanes.get(id),
                    // An image lane's name in its corner (the Figure writes an image lane's label there).
                    laneLabel: id => shown?.lanes.get(id) ?? id,
                });
                figure.on('view', next => { view = next; if (shown) figure?.show(shown.spec, view); });
            } else figure.resize(width, height);
            const spec = trendSpec(lanes, pictures);
            // Other lines (another folder's, or after an update): the zoom was of the old ones. The same images shown as
            // their differences (or back) are the same recordings in the same columns: the zoom stays.
            const places = JSON.stringify([...lanes.map(item => item.id), ...pictures.map(image => image.of)]);
            if (shown && shown.places !== places) view = null;
            else if (shown && view) view = movedView(view, shown.spec, spec);
            shown = { spec, places, names: new Map([...lanes.flatMap(item => item.lines.map(line => [line.key, deps.lineName(line)] as const)), ...pictures.map(image => [image.key, deps.imageName(image, image.shows)] as const)]), marks: new Map<string, { channel: number }>([...lanes.flatMap(item => item.lines.map(line => [line.key, line] as const)), ...pictures.map(image => [image.key, image] as const)]), lanes: new Map([...lanes.map(item => [item.id, deps.laneName(item)] as const), ...pictures.map(image => [image.key, deps.imageName(image, image.shows)] as const)]), width, height };
            figure.show(spec, view);
        },
        repaint() {
            if (figure && shown) figure.show(shown.spec, view);
        },
        mark(at) {
            figure?.follow(at);
        },
        bring(at) {
            const whole = figure?.inspect().whole;
            if (!figure || !shown || !view || !whole) return;
            const next = panned(view, at, whole);
            if (next === view) return;
            view = next;
            figure.show(shown.spec, view);
        },
        fit(width, room) {
            if (!figure || !shown) return;
            const count = shown.lanes.size, height = trendHeight(count, trendLaneIn(count, room));
            if (shown.width === width && shown.height === height) return;
            shown = { ...shown, width, height };
            figure.resize(width, height);
        },
        hide: leave,
        shown: () => shown !== null,
        inspect: () => figure?.inspect() ?? null,
        dispose: leave,
    };
}

/** The line a picked recording's difference from usual is drawn as. */
export const TREND_DIFF_LINE = 'trend-diff';

/**
 * The spec of a picked recording's difference from usual (#954): one lane, a bar a band, of its kept band levels −
 * the usual's (the figure service takes the Δ of the two kept lines; 0 is the usual). None where either is not kept.
 */
export function trendDiffSpec(far: TrendFar, spread: TrendSpread, calibrated: boolean): FigureSpec | null {
    if (far.key === undefined || spread.usualKey === undefined) return null;
    return {
        lanes: [{ id: TREND_DIFF_LINE, kind: 'lines', axis: 'own', lines: [{ id: TREND_DIFF_LINE, of: { delta: { compare: far.key, base: [spread.usualKey] } } }] }],
        keys: [far.key, spread.usualKey].map(key => ({ key, state: 'usable' as const, version: key, calibrated })),
    };
}

export interface TrendDiffDeps {
    document: Document;
    host: HTMLElement;
    readout?: HTMLElement;
    answers: FigureAnswers;
    words: FigureWords;
    label: string;
    /** The difference's colour (a difference is green: R5), asked as it is painted. */
    colour(): string;
}

/** A picked recording's difference from usual, a bar a band: its own small Figure under the list. */
export interface TrendDiff {
    /** Draws `spec` (trendDiffSpec) `width` wide, or hides the Figure (null). */
    show(spec: FigureSpec | null, width: number): void;
    widen(width: number): void;
    repaint(): void;
    inspect(): FigureInspection | null;
    dispose(): void;
}

/** How high the difference's Figure is (one lane). */
const DIFF_LANE_PX = 130;

export function createTrendDiff(deps: TrendDiffDeps): TrendDiff {
    let figure: Figure | null = null;
    let shown: { spec: FigureSpec; width: number } | null = null;
    let view: FigureView | null = null;
    const height = trendHeight(1, DIFF_LANE_PX);
    const leave = (): void => {
        figure?.dispose();
        figure = null;
        shown = null;
        view = null;
        deps.host.hidden = true;
    };
    return {
        show(spec, width) {
            if (!spec) { leave(); return; }
            deps.host.hidden = false;
            if (!figure) {
                figure = createFigure({
                    document: deps.document, host: deps.host, requests: deps.answers.figure(), words: deps.words, waitingWords: true, size: { width, height }, label: deps.label,
                    ...(deps.readout ? { readout: deps.readout } : {}),
                    lineStyle: () => ({ colour: deps.colour(), width: LINE_WIDTH }),
                });
                figure.on('view', next => { view = next; if (shown && figure) figure.show(shown.spec, view); });
            } else if (shown?.width !== width) figure.resize(width, height);
            // Another recording's bars are of the same bands and lane: a zoom stays.
            shown = { spec, width };
            figure.show(spec, view);
        },
        widen(width) {
            if (!figure || !shown || shown.width === width) return;
            shown = { ...shown, width };
            figure.resize(width, height);
        },
        repaint() {
            if (figure && shown) figure.show(shown.spec, view);
        },
        inspect: () => figure?.inspect() ?? null,
        dispose: leave,
    };
}
