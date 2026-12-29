import { strict as assert } from 'node:assert';
import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { test } from 'node:test';
import { createInterface } from 'node:readline';
import { PassThrough } from 'node:stream';
import { once, EventEmitter } from 'node:events';
import { Writable } from 'node:stream';
import { runInNewContext } from 'node:vm';
import { createRequire } from 'node:module';
import {
    backendStartupError,
    BackendStartupError,
    BackendStartupCancelledError,
    formatPythonImportTiming,
    processStdoutLine,
    StderrLineSplitter,
    type BackendStdoutHandlers,
    waitForBackendStartup,
    type BackendDiagnostic,
    type PendingRequest,
} from '../extension/backendIpc';
import {
    BackendKilledError,
    BackendProtocolError,
    BackendRequestError,
    BACKEND_ERROR_CODES,
    isBackendCommand,
    isJsonObject,
    parseBackendResult,
    rejectPendingRequests,
    type BackendCommand,
    type BackendNotification,
} from '../shared/protocol/backendProtocol';

function loadValidResponseFixtures(): Array<{
    command: BackendCommand;
    response: { [key: string]: unknown };
}> {
    const fixturePath = path.resolve(process.cwd(), 'src/test/fixtures/backendProtocol.json');
    const parsed: unknown = JSON.parse(readFileSync(fixturePath, 'utf8'));
    if (!isJsonObject(parsed) || !Array.isArray(parsed['validResponses'])) {
        throw new Error('Invalid backend protocol fixture file');
    }
    return parsed['validResponses'].map((entry) => {
        if (!isJsonObject(entry) || !isBackendCommand(entry['command']) || !isJsonObject(entry['response'])) {
            throw new Error('Invalid backend response fixture');
        }
        return { command: entry['command'], response: entry['response'] };
    });
}

test('error codes match the shared protocol fixture', () => {
    const fixture = JSON.parse(readFileSync(path.resolve(process.cwd(), 'src/test/fixtures/backendProtocol.json'), 'utf8')) as { errorCodes: string[] };
    assert.deepEqual([...BACKEND_ERROR_CODES], fixture.errorCodes);
});

/** A cursor read as the lazy sample request of these tests (any command a newer one may cancel). */
const CURSOR = { cursorNorm: 0.5, scale: 'log' as const, sourceVersion: undefined };

function makePending(
    command: BackendCommand,
    resolved: unknown[],
    rejected: Error[],
): PendingRequest {
    return {
        command,
        complete: (response) => { resolved.push(parseBackendResult(command, response)); },
        reject: (error) => { rejected.push(error); },
    };
}

test('StderrLineSplitter keeps a lone carriage return inside the line', () => {
    const lines = new StderrLineSplitter();
    assert.deepEqual(lines.push('progress 10%\rprogress 90%\r[perf] phase=x ms=1\n'), ['progress 10%\rprogress 90%\r[perf] phase=x ms=1']);
});

test('StderrLineSplitter joins chunks, strips CRLF and returns the unterminated tail on flush', () => {
    const lines = new StderrLineSplitter();
    assert.deepEqual(lines.push('[perf] pha'), []);
    assert.deepEqual(lines.push('se=a ms=1\r\nTraceback'), ['[perf] phase=a ms=1']);
    assert.equal(lines.flush(), 'Traceback');
    assert.equal(lines.flush(), null);
});

test('backendStartupError includes stderr when Python exits before ready', () => {
    const error = backendStartupError(
        'Python backend exited before ready (code 1)',
        'Traceback\nModuleNotFoundError: No module named numpy\n',
    );

    assert.equal(
        error.message,
        'Python backend exited before ready (code 1): Traceback\nModuleNotFoundError: No module named numpy',
    );
    assert.ok(error instanceof BackendStartupError);
});

test('formatPythonImportTiming keeps only slow imports as structured milliseconds', () => {
    assert.equal(
        formatPythonImportTiming('import time:     23157 |   15918135 | wandas'),
        '[import] module=wandas self_ms=23.16 cumulative_ms=15918.14',
    );
    assert.equal(formatPythonImportTiming('import time:       100 |       9999 | small_module'), null);
    assert.equal(formatPythonImportTiming('import time: self [us] | cumulative | imported package'), null);
});

test('waitForBackendStartup lets cancellation interrupt a pending startup', async () => {
    let cancel: (() => void) | undefined;
    let resolveStartup: (() => void) | undefined;
    const startup = new Promise<void>((resolve) => { resolveStartup = resolve; });
    const waiting = waitForBackendStartup(startup, {
        isCancellationRequested: false,
        onCancellationRequested: (listener) => {
            cancel = listener;
            return { dispose: () => { cancel = undefined; } };
        },
    });

    cancel?.();

    await assert.rejects(waiting, BackendStartupCancelledError);
    resolveStartup?.();
});

