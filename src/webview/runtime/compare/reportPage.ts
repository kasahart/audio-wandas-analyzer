/**
 * The first file to open of a comparison's folder: one page that says the result (Compare's own sentence, taken with the
 * picture on show), what a person or a program wrote of it, the figure, and what it is of: the recordings and their base, the region, the steps, the
 * calibration, the memos, and which files of the folder repeat the calculation (#1131). It stands alone (the figure is
 * in it), runs nothing and loads nothing. This module makes no number: every one is a word it is handed.
 */
import type { baseDrawn } from '../../charts/compareOverlay';
import type { ReadLine } from './compareManifest';
import { roleName } from '../../../shared/gui/roleNames';
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import { SKIPPED_ENDS_S } from '../../../shared/recipe/eventExclusion';
import { COMPARE_MANIFEST_NAME, CSV_SOURCE_NAME, RECOMPUTE_NAME } from './compareManifest';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';

export type ReportPageStrings = Pick<UiStrings,
    | 'uiLocale' | 'entryColFile' | 'reportDefinitions' | 'entryBase' | 'dsSlotCompare' | 'reportMemo' | 'reportOffset' | 'stepRegion' | 'stepAll'
    | 'reportPage' | 'reportCsv' | 'reportPageNoResult' | 'reportPageRecordings' | 'reportPageOf' | 'reportPageSteps' | 'reportPageCalibration' | 'reportPageCalibrated' | 'stageConclusionUncalibrated'
    | 'reportPageEnds' | 'reportPageExcluded' | 'reportPageFiles' | 'reportPageRecipe' | 'reportPageRecipeRun' | 'reportPageRecipeApp' | 'reportPageRecipeLacks' | 'reportPageFigure' | 'reportPageTable' | 'reportPageCsv' | 'reportPageDefinitions' | 'reportPageManifest' | 'reportPageRecompute' | 'reportPageRecomputeHow' | 'reportPageRecomputeFolder' | 'reportPageProgram' | 'reportPageCsvReader' | 'reportPageMade'
    | 'findings' | 'reportPageNoFindings'>;

/** What a person or a program wrote of the comparison (#1531): its words, and who wrote it, when and the verdict given on it, in words. */
export interface ReportNote { text: string; by: readonly string[] }

/** What Compare says of the picture on show, in its own words, taken at the click. */
export interface ReportResult {
    /** The conclusion's sentence, in pieces: a recording's name has the colour of its line in the figure. Empty where there is none. */
    said: ReadonlyArray<{ text: string; color?: string }>;
    /** What the sentence is of; with none, the Δ as the figure words it, or why there is none. */
    of: string;
    /** The steps up to the one on screen. */
    steps: string;
    /** Whether every recording compared is calibrated; null: not known. */
    calibrated: boolean | null;
    /** The line a base group is drawn as, what the Δ is taken from, and what the band beside it is of (null: none drawn); none without a group's line. */
    base?: ReturnType<typeof baseDrawn>;
}

type Level = { calibrationStatus?: string } | undefined;
export interface ReportLevels {
    /** The compared recording and every one of its base. */
    sides: readonly Level[];
    /** The other compare slots' recordings: rows of the report, and not of the Δ. */
    slotted: readonly Level[];
}

/** What the report asks of the comparison on show. */
export interface ReportSources extends ReportLevels {
    /** Its recordings, each with its analysis' answer as it is when asked. */
    lines(): ReadLine[];
}

/**
 * Whether every recording of the report is calibrated (null: not known of one, and none is known not to be). Of a base
 * group the Δ was taken of some: `delta` is the figure service's word on those, and goes before the sides' own.
 */
export function reportCalibrated(delta: boolean | undefined, { sides, slotted }: ReportLevels): boolean | null {
    const known = (level: Level): boolean | null => (level ? level.calibrationStatus === 'calibrated' : null);
    const each = [...(delta === undefined ? sides.map(known) : [delta]), ...slotted.map(known)];
    return each.includes(false) ? false : !each.length || each.includes(null) ? null : true;
}

