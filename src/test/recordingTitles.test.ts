import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { recordingTitles } from '../shared/dataset/recordingTitles';
import { datasetRows, rowTitle, visibleRows } from '../shared/dataset/datasetTable';
import { nameHtml } from '../webview/runtime/entry/entryTableHtml';
import { shownNames } from '../webview/runtime/common/nameParts';
import { trackNameHtml } from '../webview/runtime/tracks/trackLaneHtml';
import { barNameHtml } from '../webview/runtime/common/bottomControls';

const titles = (...paths: string[]): Array<string | undefined> => { const of = recordingTitles(paths); return paths.map(path => of.get(path)); };

test('a recording is written with its folder only where another opened one has its name (R6)', () => {
    assert.deepEqual(titles('/m/line-A/fan-01.wav', '/m/line-B/fan-01.wav', '/m/line-B/fan-02.wav'), ['line-A / fan-01.wav', 'line-B / fan-01.wav', undefined]);
    // The folders the same too: as many more as tell them apart, for each of that name.
    assert.deepEqual(titles('/m/line-A/day1/fan.wav', '/m/line-B/day1/fan.wav', '/m/line-B/day2/fan.wav'), ['line-A / day1 / fan.wav', 'line-B / day1 / fan.wav', 'line-B / day2 / fan.wav']);
    assert.deepEqual(titles('C:\\m\\A\\fan.wav', 'C:\\m\\B\\fan.wav'), ['A / fan.wav', 'B / fan.wav'], 'a Windows path');
    // The browser build's own folder, which nobody named, is not written.
    assert.deepEqual(titles('/sources/fan.wav', '/sources/line-A/fan.wav'), ['fan.wav', 'line-A / fan.wav']);
    assert.deepEqual(titles('/m/fan.wav', '/m/fan.wav'), [undefined, undefined], 'one file listed twice is one recording');
});

test('the table finds a recording by its file name still, and writes it with its folder (R6)', () => {
    const rows = datasetRows(['/m/line-A/fan-01.wav', '/m/line-B/fan-01.wav'], '/m', new Map());
    assert.deepEqual(rows.map(row => [row.name, rowTitle(row)]), [['fan-01.wav', 'line-A / fan-01.wav'], ['fan-01.wav', 'line-B / fan-01.wav']]);
    const mixed = datasetRows(['/m/line-C/fan-01.wav', '/m/line-B/fan-02.wav', '/m/line-A/fan-01.wav', '/m/line-B/fan-01.wav'], '/m', new Map());
    const shown = visibleRows({ rows: mixed, group: 'none', value: 'none', filters: [], sort: { column: 'name', descending: false }, excluded: new Set() });
    assert.deepEqual(shown.map(rowTitle), ['line-A / fan-01.wav', 'line-B / fan-01.wav', 'line-C / fan-01.wav', 'fan-02.wav'], 'by the file name, then the folder');
});

test('a name cut short keeps the folder that tells it from the other (R6)', () => {
    const [one, other] = ['a-long-building-name-line-A / fan-01.wav', 'a-long-building-name-line-B / fan-01.wav'];
    const tail = (html: string): string => /entry-nm-tail" aria-hidden="true">(.*?)</u.exec(html)?.[1] ?? '';
    assert.ok(tail(nameHtml(one, '/x')).includes('line-A / fan-01.wav'), 'the folder table');
    const barKept = [...barNameHtml(one, shownNames([one, other])).matchAll(/bc-name-keep">(.*?)</gu)].map(found => found[1]).join('|');
    assert.match(barKept, /A.*01/u, 'the bottom bar keeps the folder and the run number');
    const kept = [...trackNameHtml(one, '/x', shownNames([other])).matchAll(/track-name-keep" aria-hidden="true">(.*?)</gu)].map(found => found[1]).join('|');
    assert.match(kept, /A.*fan-01|A.*-01/u, 'a track header keeps the folder and the run number');
});
