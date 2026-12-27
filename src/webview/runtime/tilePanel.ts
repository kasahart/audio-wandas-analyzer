/**
 * The tile view of the folder table: the table's rows as small spectrograms (a tile a recording), in the table's own
 * order and under its filters. Another presentation of the same rows: what is picked here is picked in the table.
 *
 * A tile's picture is the host's (tileHost.ts → python-backend/services/tile_answers.py), asked for by name and
 * drawn by the figure service (screens/tileFigure.ts): this panel computes nothing. Only the tiles on screen are
 * asked for and drawn; a tile scrolled out of sight gives its Figure up, and is drawn again from the kept picture
 * when it comes back. The tiles on screen share one frequency range and, among recordings whose levels compare, one
 * colour range, of the folder's recordings whose pictures are kept (sharedScale.ts); the colour's meaning (quantity, unit, both ends) is written once, in the row above the tiles (R4).
 */
import { rangePopoverStrings, type UiStrings } from '../../shared/i18n/strings';
import type { TileAnswersResult } from '../../shared/protocol/generated/backendProtocolSchema';
import type { TileBuildRequestMessage, TileBuildResultMessage, TileRequestMessage, TileResultMessage } from '../../shared/protocol/tileMessages';
import type { FigureAnswers } from '../answers/figureRequests';
import type { FigureInspection } from '../figure/index';
import { createTileFigure, type TileFigure } from '../screens/tileFigure';
import { exactFieldText, stepText } from '../shell/numberText';
import { installRangePopover } from '../shell/rangePopover';
import type { FigureTypedAxis, FigureView } from '../figure/index';
import { loopAfterDrag, loopAfterGrip } from '../screens/loopDrag';
import type { PictureGestures } from '../screens/pictureFrame';
import { bandText, type BandClip, type BandClipAsk, type ListenBand } from './bandAudio';
import { answerKey, createAnswerStore, type AnswerKey } from './answerStore';
import { createEachFrame } from './eachFrame';
import { levelIdentityOf } from './figureModel';
import { createTileMaking, type TileMaking, type TileMakingDeps } from './tileMaking';
import { createSharedScale } from './sharedScale';
import { createRowThumbs, type RowThumbs, type ThumbPlace, type ThumbRow } from './rowThumbs';
import { graphemes } from '../../shared/utils/graphemes';
import { HEAD_LEAST, sharedEnd, tailLength } from './nameTail';

/**
 * A tile of the usual (medium) size where it is smallest: its picture, its caption's line and the line of its tools under it (CSS px), the
 * room between tiles, the frequency axis left of a row, and a group's heading line above its rows.
 */
export const TILE = { width: 180, height: 110, caption: 20, tools: 28, gap: 8, axis: 56, head: 24 } as const;
export interface TileSize { width: number; height: number }
/**
 * A size to choose: the least a picture has (`width`, `height`), about how many lie across a wide window (`across`),
 * and the width over which one more is put beside them (`most`). The tiles of a line share its whole width (tileLayout).
 */
export interface TileChoice extends TileSize { across: number; most: number }
/** The sizes a tile can have: small to look over many, large to look into one (the same picture, drawn over more room). */
export const TILE_SIZES = {
    small: { width: 120, height: 74, across: 7, most: 170 }, medium: { width: TILE.width, height: TILE.height, across: 4, most: 340 }, large: { width: 270, height: 165, across: 2, most: 700 },
} as const satisfies Record<string, TileChoice>;
export type TileSizeName = keyof typeof TILE_SIZES;
/** A picture wider than twice its height grows in height with its width. */
const TILE_RATIO = 0.5;
/** How long the tiles' room rests at a width before their pictures are asked for at it (a window's edge dragged); until then they are stretched. */
const RESIZE_REST_MS = 150;
/** How many pictures are asked of the host at a time: the rest of the screen's wait their turn. */
const ASKING = 4;
/** The height of a picture in the larger view (CSS px), under its caption and over its time axis. */
const LARGE_HEIGHT = 200;
/** In a narrow panel the larger view's pictures lie one over the other, lower. */
const LARGE_STACKED_HEIGHT = 130;
/** The narrowest picture side by side, the room between the two, and the room right of a picture for its last time tick (CSS px). */
const LARGE_MIN_WIDTH = 160;
const LARGE_GAP = 16;
/** The room under a picture of the larger view for its time axis (CSS px): as tileFigure.ts leaves it. */
const LARGE_ACROSS = 30;
const LARGE_RIGHT = 14;
/** How near the end of the time shown (s) a pause of the sound counts as its end there. */
const SPAN_SLACK = 0.05;
/** A time of a media fragment (s): the end of the range as it is drawn, not rounded. */
const spanText = (seconds: number): string => (seconds < 1e-6 ? '0' : String(seconds));
/** How many tiles' answers (their pictures' keys, no value) are remembered: the pictures themselves are the backend's. */
const REMEMBERED = 4096;

/**
 * A tile as the table gives it: its row, its recording and channel (from 0), its caption's words, the slot it is in
 * (-1: none), its memo, and the name of its group in the table's group column ('' where the table has none).
 */
export interface TileRow { key: string; filePath: string; channel: number; name: string; value: string; slot: number; memo: string; group: string; seconds?: number }

/** How the tiles of recordings of other lengths lie in time: from 0 to the longest one's end, or each over its own length. */
export type TileFit = 'together' | 'own';
/** Ends typed for all tiles (null: that end automatic); null: none typed. */
export type TileEnds = readonly [number | null, number | null] | null;

/** The longest of the tiles' recordings (s), from the table's own lengths; null where none is known. */
export function longestOf(tiles: readonly TileRow[]): number | null {
    let longest: number | null = null;
    for (const row of tiles) if (row.seconds !== undefined && Number.isFinite(row.seconds) && row.seconds > 0 && (longest === null || row.seconds > longest)) longest = row.seconds;
    return longest;
}

/** Ends typed with a blank one: the blank end is the screen's automatic one, so every tile ends at one place (R4). */
export function filledEnds(typed: TileEnds, auto: TileEnds): TileEnds {
    if (!typed) return auto;
    return [typed[0] ?? auto?.[0] ?? null, typed[1] ?? auto?.[1] ?? null];
}

/** Whether ends lie in order (an end left automatic is in order). */
export const inOrder = (ends: TileEnds): boolean => !ends || ends[0] === null || ends[1] === null || ends[1] > ends[0];

/**
 * The time range every tile is drawn over: one typed for all, else from 0 to the longest recording's end (fit
 * together), else none (each its own). A typed range whose blank end no longer lies after the other (the longest
 * recording went) is not drawn: the fit's own range is, until the typed one fits again.
 */
export function tileAcross(fit: TileFit, typed: TileEnds, longest: number | null): TileEnds {
    const whole: TileEnds = longest !== null ? [0, longest] : null;
    const filled = typed ? filledEnds(typed, whole) : null;
    if (filled && inOrder(filled)) return filled;
    return fit === 'together' ? whole : null;
}

/** Ends of a view as typed for all (null where both ends are automatic). */
const endsOf = (ends: ReadonlyArray<number | null> | undefined): TileEnds => (ends && ends.some(end => end !== null) ? [ends[0] ?? null, ends[1] ?? null] : null);

/** Tiles that lie together under a heading: so many, in the tiles' order. */
export interface TileSection { label: string; count: number }
/**
 * How the tiles lie in a room `width` wide: `columns` a line, each picture of `size`; each line of tiles with its top, its first tile and how many it holds; each
 * heading with its top. Without sections the lines follow each other; with sections each begins a line of its own
 * under its heading.
 */
export interface TileLayout {
    width: number; columns: number; rows: number; rowHeight: number; height: number; size: TileSize;
    lines: ReadonlyArray<{ top: number; first: number; count: number }>;
    heads: ReadonlyArray<{ top: number; label: string; count: number }>;
}

/**
 * How `count` tiles of a chosen size lie in a room `width` wide: they share the line's whole width, so none of it is
 * left empty at the right. With `sections` (whose counts add up to `count`), a section begins a new line under its heading.
 */
export function tileLayout(width: number, count: number, choice: TileChoice = TILE_SIZES.medium, sections: readonly TileSection[] | null = null): TileLayout {
    const line = width - TILE.axis + TILE.gap;
    const fit = (picture: number): number => Math.floor(line / (picture + TILE.gap));
    const columns = Math.max(1, Math.min(fit(choice.width), Math.max(choice.across, fit(choice.most))));
    const across = Math.max(choice.width, Math.floor(line / columns) - TILE.gap);
    const size: TileSize = { width: across, height: Math.max(choice.height, Math.round(across * TILE_RATIO)) };
    const rowHeight = size.height + TILE.caption + TILE.tools + TILE.gap;
    const lines: Array<{ top: number; first: number; count: number }> = [];
    const heads: Array<{ top: number; label: string; count: number }> = [];
    let top = 0;
    let first = 0;
    for (const section of sections ?? [{ label: '', count }]) {
        if (sections) { heads.push({ top, label: section.label, count: section.count }); top += TILE.head; }
        for (let done = 0; done < section.count; done += columns) {
            lines.push({ top, first: first + done, count: Math.min(columns, section.count - done) });
            top += rowHeight;
        }
        first += section.count;
    }
    return { width, columns, rows: lines.length, rowHeight, height: top, size, lines, heads };
}

/** The line tile `index` lies in (-1: none). */
function lineOf(index: number, layout: TileLayout): number {
    let low = 0;
    let high = layout.lines.length - 1;
    while (low <= high) {
        const middle = (low + high) >> 1;
        const line = layout.lines[middle];
        if (index < line.first) high = middle - 1; else if (index >= line.first + line.count) low = middle + 1; else return middle;
    }
    return -1;
}

/** The tiles on screen for a scroll position (first, and one past the last): whole lines, none beyond the screen. A height not known yet counts as 600 px. */
export function tileWindow(scrollTop: number, clientHeight: number, count: number, layout: TileLayout): { first: number; last: number } {
    const bottom = scrollTop + (clientHeight || 600);
    const seen = layout.lines.filter(line => line.top + layout.rowHeight > scrollTop && line.top < bottom);
    if (!seen.length) return { first: count, last: count };
    const end = seen[seen.length - 1];
    return { first: seen[0].first, last: end.first + end.count };
}

/** The headings on screen for a scroll position. */
export function tileHeads(scrollTop: number, clientHeight: number, layout: TileLayout): TileLayout['heads'] {
    const bottom = scrollTop + (clientHeight || 600);
    return layout.heads.filter(head => head.top + TILE.head > scrollTop && head.top < bottom);
}

/** Where tile `index` lies (CSS px): the first of a line has the frequency axis's room at its left. */
export function tilePlace(index: number, layout: TileLayout): { left: number; top: number; width: number; axis: number } {
    const line = layout.lines[lineOf(index, layout)];
    const column = line ? index - line.first : 0;
    const axis = column === 0 ? TILE.axis : 0;
    return { left: column === 0 ? 0 : TILE.axis + column * (layout.size.width + TILE.gap), top: line?.top ?? 0, width: axis + layout.size.width, axis };
}

/**
 * The scroll position that brings tile `index`'s line wholly on screen by the least scroll (the position it has, if
 * the line is there already). The first line of a group comes with the group's heading.
 */
export function tileFollow(index: number, scrollTop: number, clientHeight: number, layout: TileLayout): number {
    const line = layout.lines[lineOf(index, layout)];
    if (!line) return scrollTop;
    const headed = layout.heads.some(head => head.top + TILE.head === line.top);
    const top = headed ? line.top - TILE.head : line.top;
    const bottom = line.top + layout.rowHeight;
    const height = clientHeight || 600;
    // A room lower than a line shows the line's top (never its lower part alone).
    if (top < scrollTop || bottom - top >= height) return top;
    if (bottom > scrollTop + height) return bottom - height;
    return scrollTop;
}

/** The tile above (`step` -1) or under (+1) tile `index`: the one at its place in the line there, or that line's last; null where no line is. */
export function tileBeside(index: number, step: -1 | 1, layout: TileLayout): number | null {
    const at = lineOf(index, layout);
    const to = layout.lines[at + step];
    if (at < 0 || !to) return null;
    return to.first + Math.min(index - layout.lines[at].first, to.count - 1);
}

/**
 * The page's one frame (the region and the band ▶ plays through) as the tiles have it: every tile shows it at the same
 * time of its own recording as Tracks does (a recording moved in time there is moved here too), and plays it alone.
 */
