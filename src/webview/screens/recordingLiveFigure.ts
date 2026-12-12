/**
 * The strip under the recording bar (#874): the take's newest seconds, one Tracks row a channel (its waveform lane
 * over its spectrogram lane, charts/trackRow.ts, shown by screens/trackRowFigure.ts). The backend keeps a snapshot's
 * answers by key (python-backend/services/live_answers.py), the same two answers a row of an opened file is drawn
 * from, so the strip is drawn, counted and read exactly as a row is; this module only lays the rows out and names the
 * time on screen.
 *
 * Time is the take's own: seconds from its start. Until the window is full the strip shows its first seconds and
 * fills from the left; then it moves left as the take goes on, smoothly: a picture comes a few times a second, and
 * between two pictures each frame shows the last one a little further on (Figure.slide: the picture mapped, nothing
 * asked or read). The edge moves at the take's pace, sped up or slowed a little to stay a lag behind the newest
 * sample (`liveStep`), never past that sample and never back, so a picture that comes late or early never makes it
 * jump. The lag is the time between pictures, measured, and a half more: the edge reaches the newest sample of a
 * picture only once the next one should be in.
 * A gesture on the strip (a zoom, a pan) holds only until the next picture: the strip always follows the take.
 * The strip has no time ruler over it, as the Tracks rows do: its last row ticks and names the time itself (R4).
 *
 * `show` settles once each row's Figure told its picture, drawn or failed (`drawn`), never on a timer: the next
 * snapshot's keys would replace a draw still on its way, and under a slow backend the strip would never be drawn.
 */
import type { FigureAnswers } from '../answers/figureRequests';
import { trackRow, TRACK_SPECTROGRAM_LANE, TRACK_WAVE_LANE } from '../charts/trackRow';
import type { FigureWords } from '../figure/index';
import { createTrackRowFigure, TRACK_ROW_TIME_AXIS_PX, type TrackRowFigureScreen } from './trackRowFigure';

/** The strip's lanes are shorter than a Tracks row's: it sits over the page while a take runs. */
const WAVE_PX = 48;
const SPECTROGRAM_PX = 72;
/**
 * The most channels whose rows show a spectrogram under the waveform (python-backend/services/live_answers.py
 * LIVE_SPECTROGRAM_CHANNELS): a take of more shows each channel's waveform only, so eight rows fit under the bar.
 */
export const LIVE_SPECTROGRAM_CHANNELS = 2;
const LANE_GAP_PX = 4;
/** The colour of a recording in progress: the bar's. */
const LIVE_COLOUR = '#e5534b';
/** The least and the most the right edge stays behind the newest sample (s); the snapshot holds 2 s more than it shows. */
export const LIVE_LAG_MIN_SECONDS = 0.6;
export const LIVE_LAG_MAX_SECONDS = 1.8;
/** How much faster or slower than the take the edge may move to come back to its lag (a share of the take's pace). */
const LIVE_STEER = 0.5;

/** A snapshot's keys and times, as recordingSession.ts `LiveSnapshot` names them. */
export interface LiveRowsSnapshot {
    toSeconds: number;
    windowSeconds: number;
    channels: ReadonlyArray<{ signal?: string; image?: string }>;
}

export interface RecordingLiveFigure {
    /** Shows a snapshot; settles once every channel's picture is drawn, or could not be. */
    show(snapshot: LiveRowsSnapshot): Promise<void>;
    clear(): void;
}

export interface RecordingLiveFigureDeps {
    document: Document;
    window: Pick<Window, 'requestAnimationFrame' | 'cancelAnimationFrame' | 'performance'>;
    host: HTMLElement;
    answers: FigureAnswers;
    words: FigureWords;
    /** A channel's canvas name and what its readout calls its line (channel from 1). */
    label(channel: number): string;
    name(channel: number): string;
    /** The rows' axis column, so the strip's plots line up as a Tracks row's do. */
    axisWidth: number;
    ResizeObserver?: typeof ResizeObserver;
}

/** The time on screen for a snapshot: its first `windowSeconds` until it is that long, then its newest seconds. */
export function liveWindow(snapshot: Pick<LiveRowsSnapshot, 'toSeconds' | 'windowSeconds'>): [number, number] {
    const end = Math.max(snapshot.windowSeconds, snapshot.toSeconds);
    return [end - snapshot.windowSeconds, end];
}

/** How far behind the newest sample the edge keeps, for pictures `interval` seconds apart (measured). */
export function liveLag(interval: number): number {
    return Math.min(LIVE_LAG_MAX_SECONDS, Math.max(LIVE_LAG_MIN_SECONDS, 1.5 * interval));
}

/**
 * The strip's right edge `dt` seconds after it was at `edge`: on at the take's pace, steered (by at most LIVE_STEER of
 * it) toward `target`, where the edge should be now (the newest sample less the lag, moved on since that picture came);
 * never past `newest` (the sound the strip holds) and never back. Until a window's worth is behind the edge, the strip
 * shows the take's first seconds.
 */
