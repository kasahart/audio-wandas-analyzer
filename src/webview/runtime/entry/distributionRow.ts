/**
 * The row of recordings under the distribution (R4): where their pictures cannot stand at their values, they are
 * leafed through like the covers of records, in the order of the value, one group at a time. The recording chosen is
 * in the middle, large; its neighbours stand beside it, smaller. A line on the distribution marks the chosen one's
 * value, short ticks its neighbours'.
 *
 * It owns which recording is in the middle and how the row moves there. Where a value lies on the distribution is the
 * figure service's (`place`), the pictures are the tile panel's (`pictures`), and what a choice does (the table's
 * row, the sound) is the screen's.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { uiNumber } from '../../../shared/utils/format';

/** A recording of the row: its table row, and the value it is ordered by. */
export interface LeafItem { key: string; value: number }
/** A group of the distribution, its recordings in the order of the value (leafOrder). */
export interface LeafGroup { name: string; label: string; items: readonly LeafItem[] }
/** Where a recording's value lies on the distribution's canvas (CSS px): across, and its group's lane up and down. */
export interface LeafPlace { x: number; top: number; bottom: number }

/** The order of the row: by the value, and among equal ones by the row's key, as the figure service orders them. */
export const leafOrder = (items: readonly LeafItem[]): LeafItem[] => [...items].sort((a, b) => a.value - b.value || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

/** The recording nearest to a value, by its place in the order: of several with one value the first (the rest follow it); -1: there are none. */
export function nearestLeaf(items: readonly LeafItem[], value: number): number {
    let low = 0, high = items.length;
    while (low < high) { const middle = (low + high) >> 1; if (items[middle].value < value) low = middle + 1; else high = middle; }
    if (low === 0) return items.length ? 0 : -1;
    if (low < items.length && items[low].value - value <= value - items[low - 1].value) return low;
    const near = items[low - 1].value;
    low -= 1;
    while (low > 0 && items[low - 1].value === near) low -= 1;
    return low;
}

/** A neighbour's size beside the middle one's; the room between two pictures (CSS px). */
const SMALL = 0.62, GAP = 10;
/** The middle picture's most width and height (CSS px), its parts of the row's width, and its least height. */
const PICTURE = { width: 340, height: 230, across: 0.56, up: 0.4, least: 72 } as const;
/** What stands around the pictures (CSS px): the line from the distribution, the room over and under them, the words. */
const LINK = 20, PAD = 8, WORDS = 44;
/** The part of the room the pictures take at most, so that the distribution over them stays readable. */
const PART = 0.55;

export interface LeafSize { width: number; height: number; /** From one neighbour's middle to the next one's. */ pitch: number; /** The row's whole height. */ whole: number }

/** The row's sizes in a row `width` wide, where it and the distribution have `room` (CSS px) together. */
export function leafSize(width: number, room: number): LeafSize {
    const around = LINK + 2 * PAD + WORDS;
    const most = Math.min(PICTURE.height, width * PICTURE.up, (room - around) * PART);
    const height = Math.round(Math.max(PICTURE.least, most));
    const picture = Math.round(Math.min(PICTURE.width, width * PICTURE.across, height * 1.6));
    return { width: picture, height, pitch: picture * SMALL + GAP, whole: height + around };
}

/** Where the picture `away` places from the middle stands: its middle from the row's (CSS px), and its size beside the middle one's. */
export function leafAt(away: number, size: LeafSize): { x: number; scale: number } {
    const near = Math.max(-1, Math.min(1, away)), first = (size.width + size.width * SMALL) / 2 + GAP;
    return { x: near * first + (away - near) * size.pitch, scale: 1 - (1 - SMALL) * Math.abs(near) };
}

/** How many recordings are wholly in view in a row `width` wide with one in the middle: what the buttons at its ends move by. */
export function leafPage(width: number, size: LeafSize): number {
    let beside = 0;
    while (leafAt(beside + 1, size).x + size.width * SMALL / 2 <= width / 2) beside += 1;
    return 2 * beside + 1;
}

/** How quickly the row comes to rest (ms), how near its place it is there, and the most pictures passed on the way to a far one. */
const GLIDE_MS = 85, THERE = 0.01, PASSED = 6;
/** A row that does not slide rests this long before the recording it stands at is taken as chosen (ms). */
const STILL_MS = 250;
/** A press let go this near where it began is no flick (CSS px); how long a flick carries on (ms); a turn of the wheel for one recording. */
const SLACK_PX = 6, FLICK_MS = 260, FLICK_FRESH_MS = 80, WHEEL_STEP = 60, WHEEL_MOST = 4, LINE_PX = 30;

export interface DistributionRowDeps {
    document: Document;
    window: Pick<Window, 'setTimeout' | 'clearTimeout' | 'requestAnimationFrame'> & { performance: Pick<Performance, 'now'> };
    /** The row's place under the distribution (entryTableHtml.ts). */
    host: HTMLElement;
    /** The distribution's own box: the chosen value's line is drawn over its canvas. */
    plot: HTMLElement;
    strings: UiStrings;
    nameOf(key: string): string;
    /** A recording's value as the table writes it, with its name. */
    valueOf(item: LeafItem): string;
    /** The colour of the role it has; undefined: none. */
    colourOf(key: string): string | undefined;
    /** Where its value lies on the distribution now; null: not in view. */
    place(key: string): LeafPlace | null;
    /** The recordings in view, the middle one first, each with the element its picture goes in. */
    pictures(items: ReadonlyArray<{ row: string; host: HTMLElement; size: { width: number; height: number } }>): void;
    /** Whether a value on the distribution lies outside the range the table is narrowed to: none of these is there. */
    outside(value: number): boolean;
    /** The person went where the filter leaves no recording: the row, the choice and the sound stay as they were; or to one again (false). */
    refused(now: boolean): void;
    /** The row leaves the recording it stood at. */
    left(): void;
    /** The row stands at a recording the person went to (`next`: it follows one whose sound ended). */
    chosen(key: string, next: boolean): void;
    /** The middle picture pressed, at this part (0–1) of its recording's time. */
    pressed(key: string, part: number): void;
}

export interface DistributionRow {
    /** Shows the groups' recordings in `size`; `chosen`: the recording chosen in the table, to which the row goes when it is another than before. */
    show(groups: readonly LeafGroup[], chosen: string | null, size: LeafSize): void;
    hide(): void;
    shown(): boolean;
    /** The recording in the middle, or the one the row is on its way to. */
    at(): string | null;
    /** To the recording nearest to a value in a group, or to `row`, where the filter leaves one (#1563); `done`: the pointer was let go there. The answer takes a click back. */
    toValue(group: string, value: number | null, row: string | undefined, done: boolean): () => void;
    /** To a recording; `tells`: it is then the one chosen, as one the person went to. */
    toRow(key: string, tells?: boolean): boolean;
    step(by: number, next?: boolean): void;
    /** By as many recordings as are wholly in view. */
    page(to: -1 | 1): void;
    /** The distribution was drawn, zoomed or scrolled: the marks on it are placed again. */
    marks(): void;
    /** What sounds: the recording's row and the part (0–1) of its time; null: none of these. */
    sounding(now: { key: string; part: number } | null): void;
    dispose(): void;
}

export function createDistributionRow(deps: DistributionRowDeps): DistributionRow {
    const { document, window, host, plot, strings } = deps;
    const part = <T extends Element>(name: string): T => host.querySelector<T>(`[data-leaf-${name}]`) as T;
    const tray = part<HTMLElement>('tray'), back = part<HTMLButtonElement>('back'), on = part<HTMLButtonElement>('on');
    const title = part<HTMLElement>('name'), words = part<HTMLElement>('words'), link = part<SVGSVGElement>('link'), path = link.querySelector('path') as SVGPathElement;
    const over = document.createElement('div');
    over.className = 'entry-leaf-marks';
    over.setAttribute('aria-hidden', 'true');
    const line = document.createElement('i');
    line.className = 'is-chosen';

    let groups: readonly LeafGroup[] = [];
    let group = 0;
    /** Where the row stands (a place in the order, between two while it moves), and where it goes. */
    let position = 0, goal = 0;
    let size: LeafSize = leafSize(0, 0);
    let isShown = false;
    /** The pointer holds the row, or goes along the distribution: it is not let go yet. */
    let held = false;
    /** Where the row stood as a drag across the distribution began: a drag given up goes back there. */
    let begun: string | null = null;
    /** Which way under way is the last one (a frame of one before it moves nothing). */
    let way = 0;
    let rest: number | undefined;
    /** The table's row the row last followed, and the recording it last told as chosen. */
    let followed: string | null = null;
    const cards = new Map<string, { card: HTMLElement; picture: HTMLElement; time: HTMLElement }>();
    let handed = '';

    const items = (): readonly LeafItem[] => groups[group]?.items ?? [];
    const clamp = (place: number): number => Math.max(0, Math.min(items().length - 1, place));
    const middle = (): number => clamp(Math.round(position));
    const still = (): boolean => !!document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const indexOf = (key: string): { group: number; index: number } | null => {
        for (const [at, one] of groups.entries()) { const index = one.items.findIndex(item => item.key === key); if (index >= 0) return { group: at, index }; }
        return null;
    };

    const say = (): void => {
        const all = items(), index = middle(), item = all[index];
        if (!item) return;
        let first = index, last = index;
        while (first > 0 && all[first - 1].value === item.value) first -= 1;
        while (last < all.length - 1 && all[last + 1].value === item.value) last += 1;
        const fill = (text: string, at: number, n: number): string => text.replace('{at}', uiNumber(at, strings.uiLocale)).replace('{n}', uiNumber(n, strings.uiLocale));
        const place = fill(strings.leafPlace, index + 1, all.length).replace('{group}', () => groups[group].label);
        const text = [deps.valueOf(item), place, ...(last > first ? [fill(strings.leafSame, index - first + 1, last - first + 1)] : [])].join(strings.leafJoin);
        const name = deps.nameOf(item.key);
        if (title.textContent !== name) title.textContent = name;
        if (words.textContent !== text) words.textContent = text;
    };

    const marks = (): void => {
        if (!isShown) return;
        const all = items(), chosen = all[middle()], at = chosen ? deps.place(chosen.key) : null;
        const beside = [...cards.keys()].flatMap(key => { const found = key === chosen?.key ? null : deps.place(key); return found ? [found] : []; });
        const put = (element: HTMLElement, place: LeafPlace, top: number): void => { element.style.left = `${place.x}px`; element.style.top = `${top}px`; element.style.height = `${place.bottom - top}px`; };
        while (over.children.length - 1 > beside.length) over.firstElementChild?.remove();
        while (over.children.length - 1 < beside.length) over.prepend(document.createElement('i'));
        beside.forEach((place, index) => put(over.children[index] as HTMLElement, place, Math.max(place.top, place.bottom - 12)));
        line.hidden = !at;
        if (at) put(line, at, at.top);
        path.toggleAttribute('hidden', !at);
        if (at) path.setAttribute('d', `M${plot.offsetLeft + at.x - host.offsetLeft} 0L${host.clientWidth / 2} ${LINK}`);
    };

    /** No recording lies in the range picked: the row keeps its room and shows none. */
    const clear = (): void => {
        for (const one of cards.values()) one.card.remove();
        cards.clear();
        title.textContent = words.textContent = '';
        back.hidden = on.hidden = true;
        // (What the table chose is looked up again once the range holds recordings.)
        followed = null;
        marks();
        if (handed === '') return;
        handed = '';
        deps.pictures([]);
    };

    const lay = (): void => {
        const all = items(), width = tray.clientWidth, chosen = all[middle()]?.key;
        if (!all.length) { clear(); return; }
        const seen = new Map<string, number>();
        for (let index = Math.max(0, Math.floor(position)); index >= 0 && inView(index); index--) seen.set(all[index].key, index);
        for (let index = Math.floor(position) + 1; index < all.length && inView(index); index++) seen.set(all[index].key, index);
        function inView(index: number): boolean { const at = leafAt(index - position, size); return Math.abs(at.x) - size.width * at.scale / 2 < width / 2; }
        for (const [key, one] of [...cards]) if (!seen.has(key)) { one.card.remove(); cards.delete(key); }
        for (const [key, index] of seen) {
            let one = cards.get(key);
            if (!one) {
                const card = document.createElement('div'), picture = document.createElement('div'), time = document.createElement('i');
                card.className = 'entry-leaf';
                card.dataset.key = key;
                card.dataset.name = deps.nameOf(key);
                picture.className = 'entry-leaf-picture';
                time.hidden = true;
                card.append(picture, time);
                one = { card, picture, time };
                cards.set(key, one);
                tray.append(card);
            }
            const { card } = one, at = leafAt(index - position, size), colour = deps.colourOf(key);
            card.style.width = `${size.width}px`;
            card.style.height = `${size.height}px`;
            card.style.marginLeft = `${-size.width / 2}px`;
            card.style.transform = `translateX(${at.x}px) scale(${at.scale})`;
            card.classList.toggle('is-chosen', key === chosen);
            card.classList.toggle('has-role', !!colour);
            if (colour) card.style.setProperty('--role', colour); else card.style.removeProperty('--role');
        }
        back.hidden = middle() === 0;
        on.hidden = middle() >= all.length - 1;
        say();
        marks();
        const now = [size.width, size.height, ...[...seen.keys()].sort()].join('\n');
        if (now === handed) return;
        handed = now;
        deps.pictures([...seen].sort(([, a], [, b]) => Math.abs(a - goal) - Math.abs(b - goal)).map(([key]) => ({ row: key, host: cards.get(key)?.picture as HTMLElement, size: { width: size.width, height: size.height } })));
    };

    const stopMoving = (): void => {
        way += 1;
        if (rest !== undefined) window.clearTimeout(rest);
        rest = undefined;
    };
    /** Goes to a place in the order; `tells`: what is done once it stands there. */
    const glide = (to: number, tells?: () => void): void => {
        stopMoving();
        const from = items()[middle()]?.key;
        goal = clamp(Math.round(to));
        if (items()[goal]?.key !== from) deps.left();
        if (still()) {
            position = goal;
            lay();
            if (tells) rest = window.setTimeout(() => { rest = undefined; tells(); }, STILL_MS);
            return;
        }
        if (Math.abs(goal - position) > PASSED) position = goal - Math.sign(goal - position) * PASSED;
        let last = window.performance.now();
        const own = way;
        const move = (now: number): void => {
            if (own !== way) return;
            position += (goal - position) * (1 - Math.exp(-Math.min(40, Math.max(0, now - last)) / GLIDE_MS));
            last = now;
            if (Math.abs(goal - position) < THERE) position = goal;
            lay();
            if (position === goal) tells?.(); else window.requestAnimationFrame(move);
        };
        window.requestAnimationFrame(move);
    };
    const choose = (next = false) => (): void => {
        const item = items()[goal];
        if (!item) return;
        followed = item.key;
        deps.refused(false);
        deps.chosen(item.key, next);
    };
    /** Stands at another group's recording at once: the pictures between the two are no way from one to the other. */
    const enter = (to: number, index: number): void => {
        if (to === group) return;
        deps.left();
        group = to;
        position = goal = clamp(index);
    };

    // ---- the pointer on the row: a flick, a press on a neighbour or on the middle one, the wheel
    let press: { id: number; x: number; from: number; moved: boolean; lastX: number; lastAt: number; speed: number; key: string | undefined } | null = null;
    tray.addEventListener('pointerdown', event => {
        if (event.button !== 0 || press) return;
        press = { id: event.pointerId, x: event.clientX, from: position, moved: false, lastX: event.clientX, lastAt: event.timeStamp, speed: 0, key: (event.target as Element).closest<HTMLElement>('.entry-leaf')?.dataset.key };
        tray.setPointerCapture?.(event.pointerId);
    });
    tray.addEventListener('pointermove', event => {
        if (!press || event.pointerId !== press.id) return;
        const by = event.clientX - press.x;
        if (!press.moved) {
            if (Math.abs(by) < SLACK_PX) return;
            press.moved = held = true;
            press.from = position;
            press.x = event.clientX;
            stopMoving();
            deps.left();
            return;
        }
        press.speed = 0.6 * press.speed + 0.4 * (event.clientX - press.lastX) / Math.max(1, event.timeStamp - press.lastAt);
        press.lastX = event.clientX;
        press.lastAt = event.timeStamp;
        position = clamp(press.from - by / size.pitch);
        goal = middle();
        lay();
    });
    const letGo = (event: PointerEvent): void => {
        if (!press || event.pointerId !== press.id) return;
        const { moved, key, speed, lastAt } = press;
        press = null;
        held = false;
        if (moved) { glide(position - (event.type === 'pointerup' && event.timeStamp - lastAt < FLICK_FRESH_MS ? speed * FLICK_MS / size.pitch : 0), choose()); return; }
        if (event.type !== 'pointerup' || key === undefined) return;
        const index = items().findIndex(item => item.key === key), card = cards.get(key)?.card;
        if (index < 0 || !card) return;
        if (index !== goal || position !== goal) { glide(index, choose()); return; }
        const box = card.getBoundingClientRect();
        deps.pressed(key, Math.max(0, Math.min(1, (event.clientX - box.left) / Math.max(1, box.width))));
    };
    tray.addEventListener('pointerup', letGo);
    tray.addEventListener('pointercancel', letGo);
    let turned = 0;
    tray.addEventListener('wheel', event => {
        // (Ctrl+wheel is the page's zoom.)
        if (event.ctrlKey) return;
        event.preventDefault();
        turned += (Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY) * (event.deltaMode ? LINE_PX : 1);
        const by = Math.trunc(turned / WHEEL_STEP);
        if (!by) return;
        turned -= by * WHEEL_STEP;
        api.step(Math.max(-WHEEL_MOST, Math.min(WHEEL_MOST, by)));
    }, { passive: false });
    // (A press on an end's button leaves the keys with the row: Space plays the recording, not the button.)
    for (const button of [back, on]) button.addEventListener('mousedown', event => event.preventDefault());

    const api: DistributionRow = {
        show(next, chosen, sizes) {
            const before = items()[goal], name = groups[group]?.name, offset = position - goal;
            groups = next;
            size = sizes;
            const first = !isShown;
            if (first) { isShown = true; host.hidden = false; over.append(line); plot.append(over); }
            host.style.height = `${size.whole}px`;
            tray.style.height = `${size.height + 2 * PAD}px`;
            const kept = before && !first ? indexOf(before.key) : null;
            const follows = chosen !== null && (first || chosen !== followed) ? indexOf(chosen) : null;
            followed = chosen;
            if (kept) { group = kept.group; goal = kept.index; position = clamp(goal + offset); }
            else {
                // (What it stood at is gone from the distribution: it goes to what the table chose, else to what lay nearest.)
                stopMoving();
                held = false;
                if (!first) deps.left();
                group = follows?.group ?? Math.max(0, groups.findIndex(one => one.name === name));
                position = goal = clamp(follows?.index ?? (before ? nearestLeaf(items(), before.value) : 0));
            }
            if (kept && follows && !held && (follows.group !== group || follows.index !== goal)) {
                enter(follows.group, follows.index);
                glide(follows.index);
            }
            lay();
        },
        hide() {
            if (!isShown) return;
            isShown = false;
            stopMoving();
            press = null;
            held = false;
            host.hidden = true;
            over.remove();
            for (const one of cards.values()) one.card.remove();
            cards.clear();
            handed = '';
            followed = null;
            deps.pictures([]);
        },
        shown: () => isShown,
        at: () => (isShown ? items()[goal]?.key ?? null : null),
        toValue(name, value, row, done) {
            const was = items()[goal]?.key;
            const to = row !== undefined ? indexOf(row) : null, lane = to?.group ?? groups.findIndex(one => one.name === name);
            const index = to?.index ?? (value === null || lane < 0 ? -1 : nearestLeaf(groups[lane].items, value));
            if (!done && !held) begun = was ?? null;
            held = !done;
            const out = row !== undefined ? !to : value !== null && (lane < 0 || deps.outside(value));
            deps.refused(out);
            if (out) { if (done && begun !== null && begun !== was) api.toRow(begun, false); }
            else if (index >= 0) { enter(lane, index); glide(index, done ? choose() : undefined); }
            else if (done && value === null && !(begun !== null && api.toRow(begun, false))) glide(goal);
            if (done) begun = null;
            return () => { if (was !== undefined) api.toRow(was, false); };
        },
        toRow(key, tells = true) {
            const to = isShown ? indexOf(key) : null;
            if (!to) { if (isShown && tells) deps.refused(true); return false; }
            enter(to.group, to.index);
            glide(to.index, tells ? choose() : undefined);
            return true;
        },
        step(by, next = false) {
            const to = clamp(goal + by);
            if (isShown && to !== goal) glide(to, choose(next));
        },
        page(to) { api.step(to * leafPage(tray.clientWidth, size)); },
        marks,
        sounding(now) {
            for (const [key, { time }] of cards) {
                time.hidden = now?.key !== key;
                if (now?.key === key) time.style.left = `${Math.max(0, Math.min(1, now.part)) * 100}%`;
            }
        },
        dispose() { api.hide(); },
    };
    return api;
}
