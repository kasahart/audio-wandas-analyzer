/**
 * The findings of the folder opened (#1412): its button in the top row, and a strip over the results that shows one
 * finding at a time: what it says, the difference it names beside the one this page worked out for the same place, and
 * the verdict on it. Opened, a finding puts its base and its recording in their slots with its steps, and its number on
 * the figures (screens/markedPlace.ts) and in the table. The page states only what it computed: the finding's text is
 * quoted, and no finding is said to be right. A person writes one of the comparison on screen here too (#1531): what
 * differs is theirs to say, or a program's, and never the page's own.
 */
import { AUTHOR_MOST, readFindings, TEXT_MOST, withVerdicts, type Finding, type FindingNote, type FindingsFault, type FindingVerdict, type Verdict, FINDINGS_NAME, VERDICTS } from '../../../shared/findings/findings';
import type { FindingNoteMessage, FindingsMessage, FindingVerdictMessage, FindingVerdictResultMessage } from '../../../shared/findings/findingsMessages';
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import { signedText } from '../../../shared/utils/numberText';
import { authorWords, type ComparedFinding } from '../../../shared/findings/findingWords';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import type { HeadlinePeak } from '../../figure/index';
import type { MarkedPlace } from '../../screens/pictureFrame';

/** Two differences are the same where they are within what one decimal can tell (dB). */
export const SAME_WITHIN_DB = 0.1;

export interface FindingsPanelDeps {
    document: Document;
    strings: UiStrings;
    post(message: FindingVerdictMessage | FindingNoteMessage): void;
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
    /** A recording's name as the page calls it. */
    nameOf(filePath: string): string;
    /** The steps, the region and the channel these two are compared with on screen, as a Recipe that opens it again; null: none that one can say. */
    stepsNow(files: { base: string; recording: string }): Finding['recipe'];
    /** The name last written under a finding, kept with the page's settings. */
    author: { last(): string; keep(name: string): void };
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
    /** The words of the same findings, each after its number, for the table written as CSV. */
    words(this: void, filePath: string): string;
    /** The findings about these recordings against this base, those rejected last. */
    about(this: void, base: string, recordings: readonly string[]): ComparedFinding[];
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
    /** The findings of the folder's file, and those written of recordings no file of a folder can name: they are the page's until it closes. */
    let inFile: Finding[] = [], onPage: Array<Finding & { files: { base: string; recording: string } }> = [], ready = false;
    /** The finding being written, of the two recordings compared as it was begun (`of`: the one changed; null: a new one); `request`: on its way to the host. */
    let writing: { files: { base: string; recording: string }; of: Finding | null; request?: string } | null = null;
    /** A finding being taken away, by its request; and the one whose button asks once more. */
    let removing = '', surely = '';
    /** The findings written, changed or taken away on their way to the host, by request: each answer is taken in, its form closed or not. */
    const sent = new Set<string>();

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
        + `<div class="finding-form" data-finding-form hidden><p class="finding-form-of" data-finding-form-of></p><textarea rows="2" data-finding-words aria-label="${escapeHtml(strings.findingWords)}" placeholder="${escapeHtml(strings.findingWords)}"></textarea>`
        + `<div class="finding-line"><label>${escapeHtml(strings.findingAuthor)} <input type="text" data-finding-author></label><span class="finding-where" data-finding-where></span>${buttonHtml('data-action="finding-save"', strings.findingSave)}${buttonHtml('data-action="finding-cancel"', strings.findingCancel)}</div></div>`
        + `<div class="finding-line"><span class="finding-by" data-finding-by></span><span class="finding-value" aria-live="polite"><span data-finding-value></span> <b data-finding-mark></b></span>${buttonHtml('data-action="finding-open"', strings.findingOpen)}`
        + buttonHtml('data-action="finding-edit"', strings.findingEdit) + buttonHtml('data-action="finding-remove"', strings.findingRemove)
        + `<span class="finding-verdicts" role="group" aria-label="${escapeHtml(strings.findingVerdict)}">${VERDICTS.map(verdict => buttonHtml('data-action="finding-verdict"', wordOf[verdict], ` data-verdict="${verdict}" aria-pressed="false"`)).join('')}</span></div>`
        + `<div class="finding-line finding-reason" data-finding-reason hidden><label>${escapeHtml(strings.findingReason)} <input type="text" maxlength="2000" data-finding-reason-text></label>${buttonHtml('data-action="finding-reason-save"', strings.findingReasonSave)}</div>`
        + '<div class="findings-list" id="findings-list" data-findings-list hidden></div>';
    const part = <T extends HTMLElement>(selector: string): T => {
        const found = strip.querySelector<T>(selector);
        if (!found) throw new Error(`findings: no ${selector} in the strip`);
        return found;
    };
    const reason = part<HTMLInputElement>('[data-finding-reason-text]'), list = part<HTMLElement>('[data-findings-list]');
    const words = part<HTMLTextAreaElement>('[data-finding-words]'), by = part<HTMLInputElement>('[data-finding-author]');
    words.maxLength = TEXT_MOST;
    by.maxLength = AUTHOR_MOST;

