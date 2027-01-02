import assert from 'node:assert/strict';
import * as path from 'node:path';
import { join } from 'node:path';
import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import test from 'node:test';
import type { SampleOpeningMessage } from '../shared/samples/sampleOpeningMessage';

type Listener<T = unknown> = (event: T) => void;

type PanelAnalysisStub = { analyzeFiles(filePaths: string[]): Promise<unknown> };

function loadActivation(options: {
    /** Replaces the dependency check (default: resolves true at once). */
    checkDependencies?: (pythonCommand: string) => Promise<boolean>;
    /** Stubs the panel controller and orchestrator so the analysis wrapper handed to the panel can be driven. */
    capturePanelAnalysis?: boolean;
    analysing?: (filePaths: string[]) => Promise<unknown[]>;
    /** The calibration revision every file reports (default: the real store's). */
    analysisRevision?: number;
    /** The folder the open dialog answers with (default: cancelled). */
    pickedFolder?: string;
    /** The notices answer with their first button, as if the user pressed it. */
    pressNoticeButton?: boolean;
    /** The quick pick answers with the item whose `set.id` is this (the sample set to open). */
    pickedSampleSet?: string;
} = {}) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as {
        _load: (request: string, parent: unknown, isMain: boolean) => unknown;
    };
    const originalLoad = NodeModule._load;
    const originalConsoleError = console.error;
    const state = {
        registeredCommandIds: [] as string[],
        commandHandlers: new Map<string, (...args: unknown[]) => unknown>(),
        createdTreeViewIds: [] as string[],
        dependencyChecks: [] as string[],
        backendWarmupCalls: 0,
        backendDisposeCalls: 0,
        backendRests: [] as Array<Promise<void>>,
        defaultInterpreterLookups: 0,
        statusShown: false,
        statusShowCalls: 0,
        pythonCommand: 'python3',
        environmentStatus: 'normal' as 'normal' | 'warning',
        openTabs: [] as unknown[],
        analyzedFiles: [] as string[][],
        openedTargets: [] as string[],
        openedCsvs: [] as Array<{ name: string; text: string } | undefined>,
        openedAgain: 0,
        readAgain: 0,
        openedOpenings: [] as Array<SampleOpeningMessage | undefined>,
        informations: [] as string[],
        externals: [] as string[],
        panelAnalysis: undefined as PanelAnalysisStub | undefined,
    };
    const listeners: {
        configuration?: Listener<{ affectsConfiguration(section: string): boolean }>;
        tabs?: Listener;
        environment?: Listener;
        reselected?: Listener<string>;
        installing?: Listener<Promise<void>>;
        trustGranted?: Listener;
        welcomeVisibility?: Listener<{ visible: boolean }>;
    } = {};
    let treeViewOptions: { treeDataProvider?: { getChildren(): unknown[] } } | undefined;

    class TabInputWebview {
        constructor(readonly viewType: string) {}
    }
    const vscodeStub = {
        env: { language: 'en', openExternal: async (uri: { fsPath: string }) => { state.externals.push(uri.fsPath); return true; } },
        ExtensionMode: { Production: 1, Development: 2, Test: 3 },
        commands: {
            registerCommand: (commandId: string, handler: (...args: unknown[]) => unknown) => {
                state.registeredCommandIds.push(commandId);
                state.commandHandlers.set(commandId, handler);
                return { dispose() {} };
            },
            executeCommand: () => Promise.resolve(),
        },
        window: {
            createOutputChannel: () => ({ appendLine() {}, dispose() {} }),
            createStatusBarItem: () => ({
                command: undefined as string | undefined,
                show() { state.statusShown = true; state.statusShowCalls += 1; },
                hide() { state.statusShown = false; },
                dispose() {},
            }),
            createTreeView: (viewId: string, options?: typeof treeViewOptions) => {
                state.createdTreeViewIds.push(viewId);
                treeViewOptions = options;
                return {
                    visible: false,
                    onDidChangeVisibility: (listener: Listener<{ visible: boolean }>) => {
                        listeners.welcomeVisibility = listener;
                        return { dispose() {} };
                    },
                    dispose() {},
                };
            },
            showQuickPick: async (items: Array<{ set?: { id: string } }>) => (options.pickedSampleSet ? items.find(item => item.set?.id === options.pickedSampleSet) : undefined),
            showErrorMessage: async () => undefined,
            showOpenDialog: async () => (options.pickedFolder ? [{ fsPath: options.pickedFolder }] : undefined),
            showInformationMessage: async (message: string, ...items: string[]) => { state.informations.push(message); return options.pressNoticeButton ? items[0] : undefined; },
            withProgress: (_options: unknown, task: () => Promise<unknown>) => task(),
            tabGroups: {
                get all() { return [{ tabs: state.openTabs }]; },
                onDidChangeTabs: (listener: Listener) => {
                    listeners.tabs = listener;
                    return { dispose() {} };
                },
            },
        },
        workspace: {
            getConfiguration: () => ({
                get: <T>(key: string, defaultValue: T) => (key === 'pythonCommand' ? state.pythonCommand as T : defaultValue),
            }),
            onDidChangeConfiguration: (listener: typeof listeners.configuration) => {
                listeners.configuration = listener;
                return { dispose() {} };
            },
            onDidGrantWorkspaceTrust: (listener: Listener) => {
                listeners.trustGranted = listener;
                return { dispose() {} };
            },
            workspaceFolders: undefined,
        },
        StatusBarAlignment: { Left: 1 },
        ProgressLocation: { Notification: 15 },
        CancellationError: class CancellationError extends Error {},
        Uri: { parse: (value: string) => ({ fsPath: value }), file: (value: string) => ({ fsPath: value }) },
        FileType: { Directory: 2 },
        TabInputWebview,
        TreeItem: class {
            description?: string;
            command?: { command: string; title: string };
            iconPath?: unknown;
            constructor(readonly label: string) {}
        },
        ThemeIcon: class {
            constructor(readonly id: string) {}
        },
    };

    NodeModule._load = function patchedLoad(request: string, parent: unknown, isMain: boolean): unknown {
        if (request === 'vscode') { return vscodeStub; }
        if (request === '../testing/workspaceTests') {
            return { registerWorkspaceTests: () => { throw new Error('workspace tests unavailable'); } };
        }
        if (request === '../webview/panels/ComparisonPanel') { return { ComparisonPanel: {} }; }
        if (options.analysisRevision !== undefined && request === './calibrationStore') {
            const real = originalLoad.call(this, request, parent, isMain) as typeof import('../extension/calibrationStore');
            const revision = options.analysisRevision;
            return { ...real, CalibrationStore: class extends real.CalibrationStore { analysisRevision(): number { return revision; } } };
        }
        if (options.capturePanelAnalysis && request === './panelController') {
            return {
                PanelController: class {
                    constructor(_context: unknown, _backend: unknown, analysis: PanelAnalysisStub) { state.panelAnalysis = analysis; }
                    async openAgain(): Promise<void> { state.openedAgain += 1; }
                    async readWhatPythonCouldNot(): Promise<void> { state.readAgain += 1; }
                    async analyzeTarget(uri: { fsPath: string }, _panel?: unknown, options?: { folderCsv?: { name: string; text: string }; sampleOpening?: SampleOpeningMessage }): Promise<void> { state.openedTargets.push(uri.fsPath); state.openedCsvs.push(options?.folderCsv); state.openedOpenings.push(options?.sampleOpening); }
                    dispose(): void {}
                },
            };
        }
        if (options.capturePanelAnalysis && request === './analysisOrchestrator') {
            return {
                AnalysisOrchestrator: class {
                    async analyzeFiles(filePaths: string[]): Promise<unknown[]> {
                        state.analyzedFiles.push(filePaths);
                        return await options.analysing?.(filePaths) ?? [];
                    }
                    warmup(): void {}
                },
            };
        }
        if (request === './pythonBackendServer') {
            return {
                PythonBackendServer: class {
                    constructor(_extensionPath: string, _pythonCommand: unknown, _onPerfLine: unknown, private readonly onReady: () => void) {}
                    async warmup(): Promise<void> {
                        state.backendWarmupCalls += 1;
                        this.onReady();
                    }
                    dispose(): void { state.backendDisposeCalls += 1; }
                    restUntil(ended: Promise<void>): void { state.backendRests.push(ended); }
                },
            };
        }
        if (request === './pythonEnvironment') {
            return {
                PythonEnvironment: class {
                    async selectPythonEnvironment(): Promise<void> {}
                    async checkAndPromptInstallDependencies(candidates: ReadonlyArray<{ command: string }>): Promise<boolean> {
                        const pythonCommand = candidates[0].command;
                        state.dependencyChecks.push(pythonCommand);
                        return options.checkDependencies ? options.checkDependencies(pythonCommand) : true;
                    }
                    dispose(): void {}
                    getPythonCommand(): string { return state.pythonCommand; }
                    getPythonCandidates() { return [{ command: state.pythonCommand, args: [] }]; }
                    interpreterLabel(): string { return state.pythonCommand; }
                    backendInvocation() { return { command: state.pythonCommand, args: [] }; }
                    async refreshDefaultInterpreter(): Promise<boolean> {
                        state.defaultInterpreterLookups += 1;
                        return false;
                    }
                    getCurrentPythonEnvironmentState() {
                        return { pythonCommand: state.pythonCommand, status: state.environmentStatus, tooltip: '' };
                    }
                    onDidChangePythonEnvironmentState(listener: Listener) {
                        listeners.environment = listener;
                        return { dispose() {} };
                    }
                    onDidReselectPythonCommand(listener: Listener<string>) {
                        listeners.reselected = listener;
                        return { dispose() {} };
                    }
                    onDidChangeDefaultInterpreter() { return { dispose() {} }; }
                    setStatusBarNormal(): void { listeners.environment?.({}); }
                    backendStarted(): void { listeners.environment?.({}); }
                    onInstallingPackages(listener: Listener<Promise<void>>) {
                        listeners.installing = listener;
                        return { dispose() {} };
                    }
                    setStatusBarWarning(): void {}
                },
                setStatusBarImporting: () => {},
            };
        }
        if (request === '../shared/utils/audioTarget' || request === '../shared/utils/directorySelection') {
            return {};
        }
        return originalLoad.call(this, request, parent, isMain);
    };
    console.error = () => {};
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const extensionModule = require('../extension/index') as {
        activate(context: { extensionPath: string; extensionUri: { fsPath: string }; globalStorageUri: { fsPath: string }; subscriptions: Array<{ dispose(): void }> }): void;
    };
    return {
        state,
        listeners,
        TabInputWebview,
        welcomeItems: () => treeViewOptions?.treeDataProvider?.getChildren() as Array<{
            label: string;
            description?: string;
            command?: { command: string; title: string };
            iconPath?: { id: string };
        }>,
        activate: () => extensionModule.activate({
            extensionPath: '/tmp/audio-wandas-analyzer',
            extensionUri: { fsPath: '/tmp/audio-wandas-analyzer' },
            globalStorageUri: { fsPath: '/tmp/audio-wandas-analyzer-storage' },
            subscriptions: [],
        }),
        changeConfiguration: (section: string) => listeners.configuration?.({
            affectsConfiguration: (candidate) => candidate === section,
        }),
        restore: () => {
            console.error = originalConsoleError;
            NodeModule._load = originalLoad;
            // Every extension module captured this harness's vscode stub, so the next harness reloads them all.
            const extensionDirectory = path.join(__dirname, '..', 'extension') + path.sep;
            for (const cached of Object.keys(require.cache)) {
                if (cached.startsWith(extensionDirectory)) { delete require.cache[cached]; }
            }
        },
    };
}

