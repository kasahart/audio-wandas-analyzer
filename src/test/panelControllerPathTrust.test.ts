import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import type * as vscode from 'vscode';
import type { AnalysisResultWithError } from '../shared/analysis/analysisTypes';
import type { ExportWavLoopMessage } from '../shared/utils/audioTarget';
import type { PanelBackend, PanelControllerHost, PanelFactory, PanelHandle, PanelPythonEnvironment } from '../extension/panelController';
import type { ExportFlows } from '../extension/exportFlows';
import type { TargetFileSystem } from '../extension/targetDiscovery';
import type { SpectrogramSettingsContext } from '../shared/analysis/savedSpectrogramSettings';

const pythonEnvironment: PanelPythonEnvironment = {
    getCurrentPythonEnvironmentState: () => ({ pythonCommand: 'python3', status: 'normal', tooltip: 'python3' }),
    onDidChangePythonEnvironmentState: () => ({ dispose() {} }),
};

class CancellationError extends Error {}
const FileType = { File: 1, Directory: 2, SymbolicLink: 64 };
const uri = (fsPath: string) => ({ fsPath, toString: () => `file:${fsPath}` });

/** URIs the code under test built with `vscode.Uri.joinPath`: one per folder it queued a read for or listed. */
let joinedUris = 0;

function loadWithVscodeMock<T>(load: () => T): T {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
    const originalLoad = NodeModule._load;
    NodeModule._load = function(request, parent, isMain) {
        if (request === 'vscode') return {
            Uri: { file: uri, joinPath: (base: { fsPath: string }, ...parts: string[]) => { joinedUris++; return uri(path.join(base.fsPath, ...parts)); } },
            FileType, ViewColumn: { One: 1 }, ProgressLocation: { Notification: 15 }, CancellationError,
            EventEmitter: class { readonly event = () => ({ dispose() {} }); fire() {} dispose() {} },
            commands: { executeCommand: async () => undefined }, workspace: { fs: {} }, env: { language: 'en' },
            window: { showErrorMessage() {}, showInformationMessage() {}, showOpenDialog() {} },
        };
        return originalLoad.call(this, request, parent, isMain);
    };
    try { return load(); } finally { NodeModule._load = originalLoad; }
}

// eslint-disable-next-line @typescript-eslint/no-require-imports
const { PanelController } = loadWithVscodeMock(() => require('../extension/panelController') as typeof import('../extension/panelController'));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { buildDirectoryTree } = loadWithVscodeMock(() => require('../extension/targetDiscovery') as typeof import('../extension/targetDiscovery'));
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { openDroppedTargets, openTarget } = loadWithVscodeMock(() => require('../extension/extensionContributions') as typeof import('../extension/extensionContributions'));

const tick = () => new Promise<void>(resolve => setImmediate(resolve));
// The vscode mock joins URIs with the platform separator; synthetic listings are keyed by POSIX paths, temp-folder ones by host paths.
const posixPath = (fsPath: string) => fsPath.replace(/\\/gu, '/');

/** `refused`: the folders that cannot be read (no permission). */
function directoryFileSystem(listing: Record<string, Array<[string, number]>>, refused?: RegExp): TargetFileSystem {
    return {
        stat: async () => ({ type: FileType.Directory, ctime: 0, mtime: 0, size: 0 }),
        readDirectory: async (source) => {
            if (refused?.test(posixPath(source.fsPath))) throw new Error(`EACCES: permission denied, scandir '${source.fsPath}'`);
            return (listing[source.fsPath] ?? listing[posixPath(source.fsPath)]) ?? [];
        },
    };
}

