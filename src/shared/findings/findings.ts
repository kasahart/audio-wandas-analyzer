/**
 * wavegaze-findings.json (#1412): what a program or a person noticed about recordings of a folder, who wrote it (#1531),
 * and the verdict given on each. It lies beside the recordings. Its keys never follow the UI language. A finding names its recording and the
 * base by their path below the folder; the text is the writer's own and is only ever quoted.
 */
export const FINDINGS_NAME = 'wavegaze-findings.json';
export const FINDINGS_FORMAT = 'wavegaze.findings';
/** The most of a file that is read: past these it is not a list a person goes through one by one. */
export const FINDINGS_MOST_BYTES = 4 * 1024 * 1024;
const FINDINGS_MOST = 500;
export const TEXT_MOST = 2000, AUTHOR_MOST = 80;

export const VERDICTS = ['accepted', 'rejected', 'unsure'] as const;
export type Verdict = typeof VERDICTS[number];

/** Who wrote a finding: their name (empty: not given), and whether that is a person or a program (null: not said). */
export interface Author { name: string; kind: 'person' | 'program' | null }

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
    /** null: the file says nothing of who wrote it. */
    author: Author | null;
    /** When it was written, or last changed (ISO 8601); null: not said. */
    writtenAt: string | null;
}

/** What is wrong with a file that cannot be read as findings: no JSON, another format or version, or the number (from 1) of the finding that says too little. */
export type FindingsFault = { fault: 'json' } | { fault: 'format' } | { fault: 'finding'; number: number };

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => !!value && typeof value === 'object' && !Array.isArray(value);
const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0;
const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

/** A path below the folder: none that starts at a drive or a root, or leaves the folder. */
export function isBelow(value: unknown): value is string {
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

function authorOf(item: Json): Author | null {
    const kind = item['authorKind'] === 'person' || item['authorKind'] === 'program' ? item['authorKind'] : null, name = (text(item['author']) ?? '').slice(0, AUTHOR_MOST);
    return name || kind ? { name, kind } : null;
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
        author: authorOf(item), writtenAt: Number.isNaN(Date.parse(String(item['writtenAt']))) ? null : String(item['writtenAt']),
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
    let found = false;
    for (const given of verdicts) {
        const item = read.items.find((each): each is Json => isObject(each) && each['id'] === given.id && each['text'] === given.text);
        if (!item) continue;
        Object.assign(item, { verdict: given.verdict, reason: given.reason, judgedAt: given.verdict === null && !given.reason ? null : given.at });
        found = true;
    }
    return found ? written(read.document) : null;
}

/** Of the verdicts kept apart from the file, those the file has not a later one of. */
export function notOvertaken(file: string, kept: readonly DatedVerdict[]): DatedVerdict[] {
    const read = readDocument(file);
    if ('fault' in read) return [];
    const judged = new Map(read.items.filter(isObject).map(item => [item['id'], item['judgedAt']]));
    return kept.filter(({ id, at }) => { const inFile = judged.get(id); return typeof inFile !== 'string' || !(Date.parse(inFile) > Date.parse(at)); });
}

/**
 * A finding a person writes on the page (#1531). `was`: the words it had, for one written by a person before (null: a new
 * one); `text` null: it is taken away. Nobody's words but a person's are changed here: a program's finding gets a verdict.
 */
export interface FindingNote {
    id: string;
    text: string | null;
    was: string | null;
    author: string;
    /** As the file names them (`Finding`). */
    recording: string;
    base: string;
    recipe: Readonly<Record<string, unknown>> | null;
    recordingContent: string | null;
    baseContent: string | null;
}

const VERDICT_KEYS: readonly string[] = ['verdict', 'reason', 'judgedAt'];
const written = (document: Json): string => `${JSON.stringify(document, null, 2)}\n`;
const emptyDocument = (): { document: Json; items: unknown[] } => { const items: unknown[] = []; return { document: { format: FINDINGS_FORMAT, version: '1.0', findings: items }, items }; };

/** The file (null: there is none yet) with this note in it, whatever else it holds as it was; null: the finding it changes is not there, or the file is full or none that can be read. */
export function withNote(file: string | null, note: FindingNote, at: string): string | null {
    // (Only a new one makes a file: one taken away is not made again for a change.)
    const read = file === null && note.was === null ? emptyDocument() : readDocument(file ?? '');
    if ('fault' in read) return null;
    const author = { ...(note.author ? { author: note.author } : {}), authorKind: 'person', writtenAt: at };
    if (note.was === null) {
        if (note.text === null || read.items.length >= FINDINGS_MOST || read.items.some(item => isObject(item) && item['id'] === note.id)) return null;
        read.items.push({
            id: note.id, text: note.text, recording: note.recording, base: note.base, ...author,
            ...(note.recordingContent ? { recordingContentId: note.recordingContent } : {}), ...(note.baseContent ? { baseContentId: note.baseContent } : {}), ...(note.recipe ? { recipe: note.recipe } : {}),
        });
        return written(read.document);
    }
    const index = read.items.findIndex(item => isObject(item) && item['id'] === note.id && item['text'] === note.was && item['authorKind'] === 'person');
    if (index < 0) return null;
    // (A verdict was on the words before.)
    const kept = Object.fromEntries(Object.entries(read.items[index] as Json).filter(([key]) => key !== 'author' && !VERDICT_KEYS.includes(key)));
    if (note.text === null) read.items.splice(index, 1); else read.items[index] = { ...kept, text: note.text, ...author };
    return written(read.document);
}

/** A finding as the page left it, apart from the folder's file: its item without its verdict, or null where it was taken away. */
export interface KeptNote { id: string; item: Json | null; at: string }

const withoutVerdict = (item: Json): Json => Object.fromEntries(Object.entries(item).filter(([key]) => !VERDICT_KEYS.includes(key)));
const itemsOf = (file: string | null): Map<unknown, Json> => {
    const read = file === null ? null : readDocument(file);
    return new Map(!read || 'fault' in read ? [] : read.items.filter(isObject).map(item => [item['id'], withoutVerdict(item)]));
};

/** What `next` says otherwise than the folder's own file: the notes to keep beside it. */
export function notesApart(own: string | null, next: string, at: string): KeptNote[] {
    const before = itemsOf(own), after = itemsOf(next);
    return [
        ...[...after].flatMap(([id, item]) => (JSON.stringify(before.get(id)) === JSON.stringify(item) ? [] : [{ id: String(id), item, at: text(item['writtenAt']) ?? at }])),
        ...[...before.keys()].flatMap(id => (after.has(id) ? [] : [{ id: String(id), item: null, at }])),
    ];
}

/** The folder's own file with the notes kept beside it, but for those the file has a later word of; null: there is neither. */
export function withKeptNotes(own: string | null, kept: readonly KeptNote[]): string | null {
    const read = own === null ? emptyDocument() : readDocument(own);
    if ('fault' in read || !kept.length) return own;
    for (const { id, item, at } of kept) {
        const index = read.items.findIndex(each => isObject(each) && each['id'] === id), there = index < 0 ? undefined : read.items[index] as Json;
        if (there && Date.parse(String(there['writtenAt'])) > Date.parse(at)) continue;
        // (Whole: an author taken off stays off, and a verdict of the file's was on the words before.)
        if (item && there) read.items[index] = item;
        else if (item) read.items.push(item);
        else if (there) read.items.splice(index, 1);
    }
    return own === null && !read.items.length ? null : written(read.document);
}