async function settle(): Promise<void> {
    for (let index = 0; index < 5; index++) { await new Promise(resolve => setImmediate(resolve)); }
}

test('activation registers the commands and welcome view without starting Python or showing the status bar', async () => {
    const harness = loadActivation();
    try {
        assert.doesNotThrow(() => harness.activate());
        await settle();

        assert.deepEqual(harness.state.registeredCommandIds, [
            'audioWandasAnalyzer.analyzeFile',
            'audioWandasAnalyzer.analyzeThisTarget',
            'audioWandasAnalyzer.openSamples',
            'audioWandasAnalyzer.selectPythonEnvironment',
        ]);
        assert.deepEqual(harness.state.createdTreeViewIds, ['audioWandasAnalyzer.welcomeView']);
        assert.deepEqual(harness.state.dependencyChecks, []);
        assert.equal(harness.state.backendWarmupCalls, 0);
        assert.equal(harness.state.statusShown, false);

        harness.changeConfiguration('audioWandasAnalyzer.pythonCommand');
        harness.changeConfiguration('audioWandasAnalyzer.cacheMemoryMb');
        await settle();
        assert.deepEqual(harness.state.dependencyChecks, [], 'a settings change in an idle window must not start Python either');
        assert.equal(harness.state.backendWarmupCalls, 0);

        const welcomeItems = harness.welcomeItems();
        assert.equal(welcomeItems.length, 2);
        assert.equal(welcomeItems[0].label, 'Drop audio files or folders here');
        assert.equal(welcomeItems[0].description, 'Click to choose a file or folder');
        assert.deepEqual(welcomeItems[0].command, { command: 'audioWandasAnalyzer.analyzeFile', title: 'Analyze File or Folder' });
        assert.equal(welcomeItems[0].iconPath?.id, 'new-file');
        assert.equal(welcomeItems[1].label, 'Open the samples');
        assert.deepEqual(welcomeItems[1].command, { command: 'audioWandasAnalyzer.openSamples', title: 'Open the samples' });
    } finally {
        harness.restore();
    }
});

