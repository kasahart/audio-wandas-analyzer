/**
 * The small pictures the recordings travel as (arrangeTravel.ts), had before they are needed: once the page has been at
 * rest for a moment, the pictures of the first recordings in the table's order are asked for and drawn out of sight, one
 * at a time, so that a recording not seen as a tile yet is no blank sheet on its way. Which recordings, and how many at
 * most, is the page's to say (the project's limit on reading unasked: docs/display-rules.md R1).
 *
 * It gives way to everything else. The page is at rest while nothing is on its way to or from the host, no file is
 * being read, and nobody has pressed, typed, scrolled or dragged for AHEAD_REST_MS. A request of anyone else, or a hand
 * on the page, ends what it was about to do: a drawing under way is taken back, and nothing more is asked until the
 * page rests again. (A recording already being read is read to its end: the host cannot be stopped in the middle of it.)
 */
import type { TileAnswersResult } from '../../../shared/protocol/generated/backendProtocolSchema';
import type { FigureAnswers } from '../../answers/figureRequests';
import { askerOf } from '../../answers/longComputations';
import type { FigureWords } from '../../figure/index';
import { createTileFigure, type TileFigure } from '../../screens/tileFigure';
import type { ThumbRow } from '../common/rowThumbs';
import { TILE } from '../common/tileLayout';

/** How long the page is at rest before a picture is asked for unasked (ms). */
export const AHEAD_REST_MS = 1200;
/** Between one picture and the next (ms): the page takes what a hand or a screen asked meanwhile first. */
const NEXT_MS = 30;
/** A request whose answer never came is waited for no longer than this (ms). */
const LOST_MS = 120_000;
/** Presses, keys and scrolls are a hand on the page. */
const HANDS = ['pointerdown', 'pointerup', 'keydown', 'wheel'] as const;
/** Messages with an id that no answer names (the tracks chosen: `busy` says while they are read; a sound let go), and answers in parts. */
const UNANSWERED = new Set(['analyze-selected-files', 'release-band-audio']), STREAMED = new Set(['compare-scan-result', 'entry-probe-result']);

export interface AheadPicturesDeps {
    document: Document;
    window: Window;
    figures: FigureAnswers;
    words: FigureWords;
    /** The recordings whose pictures are wanted, in the order they are wanted; none where the pictures are turned off. */
    rows(): readonly ThumbRow[];
    /** Whether a row (its key) has a picture to travel as. */
    has(key: string): boolean;
    /** A row's kept picture, where the tile panel keeps one. */
    value(row: ThumbRow): TileAnswersResult | undefined;
    /** Asks the host for a row's picture: the request's id; null where it is on its way, or failed and not to be asked again now. */
    ask(row: ThumbRow): string | null;
    /** A row's picture, drawn: its canvas, whole (it goes right after). */
    give(key: string, canvas: HTMLCanvasElement): void;
    /** Whether the page is busy with something that is no request of its own (files being read). */
    busy(): boolean;
}

export interface AheadPictures {
    /** Told of every message posted to the host, and of every one that came from it. */
    posted(message: object): void;
    received(message: object): void;
    /** The recordings or their order may have changed. */
    changed(): void;
    /** What the pictures are made from changed: those that could not be had are tried again. */
    forget(): void;
    inspect(): { asked: number; waiting: number };
    dispose(): void;
}

const field = (message: object, name: string): unknown => (message as Record<string, unknown>)[name];