test('heartbeat restart rejects requests owned by the killed backend before replacing it', () => {
    const source = readFileSync(
        path.resolve(process.cwd(), 'src/extension/pythonBackendServer.ts'),
        'utf8',
    );

    assert.match(
        source,
        /this\.stopWatchdog\(\);[\s\S]*this\.rejectAll\(error\);[\s\S]*child\?\.kill\(\);[\s\S]*this\.ensureRunning\(\)/u,
    );
});

function calibratedAnalyzeResponse(): { [key: string]: unknown } {
    const measurement = {
        calibrationStatus: 'calibrated',
        calibrationSource: 'manual',
        factor: 2,
        linearUnit: 'Pa',
        referenceValue: 2e-5,
        referenceUnit: 'Pa',
        levelUnit: 'dB SPL',
        levelReferenceLabel: 're 20 µPa',
    };
    const scale = {
        unit: 'dB SPL',
        axisLabel: 'Amplitude level [re 20 µPa]',
        referenceValue: 2e-5,
        referenceUnit: 'Pa',
        levelReferenceLabel: 're 20 µPa',
    };
    return {
        schemaVersion: 2,
        filePath: '/tmp/calibrated.wav',
        fileName: 'calibrated.wav',
        sampleRateHz: 48_000,
        durationSeconds: 1,
        channelCount: 1,
        sampleCount: 48_000,
        calibrationSignature: 'cal-v1',
        analysisRevision: 3,
        calibrationProfile: {
            schemaVersion: 1,
            channels: [{
                channelIndex: 0,
                expectedLabel: 'microphone',
                status: 'calibrated',
                source: 'manual',
                factor: 2,
                unit: 'Pa',
                referenceValue: 2e-5,
            }],
        },
        units: { amplitudeLevel: scale, spectrumLevel: scale, spectrogramLevel: scale },
        channels: [{
            label: 'microphone',
            unit: 'Pa',
            measurement,
            peakAbsolute: 0.2,
            peakLevelDb: 80,
            rawPeakFullScale: 0.1,
            fullScale: true,
            sourceUnit: 'FS',
            sourceLevelReferenceLabel: 'dBFS',
            clipping: 'none',
            clippingSampleCount: 0,
        }],
    };
}

function cloneRecord(value: { [key: string]: unknown }): { [key: string]: unknown } {
    return JSON.parse(JSON.stringify(value)) as { [key: string]: unknown };
}

test('parseBackendResult accepts a complete calibrated analysis response', () => {
    assert.doesNotThrow(() => parseBackendResult('analyze', calibratedAnalyzeResponse()));
});

test('parseBackendResult rejects malformed calibration analysis fields', () => {
    const mutations: Array<[string, (candidate: { [key: string]: unknown }) => void]> = [
        ['schema version', (candidate) => { candidate['schemaVersion'] = 1; }],
        ['analysis revision', (candidate) => { candidate['analysisRevision'] = -1; }],
        ['calibration signature', (candidate) => { candidate['calibrationSignature'] = 2; }],
        ['profile factor', (candidate) => {
            const profile = candidate['calibrationProfile'] as { channels: Array<{ factor: unknown }> };
            profile.channels[0].factor = 1e308;
        }],
        ['measurement source', (candidate) => {
            const channels = candidate['channels'] as Array<{ measurement: { calibrationSource: unknown } }>;
            channels[0].measurement.calibrationSource = 'unknown';
        }],
        ['measurement reference', (candidate) => {
            const channels = candidate['channels'] as Array<{ measurement: { referenceValue: unknown } }>;
            channels[0].measurement.referenceValue = 0;
        }],
        ['peak level', (candidate) => {
            const channels = candidate['channels'] as Array<{ peakLevelDb: unknown }>;
            channels[0].peakLevelDb = '80';
        }],
        ['clipping state', (candidate) => {
            const channels = candidate['channels'] as Array<{ clipping: unknown }>;
            channels[0].clipping = 'yes';
        }],
        ['shared unit metadata', (candidate) => {
            const units = candidate['units'] as { amplitudeLevel: { referenceValue: unknown } };
            units.amplitudeLevel.referenceValue = '2e-5';
        }],
    ];

    for (const [label, mutate] of mutations) {
        const candidate = cloneRecord(calibratedAnalyzeResponse());
        mutate(candidate);
        assert.throws(() => parseBackendResult('analyze', candidate), BackendProtocolError, label);
    }
});

