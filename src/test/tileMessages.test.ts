import assert from 'node:assert/strict';
import test from 'node:test';
import type { HostInboundMessage } from '../webview/runtime/common/hostMessaging';
import { tileMessages } from '../webview/runtime/tiles/tileMessages';

test('the tiles ask for their pictures again when what they are made from changed, and forget them with their folder', () => {
    const calls: string[] = [];
    const note = (name: string) => (): void => { calls.push(name); };
    const follow = tileMessages({ receive: note('picture'), receiveBuild: note('step'), refresh: note('again'), forget: note('forgotten'), tracksChanged: note('memory') });
    const said = (message: object): string[] => { calls.length = 0; follow(message as HostInboundMessage); return [...calls]; };
    assert.deepEqual([said({ type: 'tile-result' }), said({ type: 'tile-build-result' }), said({ type: 'analysis-update' })], [['picture'], ['step'], ['memory']]);
    assert.deepEqual([said({ type: 'entry-calibration-changed' }), said({ type: 'reanalyze-start' }), said({ type: 'entry-source-changed' })], [['again'], ['again'], ['again']]);
    assert.deepEqual(said({ type: 'entry-source-changed', current: true }), [], 'the analysis already read the new file');
    assert.deepEqual([said({ type: 'directory-selection', entry: true, filePaths: ['/a.wav'] }), said({ type: 'directory-selection', filePaths: [] }), said({ type: 'directory-selection', filePaths: ['/a.wav'] })], [['forgotten'], ['forgotten'], []]);
});
