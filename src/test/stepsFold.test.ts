import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createStepsFold, stepsFoldHtml } from '../webview/runtime/compare/stepsFold';
import { getStrings } from '../shared/i18n/strings';

function made(open = false) {
    const { document } = new JSDOM(`<div id="root"><nav><button id="chip"></button></nav>${stepsFoldHtml(getStrings('en'))}</div>`).window;
    const root = document.getElementById('root')!, bar = document.querySelector('nav')!, button = document.querySelector<HTMLElement>('[data-action="stage-steps"]')!;
    const kept = { now: open };
    return { document, root, button, kept, fold: createStepsFold(root, bar, button, getStrings('en'), { open: () => kept.now, set: next => { kept.now = next; } }) };
}

test('folded, the line says the steps; open, it folds them; a press goes between the two and is kept (#1118)', () => {
    const { root, button, kept, fold } = made();
    assert.equal(button.hasAttribute('title'), false, 'no tooltip before there are steps to say (docs/design-spec.md, the footer says the hints)');
    fold.paint('HPF 20 Hz → Average spectrum', false);
    assert.deepEqual([root.dataset.steps, button.textContent, button.getAttribute('aria-expanded')], ['folded', 'Steps: HPF 20 Hz → Average spectrum', 'false']);
    assert.equal(button.title, 'Steps: HPF 20 Hz → Average spectrum', 'whole where the page cuts it');
    fold.toggle();
    assert.deepEqual([root.dataset.steps, button.textContent, button.getAttribute('aria-expanded'), kept.now], ['open', 'Fold the steps', 'true', true]);
    assert.equal(button.hasAttribute('title'), false);
    fold.toggle();
    assert.deepEqual([root.dataset.steps, kept.now], ['folded', false]);
});

test('the bar comes while something of it is needed, without that being kept; the keyboard is not left on a control that went away', () => {
    const { document, root, button, kept, fold } = made();
    fold.paint('a', true);
    assert.deepEqual([root.dataset.steps, kept.now], ['open', false]);
    assert.equal(button.textContent, 'Steps: a', 'a press keeps the bar here: it does not say it folds it');
    document.getElementById('chip')!.focus();
    fold.paint('a', false);
    assert.equal(root.dataset.steps, 'folded');
    assert.equal(document.activeElement, button);
    // A form closed by Esc: the bar drew itself anew, so the control the keyboard was on is no longer there.
    fold.paint('a', true);
    button.blur();
    fold.paint('a', false, true);
    assert.equal(document.activeElement, button);
});