test('parseBackendResult takes a recording status with or without the per-channel peaks (#1025)', () => {
    // The meter's per-channel bars are optional: a status that has only the loudest channel still keeps the clock
    // and meter going (panelCapture falls back to one bar).
    assert.doesNotThrow(() => parseBackendResult('record-status', { frames: 4800, channels: 2, peakDbfs: -6.0206 }));
    assert.doesNotThrow(() => parseBackendResult('record-status', { frames: 4800, channels: 8, peakDbfs: -6, channelPeaksDbfs: [-6.0206, null, -12.5, -12, -12, -12, -12, -12] }));
    assert.throws(() => parseBackendResult('record-status', { frames: 4800, channels: 9, peakDbfs: -6 }), BackendProtocolError);
});

test('parseBackendResult validates calibration identity on lazy results', () => {
    const kept = loadValidResponseFixtures().find(fixture => fixture.command === 'cursor-answers')!.response;
    assert.throws(() => parseBackendResult('cursor-answers', { ...kept, calibrationSignature: 1 }), BackendProtocolError);
    assert.throws(() => parseBackendResult('cursor-answers', { ...kept, analysisRevision: -1 }), BackendProtocolError);
    assert.throws(() => parseBackendResult('cursor-answers', {
        filePath: '/tmp/calibrated.wav',
        channels: [{ channelIndex: 0, level: { unit: 'Pa', ref: 0, label: 'dB' }, key: 7 }],
        windowStartNorm: 0.4,
        windowEndNorm: 0.6,
        window: 'hann',
    }), BackendProtocolError);
});

function feedStdoutChunk(
    buffer: { input?: PassThrough },
    chunk: string,
    pending: Map<string, PendingRequest>,
    handlers: BackendStdoutHandlers = {},
): void {
    if (!buffer.input) {
        buffer.input = new PassThrough();
        const reader = createInterface({ input: buffer.input, crlfDelay: Infinity });
        reader.on('line', line => { processStdoutLine(line, pending, handlers); });
    }
    buffer.input.write(chunk);
    if (chunk.endsWith('\n')) { buffer.input.end(); }
}

test('feedStdoutChunk validates and resolves every command response', () => {
    for (const { command, response } of loadValidResponseFixtures()) {
        const pending = new Map<string, PendingRequest>();
        const resolved: unknown[] = [];
        const rejected: Error[] = [];
        pending.set(command, makePending(command, resolved, rejected));

        feedStdoutChunk({}, `${JSON.stringify(response)}\n`, pending);

        assert.equal(resolved.length, 1, command);
        assert.equal(rejected.length, 0, command);
        assert.equal(pending.size, 0, command);
    }
});

test('feedStdoutChunk buffers partial lines and handles multiple responses', () => {
    const pending = new Map<string, PendingRequest>();
    const resolved: unknown[] = [];
    const rejected: Error[] = [];
    pending.set('r1', makePending('region-peak', resolved, rejected));
    pending.set('r2', makePending('export-wav-loop', resolved, rejected));
    const buffer: { input?: PassThrough } = {};

    feedStdoutChunk(buffer, '{"requestId":"r1",', pending);
    assert.equal(resolved.length, 0);
    feedStdoutChunk(
        buffer,
        '"peak":0.5}\n{"requestId":"r2","wavBase64":"UklGRg==","sampleRate":16000,"startSeconds":0,"durationSeconds":1}\n',
        pending,
    );

    assert.equal(resolved.length, 2);
    assert.equal(rejected.length, 0);
    assert.equal(pending.size, 0);
});

test('feedStdoutChunk rejects an error response and removes the pending request', () => {
    const pending = new Map<string, PendingRequest>();
    const resolved: unknown[] = [];
    const rejected: Error[] = [];
    pending.set('r1', makePending('analyze', resolved, rejected));

    feedStdoutChunk({}, '{"requestId":"r1","error":{"code":"stale-calibration","kind":"invalid-input","message":"boom"}}\n', pending);

    assert.equal(resolved.length, 0);
    assert.ok(rejected[0] instanceof BackendRequestError);
    assert.equal(rejected[0].code, 'stale-calibration');
    assert.equal(rejected[0]?.message, 'boom');
    assert.equal(pending.size, 0);
});

test('feedStdoutChunk diagnoses malformed JSON', () => {
    const diagnostics: BackendDiagnostic[] = [];

    feedStdoutChunk(
        {},
        'not json\n',
        new Map(),
        { onDiagnostic: (diagnostic) => { diagnostics.push(diagnostic); } },
    );

    assert.equal(diagnostics[0]?.kind, 'malformed-json');
});

