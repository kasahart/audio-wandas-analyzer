import { DEFAULT_SPECTROGRAM_SETTINGS } from '../shared/analysis/analysisTypes';
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createStaticHost, LONG_TASK_MS, AFTER_LONG_TASK_MS, type StaticHostDeps } from '../webview/runtime/web/staticHost';
import { withoutResponseEnvelope } from '../shared/protocol/schemaValidation';
import type { WebviewHostApi } from '../webview/runtime/common/types';
import { getStrings, type UiStrings } from '../shared/i18n/strings';

class MockElement {
    style = {};
    value = '';
    disabled = false;
    multiple = false;
    accept = '';
    textContent = '';
    id = '';
    src = '';
    attributes: Record<string, string> = {};
    children: MockElement[] = [];
    removed = false;
    className = '';
    type = '';
    hidden = false;
    files?: Array<{ size: number; name: string; webkitRelativePath?: string; lastModified?: number; arrayBuffer?(): Promise<ArrayBuffer>; text?(): Promise<string> }>;
    onchange?: () => void;
    onclick?: () => void;
    contentDocument?: MockDocument;
    contentWindow?: Record<string, unknown>;
    constructor(readonly tag: string) {
        if (tag === 'iframe') { this.contentDocument = new MockDocument(); this.contentWindow = { addEventListener: () => undefined }; }
    }
    setAttribute(name: string, value: string): void { this.attributes[name] = value; }
    append(...nodes: MockElement[]): void { this.children.push(...nodes); }
    insertAdjacentElement(_where: string, node: MockElement): void { this.children.push(node); }
    remove(): void { this.removed = true; }
    click(): void {}
    focus(): void {}
    contains(node: unknown): boolean { return node === this || this.children.some(child => child.contains(node)); }
    querySelector(tag: string): MockElement | null { return this.children.find(child => child.tag === tag) ?? null; }
}
class MockDocument {
    head = new MockElement('head');
    body = new MockElement('body');
    createElement(tag: string): MockElement { return new MockElement(tag); }
}

function harness(storage = new Map<string, string>(), language = 'en', denied = false) {
    const elements: MockElement[] = [];
    const footer = new MockElement('div');
    const fetched: string[] = [];
    const prompts: string[] = [];
    let promptAnswer: string | null = '1';
    const documentListeners = new Map<string, (event: unknown) => void>();
    const served: Record<string, unknown> = {};
    const workers: ControlledWorker[] = [];
    const windowListeners = new Map<string, () => void>();
    const blockedWorkerCommands = new Set<string>();
    const received: Record<string, unknown>[] = [];
    const firstAnalysis = new Set<string>();
    const revoked: string[] = [];
    let blobId = 0;
    class ControlledWorker {
        commands: Record<string, unknown>[] = [];
        blockedCommands = new Set<string>();
        loadedSources = new Set<string>();
        terminated = false;
        onmessage!: (event: { data: Record<string, unknown> }) => void;
        onerror!: () => void;
        constructor() { workers.push(this); }
        terminate(): void { this.terminated = true; }
        postMessage(command: Record<string, unknown>): void {
            this.commands.push(command);
            if (command.cmd === 'load') {
                firstAnalysis.add(`/sources/${String(command.sourceId)}`);
                this.loadedSources.add(`/sources/${String(command.sourceId)}`);
            }
            if (this.blockedCommands.has(String(command.cmd)) || blockedWorkerCommands.has(String(command.cmd))) return;
            if (command.cmd === 'clear') {
                this.loadedSources.clear();
                queueMicrotask(() => this.reply(command));
                return;
            }
            if (command.cmd === 'unload' && !this.loadedSources.delete(String(command.filePath))) {
                queueMicrotask(() => this.reply(command, {}, 'Source is not loaded'));
                return;
            }
            if (command.cmd === 'load') {
                // As browser/audio.worker.js: the file is read here, and a read the browser refuses is answered as text, its name first.
                void (command.file as { arrayBuffer(): Promise<ArrayBuffer> }).arrayBuffer().then(
                    () => this.reply(command, { filePath: `/sources/${String(command.sourceId)}` }),
                    (error: Error) => this.reply(command, {}, String(error)));
                return;
            }
            if (['unload','export-plan'].includes(String(command.cmd)) || (command.cmd === 'analyze' && firstAnalysis.has(String(command.filePath)))) {
                if (command.cmd === 'analyze') firstAnalysis.delete(String(command.filePath));
                queueMicrotask(() => this.reply(command));
            }
        }
        reply(command: Record<string, unknown>, result: Record<string, unknown> = {}, error?: string): void {
            const fixtures = JSON.parse(readFileSync(join(process.cwd(), 'src/test/fixtures/backendProtocol.json'), 'utf8')).validResponses as Array<{ command: string; response: Record<string, unknown> }>;
            const base = withoutResponseEnvelope(fixtures.find(fixture => fixture.command === command.cmd)?.response ?? {});
            // Only results that carry a filePath echo the request's; the schema rejects it elsewhere.
            const echoed = 'filePath' in base ? { filePath: command.filePath } : {};
            this.onmessage({ data: error === undefined
                ? { requestId: command.requestId, result: { ...base, ...echoed, ...result } }
                : { requestId: command.requestId, error: { code: 'input-error', kind: 'invalid-input', message: error } } });
        }
    }
    const browser = {
        navigator: { language },
        localStorage: {
            getItem: (key: string) => { if (denied) throw new Error('denied'); return storage.get(key) ?? null; },
            setItem: (key: string, value: string) => { if (denied) throw new Error('denied'); storage.set(key, value); },
        },
        __APP_STRINGS__: undefined as unknown as UiStrings,
        __APP_STATE__: { spectrogramSettings: { auto: true } },
        __AWA_HOST__: undefined as WebviewHostApi | undefined,
        prompt: (text: string) => { prompts.push(text); return promptAnswer; },
        addEventListener: (type: string, listener: () => void) => { windowListeners.set(type, listener); },
        dispatchEvent: () => { throw new Error('Static host must not use the window message channel'); },
    };
    createStaticHost({
        window: browser,
        document: {
            createElement: (tag: string) => { const element = new MockElement(tag); elements.push(element); return element; },
            body: { prepend: () => undefined, append: () => undefined },
            getElementById: (id: string) => id === 'hint-footer' ? footer : null,
            addEventListener: (type: string, listener: (event: unknown) => void) => { documentListeners.set(type, listener); },
            removeEventListener: (type: string, listener: (event: unknown) => void) => { if (documentListeners.get(type) === listener) documentListeners.delete(type); },
        },
        fetch: async (url: string) => { fetched.push(url); const body = served[url]; return { ok: body !== undefined, status: body === undefined ? 404 : 200, json: async () => body }; },
        Worker: ControlledWorker,
        URL: { createObjectURL: () => `blob:fixture-${++blobId}`, revokeObjectURL: (url: string) => { revoked.push(url); } },
        setTimeout,
        // Small limits, so the pre-check tests need no large file.
        limits: { maxInputBytes: 16 * 1024 * 1024, maxCsvBytes: 16 * 1024 * 1024, maxRecordingBytes: 16 * 1024 * 1024, maxSources: 8, maxExportBytes: 32 * 1024 * 1024 },
    } as unknown as StaticHostDeps);
    const host = browser.__AWA_HOST__!;
    host.onMessage!(message => received.push(message as Record<string, unknown>));
    const picker = elements.find(element => element.tag === 'input')!;
    let picks = 0;
    async function load(): Promise<void> {
        // Each call stands for a different file that happens to share the name.
        picker.files = [{ size: 100, name: 'selected.wav', lastModified: ++picks, arrayBuffer: async () => new ArrayBuffer(100) }];
        picker.onchange!();
        await flush();
    }
    // Unchecking every file posts an empty selection; the panel's Clear also marks it clearAll.
    const clear = (clearAll = false): void => { host.postMessage({ type: 'analyze-selected-files', requestId: 'clear', filePaths: [], ...(clearAll ? { clearAll: true } : {}) }); };
    return { host, browser, storage, workers, clear, windowListeners, blockedWorkerCommands, received, load, picker, elements, revoked, fetched, prompts, served, documentListeners,
        setPromptAnswer(value: string | null) { promptAnswer = value; },
        get status() { return elements.find(element => element.attributes.role === 'status')!.textContent; },
        get footer() { return footer.textContent; },
        get sourcePath() { return `/sources/${String(workers.at(-1)!.commands.filter(command => command.cmd === 'load').at(-1)!.sourceId)}`; } };
}
const flush = () => new Promise<void>(resolve => setImmediate(resolve));
// node:test's own limit for a test that turns the event loop until what it asserts on has happened.
const SETTLE_LIMIT_MS = 60_000;
type Workers = Array<{ commands: Record<string, unknown>[]; reply(command: Record<string, unknown>): void }>;
/**
 * Turns the event loop until `done()` (hashing runs on the platform's crypto threads, so no number of turns is
 * enough), answering each Worker scan once when `answered` is given. No wall clock: a slow runner waits longer, and
 * the test's own timeout (SETTLE_LIMIT_MS) is the only limit.
 */
async function settle(done: () => boolean, workers?: Workers, answered = new Set<Record<string, unknown>>()): Promise<void> {
    while (!done()) {
        await new Promise(resolve => setTimeout(resolve, 2));
        for (const worker of workers ?? []) for (const command of worker.commands) {
            if (command.cmd === 'scan' && !answered.has(command)) { answered.add(command); worker.reply(command); }
        }
    }
}
const identity = { filePath: '/sources/selected.wav', requestId: 'ui', analysisId: 'a', settingsSignature: 's', trackIndex: 0 };

