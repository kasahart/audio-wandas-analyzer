/**
 * wavegaze-compare.json: what the folder's comparison was of, for a program to read (#1396). Its name and its keys never
 * follow the UI language, as the other files' names do. Recordings are named by their path below the opened folder and by
 * the content their analysis read; seconds are a recording's own, but for a region of recordings with time offsets;
 * channels are from 1; what is not known is null. This module makes no number: each is one the report is handed.
 */
import { comparedRows, type ReportInput } from './compareReport';
import type { LineOf, LineSet } from '../../charts/compareOverlay';
import { calibrationsByFile } from '../common/reportRow';
import { SKIPPED_ENDS_S } from '../../../shared/recipe/eventExclusion';
import { recipeSteps } from '../../../shared/recipe/recipeSteps';
import { withChannel } from '../../../shared/recipe/channelSelection';
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import { fileOfKey } from '../../../shared/dataset/datasetTable';
import type { ScanResult } from '../../../shared/protocol/generated/backendProtocolSchema';

export const COMPARE_MANIFEST_NAME = 'wavegaze-compare.json';
/** The program that makes the folder's numbers again, and what it reads a CSV recording with. */
export const RECOMPUTE_NAME = 'recompute.py', CSV_SOURCE_NAME = 'csv_source.py';

/** A recording of the comparison as its analysis answered: one of the slots, or of the base's. */
export interface ReadLine {
    /** Its row's key (a channel row's, or its file's path). */
    line: string;
    base: boolean;
    answer: ScanResult | undefined;
    /** Why the figure's lines are without it (the figure service's reason). */
    leftOut?: string;
}

/**
 * The recordings a comparison is of, with their answers: its base's (`measured`), then the compare slots'. One of a
 * base group that is compared too is there as both.
 * A base the step is made of as a pair (a transfer function over it) has none of its own: its pairs' say what it is.
 */
export function linesRead(measured: readonly string[], slots: readonly (string | null)[], answerOf: (line: string) => ScanResult | undefined): ReadLine[] {
    const compared = slots.slice(1).filter((line): line is string => !!line), pair = compared.map(answerOf).find(answer => answer?.ok && answer.input?.base);
    const ofPair = pair && { ...pair, input: pair.input?.base };
    return [
        ...[...new Set(measured)].map(line => ({ line, base: true, answer: answerOf(line) ?? ofPair })),
        ...compared.map(line => ({ line, base: false, answer: answerOf(line) })),
    ];
}

/** The lines, those the figure is without with its reason. */
export function withLeftOut(lines: readonly ReadLine[], leftOut: ReadonlyArray<{ path: string; reason: string }>): ReadLine[] {
    const why = new Map(leftOut.map(item => [item.path, item.reason]));
    return lines.map(item => (why.has(item.line) ? { ...item, leftOut: why.get(item.line) } : item));
}

/** What the file says beside the report's own words. */
export interface ManifestInput {
    lines: readonly ReadLine[];
    appVersion: string | null;
    /** A recording's path below the opened folder. */
    nameOf(filePath: string): string;
}

/** The folder's other files. */
export interface ManifestFiles {
    page: string | null;
    table: string;
    definitions: string;
    recipes: readonly string[];
    /** The end of the name of the Recipe to run in wandas, where the folder has one beside the Recipe to open in the app. */
    runSuffix: string;
    figure: string | null;
    figureTable: string | null;
    /** The programs beside them, and the package the first one is run with; null where the folder has no number for them to make again. */
    recompute: { programs: readonly string[]; requires: string } | null;
}