export interface ReportPageInput {
    result: ReportResult;
    /** The conditions' headings: two may be of one name, so a recording's cells go by place. */
    columns: readonly string[];
    /** The compared recordings by slot, each with its base in words. */
    recordings: ReadonlyArray<{ slot: number; /** The condition it is compared as one of. */ condition?: string; name: string; cells: readonly string[]; base: string; offsetS: number; memo: string }>;
    /** The findings written of this comparison. */
    notes: readonly ReportNote[];
    /** Whether any recording stands at a time offset. */
    offsets: boolean;
    /** The region's start and end (s), as the report's CSV writes them; null: the whole recordings. */
    region: readonly [string, string] | null;
    /** How many events were left out of a trigger's. */
    excluded: number;
    /** The figure's PNG in base64; null with none on show. */
    png: string | null;
    /** The folder's other files. */
    files: readonly string[];
    /** The end of the name of the Recipe to run in wandas, where the folder has one beside the Recipe to open in the app. */
    runSuffix: string;
    /** The package the folder's program is run with; null without the program. */
    requires: string | null;
    now: Date;
}

const STYLE = 'body{margin:0 auto;padding:24px;max-width:960px;font:15px/1.6 system-ui,sans-serif;color:#1c2128;background:#fff}h1{font-size:24px;line-height:1.4;margin:0 0 4px}h1 b{font-weight:inherit;border-bottom:4px solid;box-shadow:0 1px 0 #59636e;-webkit-box-decoration-break:clone;box-decoration-break:clone}h2{font-size:16px;margin:24px 0 6px}p{margin:4px 0}'
    + 'img{display:block;width:100%;height:auto;margin:16px 0}table{border-collapse:collapse;width:100%}th,td{border:1px solid #d0d7de;padding:4px 8px;text-align:left;vertical-align:top;overflow-wrap:anywhere}th{background:#f6f8fa;font-weight:600}'
    + 'dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0}dt{font-weight:600}dd{margin:0;overflow-wrap:anywhere}.note{white-space:pre-wrap;overflow-wrap:anywhere}.by{color:#59636e;font-size:13px;margin-bottom:10px}pre{margin:4px 0;padding:8px 12px;background:#f6f8fa;border:1px solid #d0d7de;font:13px/1.6 ui-monospace,Consolas,monospace;white-space:pre-wrap;overflow-wrap:anywhere}.files td:first-child{white-space:nowrap}.warn{border-left:4px solid #bc4c00;padding-left:8px}footer{margin-top:24px;color:#59636e;font-size:13px}@media print{body{padding:0}h2,img,table,pre{break-inside:avoid}}';

/** What one file of the folder is for. */
function fileWords(name: string, { files, runSuffix, offsets, excluded }: ReportPageInput, strings: ReportPageStrings): string {
    if (name.endsWith('.recipe.json')) {
        const which = !files.some(file => file.endsWith(runSuffix)) ? strings.reportPageRecipe : name.endsWith(runSuffix) ? strings.reportPageRecipeRun : strings.reportPageRecipeApp;
        const channel = /\.(ch\d+)(?:\.from0)?\.recipe\.json$/u.exec(name)?.[1];
        // (A Recipe has no place for them: what a reader who runs it must add is said in the definitions.)
        return [...(channel ? [`${channel}:`] : []), which, ...(offsets || excluded ? [fillTemplate(strings.reportPageRecipeLacks, { file: `${strings.reportDefinitions}.json` })] : [])].join(' ');
    }
    if (name.endsWith('.png')) return strings.reportPageFigure;
    if (name === COMPARE_MANIFEST_NAME) return strings.reportPageManifest;
    if (name.endsWith('.json')) return strings.reportPageDefinitions;
    if (name === RECOMPUTE_NAME) return strings.reportPageProgram;
    if (name === CSV_SOURCE_NAME) return strings.reportPageCsvReader;
    return name.startsWith(strings.reportCsv) ? strings.reportPageCsv : strings.reportPageTable;
}

