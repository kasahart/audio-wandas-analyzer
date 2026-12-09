import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { parsePanelMessage } from '../shared/protocol/panelMessages';
import { isTileRequestMessage } from '../shared/protocol/tileMessages';
import { ComparisonSessionController, type ComparisonSessionPorts, type SessionPublication } from '../shared/session/comparisonSessionController';
import { TileHost, tileStoreName, type TileHostDeps } from '../extension/tileHost';

const FIX = 'Fix: src/extension/tileHost.ts';
const FOLDER = path.resolve('/data/fans');
const LISTED = [path.join(FOLDER, 'a.wav'), path.join(FOLDER, 'b.wav')];
const ANSWER = {
    filePath: LISTED[0], channelIndex: 0, channelCount: 1, level: { unit: 'Pa', ref: 2e-5, label: 'dB SPL' }, unit: 'Pa', calibrated: true,
    image: 'k', imageExtent: 'e', sampleRateHz: 16000, durationSeconds: 10, windowSize: 1024, hopSize: 512,
    calibrationSignature: 'c', sourceVersion: 'v', stftSignature: '1024/512/hann',
};

/** The extension's side of a tile over a stand-in backend: what it asks Python, in whose name. */
function host(options: { calibrated?: string[]; stft?: boolean; folder?: string; storage?: string | Error; startGate?: () => Promise<void> | undefined; stopping?: () => boolean } = {}) {
    let builds = 0;
    const asked: Array<{ filePath: string; payload: Record<string, unknown> }> = [];
    const built: Array<{ command: string; payload: Record<string, unknown> }> = [];
    const deps: TileHostDeps = {
        backend: {
            requestTileAnswers: (async (filePath: string, payload: Record<string, unknown>) => {
                asked.push({ filePath, payload });
                return { ...ANSWER, filePath };
            }),
            tileBuild: (async (command: string, payload: Record<string, unknown>) => {
                built.push({ command, payload });
                if (command === 'tile-plan') return { kept: 0, todo: 2, absent: 0, secondsPerTile: null, jobs: 2 };
                if (command === 'tile-start') {
                    builds += 1;
                    await options.startGate?.();
                }
                const stopped = command === 'tile-stop' || (command === 'tile-status' && (options.stopping?.() ?? false));
                return { buildId: `b${builds}`, total: 2, done: 0, failed: 0, running: command !== 'tile-stop', stopped, failure: '' };
            }) as never,
        },
        files: () => LISTED,
        calibration: filePath => ((options.calibrated ?? []).includes(filePath) ? { channels: [{ channel: 0, factor: 2, unit: 'Pa' }] } as never : undefined),
        stftOptions: () => (options.stft ? { nFft: 2048, overlapPercent: 75, window: 'hann' } as never : undefined),
        folder: () => options.folder,
        storage: async () => {
            if (options.storage instanceof Error) throw options.storage;
            return options.storage;
        },
        words: () => ({ notListed: 'Not a file this panel lists: {path}', noStore: 'Nowhere to keep tile pictures' }),
    };
    return { tile: new TileHost(deps), asked, built };
}
const ask = (file: string, more: Record<string, unknown> = {}) => ({ type: 'tile', requestId: 'r', file, scale: 'linear', ...more }) as const;

test('a listed recording that is no track is asked of the backend with its calibration and the STFT settings', async () => {
    const h = host({ calibrated: [LISTED[1]], stft: true });
    const answer = await h.tile.handle(ask(LISTED[1], { channel: 1, scale: 'log' }));
    assert.equal(answer.filePath, LISTED[1]);
    assert.deepEqual(h.asked, [{ filePath: LISTED[1], payload: {
        scale: 'log', channel: 1, stftOptions: { nFft: 2048, overlapPercent: 75, window: 'hann' },
        calibrationProfile: { channels: [{ channel: 0, factor: 2, unit: 'Pa' }] },
    } }], FIX);
});

