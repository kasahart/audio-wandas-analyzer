/**
 * 「録音を選んで基準にする」 of the base field: the folder's recordings in a check list with a search, and those ticked become
 * the base, several of them as a set of their own (entrySets.ts). A recording is ticked by itself, whatever others have its
 * file's name. It keeps the draft while it is open; the screen owns the popover box it is drawn in.
 */
import { byName, onePerFile } from '../../../shared/dataset/conditions';
import { rowTitle, type DatasetRow } from '../../../shared/dataset/datasetTable';
import { basePickHtml, basePickListHtml, filterValuesText, type EntryStrings } from './entryTableHtml';

export interface BasePickerDeps {
    screen: HTMLElement;
    text: EntryStrings;
    /** The table's rows not excluded. */
    rows(): readonly DatasetRow[];
    /** The recordings that are the base now, by their rows' keys: ticked at first. */
    now(): readonly string[];
    renderPopovers(): void;
    /** What was ticked: one recording, or several with the name of the set they make. */
    chosen(rows: readonly DatasetRow[], name: string): void;
}

export function createBasePicker(deps: BasePickerDeps) {
    const { screen, text } = deps;
    let draft: { search: string; ticked: Set<string> } | null = null;
    /** One row a recording, by name. */
    const recordings = (): DatasetRow[] => byName(onePerFile(deps.rows()));
    const files = (search: string): Array<[string, string]> => {
        const needle = search.trim().toLowerCase();
        return recordings().map((row): [string, string] => [row.filePath, rowTitle(row)]).filter(([, title]) => !needle || title.toLowerCase().includes(needle));
    };
    const ticked = (): DatasetRow[] => recordings().filter(row => draft?.ticked.has(row.filePath));
    const listHtml = (): string => (draft ? basePickListHtml(files(draft.search), draft.ticked, ticked().length, text) : '');
    function redraw(): void {
        const box = screen.querySelector('[data-entry-bpick]');
        if (box) box.innerHTML = listHtml();
    }
    return {
        isOpen: (): boolean => draft !== null,
        open(): void {
            const now = new Set(deps.now());
            draft = { search: '', ticked: new Set(deps.rows().filter(row => now.has(row.key)).map(row => row.filePath)) };
            deps.renderPopovers();
        },
        close(): void { draft = null; },
        html: (): string => basePickHtml(listHtml(), text),
        input(target: HTMLInputElement): boolean {
            if (!draft || !target.matches('[data-entry-bsearch]')) return false;
            draft.search = target.value;
            redraw();
            return true;
        },
        change(target: HTMLElement): boolean {
            const file = target.getAttribute('data-entry-bfile');
            if (!draft || file === null) return false;
            if ((target as HTMLInputElement).checked) draft.ticked.add(file); else draft.ticked.delete(file);
            // (Only the count is written again: the box just ticked keeps the keyboard.)
            const button = screen.querySelector('[data-entry-bgo]'), next = screen.ownerDocument.createElement('div');
            next.innerHTML = listHtml();
            const now = next.querySelector('[data-entry-bgo]');
            if (button && now) button.replaceWith(now);
            return true;
        },
        apply(): void {
            const of = ticked();
            if (!of.length) return;
            const own = new Set(of.map(row => row.filePath));
            draft = null;
            deps.renderPopovers();
            deps.chosen(of.length === 1 ? of : deps.rows().filter(row => own.has(row.filePath)), filterValuesText(of.map(rowTitle), text));
        },
    };
}
