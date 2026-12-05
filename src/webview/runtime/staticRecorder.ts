import type { UiStrings } from '../../shared/i18n/strings';
import { blockPeakDbfs, clockText, floatWavBytes, maxFrames, recordingFileName } from './recordingWav';

/**
 * The Web version's recording from a microphone: the "● Record" button opens a bar across the top of the page with
 * the time, the input, a peak meter, "Stop and add" and "Cancel". Stopping turns the samples into a WAV file that the
 * host adds like a file the person opened (and downloads, so the take is kept). VS Code's webview is never given the
 * microphone, so this is the browser host's part only.
 *
 * The browser's call-oriented processing (echo and noise removal, automatic gain) is turned off: it would change
 * the very sound being analysed. The samples are taken at the device's own rate, as the browser delivers them
 * (32-bit float), by an AudioWorklet (browser/recorder.worklet.js) so a busy page drops none.
 */

/** Where the worklet is served beside the page (scripts/build-browser.js copies it). */
export const RECORDER_WORKLET_URL = './recorder.worklet.js';
/** The input chosen last, kept for the next recording. */
export const RECORDING_INPUT_KEY = 'audioWandasAnalyzer.recordingInput';
/** How long the meter keeps showing a peak before it falls back to the newer blocks' level. */
const PEAK_HOLD_MS = 600;

export interface FinishedRecording {
    file: File;
    seconds: number;
    /** The recording stopped by itself at the browser version's file limit. */
    limitReached: boolean;
}

export interface RecordingBudget {
    maxBytes: number;
    maxSampleRateHz?: number;
    /** Set when the session is full: said instead of opening the microphone. */
    refused?: string;
}

export interface StaticRecorderDeps {
    window: Window;
    document: Document;
    strings: UiStrings;
    /**
     * What one more take may be (browser_service.py's limits, through the Worker): the bytes it may reach (one file's
     * limit, or what the session has left), the highest sample rate read, or why no take can be added at all.
     */
    budget: () => Promise<RecordingBudget>;
    announce: (text: string) => void;
    finished: (recording: FinishedRecording) => void;
    readSaved: (key: string) => unknown;
    save: (key: string, value: unknown) => void;
}

export interface StaticRecorder {
    /** Opens the bar and starts recording; does nothing while a recording is open. */
    start: () => void;
    readonly active: boolean;
}

interface Capture {
    stream: MediaStream;
    context: AudioContext;
    node: AudioWorkletNode;
    rate: number;
    chunks: Float32Array[][];
    frames: number;
    /** The browser version's file limit in bytes; with `channels`, how many frames fit (`limit`). */
    maxBytes: number;
    /** Known once the first block arrives (the browser does not always say beforehand); 0 until then. */
    channels: number;
    limit: number;
    processed: boolean;
}

type MicrophoneError = 'denied' | 'no-device' | 'insecure';

/** A take the browser version could not add, said as it is (the session's limit, the input's rate). */
class RecordingRefused extends Error {}

