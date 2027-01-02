import type { CalibrationProfile } from '../../../shared/analysis/analysisTypes';
import { SessionRequests } from '../../../shared/analysis/analysisSession';
import { createListedRecordings } from '../../../shared/analysis/listedRecordings';
import type { UiStrings } from '../../../shared/i18n/strings';
import { backendErrorCode, backendErrorKind, isJsonObject } from '../../../shared/protocol/backendProtocol';
import type { BrowserLimits, SummaryStatusResult } from '../../../shared/protocol/generated/backendProtocolSchema';
import type { SummaryRequestMessage, SummaryValues } from '../../../shared/protocol/summaryMessages';
import type { AsyncStore } from './idbStore';
import { inputTooLarge, listingRoot, readBytes } from './staticSources';
import { createWorkerConnection, type WorkerConnection } from './staticWorker';
import { isSummaryRow, type SummaryRow, type WorkerRequest, type WorkerResult } from './workerProtocol';

/**
 * The browser version's side of the trend view (the VS Code version's is src/extension/summaryHost.ts). Python makes
 * each recording's rows (browser_service.summarize_json) and the lines of them (trend_json); the page keeps the rows
 * in IndexedDB by the recording's content, so a recording is read once, whichever folder it is opened from.
 *
 * An update reads the recordings in a Worker of its own, one at a time: the tracks' Worker stays free for the person,
 * Stop ends the reading at once, and a recording too long for the memory ends that Worker only. The lines are asked
 * of the tracks' Worker, which draws them.
 */
export interface StaticSummaryDeps {
    Worker: typeof Worker;
    /** The listed files by their paths under /sources. */
    folder: ReadonlyMap<string, File>;
    store: AsyncStore;
    /** The page's small settings (localStorage): how long a byte took the last update. */
    settings: { read(key: string): unknown; write(key: string, value: unknown): void };
    limits: BrowserLimits;
    strings: UiStrings;
    calibration(filePath: string): CalibrationProfile | undefined;
    /** Asks the tracks' Worker, in turn with its other work. */
    ask<K extends 'summary-kind' | 'trend'>(this: void, command: WorkerRequest<K>): Promise<WorkerResult<K>>;
    now?(this: void): number;
}

export interface StaticSummary {
    handle(message: SummaryRequestMessage): Promise<SummaryValues[SummaryRequestMessage['op']]>;
    /** Ends a running update and its Worker (the list was cleared, the page is left); the rows read are kept. */
    end(): void;
}

const ROWS_KEY = 'awa.summary.v1:', RATE_KEY = 'awa.summarySecondsPerByte.v1';
const SLICES = 4, SLICE_BYTES = 4096;
/** Files whose content is looked at at a time: a folder of thousands is known in a moment, without them all open at once. */
const LOOKS = 8;

interface KeptRows { kind: string; rows: SummaryRow[] }
const keptRows = (value: unknown, kind: string): SummaryRow[] | undefined => (
    isJsonObject(value) && value['kind'] === kind && Array.isArray(value['rows']) && value['rows'].length > 0 && value['rows'].every(isSummaryRow) ? value['rows'] : undefined);

/**
 * What a file's rows are kept under: its size, its time and four short pieces of its bytes, from its start to its end.
 * (The whole content would take as long to read as the summary; a file written again has another time.)
 */
export async function contentKey(file: File, changed: string): Promise<string> {
    const last = Math.max(0, file.size - SLICE_BYTES), pieces: BlobPart[] = [];
    for (let at = 0; at < SLICES; at++) {
        const from = Math.round(last * at / (SLICES - 1));
        pieces.push(await readBytes(file.slice(from, from + SLICE_BYTES), changed));
    }
    const digest = await crypto.subtle.digest('SHA-256', await new Blob(pieces).arrayBuffer());
    return `${file.size}|${file.lastModified}|${Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')}`;
}

/** A listed recording as the browser finds it: `key` names its rows, `rows` are those it has (a failure's too, in this page only). */
interface Found { path: string; file: File; key: string; rows: SummaryRow[] | undefined; failed: boolean }

