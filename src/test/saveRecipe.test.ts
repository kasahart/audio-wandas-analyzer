import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import type { ExportFlows, ExportHost } from '../extension/exportFlows';
import type { BuildRecipePayload } from '../shared/protocol/backendProtocol';
import { parsePanelMessage } from '../shared/protocol/panelMessages';
import { ComparisonSessionController, type ComparisonSessionPorts, type ReportArtifactFile } from '../shared/session/comparisonSessionController';

const pairMessage = {
    type: 'save-recipe', filePath: '/a.wav', referenceChannel: 1,
    responses: [{ filePath: '/a.wav', channelIndex: 0 }, { filePath: '/b.wav', channelIndex: 0 }],
};

test('save-recipe messages carry only what build-recipe takes, without STFT settings', () => {
    assert.deepEqual(parsePanelMessage(pairMessage), pairMessage);
    assert.deepEqual(parsePanelMessage({ type: 'save-recipe', filePath: '/a.wav', bandsPerOctave: 3 }), { type: 'save-recipe', filePath: '/a.wav', bandsPerOctave: 3 });
    assert.equal(parsePanelMessage({ type: 'save-recipe' }), undefined);
    assert.equal(parsePanelMessage({ type: 'save-recipe', filePath: '/a.wav', bandsPerOctave: 2 }), undefined);
    assert.equal(parsePanelMessage({ ...pairMessage, referenceChannel: -1 }), undefined);
    assert.equal(parsePanelMessage({ ...pairMessage, stftOptions: { nFft: 1024, overlapPercent: 75, window: 'hann' } }), undefined);
});

test('the session controller builds the Recipe with the panel STFT settings, only for displayed files, and hands the host a .recipe.json', async () => {
    const payloads: BuildRecipePayload[] = [];
    const saved: ReportArtifactFile[] = [];
    const recipe = { schema: 'wandas.recipe', version: 2, inputs: [], nodes: [], output: 'input-0' };
    const stft = { nFft: 1024, overlapPercent: 75, window: 'hann' as const };
    let options: typeof stft | undefined = stft;
    const ports = {
        scope: () => ({ isCurrent: () => true, canPublish: () => true }),
        stftOptions: () => options,
        lazyContext: (filePath: string) => filePath === '/gone.wav' ? undefined : { analysisRevision: 0 },
        client: { buildRecipe: async (payload: BuildRecipePayload) => { payloads.push(payload); return { name: 'transfer-function', recipe }; } },
        saveRecipe: async (file: ReportArtifactFile) => { saved.push(file); },
        showError: (message: string) => { throw new Error(message); },
    } as unknown as ComparisonSessionPorts;
    const controller = new ComparisonSessionController(ports);

    await controller.dispatch(pairMessage);
    options = undefined;
    await controller.dispatch({ type: 'save-recipe', filePath: '/a.wav' });
    await controller.dispatch({ ...pairMessage, responses: [{ filePath: '/gone.wav', channelIndex: 0 }] });
    await controller.dispatch({ type: 'save-recipe', filePath: '/gone.wav' });

    const { type: _type, ...analysis } = pairMessage;
    assert.deepEqual(payloads, [{ ...analysis, stftOptions: stft }, { filePath: '/a.wav' }], 'files the host no longer displays are never sent');
    assert.equal(saved[0].name, 'transfer-function.recipe.json');
    assert.equal(saved[0].type, 'application/json');
    assert.deepEqual(JSON.parse(saved[0].content), recipe);
});

test('desktop recipe saving writes the chosen destination and says where', async () => {
    const exports: { ExportFlows?: typeof ExportFlows } = {};
    runInNewContext(readFileSync(join(__dirname, '../extension/exportFlows.js'), 'utf8'), {
        exports, Buffer,
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require: (name: string) => name === 'vscode' ? {} : name === 'path' ? require('node:path') : require('../shared/i18n/strings'),
    });
    const writes: Array<[string, string]> = [];
    const notices: string[] = [];
    const asked: string[] = [];
    let destination: { fsPath: string } | undefined = undefined;
    const host = {
        pickRecipeDestination: async (name: string) => { asked.push(name); return destination; },
        writeFile: async (uri: { fsPath: string }, content: Uint8Array) => { writes.push([uri.fsPath, Buffer.from(content).toString('utf-8')]); },
        showInformation: (message: string) => { notices.push(message); },
        language: () => 'ja',
    } as unknown as ExportHost;
    const flows = new exports.ExportFlows!({ exportWavLoop: async () => { throw new Error('unused'); } }, host);
    const file = { name: 'spectrum.recipe.json', content: '{}\n', type: 'application/json' };

    await flows.saveRecipe(file);
    destination = { fsPath: '/work/mine.recipe.json' };
    await flows.saveRecipe(file);

    assert.deepEqual(asked, ['spectrum.recipe.json', 'spectrum.recipe.json']);
    assert.deepEqual(writes, [['/work/mine.recipe.json', '{}\n']]);
    assert.deepEqual(notices, ['レシピを保存しました → /work/mine.recipe.json']);
});