test('Open the samples asks which set, writes only that set into the picked folder, opens it, says what to try, and offers the guide to one\'s own data', async () => {
    const parent = mkdtempSync(join(tmpdir(), 'awa-open-samples-'));
    const harness = loadActivation({ capturePanelAnalysis: true, pickedFolder: parent, pressNoticeButton: true, pickedSampleSet: 'monitor' });
    try {
        harness.activate();
        await harness.state.commandHandlers.get('audioWandasAnalyzer.openSamples')?.();
        await settle();
        const folder = join(parent, 'audio-analyzer-samples', 'monitor');
        assert.deepEqual(harness.state.openedTargets, [folder]);
        assert.deepEqual(harness.state.openedCsvs, [undefined], 'a set without a CSV attaches none');
        // The monitor's set sets nothing as it opens (calibrating is the thing to try): its note says the order to try.
        assert.deepEqual(harness.state.openedOpenings.map(opening => opening && { set: opening.set, tracks: opening.tracks }), [{ set: 'monitor', tracks: [] }]);
        assert.ok(existsSync(join(folder, 'calibrator-1kHz-94dB.wav')));
        assert.ok(readdirSync(folder).length > 50);
        assert.deepEqual(readdirSync(join(parent, 'audio-analyzer-samples')), ['monitor'], 'only the chosen set is written');
        assert.equal(harness.state.informations.length, 1);
        assert.match(harness.state.informations[0], new RegExp(`Samples in ${folder.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}\\. .*Trend`));
        // The notice's button opens the guide to what to record for one's own data.
        assert.deepEqual(harness.state.externals, ['https://github.com/kasahart/audio-wandas-analyzer/blob/main/docs/own-data.md']);
    } finally {
        harness.restore();
        rmSync(parent, { recursive: true, force: true });
    }
});

