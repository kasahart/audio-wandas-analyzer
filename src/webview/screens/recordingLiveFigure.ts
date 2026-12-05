/**
 * The strip under the recording bar (#874): the take's newest seconds, one Tracks row a channel (its waveform lane
 * over its spectrogram lane, charts/trackRow.ts, shown by screens/trackRowFigure.ts). The backend keeps a snapshot's
 * answers by key (python-backend/services/live_answers.py), the same two answers a row of an opened file is drawn
 * from, so the strip is drawn, counted and read exactly as a row is; this module only lays the rows out and names the
 * time on screen.
 *
 * Time is the take's own: seconds from its start. Until the window is full the strip shows its first seconds and
 * fills from the left; then the newest sample is at the right edge and the picture moves left as the take goes on.
 * A gesture on the strip (a zoom, a pan) holds only until the next picture: the strip always follows the take.
 */
import type { FigureAnswers } from '../answers/figureRequests';
import { trackRow, TRACK_SPECTROGRAM_LANE, TRACK_WAVE_LANE } from '../charts/trackRow';
import type { FigureWords } from '../figure/index';
import { createTrackRowFigure, type TrackRowFigureScreen } from './trackRowFigure';

/** The strip's lanes are shorter than a Tracks row's: it sits over the page while a take runs. */
const WAVE_PX = 48;
const SPECTROGRAM_PX = 72;
const LANE_GAP_PX = 4;
/** The colour of a recording in progress: the bar's. */
const LIVE_COLOUR = '#e5534b';
/** A picture that does not come (the backend let its answers go as the take ended) does not hold up the next one. */
const DRAWN_WAIT_MS = 2000;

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
    window: Pick<Window, 'setTimeout' | 'clearTimeout'>;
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

export function createRecordingLiveFigure(deps: RecordingLiveFigureDeps): RecordingLiveFigure {
    const rows: Array<{ box: HTMLElement; screen: TrackRowFigureScreen; drawn?: () => void }> = [];

    const rowFor = (channel: number): (typeof rows)[number] => {
        const had = rows[channel];
        if (had) return had;
        const box = deps.document.createElement('div');
        box.style.cssText = `position:relative;width:100%;height:${WAVE_PX + SPECTROGRAM_PX + LANE_GAP_PX}px`;
        box.setAttribute('data-recording-live-row', String(channel));
        deps.host.append(box);
        const row: (typeof rows)[number] = {
            box,
            screen: createTrackRowFigure({
                document: deps.document, host: box, answers: deps.answers, words: deps.words,
                label: deps.label(channel + 1),
                margin: { left: deps.axisWidth, right: 0 }, laneGap: LANE_GAP_PX,
                laneHeights: () => ({ [TRACK_WAVE_LANE]: WAVE_PX, [TRACK_SPECTROGRAM_LANE]: SPECTROGRAM_PX }),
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

    const drop = (from: number): void => {
        for (const row of rows.splice(from)) { row.drawn?.(); row.screen.hide(); row.box.remove(); }
    };

    return {
        show(snapshot): Promise<void> {
            drop(snapshot.channels.length);
            const x = liveWindow(snapshot);
            const waits = snapshot.channels.map((channel, index) => {
                const row = rowFor(index);
                // A recording is uncalibrated: its axes say so, as a row of the saved file's would (R4).
                const spec = trackRow({ ...channel, calibrated: false }, { waveform: true, spectrogram: true });
                row.drawn?.();
                if (!spec) { row.screen.show(null, null); return Promise.resolve(); }
                return new Promise<void>(resolve => {
                    const timer = deps.window.setTimeout(() => { if (row.drawn === settle) row.drawn = undefined; resolve(); }, DRAWN_WAIT_MS);
                    const settle = (): void => { deps.window.clearTimeout(timer); resolve(); };
                    row.drawn = settle;
                    row.screen.show(spec, { x });
                });
            });
            return Promise.all(waits).then(() => undefined);
        },
        clear(): void { drop(0); },
    };
}