test('an exported image is saved where VS Code\'s dialog says, offered under its own name, and the page hears of it only then', async () => {
    const dialogs: Array<{ title?: string; defaultUri?: { fsPath: string }; filters?: Record<string, string[]> }> = [];
    const writes: Array<[string, number[]]> = [];
    let choose: (uri: { fsPath: string } | undefined) => void = () => undefined;
    const exports: { ExportFlows?: typeof ExportFlows } = {};
    const vscodeMock = {
        env: { language: 'ja' }, Uri: { file: (fsPath: string) => ({ fsPath }) },
        workspace: { workspaceFolders: [{ uri: { fsPath: '/work' } }], fs: { writeFile: async (uri: { fsPath: string }, bytes: Uint8Array) => { writes.push([uri.fsPath, [...bytes]]); } } },
        window: { showSaveDialog: (options: typeof dialogs[number]) => { dialogs.push(options); return new Promise(resolve => { choose = resolve; }); } },
    };
    runInNewContext(readFileSync(join(__dirname, '../extension/exportFlows.js'), 'utf8'), {
        exports, Buffer,
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        require: (name: string) => name === 'vscode' ? vscodeMock : name.startsWith('.') ? require('../shared/i18n/strings') : require(`node:${name}`),
    });
    const flows = new exports.ExportFlows!({ exportWavLoop: async () => { throw new Error('unused'); } });
    const published: unknown[] = [];
    const controller = new ComparisonSessionController({
        scope: () => ({ isCurrent: () => true, canPublish: () => true }),
        publish: (message: unknown) => { published.push(message); },
        saveFile: (file: { name: string; bytes: Uint8Array }) => flows.saveFile(file),
    } as unknown as ComparisonSessionPorts);
    const send = (requestId: string): Promise<void> => controller.dispatch({ type: 'save-file', requestId, name: 'spectrum-overlay_ab12.png', base64: 'AQID' });
    const rule = 'Rule: "exported" is said of a file that is written, and its dialog names the file. Fix: ExportFlows.saveFile, ComparisonSessionController.saveFile';

    const saving = send('save-file-1');
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(dialogs[0].title, 'spectrum-overlay_ab12.png を保存', rule);
    assert.equal(dialogs[0].defaultUri?.fsPath, join('/work', 'spectrum-overlay_ab12.png'), rule);
    assert.deepEqual(JSON.parse(JSON.stringify(dialogs[0].filters)), { PNG: ['png'] });
    assert.deepEqual([published, writes], [[], []], `${rule} (the dialog is still open)`);
    choose({ fsPath: '/work/pictures/fan.png' });
    await saving;
    assert.deepEqual(writes, [['/work/pictures/fan.png', [1, 2, 3]]]);
    assert.deepEqual(published, [{ type: 'save-file-result', requestId: 'save-file-1', saved: 'fan.png' }]);

    const cancelled = send('save-file-2');
    await new Promise(resolve => setImmediate(resolve));
    choose(undefined);
    await cancelled;
    assert.equal(writes.length, 1, 'called off: nothing is written');
    assert.deepEqual(published.at(-1), { type: 'save-file-result', requestId: 'save-file-2', saved: null });
});

test('a report folder is answered once it is written, by the name it has there; called off, null; not written, why', async () => {
    const published: unknown[] = [];
    let finish: (saved: string | null) => void = () => undefined, fail: (error: Error) => void = () => undefined;
    const controller = new ComparisonSessionController({
        scope: () => ({ isCurrent: () => true, canPublish: () => true }),
        publish: (message: unknown) => { published.push(message); },
        saveReportFolder: () => new Promise<string | null>((resolve, reject) => { finish = resolve; fail = reject; }),
    } as unknown as ComparisonSessionPorts);
    const send = (requestId: string): Promise<void> => controller.dispatch({ type: 'save-report-folder', requestId, folder: 'run', files: [{ name: 'report.csv', text: 'a' }] });
    const saving = send('save-file-1');
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(published, [], 'Rule: a report is said to be saved once it is. Fix: ComparisonSessionController.answerSaved');
    finish('run-2');
    await saving;
    const cancelled = send('save-file-2');
    finish(null);
    await cancelled;
    const refused = send('save-file-3');
    fail(new Error('disk full'));
    await refused;
    assert.deepEqual(published, [
        { type: 'save-file-result', requestId: 'save-file-1', saved: 'run-2' },
        { type: 'save-file-result', requestId: 'save-file-2', saved: null },
        { type: 'save-file-result', requestId: 'save-file-3', error: 'disk full' },
    ]);
});

test('save-file carries one file, its bytes or its text, under a plain file name', () => {
    const file = { type: 'save-file', requestId: 'save-file-1', name: 'a.png', base64: 'AQID' };
    assert.deepEqual(parsePanelMessage(file), file);
    assert.equal(parsePanelMessage({ ...file, name: '../a.png' }), undefined);
    assert.equal(parsePanelMessage({ ...file, text: 'both' }), undefined);
    assert.equal(parsePanelMessage({ type: 'save-file', requestId: 'save-file-1', name: 'a.png' }), undefined);
});
