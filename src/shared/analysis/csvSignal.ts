/**
 * Whether a CSV is a recording or a table of values (scores, conditions), from its first bytes. A recording is what
 * wandas reads as one: a row of names, evenly spaced times in seconds in the first column, and numbers in every
 * further column, a channel each. Whether the whole file reads is for wandas to say when the file is read.
 */
import type { ChannelProbe } from './audioHeader';

/** How far a time may lie from an even grid, in intervals (wandas' own limit for a dropped sample). */
const MOST_OFF_GRID = 0.25;
/** Intervals that differ by less than this share of one are even: the times were not rounded as they were written. */
const EVEN = 1e-6;

/**
 * The file's rows, each its cells. A cell that begins with a quote runs to its closing one, commas, line breaks and all,
 * as wandas reads it.
 */
function rowsOf(text: string): string[][] {
    const rows: string[][] = [[]];
    for (const [, quoted, plain, end] of text.matchAll(/(?:"([^"]*(?:""[^"]*)*)"[^,\r\n]*|([^,\r\n]*))(,|\r\n|\n|\r|$)/g)) {
        rows[rows.length - 1].push((quoted ?? plain).trim());
        if (end === '') break;
        if (end !== ',') rows.push([]);
    }
    return rows;
}
const isNumber = (cell: string): boolean => cell !== '' && Number.isFinite(Number(cell));
/** A sample not there: the words wandas reads as NaN, in the letters it takes them in. */
const NO_VALUE = /^(?:NA|N\/A|n\/a|NULL|null|None|<NA>|#NA|#N\/A(?: N\/A)?|-?1\.#(?:IND|QNAN))?$/;
/** No finite number: its number reader takes these in any letters (printf's %E writes NAN and INF). */
const NOT_FINITE = /^[+-]?(?:nan|inf(?:inity)?)$/i;
const isBlank = (cell: string): boolean => NO_VALUE.test(cell) || NOT_FINITE.test(cell);
/** The place of the last digit written, and whether by an exponent ("1.25e-3": 5 decimals). */
function lastDigitOf(cell: string): { decimals: number; exponent: boolean } {
    const [, decimals = '', exponent] = /^[^.eE]*(?:\.(\d*))?(?:[eE](.*))?$/.exec(cell) ?? [];
    return { decimals: decimals.length - Number(exponent ?? 0), exponent: exponent !== undefined };
}

/** `whole`: these bytes are all of the file; else its last line may be cut and is left out. */
export function probeCsv(bytes: Uint8Array, whole: boolean): ChannelProbe {
    const lines = rowsOf(new TextDecoder('utf-8').decode(bytes));
    const cut = whole ? undefined : lines.pop();
    const [names, ...rows] = lines.filter(cells => cells.length > 1 || cells[0] !== '');
    // Rows so long that two of them do not fit in what was read: nothing to judge by, so wandas is left to say.
    if (cut !== undefined && rows.length < 2) return names && names.length > 1 ? { channels: names.length - 1 } : { unknown: true };
    if (!names || names.length < 2 || rows.length < 2) return { table: true };
    if (!rows.every(([time, ...samples]) => isNumber(time) && samples.every(cell => isNumber(cell) || isBlank(cell)))) return { table: true };
    if (!rows.some(([, ...samples]) => samples.some(isNumber))) return { table: true };
    const times = rows.map(([time]) => Number(time));
    const interval = (times[times.length - 1] - times[0]) / (times.length - 1);
    const steps = times.slice(1).map((time, at) => time - times[at]);
    if (!(interval > 0) || steps.some(step => step <= 0)) return { table: true };
    // Times written with few decimals lie off the grid by as much as their last digit: the finest one of the column (0.5 is
    // 0.500 beside 0.125), or with an exponent each time's own (1e-3 beside 1e-2).
    const digits = rows.map(([time]) => lastDigitOf(time));
    const finest = Math.max(0, ...digits.filter(digit => !digit.exponent).map(digit => digit.decimals));
    const allowed = digits.map(digit => Math.max(MOST_OFF_GRID * interval, Math.min(10 ** -(digit.exponent ? digit.decimals : finest), interval)));
    if (times.some((time, at) => Math.abs(time - times[0] - at * interval) > allowed[at] * (1 + EVEN))) return { table: true };
    const probe = { channels: names.length - 1 };
    // A rate is named only where the times say it: rounded ones give it no better than the whole file does.
    if (steps.some(step => Math.abs(step - interval) > EVEN * interval)) return probe;
    const rate = 1 / interval, near = Math.round(rate);
    const sampleRate = near > 0 && Math.abs(rate - near) <= EVEN * near ? near : rate;
    return { ...probe, sampleRate, ...(whole ? { durationS: rows.length / sampleRate } : {}) };
}