export function createStaticSummary(deps: StaticSummaryDeps): StaticSummary {
    const { folder, store, strings } = deps;
    const now = deps.now ?? ((): number => performance.now());
    const recordings = createListedRecordings(async (path, length) => {
        const file = folder.get(path);
        if (!file) throw new Error(strings.entrySourceGone);
        return new Uint8Array(await readBytes(file.slice(0, length), strings.browserFileChanged));
    });
    /** Each File's key (a File stands for the file as it was listed), and the rows read so far, by key. */
    const keys = new WeakMap<File, string>();
    const known = new Map<string, SummaryRow[]>();
    /** The rows (why there is none) of a recording without an answer, by key: tried again on the page's next visit, as it may have been the memory. */
    const failures = new Map<string, SummaryRow[]>();
    const fail = (key: string, reason: string): void => { failures.set(key, [{ summary: null, reason }]); };
    let kind: Promise<string> | undefined;
    const kindOf = (): Promise<string> => {
        const asked = kind ??= deps.ask({ cmd: 'summary-kind' }).then(answer => answer.kind);
        asked.catch(() => { if (kind === asked) kind = undefined; });
        return asked;
    };

    async function look(path: string, file: File, of: string): Promise<Found | undefined> {
        let key = keys.get(file);
        if (key === undefined) {
            try { key = await contentKey(file, strings.browserFileChanged); } catch { return undefined; }
            keys.set(file, key);
        }
        const failure = failures.get(key);
        if (failure) return { path, file, key, rows: failure, failed: true };
        let rows = known.get(key);
        if (!rows) {
            rows = keptRows(await store.read(ROWS_KEY + key), of);
            if (rows) known.set(key, rows);
        }
        return { path, file, key, rows, failed: false };
    }
    /** The listed recordings (of `only`, where the table is narrowed) with what is kept of each; undefined for one that cannot be read. */
    async function find(only?: ReadonlyMap<string, unknown>): Promise<Array<Found | undefined>> {
        const of = await kindOf();
        const paths = (await recordings.of([...folder.keys()])).filter(path => !only || only.has(path));
        const found = new Array<Found | undefined>(paths.length);
        let next = 0;
        await Promise.all(Array.from({ length: LOOKS }, async () => {
            for (let at = next++; at < paths.length; at = next++) {
                const file = folder.get(paths[at]);
                if (file) found[at] = await look(paths[at], file, of);
            }
        }));
        return found;
    }
    const toRead = (found: Array<Found | undefined>): Found[] => found.filter((one): one is Found => one !== undefined && !one.rows);
    const bytesOf = (files: Found[]): number => files.reduce((sum, { file }) => sum + file.size, 0);

    /** The update started last, with its Worker while it runs. */
    let build: { status: SummaryStatusResult; reader: WorkerConnection | undefined } | undefined;
    let builds = 0;

    function startReader(): WorkerConnection {
        const reader = createWorkerConnection({
            Worker: deps.Worker,
            sources: { size: 0, values: () => [], owns: () => false },
            sourceGeneration: new SessionRequests(),
            showState: () => undefined, reportLacks: () => undefined, cancelReanalysis: () => undefined, crashed: () => undefined,
            bootFailedReason: strings.browserPythonFailed, fileChangedReason: strings.browserFileChanged,
        });
        reader.start();
        return reader;
    }
    async function rowsOf(reader: WorkerConnection, { path, file }: Found): Promise<SummaryRow[]> {
        const { filePath } = await reader.load(path.slice('/sources/'.length), file, true);
        try { return (await reader.request({ cmd: 'summarize', filePath })).rows; }
        finally { if (reader.running) await reader.request({ cmd: 'unload', filePath }).catch(() => undefined); }
    }
    async function run(mine: NonNullable<typeof build>, todo: Found[], of: string): Promise<void> {
        const { status } = mine;
        let seconds = 0, bytes = 0;
        try {
            for (const one of todo) {
                // (Stopped while the last one's rows were written: no Python is started for the next.)
                if (!status.running) return;
                if (!mine.reader) {
                    // (Its first answer comes when Python has started; a Python that cannot start ends the update.)
                    mine.reader = startReader();
                    try { await mine.reader.request({ cmd: 'summary-kind' }); }
                    catch { if (status.running) status.failure = strings.browserPythonFailed; return; }
                }
                if (!status.running) return;
                const began = now();
                const tooLarge = inputTooLarge(one.file, deps.limits, strings);
                if (tooLarge) { fail(one.key, tooLarge); status.failed++; status.done++; continue; }
                try {
                    const rows = await rowsOf(mine.reader, one);
                    if (!status.running) return;
                    if (rows.every(row => row.summary === null)) { failures.set(one.key, rows); status.failed++; }
                    else known.set(one.key, rows);
                    // (With a channel that failed, the recording is read again on the next visit.)
                    if (rows.every(row => row.summary !== null)) await store.write(ROWS_KEY + one.key, { kind: of, rows } satisfies KeptRows);
                } catch (error) {
                    if (!status.running) return;
                    const reason = error instanceof Error ? error.message : String(error);
                    // (What reads it did not come over the network: nothing is known against the recording, and the next update reads it.)
                    if (backendErrorKind(error) === 'not-downloaded') status.failure = strings.errorNotDownloaded; else fail(one.key, reason);
                    status.failed++;
                    // Refused is an answer of a Python that works; anything else may have left it without memory, or ended it.
                    if (reason !== strings.browserFileChanged && backendErrorCode(error) !== 'input-error') { mine.reader.reset(new Error('Replaced')); mine.reader = undefined; }
                }
                status.done++;
                seconds += (now() - began) / 1000; bytes += one.file.size;
                if (bytes) deps.settings.write(RATE_KEY, seconds / bytes);
            }
        } finally { finish(mine); }
    }
    function finish(mine: NonNullable<typeof build>): void {
        mine.status.running = false;
        mine.reader?.reset(new Error('Analysis cancelled'));
        mine.reader = undefined;
    }
    function stop(): void {
        if (!build?.status.running) return;
        build.status.stopped = true;
        finish(build);
    }

    return {
        async handle(message) {
            switch (message.op) {
                case 'plan': {
                    recordings.relisted();
                    const found = await find(), todo = toRead(found), rate = deps.settings.read(RATE_KEY);
                    const failed = found.filter(one => one?.failed).length, absent = found.filter(one => !one).length;
                    return {
                        new: todo.length, changed: 0, unchanged: found.length - todo.length - failed - absent, failed, missing: 0, absent,
                        secondsPerRow: typeof rate === 'number' && rate > 0 && todo.length ? rate * bytesOf(todo) / todo.length : null, jobs: 1,
                    };
                }
                case 'start': {
                    if (build?.status.running) return { ...build.status };
                    const status: SummaryStatusResult = { buildId: `browser-${++builds}`, total: 0, done: 0, failed: 0, running: true, stopped: false, failure: '' };
                    const mine: NonNullable<typeof build> = build = { status, reader: undefined };
                    try {
                        recordings.relisted();
                        const of = await kindOf(), todo = toRead(await find());
                        // The same recording listed twice is read once.
                        const seen = new Set<string>(), each = todo.filter(({ key }) => !seen.has(key) && seen.add(key));
                        status.total = each.length;
                        if (status.running) void run(mine, each, of);
                    } catch (error) { finish(mine); throw error; }
                    return { ...status };
                }
                case 'stop': stop(); return build ? { build: { ...build.status } } : {};
                case 'status': return build ? { build: { ...build.status } } : {};
                case 'trend': {
                    const only = message.only && new Map(message.only.map(item => [item.file, item.channels]));
                    const { rootPath } = listingRoot([...folder.keys()]);
                    const nameOf = (path: string): string => path.slice(rootPath.length + 1);
                    const found = (await find(only)).filter((one): one is Found => one?.rows !== undefined);
                    return deps.ask({ cmd: 'trend', asked: JSON.stringify({
                        recordings: found.map(({ path, rows }) => ({ path: nameOf(path), rows })),
                        channels: found.flatMap(({ path }) => { const channels = only?.get(path); return channels ? [{ path: nameOf(path), channels }] : []; }),
                        calibrations: found.flatMap(({ path }) => { const profile = deps.calibration(path); return profile ? [{ path: nameOf(path), profile }] : []; }),
                    }) });
                }
            }
        },
        end: stop,
    };
}
