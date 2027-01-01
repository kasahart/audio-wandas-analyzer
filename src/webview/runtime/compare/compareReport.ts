/**
 * 「報告に」: the comparison written as a folder. What the comparison is of, in words: which recordings are compared
 * (slots from 1 on), against which base (as the entry table defines it), over which region, with which chain, with their
 * conditions and memos. And the comparison's figure as it is on show: its PNG and the table of its lines, both made
 * by the figure service from the answers the screen's picture is of (one data id, written in 定義.json). This module
 * makes no number: it puts what it is handed into files.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { SKIPPED_ENDS_S } from '../../../shared/recipe/eventExclusion';
import { SETTLING_S, settles, settlesBeforeSlice, withSettledStart } from '../../../shared/recipe/settledStart';
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import { recipeNodes, recipeSteps, withDefaults, withParam, TIME_SLICE } from '../../../shared/recipe/recipeSteps';
import { withBaseInput, withChannel } from '../../../shared/recipe/channelSelection';
import type { EntryRegion } from '../../../shared/analysis/entryScan';
import { baseName } from '../../../shared/analysis/entryMetadata';
import { fileOfKey } from '../../../shared/dataset/datasetTable';
import { csvFile } from '../../../shared/utils/csv';
import { calibrationsByFile, regionCells, type BaseDefinition, type ReportRow } from '../common/reportRow';
import { compareManifest, COMPARE_MANIFEST_NAME, CSV_SOURCE_NAME, RECOMPUTE_NAME, wandasVersionOf, type ManifestFiles, type ManifestInput } from './compareManifest';
import { CSV_SOURCE_PY, RECOMPUTE_PY } from '../../../shared/batch/runRecipeScript';
import { scriptExtras } from '../../../shared/batch/batchBundle';
import type { LineOf } from '../../charts/compareOverlay';
import type { LargestDifference } from '../../screens/compareOverlay';
import { reportPageHtml, type ReportPageStrings, type ReportResult } from './reportPage';

/** A file of the folder: a CSV's or JSON's text, or a PNG's bytes in base64. */
export type ReportFile = { name: string; text: string } | { name: string; base64: string };

/** The comparison's figure as the screen shows it, exported: one data id for the picture and the table. */
export interface ReportFigure {
    dataId: string;
    /** The PNG's bytes, in base64. */
    png: string;
    /** Every answer of its line lanes, unthinned (null: it has no line lane, time signals or images only). */
    table: { header: string[]; rows: string[][]; /** What each line of it is of, in the columns' order; `columns`: how many it has. */ lines?: ReadonlyArray<LineOf & { columns: number }> } | null;
    /** The difference Compare's sentence names. */
    difference?: LargestDifference | null;
}

/** The figure of its two exports, once both are had. */
export const reportFigure = (png: { dataId: string; dataUrl: string }, table: { header: string[]; rows: string[][]; columns?: ReadonlyArray<{ low?: unknown; high?: unknown }>; lines?: readonly LineOf[]; difference?: LargestDifference | null }): ReportFigure => ({
    dataId: png.dataId, png: png.dataUrl.slice(png.dataUrl.indexOf(',') + 1), difference: table.difference ?? null,
    table: table.header.length ? { header: table.header, rows: table.rows, lines: table.lines?.map((line, at) => ({ ...line, columns: table.columns?.[at]?.low && table.columns[at].high ? 4 : 2 })) } : null,
});

export type ReportStrings = Pick<UiStrings,
    | 'reportCondition' | 'entryColFile' | 'entryColCondition' | 'entryBase' | 'entryBaseGroup' | 'reportCsv' | 'reportGroupFiles' | 'reportRegionStart' | 'reportRegionEnd' | 'reportOffset'
    | 'reportDefinitions' | 'reportMemo' | 'reportShownValue' | 'dsCh' | 'reportBaseDefinition' | 'reportFigure'> & ReportPageStrings;

