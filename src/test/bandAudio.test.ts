import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { isRequestBandAudioMessage } from '../shared/utils/audioTarget';
import { createBandAudio, heardBandText, soundsIn } from '../webview/runtime/playback/bandAudio';

test('a recording\'s clip is kept for the same ask, and made again once the recording holds other samples (R1)', async () => {
    const rule = 'Rule: a sound is of the recording as it is now (docs/display-rules.md R1). Fix: drop() in src/webview/runtime/playback/bandAudio.ts, and its call on entry-source-changed (comparisonRuntime.ts).';
    const asked: string[] = [], revoked: string[] = [];
    let made = 0;
    const clips = createBandAudio(message => { if (message.type === 'request-band-audio') asked.push(message.requestId); }, () => `blob:${++made}`, url => { revoked.push(url); }, () => false);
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

test('the sound without the band is another clip than the band alone, and only its ask says so', async () => {
    const rule = 'Rule: the band alone and everything but it are two sounds (docs/display-rules.md R1). Fix: clip() in src/webview/runtime/playback/bandAudio.ts.';
    const posted: Array<{ requestId: string; without?: boolean }> = [];
    const clips = createBandAudio(message => { posted.push(message); }, () => 'blob:', () => undefined, () => false);
    const ask = (band: { low: number; high: number; without?: boolean }): void => { clips.clip({ filePath: '/a.wav', sourceVersion: undefined, startNorm: 0, endNorm: 1, band }).catch(() => undefined); };
    ask({ low: 100, high: 200 });
    ask({ low: 100, high: 200, without: true });
    ask({ low: 100, high: 200, without: true });
    assert.deepEqual(posted.map(message => message.without), [undefined, true], rule);
    assert.ok(posted.every(isRequestBandAudioMessage), 'the host takes both');
    assert.equal(isRequestBandAudioMessage({ ...posted[1], without: 1 }), false);
    assert.equal(heardBandText({ low: 100, high: 200, without: true }, getStrings('ja').bandWithout), '100–200 Hz 以外');
    clips.clear();
});

test('a clip that is the host\'s file is played at its address, and the host is told once the page is done with it (#1224)', async () => {
    const posted: Array<{ type: string; requestId: string }> = [];
    let playing = '';
    const looks: Array<() => void> = [];
    const clips = createBandAudio(message => { posted.push(message); }, () => assert.fail('no bytes in the answer'), () => assert.fail('no blob to revoke'), url => url === playing, run => { looks.push(run); });
    const ask = (startNorm: number): Promise<{ url: string }> => clips.clip({ filePath: '/a.wav', sourceVersion: undefined, startNorm, endNorm: 1, band: { low: 100, high: 200 } });
    const answer = (requestId: string): void => { clips.handle({ type: 'band-audio-result', requestId, url: `file:${requestId}`, startSeconds: 0, durationSeconds: 1 } as { type: string; requestId: string }); };
    const released = (): string[] => posted.filter(message => message.type === 'release-band-audio').map(message => message.requestId);

    const first = ask(0), firstId = posted[0].requestId;
    answer(firstId);
    assert.equal((await first).url, `file:${firstId}`);
    assert.deepEqual(released(), []);
    const second = ask(0.5), secondId = posted.at(-1)!.requestId;
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(released(), [firstId], 'another stretch of the recording: the one before is not played again');
    answer(secondId);
    playing = (await second).url;
    clips.clear();
    const third = ask(0.2), thirdId = posted.at(-1)!.requestId;
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(released(), [firstId], 'Rule: a clip sounds on until the next one is here. Fix: sweep() in src/webview/runtime/playback/bandAudio.ts.');
    assert.equal(looks.length, 1, 'one look at a time');
    looks.shift()!();
    assert.deepEqual([released(), looks.length], [[firstId], 1], 'it still sounds');
    answer(thirdId);
    playing = (await third).url;
    looks.shift()!();
    assert.deepEqual([released(), looks.length], [[firstId, secondId], 0], 'Rule: a clip let go is removed once its sound ends, with nothing asked for after it. Fix: sweep() in src/webview/runtime/playback/bandAudio.ts.');
    const fourth = ask(0.3), fourthId = posted.at(-1)!.requestId;
    assert.deepEqual(released(), [firstId, secondId], 'nothing more to let go');
    clips.clear();
    await assert.rejects(fourth);
    answer(fourthId);
    assert.deepEqual(released(), [firstId, secondId, fourthId], 'answered after it was cleared');
});

test('an element that stopped holds no clip, and one that began inside a clip (a tile adds #t=) plays that clip', () => {
    const audio = { paused: false, getAttribute: () => 'file:a.wav#t=1.5' };
    const sounding = soundsIn({ querySelectorAll: () => [audio] } as unknown as Document);
    assert.deepEqual([sounding('file:a.wav'), sounding('file:b.wav')], [true, false]);
    audio.paused = true;
    assert.equal(sounding('file:a.wav'), false, 'stopped');
});
