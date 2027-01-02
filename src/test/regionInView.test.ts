import assert from 'node:assert/strict';
import test from 'node:test';
import { createComparisonState } from '../webview/state/comparison';
import { LaneViewState } from '../webview/runtime/tracks/laneViewState';
import { createRegionInView } from '../webview/runtime/tracks/regionInView';
import { createPictureTouch } from '../webview/runtime/tracks/pictureTouch';
import { getStrings } from '../shared/i18n/strings';
import { conditionKey } from '../shared/dataset/conditions';
import type { TrackId } from '../webview/runtime/common/types';
import { lineKeys } from './helpers/lineKeys';

/** Two recordings of 4 s, the second at `offset`; the tracks' time span is `span`, as the page would work it out. */
function mount(offset = 0, members: Array<{ key: string; read: boolean; seconds?: number }> = []) {
    const span = { startSec: 0, endSec: 8, spanSec: 8 };
    const none = (): void => undefined;
    const view = new LaneViewState({ scheduleRender: none, scheduleCursorRender: none, showTime: none, loopChanged: none });
    const comparison = createComparisonState();
    const records = new Map(['/a.wav', '/b.wav'].map((path, index) => [path, { id: path as unknown as TrackId, result: { durationSeconds: 4 }, runtime: { hidden: false, offsetSeconds: index ? offset : 0 } }]));
    const region = createRegionInView({ view, comparison, tracks: { globalSpan: () => ({ ...span }), activeIds: () => [...records.values()].map(record => record.id), require: id => records.get(id)! }, recordOf: path => records.get(path), membersOf: () => members, shown: none });
    return { view, comparison, region, records, span };
}

test('the region keeps its seconds when the time span changes, the cursor too where an offset changed it', () => {
    const { view, comparison, region, span } = mount();
    region.setLoop({ start: 0.25, end: 0.5 });
    view.setCursor(0.25);
    region.cursorMoved();
    assert.deepEqual(comparison.region(), { start: 2, end: 4 });
    Object.assign(span, { endSec: 16, spanSec: 16 });
    region.keepTimes(true);
    assert.deepEqual(view.loop, { start: 0.125, end: 0.25 });
    assert.equal(view.cursor, 0.125);
    // Tracks shown or taken away: the cursor keeps its place in the span instead.
    Object.assign(span, { endSec: 8, spanSec: 8 });
    region.keepTimes(false);
    assert.deepEqual(view.loop, { start: 0.25, end: 0.5 });
    assert.equal(view.cursor, 0.125);
    assert.deepEqual(comparison.region(), { start: 2, end: 4 });
});

test('an event heard is the view\'s loop for a while, never the region', () => {
    const { view, comparison, region } = mount();
    region.setLoop({ start: 0.25, end: 0.5 });
    region.hear({ path: '/a.wav', start: 1, end: 1.5 }, { start: 0.125, end: 0.1875 });
    assert.deepEqual(view.loop, { start: 0.125, end: 0.1875 });
    assert.deepEqual(comparison.region(), { start: 2, end: 4 });
    region.show();
    assert.equal(region.event(), null);
    assert.deepEqual(view.loop, { start: 0.25, end: 0.5 });
});

test('the comparison is computed over the part of the region the recording compared has, else the next that has one', () => {
    const { region, comparison, records } = mount(3);
    comparison.setSlots(lineKeys(null, '/a.wav', '/b.wav', null));
    assert.deepEqual(region.reached({ start: 2, end: 6 }, '/b.wav'), { start: 3, end: 6 });
    assert.deepEqual(region.reached({ start: 5, end: 6 }, '/a.wav'), { start: 5, end: 6 });
    records.get('/b.wav')!.runtime.hidden = true;
    assert.deepEqual(region.reached({ start: 2, end: 6 }, '/b.wav'), { start: 2, end: 4 });
});

test('a condition compared has the region as far as its longest recording that could be read, whatever else is compared', () => {
    const rule = 'Rule: the region is computed as far as what is being compared has it (docs/display-rules/R06.md, 区間は一つ). Fix: reached in src/webview/runtime/tracks/regionInView.ts';
    const condition = conditionKey('csv:plan', 'A'), wide = { start: 0, end: 20 };
    const { region, comparison } = mount(0, [{ key: '/c1.wav', read: true, seconds: 6 }, { key: '/c2.wav', read: true, seconds: 10 }, { key: '/c3.wav', read: false, seconds: 15 }]);
    comparison.setSlots(lineKeys(null, '/a.wav', condition, null));
    assert.deepEqual(region.reached({ start: 1, end: 8 }, condition), { start: 1, end: 8 }, rule);
    assert.deepEqual(region.reached(wide, condition), { start: 0, end: 10 }, rule);
    assert.deepEqual(region.reached(wide, '/a.wav'), { start: 0, end: 4 }, rule);
    assert.deepEqual(region.reached({ start: 5, end: 8 }, '/a.wav'), { start: 5, end: 8 }, 'the recording does not reach it: the condition does');
    assert.deepEqual(mount(0, [{ key: '/c1.wav', read: true }]).region.reached(wide, condition), wide, 'a length not known cuts nothing');
});