/** A folder panel over a real folder (so an unguarded read would succeed) and a file outside it. */
function folderPanel(options: { listing?: (root: string) => Record<string, Array<[string, number]>>; refused?: RegExp; withProgress?: PanelControllerHost['withProgress']; analysing?: (filePaths: string[]) => Partial<AnalysisResultWithError> | void; keepsResults?: boolean } = {}) {
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-trust-root-'));
    const outside = path.join(mkdtempSync(path.join(os.tmpdir(), 'awa-trust-outside-')), 'secret.wav');
    writeFileSync(path.join(root, 'a.wav'), Buffer.alloc(64));
    writeFileSync(outside, Buffer.alloc(64));
    const inside = path.join(root, 'a.wav');

    const published: Array<Record<string, unknown>> = [];
    let receive: ((message: unknown) => unknown) | undefined;
    const panel: PanelHandle = {
        webview: {
            onDidReceiveMessage: (listener) => { receive = listener; return { dispose() {} }; },
            postMessage: async (message) => { published.push(message as Record<string, unknown>); return true; },
        },
        onDidDispose: () => ({ dispose() {} }),
    };
    let shown: AnalysisResultWithError[] = [];
    const factory: PanelFactory = {
        getResults: () => shown, updateResults() {},
        replaceResult: (_panel, result) => shown = shown.map(at => at.filePath === result.filePath ? result : at),
        showResults: (_extensionUri, results) => { if (options.keepsResults) { shown = results; } return panel; }, showDirectory: () => panel,
        updateDirectoryResults: async results => { if (options.keepsResults) { shown = results; } return true; },
    };
    const errors: string[] = [], infos: string[] = [];
    const host: PanelControllerHost = {
        fileSystem: directoryFileSystem(options.listing?.(root) ?? { [root]: [['a.wav', FileType.File]] }, options.refused),
        showOpenDialog: async () => undefined, executeCommand: async () => undefined,
        showInformation: message => { infos.push(message); }, showError: message => { errors.push(message); },
        language: () => 'en',
        withProgress: options.withProgress ?? ((_options, task) => task({ report() {} }, { isCancellationRequested: false } as vscode.CancellationToken)),
    };
    const scanned: Array<{ filePath: string; reference?: { filePath: string } }> = [];
    const backend = {
        scan: async (request: { filePath: string; reference?: { filePath: string } }) => {
            scanned.push(request);
            return { ok: false, reason: 'scanned' };
        },
        calibrationFor: () => undefined,
    } as unknown as PanelBackend;
    const exported: ExportWavLoopMessage[] = [];
    const exports = { wavExport: async (message: ExportWavLoopMessage) => { exported.push(message); return undefined; } } as unknown as ExportFlows;
    const context = {
        extensionUri: uri(path.resolve(__dirname, '../..')),
        workspaceState: { get: <T>(_key: string, fallback?: T) => fallback, update: async () => undefined },
    } as unknown as SpectrogramSettingsContext & { extensionUri: vscode.Uri };
    const analysis = {
        warmup() {},
        analyzeFiles: async (filePaths: string[]) => ((extra) => filePaths.map(filePath => ({ filePath, fileName: path.basename(filePath), sampleRateHz: 16000,
            durationSeconds: 1, channelCount: 0, sampleCount: 16000, channels: [], analysisRevision: 0, ...extra } satisfies AnalysisResultWithError)))(options.analysing?.(filePaths) ?? {}),
    };
    const controller = new PanelController(context, backend, analysis, exports, { analysisRevision: () => 0, onDidChange: () => ({ dispose() {} }), profile: () => undefined, configureTrack: async () => undefined }, pythonEnvironment, factory, host);
    // Waits for the reply that ends the request (compare-scan-done, ...) or, for an export, a few turns of the loop.
    const send = async (message: unknown, done?: string) => {
        const before = published.length;
        receive!(message);
        for (let i = 0; i < 200 && (!done || !published.slice(before).some(reply => reply['type'] === done)); i++) {
            await new Promise<void>(resolve => setTimeout(resolve, done ? 5 : 0));
        }
    };
    return { shown: () => shown, root, inside, outside, controller, panel, published, scanned, exported, errors, infos, send };
}

test('entry probe reads headers of listed files only', async () => {
    const env = folderPanel();
    await env.controller.analyzeTarget(uri(env.root) as vscode.Uri);
    await env.send({ type: 'entry-probe', requestId: 'probe-1', filePaths: [env.inside, env.outside] }, 'entry-probe-done');
    const results = env.published.filter(message => message['type'] === 'entry-probe-result');
    assert.equal(results.length, 2);
    assert.equal(results.find(message => message['filePath'] === env.outside)?.['error'], `Not a file this panel lists: ${env.outside}`);
    assert.notEqual(results.find(message => message['filePath'] === env.inside)?.['error'], `Not a file this panel lists: ${env.inside}`);
});

