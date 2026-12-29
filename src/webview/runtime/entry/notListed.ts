/**
 * What the opened folder and the CSV of values have that the table has no row for, each with why: recordings that
 * could not be read, CSVs that are tables of values and no recordings, and what the CSV of values did not match.
 */
import { baseName } from '../../../shared/analysis/entryMetadata';
import type { CsvMatch, DatasetCsv } from '../../../shared/dataset/datasetTable';
import type { UiStrings } from '../../../shared/i18n/strings';
import type { HeaderProbe } from './entryHeaders';

/** The CSV of values in the table. `fromBefore`: it came along from an earlier opening, maybe of another folder. */
export interface AttachedCsv { csv: DatasetCsv | null; match: CsvMatch | null; fromBefore: boolean }

export interface NotListed {
    unreadable: Array<{ filePath: string; reason: string }>;
    /**
     * The tables of values, without the one whose values are in the table. A picked CSV says its name but not its
     * folder: where several tables have that name, or it was picked for an earlier folder, which of them it is is
     * not known, and all of them are named.
     */
    tables: string[];
    unmatched: CsvMatch['unmatched'];
}

export function notListed(listing: readonly string[], headers: Pick<HeaderProbe, 'errors' | 'isTable'>, attached: AttachedCsv): NotListed {
    const unreadable = listing.flatMap(filePath => { const reason = headers.errors.get(filePath); return reason === undefined ? [] : [{ filePath, reason }]; });
    // An unreadable recording is said once, as unreadable.
    const broken = new Set(unreadable.map(item => item.filePath));
    const tables = listing.filter(headers.isTable);
    const named = tables.filter(path => baseName(path) === attached.csv?.name);
    return {
        unreadable,
        tables: named.length === 1 && !attached.fromBefore ? tables.filter(path => path !== named[0]) : tables,
        unmatched: attached.csv && attached.match ? attached.match.unmatched.filter(item => !item.filePath || !broken.has(item.filePath)) : [],
    };
}

export const notListedCount = ({ unreadable, tables, unmatched }: NotListed): number => unreadable.length + tables.length + unmatched.length;

/** The button of their list: how many there are, and of what kind; hidden where there are none. */
export function writeNotListedButton(button: HTMLButtonElement, items: NotListed, csvAttached: boolean, pressed: boolean, strings: UiStrings): void {
    const count = notListedCount(items);
    const [label, hint] = items.tables.length && !items.unmatched.length ? [strings.dsNotListed, strings.hintNotListed]
        : csvAttached ? [strings.dsUnmatched, strings.hintUnmatched] : [strings.dsUnreadable, strings.hintUnreadable];
    button.hidden = count === 0;
    button.textContent = label.replace('{n}', String(count));
    button.setAttribute('data-hint', hint);
    button.setAttribute('aria-pressed', String(pressed));
}
