import type { UiStrings } from '../../../shared/i18n/strings';
import type { RecordingOp, RecordingRequestMessage, RecordingResultMessage, RecordingValues } from '../../../shared/protocol/recordingMessages';
import { clockText } from '../../../shared/utils/recordingFile';
import { RecordingRefused, type Capture, type RecordingBudget, type RecordingInput, type RecordingPort } from './recordingSession';

/**
 * The VS Code version's microphone, behind the shared recording session (recordingSession.ts). VS Code gives its
 * webview no microphone, so each step goes to the extension (recordingHost.ts), which records through the Python
 * backend and saves the take into the opened folder. This port only asks and relays; the bar and every rule of a
 * take live in the session, as in the browser version (browserCapture.ts).
 */

/** How often the bar's clock and meter ask what has arrived. */
const STATUS_MS = 100;

export interface PanelCaptureDeps {
    window: Pick<Window, 'setTimeout' | 'clearTimeout'>;
    strings: UiStrings;
    post: (message: RecordingRequestMessage) => void;
    announce: (text: string) => void;
}

export interface PanelCapture extends RecordingPort {
    /** Hands the port a reply from the extension. */
    receive(message: RecordingResultMessage): void;
}

export function createPanelCapture(deps: PanelCaptureDeps): PanelCapture {
    const { window, strings, announce } = deps;
    const waiting = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
    let asked = 0;

    function ask<K extends RecordingOp>(op: K, fields: Omit<RecordingRequestMessage, 'type' | 'requestId' | 'op'> = {}): Promise<RecordingValues[K]> {
        const requestId = `recording-${++asked}`;
        return new Promise<RecordingValues[K]>((resolve, reject) => {
            waiting.set(requestId, { resolve: value => resolve(value as RecordingValues[K]), reject });
            deps.post({ type: 'recording', requestId, op, ...fields });
        });
    }

    return {
        receive(message): void {
            const pending = waiting.get(message.requestId);
            if (!pending) return;
            waiting.delete(message.requestId);
            // The extension words its failures for the person (a missing package, a file that could not be written).
            if ('error' in message) pending.reject(new RecordingRefused(message.error));
            else pending.resolve(message.value);
        },
        unavailable: () => undefined,
        budget: (): Promise<RecordingBudget> => ask('budget'),
        inputs: async (): Promise<RecordingInput[]> => (await ask('inputs')).inputs,
        async open(inputId, progress, ended): Promise<Capture> {
            const opened = await ask('open', inputId ? { inputId } : {});
            let polling = true;
            let interrupted = false;
            let timer: number | undefined;
            const poll = (): void => {
                timer = window.setTimeout(() => {
                    void ask('status').then(status => {
                        if (!polling) return;
                        progress({ frames: status.frames, channels: status.channels, peakDbfs: status.peakDbfs ?? -Infinity, channelPeaksDbfs: (status.channelPeaksDbfs ?? []).map(peak => peak ?? -Infinity) });
                        poll();
                    }, () => {
                        // The Python process of the take is gone, or cannot write it any more: what reached the disk is kept.
                        if (!polling) return;
                        interrupted = true;
                        ended?.();
                    });
                }, STATUS_MS);
            };
            const stopPolling = (): void => { polling = false; if (timer !== undefined) window.clearTimeout(timer); };
            poll();
            return {
                rate: opened.rate,
                inputId: opened.inputId,
                processed: false,
                async keep({ maxFrames, name, limitReached }): Promise<number> {
                    stopPolling();
                    const kept = await ask('keep', { name, maxFrames, limitReached });
                    if (kept.seconds > 0) {
                        announce((kept.cut ? strings.recordingCut.replace('{reason}', kept.cut) : interrupted ? strings.recordingInterrupted : '') + (limitReached ? strings.recordingLimitReachedFile : '')
                            + strings.recordingSaved.replace('{name}', name).replace('{time}', clockText(kept.seconds)).replace('{path}', kept.path ?? name)
                            + (kept.gaps ? strings.recordingGaps.replace('{count}', String(kept.gaps)) : ''));
                    }
                    return kept.seconds;
                },
                discard(): void {
                    stopPolling();
                    void ask('discard').catch(() => undefined);
                },
                // The strip under the bar: the backend keeps the take's newest seconds as answers to draw (#874).
                live: () => ask('live'),
            };
        },
    };
}
