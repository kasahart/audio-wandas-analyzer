import { createHash } from 'crypto';
import * as path from 'path';
import type { AnalysisClient } from '../shared/analysis/analysisClient';
import type { CalibrationProfile } from '../shared/analysis/analysisTypes';
import { AUDIO_HEAD_BYTES, channelsFromHeader } from '../shared/analysis/audioHeader';
import { isMetadataCandidate } from '../shared/analysis/entryMetadata';
import { backendErrorCode } from '../shared/protocol/backendProtocol';
import type { SummaryRequestMessage, SummaryValues } from '../shared/protocol/summaryMessages';

/**
 * The VS Code version's side of the summary table (python-backend/services/summary_index.py): the trend view asks
 * for a step, and this names what the webview may not — the folder the panel lists, its recordings, the file the
 * table is kept in and each recording's calibration — and asks the backend.
 *
 * Nothing is read from a recording unless the person starts an update: `plan` only counts, `trend` only reads the
 * table.
 */
export interface SummaryHostDeps {
    backend: Pick<AnalysisClient, 'summary'>;
    /** The folder the panel lists, if it lists one. */
    folder(): string | undefined;
    /** Every file the panel lists (absolute paths). */
    files(): string[];
    /** The first `length` bytes of a listed file. */
    readHead(filePath: string, length: number): Promise<Uint8Array>;
    /** Lists the folder again: recordings put into it after it was opened join the panel's list (none is taken off it). */
    relist(): Promise<void>;
    /** Where summary tables are kept (the workspace's storage), made if it is not there; none when there is no storage. */
    storage(): Promise<string | undefined>;
    /** A recording's calibration as Tracks keeps it. */
    calibration(filePath: string): CalibrationProfile | undefined;
    /** Why there is no table to ask: no folder is open, or nowhere to keep one. */
    words(): { noFolder: string; noStorage: string };
}

/** A folder's table file: named by the folder's path, so two folders never share one and a folder finds its own again. */
export function summaryIndexName(folder: string): string {
    return `${createHash('sha256').update(path.resolve(folder)).digest('hex').slice(0, 24)}.sqlite`;
}

/** A recording's name below the folder as the table spells it ("a/b.wav"), or none when it is not below it. */
export function nameBelow(folder: string, filePath: string): string | undefined {
    const relative = path.relative(folder, filePath);
    // Outside: the folder itself, "..", "../x" (never a recording named "..2026.wav"), or another drive.
    if (!relative || relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) return undefined;
    return relative.split(path.sep).join('/');
}

export class SummaryHost {
    /** The update started last in this panel: its id names it in `status` and `stop`. */
    private buildId: string | undefined;
    /** Whether each CSV is a recording, by its first rows as they were when an update was last planned or started. */
    private csvs = new Map<string, boolean>();

    constructor(private readonly deps: SummaryHostDeps) {}

    async handle(message: SummaryRequestMessage): Promise<SummaryValues[SummaryRequestMessage['op']]> {
        const { backend } = this.deps;
        switch (message.op) {
            // What an update would read is of the folder as it is now, not as it was when it was opened.
            case 'plan': await this.relist(); return backend.summary('summary-plan', await this.target());
            case 'start': {
                await this.relist();
                const started = await backend.summary('summary-start', await this.target());
                this.buildId = started.buildId;
                return started;
            }
            case 'status': return this.ofUpdate('summary-status');
            case 'stop': return this.ofUpdate('summary-stop');
            case 'trend': {
                // The folder as it is listed now: a recording that left it stays in the table, but is not drawn (and
                // so never drawn without its calibration, which is only looked up for a listed recording).
                // `only` (the folder table's filters) narrows the listed recordings; it never adds one.
                const { indexPath, root } = await this.target();
                const only = message.only ? new Map(message.only.map((item) => [item.file, item.channels])) : null;
                const listed = (await this.recordings()).filter((filePath) => !only || only.has(filePath));
                const files = listed.flatMap((filePath) => nameBelow(root, filePath) ?? []);
                const channels = listed.flatMap((filePath) => {
                    const name = nameBelow(root, filePath);
                    const of = only?.get(filePath);
                    return name && of ? [{ path: name, channels: of }] : [];
                });
                const calibrations = listed.flatMap((filePath) => {
                    const name = nameBelow(root, filePath);
                    const profile = this.deps.calibration(filePath);
                    return name && profile ? [{ path: name, profile }] : [];
                });
                return backend.summary('summary-trend', { indexPath, files, ...(channels.length ? { channels } : {}), calibrations });
            }
        }
    }

    /** How the update is; nothing when a new Python, started after the update's own ended, knows of none (#1383). */
    private async ofUpdate(command: 'summary-status' | 'summary-stop'): Promise<SummaryValues['status']> {
        const buildId = this.buildId;
        if (!buildId) return {};
        try {
            return { build: await this.deps.backend.summary(command, { buildId }) };
        } catch (error) {
            if (backendErrorCode(error) !== 'input-error') throw error;
            if (this.buildId === buildId) this.buildId = undefined;
            return {};
        }
    }

    /**
     * The panel is closed: the update it started is stopped (the rows already read stay in the table, and the next
     * update reads only the rest). Left running, nothing could ask after it or stop it, and the backend, which runs
     * one update at a time, would refuse every new one until it ended.
     */
    async dispose(): Promise<void> {
        const buildId = this.buildId;
        this.buildId = undefined;
        if (buildId) await this.deps.backend.summary('summary-stop', { buildId });
    }

    private async relist(): Promise<void> {
        await this.deps.relist();
        // (A new one: a request still reading for the listing before it goes on with its own.)
        this.csvs = new Map();
    }

    /** The recordings listed, as the folder's table lists them: a CSV of values beside them is not one of them. */
    private async recordings(): Promise<string[]> {
        const files = this.deps.files(), csvs = this.csvs;
        for (const filePath of files) {
            if (isMetadataCandidate(filePath) && !csvs.has(filePath)) csvs.set(filePath, await this.isRecording(filePath));
        }
        return files.filter((filePath) => csvs.get(filePath) ?? true);
    }

    /** One that cannot be read is no recording here; the folder's table says why. */
    private async isRecording(csv: string): Promise<boolean> {
        try {
            const probe = channelsFromHeader(await this.deps.readHead(csv, AUDIO_HEAD_BYTES), csv);
            return !('table' in probe || 'error' in probe);
        } catch { return false; }
    }

    /** The folder's recordings and its table's file. */
    private async target(): Promise<{ indexPath: string; root: string; files: string[] }> {
        const root = this.deps.folder();
        if (!root) throw new Error(this.deps.words().noFolder);
        const storage = await this.deps.storage();
        if (!storage) throw new Error(this.deps.words().noStorage);
        const files = (await this.recordings()).flatMap((filePath) => nameBelow(root, filePath) ?? []);
        return { indexPath: path.join(storage, summaryIndexName(root)), root, files };
    }
}
