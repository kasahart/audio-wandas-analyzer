import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import type { ChannelSummary, SpectrogramDisplaySettings } from '../shared/analysis/analysisTypes';
import { getStrings } from '../shared/i18n/strings';
import type { ScreenRow } from '../webview/screens/trackRowsScreen';
import type { ComparisonTrackState } from '../webview/runtime/common/types';
import type { RangePopover, RangePopoverRequest } from '../webview/shell/rangePopover';
import { createLinkedScales } from '../webview/runtime/tracks/linkedScales';
import { createRowsWindow } from '../webview/runtime/tracks/rowsWindow';
import { TrackStore } from '../webview/runtime/tracks/trackStore';
import { WaveformView } from '../webview/runtime/tracks/waveformView';

const channel = (peakAbsolute: number, unit: string): ChannelSummary => ({ peakAbsolute, unit }) as ChannelSummary;
const recording = (filePath: string, channels: ChannelSummary[], more: Partial<ComparisonTrackState> = {}): ComparisonTrackState => ({ filePath, channels, durationSeconds: 10, sampleRateHz: 48000, ...more }) as unknown as ComparisonTrackState;
const row = (index: number): ScreenRow => ({ index }) as unknown as ScreenRow;

/** Three recordings (two in Pa, one in m/s²) and what the rows show of them. */
function mount() {
    const { window } = new JSDOM('<!doctype html><body><button data-action="link-scales"></button><button id="btn-zoom-to-selection"></button><div id="ruler-row"><canvas id="ruler-canvas"></canvas></div><div id="tracks-wrapper"><div class="track-header"></div><div class="track-row-figure"></div></div></body>');
    const document = window.document, calls: string[] = [];
    const results = [recording('/a.wav', [channel(2, 'Pa')]), recording('/b.wav', [channel(4, 'Pa')], { sampleRateHz: 8000 }), recording('/c.wav', [channel(9, 'm/s2')])];
    const store = new TrackStore(results, () => ({ offsetSeconds: 0, hidden: false }));
    const scales = createLinkedScales({ document, trackStore: store, on: false, changed: on => { calls.push(`linked ${on}`); } });
    const view = new WaveformView();
    let display = {} as SpectrogramDisplaySettings, asked: RangePopoverRequest | null = null;
    const heard = { loop: null as { start: number; end: number } | null, band: null as { low: number; high: number } | null };
    const rows = createRowsWindow({
        document, window: window as unknown as Window, strings: getStrings('en'), view, trackStore: { globalSpan: () => ({ startSec: 0, endSec: 10, spanSec: 10 }) },
        resultAt: index => results[index], peakFor: scales.peakFor, levelOf: of => of?.unit ?? '',
        display: () => display, setDisplay: next => { display = next; calls.push('display'); },
        loop: () => heard.loop, band: () => heard.band, topFrequency: () => 24000, headerWidth: () => 100, axisWidth: 64, plotWidth: () => null,
        timePopover: () => ({ open: (request: RangePopoverRequest) => { asked = request; } }) as unknown as RangePopover,
        away: () => false, stopFollowing: () => { calls.push('stays'); }, said: () => { calls.push('said'); }, redraw: () => { calls.push('redrawn'); },
    });
    return { document, results, store, scales, view, rows, calls, heard, display: () => display, asked: () => asked };
}

test('linked, a row\'s amplitude is in parts of the largest peak of its unit among the rows displayed', () => {
    const { document, results, store, scales, calls } = mount();
    const peaks = (): number[] => results.map(result => scales.peakFor((result.channels)[0]));
    assert.deepEqual([peaks(), scales.linked()], [[2, 4, 9], null]);
    scales.toggle();
    assert.deepEqual([peaks(), scales.linked()?.map(track => track.filePath), calls], [[4, 4, 9], ['/a.wav', '/b.wav', '/c.wav'], ['linked true']]);
    assert.equal(document.querySelector('[data-action="link-scales"]')?.getAttribute('aria-pressed'), 'true');
    store.require(store.displayOrder[1]).runtime.hidden = true;
    scales.forgetPeaks();
    assert.deepEqual([peaks(), scales.linked()?.length], [[2, 2, 9], 2]);
    assert.equal(scales.peakFor(undefined), 1, 'a channel with no peak is drawn at ±1');
});

