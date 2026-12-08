/**
 * The tile view of the folder table: the table's rows as small spectrograms (a tile a recording), in the table's own
 * order and under its filters. Another presentation of the same rows: what is picked here is picked in the table.
 *
 * A tile's picture is the host's (tileHost.ts → python-backend/services/tile_answers.py), asked for by name and
 * drawn by the figure service (screens/tileFigure.ts): this panel computes nothing. Only the tiles on screen are
 * asked for and drawn; a tile scrolled out of sight gives its Figure up, and is drawn again from the kept picture
 * when it comes back.
 */
import { rangePopoverStrings, type UiStrings } from '../../shared/i18n/strings';
import type { TileAnswersResult } from '../../shared/protocol/generated/backendProtocolSchema';
import type { TileRequestMessage, TileResultMessage } from '../../shared/protocol/tileMessages';
import type { FigureAnswers } from '../answers/figureRequests';
import type { FigureInspection } from '../figure/index';
import { createTileFigure, type TileFigure } from '../screens/tileFigure';
import { answerKey, createAnswerStore, type AnswerKey } from './answerStore';

/** A tile's picture and its caption's line (CSS px), the room between tiles, and the frequency axis left of a row. */
export const TILE = { width: 180, height: 110, caption: 20, gap: 8, axis: 56 } as const;
/** How many pictures are asked of the host at a time: the rest of the screen's wait their turn. */
const ASKING = 4;
/** How many tiles' answers (their pictures' keys, no value) are remembered: the pictures themselves are the backend's. */
const REMEMBERED = 4096;

/** A tile as the table gives it: its row, its recording and channel (from 0), and its caption's words. */
export interface TileRow { key: string; filePath: string; channel: number; name: string; value: string }

/** How the tiles lie in a room `width` wide: so many a row, each row this high. */
export function tileLayout(width: number, count: number): { columns: number; rows: number; rowHeight: number } {
    const columns = Math.max(1, Math.floor((width - TILE.axis + TILE.gap) / (TILE.width + TILE.gap)));
    return { columns, rows: Math.ceil(count / columns), rowHeight: TILE.height + TILE.caption + TILE.gap };
}

/** The tiles on screen for a scroll position (first, and one past the last): whole rows, none beyond the screen. A height not known yet counts as 600 px. */
export function tileWindow(scrollTop: number, clientHeight: number, count: number, layout: { columns: number; rowHeight: number }): { first: number; last: number } {
    const top = Math.max(0, Math.floor(scrollTop / layout.rowHeight));
    const bottom = Math.ceil((scrollTop + (clientHeight || 600)) / layout.rowHeight);
    return { first: Math.min(count, top * layout.columns), last: Math.min(count, bottom * layout.columns) };
}

/** Where tile `index` lies (CSS px): the first of a row has the frequency axis's room at its left. */
export function tilePlace(index: number, layout: { columns: number; rowHeight: number }): { left: number; top: number; width: number; axis: number } {
    const column = index % layout.columns;
    const axis = column === 0 ? TILE.axis : 0;
    return { left: column === 0 ? 0 : TILE.axis + column * (TILE.width + TILE.gap), top: Math.floor(index / layout.columns) * layout.rowHeight, width: axis + TILE.width, axis };
}

export interface TilePanelDeps {
    document: Document;
    ResizeObserver?: typeof ResizeObserver;
    /** The folder table's screen (entryTableHtml.ts): its [Table | Tiles] switch and the tiles' place in it. */
    screen: HTMLElement;
    strings: UiStrings;
    figures: FigureAnswers;
    post(message: TileRequestMessage): void;
    /** The table's rows as tiles, in its order (a recording once), and the row picked. */
    rows(): { tiles: readonly TileRow[]; picked: string | null };
    /** A tile was picked: the table picks its row. */
    pick(key: string): void;
}

export interface TilePanel {
    receive(message: TileResultMessage): void;
    /** The table was drawn again (its rows, order or picked row may have changed): the tiles follow. */
    rowsChanged(): void;
    /** What the pictures are made from changed (a calibration, the STFT settings, a file written again, the frequency scale): they are asked for again. */
    refresh(): void;
    isOpen(): boolean;
    inspect(): { open: boolean; count: number; columns: number; drawn: string[]; picked: string | null; asked: number; notes: Record<string, string>; figures: Record<string, FigureInspection> };
    dispose(): void;
}

