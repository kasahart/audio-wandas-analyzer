/**
 * A recording's tile picture (python-backend/services/tile_answers.py), between the webview's tile view of the
 * folder table and the extension (tileHost.ts). The webview names a recording the panel lists, the channel to show
 * and how the frequency axis is drawn; the extension adds what the webview may not decide: the recording's
 * calibration and the STFT settings (⚙). The reply carries the backend's own answer: keys of the kept picture, no
 * value. A recording need not be a track.
 */
import type { TileAnswersResult, TileBuildStatus, TilePlanResult } from './generated/backendProtocolSchema';

export interface TileRequestMessage {
    type: 'tile';
    requestId: string;
    /** The recording, by its path as the panel lists it. */
    file: string;
    /** The channel the tile shows, from 0 (the first when absent). */
    channel?: number;
    scale: 'log' | 'linear';
}

/**
 * A tile's reply: the backend's answer, or why there is none, worded for the person. With the answer, where the host
 * can say it, the address the webview plays the recording from (the same a track's sound has; '' where the webview
 * cannot play this kind of file): a tile is listened to without making the recording a track. A listed recording
 * whose picture failed still has its address: it can be listened to without one.
 */
export type TileResultMessage =
    | { type: 'tile-result'; requestId: string; value: TileAnswersResult; audio?: string }
    /** `lasting`: asking again fails the same way (over a memory budget) until what the picture is made from changes. */
    | { type: 'tile-result'; requestId: string; error: string; lasting?: true; audio?: string };

export function isTileRequestMessage(value: unknown): value is TileRequestMessage {
    if (!value || typeof value !== 'object') return false;
    const message = value as Record<string, unknown>;
    const channel = message['channel'];
    return message['type'] === 'tile' && typeof message['requestId'] === 'string' && typeof message['file'] === 'string'
        && (channel === undefined || (Number.isInteger(channel) && (channel as number) >= 0))
        && (message['scale'] === 'log' || message['scale'] === 'linear');
}

/**
 * A step of making the rest of the folder's tile pictures (python-backend/services/tile_builds.py), between the tile
 * view and the extension. `plan` counts the tiles named (each a listed recording and its channel) that have no
 * picture on disk; `start` makes those; `status` and `stop` follow and end the making this panel started. The
 * extension adds the calibration, the STFT settings and the folder's file of pictures, as for a tile.
 */
export type TileBuildOp = 'plan' | 'start' | 'status' | 'stop';

export interface TileBuildRequestMessage {
    type: 'tile-build';
    requestId: string;
    op: TileBuildOp;
    /** `plan` and `start`: the tiles of the view (by their recording's path as the panel lists it, and channel). */
    tiles?: Array<{ file: string; channel: number }>;
    scale?: 'log' | 'linear';
}

/** What each step returns (the reply's `value`). */
export interface TileBuildValues {
    plan: TilePlanResult;
    start: TileBuildStatus;
    /** The making running (or the last one); no `build` when none was started in this panel. */
    status: { build?: TileBuildStatus };
    stop: { build?: TileBuildStatus };
}

export type TileBuildResultMessage =
    | { type: 'tile-build-result'; requestId: string; value: TileBuildValues[TileBuildOp] }
    | { type: 'tile-build-result'; requestId: string; error: string };

const BUILD_OPS: readonly TileBuildOp[] = ['plan', 'start', 'status', 'stop'];

export function isTileBuildRequestMessage(value: unknown): value is TileBuildRequestMessage {
    if (!value || typeof value !== 'object') return false;
    const message = value as Record<string, unknown>;
    const op = message['op'] as TileBuildOp;
    const tiles = message['tiles'];
    const scale = message['scale'];
    const named = op === 'plan' || op === 'start';
    return message['type'] === 'tile-build' && typeof message['requestId'] === 'string' && BUILD_OPS.includes(op)
        && (named
            ? Array.isArray(tiles) && tiles.every(tile => !!tile && typeof tile === 'object'
                && typeof (tile as Record<string, unknown>)['file'] === 'string'
                && Number.isInteger((tile as Record<string, unknown>)['channel']) && ((tile as Record<string, number>)['channel'] ?? -1) >= 0)
                && (scale === 'log' || scale === 'linear')
            : tiles === undefined);
}