test('compare scan rejects an unlisted file, as a target or as the reference', async () => {
    const env = folderPanel();
    await env.controller.analyzeTarget(uri(env.root) as vscode.Uri);
    const recipe = { schema: 'wandas.recipe', nodes: [], output: 'out' };
    await env.send({ type: 'compare-scan', requestId: 'row-1', filePaths: [env.outside, env.inside], recipe, stage: 'out' }, 'compare-scan-done');
    assert.deepEqual(env.scanned.map(request => request.filePath), [env.inside]);
    await env.send({ type: 'compare-scan', requestId: 'track-1', filePaths: [env.inside], recipe, stage: 'out',
        reference: { filePath: env.outside, step: 'welch', recipe } }, 'compare-scan-done');
    assert.equal(env.scanned.length, 1, 'a scan against an unlisted reference must not reach the backend');
    const last = env.published.filter(message => message['type'] === 'compare-scan-result').at(-1);
    assert.deepEqual(last?.['result'], { ok: false, reason: `Not a file this panel lists: ${env.outside}` });
});

test('opening every page again passes over one closed meanwhile, and one that fails does not keep the rest closed', async () => {
    const { controller } = folderPanel();
    const { openings } = controller as unknown as { openings: Map<object, () => Promise<void>> };
    const opened: string[] = [], closed = {};
    openings.set({}, async () => { opened.push('first'); openings.delete(closed); throw new Error('no such folder'); });
    openings.set(closed, async () => { opened.push('closed'); });
    openings.set({}, async () => { opened.push('last'); });
    await assert.rejects(controller.openAgain(), /no such folder/u);
    assert.deepEqual(opened, ['first', 'last'], 'Rule: once Python has its packages every page still open is opened again. Fix: src/extension/panelController.ts openAgain');
});

test('a recording ticked while Python was not ready is read once it is, and so is one ticked again (#1378)', async () => {
    let ready = false;
    const asked: string[][] = [];
    const env = folderPanel({ listing: root => ({ [root]: [['a.wav', FileType.File], ['b.wav', FileType.File]] }), analysing: filePaths => { asked.push(filePaths); return ready ? {} : { error: 'not ready', pythonNotReady: true }; }, keepsResults: true });
    await env.controller.analyzeTarget(uri(env.root) as vscode.Uri);
    const tick = (requestId: string, filePaths: string[]) => env.send({ type: 'analyze-selected-files', requestId, filePaths });
    const both = [env.inside, path.join(env.root, 'b.wav')];
    await tick('on', both);
    assert.deepEqual(env.shown().map(result => result.error), ['not ready', 'not ready']);
    ready = true;
    await env.controller.readWhatPythonCouldNot();
    assert.deepEqual(env.shown().map(result => result.error), [undefined, undefined], 'Fix: readWhatPythonCouldNot in src/extension/panelController.ts');
    assert.equal(env.published.filter(message => message['type'] === 'analysis-update').length, 1);
    await env.controller.readWhatPythonCouldNot();
    assert.deepEqual(asked, [both, both], 'read together, and one that was read is not read again');

    // Unticked when Python came back: nothing shown is to be read, and the kept failure is no answer.
    ready = false;
    const other = folderPanel({ analysing: () => ready ? {} : { error: 'not ready', pythonNotReady: true }, keepsResults: true });
    await other.controller.analyzeTarget(uri(other.root) as vscode.Uri);
    await other.send({ type: 'analyze-selected-files', requestId: 'on', filePaths: [other.inside] });
    await other.send({ type: 'analyze-selected-files', requestId: 'off', filePaths: [] });
    ready = true;
    await other.controller.readWhatPythonCouldNot();
    await other.send({ type: 'analyze-selected-files', requestId: 'again', filePaths: [other.inside] });
    assert.deepEqual(other.shown().map(result => result.error), [undefined], 'Fix: hasCachedResult in src/extension/panelSession.ts');
});

test('a recording opened alone while Python was not ready is shown when its tab comes to the front again after it was read (#1378)', async () => {
    let ready = false;
    const env = folderPanel({ analysing: () => ready ? {} : { error: 'not ready', pythonNotReady: true }, keepsResults: true });
    await env.controller.analyzeFiles([env.inside]);
    ready = true;
    await env.controller.readWhatPythonCouldNot();
    // (The tab was behind another: its page, loaded anew, is the one made with the failure, of the same calibration.)
    env.published.length = 0;
    await env.send({ type: 'comparison-panel-ready', calibrationRevisions: [{ filePath: env.inside, analysisRevision: 0 }] });
    assert.deepEqual(env.published.filter(message => message['type'] === 'analysis-update').map(message => (message['results'] as AnalysisResultWithError[])[0].error), [undefined],
        'Fix: madeWithoutPython in src/extension/panelController.ts handlePanelReady');
});

