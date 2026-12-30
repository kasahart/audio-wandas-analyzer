import assert from 'node:assert/strict';
import test from 'node:test';
import { AnalysisClient, executeLazyAnalysis } from '../shared/analysis/analysisClient';
import type { BackendCommand, BackendPayload, BackendResult } from '../shared/protocol/backendProtocol';
import { CURSOR_LANE, cursorLane, cursorLineId, cursorLineOf, cursorSpectrum, harmonicOf, harmonicsAfterClick, heldLineId, heldLineOf, type CursorSpectrumLine, type HarmonicsClick } from '../webview/charts/cursorSpectrum';

const FS = { unit: 'FS', ref: 1, label: 'dBFS' };
const PA = { unit: 'Pa', ref: 2e-5, label: 'dB SPL' };
const line = (track: string, channel: number, level = FS, calibrated = false): CursorSpectrumLine => ({ id: cursorLineId(track, channel), key: `key-${track}-${channel}`, level, calibrated });

test('the cursor spectrum declares its lines in the rows\' order on one lane when they share a unit and reference', () => {
    const spec = cursorSpectrum([line('t1', 0), line('t1', 1), line('t2', 0)]);
    assert.ok(spec);
    assert.deepEqual(spec.lanes.map(lane => [lane.id, lane.kind, lane.axis]), [[CURSOR_LANE, 'lines', undefined]], 'one lane, on the figure\'s own axis: the same picture as before');
    assert.deepEqual(spec.lanes[0].lines, [
        { id: 't1:0', of: { key: 'key-t1-0' } },
        { id: 't1:1', of: { key: 'key-t1-1' } },
        { id: 't2:0', of: { key: 'key-t2-0' } },
    ], 'declared, and so drawn, in the rows\' order: the order never follows the levels');
    assert.deepEqual(spec.keys[0], { key: 'key-t1-0', state: 'usable', version: 'key-t1-0', level: FS, calibrated: false }, 'a kept answer\'s version is its key');
});

test('recordings in other units or references are each on a lane of their own, in the order first declared', () => {
    const spec = cursorSpectrum([line('t1', 0, PA, true), line('t2', 0), line('t3', 0, PA, true), line('t2', 1)]);
    assert.ok(spec);
    assert.deepEqual(spec.lanes.map(lane => [lane.id, lane.axis, lane.lines.map(found => found.id)]), [
        [cursorLane(0), 'own', ['t1:0', 't3:0']],
        [cursorLane(1), 'own', ['t2:0', 't2:1']],
    ], 'no recording is left out: each unit and reference has its own value axis');
    // A calibrated and an uncalibrated recording in one unit and reference share a lane (仕様 2): the words differ, not the axis.
    const mixed = cursorSpectrum([line('t1', 0, FS, true), line('t2', 0, FS, false)]);
    assert.equal(mixed?.lanes.length, 1);
});

test('a line held is drawn behind the cursor\'s lines of its unit and never changes which lane is first; alone it is a figure (R6)', () => {
    const held = { ...line('t2', 0), id: heldLineId('t2', 0), key: 'then' };
    const spec = cursorSpectrum([line('t1', 0, PA, true), line('t2', 0)], null, true, null, [held]);
    assert.deepEqual(spec?.lanes.map(lane => lane.lines.map(found => found.id)), [['t1:0'], ['held:t2:0', 't2:0']], 'Rule: a held line is declared first in its lane, so the cursor\'s are drawn over it (docs/display-rules/R06.md). Fix: cursorSpectrum (charts/cursorSpectrum.ts).');
    assert.deepEqual(spec?.lanes[1].lines[0], { id: 'held:t2:0', of: { key: 'then' }, beside: 't2:0' }, 'a read of either says both levels');
    assert.deepEqual(spec?.keys.map(key => key.key).sort(), ['key-t1-0', 'key-t2-0', 'then']);
    assert.deepEqual(cursorSpectrum([], null, true, null, [held])?.lanes.map(lane => lane.lines.length), [1], 'the cursor is outside every recording');
    assert.deepEqual([heldLineOf(held.id), heldLineOf('t2:0'), cursorLineOf('t2:0')], [{ track: 't2', channel: 0 }, null, { track: 't2', channel: 0 }]);
});

