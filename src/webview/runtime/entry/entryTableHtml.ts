/**
 * Markup for the entry screen: one row per recording and channel with its columns (the file, its channel, what its
 * header says of it (length, sample rate) and whether it is calibrated, the group it belongs to and the CSV value
 * on show), each header with a spreadsheet-like ▾ (sort, search, a check list
 * or a range); its role and ▶ right before its name, its tools (a memo, take it out) right after; the filters as chips;
 * the CSV rows and recordings that did not match, with why. Text is limited to names, numbers and short labels;
 * actions are `data-action` attributes handled by entryRuntime.ts.
 */
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import { SKIPPED_ENDS_S } from '../../../shared/recipe/eventExclusion';
import { uiNumber } from '../../../shared/utils/format';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { hoverHintAttr, titledHintAttr as hintAttr } from '../common/hintFooter';
import { hasNumber, roleName } from '../../../shared/gui/roleNames';
import { setOf } from '../../../shared/dataset/conditions';
import { slotsOfFile } from '../common/entrySlots';
import { cutBadgeHtml } from '../common/cutBadge';
import { withMinus } from '../../../shared/utils/numberText';
import { summarizeAudioCandidates } from '../../../shared/dataset/asdData';
import { graphemes } from '../../../shared/utils/graphemes';
import { HEAD_LEAST, listedNames, listedParts, NO_NAMES, shortTailLength, tailLength, type ListedNames } from '../common/nameTail';
import { faultText } from '../common/fileFaults';
import type { NotListed } from './notListed';
import { groupOf, infoNumber, middleEllipsis, rowTitle, valueOf, type ColumnId, type DatasetFilter, type DatasetRow, type GroupId, type InfoId, type LineKey, type SortColumn, type Unmatched, type ValueId } from '../../../shared/dataset/datasetTable';

export type EntryStrings = UiStrings;

/** The side panel's widths to press, for who does not drag its edge (docs/design-spec.md, D02 and D16). */
export const LIST_WIDTHS = [{ px: 240, word: 'entryListNarrow' }, { px: 288, word: 'entryListUsual' }, { px: 400, word: 'entryListWide' }] as const;

/** A column of the table, as its header names it. */
export interface DatasetColumn { id: ColumnId; label: string; numeric: boolean; title?: string }

export interface DatasetScreenView {
    /** The recordings on screen (filtered, sorted). */
    rows: readonly DatasetRow[];
    /** The table's lines while it lists conditions or sets: each, and the recordings of those opened (conditions.ts). */
    lines?: readonly DatasetRow[];
    /** The user grouped them: the head counts and compares the conditions, else the recordings under them. */
    byCondition?: boolean;
    /** The recordings listed are each under their condition. */
    conditions?: boolean;
    group: GroupId;
    value: ValueId;
    /** `info`: the file's own information (length, sample rate, calibration); `value`: the CSV column on show, when there is one. */
    columns: { name: DatasetColumn; ch: DatasetColumn; info: ReadonlyArray<DatasetColumn & { id: InfoId }>; group?: DatasetColumn; value?: DatasetColumn };
    filters: readonly DatasetFilter[];
    sort: { column: SortColumn; descending: boolean };
    /** Row keys in the slots (0 the base, the rest compared), and the one compared now. */
    slots: readonly (LineKey | null)[];
    current?: string | null;
    /** The colour a compared recording without a number is drawn in. */
    colour?(filePath: string): string | undefined;
    focused: string | null;
    /** The focused recording as it is listed under this set, not its own line. */
    focusedInSet?: string;
    playing: string | null;
    memo: ReadonlyMap<string, string>;
    /** Files shown as tracks in the track view: × in the first column and a bold name. */
    shown?: ReadonlySet<string>;
    /** The head's × takes the listed files off: showing the rest was just tried and they did not all come (the browser's limit). */
    tracksAllOff?: boolean;
    mode: 'all' | 'unmatched' | 'excluded';
    unmatched: readonly Unmatched[];
    /** A filter of a column shows ▼ (on) in its header. */
    filtered: ReadonlySet<ColumnId>;
    /** A column for each row's small picture (drawn over it by rowThumbs.ts), after the mark. */
    pictures?: boolean;
    /** The numbers of a recording's findings (html), after its name. */
    findingsOf?(this: void, filePath: string): string;
}


/**
 * The lines drawn for a scroll position: those on screen and a margin around them (10 above, 20 below), the
 * rest left to spacers, so 100,000 rows scroll as 40 do. A height not known yet counts as 600 px.
 */
export function rowWindow(scrollTop: number, clientHeight: number, lines: number, rowHeight: number): { first: number; last: number } {
    const first = Math.max(0, Math.floor(scrollTop / rowHeight) - 10);
    return { first, last: Math.min(lines, first + Math.ceil((clientHeight || 600) / rowHeight) + 20) };
}

/** The table's lines: its rows, or the conditions they make. */
export const tableLines = (view: Pick<DatasetScreenView, 'rows' | 'lines'>): readonly DatasetRow[] => view.lines ?? view.rows;
/** The one line the focus is on, a recording listed under a set being a line of its own too: that one, or, not listed there now, its first; -1: none. */
export function focusedLine(lines: ReadonlyArray<Pick<DatasetRow, 'key' | 'inSet'>>, key: string | null, inSet?: string): number {
    const at = lines.findIndex(line => line.key === key && line.inSet === inSet);
    return at < 0 ? lines.findIndex(line => line.key === key) : at;
}
/**
 * What is picked after the entry at `at` goes: the next listed one that stays, at the end the one before. `listed` is
 * what the view shows (tiles, or the table's lines), so the pick moves to what is beside on screen.
 */
export function neighbourOf<T extends { key: string }>(listed: readonly T[], at: number, gone: ReadonlySet<string>): T | null {
    if (at < 0) return null;
    const stays = (entry: T): boolean => !gone.has(entry.key);
    return listed.slice(at + 1).find(stays) ?? listed.slice(0, at).reverse().find(stays) ?? null;
}
const conditionsOf = (view: Pick<DatasetScreenView, 'lines'>): DatasetRow[] => (view.lines ?? []).filter(line => line.condition);

