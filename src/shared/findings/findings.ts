/**
 * wavegaze-findings.json (#1412): what a program or a person noticed about recordings of a folder, and the verdict given
 * on each. It lies beside the recordings. Its keys never follow the UI language. A finding names its recording and the
 * base by their path below the folder; the text is the writer's own and is only ever quoted.
 */
export const FINDINGS_NAME = 'wavegaze-findings.json';
export const FINDINGS_FORMAT = 'wavegaze.findings';
/** The most of a file that is read: past these it is not a list a person goes through one by one. */
export const FINDINGS_MOST_BYTES = 4 * 1024 * 1024;
const FINDINGS_MOST = 500, TEXT_MOST = 2000;

export const VERDICTS = ['accepted', 'rejected', 'unsure'] as const;
export type Verdict = typeof VERDICTS[number];

export interface Finding {
    id: string;
    text: string;
    /** The recording it is about and the one it is compared with, by their path below the folder ('/' between its parts). */
    recording: string;
    base: string;
    /** The band the place it names stands in (Hz). */
    band: readonly [number, number] | null;
    /** How far the recording's level is above the base's in that band, as the finding says it (dB). */
    differenceDb: number | null;
    /** The steps the number was worked out with, as a wandas Recipe (read where it is opened: recipe/recipeOpen.ts). */
    recipe: Readonly<Record<string, unknown>> | null;
    /** The contents of the two recordings then ("sha256:…"). */
    recordingContent: string | null;
    baseContent: string | null;
    verdict: Verdict | null;
    reason: string;
}

/** What is wrong with a file that cannot be read as findings: no JSON, another format or version, or the number (from 1) of the finding that says too little. */
export type FindingsFault = { fault: 'json' } | { fault: 'format' } | { fault: 'finding'; number: number };

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

/** A path below the folder: none that starts at a drive or a root, or leaves the folder. */
function isBelow(value: unknown): value is string {
    return typeof value === 'string' && value !== '' && !/^(?:[\\/]|[a-z]:)/iu.test(value) && !value.split(/[\\/]/u).includes('..');
}

/** The band given, or a third of an octave about the frequency given; null with neither, undefined where what is given is none. */
function bandOf(item: Json): readonly [number, number] | null | undefined {
    const { bandHz, frequencyHz } = item;
    if (bandHz !== undefined && bandHz !== null) {
        if (!Array.isArray(bandHz) || bandHz.length !== 2) return undefined;
        const [low, high] = bandHz as unknown[];
        return typeof low === 'number' && low >= 0 && positive(high) && high > low ? [low, high] : undefined;
    }
    if (frequencyHz === undefined || frequencyHz === null) return null;
    return positive(frequencyHz) ? [frequencyHz * 2 ** (-1 / 6), frequencyHz * 2 ** (1 / 6)] : undefined;
}

function readFinding(item: unknown): Finding | null {
    if (!isObject(item)) return null;
    const id = text(item['id']), said = text(item['text']), recording = item['recording'], base = item['base'], band = bandOf(item), difference = item['differenceDb'] ?? null;
    if (!id || !said || said.length > TEXT_MOST || !isBelow(recording) || !isBelow(base) || band === undefined) return null;
    if (difference !== null && !(typeof difference === 'number' && Number.isFinite(difference))) return null;
    return {
        id, text: said, recording: recording.replace(/\\/gu, '/'), base: base.replace(/\\/gu, '/'), band, differenceDb: difference,
        recipe: isObject(item['recipe']) ? item['recipe'] : null,
        recordingContent: text(item['recordingContentId']), baseContent: text(item['baseContentId']),
        verdict: VERDICTS.find(verdict => verdict === item['verdict']) ?? null,
        reason: typeof item['reason'] === 'string' ? item['reason'].slice(0, TEXT_MOST) : '',
    };
}

function readDocument(file: string): { document: Json; items: unknown[] } | FindingsFault {
    let document: unknown;
    // (A program may write its file with a byte order mark.)
    try { document = JSON.parse(file.replace(/^\uFEFF/u, '')); } catch { return { fault: 'json' }; }
    if (!isObject(document) || document['format'] !== FINDINGS_FORMAT || !/^1(?:\.|$)/u.test(String(document['version'])) || !Array.isArray(document['findings'])) return { fault: 'format' };
    return { document, items: document['findings'] };
}

export function readFindings(file: string): { findings: Finding[] } | FindingsFault {
    const read = readDocument(file);
    if ('fault' in read) return read;
    if (read.items.length > FINDINGS_MOST) return { fault: 'finding', number: FINDINGS_MOST + 1 };
    const findings: Finding[] = [], ids = new Set<string>();
    for (const [at, item] of read.items.entries()) {
        const finding = readFinding(item);
        if (!finding || ids.has(finding.id)) return { fault: 'finding', number: at + 1 };
        ids.add(finding.id);
        findings.push(finding);
    }
    return { findings };
}

/** A verdict given on one finding, with the finding's own words: a verdict is never put on another finding of the same id. */
export interface FindingVerdict { id: string; text: string; verdict: Verdict | null; reason: string }
export type DatedVerdict = FindingVerdict & { /** When it was given (ISO 8601). */ at: string };

/** The file with these verdicts on its findings, whatever else it holds as it was; null: it holds none of these findings. */
export function withVerdicts(file: string, verdicts: readonly DatedVerdict[]): string | null {
    const read = readDocument(file);
    if ('fault' in read) return null;
    let written = false;
    for (const given of verdicts) {
        const item = read.items.find((each): each is Json => isObject(each) && each['id'] === given.id && each['text'] === given.text);
        if (!item) continue;
        Object.assign(item, { verdict: given.verdict, reason: given.reason, judgedAt: given.verdict === null && !given.reason ? null : given.at });
        written = true;
    }
    return written ? `${JSON.stringify(read.document, null, 2)}\n` : null;
}

/** Of the verdicts kept apart from the file, those the file has not a later one of. */
export function notOvertaken(file: string, kept: readonly DatedVerdict[]): DatedVerdict[] {
    const read = readDocument(file);
    if ('fault' in read) return [];
    const judged = new Map(read.items.filter(isObject).map(item => [item['id'], item['judgedAt']]));
    return kept.filter(({ id, at }) => { const inFile = judged.get(id); return typeof inFile !== 'string' || !(Date.parse(inFile) > Date.parse(at)); });
}