test('browser preferences restore safely across reloads and use shared Japanese strings', () => {
    const storage = new Map<string, string>();
    const app = harness(storage, 'ja-JP');
    assert.equal(app.browser.__APP_STRINGS__.btnOpenFile, 'ファイルを追加');
    const settings = { auto: false, stft: { nFft: 256, overlapPercent: 75, window: 'hann' }, display: { dbMin: -80, dbMax: 0, maxFrequencyHz: 4000 } };
    app.host.postMessage({ type: 'update-spectrogram-settings', settings });
    // A key the page no longer keeps (the old file tree's) is not saved.
    app.host.setState({ waveShare: 0.3, ...({ directoryCollapseRootPath: '/private/path' } as object), sidebarCollapsed: true, spectrumCollapsed: true });
    const restored = harness(storage);
    assert.equal(restored.host.getState()?.sidebarCollapsed, true);
    assert.equal(restored.host.getState()?.spectrumCollapsed, true);
    assert.equal(JSON.stringify(restored.browser.__APP_STATE__.spectrogramSettings), JSON.stringify(settings));
    assert.equal(restored.host.getState()?.waveShare, 0.3);
    assert.ok(!storage.get('audioWandasAnalyzer.viewState')!.includes('/private/path'));
    storage.set('audioWandasAnalyzer.spectrogramSettings', '{broken');
    assert.equal(harness(storage).browser.__APP_STATE__.spectrogramSettings.auto, true);
    assert.equal(harness(storage, 'en', true).browser.__APP_STATE__.spectrogramSettings.auto, true);
});

test('the spectrum bands, an opened spectrum and the attribute CSV come back after a reload', () => {
    const storage = new Map<string, string>();
    const csv = { name: 'meta.csv', text: 'file,group\na.wav,A\n' };
    harness(storage).host.setState({ spectrumBandsPerOctave: 3, spectrumCollapsed: false, entryCsv: csv });
    const state = harness(storage).host.getState();
    assert.equal(state?.spectrumBandsPerOctave, 3);
    assert.equal(state?.spectrumCollapsed, false);
    assert.deepEqual(state?.entryCsv, csv);
    // The CSV has a key of its own, so one too big for the storage does not take the view's settings with it.
    assert.ok(!storage.get('audioWandasAnalyzer.viewState')!.includes('meta.csv'));
});

test('the audio Worker starts with the page and serves the first WAV', async () => {
    const app = harness();
    assert.equal(app.workers.length, 1);
    assert.equal(app.workers[0].commands.length, 0);
    await app.load();
    assert.equal(app.workers.length, 1);
    assert.ok(app.workers[0].commands.some(command => command.cmd === 'load'));
});

test('the Python indicator and the boot card follow the Worker boot, a kept Worker on clear, a failed boot and a reset', async () => {
    const app = harness();
    const indicator = app.elements.find(element => 'data-python-state' in element.attributes)!;
    const loading = app.elements.find(element => 'data-python-loading' in element.attributes)!;
    const shown = (): boolean => (loading.style as { display?: string }).display === 'flex';
    assert.equal(indicator.textContent, 'Python: starting…');
    assert.ok(shown());
    app.workers[0].onmessage({ data: { ready: true, lacks: ['librosa'] } });
    assert.equal(indicator.textContent, 'Python: ready');
    // What the runtime cannot import is kept for the step bar, which greys out what needs it.
    assert.deepEqual((app.browser as unknown as { __AWA_RUNTIME_LACKS__: string[] }).__AWA_RUNTIME_LACKS__, ['librosa']);
    assert.ok(!shown());
    await app.load();
    app.clear();
    assert.equal(indicator.textContent, 'Python: ready');
    assert.ok(!shown());
    await app.load();
    assert.equal(app.workers.length, 1, 'clearing keeps the booted Worker');
    assert.equal(app.workers[0].terminated, false);
    assert.deepEqual(app.workers[0].commands.map(command => command.cmd).filter(cmd => cmd === 'clear' || cmd === 'load'), ['load', 'clear', 'load']);
    app.workers[0].onerror();
    assert.equal(indicator.textContent, 'Python: stopped (restarts when needed)');
    assert.ok(!shown());
    await app.load();
    assert.equal(indicator.textContent, 'Python: starting…');
    assert.ok(shown());
    app.workers[1].onmessage({ data: { ready: false } });
    assert.equal(indicator.textContent, 'Python: failed to start');
    assert.ok(!shown());
    app.workers[0].onmessage({ data: { ready: true } });
    assert.equal(indicator.textContent, 'Python: failed to start');
    await app.load();
    assert.equal(app.workers[1].terminated, true, 'a failed boot is replaced, so the next WAV retries it');
    assert.equal(app.workers.length, 3);
    assert.equal(indicator.textContent, 'Python: starting…');
});

test('unrelated detail/export errors do not end a pending reanalysis', async () => {
    const app = harness();
    await app.load();
    app.host.postMessage({ type: 'request-reanalyze', settings: DEFAULT_SPECTROGRAM_SETTINGS });
    app.host.postMessage({ ...identity, filePath: app.sourcePath, type: 'request-track-detail', answers: 'log' });
    app.host.postMessage({ type: 'export-wav-loop', filePaths: [app.sourcePath], startNorm: 0.2, endNorm: 0.5 });
    await flush();
    const worker = app.workers[0];
    worker.reply(worker.commands.find(command => command.cmd === 'track-answers')!, {}, 'detail failed');
    worker.reply(worker.commands.find(command => command.cmd === 'export-wav-loop')!, {}, 'export failed');
    await flush();
    assert.ok(app.received.some(message => message.type === 'track-detail-error'));
    assert.equal(app.received.filter(message => message.type === 'reanalyze-end').length, 0);
    worker.reply(worker.commands.filter(command => command.cmd === 'analyze').at(-1)!, {});
    await flush();
    assert.equal(app.received.filter(message => message.type === 'reanalyze-end').length, 1);
});

test('only the newest reanalysis can update results and end busy state', async () => {
    const app = harness();
    await app.load();
    app.host.postMessage({ type: 'request-reanalyze', settings: DEFAULT_SPECTROGRAM_SETTINGS });
    app.host.postMessage({ type: 'request-reanalyze', settings: DEFAULT_SPECTROGRAM_SETTINGS });
    const requests = app.workers[0].commands.filter(command => command.cmd === 'analyze').slice(1);
    const before = app.received.filter(message => message.type === 'analysis-update').length;
    app.workers[0].reply(requests[0], {});
    await flush();
    assert.equal(app.received.filter(message => message.type === 'analysis-update').length, before);
    assert.equal(app.received.filter(message => message.type === 'reanalyze-end').length, 0);
    app.workers[0].reply(requests[1], {}, 'reanalyze failed');
    await flush();
    assert.equal(app.received.filter(message => message.type === 'reanalyze-end').length, 1);
});

test('worker errors clear results and stale requests cannot resurrect an unloaded worker', async () => {
    const app = harness();
    await app.load();
    const oldWorker = app.workers[0];
    oldWorker.onerror();
    await flush();
    assert.equal(oldWorker.terminated, true);
    const cleared = app.received.filter(message => message.type === 'analysis-update').at(-1)!;
    assert.equal((cleared.results as unknown[]).length, 0);
    app.host.postMessage({ ...identity, filePath: app.sourcePath, type: 'request-spectrum-slice', cursorNorm: 0.5, answers: 'linear' });
    await flush();
    assert.equal(app.workers.length, 1);
    assert.equal(app.received.at(-1)?.type, 'spectrum-slice-error');
    await app.load();
    assert.equal(app.workers.length, 2);
    oldWorker.onerror();
    assert.equal(app.workers[1].terminated, false);
    app.host.postMessage({ ...identity, filePath: '/sources/previous.wav', type: 'request-track-detail', answers: 'log' });
    await flush();
    assert.equal(app.received.at(-1)?.type, 'track-detail-error');
    assert.equal(app.workers[1].commands.length, 2);
});

test('a failed release announces the backend message, in a sentence, without the error class name', async () => {
    const app = harness();
    await app.load();
    const firstPath = app.sourcePath;
    await app.load();
    app.workers[0].loadedSources.delete(firstPath);
    app.host.releaseSource!(firstPath);
    await flush();
    assert.equal(app.status, `Could not remove the track: ${getStrings('en').errorInvalidInput}\nSource is not loaded`);
});

test('a boot that fails after an idle clear is retried by the next WAV', async () => {
    const app = harness();
    app.clear();
    assert.equal(app.workers[0].terminated, false);
    app.workers[0].onmessage({ data: { ready: false } });
    await app.load();
    assert.equal(app.workers[0].terminated, true);
    assert.equal(app.workers.length, 2);
    assert.ok(app.workers[1].commands.some(command => command.cmd === 'load'));
});

test('leaving the page stops an idle Worker and a Worker that cannot clear is replaced', async () => {
    const app = harness();
    await app.load();
    app.workers[0].blockedCommands.add('clear');
    app.clear();
    const clear = app.workers[0].commands.at(-1)!;
    assert.equal(clear.cmd, 'clear');
    app.workers[0].reply(clear, {}, 'Unknown command');
    await flush();
    assert.equal(app.workers[0].terminated, true);
    await app.load();
    assert.equal(app.workers.length, 2);
    app.windowListeners.get('pagehide')!();
    assert.equal(app.workers[1].terminated, true);
});