export function entryScreenHtml(strings: EntryStrings): string {
    return `<section id="entry-screen" class="entry-screen" data-entry-screen hidden aria-label="${escapeHtml(strings.entryColFile)}">
    <div class="entry-bar entry-conds" data-entry-conds role="group" aria-label="${escapeHtml(strings.condsLabel)}"${hoverHintAttr(strings.hintEntryMaximize)}>
        <div class="entry-cond-items" data-entry-cond-items>
            <span class="entry-cond entry-cond-count" data-cond="count" data-for="tiles distribution" data-keep="90" data-entry-count></span>
            <span class="entry-cond entry-trend-bar" data-cond="trend-state" data-for="trend" data-keep="95">
                <span class="entry-trend-state" data-trend-state aria-live="polite"></span>
                <button type="button" class="step-chip" data-action="trend-update"${hintAttr(strings.hintTrendUpdate)}>${escapeHtml(strings.trendUpdate)}</button>
                <button type="button" class="step-chip" data-action="trend-stop" hidden>${escapeHtml(strings.trendStop)}</button>
            </span>
            <span class="entry-cond entry-trend-bands" data-cond="trend-bands" data-for="trend" data-keep="85" data-trend-bands hidden>
                <span class="entry-cond-name">${escapeHtml(strings.trendBandsSwitch)}</span>
                <span class="entry-view-switch" role="group" aria-label="${escapeHtml(strings.trendBandsSwitch)}"><button type="button" data-action="trend-bands-level" aria-pressed="true">${escapeHtml(strings.trendBandsLevel)}</button><button type="button" data-action="trend-bands-spread" aria-pressed="false"${hintAttr(strings.hintTrendBandsSpread)}>${escapeHtml(strings.trendBandsSpread)}</button></span>
            </span>
            <label class="entry-cond entry-pick" data-cond="value" data-for="table tiles distribution" data-keep="80"><span class="entry-cond-name">${escapeHtml(strings.dsValue)}</span> <select data-action="entry-value" aria-label="${escapeHtml(strings.dsValue)}"></select></label>
            <label class="entry-cond entry-pick" data-cond="sort" data-for="table tiles" data-keep="70"><span class="entry-cond-name">${escapeHtml(strings.condSort)}</span> <select data-action="entry-sort" aria-label="${escapeHtml(strings.condSort)}"></select></label>
            <label class="entry-cond entry-pick" data-cond="group" data-for="table tiles distribution" data-keep="82"><span class="entry-cond-name">${escapeHtml(strings.dsGroup)}</span> <select data-action="entry-group" aria-label="${escapeHtml(strings.dsGroup)}"></select></label>
            <span class="entry-cond" data-cond="tile-size" data-for="tiles" data-keep="55" data-tiles-sizes hidden><span class="entry-cond-name">${escapeHtml(strings.condTileSize)}</span> <span class="entry-view-switch entry-tiles-sizes" role="group" aria-label="${escapeHtml(strings.tilesSizes)}">${([['small', strings.tilesSizeSmall, strings.tilesSizeSmallName], ['medium', strings.tilesSizeMedium, strings.tilesSizeMediumName], ['large', strings.tilesSizeLarge, strings.tilesSizeLargeName]] as const).map(([size, mark, name]) => `<button type="button" data-action="entry-tiles-size" data-size="${size}" aria-pressed="${size === 'medium'}" aria-label="${escapeHtml(name)}"${hintAttr(name)}>${escapeHtml(mark)}</button>`).join('')}</span></span>
            <span class="entry-cond entry-tiles-ranges" data-cond="tile-ranges" data-for="tiles" data-keep="50" data-tiles-ranges hidden><button type="button" class="entry-tiles-range" data-action="entry-tiles-range" data-axis="x"></button><button type="button" class="entry-tiles-range" data-action="entry-tiles-range" data-axis="y"></button></span>
            <button type="button" class="entry-cond" data-cond="frequency" data-for="tiles" data-keep="49" data-action="frequency-scale" data-frequency-scale="linear"${hintAttr(strings.hintFrequencyScale)}>${escapeHtml(strings.btnFrequencyLinear)}</button>
            <label class="entry-cond entry-tiles-groups" data-cond="tile-groups" data-for="tiles" data-keep="35" data-tiles-groups hidden><input type="checkbox" data-action="entry-tiles-groups"><span data-tiles-groups-name></span></label>
            <label class="entry-cond entry-tiles-groups" data-cond="dist-beside" data-for="table tiles" data-keep="24" data-entry-dist-beside${hintAttr(strings.hintCondDistribution)}><input type="checkbox" data-action="entry-dist-beside"><span>${escapeHtml(strings.condDistribution)}</span></label>
            <label class="entry-cond entry-tiles-groups" data-cond="pictures" data-for="table distribution" data-keep="25" data-entry-pictures${hintAttr(strings.hintCondPictures)}><input type="checkbox" data-action="entry-pictures" checked><span>${escapeHtml(strings.condPictures)}</span></label>
            <button type="button" class="entry-cond entry-filter" data-cond="unmatched" data-for="trend table tiles distribution" data-keep="78" data-action="entry-view-unmatched" aria-pressed="false" hidden></button>
            <button type="button" class="entry-cond entry-filter" data-cond="excluded" data-for="table tiles distribution" data-keep="21" data-action="entry-view-excluded" aria-pressed="false"${hintAttr(strings.hintExcluded)}></button>
            <button type="button" class="entry-cond entry-filters-brief" data-cond="filters-brief" data-for="table tiles distribution" data-action="entry-filters-brief" aria-haspopup="true" hidden></button>
            <span class="entry-cond entry-chips" data-cond="filters" data-for="table tiles distribution" data-keep="100" data-entry-chips></span>
        </div>
        <button type="button" class="entry-primary" data-action="entry-open">${escapeHtml(strings.entryOpen)} <kbd>Enter</kbd></button>
        <details class="entry-more" id="entry-more" data-entry-more><summary aria-label="${escapeHtml(strings.entryMore)}"${hintAttr(strings.hintEntryMore)}>…</summary><div class="entry-more-pop" data-entry-more-pop>
            <div class="entry-more-over" data-entry-more-over></div>
            <div class="entry-more-group" role="group" aria-label="${escapeHtml(strings.entryMoreData)}"><span class="entry-more-head">${escapeHtml(strings.entryMoreData)}</span>
                <input type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" data-entry-csv-input hidden>
                <button type="button" class="step-chip" data-action="entry-calibrate-all"${hintAttr(strings.hintCalibrateAll)}>${escapeHtml(strings.entryCalibrateAll)}</button>
            </div>
            <div class="entry-more-group entry-list-width" role="group" aria-label="${escapeHtml(strings.entryListWidth)}"><span class="entry-more-head">${escapeHtml(strings.entryListWidth)}</span>
                ${LIST_WIDTHS.map(({ px, word }) => `<button type="button" data-action="entry-list-width" data-width="${px}">${escapeHtml(strings[word])}</button>`).join('')}
            </div>
        </div></details>
    </div>
    <div class="entry-confirm" data-entry-confirm></div>
    <div class="entry-trend" data-trend hidden>
        <div class="entry-trend-notes" data-trend-notes></div>
        <details class="entry-trend-failures" data-trend-failures hidden><summary>${escapeHtml(strings.trendFailures)}</summary><ul data-trend-failures-list></ul></details>
        <div class="entry-trend-usual" data-trend-usual hidden></div>
        <div class="entry-trend-empty" data-trend-empty hidden></div>
        <div class="entry-trend-readout"><span class="entry-trend-legend" data-trend-legend></span><span data-plot-readout></span></div>
        <div class="entry-trend-figure" data-trend-figure hidden></div>
        <div class="entry-trend-diff" data-trend-diff hidden>
            <div class="entry-trend-diff-title" data-trend-diff-title></div>
            <div class="entry-trend-readout"><span data-trend-diff-readout></span></div>
            <div class="entry-trend-figure" data-trend-diff-figure></div>
        </div>
        <div class="entry-trend-far" data-trend-far hidden></div>
    </div>
    <div class="entry-none" data-entry-none role="status" hidden><span>${escapeHtml(strings.dsNoneLeft)}</span><button type="button" class="tb-btn" data-action="entry-filters-clear"${hintAttr(strings.hintFiltersClear)}>${escapeHtml(strings.dsFiltersClear)}</button></div>
    <label class="entry-base-row" data-entry-base-pick${hintAttr(strings.hintBasePick)}><span class="entry-badge entry-slot-0">${escapeHtml(strings.entryBase)}</span> <select data-action="entry-base" aria-label="${escapeHtml(strings.entryBase)}"></select></label>
    <div class="entry-body">
        <div class="entry-main">
            <div class="entry-view-row" data-entry-view-row>
                <span class="entry-tiles-key" data-tiles-key role="group" aria-label="${escapeHtml(strings.tilesColourKey)}" hidden></span>
                <span class="plot-readout entry-tiles-readout" data-plot-readout data-tiles-readout hidden><span class="plot-readout-name"></span><span class="plot-readout-values"></span></span>
            </div>
            <div class="entry-tiles-make" data-tiles-make hidden><span class="entry-tiles-make-state" data-tiles-make-state aria-live="polite"></span><button type="button" class="step-chip" data-action="entry-tiles-make"${hintAttr(strings.hintTilesMake)} hidden>${escapeHtml(strings.tilesMake)}</button><button type="button" class="step-chip" data-action="entry-tiles-make-stop" hidden>${escapeHtml(strings.tilesMakeStop)}</button></div>
            <div class="entry-table-wrap"><table class="entry-table" data-entry-table><colgroup data-entry-cols></colgroup><thead data-entry-head></thead><tbody data-entry-rows></tbody></table><div class="entry-thumbs" data-entry-thumbs aria-hidden="true" hidden></div></div>
            <div class="entry-tiles" data-entry-tiles role="listbox" aria-label="${escapeHtml(strings.tilesLabel)}" tabindex="0" hidden><div class="entry-tiles-inner" data-entry-tiles-inner></div><div class="entry-tiles-empty" data-entry-tiles-empty hidden>${escapeHtml(strings.tilesEmpty)}</div></div>
            <div class="entry-undo" data-entry-undo role="status" hidden></div>
            <div class="entry-tiles-large" data-tiles-large role="group" aria-label="${escapeHtml(strings.tilesLarge)}" hidden><div class="entry-tiles-large-head"><span class="entry-tiles-large-title">${escapeHtml(strings.tilesLarge)}</span><button type="button" class="entry-tiles-large-close" data-action="entry-tiles-large-close" aria-label="${escapeHtml(strings.tilesLargeClose)}"${hintAttr(strings.tilesLargeClose)}>×</button></div><div class="entry-tiles-large-figures" data-tiles-large-figures></div></div>
        </div>
        <aside class="entry-side">
            <div class="entry-dist-area" data-entry-dist-area>
                ${distributionHtml(strings)}
            </div>
        </aside>
        <div class="entry-probe" data-entry-probe role="status"></div>
    </div>
</section>`;
}

