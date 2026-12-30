import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { ComparisonSessionController, type ComparisonSessionPorts, type SessionPublication } from '../shared/session/comparisonSessionController';
import type { ComparisonTrackState, CursorAnswers } from '../webview/runtime/common/types';
import { createHeldSpectrum } from '../webview/runtime/tracks/heldSpectrum';
import { TrackStore } from '../webview/runtime/tracks/trackStore';

type Asked = { requestId: string; trackIndex: number; cursorNorm: number; settingsSignature: string; analysisId: string; held?: boolean };

/** Two recordings of 4 s, the second 1 s later on the timeline; the cursor's answers are set by hand. */
function mount() {
    const asked: Asked[] = [], page = { now: 0, signature: 's', analysis: 'a1', redrawn: 0, folded: false };
    const result = (index: number): ComparisonTrackState => ({ filePath: `/r/${index}.wav`, fileName: `${index}.wav`, durationSeconds: 4, sampleRateHz: 8000, channels: [] }) as unknown as ComparisonTrackState;
    const trackStore = new TrackStore([result(0), result(1)], () => ({ offsetSeconds: 0, hidden: false }));
    const records = trackStore.activeIds().map(id => trackStore.require(id));
    records[1].runtime.offsetSeconds = 1;
    const answerAt = (at: number, key: string): CursorAnswers => ({ settingsSignature: page.signature, cursorNorm: at, channels: [{ channelIndex: 0, level: { unit: 'Pa', ref: 1, label: 'dB' }, key }], windowStartNorm: at - 0.01, windowEndNorm: at + 0.01, window: 'hann' });
    const localNorm = (record: typeof records[number], norm: number): number | null => { const local = (norm * 5 - record.runtime.offsetSeconds) / 4; return local < 0 || local > 1 ? null : local; };
    const held = createHeldSpectrum({
        strings: getStrings('en'), folded: () => page.folded, now: () => page.now, messaging: { post: message => { asked.push(message as unknown as Asked); } }, trackStore,
        answers: { localNorm, heldAt: record => { const kept = record.cursorAnswers.get(); return kept?.settingsSignature === page.signature ? kept : null; }, sameTime: (_, one, other) => Math.abs(one - other) < 0.002, settingsSignature: () => page.signature },
        analysisId: () => page.analysis, bandsPerOctave: () => 0, trackOf: index => trackStore.idAtProtocolIndex(index), redraw: () => { page.redrawn += 1; },
    });
    const reply = (ask: Asked, over: Record<string, unknown> = {}): void => held.handle({ ...ask, ...answerAt(ask.cursorNorm, `again@${ask.cursorNorm}`), type: 'cursor-answers-result', ...over } as unknown as Parameters<typeof held.handle>[0]);
    const key = (): string | undefined => held.line()?.answer?.channels[0].key;
    return { held, asked, page, records, trackStore, answerAt, reply, key };
}

test('the line on show is held without asking anything, stays as the cursor goes on, and another takes its place', () => {
    const { held, asked, records, answerAt, key } = mount();
    records[0].cursorAnswers.set(answerAt(0.25, 'first'));
    assert.equal(held.would(records[0], 0.2), 'hold');
    assert.equal(held.hold(records[0], 0.2), true);
    records[0].cursorAnswers.set(answerAt(0.5, 'later'));
    assert.deepEqual([key(), held.line()?.seconds, asked.length, held.would(records[0], 0.2), held.would(records[0], 0.4)], ['first', 1, 0, 'held', 'hold']);
    records[1].cursorAnswers.set(answerAt(0.5, 'other'));
    held.hold(records[1], 0.6);
    assert.deepEqual([key(), held.line()?.seconds, records[0].heldAnswers.get() ?? null], ['other', 3, null], 'one line at a time, its time on the timeline');
    held.clear();
    assert.deepEqual([held.line(), held.any()], [null, false]);
});

test('what is held is the recording and the time: other settings, an analysis anew or an answer let go ask for the line again', () => {
    const { held, asked, page, records, answerAt, reply, key } = mount();
    records[0].cursorAnswers.set(answerAt(0.25, 'first'));
    held.hold(records[0], 0.2);
    page.signature = 's2';
    assert.equal(key(), undefined, 'a line of other settings is never drawn beside the new ones');
    held.ask();
    held.ask();
    assert.deepEqual(asked.map(ask => [ask.cursorNorm, ask.settingsSignature, ask.held]), [[0.25, 's2', true]], 'asked once, as the held line\'s');
    assert.equal(held.waiting(), true);
    reply(asked[0]);
    assert.deepEqual([key(), held.waiting(), page.redrawn], ['again@0.25', false, 1]);
    held.forget(['another']);
    held.forget(['again@0.25']);
    assert.equal(asked.length, 2);
    // Analysed again meanwhile (its calibration changed): the answer on its way is of the analysis before.
    page.analysis = 'a2';
    reply(asked[1]);
    assert.equal(key(), undefined);
    held.ask();
    reply(asked[2]);
    assert.equal(key(), 'again@0.25');
});

