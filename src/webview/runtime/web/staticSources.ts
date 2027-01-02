import type { LeftOutMessage } from '../../../shared/analysis/analysisTypes';
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import type { BrowserLimits } from '../../../shared/protocol/generated/backendProtocolSchema';
import { userErrorText } from '../../../shared/protocol/backendProtocol';
import { FINDINGS_NAME } from '../../../shared/findings/findings';
import { isRecordingFile } from '../../../shared/utils/audioTarget';
import type { AsyncStore } from './idbStore';

/** A file found under a picked or dropped folder, by its path from that folder's name. */
export interface FoundFile { path: string; file: File }
/** A file to load as a track under `/sources/<sourceId>`. */
export interface SourceToLoad { file: File; sourceId: string }

/** A picked file's bytes. The browser refuses one written, moved or deleted since with a text of its own ("permission problems"): `changed` is said instead. */
export async function readBytes(file: Pick<Blob, 'arrayBuffer'>, changed: string): Promise<ArrayBuffer> {
    try { return await file.arrayBuffer(); } catch (error) { throw fileReadError(error, (error as { name?: string }).name, changed); }
}

/** What is said of a read the browser refused with the DOMException `name`: `changed` for a file that is not as it was picked, else `error`. */
export function fileReadError(error: unknown, name: string | undefined, changed: string): unknown {
    return name === 'NotReadableError' || name === 'NotFoundError' ? new Error(changed) : error;
}

/** The parts of a File System Access handle the folder picker walks. */
export type FolderEntryHandle =
    | { kind: 'file'; name: string; getFile(): Promise<File> }
    | { kind: 'directory'; name: string; values(): AsyncIterable<FolderEntryHandle> };
export type ShowDirectoryPicker = (options: { mode: 'read' }) => Promise<FolderEntryHandle & { kind: 'directory' }>;

/**
 * Reads one entry of a folder; one that cannot be read (no permission, a link to nothing) is added to `unreadable` by its
 * path and the rest of the folder is still read. A folder's own entries are listed before any is read, so one whose list
 * fails midway is left out whole. Only a failure of the opened folder itself reaches the caller.
 */
async function readOr(unreadable: string[], path: string, read: () => Promise<void>): Promise<void> {
    try { await read(); } catch { unreadable.push(path); }
}

export async function collectSourceFiles(directory: FolderEntryHandle & { kind: 'directory' }, prefix: string, found: FoundFile[], unreadable: string[]): Promise<void> {
    const entries: FolderEntryHandle[] = [];
    for await (const entry of directory.values()) entries.push(entry);
    for (const entry of entries) {
        const path = `${prefix}/${entry.name}`;
        if (entry.kind === 'directory') await readOr(unreadable, path, () => collectSourceFiles(entry, path, found, unreadable));
        else if (isRecordingFile(entry.name) || entry.name === FINDINGS_NAME) await readOr(unreadable, path, async () => { found.push({ path, file: await entry.getFile() }); });
    }
}

const readEntryBatch = (reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> => new Promise((resolve, reject) => reader.readEntries(resolve, reject));

/** A dropped folder arrives as an entry whose reader returns its children in batches until an empty one. */
export async function collectDroppedSourceFiles(directory: FileSystemDirectoryEntry, prefix: string, found: FoundFile[], unreadable: string[]): Promise<void> {
    const reader = directory.createReader();
    const entries: FileSystemEntry[] = [];
    for (let batch = await readEntryBatch(reader); batch.length; batch = await readEntryBatch(reader)) entries.push(...batch);
    for (const entry of entries) {
        const path = `${prefix}/${entry.name}`;
        if (entry.isDirectory) await readOr(unreadable, path, () => collectDroppedSourceFiles(entry as FileSystemDirectoryEntry, path, found, unreadable));
        else if (isRecordingFile(entry.name) || entry.name === FINDINGS_NAME) {
            await readOr(unreadable, path, async () => { found.push({ path, file: await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject)) }); });
        }
    }
}

export const byPath = (a: { path: string }, b: { path: string }): number => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0);

const sameFile = (a: File, b: File): boolean => a.name === b.name && a.size === b.size && a.lastModified === b.lastModified;

/**
 * Lists individually opened files at the top of `/sources`. Picking an unchecked top-level file again (`isIdle`)
 * reuses its entry; a file from an opened folder, or one already loaded, gets its own entry with a free name.
 */
export function listOpenedFiles(folder: Map<string, File>, files: File[], isIdle: (path: string) => boolean): SourceToLoad[] {
    const listed = Array.from(folder);
    const reused = new Set<string>();
    return files.map(file => {
        const same = listed.find(([path, entry]) => path.split('/').length === 3 && isIdle(path) && !reused.has(path) && sameFile(entry, file));
        if (same) { reused.add(same[0]); return { file, sourceId: same[0].slice('/sources/'.length) }; }
        const extension = file.name.slice(file.name.lastIndexOf('.'));
        const stem = file.name.slice(0, -extension.length).replace(/[\\/\u0000-\u001f]/g, '_');
        let sourceId = `${stem}${extension}`;
        for (let n = 2; folder.has(`/sources/${sourceId}`); n++) sourceId = `${stem} (${n})${extension}`;
        folder.set(`/sources/${sourceId}`, file);
        return { file, sourceId };
    });
}

