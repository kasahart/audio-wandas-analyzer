/**
 * Where the compared recording and the base differ most, in words, whether or not the Δ is drawn: the comparison's first
 * answer is in sight before anything is pressed (docs/display-rules.md R7). The words, the point and the band are the
 * Figure's own, of a Δ lane drawn on no page: nothing here computes, words or rounds a number.
 */
import type { FigureAnswers } from '../answers/figureRequests';
import { DELTA_LANE } from '../charts/compareOverlay';
import { createFigure, type Figure, type FigureSpec, type FigureView, type FigureWords, type HeadlinePeak, type HeadlinePoint } from '../figure/index';

/** The size the lane is asked at: its points are not shown, and the headline does not depend on them. */
const SIZE = { width: 200, height: 100 };

export interface DeltaHeadlineDeps {
    document: Document;
    place?: string;
    /** Where the words are written; empty while there are none. */
    host: HTMLElement;
    answers: FigureAnswers;
    words: FigureWords;
    /** Which compare slot the Δ is of. */
    deltaSlot: () => number | null | undefined;
    /** The words, or the band, are others now. */
    changed(): void;
}

export interface DeltaHeadline {
    /** The Δ of `spec` (its Δ lane) over `view`'s range across. */
    show(spec: FigureSpec, view: FigureView | null): void;
    hide(): void;
    /** The band the point stands in, and the words; null while there is no Δ. */
    said(): { text: string; band: [number, number] | null; peak: HeadlinePeak | null; /** The point itself. */ point: HeadlinePoint | null; /** Its picture is on its way. */ waiting: boolean } | null;
}

export function createDeltaHeadline(deps: DeltaHeadlineDeps): DeltaHeadline {
    let figure: Figure | null = null;
    let shown = '';
    const make = (): Figure => {
        const made = createFigure({
            document: deps.document, host: deps.document.createElement('div'), headlineHost: deps.host, requests: deps.answers.figure(deps.place),
            words: deps.words, label: '', size: SIZE, deltaSlot: deps.deltaSlot, keepWhileWaiting: false,
        });
        made.on('picture', () => deps.changed());
        return made;
    };
    return {
        show(spec, view) {
            const asked: FigureSpec = { ...spec, lanes: spec.lanes.filter(lane => lane.id === DELTA_LANE) };
            const across: FigureView | null = view?.x ? { x: view.x } : null;
            // (The words name the compared recording's role: a role given to it anew is other words of the same answer.)
            const key = JSON.stringify([asked, across, deps.deltaSlot() ?? null]);
            if (figure && key === shown) return;
            shown = key;
            figure ??= make();
            figure.show(asked, across);
        },
        hide() {
            figure?.dispose();
            figure = null;
            shown = '';
            deps.host.textContent = '';
            deps.changed();
        },
        said() {
            const seen = figure?.inspect();
            return seen ? { text: seen.headline, band: seen.headlineBand, peak: seen.headlinePeak, point: seen.headlinePoint, waiting: seen.waiting } : null;
        },
    };
}