/** The bar's own parts: built once, shown while a recording is open. */
function createBar(document: Document, strings: UiStrings) {
    const bar = document.createElement('div');
    bar.setAttribute('data-recording-bar', '');
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', strings.btnRecord);
    bar.style.cssText = 'position:fixed;top:0;left:0;right:0;z-index:65;display:none;flex-wrap:wrap;align-items:center;gap:6px 14px;'
        + 'padding:6px 12px;background:#2a1d1d;border-bottom:1px solid #5a2a2a;color:var(--text);font-family:var(--font-ui);font-size:13px';
    const time = document.createElement('span');
    time.setAttribute('data-recording-time', '');
    time.setAttribute('aria-live', 'off');
    time.style.cssText = 'color:#e5534b;font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap';
    const inputLabel = document.createElement('label');
    inputLabel.style.cssText = 'display:flex;align-items:center;gap:6px;white-space:nowrap';
    const input = document.createElement('select');
    input.setAttribute('data-recording-input', '');
    input.className = 'tb-btn';
    input.style.cssText = 'max-width:260px';
    inputLabel.append(strings.recordingInput, input);
    const format = document.createElement('span');
    format.setAttribute('data-recording-format', '');
    format.style.cssText = 'color:var(--muted)';
    const meter = document.createElement('span');
    meter.style.cssText = 'display:flex;align-items:center;gap:6px;white-space:nowrap';
    const meterTrack = document.createElement('span');
    meterTrack.style.cssText = 'display:inline-block;width:140px;height:8px;background:#333;border-radius:2px;overflow:hidden';
    const meterFill = document.createElement('span');
    meterFill.style.cssText = 'display:block;height:100%;width:0;background:linear-gradient(90deg,#3fb950 70%,#d29922 85%,#e5534b)';
    meterTrack.append(meterFill);
    const peak = document.createElement('span');
    peak.setAttribute('data-recording-peak', '');
    peak.style.cssText = 'font-family:var(--font-mono, monospace);min-width:7ch';
    meter.append(strings.recordingLevel, meterTrack, peak);
    const stop = document.createElement('button');
    stop.className = 'tb-btn';
    stop.setAttribute('data-action', 'recording-stop');
    stop.textContent = strings.recordingStop;
    const cancel = document.createElement('button');
    cancel.className = 'tb-btn';
    cancel.setAttribute('data-action', 'recording-cancel');
    cancel.textContent = strings.recordingCancel;
    bar.append(time, inputLabel, format, meter, stop, cancel);
    return { bar, time, input, format, meterFill, peak, stop, cancel };
}

