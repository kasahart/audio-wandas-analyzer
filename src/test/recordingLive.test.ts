import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import {
    createRecordingSession, RECORDING_LIVE_KEY, RECORDING_LIVE_MS, type Capture, type LiveSnapshot, type RecordingPort,
} from '../webview/runtime/recording/recordingSession';
import { LIVE_LAG_MAX_SECONDS, LIVE_LAG_MIN_SECONDS, liveLag, liveStep, liveWindow } from '../webview/screens/recordingLiveFigure';

const strings = getStrings('en');
const FIX = 'Fix: src/webview/runtime/recording/recordingSession.ts followLive (the strip under the recording bar, #874)';

/**
 * The strip under the recording bar over a stand-in port and view: what it asks for, what it shows, and when it stops
 * asking. A pause between pictures runs at once here and says how long it was asked to be.
 */
function strip(options: { live?: boolean; hidden?: boolean; failLive?: boolean } = {}) {
    const dom = new JSDOM('<!doctype html><body></body>', { url: 'https://localhost/' });
    let asks = 0;
    let to = 0;
    const shown: LiveSnapshot[] = [];
    let cleared = 0;
    const pauses: number[] = [];
    let held: (() => void) | undefined;
    const saved = new Map<string, unknown>(options.hidden ? [[RECORDING_LIVE_KEY, true]] : []);
    let capture: Capture | undefined;
    const port: RecordingPort = {
        unavailable: () => undefined,
        budget: async () => ({ maxBytes: 80 * 1024 * 1024 }),
        inputs: async () => [{ id: 'mic', label: 'Mic' }],
        async open(): Promise<Capture> {
            capture = {
                rate: 48000, inputId: 'mic', processed: false,
                keep: async () => 1,
                discard: () => undefined,
                ...(options.live === false ? {} : {
                    live: async (): Promise<LiveSnapshot> => {
                        asks += 1;
                        if (options.failLive) throw new Error('no recording is running');
                        to += 0.5;
                        return { fromSeconds: 0, toSeconds: to, windowSeconds: 10, channels: [{ signal: `s${asks}`, image: `i${asks}` }] };
                    },
                }),
            };
            return capture;
        },
    };
    const window = {
        performance: { now: () => 0 } as Performance,
        // The pause between pictures is held until the test lets it go, so each round can be looked at.
        setTimeout: ((handler: () => void, ms?: number) => { pauses.push(ms ?? 0); held = handler; return 0; }) as unknown as Window['setTimeout'],
    };
    const session = createRecordingSession({
        window, document: dom.window.document, strings, port, announce: () => undefined,
        readSaved: key => saved.get(key), save: (key, value) => { saved.set(key, value); },
        liveView: () => ({ show: async snapshot => { shown.push(snapshot); }, clear: () => { cleared += 1; } }),
    });
    const settle = async (times = 10) => { for (let i = 0; i < times; i++) await new Promise(resolve => setTimeout(resolve, 0)); };
    const toggle = () => dom.window.document.querySelector<HTMLButtonElement>('[data-action="recording-live-toggle"]')!;
    return {
        session, shown, saved, pauses, settle, toggle,
        asks: () => asks,
        cleared: () => cleared,
        start: async () => { session.start(); await settle(); },
        /** The pause after a picture is over: the next one is asked. */
        next: async () => { const run = held; held = undefined; run?.(); await settle(); },
        click: (action: string) => { dom.window.document.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click(); },
        strip: () => dom.window.document.querySelector<HTMLElement>('[data-recording-live]')!,
    };
}

test('the strip asks for the take\'s newest seconds once the take opens, and the next only after the last is shown', async () => {
    const s = strip();
    await s.start();
    assert.equal(s.asks(), 1, `${FIX}: the first picture is asked as soon as the take opens`);
    assert.equal(s.shown.length, 1);
    assert.deepEqual(s.pauses, [RECORDING_LIVE_MS], `${FIX}: a pause of RECORDING_LIVE_MS follows a picture, never a queue of askings`);
    assert.equal(s.strip().style.display, 'flex', 'the strip is shown under the bar');
    await s.next();
    assert.equal(s.asks(), 2);
    assert.equal(s.shown.at(-1)?.toSeconds, 1);
});