test('a folder opened again keeps the recordings ticked, and those added whose analysis was cancelled; opened over by another folder, it adds nothing there', async () => {
    const env = folderPanel();
    await env.controller.analyzeTarget(uri(env.root) as vscode.Uri);
    const { openings, sessions } = env.controller as unknown as { openings: Map<object, () => Promise<void>>; sessions: Map<object, { directorySelection: { rootPath: string; selectedFilePaths: string[]; extraFilePaths?: string[]; cancelledFilePaths?: string[]; passing?: string } | null }> };
    const session = sessions.get(env.panel)!, again = [...openings.values()][0];
    const FIX = 'Fix: this.openings in src/extension/panelController.ts';
    session.directorySelection = { ...session.directorySelection!, selectedFilePaths: [env.inside], extraFilePaths: [env.outside], cancelledFilePaths: [env.outside] };
    await again();
    assert.deepEqual(session.directorySelection?.selectedFilePaths, [env.inside, env.outside], FIX);
    // One shown for a look was never ticked (#1589): it stays listed, and is no track.
    session.directorySelection = { ...session.directorySelection, selectedFilePaths: [env.inside, env.outside], passing: env.outside };
    await again();
    assert.deepEqual([session.directorySelection?.selectedFilePaths, session.directorySelection?.extraFilePaths], [[env.inside], [env.outside]], `Rule: the temporary recording is no track (docs/design-spec.md D11). ${FIX}`);
    const other = { ...session.directorySelection, rootPath: '/another', selectedFilePaths: [], extraFilePaths: [] };
    const running = again();
    // (Another folder answered first.)
    (session as unknown as { beginStateRequest(): number }).beginStateRequest();
    session.directorySelection = other;
    await running;
    assert.deepEqual([other.selectedFilePaths, other.extraFilePaths], [[], []], FIX);
});

test('an added recording whose analysis was cancelled is shown when the folder is opened again; ticked since and unticked, it is not', async () => {
    let cancel = true;
    const env = folderPanel({ analysing: () => { if (cancel) throw new CancellationError(); } });
    await env.controller.analyzeTarget(uri(env.root) as vscode.Uri);
    const { openings, sessions } = env.controller as unknown as { openings: Map<object, () => Promise<void>>; sessions: Map<object, { directorySelection: { selectedFilePaths: string[]; allFilePaths: string[]; extraFilePaths?: string[] } | null }> };
    const session = sessions.get(env.panel)!, again = [...openings.values()][0];
    const RULE = 'Rule: a page opened again once Python is there shows the added recordings the person did not untick. Fix: cancelledFilePaths in src/extension/panelController.ts';
    const tick = (requestId: string, filePaths: string[]): Promise<unknown> => env.send({ type: 'analyze-selected-files', requestId, filePaths });
    session.directorySelection = { ...session.directorySelection!, extraFilePaths: [env.outside], allFilePaths: [env.inside, env.outside] };
    await tick('1', [env.outside]);
    await new Promise(resolve => setTimeout(resolve, 20));
    assert.deepEqual(session.directorySelection?.selectedFilePaths, []);
    cancel = false;
    await again();
    assert.deepEqual(session.directorySelection?.selectedFilePaths, [env.outside], RULE);
    await tick('2', []);
    await again();
    assert.deepEqual(session.directorySelection?.selectedFilePaths, [], RULE);
});

test('a folder opened again lists an added recording that was unticked, and leaves it unticked', async () => {
    const env = folderPanel();
    await env.controller.analyzeTarget(uri(env.root) as vscode.Uri);
    const { openings, sessions } = env.controller as unknown as { openings: Map<object, () => Promise<void>>; sessions: Map<object, { directorySelection: { selectedFilePaths: string[]; allFilePaths: string[]; extraFilePaths?: string[] } | null }> };
    const session = sessions.get(env.panel)!, again = [...openings.values()][0];
    const RULE = 'Rule: a page opened again once Python is there keeps what was ticked and unticked meanwhile. Fix: this.openings in src/extension/panelController.ts';
    for (const ticked of [[env.inside], []]) {
        session.directorySelection = { ...session.directorySelection!, selectedFilePaths: ticked, extraFilePaths: [env.outside] };
        await again();
        assert.deepEqual(session.directorySelection?.selectedFilePaths, ticked, RULE);
        assert.deepEqual(session.directorySelection?.extraFilePaths, [env.outside], RULE);
        assert.ok(session.directorySelection?.allFilePaths.includes(env.outside), RULE);
    }
});