test('Open the samples with the inspection set opens it with its scores CSV attached; dismissing the question writes nothing', async () => {
    const parent = mkdtempSync(join(tmpdir(), 'awa-open-samples-'));
    try {
        const none = loadActivation({ capturePanelAnalysis: true, pickedFolder: parent });
        try {
            none.activate();
            await none.state.commandHandlers.get('audioWandasAnalyzer.openSamples')?.();
            await settle();
            assert.deepEqual(none.state.openedTargets, []);
            assert.ok(!existsSync(join(parent, 'audio-analyzer-samples')));
        } finally { none.restore(); }
        const harness = loadActivation({ capturePanelAnalysis: true, pickedFolder: parent, pickedSampleSet: 'inspect' });
        try {
            harness.activate();
            await harness.state.commandHandlers.get('audioWandasAnalyzer.openSamples')?.();
            await settle();
            assert.ok(existsSync(join(parent, 'audio-analyzer-samples', 'inspect', 'scores.csv')));
            // As in the browser, the set's CSV comes attached (as that folder's own), so the table has the scores at once (#1014).
            const csv = harness.state.openedCsvs[0];
            assert.equal(csv?.name, 'scores.csv');
            assert.match(csv?.text ?? '', /^filename,score,line,built\n/);
            assert.doesNotMatch(harness.state.informations[0], /Pick a CSV/);
            // It opens on its pictures, and "Show the answer" sorted by score with its top fan compared: all named by their paths there (#1015, #1398).
            const folder = join(parent, 'audio-analyzer-samples', 'inspect');
            const tour = harness.state.openedOpenings[0]?.tour;
            assert.equal(tour?.basePath, join(folder, 'fan-01.wav'));
            assert.deepEqual(tour?.addedPaths, ['04', '07', '09', '11'].map(fan => join(folder, `fan-${fan}.wav`)));
            assert.equal(tour?.lowPath, join(folder, 'fan-07.wav'));
            assert.equal(tour?.answer.sortByValue, 'descending');
            assert.deepEqual(tour?.answer.compare, { basePath: join(folder, 'fan-01.wav'), comparedPath: join(folder, 'fan-09.wav'), operation: 'wandas.audio.welch' });
        } finally { harness.restore(); }
    } finally {
        rmSync(parent, { recursive: true, force: true });
    }
});