test('feedStdoutChunk handles ready and heartbeat as typed notifications', () => {
    const notifications: BackendNotification[] = [];

    feedStdoutChunk(
        {},
        '{"type":"ready"}\n{"type":"heartbeat","ts":1234567890}\n',
        new Map(),
        { onNotification: (notification) => { notifications.push(notification); } },
    );

    assert.deepEqual(notifications, [
        { type: 'ready' },
        { type: 'heartbeat', ts: 1234567890 },
    ]);
});

test('feedStdoutChunk diagnoses unknown notifications', () => {
    const diagnostics: BackendDiagnostic[] = [];

    feedStdoutChunk(
        {},
        '{"type":"mystery","value":1}\n',
        new Map(),
        { onDiagnostic: (diagnostic) => { diagnostics.push(diagnostic); } },
    );

    assert.equal(diagnostics[0]?.kind, 'unknown-notification');
});

test('feedStdoutChunk diagnoses orphan responses', () => {
    const diagnostics: BackendDiagnostic[] = [];

    feedStdoutChunk(
        {},
        '{"requestId":"missing","startNorm":0,"endNorm":1,"channels":[]}\n',
        new Map(),
        { onDiagnostic: (diagnostic) => { diagnostics.push(diagnostic); } },
    );

    assert.equal(diagnostics[0]?.kind, 'orphan-response');
    assert.equal(diagnostics[0]?.requestId, 'missing');
});

test('feedStdoutChunk rejects a wrong-command result without leaking pending state', () => {
    const pending = new Map<string, PendingRequest>();
    const resolved: unknown[] = [];
    const rejected: Error[] = [];
    const diagnostics: BackendDiagnostic[] = [];
    pending.set('r1', makePending('region-peak', resolved, rejected));

    feedStdoutChunk(
        {},
        '{"requestId":"r1","wavBase64":"UklGRg==","sampleRate":16000,"startSeconds":0,"durationSeconds":1}\n',
        pending,
        { onDiagnostic: (diagnostic) => { diagnostics.push(diagnostic); } },
    );

    assert.equal(resolved.length, 0);
    assert.ok(rejected[0] instanceof BackendProtocolError);
    assert.equal(diagnostics[0]?.kind, 'protocol-validation-error');
    assert.equal(pending.size, 0);
});

test('feedStdoutChunk rejects non-finite numeric fields', () => {
    const pending = new Map<string, PendingRequest>();
    const resolved: unknown[] = [];
    const rejected: Error[] = [];
    pending.set('r1', makePending('region-peak', resolved, rejected));

    feedStdoutChunk(
        {},
        '{"requestId":"r1","peak":1e999}\n',
        pending,
    );

    assert.equal(resolved.length, 0);
    assert.ok(rejected[0] instanceof BackendProtocolError);
    assert.equal(pending.size, 0);
});

test('feedStdoutChunk rejects malformed error envelopes', () => {
    const pending = new Map<string, PendingRequest>();
    const resolved: unknown[] = [];
    const rejected: Error[] = [];
    pending.set('r1', makePending('analyze', resolved, rejected));

    pending.set('r2', makePending('analyze', resolved, rejected));
    pending.set('r3', makePending('analyze', resolved, rejected));

    feedStdoutChunk(
        {},
        '{"requestId":"r1","error":{"message":"boom"}}\n{"requestId":"r2","error":"boom"}\n'
            + '{"requestId":"r3","error":{"code":"unknown-code","message":"boom"}}\n',
        pending,
    );

    assert.equal(resolved.length, 0);
    assert.equal(rejected.length, 3);
    assert.ok(rejected.every(error => error instanceof BackendProtocolError));
    assert.equal(pending.size, 0);
});

test('rejectPendingRequests rejects and clears every request on backend exit or restart', () => {
    const pending = new Map<string, PendingRequest>();
    const resolved: unknown[] = [];
    const rejected: Error[] = [];
    pending.set('r1', makePending('analyze', resolved, rejected));
    pending.set('r2', makePending('region-peak', resolved, rejected));
    const error = new Error('backend exited');

    rejectPendingRequests(pending, error);

    assert.deepEqual(rejected, [error, error]);
    assert.equal(pending.size, 0);
});

