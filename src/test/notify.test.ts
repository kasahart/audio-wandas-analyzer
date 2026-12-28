import assert from 'node:assert/strict';
import test from 'node:test';

/** Words VS Code formats in a notification or an input box. */
const FORMATTED = /\[[^\]]+\]\([^)\s]+\)/u;
const NAME = 'fan [1](https://example.com).wav';

/** notify.ts loaded with a vscode that records every text it is given to show. */
function loadNotify() {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
    const originalLoad = NodeModule._load;
    const modulePath = require.resolve('../extension/notify');
    const shown: string[] = [];
    const message = async (text: string, ...rest: unknown[]) => {
        shown.push(text);
        const [first] = rest;
        const detail = typeof first === 'object' ? (first as { detail?: string }).detail : undefined;
        if (detail !== undefined) shown.push(detail);
        return rest.at(-1);
    };
    const vscode = {
        window: {
            showInformationMessage: message, showWarningMessage: message, showErrorMessage: message,
            withProgress: async (options: { title?: string }, task: (progress: unknown, token: unknown) => Promise<unknown>) => {
                shown.push(options.title ?? '');
                return task({ report: (step: { message?: string }) => { shown.push(step.message ?? ''); } }, {});
            },
            showInputBox: async (options: { prompt: string; validateInput: (value: string) => string | undefined }) => {
                shown.push(options.prompt, options.validateInput('bad') ?? '');
                assert.equal(options.validateInput('good'), undefined);
                return 'good';
            },
        },
    };
    const cached = require.cache[modulePath];
    delete require.cache[modulePath];
    NodeModule._load = function load(request, parent, isMain): unknown {
        return request === 'vscode' ? vscode : originalLoad.call(this, request, parent, isMain);
    };
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return { notify: require('../extension/notify') as typeof import('../extension/notify'), shown };
    } finally {
        NodeModule._load = originalLoad;
        if (cached) require.cache[modulePath] = cached; else delete require.cache[modulePath];
    }
}

test('a file name reads as it is, in whichever window it is shown', async () => {
    const { notify, shown } = loadNotify();
    const text = `Could not open ${NAME}`;
    assert.match(text, FORMATTED);
    assert.equal(await notify.showInformation(text, 'OK'), 'OK');
    await notify.showWarning(text);
    await notify.showError(text);
    assert.equal(await notify.confirmModal(text, text, 'OK'), true);
    assert.equal(await notify.withProgress({ location: 15, title: text }, async (progress) => {
        progress.report({ increment: 5, message: text });
        return 7;
    }), 7);
    assert.equal(await notify.askInput({ title: 'Factor', prompt: text, value: '1', validateInput: value => value === 'bad' ? text : undefined }), 'good');
    await notify.askModal(text, 'Save', 'Drop');
    assert.equal(shown.length, 10);
    for (const each of shown) {
        assert.doesNotMatch(each, FORMATTED);
        assert.equal(each.replaceAll('\u200B', ''), text);
    }
});

test('a text VS Code would not format is shown unchanged', () => {
    const { notify } = loadNotify();
    for (const text of ['Saved take 1 [left] (2).wav', 'レベル [dB] (A 特性)', '']) assert.equal(notify.plainText(text), text);
});
