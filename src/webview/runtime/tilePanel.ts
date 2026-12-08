/**
 * The tile view of the folder table: the table's rows as small spectrograms (a tile a recording), in the table's own
 * order and under its filters. Another presentation of the same rows: what is picked here is picked in the table.
 *
 * A tile's picture is the host's (tileHost.ts → python-backend/services/tile_answers.py), asked for by name and
 * drawn by the figure service (screens/tileFigure.ts): this panel computes nothing. Only the tiles on screen are
 * asked for and drawn; a tile scrolled out of sight gives its Figure up, and is drawn again from the kept picture
 * when it comes back. The tiles on screen share one frequency range and, among recordings whose levels compare, one
 * colour range; the colour's meaning (quantity, unit, both ends) is written once, in the row above the tiles (R4).
 */
import { rangePopoverStrings, type UiStrings } from '../../shared/i18n/strings';
import type { TileAnswersResult } from '../../shared/protocol/generated/backendProtocolSchema';
import type { TileRequestMessage, TileResultMessage } from '../../shared/protocol/tileMessages';
import type { FigureAnswers } from '../answers/figureRequests';
import type { FigureInspection } from '../figure/index';
import { createTileFigure, type TileFigure } from '../screens/tileFigure';
import { stepText } from '../shell/numberText';
import { answerKey, createAnswerStore, type AnswerKey } from './answerStore';

/** A tile's picture, its caption's line and the line of its tools under it (CSS px), the room between tiles, and the frequency axis left of a row. */
export const TILE = { width: 180, height: 110, caption: 20, tools: 22, gap: 8, axis: 56 } as const;
/** How many pictures are asked of the host at a time: the rest of the screen's wait their turn. */
const ASKING = 4;
/** How many tiles' answers (their pictures' keys, no value) are remembered: the pictures themselves are the backend's. */
const REMEMBERED = 4096;

/**
 * A tile as the table gives it: its row, its recording and channel (from 0), its caption's words, the slot it is in
 * (-1: none), its memo, and its row's tools as the table writes them (markup of the table's own buttons).
 */
export interface TileRow { key: string; filePath: string; channel: number; name: string; value: string; slot: number; memo: string; tools: string }