test('WAV export plans only the listed files and opens no dialog when none are', async () => {
    const env = folderPanel();
    await env.controller.analyzeTarget(uri(env.root) as vscode.Uri);
    await env.send({ type: 'export-wav-loop', filePaths: [env.inside, env.outside], startNorm: 0, endNorm: 1 });
    assert.deepEqual(env.exported.map(message => message.filePaths), [[env.inside]]);
    await env.send({ type: 'export-wav-loop', filePaths: [env.outside], startNorm: 0, endNorm: 1 });
    assert.equal(env.exported.length, 1);
});

test('files shown without a folder may be scanned; others may not', async () => {
    const env = folderPanel();
    await env.controller.analyzeFiles([env.inside]);
    await env.send({ type: 'compare-scan', requestId: 'scan-2', filePaths: [env.inside, env.outside], recipe: { schema: 'wandas.recipe', nodes: [], output: 'out' }, stage: 'out' }, 'compare-scan-done');
    assert.deepEqual(env.scanned.map(request => request.filePath), [env.inside]);
});

test('directory listing skips hidden folders, node_modules and linked folders', async () => {
    const listing = {
        '/r': [['.git', FileType.Directory], ['node_modules', FileType.Directory], ['loop', FileType.Directory | FileType.SymbolicLink],
            ['sub', FileType.Directory], ['a.wav', FileType.File], ['linked.wav', FileType.File | FileType.SymbolicLink], ['notes.txt', FileType.File]],
        '/r/.git': [['x.wav', FileType.File]],
        '/r/node_modules': [['y.wav', FileType.File]],
        '/r/loop': [['z.wav', FileType.File]],
        '/r/sub': [['b.wav', FileType.File]],
    } as Record<string, Array<[string, number]>>;
    const read: string[] = [];
    const fileSystem = directoryFileSystem(listing);
    const { tree, truncated } = await buildDirectoryTree(uri('/r') as vscode.Uri, {
        ...fileSystem, readDirectory: (source) => { read.push(posixPath(source.fsPath)); return fileSystem.readDirectory(source); },
    });
    assert.equal(truncated, false);
    assert.deepEqual(read.sort(), ['/r', '/r/sub']);
    assert.deepEqual(tree.map(node => node.relativePath), ['sub', 'a.wav', 'linked.wav']);
});

test('directory listing stops at its entry cap and says so', async () => {
    const listing: Record<string, Array<[string, number]>> = { '/r': [['d1', FileType.Directory], ['d2', FileType.Directory]] };
    for (const folder of ['d1', 'd2']) listing[`/r/${folder}`] = Array.from({ length: 5 }, (_, i) => [`${i}.wav`, FileType.File]);
    const { tree, truncated } = await buildDirectoryTree(uri('/r') as vscode.Uri, directoryFileSystem(listing), { maxEntries: 9, concurrency: 1 });
    assert.equal(truncated, true);
    const files = tree.flatMap(node => node.children ?? []);
    assert.equal(files.length, 7, 'two folders plus seven files fill the cap of nine');
});

test('a truncated directory listing does not depend on which read finishes first', async () => {
    const listing: Record<string, Array<[string, number]>> = {
        '/r': [['d2', FileType.Directory], ['d1', FileType.Directory]],
        '/r/d1': [['x.wav', FileType.File], ['s', FileType.Directory]],
        '/r/d1/s': Array.from({ length: 3 }, (_, i) => [`${i}.wav`, FileType.File]),
        '/r/d2': Array.from({ length: 5 }, (_, i) => [`${i}.wav`, FileType.File]),
    };
    const listWithDelays = async (delays: Record<string, number>) => {
        const { tree, truncated } = await buildDirectoryTree(uri('/r') as vscode.Uri, {
            stat: async () => ({ type: FileType.Directory }) as vscode.FileStat,
            readDirectory: async (source) => {
                const key = posixPath(source.fsPath);
                for (let i = 0; i < (delays[key] ?? 0); i++) await tick();
                return listing[key] ?? [];
            },
        }, { maxEntries: 9 });
        const paths = (nodes: typeof tree): string[] => nodes.flatMap(node => node.children ? paths(node.children) : [node.relativePath]);
        return { paths: paths(tree), truncated };
    };
    const laterFirst = await listWithDelays({ '/r/d1': 6, '/r/d1/s': 6 });
    const earlierFirst = await listWithDelays({ '/r/d2': 12 });
    // Two folders, then d1's two entries and its subfolder's three files, leave room for two of d2's five.
    assert.deepEqual(laterFirst, { paths: ['d1/s/0.wav', 'd1/s/1.wav', 'd1/s/2.wav', 'd1/x.wav', 'd2/0.wav', 'd2/1.wav'], truncated: true });
    assert.deepEqual(earlierFirst, laterFirst);
});

