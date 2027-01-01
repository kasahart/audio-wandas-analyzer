/**
 * The comparison's spectrum overlay (比較台のスペクトルの重ね図) and its Δ lane: the figure spec, data only
 * (figure-design.md 第 4 節). This is all of the figure's code; what it draws, counts and reads is the figure
 * service's (python-backend/figures/).
 *
 * Lines are declared in the order they are drawn (仕様 1): the recordings with no role, the base (its recordings as a
 * set: whether it is one recording or their median is the figure service's to say, 計算ア, never the chart's; a
 * spectrum's group is never drawn a recording at a time), then compare 1 (the recording
 * compared), compare 2, 3 (the other slots). The Δ lane, on request, is compare 1 − the base. Ties of the pick go by
 * this order too (第 5 節 エ).
 *
 * A set of recordings (a base group; a compared condition, `compare`'s sets) may be drawn with its spread (`spread`):
 * each of its recordings as a thin line, the smallest to the largest at each point as a band, or both. As a band alone
 * its recordings are declared quiet: none is drawn until the pointer reads it. A compared condition's line is the mean
 * of its recordings, the base's then too, and the Δ lane is the difference of the two means with its interval
 * (services/combine_ops.py mean_difference_interval); a lone compared recording is measured from the base's median.
 *
 * Time signals (`signals`) are overlaid the same way on band lanes, except the base: no median is taken of sounds, so
 * each recording of the base is a line of its own, and the Δ lane is declared only against a base of one recording
 * (compare 1 − it, sample by sample).
 *
 * Images (`images`: a spectrogram, a roughness, a cepstrogram) are not overlaid: each recording is an image lane of
 * its own, in the same order (the base's recordings on screen, the compared ones, then those with no role). The
 * figure service looks at the lanes together: they show the same part and share one colour range.
 *
 * A trigger's events (`events`) are lines of one band lane over the time from their trigger, declared by the screen
 * in the order they are drawn (仕様 5): each recording's events by their number, a line each; a base group is one
 * line, the median of its recordings' events' means. No Δ lane: two recordings' events are not one another's.
 *
 * Two recordings' spectrograms laid over one another (`compareStack`: the comparison's choice beside its lines): one
 * image lane of two lines, the base's recording below and the compared one over it, and the answers of the Δ its
 * heights are faded by, named as the Δ lane names them (the compared recording's, the base's recordings'). The figure
 * service lays them over one another only where a place of the picture is one time and one frequency of both, fades
 * the heights by that Δ (a drawing rule, python-backend/figures/thinning.py fade_rows) and says why where it does not.
 * No Δ is made of the images.
 *
 * A lane a recording (`apart`: 「One lane per track」): the same lines, sounds or events not overlaid, each recording
 * on screen in a lane of its own, in the order the screen lists them (the tracks' own order, as the lanes always
 * were). No median and no Δ: every lane is one recording's own. The figure service looks at the lanes together (the
 * same part across, one range up).
 */
import type { FigureKey, FigureLine, FigureSpec } from '../figure/index';

/** A set's recordings as drawn: a thin line each, the band from the smallest to the largest, or both. */
export type SpreadDrawn = 'lines' | 'band' | 'both';

/** What a set's band is of: its recordings, smallest to largest, or the 95 % interval of their mean. */
export type BandOf = 'range' | 'interval';

/** Over this many, a set's recordings have no line of their own (a picture holds every one's points): its band alone. */
export const MEMBER_LINES_MOST = 60;

export interface CompareOverlayInputs {
    /** The recordings on screen with no role, in display order: drawn first, under the rest. */
    readonly others: readonly string[];
    /**
     * The base's recordings (the table's order; empty: none), declared as one set with the base role. Whether its line
     * is one recording or their median is decided by the figure service (計算ア, members.py), never here.
     */
    readonly base: readonly string[];
    /** The recording compared (compare 1), then the other slots' in slot order; a list is a condition: a set of recordings, one line. */
    readonly compare: ReadonlyArray<string | readonly string[]>;
    /** How a set's recordings are drawn beside its line; without it, its line alone. */
    readonly spread?: SpreadDrawn;
    /** What the band is of; without it, the smallest to the largest. Of an interval, the set's line is its mean. */
    readonly bandOf?: BandOf;
    /** Whether the Δ lane is shown (compare 1 − the base). */
    readonly delta: boolean;
    /** The step shown is the sound itself (time signals): band lanes, the base a recording at a time. */
    readonly signals?: boolean;
    /** The step shown is an image: a lane a recording (never overlaid, no Δ lane). */
    readonly images?: boolean;
    /** The step shown is a trigger's: these lines (events, or a base group's median of means), in this order, on one band lane. */
    readonly events?: readonly FigureLine[];
    /**
     * Not overlaid: a lane a recording on screen (lines, sounds, or a trigger's events by their recording). The
     * recordings' keys in the lanes' order, top to bottom (events: the lines are declared in that order already).
     */
    readonly apart?: readonly string[];
    /** How much of the start the step's values leave out (s; shared/recipe/settledStart.ts): every lane of lines shades it. */
    readonly settling?: number;
    /** Every key the lines name, each once, with the state and version answers/ gave it. */
    readonly keys: readonly FigureKey[];
}

