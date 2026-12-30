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

type Strings = Pick<UiStrings, 'stageConclusionHigher' | 'stageConclusionLower' | 'stageConclusionOf' | 'stageConclusionUncalibrated' | 'stageConclusionListen' | 'stageConclusionHandOver'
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
        + `<div class="stage-conclusion-words"><p class="stage-conclusion-say" data-stage-conclusion></p>`
        // What the sentence is of; then the Δ as the Figure words it, or why there is none.
        + `<p class="stage-conclusion-note"><span data-stage-conclusion-of></span> <span class="compare-value" data-stage-figure-headline></span></p></div>`
        + `<div class="stage-conclusion-acts"><span data-stage-conclusion-listen>${escapeHtml(strings.stageConclusionListen)}</span>`
        + `<button type="button" class="tb-btn stage-delta-listen" data-action="stage-delta-listen" aria-pressed="false"></button>`
        + `<button type="button" class="tb-btn stage-delta-listen" data-action="stage-delta-listen-base" aria-pressed="false" data-hint="${escapeHtml(strings.hintStageBaseListen)}" aria-description="${escapeHtml(strings.hintStageBaseListen)}">▶ ${escapeHtml(strings.entryBase)}</button>`
        + `<button type="button" class="tb-btn" data-action="stage-conclusion-report" data-hint="${escapeHtml(reportHint)}" aria-description="${escapeHtml(reportHint)}">${escapeHtml(strings.stageConclusionHandOver)}</button></div></section>`;
}

/** How much of a long name stays in sight at its end: where it differs from the other's, if that is whole words of it; else its last word (the run number) and the extension, and its head says the rest. */
function endOf(characters: readonly string[], text: string, other: string): number {
    const tail = tailLength(characters, sharedEnd(new Set([text, other])));
    const before = characters[characters.length - tail - 1];
    return /[_\-\s.]/u.test(before) ? tail : tailLength(characters, /\.\w{1,5}$/u.exec(text)?.[0].length ?? 0);
}

/** A long name gives way in its middle; on a narrow page its role stands for it (`data-role`, compareStyles.ts). */
function nameHtml(strings: Strings, text: string, slot: number, other: string, colour?: string): string {
    const characters = graphemes(text);
    // (The base group's median is no recording's name: its words stay.)
    const cut = text !== strings.stageConclusionGroup && text !== strings.stageConclusionGroupMean && characters.length > NAME_TAIL + HEAD_LEAST ? characters.length - endOf(characters, text, other) : 0;
    const head = characters.slice(0, cut).join('');
    return `<b class="stage-conclusion-name" data-slot="${slot}"${hasNumber(slot) || !colour ? '' : ` style="box-shadow: inset 0 -3px 0 ${escapeHtml(colour)}"`} data-role="${escapeHtml(roleName(slot, strings))}" title="${escapeHtml(text)}">${head ? `<span class="stage-conclusion-head">${escapeHtml(head)}</span>` : ''}<span class="stage-conclusion-tail">${escapeHtml(characters.slice(cut).join(''))}</span></b>`;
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
    const say = query('[data-stage-conclusion]'), delta = query('[data-stage-figure-headline]'), note = query('[data-stage-conclusion-of]'), listen = query('[data-stage-conclusion-listen]');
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
            const html = now ? conclusionHtml(strings, peak, now) : '';
            if (html !== written) say.innerHTML = written = html;
            note.textContent = now ? conclusionOf(strings, peak, now) : '';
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
            of: !now ? '' : note.textContent || delta.textContent || '',
        }),
    };
}