test('directory listing bounds reads in flight across nesting levels', async () => {
    const listing: Record<string, Array<[string, number]>> = { '/r': [] };
    for (let i = 0; i < 6; i++) {
        listing['/r'].push([`d${i}`, FileType.Directory]);
        listing[`/r/d${i}`] = Array.from({ length: 6 }, (_, j) => [`e${j}`, FileType.Directory]);
        for (let j = 0; j < 6; j++) listing[`/r/d${i}/e${j}`] = [['a.wav', FileType.File]];
    }
    let inFlight = 0, peak = 0;
    const fileSystem: TargetFileSystem = {
        stat: async () => ({ type: FileType.Directory }) as vscode.FileStat,
        readDirectory: async (source) => {
            peak = Math.max(peak, ++inFlight);
            await tick();
            inFlight--;
            return ((listing[source.fsPath] ?? listing[posixPath(source.fsPath)]) ?? []);
        },
    };
    const { tree } = await buildDirectoryTree(uri('/r') as vscode.Uri, fileSystem, { concurrency: 3 });
    assert.equal(tree.length, 6);
    assert.ok(peak <= 3, `at most 3 reads at once, saw ${peak}`);
});

test('a wide two-level folder keeps the read bound busy at the second level', async () => {
    let secondLevelInFlight = 0, secondLevelPeak = 0;
    const fileSystem: TargetFileSystem = {
        stat: async () => ({ type: FileType.Directory }) as vscode.FileStat,
        readDirectory: async (source) => {
            const depth = posixPath(source.fsPath).split('/').filter(Boolean).length - 1;
            if (depth === 2) secondLevelPeak = Math.max(secondLevelPeak, ++secondLevelInFlight);
            for (let i = 0; i < 3; i++) await tick();
            if (depth === 2) secondLevelInFlight--;
            if (depth === 0) return Array.from({ length: 16 }, (_, i) => [`s${String(i).padStart(2, '0')}`, FileType.Directory]);
            return depth === 1 ? [['take', FileType.Directory]] : [['a.wav', FileType.File]];
        },
    };
    const { tree } = await buildDirectoryTree(uri('/r') as vscode.Uri, fileSystem, { concurrency: 4 });
    assert.equal(tree.length, 16);
    assert.equal(secondLevelPeak, 4, 'subfolders of subfolders are read side by side, not one at a time');
});

test('a large later folder that is read first does not slow the earlier subfolders', async () => {
    let takeReadsInFlight = 0, takeReadsPeak = 0;
    const fileSystem: TargetFileSystem = {
        stat: async () => ({ type: FileType.Directory }) as vscode.FileStat,
        readDirectory: async (source) => {
            const parts = posixPath(source.fsPath).split('/').filter(Boolean);
            if (parts[1] === 'z_archive') return Array.from({ length: 200 }, (_, i) => [`${i}.wav`, FileType.File]);
            const isTake = parts.at(-1) === 'take';
            if (isTake) takeReadsPeak = Math.max(takeReadsPeak, ++takeReadsInFlight);
            for (let i = 0; i < 3; i++) await tick();
            if (isTake) takeReadsInFlight--;
            if (parts.length === 1) return [['a', FileType.Directory], ['z_archive', FileType.Directory]];
            if (parts.length === 2) return Array.from({ length: 16 }, (_, i) => [`s${String(i).padStart(2, '0')}`, FileType.Directory]);
            return isTake ? [['a.wav', FileType.File]] : [['take', FileType.Directory]];
        },
    };
    const { tree, truncated } = await buildDirectoryTree(uri('/r') as vscode.Uri, fileSystem, { concurrency: 4, maxEntries: 100 });
    assert.equal(truncated, true);
    assert.equal(tree[0]?.children?.length, 16);
    assert.equal(takeReadsPeak, 4, 'the archive, listed last but read first, must not stop the reads ahead in a/');
});