/**
 * The distribution: its count and the slots' legend (what it draws, the value and the group, is chosen in the row of
 * conditions); the groups' rows (they scroll) and the axis (it stays). Beside the tracks it is above the table, once
 * it is asked for.
 */
function distributionHtml(strings: EntryStrings): string {
    return `<div class="entry-dist" data-entry-dist>
                    <div class="entry-dist-head">
                        <span class="entry-dist-n" data-entry-dist-count></span>
                        <span class="entry-spacer"></span>
                        <span class="entry-dist-legend" data-entry-dist-legend></span>
                    </div>
                    <div class="entry-dist-note"><span data-entry-dist-note></span><span class="plot-readout" data-plot-readout hidden><span class="plot-readout-name"></span><span class="plot-readout-values"></span></span></div>
                    <div class="entry-dist-figure" data-entry-dist-figure hidden></div>
                    <div class="entry-leaf-row" data-entry-dist-row role="group" aria-label="${escapeHtml(strings.leafLabel)}" hidden>
                        <svg class="entry-leaf-link" data-leaf-link aria-hidden="true"><path fill="none"/></svg>
                        <div class="entry-leaf-tray" data-leaf-tray${hintAttr(strings.hintLeaf)}></div>
                        <button type="button" class="entry-leaf-end is-back" data-leaf-back data-action="entry-leaf-back" aria-label="${escapeHtml(strings.leafBack)}"${hintAttr(strings.leafBack)}>‹</button>
                        <button type="button" class="entry-leaf-end is-on" data-leaf-on data-action="entry-leaf-on" aria-label="${escapeHtml(strings.leafOn)}"${hintAttr(strings.leafOn)}>›</button>
                        <div class="entry-leaf-name" data-leaf-name></div>
                        <div class="entry-leaf-words" data-leaf-words></div>
                    </div>
                    <div class="entry-dist-empty" data-entry-dist-empty hidden></div>
                </div>`;
}

/** The value select's options: the CSV's columns of numbers (the entry computes no value); with none, one option that says so. */
export function valueOptionsHtml(options: ReadonlyArray<{ id: ValueId; label: string }>, chosen: ValueId, strings: EntryStrings): string {
    if (!options.length) return `<option value="none" selected>${escapeHtml(strings.dsValueNone)}</option>`;
    return options.map(option => `<option value="${escapeHtml(option.id)}"${option.id === chosen ? ' selected' : ''}>${escapeHtml(option.label)}</option>`).join('');
}

/** The distribution's legend: the slots holding a recording, each a line in its colour; one without a number by its name. */
export function distributionLegendHtml(slots: readonly (string | null)[], line: (key: string) => { name: string; colour?: string }, strings: Pick<UiStrings, 'entryBase' | 'dsSlotCompare'>): string {
    return slots.flatMap((key, slot) => {
        if (!key) return [];
        const { name, colour } = line(key), own = hasNumber(slot) ? '' : ` style="border-left-color:${escapeHtml(colour ?? 'currentColor')}"`;
        return [`<span class="entry-dist-key"><span class="entry-dist-swatch slot-${slot}"${own}></span>${escapeHtml(hasNumber(slot) ? roleName(slot, strings) : name)}</span>`];
    }).join('');
}

/** A file's information as its cell writes it: its length in seconds, its sample rate in Hz, whether it is calibrated; — where not known. */
export function infoCell(row: DatasetRow, column: InfoId): string {
    if (column === 'calibration') return row.info?.calibration || '—';
    const number = infoNumber(row, column);
    if (number === null) return '—';
    return column === 'duration' ? number.toFixed(number < 10 ? 2 : 1) : String(Math.round(number));
}

/** The orders the rows can lie in: each column up and down. The choice is `column:up` or `column:down`. */
export function sortOptionsHtml(columns: ReadonlyArray<{ id: SortColumn; label: string }>, sort: { column: SortColumn; descending: boolean }): string {
    return columns.flatMap(column => [false, true].map(descending => {
        const chosen = sort.column === column.id && sort.descending === descending;
        return `<option value="${escapeHtml(column.id)}:${descending ? 'down' : 'up'}"${chosen ? ' selected' : ''}>${escapeHtml(column.label)} ${descending ? '↓' : '↑'}</option>`;
    })).join('');
}

export function groupOptionsHtml(options: ReadonlyArray<{ id: GroupId; label: string }>, chosen: GroupId): string {
    return options.map(option => `<option value="${escapeHtml(option.id)}"${option.id === chosen ? ' selected' : ''}>${escapeHtml(option.label)}</option>`).join('');
}

/** A filter as its chip says it: "ch = 2", "score 0.30 – 0.90", "score ≥ 0.30" (an open end), "line = L1 +2 more". */
export function filterChipText(filter: DatasetFilter, label: (column: ColumnId) => string, format: (column: ColumnId, value: number) => string, strings: EntryStrings): string {
    const name = label(filter.column);
    if (filter.kind === 'range' && filter.high === Infinity) return `${name} ≥ ${format(filter.column, filter.low)}`;
    if (filter.kind === 'range' && filter.low === -Infinity) return `${name} ≤ ${format(filter.column, filter.high)}`;
    return filter.kind === 'range'
        ? `${name} ${format(filter.column, filter.low)} ${strings.dsFilterRangeSeparator} ${format(filter.column, filter.high)}`
        : `${name} = ${filterValuesText(filter.values, strings)}`;
}

/** The values a filter keeps: two of them at most, then how many more. */
export function filterValuesText(values: readonly string[], strings: EntryStrings): string {
    const short = (text: string): string => middleEllipsis(text || strings.dsFilterBlank, 18);
    return values.length > 2 ? strings.dsFilterMoreValues.replace('{first}', () => short(values[0])).replace('{count}', String(values.length - 1)) : values.map(short).join(', ');
}

/** What a set made of the recordings these filters leave is called: what they keep ("Plan A · rpm 1500"), or the words that found it (`words`). */
export function filterSetName(filters: readonly DatasetFilter[], words: ReadonlyMap<ColumnId, string>, label: (column: ColumnId) => string, format: (column: ColumnId, value: number) => string, strings: EntryStrings): string {
    return filters.map(filter => (filter.kind === 'values' ? words.get(filter.column) ?? filterValuesText(filter.values, strings)
        : filter.low === filter.high ? `${label(filter.column)} ${format(filter.column, filter.low)}` : filterChipText(filter, label, format, strings))).join(' · ');
}