export function liveStep(edge: number, dt: number, target: number, newest: number, windowSeconds: number): number {
    const pace = 1 + Math.max(-LIVE_STEER, Math.min(LIVE_STEER, target - edge));
    return Math.max(windowSeconds, edge, Math.min(newest, edge + Math.max(0, dt) * pace));
}

export function createRecordingLiveFigure(deps: RecordingLiveFigureDeps): RecordingLiveFigure {
    const rows: Array<{ box: HTMLElement; screen: TrackRowFigureScreen; drawn?: () => void; shown?: string }> = [];

    const rowFor = (channel: number, count: number): (typeof rows)[number] => {
        const had = rows[channel];
        if (had) return had;
        const box = deps.document.createElement('div');
        const timeAxis = channel === count - 1;
        const image = count <= LIVE_SPECTROGRAM_CHANNELS;
        box.style.cssText = `position:relative;width:100%;height:${WAVE_PX + (image ? SPECTROGRAM_PX + LANE_GAP_PX : 0) + (timeAxis ? TRACK_ROW_TIME_AXIS_PX : 0)}px`;
        box.setAttribute('data-recording-live-row', String(channel));
        deps.host.append(box);
        const row: (typeof rows)[number] = {
            box,
            screen: createTrackRowFigure({
                document: deps.document, host: box, answers: deps.answers, words: deps.words,
                label: deps.label(channel + 1),
                margin: { left: deps.axisWidth, right: 0 }, laneGap: LANE_GAP_PX, timeAxis,
                laneHeights: (): Readonly<Record<string, number>> => (image ? { [TRACK_WAVE_LANE]: WAVE_PX, [TRACK_SPECTROGRAM_LANE]: SPECTROGRAM_PX } : { [TRACK_WAVE_LANE]: WAVE_PX }),
                colour: () => LIVE_COLOUR, name: () => deps.name(channel + 1),
                ...(deps.ResizeObserver ? { ResizeObserver: deps.ResizeObserver } : {}),
                // The strip follows the take: a gesture's range lasts until the next picture.
                viewed: () => undefined,
                drawn: () => { const settle = row.drawn; row.drawn = undefined; settle?.(); },
            }),
        };
        rows[channel] = row;
        return row;
    };

    /** The newest picture's last instant and when it came; the right edge shown on the frame before. */
    let newest: { toSeconds: number; windowSeconds: number; at: number } | null = null;
    let edge = 0;
    /** When the edge was last moved, and the time between pictures (smoothed). */
    let movedAt = 0;
    let interval = 0.333;
    let frame: number | null = null;
    const now = (): number => deps.window.performance?.now?.() ?? Date.now();
    const range = (): [number, number] | null => {
        if (!newest) return null;
        const at = now();
        const target = newest.toSeconds - liveLag(interval) + (at - newest.at) / 1000;
        edge = edge > 0 ? liveStep(edge, (at - movedAt) / 1000, target, newest.toSeconds, newest.windowSeconds)
            : Math.max(newest.windowSeconds, Math.min(newest.toSeconds, target));
        movedAt = at;
        return [edge - newest.windowSeconds, edge];
    };
    const glide = (): void => {
        frame = null;
        const x = range();
        if (!x || !rows.length) return;
        for (const row of rows) row.screen.slide(x);
        frame = deps.window.requestAnimationFrame(glide);
    };

    const drop = (from: number): void => {
        for (const row of rows.splice(from)) { row.drawn?.(); row.screen.hide(); row.box.remove(); }
        if (!rows.length) {
            if (frame !== null) deps.window.cancelAnimationFrame(frame);
            frame = null; newest = null; edge = 0; interval = 0.333;
        }
    };

    return {
        show(snapshot): Promise<void> {
            // Only the last row names the time: another count of channels lays the rows out again.
            if (rows.length !== snapshot.channels.length) drop(0);
            const came = now();
            const x = range() ?? liveWindow(snapshot);
            const waits = snapshot.channels.map((channel, index) => {
                const row = rowFor(index, snapshot.channels.length);
                // A recording is uncalibrated: its axes say so, as a row of the saved file's would (R4).
                const spec = trackRow({ ...channel, calibrated: false }, { waveform: true, spectrogram: snapshot.channels.length <= LIVE_SPECTROGRAM_CHANNELS });
                row.drawn?.();
                if (!spec) { row.shown = undefined; row.screen.show(null, null); return Promise.resolve(); }
                // The same keys again (no sound arrived since): the picture is already the one on screen.
                const keys = spec.keys.map(key => key.key).join('\n');
                if (keys === row.shown) return Promise.resolve();
                row.shown = keys;
                return new Promise<void>(resolve => {
                    row.drawn = resolve;
                    row.screen.show(spec, { x });
                });
            });
            // The edge may move onto this snapshot's sound once its picture is drawn: until then the picture on screen
            // is the one before, which holds sound up to its own newest sample only.
            return Promise.all(waits).then(() => {
                if (!rows.length) return;
                if (newest) interval += 0.3 * ((came - newest.at) / 1000 - interval);
                newest = { toSeconds: snapshot.toSeconds, windowSeconds: snapshot.windowSeconds, at: came };
                if (frame === null) frame = deps.window.requestAnimationFrame(glide);
            });
        },
        clear(): void { drop(0); },
    };
}