test('a folder with more subfolders than the cap queues no more than the cap of reads ahead', async () => {
    const fileSystem = directoryFileSystem({ '/r': Array.from({ length: 1000 }, (_, i) => [`d${String(i).padStart(4, '0')}`, FileType.Directory]) });
    joinedUris = 0;
    const { truncated } = await buildDirectoryTree(uri('/r') as vscode.Uri, fileSystem, { concurrency: 4, maxEntries: 10 });
    assert.equal(truncated, true);
    // At most maxEntries + 1 reads ahead, plus the ten folders the listing itself reaches.
    assert.ok(joinedUris <= 2 * 10 + 1, `queued ${joinedUris} folders for a listing capped at 10`);
});

test('a truncated listing does not wait on a subfolder it has no room left for', async () => {
    const fileSystem: TargetFileSystem = {
        stat: async () => ({ type: FileType.Directory }) as vscode.FileStat,
        readDirectory: async (source) => {
            if (posixPath(source.fsPath) === '/r') return [['a.wav', FileType.File], ['b.wav', FileType.File], ['broken', FileType.Directory]];
            throw new Error('unreadable');
        },
    };
    const { tree, truncated } = await buildDirectoryTree(uri('/r') as vscode.Uri, fileSystem, { maxEntries: 2 });
    assert.equal(truncated, true);
    assert.deepEqual(tree.map(node => node.relativePath), ['a.wav']);
});

test('a subfolder that cannot be read is left out and named; the folder itself failing is an error', async () => {
    const refusing = (refused: RegExp): TargetFileSystem => directoryFileSystem({
        '/r': [['a.wav', FileType.File], ['locked', FileType.Directory], ['sub', FileType.Directory]],
        '/r/sub': [['b.wav', FileType.File], ['locked too', FileType.Directory]],
    }, refused);
    const { tree, truncated, unreadable } = await buildDirectoryTree(uri('/r') as vscode.Uri, refusing(/locked/u));
    assert.deepEqual(tree.map(node => node.relativePath), ['sub', 'a.wav']);
    assert.deepEqual(unreadable, ['locked', 'sub/locked too']);
    assert.equal(truncated, false);
    await assert.rejects(buildDirectoryTree(uri('/r') as vscode.Uri, refusing(/r$/u)), /EACCES/u);
});

test('directory listing stops when cancelled', async () => {
    let reads = 0;
    const fileSystem = directoryFileSystem({ '/r': [['a', FileType.Directory]], '/r/a': [['b', FileType.Directory]], '/r/a/b': [['x.wav', FileType.File]] });
    await assert.rejects(buildDirectoryTree(uri('/r') as vscode.Uri, {
        ...fileSystem, readDirectory: (source) => { reads++; return fileSystem.readDirectory(source); },
    }, { isCancelled: () => reads >= 1 }), CancellationError);
    assert.equal(reads, 1);
});

test('opening a folder lists it under a cancellable progress notification and reports a truncated listing', async () => {
    const titles: string[] = [];
    let cancel = false;
    const env = folderPanel({
        withProgress: (options, task) => {
            titles.push(`${options.title}|${options.cancellable}`);
            return task({ report() {} }, { get isCancellationRequested() { return cancel; } } as vscode.CancellationToken);
        },
    });
    await env.controller.analyzeTarget(uri(env.root) as vscode.Uri);
    assert.deepEqual(titles, [`Listing audio files in ${path.basename(env.root)}|true`]);
    assert.ok(env.published.length > 0);

    cancel = true;
    const before = env.published.length;
    await env.controller.analyzeTarget(uri(env.root) as vscode.Uri, env.panel);
    assert.equal(env.published.length, before, 'a cancelled listing leaves the panel as it was');
    assert.deepEqual(env.errors, []);
});

test('a folder with a subfolder that cannot be read opens with a message naming it', async () => {
    const env = folderPanel({
        listing: root => ({ [root]: [['a.wav', FileType.File], ['locked', FileType.Directory]] }), refused: /locked$/u,
    });
    await env.controller.analyzeTarget(uri(env.root) as vscode.Uri);
    assert.deepEqual(env.infos, [`Not listed from ${env.root}, because reading failed: locked`]);
    assert.ok(env.published.length > 0);
    assert.deepEqual(env.errors, []);
});

