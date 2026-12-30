/**
 * A new trigger's level waits for the host's answer to 'request-region-peak' (common/regionPeak.ts). A condition's
 * recordings need not be tracks, so the host answers for one the folder lists as it does for a track.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { ComparisonSessionController, type ComparisonSessionPorts, type SessionPublication } from '../shared/session/comparisonSessionController';

const source = (filePath: string) => ({ filePath, sourceVersion: undefined, channels: [], startNorm: 0, endNorm: 1 });
const ask = { type: 'request-region-peak' as const, requestId: 'read-peak-1', sources: [source('/track.wav'), source('/listed.wav')] };

/** A host that shows /track.wav and lists what `listed` names; one that throws for no track is the browser version's. */
function hostWith(options: { listed: readonly string[]; throws?: boolean; moves?: boolean }) {
    const published: SessionPublication[] = [], context = { analysisRevision: 0 }, contexts: Array<ReadonlyMap<string, unknown>> = [];
    const ports = {
        strings: getStrings('en'),
        scope: () => ({ isCurrent: () => true, canPublish: (path: string, revision: number | undefined) => path === '/track.wav' && revision === context.analysisRevision }),
        publish: (message: SessionPublication) => { published.push(message); },
        lazyContext: (path: string) => { if (path === '/track.wav') return { ...context }; if (options.throws) throw new Error('no track'); return undefined; },
        listed: (path: string) => options.listed.includes(path),
        client: { requestRegionPeak: async (_sources: unknown, given: ReadonlyMap<string, unknown>) => { contexts.push(given); if (options.moves) context.analysisRevision = 1; return { peak: 0.04 }; } },
    } as unknown as ComparisonSessionPorts;
    return { controller: new ComparisonSessionController(ports), published, contexts };
}

test('a region\'s peak is answered for a recording of the open folder that is no track', async () => {
    for (const throws of [false, true]) {
        const { controller, published, contexts } = hostWith({ listed: ['/listed.wav'], throws });
        await controller.handle(ask);
        assert.deepEqual(published, [{ type: 'region-peak-result', requestId: 'read-peak-1', peak: 0.04 }], 'Rule: a new trigger starts at half the peak of what is compared, a condition too (docs/display-rules/R01.md). Fix: src/shared/session/comparisonSessionController.ts regionPeak()');
        // (Without a context of its own its calibration is the stored one: AnalysisClient.requestContext.)
        assert.deepEqual([...contexts[0].keys()], ['/track.wav']);
    }
});

test('one of a file neither shown nor listed, or of a track analysed again meanwhile, gives no number', async () => {
    for (const options of [{ listed: [] }, { listed: ['/listed.wav'], moves: true }]) {
        const { controller, published } = hostWith(options);
        await controller.handle(ask);
        assert.deepEqual(published.filter(message => message.type === 'region-peak-result'), []);
    }
});