    const current = (): Finding | undefined => findings[at];
    const slashed = (path: string): string => path.replaceAll('\\', '/');
    /** Where a recording named by a finding is: below the folder of the findings, and nowhere else. */
    const pathOf = (name: string): string => `${folder}/${name}`;
    /** A recording's findings that are not rejected, by their numbers in the list. One kept on the page alone names its file itself. */
    const standing = (filePath: string): Array<{ number: number; text: string }> => findings.flatMap((finding, index) => {
        const own = onPage.find(item => item === finding)?.files.recording ?? pathOf(finding.recording);
        return finding.verdict !== 'rejected' && slashed(own) === slashed(filePath) ? [{ number: index + 1, text: finding.text }] : [];
    });
    const filesOf = (finding: Finding): { base: string; recording: string } | null => {
        const own = onPage.find(item => item === finding);
        if (own) return own.files;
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
    /** A recording's path below the findings' folder; null: it lies elsewhere. */
    const nameOf = (path: string): string | null => (slashed(path).startsWith(`${folder}/`) ? slashed(path).slice(folder.length + 1) : null);
    /** Whether a finding of these two can be kept with the folder's: in its file, or by the browser. */
    const keeps = (files: { base: string; recording: string }): boolean => ready && !fault && (goes === 'kept' || rootPath !== '') && nameOf(files.base) !== null && nameOf(files.recording) !== null;
    const numbersAgain = (): void => { findings = [...inFile, ...onPage]; at = Math.min(at, Math.max(0, findings.length - 1)); };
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
        const starts = document.querySelectorAll<HTMLElement>('[data-action="finding-write"]'), may = !!deps.compared();
        starts.forEach(item => { item.setAttribute('aria-disabled', String(!may)); });
        button.hidden = !findings.length && !fault;
        write(button, `${strings.findings}${findings.length ? ` ${findings.length}` : ''}`);
        button.setAttribute('aria-pressed', String(shown && !deps.covered()));
        const broken = fault && !findings.length ? fault : null;
        strip.hidden = !writing && (!shown || (!finding && !fault));
        strip.dataset.fault = String(!!broken && !writing);
        strip.dataset.writing = String(!!writing);
        part('[data-finding-form]').hidden = !writing;
        if (writing) return;
        if (broken) { write(part('[data-finding-text]'), faultWords(broken)); return; }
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
        const own = finding.author?.kind === 'person';
        write(part('[data-finding-by]'), authorWords(strings, finding.author));
        part('[data-action="finding-edit"]').hidden = part('[data-action="finding-remove"]').hidden = !own;
        write(part('[data-action="finding-remove"]'), surely === finding.id ? strings.findingRemoveSurely : strings.findingRemove);
        // (A person's words stand as theirs; a verdict is asked for on a program's, and on those no one is named for.)
        part('.finding-verdicts').hidden = own && !finding.verdict;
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
        surely = '';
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
        for (const item of given.values()) inFile = inFile.map(finding => (finding.id === item.id && finding.text === item.text ? { ...finding, verdict: item.verdict, reason: item.reason } : finding));
        numbersAgain();
    }
    function take(next: string): void {
        const read = readFindings(next), id = current()?.id;
        file = next;
        fault = 'fault' in read ? read : null;
        inFile = 'fault' in read ? [] : read.findings;
        overlay();
        at = Math.max(0, findings.findIndex(finding => finding.id === id));
        paint();
        deps.markedChanged();
    }
    /** The next finding that is not rejected, that way round; else the next one. */
    function step(by: 1 | -1): void {
        const count = findings.length, places = Array.from({ length: count }, (_, n) => (at + by * (n + 1) + count * (n + 1)) % count);
        const next = places.find(index => findings[index].verdict !== 'rejected') ?? places[0];
        if (next !== undefined && next !== at) open(next);
    }
    /** Opens the strip to write a finding of the two recordings compared, or to change one (`of`). */
    function begin(of: Finding | null): void {
        const files = of ? filesOf(of) : deps.compared();
        // (One is open already: what is typed in it stays.)
        if (writing) { words.focus(); return; }
        if (!files) { deps.say(strings.hintFindingWriteNot); return; }
        keepReason();
        writing = { files, of };
        words.value = of?.text ?? '';
        by.value = of?.author?.name ?? deps.author.last();
        write(part('[data-finding-form-of]'), fillTemplate(strings.stageConclusionCompared, { compared: deps.nameOf(files.recording), base: deps.nameOf(files.base) }));
        const goesTo = onPage.some(item => item === of) || !keeps(files) ? strings.findingWherePage : fillTemplate(goes === 'kept' ? strings.findingWhereBrowser : strings.findingWhereFile, { file: FINDINGS_NAME });
        write(part('[data-finding-where]'), of || deps.stepsNow(files) ? goesTo : `${goesTo} · ${strings.findingWhereNoSteps}`);
        paint();
        words.focus();
    }
    function settled(): void {
        surely = '';
        if (!findings.length) shown = false;
        paint();
        deps.markedChanged();
    }
    function done(id: string | null): void {
        writing = null;
        if (id !== null) { shown = true; at = Math.max(0, findings.findIndex(finding => finding.id === id)); }
        settled();
        if (id !== null) document.querySelector<HTMLElement>('[data-action="finding-write"]')?.focus();
    }
    /** What is written goes to the folder's file or the browser's keeping by way of the host, or stays on the page. */
    function put(files: { base: string; recording: string }, of: Finding | null, said: string | null, author: string): string | null {
        const own = onPage.find(item => item === of), id = of?.id ?? `note-${Date.now().toString(36)}-${(asked += 1).toString(36)}`;
        if (own || (!of && !keeps(files))) {
            const finding = { ...(of ?? { id, recording: files.recording, base: files.base, band: null, differenceDb: null, recipe: deps.stepsNow(files), recordingContent: null, baseContent: null }), text: said ?? '', verdict: null, reason: '', author: { name: author, kind: 'person' as const }, writtenAt: new Date().toISOString(), files };
            onPage = said === null ? onPage.filter(item => item !== own) : own ? onPage.map(item => (item === own ? finding : item)) : [...onPage, finding];
            numbersAgain();
            return null;
        }
        const requestId = `finding-note-${asked += 1}`;
        const note: FindingNote = of ? { id, text: said, was: of.text, author, recording: of.recording, base: of.base, recipe: null, recordingContent: null, baseContent: null }
            : { id, text: said, was: null, author, recording: nameOf(files.recording) ?? '', base: nameOf(files.base) ?? '', recipe: deps.stepsNow(files), recordingContent: deps.contentOf(files.recording) ?? null, baseContent: deps.contentOf(files.base) ?? null };
        sent.add(requestId);
        deps.post({ type: 'finding-note', requestId, rootPath, folder, note });
        return requestId;
    }
    function saveWords(): void {
        if (!writing || writing.request) return;
        const said = words.value.trim(), author = by.value.trim();
        if (!said) { words.focus(); return; }
        deps.author.keep(author);
        const before = new Set(findings.map(item => item.id)), { files, of } = writing, request = put(files, of, said, author);
        if (request) writing.request = request;
        else done(of?.id ?? findings.find(item => !before.has(item.id))?.id ?? null);
    }
    /** The host's answer to a finding written, changed or taken away; whether it was one. */
    function noteAnswered(answer: FindingVerdictResultMessage): boolean {
        const mine = writing?.request === answer.requestId;
        if (!sent.delete(answer.requestId)) return false;
        if (removing === answer.requestId) removing = '';
        if ('error' in answer) {
            // (What was typed stays in the form.)
            if (writing && mine) delete writing.request;
            deps.say(fillTemplate(strings.findingNoteNotKept, { why: answer.error }));
            paint();
            return true;
        }
        const before = new Set(findings.map(item => item.id)), of = mine ? writing?.of?.id : undefined;
        take(answer.file);
        // (Its form was closed, or another is open by now: that one stays as it is.)
        if (mine) done(of ?? findings.find(item => !before.has(item.id))?.id ?? null); else settled();
        return true;
    }
    // (The page's own keys are not for what is typed here.)
    part('[data-finding-form]').addEventListener('keydown', event => {
        event.stopPropagation();
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey || event.target === by) && !event.isComposing) { event.preventDefault(); saveWords(); }
        else if (event.key === 'Escape' && !event.isComposing && words.value.trim() === (writing?.of?.text ?? '')) done(null);
    });
    reason.addEventListener('input', () => { reason.dataset.typed = 'true'; });
    reason.addEventListener('change', keepReason);
    return {
        strip, button,
        forget(root) {
            rootPath = root;
            findings = []; inFile = []; onPage = []; ready = false; writing = null; removing = ''; surely = ''; fault = null; file = ''; written = ''; at = 0; shown = false; listed = false; rejectedToo = false; here = undefined;
            given.clear();
            sent.clear();
            reason.dataset.typed = 'false';
            delete reason.dataset.of;
            paint();
        },
        handle(message) {
            if (message.type === 'findings') {
                const read = message as FindingsMessage;
                goes = read.verdictsGo;
                folder = slashed(read.folder).replace(/\/+$/u, '');
                ready = true;
                if (read.file !== null) take(read.file);
                return true;
            }
            if (message.type !== 'finding-verdict-result') return false;
            const answer = message as FindingVerdictResultMessage;
            if (noteAnswered(answer)) return true;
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
                    if (writing) words.focus();
                    else if (fault && !findings.length) { if (deps.covered()) deps.say(faultWords(fault)); else { shown = !shown; paint(); } }
                    else if (shown && !deps.covered()) { keepReason(); shown = false; paint(); deps.markedChanged(); }
                    else open(at);
                    return true;
                case 'finding-write': begin(null); return true;
                case 'finding-edit': if (finding) begin(finding); return true;
                case 'finding-save': saveWords(); return true;
                case 'finding-cancel': done(null); return true;
                case 'finding-remove': {
                    const files = finding && filesOf(finding);
                    if (!finding || removing) return true;
                    if (surely !== finding.id) { surely = finding.id; paint(); return true; }
                    removing = put(files ?? { base: finding.base, recording: finding.recording }, finding, null, finding.author?.name ?? '') ?? '';
                    if (!removing) done(null);
                    return true;
                }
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
        words: filePath => standing(filePath).map(({ number, text }) => `${number}: ${text}`).join('; '),
        badges(filePath) {
            return standing(filePath).map(({ number }) => `<span class="finding-number" title="${escapeHtml(fillTemplate(strings.findingName, { n: number }))}">${number}</span>`).join('');
        },
        about(base, recordings) {
            const order = (finding: Finding): number => (finding.verdict === 'rejected' ? 1 : 0);
            return findings.flatMap(finding => {
                const files = filesOf(finding);
                return files?.base === base && recordings.includes(files.recording) ? [{ finding, recording: files.recording }] : [];
            }).sort((one, other) => order(one.finding) - order(other.finding)).map(({ finding, recording }) => ({
                text: finding.text, author: finding.author, writtenAt: finding.writtenAt, verdict: finding.verdict, reason: finding.reason, recording, changed: changed(finding),
            }));
        },
        marked: { place, said(peak) { if (peak?.value !== here?.value || (peak === null) !== (here === null)) { here = peak; paint(); } } },
    };
}
