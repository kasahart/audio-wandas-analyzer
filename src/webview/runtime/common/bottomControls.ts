import { roleName } from '../../../shared/gui/roleNames';
import { nearestWords, type Nearest, type NearestStrings } from './nearest';
import type { UiStrings } from '../../../shared/i18n/strings';
import { formatClockTime } from '../../../shared/utils/format';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { isTextEntryTarget, type KeyRouter } from '../../shell/keyRouter';
import { conditionsToMove } from './conditionRow';
import { hintAttr, setHint } from './hintFooter';
import { nameRuns, shownNames, type ShownNames } from './nameParts';
import { LISTEN_SWITCH_KEY } from './shortcuts';

/**
 * The controls at hand, in one bar over the footer, the same in every arrangement: play and stop with the recording it
 * is of, how it plays (repeat, play through, follow), "touch plays", the roles 0–3, the app's one region and the band
 * heard (each with its ×: this is the only place that says them for every ▶), and the rarely used under Details, with
 * that region and band as typed numbers (what a drag on a plot sets, for who does not drag). The bar keeps no
 * state and plays nothing itself: it shows what the screens say (`state`) and hands each press to them (`act`).
 * Where it is too narrow for one line, its parts go into Details, the least needed first (`data-keep`), and come back
 * when there is room; the roles shrink to their numbers before anything leaves.
 */

/** The bar's height (CSS px), as the style sheet sets it. */
export const BOTTOM_CONTROLS_HEIGHT_PX = 40;
/** A control's height, and the room kept between two lines while the bar is measured (the bar shows one line only). */
const LINE_PX = 28, LINE_GAP_PX = 4;

export type PlayMode = 'repeat' | 'through' | 'follow';
export const ROLE_SLOTS = [0, 1, 2, 3] as const;

/** Two ends, the lower first. */
export interface Stretch { from: number; to: number }
/** What is typed under Details: the region or the band. */
export type StretchKind = 'region' | 'band';

export interface BottomControlsState {
    /** Whether there is a recording at all (a folder listed or a track): without one the bar is not shown. */
    shown: boolean;
    playing: boolean;
    /** A press waits for its sound to be made. */
    waiting: boolean;
    /** Whether playback goes round a loop (Repeat) or runs on (Play through). */
    loop: boolean;
    follow: boolean;
    /** Why Repeat and Play through cannot be chosen in this arrangement (said when one is pressed), or null. */
    loopRefused: string | null;
    touchPlays: boolean;
    /** The recording in each role 0–3 (its name, whether it is the one playing), or null for a role nobody has. `median`: the base is a median, a calculated line: the one the user chose, or the one taken for want of a base. `near`: the recording heard for the one chosen. */
    roles: ReadonlyArray<{ name: string; playing: boolean; median?: 'chosen' | 'taken'; near?: Nearest } | null>;
    /** In Tiles: whether the next tile plays after one has ended; null in the other arrangements. */
    chain: boolean | null;
    /** The app's one region (seconds of the tracks' shared time) and the band every ▶ plays through (Hz); null: none. */
    region: Stretch | null;
    band: Stretch | null;
    /** Whether each is listened through (one switched off stays placed; one not placed says true). */
    through: Record<StretchKind, boolean>;
    /** Whether everything but the band is what is heard, in place of the band alone. */
    without: boolean;
    /** The trigger's event sounding now, over its own stretch and not the region (seconds of the same time); null: none sounds. */
    event: Stretch | null;
    /** The band in words, as the figures write it ("2.17–6.33 kHz"), and whether a press waits for its sound. */
    bandSaid: { text: string; making: boolean } | null;
    /** The recording ▶ is of: the one that sounds, else the one it would play here; null: none is chosen. */
    at: string | null;
    /** Where that time begins (s): 0, or before it where a track was moved earlier. A region begins there at the earliest. */
    earliest: number;
    /** Whether a track holds the playback (running or paused), so there is something to stop and go back from. */
    held: boolean;
}

export type BottomControlsAction =
    | { kind: 'play' }
    | { kind: 'mode'; mode: PlayMode }
    | { kind: 'touch' }
    | { kind: 'role'; slot: number }
    /** The region or the band placed is listened through, or not. */
    | { kind: 'through'; of: StretchKind; on: boolean }
    /** Everything but the band placed is listened to, or the band alone. */
    | { kind: 'without'; on: boolean }
    /** Both of them, off or on again (the key A). */
    | { kind: 'flip' }
    | { kind: 'stop-back' }
    | { kind: 'chain'; on: boolean }
    /** The two ends typed (null: taken off, the whole recordings or the whole sound). */
    | { kind: 'stretch'; of: StretchKind; ends: Stretch | null };

