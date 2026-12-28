import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import type * as vscode from 'vscode';
import type { AnalysisResultWithError } from '../shared/analysis/analysisTypes';
import type { PanelBackend, PanelControllerHost, PanelFactory, PanelHandle, PanelPythonEnvironment } from '../extension/panelController';
import type { ExportFlows } from '../extension/exportFlows';
import type { SpectrogramSettingsContext } from '../shared/analysis/savedSpectrogramSettings';

test('a file write the panel has already read is not told as a change; a later write is (a recording\'s take, its last write told late)', async () => {
    const uri = (fsPath: string) => ({ fsPath, toString: () => `file:${fsPath}` });
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
    const originalLoad = NodeModule._load;
    NodeModule._load = function(request, parent, isMain) {
        if (request === 'vscode') return {
            Uri: { file: uri, joinPath: (base: { fsPath: string }, ...parts: string[]) => uri(path.posix.join(base.fsPath, ...parts)) },
            FileType: { File: 1, Directory: 2, SymbolicLink: 64 }, ViewColumn: { One: 1 }, ProgressLocation: { Notification: 15 },
            CancellationError: class extends Error {},
            EventEmitter: class { readonly event = () => ({ dispose() {} }); fire() {} dispose() {} },
            commands: { executeCommand: async () => undefined }, workspace: { fs: {} },
            window: { showErrorMessage() {}, showInformationMessage() {}, showOpenDialog() {} },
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

    const notices: string[] = [];
    /** What the folder holds now, and each list the panel was told. */
    let inFolder = ['rec.wav'];
    const lists: string[][] = [];
    let receive: ((message: unknown) => unknown) | undefined;
    const webview = {
        options: { localResourceRoots: [uri('/take') as vscode.Uri] } as vscode.WebviewOptions,
        set html(_value: string) { /* the shell */ },
        asWebviewUri: (source: { fsPath: string }) => ({ toString: () => `vscode-resource:${source.fsPath}` }),
        onDidReceiveMessage: (listener: (message: unknown) => unknown) => { receive = listener; return { dispose() {} }; },
        postMessage: async (message: unknown) => {
            const notice = message as { type: string; filePath: string; current?: boolean };
            if (notice.type === 'directory-selection') lists.push((message as { filePaths: string[] }).filePaths);
            if (notice.type === 'entry-source-changed') notices.push(notice.current ? `${notice.filePath} (current)` : notice.filePath);
            return true;
        },
    };
    const panel: PanelHandle = { webview, onDidDispose: () => ({ dispose() {} }) };
    const factory: PanelFactory = {
        getResults: (target) => ComparisonPanel.getResults(target),
        updateResults: (target, results) => ComparisonPanel.updateResults(target, results),
        replaceResult: (target, result) => ComparisonPanel.replaceResult(target, result),
        showResults: () => panel,
        showDirectory: () => panel,
        updateDirectoryResults: (results, target, selectedFilePaths) => ComparisonPanel.updateDirectoryResults(results, target as vscode.WebviewPanel, selectedFilePaths),
    };
    const context = {
        extensionUri: uri('/extension'),
        workspaceState: { get: <T>(_key: string, fallback: T) => fallback, update: async () => undefined },
    } as unknown as SpectrogramSettingsContext & { extensionUri: vscode.Uri };
    // The file's version on disk, as storedScanIdentity reads it; a test sets it to stand for a write.
    let version = 'v1';
    /** Set by a step: runs while the disk version is read, once. */
    let duringRead: (() => Promise<void>) | undefined;
    let changed: ((filePath: string) => void) | undefined;
    const host: PanelControllerHost = {
        fileSystem: {
            stat: async () => ({ type: 2, ctime: 0, mtime: 0, size: 0 }),
            readDirectory: async () => inFolder.map(name => [name, 1]),
        },
        showOpenDialog: async () => undefined, executeCommand: async () => undefined,
        showInformation() {}, showError: message => { throw new Error(message); },
        language: () => 'en',
        fileVersion: async () => { const during = duringRead; duringRead = undefined; if (during) await during(); return version; },
        watchFolder: (_folder, listener) => { changed = listener; return { dispose() {} }; },
        withProgress: (_options, task) => task({ report() {} }, { isCancellationRequested: false } as vscode.CancellationToken),
    };
    const pythonEnvironment: PanelPythonEnvironment = {
        getCurrentPythonEnvironmentState: () => ({ pythonCommand: 'python3', status: 'normal', tooltip: 'python3' }),
        onDidChangePythonEnvironmentState: () => ({ dispose() {} }),
    };
    /** Set by a step: the file is written while the analysis reads it (after it read the version before). */
    let writeWhileRead: string | undefined;
    const controller = new PanelController(context, {} as PanelBackend, {
        warmup() {},
        analyzeFiles: async (filePaths) => { if (writeWhileRead) { version = writeWhileRead; writeWhileRead = undefined; } return filePaths.map(filePath => ({ filePath, fileName: path.basename(filePath), sampleRateHz: 16000,
            durationSeconds: 1, channelCount: 0, sampleCount: 16000, channels: [], analysisRevision: 0 } satisfies AnalysisResultWithError)); },
    }, {} as ExportFlows, { analysisRevision: () => 0, onDidChange: () => ({ dispose() {} }), profile: () => undefined, configureTrack: async () => undefined }, pythonEnvironment, factory, host);
    const settle = async (): Promise<void> => { for (let wait = 0; wait < 10; wait++) await new Promise<void>(resolve => setImmediate(resolve)); };
    const FIX = 'Fix: panelController.ts toldChanged compares the file\'s version now with the one its shown analysis was made under';
    try {
        await controller.analyzeTarget(uri('/take') as vscode.Uri);
        receive!({ type: 'analyze-selected-files', requestId: 'selection-1', filePaths: ['/take/rec.wav'] });
        await settle();
        assert.ok(changed, 'the folder of the file shown is watched');
        // The take's last write, told after the panel read the finished file: the same version, so nothing changed.
        changed('/take/rec.wav');
        await settle();
        assert.deepEqual(notices, ['/take/rec.wav (current)'], `a write the panel already read stopped its track as changed (its header is still read again). ${FIX}`);
        // Written again on disk: another version, told.
        notices.length = 0;
        version = 'v2';
        changed('/take/rec.wav');
        await settle();
        assert.deepEqual(notices, ['/take/rec.wav'], `a real write must still be told. ${FIX}`);

        // Shown again (v2 read), then written again, and an analysis of the new version lands while the notice reads
        // the disk: what is shown is that version, so the notice is current.
        receive!({ type: 'analyze-selected-files', requestId: 'selection-v2', filePaths: ['/take/rec.wav'] });
        await settle();
        notices.length = 0;
        version = 'v3';
        duringRead = async () => { receive!({ type: 'analyze-selected-files', requestId: 'selection-late', filePaths: ['/take/rec.wav'] }); await settle(); };
        changed('/take/rec.wav');
        await settle();
        await settle();
        assert.deepEqual(notices, ['/take/rec.wav (current)'], `an analysis that landed while the notice read the disk was stopped as changed. ${FIX}`);

        // Analysed again (new STFT settings) while the file is written during the read: the read was of the version
        // before, so the late news of the write is told (the version is taken before the analysis, never after).
        receive!({ type: 'analyze-selected-files', requestId: 'selection-2', filePaths: ['/take/rec.wav'] });
        await settle();
        writeWhileRead = 'v4';
        receive!({ type: 'request-reanalyze', settings: { auto: false, stft: { nFft: 2048, overlapPercent: 75, window: 'hann' }, display: { dbMin: null, dbMax: null, maxFrequencyHz: null } } });
        await settle();
        notices.length = 0;
        changed('/take/rec.wav');
        await settle();
        assert.deepEqual(notices, ['/take/rec.wav'], `a write during an analysis again must be told. ${FIX}`);
    } finally { controller.dispose(); }

    // The trend counts the folder as it is now: a recording put into it since it was opened joins the panel's list,
    // where it can be ticked; one that left the folder stays listed.
    const counted: string[][] = [];
    /** Told as the backend is asked for a plan. */
    let asked = (): void => undefined;
    const kept = mkdtempSync(path.join(tmpdir(), 'awa-relist-'));
    const trend = new PanelController({ ...context, storageUri: uri(kept) } as never, { summary: async (_command: string, payload: { files: string[] }) => { counted.push(payload.files); asked(); return {}; } } as unknown as PanelBackend, {
        warmup() {},
        analyzeFiles: async () => [],
    }, {} as ExportFlows, { analysisRevision: () => 0, onDidChange: () => ({ dispose() {} }), profile: () => undefined, configureTrack: async () => undefined }, pythonEnvironment, factory, host);
    try {
        await trend.analyzeTarget(uri('/take') as vscode.Uri);
        // (The plan reads the real disk first, which a busy machine makes slow: waited for by its call, not by turns.)
        const plan = async (): Promise<void> => {
            let late: NodeJS.Timeout | undefined;
            const called = new Promise<void>((resolve, reject) => {
                asked = resolve;
                late = setTimeout(() => reject(new Error('the backend was not asked for the plan within 60 s')), 60_000);
            });
            receive!({ type: 'summary', requestId: `plan-${counted.length}`, op: 'plan' });
            await called.finally(() => clearTimeout(late));
            await settle();
        };
        await plan();
        assert.deepEqual([counted, lists], [[['rec.wav']], []], 'nothing was put in: the panel is told no list');
        inFolder = ['new.wav'];
        counted.length = 0;
        await plan();
        assert.deepEqual([counted, lists], [[['rec.wav', 'new.wav']], [['/take/rec.wav', '/take/new.wav']]], 'Rule: an update reads the recordings added since the folder was opened (docs/own-data.md 5). Fix: panelController.ts relistFolder');
    } finally { trend.dispose(); rmSync(kept, { recursive: true, force: true }); inFolder = ['rec.wav']; }

    // A file opened alone (no folder): the take saved beside it is added with the shown files and read then.
    notices.length = 0;
    version = 'v1';
    const alone = new PanelController(context, {} as PanelBackend, {
        warmup() {},
        analyzeFiles: async (filePaths) => filePaths.map(filePath => ({ filePath, fileName: path.basename(filePath), sampleRateHz: 16000,
            durationSeconds: 1, channelCount: 0, sampleCount: 16000, channels: [], analysisRevision: 0 } satisfies AnalysisResultWithError)),
    }, {} as ExportFlows, { analysisRevision: () => 0, onDidChange: () => ({ dispose() {} }), profile: () => undefined, configureTrack: async () => undefined }, pythonEnvironment, factory, host);
    try {
        await alone.analyzeFiles(['/take/a.wav']);
        await alone.analyzeFiles(['/take/a.wav', '/take/rec.wav'], panel);
        changed('/take/rec.wav');
        await settle();
        assert.deepEqual(notices, ['/take/rec.wav (current)'], `a take added to a panel with no folder stopped as changed. ${FIX}`);
        notices.length = 0;
        version = 'v2';
        changed('/take/rec.wav');
        await settle();
        assert.deepEqual(notices, ['/take/rec.wav']);
    } finally { alone.dispose(); }
});
