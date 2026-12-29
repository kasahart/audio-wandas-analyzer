import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { createFileSaving } from '../webview/runtime/common/fileSaving';

const FIX = 'Rule: every save ends in a word on the status line, or in none where no place was chosen (#1252). Fix: src/webview/runtime/common/fileSaving.ts';

test('a file saved is said by the name it was saved under, a save that failed says why, and one given up says nothing (#1252)', async () => {
    const said: string[] = [];
    let saving: () => Promise<string | null> = () => Promise.resolve('level $& 1.png');
    const files = createFileSaving(new JSDOM('').window.document, { saveFile: () => saving() }, (text, state) => { said.push(`${state}: ${text}`); });
    const save = async (): Promise<string | undefined> => {
        files.save({ name: 'level.png', dataUrl: 'data:,' }, 'Saved {name}');
        await new Promise(resolve => setImmediate(resolve));
        return said.pop();
    };
    assert.equal(await save(), 'done: Saved level $& 1.png', FIX);
    saving = () => Promise.reject(new Error('disk full'));
    assert.equal(await save(), 'failed: disk full', FIX);
    saving = () => Promise.resolve(null);
    assert.equal(await save(), 'none: ', FIX);
});
