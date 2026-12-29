import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { createAnalysisIds } from '../webview/runtime/common/analysisIds';
import type { ComparisonTrackState } from '../webview/runtime/common/types';
import { createCursorPlace } from '../webview/runtime/tracks/cursorPlace';
import { LaneViewState } from '../webview/runtime/tracks/laneViewState';
import { pairChannels, pairRange } from '../webview/runtime/tracks/pairChannels';
import { rowHint, rowSays, showRowFigures } from '../webview/runtime/tracks/rowsOnPage';
import type { ScreenRow } from '../webview/screens/trackRowsScreen';
import { SpectrogramSettingsStore } from '../webview/runtime/tracks/spectrogramSettingsStore';
import { TrackStore } from '../webview/runtime/tracks/trackStore';

const STR = getStrings('en');

/** The tracks' time is 2 s to 12 s. */
function mount() {
    const { document } = new JSDOM('<!doctype html><body><i id="cursor-display"></i><div id="tracks-wrapper"></div></body>').window;
    const calls: string[] = [], store = { globalSpan: () => ({ startSec: 2, endSec: 12, spanSec: 10 }) };
    const say = (what: string) => () => { calls.push(what); };
    const place = createCursorPlace({ document, store, view: () => view, left: say('stale'), moved: say('moved'), askAtCursor: say('ask') });
    const view: LaneViewState = new LaneViewState({ scheduleRender: say('all'), scheduleCursorRender: say('cursor'), showTime: place.show, loopChanged: () => undefined });
    return { place, view, calls, store, readout: () => document.getElementById('cursor-display')?.textContent, at: () => document.getElementById('tracks-wrapper')?.dataset.cursorAt };
}

test('the cursor moves with its readout; while playing the spectra asked keep up with it', () => {
    const { place, view, calls, readout, at } = mount();
    place.move(0.5);
    assert.deepEqual([view.cursor, at(), calls.splice(0)], [0.5, '7', ['stale', 'all', 'moved']]);
    const there = readout();
    place.move(0.6, true);
    assert.deepEqual(calls.splice(0), ['cursor', 'moved']);
    assert.notEqual(readout(), there);
    place.settleAt(7);
    assert.deepEqual([view.cursor, readout(), calls.at(-1)], [0.5, there, 'ask']);
    place.settleAt(99);
    assert.equal(view.cursor, 1);
    view.setHover(0.5);
    place.show(0);
    place.showNow();
    assert.equal(readout(), there, 'the pointer\'s time before the cursor\'s');
});

test('each analysis has a name of its own in the page\'s session', () => {
    const ids = createAnalysisIds(), first = ids.now();
    assert.equal(ids.now(), first);
    ids.next();
    assert.notEqual(ids.now(), first);
    assert.ok(first.includes(ids.session) && ids.now().includes(ids.session));
});

test('a pair is made of the channels of the rows shown, over the loop in the tracks\' time', () => {
    const recording = (filePath: string, channels: number, error?: string) => ({ filePath, error, channels: Array.from({ length: channels }, (_, index) => ({ index })) }) as unknown as ComparisonTrackState;
    const store = new TrackStore([recording('/a.wav', 2), recording('/b.wav', 1), recording('/c.wav', 1, 'not read')], () => ({ offsetSeconds: 0, hidden: false }));
    const looks = { short: (result: ComparisonTrackState, index: number) => `${result.filePath} ${index}`, colour: (index: number) => `#${index}` };
    assert.deepEqual(pairChannels(store, looks).map(item => [item.label, item.color, item.channelIndex]), [['/a.wav 0', '#0', 0], ['/a.wav 1', '#0', 1], ['/b.wav 0', '#1', 0]]);
    store.require(store.activeIds()[0]).runtime.hidden = true;
    assert.deepEqual(pairChannels(store, looks).map(item => item.filePath), ['/b.wav']);
    assert.deepEqual([pairRange(mount().store, null), pairRange(mount().store, { start: 0.1, end: 0.5 })], [null, { startSeconds: 3, endSeconds: 7 }]);
});

test('a row says why it draws nothing, a file written again before all else, and what a press on it does', () => {
    const row = (changed: boolean) => ({ changed }) as unknown as ScreenRow;
    assert.equal(rowSays(STR, 'failed', 'x', row(true)), STR.sourceChangedLane);
    assert.equal(rowSays(STR, 'too-large', undefined, row(false)), STR.rowTooLarge);
    assert.equal(rowSays(STR, 'too-short', undefined, row(false)), STR.rowTooShort);
    // The overlap named is one that ⚙ offers.
    assert.equal(rowSays(STR, 'no-memory', '70', row(false)), STR.rowNoMemoryOverlap.replace('{overlap}', '67'));
    for (const none of [undefined, '40']) assert.equal(rowSays(STR, 'no-memory', none, row(false)), STR.rowNoMemory);
    const plain = { zoomArmed: false, touchPlays: false };
    assert.equal(rowHint(STR, 'axis', plain), STR.compareHintAxis);
    assert.equal(rowHint(STR, 'plot', plain), [STR.hintRowClickPlaces, STR.hintRowDrag, STR.hintDoubleClickResetZoom, STR.hintWheelGestures].join(' / '));
    assert.ok(rowHint(STR, 'plot', { ...plain, touchPlays: true }).startsWith(STR.hintRowClickPlays));
    assert.equal(rowHint(STR, 'plot', { zoomArmed: true, touchPlays: true }), STR.hintZoomDragRows);
});

test('a row with no Figure drawn gives up the frame\'s controls, one with a Figure keeps them', () => {
    const { window } = new JSDOM('<!doctype html><body><div id="tracks-wrapper"><div class="track-row-figure" id="drawn"><canvas data-figure></canvas></div><div class="track-row-figure" id="empty"></div></div></body>');
    const calls: string[] = [];
    showRowFigures({
        document: window.document, window: { devicePixelRatio: 1 }, shown: { rows: () => [], heights: () => ({ wave: 80, spec: 120 }) }, rows: { show: () => { calls.push('show'); } },
        controls: { choose: () => { calls.push('choose'); }, leave: host => { calls.push('leave ' + host.id); } },
    });
    assert.deepEqual(calls, ['choose', 'show', 'leave empty']);
    assert.equal(window.document.getElementById('tracks-wrapper')?.style.getPropertyValue('--row-spec'), '120px');
});

test('the spectra take the ends typed for the spectrogram, and none that is not', () => {
    const range = (display: { dbMin: number | null; dbMax: number | null; maxFrequencyHz: number | null }) => new SpectrogramSettingsStore({ auto: true, stft: { nFft: 1024, overlapPercent: 75, window: 'hann' }, display }).spectraRange();
    assert.deepEqual(range({ dbMin: null, dbMax: null, maxFrequencyHz: null }), {});
    assert.deepEqual(range({ dbMin: -60, dbMax: null, maxFrequencyHz: 4000 }), { across: [null, 4000], up: [-60, null] });
    assert.deepEqual(range({ dbMin: null, dbMax: null, maxFrequencyHz: 0 }), {});
});