export function createTilePanel(deps: TilePanelDeps): TilePanel {
    const { document, screen, strings } = deps;
    const part = <T extends HTMLElement>(selector: string): T => {
        const found = screen.querySelector<T>(selector);
        if (!found) throw new Error(`tile panel: ${selector} is not in the folder table's screen`);
        return found;
    };
    const tableButton = part<HTMLButtonElement>('[data-action="entry-view-table"]');
    const tilesButton = part<HTMLButtonElement>('[data-action="entry-view-tiles"]');
    const box = part('[data-entry-tiles]');
    const inner = part('[data-entry-tiles-inner]');
    const empty = part('[data-entry-tiles-empty]');
    const readout = screen.querySelector<HTMLElement>('[data-tiles-readout]');
    const words = { ...strings, range: rangePopoverStrings(strings) };

    let open = false;
    let tiles: readonly TileRow[] = [];
    let picked: string | null = null;
    let layout = tileLayout(0, 0);
    /**
     * The tiles' answers (the keys of their kept pictures), by what they are of: the recording, the channel and the
     * frequency scale. The webview knows no version of a recording that is no track, so the key's basis is `made`:
     * it moves on whenever the host says that what the pictures are made from changed (refresh), and every tile is
     * asked again. A failure is asked again after the store's pause.
     */
    const kept = createAnswerStore<TileAnswersResult>({ capacity: REMEMBERED, retried: () => { if (open) { askMore(); draw(); } } });
    let made = 0;
    /** Each picture on its way, by request id: the answer it is. */
    const waiting = new Map<string, AnswerKey>();
    let asked = 0;
    /** The tiles on screen: each its element and, once its picture is kept, its Figure. */
    const shown = new Map<string, { row: TileRow; index: number; element: HTMLElement; figure: TileFigure | null; picture: string | null }>();

    const scale = (): 'log' | 'linear' => deps.figures.frequencyScale();
    const of = (row: TileRow): AnswerKey => answerKey({ ask: ['tile', row.channel, scale()], file: row.filePath, version: { basis: `tiles-${made}` } });

    /** Asks for the pictures of the tiles on screen that have none yet, a few at a time, in the screen's order. */
    const askMore = (): void => {
        for (const tile of shown.values()) {
            if (waiting.size >= ASKING) return;
            const key = of(tile.row);
            if (!kept.ask(key)) continue;
            const requestId = `tile-${++asked}`;
            waiting.set(requestId, key);
            deps.post({ type: 'tile', requestId, file: tile.row.filePath, channel: tile.row.channel, scale: scale() });
        }
    };

    const note = (element: HTMLElement, text: string): void => {
        const place = element.querySelector<HTMLElement>('[data-tile-note]');
        if (!place) return;
        place.textContent = text;
        place.hidden = !text;
    };

    /** The extents of the tiles on screen whose pictures are kept: what each tile's colour range is shared with. */
    const extents = (): string[] => [...new Set([...shown.values()].flatMap(tile => {
        const extent = kept.value(of(tile.row))?.imageExtent;
        return extent ? [extent] : [];
    }))].sort();

    /** Draws the tiles on screen from what is kept: a Figure where a picture is, a word where none can be. */
    const draw = (): void => {
        const shared = extents();
        const sharedKey = shared.join('\n');
        for (const tile of shown.values()) {
            const key = of(tile.row);
            const value = kept.value(key);
            if (!value) {
                tile.figure?.dispose();
                tile.figure = null;
                tile.picture = null;
                note(tile.element, kept.state(key) === 'failed' ? kept.reason(key) ?? strings.tileNoPicture : strings.tileWaiting);
                continue;
            }
            if (!value.image || !value.imageExtent) {
                tile.figure?.dispose();
                tile.figure = null;
                tile.picture = null;
                note(tile.element, value.noLevels === 'too-short' ? strings.tileTooShort : strings.tileNoPicture);
                continue;
            }
            note(tile.element, '');
            const drawing = `${value.image}\n${sharedKey}`;
            if (tile.figure && tile.picture === drawing) continue;
            const host = tile.element.querySelector<HTMLElement>('[data-tile-figure]');
            if (!host) continue;
            const place = tilePlace(tile.index, layout);
            tile.figure ??= createTileFigure({ document, host, answers: deps.figures, words, label: tile.row.name, size: { width: TILE.width, height: TILE.height, axis: place.axis }, ...(readout ? { readout } : {}) });
            tile.picture = drawing;
            // The colour's own extent is named by the picture; the others' share the range with it.
            tile.figure.show({ key: value.image, calibrated: value.calibrated, scaleWith: shared.filter(key => key !== value.imageExtent) });
        }
    };

    const element = (row: TileRow, index: number): HTMLElement => {
        const place = tilePlace(index, layout);
        const tile = document.createElement('div');
        tile.className = 'entry-tile';
        tile.dataset.key = row.key;
        tile.setAttribute('role', 'option');
        tile.style.left = `${place.left}px`;
        tile.style.top = `${place.top}px`;
        tile.style.width = `${place.width}px`;
        const figure = document.createElement('div');
        figure.className = 'entry-tile-figure';
        figure.dataset.tileFigure = '';
        figure.style.height = `${TILE.height}px`;
        const said = document.createElement('div');
        said.className = 'entry-tile-note';
        said.dataset.tileNote = '';
        said.style.left = `${place.axis}px`;
        said.hidden = true;
        const caption = document.createElement('div');
        caption.className = 'entry-tile-caption';
        caption.style.marginLeft = `${place.axis}px`;
        const name = document.createElement('span');
        name.className = 'entry-tile-name';
        name.textContent = row.name;
        name.title = row.name;
        const value = document.createElement('span');
        value.className = 'entry-tile-value';
        value.textContent = row.value;
        caption.append(name, value);
        tile.append(figure, said, caption);
        return tile;
    };

    const mark = (): void => {
        for (const tile of shown.values()) {
            const on = tile.row.key === picked;
            tile.element.classList.toggle('is-picked', on);
            tile.element.setAttribute('aria-selected', String(on));
        }
    };

    /** Puts on screen the tiles the scroll position shows, and takes off those it no longer does. */
    const place = (): void => {
        if (!open) return;
        const next = tileLayout(box.clientWidth, tiles.length);
        const relaid = next.columns !== layout.columns;
        layout = next;
        inner.style.height = `${layout.rows * layout.rowHeight}px`;
        const { first, last } = tileWindow(box.scrollTop, box.clientHeight, tiles.length, layout);
        const wanted = new Map(tiles.slice(first, last).map((row, offset) => [row.key, { row, index: first + offset }] as const));
        for (const [key, tile] of [...shown]) {
            const now = wanted.get(key);
            // Gone from the screen, at another place, or of another recording or caption: taken off (and put on again below).
            if (now && !relaid && now.index === tile.index && JSON.stringify(now.row) === JSON.stringify(tile.row)) continue;
            tile.figure?.dispose();
            tile.element.remove();
            shown.delete(key);
        }
        for (const [key, { row, index }] of wanted) {
            if (shown.has(key)) continue;
            const made = element(row, index);
            inner.append(made);
            shown.set(key, { row, index, element: made, figure: null, picture: null });
        }
        empty.hidden = tiles.length > 0;
        mark();
        askMore();
        draw();
    };

    const read = (): void => {
        const now = deps.rows();
        tiles = now.tiles;
        picked = now.picked;
        place();
    };

    const clear = (): void => {
        for (const tile of shown.values()) { tile.figure?.dispose(); tile.element.remove(); }
        shown.clear();
    };

    const setOpen = (next: boolean): void => {
        if (open === next) return;
        open = next;
        tableButton.setAttribute('aria-pressed', String(!open));
        tilesButton.setAttribute('aria-pressed', String(open));
        screen.classList.toggle('is-tiles', open);
        box.hidden = !open;
        if (open) read(); else clear();
    };

    const onClick = (event: Event): void => {
        const target = event.target as HTMLElement | null;
        const action = target?.closest<HTMLElement>('[data-action]')?.getAttribute('data-action');
        if (action === 'entry-view-tiles') { setOpen(true); return; }
        if (action === 'entry-view-table') { setOpen(false); return; }
    };
    /** A press on a tile picks it (before the Figure's own gestures: a press on the picture picks too). */
    const onPress = (event: Event): void => {
        const key = (event.target as HTMLElement | null)?.closest<HTMLElement>('.entry-tile')?.dataset.key;
        if (key === undefined || key === picked) return;
        picked = key;
        mark();
        deps.pick(key);
    };
    const onScroll = (): void => place();
    screen.addEventListener('click', onClick);
    box.addEventListener('pointerdown', onPress, true);
    box.addEventListener('scroll', onScroll);
    const observer = deps.ResizeObserver ? new deps.ResizeObserver(() => place()) : null;
    observer?.observe(box);

    return {
        receive(message) {
            const key = waiting.get(message.requestId);
            if (key === undefined) return;
            waiting.delete(message.requestId);
            // An answer asked for before a refresh is kept under the old basis: no tile asks for it any more.
            if ('error' in message) kept.fail(key, message.error); else kept.ready(key, message.value);
            if (!open) return;
            askMore();
            draw();
        },
        rowsChanged() {
            if (open) read();
        },
        refresh() {
            made += 1;
            kept.clear();
            if (!open) return;
            askMore();
            draw();
        },
        isOpen: () => open,
        inspect: () => ({
            open, count: tiles.length, columns: layout.columns, drawn: [...shown.keys()], picked, asked,
            notes: Object.fromEntries([...shown].flatMap(([key, tile]) => { const text = tile.element.querySelector<HTMLElement>('[data-tile-note]:not([hidden])')?.textContent; return text ? [[key, text] as const] : []; })),
            figures: Object.fromEntries([...shown].flatMap(([key, tile]) => (tile.figure ? [[key, tile.figure.inspect()] as const] : []))),
        }),
        dispose() {
            screen.removeEventListener('click', onClick);
            box.removeEventListener('pointerdown', onPress, true);
            box.removeEventListener('scroll', onScroll);
            observer?.disconnect();
            clear();
        },
    };
}
