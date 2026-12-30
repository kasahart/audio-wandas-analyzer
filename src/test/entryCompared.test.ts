import assert from 'node:assert/strict';
import test from 'node:test';
import { createEntryCompared } from '../webview/runtime/entry/entryCompared';
import { createComparisonState } from '../webview/state/comparison';
import { conditionKey } from '../shared/dataset/conditions';
import { fileOfKey, type DatasetRow } from '../shared/dataset/datasetTable';

const RULE = 'Rule: nothing taken out of the list stays compared. Fix: src/webview/runtime/entry/entryCompared.ts handOver()';

const row = (key: string): DatasetRow => ({ key, filePath: fileOfKey(key), name: key, ch: 1, folders: [] });
function setUp() {
    const comparison = createComparisonState(), tracks = new Set<string>();
    const picking = createEntryCompared({
        comparison, rowOf: key => (key ? row(key) : null), changed: () => undefined, listed: () => null, saveSlots: () => undefined, shownFiles: () => tracks,
        setShown: (files, on) => { for (const file of files) if (on) tracks.add(file); else tracks.delete(file); },
    });
    return { comparison, tracks, picking };
}

test('a recording taken out of the list with two channels compared is compared in neither place, and both are back when that is undone', () => {
    const { comparison, tracks, picking } = setUp();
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

test('a number given at the figure or the bar to the recording pressed last brings back the one it took the place of, with its track', () => {
    const { comparison, tracks, picking } = setUp();
    picking.press('/a.wav');
    picking.press('/b.wav');
    assert.deepEqual([...tracks], ['/b.wav']);
    picking.put(2, '/b.wav', false);
    assert.deepEqual([...comparison.slots()], [null, '/a.wav', '/b.wav', null], 'Rule: 1, another, 2 is two recordings compared. Fix: src/webview/runtime/entry/entryCompared.ts put()');
    assert.deepEqual([...tracks].sort(), ['/a.wav', '/b.wav'], 'Rule: what is compared is shown. Fix: src/webview/runtime/entry/entryCompared.ts put()');
});

test('conditions are compared as recordings are: one button takes in all but the base, and a condition made the base changes places with it', () => {
    const [a, b, c] = ['a', 'b', 'c'].map(name => conditionKey('prefix', name)), comparison = createComparisonState();
    const picking = createEntryCompared({ comparison, rowOf: key => (key ? row(key) : null), changed: () => undefined, listed: () => 'prefix', saveSlots: () => undefined, shownFiles: () => new Set(), setShown: () => undefined });
    const slots = (): unknown[] => [comparison.baseGroup(), ...comparison.slots().slice(1)], fix = 'Fix: src/webview/runtime/entry/entryCompared.ts';
    picking.press(b);
    assert.deepEqual(slots(), [null, b, null, null], `Rule: no base is taken unasked. ${fix}`);
    picking.makeBase(a);
    picking.press(a);
    assert.deepEqual(slots(), ['a', b, null, null], `Rule: the base is not compared with itself. ${fix} press()`);
    picking.toggleConditions([a, b, c]);
    assert.deepEqual(slots(), ['a', b, c, null], `Rule: all the listed ones but the base. ${fix} toggleConditions()`);
    picking.makeBase(c);
    assert.deepEqual(slots(), ['c', b, a, null], `Rule: the base there was is compared in its place. ${fix} makeBase()`);
    picking.toggleConditions([a, b, c]);
    assert.deepEqual(slots(), ['c', null, null, null]);
    picking.makeBase(conditionKey('csv:other', 'a'));
    assert.deepEqual(slots(), ['c', null, null, null], 'a condition of another grouping is no group of this one');
    picking.put(1, c, true);
    assert.deepEqual(slots(), [null, c, null, null], `Rule: the base given a number is compared, and the base is chosen again. ${fix} put()`);
});