/** The line ids: the base's, compare n's, the n-th recording with no role's, and the Δ's. */
export const OVERLAY_LINE = {
    base: 'base',
    /** A base recording's own line, where the base is drawn a recording at a time (time signals). */
    baseEach: (n: number): string => `base${n}`,
    compare: (n: number): string => `compare${n}`,
    /** The m-th recording's own line of a compared condition. */
    compareEach: (n: number, m: number): string => `compare${n}.${m}`,
    other: (n: number): string => `other${n}`,
    delta: 'delta',
} as const;

export const OVERLAY_LANE = 'overlay';
/** An image's lane, named by its one line. */
export const IMAGE_LANE = (line: string): string => `image-${line}`;
/** A recording's own lane where the lines are not overlaid, named by the recording's line. */
export const OWN_LANE = (line: string): string => `own-${line}`;
/** The recording's line of a lane that is one recording's (an image's, or its own lane of lines); null for any other lane. */
export const imageLaneLine = (lane: string): string | null => (lane.startsWith('image-') ? lane.slice('image-'.length) : lane.startsWith('own-') ? lane.slice('own-'.length) : null);
/** A trigger's event's line: its recording's line and the event's number from 1. */
export const eventLine = (line: string, number: number): string => `${line}#${number}`;
export const DELTA_LANE = 'delta';

/** Whether a line id is the base's (its one line, or one of its recordings' own). */
export const isBaseLine = (id: string): boolean => id === OVERLAY_LINE.base || /^base\d+$/u.test(id);

/** What a base group's line is in `spec`, and what the band beside it is of (null: none), as the report's file says them; null without a group's line. */
export function baseDrawn(spec: FigureSpec): { line: 'median' | 'mean'; band: 'min-max' | 'mean-95-interval' | null } | null {
    const base = spec.lanes.flatMap(lane => lane.lines).find(line => line.id === OVERLAY_LINE.base);
    const line = base && 'mean' in base.of && base.of.mean ? 'mean' : 'median';
    const keys = base && ('mean' in base.of && base.of.mean || 'median' in base.of && base.of.median) || [];
    return base && keys.length > 1 ? { line, band: base.interval ? 'mean-95-interval' : base.spread ? 'min-max' : null } : null;
}

/** Recordings (the tables' rows) as one line: one of them, or their median or mean. `role`: as what; null: on screen with no role. */
export interface LineSet { role: 'base' | 'compared' | null; rows: readonly string[]; by: 'recording' | 'median' | 'mean' }

/** What a line's numbers are of, for a program that makes them again: `of`, less `minus` for a Δ, and what the two ends beside it are where it has them. */
export interface LineOf { of: LineSet; minus: LineSet | null; ends: 'min-max' | 'mean-95-interval' | 'difference-95-interval' }

/** `used`: the keys the figure service took; `rowOf`: a key's row (none: the row is not known). */
export function lineOf(line: FigureLine, used: readonly string[], rowOf: (key: string) => string | undefined): LineOf {
    const { of } = line;
    const set = (role: LineSet['role'], keys: readonly string[], by: LineSet['by']): LineSet =>
        ({ role, rows: keys.filter(key => used.includes(key)).map(key => rowOf(key) ?? ''), by });
    if (of.delta) return { of: set('compared', [of.delta.compare], 'recording'), minus: set('base', of.delta.base, of.delta.of ?? 'median'), ends: 'difference-95-interval' };
    if (of.meanDelta) return { of: set('compared', of.meanDelta.compare, 'mean'), minus: set('base', of.meanDelta.base, 'mean'), ends: 'difference-95-interval' };
    const role = isBaseLine(line.id) ? 'base' : line.id.startsWith('compare') ? 'compared' : null;
    const [keys, by] = of.mean ? [of.mean, 'mean' as const] : of.median ? [of.median, 'median' as const] : [of.key ? [of.key] : [], 'recording' as const];
    return { of: set(role, keys, by), minus: null, ends: line.interval ? 'mean-95-interval' : 'min-max' };
}

