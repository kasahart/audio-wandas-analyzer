import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import type { SummaryPlanResult, SummaryStatusResult } from '../shared/protocol/generated/backendProtocolSchema';
import type { SummaryNarrowing } from '../shared/protocol/summaryMessages';
import { createStaticSummary } from '../webview/runtime/web/staticSummary';

const STR = getStrings('en');
const FIX = 'Fix: src/webview/runtime/web/staticSummary.ts';
const LIMITS = { maxInputBytes: 1000, maxCsvBytes: 1000, maxRecordingBytes: 1000, maxSources: 8, maxExportBytes: 1000 };
const EMPTY_TREND = { lines: [], images: [], rows: 0, failed: 0, failures: [], untimed: 0, silent: 0, sourceChanged: 0, invalid: 0, bandsDiffer: 0, examples: [] };
type Command = Record<string, unknown> & { cmd: string; requestId: string };

/** The Worker that reads the recordings: `answer` decides each reply (undefined: it is still at it). */
class Reader {
    static all: Reader[] = [];
    static answer: (command: Command, reader: Reader) => object | undefined;
    static usual = (command: Command): object | undefined => (
        command.cmd === 'summary-kind' ? { result: { kind: 'k1' } }
            : command.cmd === 'load' ? { result: { filePath: `/sources/${String(command.sourceId)}` } }
                : command.cmd === 'summarize' ? { result: { rows: [{ summary: { of: command.filePath }, reason: '' }, { summary: { of: 'ch2' }, reason: '' }] } } : { result: {} });
    commands: Command[] = [];
    terminated = false;
    onmessage?: (event: { data: unknown }) => void;
    onerror?: () => void;
    constructor() { Reader.all.push(this); }
    terminate(): void { this.terminated = true; }
    postMessage(command: Command): void {
        this.commands.push(command);
        const reply = Reader.answer(command, this);
        if (reply) queueMicrotask(() => this.onmessage?.({ data: { requestId: command.requestId, ...reply } }));
    }
    static read(): string[] { return Reader.all.flatMap(reader => reader.commands.filter(command => command.cmd === 'summarize').map(command => String(command.filePath))); }
}

const recording = (text: string, lastModified = 1): File => new File([text], 'a.wav', { lastModified });

function page(files: Record<string, File>, store = new Map<string, unknown>(), settings = new Map<string, unknown>()) {
    Reader.all = [];
    Reader.answer = Reader.usual;
    const folder = new Map(Object.entries(files).map(([name, file]) => [`/sources/${name}`, file]));
    const trends: Array<{ recordings: Array<{ path: string; rows: unknown[] }>; channels: unknown[]; calibrations: Array<{ path: string }> }> = [];
    let clock = 0, writing = false, held: Promise<void> | undefined;
    const calibrated = new Set<string>();
    const summary = createStaticSummary({
        Worker: Reader as unknown as typeof Worker, folder, limits: LIMITS, strings: STR,
        store: { read: async key => structuredClone(store.get(key)), write: async (key, value) => { writing = true; await held; store.set(key, structuredClone(value)); } },
        settings: { read: key => settings.get(key), write: (key, value) => { settings.set(key, value); } },
        calibration: path => (calibrated.has(path) ? { mode: 'factor' } as never : undefined),
        ask: (async (command: { cmd: string; asked?: string }) => {
            if (command.cmd === 'summary-kind') return { kind: 'k1' };
            trends.push(JSON.parse(command.asked!));
            return EMPTY_TREND;
        }) as never,
        now: () => (clock += 500),
    });
    const step = (op: 'plan' | 'start' | 'status' | 'stop' | 'trend', only?: SummaryNarrowing[]) => summary.handle({ type: 'summary', requestId: 'r', op, ...(only ? { only } : {}) });
    const plan = async (): Promise<SummaryPlanResult> => await step('plan') as SummaryPlanResult;
    const status = async (): Promise<SummaryStatusResult> => (await step('status') as { build: SummaryStatusResult }).build;
    /** Turns the event loop until `done` (hashing runs on the platform's threads); the test's own timeout is the limit. */
    const until = async (done: (now: SummaryStatusResult) => boolean): Promise<SummaryStatusResult> => {
        for (;;) {
            const now = await status();
            if (done(now)) return now;
            await new Promise(resolve => setTimeout(resolve, 2));
        }
    };
    const update = async (): Promise<SummaryStatusResult> => { await step('start'); return until(now => !now.running); };
    return { summary, folder, store, settings, trends, calibrated, step, plan, status, until, update, writing: () => writing, /** Rows are written once `until` settles. */ hold: (until: Promise<void>) => { held = until; } };
}

