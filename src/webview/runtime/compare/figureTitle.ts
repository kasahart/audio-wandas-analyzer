/**
 * A figure's name over it: the step's name, and its settings in a part of their own, which a page with less room leaves
 * out (compareStyles.ts): the steps' row says them.
 */
export function writeFigureTitle(element: HTMLElement, label: string): void {
    // (Empty, not a part with nothing in it: compareStyles.ts takes its room away then.)
    if (!label) { element.replaceChildren(); return; }
    const cut = label.search(/\s?[（(]/u);
    const name = cut > 0 ? label.slice(0, cut) : label;
    const more = element.ownerDocument.createElement('span');
    more.className = 'stage-figure-more';
    more.textContent = label.slice(name.length);
    element.replaceChildren(name, more);
}

/**
 * On a narrow page each figure's name stands at the head of its readout's row, right over the figure, so that it takes
 * no line of its own: the lines' readout comes down from the controls' row to them for it. Returns the clean-up.
 */
export function placeFigureTitles(root: HTMLElement, stack: HTMLElement): () => void {
    const part = (within: HTMLElement, selector: string): HTMLElement => {
        const found = within.querySelector<HTMLElement>(selector);
        if (!found) throw new Error(`figure titles: no ${selector} in the comparison's markup`);
        return found;
    };
    const controls = part(root, '.track-stage-controls'), words = part(root, '.track-stage-words'), head = part(root, '.stage-lines-head'), title = part(head, '.stage-figure-title');
    const stackRow = part(stack, '.track-stage-stack-row'), stackReadout = part(stack, '.track-stage-lanes-row'), stackTitle = part(stackRow, '.stage-figure-title');
    const narrow = root.ownerDocument.defaultView?.matchMedia?.('(width < 840px)');
    const place = (): void => {
        const now = !!narrow?.matches;
        if (now) head.after(words); else controls.append(words);
        (now ? words : head).prepend(title);
        (now ? stackReadout : stackRow).prepend(stackTitle);
    };
    if (narrow?.matches) place();
    narrow?.addEventListener('change', place);
    return () => narrow?.removeEventListener('change', place);
}