type BottomStrings = NearestStrings & Pick<UiStrings, 'bottomControlsLabel' | 'playBarPlay' | 'playBarStop' | 'hintPlayBar' | 'playModesLabel' | 'playModeRepeat' | 'playModeThrough' | 'playModeFollow'
    | 'hintPlayModeRepeat' | 'hintPlayModeThrough' | 'btnFollowCursorTitle' | 'btnTouchPlays' | 'hintTouchPlays' | 'roleBarLabel' | 'roleBarCompare' | 'entryBase' | 'dsSlotCompare'
    | 'hintRoleBarFilled' | 'roleBarMedian' | 'roleBarMedianShort' | 'hintRoleBarMedianTaken' | 'hintRoleBarEmpty' | 'playBarDetails' | 'hintPlayBarDetails' | 'playBarDetailsLimits' | 'playBarStopBack' | 'hintPlayBarStopBack' | 'tilesChain'
    | 'typedRegion' | 'typedBand' | 'typedFrom' | 'typedTo' | 'typedLow' | 'typedHigh' | 'typedSet' | 'typedRegionClear' | 'typedBandClear' | 'typedInvalid' | 'hintTypedRegion' | 'hintTypedBand' | 'hintTypedRegionClear' | 'hintTypedBandClear' | 'soundAsRecorded' | 'regionThrough' | 'bandThrough' | 'hintRegionThrough' | 'hintBandThrough' | 'bandHeardLabel' | 'bandHeardOnly' | 'bandHeardWithout' | 'hintBandHeardOnly' | 'hintBandHeardWithout'
    | 'playbackDisplayTitle' | 'chipRegion' | 'chipEvent' | 'chipBand' | 'chipRegionWhole' | 'chipBandWhole' | 'chipBandMaking' | 'hintChipRegion' | 'hintChipBand' | 'hintPlayBarAt'>;

const fill = (text: string, values: Record<string, string>): string => text.replace(/\{(\w+)\}/gu, (whole, key: string) => values[key] ?? whole);

/** A kept word of five to eight characters begins at the difference (nameParts): its first three say it. */
const CUT_TO_THREE = /^[^_\-\s.]{5,8}$/u;

/**
 * A recording's name in the bar, beside the others' in it: the parts that tell it from them are kept, what stands
 * between them gives way to an ellipsis, and the extension goes first of all (#1462). Where the kept parts have no room
 * together, a longer first one gives its end up. The text is the whole name.
 */
export function barNameHtml(name: string, shown: ShownNames): string {
    const { runs, extension, byExtension } = nameRuns(name, shown, 4);
    const kept = runs.filter(run => run.kept);
    const run = (kind: string, text: string): string => (text ? `<span class="${kind}">${escapeHtml(text)}</span>` : '');
    return runs.map(part => run(!part.kept ? 'bc-name-gap' : part === kept[0] && kept.length > 1 && CUT_TO_THREE.test(part.text) ? 'bc-name-keep is-long' : 'bc-name-keep', part.text)).join('')
        + (byExtension ? '' : run('bc-name-ext', extension));
}

/** The two ends as typed, or null where they are no stretch: not numbers, below `least`, or the end not after the start. */
export function typedStretch(from: string, to: string, least = 0): Stretch | null {
    const read = (text: string): number => (text.trim() === '' ? NaN : Number(text.trim().replace(',', '.')));
    const ends = { from: read(from), to: read(to) };
    return Number.isFinite(ends.from) && Number.isFinite(ends.to) && ends.from >= least && ends.to > ends.from ? ends : null;
}