test('an update reads each recording once, one at a time in a Worker of its own, and a later visit reads only what is new or written again', { timeout: 20_000 }, async () => {
    const files = { 'm/a.wav': recording('one'), 'm/b.wav': recording('two'), 'm/copy.wav': recording('one'), 'm/scores.csv': new File(['file,score\na.wav,3\n'], 'scores.csv') };
    const first = page(files);
    assert.deepEqual(await first.plan(), { new: 3, changed: 0, unchanged: 0, failed: 0, missing: 0, absent: 0, secondsPerRow: null, jobs: 1 }, `the CSV of values is no recording. ${FIX}`);
    assert.equal(Reader.all.length, 0, `Rule: nothing is read before the person starts an update. ${FIX}`);
    const ended = await first.update();
    assert.deepEqual([ended.done, ended.total, ended.failed, ended.stopped, ended.failure], [2, 2, 0, false, '']);
    assert.deepEqual(Reader.read(), ['/sources/m/a.wav', '/sources/m/b.wav'], 'the same recording listed twice is read once');
    assert.deepEqual(Reader.all.map(reader => [reader.commands.map(command => command.cmd).join(' '), reader.terminated]), [['summary-kind load summarize unload load summarize unload', true]]);
    assert.ok(Reader.all[0].commands.filter(command => command.cmd === 'load').every(command => command.passing === true));
    assert.equal((await first.plan()).unchanged, 3);

    const again = page({ ...files, 'm/b.wav': recording('two', 2), 'm/c.wav': recording('three') }, first.store, first.settings);
    const plan = await again.plan();
    assert.deepEqual([plan.new, plan.unchanged], [2, 2], `Rule: kept by content; a file written again is read again. ${FIX} contentKey`);
    // 0.5 s for each of the two of 3 bytes; the two to read have 3 and 5 bytes.
    assert.ok(Math.abs(plan.secondsPerRow! - 0.5 / 3 * 4) < 1e-9, `${plan.secondsPerRow}`);
    // Rows of another version of the summary are no answers here.
    for (const [key, value] of first.store) first.store.set(key, { ...(value as object), kind: 'k0' });
    assert.equal((await page(files, first.store).plan()).new, 3);
});

test('a recording whose reader could not be downloaded is said so, and read by the next update (#1477)', { timeout: 20_000 }, async () => {
    const app = page({ 'm/a.wdf': recording('one'), 'm/b.wav': recording('two') });
    Reader.answer = command => (command.cmd === 'load' && String(command.sourceId).endsWith('.wdf')
        ? { error: { code: 'input-error', kind: 'not-downloaded', message: 'TypeError: Failed to fetch' } } : Reader.usual(command));
    const offline = await app.update(), plan = await app.plan();
    assert.deepEqual([offline.done, offline.failed, offline.failure], [2, 1, STR.errorNotDownloaded]);
    assert.deepEqual([plan.new, plan.failed, plan.unchanged], [1, 0, 1], `Rule: a failed download is not held against the recording. ${FIX} run()`);
    Reader.answer = Reader.usual;
    const back = await app.update();
    assert.deepEqual([back.done, back.failed, back.failure, (await app.plan()).unchanged], [1, 0, '', 2]);
});

test('Stop ends the reading at once and keeps what was read; the next update goes on from there', { timeout: 20_000 }, async () => {
    const app = page({ 'm/a.wav': recording('one'), 'm/b.wav': recording('two'), 'm/c.wav': recording('three') });
    Reader.answer = command => (command.cmd === 'summarize' && command.filePath === '/sources/m/b.wav' ? undefined : Reader.usual(command));
    await app.step('start');
    await app.until(now => now.done === 1);
    await app.step('stop');
    const stopped = await app.status();
    assert.deepEqual([stopped.running, stopped.stopped, stopped.done, stopped.failed], [false, true, 1, 0]);
    assert.ok(Reader.all.every(reader => reader.terminated), `Rule: Python cannot be interrupted, so its Worker is ended. ${FIX} finish`);
    Reader.answer = Reader.usual;
    assert.deepEqual([(await app.plan()).new, (await app.plan()).unchanged], [2, 1]);
    assert.equal((await app.update()).done, 2);
    // Another folder opened after a Clear: the update of the one before does not go on.
    app.folder.set('/sources/m/d.wav', recording('four'));
    Reader.answer = command => (command.cmd === 'summarize' ? undefined : Reader.usual(command));
    await app.step('start');
    app.summary.end();
    assert.equal((await app.status()).running, false);
    // Stopped while a recording's rows are being written.
    const slow = page({ 'm/a.wav': recording('one'), 'm/b.wav': recording('two') });
    let written: (() => void) | undefined;
    slow.hold(new Promise(resolve => { written = resolve; }));
    await slow.step('start');
    while (!slow.writing()) await new Promise(resolve => setTimeout(resolve, 2));
    await slow.step('stop');
    written!();
    await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(Reader.all.length, 1, `Rule: nothing starts a Python after a stop. ${FIX} run`);
});