test('Open the samples hands the folder what the set shows as it opens, with its recordings\' paths there (#1015)', async () => {
    const parent = mkdtempSync(join(tmpdir(), 'awa-open-samples-'));
    const harness = loadActivation({ capturePanelAnalysis: true, pickedFolder: parent, pickedSampleSet: 'run-up' });
    try {
        harness.activate();
        await harness.state.commandHandlers.get('audioWandasAnalyzer.openSamples')?.();
        await settle();
        const folder = join(parent, 'audio-analyzer-samples', 'run-up');
        const opening = harness.state.openedOpenings[0];
        assert.equal(opening?.type, 'sample-opening');
        assert.deepEqual(opening?.tracks, [join(folder, 'run-up.wav')], 'VS Code shows the set\'s first tracks too, as the browser does');
        assert.equal(opening?.spectrum, true);
        assert.equal(opening?.harmonics?.filePath, join(folder, 'run-up.wav'));
    } finally {
        harness.restore();
        rmSync(parent, { recursive: true, force: true });
    }
});

test('the first command checks the environment and warms the backend once; later ones reuse it', async () => {
    const harness = loadActivation();
    try {
        harness.activate();
        await harness.state.commandHandlers.get('audioWandasAnalyzer.analyzeFile')?.();
        await settle();
        assert.deepEqual(harness.state.dependencyChecks, ['python3']);
        assert.equal(harness.state.backendWarmupCalls, 1);

        await harness.state.commandHandlers.get('audioWandasAnalyzer.analyzeFile')?.();
        await settle();
        assert.deepEqual(harness.state.dependencyChecks, ['python3']);
    } finally {
        harness.restore();
    }
});

