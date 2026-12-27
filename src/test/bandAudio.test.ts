import assert from 'node:assert/strict';
import test from 'node:test';
import { createBandAudio } from '../webview/runtime/playback/bandAudio';

test('a recording\'s clip is kept for the same ask, and made again once the recording holds other samples (R1)', async () => {
    const rule = 'Rule: a sound is of the recording as it is now (docs/display-rules.md R1). Fix: drop() in src/webview/runtime/playback/bandAudio.ts, and its call on entry-source-changed (comparisonRuntime.ts).';
    const asked: string[] = [], revoked: string[] = [];
    let made = 0;
    const clips = createBandAudio(message => { asked.push(message.requestId); }, () => `blob:${++made}`, url => { revoked.push(url); });
    const ask = { filePath: '/a.wav', sourceVersion: undefined, startNorm: 0.2, endNorm: 0.4, band: { low: 100, high: 200 } };
    const hear = async (): Promise<string> => {
        const clip = clips.clip(ask), requestId = asked.at(-1);
        if (requestId !== undefined) clips.handle({ type: 'band-audio-result', requestId, wavBase64: '', startSeconds: 1, durationSeconds: 1 } as { type: string; requestId: string });
        return (await clip).url;
    };
    assert.equal(await hear(), 'blob:1');
    assert.equal(await hear(), 'blob:1', 'kept');
    clips.drop('/b.wav');
    assert.equal(await hear(), 'blob:1', 'another recording changed');
    clips.drop('/a.wav');
    assert.equal(await hear(), 'blob:2', rule);
    assert.deepEqual([asked.length, revoked], [2, ['blob:1']], rule);
});
