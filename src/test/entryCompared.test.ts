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
    picking.press(lineKey('/a.wav'));
    picking.press(lineKey('/b.wav'));
    assert.deepEqual([...tracks], ['/b.wav']);
    picking.put(2, lineKey('/b.wav'), false);
    assert.deepEqual([...comparison.slots()], [null, '/a.wav', '/b.wav', null], 'Rule: 1, another, 2 is two recordings compared. Fix: src/webview/runtime/entry/entryCompared.ts put()');
    assert.deepEqual([...tracks].sort(), ['/a.wav', '/b.wav'], 'Rule: what is compared is shown. Fix: src/webview/runtime/entry/entryCompared.ts put()');
});

test('a number pressed before the keys came to rest on the row gives the first recording its place back, not the row they rested on before', () => {
    const { comparison, tracks, picking } = setUp(), rule = 'Rule: 1, ↓, 2 is two recordings compared, however long ↓ took (#1422). Fix: src/webview/runtime/entry/entryCompared.ts put()';
    picking.put(1, lineKey('/a.wav'), true);
    picking.press(lineKey('/b.wav'), false, true);
    picking.settle(lineKey('/c.wav'), () => assert.fail('taken back by the number'));
    picking.put(2, lineKey('/c.wav'), true);
    assert.deepEqual([...comparison.slots()], [null, '/a.wav', '/c.wav', null], rule);
    assert.deepEqual([...tracks].sort(), ['/a.wav', '/c.wav'], rule);
    // One pressed was meant: it stays compared.
    picking.press(lineKey('/d.wav'));
    picking.settle(lineKey('/e.wav'), () => undefined);
    picking.put(3, lineKey('/e.wav'), true);
    assert.deepEqual([...comparison.slots()], [null, '/a.wav', '/d.wav', '/e.wav']);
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

test('a condition is never compared with itself: the base recording that took its place taken away, the base is chosen again', () => {
    const a = conditionKey('prefix', 'a'), rule = 'Rule: what is compared is not its own base. Fix: src/webview/runtime/entry/entryCompared.ts set()';
    for (const how of ['the field', 'the key 0'] as const) {
        const comparison = createComparisonState();
        const picking = createEntryCompared({ comparison, rowOf: key => (key ? row(key) : null), changed: () => undefined, listed: () => 'prefix', saveSlots: () => undefined, shownFiles: () => new Set(), setShown: () => undefined });
        picking.makeBase(a);
        picking.press(lineKey('/b_1.wav'));
        if (how === 'the field') picking.makeBase(lineKey('/b_1.wav'));
        else { picking.put(0, lineKey('/b_1.wav'), true); picking.press(a); }
        // (Compare's switch to a group's base reads the name while the recording is still the base.)
        assert.deepEqual([comparison.baseGroup(), ...comparison.slots()], [null, '/b_1.wav', a, null, null], `${rule} (${how})`);
        picking.put(0, null, true);
        assert.deepEqual([comparison.baseGroup(), ...comparison.slots()], [null, null, a, null, null], `${rule} (${how})`);
    }
});

test('another takes the place of what a role has, and is the one compared now; one compared already is not taken twice', () => {
    const { comparison, tracks, picking } = setUp(), rule = 'Rule: what is compared can be changed at the figure (docs/design-spec.md D11). Fix: src/webview/runtime/entry/entryCompared.ts replace()';
    for (const key of ['/a.wav', '/b.wav']) picking.toggle(lineKey(key));
    picking.replace(2, lineKey('/c.wav'));
    assert.deepEqual([...comparison.slots()], [null, '/a.wav', '/c.wav', null], rule);
    assert.equal(comparison.compared(), 2, rule);
    assert.deepEqual([...tracks].sort(), ['/a.wav', '/c.wav'], rule);
    picking.replace(2, lineKey('/a.wav'));
    assert.deepEqual([...comparison.slots()], [null, '/a.wav', '/c.wav', null], rule);
});

test('a recording put back among what is compared is put back as its track stood before it left (#1503)', () => {
    const { comparison, tracks, picking, putBack } = setUp(), rule = 'Rule: a track that comes back stands where it did. Fix: src/webview/runtime/entry/entryCompared.ts (stand, puttingBack)';
    tracks.add('/other.wav');
    picking.put(1, lineKey('/a.wav'), true);
    // The keys rest on two rows on the way: how the tracks stood is as of the first of them.
    picking.press(lineKey('/b.wav'), false, true);
    picking.press(lineKey('/c.wav'), false, true);
    picking.put(2, lineKey('/c.wav'), true);
    assert.deepEqual(putBack, [['/other.wav', '/a.wav']], rule);
    picking.handOver(new Set(['/a.wav']), null, false);
    picking.takeBack(null);
    assert.deepEqual(putBack.at(-1), ['/other.wav', '/c.wav', '/a.wav'], rule);
    // (A double click takes back what its first press did.)
    const back = picking.asNow();
    picking.press(lineKey('/e.wav'));
    back();
    assert.deepEqual([putBack.at(-1), [...comparison.slots()]], [['/other.wav', '/c.wav', '/a.wav'], [null, '/a.wav', '/c.wav', null]], rule);
    picking.toggle(lineKey('/d.wav'));
    assert.equal(putBack.length, 3, 'one newly chosen is put back nowhere');
});