export function createAheadPictures(deps: AheadPicturesDeps): AheadPictures {
    const { window, document } = deps;
    const now = (): number => window.performance.now();
    /** Requests of others on their way, and when each was posted; its own (one at a time). */
    const others = new Map<string, number>();
    const own = new Set<string>();
    /** The rows that gave no picture (too short a recording, one the service could not draw). */
    const without = new Set<string>();
    let drawing: { figure: TileFigure; id: string; host: HTMLElement } | null = null;
    let restedFrom = now();
    let timer: number | undefined;
    let asked = 0, disposed = false;

    const letGo = (): void => { const was = drawing; drawing = null; was?.figure.dispose(); };
    const later = (ms: number): void => { if (disposed) return; if (timer !== undefined) window.clearTimeout(timer); timer = window.setTimeout(step, ms); };
    const stir = (): void => { restedFrom = now(); letGo(); later(AHEAD_REST_MS); };
    const atRest = (): boolean => {
        for (const [id, since] of others) if (now() - since > LOST_MS) others.delete(id);
        return !document.hidden && !others.size && now() - restedFrom >= AHEAD_REST_MS - 1 && !deps.busy();
    };
    const draw = (row: ThumbRow, value: TileAnswersResult, image: string): void => {
        const host = document.createElement('div');
        let made: NonNullable<typeof drawing> | null = null;
        const done = (kept: boolean): void => {
            if (!made || drawing !== made) return;
            const canvas = host.querySelector('canvas');
            if (kept && canvas) deps.give(row.key, canvas); else without.add(row.key);
            // (Out of the figure's own call: it is disposed.)
            window.setTimeout(() => { if (drawing === made) letGo(); later(NEXT_MS); }, 0);
        };
        const figure = createTileFigure({ document, host, answers: deps.figures, words: deps.words, label: row.name, size: { width: TILE.width, height: TILE.height, axis: 0 }, drawn: done, failed: () => done(false), lost: () => done(false) });
        made = { figure, id: figure.inspect().figureId, host };
        drawing = made;
        figure.show({ key: image, calibrated: value.calibrated, scaleWith: [], frequency: null });
    };
    const step = (): void => {
        timer = undefined;
        if (disposed || drawing || own.size) return;
        const lacking = deps.rows().filter(row => !without.has(row.key) && !deps.has(row.key));
        if (!lacking.length) return;
        if (!atRest()) { later(AHEAD_REST_MS); return; }
        for (const row of lacking) {
            const value = deps.value(row);
            if (value?.image && value.imageExtent) { draw(row, value, value.image); return; }
            if (value) { without.add(row.key); continue; }
            asking = true;
            const id = deps.ask(row);
            asking = false;
            if (id !== null) { own.add(id); asked += 1; return; }
        }
    };
    /** Its own request is being posted: the message is told before its id is known here. */
    let asking = false;

    for (const type of HANDS) window.addEventListener(type, stir, { capture: true, passive: true });
    later(AHEAD_REST_MS);
    return {
        posted(message) {
            const type = field(message, 'type'), id = field(message, 'requestId');
            // (Its own request; letting go of what is held asks for nothing.)
            if (asking || type === 'figure-cancel' || field(message, 'command') === 'figure-release' || type === 'comparison-panel-test-snapshot') return;
            const payload = field(message, 'payload');
            if (drawing && type === 'figure-request' && payload && field(payload, 'figureId') === drawing.id) return;
            // (A newer scan of the same asker takes the older one's place, whose end is then never told: longComputations.ts.)
            if (type === 'compare-scan' && typeof id === 'string') for (const other of others.keys()) if (askerOf(other) === askerOf(id)) others.delete(other);
            if (typeof id === 'string' && !UNANSWERED.has(String(type))) others.set(id, now());
            stir();
        },
        received(message) {
            const id = field(message, 'requestId');
            if (typeof id !== 'string') return;
            if (own.delete(id)) { later(NEXT_MS); return; }
            // (A scan's files come one by one, each under its request's id; its end is told on its own.)
            if (STREAMED.has(String(field(message, 'type')))) { if (others.has(id)) stir(); return; }
            if (others.delete(id)) stir();
        },
        changed() { if (timer === undefined && !drawing && !own.size) later(AHEAD_REST_MS); },
        forget() { without.clear(); },
        inspect: () => ({ asked, waiting: others.size }),
        dispose() {
            disposed = true;
            if (timer !== undefined) window.clearTimeout(timer);
            letGo();
            for (const type of HANDS) window.removeEventListener(type, stir, { capture: true });
        },
    };
}
