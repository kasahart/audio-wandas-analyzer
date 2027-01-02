/**
 * The comparison's spectrum overlay on screen (figure-design.md 第 4 節 screens/): one Figure with the overlay
 * lane and, on request, the Δ lane under it, sharing the axis across. It hands the Figure the spec
 * (charts/compareOverlay.ts) made of the comparison's recordings and the comparison's specified range, and turns the
 * Figure's signals into the comparison's state: a zoom, a pan, a box, a double click's reset or a typed range (view)
 * sets the range; nothing else is acted on (the old overlay's click acted on a trigger's event line only, and a spectrum
 * has none; it had no Alt+drag and no Shift+drag). It counts nothing, picks nothing and draws nothing itself: the
 * sets, counts and calibration words it hands the legend are the figure service's (計算ア), only mapped back from
 * keys to recordings.
 *
 * The Figure lives while the overlay is shown: hidden, it is disposed (its holdings released, 第 6 節); shown again,
 * a new one is made.
 */
import { baseDrawn, compareOverlay, DELTA_LANE, lineOf, type LineOf, eventKey, eventLine, imageLaneLine, isBaseLine, OVERLAY_LANE, OVERLAY_LINE, OWN_LANE, withoutBaseMembers, type CompareOverlayInputs, type BandOf, type SpreadDrawn } from '../charts/compareOverlay';
import { secondsText } from '../../shared/utils/numberText';
import type { FigureAnswers } from '../answers/figureRequests';
import { answersLetGo } from '../answers/figureKeys';
import { createFigurePngs, type FigurePng } from './figurePng';
import { createDeltaHeadline, type DeltaHeadline } from './deltaHeadline';
import { createConditionTable, type ConditionTableView } from './conditionTable';
import { conditionTable } from '../charts/conditionTable';
import { createPlaceMarks } from './markedPlace';
import { createPictureFrame, type PictureGestures } from './pictureFrame';
import { createFigure, type Figure, type FigureInspection, type FigureKey, type FigureLine, type FigureLineName, type FigureMembers, type FigureSpec, type FigureTable, type FigureView, type FigureWords } from '../figure/index';

/** A condition compared: its line, and its recordings by path (the ones no picture can be had of too). */
export interface ComparedSet { readonly line: string; readonly members: readonly string[] }

/** The recordings of one paint, by path, in the order the chart declares them. */
export interface OverlayRecordings {
    /** The recordings on screen with no role, in display order. */
    others: readonly string[];
    /** The base's recordings (one recording, or a group, the table's order). */
    base: readonly string[];
    /** The compared recording, then the other slots' recordings in slot order; a condition as its recordings (drawn each where nothing is overlaid, and of sounds and events). */
    compare: ReadonlyArray<string | ComparedSet>;
    delta: boolean;
    /** Whether the largest Δ is said in words (a Δ is possible here), drawn or not. */
    deltaSaid?: boolean;
    /** The slot (1–3; null: it has no number) of the compared recording, `compare[0]`: what the Δ is of, named in its words (#848). */
    comparedSlot?: number | null;
    /** How a base group's recordings are drawn beside its median (charts/compareOverlay.ts); its line alone without it. */
    spread?: SpreadDrawn;
    /** What its band is of (charts/compareOverlay.ts). */
    bandOf?: BandOf;
    /** The step shown is the sound itself: each base recording is a line of its own (charts/compareOverlay.ts). */
    signals?: boolean;
    /** The step shown is an image: a lane a recording on screen (charts/compareOverlay.ts). */
    images?: boolean;
    /**
     * Not overlaid (「One lane per track」): a lane a recording on screen, of its line, its sound or its events. The
     * recordings on screen in the lanes' order, top to bottom.
     */
    apart?: readonly string[];
    /**
     * The step shown is a trigger's: each recording's events (its number from 0 and when it triggered, s into the
     * file) are a line each, in number order; those `out` are left out by the user (drawn faint, clicked back). A base
     * group is one line (the median of its recordings' events' means).
     */
    events?: { of(path: string): ReadonlyArray<{ id: number; time: number }>; out(path: string): readonly number[] };
    /** The step shown leaves out its start (charts/compareOverlay.ts): for how long (s), and the words that say so and why. */
    settling?: { seconds: number; words: string };
}

/** What the base heading is written from: the service's counts of the base, by recording. */
export interface OverlayCounts {
    used: readonly string[];
    excluded: ReadonlyArray<{ path: string; reason: string }>;
}

/** A line's kind, for its colour and width. */
export type OverlayLineKind = 'base' | 'member' | 'delta' | 'compare1' | 'compare' | 'other';

