import assert from 'node:assert/strict';
import test from 'node:test';
import type { ComparisonTrackState } from '../webview/runtime/common/types';
import { createCursorAnswers, type CursorAnswersDeps } from '../webview/runtime/tracks/cursorAnswers';
import { SPECTRUM_COMMIT_HOLD_MS } from '../webview/runtime/tracks/spectrumCommitHold';
import { TrackStore } from '../webview/runtime/tracks/trackStore';

type Asked = { requestId: string; trackIndex: number; cursorNorm: number; analysisId: string; settingsSignature: string; bandsPerOctave?: number };
type Answer = Parameters<ReturnType<typeof createCursorAnswers>['handle']>[0];
const microtasks = (): Promise<void> => new Promise(resolve => { setImmediate(resolve); });

/** The asks over recordings of 2 s at the offsets given, with the clock, the frames and the timers run by hand. */
function mount(offsets: number[], extra: Partial<CursorAnswersDeps> = {}) {
    const asked: Asked[] = [], frames: Array<() => void> = [], timers: Array<{ run: () => void; at: number } | null> = [];
    const page = { now: 0, cursor: 0.5, playing: false, folded: false, hidden: false, bands: 0 as 0 | 1 | 3, drawn: 0, lanes: [] as string[] };
    const trackStore = new TrackStore(
        offsets.map((_, index) => ({ filePath: `/r/${index}.wav`, fileName: `${index}.wav`, durationSeconds: 2, sampleRateHz: 8000, channels: [] }) as unknown as ComparisonTrackState),
        () => ({ offsetSeconds: 0, hidden: false }),
    );
    const records = trackStore.activeIds().map(id => trackStore.require(id));
    records.forEach((record, index) => { record.runtime.offsetSeconds = offsets[index]; });
    const answers = createCursorAnswers({
        window: {
            setTimeout: (run, ms) => timers.push({ run, at: page.now + ms }), clearTimeout: id => { timers[id - 1] = null; }, requestAnimationFrame: run => frames.push(run),
        },
        now: () => page.now, messaging: { post: message => { asked.push(message as unknown as Asked); } }, events: { emit: () => undefined }, trackStore,
        cursor: () => page.cursor, analysisId: () => 'a1', settings: () => ({ signature: 's', bandsPerOctave: page.bands }), playing: () => page.playing,
        hidden: () => page.hidden, folded: () => page.folded, laneInView: index => index === 0, trackOf: index => trackStore.idAtProtocolIndex(index),
        zoomed: () => undefined, refresh: () => { page.drawn += 1; records.forEach(record => { answers.ask(record, answers.cursor()); }); }, drawLanes: kind => { page.lanes.push(kind); }, answered: () => undefined,
        ...extra,
    });
    const pass = (ms: number): void => {
        page.now += ms;
        for (let index = 0; index < timers.length; index++) { const timer = timers[index]; if (timer && timer.at <= page.now) { timers[index] = null; timer.run(); } }
        for (const frame of frames.splice(0)) frame();
    };
    const reply = (ask: Asked, over: Record<string, unknown> = {}): void => {
        answers.handle({
            ...ask, type: 'cursor-answers-result', channels: [{ channelIndex: 0, level: { unit: 'Pa', ref: 1, label: 'dB' }, key: `k${ask.trackIndex}@${ask.cursorNorm}` }],
            windowStartNorm: ask.cursorNorm - 0.1, windowEndNorm: ask.cursorNorm + 0.1, window: 'hann', ...over,
        } as unknown as Answer);
    };
    return { answers, asked, records, page, pass, reply };
}

test('every recording is asked at the cursor in its own time, one after another; one the cursor is outside of is not', () => {
    // 0–2 s, 1–3 s and 2–4 s on one timeline of 4 s; the cursor at 1.5 s.
    const { answers, asked, page, pass, reply, records } = mount([0, 1, 2]);
    page.cursor = 0.375;
    answers.schedule('immediate');
    assert.deepEqual(asked.map(ask => [ask.trackIndex, ask.cursorNorm]), [[0, 0.75]], 'one request at a time');
    reply(asked[0]);
    pass(50);
    assert.deepEqual(asked.map(ask => [ask.trackIndex, ask.cursorNorm]), [[0, 0.75], [1, 0.25]]);
    assert.equal(answers.waiting(), true);
    reply(asked[1]);
    pass(50);
    assert.equal(asked.length, 2, 'what is held is not asked again, and the third recording has no spectrum there');
    assert.equal(answers.waiting(), false);
    assert.deepEqual(records.map(record => answers.heldAt(record, 0.375)?.channels[0].key), ['k0@0.75', 'k1@0.25', undefined]);
});