function deferred<T>(): { promise: Promise<T>; resolve(value: T): void } {
    let resolve!: (value: T) => void;
    const promise = new Promise<T>((done) => { resolve = done; });
    return { promise, resolve };
}

test('packages installed into the interpreter in use stop the backend that runs with the older ones (#1371)', () => {
    const harness = loadActivation();
    try {
        harness.activate();
        const ended = Promise.resolve();
        harness.listeners.installing?.(ended);
        assert.deepEqual(harness.state.backendRests, [ended]);
    } finally {
        harness.restore();
    }
});

test('analysis waits for the dependency check (and install) before starting the backend', async () => {
    const check = deferred<boolean>();
    const harness = loadActivation({ checkDependencies: () => check.promise, capturePanelAnalysis: true });
    try {
        harness.activate();
        const analyzing = harness.state.panelAnalysis!.analyzeFiles(['/audio/a.wav']);
        await settle();
        assert.deepEqual(harness.state.dependencyChecks, ['python3']);
        assert.deepEqual(harness.state.analyzedFiles, [], 'the backend must not spawn while the check is still running');
        assert.equal(harness.state.backendWarmupCalls, 0);

        check.resolve(true);
        await analyzing;
        assert.deepEqual(harness.state.analyzedFiles, [['/audio/a.wav']]);
        assert.equal(harness.state.backendWarmupCalls, 1);
    } finally {
        harness.restore();
    }
});

test('analysis does not start when the dependencies are not ready', async () => {
    const check = deferred<boolean>();
    const harness = loadActivation({ checkDependencies: () => check.promise, capturePanelAnalysis: true });
    try {
        harness.activate();
        const analyzing = harness.state.panelAnalysis!.analyzeFiles(['/audio/a.wav']);
        await settle();
        check.resolve(false);
        // Each file comes back as an error track that says why, not as a bare cancellation.
        const notReady = await analyzing as Array<{ filePath: string; fileName: string; error?: string }>;
        assert.deepEqual(notReady.map(result => [result.filePath, result.fileName]), [['/audio/a.wav', 'a.wav']]);
        assert.match(notReady[0].error ?? '', /not ready for analysis/u);
        assert.deepEqual(harness.state.analyzedFiles, []);
        assert.equal(harness.state.backendWarmupCalls, 0);

        // A later analysis reuses the failed result instead of spawning a backend that cannot import wandas.
        const later = await harness.state.panelAnalysis!.analyzeFiles(['/audio/b.wav']) as Array<{ error?: string }>;
        assert.equal(later.length, 1);
        assert.ok(later[0].error);
        assert.deepEqual(harness.state.analyzedFiles, []);
        assert.deepEqual(harness.state.dependencyChecks, ['python3']);
    } finally {
        harness.restore();
    }
});

test('an analysis waiting on a prompt that switches interpreters runs on the new one', async () => {
    const harness: ReturnType<typeof loadActivation> = loadActivation({
        capturePanelAnalysis: true,
        // The first check's prompt creates and selects a .venv, then answers false for the old interpreter.
        checkDependencies: async (pythonCommand) => {
            if (pythonCommand !== 'python3') { return true; }
            harness.state.pythonCommand = '.venv';
            return false;
        },
    });
    try {
        harness.activate();
        const results = await harness.state.panelAnalysis!.analyzeFiles(['/audio/a.wav']);
        assert.deepEqual(harness.state.dependencyChecks, ['python3', '.venv']);
        assert.deepEqual(harness.state.analyzedFiles, [['/audio/a.wav']]);
        assert.deepEqual(results, []);
    } finally {
        harness.restore();
    }
});

