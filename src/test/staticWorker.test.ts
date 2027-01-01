import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { SessionRequests } from '../shared/analysis/analysisSession';
import { createWorkerConnection, RENEW_IDLE_MS, RENEW_UNUSED_BYTES, type PythonState, type WorkerSource } from '../webview/runtime/web/staticWorker';

const LIVE = { fromSeconds: 0, toSeconds: 1, windowSeconds: 10, channels: [] };
/** A command that needs no selected file (the recording strip's), so it reaches a Worker with nothing loaded. */
const live = { cmd: 'live', owner: 'take-1', startFrame: 0, rate: 48000, channels: 1 } as const;
const flush = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

/** A Worker that records what it is sent; `answer` decides each reply (undefined: no reply yet). */
class FakeWorker {
    static all: FakeWorker[] = [];
    static answer: (command: Record<string, unknown>, worker: FakeWorker) => unknown = command => (
        command.cmd === 'load' ? { result: { filePath: `/sources/${String(command.sourceId)}` } }
            : command.cmd === 'live' ? { result: LIVE } : { result: {} });
    commands: Record<string, unknown>[] = [];
    terminated = false;
    onmessage?: (event: { data: unknown }) => void;
    onerror?: () => void;
    constructor(readonly url: string, readonly options: unknown) { FakeWorker.all.push(this); }
    terminate(): void { this.terminated = true; }
    postMessage(command: Record<string, unknown>): void {
        this.commands.push(command);
        const reply = FakeWorker.answer(command, this);
        if (reply !== undefined) queueMicrotask(() => this.onmessage?.({ data: { requestId: command.requestId, ...(reply as object) } }));
    }
    send(data: unknown): void { this.onmessage?.({ data }); }
}

function connection(selected: WorkerSource[] = []) {
    FakeWorker.all = [];
    const states: Array<[PythonState, boolean | undefined]> = [];
    const events: string[] = [];
    const sources = new Map(selected.map(source => [source.path, source]));
    const sourceGeneration = new SessionRequests();
    const audio = createWorkerConnection({
        Worker: FakeWorker as unknown as typeof Worker,
        sources: { get size() { return sources.size; }, values: () => sources.values(), owns: (path, source) => sources.get(path) === source },
        sourceGeneration,
        showState: (state, quiet) => { states.push([state, quiet]); },
        reportLacks: lacks => { events.push(`lacks:${lacks.join(',')}`); },
        cancelReanalysis: () => { events.push('cancel-reanalysis'); },
        crashed: () => { events.push('crashed'); },
        bootFailedReason: 'Python failed to start',
        fileChangedReason: 'changed',
    });
    return { audio, states, events, sources, sourceGeneration };
}
const source = (sourceId: string): WorkerSource => ({ path: `/sources/${sourceId}`, sourceId, file: new File([new Uint8Array(4)], sourceId) });
const defaultAnswer = FakeWorker.answer;

test('the first Worker boots with the page and its boot report drives the Python state', () => {
    FakeWorker.answer = defaultAnswer;
    const { audio, states, events } = connection();
    assert.equal(audio.running, false);
    audio.start();
    assert.equal(audio.running, true);
    assert.equal(FakeWorker.all[0].url, './audio.worker.js');
    assert.deepEqual(FakeWorker.all[0].options, { type: 'module' });
    FakeWorker.all[0].send({ ready: true, lacks: ['librosa'] });
    FakeWorker.all[0].send({ ready: 'later' });
    assert.deepEqual(states, [['starting', false], ['ready', undefined]]);
    assert.deepEqual(events, ['lacks:librosa']);
});

test('replies settle through the result validators, and a reply with extra outer keys names its envelope', async () => {
    FakeWorker.answer = defaultAnswer;
    const { audio } = connection();
    audio.start();
    assert.deepEqual(await audio.request({ cmd: 'load', sourceId: 'a.wav' }), { filePath: '/sources/a.wav' });
    FakeWorker.answer = () => ({ result: {} });
    await assert.rejects(audio.request({ cmd: 'load', sourceId: 'a.wav' }), /Invalid load success response/);
    FakeWorker.answer = () => ({ result: { filePath: '/sources/a.wav' }, debug: 1 });
    await assert.rejects(audio.request({ cmd: 'load', sourceId: 'a.wav' }), /Invalid load response envelope/);
    FakeWorker.answer = () => ({ error: { code: 'input-error', kind: 'invalid-input', message: 'Unable to read audio' } });
    await assert.rejects(audio.request({ cmd: 'load', sourceId: 'a.wav' }), /Unable to read audio/);
    FakeWorker.answer = defaultAnswer;
});

