/**
 * The comparison's choice 「スペクトログラムを重ねる」: its button in the comparison's row of controls, and under the
 * legend the two spectrograms laid over one another (screens/compareStack.ts) above the comparison's own lines, with a
 * row that says in words what is drawn: which recording is under and which over, the two levels of |Δ| the fading
 * goes between, as the picture says them.
 *
 * The choice is kept beyond the page and is on until it is turned off. On by itself, it shows the two wherever they can
 * be laid over one another and nothing at all elsewhere: the comparison is its lines, as without it. Pressed, it says
 * why where it cannot: the two are shown a lane each instead, or there is nothing to lay over one another. Off, it asks
 * for nothing.
 *
 * It decides nothing of the picture and reads no value: the comparison hands it the two recordings' keys (paint), the
 * figure service lays them over one another or says why not, and this module writes that in the UI's words.
 */
import type { ExportedFile } from '../common/hostMessaging';
import type { UiStrings } from '../../../shared/i18n/strings';
import { fillTemplate, rangePopoverStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import type { FigureAnswers } from '../../answers/figureRequests';
import { FigureExportDropped } from '../../figure/index';
import { createCompareStackScreen, type CompareStackOf, type CompareStackTold } from '../../screens/compareStack';
import type { PictureGestures } from '../../screens/pictureFrame';
import { keyRouterFor } from '../../shell/keyRouter';
import { hintAttr } from '../common/hintFooter';

/** The size the picture's PNG is drawn at (CSS px). */
const STACK_PNG_SIZE = { width: 1200, height: 520 };

/** What the comparison shows now: the two recordings (`unlike`: of other lengths or rates, so not to be laid over one another), or why it has no two to lay over one another. */
export type StageStackAt = { of: CompareStackOf; unlike?: boolean; missing?: StageStackMissing } | { none: 'roles' | 'group' };

/**
 * The recordings that have a line in the comparison but are not in this picture, which is of two: a peak only they have
 * is not in it, and the row above it says so. `full`: the compare slots with the recording each holds, where none is
 * free for a recording with no role (one of them then gives way).
 */
export interface StageStackMissing {
    recordings: ReadonlyArray<{ path: string; name: string; slotted: boolean }>;
    full: ReadonlyArray<{ slot: number; name: string }>;
}
/** How many of the recordings not in the picture are named; the rest are counted, and listed in the menu. */
const MISSING_NAMED = 2;

export interface StageStackDeps {
    document: Document;
    strings: UiStrings;
    figures: FigureAnswers;
    ResizeObserver?: typeof ResizeObserver;
    hint(text: string): void;
    /** Whether the choice is on, as kept; and a press keeps it. */
    kept: { on(): boolean; set(on: boolean): void };
    /** The choice was turned on or off: the comparison is painted again (and asks for the two spectrograms, or lets them go). */
    rerender(): void;
    /** What a drag and a click on the picture do, as on every spectrogram. */
    gestures: PictureGestures;
    /** What the mouse does on a spectrogram, for the hint line. */
    pictureHint(): string;
    /** 「この録音と重ねる」: this recording becomes the compared one; `slot`: whose place it takes, where none is free. */
    layOver?(path: string, slot?: number): void;
    letGo?(keys: readonly string[]): void;
    /** Saves the file; `done` is said, its {name} the name saved under, once it is. */
    saveFile?(file: ExportedFile, done: string): void;
    busy?(text: string): void;
    failed?(text: string): void;
    /** The steps and the region the picture is of, as the figures' PNGs say them. */
    conditions(): string;
}

export interface StageStack {
    /** The choice's button, for the comparison's row of controls. */
    button: HTMLButtonElement;
    /** The row of words and the Figure's place, for the comparison's panel. */
    section: HTMLElement;
    /** Whether the two spectrograms are wanted (the comparison asks for them only then); of two `unlike` recordings only where a press asked for them. */
    wants(unlike: boolean): boolean;
    /** Paints the choice for what the comparison shows; null: the step shown has no two spectrograms to offer. */
    paint(at: StageStackAt | null): void;
    /** Its picture back to its whole, with every plot of the comparison. */
    wholeZoom(): void;
    /** The frame or the cursor moved. */
    marks(): void;
    /** A press on the choice's button (`stage-stack`: on or off), on its picture's PNG button (`stage-stack-png`) or on a recording to lay over the base (`stage-stack-with`, `pressed` its button); false for any other action. */
    act(action: string | null | undefined, pressed?: HTMLElement | null): boolean;
    dispose(): void;
}

export function createStageStack(deps: StageStackDeps): StageStack {
    const { document, strings } = deps;
    /** Turned on by a press in this page: where the two cannot be laid over one another it says why. */
    let pressed = false;
    /** The two recordings (their answers, as one string) the picture did not lay over one another while nobody had pressed: they are not tried again. */
    let refused: string | null = null;
    /**
     * The two recordings (by name) whose picture was refused so, whatever their answers were: with other answers (a step
     * bypassed) they are tried again out of sight, and stand on the comparison only once they are drawn, so that a box
     * does not come and go again with every step.
     */
    let doubted: string | null = null;
    const pairOf = (of: CompareStackOf): string => JSON.stringify([of.base.name, of.compare.name]);
    /** Whether the two stand on the comparison now (the button then takes them away). */
    let standing = false;
    const quiet = (at: StageStackAt): boolean => !pressed && (!('of' in at) || at.unlike === true || JSON.stringify([at.of.base.image, at.of.compare.image, at.of.fade]) === refused);
    /** The fading's lower level as the last picture said it, for the words over its PNG. */
    let gone: number | null = null;
    let names = { base: '', compare: '', baseShort: '', compareShort: '' };
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tb-btn';
    button.setAttribute('data-action', 'stage-stack');
    button.setAttribute('aria-pressed', 'false');
    button.setAttribute('data-hint', strings.hintStageStack);
    button.setAttribute('aria-description', strings.hintStageStack);
    button.textContent = strings.stageStackShow;
    button.hidden = true;
    const section = document.createElement('div');
    section.className = 'track-stage-stack';
    section.hidden = true;
    section.innerHTML = `<div class="track-stage-stack-row"><span class="stage-figure-title">${escapeHtml(strings.stageStackTitle)}</span><div class="track-stage-stack-note" role="status"><span data-stage-stack-note></span><span data-stage-stack-short></span></div>`
        // (A narrow window's row is one line: the two levels of the fading are said here.)
        + `<details class="track-stage-stack-how" data-stage-stack-how hidden><summary class="tb-btn">${escapeHtml(strings.stageStackHow)}</summary><div class="stack-menu" data-stage-stack-levels></div></details>`
        + `<div class="track-stage-stack-missing" data-stage-stack-missing hidden></div>`
        + `<button type="button" class="tb-btn" data-action="stage-stack-png"${hintAttr(strings.stageStackPngTitle)} hidden>${escapeHtml(strings.btnExportPng)}</button></div>`
        // The pointer's readout on the picture below (R7): in the row just above it, as the comparison's other Figure under its own.
        + `<div class="track-stage-lanes-row"><span class="plot-readout" data-plot-readout hidden><span class="plot-readout-name"></span><span class="plot-readout-values"></span></span><span class="stack-bar-names" data-stage-stack-names hidden></span></div>`
        + `<div class="track-stage-figure track-stage-stack-figure" data-stage-stack-figure hidden></div>`;
    const part = <T extends HTMLElement>(selector: string): T => {
        const found = section.querySelector<T>(selector);
        if (!found) throw new Error(`stage stack: no ${selector} in its markup`);
        return found;
    };
    const missingRow = part<HTMLElement>('[data-stage-stack-missing]'), short = part<HTMLElement>('[data-stage-stack-short]'), how = part<HTMLElement>('[data-stage-stack-how]');
    let missing: StageStackMissing = { recordings: [], full: [] };
    let missingWritten = '';
    /** The recordings not in the picture, in words: the first two by name, the rest counted. */
    const missingWords = (): string => {
        const named = missing.recordings.map(item => item.name), more = named.length - MISSING_NAMED;
        if (!named.length) return '';
        const list = named.slice(0, MISSING_NAMED).join(strings.stageStackAnd);
        return fillTemplate(strings.stageStackMissing, { names: more > 0 ? fillTemplate(strings.stageStackMore, { names: list, n: more }) : list });
    };
    const withButton = (item: { path: string; text: string; slot?: number }, className: string): string =>
        `<button type="button" class="${className}" data-action="stage-stack-with" data-path="${escapeHtml(item.path)}"${item.slot !== undefined ? ` data-slot="${item.slot}"` : ''}>${escapeHtml(item.text)}</button>`;
    /** Whose place a recording takes: the choice of the three compare slots. */
    const placesHtml = (path: string): string => missing.full.map(item => withButton({ path, slot: item.slot, text: fillTemplate(strings.stageStackReplace, { n: item.slot, name: item.name }) }, 'role-chip-item')).join('');
    const needsPlace = (path: string): boolean => missing.full.length > 0 && !missing.recordings.find(item => item.path === path)?.slotted;
    const writeMissing = (): void => {
        const key = JSON.stringify(missing);
        missingRow.hidden = !missing.recordings.length;
        // (A menu open is left as it is: it is written again as it closes.)
        if (key === missingWritten || (missing.recordings.length && missingRow.querySelector('details[open]'))) return;
        missingWritten = key;
        const [one] = missing.recordings;
        const menu = (label: string, items: string): string => `<details class="stack-choose"><summary class="tb-btn">${escapeHtml(label)}</summary><div class="stack-menu" data-stage-stack-choices>${items}</div></details>`;
        missingRow.innerHTML = !one ? '' : `<span class="stack-missing-words" title="${escapeHtml(missing.recordings.map(item => item.name).join('\n'))}">${escapeHtml(missingWords())}</span>`
            + (missing.recordings.length > 1 ? menu(strings.stageStackChoose, missing.recordings.map(item => withButton({ path: item.path, text: item.name }, 'role-chip-item')).join(''))
                : needsPlace(one.path) ? menu(strings.stageStackWith, placesHtml(one.path)) : withButton({ path: one.path, text: strings.stageStackWith }, 'tb-btn'));
    };
    const layOver = (pressed: HTMLElement | null | undefined): void => {
        const path = pressed?.dataset.path;
        if (path === undefined) return;
        const slot = pressed?.dataset.slot;
        const choices = section.querySelector<HTMLElement>('[data-stage-stack-choices]');
        if (slot === undefined && needsPlace(path) && choices) {
            choices.innerHTML = placesHtml(path);
            choices.querySelector('button')?.focus();
            // (The menu is written again as it was once it closes.)
            missingWritten = '';
            return;
        }
        section.querySelectorAll('details').forEach(menu => { menu.open = false; });
        deps.layOver?.(path, slot === undefined ? undefined : Number(slot));
    };
    const closeMenus = (event: Event): void => {
        const target = event.target as Node | null;
        section.querySelectorAll<HTMLDetailsElement>('details[open]').forEach(menu => { if (!target || !menu.contains(target)) menu.open = false; });
    };
    document.addEventListener('pointerdown', closeMenus, true);
    // (A <details> tells of its opening and closing without bubbling.)
    missingRow.addEventListener('toggle', event => { if (!(event.target as HTMLDetailsElement).open) writeMissing(); }, true);
    // One Esc closes the open menu alone: in front of the comparison's own Esc, which leaves it.
    const removeKeys = document.defaultView ? keyRouterFor(document.defaultView).add({
        layer: 'popover',
        keydown(event) {
            const open = section.querySelector<HTMLDetailsElement>('details[open]');
            // (A menu left open on a screen no longer shown takes no key.)
            if (event.key !== 'Escape' || !open || open.closest('[hidden]')) return false;
            event.preventDefault();
            open.open = false;
            open.querySelector('summary')?.focus();
            return true;
        },
    }) : () => undefined;
    const note = part<HTMLElement>('[data-stage-stack-note]'), png = part<HTMLButtonElement>('[data-action="stage-stack-png"]');
    const WHY: Record<string, string> = {
        'other-length': strings.stageStackWhyLength, 'no-overlap': strings.stageStackWhyNoOverlap, 'other-axis': strings.stageStackWhyRate,
        'other-reference': strings.stageStackWhyReference, 'other-channels': strings.stageStackWhyReference,
    };
    let shown: CompareStackOf | null = null;
    /** The two recordings' names over the two halves of the colour bar, the lower image's first as in the bar. */
    const writeBarNames = (drawn: boolean): void => {
        const place = part<HTMLElement>('[data-stage-stack-names]');
        place.hidden = !drawn || !shown;
        if (!shown) return;
        const html = [shown.base, shown.compare].map(of => `<span class="stack-bar-name" title="${escapeHtml(of.name)}"><i style="background:${escapeHtml(of.colour)}"></i><span>${escapeHtml(of.short ?? of.name)}</span></span>`).join('');
        if (place.dataset.written !== html) { place.innerHTML = html; place.dataset.written = html; }
    };
    /** What is drawn, in words, and for tests (`data-stack`). */
    const say = (state: string, text: string, brief = '', levels = ''): void => {
        section.dataset.stack = state;
        if (note.textContent !== text) note.textContent = text;
        // Both are written; the window's width shows one (comparisonDocument.ts), the long one where there is no short one.
        if (short.textContent !== brief) short.textContent = brief;
        section.dataset.brief = String(!!brief);
        how.hidden = !levels;
        part<HTMLElement>('[data-stage-stack-levels]').textContent = levels;
        writeBarNames(state === 'drawn');
        png.hidden = !(state === 'drawn' || state.startsWith('apart'));
    };
    const told = (said: CompareStackTold): void => {
        if (!pressed && shown && (said.state === 'apart' || said.state === 'failed')) {
            // Nobody asked for it here: the comparison is its lines, with no word of what is not there.
            refused = JSON.stringify([shown.base.image, shown.compare.image, shown.fade]);
            doubted = pairOf(shown);
            section.hidden = true;
            leave();
            deps.rerender();
            return;
        }
        if (!standing && said.state !== 'drawn') return;
        if (said.state === 'waiting') { say('waiting', strings.stageStackWaiting); return; }
        if (said.state === 'failed') { say('failed', strings.stageNothingComputed); return; }
        if (said.state === 'apart') { say(`apart:${said.reason}`, fillTemplate(strings.stageStackApart, { why: WHY[said.reason] ?? strings.stageStackWhyDelta })); return; }
        gone = said.gone;
        const found = !standing;
        doubted = null;
        // (The narrow row may cut it: 見方 says it whole.)
        const short = fillTemplate(strings.stageStackRuleShort, { base: names.baseShort, compare: names.compareShort });
        say('drawn', fillTemplate(strings.stageStackRule, { base: names.base, compare: names.compare, gone: said.gone, full: said.full }),
            short, [short, fillTemplate(strings.stageStackLevels, { gone: said.gone, full: said.full })].join('\n'));
        if (found) deps.rerender();
    };
    const screen = createCompareStackScreen({
        document, host: part<HTMLElement>('[data-stage-stack-figure]'), readout: part<HTMLElement>('[data-plot-readout]'),
        answers: deps.figures, words: { ...strings, range: rangePopoverStrings(strings) }, label: strings.ariaStageStackCanvas,
        hint: where => { if (where) deps.hint(where === 'plot' ? deps.pictureHint() : strings.compareHintAxis); },
        ...(deps.ResizeObserver ? { ResizeObserver: deps.ResizeObserver } : {}),
        told,
        gestures: deps.gestures,
        letGo: keys => deps.letGo?.(keys),
    });
    const notWritten = (status: string): void => { deps.failed?.(status === 'changed' ? strings.stageExportChanged : status === 'too-large' ? strings.stageTooLarge : strings.stageExportNone); };
    const exportPng = (): void => {
        if (!screen.shown() || !deps.saveFile) { notWritten('none'); return; }
        deps.busy?.(strings.exportPngBusy);
        const rule = section.dataset.stack === 'drawn' ? fillTemplate(strings.stageStackPngRule, { gone: gone ?? '', full: screen.inspect()?.stacks[0]?.full ?? '' }) : note.textContent ?? '';
        const words = [deps.conditions(), rule, missingWords()].filter(Boolean).join(' / ');
        void screen.exportPng(STACK_PNG_SIZE, words).then(result => {
            if (result.status !== 'png') { notWritten(result.status); return; }
            deps.saveFile?.({ name: `spectrogram-overlay_${result.dataId}.png`, dataUrl: result.dataUrl }, strings.exportPngDone);
        }, (error: unknown) => { if (!(error instanceof FigureExportDropped && error.reason === 'superseded')) notWritten('none'); });
    };
    const leave = (): void => { if (screen.shown()) screen.hide(); part<HTMLElement>('[data-stage-stack-figure]').hidden = true; };
    return {
        button,
        section,
        wants: unlike => deps.kept.on() && (pressed || !unlike),
        wholeZoom: () => screen.reset(),
        marks: () => screen.marks(),
        paint(at) {
            const wanted = deps.kept.on() && at !== null && !quiet(at);
            const unseen = wanted && !pressed && !!at && 'of' in at && pairOf(at.of) === doubted;
            standing = wanted && !unseen;
            button.hidden = at === null;
            button.setAttribute('aria-pressed', String(standing));
            button.textContent = standing ? strings.stageStackHide : strings.stageStackShow;
            section.hidden = !standing;
            if (!wanted) { leave(); section.dataset.stack = ''; return; }
            if (unseen) section.dataset.stack = '';
            if (at && 'of' in at) {
                names = { base: at.of.base.name, compare: at.of.compare.name, baseShort: at.of.base.short ?? at.of.base.name, compareShort: at.of.compare.short ?? at.of.compare.name };
                missing = at.missing ?? { recordings: [], full: [] };
                writeMissing();
                shown = at.of;
                screen.show(at.of);
                return;
            }
            leave();
            missing = { recordings: [], full: [] };
            writeMissing();
            say(`none:${at?.none ?? ''}`, fillTemplate(strings.stageStackNone, { why: at?.none === 'group' ? strings.stageStackWhyGroup : strings.stageStackWhyRoles }));
        },
        act(action, pressedOn) {
            if (action === 'stage-stack') { pressed = !standing; deps.kept.set(!standing); deps.rerender(); return true; }
            if (action === 'stage-stack-with') { layOver(pressedOn); return true; }
            if (action === 'stage-stack-png') { exportPng(); return true; }
            return false;
        },
        dispose() { removeKeys(); document.removeEventListener('pointerdown', closeMenus, true); leave(); },
    };
}
