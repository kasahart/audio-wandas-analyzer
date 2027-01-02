import assert from 'node:assert/strict';
import test from 'node:test';
import { createEntryCompared } from '../webview/runtime/entry/entryCompared';
import { createComparisonState } from '../webview/state/comparison';
import { conditionKey } from '../shared/dataset/conditions';
import { fileOfKey, lineKey, type DatasetRow } from '../shared/dataset/datasetTable';

const RULE = 'Rule: nothing taken out of the list stays compared. Fix: src/webview/runtime/entry/entryCompared.ts handOver()';

const row = (key: string): DatasetRow => ({ key: lineKey(key), filePath: fileOfKey(key), name: key, ch: 1, folders: [] });
function setUp() {
    const comparison = createComparisonState(), tracks = new Set<string>(), looks: string[] = [], putBack: string[][] = [];
    const picking = createEntryCompared({
        comparison, rowOf: key => (key ? row(key) : null), changed: () => undefined, listed: () => null, saveSlots: () => undefined, shownFiles: () => tracks,
        setShown: (files, on) => { for (const file of files) if (on) tracks.add(file); else tracks.delete(file); },
        stand: () => ({ files: [...tracks], offsets: [] }), look: file => { looks.push(file); },
        puttingBack: (stood, run) => { putBack.push([...stood.files]); run(); },
    });
    return { comparison, tracks, looks, picking, putBack };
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

test('a press beside the tracks shows a recording for a look, Enter adds it without a number, and the others stay; elsewhere it only chooses', () => {
    const { comparison, tracks, looks, picking } = setUp();
    assert.deepEqual([picking.press(lineKey('/a.wav'), false, 'look'), picking.restOn(lineKey('/b.wav')), [...tracks], looks], ['looked', true, [], ['/a.wav', '/b.wav']], `Rule: a press looks, and adds nothing ${D11} press()`);
    assert.equal(picking.press(lineKey('/a.wav'), false, 'keep'), 'added');
    assert.equal(picking.press(lineKey('/b.wav'), false, 'keep'), 'added');
    assert.equal(picking.press(lineKey('/a.wav'), false, 'keep'), 'there');
    assert.deepEqual([[...tracks], [...comparison.slots()]], [['/a.wav', '/b.wav'], [null, null, null, null]], `Rule: Enter adds to the tracks and gives no number ${D11} press()`);
    assert.deepEqual([picking.press(lineKey('/a.wav'), false, 'look'), picking.restOn(lineKey('/a.wav')), looks.length], ['there', false, 2], `Rule: a track pressed is gone to ${D11} press()`);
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
    picking.press(lineKey('/c.wav'), false, 'keep');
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
    picking.press(lineKey('/e.wav'), false, 'keep');
    back();
    assert.deepEqual([putBack.length, [...comparison.slots()], tracks.has('/e.wav')], [2, [null, '/a.wav', '/c.wav', null], false], rule);
    picking.toggle(lineKey('/d.wav'));
    assert.equal(putBack.length, 2, 'one newly chosen is put back nowhere');
});

const KEPT = 'Rule: a recording that could not be added changes nothing of the comparison (docs/display-rules.md R1). Fix: notAdded in src/webview/runtime/entry/entryCompared.ts';

test('a role pressed on a recording that is not added goes back to the one that had it, the base and the one compared now too (#1575)', () => {
    const { comparison, tracks, picking } = setUp(), [a, b, c, x, y] = ['a', 'b', 'c', 'x', 'y'].map(name => lineKey(`/${name}.wav`));
    for (const [slot, key] of [[0, a], [1, b], [2, c]] as const) picking.put(slot, key);
    comparison.setCompared(2);
    const stood = (): unknown[] => [[...comparison.slots()], comparison.compared(), comparison.baseGroup(), comparison.groupBase()], before = stood(), edits: boolean[] = [];
    const refused = (...files: string[]): void => { for (const file of files) tracks.delete(file); comparison.onChanging(on => edits.push(on)); edits.length = 0; picking.notAdded(files); };
    for (const slot of [0, 1, 2, 3, 4]) {
        picking.put(slot, x);
        refused(x);
        assert.deepEqual(stood(), before, `${slot}. ${KEPT}`);
        assert.deepEqual(edits, [], 'Rule: what the host could not add is no edit: ↶ would ask for it again. Fix: quietly in notAdded()');
    }
    // Both roles of a pair pressed before the first is known not to be added; one pressed on both of them; a role moved on.
    for (const presses of [[[0, x], [1, y]], [[1, x], [1, y]], [[1, x], [0, x]], [[1, x], [2, x]]] as const) {
        for (const [slot, key] of presses) picking.put(slot, key);
        refused(x, y);
        assert.deepEqual(stood(), before, `${JSON.stringify(presses)}. ${KEPT}`);
    }
});

test('with a median as the base, a ninth recording pressed as the base leaves the median the base (#1575)', () => {
    const { comparison, tracks, picking } = setUp(), [b, x] = ['/b.wav', '/x.wav'].map(lineKey);
    picking.put(1, b);
    comparison.setBaseGroup('A');
    comparison.setGroupBase(true);
    picking.put(0, x);
    tracks.delete(x);
    picking.notAdded([x]);
    assert.deepEqual([[...comparison.slots()], comparison.baseGroup(), comparison.groupBase()], [[null, b, null, null], 'A', true], KEPT);
});

test('something else changed while the recording was on its way stays; the place it took is given back where the one that had it has no other', () => {
    const { comparison, tracks, picking } = setUp(), [a, b, c, x] = ['a', 'b', 'c', 'x'].map(name => lineKey(`/${name}.wav`));
    for (const [slot, key] of [[0, a], [1, b], [2, c]] as const) picking.put(slot, key);
    picking.put(1, x);
    picking.put(3, c);
    tracks.delete(x);
    picking.notAdded([x]);
    assert.deepEqual([...comparison.slots()], [a, b, null, c], KEPT);
    picking.put(1, x);
    picking.put(2, b);
    tracks.delete(x);
    picking.notAdded([x]);
    assert.deepEqual([...comparison.slots()], [a, null, b, c], KEPT);
    // (One that was added keeps its role, and what is refused later is of no earlier press.)
    picking.put(1, x);
    picking.notAdded([]);
    picking.notAdded(['/other.wav']);
    assert.deepEqual([...comparison.slots()], [a, x, b, c], KEPT);
});

test('two without a number that are not added both go, and what was chosen while one was on its way stays chosen (#1575)', () => {
    const { comparison, tracks, picking } = setUp(), [a, b, c, d, e, x, y] = ['a', 'b', 'c', 'd', 'e', 'x', 'y'].map(name => lineKey(`/${name}.wav`));
    for (const [slot, key] of [[0, a], [1, b], [2, c], [3, d]] as const) picking.put(slot, key);
    picking.put(4, x);
    picking.put(4, y);
    picking.put(1, e);
    for (const key of [x, y]) tracks.delete(key);
    picking.notAdded([x, y]);
    assert.deepEqual([...comparison.slots()], [a, e, c, d], KEPT);
    picking.put(1, x);
    comparison.setCompared(2);
    comparison.setBaseGroup('A');
    comparison.setGroupBase(true);
    tracks.delete(x);
    picking.notAdded([x]);
    assert.deepEqual([[...comparison.slots()], comparison.compared(), comparison.baseGroup(), comparison.groupBase()], [[a, e, c, d], 2, 'A', true], KEPT);
});

test('a recording pressed as the base beside a median, and another moved meanwhile: not added, the median is the base again (#1575)', () => {
    const { comparison, tracks, picking } = setUp(), [a, b, c, x] = ['a', 'b', 'c', 'x'].map(name => lineKey(`/${name}.wav`));
    for (const [slot, key] of [[0, a], [1, b], [2, c]] as const) picking.put(slot, key);
    comparison.setBaseGroup('A');
    comparison.setGroupBase(true);
    picking.put(0, x);
    assert.equal(comparison.groupBase(), false);
    picking.put(3, b);
    tracks.delete(x);
    picking.notAdded([x]);
    assert.deepEqual([[...comparison.slots()], comparison.compared(), comparison.baseGroup(), comparison.groupBase()], [[a, null, c, b], 3, 'A', true], KEPT);
});

test('what no track was left for waits with the place it was given; the tracks without a number make room for it (#1579)', () => {
    const rule = 'Rule: the tracks without a number go, and what was asked for comes in the place it was given (docs/display-rules.md R1). Fix: makeRoom in src/webview/runtime/entry/entryCompared.ts';
    const { comparison, tracks, picking } = setUp(), [a, b, c, d, x, y] = ['a', 'b', 'c', 'd', 'x', 'y'].map(name => lineKey(`/${name}.wav`));
    for (const key of [c, d]) picking.toggle(key);
    picking.put(0, a);
    picking.put(1, b);
    picking.notAdded([]);
    assert.deepEqual(picking.waiting(), []);
    const refused = (slot: number, key: typeof x): void => { picking.put(slot, key); tracks.delete(key); picking.notAdded([key], [key]); };
    refused(0, x);
    refused(1, y);
    assert.deepEqual([[...comparison.slots()], picking.waiting()], [[a, b, null, null], [x, y]], rule);
    assert.equal(picking.makeRoom(), 2);
    assert.deepEqual([[...comparison.slots()], [...tracks].sort(), picking.waiting()], [[x, y, null, null], [a, b, x, y], []], rule);
    // The last one asked for a place has it; of more than there is room for, as many as come in.
    picking.notAdded([]);
    refused(1, c);
    refused(1, d);
    tracks.delete(a);
    assert.deepEqual(picking.waiting(), [d], rule);
    // Two channels of one recording wait with both their places, and count once; what came in since waits no longer.
    picking.notAdded([]);
    for (const key of [a, b]) tracks.add(key);
    const [left, right] = ['/x.wav#ch1', '/x.wav#ch2'].map(lineKey);
    comparison.setSlots([null, null, null, null]);
    picking.put(0, left);
    picking.put(1, right);
    tracks.delete(x);
    picking.notAdded([x], [x]);
    refused(2, y);
    assert.deepEqual([[...comparison.slots()], picking.waiting()], [[null, null, null, null], [x, y]], rule);
    tracks.add(y);
    picking.notAdded([d], [d]);
    assert.deepEqual(picking.waiting(), [x, d], `${rule}: one that came in would lose its place to a second put`);
    picking.makeRoom();
    assert.deepEqual([...comparison.slots()].slice(0, 2), [left, right], rule);
    // The next that is added leaves nothing waiting, nor does a file refused for another reason.
    picking.notAdded([]);
    assert.deepEqual(picking.waiting(), []);
    picking.notAdded([c]);
    assert.deepEqual(picking.waiting(), [], rule);
});