/** The filters as chips (× takes one off), then ＋ to filter by a column that is not on screen. */
export function filterChipsHtml(filters: readonly DatasetFilter[], label: (column: ColumnId) => string, format: (column: ColumnId, value: number) => string, strings: EntryStrings, tracks?: { count: number; only: boolean }): string {
    const chips = filters.map(filter => {
        const text = filterChipText(filter, label, format, strings);
        return `<span class="entry-fchip" data-testid="fchip"><button type="button" class="entry-fchip-body" data-action="entry-fchip" data-column="${escapeHtml(filter.column)}"${hintAttr(strings.dsFilterOn)}>${escapeHtml(text)}</button>`
            + `<button type="button" class="entry-fchip-x" data-action="entry-fchip-clear" data-column="${escapeHtml(filter.column)}" aria-label="${escapeHtml(strings.dsChipRemove)}"${hintAttr(strings.dsChipRemove)}>×</button></span>`;
    }).join('');
    // The rows on a track, as a filter that is there whenever a file is on one.
    const tracksChip = tracks && (tracks.count > 0 || tracks.only)
        ? `<button type="button" class="entry-ftracks${tracks.only ? ' is-on' : ''}" data-action="entry-tracks-only" aria-pressed="${tracks.only}"${hintAttr(strings.hintTracksOnly)}>${escapeHtml(strings.dsTracksOnly.replace('{n}', String(tracks.count)))}</button>`
        : '';
    return tracksChip + chips + `<button type="button" class="entry-fadd" data-action="entry-fadd">${escapeHtml(strings.dsFilterAdd)}</button>`;
}

/** Many files at once are analysed only once the count is confirmed: the question, under the conditions. */
export function tracksConfirmHtml(count: number | undefined, strings: EntryStrings): string {
    return count
        ? `<span class="entry-tracks-confirm" role="alert">${escapeHtml(strings.dsTracksConfirm.replace('{n}', uiNumber(count, strings.uiLocale)))}`
            + `<button type="button" class="is-primary" data-action="entry-tracks-all-go">${escapeHtml(strings.dsTracksConfirmGo)}</button>`
            + `<button type="button" data-action="entry-tracks-all-cancel">${escapeHtml(strings.dsCancel)}</button></span>`
        : '';
}

export function datasetColsHtml(view: Pick<DatasetScreenView, 'columns' | 'mode' | 'pictures'>): string {
    // The name and its four tools, then the channel, group and value right after them; spare width stays at the right end.
    const group = view.mode === 'all' && view.columns.group ? '<col class="entry-col-group-w">' : '';
    const info = view.columns.info.map(column => `<col class="entry-col-info-w entry-col-${column.id}-w">`).join('');
    return view.mode === 'unmatched'
        ? '<col class="entry-col-name-w"><col class="entry-col-reason-w"><col>'
        : `<col class="entry-col-mark-w">${view.pictures ? '<col class="entry-col-thumb-w">' : ''}<col class="entry-col-name-w"><col class="entry-col-ch-w">${info}${group}${view.columns.value ? '<col class="entry-col-value-w">' : ''}<col class="entry-col-fill-w">`;
}

export function datasetHeadHtml(view: DatasetScreenView, strings: EntryStrings): string {
    if (view.mode === 'unmatched') return `<tr><th>${escapeHtml(strings.entryColFile)}</th><th>${escapeHtml(strings.dsReason)}</th><th></th></tr>`;
    const head = (sortKey: DatasetScreenView['sort']['column'], column: DatasetColumn, extra = ''): string => {
        const sorted = view.sort.column === sortKey;
        const on = view.filtered.has(column.id);
        const arrow = sorted ? (view.sort.descending ? '\u00a0↓' : '\u00a0↑') : '';
        const hint = on ? strings.dsFilterOn : strings.dsFilterHead;
        const kind = sortKey === 'value' ? 'entry-col-value ' : sortKey === 'group' ? 'entry-col-group ' : sortKey === 'name' || sortKey === 'ch' ? '' : 'entry-col-info ';
        // A press on the name sorts by it, another turns the order; a value starts at its highest (the scores to check first).
        const descending = sorted ? !view.sort.descending : sortKey === 'value';
        const labelHint = [column.title ?? (sortKey === 'value' ? column.label : ''), strings.hintSortHead].filter(Boolean).join(' / ');
        const words = `${escapeHtml(column.label)}${arrow}${extra}`;
        const name = view.mode === 'all'
            ? `<button type="button" class="entry-th-label" data-action="entry-fsort" data-sort="${sortKey}" data-descending="${descending}"${hintAttr(labelHint)}>${words}</button>`
            : `<span class="entry-th-label"${hintAttr(column.title ?? column.label)}>${words}</span>`;
        return `<th class="${column.numeric ? 'entry-num ' : ''}${kind}${sorted ? 'is-sorted' : ''}" data-column="${escapeHtml(column.id)}"${sorted ? ` aria-sort="${view.sort.descending ? 'descending' : 'ascending'}"` : ''}><span class="entry-th">`
            + name
            + `<button type="button" class="entry-fbtn${on ? ' is-on' : ''}" data-action="entry-fhead" data-column="${escapeHtml(column.id)}" data-sort="${sortKey}" aria-label="${escapeHtml(`${column.label} ${strings.dsFilterHead}`)}"${hintAttr(hint)}>${on ? '▼' : '▾'}</button></span></th>`;
    };
    const conditions = view.byCondition ? conditionsOf(view).length : null, listed = uiNumber(conditions ?? view.rows.length, strings.uiLocale);
    const count = ` <span class="entry-th-count" title="${escapeHtml((conditions === null ? strings.dsRows : strings.dsConditions).replace('{n}', listed))}">${listed}</span>`;
    // The pictures' column has no name to sort or filter by: its head only says what the pictures are.
    const pictures = view.pictures ? `<th class="entry-thumb-h" data-entry-thumb-head aria-label="${escapeHtml(strings.thumbHead)}"${hintAttr(strings.hintThumbHead)}></th>` : '';
    return `<tr>${trackHeadHtml(view, strings)}${pictures}${head('name', view.columns.name, count)}${head('ch', view.columns.ch)}${view.columns.info.map(column => head(column.id, column)).join('')}${view.columns.group ? head('group', view.columns.group) : ''}${view.columns.value ? head('value', view.columns.value) : ''}<th></th></tr>`;
}

/** The same over the conditions: ＋ while one listed is not compared (the base is not counted), × once all are. */
function conditionsHeadHtml(view: DatasetScreenView, strings: EntryStrings): string {
    const keys = conditionsOf(view).map(line => line.key).filter(key => key !== view.slots[0]);
    if (!keys.length) return '<th class="entry-mark"></th>';
    const missing = keys.filter(key => !view.slots.includes(key)).length, all = missing === 0;
    const label = (all ? strings.dsConditionsNone : strings.dsConditionsAll).replace('{n}', uiNumber(all ? keys.length : missing, strings.uiLocale));
    return `<th class="entry-mark is-${all ? 'all' : missing === keys.length ? 'none' : 'some'}"><button type="button" class="entry-mark-all" data-action="entry-tracks-all" aria-pressed="${all ? 'true' : missing === keys.length ? 'false' : 'mixed'}" aria-label="${escapeHtml(label)}"${hintAttr(label)}>${all ? '×' : '＋'}</button></th>`;
}