/**
 * Lists an opened folder under `/sources/<its name>`, beside what is listed. Opening a listed folder again keeps
 * its entries (`added`: false); a different folder with a taken name gets a numbered suffix.
 */
export function listOpenedFolder(folder: Map<string, File>, rootName: string, files: FoundFile[]): { /** Its folder in the list. */ root: string; added: boolean } {
    const inFolder = files.map(({ path, file }) => ({ rest: path.slice(rootName.length), file }));
    const listedUnder = (name: string): string[] => Array.from(folder.keys()).filter(path => path === `/sources/${name}` || path.startsWith(`/sources/${name}/`));
    let name = rootName;
    for (let n = 2; listedUnder(name).length; n++) {
        const same = listedUnder(name).length === inFolder.length && inFolder.every(({ rest, file }) => {
            const entry = folder.get(`/sources/${name}${rest}`);
            return entry !== undefined && sameFile(entry, file);
        });
        if (same) return { root: `/sources/${name}`, added: false };
        name = `${rootName} (${n})`;
    }
    inFolder.forEach(({ rest, file }) => folder.set(`/sources/${name}${rest}`, file));
    return { root: `/sources/${name}`, added: true };
}

/** A list that holds one folder and nothing else is shown under that folder's name; any other list is shown from /sources. */
export function listingRoot(paths: string[]): { rootPath: string; rootLabel: string } {
    const roots = new Set(paths.map(path => path.split('/')[2]));
    const [first] = roots;
    const only = roots.size === 1 && first !== undefined && paths.every(path => path.split('/').length > 3) ? first : '';
    return { rootPath: only ? `/sources/${only}` : '/sources', rootLabel: only };
}

const mib = (bytes: number): string => String(bytes / (1024 * 1024));

/** Why a file cannot be loaded or scanned at all for its size, or undefined. Whether what is made of it fits in the memory, Python tells before it is computed. */
export function inputTooLarge(file: Pick<File, 'name' | 'size'>, limits: BrowserLimits, strings: UiStrings): string | undefined {
    if (/\.csv$/i.test(file.name) && file.size > limits.maxCsvBytes) return strings.browserCsvTooLarge.replace('{mib}', mib(limits.maxCsvBytes));
    return file.size > limits.maxInputBytes ? strings.browserInputTooLarge.replace('{mib}', mib(limits.maxInputBytes)) : undefined;
}

/** Why no file can join the `loaded` tracks, or undefined. */
export function sessionFull(loaded: number, limits: BrowserLimits, strings: UiStrings): string | undefined {
    return loaded >= limits.maxSources ? strings.browserAggregateLimit.replace('{count}', String(limits.maxSources)) : undefined;
}

/** No track is left for a file: taking some off makes room for it. */
export class NoTrackLeft extends Error {}

/** So many of the files left out are named. */
const LEFT_OUT_NAMED = 12;

/** Failures of one load batch; files that fail for the same reason (the session limit, for many at once) are told once, with their count. */
export class LoadFailures {
    private readonly byMessage = new Map<string, { first: string; error: unknown; count: number }>();
    private readonly left: Array<{ path: string; name: string; full: boolean }> = [];

    /** `path`: where the file is listed. */
    add(fileName: string, error: unknown, path: string): void {
        this.left.push({ path, name: fileName, full: error instanceof NoTrackLeft });
        const message = error instanceof Error ? error.message : String(error);
        const group = this.byMessage.get(message);
        if (group) group.count++; else this.byMessage.set(message, { first: fileName, error, count: 1 });
    }

    get none(): boolean { return !this.byMessage.size; }

    /** What the page is told once the batch ends: the files that are no tracks, and the line on them, with how many of the `asked` ones were added. */
    leftOut(strings: UiStrings, asked: number): LeftOutMessage {
        const { left } = this, added = asked - left.length, names = left.slice(0, LEFT_OUT_NAMED).map(({ name }) => name).join(', ') + (left.length > LEFT_OUT_NAMED ? ` (+${left.length - LEFT_OUT_NAMED})` : '');
        const reasons = [...this.byMessage.values()].map(({ error }) => userErrorText(error, strings)).join(' ');
        return {
            type: 'files-left-out', filePaths: left.map(({ path }) => path), full: left.filter(({ full }) => full).map(({ path }) => path),
            text: this.none ? null : fillTemplate(added > 0 ? strings.leftOutSome : strings.leftOutNone, { added, count: left.length, names, reasons }),
        };
    }

    /** What the status line says once the batch ends: the failures, else the last file and the track count. */
    announcement(strings: UiStrings, lastFileName: string, trackCount: number): string {
        if (!this.byMessage.size) return `${lastFileName}: ${strings.browserReady.replace('{count}', String(trackCount))}`;
        return [...this.byMessage.values()].map(({ first, error, count }) => strings.browserFileFailed
            .replace('{file}', `${first}${count > 1 ? ` (+${count - 1})` : ''}`).replace('{error}', () => userErrorText(error, strings))).join(' | ');
    }
}

