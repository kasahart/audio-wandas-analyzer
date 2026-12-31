import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { TRACK_SPECTROGRAM_LANE, TRACK_WAVE_LANE } from '../webview/charts/trackRow';
import type { TrackRowsReply, TrackRowsTrack } from '../webview/screens/trackRows';
import type { ScreenRow } from '../webview/screens/trackRowsScreen';
import type { ComparisonTrackState } from '../webview/runtime/common/types';
import { createRowLayer } from '../webview/runtime/tracks/rowLayer';
import { createShownRows } from '../webview/runtime/tracks/shownRows';
import { trackRowFigureId } from '../webview/runtime/tracks/trackCanvasIds';
import { TrackStore } from '../webview/runtime/tracks/trackStore';

const recording = (filePath: string, more: object = {}): ComparisonTrackState =>
    ({ filePath, fileName: filePath, durationSeconds: 10, sampleRateHz: 1000, channels: [{ index: 0, label: 'L' }], ...more }) as unknown as ComparisonTrackState;

/** Rows of 100 px in a view of 100 px; the second recording starts 10 s after the first. */
function mount() {
    const { window } = new JSDOM('<!doctype html><body><div id="tracks-wrapper"><div id="track-row-0"></div><div id="track-row-1"></div><div id="track-row-2"></div></div></body>');
    const document = window.document;
    const place = (id: string, top: number): void => { document.getElementById(id)!.getBoundingClientRect = () => ({ top, bottom: top + 100, height: 100 }) as DOMRect; };
    place('tracks-wrapper', 0); place('track-row-0', 0); place('track-row-1', 150); place('track-row-2', 250);
    const store = new TrackStore([recording('/a.wav'), recording('/b.wav'), recording('/c.wav')], () => ({ offsetSeconds: 0, hidden: false }));
    store.require(store.idAtProtocolIndex(1)!).runtime.offsetSeconds = 10;
    const page = { away: false, auto: true, zoom: { start: 0, end: 1 }, layout: { trackHeight: 200, waveShare: 0.5 } };
    const rows = createShownRows({
        document, strings: getStrings('en'), trackStore: store, titleOf: result => result.fileName, seriesName: result => `folder / ${result.fileName}`, colourOf: index => `#${index}`,
        away: () => page.away, zoom: page.zoom, layout: page.layout, autoStft: () => page.auto,
    });
    return { document, store, page, rows };
}

test('the rows within a screen of the view are drawn, each with the part of its file on the shared time axis', () => {
    const { rows, page } = mount();
    assert.deepEqual(rows.rows().map(row => [row.filePath, row.start, row.length, row.window]), [['/a.wav', 0, 0.5, [0, 20]], ['/b.wav', 0.5, 0.5, [-10, 10]]]);
    assert.equal(rows.rows()[0].name(0), 'folder · /a.wav');
    page.zoom.start = 0.25;
    assert.deepEqual(rows.rows()[0].window, [5, 20]);
    let every: string[] = [];
    rows.every(() => { every = rows.rows().map(row => row.filePath); });
    assert.deepEqual(every, ['/a.wav', '/b.wav', '/c.wav']);
    assert.equal(rows.inView(2), false, 'and only while it runs');
    page.away = true;
    assert.deepEqual(rows.rows(), []);
});

test('a hidden or failed recording has no row', () => {
    const { rows, store } = mount();
    store.require(store.idAtProtocolIndex(0)!).runtime.hidden = true;
    store.require(store.idAtProtocolIndex(1)!).result.error = 'not read';
    assert.deepEqual(rows.rows(), []);
});

test('each of a row\'s plots keeps room for its axis, and showing the comparison is no change of the heights (#1464)', () => {
    const { rows, page } = mount();
    assert.deepEqual(rows.heights(), { wave: 100, spec: 100 });
    page.layout.waveShare = 0.01;
    assert.deepEqual(rows.heights(), { wave: 40, spec: 160 });
    page.layout.waveShare = 0.99;
    assert.deepEqual(rows.heights(), { wave: 160, spec: 40 });
    page.away = true;
    assert.deepEqual(rows.heights(), { wave: 160, spec: 40 }, 'Rule: a spectrogram lane of no height is a setting of the rows (its answers are asked anew), which going to Compare is not. Fix: src/webview/runtime/tracks/shownRows.ts heights');
});

test('a zoom asks for frames of its own only with the automatic STFT', () => {
    const { rows, page } = mount();
    const whole = { durationSeconds: 10, sampleRateHz: 48000, hopSize: 480 } as TrackRowsReply;
    const track = { window: [4, 5], durationSeconds: 10 } as unknown as TrackRowsTrack;
    const asked = rows.frames.zoomWindow(track, whole, 400);
    assert.ok(asked && asked.startNorm < 0.4 && asked.endNorm > 0.5);
    assert.equal(rows.frames.serves(track, whole, null, 400), false);
    assert.equal(rows.frames.serves(track, whole, asked, 400), true);
    page.auto = false;
    assert.equal(rows.frames.zoomWindow(track, whole, 400), null);
});

test('the layer draws the window of the cursor spectrum on the waveform only, and forgets it without a spectrum', () => {
    const { window } = new JSDOM(`<!doctype html><body><div id="${trackRowFigureId(0, 0)}"><canvas class="track-row-layer"></canvas></div></body>`);
    const document = window.document, calls: string[] = [];
    let lane = '';
    const ctx = new Proxy({}, {
        get: (_target, name) => name === 'translate' ? (_x: number, y: number) => { lane = y === 0 ? 'wave' : 'spectrogram'; }
            : (...given: unknown[]) => { if (name === 'fillRect' || name === 'setLineDash') calls.push(`${lane} ${name === 'fillRect' ? 'band' : 'line'} ${JSON.stringify(given)}`); },
        set: () => true,
    });
    document.querySelector('canvas')!.getContext = (() => ctx) as never;
    const heard = { silent: false, forgotten: 0 };
    const paint = createRowLayer({
        document, window: window as unknown as Window, rows: { inspect: () => null, frameBox: () => null },
        cursor: () => 0.5, loop: () => null, shown: () => ({ start: 0, end: 1 }), frameDragged: () => false, banded: () => false, regionOff: () => false,
        picture: { paintFrame: () => { calls.push('frame'); }, frameWords: () => null }, controls: { row: () => null, place: () => { calls.push('controls'); } },
        windowBands: { windowBand: () => ({ startNorm: 0.4, endNorm: 0.405, window: 'hann' }), forgetWindowBands: () => { heard.forgotten++; } },
        held: { span: () => null }, noSpectrum: () => heard.silent, light: () => false,
    });
    const lanes = [{ id: TRACK_WAVE_LANE, frame: { left: 0, top: 0, width: 100, height: 40 }, guides: [] }, { id: TRACK_SPECTROGRAM_LANE, frame: { left: 0, top: 50, width: 100, height: 40 }, guides: [] }];
    const row = { id: 'one', index: 0 } as unknown as ScreenRow;
    paint(row, 0, lanes);
    assert.deepEqual(calls.map(call => call.split(' ').slice(0, 2).join(' ')), ['wave band', 'wave line', 'spectrogram line']);
    calls.length = 0; heard.silent = true;
    paint(row, 0, lanes);
    assert.deepEqual(calls.map(call => call.split(' ').slice(0, 2).join(' ')), ['wave line', 'spectrogram line']);
    assert.equal(heard.forgotten, 1);
});