/** The ＋/× over the marks: ＋ while a listed file is not compared (a click adds them all), × once all are (it takes them all off). */
function trackHeadHtml(view: DatasetScreenView, strings: EntryStrings): string {
    if (view.byCondition) return conditionsHeadHtml(view, strings);
    const files = new Set(view.rows.map(row => row.filePath));
    if (view.mode !== 'all' || !files.size) return '<th class="entry-mark"></th>';
    const on = [...files].filter(filePath => view.shown?.has(filePath)).length;
    const state = on === 0 ? 'none' : on === files.size ? 'all' : 'some';
    const label = state === 'all' || (state === 'some' && view.tracksAllOff) ? strings.dsTracksNone.replace('{n}', uiNumber(files.size, strings.uiLocale))
        : state === 'some' ? strings.dsTracksRest.replace('{n}', uiNumber(files.size - on, strings.uiLocale))
            : strings.dsTracksAll.replace('{n}', uiNumber(files.size, strings.uiLocale));
    return `<th class="entry-mark is-${state}"><button type="button" class="entry-mark-all" data-action="entry-tracks-all" aria-pressed="${state === 'all' ? 'true' : state === 'some' ? 'mixed' : 'false'}" aria-label="${escapeHtml(label)}"${hintAttr(label)}>${state === 'all' || (state === 'some' && view.tracksAllOff) ? '×' : '＋'}</button></th>`;
}

/** A CSV number as the table shows it: as written, to six significant figures; — for a blank. */
export function formatValue(number: number | null): string {
    return number === null ? '—' : withMinus(String(+number.toPrecision(6)));
}

/** What the names of the rows share (nameTail.ts), kept for the rows' list as it is (it is long). */
let listedLast: { rows: readonly DatasetRow[]; listed: ListedNames } | null = null;
const listedOf = (rows: readonly DatasetRow[]): ListedNames => {
    if (listedLast?.rows !== rows) listedLast = { rows, listed: listedNames(rows.map(rowTitle)) };
    return listedLast.listed;
};

/**
 * A file's name cut in its middle when the column is narrow (the head takes the ellipsis); the full path is its
 * tooltip. Its tail, always in sight, is where the names listed differ (`listed`, nameTail.ts), so recordings named by
 * their date stay told apart (#943); at least the run number and extension. Names that end in the same tail give up
 * first what they begin with alike (#1481).
 */
export function nameHtml(name: string, title: string, listed: ListedNames = NO_NAMES): string {
    const { shared } = listed, parts = listedParts(name, listed);
    if (parts.begun) {
        return `<span class="entry-nm is-split" title="${escapeHtml(title)}"><span class="entry-nm-begun" aria-hidden="true">${escapeHtml(parts.begun)}</span><span class="entry-nm-head" aria-hidden="true">${escapeHtml(parts.head)}</span><span class="entry-nm-tail" aria-hidden="true">${escapeHtml(parts.tail)}</span><span class="entry-nm-full">${escapeHtml(name)}</span></span>`;
    }
    const short = middleEllipsis(name, 48);
    const attrs = `title="${escapeHtml(title)}"`;
    // Counted in characters as seen (graphemes): the halves are separate boxes, so a cut inside an emoji or between a
    // base and its combining mark (a macOS name in NFD: カ + ゙) would never join again (#845).
    const characters = graphemes(short);
    const long = tailLength(characters, shared);
    const tail = characters.length > long + HEAD_LEAST ? long : shortTailLength(characters, shared);
    if (!tail) return `<span class="entry-nm" ${attrs}>${escapeHtml(short)}</span>`;
    const cut = characters.length - tail;
    // The two halves are separate boxes, which a screen reader would read with a space between: it reads the whole name instead.
    return `<span class="entry-nm is-split" ${attrs}><span class="entry-nm-head" aria-hidden="true">${escapeHtml(characters.slice(0, cut).join(''))}</span><span class="entry-nm-tail" aria-hidden="true">${escapeHtml(characters.slice(cut).join(''))}</span><span class="entry-nm-full">${escapeHtml(name)}</span></span>`;
}

/**
 * What a recording's name is led by, in this order wherever a recording is named: (＋ or ×, the table's first column,) its
 * role once it is compared, and ▶. Always in sight: which recordings are drawn, which are compared and what plays is read down the rows.
 * `at`: whether Tab stops on them (the picked recording's alone, so a long list is one stop and not three a row).
 */
export function leadHtml(row: DatasetRow, view: Pick<DatasetScreenView, 'mode' | 'playing' | 'slots' | 'current' | 'colour'>, at: boolean, strings: EntryStrings): string {
    if (view.mode === 'excluded') return '';
    const key = escapeHtml(row.key);
    const playing = view.playing === row.filePath;
    const slot = view.slots.indexOf(row.key);
    // (One without a number has its line's colour alone.)
    const colour = slot >= 0 && !hasNumber(slot) ? view.colour?.(row.filePath) : undefined, tab = at ? '' : ' tabindex="-1"';
    const badge = `<span class="entry-badge entry-slot-${hasNumber(slot) ? slot : 'more'}"${colour ? ` style="background:${escapeHtml(colour)}"` : ''}>${hasNumber(slot) ? slot : ''}</span>`;
    const role = slot < 0 ? '<span class="entry-role-room"></span>' : `<button type="button" class="entry-rbtn entry-rbtn-slot is-on slot-${slot}${row.key === view.current ? ' is-compared' : ''}" data-action="entry-row-slotmenu" data-key="${key}"${tab} aria-haspopup="menu" aria-label="${escapeHtml(`${roleName(slot, strings)} · ${strings.dsRowSlot}`)}"${hintAttr(strings.dsRowSlot)}>${badge}</button>`;
    // (A condition has in ▶'s place what lists its recordings: they are heard one at a time.)
    if (row.condition) {
        const { open } = row.condition, hint = open ? strings.hintConditionClose : strings.hintConditionOpen;
        return `<span class="entry-lead">${role}<button type="button" class="entry-rbtn entry-rbtn-open" data-action="entry-condition-open" data-key="${key}"${tab} aria-expanded="${open}" aria-label="${escapeHtml(`${hint}: ${rowTitle(row)}`)}"${hintAttr(hint)}>${open ? '▾' : '▸'}</button></span>`;
    }
    const playHint = playing ? strings.hintRowStop : strings.hintRowPlay;
    return `<span class="entry-lead">${role}<button type="button" class="entry-rbtn entry-rbtn-play${playing ? ' is-on' : ''}" data-action="entry-row-play" data-key="${key}"${tab} aria-pressed="${playing}" aria-label="${escapeHtml(`${playHint}: ${rowTitle(row)}`)}"${hintAttr(playHint)}>${playing ? '■' : '▶'}</button></span>`;
}

/**
 * Whether a row is among what is compared (its ＋ is then ×): it holds a slot, or its file is a track with none of its
 * rows in one (drawn beside the compared ones, in its own colour).
 */
export const rowTaken = (row: DatasetRow, slots: readonly (LineKey | null)[], onTrack: boolean): boolean => slots.includes(row.key) || (onTrack && !slotsOfFile(slots, row.filePath).length);

/** The ＋ or × of a recording outside the table (a tile): the table's own is its row's first cell. */
export function markHtml(row: DatasetRow, shown: boolean, strings: EntryStrings): string {
    return `<button type="button" class="entry-rbtn entry-rbtn-mark${shown ? ' is-on' : ''}" data-action="entry-row-track" data-key="${escapeHtml(row.key)}" role="checkbox" aria-checked="${shown}" aria-label="${escapeHtml(`${strings.dsTrackMark}: ${row.name}`)}"${hintAttr(strings.dsTrackMark)}>${shown ? '×' : '＋'}</button>`;
}

