/**
 * The Tracks screen's cursor spectrum (カーソルスペクトル): the figure spec, data only (figure-design.md 第 4 節).
 * This is all of the figure's code; what it draws, counts and reads is the figure
 * service's (python-backend/figures/), of the answers the backend keeps by key (python-backend/services/tracks_answers.py).
 *
 * A line is one channel of one recording at the cursor. Lines are declared in the order they are drawn (仕様 1): the
 * tracks' rows top to bottom, each row's channels in order, so the last row is drawn on top; the order never follows
 * the levels (it does not change while playing).
 *
 * One lane holds the lines of one unit and reference (仕様 2: a lane's value axis is of one). Recordings in other
 * units or references (a sound pressure in Pa beside an acceleration, or beside an uncalibrated recording) are each
 * on a lane of their own, one above another over one frequency axis (`"axis": "own"`: the figure service matches a
 * lane's lines among its own keys). The lanes are in the order their first line is declared. With one unit and
 * reference there is one lane.
 *
 * A channel with no kept answer (its answer is on its way, failed, or its cursor is past the recording's end) has no
 * line here: the screen leaves it out of `lines`. While an answer is on its way the screen shows the spec it showed
 * last (the Figure keeps its last picture).
 *
 * The harmonic lines (高調波の目安線) are of a point the user clicked on one line: the spec names that line and the
 * frequency they start from, on the line's lane, and the figure service places a line at each whole multiple; with
 * the line gone from the figure, there are none. Where they start from is the click's (harmonicsAfterClick): the
 * line's peak mark beside the place clicked (wandas found the peaks; the figure service marked them), or the place
 * itself. Nothing is computed of the spectrum here.
 *
 * The level axis with nothing typed is of the whole recordings, not of the window at the cursor (#1060, #1062): each
 * lane names its lines' whole-recording level extents (`scaleWith`: the whole-file STFT's for a spectrum, the band
 * levels' across the recording for 1/N-octave bands, as each cursor answer names it), and the figure service takes
 * them into its automatic range with the lines' own values. Which of them are of the lane's unit and reference is the figure service's to decide.
 *
 * A line held (runtime/tracks/heldSpectrum.ts: one recording at a time of its own) is of the same kind of answer. It is
 * declared before the others of its lane, so it is drawn behind them, and it never changes which lane comes first.
 *
 * The user may turn the peak marks off (the ▼ button on the spectrum's own bar): each lane then says `"peaks": false` and no
 * harmonic lines are asked for (the screen takes no click as a start of them).
 */
import type { FigureKey, FigureLane, FigureSpec } from '../figure/index';

/** What a channel's levels are in: its unit, reference value and reference label (the backend's level identity). */
export interface CursorLevel {
    readonly unit: string;
    readonly ref: number;
    readonly label: string;
}

/** One channel's line at the cursor, in the order the rows show them. */
export interface CursorSpectrumLine {
    /** The line's id: its track and channel (cursorLineId), the same whatever the cursor. */
    readonly id: string;
    /** The kept answer's key (its version is the key itself: tracks_answers.py). */
    readonly key: string;
    readonly level: CursorLevel;
    /** Whether the channel is calibrated: the axis and the line say so (R4); calibrated and not share a lane. */
    readonly calibrated: boolean;
    /**
     * The key of the whole recording's level extent of what the line is (its cursor answer's `extent`):
     * the lane's automatic level axis is decided with it, so the axis stays still as the cursor moves (#1060, #1062).
     * None where the answer names none (the backend's store refused it): the axis is then of the lines alone.
     */
    readonly extent?: string;
}

/** What the harmonic lines are of: the line clicked (its id) and the frequency they start from (Hz). */
export interface CursorHarmonics {
    readonly line: string;
    readonly at: number;
}

/**
 * How near a peak's mark, or the harmonic lines' first line, a click is to be taken as on it: this share of the range
 * shown across (on a log axis, of its logarithm). About 12 px of a plot 600 px wide.
 */
export const HARMONICS_CLICK_REACH = 0.02;

