/**
 * The findings of the folder opened (#1412): its button in the top row, and a strip over the results that shows one
 * finding at a time: what it says, the difference it names beside the one this page worked out for the same place, and
 * the verdict on it. Opened, a finding puts its base and its recording in their slots with its steps, and its number on
 * the figures (screens/markedPlace.ts) and in the table. The page states only what it computed: the finding's text is
 * quoted, and no finding is said to be right.
 */
import { readFindings, withVerdicts, type Finding, type FindingsFault, type FindingVerdict, type Verdict, FINDINGS_NAME, VERDICTS } from '../../../shared/findings/findings';
import type { FindingsMessage, FindingVerdictMessage, FindingVerdictResultMessage } from '../../../shared/findings/findingsMessages';
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import { signedText } from '../../../shared/utils/numberText';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import type { HeadlinePeak } from '../../figure/index';
import type { MarkedPlace } from '../../screens/pictureFrame';

/** Two differences are the same where they are within what one decimal can tell (dB). */
export const SAME_WITHIN_DB = 0.1;

export interface FindingsPanelDeps {
    document: Document;
    strings: UiStrings;
    post(message: FindingVerdictMessage): void;
    /** The recording at that very path ('/' between its parts); null: none is listed there. */
    fileAt(path: string): string | null;
    /** The two recordings compared now, one against one, while the comparison is on screen; null: none is. */
    compared(): { base: string; recording: string } | null;
    /** Opens the comparison of a recording with its base, with these steps where the finding brings some. */
    compare(base: string, recording: string, recipe: Finding['recipe'], name: string): void;
    /** Whether the comparison on screen is, now, of the steps and the range the finding brought. */
    onOwnSteps(): boolean;
    /** Whether the strip is out of sight, under the table over the whole window. */
    covered(): boolean;
    /** Puts that table back beside the strip. */
    uncover(): void;
    /** The content of a recording as its analysis read it; undefined while it is not read. */
    contentOf(filePath: string): string | undefined;
    /** Another finding, or none, is marked now: the figures and the table are drawn again. */
    markedChanged(): void;
    /** Saves the findings with the verdicts as a file, where the folder itself cannot be written. */
    save(name: string, json: string): void;
    say(text: string): void;
}

export interface FindingsPanel {
    /** The strip, for the top of the results. */
    strip: HTMLElement;
    /** The button that shows and hides it, for the top row. */
    button: HTMLButtonElement;
    handle(message: { type: string }): boolean;
    /** Another folder, or none: nothing is known of its findings yet. */
    forget(rootPath: string): void;
    act(action: string | undefined, pressed: HTMLElement): boolean;
    /** What is compared may have changed: the strip says what is on screen. */
    sync(this: void): void;
    /** The numbers of a recording's findings that are not rejected, for its row in the table. */
    badges(this: void, filePath: string): string;
    marked: { place(): MarkedPlace | null; said(peak: HeadlinePeak | null | undefined): void };
}

/** The finding's difference beside the page's own, in words; whether the two are the same only where both are of the same steps (`alike`), as other settings alone make other numbers. */
export function valueWords(strings: Pick<UiStrings, 'findingValue' | 'findingHere' | 'findingSame' | 'findingOther' | 'findingNoValue' | 'findingWaiting'>, stated: number | null, here: HeadlinePeak | null | undefined, alike: boolean): { text: string; mark: string; same: boolean | null } {
    const said = stated === null ? '' : fillTemplate(strings.findingValue, { value: signedText(stated) });
    if (here === undefined) return { text: [said, strings.findingWaiting].filter(Boolean).join(' · '), mark: '', same: null };
    if (here === null) return { text: [said, strings.findingNoValue].filter(Boolean).join(' · '), mark: '', same: null };
    const text = [said, fillTemplate(strings.findingHere, { value: signedText(here.value) })].filter(Boolean).join(' · ');
    if (stated === null || !alike) return { text, mark: '', same: null };
    // (A hair over the limit is the limit: 25.7 beside 25.8 is a tenth apart, whatever a double makes of it.)
    const apart = here.value - stated, same = Math.abs(apart) <= SAME_WITHIN_DB + 1e-9;
    return { text, mark: same ? `✓ ${strings.findingSame}` : fillTemplate(strings.findingOther, { value: signedText(apart) }), same };
}

