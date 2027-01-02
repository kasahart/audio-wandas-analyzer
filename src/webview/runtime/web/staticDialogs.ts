import { isTextEntryTarget, keyRouterFor } from '../../shell/keyRouter';

const LOOK = 'box-sizing:border-box;background:var(--panel);color:var(--text);border:1px solid var(--line);border-radius:6px;box-shadow:0 4px 16px rgba(0,0,0,0.35);font-size:13px';
const BOX_STYLE = `position:fixed;top:30%;left:50%;transform:translateX(-50%);z-index:80;display:grid;gap:6px;min-width:240px;max-width:min(480px,calc(100vw - 16px));max-height:65vh;overflow:auto;padding:12px 14px;${LOOK}`;

/**
 * A box over the page (the page's language and look, not the browser's prompt). Esc or a press outside cancels.
 * `accept`: what Enter does in its field (the router hands no key on, so a field's own listener would not see it).
 */
function openBox(document: Document, window: Window, title: string, cancelled: () => void, accept?: () => void): { box: HTMLElement; close: () => void } {
    const before = document.activeElement as HTMLElement | null;
    const box = document.createElement('div');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);
    box.setAttribute('data-web-choice', '');
    box.style.cssText = BOX_STYLE;
    box.append(textLine(document, title, 'color:var(--muted);margin-bottom:2px'));
    const close = (): void => {
        box.remove();
        document.removeEventListener('pointerdown', outside, true);
        removeKeys();
        if (before?.isConnected) before.focus();
    };
    const outside = (event: Event): void => { if (!box.contains(event.target as Node)) { close(); cancelled(); } };
    document.body.append(box);
    document.addEventListener('pointerdown', outside, true);
    const removeKeys = keyRouterFor(window).add({
        layer: 'popover',
        keydown(event) {
            // Any other key pressed in the box is the box's (typing, Tab, Enter), never a shortcut of the page behind it.
            if (event.key !== 'Escape') {
                if (!box.contains(event.target as Node)) return false;
                // (Not the Enter that ends a composition of an input method.)
                if (accept && event.key === 'Enter' && !event.isComposing && isTextEntryTarget(event.target)) { event.preventDefault(); accept(); }
                return true;
            }
            event.preventDefault();
            close(); cancelled();
            return true;
        },
    });
    return { box, close };
}

function textLine(document: Document, text: string, style: string): HTMLElement {
    const line = document.createElement('div');
    line.textContent = text;
    line.style.cssText = `white-space:pre-line;overflow-wrap:anywhere;${style}`;
    return line;
}

function button(document: Document, label: string, pressed: () => void): HTMLButtonElement {
    const made = document.createElement('button');
    made.type = 'button';
    made.className = 'tb-btn';
    made.textContent = label;
    made.addEventListener('click', pressed);
    return made;
}

function buttonRow(document: Document, ...buttons: HTMLButtonElement[]): HTMLElement {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:6px;justify-content:flex-end;margin-top:4px';
    row.append(...buttons);
    return row;
}

/** One of several choices, each with what it means under it (`detail`). */
export function choose<T>(
    document: Document, window: Window, title: string, options: ReadonlyArray<readonly [value: T, label: string, detail?: string]>,
): Promise<T | undefined> {
    return new Promise(resolve => {
        const { box, close } = openBox(document, window, title, () => resolve(undefined));
        for (const [value, label, detail] of options) {
            const option = button(document, label, () => { close(); resolve(value); });
            if (detail) {
                option.style.cssText = 'height:auto;padding:6px 10px;text-align:left;white-space:normal';
                option.append(textLine(document, detail, 'color:var(--muted);font-weight:normal;font-size:12px'));
            }
            box.append(option);
        }
        box.querySelector('button')?.focus();
    });
}