export interface TileFrame {
    /** The region in a recording's own seconds; null: none is placed. */
    region(filePath: string): { start: number; end: number } | null;
    band(): ListenBand | null;
    /** Places it as a drag on that recording's tile gives it; null: that part stays as it is. */
    place(filePath: string, region: { start: number; end: number } | null, band: readonly [number, number] | null): void;
    /** Takes the region and the band away. */
    clear(): void;
    /** A recording's stretch through the band (bandAudio.ts). */
    clip(ask: BandClipAsk): Promise<BandClip>;
    paint: PictureGestures['paint'];
}

export interface TilePanelDeps {
    document: Document;
    ResizeObserver?: typeof ResizeObserver;
    /** The folder table's screen (entryTableHtml.ts): its [Table | Tiles] switch and the tiles' place in it. */
    screen: HTMLElement;
    strings: UiStrings;
    figures: FigureAnswers;
    post(message: TileRequestMessage | TileBuildRequestMessage): void;
    /** The table's rows as tiles, in its order (a recording once), and the row picked. */
    /** `grouping`: the name of the table's group column (null: the table has none), by which the tiles can lie in rows of their own. */
    /** `slots`: the rows in the base and compare slots (0–3; null where a slot is empty), shown among the tiles or not. */
    rows(): { tiles: readonly TileRow[]; picked: string | null; grouping: string | null; slots?: ReadonlyArray<TileRow | null> };
    /** The tiles were shown, or the table again (the switch at the top). */
    openChanged?(open: boolean): void;
    /** A row's tools as the table writes them (markup of the table's own buttons): asked for the picked tile alone. */
    tools(key: string): string;
    /** A tile was picked: the table picks its row. */
    pick(key: string): void;
    /** The table is shown again: it brings the picked row on screen. */
    reveal(key: string): void;
    /** Says a sentence to the person (a recording that cannot be played). */
    say(text: string): void;
    /** The most recordings a picture is asked of unasked at a time, for the table's small pictures (the project's limit on reading unasked). */
    thumbsMost?: number;
    /** And the most audio of them (s). */
    thumbsAudio?: number;
    /** A tile's sound starts: whatever else plays (a track) stops. */
    soundStarts(): void;
    /** The tile playing changed (the table's ▶ of its row turns to ■, and back). */
    playingChanged(): void;
    /** Whether a press on a tile's picture plays it (the screen's "touch plays"); left out: it does not. */
    touchPlays?(): boolean;
    /** The page's frame; left out: the tiles have none, and a drag on one is the box zoom. */
    frame?: TileFrame;
    /** The mouse is on a tile's picture (what it does there is said), or left it. */
    hint?(on: boolean): void;
    /** Runs `run` once `ms` have passed, unless the function it answers is called first (the page's timer); left out: at once. */
    after?(run: () => void, ms: number): () => void;
    /** The page's timers, for following a making of the rest of the tiles (none: the tiles have no such line). */
    timers?: Pick<TileMakingDeps, 'setTimeout' | 'clearTimeout'>;
}

export interface TilePanel {
    receive(message: TileResultMessage): void;
    /** A step of making the rest of the tiles' pictures answered. */
    receiveBuild(message: TileBuildResultMessage): void;
    /** The table was drawn again (its rows, order or picked row may have changed): the tiles follow. */
    rowsChanged(): void;
    /** What the pictures are made from changed (a calibration, the STFT settings, a file written again, the frequency scale): they are asked for again. */
    refresh(): void;
    /**
     * The tracks changed: the memory a picture is made in may have changed with them (the Web version's budget
     * counts the tracks loaded), so a picture refused for good over a budget is asked for again.
     */
    tracksChanged(): void;
    /** The page's frame was placed, moved or taken away, here or on another screen: the tiles draw it, and what sounds through the old one stops. */
    frameChanged(): void;
    /**
     * The table's small pictures (rowThumbs.ts): its rows in view, each with the element its picture goes in. They are
     * drawn from the pictures kept here; `rest` (the table has come to rest) asks for those not kept, the rows in
     * view only. An empty list takes them off.
     */
    thumbs(items: readonly ThumbPlace[], rest: boolean, most?: number): void;
    /** A recording's kept picture, and asking the host for one not kept (the request's id; null where it is on its way, or failed): for the pictures had ahead (aheadPictures.ts). */
    pictureOf(row: ThumbRow): TileAnswersResult | undefined;
    askPicture(row: ThumbRow): string | null;
    /** Another folder: the ranges typed and the time fit are this folder's, and go with it. */
    forget(): void;
    isOpen(): boolean;
    /** Shows the tiles in the table's place, or the table again, as the [Table | Tiles] switch does. */
    setOpen(open: boolean): void;
    /** Another view covers the tiles (the trend): their sound stops and what stands over them closes. */
    covered(): void;
    /** How many tiles a row holds while the view is open; null while the table is shown. */
    columns(): number | null;
    /** What the tiles are laid out by, open or not: the size chosen, and their groups where each has rows of its own. */
    arranged(): { size: TileChoice; sections: readonly TileSection[] | null };
    /** Whether rows of their own for each group are asked for (the table then gives the tiles group after group, where it has a group column). */
    grouped(): boolean;
    /** The tile above (-1) or under (+1) a tile, as they lie; null where none is. */
    beside(key: string, step: -1 | 1): string | null;
    /**
     * Plays a recording's tile (the picked one where it is the recording's; it need not be a track), or stops it when
     * it plays. With 「続けて再生する」 on, the next tile is picked and played when the sound ends.
     */
    play(filePath: string): void;
    /**
     * Plays a recording whose picture was pressed outside the tiles (the distribution's), or stops it when it plays:
     * whole, with nothing after it, and without making it a track. The answer takes a start back.
     */
    playPicture(row: ThumbRow): () => void;
    /** Stops a recording played by its picture outside the tiles, as those pictures go. */
    pictureGone(): void;
    /** The recording whose tile plays (or is about to); null: none. */
    playing(): string | null;
    /** Stops a tile's sound (a track starts playing). */
    stopSound(): void;
    /**
     * Plays the recording in a role (0–3), or stops it when it plays: where the person is (the picked tile and the
     * scroll stay), nothing follows it, and it plays on where its row is not among the tiles. Nothing while the tiles
     * are not shown or the role is empty.
     */
    playSlot(slot: number): void;
    /** The person went on to Tracks or Compare: the tile sounding plays to its end, and nothing follows it there. */
    left(): void;
    /** Whether the next tile is picked and played when a tile's sound ends (「続けて再生する」). */
    chains(): boolean;
    setChain(on: boolean): void;
    /** Closes the larger view where it is open (Esc): whether it was. */
    closeLarge(): boolean;
    inspect(): { open: boolean; playing: string | null; chain: boolean; count: number; columns: number; size: TileSizeName; heads: string[]; drawn: string[]; picked: string | null; asked: number; thumbs: ReturnType<RowThumbs['inspect']>; notes: Record<string, string>; figures: Record<string, FigureInspection>; colours: Array<{ name: string; low: string; high: string }>; large: Array<{ part: 'picked' | 'base'; key: string; figure: FigureInspection | null }> | null; making: ReturnType<TileMaking['inspect']> | null };
    dispose(): void;
}

/** A press let go within this far of where it began is a touch (as a click on a plot is: pressArbiter.ts DRAG_START_THRESHOLD_PX). */
const TOUCH_SLACK_PX = 3;