test('Stop ends the asking and takes the pictures away', async () => {
    const s = strip();
    await s.start();
    s.click('recording-stop');
    await s.settle();
    const before = s.asks();
    await s.next();
    assert.equal(s.asks(), before, `${FIX}: no picture is asked once the take ended`);
    assert.ok(s.cleared() > 0, `${FIX}: the strip's pictures go with the take`);
    assert.equal(s.strip().style.display, 'none');
});

test('the fold button hides the strip, stops the asking, is remembered, and shows it again', async () => {
    const s = strip();
    await s.start();
    const clearedBefore = s.cleared();
    s.toggle().click();
    assert.equal(s.strip().style.display, 'none');
    assert.equal(s.saved.get(RECORDING_LIVE_KEY), true, `${FIX}: the folded strip is kept for the next recording`);
    assert.equal(s.toggle().getAttribute('aria-expanded'), 'false');
    assert.equal(s.cleared(), clearedBefore + 1, `${FIX}: folding takes the picture away, so opening again never shows old seconds`);
    await s.next();
    assert.equal(s.asks(), 1, `${FIX}: a folded strip asks for nothing`);
    s.toggle().click();
    await s.settle();
    assert.equal(s.asks(), 2, 'shown again, it asks at once');
    assert.equal(s.strip().style.display, 'flex');
});

test('a strip folded last time stays folded and asks for nothing', async () => {
    const s = strip({ hidden: true });
    await s.start();
    assert.equal(s.asks(), 0);
    assert.equal(s.strip().style.display, 'none');
    assert.match(s.toggle().textContent ?? '', /10 s/);
});

test('a host that makes no pictures shows no strip and no fold button', async () => {
    const s = strip({ live: false });
    await s.start();
    assert.equal(s.toggle().style.display, 'none');
    assert.equal(s.strip().style.display, 'none');
});

test('a picture that cannot be made leaves the take recording, and is said to nobody', async () => {
    const s = strip({ failLive: true });
    await s.start();
    assert.equal(s.asks(), 1);
    assert.equal(s.session.active, true, `${FIX}: the strip's failure is not the take's`);
});

test('the strip fills from the left until the window is full, then keeps the newest sample at its right edge', () => {
    assert.deepEqual(liveWindow({ toSeconds: 3, windowSeconds: 10 }), [0, 10]);
    assert.deepEqual(liveWindow({ toSeconds: 10, windowSeconds: 10 }), [0, 10]);
    assert.deepEqual(liveWindow({ toSeconds: 25.5, windowSeconds: 10 }), [15.5, 25.5]);
});

test('between pictures the strip moves on at the take\'s pace, steered to its lag, never past the newest sample and never back', () => {
    const FIXE = 'Fix: src/webview/screens/recordingLiveFigure.ts liveStep (the strip moves smoothly between pictures)';
    const frame = 1 / 60;
    assert.ok(Math.abs(liveStep(20, frame, 20, 21, 10) - (20 + frame)) < 1e-9, `${FIXE}: on its lag, the edge moves at the take's pace`);
    const behind = liveStep(20, frame, 21, 22, 10) - 20, ahead = liveStep(20, frame, 19, 22, 10) - 20;
    assert.ok(behind > frame && behind <= 1.5 * frame + 1e-12, `${FIXE}: behind its lag it speeds up, by at most half: never a jump`);
    assert.ok(ahead < frame && ahead >= 0.5 * frame - 1e-12, `${FIXE}: ahead of it, it slows down, never stops or goes back`);
    assert.equal(liveStep(20.99, 0.1, 25, 21, 10), 21, `${FIXE}: never past the newest sample (a late picture: the strip waits there)`);
    assert.equal(liveStep(20, -1, 19, 22, 10), 20, 'never back');
    assert.equal(liveStep(4, frame, 4, 5, 10), 10, 'until a window\'s worth is behind the edge, the strip shows the take\'s first seconds');
    assert.equal(liveLag(0.1), LIVE_LAG_MIN_SECONDS);
    assert.ok(Math.abs(liveLag(0.8) - 1.2) < 1e-9, 'the lag is the time between pictures and a half more: the next picture comes before the edge reaches the newest sound');
    assert.equal(liveLag(5), LIVE_LAG_MAX_SECONDS, 'within the 2 s the snapshot holds before what it shows');
});