/** What the comparison says of its recordings for one paint: their keys, names and colours (the screen's, never the Figure's). */
export interface OverlayPaint {
    /** A recording's key in the spec, with the state and version the answer store gives it. */
    keyOf(path: string): FigureKey;
    /** A recording's name in the legend and the readout. */
    name(path: string): string;
    /** What is written beside a recording's line in the plot: its slot's number and its name (R6). */
    beside(path: string): string;
    /** What is said after a recording's name in the readout, a lane's name and a file written (its time offset), where the legend says it apart. */
    note?(path: string): string;
    /** What is said after the name of a recording the service drew no line of because no picture of it can be had (failed): why. */
    failed?(path: string): string;
    /** The base's heading: its counts as the service made them (null while no picture of what is shown is in). */
    /** `mean`: of the base's mean, whatever line the figure has of it. */
    baseName(counts: OverlayCounts | null, mean?: boolean): string;
    /** What is said after a condition's name: its counts as the service made them (null while no picture of what is shown is in). */
    setWords?(counts: OverlayCounts | null): string;
    /** A line's colour and width (the recording it is of; null for the base's median and the Δ). */
    style(path: string | null, line: OverlayLineKind): { colour: string; width: number };
    /** Writes the legend: the base's heading and each recording's calibration word as the picture says them; how many memos it holds. */
    legend(written: { baseTitle: string; word: (path: string) => string }): number;
    /** Answers of these conditions are still on their way (some recording's; asked for or about to be). */
    pending?: boolean;
    /** What the plot says of that wait (`before`: over the picture of the conditions before). */
    waiting?: (before: boolean) => string;
    /** A click on an event's line: leaves it out, or puts it back (`out`: it is left out now). May return how to take it back. */
    eventPicked?(path: string, id: number, out: boolean): (() => void) | void;
    /** The event's line the pointer reads now (a click would pick it), or none; `moved`: the pointer came onto it now (else it is the same line, shown anew). */
    eventRead?(event: { path: string; id: number; out: boolean } | null, moved: boolean): void;
    /** One recording's own line is read now (never a median, a mean or the Δ), or none; where on the axis across; and a click on it, which may return how to take it back. */
    recordingRead?(path: string | null): void;
    recordingAcross?(x: number | null, px: number | null): void;
    recordingPicked?(path: string, hz: number): (() => void) | void;
}

export interface CompareOverlayDeps {
    document: Document;
    /** Where on the page its Figure is drawn, for the frequency scale a place may have of its own (answers/figureRequests.ts, #882). */
    place?: string;
    /** Where the Figure's canvas goes: it is drawn at this element's size. */
    host: HTMLElement;
    /** The readout of the row above the plots (R7): the Figure writes the point it reads there. */
    readout: HTMLElement;
    /** Told when where the two differ most, or whether it was asked for, is another. */
    headlineChanged?(): void;
    /** The page's frequency axis goes from log to linear. */
    linearAxis?(): void;
    /** Where the test attributes go: the part of each whole axis shown (data-x-window, …), the lines drawn, the memos. */
    zoomAttributes: HTMLElement;
    drawnAttribute: HTMLElement;
    legendElement: HTMLElement;
    answers: FigureAnswers;
    words: FigureWords;
    /** Where the table of the conditions' levels is written (conditionTable.ts); none without it. */
    tableView?: ConditionTableView;
    /** Said after the name of a recording the service drew no line of because it is in another unit or reference (仕様 2). */
    leftOtherReference?: string;
    label: string;
    /** The page's hint for where the pointer is (over the plot, over a spectrogram, over an axis), or none when it leaves. */
    hint?: (where: 'plot' | 'picture' | 'axis' | 'colour' | null) => void;
    /** What a drag and a click on a recording's spectrogram do (the frame, the sound). */
    gestures: PictureGestures;
    /** The page's own layer over the Figure (the curve of a filter whose settings are open): laid over each Figure made, and taken off with it. */
    over?: { attach(figure: Figure, host: HTMLElement): void; paint(): void; detach(): void };
    /** Watches the host's size, so the Figure is drawn again at a new size. */
    ResizeObserver?: typeof ResizeObserver;
    /**
     * The comparison's zoom of every plot now: the Figure's range is kept with the zoom it was set under, so a zoom of
     * every plot back to the whole (another one in its place) takes it back too. `freshZoom` puts one of the same part
     * in its place, so a range set now is told apart from a later reset.
     */
    zoom(): object;
    freshZoom(): object;
    /** The R key over the Figure: the screen's other plots (the tracks under a trigger's events) go back to their whole too. */
    wholeZoom?(): void;
    /** The comparison draws again (a range changed). */
    rerender(): void;
    /**
     * Told with every picture: the kept answers it counted as let go though declared usable (answers/figureKeys.ts
     * answersLetGo), for the comparison to ask their scans again; none when the picture holds them all.
     */
    letGo?(keys: readonly string[]): void;
}

/** The table of what is shown; `lines`: what each of its columns is of, in their order. */
export type OverlayTable = FigureTable & { lines?: readonly LineOf[]; };

export interface CompareOverlayScreen {
    /** Shows the overlay of these recordings, at the comparison's range. */
    /** False: some answers are not in, and the picture (and its headline) stays that of the conditions before. */
    show(recordings: OverlayRecordings, paint: OverlayPaint): boolean;
    /** Hides it: the Figure is disposed and its holdings released. */
    hide(): void;
    shown(): boolean;
    /** The frame or the cursor moved: they are painted again over the pictures. */
    marks(): void;
    /** + / − / R with the pointer on no plot: the overlay's axis across zoomed, or reset. False when hidden. */
    zoomKey(action: 'in' | 'out' | 'reset'): boolean;
    /** Where the two differ most, in words (with no `point`: why none), and the band that point stands in; null where there is no Δ. */
    headline(): (NonNullable<ReturnType<DeltaHeadline['said']>> & { /** That point was asked for (`readLargest`), and is still the one. */ asked: boolean }) | null;
    /** That point is asked for: it is marked on the figure, and the first line says both values and the difference there. */
    readLargest(): void;
    /** The frequency axis goes linear, which reaches that point where a log one does not. */
    showLargest(): void;
    /** What the base group's line and band shown are (charts/compareOverlay.ts); null without one. */
    baseDrawn(): ReturnType<typeof baseDrawn>;
    /** The recordings the picture on show is without, each with the figure service's reason. */
    leftOut(): ReadonlyArray<{ path: string; reason: string }>;
    /** What the Figure drew and reads now, for tests. */
    inspect(): FigureInspection | null;
    /** The CSV of what is shown: every answer of its lines, of the picture's data id (第 6 節). */
    exportCsv(): Promise<OverlayTable>;
    /**
     * The PNG of what is shown: the same spec and range drawn by a Figure of its own at a fixed size (its own Figure id,
     * released once drawn), of the same data id as the picture on screen; refused (`changed`) when it is another's.
     */
    /** `purpose`: a newer export of the same purpose takes an older one's place (the report's is not the PNG button's). */
    /** `conditions`: the steps and the region the figure is of, written over it (the page says them beside the figure). */
    exportPng(size: { width: number; height: number }, purpose?: string, conditions?: string): Promise<FigurePng>;
}