test('a line that failed is not asked again at once; a hidden track shows none and keeps it; a closed one holds nothing', () => {
    const { held, asked, page, records, trackStore, key, reply } = mount();
    held.hold(records[0], 0.4);
    assert.equal(asked.length, 1, 'nothing in hand at that place yet: asked');
    held.handle({ ...asked[0], type: 'spectrum-slice-error', error: 'no' } as unknown as Parameters<typeof held.handle>[0]);
    held.ask();
    assert.equal(asked.length, 1);
    page.now += 60_000;
    held.ask();
    reply(asked[1]);
    assert.equal(key(), 'again@0.5');
    records[0].runtime.hidden = true;
    assert.deepEqual([held.line(), held.any(), held.would(records[0], 0.4)], [null, true, 'none']);
    records[0].runtime.hidden = false;
    assert.equal(key(), 'again@0.5');
    trackStore.remove(records[0].id);
    assert.deepEqual([held.any(), held.line()], [false, null]);
});

test('of a file written since its analysis only the line in hand can be held; one that cannot be computed is not named as held', () => {
    const { held, asked, page, records, answerAt, key } = mount();
    const rule = 'Rule: what is named as held is drawn (docs/display-rules/R06.md). Fix: placeOf and line in src/webview/runtime/tracks/heldSpectrum.ts';
    records[0].sourceChanged = true;
    assert.deepEqual([held.would(records[0], 0.2), held.hold(records[0], 0.2)], ['none', false], rule);
    records[0].cursorAnswers.set(answerAt(0.25, 'in hand'));
    assert.deepEqual([held.would(records[0], 0.2), held.hold(records[0], 0.2), key()], ['hold', true, 'in hand']);
    page.signature = 's2';
    held.ask();
    assert.deepEqual([held.line(), held.span(records[0].id), asked.length], [null, null, 0], rule);
    // Analysed anew: the line is asked for, and shown again.
    records[0].sourceChanged = false;
    held.ask();
    assert.deepEqual([held.line()?.seconds, asked.length], [1, 1]);
});

test('the time held stays as the file grows or shrinks and is analysed anew; one that ends before it holds nothing', () => {
    const rule = 'Rule: what is held is the recording and its time (docs/display-rules/R06.md). Fix: heldRecord in src/webview/runtime/tracks/heldSpectrum.ts';
    const { held, asked, records, trackStore, answerAt } = mount();
    const analysed = (over: object): void => { trackStore.applyAnalysisUpdate(trackStore.activeResults().map((result, index) => (index === 0 ? { ...result, error: undefined, ...over } : result))); };
    records[0].cursorAnswers.set(answerAt(0.25, 'at 1 s'));
    held.hold(records[0], 0.2);
    analysed({ durationSeconds: 8 });
    held.ask();
    assert.deepEqual([held.line()?.seconds, asked.at(-1)?.cursorNorm], [1, 0.125], rule);
    analysed({ durationSeconds: 0, error: 'cannot be read' });
    assert.deepEqual([held.line(), held.any()], [null, true], 'not read for a moment, it is still held');
    analysed({ durationSeconds: 2 });
    held.ask();
    assert.deepEqual([held.line()?.seconds, asked.at(-1)?.cursorNorm], [1, 0.5], rule);
    analysed({ durationSeconds: 1 });
    held.ask();
    assert.deepEqual([held.line(), held.any(), asked.length], [null, false, 2], rule);
});

test('a place outside the recording holds nothing, and the mark is of the samples the line is of, on the timeline', () => {
    const { held, page, records, answerAt } = mount();
    assert.equal(held.hold(records[1], 0.1), false);
    records[1].cursorAnswers.set(answerAt(0.5, 'k'));
    held.hold(records[1], 0.6);
    const span = held.span(records[1].id)!;
    assert.deepEqual([Number(span.startNorm.toFixed(6)), Number(span.endNorm.toFixed(6)), span.tag.includes('0:03.00')], [0.592, 0.608, true]);
    assert.equal(held.span(records[0].id), null);
    page.folded = true;
    assert.equal(held.span(records[1].id), null, 'with the spectrum folded the line is not on show, nor its time on the row');
});

test('the host answers the cursor\'s spectrum and the held line\'s side by side; a newer cursor ends only the cursor\'s before', async () => {
    const published: string[] = [], waiting = new Map<string, () => void>(), ended: string[] = [];
    const ports = {
        strings: getStrings('en'), scope: () => ({ isCurrent: () => true, canPublish: () => true }), publish: (message: SessionPublication) => { published.push('requestId' in message ? String(message.requestId) : ''); },
        stftOptions: () => undefined, lazyContext: () => ({ analysisRevision: 0 }),
        client: {
            requestCursorAnswers: (_file: string, _ask: unknown, requestId: string, cancellation: { onCancellationRequested(run: () => void): unknown }) => new Promise((resolve, reject) => {
                waiting.set(requestId, () => resolve({ channels: [], windowStartNorm: 0, windowEndNorm: 0, window: 'hann' }));
                cancellation.onCancellationRequested(() => { ended.push(requestId); reject(new Error('cancelled')); });
            }),
        },
    } as unknown as ComparisonSessionPorts;
    const controller = new ComparisonSessionController(ports);
    const ask = (requestId: string, held?: true): Promise<unknown> => Promise.resolve(controller.handle({ type: 'request-spectrum-slice', requestId, analysisId: 'a', settingsSignature: 's', trackIndex: 0, filePath: '/a.wav', sourceVersion: 'v1', cursorNorm: 0.5, answers: 'linear', ...(held ? { held } : {}) }));
    const all = [ask('held', true), ask('cursor 1'), ask('cursor 2')];
    await new Promise(resolve => { setImmediate(resolve); });
    waiting.forEach(answer => answer());
    await Promise.all(all);
    assert.deepEqual([ended, published.sort()], [['cursor 1'], ['cursor 2', 'held']]);
});
