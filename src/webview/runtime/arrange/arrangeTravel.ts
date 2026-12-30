/**
 * The way from one arrangement of the recordings to another. The position on the switch at the top is a number from 0 (Trend)
 * to 5 (Compare), and at every position between two stops the recordings lie between their places in the two: while
 * the switch's plate is dragged they go with it, let go they settle on the nearest stop, and a stop pressed is
 * travelled to through the ones between.
 *
 * It is a layer of drawing only. A recording's sheet is a copy of its picture as a figure has already drawn it, with
 * its name and value as the table writes them, stretched only while it is on its way. No figure is drawn from it, no
 * number, axis or readout is shown from it, and it takes no input. Arrangements passed over are not opened and ask for
 * nothing: only the one settled on is. The sheets stay in place over that one until its own figures are drawn, then
 * give way to them, so nothing goes blank between.
 */
import { boxBetween, clamp, comparedPair, ease, lerp, placeAt, placesOf, sheetPosition, smooth, stopIndex, stopWeight, travelTime, WORDS_HEIGHT, type Box, type Geometry, type Place, type SheetRow } from './arrangeLayout';
import { createArrangeGeometry, drawnPicture, trackCanvas, type InspectedCanvas, type TilesNow } from './arrangeGeometry';
import { canvasPart } from '../common/exportDownloads';
import { ARRANGE_STOPS, TRAVEL_LAYER_CLASS, type ArrangeStop } from './arrangeSwitch';
import type { KeyRouter } from '../../shell/keyRouter';
import { ROLE_COLORS } from '../../../shared/gui/roleColors';

/** The pictures kept: at most so many recordings', each at most so many pixels; one of fewer than `fine` is a makeshift (a table row's). */
export const KEPT_PICTURES = { most: 320, pixels: 40_000, fine: 6_000 } as const;
/** How long the arrangement left takes to fade before the one gone to is opened, how long that one takes to show, and how long a sheet takes to give way to the figure under it, and to the two spectrograms laid over one another (ms). */
const LEAVE_MS = 110, SHOW_MS = 130, GIVE_WAY_MS = 150, INTO_OVERLAY_MS = 320;
/** How long a figure stands drawn before the sheet over it gives way (ms). */
const STANDS_MS = 60;
/** A frame that took longer (the arrangement being opened) counts as this much of the way (ms): the motion waits for the page and does not leap. */
const STEP_MS = 50;
/** How fast a sheet makes up for its place read a little off from where it was worked out (ms, to a third). */
const DRIFT_MS = 60;
/** A figure that says nothing for this long is not waited for; the table's small pictures, which are asked for only once it rests, less long. */
const WAIT_MS = 15_000, WAIT_ROW_MS = 2500;
/** How near a stop a sheet turns into what the arrangement itself shows of the recording (a dot, a curve). */
const TURN = 0.2;
/** The arrangements that stand the recordings along an axis of values. */
const VALUE_AXES: readonly ArrangeStop[] = ['distribution', 'trend'];
/** What a person did just before the arrangement changed (Enter, Esc, a button) started the change if it is this fresh (ms). */
const FRESH_MS = 1500;
/** The pictures copied off the screen when a motion starts: at most so many, and so many pixels together. */
const COPIED = { most: 64, pixels: 12_000_000 } as const;

interface Picture { image: HTMLCanvasElement; tag: string }
interface Sheet {
    row: SheetRow;
    /** Its own position (each sets off a little after the one before), where it set off, and how far behind the hand it is. */
    at: number; from: number; lag: number;
    /** How far it is still drawn from its place, since its place was read anew. */
    drift: Box | null;
    /** The picture it had on screen when the motion began, and at which position. */
    start: HTMLCanvasElement | null; startAt: number;
    /** When it began to give way to the figure under it; `gone` once it has. */
    given: number | null; gone: boolean;
    /** Since when the figure under it stands drawn. */
    ready: number | null;
    drawn: Box | null; alpha: number;
}
type Phase = 'idle' | 'hand' | 'travel' | 'arrive';

export interface ArrangeTravelDeps {
    document: Document;
    window: Window;
    /** The page's key router: every key is seen here first and taken by none (one ends a motion; Enter and Esc may start one). */
    keys: Pick<KeyRouter, 'add'>;
    /** The recordings, in the order the table has them; then the tracks it does not list. */
    rows(): SheetRow[];
    /** The recording chosen, and the one compared. */
    chosen(): string | null;
    compared(): string | null;
    tiles(): TilesNow;
    /** Whether Compare lays the two compared recordings' spectrograms over one another, where it can. */
    overlaid(): boolean;
    /** Whether the distribution stands beside the table over the window. */
    tableBeside(): boolean;
    /** The column of values the distribution shows (its id). */
    column?(): string;
    /** The time offset (s) a recording stands at on the tracks' timeline: the two laid over one another at others are another picture. */
    offset?(file: string): number;
    /** Why an arrangement has no place for any of the recordings (no dates, no numbers), as the arrangement itself says it. */
    nowhere(stop: ArrangeStop): string;
    /** The arrangement on screen. */
    current(): ArrangeStop;
    /** The position the switch's plate stands at while something moves; null once it stands on the arrangement's own stop. */
    moved(position: number | null): void;
    /** The arrangement nearest to the mark while it is dragged (null: no drag any more): the row of conditions is its, half-way on. */
    nearing?(stop: ArrangeStop | null): void;
    /** Whether an event is the switch's own (a press on it, its keys): it steers the motion and does not end it. */
    steers(event: Event): boolean;
}

export interface TravelState {
    phase: Phase; position: number; on: ArrangeStop; goal: ArrangeStop | null;
    /** Each sheet drawn in the last frame, from the lowest to the one on top: its recording, its own position, its picture's box and how strongly it was drawn. */
    sheets: Array<{ file: string; at: number; box: Box; alpha: number; pictured: boolean }>;
    /** How much of the arrangement under the sheets shows (0–1). */
    under: number;
    kept: number;
    /** Of the motion under way or the last one: its frames, the longest time between two and spent on one (ms), and how far the places worked out were from the ones read (the farthest, px) and how much of that was made up in one frame at most. */
    frames: number; longestGap: number; longestDraw: number; meanDraw: number; off: number; offStep: number;
}