test('a trend shown is asked for again once its Python is gone, and not where the page is left (#1475)', { timeout: SETTLE_LIMIT_MS }, async () => {
    const app = harness();
    await app.load();
    const gone = (): number => app.received.filter(message => message.type === 'summary-gone').length;
    const trend = async (): Promise<void> => {
        app.host.postMessage({ type: 'summary', requestId: 'trend', op: 'trend' });
        for (const [cmd, result] of [['summary-kind', { kind: 'k1' }], ['trend', { lines: [], images: [], rows: 0, failed: 0, failures: [], untimed: 0, silent: 0, sourceChanged: 0, invalid: 0, bandsDiffer: 0, examples: [] }]] as const) {
            // (The kind is asked once a visit, so only of the first Worker.)
            if (cmd === 'summary-kind' && app.workers[0].terminated) continue;
            const inUse = (): (typeof app.workers)[number] | undefined => app.workers.find(worker => !worker.terminated);
            const asked = (): Record<string, unknown> | undefined => inUse()?.commands.find(command => command.cmd === cmd);
            await settle(() => asked() !== undefined);
            inUse()!.reply(asked()!, result);
        }
        await settle(() => app.received.some(message => message.type === 'summary-result' && 'value' in message));
    };
    await trend();
    app.workers[0].onerror();
    assert.equal(gone(), 1, 'Fix: answersGone (staticHost.ts, staticWorker.ts)');
    app.received.length = 0;
    await trend();
    app.windowListeners.get('pagehide')!();
    assert.equal(gone(), 0, 'Rule: a page that is left starts no Python. Fix: pagehide (staticHost.ts)');
});

test('clearing during an analysis restarts the busy Worker instead of queueing behind it', async () => {
    const app = harness();
    await app.load();
    app.host.postMessage({ type: 'request-reanalyze', settings: DEFAULT_SPECTROGRAM_SETTINGS });
    await flush();
    app.clear();
    assert.equal(app.workers[0].terminated, true);
    assert.ok(!app.workers[0].commands.some(command => command.cmd === 'clear'));
    await app.load();
    assert.equal(app.workers.length, 2);
});

test('file picker appends multiple sources and per-track release preserves the other source', async () => {
    const app = harness();
    assert.equal(app.picker.multiple, true);
    await app.load();
    const firstPath = app.sourcePath;
    await app.load();
    const secondPath = app.sourcePath;
    assert.notEqual(firstPath, secondPath);
    assert.equal(app.workers.length, 1);
    const results = app.received.filter(message => message.type === 'analysis-update').at(-1)!.results as unknown[];
    assert.equal(results.length, 2);
    app.host.releaseSource!(firstPath);
    await flush();
    assert.deepEqual(app.revoked, ['blob:fixture-1']);
    assert.equal(app.workers[0].terminated, false);
    app.host.postMessage({ type: 'request-reanalyze', settings: DEFAULT_SPECTROGRAM_SETTINGS });
    const last = app.workers[0].commands.at(-1)!;
    assert.equal(last.filePath, secondPath);
    app.workers[0].reply(last, {});
    await flush();
    assert.equal((app.received.filter(message => message.type === 'analysis-update').at(-1)!.results as unknown[]).length, 1);
    app.host.releaseSource!(secondPath);
    assert.equal(app.workers[0].terminated, false);
    assert.equal(app.workers[0].commands.at(-1)!.cmd, 'clear');
    assert.deepEqual(app.revoked, ['blob:fixture-1', 'blob:fixture-2']);
});

test('invalid additions preserve existing tracks, batch continues and count cap avoids reading rejected files', async () => {
    const app = harness();
    await app.load();
    app.picker.files = [
        { name: 'bad.wav', size: 100, arrayBuffer: async () => { throw new Error('Unreadable WAV'); } },
        { name: 'good.wav', size: 100, arrayBuffer: async () => new ArrayBuffer(100) },
    ];
    app.picker.onchange!(); await flush();
    assert.equal((app.received.filter(message => message.type === 'analysis-update').at(-1)!.results as unknown[]).length, 2);
    for (let i = 0; i < 6; i++) await app.load();
    let reads = 0;
    app.picker.files = [{ name: 'ninth.wav', size: 100, arrayBuffer: async () => { reads++; return new ArrayBuffer(100); } }];
    app.picker.onchange!(); await flush();
    assert.equal(reads, 0);
    assert.match(app.status, /up to 8 files\. Remove a track/);
    assert.equal((app.received.filter(message => message.type === 'analysis-update').at(-1)!.results as unknown[]).length, 8);
    assert.equal(app.revoked.length, 0);
});

test('a file changed or gone since it was opened says so, not the browser\'s own words about permissions (#1243)', async () => {
    const app = harness();
    app.picker.files = ['NotReadableError', 'NotFoundError', 'AbortError'].map(name => ({
        name: `${name}.wav`, size: 100, arrayBuffer: async () => { throw new DOMException('due to permission problems', name); },
    }));
    app.picker.onchange!(); await flush();
    assert.ok(app.status.includes(getStrings('en').browserFileChanged), app.status);
    assert.match(app.status, /NotReadableError\.wav \(\+1\)/u);
    assert.match(app.status, /AbortError\.wav.*permission problems/su, 'any other failure keeps its own words');
});

test('file pre-checks know the session limits without asking the Worker, so they answer while Python starts (#884)', async () => {
    const app = harness();
    // Python is still starting: the Worker answers nothing.
    for (const command of ['load', 'analyze', 'clear']) app.blockedWorkerCommands.add(command);
    app.picker.files = [{ name: 'huge.wav', size: 16 * 1024 * 1024 + 1, arrayBuffer: async () => { throw new Error('must not read'); } }];
    app.picker.onchange!(); await flush();
    assert.match(app.status, /huge\.wav could not be opened: Each file must be 16 MiB or smaller\./,
        'Rule: the page reads its limits from its bundle (generated/browserLimits.ts), never from the Worker. Fix: staticHost.ts `limit`');
    assert.deepEqual(app.workers.flatMap(worker => worker.commands).filter(command => command.cmd === 'load'), [], 'a refused file is not sent');
});

test('cancel during a file read clears all sources and ignores late completion', async () => {
    const app = harness(); await app.load();
    let finish!: (bytes: ArrayBuffer) => void;
    app.picker.files = [{ name: 'late.wav', size: 100, arrayBuffer: () => new Promise(resolve => { finish = resolve; }) }];
    app.picker.onchange!();
    await flush();
    app.clear();
    assert.equal(app.workers[0].terminated, true, 'the Worker reads the file, so its read ends with it');
    finish(new ArrayBuffer(100)); await flush();
    assert.deepEqual(app.workers.slice(1).flatMap(worker => worker.commands).filter(command => command.cmd === 'load'), [], 'the late file is not loaded after the clear');
    assert.equal((app.received.filter(message => message.type === 'analysis-update').at(-1)!.results as unknown[]).length, 0);
    assert.equal(app.picker.disabled, false);
});

test('Web uses the common backend validator and rejects malformed detail replies', async () => {
    const app = harness(); await app.load();
    app.host.postMessage({ ...identity, filePath: app.sourcePath, type: 'request-track-detail', answers: 'log' });
    const worker = app.workers[0];
    const command = worker.commands.find(command => command.cmd === 'track-answers')!;
    worker.reply(command, { channels: [{ label: 'invalid-channel' }] });
    await flush();
    const response = app.received.at(-1)!;
    assert.equal(response.type, 'track-detail-error');
    assert.match(String(response.error), /Invalid track-answers success response/);
});

test('Worker error envelopes use the native correlation contract and empty errors reject', async () => {
    const app = harness(); await app.load();
    app.host.postMessage({ ...identity, filePath: app.sourcePath, type: 'request-track-detail', answers: 'log' });
    const worker = app.workers[0];
    const malformed = worker.commands.at(-1)!;
    worker.onmessage({ data: { requestId: malformed.requestId, error: 0 } });
    await flush();
    assert.equal(app.received.at(-1)?.type, 'track-detail-error');
    assert.equal(app.received.at(-1)?.error, 'Invalid error response for track-answers');
    const count = app.received.length;
    worker.reply(malformed, {});
    await flush();
    assert.equal(app.received.length, count);
    app.host.postMessage({ ...identity, filePath: app.sourcePath, type: 'request-track-detail', answers: 'log' });
    worker.reply(worker.commands.at(-1)!, {}, '');
    await flush();
    assert.equal(app.received.at(-1)?.type, 'track-detail-error');
    assert.equal(app.received.at(-1)?.error, getStrings('en').errorInvalidInput, 'an empty backend text leaves the summary alone');
    app.host.postMessage({ ...identity, filePath: app.sourcePath, type: 'request-track-detail', answers: 'log' });
    const mixed = worker.commands.at(-1)!;
    worker.onmessage({ data: { requestId: mixed.requestId, result: {}, error: { code: 'input-error', kind: 'invalid-input', message: 'm' } } });
    await flush();
    assert.equal(app.received.at(-1)?.error, 'Invalid error response for track-answers', 'a reply with result and error is malformed');
});

