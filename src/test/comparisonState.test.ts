import assert from 'node:assert/strict';
import test from 'node:test';
import { createComparisonState } from '../webview/state/comparison';

const RULE = 'Rule: what is compared is held in one place (docs/figure-design.md 第 8 節). Fix: src/webview/state/comparison.ts';

test('the comparison starts with no recording, on slot 1, with no base group chosen', () => {
    const state = createComparisonState();
    assert.deepEqual([state.slots(), state.baseGroup(), state.groupBase(), state.compared()], [[null, null, null, null], null, false, 1], RULE);
});

test('opening the comparison goes back to slot 1 against the base recording; the roles and the base group stay', () => {
    const state = createComparisonState();
    state.setSlots(['/a.wav', '/b.wav', null, '/c.wav']);
    state.setBaseGroup('ok');
    state.setCompared(3);
    state.setGroupBase(true);
    state.opened();
    assert.deepEqual([state.slots(), state.baseGroup(), state.groupBase(), state.compared()], [['/a.wav', '/b.wav', null, '/c.wav'], 'ok', false, 1], RULE);
});

test('a list handed to it and changed afterwards changes nothing in it', () => {
    const state = createComparisonState();
    const list = ['/a.wav', '/b.wav', null, null];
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
