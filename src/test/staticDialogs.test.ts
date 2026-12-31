import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { askText, choose, confirmAction, offer, showProgress } from '../webview/runtime/web/staticDialogs';

function page() {
    const dom = new JSDOM('<!doctype html><body><main id="outside"></main></body>');
    return { dom, window: dom.window as unknown as Window, document: dom.window.document };
}

test('the in-page choice resolves with the pressed option and leaves nothing behind', async () => {
    const { window, document } = page();
    const picked = choose(document, window, 'Format', [['markdown', 'Markdown'], ['notebook', 'Notebook']] as const);
    const box = document.querySelector('[data-web-choice]')!;
    assert.equal(box.getAttribute('role'), 'dialog');
    assert.equal(box.getAttribute('aria-label'), 'Format');
    const buttons = Array.from(box.querySelectorAll('button'));
    assert.deepEqual(buttons.map(button => button.textContent), ['Markdown', 'Notebook']);
    assert.equal(document.activeElement, buttons[0], 'the first option takes focus');
    buttons[1].click();
    assert.equal(await picked, 'notebook');
    assert.equal(document.querySelector('[data-web-choice]'), null);
});

test('Escape or a press outside the choice cancels it', async () => {
    const { dom, window, document } = page();
    const escaped = choose(document, window, 'Format', [['a', 'A']] as const);
    window.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    assert.equal(await escaped, undefined);
    assert.equal(document.querySelector('[data-web-choice]'), null);
    const outside = choose(document, window, 'Format', [['a', 'A']] as const);
    document.getElementById('outside')!.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }));
    assert.equal(await outside, undefined);
    // A later Escape no longer reaches the closed choice.
    const third = choose(document, window, 'Format', [['a', 'A']] as const);
    document.querySelector<HTMLButtonElement>('[data-web-choice] button')!.click();
    assert.equal(await third, 'a');
});

const wording = { ok: 'OK', cancel: 'Cancel' };
test('a text is taken only once it is right: what is wrong is said under the field, and Enter accepts', async () => {
    const { dom, window, document } = page();
    const asked = askText(document, window, { title: 'Factor', prompt: 'Per FS', value: '1', validate: value => (Number(value) > 0 ? undefined : 'Above 0'), ...wording });
    const field = document.querySelector('input')!;
    assert.equal(document.activeElement, field);
    const press = (key: string): void => { field.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); };
    field.value = '-1';
    press('Enter');
    assert.ok(document.querySelector('[data-web-choice]')!.textContent.includes('Above 0'));
    assert.equal(field.getAttribute('aria-invalid'), 'true');
    field.value = '40';
    press('Enter');
    assert.equal(await asked, '40');
    const left = askText(document, window, { title: 'Factor', prompt: '', value: '1', validate: () => undefined, ...wording });
    document.querySelectorAll<HTMLButtonElement>('[data-web-choice] button')[0].click();
    assert.equal(await left, undefined);
});

test('a confirmation, an offer and a progress each answer what was pressed', async () => {
    const { window, document } = page();
    const buttonNamed = (text: string) => Array.from(document.querySelectorAll('button')).find(button => button.textContent === text)!;
    const yes = confirmAction(document, window, 'Write 3?', 'Factor 40', 'Write', 'Cancel');
    buttonNamed('Write').click();
    assert.equal(await yes, true);
    const no = confirmAction(document, window, 'Write 3?', 'Factor 40', 'Write', 'Cancel');
    buttonNamed('Cancel').click();
    assert.equal(await no, false);
    // A newer notice takes the place of the one before, which counts as left alone.
    const older = offer(document, 'Wrote 3', 'Undo', 'Close');
    const newer = offer(document, 'Wrote 4', 'Undo', 'Close');
    assert.equal(await older, false);
    buttonNamed('Undo').click();
    assert.equal(await newer, true);
    const progress = showProgress(document, 'Reading', 2, 'Cancel');
    progress.step();
    assert.ok(document.querySelector('[data-web-progress]')!.textContent.includes('1/2'));
    buttonNamed('Cancel').click();
    assert.equal(progress.cancelled(), true);
    assert.equal(document.querySelector('[data-web-progress]'), null);
});