test('Worker success envelopes with extra outer keys are protocol errors', async () => {
    const app = harness(); await app.load();
    app.host.postMessage({ ...identity, filePath: app.sourcePath, type: 'request-track-detail', answers: 'log' });
    const worker = app.workers[0];
    const command = worker.commands.at(-1)!;
    worker.onmessage({ data: { requestId: command.requestId, result: {}, debug: 1 } });
    await flush();
    assert.equal(app.received.at(-1)?.type, 'track-detail-error');
    assert.match(String(app.received.at(-1)?.error), /Invalid track-answers response envelope/);
});

test('browser-only Worker commands reject success envelopes with extra outer keys', async () => {
    const app = harness();
    app.blockedWorkerCommands.add('load');
    await app.load();
    const worker = app.workers[0];
    const load = worker.commands.find(command => command.cmd === 'load')!;
    worker.onmessage({ data: { requestId: load.requestId, result: { filePath: `/sources/${String(load.sourceId)}` }, debug: 1 } });
    await flush(); await flush();
    assert.equal(worker.commands.some(command => command.cmd === 'analyze'), false, 'a malformed load reply must not start analysis');
    assert.match(app.status, /Invalid load response envelope/);
});

test('a load reply without the loaded path is a protocol error, not a track', async () => {
    const app = harness();
    app.blockedWorkerCommands.add('load');
    await app.load();
    const worker = app.workers[0];
    const load = worker.commands.find(command => command.cmd === 'load')!;
    worker.onmessage({ data: { requestId: load.requestId, result: {} } });
    await flush(); await flush();
    assert.equal(worker.commands.some(command => command.cmd === 'analyze'), false);
    assert.match(app.status, /Invalid load success response/);
});

test('Save as recipe builds the Recipe in the Worker and downloads it as a .recipe.json', async () => {
    const app = harness();
    await app.load();
    app.host.postMessage({ type: 'save-recipe', filePath: app.sourcePath, bandsPerOctave: 3 });
    await flush();
    const worker = app.workers[0];
    const command = worker.commands.at(-1)!;
    assert.equal(command.cmd, 'build-recipe');
    assert.equal(command.filePath, app.sourcePath);
    assert.equal(command.bandsPerOctave, 3);
    const recipe = { schema: 'wandas.recipe', version: 2, inputs: [], nodes: [], output: 'input-0' };
    worker.reply(command, { name: 'octave-3', recipe });
    await flush();
    const link = app.elements.find(element => element.tag === 'a' && (element as { download?: string }).download === 'octave-3.recipe.json');
    assert.ok(link, 'the Recipe is offered as a download');
    assert.equal(app.status, app.browser.__APP_STRINGS__.recipeSavedPrefix + 'octave-3.recipe.json');
});

test('an opened folder lists its WAV files and checked files load as tracks under their tree paths', async () => {
    const app = harness();
    const folderPicker = app.elements.find(element => element.tag === 'input' && 'webkitdirectory' in element.attributes)!;
    const file = (path: string) => ({ size: 100, name: path.split('/').pop()!, webkitRelativePath: path, arrayBuffer: async () => new ArrayBuffer(100) });
    // The browser gives the files in the disk's own order, which is another on another disk.
    folderPicker.files = [file('rec/sub/b.WAV'), file('rec/notes.txt'), file('rec/a.wav')];
    folderPicker.onchange!();
    assert.deepEqual(app.received.find(message => message.type === 'directory-selection'),
        { type: 'directory-selection', rootPath: '/sources/rec', rootLabel: 'rec', filePaths: ['/sources/rec/a.wav', '/sources/rec/sub/b.WAV'], entry: true },
        'Rule: a folder is listed in its paths\' order, whatever the disk\'s. Fix: folderPick.onchange in staticHost.ts');
    const lastUpdate = () => app.received.filter(message => message.type === 'analysis-update').at(-1)!;
    const loadedPaths = () => (lastUpdate().results as Array<{ filePath: string }>).map(result => result.filePath);

    app.host.postMessage({ type: 'analyze-selected-files', requestId: 'r1', filePaths: ['/sources/rec/sub/b.WAV', '/sources/elsewhere.wav'] });
    await flush(); await flush();
    assert.deepEqual(app.workers[0].commands.filter(command => command.cmd === 'load').map(command => command.sourceId), ['rec/sub/b.WAV']);
    assert.deepEqual(loadedPaths(), ['/sources/rec/sub/b.WAV']);
    assert.deepEqual(lastUpdate().selectedFilePaths, ['/sources/rec/sub/b.WAV']);

    app.host.postMessage({ type: 'analyze-selected-files', requestId: 'r2', filePaths: ['/sources/rec/a.wav'] });
    // Clearing every check while that change is still in flight cancels it by restarting the busy Worker.
    app.host.postMessage({ type: 'analyze-selected-files', requestId: 'r3', filePaths: [] });
    await flush(); await flush();
    assert.ok(!app.workers[0].commands.some(command => command.cmd === 'load' && command.sourceId === 'rec/a.wav'));
    assert.deepEqual(loadedPaths(), []);
    assert.deepEqual(lastUpdate().selectedFilePaths, []);
    assert.equal(app.picker.disabled, false);
    assert.equal(app.workers[0].terminated, true);
    assert.equal(app.status, app.browser.__APP_STRINGS__.browserCleared);
});

test('after a change that only takes tracks off, the status says the tracks now, never an old count or "Preparing…" (#842)', async () => {
    const app = harness();
    const strings = app.browser.__APP_STRINGS__;
    const folderPicker = app.elements.find(element => element.tag === 'input' && 'webkitdirectory' in element.attributes)!;
    const file = (path: string) => ({ size: 100, name: path.split('/').pop()!, webkitRelativePath: path, arrayBuffer: async () => new ArrayBuffer(100) });
    folderPicker.files = [file('rec/a.wav'), file('rec/b.wav'), file('rec/c.wav')];
    folderPicker.onchange!();
    const select = (requestId: string, names: string[]): void => { app.host.postMessage({ type: 'analyze-selected-files', requestId, filePaths: names.map(name => `/sources/rec/${name}`) }); };
    const now = (count: number): string => strings.announceAnalysisDone.replace('{count}', String(count));

    select('r1', ['a.wav', 'b.wav']);
    await flush(); await flush(); await flush();
    assert.match(app.status, /2/);
    // Taking one track off on its own.
    select('r2', ['b.wav']);
    await flush(); await flush();
    assert.equal(app.status, now(1));
    // Checking c and, before it is loaded, unchecking b: the load is superseded and says nothing at its end.
    select('r3', ['b.wav', 'c.wav']);
    select('r4', ['c.wav']);
    await flush(); await flush(); await flush(); await flush();
    assert.equal(app.status, now(1));
    assert.notEqual(app.status, strings.browserPreparing);
    // Checking a and b, and before b is loaded, unchecking b: nothing is taken off, only the load of b is superseded.
    select('r5', ['a.wav', 'b.wav', 'c.wav']);
    select('r6', ['a.wav', 'c.wav']);
    await flush(); await flush(); await flush(); await flush();
    assert.equal(app.status, now(2));
});

test('another sample set pressed while one is read takes its place: its own scores and tracks, none of the one before (#1216)', async () => {
    const app = harness();
    const rule = 'Rule: a set pressed is opened, whatever is still read. Fix: staticHost.ts openSamples(), snapshot() asked';
    const until = async (done: () => boolean): Promise<void> => { for (let at = 0; at < 200 && !done(); at++) await new Promise(resolve => { setTimeout(resolve, 5); }); };
    const listings = (): Array<Record<string, unknown>> => app.received.filter(message => message.type === 'directory-selection');
    const openings = (): Array<{ set: string; tracks: string[] }> => app.received.filter(message => message.type === 'sample-opening') as never;
    const ask = (opening: { tracks: string[] }): void => { app.host.postMessage({ type: 'analyze-selected-files', requestId: `r${openings().length}`, filePaths: opening.tracks }); };
    app.host.openSamples!('shaker');
    await until(() => openings().length === 1);
    ask(openings()[0]);
    // The first of its two recordings is on its way: the next set, and at once another press of the same.
    app.host.openSamples!('start');
    app.host.openSamples!('inspect');
    await until(() => openings().length === 2);
    assert.deepEqual(openings().map(opening => opening.set), ['shaker', 'inspect'], `${rule}: of two presses the last one opens`);
    assert.equal((listings().at(-1)!.csv as { name: string }).name, 'scores.csv', rule);
    const from = app.received.length;
    ask(openings()[1]);
    await until(() => app.received.slice(from).some(message => message.type === 'analysis-update' && (message.results as unknown[]).length === openings()[1].tracks.length));
    for (const message of app.received.slice(from).filter(item => item.type === 'analysis-update')) {
        assert.deepEqual([...message.selectedFilePaths as string[]].sort(), [...openings()[1].tracks].sort(), `the page is told its own choice while it waits. ${rule}`);
    }
    // Another recording of the list is being read: the set opened before is pressed again, and opens; once more, and it is on its way.
    app.blockedWorkerCommands.add('load');
    const more = (listings().at(-1)!.filePaths as string[]).filter(path => !openings()[1].tracks.includes(path)).slice(0, 1);
    app.host.postMessage({ type: 'analyze-selected-files', requestId: 'more', filePaths: [...openings()[1].tracks, ...more] });
    await until(() => !!app.host.recording!.busy!());
    app.host.openSamples!('inspect');
    await until(() => openings().length === 3);
    assert.equal(openings().length, 3, `also a set that was opened before. ${rule}`);
    app.host.postMessage({ type: 'analyze-selected-files', requestId: 'again', filePaths: [...openings()[2].tracks, ...more] });
    await flush();
    app.host.openSamples!('inspect');
    await new Promise(resolve => { setTimeout(resolve, 20); });
    assert.equal(openings().length, 3, 'the set being read, pressed again, goes on');
});

