/**
 * The comparison's first line: what is compared, and of what (the step, the region, whether it is calibrated). What was
 * found is not said here of the app's own accord: where the two differ most follows from a rule, and whether it matters
 * from the sound (#1530). It is read when asked for, by a button, and then its band can be listened to
 * (docs/display-rules.md R7); beside it the result written out.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { graphemes } from '../../../shared/utils/graphemes';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { ROLE_COLORS } from '../../../shared/gui/roleColors';
import { hasNumber, roleName } from '../../../shared/gui/roleNames';
import { HEAD_LEAST, NAME_TAIL, sharedEnd, tailLength } from '../common/nameTail';

type Strings = Pick<UiStrings, 'stageConclusionCompared' | 'stageConclusionOf' | 'stageConclusionUncalibrated' | 'stageConclusionRead' | 'stageDeltaOutside' | 'stageDeltaShow' | 'hintStageDeltaShow' | 'hintStageConclusionRead' | 'stageConclusionListen' | 'stageConclusionHandOver'
    | 'ariaStageConclusion' | 'compareReportHint' | 'stageConclusionGroup' | 'stageConclusionGroupMean' | 'dsSlotCompare' | 'entryBase' | 'hintStageBaseListen' | 'hintStageDeltaListen' | 'findingWrite' | 'hintFindingWrite'>;

/** What is compared. */
export interface Compared {
    /** `colour`: its line's. */
    compared: { name: string; slot: number; colour?: string; };
    /** The base as the legend names it, and whether it has a sound of its own to hear beside the compared one's. */
    base: { name: string; heard: boolean };
    /** The step shown, by its chip's name (empty while one is held: the picture is of the chain without it), and the region compared (null: the whole recordings). */
    step: string;
    region: string | null;
}

export function conclusionLineHtml(strings: Strings, reportHint: string): string {
    return `<section class="stage-conclusion" data-stage-figure-head aria-label="${escapeHtml(strings.ariaStageConclusion)}" hidden>`
        + `<div class="stage-conclusion-words"><p class="stage-conclusion-say" data-stage-conclusion></p></div>`
        // What it is of; then where the two differ most, once it was asked for, or why they have no such point.
        + `<p class="stage-conclusion-note"><span data-stage-conclusion-of></span> <span data-stage-conclusion-largest></span>`
        // (In the line of its words, no taller than they are: the figures do not move for it.)
        + ` <button type="button" class="stage-delta-show" data-action="stage-delta-show" data-hint="${escapeHtml(strings.hintStageDeltaShow)}" aria-description="${escapeHtml(strings.hintStageDeltaShow)}" hidden></button></p>`
        + `<div class="stage-conclusion-acts"><button type="button" class="tb-btn" data-action="stage-delta-read" data-hint="${escapeHtml(strings.hintStageConclusionRead)}" aria-description="${escapeHtml(strings.hintStageConclusionRead)}">${escapeHtml(strings.stageConclusionRead)}</button>`
        + `<span data-stage-conclusion-listen hidden></span>`
        + `<button type="button" class="tb-btn stage-delta-listen" data-action="stage-delta-listen" aria-pressed="false" data-hint="${escapeHtml(strings.hintStageDeltaListen)}" aria-description="${escapeHtml(strings.hintStageDeltaListen)}" hidden></button>`
        + `<button type="button" class="tb-btn stage-delta-listen" data-action="stage-delta-listen-base" aria-pressed="false" data-hint="${escapeHtml(strings.hintStageBaseListen)}" aria-description="${escapeHtml(strings.hintStageBaseListen)}" hidden>▶ ${escapeHtml(strings.entryBase)}</button>`
        // (Opened by runtime/findings; on a narrow page its pen alone.)
        + `<button type="button" class="tb-btn" data-action="finding-write" aria-label="${escapeHtml(strings.findingWrite)}" data-hint="${escapeHtml(strings.hintFindingWrite)}" aria-description="${escapeHtml(strings.hintFindingWrite)}"><span aria-hidden="true" class="stage-conclusion-pen">✎</span><span class="stage-conclusion-pen-words">${escapeHtml(strings.findingWrite)}</span></button>`
        + `<button type="button" class="tb-btn" data-action="stage-conclusion-report" data-hint="${escapeHtml(reportHint)}" aria-description="${escapeHtml(reportHint)}">${escapeHtml(strings.stageConclusionHandOver)}</button></div></section>`;
}

