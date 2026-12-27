/**
 * The small spectrogram at the left of a row of the folder table: the recording's tile picture (tilePanel.ts keeps
 * it; python-backend/services/tile_answers.py makes it), drawn small by the figure service (screens/tileFigure.ts).
 * The distribution on its own shows the same pictures, larger, each at its recording's value.
 * It is a mark to know a recording by, not a figure to read: no axis, no colour bar, no readout, and the pointer
 * goes through it to the row. This module computes nothing and keeps no picture: it draws what the tile panel keeps
 * and says which rows it wants a picture of.
 *
 * Only the rows in view have one, and only once the table has come to rest; unasked, never more recordings at a
 * time than the project reads unasked (LARGE_BASE). Each picture is over its own recording's whole time and
 * frequency range, and coloured over the one range the tiles are (sharedScale.ts), so a recording looks the same in
 * both; the range's ends are written over the tiles alone.
 */
import type { TileAnswersResult } from '../../../shared/protocol/generated/backendProtocolSchema';
import type { FigureAnswers } from '../../answers/figureRequests';
import type { FigureInspection, FigureWords } from '../../figure/index';
import { createTileFigure, type TileFigure } from '../../screens/tileFigure';

/** A row's picture (CSS px): lower than a row of the table, so the row's height stays what it is. */
export const THUMB = { width: 64, height: 20 } as const;
/** The room the picture's column takes, the picture and the space after it (CSS px). */
export const THUMB_COLUMN_PX = THUMB.width + 8;
/** The least width the file's name keeps beside the pictures (CSS px): in a table narrower than that the pictures are not shown. */
export const THUMB_NAME_LEAST_PX = 180;
/** How long the table rests (no scroll, no new rows) before the rows in view are asked for their pictures. */
export const THUMB_REST_MS = 250;

/** A row whose picture is wanted: its recording and channel (from 0), and the name the canvas says. */
export interface ThumbRow { key: string; filePath: string; channel: number; name: string; /** How long the recording is (s), where its header said it. */ seconds?: number }

/**
 * The rows of the table in view for a scroll position (first, and one past the last): whole or cut rows under the
 * head, none while the table has no height (not on screen).
 */
export function rowsInView(scrollTop: number, clientHeight: number, headHeight: number, rowHeight: number, rows: number): { first: number; last: number } {
    const room = clientHeight - headHeight;
    if (room <= 0 || rowHeight <= 0 || rows <= 0) return { first: 0, last: 0 };
    const first = Math.min(rows, Math.max(0, Math.floor(scrollTop / rowHeight)));
    return { first, last: Math.min(rows, Math.max(first, Math.ceil((scrollTop + room) / rowHeight))) };
}

/**
 * The rows to ask a picture for, of those in view: the ones with none kept, in the rows' order, up to `most`
 * recordings (the channels of one recording count once) and `audio` seconds: a longer one is passed over.
 */
export function thumbsToAsk<T extends { filePath: string; seconds?: number }>(rows: readonly T[], kept: (row: T) => boolean, most: number, audio = Infinity): T[] {
    const files = new Set<string>();
    let seconds = 0;
    const asked: T[] = [];
    for (const row of rows) {
        if (kept(row)) continue;
        if (!files.has(row.filePath)) {
            if (files.size >= most || seconds + (row.seconds ?? 0) > audio) continue;
            seconds += row.seconds ?? 0;
        }
        files.add(row.filePath);
        asked.push(row);
    }
    return asked;
}

/** Where a row's picture is drawn. */
export interface ThumbPlace { row: ThumbRow; host: HTMLElement; size?: { width: number; height: number } }

export interface RowThumbsDeps {
    document: Document;
    figures: FigureAnswers;
    words: FigureWords;
    /** The most recordings asked for unasked at a time. */
    most: number;
    /** And the most audio of them (s). */
    audio?: number;
    /** A row's kept picture, where the tile panel keeps one. */
    value(row: ThumbRow): TileAnswersResult | undefined;
    /** The extents the pictures' one colour range is of. */
    scale(): ReadonlyArray<{ key: string; calibrated: boolean }>;
    /** The rows wanted changed: the tile panel asks the host for those it has no picture of. */
    wantedChanged(): void;
    /** A picture the figure service let go is asked of the host again. */
    lost(row: ThumbRow): void;
    /** A row's picture is drawn. */
    drawn(row: ThumbRow): void;
}

