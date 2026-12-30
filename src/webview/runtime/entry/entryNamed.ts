/** The rows of the entry table by a recording's name or path, as something outside the table names it (Trend, a finding). */
import { lineKey, type DatasetRow, type LineKey } from '../../../shared/dataset/datasetTable';
import { channelOfRow } from './entryBase';

const slashed = (filePath: string): string => filePath.replaceAll('\\', '/');

/** The file at `name` in the folder. Below one folder, the path of that very name is the shortest that ends with it: a subfolder may have another. */
export function fileNamed(rows: readonly DatasetRow[], name: string): string | null {
    const ends = rows.filter(row => row.filePath === name || slashed(row.filePath).endsWith(`/${name}`));
    return ends.reduce<string | null>((least, { filePath }) => (least === null || filePath.length < least.length ? filePath : least), null);
}

/** The recording at that very path ('/' between its parts), with its length (s) where it is known. */
export function recordingAt(rows: readonly DatasetRow[], path: string, secondsOf: (filePath: string) => number | undefined): { filePath: string; seconds?: number } | null {
    const at = rows.find(row => slashed(row.filePath) === path)?.filePath;
    return at === undefined ? null : { filePath: at, seconds: secondsOf(at) };
}

/** The row that is compared for a recording: its channel's (from 1), else its first; the file itself where the table has none. */
export function rowKeyAt(rows: readonly DatasetRow[], filePath: string, channel: number | null | undefined): LineKey {
    const own = rows.filter(row => row.filePath === filePath);
    return (own.find(row => channelOfRow(row) === channel) ?? own[0])?.key ?? lineKey(filePath);
}