export interface ArrangeTravel {
    /** The mark is dragged to a position. */
    drag(position: number): void;
    /** Settles on `stop`, opening it (`open`) where it is not on screen. */
    go(stop: ArrangeStop, open: () => void): void;
    /** Where the screen is going, before the arrangement gone to is opened; null else. */
    goal(): ArrangeStop | null;
    /** The screen may be on another arrangement than the last time: one a person's key or button went to is travelled to as well. */
    noticed(): void;
    /** Whether a row (its key) has a picture fine enough to travel as (all have where nothing travels: reduced motion). */
    has(key: string): boolean;
    /** A recording's picture drawn elsewhere, whole on its canvas, to travel as. */
    give(key: string, canvas: HTMLCanvasElement): void;
    /** The pictures kept are not the recordings' any more (another folder, a calibration, a theme). */
    forget(): void;
    /** Ends a motion under way: the arrangement gone to is there at once. */
    finish(): void;
    inspect(): TravelState;
    dispose(): void;
}

export function createArrangeTravel(deps: ArrangeTravelDeps): ArrangeTravel {
    const { document, window, keys } = deps;
    const places = createArrangeGeometry(document, () => deps.tiles(), () => deps.overlaid(), () => deps.tableBeside(), { channel: file => rows.find(row => row.file === file)?.channel ?? 0, column: () => deps.column?.() ?? '' });
    const reduced = (): boolean => !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const now = (): number => window.performance.now();

    // ---- the pictures kept, each under its row's key (a channel of a recording has its own)
    const kept = new Map<string, Picture>();
    /** A row's picture kept: its own; for a recording's first channel also the one kept before the recording's channels were known. Never another channel's. */
    const keptOf = (row: SheetRow): HTMLCanvasElement | null => (kept.get(row.key) ?? (row.channel === 0 ? kept.get(row.copyOf ?? row.file) : undefined))?.image ?? null;
    /** A copy of the part of a canvas inside `box`, at the canvas's own pixels but no more than `pixels` of them (without the frame's own line around the picture). */
    const copied = (source: HTMLCanvasElement, box: Box, pixels: number): HTMLCanvasElement | null => {
        const wide = source.getBoundingClientRect().width, own = wide > 0 ? source.width / wide : 1, edge = box.width > 12 && box.height > 12 ? 1 : 0;
        const inside = { left: box.left + edge, top: box.top + edge, width: box.width - 2 * edge, height: box.height - 2 * edge };
        return canvasPart(document, source, inside, own * Math.min(1, Math.sqrt(pixels / Math.max(1, inside.width * inside.height * own * own))));
    };
    /** Keeps a recording's picture where it is of the whole recording and has more pixels than the one kept, or is another drawing of it. */
    const keep = (key: string, canvas: InspectedCanvas, box: Box, whole: boolean, tag: string): void => {
        if (!whole) return;
        const last = kept.get(key);
        if (last?.tag === tag) return;
        const size = canvas.getBoundingClientRect(), pixels = box.width * box.height * (size.width ? canvas.width / size.width : 1) ** 2;
        if (last && last.image.width * last.image.height > Math.min(pixels, KEPT_PICTURES.pixels) * 1.2) return;
        const image = copied(canvas, box, KEPT_PICTURES.pixels);
        if (!image) return;
        put(key, image, tag);
    };
    const put = (key: string, image: HTMLCanvasElement, tag: string): void => {
        kept.delete(key);
        kept.set(key, { image, tag });
        for (const oldest of kept.keys()) { if (kept.size <= KEPT_PICTURES.most) break; kept.delete(oldest); }
    };
    /**
     * The two spectrograms as Compare last laid them over one another, and of which two recordings: on the way there and
     * back the two sheets turn into it. Until it was drawn once there is none, and none is asked for.
     */
    let overlay: { of: string; image: HTMLCanvasElement } | null = null;
    /** (Of the pair as it lies in time: with another offset between the two it is another picture.) */
    const pairName = ({ base, over }: { base: string | null; over: string | null }): string | null => (base !== null && over !== null ? `${base}\u0000${over}\u0000${(deps.offset?.(over) ?? 0) - (deps.offset?.(base) ?? 0)}` : null);
    const keepOverlay = (listed: readonly SheetRow[]): void => {
        const canvas = document.querySelector<InspectedCanvas>('.track-stage-stack[data-stack="drawn"] canvas[data-figure]'), of = pairName(comparedPair(listed, deps.compared()));
        const drawn = canvas?.getClientRects().length ? drawnPicture(canvas) : null;
        if (!canvas || !drawn || drawn.waiting || !of) return;
        const image = copied(canvas, drawn.box, COPIED.pixels / 8);
        if (image) overlay = { of, image };
    };
    const holdersOf = (stop: ArrangeStop): HTMLElement[] => (stop === 'tiles' ? [...document.querySelectorAll<HTMLElement>('.entry-screen.is-max .entry-tile[data-key]')]
        : stop === 'table' ? [...document.querySelectorAll<HTMLElement>('.entry-screen.is-max .entry-thumbs:not([hidden]) .entry-thumb.is-drawn')]
            : stop === 'distribution' ? [...document.querySelectorAll<HTMLElement>('.entry-screen.is-max .entry-dist-picture.is-drawn')]
                : [...(stop === 'tracks' ? document.querySelectorAll<HTMLElement>('.track-row[data-file-path]') : [])]);
    /** The canvas in a holder that shows the row's own channel. */
    const canvasOf = (holder: HTMLElement, channel: number): InspectedCanvas | null => (holder.classList.contains('track-row') ? trackCanvas(holder, channel) : holder.querySelector<InspectedCanvas>('canvas[data-figure]'));
    /** The pictures an arrangement has drawn in view, by the key of the row each is of. */
    const picturesIn = (stop: ArrangeStop, listed: readonly SheetRow[]): Map<string, { canvas: InspectedCanvas; box: Box; whole: boolean; tag: string }> => {
        const found = new Map<string, { canvas: InspectedCanvas; box: Box; whole: boolean; tag: string }>();
        const foot = places.bottom();
        for (const holder of holdersOf(stop)) {
            const own = holder.dataset.key === undefined ? listed.find(row => row.file === holder.dataset.filePath) : undefined;
            const key = holder.dataset.key ?? own?.key ?? holder.dataset.filePath ?? '';
            if (found.has(key)) continue;
            const rect = holder.getBoundingClientRect();
            if (rect.bottom < 0 || rect.top > foot || !rect.height) continue;
            const canvas = canvasOf(holder, own?.channel ?? 0), drawn = drawnPicture(canvas);
            if (!canvas || !drawn || drawn.box.width < 2 || drawn.box.height < 2) continue;
            const part = drawn.lane.part;
            const whole = !part || (part.x.start < 0.01 && part.x.end > 0.99 && part.y.start < 0.01 && part.y.end > 0.99);
            found.set(key, { canvas, box: drawn.box, whole, tag: `${stop}|${drawn.lane.image?.key ?? ''}|${Math.round(drawn.box.width)}|${(drawn.lane.image?.colour ?? []).join(',')}` });
        }
        return found;
    };
    let looking: number | undefined;
    /** Once the page rests, the pictures in view are kept: those scrolled out of view later are not lost. */
    const lookSoon = (): void => {
        if (looking !== undefined) window.clearTimeout(looking);
        looking = window.setTimeout(() => {
            looking = undefined;
            if (phase !== 'idle' || !drawable()) return;
            const listed = deps.rows();
            if (deps.current() === 'compare') keepOverlay(listed);
            for (const [key, picture] of picturesIn(deps.current(), listed)) keep(key, picture.canvas, picture.box, picture.whole, picture.tag);
        }, 400);
    };

    // ---- the motion
    let phase: Phase = 'idle';
    let layer: HTMLCanvasElement | null = null;
    let paint: CanvasRenderingContext2D | null = null;
    let sheets: Sheet[] = [];
    let rows: SheetRow[] = [];
    let geometry = new Map<ArrangeStop, Geometry>();
    let stops = new Map<number, Map<string, Place>>();
    let position = 0, from = 0, to = 0, elapsed = 0, time = travelTime(0, 0);
    /** The arrangement on screen under the sheets, whether its own figures were seen drawn, and since when it is open. */
    let on: ArrangeStop = 'tracks', seen = true, openedAt = 0;
    let known: ArrangeStop | null = null;
    /** The arrangement gone to that is not open yet: opened once the one left has faded (by a timer, not in a frame: what it asks to be drawn is drawn in the very next one). */
    let pending: { stop: ArrangeStop; open: () => void; since: number; shown: number; timer: number } | null = null;
    let opening = false;
    let under = 1;
    let arrivedAt = 0, turned: number | null = null;
    let raf: number | null = null, last: number | null = null;
    let colours = { page: '', panel: '', text: '', muted: '', line: '', font: '' };
    let tally = { frames: 0, gap: 0, draw: 0, drawn: 0, off: 0, offStep: 0 };
    /** The sheets drawn in the last frame, the one on top last. */
    let laid: Sheet[] = [];
    let compared: string | null = null, chosen: string | null = null;
    /** What was on screen when a person last pressed something that may change the arrangement. */
    let before: { when: number; stop: ArrangeStop; geometry: Geometry | null; pictures: Map<string, HTMLCanvasElement> } | null = null;

    let canDraw: boolean | null = null;
    const drawable = (): boolean => {
        if (canDraw === null) { try { canDraw = !!document.createElement('canvas').getContext('2d'); } catch { canDraw = false; } }
        return canDraw && !reduced() && !document.hidden;
    };

    const readColours = (): void => {
        const style = window.getComputedStyle(document.querySelector('.entry-screen') ?? document.body);
        const own = (name: string): string => style.getPropertyValue(name).trim();
        colours = { page: own('--surface') || style.backgroundColor, panel: own('--panel') || style.backgroundColor, text: own('--text') || style.color, muted: own('--muted') || style.color, line: own('--line') || style.color, font: style.fontFamily };
    };
    const placeStop = (stop: ArrangeStop, next: Geometry): void => {
        geometry.set(stop, next);
        stops.set(stopIndex(stop), placesOf(next, rows, compared));
    };
    /** Takes an arrangement's places anew: a sheet under way goes on from where it is and makes up the difference on the way. */
    const placeAnew = (stop: ArrangeStop, next: Geometry, direct: boolean): void => {
        const was = direct ? [] : sheets.map(sheet => placeAt(stops, sheet.row.file, sheet.at)?.picture ?? null);
        placeStop(stop, next);
        if (direct) return;
        sheets.forEach((sheet, index) => {
            const old = was[index], place = placeAt(stops, sheet.row.file, sheet.at)?.picture;
            if (!old || !place || sheet.gone) return;
            const step = { left: old.left - place.left, top: old.top - place.top, width: old.width - place.width, height: old.height - place.height };
            const far = Math.hypot(step.left, step.top);
            if (far < 0.05 && Math.abs(step.width) < 0.05 && Math.abs(step.height) < 0.05) return;
            if (sheet.alpha > 0.05) tally.off = Math.max(tally.off, far);
            const drift = sheet.drift;
            sheet.drift = drift ? { left: drift.left + step.left, top: drift.top + step.top, width: drift.width + step.width, height: drift.height + step.height } : step;
        });
    };

    const interrupt = (event: Event): void => {
        if (deps.steers(event)) return;
        if (event.type === 'keydown' && ['Shift', 'Control', 'Alt', 'Meta'].includes((event as KeyboardEvent).key)) return;
        if (phase === 'hand') return;
        // (A page scrolled while its figures are awaited: the sheets over them scroll with it.)
        if (phase === 'arrive') { if (event.type !== 'wheel') stop(); return; }
        finish();
    };
    const INTERRUPTS = ['pointerdown', 'wheel'] as const;

    const copies = (stop: ArrangeStop, listed: readonly SheetRow[]): Map<string, HTMLCanvasElement> => {
        const found = new Map<string, HTMLCanvasElement>(), shown = picturesIn(stop, listed);
        if (stop === 'compare') keepOverlay(listed);
        const each = COPIED.pixels / Math.max(1, Math.min(shown.size, COPIED.most));
        for (const [key, picture] of shown) {
            keep(key, picture.canvas, picture.box, picture.whole, picture.tag);
            if (found.size >= COPIED.most) continue;
            const image = copied(picture.canvas, picture.box, each);
            if (image) found.set(key, image);
        }
        return found;
    };
    /** The sheets are laid over the arrangement on screen, each where its recording is there. False: there is nothing to lay. */
    const start = (left: ArrangeStop, had: { geometry: Geometry | null; pictures: Map<string, HTMLCanvasElement> } | null): boolean => {
        rows = deps.rows();
        if (!rows.length) return false;
        // (A track is listed in the docked list too: a sheet of its own comes up there.)
        rows.push(...rows.filter(row => row.track !== null && (row.line !== null || row.tile !== null)).map(row => ({ ...row, file: `${row.file}\u0000docked`, copyOf: row.file, slot: -1, track: null })));
        compared = deps.compared();
        chosen = deps.chosen();
        geometry = new Map();
        stops = new Map();
        const read = had ? had.geometry : places.read(left), pictures = had ? had.pictures : copies(left, rows);
        for (const stop of ARRANGE_STOPS) placeStop(stop, stop === left && read ? read : (stop === 'tracks' ? places.read(stop) : null) ?? places.expected(stop, rows));
        const canvas = document.createElement('canvas'), context = canvas.getContext('2d');
        if (!context) return false;
        layer?.remove();
        canvas.className = TRAVEL_LAYER_CLASS;
        canvas.setAttribute('aria-hidden', 'true');
        (canvas as HTMLCanvasElement & { __arrangeTravel?: () => TravelState }).__arrangeTravel = inspect;
        document.body.append(canvas);
        layer = canvas;
        paint = context;
        readColours();
        position = from = to = stopIndex(left);
        sheets = rows.map(row => ({ row, at: position, from: position, lag: 0, drift: null, start: pictures.get(row.key) ?? null, startAt: position, given: null, gone: false, ready: null, drawn: null, alpha: 0 }));
        phase = 'travel';
        on = left;
        seen = true;
        under = 1;
        turned = null;
        last = null;
        tally = { frames: 0, gap: 0, draw: 0, drawn: 0, off: 0, offStep: 0 };
        for (const type of INTERRUPTS) window.addEventListener(type, interrupt, { capture: true, passive: true });
        return true;
    };
    const stop = (): void => {
        if (raf !== null) { window.cancelAnimationFrame(raf); raf = null; }
        for (const type of INTERRUPTS) window.removeEventListener(type, interrupt, { capture: true });
        const moving = phase !== 'idle';
        if (moving && !pending) deps.nearing?.(null);
        phase = 'idle';
        layer?.remove();
        layer = null;
        paint = null;
        sheets = [];
        stops = new Map();
        geometry = new Map();
        if (moving) { deps.moved(null); lookSoon(); }
    };

    /** Sheets that already gave way are laid anew where they are, for the way on from an arrangement just reached. */
    const again = (): boolean => {
        const drawn = seen || pictured(on) || wholeDrawn(), since = openedAt;
        stop();
        if (!start(deps.current(), null)) return false;
        seen = drawn;
        openedAt = since;
        return true;
    };
    const opened = (stopNow: ArrangeStop): void => {
        on = stopNow;
        known = stopNow;
        seen = false;
        openedAt = now();
        last = null;
        for (const sheet of sheets) { sheet.given = null; sheet.gone = false; sheet.ready = null; }
    };
    const openPending = (): void => {
        if (!pending) return;
        const { stop: next, open, timer } = pending;
        pending = null;
        window.clearTimeout(timer);
        opening = true;
        try { open(); } finally { opening = false; }
        deps.nearing?.(null);
        const there = deps.current();
        opened(there);
        // (An arrangement that did not open leaves the screen where it was: back there.)
        if (there !== next) set(there);
    };
    /** Sets the sheets off, from wherever each is, to an arrangement. */
    const set = (stopNow: ArrangeStop): void => {
        from = position;
        to = stopIndex(stopNow);
        elapsed = 0;
        time = travelTime(from, to);
        for (const sheet of sheets) sheet.from = sheet.at;
        phase = 'travel';
        turned = null;
        next();
    };
    const next = (): void => { if (raf === null && layer) raf = window.requestAnimationFrame(frame); };

    /** Whether the arrangement on screen shows each recording's picture in the place its sheet goes to. */
    const pictured = (stopNow: ArrangeStop): boolean => {
        const own = geometry.get(stopNow);
        return stopNow === 'tiles' || stopNow === 'tracks' || (own?.stop === 'table' && own.drawn) || (own?.stop === 'distribution' && own.pictured);
    };
    /** Whether a sheet's own picture (or its own word why there is none) is drawn under it. */
    const ownDrawn = (sheet: Sheet, holders: Map<string, HTMLElement>, waited: number): 'drawn' | 'waiting' | 'absent' => {
        const holder = holders.get(sheet.row.key) ?? holders.get(sheet.row.file);
        if (!holder) return 'absent';
        const drawn = drawnPicture(canvasOf(holder, sheet.row.channel));
        if (on === 'table' || on === 'distribution') return holder.classList.contains('is-drawn') ? 'drawn' : waited > WAIT_ROW_MS ? 'drawn' : 'waiting';
        const tile = holder.classList.contains('entry-tile');
        const note = holder.querySelector<HTMLElement>(tile ? '[data-tile-note]:not([hidden])' : '.track-row-says:not([hidden])')?.textContent?.trim() ?? '';
        if (drawn && !drawn.waiting && !(tile && note === '…')) return 'drawn';
        return note && note !== '…' && !drawn ? 'drawn' : 'waiting';
    };
    /** Whether an arrangement that shows no recording's picture has drawn what it does show. */
    const wholeDrawn = (): boolean => {
        const settled = (selector: string, not = ''): boolean => [...document.querySelectorAll<InspectedCanvas>(`${selector} canvas[data-figure]`)].some(canvas => {
            const figure = canvas.getClientRects().length && !(not && canvas.closest(not)) ? canvas.__figureInspect?.() : null;
            return !!figure && (!!figure.failure || (!figure.waiting && figure.lanes.some(lane => lane.range)));
        });
        const shown = (selector: string): boolean => [...document.querySelectorAll(selector)].some(element => element.getClientRects().length > 0 && !!element.textContent?.trim());
        if (on === 'trend') return shown('[data-trend-empty]') || settled('[data-trend-figure]');
        if (on === 'distribution') return shown('[data-entry-dist-empty]') || settled('[data-entry-dist-figure]');
        // The comparison is its lines; the picture of both over them, still being made, is waited for a moment only.
        if (on === 'compare') return settled('.track-stage', '[data-stage-stack-figure]') && (!document.querySelector('.track-stage-stack[data-stack="waiting"]:not([hidden])') || now() - arrivedAt > WAIT_ROW_MS);
        return true;
    };

    const frame = (): void => {
        raf = null;
        if (!layer || !paint) return;
        const at = now(), gap = last === null ? 0 : at - last;
        last = at;
        tally.gap = Math.max(tally.gap, gap);
        const step = Math.min(gap, STEP_MS);
        if (!pending && known !== null && !opening && deps.current() !== on) noticed();
        if (!layer) return;

        if (phase === 'travel') {
            elapsed += step;
            const whole = time.each + time.stagger;
            sheets.forEach((sheet, index) => { sheet.at = sheetPosition(sheet.from, to, elapsed, index, sheets.length, time); });
            position = lerp(from, to, ease(elapsed / whole));
            if (elapsed >= whole && !pending) arrive();
        } else if (phase === 'hand') {
            for (const sheet of sheets) { sheet.lag = Math.abs(sheet.lag) < 0.002 ? 0 : sheet.lag * Math.exp(-step / DRIFT_MS); sheet.at = clamp(position + sheet.lag, 0, ARRANGE_STOPS.length - 1); }
        }
        let made = 0;
        for (const sheet of sheets) {
            if (!sheet.drift) continue;
            const left = Math.exp(-step / DRIFT_MS), drift = sheet.drift;
            if (sheet.alpha > 0.05) made = Math.max(made, Math.hypot(drift.left, drift.top) * (1 - left));
            sheet.drift = Math.hypot(drift.left, drift.top) + Math.abs(drift.width) + Math.abs(drift.height) < 0.3 ? null : { left: drift.left * left, top: drift.top * left, width: drift.width * left, height: drift.height * left };
        }
        tally.offStep = Math.max(tally.offStep, made);
        if (!pending && !seen) {
            // The arrangement gone to is there: the sheets go to its own places from here on.
            const read = places.read(on);
            if (read) placeAnew(on, read, phase === 'arrive');
        }
        if (phase === 'arrive') giveWay(at);
        if (!layer) return;
        deps.moved(phase === 'arrive' ? null : position);
        const began = now();
        draw(at);
        const spent = now() - began;
        tally.frames += 1;
        tally.draw = Math.max(tally.draw, spent);
        tally.drawn += spent;
        // Held half-way with nothing to make up, the picture stands: no frame is needed until the hand moves.
        if (phase !== 'hand' || pending || sheets.some(sheet => sheet.lag || sheet.drift) || under !== weightNow(at)) next(); else last = null;
    };
    const arrive = (): void => {
        phase = 'arrive';
        position = to;
        for (const sheet of sheets) sheet.at = to;
        arrivedAt = now();
        // Back on the arrangement never left: it is drawn already.
        if (seen) stop();
    };
    /** Each sheet over a figure that is drawn goes, a little faded; the last one gone ends the motion. */
    const giveWay = (at: number): void => {
        const waited = at - arrivedAt, here = stops.get(stopIndex(on));
        {
            const byKey = (holders: readonly HTMLElement[]): Map<string, HTMLElement> => new Map(holders.map(holder => [holder.dataset.key ?? holder.dataset.filePath ?? '', holder] as const));
            const holders = byKey(holdersOfAll(on));
            const settled = at - openedAt > 250;
            for (const sheet of sheets) {
                const inDock = docked(sheet);
                if (sheet.gone || (!pictured(on) && !inDock)) continue;
                const own1 = geometry.get(on), place = here?.get(sheet.row.file), room = inDock && (own1?.stop === 'tracks' || own1?.stop === 'compare') ? own1.dock?.list.room : own1?.room;
                const away = !place || !room || place.picture.top > room.bottom || place.picture.top + place.picture.height < room.top;
                if (away) { sheet.gone = true; continue; }
                const own = inDock ? 'absent' : ownDrawn(sheet, holders, waited);
                const there = own === 'drawn' || (own === 'absent' && settled && (on !== 'tracks' || inDock)) || waited > WAIT_MS;
                // (A figure drawn and at once asked for anew, by a layout that comes to rest, has the sheet over it again.)
                if (!there) { sheet.ready = null; sheet.given = null; continue; }
                sheet.ready ??= at;
                if (sheet.given === null && at - sheet.ready >= STANDS_MS) sheet.given = at;
            }
        }
        if (!pictured(on) && turned === null && (wholeDrawn() || waited > WAIT_MS)) {
            turned = at;
            for (const sheet of sheets) if (!docked(sheet)) sheet.given = at;
        }
        const into = intoOverlay();
        for (const sheet of sheets) if (!sheet.gone && sheet.given !== null && at - sheet.given >= givesWayIn(sheet, into)) sheet.gone = true;
        if (sheets.every(sheet => sheet.gone)) stop();
    };
    /** Into the overlay the two go more slowly: the heights that agree are seen to fade. */
    const givesWayIn = (sheet: Sheet, into: boolean): number => (into && !docked(sheet) ? INTO_OVERLAY_MS : GIVE_WAY_MS);
    const intoOverlay = (): boolean => on === 'compare' && !!document.querySelector('.track-stage-stack[data-stack="drawn"]:not([hidden])');
    const docked = (sheet: Sheet): boolean => (stops.get(stopIndex(on))?.get(sheet.row.file)?.docked ?? 0) > 0;
    const holdersOfAll = (stopNow: ArrangeStop): HTMLElement[] => (stopNow === 'table' ? [...document.querySelectorAll<HTMLElement>('.entry-screen.is-max .entry-thumb')] : stopNow === 'distribution' ? [...document.querySelectorAll<HTMLElement>('.entry-screen.is-max .entry-dist-picture')] : holdersOf(stopNow));

    // ---- the drawing
    /** How far a sheet is on its way into Compare, from the arrangement on either side of it (1 = there). */
    const inCompare = (sheet: Sheet): number => clamp(1 - Math.abs(sheet.at - stopIndex('compare')), 0, 1);
    /** How much of the arrangement on screen shows through under the sheets. */
    const weightNow = (at: number): number => {
        const near = stopWeight(position, stopIndex(on));
        if (pending) return near * clamp(1 - (at - pending.since) / (LEAVE_MS * Math.max(0.01, pending.shown)), 0, 1);
        return seen ? near : Math.min(near, smooth((at - openedAt) / SHOW_MS));
    };
    const texts = new Map<string, string>();
    const fitted = (context: CanvasRenderingContext2D, text: string, width: number): string => {
        if (width < 8 || !text) return '';
        const key = `${text}|${Math.round(width / 4)}`, cached = texts.get(key);
        if (cached !== undefined) return cached;
        let cut = text;
        if (context.measureText(text).width > width) {
            let low = 0, high = text.length;
            while (low < high) { const middle = (low + high + 1) >> 1; if (context.measureText(`${text.slice(0, middle)}…`).width <= width) low = middle; else high = middle - 1; }
            cut = low ? `${text.slice(0, low)}…` : '';
        }
        if (texts.size > 2000) texts.clear();
        texts.set(key, cut);
        return cut;
    };
    const draw = (at: number): void => {
        if (!layer || !paint) return;
        const context = paint, ratio = Math.min(2, window.devicePixelRatio || 1);
        const width = window.innerWidth, foot = Math.round(places.bottom());
        if (layer.width !== Math.round(width * ratio) || layer.height !== Math.round(foot * ratio)) {
            layer.width = Math.round(width * ratio);
            layer.height = Math.round(foot * ratio);
            layer.style.width = `${width}px`;
            layer.style.height = `${foot}px`;
        }
        context.setTransform(ratio, 0, 0, ratio, 0, 0);
        context.globalAlpha = 1;
        context.clearRect(0, 0, width, foot);
        under = weightNow(at);
        const top = places.top(on), onIndex = stopIndex(on), tint = stopWeight(position, stopIndex('distribution'));
        /** The page itself, over what the arrangement on screen no longer shows (`alpha`), in its own colour. */
        const page = (left: number, y: number, w: number, h: number, alpha: number): void => {
            context.globalAlpha = alpha;
            context.fillStyle = colours.page;
            context.fillRect(left, y, w, h);
            if (tint > 0) { context.globalAlpha = alpha * tint; context.fillStyle = colours.panel; context.fillRect(left, y, w, h); }
        };
        if (under < 1) page(0, top, width, foot - top, 1 - under);

        // At rest the recordings are cut where the arrangement's own list or panel ends; on their way they have the whole page under the row of conditions.
        const own = geometry.get(on)?.room ?? { top, bottom: foot }, away = smooth(Math.abs(position - onIndex) / 0.3);
        const room = { top: lerp(Math.max(top, own.top), top, away), bottom: lerp(own.bottom, foot, away) };
        context.save();
        context.beginPath();
        context.rect(0, room.top, width, Math.max(0, room.bottom - room.top));
        context.clip();
        context.font = `12px ${colours.font}`;
        context.textBaseline = 'middle';
        ARRANGE_STOPS.forEach((stop, index) => {
            const weight = stopWeight(position, index) * (index === onIndex ? 1 - under / Math.max(0.001, stopWeight(position, index)) : 1);
            if (weight > 0.01) marks(context, stop, weight, room, width);
        });

        const pair = comparedPair(rows, compared), pictureUnder = pictured(on) && under > 0;
        const items: Array<{ sheet: Sheet; place: Place; box: Box; alpha: number; order: number }> = [];
        const into = intoOverlay();
        for (const sheet of sheets) {
            sheet.drawn = null;
            sheet.alpha = 0;
            if (sheet.gone) continue;
            const place = placeAt(stops, sheet.row.file, sheet.at);
            if (!place) continue;
            let alpha = place.shown, box = place.picture;
            const drift = sheet.drift;
            if (drift) box = { left: box.left + drift.left, top: box.top + drift.top, width: Math.max(1, box.width + drift.width), height: Math.max(1, box.height + drift.height) };
            // Over an arrangement that shows a recording as something else (a dot, a curve, a column) the sheet comes out of that and goes into it.
            const giving = sheet.given === null ? 1 : 1 - smooth((at - sheet.given) / givesWayIn(sheet, into));
            // (Pressed away from, the arrangement fades before the sheet is off its place: the sheet comes as it goes.)
            // (So are the docked table's rows, which have no room for a picture.)
            const here = geometry.get(on), list = place.docked >= 0.5 && (here?.stop === 'tracks' || here?.stop === 'compare') ? here.dock?.list : null;
            const bare = place.docked >= 0.5 ? !!list && !list.drawn : !pictured(on);
            const near = bare && seen ? Math.max(smooth(Math.abs(sheet.at - onIndex) / TURN), 1 - under) : giving;
            alpha *= near;
            const dot = here?.stop === 'distribution' ? here.dots.get(sheet.row.key) ?? here.dots.get(sheet.row.file) : undefined;
            if (dot && !pictured(on) && near < 1) box = boxBetween({ left: dot.x - 3, top: dot.y - 3, width: 6, height: 6 }, box, near);
            if (alpha <= 0.004 || box.top > room.bottom || box.top + box.height + WORDS_HEIGHT < room.top || box.left > width || box.left + box.width < 0) continue;
            const over = inCompare(sheet);
            items.push({ sheet, place, box, alpha, order: (sheet.row.file === chosen ? 2 : 0) + (sheet.row.slot >= 0 ? 1 : 0) + (over > 0 && sheet.row.file === pair.over ? 4 * over : 0) });
        }
        // The arrangement's own picture under a sheet on its way is not shown twice.
        if (pictureUnder) {
            for (const item of items) {
                const mine = item.sheet.given === null ? stops.get(onIndex)?.get(item.sheet.row.file)?.picture : null;
                if (mine) page(mine.left - 1, mine.top - 1, mine.width + 2, mine.height + 2, 1);
            }
        }
        // The two compared turn into the picture of them laid over one another, where it was drawn before.
        const laidOver = overlay && deps.overlaid() && overlay.of === pairName(pair) ? overlay.image : null;
        const turnedInto = (sheet: Sheet): number => (laidOver && (sheet.row.file === pair.base || sheet.row.file === pair.over) ? smooth(inCompare(sheet)) : 0);
        items.sort((a, b) => a.order - b.order);
        laid = items.map(item => item.sheet);
        for (const { sheet, place, box, alpha } of items) {
            const over = sheet.row.file === pair.over ? inCompare(sheet) * 0.5 : 0;
            // (Into the docked list a sheet goes under its edge, as the list's own rows do.)
            const cut = place.docked > 0.02 ? dockCut(place.docked, room, width) : null;
            if (cut) { context.save(); context.beginPath(); context.rect(cut.left, cut.top, cut.width, cut.height); context.clip(); }
            words(context, sheet, place, box, alpha, page);
            const into = turnedInto(sheet);
            drawSheet(context, sheet, box, alpha * (1 - over) * (1 - into));
            if (laidOver && into > 0 && sheet.row.file === pair.over) {
                context.globalAlpha = into * (sheet.given === null ? 1 : alpha);
                context.drawImage(laidOver, box.left, box.top, box.width, box.height);
                context.globalAlpha = alpha;
                context.strokeStyle = colours.line; context.lineWidth = 1;
                context.strokeRect(box.left - 0.5, box.top - 0.5, box.width + 1, box.height + 1);
            }
            if (cut) context.restore();
            sheet.drawn = box;
            sheet.alpha = alpha;
        }
        context.restore();
        context.globalAlpha = 1;
    };
    /** The part of the page a sheet on its way into the docked list is drawn in: the whole room at first, the list's own at its end. */
    const dockCut = (docked: number, room: { top: number; bottom: number }, width: number): Box | null => {
        const dock = [geometry.get('tracks'), geometry.get('compare')].map(own => (own?.stop === 'tracks' || own?.stop === 'compare' ? own.dock : null)).find(Boolean);
        if (!dock) return null;
        const list = dock.list.room;
        return boxBetween({ left: 0, top: room.top, width, height: room.bottom - room.top }, { left: dock.frame.left, top: list.top, width: dock.frame.width, height: Math.max(0, list.bottom - list.top) }, docked);
    };
    const drawSheet = (context: CanvasRenderingContext2D, sheet: Sheet, box: Box, alpha: number): void => {
        const start = sheet.start, best = start ? kept.get(sheet.row.key)?.image ?? null : keptOf(sheet.row);
        context.globalAlpha = alpha;
        if (!best && !start) { context.fillStyle = colours.panel; context.fillRect(box.left, box.top, box.width, box.height); }
        // The picture it had on screen turns into the best one kept, where that one is finer.
        const finer = !!best && (!start || best.width * best.height > start.width * start.height * 1.2);
        const first = start ? (finer ? 1 - smooth(Math.abs(sheet.at - sheet.startAt) / 0.5) : 1) : 0;
        context.imageSmoothingEnabled = true;
        if (best && first < 1) context.drawImage(best, box.left, box.top, box.width, box.height);
        if (start && first > 0) { context.globalAlpha = alpha * first; context.drawImage(start, box.left, box.top, box.width, box.height); context.globalAlpha = alpha; }
        if (box.width < 5) return;
        context.lineWidth = 1;
        context.strokeStyle = colours.line;
        context.strokeRect(box.left - 0.5, box.top - 0.5, box.width + 1, box.height + 1);
        // On its way (and among others on the value axis) a role's sheet, and the one chosen, are told by their edge.
        const marked = Math.max(smooth(Math.abs(sheet.at - Math.round(sheet.at)) / 0.15), VALUE_AXES.includes(ARRANGE_STOPS[Math.round(sheet.at)]) ? 1 : 0);
        const role = sheet.row.slot >= 0 ? ROLE_COLORS[sheet.row.slot] : undefined;
        if (marked <= 0 || (!role && sheet.row.file !== chosen)) return;
        context.globalAlpha = alpha * marked;
        if (sheet.row.file === chosen) { context.strokeStyle = colours.text; context.lineWidth = 2; context.strokeRect(box.left - 1, box.top - 1, box.width + 2, box.height + 2); }
        if (role) { context.strokeStyle = role; context.lineWidth = 2; const out = sheet.row.file === chosen ? 3 : 1; context.strokeRect(box.left - out, box.top - out, box.width + 2 * out, box.height + 2 * out); }
    };
    /** A sheet's name and value, as the table writes them, on a line under its picture. */
    const words = (context: CanvasRenderingContext2D, sheet: Sheet, place: Place, box: Box, alpha: number, page: (left: number, top: number, width: number, height: number, alpha: number) => void): void => {
        // (Near the arrangement on screen its own words show through.)
        const own = under * smooth(1 - Math.abs(sheet.at - stopIndex(on)) * 4);
        const said = place.said * alpha * (1 - own) * smooth((box.width - 40) / 40);
        if (said <= 0.01) return;
        const right = box.left + box.width, top = box.top + box.height, y = top + WORDS_HEIGHT / 2;
        let left = box.left + box.width * place.wordsFrom + 2;
        if (place.wordsFrom < 0.01) page(box.left - 1, top, box.width + 2, WORDS_HEIGHT, said);
        context.globalAlpha = said;
        const slot = sheet.row.copyOf === undefined ? sheet.row.slot : rows.find(row => row.file === sheet.row.copyOf)?.slot ?? -1, role = slot >= 0 ? ROLE_COLORS[slot] : undefined;
        if (role) {
            context.strokeStyle = role; context.lineWidth = 1.5; context.strokeRect(left + 0.5, y - 7, 13, 14);
            context.fillStyle = role; context.textAlign = 'center'; context.fillText(`${slot}`, left + 7, y + 0.5);
            left += 18;
        }
        // The value at the right end of the sheet, or (two sheets in one place) after the name.
        const value = sheet.row.value, valueWide = value ? context.measureText(value).width + 6 : 0, room = right - left - 2;
        const withValue = valueWide > 0 && room - valueWide > 36;
        const name = fitted(context, sheet.row.name, room - (withValue ? valueWide : 0));
        context.textAlign = 'left';
        context.fillStyle = colours.text;
        context.fillText(name, left, y);
        if (!withValue) return;
        context.fillStyle = colours.muted;
        const together = place.docked < 0.5 && stops.get(stopIndex('compare'))?.has(sheet.row.file) ? inCompare(sheet) : 0;
        context.fillText(value, lerp(right - 2 - valueWide + 6, left + context.measureText(name).width + 8, together), y);
    };
    /** What an arrangement passed over is known by: its rows' rules with their names and values, its frames. No axis and no number of its own. */
    const marks = (context: CanvasRenderingContext2D, stop: ArrangeStop, weight: number, marked: { top: number; bottom: number }, width: number): void => {
        const own = geometry.get(stop);
        if (!own) return;
        context.globalAlpha = weight;
        context.lineWidth = 1;
        context.strokeStyle = colours.line;
        // An arrangement with a place for none of them says why, as it would itself.
        if (![...stops.get(stopIndex(stop))?.values() ?? []].some(place => place.docked === 0)) {
            context.fillStyle = colours.muted; context.textAlign = 'center';
            context.fillText(deps.nowhere(stop), width / 2, marked.top + 40);
            return;
        }
        // The panel docked beside the tracks: its edge, and the rules of its rows.
        const dock = own.stop === 'tracks' || own.stop === 'compare' ? own.dock : null;
        if (dock) {
            const { frame, list } = dock;
            context.beginPath();
            context.moveTo(Math.round(frame.left + frame.width) + 0.5, Math.max(marked.top, frame.top)); context.lineTo(Math.round(frame.left + frame.width) + 0.5, marked.bottom);
            context.moveTo(frame.left, Math.round(list.room.top) - 0.5); context.lineTo(frame.left + frame.width, Math.round(list.room.top) - 0.5);
            context.stroke();
        }
        const table = own.stop === 'table' ? own : dock?.list ?? null;
        if (table) {
            const own = table, room = dock ? table.room : marked;
            for (const row of rows) {
                if (row.line === null || row.copyOf !== undefined) continue;
                const top = own.first + row.line * own.rowHeight;
                if (top + own.rowHeight > room.bottom + (dock ? 1 : own.rowHeight) || top < room.top - (dock ? 1 : own.rowHeight)) continue;
                context.beginPath(); context.moveTo(dock?.frame.left ?? 0, Math.round(top + own.rowHeight) - 0.5); context.lineTo(Math.min(width, own.right + 8), Math.round(top + own.rowHeight) - 0.5); context.stroke();
                context.fillStyle = colours.text; context.textAlign = 'left';
                context.fillText(fitted(context, row.name, Math.min(260, own.right - own.name - 80)), own.name, top + own.rowHeight / 2);
                context.textAlign = 'right'; context.fillText(row.value, own.right, top + own.rowHeight / 2);
            }
            if (!dock) return;
        }
        // The value a role's recording stands at, in the role's colour, as the distribution marks it.
        if (own.stop === 'distribution') {
            for (const row of rows) {
                const lane = row.slot >= 0 && row.number !== null ? own.lanes.find(item => item.group === row.group && item.values[1] > item.values[0]) : undefined;
                if (!lane || row.number === null) continue;
                const x = lane.frame.left + (row.number - lane.values[0]) / (lane.values[1] - lane.values[0]) * lane.frame.width;
                context.strokeStyle = ROLE_COLORS[row.slot]; context.lineWidth = 2;
                context.beginPath(); context.moveTo(x, lane.frame.top); context.lineTo(x, lane.frame.top + lane.frame.height); context.stroke();
            }
            context.strokeStyle = colours.line; context.lineWidth = 1;
        }
        const frames = own.stop === 'distribution' ? own.lanes.map(lane => lane.frame) : own.stop === 'trend' ? [own.plot] : own.stop === 'compare' ? [own.plot, ...(own.lines ? [own.lines] : [])] : own.stop === 'tracks' ? [...own.rows.values()] : [];
        for (const box of frames) if (box.width > 0) context.strokeRect(Math.round(box.left) - 0.5, Math.round(box.top) - 0.5, Math.round(box.width) + 1, Math.round(box.height) + 1);
    };

    const finish = (): void => {
        if (phase === 'idle' || phase === 'hand') return;
        openPending();
        if (phase !== 'travel') return;
        elapsed = time.each + time.stagger;
        for (const sheet of sheets) { sheet.drift = null; sheet.lag = 0; }
        arrive();
        if (layer) { const read = places.read(on); if (read) placeAnew(on, read, true); openedAt = -SHOW_MS; giveWay(now()); for (const sheet of sheets) if (sheet.given !== null) sheet.gone = true; }
        if (layer && sheets.every(sheet => sheet.gone)) stop();
        if (layer) { deps.moved(null); draw(now()); next(); }
    };

    const noticed = (): void => {
        if (opening || pending) return;
        const there = deps.current();
        if (known === null) { known = there; lookSoon(); return; }
        if (there === known) { if (phase === 'idle') lookSoon(); return; }
        const left = known;
        known = there;
        if (phase !== 'idle') { opened(there); if (phase !== 'hand') set(there); return; }
        const had = before;
        before = null;
        if (!had || had.stop !== left || now() - had.when > FRESH_MS || !drawable() || !start(left, had)) { lookSoon(); return; }
        opened(there);
        set(there);
        under = 0;
        draw(now());
    };
    /** Remembers the arrangement on screen as a key or a press may be about to change it. */
    const remember = (event: Event): void => {
        if (phase !== 'idle' || deps.steers(event) || !drawable()) return;
        if (event.type === 'keydown' ? !['Enter', 'Escape'].includes((event as KeyboardEvent).key) : !(event.target as Element | null)?.closest?.('button, .entry-bar')) return;
        if ((event as KeyboardEvent).repeat) return;
        const stopNow = deps.current();
        rows = deps.rows();
        const mine = { when: now(), stop: stopNow, geometry: places.read(stopNow), pictures: copies(stopNow, rows) };
        before = mine;
        window.setTimeout(() => { if (before === mine) before = null; }, FRESH_MS);
    };
    const leaveKeys = keys.add({ layer: 'help', keydown(event) { if (phase === 'idle') remember(event); else interrupt(event); return false; } });
    window.addEventListener('pointerdown', remember, true);
    window.addEventListener('scroll', lookSoon, { capture: true, passive: true });

    const inspect = (): TravelState => ({
        phase, position, on, goal: pending?.stop ?? null, under, kept: kept.size,
        sheets: (layer ? laid : []).flatMap(sheet => (sheet.drawn ? [{ file: sheet.row.file, at: sheet.at, box: sheet.drawn, alpha: sheet.alpha, pictured: !!sheet.start || !!keptOf(sheet.row) }] : [])),
        frames: tally.frames, longestGap: tally.gap, longestDraw: tally.draw, meanDraw: tally.frames ? tally.drawn / tally.frames : 0, off: tally.off, offStep: tally.offStep,
    });

    return {
        drag(place) {
            if (!drawable()) return;
            if (phase === 'arrive' ? !again() : phase === 'idle' && !start(deps.current(), null)) return;
            if (pending) { window.clearTimeout(pending.timer); pending = null; }
            const target = clamp(place, 0, ARRANGE_STOPS.length - 1);
            // A mark taken up far from where it stood is a leap of the hand: the sheets come after it, quickly.
            for (const sheet of sheets) { const behind = sheet.at - target; sheet.lag = phase === 'hand' ? sheet.lag : Math.abs(behind) > 0.3 ? behind : 0; }
            if (phase === 'hand' && Math.abs(target - position) > 1.2) for (const sheet of sheets) sheet.lag = sheet.at - target;
            phase = 'hand';
            position = target;
            deps.nearing?.(ARRANGE_STOPS[Math.round(target)]);
            next();
        },
        go(stopNow, open) {
            // (Kept until the arrangement is open: the row does not go back between.)
            if (phase !== 'hand' || stopNow === deps.current()) deps.nearing?.(null);
            const there = deps.current();
            // A stop pressed before is given up, also where the way is not drawn: it would open over this one.
            if (pending) { window.clearTimeout(pending.timer); pending = null; }
            if (phase === 'arrive' && stopNow !== there && drawable()) again();
            if (!drawable() || (phase === 'idle' && (stopNow === there || !start(there, null)))) {
                stop();
                if (stopNow !== there) { opening = true; try { open(); } finally { opening = false; } }
                known = deps.current();
                lookSoon();
                return;
            }
            if (stopNow !== there) {
                const shown = clamp(weightNow(now()), 0, 1);
                pending = { stop: stopNow, open, since: now(), shown, timer: window.setTimeout(openPending, LEAVE_MS * shown) };
                if (shown < 0.02) openPending();
            }
            if (phase === 'idle' || layer) set(pending ? stopNow : deps.current());
            draw(now());
        },
        goal: () => pending?.stop ?? null,
        noticed,
        has: key => { const own = kept.get(key)?.image; return !drawable() || (!!own && own.width * own.height >= KEPT_PICTURES.fine); },
        give(key, canvas) {
            const image = document.createElement('canvas'), edge = Math.round(canvas.width / Math.max(1, parseFloat(canvas.style.width) || canvas.width));
            image.width = Math.max(1, canvas.width - 2 * edge);
            image.height = Math.max(1, canvas.height - 2 * edge);
            const own = image.getContext('2d');
            if (!own || canvas.width < 3) return;
            own.drawImage(canvas, edge, edge, image.width, image.height, 0, 0, image.width, image.height);
            put(key, image, 'given');
        },
        forget() { kept.clear(); overlay = null; before = null; },
        finish,
        inspect,
        dispose() {
            if (pending) { window.clearTimeout(pending.timer); pending = null; }
            stop();
            if (looking !== undefined) window.clearTimeout(looking);
            leaveKeys();
            window.removeEventListener('pointerdown', remember, true);
            window.removeEventListener('scroll', lookSoon, { capture: true });
        },
    };
}