const two = (value: number): string => String(value).padStart(2, '0');
/** The day and the minute it was written, in the machine's own time, the same in every language. */
export const dayText = (at: Date): string => `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
function minuteText(at: Date): string {
    return `${dayText(at)} ${two(at.getHours())}:${two(at.getMinutes())}`;
}

export function reportPageHtml(input: ReportPageInput, strings: ReportPageStrings): string {
    const { result } = input, text = escapeHtml;
    const said = result.said.map(piece => piece.text).join('') || strings.reportPageNoResult;
    // (Underlined as on Compare's first line, so the sentence and the figure's lines are told together: R7. The grey edge shows a pale colour on white.)
    const heading = result.said.map(piece => (piece.color ? `<b style="border-color:${text(piece.color)}">${text(piece.text)}</b>` : text(piece.text))).join('') || text(said);
    const row = (cells: readonly string[], tag = 'td'): string => `<tr>${cells.map(cell => `<${tag}>${text(cell)}</${tag}>`).join('')}</tr>`;
    const recordings = row(['', strings.entryColFile, ...input.columns, strings.entryBase, ...(input.offsets ? [strings.reportOffset] : []), strings.reportMemo], 'th')
        + input.recordings.map(item => row([`${roleName(item.slot, strings)}${item.condition === undefined ? '' : ` · ${item.condition}`}`, item.name, ...input.columns.map((_, index) => item.cells[index] ?? ''), item.base, ...(input.offsets ? [String(item.offsetS)] : []), item.memo])).join('');
    const calibration = result.calibrated === null ? '' : result.calibrated ? strings.reportPageCalibrated : strings.stageConclusionUncalibrated;
    const facts: Array<[string, string]> = [
        [strings.stepRegion, `${input.region ? `${input.region[0]}–${input.region[1]} s` : strings.stepAll} · ${fillTemplate(strings.reportPageEnds, { ends: SKIPPED_ENDS_S })}`],
        [strings.reportPageSteps, result.steps],
        ...(calibration ? [[strings.reportPageCalibration, calibration] as [string, string]] : []),
        ...(input.excluded ? [[strings.reportPageExcluded, String(input.excluded)] as [string, string]] : []),
    ];
    return `<!DOCTYPE html>\n<html lang="${text(strings.uiLocale)}"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">`
        + `<meta name="viewport" content="width=device-width, initial-scale=1"><title>${text(said)}</title><style>${STYLE}</style></head><body>\n`
        + `<h1>${heading}</h1>\n${result.of ? `<p${result.of.startsWith(strings.stageConclusionUncalibrated) ? ' class="warn"' : ''}>${text(result.of)}</p>\n` : ''}`
        + `<h2>${text(strings.findings)}</h2>\n${input.notes.map(note => `<p class="note">${text(note.text)}</p>\n${note.by.length ? `<p class="by">${text(note.by.join(' · '))}</p>\n` : ''}`).join('') || `<p>${text(strings.reportPageNoFindings)}</p>\n`}`
        + (input.png ? `<img alt="${text(said)}" src="data:image/png;base64,${text(input.png)}">\n` : '')
        + `<h2>${text(strings.reportPageRecordings)}</h2>\n<table>${recordings}</table>\n`
        + `<h2>${text(strings.reportPageOf)}</h2>\n<dl>${facts.map(([name, words]) => `<dt>${text(name)}</dt><dd>${text(words)}</dd>`).join('')}</dl>\n`
        + (input.requires === null ? '' : `<h2>${text(strings.reportPageRecompute)}</h2>\n<p>${text(strings.reportPageRecomputeHow)}</p>\n<pre>pip install "${text(input.requires)}"\npython ${RECOMPUTE_NAME} ${text(strings.reportPageRecomputeFolder)}</pre>\n`)
        + `<h2>${text(strings.reportPageFiles)}</h2>\n<table class="files">${input.files.map(name => row([name, fileWords(name, input, strings)])).join('')}</table>\n`
        + `<footer>${text(fillTemplate(strings.reportPageMade, { when: minuteText(input.now) }))}</footer>\n</body></html>\n`;
}