export interface ReportInput {
    /** The slots' rows (a channel row's key, a file of one channel its path, #1027): 0 the base (or null for a group), the rest the compared. */
    slots: readonly (string | null)[];
    /** The conditions among the slots, by their key: each one's name and its recordings' rows. */
    conditions?: ReadonlyMap<string, { name: string; members: readonly string[] }>;
    region: EntryRegion | null;
    recipe: RecipeDocument | null;
    recipeName: string;
    now: Date;
    /** The table's condition columns (the CSV's and the folders'). */
    columns: readonly string[];
    row(path: string): ReportRow;
    /** What the table was narrowed to. */
    selection?: { value: string; group: string; filters: string[]; excluded: number };
    /** Cross-channel steps measured against the base slot's recording: written with a `base` input. */
    slotReference?: readonly string[];
    /** The step of the chain the figure shows (its id in the Recipe; the input, or the chain's end, as the bar has it). */
    stage?: string | null;
    /**
     * The events left out of a trigger's, a recording each (picked on the comparison). The Recipe file is one for every
     * recording, so it drops none: the folder says them here, for a reader who runs the Recipe to drop the same.
     */
    excluded?: ReadonlyArray<{ trigger: string; path: string; channel: number | null; ids: readonly number[] }>;
    /**
     * The compared recordings and their bases' that stand at a time offset on the tracks' timeline (s; none of 0). The
     * region is then of that timeline, each recording's own part of it the region less its offset. The Recipe is one
     * for every recording, so the folder says them here.
     */
    offsets?: ReadonlyArray<{ path: string; seconds: number }>;
    /** The figure on show (null or absent: none is, and the folder is of words only). */
    figure?: ReportFigure | null;
    /** What Compare says of the picture on show: the folder then has a page to open first. */
    result?: ReportResult;
    /** What each recording's analysis answered: the folder then has the file for a program too (compareManifest.ts). */
    manifest?: ManifestInput;
}

/** A base as one line: the slot-0 recording, or the group, its channel and the filters it was taken within. */
export function baseDefinitionText(definition: BaseDefinition, strings: Pick<UiStrings, 'entryBase' | 'entryBaseGroup'>): string {
    if (definition.kind === 'none') return '';
    const what = definition.kind === 'file' ? `${strings.entryBase} ${definition.file ?? ''}` : `${strings.entryBaseGroup} ${[definition.group?.column, definition.group?.name].filter(Boolean).join(' ')}`.trim();
    return [what, ...(definition.channel ? [`ch${definition.channel}`] : []), ...definition.filters].join(' · ');
}

