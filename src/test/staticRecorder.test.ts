import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { createStaticRecorder, type FinishedRecording, type RecordingBudget } from '../webview/runtime/staticRecorder';

const strings = getStrings('en');
const RATE = 48000;

/**
 * The recorder on a page whose microphone, AudioContext and worklet are stand-ins: the test sends the worklet's
 * blocks itself and answers the worklet's "stop" only when it says so, so what a press does while a take is being
 * finished can be seen. The real capture is the smoke's (uiSmoke/recording.spec.ts).
 */
async function recording(budget: () => Promise<RecordingBudget> = async () => ({ maxBytes: 80 * 1024 * 1024, maxSampleRateHz: 96000 })) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://localhost/' });
    const window = dom.window as unknown as Window & Record<string, unknown>;
    const ports: Array<{ onmessage: ((event: { data: unknown }) => void) | null; sent: unknown[] }> = [];
    let opened = 0, stopped = 0;
    Object.defineProperty(window, 'isSecureContext', { value: true });
    Object.defineProperty(window.navigator, 'mediaDevices', { value: {
        getUserMedia: async () => {
            opened++;
            const track = { getSettings: () => ({ sampleRate: RATE, deviceId: 'mic' }), stop: () => { stopped++; } };
            return { getAudioTracks: () => [track], getTracks: () => [track] };
        },
        enumerateDevices: async () => [{ kind: 'audioinput', deviceId: 'mic', label: 'Mic' }, { kind: 'audioinput', deviceId: 'other', label: 'Other' }],
    } });
    const node = () => ({ connect: (next: unknown) => next, disconnect() {} });
    window.AudioContext = class {
        sampleRate = RATE; destination = {};
        audioWorklet = { addModule: async () => undefined };
        resume = async () => undefined; close = async () => undefined;
        createGain() { return { ...node(), gain: { value: 1 } }; }
        createMediaStreamSource() { return node(); }
    };
    window.AudioWorkletNode = class {
        port = { onmessage: null as ((event: { data: unknown }) => void) | null, sent: [] as unknown[], postMessage(message: unknown) { this.sent.push(message); } };
        constructor() { ports.push(this.port); }
        connect(next: unknown) { return next; }
        disconnect() {}
    };
    const said: string[] = [];
    const finished: FinishedRecording[] = [];
    const recorder = createStaticRecorder({
        window, document: dom.window.document, strings, announce: text => { said.push(text); },
        finished: take => { finished.push(take); }, budget: async () => budget(),
        readSaved: () => undefined, save: () => undefined,
    });
    const settle = () => new Promise(resolve => setTimeout(resolve, 0));
    recorder.start();
    for (let i = 0; i < 10 && !ports.length; i++) await settle();
    await settle();
    await settle();
    const port = () => ports.at(-1)!;
    /** A second of samples from the worklet. */
    const second = () => { port().onmessage?.({ data: { channels: [new Float32Array(RATE).fill(0.1)] } }); };
    /** The worklet's answer to "stop", after which the take is finished. */
    const answerStop = async () => { port().onmessage?.({ data: { done: true } }); await settle(); };
    const click = (action: string) => { dom.window.document.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click(); };
    const choose = (deviceId: string) => {
        const select = dom.window.document.querySelector<HTMLSelectElement>('[data-recording-input]')!;
        select.value = deviceId; select.dispatchEvent(new dom.window.Event('change'));
    };
    return { recorder, said, finished, second, answerStop, click, choose, settle, counts: () => ({ opened, stopped }), ports };
}

const FIX = 'Fix: src/webview/runtime/staticRecorder.ts: while a take is being finished (finishing), Stop, Cancel and the input wait';

test('Cancel pressed while Stop finishes the take does nothing: the take is kept once, not also cancelled', async () => {
    const r = await recording();
    r.second();
    r.click('recording-stop');
    r.click('recording-cancel');
    await r.answerStop();
    assert.equal(r.finished.length, 1, `the take stopped must be kept. ${FIX}`);
    assert.deepEqual(r.said, [], `nothing is said to be cancelled. ${FIX}`);
    assert.equal(r.recorder.active, false);
});

test('an input chosen while Stop finishes the take opens nothing: no microphone is left open with the bar gone', async () => {
    const r = await recording();
    r.second();
    r.click('recording-stop');
    r.choose('other');
    await r.answerStop();
    await r.settle();
    const { opened, stopped } = r.counts();
    assert.equal(opened, stopped, `every microphone opened is closed again. ${FIX}`);
    assert.equal(r.recorder.active, false);
});

test('another input during a take keeps that take and records on from the new input', async () => {
    const r = await recording();
    r.second();
    r.choose('other');
    await r.answerStop();
    for (let i = 0; i < 10 && r.ports.length < 2; i++) await r.settle();
    assert.equal(r.finished.length, 1, 'the take before the change is kept (Fix: switchInput in staticRecorder.ts)');
    assert.equal(Math.round(r.finished[0].seconds), 1);
    assert.equal(r.recorder.active, true, 'recording goes on');
    assert.equal(r.ports.length, 2, 'from a newly opened input');
});

test('a budget that fails or refuses opens no microphone, and the refusal is said as it is', async () => {
    const failed = await recording(async () => { throw new Error('Python did not start'); });
    for (let i = 0; i < 5; i++) await failed.settle();
    assert.equal(failed.counts().opened, 0, 'Fix: staticRecorder.ts begin asks the budget before getUserMedia');
    assert.equal(failed.recorder.active, false);
    assert.match(failed.said.join(), /Python did not start/);
    const full = await recording(async () => ({ maxBytes: 1, refused: 'Comparison: up to 8 files' }));
    for (let i = 0; i < 5; i++) await full.settle();
    assert.equal(full.counts().opened, 0);
    assert.deepEqual(full.said, ['Comparison: up to 8 files']);
});

test('an input faster than the browser version reads is closed at once and says so', async () => {
    const r = await recording(async () => ({ maxBytes: 80 * 1024 * 1024, maxSampleRateHz: 44100 }));
    for (let i = 0; i < 5; i++) await r.settle();
    const { opened, stopped } = r.counts();
    assert.equal(opened, 1); assert.equal(stopped, 1, 'the microphone is released');
    assert.equal(r.recorder.active, false);
    assert.equal(r.said[0], strings.recordingRateTooHigh.replace('{rate}', '48000').replace('{max}', '44100'));
});