/** What a click on a line sees of the picture on show. */
export interface HarmonicsClick {
    /** The line clicked and the frequency of its point read (Hz). */
    readonly line: string;
    readonly x: number;
    /** The pointer was on the point itself (FigurePick.near), not only over its place across in the plot's empty part. */
    readonly near: boolean;
    /** The lines of the lane clicked: the harmonic lines are drawn in the lane of their own line only (lanes are per unit). */
    readonly lane: readonly string[];
    /** The range shown across, and whether its axis is a log axis. */
    readonly range: readonly [number, number];
    readonly log: boolean;
    /** The frequencies of the peak marks on the line clicked (the figure service's guide lines of it). */
    readonly peaks: readonly number[];
    /**
     * The peak marks of every line of the lane clicked. Off every point the line read is the one nearest the pointer
     * in height, which on the lower part of a peak's side is another line's floor: the mark beside the click across
     * says whose peak was clicked.
     */
    readonly marks: ReadonlyArray<{ readonly line: string; readonly at: number }>;
}

/**
 * The harmonic lines after a click on a line's point. A click on the first of the lines shown (on their own line, or
 * anywhere along its height in the empty part of the lane it is drawn in) takes them away. Any other click on a line starts them from
 * the line's peak mark beside the place clicked, and where none is beside it from the place itself. A click off every
 * point of a line (`near` false: the figure still reads the point under the pointer there) starts them only from a
 * peak mark beside it across, which is how the steep side of a peak is clicked; anywhere else it is the plot's empty
 * part and starts none, since lines drawn from it would be of a place the user never pointed at. Which mark is beside a click is the screen's, as which button a click is on: the
 * marks' frequencies are the figure service's, and none is found here.
 */
export const harmonicsAfterClick = (now: CursorHarmonics | null, click: HarmonicsClick): CursorHarmonics | null => {
    if (!(click.x > 0)) return now;
    const low = Math.min(...click.range), high = Math.max(...click.range);
    const apart = (one: number, other: number): number => {
        if (!(high > low)) return Infinity;
        if (!click.log) return Math.abs(one - other) / (high - low);
        return one > 0 && other > 0 && low > 0 ? Math.abs(Math.log(one / other)) / Math.log(high / low) : Infinity;
    };
    if (now && (now.line === click.line || (!click.near && click.lane.includes(now.line))) && apart(click.x, now.at) <= HARMONICS_CLICK_REACH) return null;
    const nearest = click.peaks.reduce<number | null>((best, peak) => (best === null || apart(click.x, peak) < apart(click.x, best) ? peak : best), null);
    const beside = nearest !== null && apart(click.x, nearest) <= HARMONICS_CLICK_REACH ? nearest : null;
    // Off every point: only a peak mark beside the click across is clicked (the steep side of a peak is a long way
    // from its points, yet on the line), whichever line of the lane it is on. Elsewhere it is the plot's empty part.
    if (!click.near) {
        // The nearest mark across, of any line of the lane; at the same distance the line read's own (two lines of a
        // lane often have a mark at the same frequency: the same machine's tone).
        const mark = click.marks.reduce<{ line: string; at: number } | null>((best, item) => (best === null || apart(click.x, item.at) < apart(click.x, best.at) ? item : best), null);
        if (beside !== null && (mark === null || apart(click.x, beside) <= apart(click.x, mark.at))) return { line: click.line, at: beside };
        return mark !== null && apart(click.x, mark.at) <= HARMONICS_CLICK_REACH ? { line: mark.line, at: mark.at } : now;
    }
    return { line: click.line, at: beside ?? click.x };
};

/** The multiple a guide line is of the harmonic lines' first (1: the first itself); null for any other guide. */
export const harmonicOf = (guide: { readonly id?: string }): number | null => {
    const found = /^harmonic:(\d+)$/u.exec(guide.id ?? '');
    return found ? Number(found[1]) : null;
};

/** A line's id: the track (its id, the same while the track lives) and the channel's index from 0. */
export const cursorLineId = (track: string, channel: number): string => `${track}:${channel}`;
/** The track and channel a line id names; null for any other id. */
export const cursorLineOf = (id: string): { track: string; channel: number } | null => {
    const at = id.lastIndexOf(':');
    const channel = at > 0 ? Number(id.slice(at + 1)) : Number.NaN;
    return Number.isInteger(channel) && channel >= 0 ? { track: id.slice(0, at), channel } : null;
};

