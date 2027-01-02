import assert from 'node:assert/strict';
import test from 'node:test';
import { conditionKey } from '../shared/dataset/conditions';
import { createComparisonState } from '../webview/state/comparison';
import type { PeakOf } from '../webview/runtime/common/regionPeak';
import type { ComparisonTrackState, TrackId } from '../webview/runtime/common/types';
import { createComparedTracks } from '../webview/runtime/compare/comparedTracks';
import { lineKeys } from './helpers/lineKeys';

/** Tracks of 10 s by name: their channels and rate, hidden or failed ones too. */
function mount(files: Record<string, { channels?: number; rate?: number; hidden?: boolean; failed?: boolean; looked?: boolean }>, offsets: Record<string, number> = {}, members: ReturnType<Parameters<typeof createComparedTracks>[0]['entry']['members']> = []) {
    const asked: Array<readonly PeakOf[]> = [];
    const comparison = createComparisonState();
    const records = Object.entries(files).map(([name, file], index) => ({
        id: name as unknown as TrackId, protocolIndex: index, runtime: { hidden: file.hidden === true },
        result: { filePath: name, durationSeconds: 10, channelCount: file.channels ?? 1, sampleRateHz: file.rate ?? 48000, channels: Array.from({ length: file.channels ?? 1 }, () => ({})), ...(file.failed ? { error: 'x' } : {}) } as unknown as ComparisonTrackState,
    }));
    const compared = createComparedTracks({
        tracks: { displayOrder: records.map(record => record.id), isPassing: id => files[id as string].looked === true, require: id => records.find(record => record.id === id)! },
        comparison,
        entry: { stageChannel: path => (path.includes('#ch') ? Number(path.split('#ch')[1]) : null), basePaths: () => ['/base.wav'], members: () => members },
        color: index => `colour ${index}`, offsets: () => new Map(Object.entries(offsets)),
        peakTrack: index => ({ filePath: records[index].result.filePath }) as ReturnType<Parameters<typeof createComparedTracks>[0]['peakTrack']>,
        epochOf: path => `epoch of ${path}`,
        askPeak: of => { asked.push(of); return undefined; },
    });
    return { compared, comparison, asked };
}

test('a step is bounded by the shown tracks that could be read, and by nothing when there is none', () => {
    const { compared } = mount({ '/a.wav': { channels: 2, rate: 48000 }, '/b.wav': { channels: 4, rate: 44100 }, '/hidden.wav': { rate: 8000, hidden: true }, '/failed.wav': { rate: 96000, failed: true } });
    assert.deepEqual([compared.channels(), compared.rate(), compared.fastest()], [2, 44100, 48000]);
    const { compared: none } = mount({});
    assert.deepEqual([none.channels(), none.rate(), none.fastest()], [undefined, undefined, undefined]);
});

test('a file is a line for each role that holds a channel of it, else one line of its own', () => {
    const { compared, comparison } = mount({ '/a.wav': { channels: 2 }, '/b.wav': {} });
    comparison.setSlots(lineKeys('/a.wav#ch1', '/a.wav#ch2', null, null));
    assert.deepEqual(compared.lines().map(line => [line.key, line.filePath, line.color]), [['/a.wav#ch1', '/a.wav', 'colour 0'], ['/a.wav#ch2', '/a.wav', 'colour 0'], ['/b.wav', '/b.wav', 'colour 1']]);
});

test('a trigger\'s peak is of the compared channels, over the part of the region each recording has at its place', () => {
    const { compared, comparison, asked } = mount({ '/a.wav': { channels: 2 }, '/b.wav': {}, '/c.wav': {} }, { '/b.wav': 2 });
    comparison.setSlots(lineKeys('/a.wav#ch2', '/b.wav', null, null));
    compared.peak({ start: 1, end: 5 });
    assert.deepEqual(asked[0].map(of => [of.filePath, of.channels, of.startNorm, of.endNorm]), [['/a.wav', [1], 0.1, 0.5], ['/b.wav', [0], 0, 0.3]]);
    // Wholly before the second begins: it has no part of it.
    compared.peak({ start: 0, end: 1 });
    assert.deepEqual(asked[1].map(of => of.filePath), ['/a.wav']);
});

test('a trigger\'s peak is of a condition\'s recordings too, no tracks as they are; tracks beside it that are not compared are not in it', () => {
    const rule = 'Rule: a new trigger starts at half the peak of what is compared (docs/display-rules/R01.md). Fix: src/webview/runtime/compare/comparedTracks.ts peak()';
    const { compared, comparison, asked } = mount({ '/a.wav': {}, '/other.wav': {} }, {}, [{ key: '/c1.wav', read: true, seconds: 5 }, { key: '/c2.wav#ch2', read: true, seconds: 20 }, { key: '/c3.wav', read: false }, { key: '/a.wav', read: true, seconds: 10 }]);
    comparison.setSlots(lineKeys(null, conditionKey('csv:plan', 'A'), null, null));
    compared.peak({ start: 1, end: 2 });
    assert.deepEqual(asked[0].map(of => [of.filePath, of.channels, of.startNorm, of.endNorm, of.track?.calibrationSignature]), [
        ['/c1.wav', [], 0.2, 0.4, 'epoch of /c1.wav'], ['/c2.wav', [1], 0.05, 0.1, 'epoch of /c2.wav'], ['/a.wav', [], 0.1, 0.2, 'epoch of /a.wav'],
    ], rule);
    comparison.setSlots(lineKeys(null, conditionKey('csv:plan', 'A'), '/a.wav', null));
    compared.peak(null);
    assert.deepEqual(asked[1].map(of => of.filePath), ['/a.wav', '/c1.wav', '/c2.wav', '/a.wav'], rule);
    // Of a length not known a region has no place in the file: said to be unread, never left out.
    const unknown = mount({}, {}, [{ key: '/c1.wav', read: true }]);
    unknown.comparison.setSlots(lineKeys(null, conditionKey('csv:plan', 'A'), null, null));
    unknown.compared.peak({ start: 1, end: 2 });
    assert.equal(unknown.asked[0][0].track, null, rule);
});

test('the report names the recordings that stand at a time offset, a base among them, once each', () => {
    const { compared } = mount({}, { '/a.wav': 1.5, '/base.wav': -1, '/b.wav': 0 });
    assert.deepEqual(compared.offsets(lineKeys(null, '/a.wav', '/b.wav', null), true), [{ path: '/a.wav', seconds: 1.5 }, { path: '/base.wav', seconds: -1 }]);
});
