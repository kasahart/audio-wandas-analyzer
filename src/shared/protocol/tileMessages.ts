/**
 * A recording's tile picture (python-backend/services/tile_answers.py), between the webview's tile view of the
 * folder table and the extension (tileHost.ts). The webview names a recording the panel lists, the channel to show
 * and how the frequency axis is drawn; the extension adds what the webview may not decide: the recording's
 * calibration and the STFT settings (⚙). The reply carries the backend's own answer: keys of the kept picture, no
 * value. A recording need not be a track.
 */
import type { TileAnswersResult } from './generated/backendProtocolSchema';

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
    | { type: 'tile-result'; requestId: string; error: string; audio?: string };

export function isTileRequestMessage(value: unknown): value is TileRequestMessage {
    if (!value || typeof value !== 'object') return false;
    const message = value as Record<string, unknown>;
    const channel = message['channel'];
    return message['type'] === 'tile' && typeof message['requestId'] === 'string' && typeof message['file'] === 'string'
        && (channel === undefined || (Number.isInteger(channel) && (channel as number) >= 0))
        && (message['scale'] === 'log' || message['scale'] === 'linear');
}
