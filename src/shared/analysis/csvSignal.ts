/**
 * Whether a CSV is a recording or a table of values (scores, conditions), from its first bytes. A recording is what
 * the backend reads as one (python-backend/services/csv_source.py, held to this by src/test/fixtures/csvForms.json): a
 * row of names, evenly spaced times in the first column, and numbers in every further column, a channel each; in UTF-8
 * or Shift_JIS, with commas, semicolons or tabs, and maybe other rows above the names. One whose numbers have decimal
 * commas is a recording too: opening it says what to change. Whether the whole file reads is for wandas to say.
 */
import type { ChannelProbe } from './audioHeader';

/** How far a time may lie from an even grid, in intervals (wandas' own limit for a dropped sample). */
const MOST_OFF_GRID = 0.25;
/** Intervals that differ by less than this share of one are even: the times were not rounded as they were written. */
const EVEN = 1e-6;

/** A longest time step (s) of rows with a date or a clock time: a slower log is a table of values. */
const SLOWEST_STAMPS_S = 1;

const DELIMITERS = [',', ';', '\t'] as const;
/**
 * The file's rows, each its cells. A cell that begins with a quote runs to its closing one, delimiters, line breaks and
 * all, as wandas reads it.
 */
function rowsOf(text: string, delimiter: typeof DELIMITERS[number]): string[][] {
    const rows: string[][] = [[]];
    for (const [, quoted, plain, end] of text.matchAll(new RegExp(`(?:"([^"]*(?:""[^"]*)*)"[^${delimiter}\\r\\n]*|([^${delimiter}\\r\\n]*))(${delimiter}|\\r\\n|\\n|\\r|$)`, 'g'))) {
        rows[rows.length - 1].push((quoted ?? plain).trim());
        if (end === '') break;
        if (end !== delimiter) rows.push([]);
    }
    return rows;
}
/** The text in UTF-8, else in the Shift_JIS of Japanese Windows; null for neither. (`stream`: a character cut at the end is left out.) */
function textOf(bytes: Uint8Array, whole: boolean): string | null {
    for (const encoding of ['utf-8', 'shift_jis']) {
        try { return new TextDecoder(encoding, { fatal: true }).decode(bytes, { stream: !whole }); } catch { /* not this one */ }
    }
    return null;
}
const isNumber = (cell: string): boolean => cell !== '' && Number.isFinite(Number(cell));
/** A sample not there: the words wandas reads as NaN, in the letters it takes them in. */
const NO_VALUE = /^(?:NA|N\/A|n\/a|NULL|null|None|<NA>|#NA|#N\/A(?: N\/A)?|-?1\.#(?:IND|QNAN))?$/;
/** No finite number: its number reader takes these in any letters (printf's %E writes NAN and INF). */
const NOT_FINITE = /^[+-]?(?:nan|inf(?:inity)?)$/i;
/** A decimal comma, or commas between thousands: opening the file says to write the numbers without them. */
const COMMA_NUMBER = /^[+-]?\d+(?:,\d+)+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const CLOCK = '(\\d{1,2}):(\\d{2})(?::(\\d{2}(?:[.,]\\d+)?))?\\s*(?:[apAP][mM])?\\s*(?:[zZ]|[+-]\\d{2}:?\\d{2})?';
const STAMP = new RegExp(`^(\\d{1,4}[-/.]\\d{1,2}[-/.]\\d{1,4})(?:[T\\s]+${CLOCK})?$|^${CLOCK}$`);
/** The day a date or clock time names, as written, and its seconds in that day (null without a clock time); null for another cell. */
function stampOf(cell: string): { day: string; seconds: number | null } | null {
    const found = STAMP.exec(cell);
    if (!found) return null;
    const [hour, minute, second = '0'] = found[2] === undefined ? found.slice(5, 8) : found.slice(2, 5);
    return { day: found[1] ?? '', seconds: hour === undefined ? null : Number(hour) * 3600 + Number(minute) * 60 + Number(second.replace(',', '.')) };
}
const isTime = (cell: string): boolean => isNumber(cell) || COMMA_NUMBER.test(cell) || stampOf(cell) !== null;
const isSample = (cell: string): boolean => isNumber(cell) || isBlank(cell) || COMMA_NUMBER.test(cell);
const isRow = ([time, ...samples]: string[]): boolean => isTime(time) && samples.every(isSample);
/** Units of a time column in a second, by the unit its name ends in: wandas' rule (wandas/io/readers.py). */
function unitsPerSecond(name: string): number {
    const units = { 1e3: '(?:ms|millis|(?:m|milli)sec(?:ond)?s?|ミリ秒)', 1e6: '(?:[uμ]s|micros|(?:[uμ]|micro)sec(?:ond)?s?|マイクロ秒)' };
    const end = '[\\s\\]).:】]*$', label = name.normalize('NFKC').trim().toLowerCase();
    if (new RegExp(`(?:(?:^|[^a-z])(?:ss?|sec(?:ond)?s?)|秒)[.,]\\s*(?:${Object.values(units).join('|')})${end}`).test(label)) return 1;
    const unit = Object.entries(units).find(([, names]) => new RegExp(`(?:^|[\\s_[(/,.【-]|[\u3040-\u30ff\u4e00-\u9fff])${names}${end}`).test(label));
    return unit ? Number(unit[0]) : 1;
}
const isBlank = (cell: string): boolean => NO_VALUE.test(cell) || NOT_FINITE.test(cell);
/** The place of the last digit written, and whether by an exponent ("1.25e-3": 5 decimals). */
function lastDigitOf(cell: string): { decimals: number; exponent: boolean } {
    const [, decimals = '', exponent] = /^[^.eE]*(?:\.(\d*))?(?:[eE](.*))?$/.exec(cell) ?? [];
    return { decimals: decimals.length - Number(exponent ?? 0), exponent: exponent !== undefined };
}

/** `whole`: these bytes are all of the file; else its last line may be cut and is left out. */
export function probeCsv(bytes: Uint8Array, whole: boolean): ChannelProbe {
    const text = textOf(bytes, whole);
    if (text === null) return { table: true };
    const tables = DELIMITERS.map(delimiter => {
        const lines = rowsOf(text, delimiter);
        const cut = whole ? undefined : lines.pop();
        const all = lines.filter(cells => cells.length > 1 || cells[0] !== '');
        return { delimiter, cut, all, first: all.findIndex((row, at) => row.length > 1 && all[at + 1]?.length === row.length && isRow(row) && isRow(all[at + 1])) };
    });
    // Rows so long that two of them do not fit in what was read: nothing to judge by, so wandas is left to say.
    const [{ cut, all }] = tables;
    if (cut !== undefined && all.length < 3) return all.length && all[0].length > 1 ? { channels: all[0].length - 1 } : { unknown: true };
    const found = tables.find(table => table.first >= 0);
    if (!found) return { table: true };
    // Without a row of names the first row of numbers is taken for it, with commas alone (csv_source.py).
    const start = found.first === 0 && found.delimiter === ',' ? 1 : found.first;
    const rows = found.all.slice(start), names = start ? found.all[start - 1] : rows[0].map(() => 'x');
    if (names.length < 2 || rows.length < 2 || !rows.every(isRow)) return { table: true };
    if (!rows.some(([, ...samples]) => samples.some(cell => !isBlank(cell)))) return { table: true };
    // A delimiter at the end of every line makes a last column without a name or a value.
    let columns = names.length;
    while (columns > 2 && names[columns - 1] === '' && rows.every(row => row.slice(columns - 1).join('') === '')) columns--;
    const channels = columns - 1;
    const stamps = rows.map(([time]) => (isNumber(time) ? null : stampOf(time)));
    if (stamps.some(stamp => stamp !== null)) {
        const seconds = stamps.map(stamp => stamp?.seconds ?? null);
        if (seconds.some(value => value === null)) return { table: true };
        const step = (Number(seconds[1]) - Number(seconds[0]) + 86400) % 86400;
        // Times of one second or less apart, or written without their seconds: opening the file says which.
        return step > SLOWEST_STAMPS_S ? { table: true } : { channels };
    }
    if (rows.some(row => row.some(cell => COMMA_NUMBER.test(cell)))) return { channels };
    const perSecond = unitsPerSecond(names[0]);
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
    const probe = { channels };
    // A rate is named only where the times say it: rounded ones give it no better than the whole file does.
    if (steps.some(step => Math.abs(step - interval) > EVEN * interval)) return probe;
    const rate = perSecond / interval, near = Math.round(rate);
    const sampleRate = near > 0 && Math.abs(rate - near) <= EVEN * near ? near : rate;
    return { ...probe, sampleRate, ...(whole ? { durationS: rows.length / sampleRate } : {}) };
}
