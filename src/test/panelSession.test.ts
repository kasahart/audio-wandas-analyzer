import assert from 'node:assert/strict';
import test from 'node:test';
import { PanelSession, type DisposableLike, type PanelPort } from '../extension/panelSession';

function disposable(onDispose: () => void): DisposableLike {
    return { dispose: onDispose };
}

function createPanel(messages: unknown[]): PanelPort {
    return {
        webview: {
            postMessage: (message) => {
                messages.push(message);
                return Promise.resolve(true);
            },
            onDidReceiveMessage: () => disposable(() => {}),
        },
    };
}

test('PanelSession owns selection, cache, active paths, and latest request state', () => {
    const session = new PanelSession(createPanel([]));
    const selection = {
        rootPath: '/audio',
        tree: [],
        allFilePaths: ['/audio/a.wav'],
        selectedFilePaths: ['/audio/a.wav'],
    };

    session.setDirectorySelection(selection);
    session.setActiveResults(['/audio/a.wav']);
    const revision = session.beginStateRequest('selection-1');

    assert.equal(session.directorySelection, selection);
    assert.deepEqual(session.activeResultPaths, ['/audio/a.wav']);
    assert.deepEqual(session.getActiveFilePaths(), ['/audio/a.wav']);
    assert.equal(session.latestRequestId, 'selection-1');
    assert.equal(session.isCurrent(revision, 'selection-1'), true);
});

test('PanelSession replaces directory cache entries with successful reanalysis results', () => {
    const session = new PanelSession(createPanel([]));
    const stale = {
        filePath: '/audio/a.wav',
        fileName: 'a.wav',
        sampleRateHz: 8_000,
        durationSeconds: 1,
        channelCount: 0,
        sampleCount: 8_000,
        analysisRevision: 0,
        channels: [],
    };
    const updated = { ...stale, analysisRevision: 1 };
    session.setDirectorySelection({
        rootPath: '/audio',
        tree: [],
        allFilePaths: [stale.filePath],
        selectedFilePaths: [stale.filePath],
    });

    session.cacheResults([updated], () => 'u');

    assert.equal(session.cachedResults([stale.filePath])[0], updated);
    assert.equal(session.hasCachedResult(stale.filePath, 1, 'u'), true);
});

test('PanelSession evicts directory results from an older analysis revision', () => {
    const session = new PanelSession(createPanel([]));
    const stale = {
        filePath: '/audio/a.wav',
        fileName: 'a.wav',
        sampleRateHz: 8_000,
        durationSeconds: 1,
        channelCount: 0,
        sampleCount: 8_000,
        analysisRevision: 1,
        channels: [],
    };
    session.setDirectorySelection({
        rootPath: '/audio',
        tree: [],
        allFilePaths: [stale.filePath],
        selectedFilePaths: [stale.filePath],
    });

    session.cacheResults([stale], () => 'u');
    assert.equal(session.hasCachedResult(stale.filePath, 2, 'u'), false);
    assert.deepEqual(session.cachedResults([stale.filePath]), []);
});

test('PanelSession retains directory results from the current analysis revision', () => {
    const session = new PanelSession(createPanel([]));
    const current = {
        filePath: '/audio/a.wav',
        fileName: 'a.wav',
        sampleRateHz: 8_000,
        durationSeconds: 1,
        channelCount: 0,
        sampleCount: 8_000,
        analysisRevision: 2,
        channels: [],
    };
    session.setDirectorySelection({
        rootPath: '/audio',
        tree: [],
        allFilePaths: [current.filePath],
        selectedFilePaths: [current.filePath],
    });

    session.cacheResults([current], () => 'u');
    assert.equal(session.hasCachedResult(current.filePath, 2, 'u'), true);
    assert.equal(session.cachedResults([current.filePath])[0], current);
});

test('PanelSession rejects stale revisions after a newer state request', () => {
    const session = new PanelSession(createPanel([]));
    const first = session.beginStateRequest('r1');
    const second = session.beginStateRequest('r2');

    assert.equal(session.isCurrent(first, 'r1'), false);
    assert.equal(session.isCurrent(second, 'r2'), true);
    assert.equal(session.isCurrent(second, 'r1'), false);
});

