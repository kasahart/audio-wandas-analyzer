/**
 * The comparison's first line: the point of largest difference in the range shown (where, which recording is higher and
 * by how much), with what that is the difference of. It is that one point, not a verdict on the recordings (#1404); beside it the two recordings through that band, and the result written out
 * (docs/display-rules.md R7). Every number is the Figure's own text (figure.ts `headlinePeak`): none is worked out here.
 */
import type { HeadlinePeak } from '../../figure/index';
import type { UiStrings } from '../../../shared/i18n/strings';
import { graphemes } from '../../../shared/utils/graphemes';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { ROLE_COLORS } from '../../../shared/gui/roleColors';
import { hasNumber, roleName } from '../../../shared/gui/roleNames';
import { HEAD_LEAST, NAME_TAIL, sharedEnd, tailLength } from '../common/nameTail';

type Strings = Pick<UiStrings, 'stageConclusionHigher' | 'stageConclusionLower' | 'stageConclusionOf' | 'stageConclusionMore' | 'stageConclusionUncalibrated' | 'stageConclusionListen' | 'stageConclusionHandOver'
    | 'ariaStageConclusion' | 'compareReportHint' | 'stageConclusionGroup' | 'stageConclusionGroupMean' | 'dsSlotCompare' | 'entryBase' | 'hintStageBaseListen'>;

/** What the sentence is of, besides the Figure's peak. */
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
        // What the sentence is of; then the Δ as the Figure words it, or why there is none.
        + `<p class="stage-conclusion-note"><span data-stage-conclusion-of></span> <span data-stage-conclusion-more>${escapeHtml(strings.stageConclusionMore)}</span> <span class="compare-value" data-stage-figure-headline></span></p>`
        + `<div class="stage-conclusion-acts" data-more="${escapeHtml(strings.stageConclusionMore)}"><span data-stage-conclusion-listen>${escapeHtml(strings.stageConclusionListen)}</span>`
        + `<button type="button" class="tb-btn stage-delta-listen" data-action="stage-delta-listen" aria-pressed="false"></button>`
        + `<button type="button" class="tb-btn stage-delta-listen" data-action="stage-delta-listen-base" aria-pressed="false" data-hint="${escapeHtml(strings.hintStageBaseListen)}" aria-description="${escapeHtml(strings.hintStageBaseListen)}">▶ ${escapeHtml(strings.entryBase)}</button>`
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

/** A long name gives way around the part that tells it from the other; on a narrow page its role stands for it (`data-role`, compareStyles.ts). */
function nameHtml(strings: Strings, text: string, slot: number, other: string, colour?: string): string {
    const characters = graphemes(text);
    // (The base group's median is no recording's name: its words stay.)
    const { kept, differs } = text !== strings.stageConclusionGroup && text !== strings.stageConclusionGroupMean ? nameCuts(text, other) : { kept: 0, differs: 0 };
    const part = (from: number, to?: number): string => escapeHtml(characters.slice(from, to).join(''));
    const head = kept ? `<span class="stage-conclusion-head">${part(0, kept)}</span>` : '';
    // (bdi: the lead is cut at its start by its direction, which must not reorder its characters.)
    const tail = differs > kept ? `<span class="stage-conclusion-lead"><bdi dir="ltr">${part(kept, differs)}</bdi></span><span class="stage-conclusion-differs">${part(differs)}</span>` : part(kept);
    return `<b class="stage-conclusion-name" data-slot="${slot}"${hasNumber(slot) || !colour ? '' : ` style="box-shadow: inset 0 -3px 0 ${escapeHtml(colour)}"`} data-role="${escapeHtml(roleName(slot, strings))}" title="${escapeHtml(text)}">${head}<span class="stage-conclusion-tail">${tail}</span></b>`;
}

/** The sentence, each recording's name in its role's colour; empty with no peak a sentence can be made of. */
export function conclusionHtml(strings: Strings, peak: HeadlinePeak | null, of: Compared): string {
    if (!peak) return '';
    const parts: Record<string, string> = { compared: nameHtml(strings, of.compared.name, of.compared.slot, of.base.name, of.compared.colour), base: nameHtml(strings, of.base.name, 0, of.compared.name), at: `<b>${escapeHtml(peak.at)}</b>`, amount: `<b>${escapeHtml(peak.amount)}</b>` };
    // (Filled in one pass: a recording's name with a brace in it is not a place to fill.)
    const said = peak.above ? strings.stageConclusionHigher : strings.stageConclusionLower;
    return escapeHtml(said).replace(/\{(\w+)\}/g, (whole, key: string) => parts[key] ?? whole);
}

