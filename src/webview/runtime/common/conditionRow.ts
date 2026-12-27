/**
 * A row of conditions: what narrows, orders and shapes the arrangement on screen, as short labelled choices on one
 * row (the folder screen's, entryConditions.ts; the Tracks' and Compare's, toolbarHtml.ts). Each condition names the
 * arrangements it applies to (`data-for`); the style sheet hides the others by the row's `data-stop` (the folder's by
 * `data-row`, which is the arrangement about to be gone to while the switch's plate is dragged). Where the row
 * is too narrow for them, the conditions that matter least (`data-keep`, lowest first) go into the "…" menu at the
 * row's end, in the row's order, and come back when there is room: none is ever out of reach. The row holds no
 * state: its controls are the screens' own.
 */

/** The least room between the menu and the window's left edge (CSS px). */
const MENU_EDGE_PX = 4;

export interface ConditionItem { name: string; keep: number }

/**
 * Which conditions leave the row for the menu, given how many lines the row takes with a set of them gone: the
 * least kept first, until the row fits (`lines(gone)` at most `allowed`); then each one that went is tried again in
 * the row, the most kept first, and stays where the row still fits (a wide one going can leave room for a narrow one
 * that went before it). A condition without `keep` never leaves.
 */
export function conditionsToMove(items: readonly ConditionItem[], allowed: number, lines: (gone: readonly string[]) => number): string[] {
    const order = items.filter(item => Number.isFinite(item.keep)).sort((a, b) => a.keep - b.keep).map(item => item.name);
    let gone: string[] = [];
    for (const name of order) {
        if (lines(gone) <= allowed) break;
        gone = [...gone, name];
    }
    for (const name of [...gone].reverse()) {
        const without = gone.filter(other => other !== name);
        if (lines(without) <= allowed) gone = without;
    }
    // The row is left as the answer says (the last trial may have been another).
    lines(gone);
    return gone;
}

export interface ConditionRowDeps {
    document: Document;
    /** What carries the arrangement (`data-stop`), and whose width and classes the row follows. */
    root: HTMLElement;
    /** The conditions' own box: their lines are counted on it. */
    row: HTMLElement;
    more: HTMLDetailsElement;
    /** Where the conditions the row has no room for wait, inside the menu. */
    over: HTMLElement;
    /** The menu's box, kept inside the window when it opens (left out where the menu's owner places it). */
    pop?: HTMLElement;
    /** A line of the row (a control's height) and the room between two (CSS px), as the style sheet sets them. */
    linePx: number;
    gapPx: number;
    /** How many lines the row may take at a width of `root`. */
    allowed(width: number): number;
    ResizeObserver?: typeof ResizeObserver;
    MutationObserver?: typeof MutationObserver;
    /** The arrangement on screen. */
    stop(): string;
    /** The screen went to another arrangement. */
    stopChanged?(stop: string): void;
    /** A short word that stands in the row for a condition while it is in the menu (`brief` shows while `of` waits there). */
    brief?: { item: HTMLElement; of: string; text(): string };
}

export interface ConditionRow {
    /** The arrangement, the row's width or a condition's words may have changed: the row is laid again. */
    layout(): void;
    /**
     * The row is another arrangement's for now (null: the one on screen again): the conditions that apply to it, on the
     * room the row has, so nothing under the row moves. The arrangement itself is not opened: a control it makes only
     * once open is not there yet.
     */
    preview(stop: string | null): void;
    /** Closes the menu where it is open (a press outside, Esc, a choice of its own): whether it was. */
    closeMore(): boolean;
    openMore(): void;
    moreOpen(): boolean;
    inspect(): { stop: string; lines: number; allowed: number; row: string[]; more: string[] };
    dispose(): void;
}

