/**
 * How the sources on the answer store treat failures and what an answer is of (class sweep 1, cache): a failure that
 * may pass stands for FAILED_RETRY_MS and is asked again, a step that cannot run is an answer, a rescan that failed
 * is no version the pictures were taken of, and a combination the backend let go is tried again once per combination.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createLatestAnswers, FAILED_RETRY_MS } from '../webview/runtime/common/answerStore';

import { createHeaderProbe } from '../webview/runtime/entry/entryHeaders';
import { createStageSource, stageBasis } from '../webview/runtime/compare/stageSource';
import type { ScanResult } from '../shared/protocol/backendProtocol';

const stage = { frame: 'SpectralFrame', kind: 'line', x: 'frequency', quantity: 'level', xs: [0], values: [0], data: 'k' };

test('a step picture that failed for a passing reason is no picture for the pause, then asked again; a step that cannot run stays its answer', () => {
    let now = 0;
    const posted: Array<{ requestId?: string; filePaths?: string[] }> = [];
    const stages = createStageSource('t', message => posted.push(message), () => undefined, () => '', () => now);
    const spec = { key: 'spec', message: { stage: 's1' } };
    stages.ensure(spec, ['/a.wav', '/b.wav']);
    const requestId = posted[0].requestId ?? '';
    stages.handle({ type: 'compare-scan-result', requestId, filePath: '/a.wav', result: { ok: false, reason: 'OSError: busy' } } as { type: string });
    stages.handle({ type: 'compare-scan-result', requestId, filePath: '/b.wav', result: { ok: false, reason: 'cannot run', failedStep: 's1' } } as { type: string });
    stages.handle({ type: 'compare-scan-done', requestId } as { type: string });
    assert.equal(stages.view(spec, '/a.wav'), null, 'drawn as no picture while the failure stands');
    assert.equal(stages.result(spec, '/a.wav'), undefined, 'a passing failure is not the step\'s failure');
    assert.equal(stages.result(spec, '/b.wav')?.failedStep, 's1', 'a step that cannot run is the answer');
    assert.equal(stages.ensure(spec, ['/a.wav', '/b.wav']), false, 'not asked again on every draw');
    now += FAILED_RETRY_MS;
    assert.equal(stages.ensure(spec, ['/a.wav', '/b.wav']), true, 'asked again after the pause');
    assert.deepEqual(posted[1].filePaths, ['/a.wav']);
});

test('a comparison of more recordings than specs are kept, each at a time offset of its own, ends: every one is asked once', () => {
    const count = 60, posted: Array<{ requestId?: string; filePaths?: string[] }> = [];
    const stages = createStageSource('t', message => posted.push(message), () => undefined);
    const lines = Array.from({ length: count }, (_, index) => ({ path: `/r${index}.wav`, spec: { key: `welch|at|${index / 10}`, message: { stage: 's1', offsetSeconds: index / 10 } } }));
    // As the comparison draws: every answer read, the first one lacking asked for.
    const draw = (): number => {
        stages.drawing();
        const lacking = lines.filter(({ spec, path }) => stages.result(spec, path) === undefined);
        if (lacking.length) stages.ensure(lacking[0].spec, [lacking[0].path]);
        return lacking.length;
    };
    const other = { key: 'another step', message: { stage: 's0' } };
    const answer = (requestId: string, filePath: string): void => {
        stages.handle({ type: 'compare-scan-result', requestId, filePath, result: { ok: true, input: { id: 'v1' }, stage } } as { type: string });
        stages.handle({ type: 'compare-scan-done', requestId } as { type: string });
    };
    while (draw() && posted.length <= 2 * count) { const { requestId = '', filePaths = [] } = posted[posted.length - 1]; answer(requestId, filePaths[0]); }
    assert.equal(posted.length, count, 'Rule: every answer the picture on show needs is kept, however many there are (docs/plot-layers.md, layer 1). Fix: src/webview/runtime/compare/stageSource.ts drawing');
    // Off the screen they are kept as any other: the latest CACHED_SPECS of them.
    stages.drawing();
    stages.ensure(other, ['/r0.wav']);
    answer(posted[posted.length - 1].requestId ?? '', '/r0.wav');
    assert.equal(lines.filter(({ spec, path }) => stages.result(spec, path) !== undefined).length, 48, 'the limit applies to those no picture on show needs');
});

test('a scan the request does not fit (a region past the file) is not asked again; a new region is', () => {
    let now = 0;
    const posted: Array<{ requestId?: string; filePaths?: string[] }> = [];
    let redraws = 0;
    const stages = createStageSource('t', message => posted.push(message), () => { redraws += 1; }, () => '', () => now);
    const spec = { key: 'region 6-8', message: { stage: 's1' } };
    stages.ensure(spec, ['/short.wav']);
    const requestId = posted[0].requestId ?? '';
    stages.handle({ type: 'compare-scan-result', requestId, filePath: '/short.wav', result: { ok: false, reason: 'region ends after the file (5.000 s)', lasting: true } } as { type: string });
    stages.handle({ type: 'compare-scan-done', requestId } as { type: string });
    assert.equal(stages.view(spec, '/short.wav'), null, 'drawn as no picture');
    assert.equal(stages.failure(spec, '/short.wav'), 'region ends after the file (5.000 s)', 'its reason is said');
    const before = redraws;
    now += FAILED_RETRY_MS * 10;
    // Each scan holds the figure's reads in the browser build (it drew empty, "Computing…"): asked every pause, it blinked.
    assert.equal(stages.ensure(spec, ['/short.wav']), false, 'not asked again however long it stands');
    assert.equal(posted.length, 1);
    assert.equal(redraws, before, 'nobody is woken to ask again');
    assert.equal(stages.ensure({ key: 'region 1-2', message: { stage: 's1' } }, ['/short.wav']), true, 'another region is another request');
});

test('a rescan that failed is not the version the pictures were taken of; one still running keeps it', () => {
    const scans = new Map<string, ScanResult>([['/a.wav', { ok: true, input: { id: 'v1' } } as ScanResult]]);
    const basisOf = stageBasis(path => scans.get(path));
    const first = basisOf('/a.wav');
    scans.delete('/a.wav');
    assert.equal(basisOf('/a.wav'), first, 'running: nothing asked again');
    scans.set('/a.wav', { ok: false, reason: 'unreadable' });
    assert.notEqual(basisOf('/a.wav'), first, 'failed: the old pictures are not the file\'s');
});

test('a header that could not be read is read again after the pause', () => {
    let now = 0;
    const probe = createHeaderProbe(undefined, () => now);
    let ids = 0;
    const nextId = (): string => `p-${++ids}`;
    probe.start(['/a'], nextId);
    probe.take({ type: 'entry-probe-result', requestId: 'p-1', filePath: '/a', error: 'being written' });
    probe.take({ type: 'entry-probe-done', requestId: 'p-1' });
    assert.equal(probe.start(['/a'], nextId), null);
    now += FAILED_RETRY_MS;
    assert.deepEqual(probe.start(['/a'], nextId)?.filePaths, ['/a']);
    probe.take({ type: 'entry-probe-result', requestId: 'p-2', filePath: '/a', channels: 2 });
    assert.equal(probe.errors.has('/a'), false, 'read now');
});

test('a latest answer that fails is no longer its old value', () => {
    const latest = createLatestAnswers<number>();
    latest.set('/a', 1);
    latest.fail('/a', 'gone');
    assert.equal(latest.get('/a'), undefined);
    assert.equal(latest.failure('/a'), 'gone');
});

test('a step measured against the base slot\'s recording is of that recording\'s version and calibration too', () => {
    const posted: Array<{ requestId?: string; filePaths?: string[] }> = [];
    const basis = new Map([['/x.wav', 'x1'], ['/ref.wav', 'r1']]);
    const stages = createStageSource('t', message => posted.push(message), () => undefined, path => basis.get(path) ?? '');
    const spec = { key: 'tf|vs|/ref.wav', message: { stage: 's1', reference: { filePath: '/ref.wav', step: 's1', recipe: { version: 1, steps: [] } as never } } };
    stages.ensure(spec, ['/x.wav']);
    stages.handle({ type: 'compare-scan-result', requestId: posted[0].requestId, filePath: '/x.wav', result: { ok: true, stage } } as { type: string });
    stages.handle({ type: 'compare-scan-done', requestId: posted[0].requestId } as { type: string });
    assert.ok(stages.view(spec, '/x.wav'));
    basis.set('/ref.wav', 'r2');
    assert.equal(stages.view(spec, '/x.wav'), undefined, 'the reference calibrated anew: not this picture');
    assert.equal(stages.ensure(spec, ['/x.wav']), true, 'asked again');
});

test('a file calibrated anew while the folder is open is another basis, track or not', () => {
    const scans = new Map<string, ScanResult>([['/b.wav', { ok: true, input: { id: 'v1' } } as ScanResult]]);
    let epoch = 0;
    const basisOf = stageBasis(path => scans.get(path), undefined, () => String(epoch));
    const first = basisOf('/b.wav');
    epoch = 1;
    assert.notEqual(basisOf('/b.wav'), first, 'the old pictures are not the file\'s');
});

test('a recording refused for the memory says so, also while it is asked again, and nobody waits for it; it is drawn once there is room (#1350)', () => {
    const rule = 'Rule: a refusal for the memory is said at once and kept on screen over its retries (issue #1350). Fix: refused (src/webview/runtime/compare/stageSource.ts)';
    let now = 0;
    const posted: Array<{ requestId?: string }> = [];
    const stages = createStageSource('t', message => posted.push(message), () => undefined, () => '', () => now);
    const spec = { key: 'spec', message: { stage: 's1' } };
    const draw = (): unknown[] => {
        stages.drawing();
        const { state, retryAt } = stages.answer(spec, '/long.wav') as { state: string; retryAt?: number };
        return [state, retryAt, stages.failure(spec, '/long.wav'), stages.view(spec, '/long.wav')];
    };
    const answer = (result: object): void => {
        const requestId = posted.at(-1)?.requestId;
        stages.handle({ type: 'compare-scan-result', requestId, filePath: '/long.wav', result } as { type: string });
        stages.handle({ type: 'compare-scan-done', requestId } as { type: string });
    };
    const said = ['failed', Infinity, 'no-memory', null];
    draw();
    stages.ensure(spec, ['/long.wav']);
    answer({ ok: false, reason: 'not enough memory', misfit: 'no-memory' });
    assert.deepEqual(draw(), said, rule);
    assert.equal(stages.ensure(spec, ['/long.wav']), false, 'not asked again at once');
    now += FAILED_RETRY_MS;
    assert.deepEqual(draw(), said, `the pause over. ${rule}`);
    assert.equal(stages.ensure(spec, ['/long.wav']), true, 'asked again after the pause: it may have room');
    assert.deepEqual(draw(), said, `asked again. ${rule}`);
    // Another outcome takes its place: a passing failure is waited for again.
    answer({ ok: false, reason: 'OSError: busy' });
    assert.deepEqual(draw(), ['failed', now + FAILED_RETRY_MS, 'OSError: busy', null]);
    now += FAILED_RETRY_MS;
    stages.ensure(spec, ['/long.wav']);
    answer({ ok: false, reason: 'not enough memory', misfit: 'no-memory' });
    assert.deepEqual(draw(), said, rule);
    // Not drawn for a while (another step, or the recording taken out), back within the pause: asked for anew at once.
    stages.drawing();
    stages.drawing();
    assert.deepEqual(draw(), ['missing', undefined, undefined, undefined], `an old refusal is not said of a picture drawn anew. ${rule}`);
    assert.equal(stages.ensure(spec, ['/long.wav']), true);
    answer({ ok: true, input: { id: 'v1' }, stage });
    assert.equal(draw()[0], 'ready', `there is room. ${rule}`);
    assert.equal(stages.failure(spec, '/long.wav'), undefined);
});