export function reportFolderName(recipeName: string, now: Date): string {
    const pad = (value: number): string => String(value).padStart(2, '0');
    return `${recipeName}_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
}

/**
 * The chain with the region compared as its time slice and every default written out, so wandas replays it as asked.
 * `placed`: a recording has a time offset, and the region is of the tracks' timeline. One Recipe is for every recording,
 * so it holds none of theirs: its slice is of source time, which a Frame given its own offset is cut by at its own part.
 * The start of a sharpness is trimmed as on screen; after one, the region is of source time too.
 * `later`: how much later (s) than the region its slice is (`laterBy`).
 */
export function reportRecipe(recipe: RecipeDocument, region: EntryRegion | null, placed = false, later = 0): RecipeDocument {
    const full = withSettledStart(withDefaults(recipe));
    const slice = recipeSteps(full).find(step => step.operation === TIME_SLICE);
    if (!slice || !region) return full;
    const cut = withParam(withParam(full, slice.id, { name: 'start', kind: 'float' }, region.start + later), slice.id, { name: 'end', kind: 'float' }, region.end + later);
    if (!placed && !settlesBeforeSlice(recipe)) return cut;
    const sourced = withParam(cut, slice.id, { name: 'reference', kind: 'str' }, 'source');
    // (A slice of source times is version 2's.)
    return { ...sourced, nodes: recipeNodes(sourced).map(node => (node.id === slice.id ? { ...node, version: 2 } : node)) };
}

/**
 * wandas cuts at no time before 0, where a region of tracks with time offsets may start. The report then holds a second
 * Recipe whose slice is later by this much (s), to start at 0, which wandas runs. The first keeps the region as compared:
 * opened again in the app, it gives that region back (wandas takes no other key in a Recipe to say the difference in).
 */
const laterBy = (input: Pick<ReportInput, 'offsets' | 'region'>): number => (input.offsets?.length && input.region && input.region.start < 0 ? -input.region.start : 0);
const FROM_0 = '.from0';

/** The recordings compared: a slot's own, or, of a condition, each of its recordings under the condition's name. */
export const comparedRows = (input: Pick<ReportInput, 'slots' | 'conditions'>): Array<{ slot: number; path: string; condition?: string }> => input.slots.flatMap((path, slot) => {
    if (!path || !slot) return [];
    const of = input.conditions?.get(path);
    return of ? of.members.map(member => ({ slot, path: member, condition: of.name })) : [{ slot, path }];
});

/**
 * 報告.csv: one row for each recording compared. Text only (no analysis value): the recording, its conditions, the region compared,
 * its base's recordings, its channel, the table's value on show, its memo and its base in words. UTF-8 with a BOM.
 */
export function reportCsv(input: ReportInput, strings: ReportStrings): string {
    const header = [
        ...(input.conditions?.size ? [strings.reportCondition] : []), strings.entryColFile, ...input.columns.map((column, index) => column || strings.entryColCondition.replace('{n}', String(index + 1))),
        strings.reportRegionStart, strings.reportRegionEnd, ...(input.offsets?.length ? [strings.reportOffset] : []), strings.reportGroupFiles,
        strings.dsCh, ...(input.selection ? [strings.reportShownValue.replace('{value}', () => input.selection?.value ?? '')] : []), strings.reportMemo, strings.reportBaseDefinition,
    ];
    const lines = comparedRows(input).map(({ path, condition }) => {
        const row = input.row(path);
        return [
            ...(input.conditions?.size ? [condition ?? ''] : []), row.label || baseName(fileOfKey(path)), ...input.columns.map((_, index) => row.cells[index] ?? ''), ...regionCells(input.region), ...(input.offsets?.length ? [String(offsetIn(input, path))] : []),
            row.base.files.join(';'), row.channel ? String(row.channel) : '', ...(input.selection ? [row.value] : []), row.memo, baseDefinitionText(row.base, strings),
        ];
    });
    return csvFile(header, lines);
}

/** A recording's time offset (s) as the comparison took it. */
const offsetIn = (input: ReportInput, line: string): number => input.offsets?.find(item => item.path === fileOfKey(line))?.seconds ?? 0;

const from0Note = (input: ReportInput, name: string): string => (!laterBy(input) ? ''
    : name.endsWith(`${FROM_0}.recipe.json`) ? `; this file is the one to run in wandas, which cuts at no time before 0, where the region starts: its time slice's start and end are ${laterBy(input)} s later than the region, so add ${laterBy(input)} s to the offsetS of every file (0 for a file not in timeOffsets)`
    : `; this file is the one to open in the app again: its region starts before 0, where wandas does not cut. To run it in wandas take the file ${name.replace(/\.recipe\.json$/u, `${FROM_0}.recipe.json`)}`);

/** What the Recipe files' words add when recordings have time offsets: what a reader who runs them in wandas gives each file. */
const offsetsNote = (input: ReportInput, name: string): string => (input.offsets?.length
    ? `; it holds no time offset: give each file of timeOffsets its own on its Frame, with_source_time_offset(offsetS)${input.region ? ', and the time slice, of source time, cuts it at its own part' : ''}; two recordings are paired over the time both have, from the base's first sample in it on${from0Note(input, name)}`
    : '');

/** What they add of a sharpness: the trim the reader finds after it, which the user did not add. */
const settlingNote = (input: ReportInput): string => (input.recipe && recipeNodes(input.recipe).some(node => settles(node.operation))
    ? `; the trim after a sharpness leaves out its first ${SETTLING_S} s, where the calculation is still settling, as the comparison does` : '');

/** What they add of calibrated recordings: the comparison runs the chain on Frames that hold their calibration, which the Recipe does not. */
const calibrationNote = (input: ReportInput): string => (calibrationsIn(input).some(file => file.channels?.length)
    ? '; it holds no calibration: before it, give each file of calibrations its channels\' own, with_calibration (a factor is of the values the file gives, so a .wdf that holds a factor takes the two multiplied)' : '');

/**
 * The calibrations of the files compared and of their bases, each file once, its channels from 1 as every file of the
 * folder writes them: the ones entered in the app. A channel not named is uncalibrated; of a .wdf it has the calibration
 * the file holds, if it holds one, which whoever loads it gets with it (`inFile`). null: not known yet.
 */
function calibrationsIn(input: Pick<ReportInput, 'slots' | 'conditions' | 'row'>): Array<{ file: string; path: string; inFile?: true; channels: Array<Record<string, unknown>> | null }> {
    return [...calibrationsByFile(comparedRows(input).map(({ path }) => input.row(path)))].map(([path, channels]) => ({
        file: baseName(path), path, ...(path.toLowerCase().endsWith('.wdf') ? { inFile: true as const } : {}),
        channels: channels && channels.filter(item => item.source !== 'embedded').map(({ channelIndex, factor, unit, referenceValue }) => ({ channel: channelIndex + 1, factor, unit, reference: referenceValue })),
    }));
}