/** A moment with the machine's own offset ("2026-12-13T15:40:00+09:00"). */
export function localIsoTime(at: Date): string {
    const two = (value: number): string => String(value).padStart(2, '0');
    const ahead = -at.getTimezoneOffset(), minutes = Math.abs(ahead);
    return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`
        + `${ahead < 0 ? '-' : '+'}${two(Math.floor(minutes / 60))}:${two(minutes % 60)}`;
}

/** The base's recordings, then the compare slots' in their order. */
type ManifestLine = ReadLine & { slot: number | null; condition?: string };
function linesOf(input: ReportInput, { lines }: ManifestInput, group: boolean): ManifestLine[] {
    const { slots } = input;
    const [first] = slots, bases = lines.filter(item => item.base).map(item => ({ ...item, slot: !group && item.line === first ? 0 : null }));
    // (Slot 0 is no part of a comparison against a group, but as one of its recordings.)
    if (first && !group && !bases.some(item => item.slot === 0)) bases.unshift({ line: first, base: true, answer: undefined, slot: 0 });
    const compared = comparedRows(input).map(({ slot, path, condition }) => ({ ...(lines.find(item => !item.base && item.line === path) ?? { line: path, base: false, answer: undefined }), slot, ...(condition === undefined ? {} : { condition }) }));
    return [...bases, ...compared];
}

function recording(item: ManifestLine, input: ReportInput, manifest: ManifestInput, baseChannel: number | null): Record<string, unknown> {
    const filePath = fileOfKey(item.line), read = item.answer?.ok ? item.answer.input : undefined;
    const channel = item.base ? baseChannel : input.row(item.line).channel;
    const entered = calibrationsByFile(comparedRows(input).map(({ path }) => input.row(path))).get(filePath);
    const statuses = read?.channelCalibration;
    return {
        role: item.base ? 'base' : 'compared',
        slot: item.slot,
        // The condition it is one recording of: the figure's line of that slot is the mean of them.
        ...(item.condition === undefined ? {} : { condition: item.condition }),
        path: manifest.nameOf(filePath),
        contentId: read?.sourceContentId ?? null,
        // The channel compared; null: all of its channels.
        channel,
        sampleRateHz: read?.fs ?? null,
        durationS: read?.durationS ?? null,
        // Where it stands on the time axis the recordings share (0: at its own start).
        offsetS: input.offsets?.find(offset => offset.path === filePath)?.seconds ?? 0,
        // What a level of 0 dB is of: the channel's unit and reference ("FS": full scale, not calibrated).
        level: read ? { unit: read.unit || (read.fullScale ? 'FS' : ''), reference: read.ref, label: read.levelReferenceLabel } : null,
        calibration: !read || !statuses ? null : read.channels.map((index, at) => ({ index, status: statuses[at] })).filter(({ index }) => channel === null || index + 1 === channel).map(({ index, status }) => {
            const values = status === 'calibrated' ? entered?.find(one => one.channelIndex === index) : undefined;
            return {
                channel: index + 1, calibrated: status === 'calibrated',
                // Whoever reads the file gets a calibration of its own with it ("file"); one entered in the app is to be given ("app").
                ...(values ? { factor: values.factor, unit: values.unit, reference: values.referenceValue, from: values.source === 'embedded' ? 'file' : 'app' } : {}),
            };
        }),
        // ("not-analysed": of a large base group before its analysis is started, say.)
        leftOutOfFigure: item.leftOut ?? (!item.answer ? 'not-analysed' : item.answer.ok ? null : 'failed'),
    };
}

/** The wandas every recording was analysed with; null: not known, or not one. */
export const wandasVersionOf = ({ lines }: ManifestInput): string | null => {
    const versions = [...new Set(lines.flatMap(item => item.answer?.wandasVersion ?? []))];
    return versions.length === 1 ? versions[0] : null;
};

/** How the backend reads samples (analysis_engine.py): the sample formats, as libsndfile names them, that take 64 bits; every other is exact in 32. */
const READ_AS = { precision: 'float32', float64Formats: ['DOUBLE', 'PCM_32', 'ALAC_32', 'DWVW_N', 'NMS_ADPCM_16', 'NMS_ADPCM_24', 'NMS_ADPCM_32', 'CSV'] };

/** What a Recipe file is for: `run` repeats the steps in wandas, `open` opens them in the app again; its channel, where the slots compare several. */
function recipeFile(name: string, { recipes, runSuffix }: ManifestFiles): Record<string, unknown> {
    const channel = /\.ch(\d+)(?:\.from0)?\.recipe\.json$/u.exec(name), toRun = name.endsWith(runSuffix);
    return { name, channel: channel ? Number(channel[1]) : null, run: toRun || !recipes.some(file => file.endsWith(runSuffix)), open: !toRun };
}

/** What a line is of, its recordings by their place in `recordings` (from 0; null: one that is in no role there). */
function lineOfRecordings({ of, minus, ends }: LineOf, lines: readonly ManifestLine[]): Record<string, unknown> {
    const set = ({ role, rows, by }: LineSet): Record<string, unknown> =>
        ({ recordings: rows.map(row => { const at = lines.findIndex(item => role !== null && item.line === row && item.base === (role === 'base')); return at < 0 ? null : at; }), by });
    return { of: set(of), minus: minus && set(minus), ends };
}

/** The lines of the figure's table, each with its first column (from 1: its places; its values after it, then its two ends where `ends` is not null). */
function figureLines(table: NonNullable<ReportInput['figure']>['table'], lines: readonly ManifestLine[]): Array<Record<string, unknown>> {
    let column = 1;
    return (table?.lines ?? []).map(({ columns, ...line }) => {
        const first = column;
        column += columns;
        return { column: first, ...lineOfRecordings(line, lines), ...(columns > 2 ? {} : { ends: null }) };
    });
}

/** wavegaze-compare.json's object, its keys in one order: one comparison writes the same but for `createdAt`. `chain`: the steps as the folder's Recipe has them. */
export function compareManifest(input: ReportInput, manifest: ManifestInput, chain: RecipeDocument | null, files: ManifestFiles): Record<string, unknown> {
    const [first] = comparedRows(input), chosen = first ? input.row(first.path).base : null;
    const base = chosen?.kind === 'none' ? null : chosen, lines = linesOf(input, manifest, base?.kind === 'group');
    const difference = input.figure?.difference;
    return {
        format: 'wavegaze.compare',
        version: '1.3',
        createdAt: localIsoTime(input.now),
        appVersion: manifest.appVersion,
        wandasVersion: wandasVersionOf(manifest),
        base: base ? { kind: base.kind === 'file' ? 'recording' : 'group', channel: base.channel, ...(base.kind === 'group' ? { column: base.group?.column ?? '', name: base.group?.name ?? '', filters: base.filters, ...input.result?.base } : {}) } : null,
        recordings: lines.map(item => recording(item, input, manifest, base?.channel ?? null)),
        // null: the whole recordings. "shared": of the axis the recordings stand on by their offsetS; "recording": of each one's own time.
        region: input.region ? { startS: input.region.start, endS: input.region.end, axis: input.offsets?.length ? 'shared' : 'recording' } : null,
        // The precision the samples are read in, and so computed in: it decides what rounding leaves under a sound.
        readAs: READ_AS,
        // Left out at both ends of each recording by the app; the Recipe files do not do it.
        skippedEndsS: SKIPPED_ENDS_S,
        steps: chain ? recipeSteps(chain).map(step => ({ id: step.id, operation: step.operation, params: step.params })) : [],
        // The step whose result the figure shows: the ones after it take no part. "input": the recordings before any step.
        shownStep: input.stage === undefined ? null : input.stage ?? 'input',
        eventsLeftOut: (input.excluded ?? []).map(item => ({ step: item.trigger, path: manifest.nameOf(item.path), channel: item.channel, eventIds: [...item.ids] })),
        // Whether the steps take channels themselves (they compare two): a recording's `channel` then picks none.
        stepsPickChannels: !!input.recipe && !input.slotReference?.length && withChannel(input.recipe, 1) === input.recipe,
        figureDataId: input.figure?.dataId ?? null,
        figureLines: figureLines(input.figure?.table ?? null, lines),
        // The point the page's sentence names: its place on the axis across, the difference there, and the range shown, where it is the largest; then where else they differ there, largest first (null: that cannot be told), and how many more such places the page counts.
        pageDifference: difference ? { at: difference.at, value: difference.value, within: difference.within, others: difference.others?.named ?? null, othersMore: difference.others?.more ?? null, ...lineOfRecordings(difference, lines), ends: undefined } : null,
        files: {
            page: files.page, table: files.table, definitions: files.definitions, figure: files.figure, figureTable: files.figureTable,
            recipes: files.recipes.map(name => recipeFile(name, files)), programs: files.recompute?.programs ?? [],
        },
        // `python recompute.py <folder of the recordings>`, with this package installed.
        recomputeRequires: files.recompute?.requires ?? null,
    };
}