export function createConditionRow(deps: ConditionRowDeps): ConditionRow {
    const { document, root, row, more, over, pop } = deps;
    const summary = more.querySelector<HTMLElement>(':scope > summary');
    if (!summary) throw new Error('condition row: its menu has no summary');
    const brief = deps.brief?.item ?? null;
    /** Every condition, in the row's order. */
    const all = [...row.querySelectorAll<HTMLElement>(':scope > [data-cond]')];
    const nameOf = (item: HTMLElement): string => item.dataset.cond ?? '';
    /** Whether a condition takes room where it is (one laid as its own children has no box of its own there). */
    const shownIn = (item: HTMLElement): boolean => item.getClientRects().length > 0 || (item.childElementCount > 0 && !item.hidden && document.defaultView?.getComputedStyle(item).display === 'contents');
    /** The lines the row's conditions stand on: every line is as tall as the first. */
    const lines = (): number => Math.max(0, Math.round((row.offsetHeight + deps.gapPx) / (deps.linePx + deps.gapPx)));
    /** Puts a condition where it belongs among its neighbours, in the row or in the menu. */
    const place = (item: HTMLElement, to: HTMLElement): void => {
        if (item.parentElement === to) return;
        const after = all.slice(all.indexOf(item) + 1).find(next => next.parentElement === to) ?? null;
        to.insertBefore(item, after);
    };
    let laying = false;
    /** The arrangement whose conditions are shown ahead (preview), and the lines the row had as that began. */
    let ahead: { stop: string; lines: number } | null = null;
    /** The "…" says that it holds conditions of this arrangement. */
    const held = (holding: boolean): void => { if (summary.classList.contains('is-holding') !== holding) summary.classList.toggle('is-holding', holding); };
    const layout = (): void => {
        if (laying) return;
        const stop = deps.stop();
        if (root.dataset.stop !== stop) { root.dataset.stop = stop; deps.stopChanged?.(stop); }
        const shown = ahead?.stop ?? stop;
        if (root.dataset.row !== shown) root.dataset.row = shown;
        // Open, the menu keeps what it holds: a condition does not leave from under the pointer.
        if (more.open) return;
        const allowed = ahead?.lines ?? deps.allowed(root.clientWidth);
        // Nothing waits in the menu and the row fits: it stays as it is (no control is moved, none loses the focus).
        if (!all.some(item => item.parentElement === over) && lines() <= allowed) { if (brief) brief.hidden = true; held(false); return; }
        laying = true;
        // A control taken out of the row and put back loses the focus: it gets it back where it still shows.
        const focused = document.activeElement instanceof HTMLElement && (row.contains(document.activeElement) || more.contains(document.activeElement)) ? document.activeElement : null;
        try {
            if (brief) brief.hidden = true;
            for (const item of all) place(item, row);
            const movable = all.filter(item => item !== brief && shownIn(item)).map(item => ({ name: nameOf(item), keep: Number(item.dataset.keep ?? NaN) }));
            const gone = conditionsToMove(movable, allowed, set => {
                for (const item of all) if (item !== brief) place(item, set.includes(nameOf(item)) ? over : row);
                if (brief && deps.brief) brief.hidden = !set.includes(deps.brief.of);
                return lines();
            });
            if (brief && deps.brief && !brief.hidden) { const text = deps.brief.text(); if (brief.textContent !== text) brief.textContent = text; }
            held(gone.length > 0);
            if (focused && document.activeElement !== focused && focused.getClientRects().length) focused.focus({ preventScroll: true });
        } finally {
            laying = false;
        }
    };
    const closeMore = (): boolean => {
        if (!more.open) return false;
        const hadFocus = more.contains(document.activeElement);
        more.open = false;
        if (hadFocus) summary.focus();
        return true;
    };
    /** Open, the menu hangs from the "…" leftwards; in a narrow side panel it moves right as far as it must to stay in the window. */
    const onToggle = (): void => {
        if (!more.open) { layout(); return; }
        if (!pop) return;
        pop.style.right = '0px';
        const left = pop.getBoundingClientRect().left;
        if (left < MENU_EDGE_PX) pop.style.right = `${Math.round(left - MENU_EDGE_PX)}px`;
    };
    more.addEventListener('toggle', onToggle);
    const resized = deps.ResizeObserver ? new deps.ResizeObserver(() => layout()) : null;
    resized?.observe(root);
    resized?.observe(row);
    // The arrangement is the root's own classes (the screens' modules each set theirs).
    const classes = deps.MutationObserver ? new deps.MutationObserver(() => layout()) : null;
    classes?.observe(root, { attributes: true, attributeFilter: ['class'] });
    layout();

    return {
        layout,
        preview(stop) {
            const next = stop === deps.stop() ? null : stop;
            if (next === (ahead?.stop ?? null)) return;
            if (!ahead) { row.style.minHeight = `${row.offsetHeight}px`; row.style.alignContent = 'flex-start'; }
            ahead = next === null ? null : { stop: next, lines: ahead?.lines ?? Math.max(1, lines()) };
            if (!ahead) { row.style.minHeight = ''; row.style.alignContent = ''; }
            layout();
        },
        closeMore,
        openMore: () => { more.open = true; },
        moreOpen: () => more.open,
        inspect: () => ({
            stop: deps.stop(), lines: lines(), allowed: deps.allowed(root.clientWidth),
            row: all.filter(item => item.parentElement === row && shownIn(item)).map(nameOf),
            more: all.filter(item => item.parentElement === over).map(nameOf),
        }),
        dispose() {
            more.removeEventListener('toggle', onToggle);
            resized?.disconnect();
            classes?.disconnect();
        },
    };
}
