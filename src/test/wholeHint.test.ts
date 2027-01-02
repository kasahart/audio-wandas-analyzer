import assert from 'node:assert/strict';
import test from 'node:test';
import { wholeHintTop } from '../webview/runtime/common/wholeHint';

test('the whole hint stands where its line is, grows into the page, and covers nothing the pointer is on (#1541)', () => {
    const rule = 'Rule: a hint is read whole, and does not cover what it is about (docs/design-spec.md D01). Fix: wholeHintTop in src/webview/runtime/common/wholeHint.ts';
    const top = { top: 0, bottom: 44 }, bottom = { top: 870, bottom: 898 };
    assert.equal(wholeHintTop(top, 60, 900, null), 0, rule);
    assert.equal(wholeHintTop(bottom, 60, 900, null), 838, rule);
    assert.equal(wholeHintTop(top, 60, 900, { top: 300, bottom: 330 }), 0, rule);
    assert.equal(wholeHintTop(top, 60, 900, { top: 50, bottom: 78 }), 84, `a button under the line: below it. ${rule}`);
    assert.equal(wholeHintTop(bottom, 60, 900, { top: 840, bottom: 868 }), 774, `a button over the line: above it. ${rule}`);
    // No room past it: on its other side, within the page.
    assert.equal(wholeHintTop(top, 60, 200, { top: 50, bottom: 180 }), 0, rule);
});