/** 定義.json: what the comparison was of, in words and decimals (the Recipe file's own floats are hex). */
export function reportDefinitions(input: ReportInput, figureFiles: readonly string[] = [], recipeFiles: readonly string[] = [`${input.recipeName}.recipe.json`]): Record<string, unknown> {
    return {
        // The answers the figure's files are of: the id the screen's picture had when they were written.
        ...(input.figure ? { figure: { dataId: input.figure.dataId, files: figureFiles } } : {}),
        region: input.region ? { startS: input.region.start, endS: input.region.end } : null,
        // Where a recording stands on the tracks' timeline (absent: 0), which the region above is then of.
        ...(input.offsets?.length ? { timeOffsets: input.offsets.map(({ path, seconds }) => ({ file: baseName(path), path, offsetS: seconds })) } : {}),
        // The Recipe files of this folder (one a channel when the slots compare different channels; a second for wandas where the region starts before 0).
        recipes: Object.fromEntries(recipeFiles.map(name => [name, `the chain the comparison runs, with the region compared as its time slice; the comparison also leaves out the first and last ${SKIPPED_ENDS_S} s of each recording, which this file does not: cut them too for the same numbers${settlingNote(input)}${calibrationNote(input)}${offsetsNote(input, name)}`])),
        // Which step's result the comparison showed (the figure is of it): the chain's steps after it were not run for it.
        ...(input.stage !== undefined ? { shownStep: input.stage } : {}),
        steps: input.recipe ? recipeSteps(reportRecipe(input.recipe, input.region, !!input.offsets?.length)).map(step => ({ operation: step.operation, params: step.params })) : [],
        ...(input.selection ? { selection: input.selection } : {}),
        // Events picked out on the comparison: the figure is without them, the Recipe file (one for all recordings) is not.
        ...(input.excluded?.length ? { excludedEvents: input.excluded.map(item => ({ step: item.trigger, file: baseName(item.path), path: item.path, channel: item.channel, eventIds: [...item.ids] })) } : {}),
        calibrationsSay: "each file's calibration as entered in the app: factor, unit and level reference (0 dB) of a channel; a channel not named is uncalibrated, or of a file with inFile has what the file itself holds; channels null: not known when this was written",
        calibrations: calibrationsIn(input),
        comparisons: comparedRows(input).map(({ slot, path, condition }) => { const row = input.row(path); return { slot, ...(condition === undefined ? {} : { condition }), file: row.label, channel: row.channel, base: row.base }; }),
    };
}

/** The page to open first (reportPage.ts), of the same rows and region as the CSV. */
function reportPage(input: ReportInput, result: ReportResult, files: readonly string[], requires: string | null, strings: ReportStrings): string {
    return reportPageHtml({
        result, files, requires, difference: !!input.figure?.difference, columns: input.columns.map((column, index) => column || strings.entryColCondition.replace('{n}', String(index + 1))),
        runSuffix: `${FROM_0}.recipe.json`, now: input.now, png: input.figure?.png ?? null, region: input.region ? regionCells(input.region) : null, offsets: !!input.offsets?.length,
        excluded: (input.excluded ?? []).reduce((sum, item) => sum + item.ids.length, 0),
        recordings: comparedRows(input).map(({ slot, path, condition }) => {
            const row = input.row(path);
            return {
                slot, ...(condition === undefined ? {} : { condition }), name: row.label || baseName(fileOfKey(path)), base: baseDefinitionText(row.base, strings), offsetS: offsetIn(input, path), memo: row.memo, cells: row.cells,
            };
        }),
    }, strings);
}

