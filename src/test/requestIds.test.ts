import assert from 'node:assert/strict';
import test from 'node:test';

/** The webview modules as a page of their own: loaded afresh, as another panel or a replaced page loads them. */
function page() {
    for (const id of Object.keys(require.cache)) if (/[\\/]webview[\\/]/u.test(id)) delete require.cache[id];
    /* eslint-disable @typescript-eslint/no-require-imports */
    const { createRegionPeaks } = require('../webview/runtime/common/regionPeak') as typeof import('../webview/runtime/common/regionPeak');
    const { createBandAudio } = require('../webview/runtime/playback/bandAudio') as typeof import('../webview/runtime/playback/bandAudio');
    const { createFigureAnswers } = require('../webview/answers/figureRequests') as typeof import('../webview/answers/figureRequests');
    const { nextRequestId } = require('../webview/runtime/common/hostRequests') as typeof import('../webview/runtime/common/hostRequests');
    /* eslint-enable @typescript-eslint/no-require-imports */
    const asked: Record<string, string> = {};
    const track = { filePath: '/a.wav', sourceVersion: 'v1', calibrationSignature: undefined };
    const peaks = createRegionPeaks(message => { asked['region peak'] = message.requestId; });
    const peak = () => peaks.peak([{ filePath: '/a.wav', track, channels: [0], startNorm: 0, endNorm: 1 }], 9);
    peak();
    createBandAudio(message => { asked['band audio'] = message.requestId; }, () => '', () => undefined, () => false)
        .clip({ filePath: '/a.wav', sourceVersion: 'v1', startNorm: 0, endNorm: 1, band: { low: 100, high: 200 } }).catch(() => undefined);
    createFigureAnswers({ cancels: true, holdsReadsWhileComputing: false, post: message => { if (message.type === 'figure-request') asked['figure'] = message.requestId; } })
        .figure().dispose();
    asked['track'] = nextRequestId('detail', 0);
    return { asked, peaks, peak };
}

test('two pages never ask the one backend under the same request id, and take no answer meant for the other (#1059)', () => {
    const first = page(), second = page();
    assert.deepEqual(Object.keys(first.asked), ['region peak', 'band audio', 'figure', 'track']);
    for (const [kind, id] of Object.entries(first.asked)) {
        assert.notEqual(id, second.asked[kind], `${kind}: both pages asked under ${id}. Rule: a request id is its page's own (see src/webview/answers/requestIds.ts). Fix: make the id with pageRequestId`);
    }
    // A replaced page's late answer reaches the page that replaced it: it is not that page's.
    second.peaks.handle({ type: 'region-peak-result', requestId: first.asked['region peak'], peak: 0.9 } as { type: string; requestId: string });
    assert.deepEqual(second.peak(), { state: 'pending' });
    second.peaks.handle({ type: 'region-peak-result', requestId: second.asked['region peak'], peak: 0.5 } as { type: string; requestId: string });
    assert.deepEqual(second.peak(), { state: 'ready', value: 0.5 });
});