test('shared reply correlation consumes a request once and isolates completion failures', async () => {
    const { settleBackendRequest, rejectPendingRequests } = await import('../shared/protocol/backendProtocol');
    const completed: unknown[] = [], rejected: Error[] = [];
    const pending = new Map<string, import('../shared/protocol/backendProtocol').PendingBackendRequest<Record<string, unknown>>>();
    pending.set('r', { command: 'analyze', complete: value => { completed.push(value); }, reject: error => { rejected.push(error); } });
    assert.equal(settleBackendRequest(pending, 'r', { ok: true }), undefined);
    assert.equal(settleBackendRequest(pending, 'r', { late: true })?.kind, 'orphan-response');
    assert.deepEqual(completed, [{ ok: true }]);
    pending.set('bad', { command: 'region-peak', complete: () => { throw new Error('bad shape'); }, reject: error => { rejected.push(error); } });
    assert.equal(settleBackendRequest(pending, 'bad', {})?.kind, 'protocol-validation-error');
    assert.equal(pending.size, 0);
    pending.set('cancelled', { command: 'region-peak', complete: () => assert.fail('cancelled request must not complete'), reject: error => { rejected.push(error); } });
    rejectPendingRequests(pending, new Error('cancelled'));
    assert.equal(pending.size, 0);
    assert.equal(rejected.length, 2);
});

test('error replies with fields beside the error are protocol errors', () => {
    const rejected: Error[] = [];
    const diagnostics: BackendDiagnostic[] = [];
    const pending = new Map<string, PendingRequest>([['r1', makePending('analyze', [], rejected)]]);
    processStdoutLine('{"requestId":"r1","error":{"code":"input-error","kind":"invalid-input","message":"m"},"unexpected":1}', pending, { onDiagnostic: diagnostic => { diagnostics.push(diagnostic); } });
    assert.deepEqual(diagnostics.map(diagnostic => diagnostic.kind), ['protocol-validation-error']);
    assert.match(rejected[0]?.message ?? '', /Invalid error response for analyze/);
});

test('typed replies that name a pending request settle as protocol errors', () => {
    const rejected: Error[] = [];
    const diagnostics: BackendDiagnostic[] = [];
    const pending = new Map<string, PendingRequest>([['r1', makePending('analyze', [], rejected)]]);
    processStdoutLine('{"requestId":"r1","type":"bogus"}', pending, { onDiagnostic: diagnostic => { diagnostics.push(diagnostic); } });
    assert.equal(pending.size, 0, 'the request must not hang');
    assert.deepEqual(diagnostics.map(diagnostic => diagnostic.kind), ['protocol-validation-error']);
    processStdoutLine('{"requestId":"r9","type":"bogus"}', pending, { onDiagnostic: diagnostic => { diagnostics.push(diagnostic); } });
    assert.equal(diagnostics.at(-1)?.kind, 'unknown-notification');
});


test('readline preserves split UTF-8, CRLF and a final response without newline', async () => {
    const input = new PassThrough();
    const reader = createInterface({ input, crlfDelay: Infinity });
    const closed = once(reader, 'close');
    const rejected: Error[] = [];
    const pending = new Map<string, PendingRequest>([
        ['r1', makePending('analyze', [], rejected)],
        ['r2', makePending('analyze', [], rejected)],
    ]);
    reader.on('line', line => { processStdoutLine(line, pending); });
    const bytes = Buffer.from('{"requestId":"r1","error":{"code":"input-error","kind":"invalid-input","message":"校正"}}\r\n{"requestId":"r2","error":{"code":"input-error","kind":"invalid-input","message":"終了"}}');
    for (const byte of bytes) { input.write(Buffer.from([byte])); }
    input.end();
    await closed;
    assert.deepEqual(rejected.map(error => error.message), ['校正', '終了']);
    assert.equal(pending.size, 0);
});

for (const fails of [false, true]) {
    test(`startup ${fails ? 'failure' : 'success'} disposes its cancellation listener`, async () => {
        let disposals = 0;
        const startup = fails ? Promise.reject(new Error('startup failed')) : Promise.resolve();
        const waiting = waitForBackendStartup(startup, {
            isCancellationRequested: false,
            onCancellationRequested: () => ({ dispose: () => { disposals++; } }),
        });
        if (fails) { await assert.rejects(waiting, /startup failed/); }
        else { await waiting; }
        assert.equal(disposals, 1);
    });
}


interface HarnessOptions {
    events?: import('../extension/pythonBackendServer').BackendServerEvents;
    timeoutsMs?: Partial<Record<BackendCommand, number>>;
    /** The interpreter the server is given (PythonEnvironment.backendInvocation); python3 by default. */
    python?: import('../extension/pythonInterpreter').PythonInvocation;
    /** Collects each spawn's program and arguments. */
    spawned?: Array<{ command: string; args: readonly string[] }>;
}