/** How much of a long name stays in sight at its end: where it differs from the other's, if that is whole words of it; else its last word (the run number) and the extension. */
function endOf(characters: readonly string[], text: string, other: string): number {
    const tail = tailLength(characters, sharedEnd(new Set([text, other])));
    const before = characters[characters.length - tail - 1];
    return /[_\-\s.]/u.test(before) ? tail : tailLength(characters, /\.\w{1,5}$/u.exec(text)?.[0].length ?? 0);
}

const isLong = (characters: readonly string[]): boolean => characters.length > NAME_TAIL + HEAD_LEAST;
const firstDifference = (one: readonly string[], two: readonly string[]): number => {
    const at = one.findIndex((character, index) => character !== two[index]);
    return at < 0 ? Math.max(0, one.length - 1) : at;
};

/**
 * Where a name is cut: what stands before `kept` gives way first, then what stands before `differs`, and from there on
 * it is cut at its end. So the first character that is not the other name's is the last to go (#1457). `kept` is the
 * name's end, or the word of the first difference where both names end the same (anomaly_id_00.wav, normal_id_00.wav).
 */
export function nameCuts(text: string, other: string): { kept: number; differs: number } {
    const characters = graphemes(text), others = graphemes(other);
    const kept = isLong(characters) ? characters.length - endOf(characters, text, other) : 0;
    if (text === other) return { kept, differs: kept };
    // (An ellipsis takes the room of two characters: fewer before a cut stay with what follows.)
    const cut = (from: number, at: number): number => (at - from < 2 ? from : at);
    const otherKept = isLong(others) ? others.length - endOf(others, other, text) : 0;
    const end = characters.slice(kept), otherEnd = others.slice(otherKept);
    const differs = firstDifference(characters, others);
    // (An end that only goes further back into the same characters tells nothing apart.)
    if (sharedEnd([text, other]) < Math.min(end.length, otherEnd.length)) {
        // The first difference of the names where both ends hold it (run_9, run_10: the ends begin at other characters); else the ends' own.
        return { kept, differs: cut(kept, differs >= Math.max(kept, otherKept) ? differs : kept + firstDifference(end, otherEnd)) };
    }
    let word = differs;
    while (word > 0 && !/[_\-\s.]/u.test(characters[word - 1])) word--;
    word = cut(0, word);
    return { kept: word, differs: cut(word, differs) };
}

/** A long name gives way around the part that tells it from the other. */
function nameHtml(strings: Strings, text: string, slot: number, other: string, colour?: string): string {
    const characters = graphemes(text);
    // (The base group's median is no recording's name: its words stay.)
    const { kept, differs } = text !== strings.stageConclusionGroup && text !== strings.stageConclusionGroupMean ? nameCuts(text, other) : { kept: 0, differs: 0 };
    const part = (from: number, to?: number): string => escapeHtml(characters.slice(from, to).join(''));
    const head = kept ? `<span class="stage-conclusion-head">${part(0, kept)}</span>` : '';
    // (bdi: the lead is cut at its start by its direction, which must not reorder its characters.)
    const tail = differs > kept ? `<span class="stage-conclusion-lead"><bdi dir="ltr">${part(kept, differs)}</bdi></span><span class="stage-conclusion-differs">${part(differs)}</span>` : part(kept);
    return `<b class="stage-conclusion-name" data-slot="${slot}"${hasNumber(slot) || !colour ? '' : ` style="box-shadow: inset 0 -3px 0 ${escapeHtml(colour)}"`} title="${escapeHtml(text)}">${head}<span class="stage-conclusion-tail">${tail}</span></b>`;
}

/** What is compared, each recording's name in its role's colour. */
export function conclusionHtml(strings: Strings, of: Compared): string {
    const parts: Record<string, string> = { compared: nameHtml(strings, of.compared.name, of.compared.slot, of.base.name, of.compared.colour), base: nameHtml(strings, of.base.name, 0, of.compared.name) };
    // (Filled in one pass: a recording's name with a brace in it is not a place to fill.)
    return escapeHtml(strings.stageConclusionCompared).replace(/\{(\w+)\}/g, (whole, key: string) => parts[key] ?? whole);
}

/** What else is in a difference of levels not calibrated (first: a narrow page cuts the end), then the step and the region. */
export function conclusionOf(strings: Strings, calibrated: boolean, of: Compared): string {
    const what = of.step ? strings.stageConclusionOf.replace(/\{(step|region)\}/g, (_, key: string) => (key === 'step' ? of.step : of.region ? ` · ${of.region}` : '')) : '';
    return [...(calibrated ? [] : [strings.stageConclusionUncalibrated]), ...(what ? [what] : [])].join(' ');
}