/** How the tiles lie in a room `width` wide: so many a row, each row this high. */
export function tileLayout(width: number, count: number): { columns: number; rows: number; rowHeight: number } {
    const columns = Math.max(1, Math.floor((width - TILE.axis + TILE.gap) / (TILE.width + TILE.gap)));
    return { columns, rows: Math.ceil(count / columns), rowHeight: TILE.height + TILE.caption + TILE.tools + TILE.gap };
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

/** The scroll position that brings tile `index`'s row wholly on screen by the least scroll (the position it has, if the row is there already). */
export function tileFollow(index: number, scrollTop: number, clientHeight: number, layout: { columns: number; rowHeight: number }): number {
    const top = Math.floor(index / layout.columns) * layout.rowHeight;
    const height = clientHeight || 600;
    // A room lower than a row shows the row's top (never its lower part alone).
    if (top < scrollTop || layout.rowHeight >= height) return top;
    if (top + layout.rowHeight > scrollTop + height) return top + layout.rowHeight - height;
    return scrollTop;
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
    /** The table is shown again: it brings the picked row on screen. */
    reveal(key: string): void;
}

export interface TilePanel {
    receive(message: TileResultMessage): void;
    /** The table was drawn again (its rows, order or picked row may have changed): the tiles follow. */
    rowsChanged(): void;
    /** What the pictures are made from changed (a calibration, the STFT settings, a file written again, the frequency scale): they are asked for again. */
    refresh(): void;
    isOpen(): boolean;
    /** How many tiles a row holds while the view is open; null while the table is shown. */
    columns(): number | null;
    inspect(): { open: boolean; count: number; columns: number; drawn: string[]; picked: string | null; asked: number; notes: Record<string, string>; figures: Record<string, FigureInspection>; colours: Array<{ name: string; low: string; high: string }> };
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
    const colourKey = screen.querySelector<HTMLElement>('[data-tiles-key]');
    const words = { ...strings, range: rangePopoverStrings(strings) };

    let open = false;
    let tiles: readonly TileRow[] = [];
    let picked: string | null = null;
    let layout = tileLayout(0, 0);
    /** The tile to scroll to at the next placing (a row picked elsewhere than by a press here); null: none. */
    let following: number | null = null;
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
    const shown = new Map<string, { row: TileRow; index: number; element: HTMLElement; figure: TileFigure | null; picture: string | null; lost: boolean }>();
    /** The colour ranges written above the tiles: one for each level the tiles on screen are in. */
    let colours: Array<{ name: string; low: string; high: string }> = [];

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

    /**
     * The extents of the tiles on screen whose pictures are kept (each with whether its recording is calibrated): what
     * each tile's colour range is shared with. The figure service shares a range only among levels that compare (one
     * unit, reference and level name, R1): a tile of another level keeps a range with those of its own.
     */
    const extents = (): Array<{ key: string; calibrated: boolean }> => [...new Map([...shown.values()].flatMap(tile => {
        const value = tile.picture === 'lost' ? undefined : kept.value(of(tile.row));
        return value?.imageExtent ? [[value.imageExtent, { key: value.imageExtent, calibrated: value.calibrated }] as const] : [];
    })).values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    // (A tile whose picture could not be kept draws nothing: it has no part in the ranges, below.)

    /**
     * The frequency range the tiles on screen are shown over: from the lowest lower end to the highest upper end of
     * their pictures. Recordings of other sample rates end elsewhere; only a row's first tile has an axis, so every
     * tile is drawn over this one range and a tone lies at one height in all of them (R4).
     */
    const frequency = (): [number, number] | null => {
        const limits = [...shown.values()].flatMap(tile => {
            const found = tile.picture === 'lost' ? undefined : kept.value(of(tile.row));
            return found?.frequencyLowHz !== undefined && found.frequencyHighHz !== undefined ? [[found.frequencyLowHz, found.frequencyHighHz] as const] : [];
        });
        return limits.length ? [Math.min(...limits.map(found => found[0])), Math.max(...limits.map(found => found[1]))] : null;
    };

    /**
     * Writes what the tiles' colours mean, once for all tiles (R4): the quantity with its unit and reference, and both
     * ends of the range, as the drawn pictures say them (a tile has no colour bar of its own). Recordings whose levels
     * do not compare have a range each, so each is written.
     */
    const writeColours = (): void => {
        const found = new Map<string, { name: string; low: string; high: string }>();
        if (open) {
            for (const tile of shown.values()) {
                const image = tile.figure?.inspect().lanes[0]?.image;
                if (!image) continue;
                const said = { name: image.colourName, low: stepText(image.colour[0], 0.1), high: stepText(image.colour[1], 0.1) };
                found.set(`${said.name}\n${said.low}\n${said.high}`, said);
            }
        }
        const next = [...found.values()];
        if (JSON.stringify(next) === JSON.stringify(colours)) return;
        colours = next;
        if (!colourKey) return;
        colourKey.replaceChildren(...colours.map(said => {
            const item = document.createElement('span');
            item.className = 'entry-tiles-key-item';
            const part = (className: string, text: string): HTMLElement => { const made = document.createElement('span'); made.className = className; made.textContent = text; return made; };
            item.append(part('entry-tiles-key-end', said.low), part('entry-tiles-key-bar', ''), part('entry-tiles-key-end', said.high), part('entry-tiles-key-name', said.name));
            return item;
        }));
        colourKey.hidden = colours.length === 0;
    };

    /**
     * The service let a tile's picture go: it is asked of the host again. Let go again before it was drawn once, the
     * store has no room for it: the tile says so and is not asked for in a circle (until it leaves the screen, or
     * what the pictures are made from changes).
     */
    const lostPicture = (key: string): void => {
        const tile = shown.get(key);
        if (!tile) return;
        tile.figure?.dispose();
        tile.figure = null;
        // Let go a second time (the store has no room for it): the tile says so, and is not asked for in a circle.
        if (tile.lost) { tile.picture = 'lost'; draw(); return; }
        tile.lost = true;
        tile.picture = null;
        kept.forget(of(tile.row));
        askMore();
        draw();
    };

    /** Draws the tiles on screen from what is kept: a Figure where a picture is, a word where none can be. */
    const draw = (): void => {
        const shared = extents();
        const across = frequency();
        const sharedKey = JSON.stringify([shared, across]);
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
            if (tile.lost && !tile.figure && tile.picture === 'lost') { note(tile.element, strings.tileNoPicture); continue; }
            note(tile.element, '');
            const drawing = `${value.image}\n${sharedKey}`;
            if (tile.figure && tile.picture === drawing) continue;
            const host = tile.element.querySelector<HTMLElement>('[data-tile-figure]');
            if (!host) continue;
            const place = tilePlace(tile.index, layout);
            const tileKey = tile.row.key;
            tile.figure ??= createTileFigure({
                document, host, answers: deps.figures, words, label: tile.row.name, size: { width: TILE.width, height: TILE.height, axis: place.axis }, ...(readout ? { readout } : {}),
                // Drawn from its kept picture: a picture let go later is asked for again (the one retry is for a
                // picture that is let go again before it was ever drawn).
                drawn: keptDrawn => { if (keptDrawn) { const now = shown.get(tileKey); if (now) now.lost = false; } writeColours(); },
                lost: () => lostPicture(tileKey),
            });
            tile.picture = drawing;
            // The colour's own extent is named by the picture; the others' share the range with it.
            tile.figure.show({ key: value.image, calibrated: value.calibrated, scaleWith: shared.filter(other => other.key !== value.imageExtent), frequency: across });
        }
        writeColours();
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
        const line = document.createElement('div');
        line.className = 'entry-tile-caption';
        line.dataset.tileCaption = '';
        line.style.marginLeft = `${place.axis}px`;
        const tools = document.createElement('div');
        tools.className = 'entry-tile-tools';
        tools.dataset.tileTools = '';
        tools.style.marginLeft = `${place.axis}px`;
        tile.append(figure, said, line, tools);
        caption(tile, row);
        return tile;
    };

    /** Writes a tile's caption: the slot it is in (the table's badge), its name, that it has a memo, and its value. */
    const caption = (tile: HTMLElement, row: TileRow): void => {
        const line = tile.querySelector<HTMLElement>('[data-tile-caption]');
        if (!line) return;
        const part = (className: string, text: string, title = ''): HTMLElement => { const made = document.createElement('span'); made.className = className; made.textContent = text; if (title) made.title = title; return made; };
        line.replaceChildren(
            ...(row.slot >= 0 ? [part(`entry-badge entry-slot-${row.slot}`, String(row.slot))] : []),
            part('entry-tile-name', row.name, row.name),
            ...(row.memo ? [part('entry-tile-memo', '✎', row.memo)] : []),
            part('entry-tile-value', row.value),
        );
        tile.classList.toggle('has-slot', row.slot >= 0);
        for (const slot of [0, 1, 2, 3]) tile.classList.toggle(`slot-${slot}`, row.slot === slot);
    };

    const mark = (): void => {
        for (const tile of shown.values()) {
            const on = tile.row.key === picked;
            tile.element.classList.toggle('is-picked', on);
            tile.element.setAttribute('aria-selected', String(on));
            // The picked tile's tools lie under it: the table's own row buttons (written only when they change, so a
            // button that has the focus keeps it).
            const tools = tile.element.querySelector<HTMLElement>('[data-tile-tools]');
            const markup = on ? tile.row.tools : '';
            if (tools && tools.dataset.written !== markup) { tools.innerHTML = markup; tools.dataset.written = markup; }
        }
    };

    /** Puts on screen the tiles the scroll position shows, and takes off those it no longer does. */
    const place = (): void => {
        if (!open) return;
        // The room is the inner element's: the box's own width counts its padding, where no tile can lie.
        const next = tileLayout(inner.clientWidth, tiles.length);
        const relaid = next.columns !== layout.columns;
        layout = next;
        inner.style.height = `${layout.rows * layout.rowHeight}px`;
        // Scrolled to the picked row only now: the room to scroll in is as high as the rows there are now.
        if (following !== null) { const index = following; following = null; follow(index); }
        const { first, last } = tileWindow(box.scrollTop, box.clientHeight, tiles.length, layout);
        const wanted = new Map(tiles.slice(first, last).map((row, offset) => [row.key, { row, index: first + offset }] as const));
        for (const [key, tile] of [...shown]) {
            const now = wanted.get(key);
            // Still there, at its place and of its recording: it stays, with its picture; its words follow the table's.
            if (now && !relaid && now.index === tile.index && now.row.filePath === tile.row.filePath && now.row.channel === tile.row.channel) {
                if (JSON.stringify(now.row) !== JSON.stringify(tile.row)) caption(tile.element, now.row);
                tile.row = now.row;
                continue;
            }
            // Gone from the screen, at another place, or of another recording: taken off (and put on again below).
            tile.figure?.dispose();
            tile.element.remove();
            // A picture the store could not keep is not remembered as kept: the tile asks for it when it comes back.
            if (tile.picture === 'lost') kept.forget(of(tile.row));
            shown.delete(key);
        }
        for (const [key, { row, index }] of wanted) {
            if (shown.has(key)) continue;
            const made = element(row, index);
            inner.append(made);
            shown.set(key, { row, index, element: made, figure: null, picture: null, lost: false });
        }
        empty.hidden = tiles.length > 0;
        mark();
        askMore();
        draw();
    };

    const read = (): void => {
        const now = deps.rows();
        tiles = now.tiles;
        const moved = now.picked !== picked;
        picked = now.picked;
        // A row picked elsewhere than by a press here (the table's arrow keys, the distribution): the tiles scroll to it.
        if (open && moved && picked !== null) following = tiles.findIndex(row => row.key === picked);
        place();
    };

    /** Scrolls the least that brings tile `index`'s row wholly on screen. */
    const follow = (index: number): void => {
        if (index < 0) return;
        const to = tileFollow(index, box.scrollTop, box.clientHeight, layout);
        if (to !== box.scrollTop) box.scrollTop = to;
    };

    const clear = (): void => {
        for (const tile of shown.values()) { tile.figure?.dispose(); tile.element.remove(); }
        shown.clear();
        writeColours();
    };

    const setOpen = (next: boolean): void => {
        if (open === next) return;
        open = next;
        tableButton.setAttribute('aria-pressed', String(!open));
        tilesButton.setAttribute('aria-pressed', String(open));
        screen.classList.toggle('is-tiles', open);
        box.hidden = !open;
        if (open) read(); else { clear(); if (picked !== null) deps.reveal(picked); }
    };

    const onClick = (event: Event): void => {
        const target = event.target as HTMLElement | null;
        const action = target?.closest<HTMLElement>('[data-action]')?.getAttribute('data-action');
        if (action === 'entry-view-tiles') { setOpen(true); return; }
        if (action === 'entry-view-table') { setOpen(false); return; }
    };
    /** A press on a tile picks it (before the Figure's own gestures: a press on the picture picks too). */
    const onPress = (event: Event): void => {
        const target = event.target as HTMLElement | null;
        const key = target?.closest<HTMLElement>('.entry-tile')?.dataset.key;
        if (key === undefined) return;
        // The keys after a press on a tile are the tiles' (a press on a picture moves no focus by itself); a press on
        // one of the tile's tools leaves the focus to that button.
        if (!target?.closest('button')) box.focus({ preventScroll: true });
        if (key === picked) return;
        picked = key;
        mark();
        deps.pick(key);
    };
    const onScroll = (): void => place();
    /**
     * A tile's picture takes no keyboard focus: the keys here are the table's, for the picked tile (arrows, 0–3,
     * Space, M, Delete), so a press on a picture leaves the focus on the tiles' box.
     */
    const onFocus = (event: Event): void => {
        if ((event.target as HTMLElement | null)?.closest('[data-tile-figure]')) box.focus({ preventScroll: true });
    };
    screen.addEventListener('click', onClick);
    box.addEventListener('pointerdown', onPress, true);
    box.addEventListener('scroll', onScroll);
    box.addEventListener('focusin', onFocus);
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
            // The pictures are other ones now: a tile whose old picture the store let go starts afresh.
            for (const tile of shown.values()) { tile.lost = false; if (tile.picture === 'lost') tile.picture = null; }
            if (!open) return;
            askMore();
            draw();
        },
        isOpen: () => open,
        columns: () => (open ? layout.columns : null),
        inspect: () => ({
            open, count: tiles.length, columns: layout.columns, drawn: [...shown.keys()], picked, asked,
            notes: Object.fromEntries([...shown].flatMap(([key, tile]) => { const text = tile.element.querySelector<HTMLElement>('[data-tile-note]:not([hidden])')?.textContent; return text ? [[key, text] as const] : []; })),
            figures: Object.fromEntries([...shown].flatMap(([key, tile]) => (tile.figure ? [[key, tile.figure.inspect()] as const] : []))),
            colours: colours.map(said => ({ ...said })),
        }),
        dispose() {
            screen.removeEventListener('click', onClick);
            box.removeEventListener('pointerdown', onPress, true);
            box.removeEventListener('scroll', onScroll);
            box.removeEventListener('focusin', onFocus);
            observer?.disconnect();
            clear();
        },
    };
}
