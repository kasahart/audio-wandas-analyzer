import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import type { TrackId } from '../webview/runtime/common/types';
import { createTestActions } from '../webview/runtime/tracks/testActions';

/** Every part named by the call it gets, with what it was given. */
function mount() {
    const calls: unknown[][] = [];
    const note = (name: string) => (...given: unknown[]): void => { calls.push([name, ...given]); };
    const ids = ['a', 'b'] as unknown as TrackId[];
    const actions = createTestActions({
        document: new JSDOM('<!doctype html><body></body>').window.document,
        press: note('press'), known: id => ids.includes(id), trackAt: index => ids[index] ?? null, indexOf: id => ids.indexOf(id),
        moveTrack: note('moveTrack'), setTrackOffset: note('setTrackOffset'), removeTrack: note('removeTrack'), setCursor: note('setCursor'), setLoop: note('setLoop'),
        setFilesShown: note('setFilesShown'), showAllFiles: note('showAllFiles'), hideAllFiles: note('hideAllFiles'), setHeight: note('setHeight'),
        heightResize: { begin: note('begin'), update: note('update'), end: note('end') },
        settings: { isOpen: () => true, open: note('open'), applyAutoState: note('applyAutoState') },
        setSpectrogramDisplay: note('setSpectrogramDisplay'), exportFigure: note('exportFigure'),
    });
    return { calls, run: (message: Record<string, unknown>) => { actions.run({ type: 'comparison-panel-test-action', ...message }); } };
}

test('a test message sets its heights first, then does its actions in order', () => {
    const { calls, run } = mount();
    run({ actions: ['zoom-in', { action: 'set-cursor', payload: { cursorNorm: 0.5 } }], inputValues: { 'track-height-input': '180', 'spectrum-height-input': 'no number', other: '3' } });
    assert.deepEqual(calls, [['setHeight', 'track', 180], ['press', 'zoom-in'], ['setCursor', 0.5]]);
});

test('an action of a track goes to the track named, and nowhere when there is none', () => {
    const { calls, run } = mount();
    run({ actions: [{ action: 'offset-up', trackIndex: 1 }, { action: 'remove-track', trackIndex: 0 }, { action: 'remove-track', trackIndex: 7 }, { action: 'set-track-offset', trackIndex: 1, payload: { offsetSeconds: 'x' } }] });
    assert.deepEqual(calls, [['moveTrack', 1, 0.01], ['removeTrack', 'a']]);
});

test('an action without what it needs, or not known, does nothing', () => {
    const { calls, run } = mount();
    run({ actions: [{ action: 'set-cursor' }, { action: 'toString', payload: {} }, null, { action: 3 }] });
    assert.deepEqual(calls, []);
    run({ actions: [{ action: 'set-all-files-selected', payload: { selected: true } }, { action: 'set-all-files-selected', payload: {} }] });
    assert.deepEqual(calls, [['showAllFiles'], ['hideAllFiles']]);
});
