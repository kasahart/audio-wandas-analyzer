import test from 'node:test';
import assert from 'node:assert/strict';
import type * as vscode from 'vscode';

/** What the pick list is answered with: the choice of this icon (none: closed). */
let answer: string | undefined;
let asked: string[] = [];
// eslint-disable-next-line @typescript-eslint/no-require-imports
const NodeModule = require('node:module') as { _load: (request: string, parent: unknown, main: boolean) => unknown };
const load = NodeModule._load;
NodeModule._load = (request, parent, main) => request === 'vscode' ? {
    env: { language: 'en' },
    window: {
        showOpenDialog() {},
        showQuickPick: async (items: Array<{ label: string }>) => { asked = items.map(item => item.label); return items.find(item => item.label === answer); },
    },
} : load(request, parent, main);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { pickAudioTarget } = require('../extension/targetDiscovery') as typeof import('../extension/targetDiscovery');
NodeModule._load = load;

const FILE = '$(file-media) Select audio file', FOLDER = '$(folder) Select audio directory';

test('a file and a folder can both be chosen on every system: only macOS has one dialog for the two (#1385)', async () => {
    const shown = async (platform: NodeJS.Platform, choice?: string, kind?: 'file' | 'directory'): Promise<[boolean, boolean] | null> => {
        let dialog: vscode.OpenDialogOptions | undefined;
        answer = choice;
        asked = [];
        await pickAudioTarget(kind, async options => { dialog = options; return undefined; }, 'en', platform);
        return dialog ? [!!dialog.canSelectFiles, !!dialog.canSelectFolders] : null;
    };
    const RULE = 'Rule: VS Code shows a dialog for folders alone where both are asked for, on Windows and Linux. Fix: pickAudioTarget in src/extension/targetDiscovery.ts';
    for (const platform of ['win32', 'linux'] as const) {
        assert.deepEqual(await shown(platform, FILE), [true, false], RULE);
        assert.deepEqual(asked, [FILE, FOLDER]);
        assert.deepEqual(await shown(platform, FOLDER), [false, true], RULE);
        assert.equal(await shown(platform), null, 'the list closed without a choice opens nothing');
        assert.deepEqual(await shown(platform, undefined, 'file'), [true, false]);
        assert.deepEqual(asked, [], 'a button for one kind asks nothing more');
    }
    assert.deepEqual(await shown('darwin'), [true, true]);
    assert.deepEqual(asked, []);
});
