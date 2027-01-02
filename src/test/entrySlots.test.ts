import assert from 'node:assert/strict';
import test from 'node:test';
import {
    comparedKeys, settledKey, addedSlot, recordingColor, restoredSlots, roleKey, roleSlot, slotFiles, slotsOfFile, slotsOfFolder, trackChanges, withoutFile, withSlot,
} from '../webview/runtime/common/entrySlots';
import { emptySlots } from '../webview/state/comparison';
import { ownColor, ROLE_COLORS } from '../shared/gui/roleColors';
import { lineKeys } from './helpers/lineKeys';
import { setKey } from '../shared/dataset/conditions';
import { lineKey } from '../shared/dataset/datasetTable';

test('a row put in a slot leaves any other; the same row again takes it out', () => {
    assert.deepEqual(emptySlots(), [null, null, null, null]);
    const one = withSlot(emptySlots(), 1, lineKey('/a.wav'));
    assert.deepEqual(one, [null, '/a.wav', null, null]);
    assert.deepEqual(withSlot(one, 2, lineKey('/a.wav')), [null, null, '/a.wav', null]);
    assert.deepEqual(withSlot(one, 1, lineKey('/a.wav')), [null, null, null, null]);
    assert.deepEqual(withSlot(one, 1, null), [null, null, null, null]);
    assert.deepEqual(withSlot(one, -1, lineKey('/a.wav')), [null, null, null, null]);
    assert.deepEqual(one, [null, '/a.wav', null, null], 'the slots given are not changed');
});

test('a file\'s role is its compared slot before the base, as the row it holds there', () => {
    const slots = lineKeys('/a.wav#ch1', '/b.wav', '/a.wav#ch2', null);
    assert.deepEqual(slotFiles(slots), ['/a.wav', '/b.wav', '/a.wav', null]);
    assert.equal(roleSlot(slots, '/a.wav'), 2);
    assert.equal(roleKey(slots, '/a.wav'), '/a.wav#ch2');
    assert.equal(roleSlot(lineKeys('/a.wav', null, null, null), '/a.wav'), 0);
    assert.equal(roleSlot(slots, '/c.wav'), undefined);
    assert.equal(roleKey(slots, '/c.wav'), undefined);
    assert.deepEqual(slotsOfFile(slots, '/a.wav'), [0, 2]);
    assert.deepEqual(withoutFile(slots, '/a.wav'), [null, '/b.wav', null, null]);
    assert.deepEqual(comparedKeys(slots), ['/b.wav', '/a.wav#ch2']);
    assert.equal(addedSlot(slots), 3);
    assert.equal(addedSlot(lineKeys('/x', '/a', '/b', '/c')), 4, 'the numbered ones taken: one more, without a number');
    assert.equal(addedSlot(lineKeys('/x', '/a', '/b', '/c', '/d')), 5);
    assert.equal(roleSlot(lineKeys('/x', '/a', '/b', '/c', '/d'), '/d'), undefined, 'the fourth compared has no role');
});

test('slots kept from before drop files no longer listed', () => {
    const listed = new Set(['/a.wav', '/b.wav']);
    assert.deepEqual(restoredSlots(['/a.wav#ch2', '/gone.wav', 7, '/b.wav', '/gone.wav', '/a.wav'], path => listed.has(path)), ['/a.wav#ch2', null, null, '/b.wav', '/a.wav']);
    const many = Array.from({ length: 40 }, (_, index) => `/${index}.wav`);
    assert.deepEqual(restoredSlots(many, () => true), many.slice(0, 4), 'more than are read unasked: the numbered ones');
    assert.deepEqual(restoredSlots([], path => listed.has(path)), [null, null, null, null]);
});

test('the tracks follow the slots: a file that comes in is shown, one out of every slot is taken off', () => {
    assert.deepEqual(trackChanges(['/a', '/b', null, null], [null, '/b', '/c', null]), { show: ['/c'], hide: ['/a'] });
    assert.deepEqual(trackChanges(['/a', '/a', null, null], [null, '/a', null, null]), { show: [], hide: [] }, 'one channel leaving keeps the file on');
});

test('a key follows its file once the channels are known, and a channel the file no longer has goes nowhere', () => {
    const keys = new Set(['/a.wav#ch1', '/a.wav#ch2', '/b.wav']);
    const channels = new Map([['/a.wav', 2], ['/b.wav', 1], ['/bad.wav', 0]]);
    assert.equal(settledKey(lineKey('/a.wav'), keys, channels), '/a.wav#ch1', 'taken before the channels were known');
    assert.equal(settledKey(lineKey('/a.wav#ch2'), keys, channels), '/a.wav#ch2');
    assert.equal(settledKey(lineKey('/b.wav#ch1'), keys, channels), '/b.wav', 'rewritten with one channel: its ch 1 is the file');
    assert.equal(settledKey(lineKey('/b.wav#ch2'), keys, channels), null, 'rewritten with one channel: ch 2 is gone, ch 1 does not stand for it');
    assert.equal(settledKey(lineKey('/a.wav#ch3'), keys, channels), null);
    assert.equal(settledKey(lineKey('/c.wav#ch2'), keys, channels), '/c.wav#ch2', 'not read yet: kept');
    assert.equal(settledKey(lineKey('/bad.wav#ch2'), keys, channels), '/bad.wav#ch2', 'no rows to go to: kept');
});

test('a recording beside the table is drawn in its role\'s colour, else its track\'s own, else the first own colour (R5)', () => {
    const slots = lineKeys(null, '/a.wav', null, '/c.wav');
    assert.equal(recordingColor(slots, '/a.wav', '#123456'), ROLE_COLORS[1], 'the role wins over the track colour');
    assert.equal(recordingColor(slots, '/c.wav', undefined), ROLE_COLORS[3]);
    assert.equal(recordingColor(slots, '/b.wav', '#123456'), '#123456', 'no role: the track\'s own colour');
    assert.equal(recordingColor(slots, '/b.wav', undefined), ownColor(0), 'not a track either: an own colour, never a role\'s');
});

test('a condition without a number takes the own colours from the last, so it keeps clear of the tracks, which take them from the first (R5, #1581)', () => {
    const conditions = ['OK', 'NG', 'hot'].map(value => setKey(value));
    const slots = lineKeys('/a.wav', '/b.wav', '/c.wav', '/d.wav', ...conditions);
    const colours = conditions.map(key => recordingColor(slots, key, undefined));
    assert.deepEqual(colours, [ownColor(7), ownColor(6), ownColor(5)], 'Rule: docs/display-rules/R05.md (条件の色は 8 色の後ろから). Fix: recordingColor in src/webview/runtime/common/entrySlots.ts');
    assert.ok(!colours.includes(ownColor(0)));
});

test('after a sample set opened as a folder, only its own recordings come back in the slots, whichever way its paths are written', () => {
    const from = slotsOfFolder();
    assert.deepEqual(from.back([lineKey('/samples-a/x.wav'), null, null, null]), ['/samples-a/x.wav', null, null, null], 'no set opened: every slot stays');
    for (const [folder, own, other] of [['/samples/start', '/samples/start/plain.wav', '/samples/start-2/fan.wav'], ['C:\\samples\\start', 'C:\\samples\\start\\plain.wav', 'C:\\samples\\inspect\\fan.wav']]) {
        from.folder = folder;
        assert.deepEqual(from.back([lineKey(own), lineKey(other), null, null]), [own, null, null, null],
            'Rule: a set keeps its own slots, on Windows too, and takes none of the set opened before it. Fix: slotsOfFolder (entrySlots.ts)');
    }
});