export function createTilePanel(deps: TilePanelDeps): TilePanel {
    const { document, screen, strings } = deps;
    const part = <T extends HTMLElement>(selector: string): T => {
        const found = screen.querySelector<T>(selector);
        if (!found) throw new Error(`tile panel: ${selector} is not in the folder table's screen`);
        return found;
    };
    const box = part('[data-entry-tiles]');
    const inner = part('[data-entry-tiles-inner]');
    const empty = part('[data-entry-tiles-empty]');
    const readout = screen.querySelector<HTMLElement>('[data-tiles-readout]');
    const largeBox = screen.querySelector<HTMLElement>('[data-tiles-large]');
    const largeFigures = screen.querySelector<HTMLElement>('[data-tiles-large-figures]');
    const colourKey = screen.querySelector<HTMLElement>('[data-tiles-key]');
    const sizes = screen.querySelector<HTMLElement>('[data-tiles-sizes]');
    const groups = screen.querySelector<HTMLElement>('[data-tiles-groups]');
    const rangeBox = screen.querySelector<HTMLElement>('[data-tiles-ranges]');
    const frameChip = screen.querySelector<HTMLElement>('[data-tiles-frame]');
    const popoverWords = rangePopoverStrings(strings);
    const popoverRoot = (): HTMLElement | null => document.getElementById('entry-tiles-range-popover');
    const popover = installRangePopover(document, {
        rootId: 'entry-tiles-range-popover', badgeId: 'entry-tiles-range-badge', idPrefix: 'entry-tiles-range', strings: rangePopoverStrings(strings),
        position: (clientX, clientY, width, height, viewportWidth, viewportHeight) => ({ left: Math.max(4, Math.min(clientX, viewportWidth - width - 4)), top: Math.max(4, Math.min(clientY, viewportHeight - height - 4)) }),
    });
    const words = { ...strings, range: rangePopoverStrings(strings) };

    let open = false;
    /** The distribution on its own covers the tiles: the pictures in view are its own (thumbs), as the table's are while the table is shown. */
    const underDistribution = (): boolean => screen.classList.contains('is-dist-only');
    let size: TileSizeName = 'medium';
    /** Asked for by the checkbox; in effect only while the table has a group column (`grouping`). */
    let byGroup = false;
    let grouping: string | null = null;
    let tiles: readonly TileRow[] = [];
    // The line that makes the rest of the tiles' pictures (none where the screen has no such line).
    const makeBox = screen.querySelector<HTMLElement>('[data-tiles-make]');
    const making: TileMaking | null = makeBox && deps.timers ? createTileMaking({
        box: makeBox, strings, post: message => deps.post(message), tiles: () => tiles, scale: () => deps.figures.frequencyScale(), ...deps.timers,
    }) : null;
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
    const kept = createAnswerStore<TileAnswersResult>({ capacity: REMEMBERED, retried: () => { askMore(); if (open) draw(); thumbs.draw(); } });
    let made = 0;
    /** Each picture on its way, by request id: the answer it is and its recording. */
    const waiting = new Map<string, { key: AnswerKey; file: string; turn: number; made: number }>();
    /** The pictures refused for good (over a memory budget), until the tracks or what they are made from change. */
    const refused = new Set<AnswerKey>();
    /** Counts tracksChanged(): a refusal judged before the tracks changed is not kept for good. */
    let tracksTurn = 0;
    let asked = 0;
    /**
     * A tile's sound: one element for the whole view (a tile is no track). The address a recording is played from
     * comes with its picture ('' where the page cannot play it); a tile played before its picture came asks for it.
     */
    const sources = new Map<string, string>();
    /** Each address asked for alone to play a tile (its picture was answered without one), by request id: the recording. */
    const listening = new Map<string, string>();
    /** The tile pressed to play whose address is on its way (with its picture where that is asked for); null: none. */
    let awaiting: string | null = null;
    /** The recording whose tile plays: the tile that stands for it may change (another channel's row first) while it plays on. */
    let playingFile: string | null = null;
    /** Whether the tile playing was picked by 「続けて再生する」: one it cannot play is passed over, not said. */
    let chained = false;
    let sounded = 0;
    let sound: HTMLAudioElement | null = null;
    /** The tile playing, or about to (its address on its way); null: none. */
    let playingKey: string | null = null;
    /** When the sound ends, the next tile is picked and played. */
    let chain = true;
    /** The rows in the base and compare slots (0–3; null: empty), as the table gave them last. */
    let slotRows: ReadonlyArray<TileRow | null> = [];
    /** Whether the sound playing is a slot's, played by its button: nothing follows it, and it plays on where its row is not among the tiles. */
    let alone = false;
    /** The recording last played by its picture outside the tiles (playPicture), while the tiles are not shown. */
    let beside: TileRow | null = null;
    /** Where the sound stops (s): the end of the time shown; null: at the recording's end. */
    let spanEnd: number | null = null;
    let spanStart: number | null = null;
    /** The time the sound playing was started over (its span as shownSpan said it); null: none plays yet. */
    let spanSaid: string | null = null;
    /** The second of the recording the sound was asked from (a place clicked in the frame); null: from the start of what is played. */
    let startAt: number | null = null;
    /** The second of the recording the sound's address begins at (a stretch made for the frame). */
    let soundStart = 0;
    /** Which sound is the last one started: a stretch made for one stopped meanwhile starts nothing. */
    let soundTurn = 0;
    /** The larger view (a double click on a tile's picture): the picked tile and the base beside it, over the tiles' ranges. */
    let largeOpen = false;
    let disposed = false;
    /** `lost`: its picture was let go once (asked again); `gone`: let go again before it was drawn (no more asking). */
    const largeParts = new Map<'picked' | 'base', { key: string; row: TileRow | null; element: HTMLElement; figure: TileFigure | null; drawing: string | null; width: number; lost: boolean; gone: boolean }>();
    /** A tile's row, or a slot's row where it is not among the tiles. */
    const rowOf = (key: string): TileRow | undefined => (beside?.key === key ? beside : undefined) ?? tiles.find(row => row.key === key) ?? slotRows.find((row): row is TileRow => row?.key === key);
    /** The tiles on screen: each its element and, once its picture is kept, its Figure. */
    const shown = new Map<string, { row: TileRow; index: number; axis: number; at: string; element: HTMLElement; /** The size its Figure was last asked at. */ size: TileSize; figure: TileFigure | null; picture: string | null; lost: boolean; painted: boolean; failed: boolean }>();
    /** The colour ranges written above the tiles: one for each level the tiles on screen are in. */
    let colours: Array<{ name: string; low: string; high: string; level: string }> = [];
    /** How recordings of other lengths lie in time, and the ranges typed for all tiles (time, frequency, colour). */
    let fit: TileFit = 'together';
    const typed: { x: TileEnds; y: TileEnds } = { x: null, y: null };
    /** Colour ranges typed, one for each level (levels that do not compare, R1, never share one). */
    const colourTyped = new Map<string, TileEnds>();
    /** The longest recording of the tiles: from the table's lengths and from the pictures kept, whichever is longer. */
    const longest = (): number | null => { const known = [longestOf(tiles), longestKept()].filter((found): found is number => found !== null); return known.length ? Math.max(...known) : null; };
    const across = (): TileEnds => tileAcross(fit, typed.x, longest());
    /** The longest recording of the tiles whose pictures are kept (where the table knows no lengths). */
    const longestKept = (): number | null => {
        let longest: number | null = null;
        for (const tile of shown.values()) { const value = kept.value(of(tile.row)); if (value && (longest === null || value.durationSeconds > longest)) longest = value.durationSeconds; }
        return longest;
    };
    const rangesKey = (): string => JSON.stringify([across(), typed.y, [...colourTyped]]);
    /** A range set on one tile (its frequency axis's field, a drag, a double click that resets) is the screen's: every tile is drawn with it. */
    const viewed = (view: FigureView, level: string | null, axis: FigureTypedAxis | undefined, own: TileAnswersResult | undefined): void => {
        const lane = view.lanes?.find(item => item.lane === 'tile');
        const same = (a: TileEnds, b: TileEnds): boolean => JSON.stringify(a) === JSON.stringify(b);
        // A tile's Figure holds its ends to its own picture: one end it left open is that picture's own end (a range
        // typed up to a low-rate tile's top, a drag past a short tile's end), not the screen's. Both open: automatic.
        const ownEnds = (ends: TileEnds, whole: readonly [number, number] | null): TileEnds => (ends && whole ? [ends[0] ?? whole[0], ends[1] ?? whole[1]] : ends);
        // A tile's Figure hands back every axis of its view: an axis is the person's only where it was typed, or
        // where it differs from what the screen drew it with (else an automatic range would be held as typed).
        const x = ownEnds(endsOf(view.x), own ? [0, own.durationSeconds] : null);
        const y = ownEnds(endsOf(lane?.y), own?.frequencyLowHz !== undefined && own.frequencyHighHz !== undefined ? [own.frequencyLowHz, own.frequencyHighHz] : null);
        const colour = endsOf(lane?.colour);
        const changed = (which: 'x' | 'y' | 'colour', now: TileEnds, drawnWith: TileEnds): boolean => (axis ? axis.axis === which : !same(now, drawnWith));
        // (An end the tile's own axis left open is the screen's automatic one; ends out of order change nothing.)
        if (changed('x', x, across()) && inOrder(tileAcross('together', x, longest()))) {
            typed.x = x;
            // Ends typed across hold for all tiles: their fit is together from then on.
            if (x) fit = 'together';
        }
        if (changed('y', y, frequency()) && inOrder(filledEnds(y, frequencyAuto()))) typed.y = y;
        // A colour range set on one tile holds for the tiles of its level only.
        if (level !== null && changed('colour', colour, colourTyped.get(level) ?? null)) { if (colour) colourTyped.set(level, colour); else colourTyped.delete(level); }
        draw();
    };

    const scale = (): 'log' | 'linear' => deps.figures.frequencyScale();
    const of = (row: { filePath: string; channel: number }): AnswerKey => answerKey({ ask: ['tile', row.channel, scale()], file: row.filePath, version: { basis: `tiles-${made}` } });

    /**
     * Asks for the pictures of the tiles on screen that have none yet, a few at a time, in the screen's order; while
     * the table is shown instead, for those its rows in view want (rowThumbs.ts).
     */
    const askMore = (): void => {
        const rows: ReadonlyArray<{ filePath: string; channel: number }> = open && !underDistribution() ? [...shown.values()].map(tile => tile.row) : thumbs.wanted();
        for (const row of rows) {
            if (waiting.size >= ASKING) return;
            const key = of(row);
            if (!kept.ask(key)) continue;
            const requestId = `tile-${++asked}`;
            waiting.set(requestId, { key, file: row.filePath, turn: tracksTurn, made });
            deps.post({ type: 'tile', requestId, file: row.filePath, channel: row.channel, scale: scale() });
        }
    };

    /** Asks for one recording's picture where none is kept or on its way (the larger view's base, maybe not on screen). */
    const askOne = (row: ThumbRow): string | null => {
        const key = of(row);
        if (!kept.ask(key)) return null;
        const requestId = `tile-${++asked}`;
        waiting.set(requestId, { key, file: row.filePath, turn: tracksTurn, made });
        deps.post({ type: 'tile', requestId, file: row.filePath, channel: row.channel, scale: scale() });
        return requestId;
    };

    const note = (element: HTMLElement, text: string): void => {
        const place = element.querySelector<HTMLElement>('[data-tile-note]');
        if (!place) return;
        place.textContent = text;
        place.hidden = !text;
    };

    /**
     * What every picture's colour range is of (sharedScale.ts): the extents of the list's recordings whose pictures are
     * kept. The figure service shares a range only among levels that compare (one unit, reference and level name, R1):
     * a tile of another level keeps a range with those of its own.
     */
    const sharedScale = createSharedScale();
    const scaleId = (row: { filePath: string; channel: number }): string => `${row.channel} ${row.filePath}`;
    const extents = (): ReadonlyArray<{ key: string; calibrated: boolean }> => {
        const asked: ReadonlyArray<{ filePath: string; channel: number }> = open && !underDistribution()
            ? [...[...shown.values()].map(tile => tile.row), ...(largeOpen ? largeRows().flatMap(({ row }) => (row ? [row] : [])) : [])]
            : thumbs.wanted();
        const whole = asked.every(row => { const key = of(row); return kept.value(key) !== undefined || kept.state(key) === 'failed'; });
        sharedScale.settle(whole, () => {
            const now = open ? { tiles, slots: slotRows } : deps.rows();
            return new Set([...now.tiles, ...(now.slots ?? [])].flatMap(row => (row ? [row.filePath] : [])));
        });
        return sharedScale.held();
    };

    /**
     * The frequency range the tiles on screen are shown over: from the lowest lower end to the highest upper end of
     * their pictures. Recordings of other sample rates end elsewhere; only a row's first tile has an axis, so every
     * tile is drawn over this one range and a tone lies at one height in all of them (R4).
     */
    const frequency = (): TileEnds => { const auto = frequencyAuto(); const filled = filledEnds(typed.y, auto); return inOrder(filled) ? filled : auto; };
    /** The widest frequency range of the tiles on screen (what the axis is without a typed range). */
    const frequencyAuto = (): TileEnds => {
        const limits = [...shown.values()].flatMap(tile => {
            const found = tile.picture === 'lost' ? undefined : kept.value(of(tile.row));
            return found?.frequencyLowHz !== undefined && found.frequencyHighHz !== undefined ? [[found.frequencyLowHz, found.frequencyHighHz] as const] : [];
        });
        return limits.length ? [Math.min(...limits.map(found => found[0])), Math.max(...limits.map(found => found[1]))] : null;
    };

    /** The level a tile's picture is in: tiles of one level share a colour range, others never (R1). */
    const levelOf = (value: TileAnswersResult): string => levelIdentityOf({ unit: value.level.unit, ref: value.level.ref, levelReferenceLabel: value.level.label });
    /** The rows' pictures the figure service let go once (asked again once, not in a circle). */
    const thumbsLost = new Set<AnswerKey>();
    /** The table's small pictures: drawn from the pictures kept here, for the table's rows in view. */
    const thumbs: RowThumbs = createRowThumbs({
        document, figures: deps.figures, words, most: deps.thumbsMost ?? 30, ...(deps.thumbsAudio ? { audio: deps.thumbsAudio } : {}), value: row => kept.value(of(row)), scale: extents,
        wantedChanged: () => { if (!open || underDistribution()) askMore(); },
        // Let go by the figure service: asked of the host once more (a second loss leaves the row its placeholder).
        lost: row => { const key = of(row); if (thumbsLost.has(key)) return; thumbsLost.add(key); kept.forget(key); askMore(); },
        drawn: row => { thumbsLost.delete(of(row)); },
    });
    const tileLevel = (row: TileRow): string | null => { const value = kept.value(of(row)); return value ? levelOf(value) : null; };
    /**
     * The first drawn tile's ranges as its Figure drew them (of the level asked, where one is): what the range buttons
     * say and their fields show.
     */
    const drawnRanges = (level: string | null = null): { x: [number, number]; y: [number, number]; colour: [number, number] | null; names: { x: string; y: string; colour: string }; level: string | null } | null => {
        // The larger view's figures too: its base may be the only one of its level (off screen or filtered out).
        const drawnFigures = [...shown.values(), ...(largeOpen ? largeParts.values() : [])];
        for (const tile of drawnFigures) {
            if (!tile.row) continue;
            const lane = tile.figure?.inspect().lanes[0];
            const its = tileLevel(tile.row);
            if (level !== null && its !== level) continue;
            if (lane?.range) return { x: lane.range.x, y: lane.range.y, colour: lane.image ? lane.image.colour : null, names: { ...lane.axisNames, colour: lane.image?.colourName ?? '' }, level: its };
        }
        return null;
    };
    /** The step two ends are written at: `coarsest`, or finer for a narrow range, so its two ends stay two (R7). */
    const endsStep = (ends: readonly [number, number], coarsest: number): number => Math.min(coarsest, 10 ** Math.floor(Math.log10(Math.max(Math.abs(ends[1] - ends[0]), 1e-9) / 100)));
    /** Writes the time and frequency ranges every tile is drawn over, as buttons that open their range fields. */
    /**
     * A tile on screen still waits for its picture: it says "…", or its Figure is drawing it again (the tiles on screen
     * changed, so the range they share did) and has none on show. None does once each is drawn or says why it is not.
     * The second case keeps the ranges' row in place meanwhile: hidden then, the tiles' room grew by its height, a
     * further line of tiles came on screen, the row came back for it and the line left again, without end.
     */
    const awaited = (): boolean => [...shown.values()].some(tile => tile.element.querySelector('[data-tile-note]')?.textContent === strings.tileWaiting
        || (tile.figure !== null && !tile.failed && !tile.figure.inspect().lanes[0]?.range));

    /** The frame's stretch and band beside the ranges, with its ✕: what ▶ plays of every tile. */
    const writeFrame = (): void => {
        if (!frameChip) return;
        const region = deps.frame?.region('') ?? null, band = deps.frame?.band() ?? null;
        const said = [region && `${stepText(region.start, 0.01)}–${stepText(region.end, 0.01)} s`, band && bandText(band)].filter(Boolean).join(' · ');
        frameChip.hidden = !said;
        const text = strings.tilesFrame.replace('{frame}', () => said);
        if (said && frameChip.textContent !== text) frameChip.textContent = text;
    };
    const writeRanges = (): void => {
        writeFrame();
        if (!rangeBox) return;
        const ranges = open ? drawnRanges() : null;
        // Open, the ranges keep their place while the first pictures are on their way ("…"), so the tiles under them
        // do not move down when they come; with none to come (no row, none with a picture) there are none to say.
        rangeBox.hidden = !open || (!ranges && !awaited());
        for (const button of rangeBox.querySelectorAll<HTMLButtonElement>('[data-axis]')) button.disabled = !ranges;
        if (!ranges) {
            for (const button of rangeBox.querySelectorAll<HTMLButtonElement>('[data-axis]')) if (button.textContent !== strings.tileWaiting) button.textContent = strings.tileWaiting;
            return;
        }
        const fill = (text: string, ends: [number, number]): string => text.replace(/\{(low|high)\}/g, (_, end: string) => stepText(end === 'low' ? ends[0] : ends[1], endsStep(ends, 0.01)));
        for (const button of rangeBox.querySelectorAll<HTMLButtonElement>('[data-axis]')) {
            // Each over its own length, no time is the screen's: the button says so (not the first tile's length).
            const text = button.dataset.axis === 'x'
                ? (fit === 'own' && !typedDrawn('x') ? strings.tilesRangeTimeOwn : fill(strings.tilesRangeTime, ranges.x))
                : fill(strings.tilesRangeFrequency, ranges.y);
            if (button.textContent !== text) button.textContent = text;
        }
    };

    /** The range typed for an axis where it is drawn (a typed range whose blank end fell out of order is not). */
    const typedDrawn = (axis: 'x' | 'y'): TileEnds => {
        const ends = typed[axis];
        const whole = axis === 'x' ? tileAcross('together', null, longest()) : frequencyAuto();
        return ends && inOrder(filledEnds(ends, whole)) ? ends : null;
    };
    const fitNote = (): string => (fit === 'own' && !typedDrawn('x')
        ? strings.tilesFitOwnNote
        : typedDrawn('x') ? strings.tilesFitTypedNote : strings.tilesFitTogetherNote.replace('{s}', () => stepText(longest() ?? 0, 0.01)));
    /** The button that opened the range field: the focus goes back to it when the field closes. */
    let opener: HTMLElement | null = null;
    /** Opens the range field of the tiles' time, frequency or colour axis: what is applied there holds for every tile. */
    const openRange = (axis: 'x' | 'y' | 'colour', at: { clientX: number; clientY: number }, level: string | null = null): void => {
        const ranges = drawnRanges(axis === 'colour' ? level : null);
        if (!ranges) return;
        const ends = axis === 'x' ? ranges.x : axis === 'y' ? ranges.y : ranges.colour;
        if (!ends) return;
        const colourLevel = ranges.level;
        // The whole each axis has on this screen: from 0 to the longest recording, the widest frequency range.
        const whole = (): TileEnds => (axis === 'x' ? tileAcross('together', null, longest()) : axis === 'y' ? frequencyAuto() : null);
        const set = (next: TileEnds): void => {
            if (axis === 'colour') { if (colourLevel !== null) { if (next) colourTyped.set(colourLevel, next); else colourTyped.delete(colourLevel); } } else typed[axis] = next;
        };
        // The field is named as the tiles' Figure names that axis (R4).
        const mapping = { label: ranges.names[axis] };
        // Each over its own length, no time is the screen's: the fields are blank (not the first tile's length).
        const blank = axis === 'x' && !across();
        // What the fields show (a choice of fit writes them again): Apply with them as shown changes nothing (R9).
        let shownText = blank ? ['', ''] : [exactFieldText(ends[0]), exactFieldText(ends[1])];
        popover.open({
            axisLabel: mapping.label,
            horizontal: axis === 'x',
            min: blank ? '' : exactFieldText(ends[0]),
            max: blank ? '' : exactFieldText(ends[1]),
            clientX: at.clientX, clientY: at.clientY,
            apply(min, max) {
                // Applied as shown, nothing changes (R9): an automatic range stays automatic, a fit stays.
                // An end left as shown keeps what it was (an automatic end stays automatic), as a Figure's own field does.
                // (Only a typed range that is drawn: one set aside because its blank end fell out of order is not.)
                const before = axis === 'colour' ? (colourLevel !== null ? colourTyped.get(colourLevel) ?? null : null) : typedDrawn(axis);
                const asShown = (value: number | null, at: 0 | 1): boolean => (value === null ? '' : exactFieldText(value)) === shownText[at];
                if (asShown(min, 0) && asShown(max, 1)) return;
                const low = asShown(min, 0) ? before?.[0] ?? null : min;
                const high = asShown(max, 1) ? before?.[1] ?? null : max;
                const next: TileEnds = low === null && high === null ? null : [low, high];
                // A blank end is the screen's own end (every tile ends there); ends outside the screen's whole are refused.
                const bounds = whole();
                const filled = filledEnds(next, bounds);
                if (!inOrder(filled)) return popoverWords.invalid;
                if (bounds && filled && ((filled[0] !== null && bounds[0] !== null && filled[0] < bounds[0]) || (filled[1] !== null && bounds[1] !== null && filled[1] > bounds[1]))) return popoverWords.outside;
                set(next);
                if (axis === 'x' && next) fit = 'together';
                draw();
                return undefined;
            },
            auto() { set(null); draw(); },
            closed() {
                // The focus goes back to the button that opened the field (where it is still on the page).
                const now = document.activeElement;
                if (opener?.isConnected && (!now || now === document.body || popoverRoot()?.contains(now))) opener.focus();
            },
            ...(axis === 'x' ? {
                choices: {
                    title: strings.tilesFit,
                    options: [{ id: 'together', label: strings.tilesFitTogether }, { id: 'own', label: strings.tilesFitOwn }],
                    chosen: fit, note: fitNote(),
                    choose: (id: string) => {
                        const fields = (): { min: string; max: string } => { const drawnAcross = across(); return { min: drawnAcross?.[0] != null ? exactFieldText(drawnAcross[0]) : '', max: drawnAcross?.[1] != null ? exactFieldText(drawnAcross[1]) : '' }; };
                        // Every button can be pressed: the one chosen already says so. Same for all, pressed under a
                        // typed range, takes the typed range off (from 0 to the longest recording again).
                        if (id === fit && !(id === 'together' && typedDrawn('x'))) return { chosen: fit, note: strings.tilesFitAlready.replace('{note}', () => fitNote()) };
                        fit = id === 'own' ? 'own' : 'together';
                        // No range typed across holds any more.
                        typed.x = null;
                        draw();
                        const now = fields();
                        shownText = [now.min, now.max];
                        return { chosen: fit, note: fitNote(), ...now };
                    },
                },
            } : {}),
        });
    };

    /**
     * Writes what the tiles' colours mean, once for all tiles (R4): the quantity with its unit and reference, and both
     * ends of the range, as the drawn pictures say them (a tile has no colour bar of its own). Recordings whose levels
     * do not compare have a range each, so each is written.
     */
    const writeColours = (): void => {
        writeRanges();
        const found = new Map<string, { name: string; low: string; high: string; level: string }>();
        if (open) {
            // (The larger view's pictures too: its base may be of a level no tile on screen is in.)
            const drawnNow = [...[...shown.values()].map(tile => ({ figure: tile.figure, row: tile.row })), ...[...largeParts.values()].map(held => ({ figure: held.figure, row: held.row }))];
            for (const { figure, row } of drawnNow) {
                const image = row ? figure?.inspect().lanes[0]?.image : undefined;
                if (!image || !row) continue;
                const step = endsStep(image.colour, 0.1);
                const said = { name: image.colourName, low: stepText(image.colour[0], step), high: stepText(image.colour[1], step), level: tileLevel(row) ?? '' };
                found.set(`${said.level}\n${said.name}\n${said.low}\n${said.high}`, said);
            }
        }
        const next = [...found.values()];
        if (colourKey) {
            // Open with no picture drawn yet: the key keeps its place, its bar with "…", as the ranges do.
            const waiting = open && !next.length && awaited();
            if (waiting && !colourKey.querySelector('[data-tiles-key-waiting]')) {
                const item = document.createElement('span');
                item.className = 'entry-tiles-key-item';
                item.dataset.tilesKeyWaiting = '';
                const bar = document.createElement('span');
                bar.className = 'entry-tiles-key-bar';
                const end = document.createElement('span');
                end.className = 'entry-tiles-key-end';
                end.textContent = strings.tileWaiting;
                item.append(bar, end);
                colourKey.replaceChildren(item);
            }
            colourKey.hidden = !open || (!waiting && !next.length);
            if (waiting) { colours = next; return; }
        }
        if (JSON.stringify(next) === JSON.stringify(colours) && !colourKey?.querySelector('[data-tiles-key-waiting]')) return;
        colours = next;
        if (!colourKey) return;
        colourKey.replaceChildren(...colours.map(said => {
            // Each level's range is a button of its own (pressed or reached by Tab): it opens that level's field.
            const item = document.createElement('button');
            item.type = 'button';
            item.className = 'entry-tiles-key-item';
            item.dataset.action = 'entry-tiles-range';
            item.dataset.axis = 'colour';
            item.title = strings.tilesRangeColour;
            // A press on this level's range opens its own field (R1).
            item.dataset.level = said.level;
            const part = (className: string, text: string): HTMLElement => { const made = document.createElement('span'); made.className = className; made.textContent = text; return made; };
            item.append(part('entry-tiles-key-end', said.low), part('entry-tiles-key-bar', ''), part('entry-tiles-key-end', said.high), part('entry-tiles-key-name', said.name));
            return item;
        }));
        colourKey.hidden = !open || !colours.length;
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
        tile.painted = false;
        tile.failed = false;
        // Let go a second time (the store has no room for it): the tile says so, and is not asked for in a circle.
        // It draws nothing, so it has no part in the colour range.
        if (tile.lost) { tile.picture = 'lost'; sharedScale.drop(scaleId(tile.row)); draw(); return; }
        tile.lost = true;
        tile.picture = null;
        kept.forget(of(tile.row));
        askMore();
        draw();
    };

    /**
     * The mouse on a recording's picture, as on every spectrogram (R13): a drag places the page's frame, a drag on it
     * moves it or an edge, an Alt+drag zooms (every tile). A click is the tile's own (touched()): a recording is chosen
     * here, so it plays from its start, or the frame alone, from the place clicked in it. What sounded goes on through the frame as it is now.
     */
    const mouse = (row: TileRow, slot = false): { gestures?: PictureGestures; hint?(on: boolean): void } => {
        const frame = deps.frame;
        if (!frame) return {};
        const place = (region: { start: number; end: number } | null, band: readonly [number, number] | null): void => {
            const sounding = playingKey, byChain = chained, slot = alone;
            frame.place(row.filePath, region, band);
            if (sounding !== null) startSound(sounding, byChain, slot);
        };
        const lasts = (): number => kept.value(of(row))?.durationSeconds ?? 0;
        // In the recording's 0..1, where the drags' rules are (loopDrag.ts).
        const within = (region: { start: number; end: number }, rule: (part: { start: number; end: number }) => { start: number; end: number } | null, seconds = lasts()): { start: number; end: number } | null => {
            const next = seconds > 0 ? rule({ start: region.start / seconds, end: region.end / seconds }) : null;
            return next && { start: next.start * seconds, end: next.end * seconds };
        };
        return {
            ...(deps.hint ? { hint: (on: boolean): void => deps.hint?.(on) } : {}),
            gestures: {
                // With a frame placed a click has a place: inside the frame it is heard from there, also while it plays.
                touched(_recording, seconds) {
                    const region = frame.region(row.filePath);
                    if (!region || deps.touchPlays?.() !== true) return () => undefined;
                    const at = seconds >= region.start && seconds < region.end ? seconds : null;
                    // Past this recording's own end the frame has no sound here: nothing sounds, as on a track's row (R1).
                    const ends = lengthOf(row);
                    if (at !== null && ends !== null && region.start < ends && at >= ends) { stopSound(); return () => undefined; }
                    if (playingKey === row.key && at === null) { stopSound(); return () => undefined; }
                    startSound(row.key, false, slot, at);
                    return () => { if (playingKey === row.key) stopSound(); };
                },
                region: () => frame.region(row.filePath),
                band: () => frame.band(),
                cursor: () => (playingFile === row.filePath ? soundingAt() : null),
                framed(region, band) { const next = within(region, part => loopAfterDrag(part.start, part.end)); if (next) place(next, band); },
                moved(region, band, part) {
                    const across = part.left || part.right, up = part.top || part.bottom, held = frame.region(row.filePath);
                    // The one region may go on past the end of a shorter recording, as far as the longest: a drag there cuts nothing off it.
                    const seconds = Math.max(lasts(), longest() ?? 0, held?.end ?? 0);
                    const next = region && within(region, asked => loopAfterGrip(asked, part, held && seconds > 0 ? (held.end - held.start) / seconds : undefined), seconds);
                    // (An edge across alone moves no band, and one up or down no region.)
                    place(up && !across ? null : next, across && !up ? null : band);
                },
                // (Said on the tile in hand alone, in its recording's own seconds: the frame is the same on every one.)
                paint: (layer, size, lanes) => frame.paint(layer, size, lanes, inHand(row) ? frame.region(row.filePath) : null),
            },
        };
    };

    /** Draws the tiles on screen from what is kept: a Figure where a picture is, a word where none can be. */
    const draw = (): void => {
        const shared = extents();
        const up = frequency();
        const time = across();
        const sharedKey = JSON.stringify([shared, up, rangesKey()]);
        // The time shown changed while a sound plays over the old one: it stops (▶ plays the new time).
        if (spanSaid !== null && playingKey !== null) { const row = rowOf(playingKey); if (row && shownKey(row) !== spanSaid) stopSound(); }
        for (const tile of shown.values()) {
            const key = of(tile.row);
            const value = kept.value(key);
            if (!value) {
                tile.figure?.dispose();
                tile.figure = null;
                tile.picture = null;
                tile.painted = false;
                tile.failed = false;
                note(tile.element, kept.state(key) === 'failed' ? kept.reason(key) ?? strings.tileNoPicture : strings.tileWaiting);
                continue;
            }
            if (!value.image || !value.imageExtent) {
                tile.figure?.dispose();
                tile.figure = null;
                tile.picture = null;
                tile.painted = false;
                tile.failed = false;
                note(tile.element, value.noLevels === 'too-short' ? strings.tileTooShort : strings.tileNoPicture);
                continue;
            }
            if (tile.lost && !tile.figure && tile.picture === 'lost') { note(tile.element, strings.tileNoPicture); continue; }
            // A tile's first picture on its way: its frame and "…" stay until it is drawn (black alone read as silence),
            // through every pass of this loop before that (its figure is made at once, its bitmap comes later).
            note(tile.element, tile.failed ? strings.tileNoPicture : tile.painted ? '' : strings.tileWaiting);
            const drawing = `${value.image}\n${sharedKey}`;
            if (tile.figure && tile.picture === drawing) continue;
            const host = tile.element.querySelector<HTMLElement>('[data-tile-figure]');
            if (!host) continue;
            const place = tilePlace(tile.index, layout);
            const tileKey = tile.row.key;
            if (!tile.figure) tile.size = layout.size;
            tile.figure ??= createTileFigure({
                document, host, answers: deps.figures, words, label: tile.row.name, size: { ...layout.size, axis: place.axis }, ...(readout ? { readout } : {}), ...mouse(tile.row),
                // Drawn from its kept picture: a picture let go later is asked for again (the one retry is for a
                // picture that is let go again before it was ever drawn).
                drawn: keptDrawn => { const now = shown.get(tileKey); if (now && keptDrawn) { note(now.element, ''); now.painted = true; now.failed = false; now.lost = false; } writeColours(); },
                // No picture comes (failed, too large, busy): the tile says so, and nothing waits for it.
                failed: () => { const now = shown.get(tileKey); if (now) { now.failed = true; note(now.element, strings.tileNoPicture); } writeColours(); },
                lost: () => lostPicture(tileKey),
                viewed: (view, typedAxis) => { const now = shown.get(tileKey); viewed(view, now ? tileLevel(now.row) : null, typedAxis, now ? kept.value(of(now.row)) : undefined); },
            });
            tile.picture = drawing;
            tile.figure.show({ key: value.image, calibrated: value.calibrated, scaleWith: shared, frequency: up, across: time, colour: colourTyped.get(levelOf(value)) ?? null });
        }
        writeColours();
        drawLarge(shared, up, time);
    };

    /** The larger view's parts: the picked tile's recording and, beside it, the base slot's (unless it is the same). */
    const largeRows = (): Array<{ part: 'picked' | 'base'; row: TileRow | null }> => {
        const pickedRow = picked === null ? undefined : tiles.find(row => row.key === picked);
        if (!pickedRow) return [];
        const base = slotRows[0] ?? null;
        return [{ part: 'picked', row: pickedRow }, { part: 'base', row: base && base.key !== pickedRow.key ? base : null }];
    };
    /**
     * Draws the larger view: each part over the tiles' own ranges (time, frequency, colour); a part whose picture is not kept yet asks for it and says so.
     */
    function drawLarge(shared: ReadonlyArray<{ key: string; calibrated: boolean }>, up: TileEnds, time: TileEnds): void {
        if (!largeBox || !largeFigures) return;
        largeBox.hidden = !(open && largeOpen);
        if (!open || !largeOpen) return;
        const parts = largeRows();
        if (!parts.length) { closeLarge(); return; }
        const values = parts.map(({ row }) => (row ? kept.value(of(row)) : undefined));
        const axis = TILE.axis;
        // Side by side where both fit; one over the other in a narrow panel (each then as wide as the panel).
        const room = largeFigures.clientWidth;
        const stacked = room < 2 * (LARGE_MIN_WIDTH + axis + LARGE_RIGHT) + LARGE_GAP;
        largeFigures.classList.toggle('is-stacked', stacked);
        const width = Math.max(80, Math.floor(stacked ? room - axis - LARGE_RIGHT : (room - LARGE_GAP) / 2 - axis - LARGE_RIGHT));
        const height = stacked ? LARGE_STACKED_HEIGHT : LARGE_HEIGHT;
        const sharedKey = JSON.stringify([shared, up, rangesKey()]);
        parts.forEach(({ part, row }, index) => {
            const key = row ? `${part}:${row.key}` : `${part}:none`;
            let held = largeParts.get(part);
            if (!held || held.key !== key) {
                held?.figure?.dispose();
                const element = document.createElement('div');
                element.className = `entry-tiles-large-part${part === 'base' ? ' slot-0' : ''}`;
                element.dataset.largePart = part;
                const caption = document.createElement('div');
                caption.className = 'entry-tiles-large-caption';
                caption.textContent = row ? (part === 'base' ? strings.tilesLargeBase.replace('{name}', () => row.name) : row.name) : '';
                const host = document.createElement('div');
                host.dataset.largeFigure = '';
                const said = document.createElement('div');
                said.className = 'entry-tiles-large-note';
                said.dataset.largeNote = '';
                said.hidden = true;
                element.append(caption, host, said);
                const before = largeFigures.children[index];
                if (held) held.element.replaceWith(element); else if (before) largeFigures.insertBefore(element, before); else largeFigures.append(element);
                held = { key, row, element, figure: null, drawing: null, width: 0, lost: false, gone: false };
                largeParts.set(part, held);
            }
            const here = held;
            const sayHere = (text: string): void => {
                const place = here.element.querySelector<HTMLElement>('[data-large-note]');
                if (place) { place.textContent = text; place.hidden = !text; }
            };
            const value = values[index];
            if (!row) {
                held.figure?.dispose(); held.figure = null; held.drawing = null;
                const pickedRow = parts[0].row;
                sayHere(slotRows[0] && pickedRow && slotRows[0].key === pickedRow.key ? strings.tilesLargeIsBase : strings.tilesLargeNoBase);
                return;
            }
            if (!value || !value.image || !value.imageExtent) {
                held.figure?.dispose(); held.figure = null; held.drawing = null;
                if (!value) askOne(row);
                sayHere(!value ? (kept.state(of(row)) === 'failed' ? kept.reason(of(row)) ?? strings.tileNoPicture : strings.tileWaiting) : value.noLevels === 'too-short' ? strings.tileTooShort : strings.tileNoPicture);
                return;
            }
            if (held.gone) { held.figure?.dispose(); held.figure = null; held.drawing = null; sayHere(strings.tileNoPicture); return; }
            sayHere('');
            const drawing = `${value.image}\n${sharedKey}\n${width}x${height}`;
            if (held.figure && held.drawing === drawing) return;
            const host = held.element.querySelector<HTMLElement>('[data-large-figure]');
            if (!host) return;
            // Made again only for another size: new ranges are drawn on the same Figure (as a tile's are).
            if (held.figure && held.width !== width * 10000 + height) { held.figure.dispose(); held.figure = null; }
            held.width = width * 10000 + height;
            held.figure ??= createTileFigure({
                document, host, answers: deps.figures, words, label: row.name, size: { width, height, axis }, across: true, ...(readout ? { readout } : {}), ...mouse(row, part === 'base'),
                // A range set on the larger view is the tiles' too (as on any tile).
                viewed: (view, typedAxis) => { const now = kept.value(of(row)); viewed(view, now ? levelOf(now) : null, typedAxis, now); },
                drawn: keptDrawn => { if (keptDrawn) here.lost = false; writeColours(); },
                // The service let its picture go (its room went to newer ones): asked for again once, as a tile's is.
                lost: () => {
                    if (largeParts.get(part) !== here) return;
                    here.figure?.dispose(); here.figure = null; here.drawing = null;
                    if (here.lost) { here.gone = true; draw(); return; }
                    here.lost = true;
                    kept.forget(of(row));
                    draw();
                },
            });
            held.drawing = drawing;
            held.figure.show({ key: value.image, calibrated: value.calibrated, scaleWith: shared, frequency: up, across: time, colour: colourTyped.get(levelOf(value)) ?? null });
        });
    }
    const openLarge = (): void => {
        if (largeOpen || !open) return;
        largeOpen = true;
        draw();
        // The tiles' room is lower now: the picked tile stays on screen.
        following = picked === null ? null : tiles.findIndex(row => row.key === picked);
        place();
    };
    function closeLarge(): boolean {
        if (!largeOpen) return false;
        largeOpen = false;
        // The keys were in the larger view (its ×, a picture pressed): they go back to the tiles.
        const hadFocus = !!largeBox?.contains(document.activeElement);
        for (const held of largeParts.values()) { held.figure?.dispose(); held.element.remove(); }
        largeParts.clear();
        if (largeBox) largeBox.hidden = true;
        if (hadFocus && open && !disposed) box.focus({ preventScroll: true });
        if (open && !disposed) draw();
        return true;
    }

    const element = (row: TileRow, index: number): HTMLElement => {
        const tile = document.createElement('div');
        tile.className = 'entry-tile';
        tile.dataset.key = row.key;
        tile.setAttribute('role', 'option');
        const figure = document.createElement('div');
        figure.className = 'entry-tile-figure';
        figure.dataset.tileFigure = '';
        const said = document.createElement('div');
        said.className = 'entry-tile-note';
        said.dataset.tileNote = '';
        said.hidden = true;
        const line = document.createElement('div');
        line.className = 'entry-tile-caption';
        line.dataset.tileCaption = '';
        const tools = document.createElement('div');
        tools.className = 'entry-tile-tools';
        tools.dataset.tileTools = '';
        tile.append(figure, said, line, tools);
        lay(tile, index);
        caption(tile, row);
        return tile;
    };
    /** Puts a tile's element in its place, its parts at the layout's size. */
    const lay = (tile: HTMLElement, index: number): void => {
        const place = tilePlace(index, layout);
        tile.style.left = `${place.left}px`;
        tile.style.top = `${place.top}px`;
        tile.style.width = `${place.width}px`;
        const [figure, said, line, tools] = tile.children as unknown as HTMLElement[];
        figure.style.height = said.style.height = `${layout.size.height}px`;
        said.style.left = line.style.marginLeft = tools.style.marginLeft = `${place.axis}px`;
    };
    /** Takes back the asking for the pictures at the tiles' new size, while it waits for the size to rest. */
    let resting: (() => void) | null = null;
    /** The pictures whose tiles have another size now are stretched to it at once, and asked for at it once it rests. */
    const stretch = (): void => {
        let stale = false;
        for (const tile of shown.values()) {
            const host = tile.element.querySelector<HTMLElement>('[data-tile-figure]');
            if (!host) continue;
            // (Let go while it was stretched: its next picture is drawn at the size there is.)
            if (!tile.figure) { host.style.transform = ''; continue; }
            const same = tile.size.width === layout.size.width && tile.size.height === layout.size.height;
            stale ||= !same;
            host.style.transform = same ? '' : `scale(${(tile.axis + layout.size.width) / (tile.axis + tile.size.width)}, ${layout.size.height / tile.size.height})`;
        }
        resting?.();
        resting = null;
        if (!stale) return;
        const ask = (): void => {
            resting = null;
            for (const tile of shown.values()) { if (tile.figure) { tile.size = layout.size; tile.figure.resize(layout.size); } }
            stretch();
        };
        if (deps.after) resting = deps.after(ask, RESIZE_REST_MS); else ask();
    };

    /** How many characters the tiles' names all end with (nameTail.ts), kept for the tiles' list as it is. */
    let sharedOf: { tiles: readonly TileRow[]; shared: number } | null = null;
    const sharedNow = (): number => {
        if (sharedOf?.tiles !== tiles) sharedOf = { tiles, shared: sharedEnd(new Set(tiles.map(tile => tile.name))) };
        return sharedOf.shared;
    };
    /** The shared end the captions on screen were written with: another list (a filter) can change it under them. */
    let captionedShared = 0;
    /**
     * A tile's name as the folder table writes it (#943): its head gives way to an ellipsis, its tail stays in sight
     * from where the tiles' names differ (a date), not the end every one of them has (_080000.wav).
     */
    const nameParts = (name: string): HTMLElement => {
        const shared = sharedNow();
        const made = document.createElement('span');
        made.className = 'entry-tile-name';
        made.title = name;
        const characters = graphemes(name);
        const cut = characters.length - tailLength(characters, shared);
        if (cut <= HEAD_LEAST) { made.textContent = name; return made; }
        made.classList.add('is-split');
        const head = document.createElement('span');
        head.className = 'entry-tile-name-head';
        head.textContent = characters.slice(0, cut).join('');
        const tail = document.createElement('span');
        tail.className = 'entry-tile-name-tail';
        tail.textContent = characters.slice(cut).join('');
        // The halves are separate boxes, which a screen reader would read with a pause inside the name: it reads the
        // whole name instead (as the folder table's name does).
        head.setAttribute('aria-hidden', 'true');
        tail.setAttribute('aria-hidden', 'true');
        const full = document.createElement('span');
        full.className = 'entry-nm-full';
        full.textContent = name;
        made.append(head, tail, full);
        return made;
    };
    /** Writes a tile's caption: the slot it is in (the table's badge), its name, that it has a memo, and its value. */
    const caption = (tile: HTMLElement, row: TileRow): void => {
        const line = tile.querySelector<HTMLElement>('[data-tile-caption]');
        if (!line) return;
        const part = (className: string, text: string, title = ''): HTMLElement => { const made = document.createElement('span'); made.className = className; made.textContent = text; if (title) made.title = title; return made; };
        line.replaceChildren(
            ...(row.slot >= 0 ? [part(`entry-badge entry-slot-${row.slot}`, String(row.slot))] : []),
            nameParts(row.name),
            ...(row.memo ? [part('entry-tile-memo', '✎', row.memo)] : []),
            part('entry-tile-value', row.value),
            ...(row.filePath === playingFile ? [part('entry-tile-playing', strings.tilesPlaying)] : []),
        );
        tile.classList.toggle('is-playing', row.filePath === playingFile);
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
            const markup = on ? deps.tools(tile.row.key) : '';
            if (tools && tools.dataset.written !== markup) { tools.innerHTML = markup; tools.dataset.written = markup; }
        }
        // (The frame says its span on the tile in hand.)
        for (const tile of shown.values()) tile.figure?.marks();
    };

    const grouped = (): boolean => byGroup && grouping !== null;
    /** The tiles' groups as they follow each other (the table gives the tiles group after group while they lie by group). */
    const sections = (): TileSection[] | null => {
        if (!grouped()) return null;
        const found: TileSection[] = [];
        for (const row of tiles) {
            const last = found[found.length - 1];
            if (last && last.label === row.group) last.count += 1; else found.push({ label: row.group, count: 1 });
        }
        return found;
    };
    const at = (index: number): string => { const spot = tilePlace(index, layout); return `${spot.left},${spot.top},${spot.axis},${layout.size.width}`; };
    /** The controls of the tiles in the row above them: the sizes, and the rows by group where the table has groups. */
    const controls = (): void => {
        if (sizes) {
            sizes.hidden = !open;
            for (const button of sizes.querySelectorAll<HTMLElement>('[data-size]')) button.setAttribute('aria-pressed', String(button.dataset.size === size));
        }
        if (groups) {
            groups.hidden = !open || grouping === null;
            const name = groups.querySelector<HTMLElement>('[data-tiles-groups-name]');
            if (name && grouping !== null) { const group = grouping; name.textContent = strings.tilesByGroup.replace('{group}', () => group); }
        }
    };

    /** Puts on screen the tiles the scroll position shows, and takes off those it no longer does. */
    const place = (): void => {
        if (!open) return;
        // The room is the inner element's: the box's own width counts its padding, where no tile can lie.
        layout = tileLayout(inner.clientWidth, tiles.length, TILE_SIZES[size], sections());
        inner.style.height = `${layout.height}px`;
        // Scrolled to the picked row only now: the room to scroll in is as high as the rows there are now.
        if (following !== null) { const index = following; following = null; follow(index); }
        const { first, last } = tileWindow(box.scrollTop, box.clientHeight, tiles.length, layout);
        // Names listed together that now end alike otherwise (a filter took one off): the kept tiles' captions follow.
        const renamed = sharedNow() !== captionedShared;
        captionedShared = sharedNow();
        const wanted = new Map(tiles.slice(first, last).map((row, offset) => [row.key, { row, index: first + offset }] as const));
        for (const [key, tile] of [...shown]) {
            const now = wanted.get(key);
            // Still there and of its recording: it stays, with its picture, wherever it lies now (its axis is drawn with
            // it, so a tile that is the first of its line now, or no more, is made again); its words follow the table's.
            if (now && tilePlace(now.index, layout).axis === tile.axis && now.row.filePath === tile.row.filePath && now.row.channel === tile.row.channel) {
                if (at(now.index) !== tile.at) { tile.at = at(now.index); lay(tile.element, now.index); }
                if (renamed || JSON.stringify(now.row) !== JSON.stringify(tile.row)) caption(tile.element, now.row);
                tile.row = now.row;
                tile.index = now.index;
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
            shown.set(key, { row, index, axis: tilePlace(index, layout).axis, at: at(index), element: made, size: layout.size, figure: null, picture: null, lost: false, painted: false, failed: false });
        }
        // The headings of the groups on screen: a group's name and how many tiles it has.
        for (const old of inner.querySelectorAll('.entry-tile-head')) old.remove();
        for (const head of [...tileHeads(box.scrollTop, box.clientHeight, layout)].reverse()) {
            const line = document.createElement('div');
            line.className = 'entry-tile-head';
            line.dataset.tileHead = head.label;
            line.style.top = `${head.top}px`;
            line.style.height = `${TILE.head}px`;
            line.textContent = strings.tilesGroupHead.replace(/\{(group|n)\}/g, (_, part: string) => (part === 'group' ? head.label || strings.dsFilterBlank : String(head.count)));
            inner.prepend(line);
        }
        empty.hidden = tiles.length > 0;
        controls();
        mark();
        askMore();
        draw();
        stretch();
    };

    const read = (): void => {
        const now = deps.rows();
        sharedScale.listChanged();
        tiles = now.tiles;
        slotRows = now.slots ?? [];
        // No tile left (all filtered out or excluded): the range field has nothing to act on.
        if (!tiles.length) popover.close();
        // The recording playing is no longer among the tiles (excluded, filtered out): its sound stops. Still there
        // under another row (its first listed channel changed), it plays on, as that tile.
        // (A slot played by its button plays on while its row is still in that slot.)
        if (playingKey !== null && !tiles.some(row => row.key === playingKey) && !(alone && slotRows.some(row => row?.key === playingKey))) {
            // (A slot's sound goes on where the slot still holds its recording, by another row of it.)
            const now = (alone ? slotRows.find((row): row is TileRow => row?.filePath === playingFile) : undefined) ?? tiles.find(row => row.filePath === playingFile);
            if (!now) stopSound();
            else {
                if (awaiting === playingKey) awaiting = now.key;
                playingKey = now.key;
            }
        }
        grouping = now.grouping;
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

    /** The tile playing is another (or none): its caption says so, and the table's ▶ follows. */
    const setPlaying = (key: string | null): void => {
        if (key === playingKey) return;
        const before = playingKey;
        playingKey = key;
        playingFile = key === null ? null : rowOf(key)?.filePath ?? null;
        const beforeFile = before === null ? null : rowOf(before)?.filePath ?? null;
        // A recording plays, not a row: the tile that stands for it and the slot that holds it (another channel's row
        // of it, maybe) both say so.
        for (const tile of shown.values()) if (tile.row.filePath === beforeFile || tile.row.filePath === playingFile) caption(tile.element, tile.row);
        deps.playingChanged();
        // The frame's corners say its span on the tile in hand, and the line of where it sounds goes over the one that plays.
        paintMarks([beforeFile, playingFile, picked === null ? null : rowOf(picked)?.filePath ?? null]);
        followSound();
    };
    /** Where the tile that plays is (s of its recording); null: nothing sounds yet. */
    const soundingAt = (): number | null => (sound?.getAttribute('src') && awaiting === null ? soundStart + sound.currentTime : null);
    /** Whether the tile is the one that plays, or while none does the one picked (a recording's, whichever channel's row plays). */
    const inHand = (row: TileRow): boolean => (playingFile !== null ? row.filePath === playingFile : row.key === picked);
    const paintMarks = (files: ReadonlyArray<string | null>): void => {
        for (const tile of shown.values()) if (files.includes(tile.row.filePath)) tile.figure?.marks();
        for (const part of largeParts.values()) if (part.row && files.includes(part.row.filePath)) part.figure?.marks();
    };
    /** While a tile plays, its line goes along with the sound. */
    const followSound = createEachFrame(document.defaultView, () => {
        if (playingFile === null) return false;
        paintMarks([playingFile]);
        return true;
    });

    function stopSound(): void {
        soundTurn += 1;
        awaiting = null;
        chained = false;
        alone = false;
        spanEnd = null;
        spanStart = null;
        spanSaid = null;
        startAt = null;
        // Addresses asked for alone were for this sound: a reply to one after a stop starts nothing.
        listening.clear();
        if (sound && sound.getAttribute('src')) { sound.pause(); sound.removeAttribute('src'); sound.load(); }
        setPlaying(null);
    }

    const audio = (): HTMLAudioElement => {
        if (sound) return sound;
        const made = document.createElement('audio');
        made.preload = 'auto';
        made.dataset.tilesSound = '';
        made.hidden = true;
        // At its end, or at the end of the time shown (where the address says to stop, the element pauses there).
        const finished = (): void => {
            const from = playingKey;
            const slot = alone;
            stopSound();
            // A slot played by its button is listened to alone, as is a tile the person has left: nothing follows it.
            if (chain && open && from !== null && !slot) playNext(from);
        };
        made.addEventListener('ended', () => { if (made.getAttribute('src') && playingKey !== null) finished(); });
        made.addEventListener('pause', () => {
            if (!made.getAttribute('src') || playingKey === null) return;
            // At the end of the time shown: its end. Paused anywhere else (the system's media keys, a device
            // gone): it stops, and the tile no longer says it plays.
            const slack = spanEnd !== null && spanStart !== null ? Math.min(SPAN_SLACK, (spanEnd - spanStart) / 2) : SPAN_SLACK;
            // (At the recording's own end the pause comes just before 'ended': that is its end too.)
            if (made.ended || (spanEnd !== null && made.currentTime >= spanEnd - slack)) finished();
            else stopSound();
        });
        made.addEventListener('error', () => {
            // An element let go (no address) says nothing; a recording the page cannot decode is said.
            if (!made.getAttribute('src') || playingKey === null) return;
            cannot(playingKey, null);
        });
        // In the page's body: the table's screen moves (docked, maximized), and a sound element moved stops playing.
        document.body.append(made);
        sound = made;
        return made;
    };
    const cannotPlay = (row: TileRow): string => strings.tilesCannotPlay.replace('{name}', () => row.name);
    /**
     * Tile `key` cannot be played (`reason`: the host's, else the page cannot play its kind of file): its sound stops
     * and that is said; reached by 「続けて再生する」, it is passed over and the next one plays.
     */
    const cannot = (key: string, reason: string | null, kind = true): void => {
        const row = rowOf(key);
        const passOver = chained && chain && open;
        stopSound();
        // Its kind of file the page cannot play (not a refusal to start now): not tried again.
        if (row && reason === null && kind) sources.set(row.filePath, '');
        if (passOver) { playNext(key); return; }
        if (row) deps.say(reason ?? cannotPlay(row));
    };

    /** Lengths (s) read from the sounds themselves (soundLength), by file. */
    const soundLengths = new Map<string, number>();
    /** The length a sound says it has, for a recording whose header and picture have not said it. */
    const soundLength = (source: string, name: string): Promise<number> => new Promise((resolve, reject) => {
        const probe = document.createElement('audio');
        const said = (): void => {
            const found = probe.duration;
            if (Number.isFinite(found) && found > 0) resolve(found); else reject(new Error(strings.tileLengthUnknown.replace('{name}', () => name)));
            probe.removeAttribute('src');
        };
        probe.addEventListener('loadedmetadata', said, { once: true });
        probe.addEventListener('error', said, { once: true });
        probe.preload = 'metadata';
        probe.src = source;
    });
    /** A recording's length (s): the table's, else its kept picture's, else its sound's; null: not known. */
    const lengthOf = (row: TileRow): number | null => {
        const own = row.seconds ?? kept.value(of(row))?.durationSeconds ?? soundLengths.get(row.filePath);
        return own !== undefined && Number.isFinite(own) && own > 0 ? own : null;
    };
    /** The band a tile is heard through. */
    const bandOf = (row: TileRow): ListenBand | null => (beside === row ? null : deps.frame?.band() ?? null);

    /**
     * The time a tile's sound plays: the page's frame where one is placed, else the range typed for all tiles where one is drawn (its blank end the screen's
     * own), else the whole recording (null). 'none': the recording ends before that range begins.
     */
    const shownSpan = (row: TileRow): readonly [number, number | null] | 'none' | null => {
        // (A recording played by its picture outside the tiles is played whole: the tiles' time is not on screen.)
        if (beside === row) return null;
        const seconds = lengthOf(row);
        // The frame's stretch alone, where there is one: whatever time the tiles are shown over (as a track plays it).
        const region = deps.frame?.region(row.filePath) ?? null;
        if (region) {
            if (region.end <= 0 || (seconds !== null && region.start >= seconds)) return 'none';
            return [Math.max(0, region.start), seconds === null || region.end < seconds ? region.end : null];
        }
        const ends = typedDrawn('x');
        if (!ends) return null;
        // A blank end is the screen's (0, the longest recording); with no tile to say it, the recording's own.
        const whole = longest() ?? seconds;
        const start = ends[0] ?? 0;
        const end = ends[1] ?? whole;
        // (Before anything else: a start at or past the recording's end leaves none of it to play.)
        if (seconds !== null && start >= seconds) return 'none';
        if (end !== null && end <= start) return null;
        // An end at or past the recording's own end: it plays to its end (its own end is the sound's end).
        return [start, end !== null && (seconds === null || end < seconds) ? end : null];
    };
    /** What a tile's sound is of, as set: neither a recording's length found out later nor another tile's picture changes it. */
    const shownKey = (row: TileRow): string => JSON.stringify([deps.frame?.region(row.filePath) ?? typedDrawn('x'), bandOf(row)]);
    const nothingShown = (row: TileRow): string => (deps.frame?.region(row.filePath) ? strings.tilesNothingInFrame : strings.tilesNothingShown).replace('{name}', () => row.name);

    /** Plays a tile (a slot's row by its button: `slot`) over the time shown, or from the second `at` in it: its address known, at once; else once the host has said it. */
    const startSound = (key: string, byChain = false, slot = false, at: number | null = null): void => {
        const row = rowOf(key);
        if (!row) return;
        stopSound();
        const source = sources.get(row.filePath);
        if (source === '') { deps.say(cannotPlay(row)); return; }
        if (shownSpan(row) === 'none') {
            // Reached by 「続けて再生する」, a tile with no sound in the time shown is passed over.
            if (byChain && chain && open) { playNext(key); return; }
            deps.say(nothingShown(row));
            return;
        }
        deps.soundStarts();
        alone = slot;
        startAt = at;
        setPlaying(key);
        chained = byChain;
        if (source === undefined) {
            awaiting = key;
            // The address comes with the picture: asked for now if it is not on its way (the tile is drawn from it
            // too); asked alone only where the picture is kept or failed without one.
            const answer = of(row);
            if (kept.ask(answer)) {
                const requestId = `tile-${++asked}`;
                waiting.set(requestId, { key: answer, file: row.filePath, turn: tracksTurn, made });
                deps.post({ type: 'tile', requestId, file: row.filePath, channel: row.channel, scale: scale() });
            } else if (![...waiting.values()].some(on => on.file === row.filePath)) {
                const requestId = `tile-sound-${++sounded}`;
                listening.set(requestId, row.filePath);
                deps.post({ type: 'tile', requestId, file: row.filePath, channel: row.channel, scale: scale() });
            }
            return;
        }
        begin(key, source);
    };
    /** A recording's address came (or why there is none): the tile pressed to play it plays, or says it cannot. */
    const heard = (file: string, message: TileResultMessage): void => {
        // (A failed picture may still carry its address: the recording can be listened to without it.)
        if (!('error' in message) || message.audio !== undefined) sources.set(file, message.audio ?? '');
        const key = awaiting;
        const row = key === null ? undefined : rowOf(key);
        if (key === null || !row || row.filePath !== file || playingKey !== key) return;
        awaiting = null;
        const source = message.audio ?? '';
        if (source) { begin(key, source); return; }
        cannot(key, 'error' in message && message.audio === undefined ? message.error : null);
    };
    const begin = (key: string, source: string): void => {
        const row = rowOf(key);
        const span = row ? shownSpan(row) : null;
        // Its length came with its address (or the time shown changed meanwhile): none of it is in the time shown.
        if (span === 'none') {
            const passOver = chained && chain && open;
            stopSound();
            if (passOver) { playNext(key); return; }
            if (row) deps.say(nothingShown(row));
            return;
        }
        // Only the time shown: the address says where to start and where to stop (a media fragment, #t=start,end).
        const from = span && startAt !== null && startAt > span[0] ? startAt : null;
        spanStart = span ? from ?? span[0] : null;
        spanEnd = span ? span[1] : null;
        spanSaid = row ? shownKey(row) : null;
        const band = row ? bandOf(row) : null;
        if (row && band && deps.frame) {
            // Through the frame's band: the stretch is made by the backend, and is what plays, from its start to its end.
            const turn = soundTurn, seconds = lengthOf(row);
            const failed = (error: unknown): void => { if (turn === soundTurn && playingKey === key) cannot(key, error instanceof Error ? error.message : String(error)); };
            if (span && seconds === null) {
                // The stretch is asked for as parts of the recording: with its length not known, that is read first
                // (never the whole recording in place of the stretch).
                soundLength(source, row.name).then(found => {
                    soundLengths.set(row.filePath, found);
                    if (turn === soundTurn && playingKey === key) begin(key, source);
                }, failed);
                return;
            }
            const part = (at: number | null | undefined, whole: number): number => (at === null || at === undefined || seconds === null ? whole : Math.max(0, Math.min(1, at / seconds)));
            deps.frame.clip({ filePath: row.filePath, sourceVersion: undefined, startNorm: part(span?.[0], 0), endNorm: part(span?.[1], 1), band }).then(clip => {
                if (turn !== soundTurn || playingKey !== key) return;
                spanStart = null;
                spanEnd = null;
                // (The whole stretch is made once; a place clicked in it is where it is played from.)
                sounds(key, `${clip.url}${from === null ? '' : `#t=${spanText(Math.max(0, from - clip.startSeconds))}`}`, clip.startSeconds);
            }, failed);
            return;
        }
        sounds(key, span ? `${source}#t=${spanText(from ?? span[0])}${span[1] !== null ? `,${spanText(span[1])}` : ''}` : source);
    };
    /** The sound element plays that address as tile `key`; `starts`: the second of the recording the address begins at. */
    const sounds = (key: string, address: string, starts = 0): void => {
        const element = audio();
        soundStart = starts;
        element.src = address;
        element.play().catch((error: unknown) => {
            // Stopped before it started (another tile, Stop) is no failure.
            if ((error as { name?: string } | null)?.name === 'AbortError' || playingKey !== key) return;
            cannot(key, null, false);
        });
    };

    /** The tile after `from` that can be played is picked (the table picks its row, the tiles scroll to it) and played. */
    const playNext = (from: string): void => {
        const index = tiles.findIndex(row => row.key === from);
        if (index < 0) return;
        // (Passed over without being picked: a recording the page cannot play, and one with no sound in the time shown.)
        const next = tiles.slice(index + 1).findIndex(row => sources.get(row.filePath) !== '' && shownSpan(row) !== 'none');
        if (next < 0) return;
        const row = tiles[index + 1 + next];
        picked = row.key;
        following = index + 1 + next;
        deps.pick(row.key);
        place();
        startSound(row.key, true);
    };

    const setOpen = (next: boolean): void => {
        if (open === next) return;
        open = next;
        // (A recording played by its picture elsewhere stops: a tile plays the time the tiles show.)
        if (next) { if (beside && playingKey === beside.key) stopSound(); beside = null; }
        if (!open) { stopSound(); popover.close(); closeLarge(); }
        screen.classList.toggle('is-tiles', open);
        box.hidden = !open;
        // Opened: the picked tile's row is the table's picked row from here on (the table may have had another channel's
        // row of the recording picked: a tile is the recording, shown by its first listed row).
        if (open) { read(); if (picked !== null) deps.pick(picked); } else { clear(); controls(); if (picked !== null) deps.reveal(picked); }
        if (open) making?.open(); else making?.close();
        deps.openChanged?.(open);
    };
    const covered = (): void => { stopSound(); popover.close(); closeLarge(); };

    /** Where the press of the click now ending began (a press dragged away is no touch), and the tile whose sound the last touch started. */
    let pressedAt: { key: string; x: number; y: number } | null = null;
    let touchStarted: string | null = null;
    /**
     * A tile touched (a press let go on its picture, with "touch plays" on): it plays, or stops when
     * it is the one playing. With the frame placed its picture tells the click, with its place (mouse()), by where the press began; a tile whose
     * picture is not there (on its way, or none can be drawn) is played from here. The second press of a double
     * click (which opens the larger view) takes back what the first did and starts nothing: one touch never sounds twice.
     */
    const touched = (key: string, event: MouseEvent, figure: TileFigure | null, slot = false): void => {
        const pressed = pressedAt;
        pressedAt = null;
        if (deps.touchPlays?.() !== true) return;
        const file = rowOf(key)?.filePath;
        if (file !== undefined && deps.frame?.region(file) && pressed && figure?.pictureUnder({ clientX: pressed.x, clientY: pressed.y })) { touchStarted = null; return; }
        if (event.detail > 1) { if (touchStarted === key && playingKey === key) stopSound(); touchStarted = null; return; }
        if (!pressed || pressed.key !== key || Math.abs(event.clientX - pressed.x) > TOUCH_SLACK_PX || Math.abs(event.clientY - pressed.y) > TOUCH_SLACK_PX) return;
        if (playingKey === key) { stopSound(); touchStarted = null; return; }
        startSound(key, false, slot);
        touchStarted = playingKey === key ? key : null;
    };
    const onClick = (event: Event): void => {
        const target = event.target as HTMLElement | null;
        const action = target?.closest<HTMLElement>('[data-action]')?.getAttribute('data-action');
        if (!open) return;
        // A press on a tile's picture (its caption and its tools pick without a sound).
        const tileKey = target?.closest('.entry-tile-figure')?.closest<HTMLElement>('.entry-tile')?.dataset.key;
        if (tileKey !== undefined) { touched(tileKey, event as MouseEvent, shown.get(tileKey)?.figure ?? null); return; }
        // On a picture of the larger view: that recording, the base beside it as a slot's (nothing follows it).
        const held = target?.closest('canvas[data-figure]') ? [...largeParts].find(([, item]) => item.element.contains(target)) : undefined;
        if (held?.[1].row) { touched(held[1].row.key, event as MouseEvent, held[1].figure, held[0] === 'base'); return; }
        // The trend view covers the tiles (and the ▶ that stops them): their sound stops.
        if (action === 'entry-tiles-frame') { deps.frame?.clear(); box.focus({ preventScroll: true }); return; }
        if (action === 'entry-tiles-large-close') { closeLarge(); box.focus({ preventScroll: true }); return; }
        // Another size, or rows by group: every tile lies elsewhere; the picked one stays on screen.
        const again = (): void => { clear(); read(); following = picked === null ? null : tiles.findIndex(row => row.key === picked); place(); };
        if (action === 'entry-tiles-size') {
            const asked = target?.closest<HTMLElement>('[data-size]')?.dataset.size;
            if (asked && asked in TILE_SIZES && asked !== size) { size = asked as TileSizeName; again(); }
            return;
        }
        if (action === 'entry-tiles-groups') { byGroup = (target as HTMLInputElement).checked; again(); return; }
        if (action === 'entry-tiles-range') {
            const axis = target?.closest<HTMLElement>('[data-axis]')?.dataset.axis;
            const at = event as MouseEvent;
            const level = target?.closest<HTMLElement>('[data-level]')?.dataset.level ?? null;
            opener = target?.closest<HTMLElement>('[data-action]') ?? null;
            // Pressed from the keys (Enter, Space), a click has no place: the field opens under the button.
            const rect = opener?.getBoundingClientRect();
            const place = at.detail === 0 && rect ? { clientX: rect.left, clientY: rect.bottom + 4 } : { clientX: at.clientX, clientY: at.clientY };
            if (axis === 'x' || axis === 'y' || axis === 'colour') openRange(axis, place, level || null);
        }
    };
    /** A press on a tile picks it (before the Figure's own gestures: a press on the picture picks too). */
    const onPress = (event: Event): void => {
        const target = event.target as HTMLElement | null;
        const key = target?.closest<HTMLElement>('.entry-tile')?.dataset.key;
        if (key === undefined) return;
        // The keys after a press on a tile are the tiles' (a press on a picture moves no focus by itself); a press on
        // one of the tile's tools leaves the focus to that button.
        if (!target?.closest('button')) box.focus({ preventScroll: true });
        const at = event as PointerEvent;
        pressedAt = { key, x: at.clientX, y: at.clientY };
        if (key === picked) return;
        picked = key;
        mark();
        deps.pick(key);
    };
    /**
     * A double click on a tile's frequency axis opens the screen's frequency field (as the view row's Frequency
     * button does), before the tile's Figure opens its own: a tile's own field knows only its own picture's whole (a
     * low-rate tile's top is not the screen's), so the screen's range would be held to that tile.
     */
    const onAxisDouble = (event: MouseEvent): void => {
        const canvas = (event.target as Element | null)?.closest?.('.entry-tile canvas[data-figure]');
        const key = canvas?.closest<HTMLElement>('.entry-tile')?.dataset.key;
        const tile = key === undefined ? undefined : shown.get(key);
        if (!canvas || !tile) return;
        const axis = tilePlace(tile.index, layout).axis;
        event.preventDefault();
        event.stopPropagation();
        // On the picture (not its frequency axis): the tile is picked and seen larger, beside the base. (The tile's
        // own double click, a reset of its zoom, has nothing to reset: its ranges are the screen's.)
        if (axis <= 0 || event.clientX - canvas.getBoundingClientRect().left > axis) {
            const tileKey = tile.row.key;
            if (picked !== tileKey) { picked = tileKey; mark(); deps.pick(tileKey); }
            // (With "touch plays" nothing is left playing: the first press may have been taken back before it stopped
            // what played. With it off no press touched the sound, and what plays goes on.)
            if (deps.touchPlays?.() === true) stopSound();
            openLarge();
            return;
        }
        opener = canvas as HTMLElement;
        openRange('y', { clientX: event.clientX, clientY: event.clientY });
    };
    /**
     * The larger view's axes open the tiles' range fields (its ranges are the screen's, for all tiles), not a Figure's
     * own; a double click on its picture does nothing (no zoom of its own to reset).
     */
    const onLargeDouble = (event: MouseEvent): void => {
        const canvas = (event.target as Element | null)?.closest?.('[data-tiles-large] canvas[data-figure]');
        if (!canvas) return;
        event.preventDefault();
        event.stopPropagation();
        const rect = canvas.getBoundingClientRect();
        const at = { clientX: event.clientX, clientY: event.clientY };
        opener = canvas as HTMLElement;
        if (event.clientX - rect.left <= TILE.axis) openRange('y', at);
        else if (rect.bottom - event.clientY <= LARGE_ACROSS) openRange('x', at);
    };
    /** A press in the larger view (not on its ×) leaves the keys with the tiles: ← → and Esc go on acting there. */
    const onLargePress = (event: Event): void => {
        if (!(event.target as Element | null)?.closest?.('button')) box.focus({ preventScroll: true });
        const at = event as PointerEvent, held = [...largeParts.values()].find(item => item.element.contains(event.target as Node));
        if (held?.row) pressedAt = { key: held.row.key, x: at.clientX, y: at.clientY };
    };
    const onScroll = (): void => place();
    screen.addEventListener('click', onClick);
    box.addEventListener('pointerdown', onPress, true);
    box.addEventListener('dblclick', onAxisDouble, true);
    box.addEventListener('scroll', onScroll);
    largeBox?.addEventListener('dblclick', onLargeDouble, true);
    largeBox?.addEventListener('pointerdown', onLargePress, true);
    const observer = deps.ResizeObserver ? new deps.ResizeObserver(() => place()) : null;
    observer?.observe(box);

    return {
        receive(message) {
            // (A host that cannot say where to play from: the page cannot play it.)
            const listened = listening.get(message.requestId);
            if (listened !== undefined) { listening.delete(message.requestId); heard(listened, message); return; }
            const asking = waiting.get(message.requestId);
            if (asking === undefined) return;
            waiting.delete(message.requestId);
            const { key } = asking;
            // An answer asked for before a refresh is kept under the old basis: no tile asks for it any more.
            // A lasting failure is not asked again by itself: refresh() (settings, a file changed) clears it.
            // Judged before the tracks changed (memory freed since): an ordinary failure, asked again after a pause.
            const lasting = 'error' in message && message.lasting === true && asking.turn === tracksTurn;
            if ('error' in message) kept.fail(key, message.error, lasting);
            else {
                kept.ready(key, message.value);
                const { imageExtent, calibrated, channelIndex } = message.value;
                // (Kept under the basis the pictures are asked for now: one asked for before a refresh has no part.)
                if (imageExtent !== undefined && asking.made === made) sharedScale.add(scaleId({ filePath: asking.file, channel: channelIndex }), asking.file, { key: imageExtent, calibrated, level: levelOf(message.value) });
            }
            if (lasting) refused.add(key);
            // (Kept first: the recording's length in it says whether the time shown holds any of its sound.)
            heard(asking.file, message);
            askMore();
            // The screen's pictures are all here (each was kept as it was made): the line that counts them counts again.
            if (!waiting.size) making?.picturesCame();
            if (open) draw(); thumbs.draw();
        },
        receiveBuild(message) {
            making?.receive(message);
        },
        frameChanged() {
            if (!open) return;
            const row = playingKey === null ? undefined : rowOf(playingKey);
            if (row && spanSaid !== null && shownKey(row) !== spanSaid) stopSound();
            writeFrame();
            for (const tile of shown.values()) tile.figure?.marks();
            for (const part of largeParts.values()) part.figure?.marks();
        },
        rowsChanged() {
            if (open) read(); else sharedScale.listChanged();
            making?.tilesChanged();
        },
        refresh() {
            // A making of the rest would keep pictures of what they were made from before.
            making?.settingsChanged();
            made += 1;
            kept.clear();
            soundLengths.clear();
            sharedScale.clear();
            refused.clear();
            // The pictures are other ones now: a tile whose old picture the store let go starts afresh.
            for (const tile of shown.values()) { tile.lost = false; if (tile.picture === 'lost') tile.picture = null; }
            thumbsLost.clear();
            thumbs.reset();
            askMore();
            if (open) draw(); thumbs.draw();
        },
        tracksChanged() {
            tracksTurn += 1;
            if (!refused.size) return;
            refused.forEach(key => kept.forget(key));
            refused.clear();
            askMore();
            if (open) draw(); thumbs.draw();
        },
        forget() {
            making?.settingsChanged();
            popover.close();
            stopSound();
            beside = null;
            closeLarge();
            // Another list: a path may now name another recording (the Web version's /sources/<folder>/… after a
            // Clear), so no picture, address or request of the old one is used; replies to those are let pass.
            made += 1;
            kept.clear();
            sharedScale.clear();
            refused.clear();
            waiting.clear();
            listening.clear();
            sources.clear();
            soundLengths.clear();
            for (const tile of shown.values()) { tile.lost = false; if (tile.picture === 'lost') tile.picture = null; }
            thumbsLost.clear();
            thumbs.show([], false);
            typed.x = null;
            typed.y = null;
            colourTyped.clear();
            fit = 'together';
            // (The new folder's rows come next and are drawn with these.)
        },
        pictureOf: row => kept.value(of(row)),
        askPicture: askOne,
        thumbs(items, rest, most) { thumbs.show(open && !underDistribution() ? [] : items, rest, most); },
        isOpen: () => open,
        setOpen,
        covered: () => { if (open) covered(); },
        play(filePath) {
            // Covered by the trend view, the tiles (and their ▶) are not seen: nothing of them starts playing.
            if (!open || screen.classList.contains('is-trend')) return;
            if (playingKey !== null && rowOf(playingKey)?.filePath === filePath) { stopSound(); return; }
            const key = picked !== null && tiles.find(row => row.key === picked)?.filePath === filePath ? picked : tiles.find(row => row.filePath === filePath)?.key;
            if (key !== undefined) startSound(key);
        },
        playPicture(row) {
            const same = playingKey === row.key && beside?.key === row.key;
            if (playingKey !== null) stopSound();
            if (same) { beside = null; return () => undefined; }
            beside = { ...row, value: '', slot: -1, memo: '', group: '' };
            startSound(row.key, false, true);
            return () => { if (playingKey === row.key) stopSound(); };
        },
        pictureGone() { if (beside && playingKey === beside.key) stopSound(); beside = null; },
        playing: () => (playingKey === null ? null : rowOf(playingKey)?.filePath ?? null),
        stopSound,
        playSlot(slot) {
            const row = slotRows[slot];
            if (!open || !row || screen.classList.contains('is-trend')) return;
            if (playingFile !== null && playingFile === row.filePath) stopSound();
            else startSound(row.key, false, true);
        },
        left() { alone = playingKey !== null; chained = false; },
        chains: () => chain,
        setChain(on) { chain = on; },
        closeLarge: () => closeLarge(),
        // (Under the distribution or the trend no grid is on screen.)
        columns: () => (open && !underDistribution() && !screen.classList.contains('is-trend') ? layout.columns : null),
        arranged: () => ({ size: TILE_SIZES[size], sections: sections() }),
        // What was asked for, not whether a group column was there at the last reading: the table asks this while it
        // makes the rows of the next one, and knows itself whether it has a group column now.
        grouped: () => open && byGroup,
        beside(key, step) {
            const to = tileBeside(tiles.findIndex(row => row.key === key), step, layout);
            return to === null ? null : tiles[to]?.key ?? null;
        },
        inspect: () => ({
            open, playing: playingKey, chain, count: tiles.length, columns: layout.columns, size, heads: [...inner.querySelectorAll<HTMLElement>('.entry-tile-head')].map(head => head.textContent ?? ''), drawn: [...shown.keys()], picked, asked, thumbs: thumbs.inspect(),
            notes: Object.fromEntries([...shown].flatMap(([key, tile]) => { const text = tile.element.querySelector<HTMLElement>('[data-tile-note]:not([hidden])')?.textContent; return text ? [[key, text] as const] : []; })),
            figures: Object.fromEntries([...shown].flatMap(([key, tile]) => (tile.figure ? [[key, tile.figure.inspect()] as const] : []))),
            colours: colours.map(said => ({ ...said })),
            large: largeOpen ? [...largeParts].map(([part, held]) => ({ part, key: held.key.slice(part.length + 1), figure: held.figure?.inspect() ?? null })) : null,
            making: making?.inspect() ?? null,
        }),
        dispose() {
            making?.dispose();
            thumbs.dispose();
            screen.removeEventListener('click', onClick);
            box.removeEventListener('pointerdown', onPress, true);
            box.removeEventListener('dblclick', onAxisDouble, true);
            box.removeEventListener('scroll', onScroll);
            largeBox?.removeEventListener('dblclick', onLargeDouble, true);
            largeBox?.removeEventListener('pointerdown', onLargePress, true);
            observer?.disconnect();
            resting?.();
            disposed = true;
            stopSound();
            closeLarge();
            sound?.remove();
            popover.dispose();
            clear();
        },
    };
}
