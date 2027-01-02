/**
 * The rows left out of the list, and what was just taken out, over the foot of the table with 「元に戻す」: a press on 除外 meant for the row is taken
 * back where it happened. A base that went with its grouping is said there too, with the way back (entryBaseField.ts). It lies over the table, so no row moves under the pointer; 「除外 n」 stays the way back later.
 */
import type { LineKey } from '../../../shared/dataset/datasetTable';
import type { UiStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';

/** The rows taken out, and the line the keys were on (`inSet`: as listed under that set). */
export interface TakenOut { keys: string[]; focus: { key: LineKey | null; inSet?: string } }

/** How long it is offered. */
const UNDO_SHOWN_MS = 10_000, BASE_SHOWN_MS = 30_000;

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
    /** The base and the grouping it is of, as text: another text is another base. */
    baseNow(): string;
    rebuild(): void;
}

export function createLeftOut(deps: LeftOutDeps) {
    const { bar, strings, excluded, chosen } = deps;
    let taken: TakenOut | null = null;
    let base: { back: () => void; now: string } | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function close(): void {
        clearTimeout(timer);
        taken = base = null;
        bar.hidden = true;
    }
    function offer(text: string, action: string, word: string, shown: number): void {
        clearTimeout(timer);
        bar.innerHTML = `<span class="entry-undo-text">${escapeHtml(text)}</span><button type="button" ${action}>${escapeHtml(word)}</button>`;
        bar.hidden = false;
        timer = setTimeout(close, shown);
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
            close();
            taken = next;
            offer(strings.dsExcludedNow.replace('{name}', () => deps.nameOf(next.keys)), 'data-action="entry-undo-exclude"', strings.dsUndoExclude, UNDO_SHOWN_MS);
        },
        /** The base that went with its grouping, and how it comes back; and it does. */
        baseGone(text: string, putBack: () => void): void {
            close();
            base = { back: putBack, now: deps.baseNow() };
            offer(text, 'data-action="entry-undo-base"', strings.dsBaseBack, BASE_SHOWN_MS);
        },
        baseBack(): void { const back = base?.back; close(); back?.(); },
        restore,
        /** The rows just taken out are back; null: none is offered any more. */
        takeBack(): TakenOut | null {
            const back = taken;
            if (back) { restore(back.keys); close(); }
            return back;
        },
        /** Once one of them is back another way, they are not offered; nor is the base that went, with another base or grouping chosen in whatever way. */
        sync(): void { if (taken?.keys.some(key => !excluded.has(key)) || (base && base.now !== deps.baseNow())) close(); },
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