test('with no channel, calibration or settings named, none is invented', async () => {
    const h = host();
    await h.tile.handle(ask(LISTED[0]));
    assert.deepEqual(h.asked, [{ filePath: LISTED[0], payload: { scale: 'linear', stftOptions: undefined, calibrationProfile: undefined } }], FIX);
});

test('the listed folder\'s pictures are kept in a file of its own in the storage; none without a folder or storage', async () => {
    const storage = path.resolve('/storage/tiles');
    const kept = host({ folder: FOLDER, storage });
    await kept.tile.handle(ask(LISTED[0]));
    assert.equal(kept.asked[0].payload.storePath, path.join(storage, tileStoreName(FOLDER)), `${FIX}: storePath = storage + tileStoreName(folder)`);
    assert.notEqual(tileStoreName(FOLDER), tileStoreName(path.resolve('/data/pumps')), `${FIX}: two folders never share a file`);
    for (const options of [{ storage }, { folder: FOLDER }, { folder: FOLDER, storage: new Error('no room') }]) {
        const memory = host(options);
        await memory.tile.handle(ask(LISTED[0]));
        assert.equal('storePath' in memory.asked[0].payload, false, `${FIX}: without a folder or a place to keep them, pictures are kept in memory only (and the tile is still asked)`);
    }
});

test('a recording the panel does not list is refused before the backend is asked', async () => {
    const h = host();
    const elsewhere = path.resolve('/elsewhere/c.wav');
    await assert.rejects(h.tile.handle(ask(elsewhere)), new RegExp(`Not a file this panel lists: .*c\\.wav`, 'u'), FIX);
    assert.deepEqual(h.asked, [], `${FIX}: a path the webview names is read only when the panel lists it`);
});

test('the tile message names a recording, a scale and at most a channel from 0', () => {
    assert.ok(isTileRequestMessage(ask(LISTED[0])));
    assert.ok(isTileRequestMessage(ask(LISTED[0], { channel: 0 })));
    assert.deepEqual(parsePanelMessage(ask(LISTED[0], { channel: 2 })), ask(LISTED[0], { channel: 2 }));
    for (const wrong of [{ channel: -1 }, { channel: 0.5 }, { scale: 'mel' }, { file: 3 }, { requestId: undefined }]) {
        assert.equal(parsePanelMessage({ ...ask(LISTED[0]), ...wrong }), undefined, `refused: ${JSON.stringify(wrong)}`);
    }
});

/** The session's dispatch with only what a tile's reply needs. */
function session(tile: ComparisonSessionPorts['tile'] | undefined, tileAudio?: ComparisonSessionPorts['tileAudio']) {
    const published: SessionPublication[] = [];
    const unsupported: string[] = [];
    const ports = {
        strings: getStrings('en'),
        scope: () => ({ isCurrent: () => true, canPublish: () => true }),
        publish: (message: SessionPublication) => { published.push(message); },
        unsupported: (type: string) => { unsupported.push(type); },
        showError: () => undefined,
        tile,
        tileAudio,
    } as unknown as ComparisonSessionPorts;
    return { controller: new ComparisonSessionController(ports), published, unsupported };
}

test('a tile always gets its reply: the answer, the reason it failed, or that the host has none', async () => {
    const h = host();
    const answered = session(message => h.tile.handle(message));
    await answered.controller.dispatch(ask(LISTED[0]));
    await answered.controller.dispatch(ask(path.resolve('/elsewhere/c.wav')));
    assert.deepEqual(answered.published.map(message => Object.keys(message).sort()), [['requestId', 'type', 'value'], ['error', 'requestId', 'type']]);
    assert.equal((answered.published[0] as { value: { image: string } }).value.image, 'k');

    const none = session(undefined);
    await none.controller.dispatch(ask(LISTED[0]));
    assert.deepEqual(none.unsupported, ['tile']);
    assert.deepEqual(none.published, [{ type: 'tile-result', requestId: 'r', error: 'Tiles are not available here' }]);
});