function touchable(touchPlays: boolean) {
    const page = mount(), calls: string[] = [], pressed: Array<number | null> = [];
    const playback = { trackId: null as TrackId | null, waitingTrackId: null, soundsFrom: (id: TrackId, norm: number) => norm < 0.5, playFrom: (id: TrackId) => { calls.push(`plays ${String(id)}`); playback.trackId = id; }, stop: (id: TrackId) => { calls.push(`stops ${String(id)}`); } };
    const touch = createPictureTouch({
        window: { devicePixelRatio: 1 }, strings: getStrings('en'), layout: { touchPlays }, view: page.view, comparison: page.comparison, region: page.region,
        band: { now: () => null, heard: () => null, off: () => false }, playback, sounding: () => playback.trackId, recordOf: path => page.records.get(path),
        moveCursor: norm => page.view.setCursor(norm), askAtCursor: () => undefined, placeFrame: () => undefined, redraw: () => undefined,
        pressed: hz => { pressed.push(hz); return () => { pressed.push(-1); }; },
    });
    return { ...page, touch, calls, pressed };
}

test('a press inside the loop keeps it and plays on from there, one outside takes it away; both are taken back', () => {
    const { touch, view, region, calls } = touchable(true);
    region.setLoop({ start: 0.25, end: 0.5 });
    const back = touch.touched(0.3, 'a' as unknown as TrackId);
    assert.equal(touch.loopPlace(), 0.3);
    assert.deepEqual(calls, ['plays a']);
    back();
    assert.deepEqual([view.cursor, touch.loopPlace(), view.loop], [0, null, { start: 0.25, end: 0.5 }]);
    assert.deepEqual(calls, ['plays a', 'stops a']);
    const again = touch.touched(0.1, 'a' as unknown as TrackId);
    assert.equal(view.loop, null);
    again();
    assert.deepEqual(view.loop, { start: 0.25, end: 0.5 });
});

test('with "touch plays" off a press puts the cursor there silently', () => {
    const { touch, view, calls } = touchable(false);
    touch.touched(0.3, 'a' as unknown as TrackId);
    assert.equal(view.cursor, 0.3);
    assert.deepEqual(calls, []);
});

test('switched off, the region stays placed and playback goes round nothing; another region, or an event, is heard', () => {
    const { view, comparison, region, span } = mount();
    const loop = { start: 0.25, end: 0.5 }, placed = { start: 2, end: 4 };
    region.setLoop(loop);
    region.listenThrough(false);
    assert.deepEqual([view.loop, comparison.region(), region.heardLoop(), region.heard()], [loop, placed, null, null]);
    region.keepTimes(true);
    region.setLoop({ ...loop });
    assert.equal(region.off(), true, 'the same region put again (an undo, an offset): as it was');
    region.hear({ path: '/a.wav', start: 1, end: 1.5 }, { start: 0.125, end: 0.1875 });
    assert.deepEqual([region.off(), region.heardLoop()], [false, { start: 0.125, end: 0.1875 }]);
    region.show();
    assert.equal(region.off(), true);
    region.setLoop({ start: 0.25, end: 0.75 });
    assert.deepEqual(region.heard(), { start: 2, end: 6 });
    assert.equal(span.spanSec, 8);
});

test('a press anywhere leaves a region switched off where it is, and plays from the press', () => {
    const { touch, view, region, calls } = touchable(true);
    region.setLoop({ start: 0.25, end: 0.5 });
    region.listenThrough(false);
    for (const at of [0.1, 0.3]) {
        touch.touched(at, 'a' as unknown as TrackId);
        assert.deepEqual([view.loop, view.cursor, region.off()], [{ start: 0.25, end: 0.5 }, at, true], 'Rule: a region switched off is not lost to a press (docs/display-rules.md R1). Fix: src/webview/runtime/tracks/pictureTouch.ts touched');
    }
    assert.deepEqual(calls.filter(call => call.startsWith('plays')), ['plays a', 'plays a']);
});

test('a press that plays tells its frequency, one with no sound of its own tells none; taken back, its words are too', () => {
    const rule = 'Rule: what the band leaves out of a press\'s sound is said of the press that plays (docs/display-rules.md R1). Fix: touched in src/webview/runtime/tracks/pictureTouch.ts';
    const on = touchable(true), off = touchable(false);
    on.touch.touched(0.3, 'a' as unknown as TrackId, 440)();
    on.touch.touched(0.9, 'a' as unknown as TrackId, 440);
    off.touch.touched(0.3, 'a' as unknown as TrackId, 440);
    assert.deepEqual([on.pressed, off.pressed], [[440, -1, null], [null]], rule);
});