test('a recording that fails is one failed row with why, and the rest are read, by another Worker where it ended the first', { timeout: 20_000 }, async () => {
    const app = page({ 'm/a.wav': recording('one'), 'm/b.wav': recording('two'), 'm/c.wav': recording('three'), 'm/d.wav': recording('four'), 'm/huge.wav': recording('x'.repeat(1001)) });
    Reader.answer = (command, reader) => {
        if (command.cmd === 'load' && command.sourceId === 'm/a.wav') return { error: { code: 'input-error', kind: 'invalid-input', message: 'Unable to read audio' } };
        if (command.cmd === 'summarize' && command.filePath === '/sources/m/b.wav') return { error: { code: 'internal-error', kind: 'analysis-failed', message: 'MemoryError' } };
        if (command.cmd === 'summarize' && command.filePath === '/sources/m/c.wav') { queueMicrotask(() => reader.onerror?.()); return undefined; }
        return Reader.usual(command);
    };
    const ended = await app.update();
    assert.deepEqual([ended.done, ended.failed, ended.failure], [5, 4, '']);
    assert.deepEqual(Reader.all.map(reader => reader.commands.filter(command => command.cmd === 'load').map(command => command.sourceId)), [['m/a.wav', 'm/b.wav'], ['m/c.wav'], ['m/d.wav']], `a refused file leaves the Worker as it is; an error of Python's, or its end, brings another. ${FIX} run`);
    assert.deepEqual([(await app.plan()).new, (await app.plan()).failed, (await app.plan()).unchanged], [0, 4, 1]);
    assert.equal(app.store.size, 1, 'a failure is kept for this visit only');
    await app.step('trend');
    assert.deepEqual(app.trends[0].recordings.map(one => [one.path, (one.rows[0] as { reason: string }).reason]).slice(0, 2), [['a.wav', 'Unable to read audio'], ['b.wav', 'MemoryError']]);
    assert.match((app.trends[0].recordings[4].rows[0] as { reason: string }).reason, /MiB/);
});

test('a channel without an answer is not kept for the next visit, and a recording without any is a failed one', { timeout: 20_000 }, async () => {
    const files = { 'm/a.wav': recording('one'), 'm/b.wav': recording('two'), 'm/c.wav': recording('three') };
    const app = page(files), none = { summary: null, reason: 'MemoryError: ' };
    Reader.answer = command => (command.cmd !== 'summarize' || command.filePath === '/sources/m/c.wav' ? Reader.usual(command)
        : { result: { rows: [command.filePath === '/sources/m/a.wav' ? none : { summary: { of: 'b' }, reason: '' }, none] } });
    assert.deepEqual([(await app.update()).failed, (await app.plan()).new, (await app.plan()).failed, (await app.plan()).unchanged], [1, 0, 1, 2]);
    await app.step('trend');
    assert.deepEqual(app.trends[0].recordings.map(one => one.rows.length), [2, 2, 2], 'each channel says why in the trend');
    assert.deepEqual([(await page(files, app.store).plan()).new, app.store.size], [2, 1], `Rule: a failure may have been the memory: read again on the next visit. ${FIX} run`);
});

test('a Python that does not start ends the update with its reason; a file that cannot be read is counted as not found', { timeout: 20_000 }, async () => {
    const gone = recording('gone');
    Object.defineProperty(gone, 'slice', { value: () => ({ arrayBuffer: async () => { throw new DOMException('gone', 'NotFoundError'); } }) });
    const app = page({ 'm/a.wav': recording('one'), 'm/gone.wav': gone });
    assert.deepEqual([(await app.plan()).new, (await app.plan()).absent], [1, 1]);
    Reader.answer = () => ({ error: { code: 'internal-error', kind: 'analysis-failed', message: 'no wasm' } });
    const ended = await app.update();
    assert.deepEqual([ended.done, ended.failure, ended.running], [0, STR.browserPythonFailed, false]);
    assert.equal((await app.plan()).new, 1, 'the recordings are not failed ones');
});

test('the trend is of the kept rows, by their names below the folder, with the table\'s narrowing and each calibration', { timeout: 20_000 }, async () => {
    const app = page({ 'm/a.wav': recording('one'), 'm/line2/b.wav': recording('two') });
    await app.update();
    app.folder.set('/sources/m/new.wav', recording('three'));
    app.calibrated.add('/sources/m/line2/b.wav');
    await app.step('trend');
    assert.deepEqual(app.trends[0].recordings.map(one => one.path), ['a.wav', 'line2/b.wav'], 'one not read yet has no row to draw');
    assert.deepEqual([app.trends[0].channels, app.trends[0].calibrations.map(one => one.path)], [[], ['line2/b.wav']]);
    await app.step('trend', [{ file: '/sources/m/line2/b.wav', channels: [1] }, { file: '/sources/not-listed.wav' }]);
    assert.deepEqual([app.trends[1].recordings.map(one => one.path), app.trends[1].channels], [['line2/b.wav'], [{ path: 'line2/b.wav', channels: [1] }]]);
});