/** The chain compared as Recipe files: one, or one a channel where the slots compare different channels; each again for wandas where the region starts before 0. */
export function reportRecipes(input: Pick<ReportInput, 'recipe' | 'recipeName' | 'slots' | 'conditions' | 'row' | 'region' | 'offsets' | 'slotReference'>): Array<{ name: string; text: string }> {
    const files: Array<{ name: string; text: string }> = [];
    if (input.recipe) {
        // A compared channel row is that channel in wandas too: a channel step at the Recipe's head; slots of
        // different channels get one Recipe each (".ch2"), the channels together none.
        const channels = [...new Set(comparedRows(input).map(({ path }) => input.row(path).channel))];
        // A chain that compares two channels names its own (withChannel leaves it as it is): one Recipe. One that
        // measures against the base slot takes a channel of each recording, the slots' rows'.
        const slotted = input.slotReference ?? [];
        const ownPair = !slotted.length && withChannel(input.recipe, 1) === input.recipe;
        const variants = ownPair ? [{ suffix: '', ch: null }] : channels.length > 1 ? channels.map(ch => ({ suffix: ch ? `.ch${ch}` : '', ch })) : [{ suffix: '', ch: channels[0] ?? null }];
        const baseChannel = input.slots[0] ? input.row(input.slots[0]).channel : null;
        for (const { suffix, ch } of variants) {
            const recipe = ch ? withChannel(input.recipe, ch, slotted.length > 0) : input.recipe;
            for (const later of laterBy(input) ? [0, laterBy(input)] : [0]) {
                const written = slotted.reduce((paired, id) => withBaseInput(paired, id, { channel: baseChannel }), reportRecipe(recipe, input.region, !!input.offsets?.length, later));
                files.push({ name: `${input.recipeName}${suffix}${later ? FROM_0 : ''}.recipe.json`, text: JSON.stringify(written, null, 2) + '\n' });
            }
        }
    }
    return files;
}

/** The programs that make the folder's numbers again from the recordings; none where it has no number, or no step to run. */
function recomputeFiles(input: ReportInput, manifest: ManifestInput): { files: ReportFile[]; said: ManifestFiles['recompute'] } {
    if (!input.recipe || !(input.figure?.table?.lines?.length || input.figure?.difference)) return { files: [], said: null };
    const reads = (end: string): boolean => manifest.lines.some(item => fileOfKey(item.line).toLowerCase().endsWith(end));
    const files = [{ name: RECOMPUTE_NAME, text: RECOMPUTE_PY }, ...(reads('.csv') ? [{ name: CSV_SOURCE_NAME, text: CSV_SOURCE_PY }] : [])];
    const version = wandasVersionOf(manifest), extras = [...(reads('.wdf') ? ['io'] : []), ...scriptExtras(input.recipe)];
    return { files, said: { programs: files.map(file => file.name), requires: `wandas${extras.length ? `[${extras.join(',')}]` : ''}${version ? `==${version}` : ''}` } };
}

/** Every file of the report folder, in the order they are listed. */
export function reportFiles(input: ReportInput, strings: ReportStrings): { folder: string; files: ReportFile[] } {
    const recipes = reportRecipes(input);
    const files: ReportFile[] = [{ name: `${strings.reportCsv}.csv`, text: reportCsv(input, strings) }, ...recipes];
    const figureFiles: ReportFile[] = input.figure
        ? [
            { name: `${strings.reportFigure}.png`, base64: input.figure.png },
            ...(input.figure.table ? [{ name: `${strings.reportFigure}.csv`, text: csvFile(input.figure.table.header, input.figure.table.rows) }] : []),
        ]
        : [];
    files.push({ name: `${strings.reportDefinitions}.json`, text: JSON.stringify(reportDefinitions(input, figureFiles.map(file => file.name), recipes.map(file => file.name)), null, 2) + '\n' });
    files.push(...figureFiles);
    let requires: string | null = null;
    if (input.manifest) {
        const recompute = recomputeFiles(input, input.manifest);
        requires = recompute.said?.requires ?? null;
        const [figure, figureTable] = figureFiles.map(file => file.name);
        const written = compareManifest(input, input.manifest, input.recipe && reportRecipe(input.recipe, input.region, !!input.offsets?.length), {
            page: input.result ? `${strings.reportPage}.html` : null, table: files[0].name, definitions: `${strings.reportDefinitions}.json`, figure: figure ?? null, figureTable: figureTable ?? null,
            recipes: recipes.map(file => file.name), runSuffix: `${FROM_0}.recipe.json`, recompute: recompute.said,
        });
        files.push({ name: COMPARE_MANIFEST_NAME, text: JSON.stringify(written, null, 2) + '\n' }, ...recompute.files);
    }
    if (input.result) files.unshift({ name: `${strings.reportPage}.html`, text: reportPage(input, input.result, files.map(file => file.name), requires, strings) });
    return { folder: reportFolderName(input.recipeName, input.now), files };
}