/** The id of a line held, of the same track and channel as a cursor line. */
export const heldLineId = (track: string, channel: number): string => `held:${cursorLineId(track, channel)}`;
/** The track and channel a held line's id names; null for any other id. */
export const heldLineOf = (id: string): { track: string; channel: number } | null => (id.startsWith('held:') ? cursorLineOf(id.slice('held:'.length)) : null);

/** The lane of the first unit and reference declared; the others are named after their place (cursorLane). */
export const CURSOR_LANE = 'spectrum';
export const cursorLane = (at: number): string => (at === 0 ? CURSOR_LANE : `${CURSOR_LANE}-${at + 1}`);

/** One name per unit, reference and label: two levels with the same name are on one lane. */
const levelName = (level: CursorLevel): string => JSON.stringify([level.unit, level.ref, level.label]);

/** A lane's `scaleWith`: its lines' whole-file extents, each once, in the lines' order; nothing when none is known. */
const extentsOf = (group: readonly CursorSpectrumLine[]): { scaleWith: string[] } | Record<string, never> => {
    const extents = [...new Set(group.flatMap(line => (line.extent !== undefined ? [line.extent] : [])))];
    return extents.length ? { scaleWith: extents } : {};
};

/** A held line is read with the cursor's line of its own channel: a read of either says the level of both. */
const besideOf = (line: CursorSpectrumLine, group: readonly CursorSpectrumLine[]): { beside: string } | Record<string, never> => {
    const of = heldLineOf(line.id), now = of && cursorLineId(of.track, of.channel);
    return now !== null && group.some(other => other.id === now) ? { beside: now } : {};
};

/**
 * The spec of these lines; null with no line (a lane of no line is not a figure: the screen says there is no data). `listen`: the band every ▶ plays through (it, or `without` it everything else, shaded on every lane, a guide
 * line at each edge). `held`: the lines held, behind the others of their unit and reference.
 */
export const cursorSpectrum = (lines: readonly CursorSpectrumLine[], harmonics: CursorHarmonics | null = null, peaks = true, listen: { low: number; high: number; without?: boolean } | null = null, held: readonly CursorSpectrumLine[] = []): FigureSpec | null => {
    const all = [...lines, ...held];
    if (!all.length) return null;
    const groups = new Map<string, CursorSpectrumLine[]>();
    for (const line of all) {
        const name = levelName(line.level);
        groups.set(name, [...(groups.get(name) ?? []), line]);
    }
    const own = groups.size > 1;
    const lanes: FigureLane[] = [...groups.values()].map(group => [...group.filter(line => held.includes(line)), ...group.filter(line => !held.includes(line))]).map((group, at) => ({
        id: cursorLane(at),
        kind: 'lines' as const,
        lines: group.map(line => ({ id: line.id, of: { key: line.key }, ...besideOf(line, group) })),
        ...(own ? { axis: 'own' as const } : {}),
        ...(peaks ? {} : { peaks: false }),
        ...(peaks && harmonics && group.some(line => line.id === harmonics.line) ? { harmonics: { line: harmonics.line, at: harmonics.at } } : {}),
        ...(listen ? { listen: { low: listen.low, high: listen.high, ...(listen.without ? { without: true } : {}) } } : {}),
        ...extentsOf(group),
    }));
    // Each key once: two tracks of one file at one place name the same kept answer.
    const keys = new Map<string, FigureKey>();
    for (const line of all) {
        if (!keys.has(line.key)) keys.set(line.key, { key: line.key, state: 'usable', version: line.key, level: { ...line.level }, calibrated: line.calibrated });
    }
    // The extents are named for the scale only: no line, no member (a key's version is the key itself).
    for (const line of all) {
        if (line.extent !== undefined && !keys.has(line.extent)) keys.set(line.extent, { key: line.extent, state: 'usable', version: line.extent });
    }
    return { lanes, keys: [...keys.values()] };
};