/**
 * A picked folder is known by its name only (/sources/<name>), so its stored session and CSV are found by its files: of
 * the folders of that name stored before, the one most of whose files are here. A folder with some recordings added,
 * rewritten or taken away finds its own again; another folder of the same name has its own. One of which as many files
 * are rewritten as are the same is taken for another: a memo may be out of sight, but is never on another recording.
 */
export interface FolderKeys {
    /** Keys that belong to one folder's session or CSV (kept in IndexedDB, as they outgrow localStorage). */
    isFolderKey(key: string): boolean;
    read(key: string): Promise<unknown>;
    write(key: string, value: unknown): Promise<void>;
    /**
     * A picked file as the browser knows it without reading it: its name, size and time. Reading every file's
     * content at open (to hash it) would read a folder of 10-minute recordings in full before showing a row.
     */
    identity(path: string): string | undefined;
}

const FOLDER_KEY = /^awa\.(session|sessionCsv|findings)\./;
const FOLDERS_KEY = 'awa.folders.v1:';

/** A folder stored before: the tag its keys end with, and every file (`path.identity`, hashed) it was seen with (one missing for a visit is still its own). */
interface KnownFolder { tag: string; files: string[] }

/** FNV-1a, 32 bits, as hex: a short tag, not a security hash. */
function shortHash(text: string): string {
    let hash = 0x811c9dc5;
    for (let index = 0; index < text.length; index++) hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193) >>> 0;
    return hash.toString(16).padStart(8, '0');
}

const isKnownFolder = (value: unknown): value is KnownFolder => {
    const known = value as Partial<KnownFolder> | null;
    return typeof known?.tag === 'string' && Array.isArray(known.files);
};

/** The known folder that shares the most files with `files`: at least half of the smaller of the two, and more than have their path only; the later saved of equals. */
function sameFolder(known: KnownFolder[], files: string[]): KnownFolder | undefined {
    const pathOf = (file: string): string => file.slice(0, file.indexOf('.'));
    let best: KnownFolder | undefined, most = 0;
    for (const folder of known) {
        const known = new Set(folder.files), paths = new Set(folder.files.map(pathOf));
        const shared = files.filter(file => known.has(file)).length;
        const rewritten = files.filter(file => !known.has(file) && paths.has(pathOf(file))).length;
        if (shared > rewritten && shared >= most && shared * 2 >= Math.min(files.length, folder.files.length)) { best = folder; most = shared; }
    }
    return best;
}

export function createFolderKeys(folder: ReadonlyMap<string, File>, store: AsyncStore): FolderKeys {
    function identity(path: string): string | undefined {
        const file = folder.get(path);
        return file ? `${file.name}|${file.size}|${(file as File & { lastModified?: number }).lastModified ?? ''}` : undefined;
    }
    /** Where the folder of `key` is stored, by its files as they are now, with what is known of the folders of its name. */
    async function place(key: string): Promise<{ root: string; tag: string; files: string[]; known: KnownFolder[] }> {
        const root = key.slice(key.indexOf(':') + 1);
        const paths = [...folder.keys()].filter(path => !root || path.startsWith(`${root}/`)).sort();
        const files = paths.map(path => `${shortHash(path.slice(root.length))}.${shortHash(identity(path) ?? '-')}`);
        const listed = await store.read(FOLDERS_KEY + root);
        const known = Array.isArray(listed) ? listed.filter(isKnownFolder) : [];
        const found = sameFolder(known, files);
        if (found) return { root, tag: found.tag, files, known };
        // (The count and the first files: the tag versions up to 0.4.0 stored a folder under, without a list of its files.)
        let tag = `${paths.length}:${shortHash(paths.slice(0, 3).map(path => identity(path) ?? '-').join('/'))}`;
        while (known.some(each => each.tag === tag)) tag += '+';
        return { root, tag, files, known };
    }
    async function remember({ root, tag, files, known }: Awaited<ReturnType<typeof place>>): Promise<void> {
        const before = known.find(each => each.tag === tag)?.files ?? [];
        const seen = [...new Set([...before, ...files])];
        if (seen.length === before.length && known.at(-1)?.tag === tag) return;
        await store.write(FOLDERS_KEY + root, [...known.filter(each => each.tag !== tag), { tag, files: seen }]);
    }
    return {
        isFolderKey: key => FOLDER_KEY.test(key),
        identity,
        async read(key) {
            const at = await place(key);
            const value = await store.read(`${key}#${at.tag}`);
            // Known from the first opening on: with nothing changed on the page nothing is saved, and the folder may have other files next time.
            if (value !== undefined && value !== null) await remember(at);
            return value;
        },
        async write(key, value) {
            const at = await place(key);
            await remember(at);
            await store.write(`${key}#${at.tag}`, value);
        },
    };
}