/** A colour `#rrggbb` at an opacity (an event's line: one left out is faint). */
const faded = (colour: string, alpha: number): string => {
    const hex = /^#([0-9a-f]{6})$/iu.exec(colour)?.[1];
    if (!hex) return colour;
    const part = (at: number): number => parseInt(hex.slice(at, at + 2), 16);
    return `rgba(${part(0)}, ${part(2)}, ${part(4)}, ${alpha})`;
};

/** With more recordings drawn than this, only those with a role are named beside their lines (R6). */
const NAMED_MOST = 6;

/** Whether two comparisons are of the same recordings in the same roles. */
const sameRecordings = (a: OverlayRecordings, b: OverlayRecordings): boolean =>
    JSON.stringify([a.others, a.base, a.compare, a.comparedSlot]) === JSON.stringify([b.others, b.base, b.compare, b.comparedSlot]);

/** A compared line by what the comparison names it: the recording, or the condition. */
const lineName = (item: string | ComparedSet): string => (typeof item === 'string' ? item : item.line);

/** The compared recordings where each is drawn as it is: a condition's one after another, each once and none that is of the base already. */
const comparedEach = (of: OverlayRecordings): string[] => [...new Set(of.compare.flatMap(item => (typeof item === 'string' ? item : item.members.filter(path => !of.base.includes(path)))))];

/** Whether a line id is one recording's of a compared condition, and the condition's line. */
const setLineOf = (id: string): string | undefined => /^(compare\d+)\.\d+$/u.exec(id)?.[1];

/** The Δ lane's share of the plots' height, as the old Δ pane under the overlay had it. */
const DELTA_SHARE = 0.35;