/** What else is in the difference of recordings not calibrated (first: a narrow page cuts the end), then what the sentence is of: the step, the region, the range looked in. */
export function conclusionOf(strings: Strings, peak: HeadlinePeak | null, of: Compared): string {
    if (!peak) return '';
    const what = !of.step ? '' : strings.stageConclusionOf.replace(/\{(step|region|range)\}/g, (_, key: string) => (key === 'step' ? of.step : key === 'range' ? peak.range : of.region ? ` · ${of.region}` : ''));
    return [...(peak.calibrated ? [] : [strings.stageConclusionUncalibrated]), ...(what ? [what] : [])].join(' ');
}

export interface ConclusionLine {
    /** What the line is of now; null: nothing is compared. While a step is `held` the line keeps its room, so the step stays under the pointer (#1285). */
    of(next: Compared | null, held?: boolean): void;
    /** The Figure's peak, or what is listened to, changed. */
    paint(peak: HeadlinePeak | null, playing: 'compared' | 'base' | null, band: boolean): void;
    /** What the line says now, for the report's page: the sentence (empty with none; each recording's name with its line's colour, as painted now), and what it is of, or the Δ as the Figure words it. */
    words(): { said: ReadonlyArray<{ text: string; color?: string }>; of: string };
}

export function createConclusionLine(line: HTMLElement, strings: Strings): ConclusionLine {
    const query = (selector: string): HTMLElement => {
        const found = line.querySelector<HTMLElement>(selector);
        if (!found) throw new Error(`the conclusion's line has no ${selector}`);
        return found;
    };
    const say = query('[data-stage-conclusion]'), delta = query('[data-stage-figure-headline]'), note = query('[data-stage-conclusion-of]'), listen = query('[data-stage-conclusion-listen]'), noteLine = query('.stage-conclusion-note');
    const compared = query('[data-action="stage-delta-listen"]'), base = query('[data-action="stage-delta-listen-base"]');
    let now: Compared | null = null, written = '';
    return {
        of(next, held = false) {
            // (Only the room it had: with no line before the press, none is made.)
            line.classList.toggle('is-kept', !next && held && (!line.hidden || line.classList.contains('is-kept')));
            now = next;
            line.hidden = !next;
        },
        paint(peak, playing, band) {
            // (Only its room is kept while a step is held: with other words it could be of another height.)
            if (line.classList.contains('is-kept')) return;
            const says = now ? conclusionOf(strings, peak, now) : '';
            // Between two pictures (each zoom) it is empty: it keeps the lines it had, or the figures would jump (#1512).
            // (Out of sight it has no height to keep: its own least height is there when it is back.)
            const height = noteLine.getBoundingClientRect().height;
            if (says || !height) noteLine.style.minHeight = '';
            else if (note.textContent) noteLine.style.minHeight = `${height}px`;
            const html = now ? conclusionHtml(strings, peak, now) : '';
            if (html !== written) say.innerHTML = written = html;
            note.textContent = says;
            compared.textContent = `${playing === 'compared' ? '■' : '▶'} ${roleName(now?.compared.slot ?? 1, strings)}`;
            base.textContent = `${playing === 'base' ? '■' : '▶'} ${strings.entryBase}`;
            compared.setAttribute('aria-pressed', String(playing === 'compared'));
            base.setAttribute('aria-pressed', String(playing === 'base'));
            // With no band to listen through (a Δ over time) the first button says why (compareOverlay.ts).
            listen.hidden = !band;
            base.hidden = !band || !now?.base.heard;
        },
        words: () => ({
            said: !now ? [] : [...say.childNodes].map(node => {
                const slot = node instanceof HTMLElement ? node.dataset.slot : undefined;
                return { text: node.textContent ?? '', ...(slot === undefined ? {} : { color: ROLE_COLORS[Number(slot)] ?? now?.compared.colour }) };
            }),
            of: !now ? '' : note.textContent ? `${note.textContent} ${strings.stageConclusionMore}` : delta.textContent || '',
        }),
    };
}
