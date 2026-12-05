import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { parsePanelMessage } from '../shared/protocol/panelMessages';
import { ComparisonSessionController, type ComparisonSessionPorts, type SessionPublication } from '../shared/session/comparisonSessionController';

test('a recording step from the webview is checked: a kept take\'s name is one .wav name, never a path', () => {
    const keep = { type: 'recording', requestId: 'r1', op: 'keep', name: 'rec-2026-12-05-120000.wav', maxFrames: 10, limitReached: false };
    assert.deepEqual(parsePanelMessage(keep), keep);
    for (const name of ['../escape.wav', 'a/b.wav', 'C:\\x.wav', 'rec.txt', '']) {
        assert.equal(parsePanelMessage({ ...keep, name }), undefined, `Fix: recordingMessages.ts refuses ${JSON.stringify(name)}`);
    }
    assert.equal(parsePanelMessage({ ...keep, maxFrames: -1 }), undefined);
    assert.equal(parsePanelMessage({ type: 'recording', requestId: 'r', op: 'erase' }), undefined);
    assert.deepEqual(parsePanelMessage({ type: 'recording', requestId: 'r', op: 'open', inputId: 'ALSA/Mic' }), { type: 'recording', requestId: 'r', op: 'open', inputId: 'ALSA/Mic' });
});

test('every recording step gets one reply: the host\'s value, its failure in words, or that this host cannot record', async () => {
    const published: SessionPublication[] = [];
    const ports = (recording?: ComparisonSessionPorts['recording']) => ({
        strings: getStrings('en'),
        scope: () => ({ isCurrent: () => true, canPublish: () => true }),
        publish: (message: SessionPublication) => { published.push(message); },
        unsupported: () => undefined,
        showError: () => undefined,
        recording,
    }) as unknown as ComparisonSessionPorts;
    await new ComparisonSessionController(ports(async () => ({ frames: 1, channels: 1, peakDbfs: null }))).dispatch({ type: 'recording', requestId: 'a', op: 'status' });
    await new ComparisonSessionController(ports(async () => { throw new Error('the microphone is busy'); })).dispatch({ type: 'recording', requestId: 'b', op: 'open' });
    await new ComparisonSessionController(ports()).dispatch({ type: 'recording', requestId: 'c', op: 'budget' });
    assert.deepEqual(published, [
        { type: 'recording-result', requestId: 'a', value: { frames: 1, channels: 1, peakDbfs: null } },
        { type: 'recording-result', requestId: 'b', error: 'the microphone is busy' },
        { type: 'recording-result', requestId: 'c', error: 'Recording is not available here' },
    ], 'Fix: ComparisonSessionController.recording always publishes a recording-result');
});