/** A row's tools right after its name: ✎, 外す; a memo that is there always shows. */
export function toolsHtml(row: DatasetRow, view: Pick<DatasetScreenView, 'mode' | 'memo'>, strings: EntryStrings): string {
    const key = escapeHtml(row.key);
    if (view.mode === 'excluded') return `<button type="button" class="entry-rbtn" data-action="entry-row-restore" data-key="${key}"${hintAttr(strings.dsRowRestore)}>${escapeHtml(strings.dsRowRestore)}</button>`;
    const memo = view.memo.get(row.key);
    return `<button type="button" class="entry-rbtn${memo ? ' is-on' : ' is-hover'}" data-action="entry-row-memo" data-key="${key}" aria-label="${escapeHtml(strings.dsRowMemo)}"${hintAttr(memo ?? strings.dsRowMemo)}>✎</button>`
        + `<button type="button" class="entry-rbtn is-hover entry-rbtn-exclude" data-action="entry-row-exclude" data-key="${key}" aria-label="${escapeHtml(strings.dsRowExclude)}"${hintAttr(strings.dsRowExclude)}>${escapeHtml(strings.dsRowExcludeShort)}</button>`;
}

/** A condition's line: ＋ or ×, its role, ▸ to its recordings, its name and how many they are, and the span of their values on show. */
function conditionRowHtml(row: DatasetRow, view: DatasetScreenView, strings: EntryStrings): string {
    const { count = 0, span = null } = row.condition ?? {}, key = escapeHtml(row.key), tools = setOf(row.key) === null ? '' : `<span class="entry-rowtools"><button type="button" class="entry-rbtn is-hover" data-action="entry-set-dissolve" data-key="${key}"${hintAttr(strings.hintSetDissolve)}>${escapeHtml(strings.dsSetDissolve)}</button></span>`, slot = view.slots.indexOf(row.key), focused = row.key === view.focused, current = row.key === view.current, name = rowTitle(row);
    const taken = slot > 0, several = strings.conditionCount.replace('{n}', uiNumber(count, strings.uiLocale));
    const mark = slot === 0 ? '<td class="entry-mark"></td>' : `<td class="entry-mark" data-action="entry-row-track" data-key="${key}" role="checkbox" tabindex="${focused ? 0 : -1}" aria-checked="${taken}" aria-label="${escapeHtml(`${strings.dsTrackMark}: ${name}`)}">${taken ? '×' : '＋'}</td>`;
    const value = !view.columns.value ? '' : `<td class="entry-num entry-col-value"><bdi dir="ltr">${!span || span.low === span.high ? formatValue(span?.low ?? null) : `${formatValue(span.low)}–${formatValue(span.high)}`}</bdi></td>`;
    return `<tr class="entry-row is-condition${focused ? ' is-focused' : ''}${taken ? ' is-shown' : ''}${current ? ' is-compared' : ''}" data-key="${key}" aria-selected="${focused}"${current ? ' aria-current="true"' : ''}>${mark}${view.pictures ? '<td class="entry-thumb-cell"></td>' : ''}`
        + `<td class="entry-name" aria-label="${escapeHtml(`${name} · ${several}`)}"><span class="entry-ncell">${leadHtml(row, view, focused, strings)}${nameHtml(name, name)}<span class="entry-condition-n">${escapeHtml(several)}</span>${tools}</span></td>`
        + `<td class="entry-num entry-col-ch"></td>${view.columns.info.map(() => '<td class="entry-col-info"></td>').join('')}${view.columns.group ? '<td class="entry-col-group"></td>' : ''}${value}<td></td></tr>`;
}

/** The rows `first` to `last` of the view (the rest as spacers of `rowHeight`), so a table of 100,000 rows draws only what is on screen. */
export function datasetRowsHtml(view: DatasetScreenView, first: number, last: number, rowHeight: number, strings: EntryStrings): string {
    const spacer = (rows: number): string => (rows > 0 ? `<tr class="entry-spacer-row" aria-hidden="true" style="height:${rows * rowHeight}px"></tr>` : '');
    const lines = tableLines(view);
    const listed = listedOf(view.rows), focusedAt = focusedLine(lines, view.focused, view.focusedInSet);
    const rows = lines.slice(first, last).map((line, index) => {
        const row = line, focused = first + index === focusedAt;
        if (row.condition) return conditionRowHtml(row, view, strings);
        const classes = ['entry-row'];
        if (row.inSet || view.conditions) classes.push('is-within');
        if (focused) classes.push('is-focused');
        const taken = rowTaken(row, view.slots, !!view.shown?.has(row.filePath)), current = row.key === view.current;
        if (taken) classes.push('is-shown');
        if (current) classes.push('is-compared');
        if (view.mode === 'excluded') classes.push('is-excluded');
        const info = view.columns.info.map(column => `<td class="${column.numeric ? 'entry-num ' : ''}entry-col-info">${escapeHtml(infoCell(row, column.id))}</td>`).join('');
        const group = view.columns.group ? `<td class="entry-col-group" title="${escapeHtml(groupOf(row, view.group))}">${escapeHtml(middleEllipsis(groupOf(row, view.group), 16) || '—')}</td>` : '';
        return `<tr class="${classes.join(' ')}" data-key="${escapeHtml(row.key)}"${row.inSet ? ` data-in-set="${escapeHtml(row.inSet)}"` : ''} data-file-path="${escapeHtml(row.filePath)}" aria-selected="${focused}"${current ? ' aria-current="true"' : ''}>`
            // ＋ adds the row to what is compared, × takes it off: a click, T, or Enter / Space on it.
            // The focused row's is the one Tab reaches.
            + (view.mode === 'excluded' ? '<td class="entry-mark"></td>' : `<td class="entry-mark" data-action="entry-row-track" data-key="${escapeHtml(row.key)}" role="checkbox" tabindex="${focused ? 0 : -1}" aria-checked="${taken}" aria-label="${escapeHtml(`${strings.dsTrackMark}: ${row.name}`)}">${taken ? '×' : '＋'}</td>`)
            + (view.pictures ? '<td class="entry-thumb-cell"></td>' : '')
            // (Named by the recording alone, not by the controls beside it.)
            + `<td class="entry-name" aria-label="${escapeHtml(rowTitle(row))}"><span class="entry-ncell">${leadHtml(row, view, focused, strings)}${nameHtml(rowTitle(row), `${row.filePath}${(row.channels ?? 1) > 1 ? ` · ch ${row.ch} / ${row.channels}` : ''}`, listed)}${view.findingsOf?.(row.filePath) ?? ''}${cutBadgeHtml(row.info?.durationS, row.info?.declaredS, strings)}<span class="entry-rowtools">${toolsHtml(row, view, strings)}</span></span></td>`
            + `<td class="entry-num entry-col-ch${(row.channels ?? 1) > 1 ? '' : ' is-single'}">${row.channels === undefined ? '—' : row.ch}</td>${info}${group}`
            + `${view.columns.value ? `<td class="entry-num entry-col-value">${formatValue(valueOf(row, view.value))}</td>` : ''}<td></td></tr>`;
    }).join('');
    return spacer(first) + rows + spacer(lines.length - last);
}

/** The recordings that could not be read, the tables of values, and the CSV rows and recordings that did not match, with why. */
export function notListedRowsHtml({ unmatched, unreadable, tables }: NotListed, strings: EntryStrings): string {
    const reason: Record<Unmatched['reason'], string> = { missing: strings.dsReasonMissing, ambiguous: strings.dsReasonAmbiguous, repeated: strings.dsReasonRepeated, 'no-row': strings.dsReasonNoRow };
    const name = (path: string): string => path.slice(path.replace(/\\/g, '/').lastIndexOf('/') + 1);
    const detailOf = (item: Unmatched): string => item.candidates ? summarizeAudioCandidates(item.candidates, { separator: strings.dsListSeparator, more: strings.dsMoreCandidates }) : item.detail;
    return [
        ...unreadable.map(item => `<tr class="entry-row is-unmatched"><td class="entry-name" title="${escapeHtml(item.filePath)}">${escapeHtml(middleEllipsis(name(item.filePath)))}</td><td class="entry-why">${escapeHtml(strings.dsReasonUnreadable)}</td><td class="entry-why-detail" title="${escapeHtml(item.reason)}">${escapeHtml(faultText(item.reason, strings))}</td></tr>`),
        ...tables.map(filePath => `<tr class="entry-row is-unmatched"><td class="entry-name" title="${escapeHtml(filePath)}">${escapeHtml(middleEllipsis(name(filePath)))}</td><td class="entry-why">${escapeHtml(strings.dsReasonTable)}</td><td class="entry-why-detail" title="${escapeHtml(strings.dsReasonTableDetail)}">${escapeHtml(strings.dsReasonTableDetail)}</td></tr>`),
        ...unmatched.map(item => `<tr class="entry-row is-unmatched"${item.filePath ? ` data-file-path="${escapeHtml(item.filePath)}"` : ''}><td class="entry-name">${escapeHtml(item.filePath ? middleEllipsis(name(item.filePath)) : strings.dsCsvRow.replace('{n}', String(item.row)))}</td>`
            + `<td class="entry-why">${escapeHtml(reason[item.reason])}</td><td class="entry-why-detail" title="${escapeHtml(detailOf(item))}">${escapeHtml(detailOf(item))}</td></tr>`),
    ].join('');
}