test('with no line there is no spec, and two tracks of one kept answer list its key once', () => {
    assert.equal(cursorSpectrum([]), null);
    const same = cursorSpectrum([{ ...line('t1', 0), key: 'k' }, { ...line('t2', 0), key: 'k' }]);
    assert.deepEqual(same?.keys.map(key => key.key), ['k']);
    assert.deepEqual(same?.lanes[0].lines.map(found => found.id), ['t1:0', 't2:0'], 'each track keeps its own line');
});

test('each lane names its lines\' whole-file STFT extents for its level axis, each once, and none when none is known (#1060)', () => {
    const spec = cursorSpectrum([{ ...line('t1', 0), extent: 'x1' }, { ...line('t2', 0), extent: 'x2' }, { ...line('t3', 0, PA, true), extent: 'x3' }, { ...line('t2', 1), extent: 'x2' }]);
    assert.deepEqual(spec?.lanes.map(lane => [lane.id, lane.scaleWith]), [[cursorLane(0), ['x1', 'x2']], [cursorLane(1), ['x3']]], 'a lane of one unit names its own lines\' extents: the axis stays still as the cursor moves');
    assert.deepEqual(spec?.keys.filter(key => key.key.startsWith('x')), [
        { key: 'x1', state: 'usable', version: 'x1' }, { key: 'x2', state: 'usable', version: 'x2' }, { key: 'x3', state: 'usable', version: 'x3' },
    ], 'named for the scale only: no level, never a line');
    assert.deepEqual(cursorSpectrum([line('t1', 0)])?.lanes.map(lane => 'scaleWith' in lane), [false], 'without an extent (bands, a row not shown) the axis is of the lines alone');
});

test('the harmonic lines are declared on the lane of the line they are of, and not at all once that line is gone', () => {
    const one = cursorSpectrum([line('t1', 0), line('t2', 0)], { line: 't2:0', at: 120 });
    assert.deepEqual(one?.lanes.map(lane => lane.harmonics), [{ line: 't2:0', at: 120 }]);
    const two = cursorSpectrum([line('t1', 0, PA, true), line('t2', 0)], { line: 't2:0', at: 120 });
    assert.deepEqual(two?.lanes.map(lane => [lane.id, lane.harmonics]), [[cursorLane(0), undefined], [cursorLane(1), { line: 't2:0', at: 120 }]], 'only the lane that has the line');
    const gone = cursorSpectrum([line('t1', 0)], { line: 't2:0', at: 120 });
    assert.deepEqual(gone?.lanes.map(lane => 'harmonics' in lane), [false], 'a hidden track\'s line is no line of the spec: the figure service would refuse harmonics of it');
    assert.deepEqual(cursorSpectrum([line('t1', 0)])?.lanes.map(lane => 'harmonics' in lane), [false]);
});

