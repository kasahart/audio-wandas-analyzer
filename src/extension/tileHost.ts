import { createHash } from 'crypto';
import * as path from 'path';
import type { AnalysisClient } from '../shared/analysis/analysisClient';
import type { CalibrationProfile, StftOptions } from '../shared/analysis/analysisTypes';
import type { TileAnswersResult } from '../shared/protocol/generated/backendProtocolSchema';
import type { TileRequestMessage } from '../shared/protocol/tileMessages';

/**
 * The VS Code version's side of a tile picture (python-backend/services/tile_answers.py): the folder table's tile
 * view asks for a recording's picture, and this adds what the webview may not decide (the recording's calibration
 * and the STFT settings) and asks the backend. Only a recording the panel lists is read; it need not be a track.
 */
export interface TileHostDeps {
    backend: Pick<AnalysisClient, 'requestTileAnswers'>;
    /** Every recording the panel lists (absolute paths). */
    files(): string[];
    /** A recording's calibration as Tracks keeps it. */
    calibration(filePath: string): CalibrationProfile | undefined;
    /** The STFT settings every figure of the panel is made with (⚙); none: the automatic ones. */
    stftOptions(): StftOptions | undefined;
    /** The folder the panel lists, if it lists one: its tile pictures are kept on disk under its name. */
    folder(): string | undefined;
    /** Where tile pictures are kept (the workspace's storage), made if it is not there; none: kept in memory only. */
    storage(): Promise<string | undefined>;
    /** Why a recording has no tile: the panel does not list it (`{path}`: the path asked). */
    words(): { notListed: string };
}

/**
 * A folder's file of tile pictures (python-backend/services/tile_store.py): named by the folder's path, so two folders
 * never share one and a folder finds its own again.
 */
export function tileStoreName(folder: string): string {
    return `${createHash('sha256').update(path.resolve(folder)).digest('hex').slice(0, 24)}.tiles.sqlite`;
}

export class TileHost {
    constructor(private readonly deps: TileHostDeps) {}

    async handle(message: TileRequestMessage): Promise<TileAnswersResult> {
        const { file } = message;
        if (!this.deps.files().includes(file)) throw new Error(this.deps.words().notListed.replace('{path}', file));
        const storePath = await this.storePath();
        return this.deps.backend.requestTileAnswers(file, {
            scale: message.scale,
            ...(message.channel !== undefined ? { channel: message.channel } : {}),
            stftOptions: this.deps.stftOptions(),
            calibrationProfile: this.deps.calibration(file),
            ...(storePath ? { storePath } : {}),
        });
    }

    /** The listed folder's file of tile pictures; none without a folder or a place to keep it (memory only). */
    private async storePath(): Promise<string | undefined> {
        const folder = this.deps.folder();
        if (!folder) return undefined;
        const storage = await this.deps.storage().catch(() => undefined);
        return storage ? path.join(storage, tileStoreName(folder)) : undefined;
    }
}