test('an analysis waiting on a prompt that reselects the same interpreter takes the new check\'s answer', async () => {
    const harness: ReturnType<typeof loadActivation> = loadActivation({
        capturePanelAnalysis: true,
        // The first check's prompt runs Select Environment, the user picks python3 again and the new check's
        // install succeeds; the first check still answers false for its own run.
        checkDependencies: async () => {
            if (harness.state.dependencyChecks.length > 1) { return true; }
            await settle();
            harness.listeners.reselected?.('python3');
            return false;
        },
    });
    try {
        harness.activate();
        const results = await harness.state.panelAnalysis!.analyzeFiles(['/audio/a.wav']);
        assert.deepEqual(harness.state.dependencyChecks, ['python3', 'python3']);
        assert.deepEqual(harness.state.analyzedFiles, [['/audio/a.wav']]);
        assert.deepEqual(results, []);

        const later = await harness.state.panelAnalysis!.analyzeFiles(['/audio/b.wav']);
        assert.deepEqual(later, [], 'the stale check must not leave the preparation marked failed');
        assert.deepEqual(harness.state.dependencyChecks, ['python3', 'python3']);
    } finally {
        harness.restore();
    }
});

test('the pages opened before Python had its packages are opened again the first time it is ready, and only then', async () => {
    let ready = false;
    const harness = loadActivation({ checkDependencies: async () => ready, capturePanelAnalysis: true });
    try {
        harness.activate();
        await harness.state.panelAnalysis?.analyzeFiles(['/data/a.wav']);
        harness.listeners.environment?.({ status: 'warning' });
        assert.equal(harness.state.openedAgain, 0);

        ready = true;
        harness.listeners.reselected?.('.venv');
        await settle();
        assert.equal(harness.state.openedAgain, 1);

        // A later fault and its repair leave the pages as the user has them; only what was asked for meanwhile is read.
        assert.equal(harness.state.readAgain, 0);
        harness.listeners.environment?.({ status: 'warning' });
        harness.listeners.reselected?.('.venv');
        await settle();
        assert.deepEqual([harness.state.openedAgain, harness.state.readAgain], [1, 1]);
    } finally {
        harness.restore();
    }
});

test('a recording whose analysis ended because the interpreter was changed is read by the new one, whichever is ready first (#1378)', async () => {
    const answers: Array<(results: unknown[]) => void> = [];
    let usable = true;
    const harness = loadActivation({ checkDependencies: async () => usable, capturePanelAnalysis: true, analysing: () => new Promise(resolve => { answers.push(resolve); }) });
    const FIX = 'Fix: analyzeFiles in src/extension/index.ts';
    const stopped = [{ filePath: '/audio/a.wav' }, { filePath: '/audio/b.wav', error: 'PythonBackendServer disposed' }];
    const analyse = (): Promise<Array<{ filePath: string; error?: string; pythonNotReady?: true }>> => harness.state.panelAnalysis!.analyzeFiles(['/audio/a.wav', '/audio/b.wav']) as never;
    try {
        harness.activate();
        for (const newOneFirst of [false, true]) {
            harness.state.analyzedFiles.length = 0;
            const results = analyse();
            await settle();
            harness.listeners.reselected?.('.venv');
            if (newOneFirst) { await settle(); }
            answers.pop()!(stopped);
            await settle();
            assert.deepEqual(harness.state.analyzedFiles, [['/audio/a.wav', '/audio/b.wav'], ['/audio/b.wav']], `only what failed is asked again. ${FIX}`);
            answers.pop()!([{ filePath: '/audio/b.wav' }]);
            assert.deepEqual(await results, [{ filePath: '/audio/a.wav' }, { filePath: '/audio/b.wav' }], FIX);
        }
        // The new one lacks its packages: read once it has them.
        const waiting = analyse();
        await settle();
        usable = false;
        harness.listeners.reselected?.('.venv');
        answers.pop()!(stopped);
        assert.deepEqual((await waiting).map(result => result.pythonNotReady), [undefined, true], FIX);
        usable = true;
        harness.listeners.reselected?.('.venv');
        await settle();
        const failing = analyse();
        await settle();
        answers.pop()!(stopped);
        assert.deepEqual(await failing, stopped, 'one that failed for itself stays so');
    } finally {
        harness.restore();
    }
});

