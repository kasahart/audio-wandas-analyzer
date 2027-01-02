import type { SampleOpeningMessage } from '../shared/samples/sampleOpeningMessage';
import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type * as vscode from 'vscode';
import type { AnalysisResultWithError, AnalysisUpdateMessage } from '../shared/analysis/analysisTypes';
import type { PanelBackend, PanelControllerHost, PanelFactory, PanelHandle, PanelPythonEnvironment } from '../extension/panelController';
import type { ExportFlows } from '../extension/exportFlows';
import type { SpectrogramSettingsContext } from '../shared/analysis/savedSpectrogramSettings';

test('directory selection uses live result updates with resource URIs, cache reuse and stale-request protection', async () => {
    const uri = (fsPath: string) => ({ fsPath, toString: () => `file:${fsPath}` });
    class CancellationError extends Error {}
    let samplesParent: string | undefined;
    const directories: Array<{ rootPath: string; panel: PanelHandle | undefined }> = [];
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
    const originalLoad = NodeModule._load;
    NodeModule._load = function(request, parent, isMain) {
        // vscode.Uri.joinPath joins URI paths with '/' on every OS, so the fake must not use the host separator
        // (path.join would yield '\\retention\\sub' on Windows and the '/sub' fixture below would recurse forever).
        if (request === 'vscode') return {
            Uri: { file: uri, joinPath: (base: { fsPath: string }, ...parts: string[]) => uri(path.posix.join(base.fsPath, ...parts)) },
            FileType: { File: 1, Directory: 2, SymbolicLink: 64 }, ViewColumn: { One: 1 }, ProgressLocation: { Notification: 15 },
            CancellationError,
            EventEmitter: class { readonly event = () => ({ dispose() {} }); fire() {} dispose() {} },
            commands: { executeCommand: async () => undefined }, workspace: { fs: {} },
            env: { language: 'en' },
            window: {
                showErrorMessage() {}, showInformationMessage: async () => undefined, showOpenDialog: async () => samplesParent && [uri(samplesParent)],
                showQuickPick() { throw new Error('The page has named the set: nothing asks for it again. Fix: openSamples.ts named'); },
                withProgress: (_options: unknown, task: () => unknown) => task(),
            },
        };
        return originalLoad.call(this, request, parent, isMain);
    };
    let PanelController: typeof import('../extension/panelController').PanelController;
    let ComparisonPanel: typeof import('../webview/panels/ComparisonPanel').ComparisonPanel;
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        PanelController = require('../extension/panelController').PanelController;
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        ComparisonPanel = require('../webview/panels/ComparisonPanel').ComparisonPanel;
    } finally { NodeModule._load = originalLoad; }

    const messages: AnalysisUpdateMessage[] = [];
    const listings: Array<{ rootPath: string; filePaths: string[] }> = [];
    const openings: unknown[] = [];
    let picked: Array<{ fsPath: string }> | undefined;
    let receive: ((message: unknown) => unknown) | undefined;
    let htmlWrites = 0;
    const webview = {
        options: { localResourceRoots: [uri('/retention') as vscode.Uri] } as vscode.WebviewOptions,
        set html(_value: string) { htmlWrites++; },
        asWebviewUri: (source: { fsPath: string }) => ({ toString: () => `vscode-resource:${source.fsPath}` }),
        onDidReceiveMessage: (listener: (message: unknown) => unknown) => { receive = listener; return { dispose() {} }; },
        postMessage: async (message: unknown) => {
            if ((message as { type: string }).type === 'analysis-update') messages.push(message as AnalysisUpdateMessage);
            if ((message as { type: string }).type === 'directory-selection') listings.push(message as { rootPath: string; filePaths: string[] });
            if ((message as { type: string }).type === 'sample-opening') openings.push(message);
            return true;
        },
    };
    const panel: PanelHandle = { webview, onDidDispose: () => ({ dispose() {} }) };
    const factory: PanelFactory = {
        getResults: (target) => ComparisonPanel.getResults(target),
        updateResults: (target, results) => ComparisonPanel.updateResults(target, results),
        replaceResult: (target, result) => ComparisonPanel.replaceResult(target, result),
        showResults: () => panel,
        showDirectory: (...given) => { handed.push(given.at(-1)); directories.push({ rootPath: given[1], panel: given[6] }); webview.html = 'initial shell'; return panel; },
        updateDirectoryResults: (results, target, selectedFilePaths) => ComparisonPanel.updateDirectoryResults(
            results, target as vscode.WebviewPanel, selectedFilePaths,
        ),
    };
    const writes: string[] = [], kept = new Map<string, unknown>(), handed: unknown[] = [], errors: string[] = [], analyzed: string[][] = [];
    const context = {
        extensionUri: uri('/extension'),
        workspaceState: { get: <T>(key: string, fallback: T) => (kept.has(key) ? kept.get(key) as T : fallback), update: async (key: string, value: unknown) => { writes.push(key); kept.set(key, value); } },
    } as unknown as SpectrogramSettingsContext & { extensionUri: vscode.Uri };
    const host: PanelControllerHost = {
        fileSystem: {
            stat: async () => ({ type: 2, ctime: 0, mtime: 0, size: 0 }),
            readDirectory: async (source) => source.fsPath.endsWith('/sub') ? [['b.wav', 1]] : [['a.wav', 1], ['c.wav', 1], ['sub', 2]],
        },
        showOpenDialog: async () => picked as vscode.Uri[] | undefined, executeCommand: async () => undefined,
        showInformation() {}, showError: message => { errors.push(message); },
        language: () => 'ja',
        // The files are not on disk: one version each, so the cache is reused as long as the STFT is the same.
        fileVersion: async () => 'v1',
        withProgress: (_options, task) => task({ report() {} }, { isCancellationRequested: false } as vscode.CancellationToken),
    };
    const pythonEnvironment: PanelPythonEnvironment = {
        getCurrentPythonEnvironmentState: () => ({ pythonCommand: 'python3', status: 'normal', tooltip: 'python3' }),
        onDidChangePythonEnvironmentState: () => ({ dispose() {} }),
    };
    const progressTitles: string[] = [];
    let analysisGate: Promise<void> | undefined;
    let cancelNext = false;
    const controller = new PanelController(context, {} as PanelBackend, {
        warmup() {},
        analyzeFiles: async (filePaths, _stftOptions, progressTitle) => {
            analyzed.push([...filePaths]);
            if (progressTitle) progressTitles.push(progressTitle);
            await analysisGate;
            if (cancelNext) { cancelNext = false; throw new CancellationError(); }
            return filePaths.map(filePath => ({ filePath, fileName: path.basename(filePath), sampleRateHz: 16000,
                durationSeconds: 1, channelCount: 0, sampleCount: 16000, channels: [], analysisRevision: 0,
            } satisfies AnalysisResultWithError));
        },
    }, {} as ExportFlows, { analysisRevision: () => 0, onDidChange: () => ({ dispose() {} }), profile: () => undefined, configureTrack: async () => undefined }, pythonEnvironment, factory, host);
    const tick = () => new Promise<void>(resolve => setImmediate(resolve));
    let sequence = 0;
    const select = async (filePaths: string[]) => {
        receive!({ type: 'analyze-selected-files', requestId: `selection-${++sequence}`, filePaths });
        await tick();
    };
    try {
        await controller.analyzeTarget(uri('/retention') as vscode.Uri);
        await select(['/retention/a.wav', '/retention/c.wav']);
        await select(['/retention/c.wav']);
        await select(['/retention/c.wav', '/retention/sub/b.wav', '/retention/a.wav']);
        assert.equal(htmlWrites, 1, 'checkbox updates must not replace the Webview document');
        assert.deepEqual(analyzed, [['/retention/a.wav', '/retention/c.wav'], ['/retention/sub/b.wav']]);
        assert.equal(messages.length, 3);
        assert.deepEqual(messages.at(-1)!.results.map(r => r.filePath), controller.getActiveFilePaths(panel));
        assert.equal((messages.at(-1)!.results[1] as AnalysisResultWithError & { audioSource: string }).audioSource,
            'vscode-resource:/retention/sub/b.wav');
        assert.deepEqual(webview.options.localResourceRoots!.map(root => root.fsPath), ['/retention'],
            'selection updates must leave Webview options unchanged');
        receive!({ type: 'comparison-panel-ready', calibrationRevisions: [] });
        await tick();
        assert.deepEqual(messages.at(-1)!.selectedFilePaths, controller.getActiveFilePaths(panel));
        assert.ok(messages.at(-1)!.results.every(result => (result as { audioSource?: string }).audioSource?.startsWith('vscode-resource:')));
        // One shown for a look is no track: a page opened anew does not show it (#1589).
        const before = controller.getActiveFilePaths(panel);
        receive!({ type: 'analyze-selected-files', requestId: `selection-${++sequence}`, filePaths: ['/retention/c.wav', '/retention/a.wav'], passing: '/retention/a.wav' });
        await tick();
        assert.deepEqual(messages.at(-1)!.results.map(result => result.filePath), ['/retention/c.wav', '/retention/a.wav']);
        receive!({ type: 'comparison-panel-ready', calibrationRevisions: [] });
        await tick();
        assert.deepEqual([messages.at(-1)!.results.map(result => result.filePath), messages.at(-1)!.selectedFilePaths], [['/retention/c.wav'], ['/retention/c.wav']],
            'Rule: a recording shown for a look is no track (docs/design-spec.md D11). Fix: handlePanelReady in src/extension/panelController.ts');
        // Nor does a file added beside it make it one.
        receive!({ type: 'analyze-selected-files', requestId: `selection-${++sequence}`, filePaths: ['/retention/c.wav', '/retention/a.wav'], passing: '/retention/a.wav' });
        await tick();
        picked = [uri('/retention/sub/b.wav')];
        receive!({ type: 'select-target', targetKind: 'file' });
        for (let wait = 0; wait < 5; wait++) await tick();
        receive!({ type: 'comparison-panel-ready', calibrationRevisions: [] });
        await tick();
        assert.deepEqual([...messages.at(-1)!.selectedFilePaths!].sort(), ['/retention/c.wav', '/retention/sub/b.wav'],
            'Rule: a file added leaves the recording shown for a look no track (docs/design-spec.md D11). Fix: addFiles in src/extension/panelController.ts');
        await select(before);
        let finishRefresh!: () => void;
        analysisGate = new Promise<void>(resolve => { finishRefresh = resolve; });
        const stale = ComparisonPanel.getResults(panel).map((result, index) => index === 0
            ? { ...result, analysisRevision: -1 } : result);
        ComparisonPanel.updateResults(panel, stale);
        const beforeReady = messages.length;
        receive!({ type: 'comparison-panel-ready', calibrationRevisions: [] });
        await tick();
        assert.equal(messages.length, beforeReady + 1, 'ready must synchronize selection before slow calibration refresh');
        assert.deepEqual(messages.at(-1)!.selectedFilePaths, controller.getActiveFilePaths(panel));
        finishRefresh(); await tick();
        assert.deepEqual(progressTitles, ['校正を適用中 (1 ファイル)'], 'native progress titles follow the VS Code display language');
        analysisGate = undefined;
        await select([]);
        assert.deepEqual(messages.at(-1)!.results, []);
        assert.deepEqual(ComparisonPanel.getResults(panel), []);
        assert.equal(htmlWrites, 1);

        await controller.analyzeTarget(uri('/retention') as vscode.Uri, panel);
        let release!: () => void;
        analysisGate = new Promise<void>(resolve => { release = resolve; });
        await select(['/retention/a.wav']);
        await select([]);
        const updateCount = messages.length;
        release(); await tick();
        assert.equal(messages.length, updateCount, 'stale analysis must not restore cleared selection');
        assert.deepEqual(controller.getActiveFilePaths(panel), []);
        assert.deepEqual(ComparisonPanel.getResults(panel), []);
        assert.equal(htmlWrites, 2, 'opening a directory explicitly may initialize a new shell');

        // ＋ Add files: a file from outside the folder is listed beside it and shown at once, in the same document.
        await select(['/retention/c.wav']);
        picked = [uri('/elsewhere/x.wav'), uri('/retention/a.wav')];
        receive!({ type: 'select-target', targetKind: 'file' });
        for (let wait = 0; wait < 5; wait++) await tick();
        assert.deepEqual(listings.at(-1), { type: 'directory-selection', rootPath: '/retention', filePaths: ['/retention/sub/b.wav', '/retention/a.wav', '/retention/c.wav', '/elsewhere/x.wav'] });
        assert.deepEqual(controller.getActiveFilePaths(panel), ['/retention/c.wav', '/elsewhere/x.wav', '/retention/a.wav']);
        assert.deepEqual(messages.at(-1)!.selectedFilePaths, controller.getActiveFilePaths(panel));
        assert.equal(htmlWrites, 2, 'added files do not replace the Webview document');
        // The webview may then select it like any listed file.
        await select(['/elsewhere/x.wav']);
        assert.deepEqual(controller.getActiveFilePaths(panel), ['/elsewhere/x.wav']);
        // Cancelled (the progress notification's Cancel): the files not analysed are not shown, and the panel is
        // told so, so nothing there waits for their tracks (#853); the one already shown stays.
        cancelNext = true;
        const beforeCancel = messages.length;
        await select(['/elsewhere/x.wav', '/retention/sub/b.wav']);
        assert.deepEqual(analyzed.at(-1), ['/retention/sub/b.wav']);
        assert.equal(messages.length, beforeCancel + 1, 'a cancelled analysis still answers the panel');
        assert.deepEqual(messages.at(-1)!.selectedFilePaths, ['/elsewhere/x.wav']);
        assert.deepEqual(messages.at(-1)!.results.map(result => result.filePath), ['/elsewhere/x.wav']);
        assert.deepEqual(writes, [], 'selection updates must not add persistent settings');
        assert.deepEqual(errors, []);

        // A sample set's opening waits for the folder's page to say it is ready (a message posted before its
        // listeners exist is lost), is posted then, once, and a page that says it is ready again gets none (#1015).
        const opening: SampleOpeningMessage = { type: 'sample-opening', set: 'start', tracks: ['/retention/a.wav'], spectrum: true };
        await controller.analyzeTarget(uri('/retention') as vscode.Uri, undefined, { sampleOpening: opening });
        assert.deepEqual(openings, [], 'nothing is posted before the page is ready');
        receive!({ type: 'comparison-panel-ready', calibrationRevisions: [] });
        await tick();
        assert.deepEqual(openings, [opening]);
        receive!({ type: 'comparison-panel-ready', calibrationRevisions: [] });
        await tick();
        assert.deepEqual(openings, [opening], 'a page reloaded later is not set again');
        // A folder opened without one forgets one not yet posted.
        await controller.analyzeTarget(uri('/retention') as vscode.Uri, undefined, { sampleOpening: opening });
        await controller.analyzeTarget(uri('/retention') as vscode.Uri);
        receive!({ type: 'comparison-panel-ready', calibrationRevisions: [] });
        await tick();
        assert.deepEqual(openings, [opening]);

        // Touch plays off is kept by the extension: the panel closed (its page's own state gone with it), the next one starts with it.
        assert.deepEqual(handed.at(-1), {});
        receive!({ type: 'update-view-settings', settings: { touchPlays: false } });
        await tick();
        receive!({ type: 'update-view-settings', settings: { touchPlays: 'no' } });
        await tick();
        await controller.analyzeTarget(uri('/retention') as vscode.Uri);
        assert.deepEqual(handed.at(-1), { touchPlays: false });

        // The page's Samples menu names the set: only the folder to write into is asked, and it opens in this page (#1093).
        samplesParent = mkdtempSync(path.join(tmpdir(), 'awa-page-samples-'));
        try {
            const opened = openings.length, shown = directories.length;
            receive!({ type: 'open-samples', set: 'shaker' });
            const folder = path.join(samplesParent, 'audio-analyzer-samples', 'shaker');
            const until = Date.now() + 10_000;
            while (directories.length === shown && Date.now() < until) await tick();
            assert.deepEqual(directories.slice(shown), [{ rootPath: folder, panel }], 'Fix: the openSamples port in panelController.ts');
            assert.ok(existsSync(path.join(folder, 'input.wav')));
            receive!({ type: 'comparison-panel-ready', calibrationRevisions: [] });
            await tick();
            assert.partialDeepStrictEqual(openings.at(-1), { type: 'sample-opening', set: 'shaker' });
            assert.equal(openings.length, opened + 1);
        } finally { rmSync(samplesParent, { recursive: true, force: true }); }
    } finally { controller.dispose(); }
});
