/**
 * Where the Tracks' and Compare's row of conditions (toolbarHtml.ts) stands: what applies to the arrangement on screen,
 * the rest in its "…" menu. In Compare it lies in the comparison's own line of controls, so the two are one line; back
 * in Tracks it is the bar above the lanes again.
 */
import { createConditionRow, type ConditionRow, type ConditionRowDeps } from './conditionRow';
import { toolbarLines } from './toolbarHtml';

export interface ConditionBarDeps extends Pick<ConditionRowDeps, 'linePx' | 'gapPx' | 'ResizeObserver'> {
    document: Document;
    /** The comparison's screen while it shows. */
    compared(): HTMLElement | null;
}

export function createConditionBar(deps: ConditionBarDeps) {
    const { document } = deps;
    let row: ConditionRow | undefined, home: { parent: ParentNode | null; next: ChildNode | null } | undefined;
    return {
        /** The bar is in the page: its row is made, and where it stands in Tracks is kept. */
        attach(): void {
            const root = document.getElementById('toolbar');
            const part = <T extends HTMLElement>(selector: string): T | null => root?.querySelector<T>(selector) ?? null;
            const [items, more, over] = [part('[data-cond-items]'), part<HTMLDetailsElement>('[data-cond-more]'), part('[data-cond-over]')];
            if (!root || !items || !more || !over) return;
            home = { parent: root.parentElement, next: root.nextSibling };
            row = createConditionRow({
                document, root, row: items, more, over, linePx: deps.linePx, gapPx: deps.gapPx, allowed: toolbarLines,
                ...(deps.ResizeObserver ? { ResizeObserver: deps.ResizeObserver } : {}),
                stop: () => (deps.compared() ? 'compare' : 'tracks'),
            });
        },
        place(): void {
            const bar = document.getElementById('toolbar');
            if (!bar || !home?.parent) return;
            const line = deps.compared()?.querySelector('.track-stage-controls') ?? null;
            if (line) { if (bar.parentElement !== line) line.insertBefore(bar, line.querySelector('[data-stage-figure-head]')); }
            else if (bar.parentElement !== home.parent) home.parent.insertBefore(bar, home.next);
            row?.layout();
        },
        dispose(): void { row?.dispose(); },
    };
}