test('a not-ready error track carries the file\'s current revision, so the panel takes it as live', async () => {
    const harness = loadActivation({ checkDependencies: async () => false, capturePanelAnalysis: true, analysisRevision: 3 });
    try {
        harness.activate();
        const results = await harness.state.panelAnalysis!.analyzeFiles(['/audio/a.wav']) as Array<{ analysisRevision: number; error?: string }>;
        assert.equal(results[0].analysisRevision, 3);
        assert.ok(results[0].error);
    } finally {
        harness.restore();
    }
});

test('opening the welcome view prepares Python', async () => {
    const harness = loadActivation();
    try {
        harness.activate();
        harness.listeners.welcomeVisibility?.({ visible: true });
        await settle();
        assert.deepEqual(harness.state.dependencyChecks, ['python3']);
        assert.equal(harness.state.backendWarmupCalls, 1);
    } finally {
        harness.restore();
    }
});

test('pythonCommand, cacheMemoryMb and a reselection restart a backend that was in use', async () => {
    const harness = loadActivation();
    try {
        harness.activate();
        await harness.state.commandHandlers.get('audioWandasAnalyzer.analyzeFile')?.();
        await settle();

        harness.state.pythonCommand = '.venv';
        harness.changeConfiguration('audioWandasAnalyzer.pythonCommand');
        await settle();
        assert.equal(harness.state.backendDisposeCalls, 1);
        assert.deepEqual(harness.state.dependencyChecks, ['python3', '.venv']);
        assert.equal(harness.state.backendWarmupCalls, 2);

        harness.changeConfiguration('audioWandasAnalyzer.cacheMemoryMb');
        await settle();
        assert.equal(harness.state.backendDisposeCalls, 2);
        assert.equal(harness.state.backendWarmupCalls, 3);
        assert.deepEqual(harness.state.dependencyChecks, ['python3', '.venv'], 'the cache budget does not change the environment');

        harness.listeners.reselected?.('.venv');
        await settle();
        assert.equal(harness.state.backendDisposeCalls, 3);
        assert.deepEqual(harness.state.dependencyChecks, ['python3', '.venv', '.venv']);
        assert.equal(harness.state.backendWarmupCalls, 4);
    } finally {
        harness.restore();
    }
});

test('granting workspace trust looks for the interpreter again and restarts a backend that was in use', async () => {
    const harness = loadActivation();
    try {
        harness.activate();
        harness.listeners.trustGranted?.(undefined);
        await settle();
        assert.deepEqual(harness.state.dependencyChecks, [], 'an idle window still does not start Python');

        await harness.state.commandHandlers.get('audioWandasAnalyzer.analyzeFile')?.();
        await settle();
        assert.equal(harness.state.defaultInterpreterLookups, 1, 'the lookup after the grant is reused');

        harness.state.pythonCommand = '.venv';
        harness.listeners.trustGranted?.(undefined);
        await settle();
        assert.equal(harness.state.defaultInterpreterLookups, 2);
        assert.deepEqual(harness.state.dependencyChecks, ['python3', '.venv']);
        assert.equal(harness.state.backendWarmupCalls, 2);
    } finally {
        harness.restore();
    }
});

test('the Python status bar item shows while an analyzer panel is open or after a failure', async () => {
    const harness = loadActivation();
    try {
        harness.activate();
        assert.equal(harness.state.statusShown, false);

        harness.state.openTabs.push({ input: new harness.TabInputWebview('mainThreadWebview-audioWandasAnalyzer.comparison') });
        harness.listeners.tabs?.({});
        assert.equal(harness.state.statusShown, true);

        harness.state.openTabs.length = 0;
        harness.state.openTabs.push({ input: new harness.TabInputWebview('mainThreadWebview-markdown.preview') });
        harness.listeners.tabs?.({});
        assert.equal(harness.state.statusShown, false);

        harness.state.environmentStatus = 'warning';
        harness.listeners.environment?.({});
        assert.equal(harness.state.statusShown, true);
    } finally {
        harness.restore();
    }
});
