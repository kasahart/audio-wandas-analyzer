/**
 * "?" / F1 or the footer's "? Help": the app's flow in three lines, then the keys of every view, the one on show first,
 * and what the screens' symbols and colours mean. It is modal: while it is open it takes every key (Tab moves within it), and ?, F1, Esc or a click outside closes it.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { eventTarget } from './domAdapter';
import { hintAttr, setHint } from './hintFooter';
import { isTextEntryTarget, keyRouterFor } from '../../shell/keyRouter';
import { HELP_SECTIONS, type HelpView, type KeyRow } from './shortcuts';

export interface Help {
    open(view: HelpView): void;
    close(): boolean;
    isOpen(): boolean;
    /** Takes off its key context (keyRouter's clean-up promise), for an owner that tears it down. */
    dispose(): void;
}

/** A row's keys in the page's language: the keys keep their names, the words beside them are `helpKeyWords`'s. */
export function keyText(row: KeyRow, strings: UiStrings): string {
    if (row.shortcutKey) return strings[row.shortcutKey];
    return strings.helpKeyWords.split('\n').map(line => line.split('\t'))
        .reduce((text, [word, shown]) => text.replace(new RegExp(`\\b${word}\\b`, 'g'), shown), row.shortcut);
}

function keyRows(rows: readonly KeyRow[], strings: UiStrings): string {
    return rows.map(row => `<tr><th scope="row">${escapeHtml(keyText(row, strings))}</th><td>${escapeHtml(strings[row.labelKey])}</td></tr>`).join('');
}

/** A list's items, one per line of `text`. */
function lineItems(text: string): string {
    return text.split(/\r?\n/).filter(line => line.trim()).map(line => `<li>${escapeHtml(line)}</li>`).join('');
}

function symbolRows(list: string): string {
    return list.split('\n').map(line => {
        const [symbol, meaning] = line.split('\t');
        return `<tr><th scope="row">${escapeHtml(symbol)}</th><td>${escapeHtml(meaning ?? '')}</td></tr>`;
    }).join('');
}

/** A new issue on GitHub with the short form (.github/ISSUE_TEMPLATE/feedback.yml): the version and the edition are filled in, and nothing of what is open. */
export function feedbackUrl(version: string, edition: string): string {
    return `https://github.com/kasahart/audio-wandas-analyzer/issues/new?template=feedback.yml&version=${encodeURIComponent([version, edition].filter(Boolean).join(' '))}`;
}

