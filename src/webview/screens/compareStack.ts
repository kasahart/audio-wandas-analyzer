/**
 * The comparison's two spectrograms laid over one another on screen (figure-design.md 第 4 節 screens/): a Figure of
 * its own above the comparison's lines (its axis across is the recordings' time, not their frequency), declared by
 * charts/compareOverlay.ts `compareStack`. The base's recording is drawn below and the compared one over it, their
 * heights faded by the Δ the comparison's own Δ lane shows; the fading, its two levels and whether the two can be
 * laid over one another at all are the figure service's (python-backend/figures/). This screen decides nothing of
 * them: it hands the Figure the keys, and what the picture says it tells on (`told`), for the comparison to write in
 * words. Where the picture says they are not laid over one another, it shows the same recordings a lane each, as
 * they are, and keeps to that until the recordings or their answers are others.
 *
 * Its mouse is every spectrogram's (screens/pictureFrame.ts): laid over one another, a click is the compared
 * recording's. The Figure keeps its own zoom; hidden, it is disposed and its holdings released.
 */
import { compareOverlay, compareStack, imageLaneLine, OVERLAY_LINE, STACK_LANE } from '../charts/compareOverlay';
import type { FigureAnswers } from '../answers/figureRequests';
import { answersLetGo } from '../answers/figureKeys';
import { createFigurePngs, type FigurePng } from './figurePng';
import { createPlaceMarks } from './markedPlace';
import { createPictureFrame, type PictureGestures } from './pictureFrame';
import { createFigure, type Figure, type FigureInspection, type FigureKey, type FigureSpec, type FigureView, type FigureWords, type LegendEntry } from '../figure/index';

/** One recording of the two: its row's key, its image's key, its name and its role's colour. */
export interface StackRecording { path: string; image: FigureKey; name: string; colour: string; /** Its slot's number and its name, for the words of a narrow window. */ short?: string }

/** What is shown: the two recordings and the Δ their heights are faded by (the Δ lane's own keys). */
export interface CompareStackOf {
    base: StackRecording;
    compare: StackRecording;
    fade: { compare: FigureKey; base: readonly FigureKey[] };
    /** What the plot says while it is waited for (`before`: over the picture of the conditions before). */
    waiting?: (before: boolean) => string;
}

/**
 * What the picture says: laid over one another (the two levels of |Δ| the fading goes between); on its way; or not
 * laid over one another, and why (the figure service's word).
 */
export type CompareStackTold =
    | { state: 'drawn'; gone: number; full: number }
    | { state: 'waiting' }
    /** No picture could be had (the backend failed, or it is over what is kept). */
    | { state: 'failed' }
    | { state: 'apart'; reason: string };

export interface CompareStackDeps {
    document: Document;
    host: HTMLElement;
    readout: HTMLElement;
    answers: FigureAnswers;
    words: FigureWords;
    label: string;
    hint?: (where: 'plot' | 'axis' | 'colour' | null) => void;
    ResizeObserver?: typeof ResizeObserver;
    told(said: CompareStackTold): void;
    /** What a drag and a click on the picture do (the frame, the sound). */
    gestures: PictureGestures;
    /** Told with every picture: the kept answers it holds no more though declared usable (as screens/compareOverlay.ts). */
    letGo?(keys: readonly string[]): void;
}

export interface CompareStackScreen {
    show(of: CompareStackOf): void;
    hide(): void;
    shown(): boolean;
    /** The frame or the cursor moved: they are painted again over the picture. */
    marks(): void;
    /** Every axis back to its whole. */
    reset(): void;
    inspect(): FigureInspection | null;
    /** The PNG of what is shown, drawn by a Figure of its own at a fixed size; `words`: said on its strip after the two names. */
    exportPng(size: { width: number; height: number }, words: string): Promise<FigurePng>;
}

const BASE = OVERLAY_LINE.baseEach(1), COMPARE = OVERLAY_LINE.compare(1);

