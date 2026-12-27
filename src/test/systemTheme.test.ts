import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { followSystemTheme } from '../webview/runtime/common/systemTheme';

const FIX = 'Rule: the browser version follows the operating system, dark where it does not say (docs/design-spec.md D06). Fix: src/webview/runtime/common/systemTheme.ts';

test('the browser version is light while the operating system is, changes with it, and is dark where nothing is said (D06)', () => {
    const { body } = new JSDOM('<body></body>').window.document;
    let changed = (): void => undefined;
    const light = { matches: true, addEventListener: (_: string, listener: () => void) => { changed = listener; } };
    const asked: string[] = [];
    followSystemTheme(body, query => { asked.push(query); return light as unknown as MediaQueryList; });
    assert.deepEqual(asked, ['(prefers-color-scheme: light)']);
    assert.equal(body.dataset.themeKind, 'light', FIX);
    light.matches = false;
    changed();
    assert.equal(body.dataset.themeKind, undefined, FIX);
    light.matches = true;
    changed();
    assert.equal(body.dataset.themeKind, 'light', FIX);
    const unsaid = new JSDOM('<body></body>').window.document.body;
    followSystemTheme(unsaid, undefined);
    assert.equal(unsaid.dataset.themeKind, undefined, FIX);
});
