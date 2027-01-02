/**
 * One recording's spectrogram by itself, for the small window over the comparison's lines (docs/display-rules.md R6):
 * an image lane drawn by the figure service, with the gestures of every spectrogram (pictureFrame.ts) and a line at
 * the frequency read on the recording's line.
 */
import type { FigureAnswers } from '../answers/figureRequests';
import { answersLetGo } from '../answers/figureKeys';
import { compareOverlay, imageLaneLine } from '../charts/compareOverlay';
import { createFigure, type Figure, type FigureInspection, type FigureKey, type FigureSpec, type FigureView, type FigureWords } from '../figure/index';
import { createPictureFrame, type PictureGestures } from './pictureFrame';

/** The recording shown: its row's key, its image's key and its name. */
export interface FocusRecording { path: string; image: FigureKey; name: string }

/** A recording of the comparison heard from a time of its picture, a track or not. */
export interface LineHeard {
    /** With "touch plays" on the recording sounds from that second (`hz`: the frequency pressed); returns how to take it back. */
    touched(path: string, seconds: number, hz?: number): (() => void) | void;
    /** Where its sound is, of one that is no track (s); null: none of it sounds. */
    cursor(path: string): number | null;
}

export interface FocusPictureDeps {
    document: Document;
    host: HTMLElement;
    /** What is read on the picture is said here, above it (R7). */
    readout: HTMLElement;
    answers: FigureAnswers;
    words: FigureWords;
    label: string;
    /** What the plot says while the picture is waited for. */
    waiting: string;
    gestures: PictureGestures;
    hint?: (where: 'plot' | 'axis' | 'colour' | null) => void;
    ResizeObserver?: typeof ResizeObserver;
    letGo?(keys: readonly string[]): void;
}

export interface FocusPictureScreen {
    show(of: FocusRecording): void;
    /** The frequency (Hz) read on the recording's line; null: none is. */
    follow(hz: number | null): void;
    /** The frame or the cursor moved. */
    marks(): void;
    hide(): void;
    inspect(): FigureInspection | null;
}

export function createFocusPictureScreen(deps: FocusPictureDeps): FocusPictureScreen {
    let figure: Figure | null = null, observer: ResizeObserver | null = null, of: FocusRecording | null = null, spec: FigureSpec | null = null;
    let read: number | null = null;
    /** The part zoomed to of the recording shown: every paint of the comparison shows it again, until another recording is shown. */
    let view: FigureView | null = null;
    /** (Under other conditions the same recording's lane has another name: the range is its one lane's whatever that is.) */
    const viewOf = (drawn: FigureSpec): FigureView | null => {
        const own = view?.lanes?.[0];
        return view && { x: view.x ?? [null, null], ...(own ? { lanes: drawn.lanes.map(lane => ({ ...own, lane: lane.id })) } : {}) };
    };
    /** Whether the picture on its way is of the recording shown already (under other conditions): it stays meanwhile. */
    let same = false;
    const line = deps.document.createElement('i');
    line.className = 'stage-focus-read';
    line.hidden = true;
    const pictures = createPictureFrame(deps.document, deps.host, deps.gestures, lane => (imageLaneLine(lane) === null ? null : of?.path ?? null));
    const size = (): { width: number; height: number } => ({ width: Math.max(1, deps.host.clientWidth || 320), height: Math.max(1, deps.host.clientHeight || 180) });
    const mark = (): void => {
        const lane = figure?.inspect().lanes.find(item => item.image), at = lane && read !== null ? figure?.frequencyAt(lane.id, read) : null;
        const seen = !!lane && at?.axis === 'y' && at.px >= lane.frame.top && at.px <= lane.frame.top + lane.frame.height;
        line.hidden = !seen;
        if (seen) Object.assign(line.style, { left: `${lane.frame.left}px`, width: `${lane.frame.width}px`, top: `${at.px}px` });
    };
    const make = (): Figure => {
        const made = createFigure({
            document: deps.document, host: deps.host, readout: deps.readout, requests: deps.answers.figure('compare'), words: deps.words, label: deps.label, size: size(), fill: true, narrows: true,
            keepWhileWaiting: () => same, waitingWords: () => deps.waiting,
            // (The window's own row names the recording.)
            laneLabel: () => '', lineLabel: () => of?.name ?? '',
            ...(deps.hint ? { hint: deps.hint } : {}), ...pictures.options,
        });
        pictures.attach(made);
        deps.host.append(line);
        made.on('view', next => { view = next; if (spec) made.show(spec, next); });
        made.on('picture', members => deps.letGo?.(answersLetGo(members?.shown.excluded ?? [], spec?.keys ?? [])));
        made.on('placed', mark);
        if (deps.ResizeObserver) {
            observer = new deps.ResizeObserver(() => { const now = size(); figure?.resize(now.width, now.height); });
            observer.observe(deps.host);
        }
        return made;
    };
    return {
        show(next) {
            same = of?.path === next.path;
            if (!same) { read = null; view = null; }
            of = next;
            spec = compareOverlay({ others: [next.image.key], base: [], compare: [], delta: false, images: true, keys: [next.image] });
            figure ??= make();
            if (!(same && next.image.state === 'pending' && figure.hold())) figure.show(spec, viewOf(spec));
            mark();
        },
        follow(hz) { read = hz; mark(); },
        marks: () => pictures.paint(),
        hide() {
            observer?.disconnect();
            observer = null;
            pictures.detach();
            line.remove();
            figure?.dispose();
            figure = null; of = null; spec = null; read = null; view = null;
        },
        inspect: () => figure?.inspect() ?? null,
    };
}
