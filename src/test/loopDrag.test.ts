import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { frameAfterKey, FRAME_KEY_STEP, loopAfterDrag, loopAfterGrip, MIN_LOOP_SPAN, type FrameKeyGround } from '../webview/screens/loopDrag';

const LOOP = { start: 0.2, end: 0.8 };
const near = (actual: number, expected: number, message: string): void => assert.ok(Math.abs(actual - expected) < 1e-9, `${message}: ${actual} is not ${expected}`);

test('a drag on the plot is a new loop: the stretch between press and release, kept within the whole time', () => {
    assert.deepEqual(loopAfterDrag(0.3, 0.5), { start: 0.3, end: 0.5 });
    assert.deepEqual(loopAfterDrag(0.5, 0.3), { start: 0.3, end: 0.5 }, 'dragged to the left');
    assert.deepEqual(loopAfterDrag(-0.2, 1.4), { start: 0, end: 1 }, 'kept within the whole time');
    assert.equal(loopAfterDrag(0.3, 0.3), null, 'no length: no loop');
});

test('an end of the frame dragged moves that end and keeps the other; past the other it stops short of it, and at the whole time\'s end (screens/loopDrag.ts)', () => {
    assert.deepEqual(loopAfterGrip({ start: 0.3, end: 0.8 }, { left: true, right: false }), { start: 0.3, end: 0.8 }, 'the start dragged in: the end stays');
    assert.deepEqual(loopAfterGrip({ start: 0.2, end: 0.9 }, { left: false, right: true }), { start: 0.2, end: 0.9 }, 'the end dragged out: the start stays');
    assert.deepEqual(loopAfterGrip({ start: 0.95, end: 0.8 }, { left: true, right: false }), { start: 0.8 - MIN_LOOP_SPAN, end: 0.8 });
    assert.deepEqual(loopAfterGrip({ start: 0.2, end: 0.05 }, { left: false, right: true }), { start: 0.2, end: 0.2 + MIN_LOOP_SPAN });
    assert.deepEqual(loopAfterGrip({ start: -0.5, end: 0.8 }, { left: true, right: false }), { start: 0, end: 0.8 });
    assert.deepEqual(loopAfterGrip({ start: 0.2, end: 1.5 }, { left: false, right: true }), { start: 0.2, end: 1 });
});

test('the frame moved whole keeps its length: pushed past an end of the whole time it stops there, as long as it was', () => {
    const whole = { left: false, right: false };
    assert.deepEqual(loopAfterGrip({ start: 0.3, end: 0.9 }, whole), { start: 0.3, end: 0.9 });
    const left = loopAfterGrip({ start: -0.3, end: 0.3 }, whole);
    near(left.start, 0, 'held at the start'); near(left.end, 0.6, 'as long as it was');
    const right = loopAfterGrip({ start: 0.7, end: 1.3 }, whole);
    near(right.start, 0.4, 'held at the end'); near(right.end, 1, 'as long as it was');
});

const LINEAR: FrameKeyGround = { viewSpan: 0.5, shown: { low: 0, high: 4000 }, foot: 0, log: false, top: 4000 };
const LOG: FrameKeyGround = { viewSpan: 1, shown: { low: 20, high: 20000 }, foot: 20, log: true, top: 24000 };
const FRAME = { loop: LOOP, band: { low: 1000, high: 3000 } };

