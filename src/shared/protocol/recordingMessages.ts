/**
 * Recording in the VS Code version, between the webview's recording session (recordingSession.ts, through
 * panelCapture.ts) and the extension (recordingHost.ts), which records through the Python backend: the webview is
 * given no microphone there. One request names the step of a take; the reply carries what that step returns.
 */
import type { RecordLiveResult } from './generated/backendProtocolSchema';

export type RecordingOp = 'budget' | 'inputs' | 'open' | 'status' | 'live' | 'keep' | 'discard';

export interface RecordingRequestMessage {
    type: 'recording';
    requestId: string;
    op: RecordingOp;
    /** open: the input chosen last, or none for the default input. */
    inputId?: string;
    /** keep: the file's name, the frames it may hold and whether the take stopped at that limit. */
    name?: string;
    maxFrames?: number;
    limitReached?: boolean;
}

/** What each step returns (the reply's `value`). */
export interface RecordingValues {
    budget: { maxBytes: number; maxSampleRateHz?: number; refused?: string };
    inputs: { inputs: Array<{ id: string; label: string }> };
    open: { rate: number; channels: number; inputId: string };
    status: { frames: number; channels: number; peakDbfs: number | null; channelPeaksDbfs?: Array<number | null> };
    /** The take's newest seconds as kept answers (their keys), for the strip under the bar (#874). */
    live: RecordLiveResult;
    /** seconds 0: nothing arrived, so no file was written. cut: why the take ends early (its temporary file was full). */
    keep: { seconds: number; path?: string; gaps?: number; cut?: string };
    discard: Record<string, never>;
}

/** A step's reply: its value, or why it failed, worded for the person. */
export type RecordingResultMessage =
    | { type: 'recording-result'; requestId: string; value: RecordingValues[RecordingOp] }
    | { type: 'recording-result'; requestId: string; error: string };

const OPS: readonly RecordingOp[] = ['budget', 'inputs', 'open', 'status', 'live', 'keep', 'discard'];
const SAFE_NAME = /^(?!\.{1,2}$)[^\\/:*?"<>|\u0000-\u001f]+\.wav$/u;

export function isRecordingRequestMessage(value: unknown): value is RecordingRequestMessage {
    if (!value || typeof value !== 'object') return false;
    const message = value as Record<string, unknown>;
    if (message['type'] !== 'recording' || typeof message['requestId'] !== 'string' || !OPS.includes(message['op'] as RecordingOp)) return false;
    if (message['inputId'] !== undefined && typeof message['inputId'] !== 'string') return false;
    if (message['op'] !== 'keep') return true;
    // The name becomes a file in the opened folder: one plain .wav name, never a path.
    return typeof message['name'] === 'string' && SAFE_NAME.test(message['name'])
        && typeof message['maxFrames'] === 'number' && Number.isInteger(message['maxFrames']) && message['maxFrames'] >= 0
        && typeof message['limitReached'] === 'boolean';
}
