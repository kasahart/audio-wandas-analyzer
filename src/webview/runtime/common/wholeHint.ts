/**
 * The whole of a hint its line (#hint-footer) has no room for: once the pointer has rested, in a box where the line is,
 * grown away from the page's edge (#1541). It goes when the pointer moves on, a button is pressed or the hint changes,
 * so that it lies over a picture only while it is read. Whoever writes to the line is covered: the line itself is watched.
 */
export const WHOLE_HINT_ID = 'hint-whole';
/** How long the pointer rests before the whole hint is shown, as a tooltip's wait. */
export const WHOLE_HINT_REST_MS = 600;
/** A hand at rest moves this much. */
const REST_PX = 6;
const GAP_PX = 6;
/** What is taller than this is a picture or a list: the box keeps off the pointer there, not off all of it. */
const CONTROL_PX = 80;

export interface Span { top: number; bottom: number }
export interface Box { left: number; right: number; top: number; bottom: number }

/** Whether the element holds more text than it shows. */
export const isCut = (el: Element): boolean => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1;

/**
 * Where the box stands: from `line` into the page (down from the top, up from the bottom), and past `keepOff`, what the
 * pointer is on, where it would cover it.
 */
export function wholeHintTop(line: Span, height: number, page: number, keepOff: Span | null): number {
    const down = line.top + line.bottom < page, start = down ? line.top : line.bottom - height;
    const within = (top: number): number => Math.max(0, Math.min(top, page - height));
    if (!keepOff || start >= keepOff.bottom || start + height <= keepOff.top) return within(start);
    const past = down ? keepOff.bottom + GAP_PX : keepOff.top - GAP_PX - height;
    if (past >= 0 && past + height <= page) return past;
    return within(down ? keepOff.top - GAP_PX - height : keepOff.bottom + GAP_PX);
}

export function attachWholeHint(doc: Document): void {
    const line = doc.getElementById('hint-footer'), view = doc.defaultView;
    if (!line || !view?.MutationObserver) return;
    const box = doc.createElement('div');
    box.id = WHOLE_HINT_ID;
    box.hidden = true;
    // (The control's accessible description is the hint already.)
    box.setAttribute('aria-hidden', 'true');
    doc.body.append(box);
    let timer = 0, rest: { x: number; y: number; on: Element | null } | null = null;

    function keepOff(): Box | null {
        if (!rest) return null;
        const control = rest.on?.closest('[data-hint]')?.getBoundingClientRect();
        return control && control.height <= CONTROL_PX ? control : { left: rest.x - 16, right: rest.x + 16, top: rest.y - 16, bottom: rest.y + 24 };
    }
    function show(): void {
        if (!line || !view || !isCut(line)) return;
        box.textContent = line.textContent;
        box.hidden = false;
        const own = line.getBoundingClientRect(), page = doc.documentElement, top = own.top + own.bottom < page.clientHeight;
        // At the page's top the line stands between the buttons, and the box under it is as wide; at the bottom it has the page.
        const left = Math.max(GAP_PX, own.left - GAP_PX), width = top ? own.width + 2 * GAP_PX : Math.min(720, page.clientWidth - 2 * GAP_PX);
        box.style.left = `${Math.min(left, Math.max(GAP_PX, page.clientWidth - width - GAP_PX))}px`;
        box.style.width = `${width}px`;
        const at = box.getBoundingClientRect(), off = keepOff();
        // (A message of a task under way stands under the hint at the top: it is not covered.)
        const said = top ? [...doc.querySelectorAll('#task-status:not([hidden]), [data-browser-about-bar] > [role="status"]:not(:empty, [data-tone="quiet"])')].map(one => one.getBoundingClientRect()).filter(one => one.height > 0 && one.top < own.bottom + own.height && one.left < own.right && one.right > own.left) : [];
        const from = Math.max(own.top, ...said.map(one => one.bottom));
        const beside = off !== null && (off.right <= at.left || off.left >= at.right);
        box.style.top = `${wholeHintTop(top ? { top: from, bottom: from } : own, at.height, page.clientHeight, beside ? null : off)}px`;
    }
    function again(): void {
        box.hidden = true;
        view?.clearTimeout(timer);
        timer = line?.textContent ? view?.setTimeout(show, WHOLE_HINT_REST_MS) ?? 0 : 0;
    }
    new view.MutationObserver(again).observe(line, { childList: true, characterData: true, subtree: true });
    doc.addEventListener('mousemove', event => {
        if (rest && rest.on === event.target && Math.hypot(event.clientX - rest.x, event.clientY - rest.y) <= REST_PX) return;
        rest = { x: event.clientX, y: event.clientY, on: event.target as Element | null };
        again();
    }, { passive: true });
    for (const kind of ['pointerdown', 'wheel', 'keydown'] as const) doc.addEventListener(kind, () => { box.hidden = true; view.clearTimeout(timer); }, { capture: true, passive: true });
}
