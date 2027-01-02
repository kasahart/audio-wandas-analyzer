import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const repoRoot = path.resolve(__dirname, '..', '..');

test('every --name a style takes is defined: one that is not drops the whole declaration, unseen (#1544)', () => {
    const files = ['src/webview', 'src/shared', 'src/extension', 'browser'].flatMap(root => readdirSync(path.join(repoRoot, root), { recursive: true, encoding: 'utf8' })
        .filter(name => /\.(ts|js|css|html)$/u.test(name)).map(name => path.join(root, name)));
    const defined = new Set<string>(), used: Array<{ name: string; at: string }> = [];
    for (const file of files) {
        const text = readFileSync(path.join(repoRoot, file), 'utf8');
        // (Set in a style, or by name from the code: setProperty('--name', …).)
        for (const match of text.matchAll(/(--[\w-]+)\s*:|['"`](--[\w-]+)['"`]/gu)) defined.add(match[1] ?? match[2]);
        for (const match of text.matchAll(/var\(\s*(--[\w-]+)/gu)) used.push({ name: match[1], at: `${file}:${text.slice(0, match.index).split('\n').length}` });
    }
    assert.ok(used.length > 500, `the styles are read (${used.length} names taken)`);
    // (--vscode-…: the editor's own, defined by VS Code.)
    const unknown = used.filter(({ name }) => !name.startsWith('--vscode-') && !defined.has(name)).map(({ name, at }) => `${name} (${at})`);
    assert.deepEqual(unknown, [], 'Rule: a style takes only the names the page defines (#1544). Fix: at these places, use a name of src/webview/runtime/common/baseStyles.ts (the page\'s ground is --surface).');
});