/**
 * A picture's lines with a base group's recordings left out where the group's own line is among them (its spread): each
 * recording is counted once. Read off the lines themselves, so a picture still shown while the next is on its way is
 * counted as it was drawn.
 */
export const withoutBaseMembers = <T>(lines: readonly T[], idOf: (line: T) => string): T[] => {
    const grouped = lines.some(line => idOf(line) === OVERLAY_LINE.base);
    return lines.filter(line => !grouped || idOf(line) === OVERLAY_LINE.base || !isBaseLine(idOf(line)));
};

/** The compared recordings, where each is drawn as it is (a sound, an image, a lane of its own): a condition's, one after another. */
const comparedKeys = (s: CompareOverlayInputs): string[] => s.compare.flatMap(item => item);

const signalOverlay = (s: CompareOverlayInputs): FigureSpec => {
    const compare = comparedKeys(s);
    const lines: FigureLine[] = [
        ...s.others.map((key, at) => ({ id: OVERLAY_LINE.other(at + 1), of: { key } })),
        ...s.base.map((key, at) => ({ id: OVERLAY_LINE.baseEach(at + 1), of: { key }, role: 'base' })),
        ...compare.map((key, at) => ({ id: OVERLAY_LINE.compare(at + 1), of: { key }, role: `compare${at + 1}` })),
    ];
    const compared = compare[0];
    const delta = s.delta && compared !== undefined && s.base.length === 1;
    return {
        lanes: [
            { id: OVERLAY_LANE, kind: 'band', lines },
            ...(delta ? [{ id: DELTA_LANE, kind: 'band' as const, lines: [{ id: OVERLAY_LINE.delta, of: { delta: { compare: compared, base: [s.base[0]] } }, role: 'compare1' }] }] : []),
        ],
        keys: [...s.keys],
    };
};

const imageLanes = (s: CompareOverlayInputs): FigureSpec => {
    const lines: FigureLine[] = [
        ...s.base.map((key, at) => ({ id: OVERLAY_LINE.baseEach(at + 1), of: { key }, role: 'base' })),
        ...comparedKeys(s).map((key, at) => ({ id: OVERLAY_LINE.compare(at + 1), of: { key }, role: `compare${at + 1}` })),
        ...s.others.map((key, at) => ({ id: OVERLAY_LINE.other(at + 1), of: { key } })),
    ];
    return { lanes: lines.map(line => ({ id: IMAGE_LANE(line.id), kind: 'image' as const, lines: [line] })), keys: [...s.keys] };
};

/**
 * A lane a recording, of lines over one axis (`band`: of sounds), in the order of `order` (the recordings' keys). A
 * base recording's line on a lines lane is declared as the base is everywhere (its set, here of one: that recording's
 * own answer, 計算ア).
 */
const ownLanes = (s: CompareOverlayInputs, order: readonly string[], band: boolean): FigureSpec => {
    const lines: Array<[string, FigureLine]> = [
        ...s.base.map((key, at): [string, FigureLine] => [key, { id: OVERLAY_LINE.baseEach(at + 1), of: band ? { key } : { median: [key] }, role: 'base' }]),
        ...comparedKeys(s).map((key, at): [string, FigureLine] => [key, { id: OVERLAY_LINE.compare(at + 1), of: { key }, role: `compare${at + 1}` }]),
        ...s.others.map((key, at): [string, FigureLine] => [key, { id: OVERLAY_LINE.other(at + 1), of: { key } }]),
    ];
    const place = (key: string): number => { const at = order.indexOf(key); return at < 0 ? order.length : at; };
    // (A stable sort: recordings the order does not name keep their declared order, after the rest.)
    const lanes = [...lines].sort((a, b) => place(a[0]) - place(b[0])).map(([, line]) => ({ id: OWN_LANE(line.id), kind: band ? 'band' as const : 'lines' as const, lines: [line] }));
    return { lanes, keys: [...s.keys] };
};

/** A trigger's events a lane a recording: the lines as declared, each in the lane of its recording's line. */
const eventLanes = (lines: readonly FigureLine[], keys: readonly FigureKey[]): FigureSpec => {
    const lanes = new Map<string, FigureLine[]>();
    for (const line of lines) {
        const lane = OWN_LANE(line.id.split('#')[0]);
        lanes.set(lane, [...(lanes.get(lane) ?? []), line]);
    }
    return { lanes: [...lanes].map(([id, own]) => ({ id, kind: 'band' as const, lines: own })), keys: [...keys] };
};

/** A trigger's event is named as any answer (transport/figure_answers.py EVENT_MARK): its step's key, this mark, its number (or `mean`). */
export const eventKey = (key: string, event: number | 'mean'): string => `${key}#event:${event}`;