/** One stretch's row under Details: its two ends, a button that sets it and one that takes it off. */
function stretchHtml(of: StretchKind, strings: BottomStrings): string {
    const region = of === 'region';
    const title = region ? strings.typedRegion : strings.typedBand, unit = region ? 's' : 'Hz';
    const field = (end: 'from' | 'to', name: string): string => `<input type="text" inputmode="decimal" autocomplete="off" size="6" data-stretch-end="${end}" aria-label="${escapeHtml(`${title}: ${name} [${unit}]`)}">`;
    const set = region ? 'data-action="play-region-set"' : 'data-action="play-band-set"';
    return `<div class="bc-stretch" role="group" aria-label="${escapeHtml(title)}" data-stretch="${of}"><span class="bc-stretch-name">${escapeHtml(title)}</span>`
        + `<span class="bc-stretch-ends">${field('from', region ? strings.typedFrom : strings.typedLow)}<span>–</span>${field('to', region ? strings.typedTo : strings.typedHigh)}<span>${unit}</span></span>`
        + `<button type="button" ${set}${hintAttr(region ? strings.hintTypedRegion : strings.hintTypedBand)}>${escapeHtml(strings.typedSet)}</button>`
        + `<span class="bc-stretch-wrong" role="alert" hidden></span></div>`;
}

/** The region or the band every ▶ plays, with its × (a press on its words opens the numbers to type). `said`: its words, where the bar writes them itself. */
function chipHtml(of: StretchKind, strings: BottomStrings): string {
    const region = of === 'region';
    const open = region ? 'data-action="play-region-open"' : 'data-action="play-band-open"', clear = region ? 'data-action="play-region-clear"' : 'data-action="play-band-clear"';
    const through = region ? 'data-action="play-region-through"' : 'data-action="play-band-through"';
    const clearName = region ? strings.typedRegionClear : strings.typedBandClear;
    // (Of a band placed: it alone, or everything but it.)
    const heard = region ? '' : `<span class="bc-chip-heard" role="group" aria-label="${escapeHtml(strings.bandHeardLabel)}" hidden><button type="button" data-action="play-band-only" aria-pressed="true"${hintAttr(strings.hintBandHeardOnly)}>${escapeHtml(strings.bandHeardOnly)}</button>`
        + `<button type="button" data-action="play-band-without" aria-pressed="false"${hintAttr(strings.hintBandHeardWithout)}>${escapeHtml(strings.bandHeardWithout)}</button></span>`;
    return `<span class="bc-chip" data-bc="${of}" data-keep="${region ? '50' : '45'}"><button type="button" class="bc-chip-on" role="checkbox" aria-checked="true" ${through} aria-label="${escapeHtml(region ? strings.regionThrough : strings.bandThrough)}"${hintAttr(region ? strings.hintRegionThrough : strings.hintBandThrough)} hidden></button><button type="button" class="bc-chip-body" ${open}${hintAttr(region ? strings.hintChipRegion : strings.hintChipBand)}><span class="bc-chip-name">${escapeHtml(region ? strings.chipRegion : strings.chipBand)}</span>`
        + `<span class="bc-chip-whole">${escapeHtml(region ? strings.chipRegionWhole : strings.chipBandWhole)}</span><span class="bc-chip-said"${region ? ' id="loop-time-display" data-bc-region-said' : ' data-bc-band-said'}></span></button>${heard}`
        + `<button type="button" class="bc-chip-x" ${clear} aria-label="${escapeHtml(clearName)}"${hintAttr(region ? strings.hintTypedRegionClear : strings.hintTypedBandClear)}>×</button></span>`;
}

