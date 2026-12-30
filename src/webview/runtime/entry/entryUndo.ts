/**
 * What was just taken out, over the foot of the table with 「元に戻す」: a press on 除外 meant for the row is taken
 * back where it happened. It lies over the table, so no row moves under the pointer; 「除外 n」 stays the way back later.
 */
import type { LineKey } from '../../../shared/dataset/datasetTable';
import type { UiStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';

/** The rows taken out, the line the keys were on (`inSet`: as listed under that set), and the one compared among them. */
export interface TakenOut { keys: string[]; focus: { key: LineKey | null; inSet?: string }; compared: LineKey | null }

/** How long it is offered. */
const UNDO_SHOWN_MS = 10_000;

export function createEntryUndo(bar: HTMLElement, strings: UiStrings) {
    let taken: TakenOut | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function close(): void {
        clearTimeout(timer);
        taken = null;
        bar.hidden = true;
    }
    return {
        now: (): TakenOut | null => taken,
        close,
        offer(next: TakenOut, name: string): void {
            clearTimeout(timer);
            taken = next;
            bar.innerHTML = `<span class="entry-undo-text">${escapeHtml(strings.dsExcludedNow.replace('{name}', () => name))}</span>`
                + `<button type="button" data-action="entry-undo-exclude">${escapeHtml(strings.dsUndoExclude)}</button>`;
            bar.hidden = false;
            timer = setTimeout(close, UNDO_SHOWN_MS);
        },
    };
}