test('an answer of a cursor left meanwhile is not kept, nor one of other bands', () => {
    const { answers, asked, page, pass, reply, records } = mount([0]);
    answers.schedule('immediate');
    page.cursor = 0.25;
    answers.invalidate(true);
    reply(asked[0]);
    assert.equal(records[0].cursorAnswers.get(), null);
    answers.schedule('interactive');
    pass(50);
    reply(asked[1]);
    assert.ok(answers.heldAt(records[0], 0.25));
    page.bands = 3;
    assert.equal(answers.heldAt(records[0], 0.25), null, 'the kept answer is of every bin');
    answers.invalidate();
    answers.schedule('immediate');
    pass(50);
    assert.equal(asked[2].bandsPerOctave, 3);
});

test('an answer of another file version is not kept, and a file changed on disk is not asked about again', () => {
    const other = mount([0], { trackOf: () => null });
    other.answers.schedule('immediate');
    other.reply(other.asked[0]);
    assert.equal(other.records[0].cursorAnswers.get(), null);
    const changed = mount([0]);
    changed.records[0].sourceChanged = true;
    changed.answers.schedule('immediate');
    assert.equal(changed.asked.length, 0);
});

test('with the panel folded only lanes in view ask, with the comparison open none; a hover asks for nothing', () => {
    const folded = mount([0, 0]);
    folded.page.folded = true;
    folded.answers.schedule('immediate');
    folded.reply(folded.asked[0]);
    folded.pass(50);
    assert.deepEqual(folded.asked.map(ask => ask.trackIndex), [0]);
    folded.answers.askEvery();
    folded.pass(50);
    assert.deepEqual(folded.asked.map(ask => ask.trackIndex), [0, 1], 'an export asks for every lane');
    const open = mount([0]);
    open.page.hidden = true;
    open.answers.schedule('immediate');
    assert.equal(open.asked.length, 0);
    const hover = mount([0]);
    hover.answers.schedule('hover');
    hover.pass(20);
    assert.deepEqual([hover.page.drawn, hover.asked.length], [1, 0]);
});

test('an answer that failed is not asked again at once', () => {
    const { answers, asked, pass } = mount([0]);
    answers.schedule('immediate');
    answers.handle({ ...asked[0], type: 'spectrum-slice-error', error: 'no' } as unknown as Answer);
    answers.schedule('immediate');
    pass(50);
    assert.equal(asked.length, 1);
});

test('the windows of one cursor move together: the last ones stay until every recording\'s has come, or the hold runs out', async () => {
    const { answers, asked, page, pass, reply, records } = mount([0, 0]);
    const bands = (): Array<number | undefined> => records.map(record => { const start = answers.windowBand(record.protocolIndex, 0)?.startNorm; return start === undefined ? undefined : Math.round(start * 100) / 100; });
    answers.schedule('immediate');
    reply(asked[0]); pass(50); reply(asked[1]);
    assert.deepEqual(bands(), [0.4, 0.4]);
    page.cursor = 0.75;
    answers.invalidate(true);
    answers.schedule('immediate');
    pass(50);
    reply(asked[2]);
    await microtasks();
    assert.deepEqual(bands(), [0.4, 0.4], 'one has come, one is on its way');
    await microtasks();
    pass(SPECTRUM_COMMIT_HOLD_MS);
    await microtasks();
    assert.deepEqual(bands(), [0.65, undefined], 'a slow file does not hold the others for ever');
});

test('answers the backend let go of are asked for again; a track taken off keeps nothing', () => {
    const { answers, asked, pass, reply, records } = mount([0]);
    answers.schedule('immediate');
    reply(asked[0]);
    pass(50);
    answers.forget(['another']);
    assert.ok(records[0].cursorAnswers.get());
    answers.forget(['k0@0.5']);
    pass(50);
    assert.equal(asked.length, 2);
    assert.equal(answers.openRequestIds().size, 1);
    reply(asked[1]);
    answers.release(records[0]);
    assert.equal(records[0].cursorAnswers.get(), null);
});