test('a folder over the entry cap opens with a message naming the cap', async () => {
    const env = folderPanel({
        listing: (root) => ({ [root]: Array.from({ length: 50_001 }, (_, i) => [`${String(i).padStart(5, '0')}.wav`, FileType.File]) }),
    });
    await env.controller.analyzeTarget(uri(env.root) as vscode.Uri);
    assert.deepEqual(env.infos, [`Listed the first 50000 entries of ${env.root} only. Open a subfolder to see the rest.`]);
});

test('opening a target that fails shows a localised message instead of failing the command', async () => {
    const shown: string[] = [];
    const host = { stat: async () => ({ type: FileType.File }) as vscode.FileStat, showError: (message: string) => { shown.push(message); }, language: () => 'ja' };
    const failing = {
        analyzeTarget: async () => { throw new Error('No supported audio files were found in /empty'); },
        analyzeFiles: async () => { throw new Error('backend down'); },
    };
    await openTarget(failing, uri('/empty') as vscode.Uri, host);
    assert.deepEqual(shown, ['/empty を開けませんでした: No supported audio files were found in /empty']);

    await openDroppedTargets(failing, [uri('/x/a.wav'), uri('/x/b.wav')] as vscode.Uri[], host);
    assert.match(shown[1], /^2 .*を開けませんでした: backend down$/);
});

test('a dropped item that cannot be read is reported, not thrown', async () => {
    const shown: string[] = [];
    const opened: string[] = [];
    const host = {
        stat: async () => { throw new Error('Unable to resolve resource untitled:Untitled-1'); },
        showError: (message: string) => { shown.push(message); },
        language: () => 'en',
    };
    const controller = { analyzeTarget: async (target: vscode.Uri) => { opened.push(target.fsPath); }, analyzeFiles: async () => undefined };
    await openDroppedTargets(controller, [uri('/untitled') as vscode.Uri], host);
    assert.deepEqual(opened, []);
    assert.deepEqual(shown, ['Could not open /untitled: Unable to resolve resource untitled:Untitled-1']);
});

test('a track\'s calibration button reaches the store through the panel\'s one message handler, with the shown track', async () => {
    let receive: ((message: unknown) => unknown) | undefined;
    let listeners = 0;
    const panel: PanelHandle = {
        webview: {
            onDidReceiveMessage: (listener) => { receive = listener; listeners++; return { dispose() {} }; },
            postMessage: async () => true,
        },
        onDidDispose: () => ({ dispose() {} }),
    };
    const shown: AnalysisResultWithError = { filePath: '/a.wav', fileName: 'a.wav', sampleRateHz: 16000, durationSeconds: 1, channelCount: 1,
        sampleCount: 16000, channels: [{ label: 'shown label' }] as AnalysisResultWithError['channels'], analysisRevision: 0 };
    const factory: PanelFactory = {
        getResults: () => [shown], updateResults() {}, replaceResult: () => undefined,
        showResults: () => panel, showDirectory: () => panel, updateDirectoryResults: async () => true,
    };
    const errors: string[] = [];
    const host = {
        showError: (message: string) => { errors.push(message); }, showInformation() {},
        language: () => 'en',
    } as unknown as PanelControllerHost;
    const configured: AnalysisResultWithError[] = [];
    const calibration = { analysisRevision: () => 0, onDidChange: () => ({ dispose() {} }), profile: () => undefined, configureTrack: async (result: AnalysisResultWithError) => { configured.push(result); } };
    const context = { extensionUri: uri('/extension'), workspaceState: { get: <T>(_key: string, fallback?: T) => fallback, update: async () => undefined } } as unknown as SpectrogramSettingsContext & { extensionUri: vscode.Uri };
    const controller = new PanelController(context, {} as PanelBackend, { warmup() {}, analyzeFiles: async () => [shown] }, {} as ExportFlows, calibration, pythonEnvironment, factory, host);
    await controller.analyzeFiles(['/a.wav']);
    assert.equal(listeners, 1);
    await receive!({ type: 'configure-calibration', trackIndex: 0, filePath: '/a.wav', channels: [{ channelIndex: 0, label: 'message label' }] });
    assert.deepEqual(configured, [shown], 'the track as the panel shows it, not the message metadata');
    await receive!({ type: 'configure-calibration', trackIndex: 0, filePath: '/other.wav', channels: [{ channelIndex: 0, label: 'x' }] });
    await receive!({ type: 'configure-calibration', trackIndex: 0, filePath: '/a.wav', channels: [] });
    assert.equal(configured.length, 1, 'a track the panel does not show, or a malformed message, configures nothing');
    assert.deepEqual(errors, []);
    controller.dispose();
});