test('the arrow keys on the frame\'s handle move it whole a step of what is on screen; with far or near they move one edge alone (R17)', () => {
    const rule = 'Rule: every way of moving the frame has its key (docs/display-rules.md R17). Fix: frameAfterKey in src/webview/screens/loopDrag.ts.';
    const step = LINEAR.viewSpan * FRAME_KEY_STEP;
    const right = frameAfterKey(FRAME, 'ArrowRight', 'whole', LINEAR)!;
    near(right.loop!.start, 0.2 + step, rule); near(right.loop!.end, 0.8 + step, rule);
    assert.deepEqual(right.band, FRAME.band, 'a move in time keeps the band');
    const up = frameAfterKey(FRAME, 'ArrowUp', 'whole', LINEAR)!;
    assert.deepEqual(up.band, { low: 1080, high: 3080 }, rule);
    assert.deepEqual(up.loop, LOOP, 'a move in frequency keeps the loop');
    assert.deepEqual(frameAfterKey(FRAME, 'ArrowLeft', 'far', LINEAR)!.loop, { start: 0.2, end: 0.8 - step }, 'far: the right end alone');
    assert.deepEqual(frameAfterKey(FRAME, 'ArrowLeft', 'near', LINEAR)!.loop, { start: 0.2 - step, end: 0.8 }, 'near: the left end alone');
    assert.deepEqual(frameAfterKey(FRAME, 'ArrowDown', 'far', LINEAR)!.band, { low: 1000, high: 2920 }, 'far: the top alone');
    assert.deepEqual(frameAfterKey(FRAME, 'ArrowDown', 'near', LINEAR)!.band, { low: 920, high: 3000 }, 'near: the foot alone');
});

test('the keys keep the frame inside the time and the frequencies there are, at its size when moved whole; a part the frame lacks is not made', () => {
    const top = frameAfterKey({ loop: null, band: { low: 2000, high: 3990 } }, 'ArrowUp', 'whole', LINEAR)!;
    assert.deepEqual(top.band, { low: 2010, high: 4000 }, 'held under the top, as tall as it was');
    assert.equal(frameAfterKey({ loop: null, band: { low: 2010, high: 4000 } }, 'ArrowUp', 'whole', LINEAR), null, 'at the top: nothing moves');
    assert.deepEqual(frameAfterKey({ loop: null, band: { low: 40, high: 500 } }, 'ArrowDown', 'whole', LINEAR)!.band, { low: 0, high: 460 }, 'held over 0 Hz');
    assert.equal(frameAfterKey({ loop: null, band: FRAME.band }, 'ArrowLeft', 'whole', LINEAR), null, 'no loop: ← → make none');
    assert.equal(frameAfterKey({ loop: LOOP, band: null }, 'ArrowUp', 'whole', LINEAR), null, 'no band: ↑ ↓ make none');
    assert.equal(frameAfterKey({ loop: { start: 0, end: 0.4 }, band: null }, 'ArrowLeft', 'whole', LINEAR), null, 'at the start of time: nothing moves');
    const narrow = frameAfterKey({ loop: null, band: { low: 1000, high: 1070 } }, 'ArrowDown', 'far', LINEAR)!;
    assert.ok(narrow.band!.high > narrow.band!.low, 'the top never comes down to the foot');
    for (const ground of [LINEAR, LOG]) {
        // (Narrower than the least band a key makes: narrowed no more, and never widened by the key that narrows.)
        const band = { low: 1000, high: 1001 };
        assert.equal(frameAfterKey({ loop: null, band }, 'ArrowDown', 'far', ground), null, 'its top does not go up on ↓');
        assert.equal(frameAfterKey({ loop: null, band }, 'ArrowUp', 'near', ground), null, 'its foot does not go down on ↑');
    }
});

test('on a logarithmic axis a step up or down keeps the band\'s ratio, to the whole hertz a key moves in, and a foot at 0 Hz is taken at the axis\'s foot', () => {
    const up = frameAfterKey({ loop: null, band: { low: 1000, high: 2000 } }, 'ArrowUp', 'whole', LOG)!;
    const ratio = (20000 / 20) ** FRAME_KEY_STEP;
    const hertz = (actual: number, expected: number, message: string): void => assert.ok(Number.isInteger(actual) && Math.abs(actual - expected) <= 0.5, `${message}: ${actual} against ${expected}`);
    hertz(up.band!.low, 1000 * ratio, 'the foot a step up the log axis'); hertz(up.band!.high, 2000 * ratio, 'an octave stays an octave');
    const fromZero = frameAfterKey({ loop: null, band: { low: 0, high: 2000 } }, 'ArrowUp', 'whole', LOG)!;
    hertz(fromZero.band!.low, 20 * ratio, 'from the axis\'s foot');
});