test('● Record while files load: the host says "Preparing…" in the footer\'s visible status, not only to a screen reader', async () => {
    const app = harness();
    const strings = app.browser.__APP_STRINGS__;
    const folderPicker = app.elements.find(element => element.tag === 'input' && 'webkitdirectory' in element.attributes)!;
    folderPicker.files = [{ size: 100, name: 'a.wav', webkitRelativePath: 'rec/a.wav', arrayBuffer: async () => new ArrayBuffer(100) }];
    folderPicker.onchange!();
    const recording = app.host.recording!;
    app.host.postMessage({ type: 'analyze-selected-files', requestId: 'r1', filePaths: ['/sources/rec/a.wav'] });
    const busy = recording.busy?.();
    assert.equal(busy, strings.browserPreparing, 'Fix: staticHost.ts recording.busy names the load under way');
    recording.announce(busy ?? '');
    assert.equal(app.status, strings.browserPreparing, 'Fix: comparisonRuntime record-audio says busy through the host announce (the footer), not #a11y-announce');
    await flush(); await flush(); await flush();
    assert.equal(recording.busy?.(), undefined, 'once loaded, ● Record starts');
});

test('a load failure unchecks that tree file and keeps the others', async () => {
    const app = harness();
    const folderPicker = app.elements.find(element => element.tag === 'input' && 'webkitdirectory' in element.attributes)!;
    folderPicker.files = [
        { size: 100, name: 'a.wav', webkitRelativePath: 'rec/a.wav', arrayBuffer: async () => new ArrayBuffer(100) },
        { size: 64 * 1024 * 1024, name: 'big.wav', webkitRelativePath: 'rec/big.wav', arrayBuffer: async () => new ArrayBuffer(100) },
    ] as typeof folderPicker.files;
    folderPicker.onchange!();
    app.host.postMessage({ type: 'analyze-selected-files', requestId: 'r1', filePaths: ['/sources/rec/a.wav', '/sources/rec/big.wav'] });
    await flush(); await flush();
    const update = app.received.filter(message => message.type === 'analysis-update').at(-1)!;
    assert.deepEqual(update.selectedFilePaths, ['/sources/rec/a.wav']);
    assert.match(app.status, /^big\.wav could not be opened: /);
});

test('the recording shown for a look gives its place to a track asked for, and takes none from a track (#1589)', async () => {
    const app = harness(), at = (n: number): string => `/sources/rec/${n}.wav`, seven = [1, 2, 3, 4, 5, 6, 7].map(at);
    const folderPicker = app.elements.find(element => element.tag === 'input' && 'webkitdirectory' in element.attributes)!;
    folderPicker.files = Array.from({ length: 10 }, (_, n) => ({ size: 100, name: `${n + 1}.wav`, webkitRelativePath: `rec/${n + 1}.wav`, arrayBuffer: async () => new ArrayBuffer(100) }));
    folderPicker.onchange!();
    const ask = async (filePaths: string[], passing: string): Promise<unknown> => {
        app.host.postMessage({ type: 'analyze-selected-files', requestId: `look-${passing}`, filePaths, passing });
        for (let n = 0; n < 12; n++) await flush();
        return app.received.filter(message => message.type === 'analysis-update').at(-1)!.selectedFilePaths;
    };
    const rule = 'Rule: the temporary recording takes no place of a track (docs/design-spec.md D11). Fix: analyze-selected-files in src/webview/runtime/web/staticHost.ts';
    assert.deepEqual(await ask([...seven, at(9)], at(9)), [...seven, at(9)]);
    assert.deepEqual(await ask([...seven, at(8), at(9)], at(9)), [...seven, at(8)], rule);
    assert.doesNotMatch(app.status, /Not added/, 'Rule: nothing asked for was left out.');
    assert.deepEqual(await ask([...seven, at(8), at(10)], at(10)), [...seven, at(8)], rule);
    // A file opened with the picker (as one dropped, or a recording made) is a track asked for as well.
    assert.deepEqual(await ask([...seven, at(9)], at(9)), [...seven, at(9)]);
    await app.load();
    for (let n = 0; n < 12; n++) await flush();
    const after = app.received.filter(message => message.type === 'analysis-update').at(-1)!.selectedFilePaths as string[];
    assert.deepEqual([...after].sort(), [...seven, '/sources/selected.wav'].sort(), `${rule}; loadBatch there for files opened by hand`);
});

test('folder tracks keep their folder path in reports, release unchecks them and a file pick joins the list', async () => {
    const app = harness();
    const folderPicker = app.elements.find(element => element.tag === 'input' && 'webkitdirectory' in element.attributes)!;
    const file = (path: string) => ({ size: 100, name: path.split('/').pop()!, webkitRelativePath: path, arrayBuffer: async () => new ArrayBuffer(100) });
    folderPicker.files = [file('rec/a_b/c.wav'), file('rec/a/b/c.wav')];
    folderPicker.onchange!();
    app.host.postMessage({ type: 'analyze-selected-files', requestId: 'r1', filePaths: ['/sources/rec/a_b/c.wav', '/sources/rec/a/b/c.wav'] });
    await flush(); await flush();
    const lastUpdate = () => app.received.filter(message => message.type === 'analysis-update').at(-1)!;
    assert.deepEqual((lastUpdate().results as Array<{ reportSourcePath: string }>).map(result => result.reportSourcePath), ['rec/a_b/c.wav', 'rec/a/b/c.wav']);

    app.host.releaseSource!('/sources/rec/a_b/c.wav');
    assert.deepEqual(lastUpdate().selectedFilePaths, ['/sources/rec/a/b/c.wav']);

    await app.load();
    assert.deepEqual(app.received.filter(message => message.type === 'directory-selection').at(-1),
        { type: 'directory-selection', rootPath: '/sources', rootLabel: '', filePaths: ['/sources/rec/a/b/c.wav', '/sources/rec/a_b/c.wav', '/sources/selected.wav'] });
    assert.deepEqual(lastUpdate().selectedFilePaths, ['/sources/rec/a/b/c.wav', '/sources/selected.wav']);
    assert.deepEqual((lastUpdate().results as Array<{ reportSourcePath: string }>).map(result => result.reportSourcePath), ['rec/a/b/c.wav', 'selected.wav']);
});

test('folders join the list, a reopened folder keeps its entries and a different folder with a taken name gets a suffix', async () => {
    const app = harness();
    const folderPicker = app.elements.find(element => element.tag === 'input' && 'webkitdirectory' in element.attributes)!;
    const file = (path: string) => ({ size: 100, name: path.split('/').pop()!, webkitRelativePath: path, lastModified: 1, arrayBuffer: async () => new ArrayBuffer(100) });
    const listings = () => app.received.filter(message => message.type === 'directory-selection');
    folderPicker.files = [file('rec/a.wav')];
    folderPicker.onchange!();
    app.host.postMessage({ type: 'analyze-selected-files', requestId: 'r1', filePaths: ['/sources/rec/a.wav'] });
    await flush(); await flush();
    folderPicker.files = [file('rec/a.wav')];
    folderPicker.onchange!();
    assert.equal(listings().length, 1);
    folderPicker.files = [file('rec/b.wav')];
    folderPicker.onchange!();
    assert.deepEqual(listings().at(-1), { type: 'directory-selection', rootPath: '/sources', rootLabel: '', filePaths: ['/sources/rec/a.wav', '/sources/rec (2)/b.wav'], entry: true });
    assert.deepEqual(app.received.filter(message => message.type === 'analysis-update').at(-1)!.selectedFilePaths, ['/sources/rec/a.wav']);
    assert.ok(!app.workers[0].commands.some(command => command.cmd === 'clear'), 'opening a folder keeps the loaded tracks');
});

test('a dropped folder is walked through its entries and listed beside dropped files', async () => {
    const app = harness();
    const wav = (name: string) => ({ size: 100, name, lastModified: 1, arrayBuffer: async () => new ArrayBuffer(100) });
    const entry = (name: string) => ({ isDirectory: false, name, file: (done: (file: unknown) => void) => done(wav(name)) });
    const dir = (name: string, entries: unknown[]) => ({ isDirectory: true, name, createReader: () => {
        let read = false;
        return { readEntries: (done: (batch: unknown[]) => void) => { done(read ? [] : entries); read = true; } };
    } });
    const drop = app.windowListeners.get('drop') as unknown as (event: unknown) => void;
    drop({ preventDefault: () => undefined, dataTransfer: {
        types: ['Files'],
        items: [{ webkitGetAsEntry: () => dir('take', [entry('c.wav'), entry('notes.txt'), dir('sub', [entry('d.WAV')])]) }, { webkitGetAsEntry: () => entry('loose.wav') }],
        files: [{ name: 'take' }, wav('loose.wav')],
    } });
    await flush(); await flush(); await flush();
    assert.deepEqual(app.received.filter(message => message.type === 'directory-selection').at(-1)!.filePaths,
        ['/sources/take/c.wav', '/sources/take/sub/d.WAV', '/sources/loose.wav']);
    assert.deepEqual(app.received.filter(message => message.type === 'analysis-update').at(-1)!.selectedFilePaths, ['/sources/loose.wav']);
});

