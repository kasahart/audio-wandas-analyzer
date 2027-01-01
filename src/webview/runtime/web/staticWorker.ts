import type { AnalysisCancellationSignal } from '../../../shared/analysis/analysisClient';
import type { SessionRequests } from '../../../shared/analysis/analysisSession';
import { BackendProtocolError, PendingBackendRequests, rejectPendingRequests, settleBackendRequest } from '../../../shared/protocol/backendProtocol';
import { fileReadError } from './staticSources';
import { parseWorkerMessage, parseWorkerResult, type WorkerCommand, type WorkerMessage, type WorkerRequest, type WorkerResult } from './workerProtocol';

export type PythonState = 'starting' | 'ready' | 'failed' | 'stopped';

/** A selected track as the Worker holds it: loaded under `/sources/<sourceId>`, read in place from the file. */
export interface WorkerSource {
    path: string;
    sourceId: string;
    file: File;
}

export interface WorkerConnectionDeps<S extends WorkerSource> {
    Worker: typeof Worker;
    /** The selected tracks: a Worker that has to be replaced gets them loaded again. */
    sources: { readonly size: number; values(): Iterable<S>; owns(path: string, source: S): boolean };
    sourceGeneration: SessionRequests;
    /** `quiet`: a restart the user did not ask for (after a folder scan) keeps to the footer dot. */
    showState(state: PythonState, quiet?: boolean): void;
    /** The optional packages the booted runtime cannot import. */
    reportLacks(lacks: string[]): void;
    /** Work in flight is being dropped: a reanalysis that started before it must not publish. */
    cancelReanalysis(): void;
    /** Another Worker takes over (one stopped, or replaced for its memory): the answers the last one kept by key are gone. */
    answersGone?(): void;
    /** The current Worker crashed and has been reset. */
    crashed(): void;
    /** The message requests reject with when a failed boot is replaced. */
    bootFailedReason: string;
    /** What a source says that was written, moved or deleted since it was opened. */
    fileChangedReason: string;
}

export interface WorkerConnection {
    /** Boots the first Worker; Pyodide then starts with the page, which keeps that wait off the first file load. */
    start(): void;
    /** Sends `command` once the selected sources are back in a Worker (after a reset they are loaded again first). */
    request<K extends WorkerCommand>(command: WorkerRequest<K>, bytes?: ArrayBuffer, forcedRequestId?: string, cancellation?: AnalysisCancellationSignal): Promise<WorkerResult<K>>;
    /** Loads a picked file: the Worker reads it in place, so its bytes are never copied whole. `passing`: for one answer, no track. */
    load(sourceId: string, file: File, passing?: boolean): Promise<WorkerResult<'load'>>;
    /** Stops every Worker and rejects what is waiting with `reason`. */
    reset(reason: Error): void;
    /** Drops every source: an idle Worker only releases them, so Pyodide boots once per page. */
    clear(): void;
    /** Keeps the Worker in use from being replaced for its memory while it holds what several requests share (an export's parts), until the returned function is called. */
    hold(): () => void;
    /** True while `requestId` waits for a reply, or while sources are being loaded again. */
    isWaiting(requestId: string): boolean;
    readonly running: boolean;
    readonly recovering: boolean;
}

const WORKER_URL = './audio.worker.js';
/** Memory Python holds without use (WebAssembly memory only grows) for which a new Worker is worth its start. */
export const RENEW_UNUSED_BYTES = 1024 * 1024 * 1024;
/** How long nothing is asked before the Worker is replaced for its memory. */
export const RENEW_IDLE_MS = 5000;
const cancelled = (): Error => new Error('Analysis cancelled');