export function createStaticRecorder(deps: StaticRecorderDeps): StaticRecorder {
    const { window, document, strings, announce } = deps;
    const parts = createBar(document, strings);
    document.body.append(parts.bar);
    let capture: Capture | undefined;
    /** Advanced by every open, stop and cancel, so an open that finishes after the person moved on is closed again. */
    let session = 0;
    let open = false;
    let started = new Date();
    let finishing = false;
    let peakHeld = -Infinity;
    let peakAt = 0;

    function showLevel(db: number): void {
        const now = window.performance?.now?.() ?? Date.now();
        if (db >= peakHeld || now - peakAt > PEAK_HOLD_MS) { peakHeld = db; peakAt = now; }
        // The meter spans −60 to 0 dBFS; the number is the held peak.
        const fraction = Number.isFinite(peakHeld) ? Math.max(0, Math.min(1, (peakHeld + 60) / 60)) : 0;
        parts.meterFill.style.width = `${(fraction * 100).toFixed(1)}%`;
        parts.peak.textContent = Number.isFinite(peakHeld) ? `${peakHeld.toFixed(1)} dBFS` : '−∞ dBFS';
    }

    function showTime(): void {
        if (!capture) { parts.time.textContent = strings.recordingStarting; return; }
        const longest = maxFrames(capture.maxBytes, capture.channels || 1);
        parts.time.textContent = strings.recordingLive
            .replace('{time}', clockText(capture.frames / capture.rate))
            .replace('{max}', clockText(longest / capture.rate));
    }

    function release(target: Capture | undefined): void {
        if (!target) return;
        target.node.port.onmessage = null;
        try { target.node.disconnect(); } catch { /* already disconnected */ }
        target.stream.getTracks().forEach(track => track.stop());
        void target.context.close().catch(() => undefined);
    }

    function close(): void {
        session++;
        release(capture);
        capture = undefined;
        open = false;
        parts.bar.style.display = 'none';
    }

    function errorKind(error: unknown): MicrophoneError | undefined {
        const name = (error as { name?: string } | null)?.name;
        if (name === 'NotAllowedError' || name === 'SecurityError') return 'denied';
        if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'no-device';
        return undefined;
    }

    function fail(error: unknown): void {
        close();
        if (error instanceof RecordingRefused) { announce(error.message); return; }
        const kind = errorKind(error);
        announce(kind === 'denied' ? strings.recordingDenied
            : kind === 'no-device' ? strings.recordingNoDevice
                : strings.recordingFailed.replace('{error}', () => (error instanceof Error ? error.message : String(error))));
    }

    async function listInputs(chosen: string | undefined): Promise<void> {
        const devices = await window.navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]);
        const inputs = devices.filter(device => device.kind === 'audioinput');
        parts.input.replaceChildren(...inputs.map((device, index) => {
            const option = document.createElement('option');
            option.value = device.deviceId;
            option.textContent = device.label || `${strings.recordingInput} ${index + 1}`;
            option.selected = device.deviceId === chosen;
            return option;
        }));
        parts.input.disabled = inputs.length < 2;
    }

    async function getStream(deviceId: string | undefined): Promise<MediaStream> {
        const audio = (id?: string): MediaTrackConstraints => ({
            ...(id ? { deviceId: { exact: id } } : {}),
            echoCancellation: false, noiseSuppression: false, autoGainControl: false,
            channelCount: { ideal: 2 },
        });
        try {
            return await window.navigator.mediaDevices.getUserMedia({ audio: audio(deviceId) });
        } catch (error) {
            // The input chosen last time is gone (unplugged): the browser's default input instead.
            if (deviceId && errorKind(error) === 'no-device') return window.navigator.mediaDevices.getUserMedia({ audio: audio() });
            throw error;
        }
    }

    /** Opens the input and starts taking samples; a newer open, stop or cancel discards this one. */
    async function begin(deviceId: string | undefined): Promise<void> {
        const mine = ++session;
        release(capture);
        capture = undefined;
        peakHeld = -Infinity;
        showTime(); showLevel(-Infinity);
        parts.format.textContent = '';
        // Asked before the microphone opens: a budget that fails or refuses leaves nothing open.
        const budget = await deps.budget();
        if (mine !== session) return;
        if (budget.refused) throw new RecordingRefused(budget.refused);
        const stream = await getStream(deviceId);
        if (mine !== session) { stream.getTracks().forEach(track => track.stop()); return; }
        const [track] = stream.getAudioTracks();
        const settings = track?.getSettings?.() ?? {};
        const Context = (window as unknown as { AudioContext: typeof AudioContext }).AudioContext;
        // The context runs at the input's rate, so the browser resamples nothing (Firefox cannot mix two rates at all).
        let context: AudioContext;
        try { context = new Context(settings.sampleRate ? { sampleRate: settings.sampleRate } : undefined); } catch { context = new Context(); }
        const opened = { stream, context } as Capture;
        try {
            await context.audioWorklet.addModule(new URL(RECORDER_WORKLET_URL, document.baseURI).href);
            await context.resume();
        } catch (error) { stream.getTracks().forEach(item => item.stop()); void context.close().catch(() => undefined); throw error; }
        if (mine !== session) { stream.getTracks().forEach(item => item.stop()); void context.close().catch(() => undefined); return; }
        const Node = (window as unknown as { AudioWorkletNode: typeof AudioWorkletNode }).AudioWorkletNode;
        // An input faster than the browser version reads (a 192 kHz interface) would record a take it cannot open.
        if (budget.maxSampleRateHz && context.sampleRate > budget.maxSampleRateHz) {
            stream.getTracks().forEach(item => item.stop()); void context.close().catch(() => undefined);
            throw new RecordingRefused(strings.recordingRateTooHigh.replace('{rate}', String(context.sampleRate)).replace('{max}', String(budget.maxSampleRateHz)));
        }
        const node = new Node(context, 'awa-recorder');
        const maxBytes = budget.maxBytes;
        const processed = settings.echoCancellation === true || settings.noiseSuppression === true || settings.autoGainControl === true;
        Object.assign(opened, { node, rate: context.sampleRate, chunks: [], frames: 0, maxBytes, channels: 0, limit: Infinity, processed });
        capture = opened;
        node.port.onmessage = (event: MessageEvent<{ channels?: Float32Array[] }>) => {
            const block = event.data.channels;
            if (!block || capture !== opened) return;
            if (!opened.channels) {
                opened.channels = Math.min(2, block.length);
                opened.limit = maxFrames(opened.maxBytes, opened.channels);
                showFormat(opened);
            }
            opened.chunks.push(block);
            opened.frames += block[0].length;
            showLevel(blockPeakDbfs(block));
            showTime();
            if (opened.frames >= opened.limit) void stop(true);
        };
        // The worklet runs only while its output is pulled: through a silent gain, so nothing is heard.
        const silent = context.createGain();
        silent.gain.value = 0;
        context.createMediaStreamSource(stream).connect(node);
        node.connect(silent).connect(context.destination);
        started = new Date();
        showTime();
        await listInputs(settings.deviceId);
        if (settings.deviceId) deps.save(RECORDING_INPUT_KEY, settings.deviceId);
    }

    /** The rate, the channels and whether the browser kept its call processing on (shown in amber: it changes the sound). */
    function showFormat(target: Capture): void {
        parts.format.textContent = (target.processed ? strings.recordingProcessed : strings.recordingRaw)
            .replace('{rate}', String(target.rate)).replace('{channels}', String(target.channels));
        parts.format.style.color = target.processed ? '#d29922' : 'var(--muted)';
    }

    /** The samples taken so far, in one array per channel, cut at the file limit. */
    function collect(target: Capture): Float32Array[] {
        const frames = Math.min(target.frames, target.limit);
        const count = target.channels;
        const out = Array.from({ length: count }, () => new Float32Array(frames));
        let at = 0;
        for (const chunk of target.chunks) {
            if (at >= frames) break;
            const take = Math.min(chunk[0].length, frames - at);
            for (let c = 0; c < count; c++) out[c].set((chunk[c] ?? chunk[0]).subarray(0, take), at);
            at += take;
        }
        return out;
    }

    /** While a take is being finished: Stop, Cancel and the input wait, so a take is never both kept and cancelled. */
    function setFinishing(value: boolean): void {
        finishing = value;
        parts.stop.disabled = value; parts.cancel.disabled = value; parts.input.disabled = value || parts.input.options.length < 2;
    }

    /** Ends a take: the worklet sends what it still holds before it answers, so the last samples are kept. */
    async function finishTake(target: Capture, limitReached: boolean): Promise<void> {
        const takeStarted = started;
        await new Promise<void>(resolve => {
            const timer = window.setTimeout(resolve, 1000);
            target.node.port.onmessage = (event: MessageEvent<{ channels?: Float32Array[]; done?: boolean }>) => {
                const block = event.data.channels;
                if (block) {
                    if (!target.channels) { target.channels = Math.min(2, block.length); target.limit = maxFrames(target.maxBytes, target.channels); }
                    target.chunks.push(block); target.frames += block[0].length;
                }
                if (event.data.done) { window.clearTimeout(timer); resolve(); }
            };
            target.node.port.postMessage('stop');
        });
        release(target);
        const channels = collect(target);
        if (!channels.length || !channels[0].length) { announce(strings.recordingEmpty); return; }
        const bytes = floatWavBytes(channels, target.rate);
        const file = new File([bytes as Uint8Array<ArrayBuffer>], recordingFileName(takeStarted), { type: 'audio/wav' });
        deps.finished({ file, seconds: channels[0].length / target.rate, limitReached });
    }

    async function stop(limitReached = false): Promise<void> {
        if (finishing) return;
        const target = capture;
        if (!target) { close(); return; }
        capture = undefined;
        session++;
        setFinishing(true);
        try { await finishTake(target, limitReached); } finally {
            setFinishing(false);
            open = false;
            parts.bar.style.display = 'none';
        }
    }

    /**
     * Another input: a take already under way is kept (added and downloaded as on Stop), then recording goes on from
     * the new input as a new take. Nothing recorded is dropped by a change of input.
     */
    async function switchInput(deviceId: string): Promise<void> {
        if (finishing) return;
        const target = capture;
        if (target && target.frames > 0) {
            capture = undefined;
            session++;
            setFinishing(true);
            try { await finishTake(target, false); } finally { setFinishing(false); }
            if (!open) return;
        }
        await begin(deviceId);
    }

    parts.stop.onclick = () => { void stop(); };
    parts.cancel.onclick = () => { if (finishing) return; close(); announce(strings.recordingCancelled); };
    parts.input.onchange = () => { void switchInput(parts.input.value).catch(fail); };

    return {
        get active() { return open; },
        start(): void {
            if (open) return;
            const media = window.navigator.mediaDevices;
            if (!window.isSecureContext || typeof media?.getUserMedia !== 'function') { announce(strings.recordingInsecure); return; }
            open = true;
            parts.bar.style.display = 'flex';
            parts.stop.focus();
            const saved = deps.readSaved(RECORDING_INPUT_KEY);
            void begin(typeof saved === 'string' && saved ? saved : undefined).catch(fail);
        },
    };
}