function recipeRestartHarness(
    preflight: boolean,
    failRestart = false,
    startup?: (child: { exit(code: number | null, signal: string | null, lateStderr?: string): void }) => void,
    options: HarnessOptions = {},
) {
    const fixtures = loadValidResponseFixtures();
    const children: ControlledChild[] = [];
    class ControlledChild extends EventEmitter {
        killed = false;
        stdout = new PassThrough();
        stderr = new PassThrough();
        commands: Array<{ cmd: BackendCommand; requestId: string; filePath?: string; requestIds?: string[] }> = [];
        stdin = new Writable({ write: (chunk, _encoding, done) => {
            this.commands.push(JSON.parse(String(chunk))); done();
        } });
        kill(): void {
            this.killed = true;
            queueMicrotask(() => this.exit(null, 'SIGTERM'));
        }
        exit(code: number | null, signal: string | null, lateStderr = ''): void {
            this.emit('exit', code, signal);
            this.stderr.end(lateStderr);
            this.stdout.end();
            this.stderr.once('close', () => this.emit('close', code, signal));
        }
        reply(command: typeof this.commands[number]): void {
            const response = fixtures.find(fixture => fixture.command === command.cmd)!.response;
            this.stdout.write(JSON.stringify({ ...response, requestId: command.requestId }) + '\n');
        }
        start(command: typeof this.commands[number]): void {
            this.stdout.write(JSON.stringify({ type: 'started', requestId: command.requestId }) + '\n');
        }
    }
    const modulePath = path.join(__dirname, '../extension/pythonBackendServer.js');
    const localRequire = createRequire(modulePath);
    const backendExports: Record<string, unknown> = {};
    runInNewContext(readFileSync(modulePath, 'utf8'), {
        exports: backendExports,
        require: (name: string) => {
            if (name === 'child_process') return { spawn: (command: string, args: readonly string[]) => {
                options.spawned?.push({ command, args });
                const child = new ControlledChild(); children.push(child);
                queueMicrotask(() => {
                    if (startup) startup(child);
                    else if (failRestart && children.length > 1) child.emit('error', new Error('restart unavailable'));
                    else child.stdout.write('{"type":"ready"}\n');
                });
                return child;
            } };
            if (name === 'vscode') return {
                workspace: { getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }) },
                CancellationError: class CancellationError extends Error { constructor() { super('Canceled'); this.name = 'Canceled'; } },
            };
            return localRequire(name);
        },
        process, setTimeout, clearTimeout, setInterval, clearInterval,
    });
    const backendModule = backendExports as unknown as typeof import('../extension/pythonBackendServer');
    const server = new class extends backendModule.PythonBackendServer {
        constructor() {
            super('unused', () => options.python ?? { command: 'python3', args: [] }, undefined, undefined, preflight ? {
                current: () => ({ calibrationProfile: { schemaVersion: 1, channels: [] } }),
                discardStale: async () => false,
            } : undefined, options.events);
            this.requestTimeoutsMs = { ...this.requestTimeoutsMs, ...options.timeoutsMs };
        }
    }();
    return { server, children };
}

test('the backend starts a command with arguments as the program and its arguments before the script: py -3 is py with -3 first', async () => {
    const spawned: Array<{ command: string; args: readonly string[] }> = [];
    const { server } = recipeRestartHarness(false, false, undefined, { python: { command: 'py', args: ['-3'] }, spawned });
    await server.warmup();
    assert.deepEqual(spawned.map(({ command, args }) => [command, args[0], path.basename(String(args[1]))]), [['py', '-3', 'backend_server.py']]);
    server.dispose();
});

test('startup error keeps an unterminated stderr line written after the process exits', async () => {
    const { server } = recipeRestartHarness(false, false, child => child.exit(1, null, 'Traceback: late failure'));
    await assert.rejects(server.warmup(), /Traceback: late failure/);
});

