import assert from 'node:assert/strict';
import test from 'node:test';
import { createStepsState } from '../webview/state/steps';

const RULE = 'Rule: the steps are held in one place (docs/figure-design.md 第 8 節). Fix: src/webview/state/steps.ts';

test('the edited chain is in use over the host\'s own; an edit is told, one restored is not', () => {
    const steps = createStepsState<string>();
    const told: string[] = [];
    steps.onEdit(recipe => told.push(recipe));
    assert.equal(steps.current(), null, RULE);
    steps.setStandard('standard');
    assert.deepEqual([steps.current(), steps.edited()], ['standard', null], RULE);
    steps.restore('kept');
    assert.deepEqual([steps.current(), steps.standard(), told], ['kept', 'standard', []], RULE);
    steps.edit('new');
    assert.deepEqual([steps.current(), told], ['new', ['new']], RULE);
    steps.restore(null);
    assert.equal(steps.current(), 'standard', RULE);
});

test('a step that failed stays so until the chain is edited', () => {
    const steps = createStepsState<string>();
    steps.fail('a', 'too short');
    steps.fail('b', 'no such channel');
    assert.deepEqual(steps.failed(), { a: 'too short', b: 'no such channel' }, RULE);
    steps.edit('new');
    assert.deepEqual(steps.failed(), {}, RULE);
});
