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

/** A line's cells. A cell that begins with a quote runs to its closing one, commas and all, as wandas reads it. */
const cellsOf = (line: string): string[] => [...`,${line}`.matchAll(/,(?:"([^"]*(?:""[^"]*)*)"[^,]*|([^,]*))/g)].map(([, quoted, plain]) => (quoted ?? plain).trim());
const isNumber = (cell: string): boolean => cell !== '' && Number.isFinite(Number(cell));
/** A sample not there: wandas reads it as NaN. */
const isBlank = (cell: string): boolean => cell === '' || /^nan$/i.test(cell);
const decimalsOf = (cell: string): number => (/^[^.eE]*\.(\d*)$/.exec(cell)?.[1].length ?? 0);

/** `whole`: these bytes are all of the file; else its last line may be cut and is left out. */
export function probeCsv(bytes: Uint8Array, whole: boolean): ChannelProbe {
    const lines = new TextDecoder('utf-8').decode(bytes).split(/\r\n|\n|\r/);
    const cut = whole ? undefined : lines.pop();
    const [names, ...rows] = lines.filter(line => line.trim() !== '').map(cellsOf);
    // Rows so long that two of them do not fit in what was read: nothing to judge by, so wandas is left to say.
    if (cut !== undefined && rows.length < 2) return names && names.length > 1 ? { channels: names.length - 1 } : { unknown: true };
    if (!names || names.length < 2 || rows.length < 2) return { table: true };
    if (!rows.every(([time, ...samples]) => isNumber(time) && samples.every(cell => isNumber(cell) || isBlank(cell)))) return { table: true };
    if (!rows.some(([, ...samples]) => samples.some(isNumber))) return { table: true };
    const times = rows.map(([time]) => Number(time));
    const interval = (times[times.length - 1] - times[0]) / (times.length - 1);
    const steps = times.slice(1).map((time, at) => time - times[at]);
    if (!(interval > 0) || steps.some(step => step <= 0)) return { table: true };
    // Times written with few decimals lie off the grid by as much as their last digit.
    const digit = 10 ** -Math.max(...rows.map(([time]) => decimalsOf(time)));
    const allowed = Math.max(MOST_OFF_GRID * interval, Math.min(digit, interval));
    if (times.some((time, at) => Math.abs(time - times[0] - at * interval) > allowed * (1 + EVEN))) return { table: true };
    const probe = { channels: names.length - 1 };
    // A rate is named only where the times say it: rounded ones give it no better than the whole file does.
    if (steps.some(step => Math.abs(step - interval) > EVEN * interval)) return probe;
    const rate = 1 / interval, near = Math.round(rate);
    const sampleRate = near > 0 && Math.abs(rate - near) <= EVEN * near ? near : rate;
    return { ...probe, sampleRate, ...(whole ? { durationS: rows.length / sampleRate } : {}) };
}
