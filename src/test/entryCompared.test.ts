import assert from 'node:assert/strict';
import test from 'node:test';
import { createEntryCompared } from '../webview/runtime/entry/entryCompared';
import { createComparisonState } from '../webview/state/comparison';
import { fileOfKey, type DatasetRow } from '../shared/dataset/datasetTable';

const RULE = 'Rule: nothing taken out of the list stays compared. Fix: src/webview/runtime/entry/entryCompared.ts handOver()';

test('a recording taken out of the list with two channels compared is compared in neither place, and both are back when that is undone', () => {
    const comparison = createComparisonState(), tracks = new Set<string>();
    const row = (key: string): DatasetRow => ({ key, filePath: fileOfKey(key), name: key, ch: 1, folders: [] });
    const picking = createEntryCompared({
        comparison, rowOf: key => (key ? row(key) : null), changed: () => undefined, saveSlots: () => undefined, shownFiles: () => tracks,
        setShown: (files, on) => { for (const file of files) if (on) tracks.add(file); else tracks.delete(file); },
    });
    const [one, two, other] = ['/a.wav#ch1', '/a.wav#ch2', '/b.wav'];
    picking.toggle(one);
    picking.toggle(two);
    const before = [...comparison.slots()];
    // (A tile stands for every channel of its recording: Delete takes out all of its rows.)
    picking.handOver(new Set([one, two]), other, true);
    assert.deepEqual(comparison.slots().filter(Boolean), [other], RULE);
    assert.deepEqual([...tracks], ['/b.wav'], RULE);
    picking.takeBack(one);
    assert.deepEqual([...comparison.slots()], before);
    assert.deepEqual([...tracks], ['/a.wav']);
});
