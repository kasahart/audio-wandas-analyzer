import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { createBrowserCapture, LIVE_SEND_SECONDS, newestSamples, type BrowserCaptureDeps, type LiveSamples } from '../webview/runtime/web/browserCapture';
import { RecordingRefused } from '../webview/runtime/recording/recordingSession';

const strings = getStrings('en');
const RATE = 48000;

/**
 * The browser's microphone port on a page whose getUserMedia, AudioContext and worklet are stand-ins: what it opens,
 * releases and turns into a file. The real capture is the smoke's (uiSmoke/recording.spec.ts).
 */
function page(options: { getUserMedia?: () => Promise<unknown>; addModule?: () => Promise<void> } & Pick<BrowserCaptureDeps, 'live' | 'endLive'> = {}) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://localhost/' });
    const window = dom.window as unknown as Window & Record<string, unknown>;
    const counts = { opened: 0, stopped: 0, closed: 0 };
    const ports: Array<{ onmessage: ((event: { data: unknown }) => void) | null; postMessage(message: unknown): void }> = [];
    Object.defineProperty(window, 'isSecureContext', { value: true });
    Object.defineProperty(window.navigator, 'mediaDevices', { value: {
        getUserMedia: options.getUserMedia ?? (async () => {
            counts.opened++;
            const track = { getSettings: () => ({ sampleRate: RATE, deviceId: 'mic' }), stop: () => { counts.stopped++; } };
            return { getAudioTracks: () => [track], getTracks: () => [track] };
        }),
        enumerateDevices: async () => [{ kind: 'audioinput', deviceId: 'mic', label: 'Mic' }, { kind: 'videoinput', deviceId: 'cam', label: 'Cam' }],
    } });
    const node = () => ({ connect: (next: unknown) => next, disconnect() {} });
    window.AudioContext = class {
        sampleRate = RATE; destination = {};
        audioWorklet = { addModule: options.addModule ?? (async () => undefined) };
        resume = async () => undefined; close = async () => { counts.closed++; };
        createGain() { return { ...node(), gain: { value: 1 } }; }
        createMediaStreamSource() { return node(); }
    };
    window.AudioWorkletNode = class {
        port = {
            onmessage: null as ((event: { data: unknown }) => void) | null,
            // The worklet answers "stop" with what it still held, then done.
            postMessage(message: unknown) {
                if (message !== 'stop') return;
                queueMicrotask(() => {
                    this.onmessage?.({ data: { channels: [new Float32Array(RATE / 2).fill(0.25), new Float32Array(RATE / 2).fill(-0.25)] } });
                    this.onmessage?.({ data: { done: true } });
                });
            },
        };
        constructor() { ports.push(this.port); }
        connect(next: unknown) { return next; }
        disconnect() {}
    };
    const delivered: Array<{ file: File; seconds: number; limitReached: boolean }> = [];
    /** Set by a test to hold the host's acceptance of a kept take. */
    const accepted: { wait?: Promise<void> } = {};
    const port = createBrowserCapture({
        window, document: dom.window.document, strings,
        budget: async () => ({ maxBytes: 1e9 }), deliver: async take => { delivered.push(take); await accepted.wait; },
        live: options.live, endLive: options.endLive,
    });
    return { port, counts, ports, delivered, accepted };
}

test('a kept take becomes a 32-bit float WAV at the input rate, with the samples the worklet still held, and the microphone is released', async () => {
    const p = page();
    const updates: number[] = [];
    const capture = await p.port.open(undefined, update => { updates.push(update.frames); });
    assert.equal(capture.rate, RATE);
    assert.equal(capture.inputId, 'mic');
    p.ports[0].onmessage?.({ data: { channels: [new Float32Array(RATE).fill(0.5), new Float32Array(RATE).fill(0.5)] } });
    assert.deepEqual(updates, [RATE]);
    const seconds = await capture.keep({ maxFrames: RATE * 10, name: 'rec.wav', limitReached: false });
    assert.equal(seconds, 1.5);
    const bytes = new DataView(await p.delivered[0].file.arrayBuffer());
    assert.equal(bytes.getUint16(20, true), 3, 'format 3: IEEE float (Fix: floatWavBytes in recordingWav.ts)');
    assert.equal(bytes.getUint16(22, true), 2);
    assert.equal(bytes.getUint32(24, true), RATE);
    assert.equal(bytes.byteLength, 44 + RATE * 1.5 * 2 * 4);
    assert.equal(p.counts.stopped, 1, 'the microphone is released (Fix: browserCapture.ts keep calls stopNode)');
    assert.equal(p.counts.closed, 1);
});