test('a click starts the harmonic lines from the peak mark beside it, else from the place clicked, and a click on their first line takes them away', () => {
    // 0 to 4 kHz shown on a linear axis: a mark is beside a click within 2 % of it (80 Hz).
    const click = (x: number, more: Partial<HarmonicsClick> = {}): HarmonicsClick => {
        const made = { line: 't1:0', x, near: true, lane: ['t1:0', 't2:0'], range: [0, 4000] as const, log: false, peaks: [500, 1000], ...more };
        // The lane's marks: those of the line clicked, unless the case names the lane's own.
        return { marks: made.peaks.map(at => ({ line: made.line, at })), ...made };
    };
    assert.deepEqual(harmonicsAfterClick(null, click(540)), { line: 't1:0', at: 500 }, 'the mark beside the click, not the bin under the pointer');
    assert.deepEqual(harmonicsAfterClick(null, click(760)), { line: 't1:0', at: 760 }, 'between two marks and beside neither: the place itself');
    assert.deepEqual(harmonicsAfterClick(null, click(940)), { line: 't1:0', at: 1000 }, 'the nearer of two marks');
    assert.deepEqual(harmonicsAfterClick(null, click(540, { peaks: [] })), { line: 't1:0', at: 540 }, 'a line with no mark (1/N-octave bands)');
    const shown = { line: 't1:0', at: 500 };
    assert.equal(harmonicsAfterClick(shown, click(520)), null, 'on the first line of the lines shown: taken away');
    assert.deepEqual(harmonicsAfterClick(shown, click(1010)), { line: 't1:0', at: 1000 }, 'elsewhere on the same line: they start from there');
    assert.deepEqual(harmonicsAfterClick(shown, click(520, { line: 't2:0', peaks: [] })), { line: 't2:0', at: 520 }, 'another line at the same place: that line\'s, not taken away');
    assert.equal(harmonicsAfterClick(shown, click(0)), shown, 'a click at 0 Hz has no multiple: nothing changes');
    // The plot's empty part: the figure reads the point under the pointer (near false), which the user did not click.
    const rule = 'Rule: only a click on a line or beside a peak mark starts harmonic lines; one in the plot\'s empty part starts none. Fix: harmonicsAfterClick (charts/cursorSpectrum.ts).';
    assert.equal(harmonicsAfterClick(null, click(760, { near: false })), null, `a click on no line drew harmonic lines. ${rule}`);
    assert.equal(harmonicsAfterClick(shown, click(2000, { near: false })), shown, `a click on no line moved the harmonic lines. ${rule}`);
    assert.equal(harmonicsAfterClick(null, click(540, { near: false, peaks: [] })), null, `a click on no line of a line with no mark drew harmonic lines. ${rule}`);
    // Another lane (a recording in another unit): the lines are not drawn there, so its empty part takes nothing away.
    assert.equal(harmonicsAfterClick(shown, click(520, { near: false, line: 't3:0', lane: ['t3:0'], peaks: [] })), shown, `a click in the empty part of a lane without the harmonic lines took them away. ${rule}`);
    // The steep side of a peak: on the drawn line but far from its points, so the read is not near. Beside the mark across, it is the peak's.
    assert.deepEqual(harmonicsAfterClick(null, click(505, { near: false })), { line: 't1:0', at: 500 }, 'the side of a peak, beside its mark across: from the mark');
    assert.deepEqual(harmonicsAfterClick(shown, click(1010, { near: false })), { line: 't1:0', at: 1000 }, 'the side of another peak: they start from its mark');
    // Low on a peak's side another line's floor is nearer in height, so the read names that line: the mark says whose peak it is.
    assert.deepEqual(harmonicsAfterClick(null, click(1005, { near: false, line: 't2:0', peaks: [], marks: [{ line: 't1:0', at: 500 }, { line: 't1:0', at: 1000 }] })), { line: 't1:0', at: 1000 },
        `the side of a peak, read as another line of the lane, started no harmonic lines. ${rule}`);
    // Two lines with a mark at the same frequency: the line read is the one clicked, not the first declared.
    assert.deepEqual(harmonicsAfterClick(null, click(1005, { near: false, line: 't2:0', peaks: [1000], marks: [{ line: 't1:0', at: 1000 }, { line: 't2:0', at: 1000 }] })), { line: 't2:0', at: 1000 },
        'the side of a peak two lines share: the lines are of the line read');
    // The line read has a mark within reach, but another line's mark is nearer across: the nearer one is the peak clicked.
    assert.deepEqual(harmonicsAfterClick(null, click(1005, { near: false, line: 't2:0', peaks: [1060], marks: [{ line: 't1:0', at: 1000 }, { line: 't2:0', at: 1060 }] })), { line: 't1:0', at: 1000 },
        'the side of a peak, with a further mark on the line read: from the nearer mark');
    assert.equal(harmonicsAfterClick(shown, click(520, { near: false, line: 't2:0' })), null, 'anywhere along the height of the first line, whichever line is under the pointer: taken away');
    // Zoomed in to 400 to 600 Hz, 2 % is 4 Hz: 540 Hz is no longer beside the 500 Hz mark.
    assert.deepEqual(harmonicsAfterClick(null, click(540, { range: [400, 600] })), { line: 't1:0', at: 540 });
    // On a log axis the reach is a share of the axis's logarithm: 20 Hz to 20 kHz is three decades, 2 % of them a factor of 1.148.
    assert.deepEqual(harmonicsAfterClick(null, click(110, { range: [20, 20000], log: true, peaks: [100] })), { line: 't1:0', at: 100 });
    assert.deepEqual(harmonicsAfterClick(null, click(120, { range: [20, 20000], log: true, peaks: [100] })), { line: 't1:0', at: 120 });
});

