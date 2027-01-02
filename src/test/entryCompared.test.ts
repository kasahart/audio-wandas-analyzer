import assert from 'node:assert/strict';
import test from 'node:test';
import { createEntryCompared } from '../webview/runtime/entry/entryCompared';
import { createComparisonState } from '../webview/state/comparison';
import { conditionKey } from '../shared/dataset/conditions';
import { fileOfKey, lineKey, type DatasetRow } from '../shared/dataset/datasetTable';

const RULE = 'Rule: nothing taken out of the list stays compared. Fix: src/webview/runtime/entry/entryCompared.ts handOver()';

const row = (key: string): DatasetRow => ({ key: lineKey(key), filePath: fileOfKey(key), name: key, ch: 1, folders: [] });
function setUp() {
    const comparison = createComparisonState(), tracks = new Set<string>(), putBack: string[][] = [];
    const picking = createEntryCompared({
        comparison, rowOf: key => (key ? row(key) : null), changed: () => undefined, listed: () => null, saveSlots: () => undefined, shownFiles: () => tracks,
        setShown: (files, on) => { for (const file of files) if (on) tracks.add(file); else tracks.delete(file); },
        stand: () => ({ files: [...tracks], offsets: [] }),
        puttingBack: (stood, run) => { putBack.push([...stood.files]); run(); },
    });
    return { comparison, tracks, picking, putBack };
}

test('a recording taken out of the list with two channels compared is compared in neither place, and both are back when that is undone', () => {
    const { comparison, tracks, picking } = setUp();
    const [one, two, other] = ['/a.wav#ch1', '/a.wav#ch2', '/b.wav'].map(lineKey);
    picking.put(1, one);
    picking.put(2, two);
    picking.toggle(other);
    const before = [...comparison.slots()];
    // (A tile stands for every channel of its recording: Delete takes out all of its rows.)
    picking.handOver(new Set([one, two]), ['/a.wav']);
    assert.deepEqual(comparison.slots().filter(Boolean), [], `${RULE} (and nothing takes its place by itself)`);
    assert.deepEqual([...tracks], ['/b.wav'], RULE);
    picking.takeBack();
    assert.deepEqual([...comparison.slots()], before);
    assert.deepEqual([...tracks].sort(), ['/a.wav', '/b.wav']);
});

const D11 = '(see docs/design-spec.md D11). Fix: src/webview/runtime/entry/entryCompared.ts';

test('a press beside the tracks adds a recording to them without a number, and the others stay; elsewhere it only chooses', () => {
    const { comparison, tracks, picking } = setUp();
    assert.equal(picking.press(lineKey('/a.wav'), false, true), 'added');
    assert.equal(picking.press(lineKey('/b.wav'), false, true), 'added');
    assert.equal(picking.press(lineKey('/a.wav'), false, true), 'there');
    assert.deepEqual([[...tracks], [...comparison.slots()]], [['/a.wav', '/b.wav'], [null, null, null, null]], `Rule: a press adds to the tracks and gives no number ${D11} press()`);
    assert.equal(picking.press(lineKey('/c.wav')), 'chosen');
    assert.deepEqual([...tracks], ['/a.wav', '/b.wav'], `Rule: away from the tracks a press only chooses ${D11} press()`);
});

test('a number is given by hand alone; the one that had it, and one it is taken off, stay tracks', () => {
    const { comparison, tracks, picking } = setUp(), [a, b] = ['/a.wav', '/b.wav'].map(lineKey);
    assert.equal(picking.put(1, a), 'given');
    assert.equal(picking.put(1, b), 'given');
    assert.deepEqual([[...comparison.slots()], [...tracks]], [[null, b, null, null], [a, b]], `Rule: the one that had the number keeps its track ${D11} put()`);
    assert.equal(picking.put(4, a), 'given');
    assert.deepEqual([...comparison.slots()], [null, b, null, null, a], `Rule: "other" compares without a number ${D11} put()`);
    assert.equal(comparison.compared(), 4);
    assert.equal(picking.put(4, a), 'taken');
    assert.equal(picking.put(1, b), 'taken');
    assert.deepEqual([comparison.slots().filter(Boolean), [...tracks], picking.loose()], [[], [a, b], [a, b]], `Rule: pressed again the number goes, not the track ${D11} put()`);
    picking.put(0, a);
    assert.equal(picking.put(0, a), 'base', `Rule: the base is not taken off by its own 0 ${D11} put()`);
    picking.put(1, b);
    picking.put(0, b);
    assert.deepEqual([...comparison.slots()], [b, a, null, null], `Rule: one compared that is made the base changes places with it ${D11} makeBase()`);
    picking.press(lineKey('/c.wav'), false, true);
    picking.drop(picking.loose());
    assert.deepEqual([...tracks], [a, b], `Rule: only the tracks without a number go ${D11} loose()`);
});

