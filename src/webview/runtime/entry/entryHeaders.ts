/**
 * The entry table's reading of the files' headers (their channels, lengths and sample rates; no audio decoded), and
 * what reading a set of recordings costs by those lengths.
 */
import { createLatestAnswers, type AnswerVersion } from '../common/answerStore';
import type { AppliedCalibration } from '../../../shared/analysis/calibrationModel';
import type { EntryProbeMessage, EntryProbePublication } from '../../../shared/analysis/entryScan';

/**
 * What reading recordings takes, for the estimate before a large base group is read: a fixed part per file and a
 * part per second of audio (a 10-minute recording takes far longer than a 2-second one). A file whose length is not
 * known yet counts as UNKNOWN_DURATION_S.
 */
export const PER_FILE_MS = 100, UNKNOWN_DURATION_S = 10;
const PER_AUDIO_SECOND_MS = 35;

/** How much audio these files are, and about how long reading them takes. */
export function readCost(paths: readonly string[], durationOf: (path: string) => number | undefined): { seconds: number; ms: number } {
    const seconds = paths.reduce((sum, path) => sum + (durationOf(path) ?? UNKNOWN_DURATION_S), 0);
    return { seconds, ms: paths.length * PER_FILE_MS + PER_AUDIO_SECOND_MS * seconds };
}

export interface HeaderInfo { durationS?: number; sampleRate?: number; calibrated?: readonly AppliedCalibration[] }

export interface HeaderProbe {
    /** Channels read from the headers, the headers that could not be read (why), and the lengths the headers say. */
    readonly channels: ReadonlyMap<string, number>;
    readonly errors: ReadonlyMap<string, string>;
    /** Each file's own information: the length and the sample rate its header says, and the calibrations the host has for its channels. */
    readonly info: ReadonlyMap<string, HeaderInfo>;
    /** The reading running, as far as it has come. */
    progress(): { done: number; total: number } | null;
    /**
     * The request for the headers of `paths` not read yet, or read before the file was written again (none when there
     * are none), replacing one still running; `nextId` is asked only when there is one. What an earlier header said
     * stays until the new one is in: the file's rows and their channels do not go and come back, and what is compared as
     * one of its channels stays that channel meanwhile.
     */
    start(paths: readonly string[], nextId: () => string): EntryProbeMessage | null;
    /** Stops the reading; whether one was running. */
    cancel(): boolean;
    /** A header from the host: of another request (ignored), one file's, or the end of the reading. */
    take(publication: EntryProbePublication): 'stale' | 'result' | 'done';
    /** Forgets every header and the reading running (another folder). */
    clear(): void;
    /** The host says the file's calibration is another now: its channels' (its header is as it was). */
    calibrated(path: string, calibrated: readonly AppliedCalibration[]): void;
    /** The calibrations of these files, each file once (none: nothing is entered for it; null: its header is not in yet). */
    calibrations(paths: readonly string[]): Array<{ path: string; channels: readonly AppliedCalibration[] | null }>;
}

/**
 * `versionOf`: how many times the file on disk was told to have changed; a header read of an earlier one is read again.
 * `retried`: called once a header that could not be read may be read again (its pause is over): the screen reads it then.
 */
export function createHeaderProbe(versionOf: (path: string) => number = () => 0, now: () => number = () => Date.now(), retried?: () => void): HeaderProbe {
    // A header is of the file alone: which of its channels are calibrated the host tells with each change (calibrated).
    const version = (path: string): AnswerVersion => ({ fileVersion: String(versionOf(path)), calibration: '' });
    // Each file's header as read: its channels (or why it could not be read; read again once the store's pause is over) and its length.
    const channelAnswers = createLatestAnswers<number>(now, retried);
    const infoAnswers = createLatestAnswers<HeaderInfo>();
    const channels = channelAnswers.view, errors = channelAnswers.failures;
    let running: { requestId: string; done: number; total: number; asked: ReadonlyMap<string, AnswerVersion> } | null = null;
    return {
        channels, errors, info: infoAnswers.view,
        progress: () => (running ? { done: running.done, total: running.total } : null),
        start(paths, nextId) {
            const pending = paths.filter(path => channelAnswers.wanted(path, version(path)));
            if (!pending.length) return null;
            const requestId = nextId();
            // Each answer is of the version asked for, not the one there is when it comes.
            running = { requestId, done: 0, total: pending.length, asked: new Map(pending.map(path => [path, version(path)])) };
            return { type: 'entry-probe', requestId, filePaths: pending };
        },
        cancel() {
            if (!running) return false;
            running = null;
            return true;
        },
        take(header) {
            if (!running || header.requestId !== running.requestId) return 'stale';
            if (header.type === 'entry-probe-done') { running = null; return 'done'; }
            running.done++;
            const under = { version: running.asked.get(header.filePath) };
            const { durationS, sampleRate, calibrated } = header;
            if (durationS !== undefined || sampleRate !== undefined || calibrated !== undefined) {
                infoAnswers.set(header.filePath, { ...(durationS !== undefined ? { durationS } : {}), ...(sampleRate !== undefined ? { sampleRate } : {}), ...(calibrated !== undefined ? { calibrated } : {}) }, under);
            }
            if (header.channels) channelAnswers.set(header.filePath, header.channels, under);
            else if (header.error) channelAnswers.fail(header.filePath, header.error, under);
            return 'result';
        },
        clear() {
            channelAnswers.clear(); infoAnswers.clear();
            running = null;
        },
        calibrated(path, calibrated) { infoAnswers.set(path, { ...infoAnswers.view.get(path), calibrated }, infoAnswers.under(path)); },
        calibrations: paths => [...new Set(paths)].map(path => ({ path, channels: infoAnswers.view.get(path)?.calibrated ?? null })),
    };
}
