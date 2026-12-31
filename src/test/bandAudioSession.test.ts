/**
 * A ▶ through a listen band waits for the host's answer to its 'request-band-audio' (bandAudio.ts), so the host answers
 * every such ask while the panel is there: one left unanswered would keep the press, and every later press of that
 * stretch, waiting for good.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { bandText } from '../webview/runtime/playback/bandAudio';
import { ComparisonSessionController, type ComparisonSessionPorts, type SessionPublication } from '../shared/session/comparisonSessionController';

const ask = { type: 'request-band-audio' as const, requestId: 'band-audio-1', filePath: '/a.wav', sourceVersion: 'v1', startNorm: 0, endNorm: 1, lowHz: 200, highHz: 400 };
const made = { wavBase64: 'UklGRg==', sampleRate: 48000, startSeconds: 0, durationSeconds: 1 };

function controllerWith(options: { context?: boolean | 'throws'; listed?: boolean; revisionMoves?: boolean; panelGone?: boolean }) {
    const published: SessionPublication[] = [];
    const context = { analysisRevision: 0 };
    const asked: unknown[] = [];
    const ports = {
        strings: getStrings('en'),
        scope: () => ({ isCurrent: () => !options.panelGone, canPublish: (_path: string, revision: number | undefined) => revision === 0 }),
        publish: (message: SessionPublication) => { published.push(message); },
        stftOptions: () => undefined,
        lazyContext: () => { if (options.context === 'throws') throw new Error('no track'); return options.context === false ? undefined : context; },
        listed: () => options.listed === true,
        client: { requestBandAudio: async (sent: unknown) => { asked.push(sent); if (options.revisionMoves) context.analysisRevision = 1; return made; } },
    } as unknown as ComparisonSessionPorts;
    return { controller: new ComparisonSessionController(ports), published, ports, context, asked };
}

test('a band clip is answered with its sound', async () => {
    const { controller, published, asked } = controllerWith({});
    await controller.handle(ask);
    assert.deepEqual(published.map(message => message.type), ['band-audio-result']);
    // Everything but the band: the backend is told.
    await controller.handle({ ...ask, without: true });
    assert.deepEqual(asked.map(sent => (sent as { without?: boolean }).without), [undefined, true]);
});

test('a tile of the open folder is answered too: it is listened to without being a track', async () => {
    // (VS Code gives a recording that is no track no context; the browser version throws.)
    for (const context of [false, 'throws'] as const) {
        const { controller, published } = controllerWith({ context, listed: true });
        await controller.handle(ask);
        assert.deepEqual(published.map(message => message.type), ['band-audio-result'], 'Rule: docs/display-rules.md R13: a tile plays the frame\'s band. Fix: src/shared/session/comparisonSessionController.ts bandAudio()');
    }
});

test('an ask for a file no longer shown, or one analysed again meanwhile, is answered with an error, not dropped', async () => {
    for (const options of [{ context: false }, { context: 'throws' }, { revisionMoves: true }] as const) {
        const { controller, published } = controllerWith(options);
        await controller.handle(ask);
        assert.deepEqual(published.map(message => [message.type, 'requestId' in message && message.requestId]), [['band-audio-error', 'band-audio-1']], JSON.stringify(options));
    }
});

test('a sound made as a file is answered with its address, never its path, and let go when it cannot be used (#1224)', async () => {
    for (const revisionMoves of [false, true]) {
        const { controller, published, ports, context } = controllerWith({});
        const released: string[] = [];
        ports.bandAudioFile = async () => {
            if (revisionMoves) context.analysisRevision = 1;
            return { wavPath: '/tmp/x.wav', url: 'https://file/x.wav', sampleRate: 48000, startSeconds: 0, durationSeconds: 1 };
        };
        ports.releaseBandAudio = requestId => { released.push(requestId); };
        await controller.handle(ask);
        if (revisionMoves) {
            assert.deepEqual([published[0].type, released], ['band-audio-error', ['band-audio-1']]);
            continue;
        }
        assert.deepEqual(published, [{ type: 'band-audio-result', requestId: 'band-audio-1', url: 'https://file/x.wav', sampleRate: 48000, startSeconds: 0, durationSeconds: 1 }]);
        assert.deepEqual(released, []);
        await controller.dispatch({ type: 'release-band-audio', requestId: 'band-audio-1' });
        assert.deepEqual(released, ['band-audio-1']);
    }
});

test('a panel that is gone is told nothing', async () => {
    const { controller, published } = controllerWith({ panelGone: true });
    await controller.handle(ask);
    assert.deepEqual(published, []);
});

test('the band ▶ plays through is said with its two ends told apart: the usual digits, and more for a band a few hertz wide', () => {
    assert.equal(bandText({ low: 2500, high: 3100 }), '2.5–3.1 kHz');
    assert.equal(bandText({ low: 200, high: 400 }), '200–400 Hz');
    assert.equal(bandText({ low: 12000, high: 16000 }), '12–16 kHz');
    // A narrow peak's band: at the usual digits both ends would read "1.5".
    assert.equal(bandText({ low: 1497.07, high: 1502.93 }), '1.497–1.503 kHz');
    assert.equal(bandText({ low: 99.6, high: 100.4 }), '99.6–100.4 Hz');
});