export interface RowThumbs {
    /**
     * The rows in view, each with the element its picture goes in (and the picture's size, where it is not the table's);
     * `rest`: they have come to rest, so their pictures are asked for: of `most` recordings (a screen whose pictures are
     * what was gone to asks for all it shows).
     */
    show(items: readonly ThumbPlace[], rest: boolean, most?: number): void;
    /** The rows a picture is wanted of (asked for at the last rest and still in view). */
    wanted(): ThumbRow[];
    /** Draws the rows in view from what is kept. */
    draw(): void;
    /** What the pictures are made from changed: every one is drawn anew once it is kept again. */
    reset(): void;
    inspect(): { rows: string[]; wanted: string[]; drawn: string[]; figures: Record<string, FigureInspection> };
    dispose(): void;
}

export function createRowThumbs(deps: RowThumbsDeps): RowThumbs {
    const shown = new Map<string, ThumbPlace & { figure: TileFigure | null; drawing: string | null; painted: boolean }>();
    let wanted = new Map<string, ThumbRow>();

    const drop = (key: string): void => {
        const item = shown.get(key);
        if (!item) return;
        item.figure?.dispose();
        item.host.classList.remove('is-drawn');
        shown.delete(key);
    };
    const blank = (item: { host: HTMLElement; figure: TileFigure | null; drawing: string | null; painted: boolean }): void => {
        item.figure?.dispose();
        item.figure = null;
        item.drawing = null;
        item.painted = false;
        item.host.classList.remove('is-drawn');
    };
    const draw = (): void => {
        if (!shown.size) return;
        const scale = deps.scale();
        const scaleKey = scale.map(one => one.key).join(' ');
        for (const item of shown.values()) {
            const value = deps.value(item.row);
            if (!value?.image || !value.imageExtent) { blank(item); continue; }
            // Over its own recording's time and frequencies, and the colours the folder's pictures share.
            const drawing = `${value.image}\n${scaleKey}`;
            if (item.figure && item.drawing === drawing) continue;
            const key = item.row.key;
            item.figure ??= createTileFigure({
                document: deps.document, host: item.host, answers: deps.figures, words: deps.words, label: item.row.name, size: { ...(item.size ?? THUMB), axis: 0 },
                // The placeholder stays until the picture is on the canvas.
                drawn: kept => { const now = shown.get(key); if (now && kept) { now.painted = true; now.host.classList.add('is-drawn'); deps.drawn(now.row); } },
                failed: () => { const now = shown.get(key); if (now) { now.painted = false; now.host.classList.remove('is-drawn'); } },
                lost: () => { const now = shown.get(key); if (now) { blank(now); wanted.set(key, now.row); deps.lost(now.row); } },
            });
            item.drawing = drawing;
            item.figure.show({ key: value.image, calibrated: value.calibrated, scaleWith: scale, frequency: null });
        }
    };

    return {
        show(items, rest, most) {
            const next = new Set(items.map(item => item.row.key));
            for (const key of [...shown.keys()]) if (!next.has(key)) drop(key);
            for (const { row, host, size } of items) {
                const had = shown.get(row.key);
                // (A row drawn again in another element, or at another size, starts afresh there.)
                if (had && (had.host !== host || had.size?.width !== size?.width || had.size?.height !== size?.height)) drop(row.key);
                if (!shown.has(row.key)) shown.set(row.key, { row, host, ...(size ? { size } : {}), figure: null, drawing: null, painted: false });
            }
            // A row that left the view is wanted no more; the rows in view are wanted once the table rests.
            const asked = rest ? thumbsToAsk(items.map(item => item.row), row => deps.value(row) !== undefined, most ?? deps.most, most === undefined ? deps.audio : undefined) : [...wanted.values()].filter(row => next.has(row.key));
            const changed = asked.length !== wanted.size || asked.some(row => !wanted.has(row.key));
            wanted = new Map(asked.map(row => [row.key, row]));
            if (changed && wanted.size) deps.wantedChanged();
            draw();
        },
        wanted: () => [...wanted.values()],
        draw,
        reset() { for (const item of shown.values()) blank(item); },
        inspect: () => ({
            rows: [...shown.keys()], wanted: [...wanted.keys()],
            drawn: [...shown.values()].filter(item => item.painted).map(item => item.row.key),
            figures: Object.fromEntries([...shown.values()].flatMap(item => (item.figure ? [[item.row.key, item.figure.inspect()] as const] : []))),
        }),
        dispose() { for (const key of [...shown.keys()]) drop(key); wanted.clear(); },
    };
}