export function createCompareStackScreen(deps: CompareStackDeps): CompareStackScreen {
    let figure: Figure | null = null;
    let observer: ResizeObserver | null = null;
    let of: CompareStackOf | null = null;
    let view: FigureView | null = null;
    let spec: FigureSpec | null = null;
    /** The two recordings shown, whether the last `show` was of the same two, and what the plot says of its wait. */
    let drawnTwo = '', sameTwo = false;
    let waitingWords: ((before: boolean) => string) | null = null;
    /** The recordings and answers the picture said are not laid over one another (their spec as one string), and why. */
    let apart: { of: string; reason: string } | null = null;
    const pngs = createFigurePngs({ document: deps.document, answers: deps.answers, place: 'compare' });

    const sizeOf = (): { width: number; height: number } => ({ width: Math.max(1, deps.host.clientWidth || 600), height: Math.max(1, deps.host.clientHeight || 240) });
    const recordingOf = (line: string): StackRecording | undefined => (line === BASE ? of?.base : line === COMPARE ? of?.compare : undefined);
    const pictures = createPictureFrame(deps.document, deps.host, deps.gestures, lane => (lane === STACK_LANE ? of?.compare : recordingOf(imageLaneLine(lane) ?? ''))?.path ?? null);
    const marks = createPlaceMarks(deps.document, deps.host, () => deps.gestures.marked?.place() ?? null);
    const keysOf = (shown: CompareStackOf): FigureKey[] => [...new Map([shown.base.image, shown.compare.image, shown.fade.compare, ...shown.fade.base].map(entry => [entry.key, entry])).values()];
    const stacked = (shown: CompareStackOf): FigureSpec => compareStack({ base: shown.base.image.key, compare: shown.compare.image.key, fade: { compare: shown.fade.compare.key, base: shown.fade.base.map(entry => entry.key) }, keys: keysOf(shown) });
    /** The same two a lane each, as the comparison shows images: the base's above the compared one's. */
    const lanes = (shown: CompareStackOf): FigureSpec => compareOverlay({ others: [], base: [shown.base.image.key], compare: [shown.compare.image.key], delta: false, images: true, keys: [shown.base.image, shown.compare.image] });
    /** A lane's range up or of its colours is every lane's (the two are looked at together), whichever way they are shown. */
    const viewFor = (shown: FigureSpec): FigureView | null => {
        const one = view?.lanes?.[0];
        return view ? { x: view.x ?? [null, null], ...(one ? { lanes: shown.lanes.map(lane => ({ ...one, lane: lane.id })) } : {}) } : null;
    };
    const options = (): Pick<Parameters<typeof createFigure>[0], 'words' | 'label' | 'lineLabel' | 'lineStyle' | 'laneLabel' | 'stackColours'> => ({
        words: deps.words, label: deps.label,
        lineLabel: line => recordingOf(line.id)?.name ?? line.id,
        lineStyle: line => ({ colour: recordingOf(line.id)?.colour ?? '#7f7f7f', width: 1.5 }),
        laneLabel: lane => recordingOf(imageLaneLine(lane) ?? '')?.name ?? lane,
        stackColours: () => ({ under: of?.base.colour ?? '#7f7f7f', over: of?.compare.colour ?? '#7f7f7f' }),
    });
    const draw = (): void => {
        if (!figure || !of) return;
        const declared = stacked(of);
        spec = apart?.of === JSON.stringify(declared) ? lanes(of) : declared;
        figure.show(spec, viewFor(spec));
        marks.paint();
    };
    /** What the picture drawn says, told on; one that says the two are not laid over one another is drawn again a lane each. */
    const tell = (): void => {
        if (!figure || !of) return;
        if (apart && apart.of === JSON.stringify(stacked(of))) { deps.told({ state: 'apart', reason: apart.reason }); return; }
        const seen = figure.inspect();
        if (seen.failure && seen.failure !== 'busy') { deps.told({ state: 'failed' }); return; }
        const said = seen.stacks.find(item => item.lane === STACK_LANE);
        // (The last picture shown on a new view or size meanwhile is still of these recordings: its words stay.)
        if ((seen.waiting && !seen.mapped) || !said || said.status === 'waiting') { deps.told({ state: 'waiting' }); return; }
        if (said.status === 'drawn') {
            deps.told({ state: 'drawn', gone: said.gone ?? 0, full: said.full ?? 0 });
            return;
        }
        apart = { of: JSON.stringify(stacked(of)), reason: said.status };
        deps.told({ state: 'apart', reason: said.status });
        draw();
    };
    const make = (): Figure => {
        const made = createFigure({
            document: deps.document, host: deps.host, readout: deps.readout, requests: deps.answers.figure('compare'), size: sizeOf(), fill: true, narrows: true,
            keepWhileWaiting: () => sameTwo, waitingWords: before => waitingWords?.(before) ?? '',
            ...(deps.hint ? { hint: deps.hint } : {}),
            ...options(), ...pictures.options,
        });
        pictures.attach(made);
        marks.attach(made);
        made.on('view', next => {
            const specified = next.x?.some(end => end !== null) || next.lanes?.some(lane => lane.y.some(end => end !== null) || lane.colour?.some(end => end !== null));
            const one = next.lanes?.find(lane => lane.y.some(end => end !== null) || lane.colour?.some(end => end !== null));
            view = specified ? { x: next.x ?? [null, null], ...(one ? { lanes: [one] } : {}) } : null;
            draw();
        });
        made.on('picture', members => {
            tell();
            deps.letGo?.(answersLetGo(members?.shown.excluded ?? [], spec?.keys ?? []));
        });
        const Observer = deps.ResizeObserver;
        if (Observer) {
            observer = new Observer(() => { const now = sizeOf(); figure?.resize(now.width, now.height); });
            observer.observe(deps.host);
        }
        return made;
    };
    return {
        show(next) {
            // (Two others, maybe of another folder, are shown whole: the part zoomed to is of the recordings it was set on.)
            if (of && ![of.base.name, of.compare.name].some(name => name === next.base.name || name === next.compare.name)) view = null;
            of = next;
            deps.host.hidden = false;
            figure ??= make();
            if (!observer) { const size = sizeOf(); figure.resize(size.width, size.height); }
            // The same two under other conditions: the picture stays until theirs is in (compareOverlay.ts, show).
            const two = JSON.stringify([next.base.name, next.compare.name]);
            sameTwo = two === drawnTwo;
            drawnTwo = two;
            waitingWords = next.waiting ?? null;
            if (sameTwo && [next.base.image, next.compare.image].some(key => key.state === 'pending') && figure.hold()) return;
            draw();
            tell();
        },
        hide() {
            deps.host.hidden = true;
            observer?.disconnect();
            observer = null;
            pngs.drop();
            pictures.detach();
            marks.detach();
            figure?.dispose();
            figure = null;
            spec = null;
        },
        shown: () => figure !== null,
        marks: () => pictures.paint(),
        reset() { view = null; draw(); },
        inspect: () => figure?.inspect() ?? null,
        exportPng(size, words) {
            const seen = figure?.inspect();
            if (!figure || !seen || seen.waiting || !seen.dataId || !spec || !of) return Promise.resolve({ status: 'none' as const });
            const taken = of;
            const legend: LegendEntry[] = [{ name: taken.base.name, colour: taken.base.colour }, { name: taken.compare.name, colour: taken.compare.colour }, ...(words ? [{ name: words }] : [])];
            const names = new Map([[BASE, taken.base], [COMPARE, taken.compare]]);
            return pngs.draw('png', {
                dataId: seen.dataId, spec, view: viewFor(spec), size,
                options: {
                    words: deps.words, label: deps.label,
                    lineLabel: line => names.get(line.id)?.name ?? line.id,
                    lineStyle: line => ({ colour: names.get(line.id)?.colour ?? '#7f7f7f', width: 1.5 }),
                    laneLabel: lane => names.get(imageLaneLine(lane) ?? '')?.name ?? lane,
                    stackColours: () => ({ under: taken.base.colour, over: taken.compare.colour }),
                },
                legend: () => legend,
            });
        },
    };
}