test('a WAV export goes to the file picked, and one that fails leaves none (#1476)', async () => {
    const download = harness();
    assert.match(download.browser.__APP_STRINGS__.btnExportWavTitle, /Up to 32 MiB in this browser/, 'Rule: a browser that cannot write to a file says its limit where the export is offered. Fix: staticHost.ts strings');
    const app = harness();
    await app.load();
    const done: string[] = [];
    (app.browser as unknown as Record<string, unknown>).showSaveFilePicker = async () => ({
        name: 'picked.wav', getFile: async () => ({ size: 0 }), remove: async () => { done.push('remove'); },
        createWritable: async () => ({ write: async () => { done.push('write'); }, truncate: async () => undefined, close: async () => { done.push('close'); }, abort: async () => { done.push('abort'); } }),
    });
    const worker = app.workers[0], parts = () => worker.commands.filter(command => command.cmd === 'export-part');
    const part = { writes: [{ position: 0, length: 3 }], bytes: new Uint8Array(3), sampleRate: 8000, startSeconds: 0.1, durationSeconds: 0.2 };
    const exporting = async (): Promise<void> => {
        app.host.postMessage({ type: 'export-wav-loop', filePaths: [app.sourcePath], startNorm: 0.2, endNorm: 0.5 });
        await flush();
        worker.reply(parts().at(-1)!, { ...part, share: 0.5, ended: false });
        await flush(); await flush();
    };
    await exporting();
    worker.reply(parts().at(-1)!, { ...part, share: 1, ended: true });
    await flush(); await flush();
    assert.deepEqual(done, ['write', 'write', 'close']);
    assert.equal(app.status, app.browser.__APP_STRINGS__.browserExported);
    assert.ok(!worker.commands.some(command => command.cmd === 'export-plan' || command.cmd === 'export-wav-loop'), 'nothing is made whole');
    done.length = 0;
    await exporting();
    worker.reply(parts().at(-1)!, {}, 'the file changed');
    await flush(); await flush();
    assert.deepEqual(done, ['write', 'abort', 'remove'], 'Rule: a failed export leaves no file. Fix: comparisonSessionController.ts exportWav, staticWavFile.ts abandon');
    assert.match(app.status, /the file changed/);
    assert.equal(worker.commands.at(-1)!.cmd, 'export-end');
    (app.browser as unknown as Record<string, unknown>).showSaveFilePicker = async () => { throw Object.assign(new Error('sub frame'), { name: 'SecurityError' }); };
    app.host.postMessage({ type: 'export-wav-loop', filePaths: [app.sourcePath], startNorm: 0.2, endNorm: 0.5 });
    await flush();
    assert.match(app.status, /downloading the regions instead, up to 32 MiB/);
    assert.equal(worker.commands.at(-1)!.cmd, 'export-wav-loop');
});

test('Open Folder walks the File System Access picker and ignores a cancelled pick', async () => {
    const app = harness();
    const openFolder = { onclick: () => app.host.postMessage({ type: 'select-target', targetKind: 'directory' }) };
    const file = (name: string) => ({ kind: 'file', name, getFile: async () => ({ size: 100, name, arrayBuffer: async () => new ArrayBuffer(100) }) });
    const dir = (name: string, entries: unknown[]) => ({ kind: 'directory', name, values: async function* () { yield* entries; } });
    const status = app.status;
    (app.browser as unknown as Record<string, unknown>).showDirectoryPicker = async () => { throw Object.assign(new Error('cancelled'), { name: 'AbortError' }); };
    openFolder.onclick();
    await flush();
    assert.equal(app.status, status);
    assert.equal(app.received.some(message => message.type === 'directory-selection'), false);

    const folderBlob = { size: 100, name: 'b.wav', arrayBuffer: async () => new ArrayBuffer(100) };
    const folderFile = { kind: 'file', name: 'b.wav', getFile: async () => folderBlob };
    (app.browser as unknown as Record<string, unknown>).showDirectoryPicker = async () => dir('rec', [folderFile, file('notes.txt'), dir('day2', [file('a.WAV')])]);
    openFolder.onclick();
    await flush(); await flush();
    assert.deepEqual(app.received.find(message => message.type === 'directory-selection'),
        { type: 'directory-selection', rootPath: '/sources/rec', rootLabel: 'rec', filePaths: ['/sources/rec/b.wav', '/sources/rec/day2/a.WAV'], entry: true });

    // Picking a file of the opened folder adds it as its own top-level entry and leaves the folder's entry unchecked.
    app.picker.files = [folderBlob];
    app.picker.onchange!();
    await flush(); await flush();
    assert.deepEqual(app.received.filter(message => message.type === 'directory-selection').at(-1),
        { type: 'directory-selection', rootPath: '/sources', rootLabel: '', filePaths: ['/sources/rec/b.wav', '/sources/rec/day2/a.WAV', '/sources/b.wav'] });
    assert.deepEqual(app.received.filter(message => message.type === 'analysis-update').at(-1)!.selectedFilePaths, ['/sources/b.wav']);

    // A folder still being walked when Clear empties the list is not listed afterwards.
    let release!: () => void;
    const walking = new Promise<void>(resolve => { release = resolve; });
    (app.browser as unknown as Record<string, unknown>).showDirectoryPicker = async () => ({ kind: 'directory', name: 'slow', values: async function* () { await walking; yield file('c.wav'); } });
    openFolder.onclick();
    await flush();
    app.clear(true);
    await flush();
    release();
    await flush(); await flush();
    assert.deepEqual(app.received.filter(message => message.type === 'directory-selection').at(-1)!.filePaths, []);
});

test('every format wandas reads is offered and keeps its extension when listed', async () => {
    const app = harness();
    const file = (name: string) => ({ size: 100, name, lastModified: 1, arrayBuffer: async () => new ArrayBuffer(100) });
    assert.equal(app.picker.accept, '.wav,.flac,.ogg,.oga,.opus,.mp3,.aiff,.aif,.au,.snd,.caf,.rf64,.w64,.csv,.wdf');
    app.picker.files = [file('take.FLAC'), file('accel.csv'), file('take.flac'), file('saved.wdf'), file('clip.m4a')];
    app.picker.onchange!();
    await flush(); await flush();
    assert.deepEqual(app.received.filter(message => message.type === 'directory-selection').at(-1)!.filePaths,
        ['/sources/take.FLAC', '/sources/accel.csv', '/sources/take.flac', '/sources/saved.wdf']);
});

test('picked files are listed in the tree under their own names and load checked; a name taken twice gets a suffix', async () => {
    const app = harness();
    const wav = (name: string, lastModified = 1) => ({ size: 100, name, lastModified, arrayBuffer: async () => new ArrayBuffer(100) });
    app.picker.files = [wav('a.wav'), wav('notes.txt')];
    app.picker.onchange!();
    await flush(); await flush();
    app.picker.files = [wav('a.wav', 2)];
    app.picker.onchange!();
    await flush(); await flush();
    assert.deepEqual(app.received.filter(message => message.type === 'directory-selection').at(-1),
        { type: 'directory-selection', rootPath: '/sources', rootLabel: '', filePaths: ['/sources/a.wav', '/sources/a (2).wav'] });
    const lastUpdate = app.received.filter(message => message.type === 'analysis-update').at(-1)!;
    assert.deepEqual(lastUpdate.selectedFilePaths, ['/sources/a.wav', '/sources/a (2).wav']);
    assert.deepEqual((lastUpdate.results as Array<{ fileName: string }>).map(result => result.fileName), ['a.wav', 'a.wav']);

    app.picker.files = [wav('notes.txt')];
    app.picker.onchange!();
    assert.equal(app.status, app.browser.__APP_STRINGS__.browserDropNoWav);

    // After unchecking every file, picking the same file again checks its existing entry instead of listing a copy.
    app.clear();
    await flush(); await flush();
    app.picker.files = [wav('a.wav')];
    app.picker.onchange!();
    await flush(); await flush();
    assert.deepEqual(app.received.filter(message => message.type === 'directory-selection').at(-1)!.filePaths, ['/sources/a.wav', '/sources/a (2).wav']);
    assert.deepEqual(app.received.filter(message => message.type === 'analysis-update').at(-1)!.selectedFilePaths, ['/sources/a.wav']);

    // A file that is already loaded gets a second entry, so it can be compared with itself.
    app.picker.files = [wav('a.wav')];
    app.picker.onchange!();
    await flush(); await flush();
    assert.deepEqual(app.received.filter(message => message.type === 'analysis-update').at(-1)!.selectedFilePaths, ['/sources/a.wav', '/sources/a (3).wav']);

    // The panel's Clear empties the list, so the next pick starts it again without a suffix.
    app.clear(true);
    await flush(); await flush();
    assert.deepEqual(app.received.filter(message => message.type === 'directory-selection').at(-1),
        { type: 'directory-selection', rootPath: '/sources', rootLabel: '', filePaths: [] });
    assert.equal(app.status, app.browser.__APP_STRINGS__.browserCleared);
    app.picker.files = [wav('a.wav', 2)];
    app.picker.onchange!();
    await flush(); await flush();
    assert.deepEqual(app.received.filter(message => message.type === 'directory-selection').at(-1)!.filePaths, ['/sources/a.wav']);
});