test('a tile\'s reply carries the address its recording is played from, also when its picture failed; none for a recording the panel does not list', async () => {
    const h = host();
    // As the VS Code version's port: an address only for a recording the panel lists.
    const address = (file: string): string | undefined => (LISTED.includes(file) ? `https://file+.vscode-resource/${path.basename(file)}` : undefined);
    const playing = session(message => h.tile.handle(message), address);
    await playing.controller.dispatch(ask(LISTED[0]));
    await playing.controller.dispatch(ask(path.resolve('/elsewhere/c.wav')));
    assert.equal((playing.published[0] as { audio?: string }).audio, address(LISTED[0]));
    assert.equal('audio' in playing.published[1], false, 'a recording the panel does not list gets no address');
    const failing = session(async () => { throw new Error('no picture'); }, address);
    await failing.controller.dispatch(ask(LISTED[0]));
    assert.deepEqual(failing.published, [{ type: 'tile-result', requestId: 'r', error: 'no picture', audio: address(LISTED[0]) }], 'Rule: a listed recording whose picture failed can still be listened to. Fix: comparisonSessionController.ts tile() asks tileAudio in the failure too');
});

test('a tile answered after the page that asked was replaced (another folder) is not sent: its request ids are the new page\'s', async () => {
    const h = host();
    let current = true;
    const replaced = session(async message => { const value = await h.tile.handle(message); current = false; return value; }, () => 'address');
    (replaced.controller as unknown as { ports: { scope: () => unknown } }).ports.scope = () => ({ isCurrent: () => current, canPublish: () => true });
    await replaced.controller.dispatch(ask(LISTED[0]));
    assert.deepEqual(replaced.published, [], 'Rule: a reply goes only to the page that asked. Fix: comparisonSessionController.ts tile() checks scope.isCurrent() before publishing');
});

test('making the rest counts and makes only listed recordings, each with its calibration, in the folder\'s file', async () => {
    const storage = path.resolve('/storage/tiles');
    const h = host({ folder: FOLDER, storage, calibrated: [LISTED[1]], stft: true });
    const tiles = [{ file: LISTED[0], channel: 0 }, { file: LISTED[1], channel: 1 }, { file: path.resolve('/elsewhere/c.wav'), channel: 0 }];
    await h.tile.build({ type: 'tile-build', requestId: 'p', op: 'plan', tiles, scale: 'log' });
    const expected = {
        storePath: path.join(storage, tileStoreName(FOLDER)), scale: 'log', stftOptions: { nFft: 2048, overlapPercent: 75, window: 'hann' },
        tiles: [{ filePath: LISTED[0], channel: 0 }, { filePath: LISTED[1], channel: 1, calibrationProfile: { channels: [{ channel: 0, factor: 2, unit: 'Pa' }] } }],
    };
    assert.deepEqual(h.built, [{ command: 'tile-plan', payload: expected }], `${FIX}: a path the panel does not list is left out`);
    assert.deepEqual(await h.tile.build({ type: 'tile-build', requestId: 's0', op: 'status' }), {}, `${FIX}: no making started here, no status`);
    await h.tile.build({ type: 'tile-build', requestId: 's', op: 'start', tiles, scale: 'log' });
    await h.tile.build({ type: 'tile-build', requestId: 't', op: 'status' });
    await h.tile.dispose();
    assert.deepEqual(h.built.slice(1).map(step => [step.command, step.payload]), [
        ['tile-start', expected], ['tile-status', { buildId: 'b1' }], ['tile-stop', { buildId: 'b1' }],
    ], `${FIX}: a making started here is followed by its id and stopped when the panel closes`);
});