export const compareOverlay = (s: CompareOverlayInputs): FigureSpec => {
    const spec = overlaySpec(s);
    return s.settling === undefined ? spec : { ...spec, lanes: spec.lanes.map(lane => (lane.kind === 'lines' ? { ...lane, settling: s.settling } : lane)) };
};

/** Whether a set of `keys` is drawn with a band: as chosen, or with too many recordings for a line each. */
const banded = (keys: readonly string[], spread: SpreadDrawn | undefined): boolean => !!spread && keys.length > 1 && (spread !== 'lines' || keys.length > MEMBER_LINES_MOST);

/** A set's lines: its recordings' own under its one line, as `spread` has them (one recording has no spread). */
const setLines = (line: FigureLine, keys: readonly string[], each: (n: number) => string, spread: SpreadDrawn | undefined, bandOf: BandOf | undefined): FigureLine[] => {
    if (!keys.length) return [];
    if (!spread || keys.length < 2) return [line];
    const lined = keys.length <= MEMBER_LINES_MOST;
    const own = lined ? keys.map((key, at): FigureLine => ({ id: each(at + 1), of: { key }, ...(spread === 'band' ? { quiet: true } : {}) })) : [];
    return [...own, !banded(keys, spread) ? line : { ...line, ...(bandOf === 'interval' ? { interval: true } : { spread: true }) }];
};

const overlaySpec = (s: CompareOverlayInputs): FigureSpec => {
    if (s.events) return s.apart && s.events.length ? eventLanes(s.events, s.keys) : { lanes: [{ id: OVERLAY_LANE, kind: 'band', lines: [...s.events] }], keys: [...s.keys] };
    if (s.images) return imageLanes(s);
    if (s.apart) return ownLanes(s, s.apart, !!s.signals);
    if (s.signals) return signalOverlay(s);
    const baseKeys = [...s.base];
    const compared = s.compare[0];
    // Against a condition, both lines are means: their difference is then the difference of the two lines drawn.
    const ofMeans = compared !== undefined && typeof compared !== 'string';
    // An interval is of the mean: the base's line is its mean then, and the Δ is taken from it.
    const baseMean = ofMeans || (s.bandOf === 'interval' && banded(baseKeys, s.spread));
    const base = setLines({ id: OVERLAY_LINE.base, of: baseMean ? { mean: baseKeys } : { median: baseKeys }, role: 'base' }, baseKeys, OVERLAY_LINE.baseEach, s.spread, s.bandOf);
    const lines: FigureLine[] = [
        ...s.others.map((key, at) => ({ id: OVERLAY_LINE.other(at + 1), of: { key } })),
        ...base,
        ...s.compare.flatMap((item, at): FigureLine[] => {
            const id = OVERLAY_LINE.compare(at + 1), role = `compare${at + 1}`;
            return typeof item === 'string' ? [{ id, of: { key: item }, role }] : setLines({ id, of: { mean: [...item] }, role }, item, m => OVERLAY_LINE.compareEach(at + 1, m), s.spread, s.bandOf);
        }),
    ];
    const delta = s.delta && compared !== undefined && baseKeys.length > 0;
    const of = typeof compared === 'string' ? { delta: { compare: compared, base: baseKeys, ...(baseMean ? { of: 'mean' as const } : {}) } } : { meanDelta: { compare: [...compared ?? []], base: baseKeys } };
    return {
        lanes: [
            { id: OVERLAY_LANE, kind: 'lines', lines },
            ...(delta ? [{ id: DELTA_LANE, kind: 'lines' as const, lines: [{ id: OVERLAY_LINE.delta, of, role: 'compare1' }] }] : []),
        ],
        keys: [...s.keys],
    };
};

/** Two recordings' spectrograms laid over one another: their images' keys and the keys of the Δ their heights are faded by. */
export interface CompareStackInputs {
    /** The base's one recording's image (below) and the compared recording's (over it). */
    readonly base: string;
    readonly compare: string;
    /** The Δ the heights are faded by, as the Δ lane declares it: the compared recording's answer and the base's recordings'. */
    readonly fade: { readonly compare: string; readonly base: readonly string[] };
    readonly keys: readonly FigureKey[];
}

export const STACK_LANE = 'stack';

export const compareStack = (s: CompareStackInputs): FigureSpec => ({
    lanes: [{
        id: STACK_LANE,
        kind: 'image',
        lines: [
            { id: OVERLAY_LINE.baseEach(1), of: { key: s.base }, role: 'base' },
            { id: OVERLAY_LINE.compare(1), of: { key: s.compare }, role: 'compare1' },
        ],
        fade: { compare: s.fade.compare, base: [...s.fade.base] },
    }],
    keys: [...s.keys],
});
