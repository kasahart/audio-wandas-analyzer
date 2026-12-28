import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import {
    createRecordingSession, RecordingRefused, type Capture, type CaptureProgress, type RecordingBudget, type RecordingPort,
} from '../webview/runtime/recording/recordingSession';

const strings = getStrings('en');
const RATE = 48000;

/**
 * The shared recording session (the bar and the rules of a take) over a stand-in port: the test sends the samples
 * itself and finishes a kept take only when it says so, so what a press does while a take is being finished can be
 * seen. These rules hold in every host; a host's own port is tested on its own (browserCapture.test.ts) and in the
 * smoke (uiSmoke/recording.spec.ts).
 */
async function recording(budget: () => Promise<RecordingBudget> = async () => ({ maxBytes: 80 * 1024 * 1024, maxSampleRateHz: 96000 })) {
    const dom = new JSDOM('<!doctype html><body><button data-action="record-audio">● Record</button></body>', { url: 'https://localhost/' });
    const opened: Array<{ progress: (update: CaptureProgress) => void; frames: number; discarded: boolean; finish?: () => void; ended?: () => void }> = [];
    const kept: Array<{ name: string; maxFrames: number; limitReached: boolean; seconds: number }> = [];
    let rate = RATE;
    const port: RecordingPort = {
        unavailable: () => undefined,
        budget: () => budget(),
        inputs: async () => [{ id: 'mic', label: 'Mic' }, { id: 'other', label: 'Other' }],
        async open(inputId, progress, ended): Promise<Capture> {
            const input = { progress, ended, frames: 0, discarded: false, finish: undefined as (() => void) | undefined };
            opened.push(input);
            return {
                rate, inputId: inputId ?? 'mic', processed: false,
                keep: take => new Promise(resolve => {
                    input.finish = () => {
                        input.discarded = true;
                        const seconds = Math.min(input.frames, take.maxFrames) / rate;
                        if (seconds) kept.push({ ...take, seconds });
                        resolve(seconds);
                    };
                }),
                discard: () => { input.discarded = true; },
            };
        },
    };
    const said: string[] = [];
    const session = createRecordingSession({
        window: dom.window, document: dom.window.document, strings, port,
        announce: text => { said.push(text); }, readSaved: () => undefined, save: () => undefined,
    });
    const settle = async (times = 5) => { for (let i = 0; i < times; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
    const current = () => opened.at(-1)!;
    return {
        session, said, kept, opened, settle,
        start: async () => { session.start(); await settle(); },
        setRate: (value: number) => { rate = value; },
        /** A second of one-channel samples arriving. */
        second: () => { const input = current(); input.frames += RATE; input.progress({ frames: input.frames, channels: 1, peakDbfs: -20 }); },
        /** The port finishes the take it was asked to keep. */
        finish: async () => { opened.find(input => input.finish && !input.discarded)?.finish?.(); await settle(); },
        open: () => opened.filter(input => !input.discarded).length,
        click: (action: string) => { dom.window.document.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click(); },
        choose: (id: string) => {
            const select = dom.window.document.querySelector<HTMLSelectElement>('[data-recording-input]')!;
            select.value = id; select.dispatchEvent(new dom.window.Event('change'));
        },
        text: (selector: string) => dom.window.document.querySelector(selector)!.textContent,
        recordButton: () => dom.window.document.querySelector<HTMLButtonElement>('[data-action="record-audio"]')!,
        focused: () => dom.window.document.activeElement,
    };
}

const FIX = 'Fix: src/webview/runtime/recording/recordingSession.ts: while a take is being finished (finishing), Stop, Cancel and the input wait';

test('Stop keeps the take under its time-stamped name and closes the bar', async () => {
    const r = await recording();
    await r.start();
    r.second();
    assert.match(r.text('[data-recording-time]') ?? '', /0:01/);
    r.click('recording-stop');
    await r.finish();
    assert.equal(r.kept.length, 1);
    assert.match(r.kept[0].name, /^rec-\d{4}-\d{2}-\d{2}-\d{6}\.wav$/);
    assert.equal(r.kept[0].limitReached, false);
    assert.equal(r.session.active, false);
    assert.equal(r.open(), 0, 'the input is released');
});

test('Cancel pressed while Stop finishes the take does nothing: the take is kept once, not also cancelled', async () => {
    const r = await recording();
    await r.start();
    r.second();
    r.click('recording-stop');
    r.click('recording-cancel');
    await r.finish();
    assert.equal(r.kept.length, 1, `the take stopped must be kept. ${FIX}`);
    assert.deepEqual(r.said, [], `nothing is said to be cancelled. ${FIX}`);
    assert.equal(r.session.active, false);
});

test('an input chosen while Stop finishes the take opens nothing: no input is left open with the bar gone', async () => {
    const r = await recording();
    await r.start();
    r.second();
    r.click('recording-stop');
    r.choose('other');
    await r.finish();
    assert.equal(r.opened.length, 1, FIX);
    assert.equal(r.open(), 0, `every input opened is released. ${FIX}`);
    assert.equal(r.session.active, false);
});

test('another input during a take keeps that take and records on from the new input', async () => {
    const r = await recording();
    await r.start();
    r.second();
    r.choose('other');
    await r.finish();
    assert.equal(r.kept.length, 1, 'the take before the change is kept (Fix: switchInput in recordingSession.ts)');
    assert.equal(r.kept[0].seconds, 1);
    assert.equal(r.session.active, true, 'recording goes on');
    assert.equal(r.opened.length, 2, 'from a newly opened input');
    assert.equal(r.open(), 1);
});

test('a take stops by itself at the file limit, cut there, and says the limit was reached', async () => {
    // Room for 1.5 s of one 32-bit channel after the 44-byte header.
    const r = await recording(async () => ({ maxBytes: 44 + RATE * 4 * 1.5, maxSampleRateHz: 96000 }));
    await r.start();
    r.second();
    r.second();
    await r.finish();
    assert.equal(r.kept.length, 1);
    assert.equal(r.kept[0].limitReached, true);
    assert.equal(r.kept[0].maxFrames, RATE * 1.5);
    assert.equal(r.session.active, false);
});

test('a budget that fails or refuses opens no input, and the refusal is said as it is', async () => {
    const failed = await recording(async () => { throw new Error('Python did not start'); });
    await failed.start();
    assert.equal(failed.opened.length, 0, 'Fix: recordingSession.ts begin asks the budget before port.open');
    assert.equal(failed.session.active, false);
    assert.match(failed.said.join(), /Python did not start/);
    const full = await recording(async () => ({ maxBytes: 1, refused: 'Comparison: up to 8 files' }));
    await full.start();
    assert.equal(full.opened.length, 0);
    assert.deepEqual(full.said, ['Comparison: up to 8 files']);
});

test('an input faster than the host reads is released at once and says so', async () => {
    const r = await recording(async () => ({ maxBytes: 80 * 1024 * 1024, maxSampleRateHz: 44100 }));
    await r.start();
    assert.equal(r.opened.length, 1);
    assert.equal(r.open(), 0, 'the input is released');
    assert.equal(r.session.active, false);
    assert.equal(r.said[0], strings.recordingRateTooHigh.replace('{rate}', '48000').replace('{max}', '44100'));
});

test('a refusal from the port (microphone blocked) is said as the port words it', async () => {
    const r = await recording();
    const dom = new JSDOM('<!doctype html><body></body>');
    const said: string[] = [];
    const session = createRecordingSession({
        window: dom.window, document: dom.window.document, strings,
        port: {
            unavailable: () => undefined, budget: async () => ({ maxBytes: 1e6 }), inputs: async () => [],
            open: async () => { throw new RecordingRefused(strings.recordingDenied); },
        },
        announce: text => { said.push(text); }, readSaved: () => undefined, save: () => undefined,
    });
    session.start();
    await r.settle();
    assert.deepEqual(said, [strings.recordingDenied]);
    assert.equal(session.active, false);
});

test('a refusal thrown by another bundle\'s copy of RecordingRefused is still said as the port words it (#885)', async () => {
    const r = await recording();
    const dom = new JSDOM('<!doctype html><body></body>');
    const said: string[] = [];
    // The browser version's port lives in staticHost.js, whose RecordingRefused is another class than the session's.
    class RecordingRefusedOfAnotherBundle extends Error { readonly recordingRefused = true; }
    const session = createRecordingSession({
        window: dom.window, document: dom.window.document, strings,
        port: {
            unavailable: () => undefined, budget: async () => ({ maxBytes: 1e6 }), inputs: async () => [],
            open: async () => { throw new RecordingRefusedOfAnotherBundle(strings.recordingDenied); },
        },
        announce: text => { said.push(text); }, readSaved: () => undefined, save: () => undefined,
    });
    session.start();
    await r.settle();
    assert.deepEqual(said, [strings.recordingDenied],
        'Rule: a refusal is shown as the port words it, without "Recording failed:" (see src/webview/runtime/recording/recordingSession.ts RecordingRefused). '
        + 'Fix: tell a refusal with isRecordingRefused, not instanceof');
    assert.equal(session.active, false);
});

test('an attempt cancelled while its input was opening fails quietly: the newer take stays open', async () => {
    const dom = new JSDOM('<!doctype html><body></body>');
    const said: string[] = [];
    let rejectFirst = (_error: Error): void => undefined;
    let opens = 0;
    const discarded: number[] = [];
    const session = createRecordingSession({
        window: dom.window, document: dom.window.document, strings,
        port: {
            unavailable: () => undefined, budget: async () => ({ maxBytes: 1e9 }), inputs: async () => [],
            open: async () => {
                const mine = ++opens;
                if (mine === 1) return new Promise<Capture>((_resolve, reject) => { rejectFirst = reject; });
                return { rate: RATE, processed: false, keep: async () => 0, discard: () => { discarded.push(mine); } };
            },
        },
        announce: text => { said.push(text); }, readSaved: () => undefined, save: () => undefined,
    });
    const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
    session.start();
    await settle();
    dom.window.document.querySelector<HTMLButtonElement>('[data-action="recording-cancel"]')?.click();
    session.start();
    await settle();
    rejectFirst(new Error('the first input failed late'));
    await settle();
    assert.equal(session.active, true, 'Fix: recordingSession.ts begin ignores a failure of an attempt that is no longer the current generation');
    assert.deepEqual(discarded, [], 'the newer take is not discarded');
    assert.deepEqual(said, [strings.recordingCancelled]);
});

test('while a take is open the ● Record button is pressed, and pressed again it leads to Stop', async () => {
    const r = await recording();
    await r.start();
    const button = r.recordButton();
    const rule = 'Rule: a button says the state it has started (it looked ready to start another take). Fix: src/webview/runtime/recording/recordingSession.ts markRecordButton';
    assert.equal(button.getAttribute('aria-pressed'), 'true', rule);
    assert.ok(button.classList.contains('is-recording'), rule);
    r.session.start();
    assert.equal(r.focused()?.getAttribute('data-action'), 'recording-stop', 'pressed again, the focus goes to Stop');
    assert.equal(r.opened.length, 1, 'no second take is opened');
    r.click('recording-stop');
    await r.finish();
    assert.equal(button.getAttribute('aria-pressed'), 'false');
    assert.ok(!button.classList.contains('is-recording'));
});

test('a take whose recorder is gone is stopped and kept, not left with its clock standing (#1225)', async () => {
    const r = await recording();
    await r.start();
    r.second();
    r.opened[0].ended?.();
    await r.finish();
    assert.deepEqual(r.kept.map(take => take.seconds), [1], 'Fix: recordingSession.ts openTake stops the take when its port says it ended');
    assert.equal(r.session.active, false, 'the bar closes');
    // Said again of a take already kept, it stops nothing.
    await r.start();
    r.opened[0].ended?.();
    await r.settle();
    assert.equal(r.session.active, true);
});
