import { createHash } from 'crypto';
import * as path from 'path';
import type { AnalysisClient } from '../shared/analysis/analysisClient';
import type { BackendPayload } from '../shared/protocol/backendProtocol';
import type { CalibrationProfile, StftOptions } from '../shared/analysis/analysisTypes';
import type { TileAnswersResult } from '../shared/protocol/generated/backendProtocolSchema';
import type { TileBuildRequestMessage, TileBuildValues, TileRequestMessage } from '../shared/protocol/tileMessages';

/**
 * The VS Code version's side of a tile picture (python-backend/services/tile_answers.py): the folder table's tile
 * view asks for a recording's picture, and this adds what the webview may not decide (the recording's calibration
 * and the STFT settings) and asks the backend. Only a recording the panel lists is read; it need not be a track.
 */
export interface TileHostDeps {
    backend: Pick<AnalysisClient, 'requestTileAnswers' | 'tileBuild'>;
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
    /**
     * Why a recording has no tile: the panel does not list it (`{path}`: the path asked); why the rest of the tiles
     * cannot be made: no folder is listed or there is nowhere to keep their pictures.
     */
    words(): { notListed: string; noStore: string };
}

/**
 * A folder's file of tile pictures (python-backend/services/tile_store.py): named by the folder's path, so two folders
 * never share one and a folder finds its own again.
 */
export function tileStoreName(folder: string): string {
    return `${createHash('sha256').update(path.resolve(folder)).digest('hex').slice(0, 24)}.tiles.sqlite`;
}

export class TileHost {
    /** The making of the rest started last in this panel: its id names it in `status` and `stop`. */
    private buildId: string | undefined;
    /** The `start` still on its way to Python: a `stop`, `status` or close that comes meanwhile waits for its id. */
    private starting: Promise<unknown> | undefined;
    /** What that making was asked to make (tiles, settings, file): given back only to a start that asks the same. */
    private startedWith: string | undefined;

    constructor(private readonly deps: TileHostDeps) {}

    /**
     * A step of making the rest of the tiles. Only recordings the panel lists are counted or made; each is made with
     * its calibration and the panel's STFT settings, as its tile on screen is, so a picture made here is the one the
     * tile is drawn from.
     */
    async build(message: TileBuildRequestMessage): Promise<TileBuildValues[TileBuildRequestMessage['op']]> {
        const { backend } = this.deps;
        switch (message.op) {
            case 'plan': return backend.tileBuild('tile-plan', await this.planned(message));
            case 'start': {
                const run = (async () => {
                    // A page made afresh (the panel hidden and shown) does not know the making it started: it is
                    // given that making back while it runs, not a refusal that would lose its id.
                    const asked = await this.planned(message);
                    const key = JSON.stringify(asked);
                    const running = this.buildId ? await backend.tileBuild('tile-status', { buildId: this.buildId }).catch(() => undefined) : undefined;
                    if (running?.running && !running.stopped) {
                        if (key === this.startedWith) return running;
                        // Other tiles or settings: the old making's pictures are not these; it is stopped first.
                        await backend.tileBuild('tile-stop', { buildId: running.buildId });
                    }
                    const started = await backend.tileBuild('tile-start', asked);
                    this.buildId = started.buildId;
                    this.startedWith = key;
                    return started;
                })();
                this.starting = run.catch(() => undefined);
                return run;
            }
            case 'status': {
                await this.starting;
                return this.buildId ? { build: await backend.tileBuild('tile-status', { buildId: this.buildId }) } : {};
            }
            case 'stop': {
                // Messages are handled side by side: a stop pressed (or a close) before Python answered the start
                // stops the making that start began, not none or the one before.
                await this.starting;
                return this.buildId ? { build: await backend.tileBuild('tile-stop', { buildId: this.buildId }) } : {};
            }
        }
    }

    /** The panel is closed: the making it started is stopped (the pictures made stay on disk). */
    async dispose(): Promise<void> {
        await this.starting;
        const buildId = this.buildId;
        this.buildId = undefined;
        if (buildId) await this.deps.backend.tileBuild('tile-stop', { buildId });
    }

    private async planned(message: TileBuildRequestMessage): Promise<BackendPayload<'tile-plan'>> {
        const storePath = await this.storePath();
        if (!storePath) throw new Error(this.deps.words().noStore);
        const listed = new Set(this.deps.files());
        const stftOptions = this.deps.stftOptions();
        const tiles = (message.tiles ?? []).filter(tile => listed.has(tile.file)).map(tile => {
            const calibrationProfile = this.deps.calibration(tile.file);
            return { filePath: tile.file, channel: tile.channel, ...(calibrationProfile ? { calibrationProfile } : {}) };
        });
        return { storePath, tiles, scale: message.scale ?? 'linear', ...(stftOptions ? { stftOptions } : {}) };
    }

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
