/**
 * The rows left out of the list, and what was just taken out, over the foot of the table with 「元に戻す」: a press on 除外 meant for the row is taken
 * back where it happened. It lies over the table, so no row moves under the pointer; 「除外 n」 stays the way back later.
 */
import type { LineKey } from '../../../shared/dataset/datasetTable';
import type { UiStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';

/** The rows taken out, the line the keys were on (`inSet`: as listed under that set), and the one compared among them. */
export interface TakenOut { keys: string[]; focus: { key: LineKey | null; inSet?: string }; compared: LineKey | null }

/** How long it is offered. */
const UNDO_SHOWN_MS = 10_000;

export interface LeftOutDeps {
    bar: HTMLElement;
    strings: UiStrings;
    /** The rows left out (entryMemo's own set, which the folder's session keeps). */
    excluded: Set<string>;
    chosen: { mode: string };
    /** What is compared is about to change by the user's hand. */
    changing(): void;
    /** The row a key is by now; null: it is not listed. */
    settled(key: string): string | null;
    nameOf(keys: readonly string[]): string;
    rebuild(): void;
}

export function createLeftOut(deps: LeftOutDeps) {
    const { bar, strings, excluded, chosen } = deps;
    let taken: TakenOut | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function close(): void {
        clearTimeout(timer);
        taken = null;
        bar.hidden = true;
    }
    function restore(keys: readonly string[]): void {
        deps.changing();
        for (const key of keys) excluded.delete(key);
        if (!excluded.size) chosen.mode = 'all';
    }
    return {
        leaveOut(next: TakenOut): void {
            deps.changing();
            for (const key of next.keys) excluded.add(key);
            clearTimeout(timer);
            taken = next;
            bar.innerHTML = `<span class="entry-undo-text">${escapeHtml(strings.dsExcludedNow.replace('{name}', () => deps.nameOf(next.keys)))}</span>`
                + `<button type="button" data-action="entry-undo-exclude">${escapeHtml(strings.dsUndoExclude)}</button>`;
            bar.hidden = false;
            timer = setTimeout(close, UNDO_SHOWN_MS);
        },
        restore,
        /** The rows just taken out are back; null: none is offered any more. */
        takeBack(): TakenOut | null {
            const back = taken;
            if (back) { restore(back.keys); close(); }
            return back;
        },
        /** Once one of them is back another way, they are not offered. */
        sync(): void { if (taken?.keys.some(key => !excluded.has(key))) close(); },
        now: (): string[] => [...excluded],
        /** These are left out, and no other (↶ ↷ of the comparison). */
        put(keys: readonly string[]): void {
            excluded.clear();
            for (const key of keys) { const row = deps.settled(key); if (row !== null) excluded.add(row); }
            if (!excluded.size && chosen.mode === 'excluded') chosen.mode = 'all';
            deps.rebuild();
        },
    };
}