test('opening a folder asks for its Recipe and its stored session only: no file is loaded and nothing is scanned', { timeout: SETTLE_LIMIT_MS }, async () => {
    const app = harness();
    const recipe = { schema: 'wandas.recipe', version: 2, inputs: [{ id: 'input-0', name: 'signal', kind: 'frame' }], nodes: [], output: 'input-0' };
    app.served['./recipes/entry-scan.recipe.json'] = recipe;
    const folderPicker = app.elements.find(element => element.tag === 'input' && 'webkitdirectory' in element.attributes)!;
    const file = (path: string, text = '') => ({ size: 4, name: path.split('/').pop()!, webkitRelativePath: path, arrayBuffer: async () => new TextEncoder().encode(text || 'RIFF').buffer });
    folderPicker.files = [file('rec/a.wav'), file('rec/b.wav'), file('rec/motor.csv', '﻿sample_id,audio_file,line\nS1,a.wav,L1\nS2,b.wav,L2\n')];
    folderPicker.onchange!();
    assert.equal(app.received.find(message => message.type === 'directory-selection')!.entry, true);
    const opened = async (requestId: string): Promise<Record<string, unknown>> => {
        app.host.postMessage({ type: 'entry-open', requestId, rootPath: '/sources/rec' });
        await settle(() => app.received.some(message => message.type === 'entry-conditions' && message.requestId === requestId), app.workers);
        return app.received.find(message => message.type === 'entry-conditions' && message.requestId === requestId)!;
    };
    const first = await opened('o1');
    // A CSV in the folder is not read as conditions (the user picks one on the table).
    assert.deepEqual(first, { type: 'entry-conditions', requestId: 'o1', table: null, recipe });
    const commands = app.workers.flatMap(worker => worker.commands.map(command => String(command.cmd)));
    assert.deepEqual(commands.filter(cmd => ['load', 'scan', 'analyze', 'figure-draw'].includes(cmd)), [], 'opening a folder reads no file and computes nothing');

    app.host.postMessage({ type: 'entry-save-session', rootPath: '/sources/rec', session: { version: 1, value: 'none' }, csv: { name: 'm.csv', text: 'a' } });
    // The CSV is written last: wait for it. Without IndexedDB (here) the folder's session falls back to localStorage,
    // under the folder's own key: its name, and its file count and a tag of its first files' names, sizes and times.
    await settle(() => [...app.storage.keys()].some(key => key.startsWith('awa.sessionCsv.v1:/sources/rec#3:')));
    const stored = (prefix: string): string => app.storage.get([...app.storage.keys()].find(key => key.startsWith(prefix))!)!;
    assert.deepEqual(JSON.parse(stored('awa.session.v1:/sources/rec#3:')), { version: 1, value: 'none' });
    assert.deepEqual(JSON.parse(stored('awa.sessionCsv.v1:/sources/rec#3:')), { name: 'm.csv', text: 'a' });
    const again = await opened('o2');
    assert.deepEqual(again.session, { version: 1, value: 'none' }, 'the folder opened again gets its session back');
    assert.deepEqual(again.csv, { name: 'm.csv', text: 'a' });
    app.host.setState({ entrySlots: [null, '/sources/rec/a.wav', null, null] });
    assert.deepEqual(harness(app.storage).host.getState()?.entrySlots, [null, '/sources/rec/a.wav', null, null]);
});

test('a report folder downloads as one zip named after the folder', async () => {
    const app = harness();
    const downloads: string[] = [];
    const anchors = app.elements.length;
    app.host.postMessage({ type: 'save-report-folder', requestId: 'save-file-1', folder: 'entry-scan_20261022-070509', files: [{ name: 'report.csv', text: 'a,b\r\n' }, { name: 'base.png', base64: 'iVBORw0KGgo=' }] });
    await flush();
    for (const element of app.elements.slice(anchors)) if (element.tag === 'a') downloads.push((element as unknown as { download: string }).download);
    assert.deepEqual(downloads, ['entry-scan_20261022-070509.zip']);
});

/** A folder of three recordings, opened for the comparison: its scans and figure requests go to the one Worker. */
function comparisonFolder() {
    const app = harness();
    app.served['./recipes/entry-scan.recipe.json'] = { schema: 'wandas.recipe', version: 2, inputs: [{ id: 'input-0', name: 'signal', kind: 'frame' }], nodes: [], output: 'input-0' };
    const folderPicker = app.elements.find(element => element.tag === 'input' && 'webkitdirectory' in element.attributes)!;
    const file = (path: string) => ({ size: 4, name: path.split('/').pop()!, webkitRelativePath: path, arrayBuffer: async () => new TextEncoder().encode('RIFF').buffer });
    folderPicker.files = [file('rec/a.wav'), file('rec/b.wav'), file('rec/c.wav')];
    folderPicker.onchange!();
    const worker = () => app.workers.at(-1)!;
    const commands = () => worker().commands.filter(command => command.cmd === 'scan' || command.cmd === 'figure-draw');
    const scanOf = (name: string) => commands().find(command => command.cmd === 'scan' && String(command.filePath).endsWith(name));
    const draw = (requestId: string) => app.host.postMessage({ type: 'figure-request', requestId, command: 'figure-draw', payload: { figureId: 'f', requestNumber: 1 } });
    const scan = (requestId: string, names: string[]) => app.host.postMessage({ type: 'compare-scan', requestId, stage: 'input-0', filePaths: names.map(name => `/sources/rec/${name}`) });
    return { app, worker, commands, scanOf, draw, scan };
}

test('a figure request goes ahead of the scans still waiting for the Worker, never of the one running', { timeout: SETTLE_LIMIT_MS }, async () => {
    const { worker, commands, scanOf, draw, scan } = comparisonFolder();
    scan('track-stage-1', ['a.wav']);
    await settle(() => !!scanOf('a.wav'));
    // Another asker's scan waits behind a.wav's; then the comparison's Figure asks for a picture.
    scan('entry-hold-1', ['c.wav']);
    for (let turn = 0; turn < 20; turn++) await flush();
    draw('figure-1');
    for (let turn = 0; turn < 20; turn++) await flush();
    assert.deepEqual(commands().map(command => command.cmd), ['scan'], 'the scan running is not interrupted');
    worker().reply(scanOf('a.wav')!);
    await settle(() => commands().length >= 2);
    assert.deepEqual(commands().map(command => command.cmd), ['scan', 'figure-draw'], 'the picture is drawn before c.wav is scanned');
});

test('after a long scan the next file waits a moment, so the draw its answer asks for comes first (Web: a comparison is drawn as its files come in)', { timeout: SETTLE_LIMIT_MS }, async () => {
    const { app, worker, commands, scanOf, draw, scan } = comparisonFolder();
    scan('track-stage-1', ['a.wav', 'b.wav']);
    await settle(() => !!scanOf('a.wav'));
    // a.wav's scan is a long one.
    await new Promise(resolve => setTimeout(resolve, LONG_TASK_MS + 50));
    worker().reply(scanOf('a.wav')!);
    await settle(() => app.received.some(message => message.type === 'compare-scan-result'));
    // The comparison draws what is in (a few frames later in the page).
    await new Promise(resolve => setTimeout(resolve, AFTER_LONG_TASK_MS / 3));
    draw('figure-1');
    await settle(() => commands().some(command => command.cmd === 'figure-draw'));
    worker().reply(commands().find(command => command.cmd === 'figure-draw')!);
    await settle(() => !!scanOf('b.wav'));
    assert.deepEqual(commands().map(command => command.cmd), ['scan', 'figure-draw', 'scan'], 'a.wav is drawn before b.wav is computed');
});

test('after a short scan the next file does not wait', { timeout: SETTLE_LIMIT_MS }, async () => {
    const { worker, scanOf, scan } = comparisonFolder();
    scan('track-stage-1', ['a.wav', 'b.wav']);
    await settle(() => !!scanOf('a.wav'));
    worker().reply(scanOf('a.wav')!);
    const replied = Date.now();
    await settle(() => !!scanOf('b.wav'));
    assert.ok(Date.now() - replied < AFTER_LONG_TASK_MS, 'b.wav is asked for at once');
});

/** A tile's answer as tile_answers.py gives it (keys of the kept picture, no value). */
const tileAnswer = (filePath: string) => ({
    filePath, channelIndex: 0, channelCount: 1, level: { unit: 'dBFS', ref: 1, label: 'dBFS' }, unit: 'dBFS', calibrated: false,
    image: 'tile-image:1', imageExtent: 'tile-image-extent:1', frequencyLowHz: 0, frequencyHighHz: 8000, sampleRateHz: 16000,
    durationSeconds: 10, windowSize: 1024, hopSize: 512, calibrationSignature: 'c', sourceVersion: 'v', stftSignature: 's',
});

