import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BackendProtocolError } from '../shared/protocol/backendProtocol';
import { withoutResponseEnvelope } from '../shared/protocol/schemaValidation';
import { parseWorkerMessage, parseWorkerResult } from '../webview/runtime/web/workerProtocol';

test('Worker-only replies are checked against their own shapes', () => {
    assert.deepEqual(parseWorkerResult('load', { filePath: '/sources/a.wav' }), { filePath: '/sources/a.wav' });
    assert.deepEqual(parseWorkerResult('unload', {}), {});
    assert.deepEqual(parseWorkerResult('clear', {}), {});
    assert.deepEqual(parseWorkerResult('export-plan', { ignored: undefined }), { ignored: undefined });
    assert.throws(() => parseWorkerResult('load', {}), /Invalid load success response/);
    assert.throws(() => parseWorkerResult('load', { filePath: '' }), BackendProtocolError);
    assert.throws(() => parseWorkerResult('load', { filePath: '/sources/a.wav', extra: 1 }), /Invalid load success response/);
    assert.throws(() => parseWorkerResult('unload', { filePath: '/sources/a.wav' }), /Invalid unload success response/);
    assert.throws(() => parseWorkerResult('clear', undefined), /Invalid clear success response/);
    assert.throws(() => parseWorkerResult('export-plan', []), /Invalid export-plan success response/);
    const live = { fromSeconds: 2, toSeconds: 12, windowSeconds: 10, channels: [] };
    assert.deepEqual(parseWorkerResult('live', live), live);
    assert.deepEqual(parseWorkerResult('live-end', {}), {});
    assert.throws(() => parseWorkerResult('live', { ...live, fromSeconds: 'x' }), /Invalid live success response/);
    const part = { writes: [{ position: 0, length: 2 }, { position: 44, length: 1 }], bytes: new Uint8Array(3), share: 0.5, ended: false, sampleRate: 8000, startSeconds: 0, durationSeconds: 1 };
    assert.deepEqual(parseWorkerResult('export-part', part), part);
    for (const wrong of [{ bytes: new Uint8Array(4) }, { bytes: 'AAA=' }, { ended: 1 }, { share: undefined }, { writes: [{ position: -1, length: 3 }] }, { writes: [null] }]) {
        assert.throws(() => parseWorkerResult('export-part', { ...part, ...wrong }), /Invalid export-part success response/);
    }
    assert.throws(() => parseWorkerResult('live-end', { owner: 'take-1' }), /Invalid live-end success response/);
});

test('the shared commands go through the native validator', () => {
    const fixtures = JSON.parse(readFileSync(join(process.cwd(), 'src/test/fixtures/backendProtocol.json'), 'utf8')).validResponses as Array<{ command: string; response: unknown }>;
    const analyze = withoutResponseEnvelope(fixtures.find(fixture => fixture.command === 'analyze')!.response);
    assert.deepEqual(parseWorkerResult('analyze', analyze), analyze);
    assert.throws(() => parseWorkerResult('analyze', { filePath: '/sources/a.wav' }), /Invalid analyze success response/);
    assert.throws(() => parseWorkerResult('track-answers', undefined), /Invalid track-answers success response/);
});

test('Worker messages are a boot report or a correlated reply; anything else is dropped', () => {
    assert.deepEqual(parseWorkerMessage({ ready: true, lacks: ['librosa', 3] }), { kind: 'ready', ready: true, lacks: ['librosa'] });
    assert.deepEqual(parseWorkerMessage({ ready: false }), { kind: 'ready', ready: false });
    assert.equal(parseWorkerMessage({ ready: 'yes' }), undefined);
    assert.equal(parseWorkerMessage(null), undefined);
    assert.equal(parseWorkerMessage('ready'), undefined);
    assert.equal(parseWorkerMessage({ result: {} }), undefined);
    assert.deepEqual(parseWorkerMessage({ requestId: 'browser-1', result: { filePath: 'x' } }),
        { kind: 'reply', requestId: 'browser-1', result: { filePath: 'x' }, error: undefined, envelope: { result: { filePath: 'x' } }, wellFormed: true });
    const error = { code: 'input-error', kind: 'invalid-input', message: 'm' };
    assert.equal(parseWorkerMessage({ requestId: 'browser-2', error })?.kind, 'reply');
    const extra = parseWorkerMessage({ requestId: 'browser-3', result: {}, debug: 1 });
    assert.equal(extra?.kind === 'reply' && extra.wellFormed, false);
});