/** `view` says which view is on show when ? or F1 is pressed; `edition`: the browser version or VS Code, named in a report. */
export function installHelpOverlay(document: Document, window: Pick<Window, 'addEventListener'>, strings: UiStrings, view: () => HelpView, edition = ''): Help {
    const overlay = document.createElement('div');
    overlay.id = 'help-overlay';
    overlay.className = 'screen-help';
    overlay.setAttribute('data-screen-help', '');
    overlay.setAttribute('role', 'dialog');
    overlay.setAttribute('aria-modal', 'true');
    overlay.setAttribute('aria-label', strings.screenHelpTitle);
    overlay.hidden = true;
    document.body.append(overlay);
    let returnFocus: HTMLElement | null = null;
    // The keys alone left the help undiscoverable: a button in the footer opens it in every view.
    const openButton = document.createElement('button');
    openButton.type = 'button';
    openButton.id = 'help-open-btn';
    openButton.className = 'tb-btn';
    openButton.setAttribute('data-action', 'help-open');
    openButton.setAttribute('aria-haspopup', 'dialog');
    setHint(openButton, strings.hintHelpOpen);
    openButton.textContent = strings.helpOpen;
    const version = document.getElementById('app-version');
    if (version) version.before(openButton);
    else (document.getElementById('app-footer') ?? document.body).append(openButton);
    // A press keeps the focus where it was: the help then lists that view's keys first (as ? does) and gives the focus back to it.
    openButton.addEventListener('mousedown', event => event.preventDefault());
    openButton.addEventListener('click', () => { if (overlay.hidden) open(view()); else close(); });

    function open(current: HelpView): void {
        returnFocus = document.activeElement as HTMLElement | null;
        const sections = [...HELP_SECTIONS].sort((a, b) => Number(b.view === current) - Number(a.view === current));
        overlay.innerHTML = `<div class="screen-help-box">
            <div class="screen-help-head"><strong>${escapeHtml(strings.screenHelpTitle)}</strong><span data-screen-help-version>${escapeHtml(version?.textContent ?? '')}</span><a data-help-feedback href="${escapeHtml(feedbackUrl(version?.textContent ?? '', edition))}" target="_blank" rel="noopener noreferrer"${hintAttr(strings.hintHelpFeedback)}>${escapeHtml(strings.helpFeedback)}</a><button type="button" id="help-close-btn" class="tb-btn" data-action="help-close">${escapeHtml(strings.helpClose)}</button></div>
            <ol class="screen-help-flow" data-screen-help-flow>${lineItems(strings.helpFlow)}</ol>
            <section class="screen-help-reading" data-screen-help-reading><h3>${escapeHtml(strings.helpSpectrogramTitle)}</h3><ul>${lineItems(strings.helpSpectrogram)}</ul></section>
            <div class="screen-help-tables">
                ${sections.map(section => `<section data-help-section="${section.view}"${section.view === current ? ' data-screen-help-keys aria-current="true"' : ''}>`
                    + `<h3>${escapeHtml(strings[section.titleKey])}</h3><table>${keyRows(section.rows, strings)}</table></section>`).join('')}
                <section data-help-section="symbols"><h3>${escapeHtml(strings.helpSectionSymbols)}</h3><table data-screen-help-symbols>${symbolRows(strings.screenHelpSymbols)}</table></section>
            </div>
        </div>`;
        overlay.hidden = false;
        overlay.querySelector<HTMLElement>('#help-close-btn')?.focus();
    }
    function close(): boolean {
        if (overlay.hidden) return false;
        overlay.hidden = true;
        returnFocus?.focus?.();
        return true;
    }
    overlay.addEventListener('click', event => {
        const target = eventTarget(event);
        if (target === overlay || target?.closest?.('[data-action="help-close"]')) close();
    });
    /** aria-modal: Tab stays in the dialog. It runs in the help's key context: a context behind it (the maximized
     * entry table) would otherwise take Tab on the close button, and the router stops every other listener. */
    function trapTab(event: KeyboardEvent): void {
        const focusable = Array.from(overlay.querySelectorAll<HTMLElement>('button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'));
        const first = focusable[0], last = focusable[focusable.length - 1];
        if (!first) { event.preventDefault(); return; }
        const at = focusable.indexOf(document.activeElement as HTMLElement);
        const wraps = at < 0 || (event.shiftKey ? at === 0 : at === focusable.length - 1);
        if (wraps) {
            (event.shiftKey ? last : first).focus();
            event.preventDefault();
        }
    }
    const SCROLL_LINE = 40;
    function scrollHelp(key: string): boolean {
        const box = overlay.querySelector<HTMLElement>('.screen-help-box');
        if (!box) return false;
        const page = Math.max(SCROLL_LINE, box.clientHeight - SCROLL_LINE);
        const by: Record<string, number> = { ArrowDown: SCROLL_LINE, ArrowUp: -SCROLL_LINE, PageDown: page, PageUp: -page };
        if (key === 'Home') box.scrollTop = 0;
        else if (key === 'End') box.scrollTop = box.scrollHeight;
        else if (key in by) box.scrollTop += by[key];
        else return false;
        return true;
    }
    const removeKeys = keyRouterFor(window).add({
        layer: 'help',
        keydown(event) {
            const toggle = event.key === '?' || event.key === 'F1';
            if (!overlay.hidden) {
                if (event.key === 'Tab') { trapTab(event); return true; }
                // The help can be taller than the window: the scrolling keys scroll it, and reach nothing behind it.
                if (scrollHelp(event.key)) { event.preventDefault(); return true; }
                // Enter and Space still press the close button.
                const pressing = (event.key === 'Enter' || event.key === ' ') && overlay.contains(event.target as Node);
                if (!pressing) event.preventDefault();
                if (toggle || event.key === 'Escape') close();
                return true;
            }
            // "?" typed into a field is a character; F1 always opens.
            if (!toggle || (event.key === '?' && isTextEntryTarget(event.target))) return false;
            event.preventDefault();
            open(view());
            return true;
        },
    });
    return { open, close, isOpen: () => !overlay.hidden, dispose: removeKeys };
}
