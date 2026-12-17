/**
 * A ▶ through a listen band waits for the host's answer to its 'request-band-audio' (bandAudio.ts), so the host answers
 * every such ask while the panel is there: one left unanswered would keep the press, and every later press of that
 * stretch, waiting for good.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { ComparisonSessionController, type ComparisonSessionPorts, type SessionPublication } from '../shared/session/comparisonSessionController';

const ask = { type: 'request-band-audio' as const, requestId: 'band-audio-1', filePath: '/a.wav', sourceVersion: 'v1', startNorm: 0, endNorm: 1, lowHz: 200, highHz: 400 };
const made = { wavBase64: 'UklGRg==', sampleRate: 48000, startSeconds: 0, durationSeconds: 1 };

function controllerWith(options: { context?: boolean; revisionMoves?: boolean; panelGone?: boolean }) {
    const published: SessionPublication[] = [];
    const context = { analysisRevision: 0 };
    const ports = {
        strings: getStrings('en'),
        scope: () => ({ isCurrent: () => !options.panelGone, canPublish: (_path: string, revision: number | undefined) => revision === 0 }),
        publish: (message: SessionPublication) => { published.push(message); },
        stftOptions: () => undefined,
        lazyContext: () => (options.context === false ? undefined : context),
        client: { requestBandAudio: async () => { if (options.revisionMoves) context.analysisRevision = 1; return made; } },
    } as unknown as ComparisonSessionPorts;
    return { controller: new ComparisonSessionController(ports), published };
}

test('a band clip is answered with its sound', async () => {
    const { controller, published } = controllerWith({});
    await controller.handle(ask);
    assert.deepEqual(published.map(message => message.type), ['band-audio-result']);
});

test('an ask for a file no longer shown, or one analysed again meanwhile, is answered with an error, not dropped', async () => {
    for (const options of [{ context: false }, { revisionMoves: true }]) {
        const { controller, published } = controllerWith(options);
        await controller.handle(ask);
        assert.deepEqual(published.map(message => [message.type, 'requestId' in message && message.requestId]), [['band-audio-error', 'band-audio-1']], JSON.stringify(options));
    }
});

test('a panel that is gone is told nothing', async () => {
    const { controller, published } = controllerWith({ panelGone: true });
    await controller.handle(ask);
    assert.deepEqual(published, []);
});