test('a stop or a close that comes before Python answered the start stops the making that start began', async () => {
    const held: { gate?: Promise<void>; answer?: () => void } = {};
    const h = host({ folder: FOLDER, storage: path.resolve('/storage/tiles'), startGate: () => held.gate, stopping: () => true });
    const tiles = [{ file: LISTED[0], channel: 0 }];
    await h.tile.build({ type: 'tile-build', requestId: 's1', op: 'start', tiles, scale: 'log' });
    held.gate = new Promise<void>(resolve => { held.answer = resolve; });
    const second = h.tile.build({ type: 'tile-build', requestId: 's2', op: 'start', tiles, scale: 'log' });
    const stopped = h.tile.build({ type: 'tile-build', requestId: 'x', op: 'stop' });
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(h.built.some(step => step.command === 'tile-stop'), false, 'the stop waits for the start it follows');
    held.answer?.();
    await Promise.all([second, stopped]);
    assert.deepEqual(h.built.filter(step => step.command === 'tile-stop').map(step => step.payload), [{ buildId: 'b2' }],
        'Rule: a stop stops the making started last, also when its start was still on its way. Fix: tileHost.ts build() awaits `starting` before stop/status/dispose');
});

test('a start while this panel\'s making runs gets that making back; a start refused keeps the id, so a close still stops it', async () => {
    const h = host({ folder: FOLDER, storage: path.resolve('/storage/tiles') });
    const tiles = [{ file: LISTED[0], channel: 0 }];
    await h.tile.build({ type: 'tile-build', requestId: 's1', op: 'start', tiles, scale: 'log' });
    const again = await h.tile.build({ type: 'tile-build', requestId: 's2', op: 'start', tiles, scale: 'log' }) as { buildId: string };
    assert.equal(again.buildId, 'b1', 'Rule: a page made afresh is given its running making back. Fix: tileHost.ts build() start asks status of its own id first');
    assert.deepEqual(h.built.map(step => step.command), ['tile-start', 'tile-status'], FIX);
    const other = await h.tile.build({ type: 'tile-build', requestId: 's3', op: 'start', tiles, scale: 'linear' }) as { buildId: string };
    assert.deepEqual(h.built.slice(2).map(step => [step.command, step.command === 'tile-start' ? step.payload.scale : step.payload]), [
        ['tile-status', { buildId: 'b1' }], ['tile-stop', { buildId: 'b1' }], ['tile-start', 'linear'],
    ], 'Rule: a running making is given back only to a start of the same tiles and settings; another is stopped first. Fix: tileHost.ts startedWith');
    assert.equal(other.buildId, 'b2', FIX);

    // A making stopped but still finishing: a new start goes to Python, which refuses it here.
    let first = true;
    const refusing = host({
        folder: FOLDER, storage: path.resolve('/storage/tiles'), stopping: () => true,
        startGate: () => (first ? (first = false, undefined) : Promise.reject(new Error('The rest of the tiles are already being made'))),
    });
    await refusing.tile.build({ type: 'tile-build', requestId: 's1', op: 'start', tiles, scale: 'log' });
    await assert.rejects(refusing.tile.build({ type: 'tile-build', requestId: 's2', op: 'start', tiles, scale: 'log' }), /already being made/u);
    await refusing.tile.dispose();
    assert.deepEqual(refusing.built.filter(step => step.command === 'tile-stop').map(step => step.payload), [{ buildId: 'b1' }],
        'Rule: a refused start keeps the id of the making that runs. Fix: tileHost.ts build() sets buildId only from a start that began one');
});

test('without a folder or a place to keep pictures, the rest cannot be made, and says so', async () => {
    const h = host({ storage: path.resolve('/storage/tiles') });
    await assert.rejects(h.tile.build({ type: 'tile-build', requestId: 'p', op: 'plan', tiles: [{ file: LISTED[0], channel: 0 }], scale: 'linear' }), /Nowhere to keep tile pictures/u, FIX);
    assert.deepEqual(h.built, [], FIX);
});
