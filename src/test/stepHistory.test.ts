import assert from 'node:assert/strict';
import test from 'node:test';
import { createStepHistory } from '../webview/runtime/steps/stepHistory';

test('undo goes back to what was there before an edit, and redo forward again', () => {
    const history = createStepHistory<string>();
    assert.equal(history.canUndo(), false);
    assert.equal(history.undo('a'), undefined);
    history.record('a');
    history.record('b');
    assert.equal(history.canUndo(), true);
    assert.equal(history.undo('c'), 'b');
    assert.equal(history.canRedo(), true);
    assert.equal(history.undo('b'), 'a');
    assert.equal(history.undo('a'), undefined);
    assert.equal(history.redo('a'), 'b');
    assert.equal(history.redo('b'), 'c');
    assert.equal(history.canRedo(), false);
});

test('a new edit drops what was undone', () => {
    const history = createStepHistory<string>();
    history.record('a');
    assert.equal(history.undo('b'), 'a');
    history.record('a');
    assert.equal(history.canRedo(), false);
    assert.equal(history.redo('x'), undefined);
});

test('only the last edits are kept', () => {
    const history = createStepHistory<number>(3);
    for (let edit = 0; edit < 5; edit++) history.record(edit);
    assert.deepEqual([history.undo(5), history.undo(4), history.undo(3), history.undo(2)], [4, 3, 2, undefined]);
});

test('with nothing on screen to come back to, an undo is dropped rather than kept for redo', () => {
    const history = createStepHistory<string>();
    history.record('a');
    assert.equal(history.undo(null), undefined);
    assert.equal(history.canUndo(), false);
    assert.equal(history.canRedo(), false);
});

test('an edit retracted is as if never made: ↶ does not go back to it and ↷ keeps what it had before it (R13: a double click takes back its first press)', () => {
    const history = createStepHistory<string>();
    history.record('a');
    assert.equal(history.undo('b'), 'a');
    // ↷ would go to b; an edit made from a, then taken back, leaves that as it was.
    history.record('a');
    assert.equal(history.canRedo(), false);
    assert.equal(history.retract(), 'a');
    assert.equal(history.canUndo(), false, 'the retracted edit is no step to undo');
    assert.equal(history.redo('a'), 'b', 'what ↷ had before the edit comes back');
});

test('once what it was of is gone, there is nothing to undo or redo', () => {
    const history = createStepHistory<string>();
    history.record('a');
    history.record('b');
    history.undo('c');
    history.forget();
    assert.deepEqual([history.canUndo(), history.canRedo(), history.retract()], [false, false, undefined]);
});
