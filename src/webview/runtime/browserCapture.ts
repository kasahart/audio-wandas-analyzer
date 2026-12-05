import type { UiStrings } from '../../shared/i18n/strings';
import { blockPeakDbfs, floatWavBytes } from './recordingWav';
import { RecordingRefused, type Capture, type RecordingBudget, type RecordingInput, type RecordingPort } from './recordingSession';

/**
 * The browser version's microphone, behind the shared recording session (recordingSession.ts). It only opens an
 * input, reports what arrives and makes the WAV file; the bar and every rule of a take live in the session.
 *
 * The browser's call-oriented processing (echo and noise removal, automatic gain) is turned off: it would change
 * the very sound being analysed. The samples are taken at the device's own rate, as the browser delivers them
 * (32-bit float), by an AudioWorklet (browser/recorder.worklet.js) so a busy page drops none.
 */

/** Where the worklet is served beside the page (scripts/build-browser.js copies it). */
export const RECORDER_WORKLET_URL = './recorder.worklet.js';

export interface BrowserCaptureDeps {
    window: Window;
    document: Document;
    strings: UiStrings;
    /** browser_service.py's limits, through the Worker: see RecordingBudget. */
    budget: () => Promise<RecordingBudget>;
    /**
     * A kept take: the host downloads it (a browser keeps no file otherwise) and adds it like an opened file,
     * settling once it is in the session or turned down (see Capture.keep).
     */
    deliver: (take: { file: File; seconds: number; limitReached: boolean }) => Promise<void>;
}

function errorKind(error: unknown): 'denied' | 'no-device' | undefined {
    const name = (error as { name?: string } | null)?.name;
    if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
    if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'no-device';
    return undefined;
}

export function createBrowserCapture(deps: BrowserCaptureDeps): RecordingPort {
    const { window, document, strings } = deps;
    const media = (): MediaDevices | undefined => window.navigator.mediaDevices;
    /** Only reached after `unavailable()` said the page has getUserMedia. */
    const devices = (): MediaDevices => {
        const found = media();
        if (!found) throw new Error('navigator.mediaDevices is missing');
        return found;
    };

    async function getStream(deviceId: string | undefined): Promise<MediaStream> {
        const audio = (id?: string): MediaTrackConstraints => ({
            ...(id ? { deviceId: { exact: id } } : {}),
            echoCancellation: false, noiseSuppression: false, autoGainControl: false,
            channelCount: { ideal: 2 },
        });
        try {
            return await devices().getUserMedia({ audio: audio(deviceId) });
        } catch (error) {
            // The input chosen last time is gone (unplugged): the browser's default input instead.
            if (deviceId && errorKind(error) === 'no-device') return devices().getUserMedia({ audio: audio() });
            throw error;
        }
    }

    async function openStream(deviceId: string | undefined): Promise<MediaStream> {
        try {
            return await getStream(deviceId);
        } catch (error) {
            const kind = errorKind(error);
            if (kind === 'denied') throw new RecordingRefused(strings.recordingDenied);
            if (kind === 'no-device') throw new RecordingRefused(strings.recordingNoDevice);
            throw error;
        }
    }

    return {
        unavailable: () => (!window.isSecureContext || typeof media()?.getUserMedia !== 'function' ? strings.recordingInsecure : undefined),
        budget: () => deps.budget(),
        async inputs(): Promise<RecordingInput[]> {
            const devices = await media()?.enumerateDevices().catch(() => [] as MediaDeviceInfo[]) ?? [];
            return devices.filter(device => device.kind === 'audioinput').map(device => ({ id: device.deviceId, label: device.label }));
        },
        async open(inputId, progress): Promise<Capture> {
            const stream = await openStream(inputId);
            const [track] = stream.getAudioTracks();
            const settings = track?.getSettings?.() ?? {};
            const Context = (window as unknown as { AudioContext: typeof AudioContext }).AudioContext;
            // The context runs at the input's rate, so the browser resamples nothing (Firefox cannot mix two rates at all).
            let context: AudioContext | undefined;
            const release = (): void => {
                stream.getTracks().forEach(item => item.stop());
                void context?.close().catch(() => undefined);
            };
            const chunks: Float32Array[][] = [];
            let frames = 0;
            let channels = 0;
            let node: AudioWorkletNode;
            const take = (block: Float32Array[]): void => {
                if (!channels) channels = Math.min(2, block.length);
                chunks.push(block);
                frames += block[0].length;
            };
            try {
                try { context = new Context(settings.sampleRate ? { sampleRate: settings.sampleRate } : undefined); } catch { context = new Context(); }
                await context.audioWorklet.addModule(new URL(RECORDER_WORKLET_URL, document.baseURI).href);
                await context.resume();
                const Node = (window as unknown as { AudioWorkletNode: typeof AudioWorkletNode }).AudioWorkletNode;
                node = new Node(context, 'awa-recorder');
                node.port.onmessage = (event: MessageEvent<{ channels?: Float32Array[] }>) => {
                    const block = event.data.channels;
                    if (!block) return;
                    take(block);
                    progress({ frames, channels, peakDbfs: blockPeakDbfs(block) });
                };
                // The worklet runs only while its output is pulled: through a silent gain, so nothing is heard.
                const silent = context.createGain();
                silent.gain.value = 0;
                context.createMediaStreamSource(stream).connect(node);
                node.connect(silent).connect(context.destination);
            } catch (error) { release(); throw error; }
            const stopNode = (): void => {
                node.port.onmessage = null;
                try { node.disconnect(); } catch { /* already disconnected */ }
                release();
            };
            /** The samples taken, one array per channel, cut at `limit` frames. */
            const collect = (limit: number): Float32Array[] => {
                const length = Math.min(frames, limit);
                const out = Array.from({ length: channels }, () => new Float32Array(length));
                let at = 0;
                for (const chunk of chunks) {
                    if (at >= length) break;
                    const part = Math.min(chunk[0].length, length - at);
                    for (let c = 0; c < channels; c++) out[c].set((chunk[c] ?? chunk[0]).subarray(0, part), at);
                    at += part;
                }
                return out;
            };
            const rate = context.sampleRate;
            return {
                rate,
                inputId: settings.deviceId,
                processed: settings.echoCancellation === true || settings.noiseSuppression === true || settings.autoGainControl === true,
                async keep({ maxFrames, name, limitReached }): Promise<number> {
                    // The worklet sends what it still holds before it answers, so the last samples are kept.
                    await new Promise<void>(resolve => {
                        const timer = window.setTimeout(resolve, 1000);
                        node.port.onmessage = (event: MessageEvent<{ channels?: Float32Array[]; done?: boolean }>) => {
                            if (event.data.channels) take(event.data.channels);
                            if (event.data.done) { window.clearTimeout(timer); resolve(); }
                        };
                        node.port.postMessage('stop');
                    });
                    stopNode();
                    const samples = collect(maxFrames);
                    if (!samples.length || !samples[0].length) return 0;
                    const bytes = floatWavBytes(samples, rate);
                    const file = new File([bytes as Uint8Array<ArrayBuffer>], name, { type: 'audio/wav' });
                    const seconds = samples[0].length / rate;
                    await deps.deliver({ file, seconds, limitReached });
                    return seconds;
                },
                discard: stopNode,
            };
        },
    };
}
