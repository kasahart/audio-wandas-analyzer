/**
 * A figure's name over it: the step's name, and its settings in a part of their own, which a page with less room leaves
 * out (comparisonDocument.ts): the steps' row says them.
 */
export function writeFigureTitle(element: HTMLElement, label: string): void {
    const cut = label.search(/\s?[（(]/u);
    const name = cut > 0 ? label.slice(0, cut) : label;
    const more = element.ownerDocument.createElement('span');
    more.className = 'stage-figure-more';
    more.textContent = label.slice(name.length);
    element.replaceChildren(name, more);
}
