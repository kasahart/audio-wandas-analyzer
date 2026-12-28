import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import type { RecordingRequestMessage, RecordingResultMessage } from '../shared/protocol/recordingMessages';
import { createPanelCapture } from '../webview/runtime/recording/panelCapture';
import { RecordingRefused, type CaptureProgress } from '../webview/runtime/recording/recordingSession';

const strings = getStrings('en');

/** The VS Code webview's recording port over a stand-in extension that answers each step as told. */
function panel(answer: (message: RecordingRequestMessage) => RecordingResultMessage | undefined) {
    const posted: RecordingRequestMessage[] = [];
    const said: string[] = [];
    const timers: Array<() => void> = [];
    const port = createPanelCapture({
        window: { setTimeout: (handler: () => void) => timers.push(handler), clearTimeout: () => undefined },
        strings, announce: text => { said.push(text); },
        post: message => {
            posted.push(message);
            const reply = answer(message);
            if (reply) queueMicrotask(() => port.receive(reply));
        },
    });
    const tick = async () => { const run = timers.splice(0); run.forEach(handler => handler()); await new Promise(resolve => setTimeout(resolve, 0)); };
    return { port, posted, said, tick };
}

test('each step is one request to the extension, answered by its id; a failure is the extension\'s sentence', async () => {
    const p = panel(message => message.op === 'budget'
        ? { type: 'recording-result', requestId: message.requestId, error: 'Recording needs sounddevice' }
        : { type: 'recording-result', requestId: message.requestId, value: { inputs: [{ id: 'a', label: 'Mic' }] } });
    assert.deepEqual(await p.port.inputs(), [{ id: 'a', label: 'Mic' }]);
    await assert.rejects(p.port.budget(), (error: unknown) => error instanceof RecordingRefused && error.message === 'Recording needs sounddevice');
    assert.deepEqual(p.posted.map(message => message.op), ['inputs', 'budget']);
    p.port.receive({ type: 'recording-result', requestId: 'unknown', value: {} });
});

test('an open take reports what arrived until it is kept, and the saved file is said', async () => {
    let frames = 0;
    const p = panel(message => {
        const reply = (value: unknown) => ({ type: 'recording-result', requestId: message.requestId, value }) as RecordingResultMessage;
        if (message.op === 'open') return reply({ rate: 48000, channels: 2, inputId: 'ALSA/Mic' });
        if (message.op === 'status') { frames += 4800; return reply({ frames, channels: 2, peakDbfs: null }); }
        if (message.op === 'keep') return reply({ seconds: 2, path: '/data/rec.wav' });
        return undefined;
    });
    const updates: CaptureProgress[] = [];
    const capture = await p.port.open('ALSA/Mic', update => { updates.push(update); });
    assert.equal(capture.rate, 48000);
    await p.tick();
    await p.tick();
    assert.deepEqual(updates, [{ frames: 4800, channels: 2, peakDbfs: -Infinity, channelPeaksDbfs: [] }, { frames: 9600, channels: 2, peakDbfs: -Infinity, channelPeaksDbfs: [] }]);
    assert.equal(await capture.keep({ maxFrames: 100, name: 'rec.wav', limitReached: false }), 2);
    await p.tick();
    assert.equal(updates.length, 2, 'Fix: panelCapture.ts keep stops asking for the status');
    assert.deepEqual(p.said, ['Recorded rec.wav (0:02) and saved it as /data/rec.wav.']);
    assert.deepEqual(p.posted.find(message => message.op === 'keep'), { type: 'recording', requestId: p.posted.find(message => message.op === 'keep')?.requestId, op: 'keep', name: 'rec.wav', maxFrames: 100, limitReached: false });
});

test('a take whose status fails has ended: that is said once to the session, and with the saved file to the person (#1225)', async () => {
    let cut: string | undefined;
    const p = panel(message => (message.op === 'open' ? { type: 'recording-result', requestId: message.requestId, value: { rate: 48000, channels: 2, inputId: 'ALSA/Mic' } }
        : message.op === 'keep' ? { type: 'recording-result', requestId: message.requestId, value: { seconds: 2, path: '/data/rec.wav', ...(cut ? { cut } : {}) } }
            : { type: 'recording-result', requestId: message.requestId, error: 'PythonBackendServer exited unexpectedly' }));
    let ended = 0;
    const capture = await p.port.open('ALSA/Mic', () => undefined, () => { ended++; });
    await p.tick();
    await p.tick();
    assert.equal(ended, 1, 'Fix: panelCapture.ts poll tells the session when the status fails');
    await capture.keep({ maxFrames: 100, name: 'rec.wav', limitReached: false });
    assert.deepEqual(p.said, [`${strings.recordingInterrupted}Recorded rec.wav (0:02) and saved it as /data/rec.wav.`]);
    cut = 'No space left on device';
    await capture.keep({ maxFrames: 100, name: 'rec.wav', limitReached: false });
    assert.ok(p.said[1].startsWith(strings.recordingCut.replace('{reason}', cut)), `Fix: panelCapture.ts keep names the full disk, not Python (#1228): ${p.said[1]}`);
});
