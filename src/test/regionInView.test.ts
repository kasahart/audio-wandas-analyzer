import assert from 'node:assert/strict';
import test from 'node:test';
import { createComparisonState } from '../webview/state/comparison';
import { LaneViewState } from '../webview/runtime/tracks/laneViewState';
import { createRegionInView } from '../webview/runtime/tracks/regionInView';
import { createPictureTouch } from '../webview/runtime/tracks/pictureTouch';
import { getStrings } from '../shared/i18n/strings';
import type { TrackId } from '../webview/runtime/common/types';

/** Two recordings of 4 s, the second at `offset`; the tracks' time span is `span`, as the page would work it out. */
function mount(offset = 0) {
    const span = { startSec: 0, endSec: 8, spanSec: 8 };
    const none = (): void => undefined;
    const view = new LaneViewState({ scheduleRender: none, scheduleCursorRender: none, showTime: none, loopChanged: none });
    const comparison = createComparisonState();
    const records = new Map(['/a.wav', '/b.wav'].map((path, index) => [path, { id: path as unknown as TrackId, result: { durationSeconds: 4 }, runtime: { hidden: false, offsetSeconds: index ? offset : 0 } }]));
    const region = createRegionInView({ view, comparison, tracks: { globalSpan: () => ({ ...span }), activeIds: () => [...records.values()].map(record => record.id), require: id => records.get(id)! }, recordOf: path => records.get(path), shown: none });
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
    comparison.setSlots([null, '/a.wav', '/b.wav', null]);
    assert.deepEqual(region.reached({ start: 2, end: 6 }, '/b.wav'), { start: 3, end: 6 });
    assert.deepEqual(region.reached({ start: 5, end: 6 }, '/a.wav'), { start: 5, end: 6 });
    records.get('/b.wav')!.runtime.hidden = true;
    assert.deepEqual(region.reached({ start: 2, end: 6 }, '/b.wav'), { start: 2, end: 4 });
});

function touchable(touchPlays: boolean) {
    const page = mount(), calls: string[] = [];
    const playback = { trackId: null as TrackId | null, waitingTrackId: null, soundsFrom: (id: TrackId, norm: number) => norm < 0.5, playFrom: (id: TrackId) => { calls.push(`plays ${String(id)}`); playback.trackId = id; }, stop: (id: TrackId) => { calls.push(`stops ${String(id)}`); } };
    const touch = createPictureTouch({
        window: { devicePixelRatio: 1 }, strings: getStrings('en'), layout: { touchPlays }, view: page.view, comparison: page.comparison, region: page.region,
        band: { now: () => null }, playback, sounding: () => playback.trackId, recordOf: path => page.records.get(path),
        moveCursor: norm => page.view.setCursor(norm), askAtCursor: () => undefined, placeFrame: () => undefined, redraw: () => undefined,
    });
    return { ...page, touch, calls };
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
