import assert from 'node:assert/strict';
import test from 'node:test';
import { createComparisonState } from '../webview/state/comparison';
import { lineKeys } from './helpers/lineKeys';

const RULE = 'Rule: what is compared is held in one place (docs/figure-design.md 第 8 節). Fix: src/webview/state/comparison.ts';

test('the comparison starts with no recording, on slot 1, with no base group chosen', () => {
    const state = createComparisonState();
    assert.deepEqual([state.slots(), state.baseGroup(), state.groupBase(), state.compared()], [[null, null, null, null], null, false, 1], RULE);
});

test('opening the comparison goes back to the base recording; the roles, the one compared now and the base group stay', () => {
    const state = createComparisonState();
    state.setSlots(lineKeys('/a.wav', '/b.wav', null, '/c.wav'));
    state.setBaseGroup('ok');
    state.setCompared(3);
    state.setGroupBase(true);
    state.opened();
    assert.deepEqual([state.slots(), state.baseGroup(), state.groupBase(), state.compared()], [['/a.wav', '/b.wav', null, '/c.wav'], 'ok', false, 3], RULE);
});

test('the one compared now stays it while it is compared; replaced or taken off, another is', () => {
    const state = createComparisonState();
    state.setSlots(lineKeys(null, '/a.wav', '/b.wav', '/c.wav', '/d.wav', '/e.wav'));
    state.setCompared(5);
    state.setSlots(lineKeys(null, '/a.wav', '/b.wav', '/c.wav', null, '/e.wav'));
    assert.deepEqual([state.slots(), state.compared()], [[null, '/a.wav', '/b.wav', '/c.wav', '/e.wav'], 4], RULE);
    state.setSlots(lineKeys(null, '/a.wav', '/b.wav', '/c.wav', '/f.wav'));
    assert.equal(state.compared(), 4, 'another in its place is the one compared');
    state.setSlots(lineKeys(null, null, '/b.wav', '/c.wav'));
    assert.equal(state.compared(), 2, 'taken off: the first that is left');
    state.setSlots(lineKeys(null, null, null, null));
    assert.equal(state.compared(), 1);
});

test('a list handed to it and changed afterwards changes nothing in it', () => {
    const state = createComparisonState();
    const list = lineKeys('/a.wav', '/b.wav', null, null);
    state.setSlots(list);
    list[1] = null;
    assert.deepEqual(state.slots(), ['/a.wav', '/b.wav', null, null], RULE);
});

test('a region taken away can be brought back, until the recordings it was of are gone; each change is told', () => {
    const state = createComparisonState();
    let told = 0;
    state.onRegionSet(() => { told += 1; });
    state.setRegion({ start: 0.5, end: 1 });
    state.setRegion({ start: 1, end: 1.5 });
    state.setRegion(null);
    assert.deepEqual([state.region(), state.regionTakenAway()], [null, { start: 1, end: 1.5 }], RULE);
    state.setRegion(null);
    assert.deepEqual(state.regionTakenAway(), { start: 1, end: 1.5 }, 'taken away twice: the one there was');
    state.setRegion({ start: 1, end: 1.5 });
    state.forgetRegion();
    assert.deepEqual([state.region(), state.regionTakenAway(), told], [null, null, 6], RULE);
});

test('a change by the user\'s hand is told before it is made; the same again, and what the app changes by itself, is not', () => {
    const state = createComparisonState();
    const told: string[] = [];
    state.onChanging(goingOn => { told.push(`${state.slots().filter(Boolean).join()}|${state.baseGroup()}|${state.region()?.end ?? '-'}${goingOn ? ' on' : ''}`); });
    state.setSlots(lineKeys('/a.wav', '/b.wav'));
    state.setSlots(lineKeys('/a.wav', '/b.wav'));
    state.setBaseGroup('ok');
    state.setBaseGroup('ok');
    state.setRegion({ start: 0, end: 1 });
    state.setRegion({ start: 0, end: 1 });
    state.setCompared(1);
    state.changing(true);
    assert.deepEqual(told, ['|null|-', '/a.wav,/b.wav|null|-', '/a.wav,/b.wav|ok|-', '/a.wav,/b.wav|ok|1 on'], RULE);
    assert.equal(state.quietly(() => { state.setSlots(lineKeys(null)); state.changing(); return 'done'; }), 'done');
    assert.throws(() => state.quietly(() => { throw new Error('x'); }));
    state.forgetRegion();
    assert.equal(told.length, 4);
    state.setBaseGroup(null);
    assert.equal(told.length, 5, 'told again after a quiet change that failed');
});
