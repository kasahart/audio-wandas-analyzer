import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import type { SummaryTrendResult } from '../shared/protocol/generated/backendProtocolSchema';
import { estimateText, planText, trendNotes } from '../webview/runtime/trendPanel';
import { trendLanes, trendSpec } from '../webview/screens/trendFigure';

const STR = getStrings('en');
const FIX = 'Fix: src/webview/runtime/trendPanel.ts';
const plan = { new: 0, changed: 0, unchanged: 0, failed: 0, missing: 0, absent: 0, secondsPerRow: null as number | null, jobs: 4 };
const line = (weighting: string, calibrated: boolean, key?: string, channel = 0): SummaryTrendResult['lines'][number] =>
    ({ ...(key ? { key } : {}), channel, weighting, unit: calibrated ? 'Pa' : '', ref: calibrated ? 2e-5 : 1, label: calibrated ? 'dB SPL' : 'dBFS', calibrated, count: key ? 3 : 1 });

test('before an update the view says how many recordings it would read, and for how long where a row was timed', () => {
    assert.equal(planText(STR, { ...plan, unchanged: 12, failed: 1 }), 'Summary is up to date (13 recordings)');
    assert.equal(planText(STR, { ...plan, new: 5, changed: 2 }), '7 recordings to read (5 new, 2 changed)', `${FIX}: no estimate before any row was timed`);
    // The backend's rule (summary_builds.py): rows × seconds of one process per row ÷ the processes they share.
    assert.equal(planText(STR, { ...plan, new: 1000, secondsPerRow: 2.4, jobs: 4 }), '1000 recordings to read (1000 new, 0 changed) · about 10 min');
    assert.equal(planText(STR, { ...plan, new: 2, secondsPerRow: 3, jobs: 8 }), '2 recordings to read (2 new, 0 changed) · about 3 s', 'two rows use two processes, not eight');
    assert.deepEqual([0.2, 89, 90, 5400, 86400].map(seconds => estimateText(STR, seconds)), ['1 s', '89 s', '2 min', '2 h', '24 h']);
});

test('what the trend leaves out is said with its count, and how the first names\' times were read', () => {
    const trend: SummaryTrendResult = {
        lines: [line('A', false, 'k1'), line('A', true)], rows: 9, failed: 1, untimed: 2, silent: 1, sourceChanged: 0, invalid: 0,
        examples: [{ path: 'a_20260301.wav', time: '2026-03-01 00:00:00' }],
    };
    assert.equal(trendNotes(STR, trend, 3), '2 with no time in the name · 1 silent · 1 failed · 1 lines of one recording not drawn · 3 files not found\nTime read from the name: a_20260301.wav → 2026-03-01 00:00:00');
    assert.equal(trendNotes(STR, { ...trend, lines: [], failed: 0, untimed: 0, silent: 0, examples: [] }, 0), '', 'nothing left out: nothing said');
});

test('a lane is one weighting of one level identity: calibrated and uncalibrated recordings never share an axis, and a line of one recording has no lane', () => {
    const lanes = trendLanes([line('A', false, 'a-fs'), line('Z', false, 'z-fs'), line('A', true, 'a-spl'), line('A', true, 'a-spl-ch2', 1), line('Z', true)]);
    assert.deepEqual(lanes.map(lane => [lane.weighting, lane.label, lane.lines.map(item => item.key)]), [['A', 'dBFS', ['a-fs']], ['Z', 'dBFS', ['z-fs']], ['A', 'dB SPL', ['a-spl', 'a-spl-ch2']]]);
    const spec = trendSpec(lanes);
    assert.deepEqual(spec.lanes.map(lane => [lane.kind, lane.lines.map(item => item.of)]), [['lines', [{ key: 'a-fs' }]], ['lines', [{ key: 'z-fs' }]], ['lines', [{ key: 'a-spl' }, { key: 'a-spl-ch2' }]]]);
    // The figure service names the axis from the key's calibration (R4: an uncalibrated level says so).
    assert.deepEqual(spec.keys.map(key => [key.key, key.calibrated]), [['a-fs', false], ['z-fs', false], ['a-spl', true], ['a-spl-ch2', true]]);
    assert.deepEqual(trendLanes([line('A', false)]), []);
});