function tokenSource() {
    let listener: (() => void) | undefined;
    let cancelled = false;
    return {
        token: {
            get isCancellationRequested() { return cancelled; },
            onCancellationRequested: (callback: () => void) => {
                listener = callback; return { dispose: () => { listener = undefined; } };
            },
        },
        cancel: () => { cancelled = true; listener?.(); },
        listening: () => listener !== undefined,
    };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

test('cancelling a running analysis asks Python to drop it without restarting the backend', async () => {
    const logged: string[] = [];
    const { server, children } = recipeRestartHarness(false, false, undefined, { events: { log: line => { logged.push(line); } } });
    try {
        await server.warmup();
        const source = tokenSource();
        const analysis = server.analyze('/long.wav', {}, source.token as never);
        const other = server.requestCursorAnswers('/other.wav', CURSOR, 'other-range');
        await settle();
        const backend = children[0];
        const analyze = backend.commands.find(command => command.cmd === 'analyze')!;
        source.cancel();
        await assert.rejects(analysis, (error: Error) => error.name === 'Canceled');
        assert.deepEqual(backend.commands.at(-1), { cmd: 'cancel', requestIds: [analyze.requestId] });
        assert.equal(source.listening(), false);
        // A reply already on its way is dropped quietly; the other request is untouched.
        backend.reply(analyze);
        backend.reply(backend.commands.find(command => command.cmd === 'cursor-answers')!);
        await other;
        assert.equal(backend.killed, false);
        assert.equal(children.length, 1);
        assert.deepEqual(logged.filter(line => line.includes('orphan')), []);
    } finally { server.dispose(); }
});

test('a lazy request cancelled by a newer one is dropped by Python too', async () => {
    const { server, children } = recipeRestartHarness(false);
    try {
        await server.warmup();
        const older = tokenSource();
        const range = server.requestCursorAnswers('/a.wav', CURSOR, 'range-old', older.token);
        await settle();
        older.cancel();
        await assert.rejects(range, /cancelled/);
        assert.deepEqual(children[0].commands.at(-1), { cmd: 'cancel', requestIds: ['range-old'] });
    } finally { server.dispose(); }
});

test('a request that outlives its command timeout restarts the backend and replays the others', async () => {
    const { server, children } = recipeRestartHarness(false, false, undefined, { timeoutsMs: { scan: 20 } });
    try {
        await server.warmup();
        const scan = server.scan({ filePath: '/stuck.wav', recipe: {}, stage: 's1' });
        const range = server.requestCursorAnswers('/panel.wav', CURSOR, 'panel-range');
        await settle();
        children[0].start(children[0].commands.find(command => command.cmd === 'scan')!);
        await assert.rejects(scan, /scan request timed out/);
        await settle();
        assert.equal(children[0].killed, true);
        assert.equal(children.length, 2);
        const fresh = children[1];
        assert.deepEqual(fresh.commands.map(command => command.requestId), ['panel-range']);
        fresh.reply(fresh.commands[0]);
        await range;
    } finally { server.dispose(); }
});

test('a request queued behind a long barrier is not timed until Python starts it', async () => {
    const { server, children } = recipeRestartHarness(false, false, undefined, { timeoutsMs: { scan: 10_000, 'cursor-answers': 20 } });
    try {
        await server.warmup();
        const scan = server.scan({ filePath: '/a.wav', recipe: {}, stage: 's1' });
        const range = server.requestCursorAnswers('/a.wav', CURSOR, 'queued-range');
        await settle();
        const backend = children[0];
        const [scanCommand, rangeCommand] = backend.commands;
        backend.start(scanCommand);
        await new Promise(resolve => setTimeout(resolve, 80));
        assert.equal(backend.killed, false);
        assert.equal(children.length, 1);
        backend.reply(scanCommand);
        backend.start(rangeCommand);
        backend.reply(rangeCommand);
        await Promise.all([scan, range]);
        assert.equal(children.length, 1);
        assert.deepEqual(backend.commands.map(command => command.cmd), ['scan', 'cursor-answers']);
    } finally { server.dispose(); }
});

test('while the backend rests for an install none is started; what was asked meanwhile runs when the install has ended (#1371)', async () => {
    const { server, children } = recipeRestartHarness(false, false);
    try {
        await server.warmup();
        let end!: () => void;
        server.restUntil(new Promise(resolve => { end = resolve; }));
        const asked = server.warmup();
        await settle();
        assert.equal(children.length, 1, 'Fix: ensureRunning in pythonBackendServer.ts waits for restUntil');
        end();
        await asked;
        assert.equal(children.length, 2);
        // Closed during an install: what waits is dropped, and no Python is left behind.
        server.restUntil(new Promise(resolve => { end = resolve; }));
        const dropped = assert.rejects(server.warmup(), /disposed/);
        server.dispose();
        end();
        await dropped;
        assert.equal(children.length, 2);
    } finally { server.dispose(); }
});

test('a backend crash after ready reports its stderr, logs it and holds off the restart', async () => {
    const logged: string[] = [];
    const crashes: Error[] = [];
    const { server, children } = recipeRestartHarness(false, false, undefined, {
        events: { log: line => { logged.push(line); }, crashed: error => { crashes.push(error); } },
    });
    try {
        await server.warmup();
        const analysis = server.analyze('/a.wav', {});
        await settle();
        children[0].stderr.write('RuntimeWarning: overflow\n[perf] phase=x ms=1\n');
        children[0].exit(1, null, 'Traceback (most recent call last):\nMemoryError');
        await assert.rejects(analysis, /exited unexpectedly \(code 1\):\nRuntimeWarning: overflow\nTraceback \(most recent call last\):\nMemoryError/);
        assert.equal(crashes.length, 1);
        assert.match(crashes[0].message, /MemoryError/);
        assert.deepEqual(logged.filter(line => !line.startsWith('[ts]')), ['RuntimeWarning: overflow', 'Traceback (most recent call last):', 'MemoryError']);
        const restarted = server.warmup();
        await settle();
        assert.equal(children.length, 1, 'the restart waits out the backoff');
        server.dispose();
        await assert.rejects(restarted, /disposed/);
        await server.warmup();
        assert.equal(children.length, 2, 'a disposed server starts over without the backoff');
    } finally { server.dispose(); }
});

test('a process the system killed names the recordings it had begun, not the ones that waited (#1221)', async () => {
    const crashes: Error[] = [];
    const { server, children } = recipeRestartHarness(false, false, undefined, { events: { crashed: error => { crashes.push(error); } } });
    try {
        await server.warmup();
        const begun = server.scan({ filePath: '/data/long.wav', recipe: {}, stage: 's1' });
        const waiting = server.requestCursorAnswers('/data/waiting.wav', CURSOR, 'waiting');
        await settle();
        children[0].start(children[0].commands[0]);
        await settle();
        children[0].exit(null, 'SIGKILL');
        const files = (error: unknown): boolean => error instanceof BackendKilledError && error.files.join() === 'long.wav';
        await Promise.all([assert.rejects(begun, files), assert.rejects(waiting, files)]);
        assert.match(crashes[0].message, /signal SIGKILL/, 'the log keeps the technical words');
    } finally { server.dispose(); }
});

test('a killed Python names a cancelled file it still worked on, and not one whose work has ended', async () => {
    const { server, children } = recipeRestartHarness(false);
    try {
        await server.warmup();
        const cancelled = async (file: string): Promise<string> => {
            const source = tokenSource();
            const analysis = server.analyze(file, {}, source.token as never);
            await settle();
            const command = children[0].commands.at(-1)!;
            children[0].start(command);
            await settle();
            source.cancel();
            await assert.rejects(analysis, (error: Error) => error.name === 'Canceled');
            return String(command.requestId);
        };
        const ended = await cancelled('/data/ended.wav');
        children[0].stdout.write(`${JSON.stringify({ type: 'dropped', requestId: ended })}\n`);
        await cancelled('/data/long.wav');
        const short = server.analyze('/data/short.wav', {});
        await settle();
        children[0].start(children[0].commands.at(-1)!);
        await settle();
        children[0].exit(null, 'SIGKILL');
        await assert.rejects(short, (error: Error) => (error.cause as BackendKilledError).files.join() === 'long.wav,short.wav');
    } finally { server.dispose(); }
});

test('a cancelled file is named although Python\'s word that it had begun came after the cancel; one dropped from the queue is not', async () => {
    const { server, children } = recipeRestartHarness(false);
    try {
        await server.warmup();
        const cancelled = async (file: string): Promise<Record<string, unknown>> => {
            const source = tokenSource();
            const analysis = server.analyze(file, {}, source.token as never);
            await settle();
            const command = children[0].commands.at(-1)!;
            source.cancel();
            await assert.rejects(analysis, (error: Error) => error.name === 'Canceled');
            return command;
        };
        const queued = await cancelled('/data/queued.wav');
        children[0].stdout.write(`${JSON.stringify({ type: 'dropped', requestId: queued.requestId })}\n`);
        await cancelled('/data/unknown.wav');
        children[0].start(await cancelled('/data/long.wav') as never);
        const short = server.analyze('/data/short.wav', {});
        await settle();
        children[0].start(children[0].commands.at(-1)!);
        await settle();
        children[0].exit(null, 'SIGKILL');
        await assert.rejects(short, (error: Error) => (error.cause as BackendKilledError).files.join() === 'long.wav,short.wav');
    } finally { server.dispose(); }
});

test('a write error on a dying backend stdin is logged instead of thrown', async () => {
    const logged: string[] = [];
    const { server, children } = recipeRestartHarness(false, false, undefined, { events: { log: line => { logged.push(line); } } });
    try {
        await server.warmup();
        children[0].stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
        assert.deepEqual(logged.filter(line => line.includes('EPIPE')), ['[ts] backend stdin error: write EPIPE']);
    } finally { server.dispose(); }
});

test('a request to a backend that vanished fails instead of throwing a null dereference', async () => {
    const { server, children } = recipeRestartHarness(false);
    try {
        await server.warmup();
        children[0].stdin.destroy();
        await assert.rejects(server.requestCursorAnswers('/a.wav', CURSOR, 'r'), /Python backend is not running/);
    } finally { server.dispose(); }
});