test('without a Worker only load and the recording strip start one', async () => {
    FakeWorker.answer = defaultAnswer;
    const { audio } = connection();
    await assert.rejects(audio.request({ cmd: 'analyze', filePath: '/sources/a.wav' }), /No selected source/);
    await assert.rejects(audio.request({ cmd: 'live-end', owner: 'take-1' }), /No selected source/);
    assert.equal(FakeWorker.all.length, 0);
    // A take recorded after a Clear stopped the Worker, with no file loaded, still gets its strip (#874).
    assert.deepEqual(await audio.request(live, new ArrayBuffer(4)), LIVE, 'Fix: staticWorker.ts startsAWorker names live');
    assert.equal(FakeWorker.all.length, 1);
});

test('a failed boot is replaced by the next request, which first loads the selected tracks again', async () => {
    FakeWorker.answer = defaultAnswer;
    const { audio, states } = connection([source('a.wav'), source('b.wav')]);
    audio.start();
    FakeWorker.all[0].send({ ready: false });
    assert.deepEqual(await audio.request({ cmd: 'unload', filePath: '/sources/a.wav' }), {});
    assert.equal(FakeWorker.all[0].terminated, true);
    assert.deepEqual(FakeWorker.all[1].commands.map(command => `${String(command.cmd)}:${String(command.sourceId ?? command.filePath)}`),
        ['load:a.wav', 'load:b.wav', 'unload:/sources/a.wav']);
    assert.deepEqual(states.map(([state]) => state), ['starting', 'failed', 'stopped', 'starting']);
});

test('a file is handed to the Worker as it is, and a read the browser refused says that the file changed', async () => {
    const calls: unknown[] = [];
    FakeWorker.answer = command => { calls.push(command.file, command.bytes, command.passing); return { result: { filePath: '/sources/a.wav' } }; };
    const { audio } = connection();
    const { file } = source('a.wav');
    await audio.load('a.wav', file);
    await audio.load('a.wav', file, true);
    assert.deepEqual(calls, [file, undefined, undefined, file, undefined, true],
        'Rule: the Worker reads a picked file in place (docs/architecture.md). Fix: staticWorker.ts load');
    for (const name of ['NotReadableError', 'NotFoundError']) {
        FakeWorker.answer = () => ({ error: { code: 'input-error', kind: 'invalid-input', message: `${name}: due to permission problems` } });
        await assert.rejects(audio.load('a.wav', file), /^Error: changed$/);
        // A long recording is read from its file at each answer, so any of them can be refused.
        await assert.rejects(audio.request({ cmd: 'analyze', filePath: '/sources/a.wav' }), /^Error: changed$/);
    }
    FakeWorker.answer = () => ({ error: { code: 'input-error', kind: 'invalid-input', message: 'Unable to read audio' } });
    await assert.rejects(audio.load('a.wav', file), /Unable to read audio/);
});

test('a restore that a Clear overtakes is cancelled, and a cancelled Recipe does not send', async () => {
    FakeWorker.answer = defaultAnswer;
    const { audio, sourceGeneration } = connection([source('a.wav')]);
    const restoring = audio.request({ cmd: 'unload', filePath: '/sources/a.wav' });
    assert.equal(audio.recovering, true);
    assert.equal(audio.isWaiting('anything'), true, 'a Recipe timeout while sources reload still resets');
    sourceGeneration.advance();
    await assert.rejects(restoring, /Analysis cancelled/);
    assert.equal(audio.recovering, false);
    const cancelled = { isCancellationRequested: true, onCancellationRequested: () => ({ dispose: () => undefined }) };
    await assert.rejects(audio.request(live, undefined, undefined, cancelled), /Recipe execution cancelled/);
});

test('Clear releases sources in an idle Worker, restarts a busy one, and replaces one that cannot clear', async () => {
    FakeWorker.answer = defaultAnswer;
    const { audio, events } = connection();
    audio.start();
    audio.clear();
    await flush();
    assert.deepEqual(FakeWorker.all[0].commands.map(command => command.cmd), ['clear']);
    assert.equal(FakeWorker.all[0].terminated, false);
    assert.deepEqual(events, ['cancel-reanalysis']);

    FakeWorker.answer = () => undefined;
    const waiting = audio.request(live);
    audio.clear();
    await assert.rejects(waiting, /Analysis cancelled/);
    assert.equal(FakeWorker.all[0].terminated, true);
    assert.equal(audio.running, false);

    FakeWorker.answer = command => (command.cmd === 'clear' ? { error: { code: 'input-error', kind: 'invalid-input', message: 'Unknown command' } } : { result: LIVE });
    await audio.request(live);
    audio.clear();
    await flush();
    assert.equal(FakeWorker.all[1].terminated, true);
    FakeWorker.answer = defaultAnswer;
});

