import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { roleCellsHtml } from '../webview/runtime/common/roleCells';
import { attachRoleChips } from '../webview/runtime/entry/roleChip';

const strings = getStrings('en');

test('a track\'s lit cell takes off the place it stands for, also one after the numbered ones; the base stays by its own 0', () => {
    const rule = 'Rule: a cell takes off its own number and no other (docs/design-spec.md D11). Fix: src/webview/runtime/entry/roleChip.ts setCell';
    const { document, requestAnimationFrame } = new JSDOM('', { pretendToBeVisual: true }).window;
    Object.assign(globalThis, { CSS: { escape: (text: string) => text }, requestAnimationFrame });
    const asked: unknown[][] = [];
    attachRoleChips(document, { setRole: (...of) => { asked.push(of); }, others: () => null, choose: () => undefined }, strings);
    for (const [slot, pressed, wanted] of [[1, 1, ['/a.wav', null, 1]], [6, 4, ['/a.wav', null, 6]], [6, 2, ['/a.wav', 2]], [0, 0, ['/a.wav', 0]], [-1, 4, ['/a.wav', 4]]] as const) {
        document.body.innerHTML = `<div class="track-header"><span class="track-roles" data-file-path="/a.wav" data-role="${slot}/">${roleCellsHtml({ key: '/a.wav', name: 'a', slot, of: 'track', tab: true }, strings)}</span></div>`;
        document.querySelector<HTMLElement>(`[data-slot="${pressed}"]`)?.click();
        assert.deepEqual(asked.splice(0), [[...wanted]], `slot ${slot}, cell ${pressed}. ${rule}`);
    }
});
