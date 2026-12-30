/**
 * What the comparison's report is handed of a compared recording and its base (the folder table gives them in its own
 * words, entryBase.ts), and how a region is written there: the report itself (compareReport.ts) makes no number.
 */
import type { AppliedCalibration } from '../../../shared/analysis/calibrationModel';
import { csvNumber } from '../../../shared/utils/csv';
import { spacingDecimals } from '../../../shared/utils/numberText';

/** What a base is, in the table's words (the report's 基準の定義 and 定義.json). */
export interface BaseDefinition {
    /** `none`: no base was chosen. */
    kind: 'file' | 'group' | 'none';
    /** The slot-0 recording ("name ch2"), for a file base. */
    file?: string;
    /** The grouping column and the group's value, for a group base ('' when not grouped). */
    group?: { column: string; name: string };
    channel: number | null;
    /** The filters applied, as their chips say them. */
    filters: string[];
    /** The base's recordings, by name. */
    files: string[];
}


/** A compared recording as the entry table has it. */
export interface ReportRow {
    /** Its name with its channel ("run018 ch2"). */
    label: string;
    /** The value on show in the table (a CSV column's), as text. */
    value: string;
    memo: string;
    /** The channel it is compared as (null: its channels together). */
    channel: number | null;
    /** What it is compared against, and that base's recordings. */
    base: BaseDefinition;
    /** The calibrations that apply to its file and to its base's files (no channels: nothing is entered for it; null: not known yet). */
    calibrations: ReadonlyArray<{ path: string; channels: readonly AppliedCalibration[] | null }>;
    /** Its cells of the condition columns, in their order. */
    cells: readonly string[];
}

/** What the table tells the report. */
export interface ReportRows {
    /**
     * A compared recording as the report writes it: its name, value on show, memo, channel, base and condition cells.
     * `byGroup`: the comparison measures against the group though slot 0 holds a recording (its B switch). `against`:
     * the recording whose base the comparison's figure has (the active one's; every line of the figure shares it).
     */
    reportRow(path: string, byGroup?: boolean, against?: string | null): ReportRow;
    /** A recording's path below the opened folder, as tables name it. */
    nameBelow(filePath: string): string;
    /** The table's condition columns (the CSV's and the folders'), as the report heads them. */
    conditionColumns(): string[];
}

/** The calibrations that apply to the rows' files and to their bases', each file once (null: not known yet). */
export const calibrationsByFile = (rows: readonly ReportRow[]): Map<string, ReportRow['calibrations'][number]['channels']> => new Map(rows.flatMap(row => row.calibrations).map(item => [item.path, item.channels]));

/**
 * A region as two cells, start and end in seconds; both empty for the whole file. To 10 ms, finer where the region
 * is so short its ends would read alike (to a tenth of its length, as secondsSpanText writes it).
 */
export function regionCells(region: { start: number; end: number } | null | undefined): [string, string] {
    if (!region) return ['', ''];
    const digits = spacingDecimals(Math.abs(region.end - region.start) / 10, 2, 6);
    return [csvNumber(region.start, digits), csvNumber(region.end, digits)];
}