export function bottomControlsHtml(strings: BottomStrings): string {
    const modes = ([['repeat', strings.playModeRepeat, strings.hintPlayModeRepeat], ['through', strings.playModeThrough, strings.hintPlayModeThrough], ['follow', strings.playModeFollow, strings.btnFollowCursorTitle]] as const)
        .map(([mode, name, hint]) => `<button type="button" data-action="play-mode" data-mode="${mode}" aria-pressed="false"${hintAttr(hint)}>${escapeHtml(name)}</button>`).join('');
    const roles = ROLE_SLOTS.map(slot => `<button type="button" class="bc-role slot-${slot}" data-action="role-chip" data-slot="${slot}"><b>${slot}</b><span class="bc-role-name bc-name"></span></button>`).join('');
    return '<div class="bc-items" data-bc-items>'
        + `<button type="button" class="bc-play" data-bc="play" data-action="play-chosen" aria-pressed="false"${hintAttr(strings.hintPlayBar)}><span class="bc-play-mark" aria-hidden="true">▶</span><span class="bc-play-word">${escapeHtml(strings.playBarPlay)}</span></button>`
        // What ▶ is of, always beside it; and where it is (written by the playback's own display).
        + `<span class="bc-at" data-bc="at"${hintAttr(strings.hintPlayBarAt)}><span class="bc-at-name bc-name"></span></span><span class="bc-time" data-bc="time" data-keep="30"><span id="playback-display"${hintAttr(strings.playbackDisplayTitle)}></span></span>`
        + `<span class="bc-modes" data-bc="modes" data-keep="20" role="group" aria-label="${escapeHtml(strings.playModesLabel)}">${modes}</span>`
        + `<button type="button" class="bc-touch" data-bc="touch" data-keep="10" data-action="touch-plays" aria-pressed="true"${hintAttr(strings.hintTouchPlays)}>${escapeHtml(strings.btnTouchPlays)}</button>`
        + `<span class="bc-roles" data-bc="roles" role="group" aria-label="${escapeHtml(strings.roleBarLabel)}">${roles}</span>`
        + chipHtml('region', strings) + chipHtml('band', strings)
        + '</div>'
        + `<details class="bc-more" data-bc-more><summary${hintAttr(strings.hintPlayBarDetails)}>${escapeHtml(strings.playBarDetails)}</summary><div class="bc-pop" data-bc-pop>`
        + '<div class="bc-over" data-bc-over></div>'
        + `<label class="bc-chain" data-bc-chain hidden><input type="checkbox" data-action="entry-tiles-chain"><span>${escapeHtml(strings.tilesChain)}</span></label>`
        + stretchHtml('region', strings) + stretchHtml('band', strings)
        + `<p class="bc-loudness">${escapeHtml(strings.soundAsRecorded)}</p>`
        + `<button type="button" data-action="play-stop-back"${hintAttr(strings.hintPlayBarStopBack)}>■ ${escapeHtml(strings.playBarStopBack)}</button>`
        + '</div></details>';
}

export interface BottomControlsDeps {
    document: Document;
    strings: BottomStrings;
    ResizeObserver?: typeof ResizeObserver;
    /** The page's key router: Esc closes Details, and a focused control of the bar takes Space and Enter as its own press. */
    keys: Pick<KeyRouter, 'add'>;
    /** The element the bar stands before (the footer). */
    before: HTMLElement | null;
    state(): BottomControlsState;
    act(action: BottomControlsAction): void;
    /** Told at each `sync`: what plays, what is compared or the arrangement may have changed. */
    synced?(): void;
}

export interface BottomControls {
    element: HTMLElement;
    /** What plays, how, or who has a role may have changed: the bar follows. */
    sync(): void;
    closeMore(): boolean;
    inspect(): { shown: boolean; lines: number; row: string[]; more: string[]; playing: boolean; modes: Record<PlayMode, boolean>; loopRefused: boolean; touchPlays: boolean; roles: Array<string | null> };
    dispose(): void;
}