/** What the overlay says of where the two differ most (screens/compareOverlay.ts); null: nothing, there is no difference of the two here. */
export type Largest = { /** Its picture is on its way: what was said before stays. */ waiting: boolean; /** The point, `text` its words; with none, why (empty: not known yet). */ point: { /** Whether the axis drawn reaches it. */ drawn: boolean } | null; text: string; /** Of levels: whether both are calibrated. */ peak: { calibrated: boolean } | null; /** It was asked for; `bandText`: the band it stands in. */ asked: boolean; bandText: string } | null;

export interface ConclusionLine {
    /** What the line is of now; null: nothing is compared. While a step is `held` the line keeps its room, so the step stays under the pointer (#1285). */
    of(next: Compared | null, held?: boolean): void;
    paint(largest: Largest, playing: 'compared' | 'base' | null): void;
    /** What the line says now, for the report's page: what is compared (empty with nothing; each recording's name with its line's colour, as painted now), and of what. */
    words(): { said: ReadonlyArray<{ text: string; color?: string }>; of: string };
}

export function createConclusionLine(line: HTMLElement, strings: Strings): ConclusionLine {
    const query = (selector: string): HTMLElement => {
        const found = line.querySelector<HTMLElement>(selector);
        if (!found) throw new Error(`the conclusion's line has no ${selector}`);
        return found;
    };
    const say = query('[data-stage-conclusion]'), place = query('[data-stage-conclusion-largest]'), note = query('[data-stage-conclusion-of]'), listen = query('[data-stage-conclusion-listen]');
    const read = query('[data-action="stage-delta-read"]'), show = query('[data-action="stage-delta-show"]'), compared = query('[data-action="stage-delta-listen"]'), base = query('[data-action="stage-delta-listen-base"]');
    let now: Compared | null = null, written = '', none = '', calibrated = true;
    return {
        of(next, held = false) {
            // (Only the room it had: with no line before the press, none is made.)
            line.classList.toggle('is-kept', !next && held && (!line.hidden || line.classList.contains('is-kept')));
            now = next;
            line.hidden = !next;
        },
        paint(largest, playing) {
            // (Only its room is kept while a step is held: with other words it could be of another height.)
            if (line.classList.contains('is-kept')) return;
            // (Between two pictures, each zoom, the words stay as they are, or the figures would jump: #1512. Only what was read goes: it was of the range before.)
            if (!largest?.waiting) { calibrated = largest?.peak?.calibrated !== false; none = largest?.point ? '' : largest?.text ?? ''; }
            const beyond = !!largest?.asked && largest.point?.drawn === false;
            // (A button that had the keys and goes away while the next picture is on its way would leave them nowhere.)
            const keyed = [show, compared, base].find(button => button === line.ownerDocument.activeElement);
            place.textContent = largest?.asked ? largest.text + (beyond ? strings.stageDeltaOutside : '') : none;
            show.hidden = !beyond;
            show.textContent = beyond ? strings.stageDeltaShow : '';
            const html = now ? conclusionHtml(strings, now) : '';
            if (html !== written) say.innerHTML = written = html;
            // (In the room of the step and the region, which the figure's title says too: the figures do not move for it.)
            note.textContent = now ? conclusionOf(strings, calibrated, largest?.asked ? { ...now, step: '' } : now) : '';
            const band = largest?.asked ? largest.bandText : '';
            read.setAttribute('aria-disabled', String(!largest?.point));
            compared.textContent = `${playing === 'compared' ? '■' : '▶'} ${roleName(now?.compared.slot ?? 1, strings)}`;
            base.textContent = `${playing === 'base' ? '■' : '▶'} ${strings.entryBase}`;
            compared.setAttribute('aria-pressed', String(playing === 'compared'));
            base.setAttribute('aria-pressed', String(playing === 'base'));
            listen.textContent = band && strings.stageConclusionListen.replace('{band}', band);
            listen.hidden = compared.hidden = !band;
            base.hidden = !band || !now?.base.heard;
            if (keyed?.hidden) read.focus();
        },
        words: () => ({
            said: !now ? [] : [...say.childNodes].map(node => {
                const slot = (node as Partial<HTMLElement>).dataset?.slot;
                return { text: node.textContent ?? '', ...(slot === undefined ? {} : { color: ROLE_COLORS[Number(slot)] ?? now?.compared.colour }) };
            }),
            of: now ? conclusionOf(strings, calibrated, now) : '',
        }),
    };
}