test('Web tiles (#993): a listed recording is read into the Worker for its picture only, and the reply carries its sound', { timeout: SETTLE_LIMIT_MS }, async () => {
    const { app, worker } = comparisonFolder();
    const tileCommand = () => worker().commands.find(command => command.cmd === 'tile-answers');
    app.host.postMessage({ type: 'tile', requestId: 't1', file: '/sources/rec/b.wav', channel: 1, scale: 'log' });
    await settle(() => !!tileCommand());
    const asked = tileCommand()!;
    assert.equal(asked.filePath, '/sources/rec/b.wav');
    assert.equal(asked.channel, 1);
    assert.equal(asked.scale, 'log');
    assert.equal('storePath' in asked, false, 'nothing is kept on disk');
    worker().reply(asked, tileAnswer('/sources/rec/b.wav'));
    await settle(() => app.received.some(message => message.type === 'tile-result'));
    const reply = app.received.find(message => message.type === 'tile-result')!;
    assert.equal((reply.value as { image: string }).image, 'tile-image:1');
    assert.match(String(reply.audio), /^blob:fixture-/);
    await settle(() => worker().commands.some(command => command.cmd === 'unload'));
    assert.deepEqual(worker().commands.filter(command => ['load', 'tile-answers', 'unload'].includes(String(command.cmd))).map(command => command.cmd),
        ['load', 'tile-answers', 'unload'], 'the recording is let go once its picture is made');
    assert.equal(worker().loadedSources.size, 0);

    // The same recording asked again plays from the same address; the list cleared lets the address go.
    app.host.postMessage({ type: 'tile', requestId: 't2', file: '/sources/rec/b.wav', scale: 'log' });
    await settle(() => worker().commands.filter(command => command.cmd === 'tile-answers').length === 2);
    worker().reply(worker().commands.filter(command => command.cmd === 'tile-answers')[1], tileAnswer('/sources/rec/b.wav'));
    await settle(() => app.received.filter(message => message.type === 'tile-result').length === 2);
    assert.equal(app.received.filter(message => message.type === 'tile-result')[1].audio, reply.audio);
    app.clear(true);
    await settle(() => app.revoked.includes(String(reply.audio)));
});

test('Web tiles (#993): a recording the folder does not list has no tile, and its reply says why', { timeout: SETTLE_LIMIT_MS }, async () => {
    const { app, worker } = comparisonFolder();
    app.host.postMessage({ type: 'tile', requestId: 't1', file: '/sources/elsewhere.wav', scale: 'linear' });
    await settle(() => app.received.some(message => message.type === 'tile-result'));
    const reply = app.received.find(message => message.type === 'tile-result')!;
    assert.equal(reply.error, app.browser.__APP_STRINGS__.entrySourceGone);
    assert.equal('audio' in reply, false);
    assert.equal(worker().commands.some(command => command.cmd === 'load' || command.cmd === 'tile-answers'), false);
});

test('Web tiles (#993): a tile\'s picture waits behind the scans and loads that come after it', { timeout: SETTLE_LIMIT_MS }, async () => {
    const { app, worker, commands, scanOf, scan } = comparisonFolder();
    const order = () => worker().commands.filter(command => command.cmd === 'scan' || command.cmd === 'tile-answers')
        .map(command => `${String(command.cmd)} ${String(command.filePath).split('/').pop()}`);
    scan('track-stage-1', ['a.wav']);
    await settle(() => !!scanOf('a.wav'));
    // While a.wav's scan runs, a tile asks for b.wav's picture, then another scan comes.
    app.host.postMessage({ type: 'tile', requestId: 't1', file: '/sources/rec/b.wav', scale: 'linear' });
    for (let turn = 0; turn < 20; turn++) await flush();
    scan('entry-hold-1', ['c.wav']);
    for (let turn = 0; turn < 20; turn++) await flush();
    worker().reply(scanOf('a.wav')!);
    await settle(() => !!scanOf('c.wav'));
    worker().reply(scanOf('c.wav')!);
    await settle(() => order().length === 3);
    assert.deepEqual(order(), ['scan a.wav', 'scan c.wav', 'tile-answers b.wav']);
    assert.ok(commands().length >= 2);
});

test('Web tiles (#993): a track\'s tile plays from an address of its own, which taking the track off does not let go', { timeout: SETTLE_LIMIT_MS }, async () => {
    const { app, worker } = comparisonFolder();
    app.host.postMessage({ type: 'analyze-selected-files', requestId: 'r1', filePaths: ['/sources/rec/a.wav'] });
    await settle(() => (app.received.filter(message => message.type === 'analysis-update').at(-1)?.results as unknown[] | undefined)?.length === 1);
    const trackUrl = String((app.received.filter(message => message.type === 'analysis-update').at(-1)!.results as Array<{ audioSource: string }>)[0].audioSource);
    app.host.postMessage({ type: 'tile', requestId: 't1', file: '/sources/rec/a.wav', scale: 'linear' });
    await settle(() => worker().commands.some(command => command.cmd === 'tile-answers'));
    assert.equal(worker().commands.filter(command => command.cmd === 'load').length, 1, 'a track is read where it is, not loaded again');
    worker().reply(worker().commands.find(command => command.cmd === 'tile-answers')!, tileAnswer('/sources/rec/a.wav'));
    await settle(() => app.received.some(message => message.type === 'tile-result'));
    const audio = String(app.received.find(message => message.type === 'tile-result')!.audio);
    assert.notEqual(audio, trackUrl);
    // Every track taken off (not Clear): the track's address goes, the tile's stays with the listed file.
    app.host.postMessage({ type: 'analyze-selected-files', requestId: 'r2', filePaths: [] });
    await settle(() => app.revoked.includes(trackUrl));
    assert.equal(app.revoked.includes(audio), false);
});

test('Web tiles (#993): tiles waiting their turn still get their pictures after every track is taken off', { timeout: SETTLE_LIMIT_MS }, async () => {
    const { app, worker, scanOf, scan } = comparisonFolder();
    scan('track-stage-1', ['a.wav']);
    await settle(() => !!scanOf('a.wav'));
    app.host.postMessage({ type: 'tile', requestId: 't1', file: '/sources/rec/b.wav', scale: 'linear' });
    for (let turn = 0; turn < 20; turn++) await flush();
    app.host.postMessage({ type: 'analyze-selected-files', requestId: 'r2', filePaths: [] });
    await settle(() => worker().commands.some(command => command.cmd === 'tile-answers'), app.workers);
    worker().reply(worker().commands.find(command => command.cmd === 'tile-answers')!, tileAnswer('/sources/rec/b.wav'));
    // Its reply reaches the tile view: taking the tracks off leaves the list, whose tiles they are, as it was.
    await settle(() => app.received.some(message => message.type === 'tile-result'));
    const reply = app.received.find(message => message.type === 'tile-result')!;
    assert.equal(reply.error, undefined, 'the tile is not told its recording is gone');
    assert.equal((reply.value as { image: string }).image, 'tile-image:1');
});

test('Web tiles (#993): a track taken off is let go in the Worker before the tracks\' news, which a refused tile asks again on', { timeout: SETTLE_LIMIT_MS }, async () => {
    const { app, worker } = comparisonFolder();
    app.host.postMessage({ type: 'analyze-selected-files', requestId: 'r1', filePaths: ['/sources/rec/a.wav', '/sources/rec/b.wav'] });
    await settle(() => (app.received.filter(message => message.type === 'analysis-update').at(-1)?.results as unknown[] | undefined)?.length === 2);
    const unloadsAtNews: number[] = [];
    const push = app.received.push.bind(app.received);
    app.received.push = (...messages) => {
        for (const message of messages) if (message.type === 'analysis-update') unloadsAtNews.push(worker().commands.filter(command => command.cmd === 'unload').length);
        return push(...messages);
    };
    app.host.releaseSource!('/sources/rec/a.wav');
    await settle(() => unloadsAtNews.length > 0);
    assert.equal(unloadsAtNews[0], 1, 'Rule: the Worker lets the track go before the page hears the tracks changed (a tile asked then is judged on the memory freed). Fix: releaseSource (runtime/web/staticHost.ts).');
});

test('Web tiles (#993): a file read for a tile or a scan is loaded as passing, so it needs no track\'s place', { timeout: SETTLE_LIMIT_MS }, async () => {
    const { app, worker } = comparisonFolder();
    app.host.postMessage({ type: 'tile', requestId: 't1', file: '/sources/rec/b.wav', scale: 'linear' });
    await settle(() => worker().commands.some(command => command.cmd === 'load'));
    assert.equal(worker().commands.find(command => command.cmd === 'load')!.passing, true);
});

test('Web tiles (#993): a picture over the memory budget says so for good (not asked again every few seconds); another failure does not', { timeout: SETTLE_LIMIT_MS }, async () => {
    const { app, worker } = comparisonFolder();
    const answer = (kind: string): void => {
        const asked = worker().commands.find(command => command.cmd === 'tile-answers' && !answered.has(command))!;
        answered.add(asked);
        worker().onmessage({ data: { requestId: asked.requestId, error: { code: 'input-error', kind, message: kind === 'out-of-memory' ? 'STFT exceeds prototype estimated memory budget; lower the overlap' : 'b.wav has no channel 3' } } });
    };
    const answered = new Set<Record<string, unknown>>();
    const replyTo = (requestId: string) => app.received.find(message => message.type === 'tile-result' && message.requestId === requestId);
    app.host.postMessage({ type: 'tile', requestId: 't1', file: '/sources/rec/b.wav', scale: 'linear' });
    await settle(() => worker().commands.some(command => command.cmd === 'tile-answers'));
    answer('out-of-memory');
    await settle(() => !!replyTo('t1'));
    assert.equal(replyTo('t1')!.lasting, true);
    app.host.postMessage({ type: 'tile', requestId: 't2', file: '/sources/rec/c.wav', channel: 2, scale: 'linear' });
    await settle(() => worker().commands.filter(command => command.cmd === 'tile-answers').length === 2);
    answer('invalid-input');
    await settle(() => !!replyTo('t2'));
    assert.equal('lasting' in replyTo('t2')!, false);
});