test('a harmonic guide line names its multiple; any other guide line names none', () => {
    assert.equal(harmonicOf({ id: 'harmonic:1' }), 1);
    assert.equal(harmonicOf({ id: 'harmonic:10' }), 10);
    assert.equal(harmonicOf({ id: 'peak:t1:0:1' }), null);
    assert.equal(harmonicOf({ id: 'threshold' }), null);
    assert.equal(harmonicOf({}), null);
});

test('a line id names its track and channel', () => {
    assert.deepEqual(cursorLineOf(cursorLineId('track:7', 2)), { track: 'track:7', channel: 2 });
    assert.equal(cursorLineOf('base'), null);
});

test('a slice request that asks for kept answers is answered with keys and no value', async () => {
    const client = new class extends AnalysisClient {
        calls: Array<{ command: BackendCommand; payload: unknown }> = [];
        protected async request<K extends BackendCommand>(command: K, payload: BackendPayload<K>): Promise<BackendResult<K>> {
            this.calls.push({ command, payload });
            return { filePath: 'source', channels: [{ channelIndex: 0, level: FS, key: 'k0' }], windowStartNorm: 0.4, windowEndNorm: 0.6, window: 'hann',
                calibrationSignature: 'c', analysisRevision: 4, sourceVersion: 'v2', stftSignature: '512/128/hann', bandsPerOctave: 3 } as unknown as BackendResult<K>;
        }
    }();
    const reply = await executeLazyAnalysis(client, { type: 'request-spectrum-slice', filePath: 'source', sourceVersion: 'v1', trackIndex: 2, requestId: 'r',
        analysisId: 'a', settingsSignature: 's', cursorNorm: 0.5, bandsPerOctave: 3, answers: 'linear' }, { stftOptions: { nFft: 512, overlapPercent: 75, window: 'hann' }, analysisRevision: 4 });
    assert.equal(client.calls[0].command, 'cursor-answers');
    assert.deepEqual(client.calls[0].payload, { filePath: 'source', cursorNorm: 0.5, scale: 'linear', bandsPerOctave: 3,
        stftOptions: { nFft: 512, overlapPercent: 75, window: 'hann' }, sourceVersion: 'v1', analysisRevision: 4 });
    assert.deepEqual(reply, { type: 'cursor-answers-result', requestId: 'r', analysisId: 'a', settingsSignature: 's', trackIndex: 2, filePath: 'source',
        sourceVersion: 'v2', stftSignature: '512/128/hann', analysisRevision: 4, cursorNorm: 0.5, scale: 'linear',
        channels: [{ channelIndex: 0, level: FS, key: 'k0' }], windowStartNorm: 0.4, windowEndNorm: 0.6, window: 'hann', bandsPerOctave: 3 });
});

test('with the peak marks turned off every lane says so and asks for no harmonic lines', () => {
    const lines = [line('t1', 0), line('t2', 0, PA, true)];
    assert.deepEqual(cursorSpectrum(lines)?.lanes.map(lane => 'peaks' in lane), [false, false], 'on (the default): the spec is as before');
    const off = cursorSpectrum(lines, { line: 't1:0', at: 120 }, false);
    assert.deepEqual(off?.lanes.map(lane => [lane.peaks, 'harmonics' in lane]), [[false, false], [false, false]]);
});
