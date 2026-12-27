import type { UiStrings } from '../../../shared/i18n/strings';
import { BROWSER_LIMITS } from '../../../shared/protocol/generated/browserLimits';
import { blockPeakDbfs, channelPeaksDbfs, floatWavBytes } from '../recording/recordingWav';
import { RecordingRefused, type Capture, type LiveSnapshot, type RecordingBudget, type RecordingInput, type RecordingPort } from '../recording/recordingSession';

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
/** The most channels a take keeps: as many as the browser version reads from a file (a multichannel interface's first eight). */
const MAX_CHANNELS = BROWSER_LIMITS.maxChannels ?? 2;
/**
 * How much of a take's newest sound is sent for the strip's picture (s): at least what a snapshot holds
 * (python-backend/services/live_answers.py LIVE_HELD_SECONDS; the Worker keeps the newest that much of it).
 */
export const LIVE_SEND_SECONDS = 12;

/** A take's newest samples for the strip under the bar (#874): channel after channel, `startFrame` frames into it. */
export interface LiveSamples {
    owner: string;
    startFrame: number;
    rate: number;
    channels: number;
    samples: Float32Array;
}

/** The newest `count` frames of `chunks` (blocks of channel arrays, oldest first), channel after channel. */
export function newestSamples(chunks: readonly Float32Array[][], count: number, channels: number): Float32Array {
    const out = new Float32Array(channels * count);
    let at = count;
    for (let index = chunks.length - 1; index >= 0 && at > 0; index--) {
        const chunk = chunks[index];
        const length = chunk[0]?.length ?? 0;
        const part = Math.min(length, at);
        at -= part;
        for (let channel = 0; channel < channels; channel++) out.set((chunk[channel] ?? chunk[0]).subarray(length - part), channel * count + at);
    }
    return out;
}
let takes = 0;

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
    /**
     * The strip's picture of a take's newest seconds, made by wandas in the Worker (browser_service.keep_live_json),
     * and the end of a take (its answers let go). Left out, the strip is not offered.
     */
    live?: (samples: LiveSamples) => Promise<LiveSnapshot>;
    endLive?: (owner: string) => void;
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
            channelCount: { ideal: MAX_CHANNELS },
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
                if (!channels) channels = Math.min(MAX_CHANNELS, block.length);
                chunks.push(block);
                frames += block[0].length;
            };
            try {
                try { context = new Context(settings.sampleRate ? { sampleRate: settings.sampleRate } : undefined); } catch { context = new Context(); }
                await context.audioWorklet.addModule(new URL(RECORDER_WORKLET_URL, document.baseURI).href);
                await context.resume();
                const Node = (window as unknown as { AudioWorkletNode: typeof AudioWorkletNode }).AudioWorkletNode;
                node = new Node(context, 'awa-recorder', { processorOptions: { maxChannels: MAX_CHANNELS } });
                node.port.onmessage = (event: MessageEvent<{ channels?: Float32Array[] }>) => {
                    const block = event.data.channels;
                    if (!block) return;
                    take(block);
                    progress({ frames, channels, peakDbfs: blockPeakDbfs(block.slice(0, MAX_CHANNELS)), channelPeaksDbfs: channelPeaksDbfs(block.slice(0, MAX_CHANNELS)) });
                };
                // The worklet runs only while its output is pulled: through a silent gain, so nothing is heard.
                const silent = context.createGain();
                silent.gain.value = 0;
                context.createMediaStreamSource(stream).connect(node);
                node.connect(silent).connect(context.destination);
            } catch (error) { release(); throw error; }
            const owner = `take-${++takes}`;
            const send = deps.live;
            const stopNode = (): void => {
                deps.endLive?.(owner);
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
                ...(send ? {
                    live: (): Promise<LiveSnapshot> => {
                        const count = Math.min(frames, Math.ceil(LIVE_SEND_SECONDS * rate));
                        const kept = channels || 1;
                        return send({ owner, startFrame: frames - count, rate, channels: kept, samples: newestSamples(chunks, count, kept) });
                    },
                } : {}),
            };
        },
    };
}