/** A line of text; `validate` answers what is wrong with it, which is said under the field and keeps the box open. */
export function askText(
    document: Document, window: Window,
    { title, prompt, value, validate, ok, cancel }: { title: string; prompt: string; value: string; validate: (value: string) => string | undefined; ok: string; cancel: string },
): Promise<string | undefined> {
    return new Promise(resolve => {
        const { box, close } = openBox(document, window, title, () => resolve(undefined), () => accept());
        const said = textLine(document, prompt, '');
        said.id = 'web-dialog-prompt';
        const field = document.createElement('input');
        field.type = 'text';
        field.value = value;
        field.setAttribute('aria-label', title);
        field.setAttribute('aria-describedby', 'web-dialog-prompt web-dialog-wrong');
        field.style.cssText = 'min-height:28px;box-sizing:border-box;width:100%;padding:2px 8px;background:var(--surface);color:var(--text);border:1px solid var(--ctl-line);border-radius:6px;font:inherit';
        const wrong = textLine(document, '', 'color:var(--entry-flag);min-height:1.4em');
        wrong.id = 'web-dialog-wrong';
        wrong.setAttribute('aria-live', 'polite');
        const check = (): boolean => {
            const refusal = validate(field.value);
            wrong.textContent = refusal ?? '';
            field.setAttribute('aria-invalid', String(refusal !== undefined));
            return refusal === undefined;
        };
        const accept = (): void => { if (check()) { close(); resolve(field.value); } else field.focus(); };
        field.addEventListener('input', check);
        box.append(said, field, wrong, buttonRow(document,
            button(document, cancel, () => { close(); resolve(undefined); }), button(document, ok, accept)));
        field.focus();
        field.select();
    });
}

/** A question with one action: true when it was pressed. */
export function confirmAction(document: Document, window: Window, message: string, detail: string, action: string, cancel: string): Promise<boolean> {
    return new Promise(resolve => {
        const { box, close } = openBox(document, window, message, () => resolve(false));
        const act = button(document, action, () => { close(); resolve(true); });
        box.append(textLine(document, detail, ''), buttonRow(document, button(document, cancel, () => { close(); resolve(false); }), act));
        act.focus();
    });
}

/** A notice that stays at the bottom until it is answered: true when `action` was pressed. The page goes on working meanwhile. */
export function offer(document: Document, message: string, action: string, dismiss: string): Promise<boolean> {
    return new Promise(resolve => {
        document.querySelector<HTMLButtonElement>('[data-web-offer] [data-dismiss]')?.click();
        const box = document.createElement('div');
        box.setAttribute('role', 'status');
        box.setAttribute('data-web-offer', '');
        box.style.cssText = 'position:fixed;right:8px;bottom:calc(6px + var(--foot-height) + var(--bottom-controls-height));z-index:70;display:flex;gap:8px;align-items:center;max-width:min(480px,calc(100vw - 16px));padding:8px 12px;'
            + LOOK;
        const answer = (pressed: boolean) => () => { box.remove(); resolve(pressed); };
        const close = button(document, '✕', answer(false));
        close.setAttribute('aria-label', dismiss);
        close.setAttribute('data-dismiss', '');
        box.append(textLine(document, message, ''), button(document, action, answer(true)), close);
        document.body.append(box);
    });
}

/** How far a long task is, with a button that stops it; it covers nothing it need not. */
export function showProgress(document: Document, title: string, total: number, cancel: string): { step: () => void; cancelled: () => boolean; close: () => void } {
    let done = 0, stopped = false;
    const box = document.createElement('div');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', title);
    box.setAttribute('data-web-progress', '');
    box.style.cssText = BOX_STYLE;
    const bar = document.createElement('progress');
    bar.max = total;
    bar.value = 0;
    bar.setAttribute('aria-label', title);
    bar.style.width = '100%';
    const count = textLine(document, `0/${total}`, 'color:var(--muted)');
    const stop = button(document, cancel, () => { stopped = true; box.remove(); });
    box.append(textLine(document, title, ''), bar, count, buttonRow(document, stop));
    document.body.append(box);
    stop.focus();
    return {
        step: () => { done += 1; bar.value = done; count.textContent = `${done}/${total}`; },
        cancelled: () => stopped,
        close: () => box.remove(),
    };
}