test('an arrow key never lengthens the stretch it shortens, and moves a narrow band zoomed into by a hertz at least', () => {
    const FIX = 'Fix: src/webview/screens/loopDrag.ts (loopAfterGrip, frameAfterKey)';
    // One second of an hour, zoomed to: shorter than the least stretch a drag makes there.
    const hour: FrameKeyGround = { viewSpan: 1.1 / 3600, shown: { low: 0, high: 24000 }, foot: 0, log: false, top: 24000 };
    const second = { start: 10 / 3600, end: 11 / 3600 };
    const shorter = frameAfterKey({ loop: second, band: null }, 'ArrowLeft', 'far', hour);
    assert.ok(shorter && shorter.loop!.end < second.end && shorter.loop!.end > second.start && shorter.loop!.start === second.start, `Rule: a key drawing the frame's end in moves it in, however short the frame is already. ${FIX}`);
    // At the top of the axis the band moves no further, and keeps its width: no rounding of the sum widens it.
    for (const low of [1990, 1960]) {
        const top: FrameKeyGround = { viewSpan: 1, shown: { low, high: 24000 }, foot: 0, log: false, top: 24000 };
        assert.equal(frameAfterKey({ loop: null, band: { low: 2000, high: 24000 } }, 'ArrowUp', 'whole', top), null, FIX);
    }
    assert.ok(frameAfterKey({ loop: second, band: null }, 'ArrowRight', 'far', hour)!.loop!.end > second.end);
    const near = { viewSpan: 1, shown: { low: 1995, high: 2105 }, foot: 0, log: false, top: 24000 };
    let band = { low: 2000, high: 2100 };
    for (let press = 0; press < 5; press += 1) band = frameAfterKey({ loop: null, band }, 'ArrowUp', 'whole', near)!.band!;
    assert.deepEqual(band, { low: 2010, high: 2110 }, `Rule: every press moves the frame. ${FIX}`);
    const tight = frameAfterKey({ loop: null, band: { low: 2000.5, high: 2010 } }, 'ArrowUp', 'far', { ...near, shown: { low: 2000, high: 2011 } })!.band!;
    assert.deepEqual(tight, { low: 2000.5, high: 2011 }, `the end left alone stays as typed. ${FIX}`);
});

test('a band from 0 Hz keeps its foot on the keys of a logarithmic axis, zoomed in too, until the foot itself is lifted', () => {
    const FIX = 'Fix: frameAfterKey in src/webview/screens/loopDrag.ts';
    const band = { low: 0, high: 2000 };
    for (const ground of [LOG, { ...LOG, shown: { low: 1000, high: 4000 } }]) {
        assert.equal(frameAfterKey({ loop: null, band }, 'ArrowDown', 'whole', ground), null, `down at the foot: nothing moves. ${FIX}`);
        assert.equal(frameAfterKey({ loop: null, band }, 'ArrowDown', 'near', ground), null, FIX);
        const top = frameAfterKey({ loop: null, band }, 'ArrowDown', 'far', ground)!.band!;
        assert.ok(top.low === 0 && top.high < 2000, FIX);
        const foot = frameAfterKey({ loop: null, band }, 'ArrowUp', 'near', ground)!.band!;
        assert.ok(foot.low > 0 && foot.low < 100 && foot.high === 2000, `the foot goes up from the axis's own, ${foot.low}. ${FIX}`);
    }
});

test('the key that narrows a band narrows a narrow one too, to a hertz', () => {
    const FIX = 'Fix: frameAfterKey in src/webview/screens/loopDrag.ts';
    for (const [low, high] of [[40, 45], [45, 50], [48, 54]]) {
        const top = frameAfterKey({ loop: null, band: { low, high } }, 'ArrowDown', 'far', LOG)?.band, foot = frameAfterKey({ loop: null, band: { low, high } }, 'ArrowUp', 'near', LOG)?.band;
        assert.ok(top && top.low === low && top.high < high && top.high > low, `${low}-${high} Hz: ${JSON.stringify(top)}. ${FIX}`);
        assert.ok(foot && foot.high === high && foot.low > low && foot.low < high, `${low}-${high} Hz: ${JSON.stringify(foot)}. ${FIX}`);
    }
    assert.equal(frameAfterKey({ loop: null, band: { low: 40, high: 41 } }, 'ArrowDown', 'far', LOG), null, 'a hertz is the least');
});