export function createWorkerConnection<S extends WorkerSource>(deps: WorkerConnectionDeps<S>): WorkerConnection {
    const { Worker, sources, sourceGeneration } = deps;
    let worker: Worker | undefined;
    let recovery: Promise<void> | undefined;
    let bootFailed = false, holds = 0;
    const pending = new PendingBackendRequests<unknown, WorkerCommand>('browser-');
    /** The Worker being made ready to take over, and the wait before it is. */
    let fresh: Worker | undefined, renewal: ReturnType<typeof setTimeout> | undefined;
    /** Ends the wait for an answer of `fresh`: a Worker that was terminated never gives one. */
    let abandon: (() => void) | undefined;

    function keepWorker(): void {
        clearTimeout(renewal); renewal = undefined;
        fresh?.terminate(); fresh = undefined;
        abandon?.(); abandon = undefined;
    }
    /**
     * Gives back the memory Python holds without use: a new Worker boots and reads the open sources beside the one in
     * use, and takes over once it has them all. Anything asked meanwhile, and any failure, keeps the one in use. An
     * answer's key and a source's version are of the file's content, so what the page shows stands; an answer the
     * new Worker has not made yet is asked again, as one let go for its room is.
     */
    async function renew(): Promise<void> {
        const inUse = worker, next = new Worker(WORKER_URL, { type: 'module' }), generation = sourceGeneration.current;
        fresh = next;
        const open = [...sources.values()];
        /** What `next` answers to the message `ask` posts (or, with none, its boot report). */
        const heard = (accept: (message: WorkerMessage) => boolean, ask?: () => void): Promise<void> => new Promise((resolve, reject) => {
            abandon = (): void => reject(cancelled());
            next.onmessage = (event: MessageEvent<unknown>): void => {
                const message = parseWorkerMessage(event.data);
                if (!message || message.kind === 'memory') return;
                if (accept(message)) resolve(); else reject(new Error('The new Worker is not used'));
            };
            next.onerror = (): void => reject(new Error('The new Worker is not used'));
            ask?.();
        });
        try {
            await heard(message => message.kind === 'ready' && message.ready);
            for (const { sourceId, file, path } of open) {
                if (fresh !== next) return;
                await heard(message => message.kind === 'reply' && message.error === undefined && (message.result as { filePath?: string }).filePath === path,
                    () => next.postMessage({ cmd: 'load', requestId: 'renew', sourceId, file }));
            }
            if (fresh !== next || worker !== inUse || pending.size || recovery || !sourceGeneration.isCurrent(generation)
                || sources.size !== open.length || !open.every(source => sources.owns(source.path, source))) return;
            inUse?.terminate();
            worker = next; fresh = undefined; abandon = undefined;
            attachWorker(next);
            deps.answersGone?.();
        } catch { /* The Worker in use stays. */ } finally { if (worker !== next) { next.terminate(); if (fresh === next) fresh = undefined; } }
    }

    function reset(reason: Error): void {
        deps.cancelReanalysis();
        keepWorker();
        worker?.terminate(); worker = undefined;
        deps.showState('stopped');
        recovery = undefined;
        rejectPendingRequests(pending, reason);
        deps.answersGone?.();
    }
    function startWorker(quiet = false): Worker {
        const activeWorker = new Worker(WORKER_URL, { type: 'module' });
        bootFailed = false;
        deps.showState('starting', quiet);
        attachWorker(activeWorker);
        return activeWorker;
    }
    function renewWhenIdle(activeWorker: Worker): void {
        renewal = setTimeout(() => {
            renewal = undefined;
            if (pending.size || recovery || worker !== activeWorker) return;
            if (holds) renewWhenIdle(activeWorker); else void renew();
        }, RENEW_IDLE_MS);
    }
    /** Routes a Worker's replies to the pending requests while it is the current one. */
    function attachWorker(activeWorker: Worker): void {
        activeWorker.onmessage = (event: MessageEvent<unknown>): void => {
            if (worker !== activeWorker) return;
            const message = parseWorkerMessage(event.data);
            if (!message) return;
            if (message.kind === 'ready') {
                bootFailed = !message.ready;
                if (message.lacks) deps.reportLacks(message.lacks);
                deps.showState(message.ready ? 'ready' : 'failed');
                return;
            }
            if (message.kind === 'memory') {
                clearTimeout(renewal);
                renewal = undefined;
                if (message.heapBytes - message.usedBytes >= RENEW_UNUSED_BYTES) renewWhenIdle(activeWorker);
                return;
            }
            // A Worker reply is `{requestId, result}` or `{requestId, error}`; `result` holds no envelope keys.
            const { requestId, result, error, envelope, wellFormed } = message;
            if (error === undefined && !wellFormed) {
                // Rejected before the result validators run, so the error names the envelope rather than the result.
                const request = pending.get(requestId);
                if (!request) return;
                pending.delete(requestId);
                request.reject(new BackendProtocolError(`Invalid ${request.command} response envelope`));
                return;
            }
            settleBackendRequest(pending, requestId, error === undefined ? result : envelope, error);
        };
        activeWorker.onerror = (): void => {
            if (worker !== activeWorker) return;
            reset(cancelled());
            deps.crashed();
        };
    }
    /**
     * Commands that need no selected file, so they may start a Worker: a load, the recording strip's
     * picture (a take can run after a Clear stopped the Worker, with nothing loaded, #874) and the trend's.
     */
    const startsAWorker = (command: WorkerCommand): boolean => ['load', 'live', 'summary-kind', 'trend'].includes(command);
    /** Every success reply is checked before it settles: the shared commands by the native validator, the Worker's own by theirs. */
    function send<K extends WorkerCommand>(command: WorkerRequest<K>, bytes?: ArrayBuffer, forcedRequestId?: string): Promise<WorkerResult<K>> {
        if (!worker) {
            if (!startsAWorker(command.cmd)) throw new Error('No selected source; choose the file again.');
            worker = startWorker();
        }
        keepWorker();
        const target = worker;
        const requestId = forcedRequestId ?? pending.nextId();
        return pending.dispatch(command.cmd, requestId, response => parseWorkerResult(command.cmd, response), () => {
            target.postMessage({ ...command, requestId, bytes }, bytes ? [bytes] : []);
        });
    }
    /** A reply made of a file the browser refused to read (a load, or any answer of a long recording read from its file) says so in the page's words; the Worker answers the DOMException as text, its name first. */
    async function reading<T>(answering: Promise<T>): Promise<T> {
        try { return await answering; } catch (error) { throw fileReadError(error, error instanceof Error ? error.message.split(':')[0] : undefined, deps.fileChangedReason); }
    }
    async function request<K extends WorkerCommand>(
        command: WorkerRequest<K>, bytes?: ArrayBuffer, forcedRequestId?: string, cancellation?: AnalysisCancellationSignal,
    ): Promise<WorkerResult<K>> {
        // A Worker whose boot failed is replaced first, so retained sources are replayed into its successor.
        if (bootFailed) reset(new Error(deps.bootFailedReason));
        if (!worker && !recovery && sources.size) {
            const generation = sourceGeneration.current;
            const restoring = (async () => {
                for (const source of sources.values()) {
                    if (!sourceGeneration.isCurrent(generation) || !sources.owns(source.path, source)) throw cancelled();
                    await reading(send({ cmd: 'load', sourceId: source.sourceId, file: source.file }));
                }
                if (!sourceGeneration.isCurrent(generation)) throw cancelled();
            })();
            recovery = restoring;
            void restoring.finally(() => { if (recovery === restoring) recovery = undefined; }).catch(() => {});
        }
        if (recovery) await recovery;
        if (cancellation?.isCancellationRequested) throw new Error('Recipe execution cancelled');
        return reading(send(command, bytes, forcedRequestId));
    }
    function clear(): void {
        // Python cannot interrupt a running command, so work still in flight is cancelled by restarting the Worker.
        if (pending.size || recovery) reset(cancelled());
        else if (worker) {
            deps.cancelReanalysis();
            const kept = worker;
            // A Worker that cannot clear (a failed boot, or an older cached script) is replaced so no source outlives Clear.
            send({ cmd: 'clear' }).catch(() => { if (worker === kept) reset(cancelled()); });
        }
    }
    return {
        start: () => { worker = startWorker(); },
        request,
        load: (sourceId, file, passing) => request({ cmd: 'load', sourceId, file, ...(passing ? { passing } : {}) }),
        reset,
        clear,
        hold(): () => void {
            keepWorker(); holds++;
            let held = true;
            return () => { if (held) holds--; held = false; };
        },
        isWaiting: requestId => pending.has(requestId) || recovery !== undefined,
        get running() { return worker !== undefined; },
        get recovering() { return recovery !== undefined; },
    };
}