test('conditions are compared as recordings are: one button takes in all but the base, and a condition made the base changes places with it', () => {
    const [a, b, c] = ['a', 'b', 'c'].map(name => conditionKey('prefix', name)), comparison = createComparisonState();
    const picking = createEntryCompared({ comparison, rowOf: key => (key ? row(key) : null), changed: () => undefined, listed: () => 'prefix', saveSlots: () => undefined, shownFiles: () => new Set(), setShown: () => undefined });
    const slots = (): unknown[] => [comparison.baseGroup(), ...comparison.slots().slice(1)], fix = 'Fix: src/webview/runtime/entry/entryCompared.ts';
    picking.put(1, b);
    assert.deepEqual(slots(), [null, b, null, null], `Rule: no base is taken unasked. ${fix}`);
    picking.makeBase(a);
    picking.toggle(a);
    assert.deepEqual(slots(), ['a', b, null, null], `Rule: the base is not compared with itself. ${fix} toggle()`);
    picking.toggleConditions([a, b, c]);
    assert.deepEqual(slots(), ['a', b, null, null, c], `Rule: all the listed ones but the base. ${fix} toggleConditions()`);
    picking.makeBase(c);
    assert.deepEqual(slots(), ['c', b, null, null, a], `Rule: the base there was is compared in its place. ${fix} makeBase()`);
    picking.toggleConditions([a, b, c]);
    assert.deepEqual(slots(), ['c', null, null, null]);
    picking.makeBase(conditionKey('csv:other', 'a'));
    assert.deepEqual(slots(), ['c', null, null, null], 'a condition of another grouping is no group of this one');
    picking.put(1, c);
    assert.deepEqual(slots(), [null, c, null, null], `Rule: the base given a number is compared, and the base is chosen again. ${fix} put()`);
});

test('a condition is never compared with itself: the base recording that took its place taken away, the base is chosen again', () => {
    const a = conditionKey('prefix', 'a'), rule = 'Rule: what is compared is not its own base. Fix: src/webview/runtime/entry/entryCompared.ts set()';
    for (const how of ['the field', 'the key 0'] as const) {
        const comparison = createComparisonState();
        const picking = createEntryCompared({ comparison, rowOf: key => (key ? row(key) : null), changed: () => undefined, listed: () => 'prefix', saveSlots: () => undefined, shownFiles: () => new Set(), setShown: () => undefined });
        picking.makeBase(a);
        picking.put(1, lineKey('/b_1.wav'));
        if (how === 'the field') picking.makeBase(lineKey('/b_1.wav'));
        else picking.put(0, lineKey('/b_1.wav'));
        // (Compare's switch to a group's base reads the name while the recording is still the base.)
        assert.deepEqual([comparison.baseGroup(), ...comparison.slots()], [null, '/b_1.wav', a, null, null], `${rule} (${how})`);
        picking.put(0, null);
        assert.deepEqual([comparison.baseGroup(), ...comparison.slots()], [null, null, a, null, null], `${rule} (${how})`);
    }
});

test('another takes the place of what a role has, and is the one compared now; one compared already is not taken twice', () => {
    const { comparison, tracks, picking } = setUp(), rule = 'Rule: what is compared can be changed at the figure (docs/design-spec.md D11). Fix: src/webview/runtime/entry/entryCompared.ts replace()';
    for (const [at, key] of ['/a.wav', '/b.wav'].entries()) picking.put(at + 1, lineKey(key));
    picking.replace(2, lineKey('/c.wav'));
    assert.deepEqual([...comparison.slots()], [null, '/a.wav', '/c.wav', null], rule);
    assert.equal(comparison.compared(), 2, rule);
    assert.deepEqual([...tracks].sort(), ['/a.wav', '/b.wav', '/c.wav'], 'Rule: one that loses its number stays a track. Fix: src/webview/runtime/entry/entryCompared.ts set()');
    picking.replace(2, lineKey('/a.wav'));
    assert.deepEqual([...comparison.slots()], [null, '/a.wav', '/c.wav', null], rule);
});

test('a recording put back among what is compared is put back as its track stood before it left (#1503)', () => {
    const { comparison, tracks, picking, putBack } = setUp(), rule = 'Rule: a track that comes back stands where it did. Fix: src/webview/runtime/entry/entryCompared.ts (stand, puttingBack)';
    tracks.add('/other.wav');
    picking.put(1, lineKey('/a.wav'));
    picking.put(2, lineKey('/c.wav'));
    picking.handOver(new Set(['/a.wav']), ['/a.wav']);
    picking.takeBack();
    assert.deepEqual(putBack, [['/other.wav', '/a.wav', '/c.wav']], rule);
    const back = picking.asNow();
    picking.press(lineKey('/e.wav'), false, true);
    back();
    assert.deepEqual([putBack.length, [...comparison.slots()], tracks.has('/e.wav')], [2, [null, '/a.wav', '/c.wav', null], false], rule);
    picking.toggle(lineKey('/d.wav'));
    assert.equal(putBack.length, 2, 'one newly chosen is put back nowhere');
});