test('a take is cut at maxFrames', async () => {
    const p = page();
    const capture = await p.port.open(undefined, () => undefined);
    p.ports[0].onmessage?.({ data: { channels: [new Float32Array(RATE)] } });
    assert.equal(await capture.keep({ maxFrames: RATE / 4, name: 'rec.wav', limitReached: true }), 0.25);
    assert.equal(p.delivered[0].limitReached, true);
});

test('a blocked microphone is refused in words; a worklet that fails to load leaves nothing open', async () => {
    const denied = page({ getUserMedia: async () => { throw Object.assign(new Error('no'), { name: 'NotAllowedError' }); } });
    await assert.rejects(denied.port.open(undefined, () => undefined), (error: unknown) => error instanceof RecordingRefused && error.message === strings.recordingDenied);
    const broken = page({ addModule: async () => { throw new Error('Network error'); } });
    await assert.rejects(broken.port.open(undefined, () => undefined), /Network error/);
    assert.equal(broken.counts.stopped, broken.counts.opened, 'Fix: browserCapture.ts open releases the stream on any failure');
    assert.equal(broken.counts.closed, 1);
});

test('only audio inputs are listed', async () => {
    assert.deepEqual(await page().port.inputs(), [{ id: 'mic', label: 'Mic' }]);
});

test('keeping a take settles only once the host has taken the file in, so the next budget counts it', async () => {
    const p = page();
    let accept = (): void => undefined;
    p.accepted.wait = new Promise<void>(resolve => { accept = resolve; });
    const capture = await p.port.open(undefined, () => undefined);
    p.ports[0].onmessage?.({ data: { channels: [new Float32Array(RATE)] } });
    let settled = false;
    const kept = capture.keep({ maxFrames: RATE * 10, name: 'rec.wav', limitReached: false }).then(() => { settled = true; });
    for (let i = 0; i < 10; i++) await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(p.delivered.length, 1);
    assert.equal(settled, false, 'Fix: browserCapture.ts keep awaits deps.deliver (staticHost addRecording settles after the load)');
    accept();
    await kept;
    assert.equal(settled, true);
});

test('newestSamples keeps the newest frames of the blocks, channel after channel, mono copied to a missing channel', () => {
    const blocks = [
        [Float32Array.from([1, 2, 3]), Float32Array.from([-1, -2, -3])],
        [Float32Array.from([4, 5]), Float32Array.from([-4, -5])],
    ];
    assert.deepEqual([...newestSamples(blocks, 4, 2)], [2, 3, 4, 5, -2, -3, -4, -5]);
    assert.deepEqual([...newestSamples([[Float32Array.from([7, 8])]], 2, 2)], [7, 8, 7, 8]);
    assert.deepEqual([...newestSamples(blocks, 0, 2)], []);
});

test('a take with a strip sends its newest seconds to the Worker under its own owner, and lets them go when it ends', async () => {
    const sent: LiveSamples[] = [];
    const ended: string[] = [];
    const p = page({
        live: async samples => { sent.push(samples); return { fromSeconds: 0, toSeconds: 0, windowSeconds: 10, channels: [] }; },
        endLive: owner => { ended.push(owner); },
    });
    const capture = await p.port.open(undefined, () => undefined);
    const live = capture.live?.bind(capture);
    assert.ok(live, 'the strip is offered when the host can make its picture (Fix: browserCapture.ts open adds live)');
    const second = RATE;
    for (let index = 0; index < 13; index++) p.ports[0].onmessage?.({ data: { channels: [new Float32Array(second).fill(index), new Float32Array(second).fill(-index)] } });
    await live();
    const last = sent[0];
    assert.equal(last.channels, 2);
    assert.equal(last.rate, RATE);
    assert.equal(last.startFrame, 13 * second - LIVE_SEND_SECONDS * second, 'only the newest LIVE_SEND_SECONDS are sent');
    assert.equal(last.samples.length, 2 * LIVE_SEND_SECONDS * second);
    assert.equal(last.samples[0], 1);
    assert.equal(last.samples[last.samples.length - 1], -12);
    await capture.keep({ maxFrames: RATE * 60, name: 'rec.wav', limitReached: false });
    assert.deepEqual(ended, [last.owner], 'the Worker lets the take go when it ends (Fix: stopNode calls endLive)');
});

test('without a picture maker the take offers no strip', async () => {
    const capture = await page().port.open(undefined, () => undefined);
    assert.equal('live' in capture, false);
});
