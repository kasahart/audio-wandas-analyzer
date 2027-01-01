import { escapeHtml } from '../../../shared/utils/webviewEscaping';

export interface HintFooter {
    show(text: string): void;
    clear(): void;
    clearIfShowing(text: string): void;
}

// The footer is pointer-only and aria-hidden, so the hint doubles as the accessible description that title used to provide.
export function hintAttr(text: string): string {
    const value = escapeHtml(text);
    return ' data-hint="' + value + '" aria-description="' + value + '"';
}

// The entry table and the comparison also show it at the pointer (title): their footer line is easy to miss, and
// nothing there sits under the pointer for long the way the waveform does.
export function titledHintAttr(text: string): string {
    return hintAttr(text) + ' title="' + escapeHtml(text) + '"';
}

// For a wrapper such as a <label> whose focusable control carries hintAttr, so the description is not announced twice.
export function hoverHintAttr(text: string): string {
    return ' data-hint="' + escapeHtml(text) + '"';
}

export function setHint(el: Pick<Element, 'setAttribute'>, text: string): void {
    el.setAttribute('data-hint', text);
    el.setAttribute('aria-description', text);
}

// Hints go to a footer instead of native title tooltips, which cover the waveform next to the pointer.
export function createHintFooter(doc: Document): HintFooter {
    function setText(text: string): void {
        const el = doc.getElementById('hint-footer');
        if (el) {
            el.textContent = text;
        }
    }
    return {
        show: setText,
        clear() {
            setText('');
        },
        clearIfShowing(text) {
            const el = doc.getElementById('hint-footer');
            if (el && el.textContent === text) {
                el.textContent = '';
            }
        },
    };
}

/**
 * Sent (bubbling) from an element whose hint changed while it stayed on screen (keptRows.ts keeps the entry table's
 * buttons and changes their data-hint in place, where a rewrite made new ones and the browser sent a mouseover). When
 * the pointer rests on it, the footer follows the new hint as it would follow a mouseover at a resting pointer.
 */
export const HINT_CHANGED_EVENT = 'awa-hint-changed';

const isCut = (el: Element): boolean => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;

/** What the pointer is on and cannot be read whole: a line its box cuts with an ellipsis, or a control whose hint the footer has no room for. */
function cutAt(node: Element | null, footer: HTMLElement | null): { on: Element; text: string } | null {
    for (let el = node; el && !el.hasAttribute('title'); el = el.parentElement) {
        if (el.scrollWidth > el.clientWidth + 1 && el.ownerDocument.defaultView?.getComputedStyle(el).textOverflow === 'ellipsis') return { on: el, text: el.textContent?.trim() ?? '' };
    }
    const control = node?.closest<HTMLElement>('[data-hint]');
    return control?.matches('button, a, label, select, input, summary') && !control.closest('[title]') && footer && isCut(footer)
        ? { on: control, text: control.dataset.hint ?? '' } : null;
}

export function attachHoverHints(doc: Document, footer: HintFooter): void {
    // Where the pointer was last seen, and the hint this handler last put in the footer. A mouseover at that same place
    // comes from the page changing under a pointer at rest (a bar drawn again after a click, or a scroll): when a message
    // was written since (a refused value's reason), it stays instead of giving way to the hint of what the pointer rests
    // on; otherwise the hint follows what is under the pointer now.
    let at: { x: number; y: number } | null = null;
    let shown = '';
    // The whole text stands at the pointer (title) only while it is cut, so no tooltip covers a picture needlessly (#1512).
    let lent: Element | null = null;
    function lendTitle(node: Element | null): void {
        lent?.removeAttribute('title');
        const cut = cutAt(node, doc.getElementById('hint-footer'));
        cut?.on.setAttribute('title', cut.text);
        lent = cut?.on ?? null;
    }
    function follow(node: Element | null, still: boolean): void {
        if (still && (doc.getElementById('hint-footer')?.textContent ?? '') !== shown) {
            return;
        }
        const target = node && typeof node.closest === 'function' ? node.closest<HTMLElement>('[data-hint]') : null;
        shown = target?.dataset.hint ?? '';
        if (shown) {
            footer.show(shown);
        }
        else {
            footer.clear();
        }
        lendTitle(node);
    }
    doc.addEventListener('mousemove', function (e) { at = { x: e.clientX, y: e.clientY }; });
    doc.addEventListener('mouseover', function (e) {
        const still = at !== null && at.x === e.clientX && at.y === e.clientY;
        at = { x: e.clientX, y: e.clientY };
        follow(e.target as Element | null, still);
    });
    doc.addEventListener(HINT_CHANGED_EVENT, function (e) {
        if (at === null) {
            return;
        }
        // Only the hint of what the pointer is on: the innermost hovered element's.
        const hovered = [...doc.querySelectorAll(':hover')].at(-1) ?? null;
        if (hovered?.closest('[data-hint]') === e.target) {
            follow(hovered, true);
        }
    });
    doc.addEventListener('mouseout', function (e) {
        if (!e.relatedTarget) {
            at = null;
            shown = '';
            footer.clear();
            lendTitle(null);
        }
    });
}

/**
 * The footer says `text` while an element of `root` matching `selector` has the keyboard's focus (a Tracks row's
 * canvas: the keys that move its time cursor). One listener on `root`, so elements made later are covered too.
 */
export function attachFocusHint(root: HTMLElement, selector: string, footer: HintFooter, text: string): void {
    const matches = (target: EventTarget | null): boolean => !!(target as Element | null)?.matches?.(selector);
    root.addEventListener('focusin', function (e) {
        if (matches(e.target)) footer.show(text);
    });
    // A click elsewhere takes the focus after the new target's hint is already showing.
    root.addEventListener('focusout', function (e) {
        if (matches(e.target)) footer.clearIfShowing(text);
    });
}

/** `none`: the task ended with nothing to say (a save the user called off): the line goes at once. */
export type TaskStatusState = 'busy' | 'done' | 'failed' | 'none';

/**
 * A long task's state at the footer's right end ("Exporting PNG…", then done or failed), which hover hints do not
 * overwrite. A finished state fades after a few seconds. The footer is aria-hidden, so a finished or failed state also
 * goes to `announce` (the page's live region); the start is announced by the caller.
 */
export function createTaskStatus(doc: Document, win: Pick<Window, 'setTimeout' | 'clearTimeout'>, announce?: (text: string) => void): (text: string, state: TaskStatusState) => void {
    let timer: number | undefined;
    return function (text, state) {
        const el = doc.getElementById('task-status');
        if (!el) return;
        if (timer !== undefined) win.clearTimeout(timer);
        timer = undefined;
        el.textContent = text;
        el.dataset.state = state;
        el.hidden = state === 'none';
        if (state === 'none') return;
        if (state !== 'busy' && announce) announce(text);
        if (state !== 'busy') timer = win.setTimeout(function () { el.hidden = true; timer = undefined; }, state === 'failed' ? 8000 : 4000);
    };
}
