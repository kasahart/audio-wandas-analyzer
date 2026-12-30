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
    const half = /([ap])m/i.exec(cell)?.[1]?.toLowerCase();
    const hours = half ? Number(hour) % 12 + (half === 'p' ? 12 : 0) : Number(hour);
    return { day: found[1] ?? '', seconds: hour === undefined ? null : hours * 3600 + Number(minute) * 60 + Number(second.replace(',', '.')) };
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
/** A unit of numbers that wandas would read as seconds: opening the file says so (_OTHER_TIME_UNIT of csv_source.py). */
const OTHER_TIME_UNIT = /(?:^|[\s[(/_【])(?:min(?:ute)?s?|分|h|hrs?|hours?|days?|日|(?:[np]|nano|pico)s(?:ec(?:ond)?s?)?|nanos|ナノ秒)[\s\]).】]*$/i;
/** Units in the place of the time's name (_TIME_UNIT of csv_source.py). */
const TIME_UNIT = /^[[(【]?\s*(?:units?|単位|ss?|(?:[muμ]|milli|micro)?sec(?:ond)?s?|[muμ]s|millis|micros|(?:ミリ|マイクロ)?秒|(?:[ymd]+[-/.][ymd]+[-/.][ymd]+\s*)?h+:m+(?::s+(?:[.,][\p{L}\p{N}_]+)?)?)\s*[\])】]?$/iu;
const NAMES_A_TIME = /time|sec|date|elapsed|zeit|temps|tiempo|経過|[時秒日]|^(?:t|[mμu]?s)(?![\p{L}\p{N}_])|[[(【]\s*[mμu]?s\s*[\])】]/iu;
const namesATime = (cell: string): boolean => NAMES_A_TIME.test(cell.normalize('NFKC'));
/** Whether opening the file says that the time's unit is another one, or in a row above one that names no time (_refuse_unit). */
function unitRefused(names: readonly string[], above: readonly string[][], numbers: readonly string[]): boolean {
    const [name] = names, width = (row: readonly string[]): number => Math.max(0, ...row.map((cell, at) => (cell === '' ? 0 : at + 1)));
    // The µ of a Western file, read as Shift_JIS.
    if ([names, ...above].some(([cell]) => /\uff75s/i.test(cell))) return true;
    const isOther = (cell: string): boolean => OTHER_TIME_UNIT.test(cell.normalize('NFKC'));
    if (isOther(name)) return true;
    if (unitsPerSecond(name) !== 1) return false;
    const widths = [names, numbers].flatMap(row => [row.length, width(row)]);
    // From the numbers up to the row that names the time: what is above that one is of the measurement.
    for (let at = above.length - 1, label = name; at >= 0 && !namesATime(label); at--) {
        if (!widths.includes(above[at].length) && !widths.includes(width(above[at]))) continue;
        label = above[at][0];
        if (isOther(label) || unitsPerSecond(label) !== 1) return true;
    }
    return false;
}
/** No value, or a mark for none (--, ***). */
const isMark = (cell: string): boolean => isBlank(cell) || !/[\p{L}\p{N}]/u.test(cell);
/** The place of the last digit written, and whether by an exponent ("1.25e-3": 5 decimals). */
function lastDigitOf(cell: string): { decimals: number; exponent: boolean } {
    const [, decimals = '', exponent] = /^[^.eE]*(?:\.(\d*))?(?:[eE](.*))?$/.exec(cell) ?? [];
    return { decimals: decimals.length - Number(exponent ?? 0), exponent: exponent !== undefined };
}

