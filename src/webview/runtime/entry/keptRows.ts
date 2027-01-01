/**
 * Writes the entry table's rows by bringing the rows already on screen up to date instead of writing them anew
 * (#781). A row whose key (`data-key`, or `data-derived` for a fixed Δ) is still drawn keeps its <tr> and its cells:
 * a value that arrives changes the text inside its cell, nothing else. So the pointer stays over the row it was over,
 * a hovered row keeps its tools in sight, and a test that measures a cell is never handed one that was just replaced.
 *
 * Within a row the cells and what is in them are matched by position; an element whose tag differs, or whose
 * children differ in number or kind, gets the new markup's children. Attributes follow the new markup exactly, so
 * what the runtime adds after a write (is-linked, is-flash) is taken off and added again, as when rows were rewritten.
 * A kept button whose hint changed tells the footer (HINT_CHANGED_EVENT), which a new one under the pointer did by
 * its mouseover.
 */

import { HINT_CHANGED_EVENT } from '../common/hintFooter';

/** The key a top-level row is matched by; rows without one (spacers, the unmatched list) are matched in order. */
function rowKey(node: Node): string | null {
    if (node.nodeType !== 1) return null;
    const element = node as Element;
    const key = element.getAttribute('data-key') ?? element.getAttribute('data-derived');
    return key === null ? null : `${element.hasAttribute('data-derived') ? 'derived' : 'row'}:${key}`;
}

/** `rehinted` gathers the kept elements whose hint changed, told once the rows are in place (HINT_CHANGED_EVENT). */
function syncAttributes(target: Element, source: Element, rehinted: Element[]): void {
    for (const name of target.getAttributeNames()) if (!source.hasAttribute(name)) target.removeAttribute(name);
    for (const { name, value } of source.attributes) {
        if (target.getAttribute(name) === value) continue;
        target.setAttribute(name, value);
        if (name === 'data-hint') rehinted.push(target);
    }
}

const sameKind = (a: Node, b: Node): boolean => a.nodeType === b.nodeType && a.nodeName === b.nodeName;

/** Brings `target` (an element already on screen) to what `source` says, keeping its descendants where they match. */
function syncNode(target: Node, source: Node, rehinted: Element[]): void {
    if (target.nodeType !== 1) {
        if (target.nodeValue !== source.nodeValue) target.nodeValue = source.nodeValue;
        return;
    }
    syncAttributes(target as Element, source as Element, rehinted);
    const next = [...source.childNodes];
    const kept = [...target.childNodes];
    if (next.length === kept.length && next.every((node, index) => sameKind(node, kept[index]))) {
        next.forEach((node, index) => syncNode(kept[index], node, rehinted));
    } else {
        (target as Element).replaceChildren(...next);
    }
}

/** Writes `html` (the rows of a <tbody>) into `body`, keeping each row still drawn and its cells (see the module note). */
export function writeKeptRows(body: HTMLElement, html: string): void {
    const template = body.ownerDocument.createElement('template');
    template.innerHTML = html;
    const next = [...template.content.childNodes];
    const keyed = new Map<string, ChildNode>();
    const unkeyed: ChildNode[] = [];
    const rehinted: Element[] = [];
    for (const node of [...body.childNodes]) {
        const key = rowKey(node);
        if (key !== null && !keyed.has(key)) keyed.set(key, node);
        else unkeyed.push(node);
    }
    const placed = next.map(node => {
        const key = rowKey(node);
        let kept: ChildNode | undefined;
        if (key !== null) kept = keyed.get(key);
        else {
            const at = unkeyed.findIndex(old => rowKey(old) === null && sameKind(old, node));
            if (at >= 0) kept = unkeyed.splice(at, 1)[0];
        }
        if (kept && key !== null) keyed.delete(key);
        return kept && sameKind(kept, node) ? (syncNode(kept, node, rehinted), kept) : node;
    });
    // The rows gone are taken out first, so those that stay are not moved: a browser gives no click to a button that
    // left the page between its press and its release, if only to be put back in the same place.
    const staying = new Set<ChildNode>(placed);
    for (const node of [...body.childNodes]) if (!staying.has(node)) node.remove();
    placed.forEach((node, index) => { if (body.childNodes[index] !== node) body.insertBefore(node, body.childNodes[index] ?? null); });
    // A button kept under a resting pointer gets no mouseover, so the footer is told its hint changed (hintFooter.ts).
    for (const element of rehinted) {
        const view = element.ownerDocument.defaultView;
        if (view && element.isConnected) element.dispatchEvent(new view.Event(HINT_CHANGED_EVENT, { bubbles: true }));
    }
}