export function createBottomControls(deps: BottomControlsDeps): BottomControls {
    const { document, strings, keys } = deps;
    const element = document.createElement('div');
    element.id = 'bottom-controls';
    element.className = 'bottom-controls';
    element.setAttribute('role', 'toolbar');
    element.setAttribute('aria-label', strings.bottomControlsLabel);
    element.hidden = true;
    element.innerHTML = bottomControlsHtml(strings);
    if (deps.before?.parentElement) deps.before.parentElement.insertBefore(element, deps.before); else document.body.append(element);
    const part = <T extends HTMLElement>(selector: string): T => {
        const found = element.querySelector<T>(selector);
        if (!found) throw new Error(`bottom controls: no ${selector}`);
        return found;
    };
    const row = part('[data-bc-items]');
    const more = part<HTMLDetailsElement>('[data-bc-more]');
    const summary = part('[data-bc-more] > summary');
    const over = part('[data-bc-over]');
    const play = part<HTMLButtonElement>('[data-action="play-chosen"]');
    const playMark = part('.bc-play-mark'), playWord = part('.bc-play-word');
    const modeButton = (mode: PlayMode): HTMLButtonElement => part(`[data-mode="${mode}"]`);
    const touch = part<HTMLButtonElement>('[data-action="touch-plays"]');
    const roleButton = (slot: number): HTMLButtonElement => part(`[data-action="role-chip"][data-slot="${slot}"]`);
    const chainRow = part('[data-bc-chain]');
    const chainBox = part<HTMLInputElement>('[data-action="entry-tiles-chain"]');
    const regionSaid = part('[data-bc-region-said]'), bandSaid = part('[data-bc-band-said]');
    const stopBack = part<HTMLButtonElement>('[data-action="play-stop-back"]');
    /** An end as its field says it: to a thousandth, and finer where the two ends are closer together than that shows. */
    const shownEnd = (value: number, { from, to }: Stretch): string => String(Number(value.toFixed(Math.max(3, Math.min(9, 2 - Math.floor(Math.log10(to - from)))))));
    /** What each field was last written with, and the end that stood for: set again as it stands, the end is that one. */
    const written = new WeakMap<HTMLInputElement, { text: string; value: number }>();
    const endField = (of: StretchKind, end: 'from' | 'to'): HTMLInputElement => part(`[data-stretch="${of}"] [data-stretch-end="${end}"]`);
    /** The fields say what is set now, but for the row being typed in. */
    const writeStretch = (of: StretchKind, ends: Stretch | null, typing = document.activeElement): void => {
        const holder = part(`[data-stretch="${of}"]`);
        const chip = part(`[data-bc="${of}"]`);
        chip.classList.toggle('is-set', !!ends);
        part(`[data-action="play-${of}-clear"]`).hidden = !ends;
        if (typing?.matches('input') && holder.contains(typing)) return;
        for (const end of ['from', 'to'] as const) {
            const field = endField(of, end);
            field.value = ends ? shownEnd(ends[end], ends) : '';
            if (ends) written.set(field, { text: field.value, value: ends[end] }); else written.delete(field);
        }
        wrong(of, false);
    };
    const leastOf = (of: StretchKind): number => (of === 'region' ? Math.min(0, deps.state().earliest) : 0);
    const wrong = (of: StretchKind, is: boolean): void => {
        const said = part(`[data-stretch="${of}"] .bc-stretch-wrong`);
        if (is) said.textContent = fill(strings.typedInvalid, { least: String(leastOf(of)) });
        said.hidden = !is;
        for (const field of element.querySelectorAll(`[data-stretch="${of}"] input`)) field.setAttribute('aria-invalid', String(is));
    };
    const setStretch = (of: StretchKind): void => {
        const value = (end: 'from' | 'to'): string => { const field = endField(of, end), was = written.get(field); return was?.text === field.value ? String(was.value) : field.value; };
        const ends = typedStretch(value('from'), value('to'), leastOf(of));
        wrong(of, !ends);
        if (!ends) { part(`[data-stretch="${of}"] input`).focus(); return; }
        deps.act({ kind: 'stretch', of, ends });
        writeStretch(of, deps.state()[of], null);
    };
    /** Details opened at the region's or the band's numbers. */
    const openStretch = (of: StretchKind): void => {
        more.open = true;
        const field = endField(of, 'from');
        field.focus();
        field.select();
    };
    const all = [...row.querySelectorAll<HTMLElement>(':scope > [data-bc]')];
    const nameOf = (item: HTMLElement): string => item.dataset.bc ?? '';

    let last = '';
    let refused: string | null = null;
    const pressed = (button: HTMLElement, on: boolean): void => { if (button.getAttribute('aria-pressed') !== String(on)) button.setAttribute('aria-pressed', String(on)); };
    const text = (target: HTMLElement, value: string): void => { if (target.textContent !== value) target.textContent = value; };
    /** The markup each name was drawn with: read back, a ' or " in it is written otherwise. */
    const drawnWith = new WeakMap<HTMLElement, string>();
    const write = (target: HTMLElement, html: string): void => { if (drawnWith.get(target) !== html) { drawnWith.set(target, html); target.innerHTML = html; } };

    const lines = (): number => Math.max(0, Math.round((row.scrollHeight + LINE_GAP_PX) / (LINE_PX + LINE_GAP_PX)));
    const place = (item: HTMLElement, to: HTMLElement): void => {
        if (item.parentElement === to) return;
        const after = all.slice(all.indexOf(item) + 1).find(next => next.parentElement === to) ?? null;
        to.insertBefore(item, after);
    };
    /** Details says that a region or a band set is among what it holds: on a narrow screen the row has no room for its words, and they decide what is heard. */
    const tellLimits = (): void => {
        const limits = !!over.querySelector('[data-bc].is-set:not(.is-off)');
        if (summary.classList.contains('is-limiting') === limits) return;
        summary.classList.toggle('is-limiting', limits);
        if (limits) summary.setAttribute('aria-label', strings.playBarDetailsLimits); else summary.removeAttribute('aria-label');
        setHint(summary, limits ? strings.playBarDetailsLimits : strings.hintPlayBarDetails);
    };
    let laying = false;
    /** One line: the parts that do not fit wait under Details, the least needed first; they come back when there is room. */
    const layout = (): void => {
        if (laying || element.hidden || more.open) return;
        const whole = (): boolean => !all.some(item => item.parentElement === over) && lines() <= 1;
        if (row.classList.contains('is-roomy') && whole()) return;
        laying = true;
        const focused = element.contains(document.activeElement) ? document.activeElement as HTMLElement : null;
        try {
            for (const item of all) place(item, row);
            // With room for a region and a band as set, they have it from the start: placing one then moves nothing (#1556).
            row.classList.add('is-roomy');
            if (!whole()) row.classList.remove('is-roomy');
            const movable = all.map(item => ({ name: nameOf(item), keep: Number(item.dataset.keep ?? NaN) }));
            const gone = conditionsToMove(movable, 1, set => {
                for (const item of all) place(item, set.includes(nameOf(item)) ? over : row);
                return lines();
            });
            summary.classList.toggle('is-holding', gone.length > 0);
            tellLimits();
            if (focused && document.activeElement !== focused && focused.getClientRects().length) focused.focus({ preventScroll: true });
        } finally {
            laying = false;
        }
    };

    const sync = (): void => {
        deps.synced?.();
        const state = deps.state();
        const key = JSON.stringify(state);
        if (key === last) return;
        last = key;
        refused = state.loopRefused;
        if (element.hidden === state.shown) {
            element.hidden = !state.shown;
            document.body.classList.toggle('has-bottom-controls', state.shown);
        }
        pressed(play, state.playing);
        play.classList.toggle('is-waiting', state.waiting && !state.playing);
        text(playMark, state.playing ? '■' : state.waiting ? '…' : '▶');
        // (A sound being made is taken back by the press, as one playing is stopped.)
        text(playWord, state.playing || state.waiting ? strings.playBarStop : strings.playBarPlay);
        for (const mode of ['repeat', 'through'] as const) {
            const button = modeButton(mode);
            pressed(button, mode === 'repeat' ? state.loop : !state.loop);
            if ((button.getAttribute('aria-disabled') === 'true') !== !!state.loopRefused) {
                if (state.loopRefused) button.setAttribute('aria-disabled', 'true'); else button.removeAttribute('aria-disabled');
            }
            const hint = state.loopRefused ?? (mode === 'repeat' ? strings.hintPlayModeRepeat : strings.hintPlayModeThrough);
            if (button.dataset.hint !== hint) setHint(button, hint);
        }
        pressed(modeButton('follow'), state.follow);
        pressed(touch, state.touchPlays);
        const names = state.roles.flatMap(role => (role && !role.median ? [role.name] : []));
        const shown = shownNames(names);
        const filled = String(state.roles.filter(Boolean).length), rolesBox = part('[data-bc="roles"]');
        if (rolesBox.style.getPropertyValue('--bc-filled') !== filled) rolesBox.style.setProperty('--bc-filled', filled);
        // The compare roles nobody has are one button: a press gives the lowest of them (the row's own menu gives any).
        const free = ROLE_SLOTS.find(slot => slot > 0 && !state.roles[slot]);
        ROLE_SLOTS.forEach(slot => {
            const button = roleButton(slot), role = state.roles[slot] ?? null;
            button.hidden = !role && slot > 0 && slot !== free;
            const said = button.querySelector<HTMLElement>('.bc-role-name');
            if (!said) return;
            button.classList.toggle('is-empty', !role);
            const own = roleName(slot, strings), near = role?.near && nearestWords(role.near, strings);
            if (role && !role.median) {
                write(said, barNameHtml(role.name, shown));
                pressed(button, role.playing);
            } else {
                // (A median heard by its nearest recording is "Median" here: that recording's name is what must be read, and the median's own is in the hint and the label.)
                const text = role?.near ? strings.roleBarMedianShort : role?.name ?? (slot === 0 ? strings.entryBase : strings.roleBarCompare);
                write(said, `<span class="bc-name-gap">${escapeHtml(text)}</span>${near ? `<span class="bc-name-keep is-long bc-near">${escapeHtml(near.label)}</span>` : ''}`);
                if (role?.near) pressed(button, role.playing); else button.removeAttribute('aria-pressed');
            }
            const hint = fill(role?.median === 'chosen' ? strings.roleBarMedian : role?.median ? strings.hintRoleBarMedianTaken : role ? strings.hintRoleBarFilled : strings.hintRoleBarEmpty, { slot: String(slot), role: own, name: role?.name ?? '', near: near?.hint ?? '' });
            if (button.dataset.hint !== hint) setHint(button, hint);
            const label = role ? `${slot} ${own}: ${role.name}${near ? `, ${near.label}` : ''}` : `${slot} ${own}`;
            if (button.getAttribute('aria-label') !== label) button.setAttribute('aria-label', label);
        });
        // (The row goes away under the keyboard's focus: it stays in the bar.)
        if (state.chain === null && chainRow.contains(document.activeElement)) summary.focus();
        chainRow.hidden = state.chain === null;
        if (state.chain !== null && chainBox.checked !== state.chain) chainBox.checked = state.chain;
        stopBack.disabled = !state.held;
        writeStretch('region', state.region);
        writeStretch('band', state.band);
        // The region as set, as every ▶ plays it: a track that ends inside it does not shorten what is said.
        // An event sounding is heard over its own stretch: the chip names it until it stops, and then the region again.
        const heard = state.event ?? state.region, chip = part('[data-bc="region"]');
        // (As wide as it was while the event sounds: a start and a stop move no button.)
        if (chip.classList.contains('is-held') !== !!state.event) {
            const { width } = chip.getBoundingClientRect();
            chip.classList.toggle('is-held', !!state.event);
            chip.style.width = state.event && width ? `${width}px` : '';
        }
        chip.classList.toggle('is-set', !!heard);
        part('[data-action="play-region-clear"]').hidden = !state.region || !!state.event;
        for (const of of ['region', 'band'] as const) {
            // (An event sounding is heard over its own stretch, which is not switched.)
            const event = of === 'region' && !!state.event, box = part(`[data-action="play-${of}-through"]`);
            box.hidden = !state[of] || event;
            if (box.getAttribute('aria-checked') !== String(state.through[of])) box.setAttribute('aria-checked', String(state.through[of]));
            part(`[data-bc="${of}"]`).classList.toggle('is-off', !!state[of] && !event && !state.through[of]);
        }
        part('.bc-chip-heard').hidden = !state.band;
        pressed(part('[data-action="play-band-only"]'), !state.without);
        pressed(part('[data-action="play-band-without"]'), state.without);
        text(part('[data-bc="region"] .bc-chip-name'), state.event ? strings.chipEvent : strings.chipRegion);
        text(regionSaid, heard ? `${formatClockTime(heard.from)} – ${formatClockTime(heard.to)}` : '');
        // (Held narrower than the event's stretch, it would cut it: to be read comes first, and the chip takes the room.)
        if (state.event && regionSaid.scrollWidth > regionSaid.clientWidth) chip.style.width = '';
        text(bandSaid, !state.bandSaid ? '' : state.bandSaid.making ? fill(strings.chipBandMaking, { band: state.bandSaid.text }) : state.bandSaid.text);
        bandSaid.classList.toggle('is-making', !!state.bandSaid?.making);
        write(part('.bc-at-name'), barNameHtml(state.at ?? '', shown));
        part('.bc-at').classList.toggle('is-playing', state.playing);
        layout();
        // What plays may clear its time and write it anew around this: laid out while it was blank, and as wide as last
        // seen once the frame is drawn, it would tell of no change. Observed afresh (let go of first: observing
        // it again alone does nothing), it is measured once more then.
        for (const item of timed) { resized?.unobserve(item); resized?.observe(item); }
    };

    const closeMore = (): boolean => {
        if (!more.open) return false;
        const hadFocus = more.contains(document.activeElement);
        more.open = false;
        if (hadFocus) summary.focus();
        return true;
    };
    const onClick = (event: Event): void => {
        const target = (event.target as Element | null)?.closest<HTMLElement>('[data-action]');
        if (!target || !element.contains(target)) return;
        const action = target.dataset.action;
        // A choice the arrangement does not offer says why, in the footer and to screen readers (the caller's `act` says it).
        if (action === 'play-chosen') deps.act({ kind: 'play' });
        else if (action === 'play-mode') deps.act({ kind: 'mode', mode: target.dataset.mode as PlayMode });
        else if (action === 'touch-plays') deps.act({ kind: 'touch' });
        else if (action === 'role-chip') deps.act({ kind: 'role', slot: Number(target.dataset.slot) });
        else if (action === 'play-stop-back') { deps.act({ kind: 'stop-back' }); closeMore(); }
        else if (action === 'play-region-set') setStretch('region');
        else if (action === 'play-band-set') setStretch('band');
        else if (action === 'play-region-open') openStretch('region');
        else if (action === 'play-band-open') openStretch('band');
        else if (action === 'play-region-through' || action === 'play-band-through') deps.act({ kind: 'through', of: action === 'play-region-through' ? 'region' : 'band', on: target.getAttribute('aria-checked') !== 'true' });
        else if (action === 'play-band-only' || action === 'play-band-without') deps.act({ kind: 'without', on: action === 'play-band-without' });
        else if (action === 'play-region-clear') deps.act({ kind: 'stretch', of: 'region', ends: null });
        else if (action === 'play-band-clear') deps.act({ kind: 'stretch', of: 'band', ends: null });
        else return;
        sync();
    };
    const onChange = (event: Event): void => {
        if (event.target === chainBox) { deps.act({ kind: 'chain', on: chainBox.checked }); sync(); }
    };
    const onOutside = (event: Event): void => { if (more.open && !more.contains(event.target as Node | null)) more.open = false; };
    const onToggle = (): void => {
        if (more.open) return;
        // What was typed and not set goes with the rows: opened again they say what is set.
        const state = deps.state();
        writeStretch('region', state.region, null);
        writeStretch('band', state.band, null);
        layout();
    };
    element.addEventListener('click', onClick);
    element.addEventListener('change', onChange);
    more.addEventListener('toggle', onToggle);
    document.addEventListener('pointerdown', onOutside, true);
    const removeKeys = keys.add({
        layer: 'widget',
        keydown(event) {
            if (event.ctrlKey || event.metaKey || event.altKey) return false;
            if (event.key === 'Escape') { if (!closeMore()) return false; event.preventDefault(); return true; }
            // In every arrangement, and in front of the table's and the tiles' keys, which hand on none.
            if (event.key.toUpperCase() === LISTEN_SWITCH_KEY && !event.repeat && deps.state().shown && !isTextEntryTarget(event.target)) { deps.act({ kind: 'flip' }); sync(); event.preventDefault(); return true; }
            const typed = (event.target as Element | null)?.closest?.<HTMLElement>('#bottom-controls [data-stretch]')?.dataset.stretch;
            if (event.key === 'Enter' && (event.target as Element).matches('input') && (typed === 'region' || typed === 'band')) { setStretch(typed); sync(); event.preventDefault(); return true; }
            // Left to the control (its own press): the playback key of the screens behind is not it.
            return (event.key === ' ' || event.key === 'Enter') && !!(event.target as Element | null)?.closest?.('#bottom-controls :is(button, summary, input)');
        },
    });
    const resized = deps.ResizeObserver ? new deps.ResizeObserver(() => layout()) : null;
    resized?.observe(element);
    // (The times are written in by what plays, not by sync: a longer one may leave no room for the rest.)
    const timed = all.filter(item => ['time', 'region'].includes(nameOf(item)));
    sync();

    return {
        element,
        sync,
        closeMore,
        inspect: () => ({
            shown: !element.hidden,
            lines: lines(),
            row: all.filter(item => item.parentElement === row).map(nameOf),
            more: all.filter(item => item.parentElement === over).map(nameOf),
            playing: play.getAttribute('aria-pressed') === 'true',
            modes: { repeat: modeButton('repeat').getAttribute('aria-pressed') === 'true', through: modeButton('through').getAttribute('aria-pressed') === 'true', follow: modeButton('follow').getAttribute('aria-pressed') === 'true' },
            loopRefused: refused !== null,
            touchPlays: touch.getAttribute('aria-pressed') === 'true',
            roles: ROLE_SLOTS.map(slot => { const button = roleButton(slot); return button.classList.contains('is-empty') ? null : (button.querySelector('.bc-role-name')?.textContent ?? '').replace(/[\u2066\u2069]/gu, ''); }),
        }),
        dispose() {
            element.removeEventListener('click', onClick);
            element.removeEventListener('change', onChange);
            removeKeys();
            more.removeEventListener('toggle', onToggle);
            document.removeEventListener('pointerdown', onOutside, true);
            resized?.disconnect();
            document.body.classList.remove('has-bottom-controls');
            element.remove();
        },
    };
}