/** Whether the times from the row `run` go on from those above the row `at`: it is a damaged one among them, not of names. */
function timesGoOn(rows: readonly string[][], at: number, run: number): boolean {
    // A word may name the column below a table of channels (1,Temp): only numbers above it tell.
    const isLine = isMark(rows[at][0]) ? ([time]: string[]): boolean => isTime(time) : isRow;
    const above = rows.slice(0, at).reverse(), names = above.findIndex(([cell]) => !isTime(cell) && namesATime(cell));
    const line = above.slice(0, names < 0 ? undefined : names).find(row => row.length === rows[run].length && isLine(row));
    if (!line) return false;
    const [before] = line, [after] = rows[run];
    return isNumber(before) && isNumber(after) ? Number(after) > Number(before) : !isNumber(before) && !isNumber(after);
}
/** Where the numbers begin, from the place of their longest run: the damaged rows above it are of them (_first_row of csv_source.py). */
function firstRow(rows: readonly string[][], run: number): number {
    let start = run;
    const size = rows[run].length;
    for (let at = run - 1; at >= 0; at--) {
        const [time, ...samples] = rows[at], timed = samples.length > 0 && isTime(time);
        if (!timed && (rows[at].length !== size || namesATime(time) || !samples.every(isSample))) break;
        const above = rows[at - 1]?.length === size && samples.some(isNumber) ? rows[at - 1] : [''];
        const isUnits = isMark(above[0]) && !above.every(cell => isMark(cell) || isTime(cell));
        if (timed || (above.length === size && (isMark(time) || isUnits || namesATime(above[0])))) start = at;
    }
    // Whatever the damaged rows between: right below the last names, if they name the time, numbers are the recording's.
    let goesOn = false;
    for (let at = start; at > 0; at--) {
        const [name, ...others] = rows[at - 1], [time, ...samples] = rows[at];
        if (isTime(name)) continue;
        if (!namesATime(name) && timesGoOn(rows, at - 1, run)) { goesOn = true; continue; }
        // Words after an empty cell, or a #, are names or units; after a mark for none, or beside a number, a damaged row.
        if (isMark(name) && !(['', '#'].includes(name) && others.some(cell => cell !== '') && !others.some(isTime))) continue;
        const named = (goesOn || namesATime(name)) && others.length === size - 1 && !others.some(isTime);
        return named && (goesOn || (samples.length === size - 1 && isTime(time) && samples.every(isNumber))) ? at : start;
    }
    return start;
}
/** Where the numbers begin where files are joined into one: below the first names, not the last (_joined of csv_source.py). */
function joinedRow(rows: readonly string[][], start: number): number {
    const isLine = (at: number): boolean => rows[at].length === rows[start].length && isTime(rows[at][0]);
    // What the first column is called right above the row `at`, or above the units there.
    const nameOf = (at: number): string => {
        const [cell] = rows[at - 1], isUnit = isMark(cell) || TIME_UNIT.test(cell.normalize('NFKC'));
        return (isUnit && at > 1 && !isTime(rows[at - 2][0]) ? rows[at - 2][0] : cell).normalize('NFKC').toLowerCase();
    };
    for (let at = 1; at < start && start < rows.length; at++) {
        if (!isLine(at)) continue;
        const names = rows[at - 1], last = rows[start - 1];
        if (names.length === last.length && names.every((cell, column) => cell === last[column])) return at;
        if (nameOf(at) === nameOf(start) && isLine(at + 1) && isRow(rows[at]) && isRow(rows[at + 1])) return at;
    }
    return start;
}
/** Where the numbers begin, and how many of their rows have nothing but numbers: _layout of csv_source.py. */
function numbersOf(rows: readonly string[][]): { first: number; whole: number } {
    const isLine = (row: readonly string[] | undefined): boolean => row !== undefined && row.length > 1 && isTime(row[0]);
    let first = 0, size = 0, whole = 0;
    for (let at = 0; at < rows.length;) {
        let end = at + 1;
        if (isLine(rows[at])) {
            while (rows[end]?.length === rows[at].length && isLine(rows[end])) end++;
            const count = end - at, numeric = count > 1 ? rows.slice(at, end).filter(isRow).length : 0;
            if (count > 1 && (numeric > whole || (numeric === whole && count > size))) { first = at; size = count; whole = numeric; }
        }
        at = end;
    }
    return { first: size ? joinedRow(rows, firstRow(rows, first)) : first, whole };
}

/** `whole`: these bytes are all of the file; else its last line may be cut and is left out. */
export function probeCsv(bytes: Uint8Array, whole: boolean): ChannelProbe {
    const text = textOf(bytes, whole);
    if (text === null) return { table: true };
    const tables = DELIMITERS.map(delimiter => {
        const lines = rowsOf(text, delimiter);
        const cut = whole ? undefined : lines.pop();
        const all = lines.filter(cells => cells.length > 1 || cells[0] !== '');
        return { delimiter, cut, all, ...numbersOf(all) };
    });
    // Rows so long that two of them do not fit in what was read: nothing to judge by, so wandas is left to say.
    const [{ cut, all }] = tables;
    if (cut !== undefined && all.length < 3) return all.length && all[0].length > 1 ? { channels: all[0].length - 1 } : { unknown: true };
    const found = tables.reduce((most, table) => (table.whole > most.whole ? table : most));
    if (!found.whole) return { table: true };
    // Without a row of names the first row of numbers is taken for it, with commas alone (csv_source.py).
    const start = found.first === 0 && found.delimiter === ',' ? 1 : found.first;
    const rows = found.all.slice(start), names = start ? found.all[start - 1] : rows[0].map(() => '');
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
        // Times of one second or less apart, or written without their seconds: opening the file says which.
        const steps = stamps.slice(1).map((stamp, at) => Number(seconds[at + 1]) - Number(seconds[at]) + (stamp?.day === stamps[at]?.day ? 0 : 86400));
        return steps.every(step => step >= 0 && step <= SLOWEST_STAMPS_S + EVEN) ? { channels } : { table: true };
    }
    const perSecond = unitsPerSecond(names[0]);
    // A decimal comma in the time: read here as a point, to tell the even times of a recording.
    const times = rows.map(([time]) => Number(time.replace(',', '.')));
    if (times.some(Number.isNaN)) return { table: true };
    const interval = (times[times.length - 1] - times[0]) / (times.length - 1);
    const steps = times.slice(1).map((time, at) => time - times[at]);
    if (!(interval > 0) || steps.some(step => step <= 0)) return { table: true };
    // Times written with few decimals lie off the grid by as much as their last digit: the finest one of the column (0.5 is
    // 0.500 beside 0.125), or with an exponent each time's own (1e-3 beside 1e-2).
    const digits = rows.map(([time]) => lastDigitOf(time.replace(',', '.')));
    const finest = Math.max(0, ...digits.filter(digit => !digit.exponent).map(digit => digit.decimals));
    const allowed = digits.map(digit => Math.max(MOST_OFF_GRID * interval, Math.min(10 ** -(digit.exponent ? digit.decimals : finest), interval)));
    if (times.some((time, at) => Math.abs(time - times[0] - at * interval) > allowed[at] * (1 + EVEN))) return { table: true };
    const probe = { channels };
    // A rate is named only where the times say it: rounded ones give it no better than the whole file does.
    if (unitRefused(names, found.all.slice(0, Math.max(0, start - 1)), rows[0]) || steps.some(step => Math.abs(step - interval) > EVEN * interval) || rows.some(row => row.some(cell => COMMA_NUMBER.test(cell)))) return probe;
    const rate = perSecond / interval, near = Math.round(rate);
    const sampleRate = near > 0 && Math.abs(rate - near) <= EVEN * near ? near : rate;
    return { ...probe, sampleRate, ...(whole ? { durationS: rows.length / sampleRate } : {}) };
}
