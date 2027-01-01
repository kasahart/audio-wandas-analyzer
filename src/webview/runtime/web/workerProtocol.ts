import {
    BackendProtocolError, isBackendCommand, isJsonObject, parseBackendResult, type BackendCommand, type BackendResult,
} from '../../../shared/protocol/backendProtocol';
import type { RecordLiveResult, SummaryTrendResult } from '../../../shared/protocol/generated/backendProtocolSchema';
import { schemaViolation, withoutResponseEnvelope } from '../../../shared/protocol/schemaValidation';

/** Commands only the audio Worker answers (browser/audio.worker.js → browser_service.py), beside the shared ten. */
export interface WorkerOnlyResults {
    load: { filePath: string };
    unload: Record<never, never>;
    clear: Record<never, never>;
    'export-plan': Record<never, never>;
    /** A region written to a picked file (staticWavFile.ts), a part at a time; `export-end` gives one up. */
    'export-part': ExportPart;
    'export-end': Record<never, never>;
    /** The recording strip (#874): a take's newest samples in, the snapshot's kept answers (their keys) out. */
    live: RecordLiveResult;
    'live-end': Record<never, never>;
    /** Trend (staticSummary.ts): what the rows kept in the page are named by, one loaded recording's rows, and the trend of rows handed back. */
    'summary-kind': { kind: string };
    summarize: { rows: SummaryRow[] };
    trend: SummaryTrendResult;
}
/** The next part of a region's WAV. */
export interface ExportPart {
    /** Where in the WAV each run of `bytes` belongs, one run after another. */
    writes: Array<{ position: number; length: number }>;
    bytes: Uint8Array<ArrayBuffer>;
    /** How much of the region is made (0..1), and whether that is all of it. */
    share: number;
    ended: boolean;
    sampleRate: number;
    startSeconds: number;
    durationSeconds: number;
}
/** Python's answers for one channel of a recording (summary_index.Summary; the page only keeps them), or why it has none. */
export interface SummaryRow { summary: Record<string, unknown> | null; reason: string }
export type WorkerCommand = BackendCommand | keyof WorkerOnlyResults;
export type WorkerResult<K extends WorkerCommand> = K extends BackendCommand ? BackendResult<K>
    : K extends keyof WorkerOnlyResults ? WorkerOnlyResults[K] : never;
export type WorkerRequest<K extends WorkerCommand = WorkerCommand> = { cmd: K } & Record<string, unknown>;

/** An undefined property is absent, as postMessage results can carry one. */
const isEmptyReply = (value: unknown): value is Record<never, never> => isJsonObject(value) && Object.values(value).every(item => item === undefined);

export const isSummaryRow = (value: unknown): value is SummaryRow => isJsonObject(value) && typeof value['reason'] === 'string' && (value['summary'] === null || isJsonObject(value['summary']));

const isCount = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
function isExportPart(value: unknown): value is ExportPart {
    if (!isJsonObject(value) || !(value['bytes'] instanceof Uint8Array) || !Array.isArray(value['writes']) || typeof value['ended'] !== 'boolean') return false;
    const writes: unknown[] = value['writes'];
    return ['share', 'sampleRate', 'startSeconds', 'durationSeconds'].every(key => Number.isFinite(value[key]))
        && writes.every((one): one is ExportPart['writes'][number] => isJsonObject(one) && isCount(one['position']) && isCount(one['length']))
        && writes.reduce<number>((sum, one) => sum + Number((one as { length: number }).length), 0) === value['bytes'].length;
}

const WORKER_ONLY_VALIDATORS: { [K in keyof WorkerOnlyResults]: (value: unknown) => value is WorkerOnlyResults[K] } = {
    load: (value): value is { filePath: string } => isJsonObject(value) && typeof value['filePath'] === 'string' && value['filePath'] !== ''
        && Object.keys(value).every(key => key === 'filePath' || value[key] === undefined),
    unload: isEmptyReply,
    clear: isEmptyReply,
    'export-plan': isEmptyReply,
    'export-part': isExportPart,
    'export-end': isEmptyReply,
    live: (value): value is RecordLiveResult => schemaViolation('RecordLiveResult', value) === null,
    'live-end': isEmptyReply,
    'summary-kind': (value): value is { kind: string } => isJsonObject(value) && typeof value['kind'] === 'string',
    summarize: (value): value is { rows: SummaryRow[] } => isJsonObject(value) && Array.isArray(value['rows']) && value['rows'].length > 0 && value['rows'].every(isSummaryRow),
    trend: (value): value is SummaryTrendResult => schemaViolation('SummaryTrendResult', value) === null,
};

/** The Worker's success result for `command`, through the shared validator for the shared commands. */
export function parseWorkerResult<K extends WorkerCommand>(command: K, value: unknown): WorkerResult<K>;
export function parseWorkerResult(command: WorkerCommand, value: unknown): unknown {
    if (isBackendCommand(command)) return parseBackendResult(command, value);
    if (!WORKER_ONLY_VALIDATORS[command](value)) {
        throw new BackendProtocolError(`Invalid ${command} success response`);
    }
    return value;
}

export type WorkerMessage =
    /** Sent once when Pyodide has booted or failed to; `lacks` names the optional packages it cannot import. */
    | { kind: 'ready'; ready: boolean; lacks?: string[] }
    /** Sent once the commands have paused, where Python's memory has grown large: all it has taken (it never gives any back), and what of it is in use. */
    | { kind: 'memory'; heapBytes: number; usedBytes: number }
    /** `{requestId, result}` or `{requestId, error}`; `wellFormed` is false when anything else sits beside them. */
    | { kind: 'reply'; requestId: string; result: unknown; error: unknown; envelope: Record<string, unknown>; wellFormed: boolean };

/** Reads a message posted by the audio Worker; anything that is neither a boot report nor a reply is undefined. */
export function parseWorkerMessage(data: unknown): WorkerMessage | undefined {
    if (!isJsonObject(data)) return undefined;
    if (data['ready'] !== undefined) {
        if (typeof data['ready'] !== 'boolean') return undefined;
        const lacks = data['lacks'];
        return { kind: 'ready', ready: data['ready'], ...(Array.isArray(lacks) ? { lacks: lacks.filter((name): name is string => typeof name === 'string') } : {}) };
    }
    if (data['memory'] !== undefined) {
        const memory = data['memory'];
        return isJsonObject(memory) && Number.isFinite(memory['heapBytes']) && Number.isFinite(memory['usedBytes'])
            ? { kind: 'memory', heapBytes: Number(memory['heapBytes']), usedBytes: Number(memory['usedBytes']) } : undefined;
    }
    const requestId = data['requestId'];
    if (typeof requestId !== 'string') return undefined;
    const envelope = withoutResponseEnvelope(data);
    const wellFormed = Object.keys(envelope).every(key => key === 'result' || envelope[key] === undefined);
    return { kind: 'reply', requestId, result: data['result'], error: data['error'], envelope, wellFormed };
}