test('a crashed Worker is reset, its requests reject and the host is told; an old Worker is ignored', async () => {
    FakeWorker.answer = () => undefined;
    const { audio, events } = connection();
    audio.start();
    const waiting = audio.request(live);
    const crashed = FakeWorker.all[0];
    crashed.onerror?.();
    await assert.rejects(waiting, /Analysis cancelled/);
    assert.deepEqual(events, ['cancel-reanalysis', 'crashed']);
    assert.equal(crashed.terminated, true);
    crashed.onerror?.();
    crashed.send({ ready: true });
    assert.deepEqual(events, ['cancel-reanalysis', 'crashed']);
    FakeWorker.answer = defaultAnswer;
});


const RENEWAL = 'Rule: a Worker is replaced for its unused memory with nothing lost (docs/architecture.md). Fix: staticWorker.ts renew';
/** A connection with a.wav and b.wav open whose Worker said how large its memory is, and the wait before a renewal over. */
async function grown(t: TestContext, unusedBytes: number) {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    FakeWorker.answer = defaultAnswer;
    const made = connection([source('a.wav'), source('b.wav')]);
    made.audio.start();
    const [old] = FakeWorker.all;
    old.send({ ready: true });
    await made.audio.request(live);
    old.send({ memory: { heapBytes: unusedBytes + 300, usedBytes: 300 } });
    t.mock.timers.tick(RENEW_IDLE_MS - 1);
    assert.equal(FakeWorker.all.length, 1, 'not before the page has been still for a while');
    t.mock.timers.tick(1);
    return { ...made, old, fresh: FakeWorker.all.at(1) };
}

test('a Worker that holds much memory without use is replaced once another has every open file', async t => {
    const { audio, old, fresh, states, events } = await grown(t, RENEW_UNUSED_BYTES);
    assert.ok(fresh, RENEWAL);
    fresh.send({ ready: true, lacks: [] });
    assert.equal(old.terminated, false, `the one in use answers until the other is ready. ${RENEWAL}`);
    await flush();
    assert.deepEqual(fresh.commands.map(command => `${String(command.cmd)}:${String(command.sourceId)}`), ['load:a.wav', 'load:b.wav']);
    assert.deepEqual([old.terminated, fresh.terminated], [true, false], RENEWAL);
    assert.deepEqual(await audio.request({ cmd: 'unload', filePath: '/sources/a.wav' }), {});
    assert.equal(fresh.commands.at(-1)?.cmd, 'unload', 'the new Worker is asked from now on');
    assert.deepEqual([states.map(([state]) => state), events], [['starting', 'ready'], []], `nothing of it is shown. ${RENEWAL}`);
});

test('anything asked meanwhile, a file that cannot be read again and a failed boot keep the Worker in use', async t => {
    const asked = await grown(t, RENEW_UNUSED_BYTES);
    await asked.audio.request(live);
    assert.deepEqual([asked.old.terminated, asked.fresh?.terminated], [false, true], RENEWAL);
    t.mock.timers.reset();
    const unreadable = await grown(t, RENEW_UNUSED_BYTES);
    FakeWorker.answer = command => (command.sourceId === 'b.wav' ? { error: { code: 'input-error', kind: 'invalid-input', message: 'NotReadableError: changed' } } : defaultAnswer(command, unreadable.old));
    unreadable.fresh?.send({ ready: true });
    await flush();
    assert.deepEqual([unreadable.old.terminated, unreadable.fresh?.terminated], [false, true], RENEWAL);
    t.mock.timers.reset();
    const failed = await grown(t, RENEW_UNUSED_BYTES);
    failed.fresh?.send({ ready: false });
    await flush();
    assert.deepEqual([failed.old.terminated, failed.fresh?.terminated], [false, true], RENEWAL);
    assert.deepEqual(await failed.audio.request(live), LIVE);
    FakeWorker.answer = defaultAnswer;
});

test('a Worker held for an export is kept however long nothing is asked, and replaced after it', async t => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    FakeWorker.answer = defaultAnswer;
    const { audio } = connection([source('a.wav')]);
    audio.start();
    const release = audio.hold(), memory = { heapBytes: RENEW_UNUSED_BYTES + 300, usedBytes: 300 };
    FakeWorker.all[0].send({ ready: true });
    await audio.request(live);
    FakeWorker.all[0].send({ memory });
    t.mock.timers.tick(RENEW_IDLE_MS * 3);
    assert.equal(FakeWorker.all.length, 1, 'Rule: no Worker is replaced while it makes an export (#1476). Fix: staticWorker.ts hold, renewWhenIdle');
    release(); release();
    t.mock.timers.tick(RENEW_IDLE_MS);
    assert.equal(FakeWorker.all.length, 2, RENEWAL);
});

test('a Worker with less memory unused is kept', async t => {
    assert.equal((await grown(t, RENEW_UNUSED_BYTES - 1)).fresh, undefined, RENEWAL);
});