/** The column's ▾: sort, clear, then a search and check list with each value's row count (a range for numbers); OK / Cancel. */
export function filterPopHtml(options: {
    column: DatasetColumn; anchored: boolean; columns: readonly DatasetColumn[]; sortKey?: DatasetScreenView['sort']['column']; sort: DatasetScreenView['sort'];
    filter?: DatasetFilter; search: string; values?: ReadonlyArray<[string, number]>; checked?: ReadonlySet<string>; range?: { low: string; high: string; min: string; max: string }; setHtml: string;
}, strings: EntryStrings): string {
    const { column } = options;
    const title = options.anchored ? `<b>${escapeHtml(column.label)}</b>`
        : `<label class="entry-fpop-col">${escapeHtml(strings.dsFilterColumn)} <select data-action="entry-fcol" aria-label="${escapeHtml(strings.dsFilterColumn)}">${options.columns.map(item => `<option value="${escapeHtml(item.id)}"${item.id === column.id ? ' selected' : ''}>${escapeHtml(item.label)}</option>`).join('')}</select></label>`;
    const sort = options.sortKey ? [false, true].map(descending => `<button type="button" class="entry-mi" data-action="entry-fsort" data-sort="${options.sortKey}" data-descending="${descending}"><span class="entry-mi-ic">${column.numeric ? (descending ? '9↓' : '1↓') : (descending ? 'Z↓' : 'A↓')}</span>${escapeHtml(descending ? strings.dsSortDesc : strings.dsSortAsc)}${options.sort.column === options.sortKey && options.sort.descending === descending ? ' ✓' : ''}</button>`).join('') + '<hr>' : '';
    const clear = `<button type="button" class="entry-mi" data-action="entry-fclear"${options.filter ? '' : ' disabled'}><span class="entry-mi-ic">⊘</span>${escapeHtml(strings.dsFilterClear.replace('{col}', column.label))}</button>`;
    const body = options.range
        ? `<div class="entry-fpop-label">${escapeHtml(strings.dsFilterRange)}</div><div class="entry-frange"><input type="number" step="any" data-entry-flow aria-label="${escapeHtml(strings.dsFilterLow)}" placeholder="${escapeHtml(options.range.min)}" value="${escapeHtml(options.range.low)}"> ${escapeHtml(strings.dsFilterRangeSeparator)} <input type="number" step="any" data-entry-fhigh aria-label="${escapeHtml(strings.dsFilterHigh)}" placeholder="${escapeHtml(options.range.max)}" value="${escapeHtml(options.range.high)}"></div>`
        : `<input type="search" data-entry-fsearch aria-label="${escapeHtml(strings.dsFilterSearch)}" placeholder="${escapeHtml(strings.dsFilterSearch)}" value="${escapeHtml(options.search)}"><div class="entry-flist" data-entry-flist role="group" aria-label="${escapeHtml(column.label)}">${checkListHtml(options.values ?? [], options.checked ?? new Set(), options.search, strings)}</div>`;
    return `<div class="entry-fpop" role="dialog" aria-label="${escapeHtml(column.label)}" data-entry-fpop>${title}${sort}${clear}${body}`
        + `<div class="entry-fpop-set" data-entry-fset>${options.setHtml}</div><div class="entry-fpop-bar"><button type="button" class="entry-primary" data-action="entry-fok">OK</button><button type="button" data-action="entry-fcancel">${escapeHtml(strings.dsCancel)}</button></div></div>`;
}

/** The filter's 「この N 本を 1 つの組にする」: a set of what it would leave (null: it leaves everything, or nothing is ticked). */
export function filterSetHtml(count: number | null, strings: EntryStrings): string {
    const able = count !== null && count > 1;
    return `<button type="button" data-action="entry-fset"${able ? '' : ' disabled'}${hintAttr(strings.hintFilterSet)}>${escapeHtml(able ? strings.dsFilterSet.replace('{n}', uiNumber(count, strings.uiLocale)) : strings.dsFilterSetNone)}</button>`;
}

const LIST_MAX = 200;

/** The check list of a column's values matching `search` (a tri-state "select all" over them), at most 200 drawn. */
export function checkListHtml(values: ReadonlyArray<[string, number]>, checked: ReadonlySet<string>, search: string, strings: EntryStrings): string {
    const needle = search.trim().toLowerCase();
    const hit = values.filter(([value]) => !needle || value.toLowerCase().includes(needle));
    const on = hit.filter(([value]) => checked.has(value)).length;
    const all = on === 0 ? 'false' : on === hit.length ? 'true' : 'mixed';
    return `<label class="entry-ck"><input type="checkbox" data-entry-fall${all === 'true' ? ' checked' : ''} aria-checked="${all}">${escapeHtml(needle ? strings.dsFilterAllFound : strings.dsFilterAll)}</label>`
        + hit.slice(0, LIST_MAX).map(([value, count]) => `<label class="entry-ck" title="${escapeHtml(value)}"><input type="checkbox" data-entry-fvalue="${escapeHtml(value)}"${checked.has(value) ? ' checked' : ''}><span class="entry-ck-v">${escapeHtml(value ? middleEllipsis(value, 28) : strings.dsFilterBlank)}</span><span class="entry-ck-n">${uiNumber(count, strings.uiLocale)}</span></label>`).join('')
        + (hit.length > LIST_MAX ? `<div class="entry-ck-more">${escapeHtml(strings.dsFilterMore.replace('{n}', uiNumber(hit.length - LIST_MAX, strings.uiLocale)))}</div>` : '')
        + (hit.length ? '' : `<div class="entry-ck-more">${escapeHtml(strings.dsFilterNone)}</div>`);
}

/**
 * A row's menu: its slot, its memo and taking it out (beside the tracks a row has no buttons of its own for those two: the
 * name keeps the room). A row of a file of several channels (`channels`) also puts its ch1 and ch2 side by side (#1027).
 */