test('an amplitude typed on a row is every row\'s of its unit, exactly as typed; a row of another unit keeps its own', () => {
    const { rows } = mount();
    assert.deepEqual(rows.axes.amplitude(row(0), 0), [null, null]);
    rows.axes.setAmplitude(row(0), 0, [-0.3, 1.7]);
    assert.deepEqual([0, 1, 2].map(index => rows.axes.amplitude(row(index), 0)), [[-0.3, 1.7], [-0.3, 1.7], [null, null]]);
    rows.axes.setAmplitude(row(0), 0, null);
    assert.deepEqual(rows.axes.amplitude(row(0), 0), [null, null]);
});

test('a colour range typed on a row is the rows\' of its level only', () => {
    const { rows } = mount();
    rows.axes.setColour(row(2), 0, [-80, 0]);
    assert.deepEqual([0, 2].map(index => rows.axes.colour(row(index), 0)), [[null, null], [-80, 0]]);
});

test('a band zoomed into goes up to the recording\'s own Nyquist and leaves with a reset; one typed is the display\'s setting', () => {
    const { rows, display } = mount();
    rows.axes.setFrequency(row(1), [500, null], false);
    assert.deepEqual([rows.axes.frequency(row(1)), rows.band()], [[500, 4000], { lowHz: 500, highHz: 4000 }]);
    rows.reset();
    assert.deepEqual([rows.axes.frequency(row(1)), rows.band()], [[null, null], null]);
    rows.axes.setFrequency(row(1), [500, null], false);
    rows.axes.setFrequency(row(1), [0, 1000], true);
    assert.deepEqual([rows.band(), display().minFrequencyHz, display().maxFrequencyHz, rows.axes.frequency(row(1))], [null, null, 1000, [null, 1000]]);
});

test('zooming to what is listened to shows its loop and its band with a little room, no further than the recordings go', () => {
    const { document, rows, view, heard, calls } = mount();
    const button = document.getElementById('btn-zoom-to-selection') as HTMLButtonElement;
    rows.toSelection();
    rows.syncSelectionButton();
    assert.deepEqual([calls, button.disabled], [[], true]);
    heard.loop = { start: 0.4, end: 0.6 };
    heard.band = { low: 100, high: 23900 };
    rows.toSelection();
    rows.syncSelectionButton();
    assert.ok(view.start < 0.4 && view.end > 0.6 && view.end - view.start < 0.25);
    assert.deepEqual([rows.band(), button.disabled, calls], [{ lowHz: 0, highHz: 24000 }, false, ['stays', 'said', 'redrawn']]);
});

test('the wheel zooms the rows\' time on the ruler and beside the rows, never on a Figure, which takes it itself', () => {
    const { document, rows } = mount();
    const wrapper = document.getElementById('tracks-wrapper')!;
    wrapper.getBoundingClientRect = () => ({ left: 0, width: 500 }) as DOMRect;
    assert.equal(rows.wheelAt(document.querySelector('.track-row-figure'), 300), null);
    assert.equal(rows.wheelAt(document.getElementById('ruler-canvas'), 0)?.axis, 'x');
    assert.deepEqual([rows.wheelAt(document.querySelector('.track-header'), 200)?.point.fx, rows.wheelAt(document.querySelector('.track-header'), 50)?.point.fx], [0.25, 0.5]);
});

test('the time typed on the ruler is in seconds of the tracks', () => {
    const { rows, view, asked } = mount();
    rows.setTime({ x: { start: 0.2, end: 0.5 }, y: { start: 0, end: 1 } });
    assert.equal(rows.openTimeRange(0, 0), true);
    assert.ok(asked());
    assert.deepEqual(view.timeRange(), { start: 0.2, end: 0.5 });
    rows.setTime(null);
    assert.deepEqual(view.timeRange(), { start: 0, end: 1 });
});