export function createCompareOverlayScreen(deps: CompareOverlayDeps): CompareOverlayScreen {
    let figure: Figure | null = null;
    let observer: ResizeObserver | null = null;
    /** The specified range, with the comparison's zoom it was set under. */
    let range: { view: FigureView; under: object } | null = null;
    /** What the last picture showed and counted (計算ア), until the next one. */
    let counted: FigureMembers | null = null;
    /** This paint's recordings, by key and by line id, and what the comparison says of them. */
    let paint: OverlayPaint | null = null;
    let pathOfKey = new Map<string, string>();
    let pathOfLine = new Map<string, string>();
    /** A trigger's events by their line: whose, which, when it triggered and whether it is left out. */
    let eventOfLine = new Map<string, { path: string; id: number; time: number; out: boolean }>();
    /** The line the Figure's pointer reads now. */
    let readLine: string | null = null;
    /** What the figure draws a line of, by its keys before (the picture kept while the next is on its way is counted by them). */
    const pathOfKeyBefore = new Map<string, string>();
    const pathFor = (key: string): string | undefined => pathOfKey.get(key) ?? pathOfKeyBefore.get(key);
    /** Whether the next spec's lines are the same recordings' as the picture's: its lines may stay under their names meanwhile. */
    let sameLines = false;
    let recordings: OverlayRecordings = { others: [], base: [], compare: [], delta: false };
    /** The spec last shown, for an export of it. */
    let lastSpec: ReturnType<typeof compareOverlay> | null = null;
    /** The PNG export on its way: settled (rejected) when a newer one takes its place or the screen is hidden. */
    const pngs = createFigurePngs({ document: deps.document, answers: deps.answers, place: deps.place });

    const pictures = createPictureFrame(deps.document, deps.host, deps.gestures, lane => pathOfLine.get(imageLaneLine(lane) ?? '') ?? null);

    const place = (): ReturnType<NonNullable<PictureGestures['marked']>['place']> => deps.gestures.marked?.place() ?? null;
    const marks = createPlaceMarks(deps.document, deps.host, place);
    /** One of the two recordings the marked place's Δ is of is not worked out yet. */
    let coming = false;
    /** The largest Δ in the marked place's band, as the first line says it of the range shown. */
    const atPlace = createDeltaHeadline({
        document: deps.document, ...(deps.place ? { place: deps.place } : {}), answers: deps.answers, words: deps.words,
        deltaSlot: () => recordings.comparedSlot, changed: () => sayPlace(),
    });

    const sayPlace = (): void => { const said = place() ? atPlace.said() : null; if (said) deps.gestures.marked?.said(said.waiting || (coming && !said.peak) ? undefined : said.peak); };
    const unsaid = (why: null | undefined): void => { atPlace.hide(); if (place()) deps.gestures.marked?.said(why); };

    const viewNow = (): FigureView | null => (range && range.under === deps.zoom() ? range.view : null);
    /**
     * The specified range for a spec: a lane's range up (or colours) is its own lane's alone, so one set on a lane the
     * spec has not (the Δ lane hidden since, the overlay laid out a lane a recording) is not sent; across it is kept.
     */
    const viewFor = (spec: ReturnType<typeof compareOverlay>): FigureView | null => {
        const view = viewNow();
        return view?.lanes ? { ...view, lanes: view.lanes.filter(lane => spec.lanes.some(item => item.id === lane.lane)) } : view;
    };
    const sizeOf = (): { width: number; height: number } => ({ width: Math.max(1, deps.host.clientWidth || 600), height: Math.max(1, deps.host.clientHeight || 300) });
    /**
     * The counts of what is shown: the last picture's, while no new one is on its way, and while the picture on its
     * way is of the same spec at another range or size (the Figure shows the last picture on the new view meanwhile:
     * its recordings are the ones counted). Blanked on each zoom, the base's heading lost its count and the legend
     * its second line, and the plots under it jumped up and back with every gesture.
     */
    const countsNow = (): FigureMembers | null => {
        const seen = figure?.inspect();
        return seen && (!seen.waiting || seen.mapped) ? counted : null;
    };
    /** Whether a line is one recording of a base group, drawn beside the group's own line. */
    const isMember = (line: string): boolean => !!recordings.spread && ((line !== OVERLAY_LINE.base && isBaseLine(line)) || setLineOf(line) !== undefined);
    /** The counts of a line by recording, as the service made them. */
    const countsOf = (lines: FigureMembers['lines']): OverlayCounts | null => {
        return lines.length ? { used: lines.flatMap(line => line.used).map(key => pathFor(key) ?? key), excluded: lines.flatMap(line => line.excluded).map(item => ({ path: pathFor(item.key) ?? item.key, reason: item.reason })) } : null;
    };
    const baseCounts = (members: FigureMembers | null): OverlayCounts | null => countsOf(withoutBaseMembers(members?.lines ?? [], item => item.line).filter(item => isBaseLine(item.line)));
    /** What is said after the name of a line that is a condition's: how many recordings its mean is of. */
    const setWords = (members: FigureMembers | null, line: string | undefined): string =>
        (line !== undefined && recordings.compare.some(item => typeof item !== 'string' && item.line === pathOfLine.get(line)) ? paint?.setWords?.(countsOf((members?.lines ?? []).filter(item => item.line === line))) ?? '' : '');
    /** A line's calibration word, as the picture says it (計算ア): an uncalibrated line on an axis named calibrated. */
    const wordOf = (members: FigureMembers | null, line: string): string =>
        (members?.calibration === 'calibrated' && members.lines.find(item => item.line === line)?.calibration === 'uncalibrated' ? deps.words.axisUncalibrated : '');
    /**
     * Why the recording is shown on no line, as the service counted it (計算ア), in the words of its legend item: in
     * another unit or reference, or failed (no picture of it can be had: a region past its end).
     */
    const leftOut = (members: FigureMembers | null, path: string): string => {
        const reason = members?.shown.excluded.find(item => pathFor(item.key) === path)?.reason;
        return reason === 'other-reference' ? deps.leftOtherReference ?? '' : reason === 'failed' ? paint?.failed?.(path) ?? '' : '';
    };
    const lineOfPath = (path: string): string | undefined => [...pathOfLine].find(([, of]) => of === path)?.[0];
    /** The base as one recording that is the comparison's own (nothing compared): named as that recording. */
    const baseName = (members: FigureMembers | null): string => (!paint ? '' : recordings.base.length === 1 && !recordings.compare.length ? paint.name(recordings.base[0]) : paint.baseName(baseCounts(members)));

    /** The legend and the test attributes, from what is drawn now: written again when a picture comes. */
    const written = (): void => {
        if (!paint || !figure) return;
        const members = countsNow();
        const memos = paint.legend({
            // Sounds drawn a recording at a time say each their own calibration: no word of the group's.
            baseTitle: baseName(members) + (recordings.signals ? '' : wordOf(members, OVERLAY_LINE.base)),
            // A recording left out for its unit or reference, or failed, has no line: its name says so (the base's heading counts its own).
            word: path => { const line = lineOfPath(path); return setWords(members, line) + (line ? wordOf(members, line) : '') + leftOut(members, path); },
        });
        deps.legendElement.dataset.memos = String(memos);
        const seen = figure.inspect();
        // How many recordings are drawn: the overlay's lines, or the images (a lane each).
        deps.drawnAttribute.dataset.drawn = String(recordings.images ? seen.lanes.filter(lane => lane.image).length : recordings.apart ? seen.lanes.filter(lane => lane.lines.length).length : withoutBaseMembers(seen.lanes.find(lane => lane.id === OVERLAY_LANE)?.lines ?? [], line => line.id).filter(line => setLineOf(line.id) === undefined).length);
        const first = recordings.images || recordings.apart ? seen.lanes[0]?.id ?? OVERLAY_LANE : OVERLAY_LANE;
        const part = (lane: string, axis: 'x' | 'y'): string => {
            const of = seen.lanes.find(item => item.id === lane)?.part?.[axis];
            return of ? `${of.start.toFixed(3)}-${of.end.toFixed(3)}` : '0.000-1.000';
        };
        deps.zoomAttributes.dataset.xWindow = part(first, 'x');
        deps.zoomAttributes.dataset.yWindow = part(first, 'y');
        deps.zoomAttributes.dataset.diffYWindow = part(DELTA_LANE, 'y');
        writeTable();
    };

    const noteOf = (path: string | undefined): string => (path !== undefined ? paint?.note?.(path) ?? '' : '');
    const nameOfLine = (line: FigureLineName): string => {
        if (!paint) return line.id;
        if (line.id === OVERLAY_LINE.delta) return 'Δ';
        // Named while a picture is shown only (the readout is empty while one is on its way): its own counts.
        if (line.id === OVERLAY_LINE.base) return baseName(counted) + noteOf(recordings.base.length === 1 ? recordings.base[0] : undefined);
        const path = pathOfLine.get(line.id);
        // An event: its recording, its number (from 1) and where in the recording it was cut (the plot's time is from the trigger).
        const event = eventOfLine.get(line.id);
        if (event) return `${paint.name(event.path)} #${event.id + 1}${Number.isFinite(event.time) ? ` @ ${secondsText(event.time)}` : ''}`;
        return path ? paint.name(path) + setWords(counted, line.id) + noteOf(path) : line.id;
    };
    /** The one recording a line is of; null: a trigger's event, the Δ, a group's median or a condition's mean. */
    const recordingOf = (line: string): string | null => {
        const path = eventOfLine.has(line) || line === OVERLAY_LINE.delta ? undefined : pathOfLine.get(line);
        return path === undefined || recordings.compare.some(item => typeof item !== 'string' && item.line === path) ? null : path;
    };
    /** What stands beside a line in the plot: whose it is; nothing for the Δ (its headline names it) and for a trigger's events. */
    const besideLine = (line: FigureLineName): string | undefined => {
        if (!paint || recordings.events || line.id === OVERLAY_LINE.delta) return undefined;
        const drawn = recordings.others.length + Math.min(1, recordings.base.length) + recordings.compare.length;
        // (A group's recordings are named when read: the group is named beside its line.)
        if (isMember(line.id)) return undefined;
        const path = pathOfLine.get(line.id);
        if (path === undefined) return line.id === OVERLAY_LINE.base ? paint.baseName(null) : undefined;
        return drawn > NAMED_MOST && recordings.others.includes(path) ? undefined : paint.beside(path);
    };
    const styleOfLine = (line: FigureLineName): { colour: string; width: number; ink?: string } => {
        if (!paint) return { colour: '#7f7f7f', width: 1.25 };
        if (line.id === OVERLAY_LINE.delta) return paint.style(null, 'delta');
        if (line.id === OVERLAY_LINE.base) return paint.style(null, 'base');
        const path = pathOfLine.get(line.id) ?? '';
        const event = eventOfLine.get(line.id);
        if (event) {
            // Each event thin, in its recording's colour; one left out faint, and still there to be clicked back.
            const own = paint.style(path, isBaseLine(line.id.split('#')[0]) ? 'base' : line.id.startsWith(OVERLAY_LINE.compare(1)) ? 'compare1' : line.id.startsWith('compare') ? 'compare' : 'other');
            return { colour: faded(own.colour, event.out ? 0.25 : 0.85), width: Math.min(own.width, 1.2), ink: own.colour };
        }
        if (isMember(line.id)) {
            // (Fainter than the group's own line, read or not: the two are of one colour.)
            // (Of a compared condition: thin, in the condition's colour.)
            const set = setLineOf(line.id);
            const own = set === undefined ? paint.style(path, 'member') : { ...paint.style(pathOfLine.get(set) ?? path, 'compare'), width: 1 };
            return { ...own, colour: faded(own.colour, 0.55), ink: own.colour };
        }
        if (isBaseLine(line.id)) return paint.style(path, 'base');
        return paint.style(path, line.id === OVERLAY_LINE.compare(1) ? 'compare1' : line.id.startsWith('compare') ? 'compare' : 'other');
    };

    /** The point asked for, and the picture it was largest in: of another range or other recordings it is asked for again. */
    let askedFor: string | null = null, marked: string | null = null;
    const headline = createDeltaHeadline({
        document: deps.document, ...(deps.place ? { place: deps.place } : {}), answers: deps.answers, words: deps.words,
        deltaSlot: () => recordings.comparedSlot, changed: () => { markLargest(); deps.headlineChanged?.(); },
    });
    const pointNow = (): string | null => { const said = headline.said(); return said?.point ? JSON.stringify([said.point.x, said.point.within, said.text, recordings.compare[0], recordings.base]) : null; };
    /** The point asked for is marked on the figure, once its axis reaches it (a log one begins above the lowest frequencies). */
    const markLargest = (): void => {
        const now = pointNow(), point = headline.said()?.point;
        // (Off the axis its mark went: back on one that reaches it, it is marked again.)
        if (point?.drawn === false) marked = null;
        const seen = figure?.inspect();
        // (A read still on its way when the next picture comes is not answered: nothing is read, and it is asked for again.)
        if (!figure || !seen || seen.waiting || !point?.drawn || now !== askedFor || (now === marked && seen.readout)) return;
        marked = now;
        figure.read(OVERLAY_LINE.compare(1), point.x);
    };
    const table = deps.tableView ? createConditionTable({ document: deps.document, ...(deps.place ? { place: deps.place } : {}), answers: deps.answers, words: deps.words, view: deps.tableView }) : null;
    /** What the table is of: the spec's sets, while a condition is compared with a base as lines over one another. */
    let tabled: { spec: FigureSpec; compare: readonly string[] } | null = null;
    /** The table under the figure, while the picture on show is of bands. */
    const writeTable = (): void => {
        const seen = figure?.inspect();
        if (seen?.waiting) return;
        if (!tabled || !paint || figure?.axes(OVERLAY_LANE)?.x !== 'band') { table?.hide(); return; }
        // (Each row with its calibration word, as the legend: the caption is the one axis's.)
        const said = paint, members = countsNow();
        table?.show(tabled.spec, { base: said.baseName(baseCounts(members), true) + wordOf(members, OVERLAY_LINE.base), compare: tabled.compare.map((line, at) => { const id = OVERLAY_LINE.compare(at + 1); return said.beside(line) + setWords(members, id) + wordOf(members, id); }) });
    };
    /** Why the start of the lines is left out, written once: in the first lane. */
    const spanLabel = (lane: string): string | undefined => (lane === lastSpec?.lanes[0]?.id ? recordings.settling?.words : undefined);
    const make = (): Figure => {
        const made = createFigure({
            document: deps.document, host: deps.host, readout: deps.readout, requests: deps.answers.figure(deps.place), words: deps.words, label: deps.label, size: sizeOf(),
            ...(deps.hint ? { hint: (where: 'plot' | 'axis' | 'colour' | null) => deps.hint?.(where === 'plot' && recordings.images ? 'picture' : where) } : {}),
            ...pictures.options,
            // Filling its box by CSS (createFigure, fill), so it follows the layout at once; told its size here.
            fill: true,
            narrows: true,
            keepWhileWaiting: () => sameLines,
            waitingWords: before => paint?.waiting?.(before) ?? '',
            laneHeights: height => ({ delta: Math.round(height * DELTA_SHARE) }),
            deltaSlot: () => recordings.comparedSlot,
            lineLabel: nameOfLine,
            lineName: besideLine,
            lineStyle: styleOfLine,
            spanLabel,
            // An image lane is named by its recording (the lanes are not overlaid: each says whose it is).
            laneLabel: lane => { const line = imageLaneLine(lane); return line ? nameOfLine({ id: line }) : lane; },
            // So is a recording's own lane of lines (「One lane per track」): the lanes' colours alone did not say whose
            // each is (a recording of no slot is grey, as every other one is).
            laneTitle: lane => (lane.startsWith(OWN_LANE('')) ? nameOfLine({ id: lane.slice(OWN_LANE('').length) }) : undefined),
            // A zoom undone shows the whole recording's lines at once, as the widest picture drew them, while the
            // picture of the whole range is on its way (it took 0.5 to 0.7 s, and the plot stood empty but for the
            // zoomed part stretched).
            lineUnder: true,
        });
        pictures.attach(made);
        marks.attach(made);
        deps.over?.attach(made, deps.host);
        made.on('view', view => {
            const specified = view.x?.some(end => end !== null) || view.lanes?.some(lane => lane.y.some(end => end !== null) || lane.colour?.some(end => end !== null));
            range = specified ? { view, under: deps.freshZoom() } : null;
            deps.rerender();
        });
        made.on('picture', members => { markLargest(); counted = members; pathOfKeyBefore.clear(); written(); deps.letGo?.(answersLetGo(members?.shown.excluded ?? [], lastSpec?.keys ?? [])); });
        made.on('reset', () => deps.wholeZoom?.());
        // A click on an event's line leaves it out or puts it back; the pointer on one says so.
        // (On the line itself: a click in the empty part of the plot leaves nothing out.)
        made.on('pick', read => {
            const event = read.near ? eventOfLine.get(read.line) : undefined, own = read.near ? recordingOf(read.line) : null;
            return event ? paint?.eventPicked?.(event.path, event.id, event.out) : own !== null ? paint?.recordingPicked?.(own, read.point.x) : undefined;
        });
        made.on('across', x => { const [lane] = made.inspect().lanes; paint?.recordingAcross?.(x, x === null || !lane ? null : made.frequencyAt(lane.id, x)?.px ?? null); });
        made.on('read', read => {
            readLine = read?.near ? read.line : null;
            const event = read?.near ? eventOfLine.get(read.line) : undefined;
            made.canvas.style.cursor = event ? 'pointer' : '';
            paint?.eventRead?.(event ? { path: event.path, id: event.id, out: event.out } : null, true);
            paint?.recordingRead?.(read?.near ? recordingOf(read.line) : null);
        });
        const Observer = deps.ResizeObserver;
        if (Observer) {
            observer = new Observer(() => { const now = sizeOf(); figure?.resize(now.width, now.height); });
            observer.observe(deps.host);
        }
        return made;
    };
    return {
        show(next, nextPaint) {
            // Of the same recordings under other conditions, and some of their answers are not in: the picture stays,
            // said to be of the conditions before, rather than being drawn a recording at a time (design-spec D19).
            if (nextPaint.pending && figure && sameRecordings(recordings, next)) {
                if (paint) paint.waiting = nextPaint.waiting;
                if (figure.hold()) return false;
            }
            const linesBefore = JSON.stringify([...pathOfLine]);
            paint = nextPaint;
            recordings = next;
            const keys = new Map<string, FigureKey>();
            for (const [key, path] of pathOfKey) pathOfKeyBefore.set(key, path);
            pathOfKey = new Map();
            pathOfLine = new Map();
            const keyFor = (path: string): string => {
                const entry = nextPaint.keyOf(path);
                keys.set(entry.key, entry);
                pathOfKey.set(entry.key, path);
                return entry.key;
            };
            // (Laid over one another as lines, a condition is one of them; anything else is drawn a recording at a time.)
            const each = next.signals || next.images || next.apart || next.events ? comparedEach(next) : null;
            eventOfLine = new Map();
            const events = next.events;
            if (events) {
                // Declared in the order drawn: the recordings with no role, the base, the compared ones; each one's events by number.
                const lines: FigureLine[] = [];
                const eventsOf = (path: string, line: string, role: string | undefined): void => {
                    const entry = nextPaint.keyOf(path);
                    const out = new Set(events.out(path));
                    // (Its lane, a lane a recording, is named by the recording.)
                    if (next.apart) pathOfLine.set(line, path);
                    for (const event of [...events.of(path)].sort((a, b) => a.id - b.id)) {
                        const key = eventKey(entry.key, event.id), id = eventLine(line, event.id + 1);
                        keys.set(key, { ...entry, key });
                        pathOfKey.set(key, path);
                        pathOfLine.set(id, path);
                        eventOfLine.set(id, { path, id: event.id, time: event.time, out: out.has(event.id) });
                        lines.push({ id, of: { key }, ...(role ? { role } : {}) });
                    }
                };
                const apart = next.apart;
                if (apart) {
                    // A lane a recording, in the lanes' order: each recording on screen its own events (no median is one recording's).
                    const lineOf = new Map<string, [string, string | undefined]>([
                        ...next.others.map((path, at): [string, [string, string | undefined]] => [path, [OVERLAY_LINE.other(at + 1), undefined]]),
                        ...next.base.map((path, at): [string, [string, string | undefined]] => [path, [OVERLAY_LINE.baseEach(at + 1), 'base']]),
                        ...(each ?? []).map((path, at): [string, [string, string | undefined]] => [path, [OVERLAY_LINE.compare(at + 1), `compare${at + 1}`]]),
                    ]);
                    for (const path of apart) { const of = lineOf.get(path); if (of) eventsOf(path, of[0], of[1]); }
                } else {
                    next.others.forEach((path, at) => eventsOf(path, OVERLAY_LINE.other(at + 1), undefined));
                    if (next.base.length === 1) eventsOf(next.base[0], OVERLAY_LINE.baseEach(1), 'base');
                    else if (next.base.length > 1) {
                        // A base group: the median of its recordings' events' means, counted and judged by the service.
                        const means = next.base.map(path => { const entry = nextPaint.keyOf(path); const key = entry.state === 'usable' ? eventKey(entry.key, 'mean') : entry.key; keys.set(key, { ...entry, key }); pathOfKey.set(key, path); return key; });
                        lines.push({ id: OVERLAY_LINE.base, of: { median: means }, role: 'base' });
                    }
                    each?.forEach((path, at) => eventsOf(path, OVERLAY_LINE.compare(at + 1), `compare${at + 1}`));
                }
                deps.host.hidden = false;
                figure ??= make();
                if (!observer) { const size = sizeOf(); figure.resize(size.width, size.height); }
                lastSpec = compareOverlay({ others: [], base: [], compare: [], delta: false, events: lines, ...(apart ? { apart: [] } : {}), keys: [...keys.values()] });
                sameLines = linesBefore === JSON.stringify([...pathOfLine]);
                figure.show(lastSpec, viewFor(lastSpec));
                headline.hide();
                tabled = null;
                unsaid(null);
                // The line under a still pointer may be left out now, or back.
                const under = readLine ? eventOfLine.get(readLine) : undefined;
                nextPaint.eventRead?.(under ? { path: under.path, id: under.id, out: under.out } : null, false);
                written();
                return true;
            }
            const others = next.others.map((path, at) => { pathOfLine.set(OVERLAY_LINE.other(at + 1), path); return keyFor(path); });
            const base = next.base.map(keyFor);
            if (next.signals || next.images || next.apart || (next.spread && next.base.length > 1)) next.base.forEach((path, at) => pathOfLine.set(OVERLAY_LINE.baseEach(at + 1), path));
            else if (next.base.length === 1) pathOfLine.set(OVERLAY_LINE.base, next.base[0]);
            const compare = (each ?? next.compare).map((item, at): string | string[] => {
                pathOfLine.set(OVERLAY_LINE.compare(at + 1), lineName(item));
                if (typeof item === 'string') return keyFor(item);
                return item.members.map((path, m) => { pathOfLine.set(OVERLAY_LINE.compareEach(at + 1, m + 1), path); return keyFor(path); });
            });
            const inputs: CompareOverlayInputs = {
                others,
                base,
                compare,
                delta: next.delta,
                ...(next.spread ? { spread: next.spread } : {}),
                ...(next.bandOf ? { bandOf: next.bandOf } : {}),
                ...(next.signals ? { signals: true } : {}),
                ...(next.images ? { images: true } : {}),
                ...(next.apart ? { apart: next.apart.filter(path => [...pathOfKey.values()].includes(path)).map(keyFor) } : {}),
                ...(next.settling ? { settling: next.settling.seconds } : {}),
                keys: [...keys.values()],
            };
            deps.host.hidden = false;
            figure ??= make();
            // The size is the host's ResizeObserver's alone (it tells the size the host is shown at, once laid out). A
            // size read here, in the middle of the comparison's paint, can be a moment's: a row hidden and shown
            // again before the next frame. The observer, having nothing new to tell, would never correct it, and the
            // Figure would stay drawn at a size it is not shown at (the flake of figureBaseGroup.spec.ts, a race).
            if (!observer) { const size = sizeOf(); figure.resize(size.width, size.height); }
            lastSpec = compareOverlay(inputs);
            sameLines = linesBefore === JSON.stringify([...pathOfLine]);
            const marked = place();
            figure.show(lastSpec, viewFor(lastSpec));
            marks.paint();
            deps.over?.paint();
            if (next.deltaSaid && base.length && compare.length) {
                const named = new Set([...base, ...compare.slice(0, 1).flat()]);
                const headlineSpec = compareOverlay({ others: [], base, compare: [compare[0]], delta: true, ...(next.spread ? { spread: next.spread } : {}), ...(next.bandOf ? { bandOf: next.bandOf } : {}), ...(next.signals ? { signals: true } : {}), keys: [...keys.values()].filter(entry => named.has(entry.key)) });
                headline.show(headlineSpec, viewNow());
            } else headline.hide();
            tabled = !each && base.length && next.compare.some(item => typeof item !== 'string') ? { spec: conditionTable({ base, compare, keys: [...keys.values()] }), compare: next.compare.map(lineName) } : null;
            coming = [...base, ...compare.slice(0, 1).flat()].some(key => keys.get(key)?.state === 'pending');
            if (marked && next.deltaSaid && base.length && compare.length) {
                atPlace.show(compareOverlay({ ...inputs, others: [], compare: [compare[0]], delta: true }), { x: [...marked.band] });
                // (Another finding of the same place asks for no new picture: what it says is said again.)
                sayPlace();
            }
            // (No recording on one of the two sides yet: they are on their way. Both there and no Δ said: this step has none.)
            else unsaid(base.length && compare.length ? null : undefined);
            written();
            return true;
        },
        hide() {
            deps.host.hidden = true;
            askedFor = null;
            headline.hide();
            table?.hide();
            tabled = null;
            unsaid(undefined);
            observer?.disconnect();
            observer = null;
            pngs.drop();
            pictures.detach();
            marks.detach();
            deps.over?.detach();
            figure?.dispose();
            figure = null;
            counted = null;
            paint = null;
        },
        shown: () => figure !== null,
        marks: () => pictures.paint(),
        zoomKey(action) {
            if (!figure) return false;
            figure.zoom(action);
            return true;
        },
        inspect: () => figure?.inspect() ?? null,
        headline: () => { const said = headline.said(); return said && { ...said, asked: askedFor !== null && askedFor === pointNow() }; },
        readLargest() {
            const said = headline.said(), now = pointNow();
            if (!said?.point || !now) return;
            askedFor = now;
            marked = null;
            markLargest();
            deps.headlineChanged?.();
        },
        showLargest() {
            // (A figure with a scale of its own has that one changed, as its axis's own menu would; else the page's setting is.)
            const requests = deps.answers.figure(deps.place), own = requests.frequencyScaleChoice() === 'log';
            if (own) requests.setFrequencyScaleChoice('linear');
            requests.dispose();
            if (!own) deps.linearAxis?.();
        },
        baseDrawn: () => (lastSpec ? baseDrawn(lastSpec) : null),
        leftOut: () => (countsNow()?.shown.excluded ?? []).flatMap(item => { const path = pathFor(item.key); return path ? [{ path, reason: item.reason }] : []; }),
        exportCsv: async () => {
            if (!figure) return { status: 'none' as const };
            // (Taken now, as the table's names are: the reply is of the lines declared when it was asked.)
            const lines = new Map((lastSpec?.lanes ?? []).flatMap(lane => lane.lines.map(line => [line.id, line] as const))), rows = new Map(pathOfKey);
            const table = await figure.exportTable();
            if (table.status !== 'rows') return table;
            return { ...table, lines: table.columns.flatMap(column => { const line = lines.get(column.line); return line ? [lineOf(line, table.used.get(column.line) ?? [], key => rows.get(key))] : []; }) };
        },
        exportPng(size, purpose = 'png', conditions = '') {
            const shown = figure?.inspect();
            if (!figure || !shown || shown.waiting || !shown.dataId || !lastSpec) return Promise.resolve({ status: 'none' as const });
            const dataId = shown.dataId, words = lastSpec.lanes.map(lane => [lane.id, spanLabel(lane.id)] as const);
            // Each line's name and colour taken now (class 4): the PNG is drawn with these, never with what the
            // screen's legend says when its picture comes (another recording slotted, another base).
            const taken = new Map(lastSpec.lanes.flatMap(lane => lane.lines.map(line => {
                const named: FigureLineName = { id: line.id, ...(line.role !== undefined ? { role: line.role } : {}), ...('key' in line.of ? { key: line.of.key } : {}) };
                // With its calibration word, as the page's legend says it (an uncalibrated line on a calibrated axis).
                const word = line.id === OVERLAY_LINE.base && recordings.signals ? '' : wordOf(counted, line.id);
                return [line.id, { name: nameOfLine(named) + word, beside: besideLine(named), style: styleOfLine(named) }] as const;
            })));
            const members = new Set([...taken.keys()].filter(isMember));
            // An image lane's recording, named in the lane as on the page (its lines are none: the strip has no entry of it).
            // With its calibration word, which the page says in its legend beside the canvas.
            const lanesTaken = new Map(lastSpec.lanes.map(lane => { const line = imageLaneLine(lane.id); return [lane.id, line ? nameOfLine({ id: line }) + wordOf(counted, line) : lane.id] as const; }));
            // (The legend is beside the canvas on the page, so the image carries its own, named as when the export was asked.)
            return pngs.draw(purpose, {
                dataId, spec: lastSpec, view: viewFor(lastSpec), size,
                options: {
                    words: deps.words, label: deps.label,
                    laneHeights: height => ({ delta: Math.round(height * DELTA_SHARE) }),
                    deltaSlot: () => recordings.comparedSlot,
                    lineLabel: line => taken.get(line.id)?.name ?? line.id,
                    lineName: line => taken.get(line.id)?.beside,
                    lineStyle: line => taken.get(line.id)?.style ?? styleOfLine(line),
                    laneLabel: lane => lanesTaken.get(lane) ?? lane,
                    spanLabel: lane => new Map(words).get(lane),
                },
                legend: lines => [
                    ...(conditions ? [{ name: conditions }] : []),
                    // (A group's own recordings are under the group's entry: a line each is not named here.)
                    ...lines.filter(id => !members.has(id)).flatMap(id => { const line = taken.get(id); return line ? [{ name: line.name, colour: line.style.colour }] : []; }),
                ],
            });
        },
    };
}
