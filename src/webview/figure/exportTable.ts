/** What an export of a Figure writes: its table of every answer, from the service's reply and the names taken when it was asked. */
import type { FigureExportResult } from '../answers/protocol';
import { exactFieldText } from '../../shared/utils/numberText';
import type { SpreadWords } from './spread';

/**
 * What an export of the Figure gives: its table of every answer (間引かない), named as its axes and lines are, with the
 * data id it is of; or why there is none: the answers changed since the picture (its data id is not the service's now),
 * none is drawn yet, or the service could not.
 */
export type FigureTable =
    | { status: 'rows'; dataId: string; header: string[]; rows: string[][]; /** The same as the service gave it, each line's with its value axis's name. */ columns: Array<NonNullable<FigureExportResult['columns']>[number] & { axis: string }>; /** The keys each line is of. */ used: ReadonlyMap<string, readonly string[]> }
    | { status: 'changed' | 'none' | 'too-large' | 'failed' };

/**
 * What an export writes beside its answers, taken when it is asked: each line's name and
 * the recording it is of, and each lane's value axis name, as the picture on screen then had them. A reply is written
 * only with these and its own columns, never with what the screen shows when it comes.
 */
export interface ExportNames {
    lines: ReadonlyMap<string, { name: string; key?: string }>;
    axes: ReadonlyMap<string, string>;
    /** Per lane: its axis across's name (a column of places is headed by it). */
    across: ReadonlyMap<string, string>;
}

/**
 * The export's table: per line its places and its answers, two columns each, named as they were when asked; a line with
 * a spread has two more, its lower and upper ends (its recordings' smallest and largest; a mean's, or a Δ of means', 95 % interval).
 */
export function tableOf(reply: FigureExportResult | null, asked: string, names: ExportNames, words: SpreadWords & { axisFrequency: string }): FigureTable {
    if (!reply) return { status: 'failed' };
    if (reply.status === 'no-picture' || (reply.dataId !== undefined && reply.dataId !== asked)) return { status: 'changed' };
    if (reply.status === 'too-large') return { status: 'too-large' };
    const columns = reply.columns ?? [];
    // A column of a line the picture asked of did not have, or of another recording: not the data asked for.
    if (columns.some(column => !names.lines.has(column.line) || names.lines.get(column.line)?.key !== column.key)) return { status: 'changed' };
    const header = columns.flatMap(column => {
        const name = names.lines.get(column.line)?.name ?? column.line;
        const value = `${name} ${names.axes.get(column.lane) ?? ''}`.trimEnd();
        const ends = column.quantity === 'delta' ? [words.plotIntervalLow, words.plotIntervalHigh] : column.interval ? [words.plotMeanIntervalLow, words.plotMeanIntervalHigh] : [words.plotSpreadLow, words.plotSpreadHigh];
        return [`${name} ${names.across.get(column.lane) ?? words.axisFrequency}`, value, ...(column.low && column.high ? ends.map(end => value + end) : [])];
    });
    const cell = (value: number | null | undefined): string => (value === undefined || value === null ? '' : exactFieldText(value));
    const length = Math.max(0, ...columns.map(column => column.xs.length));
    const rows = Array.from({ length }, (_, at) => columns.flatMap(column =>
        [column.xs, column.values, ...(column.low && column.high ? [column.low, column.high] : [])].map(values => cell(values[at]))));
    return { status: 'rows', dataId: asked, header, rows, columns: columns.map(column => ({ ...column, axis: names.axes.get(column.lane) ?? '' })), used: new Map((reply.members?.lines ?? []).map(line => [line.line, line.used])) };
}

/** The table without some of its lines. */
export function withoutLines(table: FigureTable, out: (line: string) => boolean): FigureTable {
    if (table.status !== 'rows' || !table.columns.some(column => out(column.line))) return table;
    const kept = table.columns.flatMap(column => Array<boolean>(column.low && column.high ? 4 : 2).fill(!out(column.line)));
    const columns = table.columns.filter(column => !out(column.line)), length = Math.max(0, ...columns.map(column => column.xs.length));
    return { ...table, columns, header: table.header.filter((_, at) => kept[at]), rows: table.rows.slice(0, length).map(row => row.filter((_, at) => kept[at])) };
}