export function createFindingsPanel(deps: FindingsPanelDeps): FindingsPanel {
    const { document, strings } = deps;
    const wordOf: Record<Verdict, string> = { accepted: strings.findingAccept, rejected: strings.findingReject, unsure: strings.findingUnsure };
    let findings: Finding[] = [], fault: FindingsFault | null = null, file = '', goes: FindingsMessage['verdictsGo'] = 'file', rootPath = '', folder = '';
    let at = 0, shown = false, listed = false, rejectedToo = false;
    /** What the comparison last said of the place marked (HeadlinePeak; null: none; undefined: on its way). */
    let here: HeadlinePeak | null | undefined;
    let asked = 0, written = '';
    /** The verdicts on their way to the host, by request: until each is answered the strip shows it as given. */
    const given = new Map<string, FindingVerdict>();

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'tb-btn findings-button';
    button.setAttribute('data-action', 'findings-show');
    button.dataset.hint = strings.hintFindings;
    button.setAttribute('aria-description', strings.hintFindings);
    button.setAttribute('aria-controls', 'findings-strip');
    button.hidden = true;
    const strip = document.createElement('section');
    strip.id = 'findings-strip';
    strip.className = 'findings-strip';
    strip.setAttribute('aria-label', strings.findings);
    strip.hidden = true;
    const buttonHtml = (action: string, text: string, more = ''): string => `<button type="button" class="tb-btn" ${action}${more}>${escapeHtml(text)}</button>`;
    strip.innerHTML = `<div class="finding-line"><b class="finding-count" data-finding-count></b><span class="finding-steps">${buttonHtml('data-action="finding-previous"', '‹', ` aria-label="${escapeHtml(strings.findingPrevious)}"`)}${buttonHtml('data-action="finding-next"', '›', ` aria-label="${escapeHtml(strings.findingNext)}"`)}${buttonHtml('data-action="findings-list"', `${strings.findingList} ▾`, ' aria-expanded="false" aria-controls="findings-list"')}</span>`
        + '<p class="finding-text" data-finding-text></p></div>'
        + `<div class="finding-line"><span class="finding-value" aria-live="polite"><span data-finding-value></span> <b data-finding-mark></b></span>${buttonHtml('data-action="finding-open"', strings.findingOpen)}`
        + `<span class="finding-verdicts" role="group" aria-label="${escapeHtml(strings.findingVerdict)}">${VERDICTS.map(verdict => buttonHtml('data-action="finding-verdict"', wordOf[verdict], ` data-verdict="${verdict}" aria-pressed="false"`)).join('')}</span></div>`
        + `<div class="finding-line finding-reason" data-finding-reason hidden><label>${escapeHtml(strings.findingReason)} <input type="text" maxlength="2000" data-finding-reason-text></label>${buttonHtml('data-action="finding-reason-save"', strings.findingReasonSave)}</div>`
        + '<div class="findings-list" id="findings-list" data-findings-list hidden></div>';
    const part = <T extends HTMLElement>(selector: string): T => {
        const found = strip.querySelector<T>(selector);
        if (!found) throw new Error(`findings: no ${selector} in the strip`);
        return found;
    };
    const reason = part<HTMLInputElement>('[data-finding-reason-text]'), list = part<HTMLElement>('[data-findings-list]');

    const current = (): Finding | undefined => findings[at];
    const slashed = (path: string): string => path.replaceAll('\\', '/');
    /** Where a recording named by a finding is: below the folder of the findings, and nowhere else. */
    const pathOf = (name: string): string => `${folder}/${name}`;
    const filesOf = (finding: Finding): { base: string; recording: string } | null => {
        const base = deps.fileAt(pathOf(finding.base)), recording = deps.fileAt(pathOf(finding.recording));
        return base !== null && recording !== null ? { base, recording } : null;
    };
    /** Whether the comparison on screen is of the finding shown. */
    const onScreen = (): boolean => {
        const finding = current(), files = finding && filesOf(finding), now = deps.compared();
        return shown && !!files && !!now && now.base === files.base && now.recording === files.recording;
    };
    const place = (): MarkedPlace | null => { const band = current()?.band; return band && onScreen() ? { number: at + 1, band } : null; };
    /** Whether a recording is another than when the finding was written. */
    const changed = (finding: Finding): boolean => {
        const files = filesOf(finding);
        const other = (path: string, was: string | null): boolean => { const now = deps.contentOf(path); return was !== null && now !== undefined && now !== was; };
        return !!files && (other(files.recording, finding.recordingContent) || other(files.base, finding.baseContent));
    };
    const listRow = (finding: Finding, index: number): string => `<button type="button" class="finding-row${index === at ? ' is-current' : ''}" data-action="finding-pick" data-index="${index}"${index === at ? ' aria-current="true"' : ''}><span class="finding-number">${index + 1}</span><span class="finding-row-text">${escapeHtml(finding.text)}</span><span class="finding-row-verdict">${escapeHtml(finding.verdict ? wordOf[finding.verdict] : '')}</span></button>`;
    const listHtml = (): string => {
        const rows = findings.map((finding, index) => ({ finding, index })), rejected = rows.filter(({ finding }) => finding.verdict === 'rejected');
        const html = (some: typeof rows): string => some.map(({ finding, index }) => listRow(finding, index)).join('');
        return html(rows.filter(({ finding }) => finding.verdict !== 'rejected'))
            + (rejected.length ? buttonHtml('data-action="findings-rejected"', `${fillTemplate(strings.findingRejected, { n: rejected.length })} ${rejectedToo ? '▾' : '▸'}`, ` aria-expanded="${rejectedToo}"`) + (rejectedToo ? html(rejected) : '') : '')
            + (goes === 'kept' ? buttonHtml('data-action="findings-save"', strings.findingsSave, ` data-hint="${escapeHtml(strings.hintFindingsSave)}" aria-description="${escapeHtml(strings.hintFindingsSave)}"`) : '');
    };
    const write = (element: HTMLElement, text: string): void => { if (element.textContent !== text) element.textContent = text; };
    const faultWords = (found: FindingsFault): string => fillTemplate(found.fault === 'json' ? strings.findingsNotJson : found.fault === 'format' ? strings.findingsNotFormat : strings.findingsNotFinding, { file: FINDINGS_NAME, n: found.fault === 'finding' ? found.number : '' });

    function paint(): void {
        const finding = current();
        button.hidden = !findings.length && !fault;
        write(button, `${strings.findings}${findings.length ? ` ${findings.length}` : ''}`);
        button.setAttribute('aria-pressed', String(shown && !deps.covered()));
        strip.hidden = !shown || (!finding && !fault);
        strip.dataset.fault = String(!!fault);
        if (fault) { write(part('[data-finding-text]'), faultWords(fault)); return; }
        if (!finding || !shown) return;
        const open = onScreen(), files = filesOf(finding), alike = open && deps.onOwnSteps();
        write(part('[data-finding-count]'), fillTemplate(strings.findingCount, { n: at + 1, all: findings.length }));
        write(part('[data-finding-text]'), finding.text);
        const said = !files ? { text: fillTemplate(strings.findingNoFile, { files: [finding.recording, finding.base].filter(name => deps.fileAt(pathOf(name)) === null).join(', ') }), mark: '', same: null }
            : changed(finding) ? { ...valueWords(strings, finding.differenceDb, open && finding.band ? here : null, alike), mark: strings.findingChanged, same: false }
                : open && finding.band ? valueWords(strings, finding.differenceDb, here, alike)
                    : { text: finding.differenceDb === null ? '' : fillTemplate(strings.findingValue, { value: signedText(finding.differenceDb) }), mark: '', same: null };
        write(part('[data-finding-value]'), said.text);
        write(part('[data-finding-mark]'), said.mark);
        part('[data-finding-mark]').dataset.same = String(said.same);
        part('[data-action="finding-open"]').hidden = open || !files;
        strip.querySelectorAll<HTMLElement>('[data-verdict]').forEach(item => item.setAttribute('aria-pressed', String(item.dataset.verdict === finding.verdict)));
        // The reason stays in sight once there is one, whatever the verdict.
        part('[data-finding-reason]').hidden = !(finding.reason || finding.verdict === 'rejected' || finding.verdict === 'unsure');
        if (reason.dataset.of !== finding.id || (document.activeElement !== reason && reason.value !== finding.reason && reason.dataset.typed !== 'true')) { reason.value = finding.reason; reason.dataset.of = finding.id; reason.dataset.typed = 'false'; }
        list.hidden = !listed;
        part('[data-action="findings-list"]').setAttribute('aria-expanded', String(listed));
        const html = listed ? listHtml() : '';
        if (html !== written) {
            const focused = list.contains(document.activeElement) ? (document.activeElement as HTMLElement).dataset : null;
            list.innerHTML = written = html;
            if (focused) [...list.querySelectorAll<HTMLElement>('button')].find(item => item.dataset.action === focused.action && item.dataset.index === focused.index)?.focus();
        }
    }
    function open(index: number): void {
        const finding = findings[index];
        if (!finding) return;
        keepReason();
        at = index;
        shown = true;
        here = undefined;
        const files = filesOf(finding);
        if (files) deps.compare(files.base, files.recording, finding.recipe, fillTemplate(strings.findingName, { n: index + 1 }));
        // (Nothing to compare, and the strip says which recording is missing: it is to be seen.)
        else if (deps.covered()) deps.uncover();
        paint();
        deps.markedChanged();
    }
    /** A reason typed and left (another finding, the strip closed) is the finding's: it is not lost for the want of a press. */
    function keepReason(): void {
        const finding = findings.find(item => item.id === reason.dataset.of);
        if (reason.dataset.typed === 'true' && finding && reason.value.trim() !== finding.reason) judge(finding, finding.verdict, reason.value.trim());
        reason.dataset.typed = 'false';
    }
    function judge(finding: Finding, verdict: Verdict | null, why: string): void {
        const verdictGiven = { id: finding.id, text: finding.text, verdict, reason: why }, requestId = `finding-${asked += 1}`;
        given.set(requestId, verdictGiven);
        overlay();
        deps.post({ type: 'finding-verdict', requestId, rootPath, folder, given: verdictGiven });
        paint();
        deps.markedChanged();
    }
    /** The verdicts not answered yet over the findings as the file has them. */
    function overlay(): void {
        for (const item of given.values()) findings = findings.map(finding => (finding.id === item.id && finding.text === item.text ? { ...finding, verdict: item.verdict, reason: item.reason } : finding));
    }
    function take(next: string): void {
        const read = readFindings(next), id = current()?.id;
        file = next;
        fault = 'fault' in read ? read : null;
        findings = 'fault' in read ? [] : read.findings;
        at = Math.max(0, findings.findIndex(finding => finding.id === id));
        overlay();
        paint();
        deps.markedChanged();
    }
    /** The next finding that is not rejected, that way round; else the next one. */
    function step(by: 1 | -1): void {
        const count = findings.length, places = Array.from({ length: count }, (_, n) => (at + by * (n + 1) + count * (n + 1)) % count);
        const next = places.find(index => findings[index].verdict !== 'rejected') ?? places[0];
        if (next !== undefined && next !== at) open(next);
    }
    reason.addEventListener('input', () => { reason.dataset.typed = 'true'; });
    reason.addEventListener('change', keepReason);
    return {
        strip, button,
        forget(root) {
            rootPath = root;
            findings = []; fault = null; file = ''; written = ''; at = 0; shown = false; listed = false; rejectedToo = false; here = undefined;
            given.clear();
            reason.dataset.typed = 'false';
            delete reason.dataset.of;
            paint();
        },
        handle(message) {
            if (message.type === 'findings') {
                const read = message as FindingsMessage;
                goes = read.verdictsGo;
                folder = slashed(read.folder).replace(/\/+$/u, '');
                if (read.file !== null) take(read.file);
                return true;
            }
            if (message.type !== 'finding-verdict-result') return false;
            const answer = message as FindingVerdictResultMessage;
            // (An answer to the folder before, or to one already forgotten.)
            if (!given.delete(answer.requestId)) return true;
            if ('file' in answer) { take(answer.file); return true; }
            take(file);
            deps.say(fillTemplate(strings.findingNotKept, { why: answer.error }));
            return true;
        },
        act(action, pressed) {
            const finding = current();
            switch (action) {
                case 'findings-show':
                    // (Under the table over the whole window the strip is not seen: the button brings the finding, not takes it off.)
                    if (fault) { if (deps.covered()) deps.say(faultWords(fault)); else { shown = !shown; paint(); } }
                    else if (shown && !deps.covered()) { keepReason(); shown = false; paint(); deps.markedChanged(); }
                    else open(at);
                    return true;
                case 'finding-open': open(at); return true;
                case 'finding-previous': step(-1); return true;
                case 'finding-next': step(1); return true;
                case 'finding-pick': listed = false; open(Number(pressed.dataset.index)); part('[data-action="findings-list"]').focus(); return true;
                case 'findings-list': listed = !listed; paint(); return true;
                case 'findings-rejected': rejectedToo = !rejectedToo; paint(); return true;
                case 'findings-save': {
                    keepReason();
                    // (With the verdicts not answered yet: what is on the strip is what is saved.)
                    const at = new Date().toISOString();
                    deps.save(FINDINGS_NAME, withVerdicts(file, [...given.values()].map(item => ({ ...item, at }))) ?? file);
                    return true;
                }
                case 'finding-reason-save': keepReason(); return true;
                case 'finding-verdict': {
                    const verdict = VERDICTS.find(item => item === pressed.dataset.verdict);
                    // (Pressed again, the verdict is taken back; a reason typed goes with it.)
                    if (finding && verdict) { const why = reason.dataset.of === finding.id ? reason.value.trim() : finding.reason; reason.dataset.typed = 'false'; judge(finding, finding.verdict === verdict ? null : verdict, why); }
                    return true;
                }
                default: return false;
            }
        },
        sync: paint,
        badges(filePath) {
            const path = slashed(filePath);
            const numbers = findings.flatMap((finding, index) => (finding.verdict !== 'rejected' && pathOf(finding.recording) === path ? [index + 1] : []));
            return numbers.map(number => `<span class="finding-number" title="${escapeHtml(fillTemplate(strings.findingName, { n: number }))}">${number}</span>`).join('');
        },
        marked: { place, said(peak) { if (peak?.value !== here?.value || (peak === null) !== (here === null)) { here = peak; paint(); } } },
    };
}