export function slotMenuHtml(key: string, slots: readonly (string | null)[], strings: EntryStrings, channels = 1, condition = false, set = false): string {
    const at = slots.indexOf(key);
    return `<div class="entry-slotmenu" role="menu" aria-label="${escapeHtml(strings.dsRowSlot)}" data-entry-slotmenu>`
        + [0, 1, 2, 3].map(slot => `<button type="button" role="menuitemradio" aria-checked="${at === slot}" class="entry-mi" data-action="entry-row-slot" data-slot="${slot}" data-key="${escapeHtml(key)}"><span class="entry-badge entry-slot-${slot}">${slot}</span> ${escapeHtml(roleName(slot, strings))}<kbd>${slot}</kbd></button>`).join('')
        + (at >= 0 ? `<button type="button" role="menuitem" class="entry-mi" data-action="entry-row-slot" data-slot="-1" data-key="${escapeHtml(key)}">${escapeHtml(strings.dsSlotOut)}</button>` : '')
        + (channels > 1 ? `<button type="button" role="menuitem" class="entry-mi" data-action="entry-row-slot-pair" data-key="${escapeHtml(key)}">${escapeHtml(strings.dsSlotPair)}</button>` : '')
        // (A condition is no recording: it has no memo, and is not left out.)
        + (condition ? '' : `<button type="button" role="menuitem" class="entry-mi entry-mi-apart" data-action="entry-row-memo" data-key="${escapeHtml(key)}">${escapeHtml(strings.dsRowMemo)}</button>`
        + `<button type="button" role="menuitem" class="entry-mi" data-action="entry-row-exclude" data-key="${escapeHtml(key)}"${hintAttr(strings.dsRowExclude)}>${escapeHtml(strings.dsRowExcludeMenu)}</button>`)
        + (set ? `<button type="button" role="menuitem" class="entry-mi entry-mi-apart" data-action="entry-set-dissolve" data-key="${escapeHtml(key)}"${hintAttr(strings.hintSetDissolve)}>${escapeHtml(strings.dsSetDissolve)}</button>` : '')
        + '</div>';
}

/** 「レシピをまとめて書き出す」: the rows it is for (the filtered ones, or all), then 書き出す. */
export function batchPopHtml(filtered: { recordings: number; channels: number }, all: { recordings: number; channels: number }, choice: 'filtered' | 'all', strings: EntryStrings): string {
    const option = (value: 'filtered' | 'all', text: string): string => `<label class="entry-batch-opt"><input type="radio" name="entry-batch-scope" value="${value}" data-entry-batch-scope${choice === value ? ' checked' : ''}> ${escapeHtml(text)}</label>`;
    const say = (text: string, count: { recordings: number; channels: number }): string => text.replace('{n}', uiNumber(count.recordings, strings.uiLocale)).replace('{m}', uiNumber(count.channels, strings.uiLocale));
    return `<div class="entry-batch" role="dialog" aria-label="${escapeHtml(strings.dsBatch)}" data-entry-batch><b>${escapeHtml(strings.dsBatch)}</b>`
        + option('filtered', say(strings.dsBatchFiltered, filtered)) + option('all', say(strings.dsBatchAll, all))
        + `<div class="entry-fpop-label">${escapeHtml(fillTemplate(strings.dsBatchNote, { ends: SKIPPED_ENDS_S }))}</div>`
        + `<div class="entry-fpop-bar"><button type="button" class="entry-primary" data-action="entry-batch-go">${escapeHtml(strings.dsBatchGo)}</button><button type="button" data-action="entry-batch-cancel">${escapeHtml(strings.dsCancel)}</button></div></div>`;
}

/**
 * The base select over the list: the question while no base is chosen and none is taken unasked (`ask`), slot 1's group
 * median (auto; `auto` names it, null where it has none), a chosen group's median, the recording
 * in slot 0 when one is there, or another of the listed ones (the first LIST_MAX of them: a filter
 * brings the rest, or their row's 0–3 menu). `toTick`: there are recordings to tick, listed now or not.
 */
export function baseOptionsHtml(groups: ReadonlyArray<{ name: string; label: string }>, chosen: string | null, slotRow: string | null, auto: string | null, ask: boolean, recordings: { keys: readonly string[]; toTick: boolean; name(key: string): string }, strings: EntryStrings): string {
    const option = (value: string, label: string, selected: boolean): string => `<option value="${escapeHtml(value)}"${selected ? ' selected' : ''}>${escapeHtml(label)}</option>`;
    return (slotRow !== null ? option('row', `0 ${slotRow}`, true) : '')
        + (ask ? `<option value="ask" selected disabled hidden>${escapeHtml(strings.dsBaseAsk)}</option>` : '')
        + (auto === null ? '' : option('auto', auto, slotRow === null && chosen === null && !ask))
        + groups.map(group => option(`group:${group.name}`, group.label, slotRow === null && chosen === group.name)).join('')
        + (recordings.toTick ? `<option value="pick">${escapeHtml(strings.dsBasePickOption)}</option>` : '')
        + (recordings.keys.length ? `<optgroup label="${escapeHtml(strings.dsBaseRecordings)}">${recordings.keys.slice(0, LIST_MAX).map(key => option(`row:${key}`, recordings.name(key), false)).join('')}`
            + `${recordings.keys.length > LIST_MAX ? `<option disabled>${escapeHtml(strings.dsBaseMore.replace('{n}', uiNumber(recordings.keys.length - LIST_MAX, strings.uiLocale)))}</option>` : ''}</optgroup>` : '');
}

/** The base field's check list of recordings: a search, then what basePickListHtml writes of those it finds. */
export function basePickHtml(list: string, strings: EntryStrings): string {
    return `<div class="entry-fpop" role="dialog" aria-label="${escapeHtml(strings.dsBasePick)}" data-entry-fpop><b>${escapeHtml(strings.dsBasePick)}</b>`
        + `<input type="search" data-entry-bsearch aria-label="${escapeHtml(strings.dsFilterSearch)}" placeholder="${escapeHtml(strings.dsFilterSearch)}"><div data-entry-bpick>${list}</div></div>`;
}

/** Those found, as [file, name] (at most 200 drawn), the ticked ones checked, and what makes them the base: `count` of them, found now or not. */
export function basePickListHtml(files: ReadonlyArray<[string, string]>, ticked: ReadonlySet<string>, count: number, strings: EntryStrings): string {
    const more = files.length > LIST_MAX ? `<div class="entry-ck-more">${escapeHtml(strings.dsFilterMore.replace('{n}', uiNumber(files.length - LIST_MAX, strings.uiLocale)))}</div>` : '';
    return `<div class="entry-flist" role="group" aria-label="${escapeHtml(strings.dsBasePick)}">${files.slice(0, LIST_MAX).map(([file, name]) => `<label class="entry-ck" title="${escapeHtml(name)}"><input type="checkbox" data-entry-bfile="${escapeHtml(file)}"${ticked.has(file) ? ' checked' : ''}><span class="entry-ck-v">${escapeHtml(middleEllipsis(name, 28))}</span></label>`).join('')}`
        + `${more}${files.length ? '' : `<div class="entry-ck-more">${escapeHtml(strings.dsFilterNone)}</div>`}</div>`
        + `<div class="entry-fpop-bar"><button type="button" class="entry-primary" data-action="entry-base-pick" data-entry-bgo${count ? '' : ' disabled'}>${escapeHtml(strings.dsBasePickGo.replace('{n}', uiNumber(count, strings.uiLocale)))}</button><button type="button" data-action="entry-fcancel">${escapeHtml(strings.dsCancel)}</button></div>`;
}

export function memoPopHtml(name: string, text: string, strings: EntryStrings): string {
    return `<div class="entry-memo" role="dialog" aria-label="${escapeHtml(strings.dsRowMemo)}" data-entry-memo><b>${escapeHtml(name)}</b>`
        + `<textarea data-entry-memo-text aria-label="${escapeHtml(strings.dsRowMemo)}" placeholder="${escapeHtml(strings.dsMemoPlaceholder)}">${escapeHtml(text)}</textarea>`
        + `<div class="entry-fpop-bar"><button type="button" class="entry-primary" data-action="entry-memo-close">${escapeHtml(strings.dsMemoClose)}</button></div></div>`;
}

/** Dialogs close on Escape, like every dialog in the panel. */
export function closesEntryDialog(event: Pick<KeyboardEvent, 'key'>): boolean {
    return event.key === 'Escape';
}

/** The columns of a file's own information, as the table names them. */
export const infoColumns = (strings: UiStrings): Array<DatasetColumn & { id: InfoId }> => [
    { id: 'duration', label: strings.entryColDuration, numeric: true },
    { id: 'fs', label: strings.entryColRate, numeric: true, title: strings.entryColRateTitle },
    { id: 'calibration', label: strings.entryColCalibration, numeric: false },
];