test('PanelSession replaces listeners and disposes every owned resource idempotently', async () => {
    const messages: unknown[] = [];
    const session = new PanelSession(createPanel(messages));
    let firstMessageDisposals = 0;
    let secondMessageDisposals = 0;
    let environmentDisposals = 0;
    session.bindMessageListener(disposable(() => { firstMessageDisposals++; }));
    session.bindMessageListener(disposable(() => { secondMessageDisposals++; }));
    session.bindPythonEnvironment(disposable(() => { environmentDisposals++; }));

    assert.equal(firstMessageDisposals, 1);
    assert.equal(await session.postMessage({ type: 'before-dispose' }), true);
    session.dispose();
    session.dispose();

    assert.equal(secondMessageDisposals, 1);
    assert.equal(environmentDisposals, 1);
    assert.equal(session.isDisposed, true);
    assert.equal(await session.postMessage({ type: 'after-dispose' }), false);
    assert.deepEqual(messages, [{ type: 'before-dispose' }]);
});

test('a file unselected keeps its analysis; another folder, no folder and the panel closed let every one go', () => {
    const result = { filePath: '/a.wav', fileName: 'a.wav', sampleRateHz: 8000, durationSeconds: 1,
        channelCount: 0, sampleCount: 8000, channels: [], analysisRevision: 2 };
    const other = { ...result, filePath: '/b.wav', fileName: 'b.wav' };
    const folder = () => ({ rootPath: '/', tree: [], allFilePaths: [result.filePath, other.filePath], selectedFilePaths: [result.filePath] });
    const session = new PanelSession(createPanel([]));
    const selection = folder();
    session.setDirectorySelection(selection);
    session.cacheResults([result, other], () => 'u');
    selection.selectedFilePaths = [];
    assert.equal(session.hasCachedResult(result.filePath, 2, 'u'), true);
    assert.deepEqual(session.cachedResults([other.filePath, '/none.wav', result.filePath]), [other, result], 'in the order asked, a file with none left out');
    const lets = [() => session.clearDirectorySelection(), () => session.setDirectorySelection(folder()), () => session.dispose()];
    for (const letGo of lets) {
        session.setDirectorySelection(folder());
        session.cacheResults([result], () => 'u');
        const before = session.beginStateRequest('before');
        letGo();
        assert.equal(session.isCurrent(before), false);
        assert.deepEqual(session.cachedResults([result.filePath]), []);
    }
});

test('a cached analysis is shown again only under what it was made under: another STFT or file version analyses again (V3)', () => {
    const result = { filePath: '/a.wav', fileName: 'a.wav', sampleRateHz: 8000, durationSeconds: 1,
        channelCount: 0, sampleCount: 8000, channels: [], analysisRevision: 2 };
    const session = new PanelSession(createPanel([]));
    session.setDirectorySelection({ rootPath: '/', tree: [], allFilePaths: [result.filePath], selectedFilePaths: [result.filePath] });
    session.cacheResults([result], () => JSON.stringify(['{"nFft":1024}', '/a.wav|4|1|1|7']));
    assert.equal(session.hasCachedResult(result.filePath, 2, JSON.stringify(['{"nFft":1024}', '/a.wav|4|1|1|7'])), true);
    assert.equal(session.hasCachedResult(result.filePath, 2, JSON.stringify(['{"nFft":8192}', '/a.wav|4|1|1|7'])), false, 'another STFT');
    assert.deepEqual(session.cachedResults([result.filePath]), [], 'and it is let go');
    session.cacheResults([result], () => 'v1');
    assert.equal(session.hasCachedResult(result.filePath, 2, 'v2'), false, 'the file written since');
    session.cacheResults([result], () => 'v1');
    session.forgetCached(result.filePath);
    assert.equal(session.hasCachedResult(result.filePath, 2, 'v1'), false, 'told the file changed');
});
