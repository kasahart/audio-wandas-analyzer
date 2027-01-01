import assert from 'node:assert/strict';
import test from 'node:test';
import { TrackStore } from '../webview/runtime/tracks/trackStore';
import type { ComparisonTrackState, TrackRuntimeState } from '../webview/runtime/common/types';

function result(filePath: string, peakAbsolute = 0.5): ComparisonTrackState {
    return {
        filePath,
        fileName: filePath.split('/').at(-1) ?? filePath,
        sampleRateHz: 48_000,
        durationSeconds: 1,
        channelCount: 1,
        sampleCount: 48_000,
        channels: [{
            label: 'L',
            peakAbsolute,
            fullScale: true,
            sourceUnit: 'FS',
            sourceLevelReferenceLabel: 'dBFS',
        }],
    };
}

function runtime(): TrackRuntimeState {
    return { offsetSeconds: 0, hidden: false };
}

test('TrackStore assigns unique identities to duplicate file instances', () => {
    const store = new TrackStore([result('/same.wav'), result('/same.wav')], runtime);
    const ids = store.activeIds();
    assert.equal(ids.length, 2);
    assert.notEqual(ids[0], ids[1]);
    assert.equal(store.protocolIndexForId(ids[0]), 0);
    assert.equal(store.protocolIndexForId(ids[1]), 1);
});

test('TrackStore preserves runtime state and display order across result reconciliation', () => {
    const store = new TrackStore([result('/b.wav'), result('/c.wav')], runtime);
    const [bId, cId] = store.activeIds();
    store.require(bId).runtime.offsetSeconds = 0.25;
    store.require(bId).runtime.hidden = true;
    store.reorder(cId, bId);

    const reconciliation = store.reconcile(
        [result('/a.wav'), result('/b.wav', 0.2), result('/c.wav', 0.3)],
        (next, previous) => ({ ...next, audioSource: previous?.audioSource }),
    );

    const [aId, nextBId, nextCId] = store.activeIds();
    assert.equal(nextBId, bId);
    assert.equal(nextCId, cId);
    assert.notEqual(aId, bId);
    assert.deepEqual(store.activeIds(), [aId, bId, cId]);
    assert.deepEqual(store.displayOrder, [cId, bId, aId]);
    assert.equal(store.require(bId).runtime.offsetSeconds, 0.25);
    assert.equal(store.require(bId).runtime.hidden, true);
    assert.deepEqual(reconciliation.removed, []);
    assert.deepEqual(reconciliation.added, [aId]);
});

test('TrackStore keeps duplicate-path occurrence identities stable during updates', () => {
    const store = new TrackStore([result('/same.wav', 0.1), result('/same.wav', 0.2)], runtime);
    const originalIds = store.activeIds();
    store.reconcile([result('/same.wav', 0.3), result('/same.wav', 0.4)], (next) => next);
    assert.deepEqual(store.activeIds(), originalIds);
    assert.equal(store.require(originalIds[0]).result.channels[0].peakAbsolute, 0.3);
    assert.equal(store.require(originalIds[1]).result.channels[0].peakAbsolute, 0.4);
});

test('TrackStore tombstones removals and does not reuse identity at the same protocol index', () => {
    const store = new TrackStore([result('/old.wav')], runtime);
    const oldId = store.activeIds()[0];
    const oldRecord = store.require(oldId);
    oldRecord.requests.ask('range', 'old-request', 'whole', null);
    assert.equal(store.remove(oldId), true);
    assert.equal(store.idAtProtocolIndex(0), null);
    assert.equal(oldRecord.requests.pending('range'), undefined);
    assert.equal(store.get(oldId), undefined);

    store.reconcile([result('/replacement.wav')], (next) => next);
    const replacementId = store.idAtProtocolIndex(0);
    assert.ok(replacementId);
    assert.notEqual(replacementId, oldId);
});

test('TrackStore clears analysis caches without moving runtime state to another track', () => {
    const store = new TrackStore([result('/a.wav'), result('/b.wav')], runtime);
    const [aId, bId] = store.activeIds();
    store.require(aId).runtime.hidden = true;
    store.require(bId).cursorAnswers.set({ settingsSignature: 's', cursorNorm: 0.5, channels: [], windowStartNorm: 0.4, windowEndNorm: 0.6, window: 'hann' });
    store.reconcile([{ ...result('/b.wav'), analysisRevision: 1 }, result('/a.wav')], (next) => next);

    assert.equal(store.protocolIndexForId(bId), 0);
    assert.equal(store.protocolIndexForId(aId), 1);
    assert.equal(store.require(aId).runtime.hidden, true);
    assert.equal(store.require(bId).runtime.hidden, false);
    assert.equal(store.require(bId).cursorAnswers.get(), null);
});

test('TrackStore keeps the answers of a track whose result is sent again as it was when another joins or leaves; a file written since is analysed anew', () => {
    const store = new TrackStore([result('/a.wav'), result('/b.wav')], runtime);
    const [, bId] = store.activeIds(), b = store.require(bId), analysed = b.analysed;
    const answers = { settingsSignature: 's', cursorNorm: 0.5, channels: [], windowStartNorm: 0.4, windowEndNorm: 0.6, window: 'hann' };
    b.cursorAnswers.set(answers);
    store.applyAnalysisUpdate([result('/b.wav'), result('/c.wav')]);
    assert.equal(store.protocolIndexForId(bId), 0);
    assert.deepEqual([b.cursorAnswers.get(), b.analysed], [answers, analysed]);
    b.sourceChanged = true;
    store.applyAnalysisUpdate([result('/b.wav'), result('/c.wav')]);
    assert.deepEqual([b.cursorAnswers.get(), b.analysed, b.sourceChanged], [null, analysed + 1, false]);
});

test('TrackStore keeps locally removed paths tombstoned across full result updates', () => {
    const store = new TrackStore([result('/a.wav'), result('/b.wav')], runtime);
    const [aId, bId] = store.activeIds();
    store.remove(aId);

    const first = store.reconcile([result('/a.wav'), result('/b.wav')], (next) => next);
    assert.deepEqual(store.activeIds(), [bId]);
    assert.equal(store.protocolIndexForId(bId), 0);
    assert.equal(first.protocolOrderChanged, true);

    const second = store.reconcile([result('/a.wav'), result('/b.wav')], (next) => next);
    assert.deepEqual(store.activeIds(), [bId]);
    assert.deepEqual(second.added, []);
    assert.equal(second.protocolOrderChanged, false);
});

test('TrackStore reports protocol mapping changes when results reorder', () => {
    const store = new TrackStore([result('/a.wav'), result('/b.wav')], runtime);
    const reconciliation = store.reconcile([result('/b.wav'), result('/a.wav')], (next) => next);

    assert.equal(reconciliation.protocolOrderChanged, true);
});

test('TrackStore restores a locally removed path only after explicit selection', () => {
    const store = new TrackStore([result('/a.wav'), result('/b.wav')], runtime);
    const [aId, bId] = store.activeIds();
    store.remove(aId);
    store.reconcile([result('/a.wav'), result('/b.wav')], next => next);
    assert.deepEqual(store.activeIds(), [bId]);
    store.allowExplicitSelection('/a.wav');
    store.reconcile([result('/a.wav'), result('/b.wav')], next => next);
    assert.equal(store.activeIds().length, 2);
    assert.notEqual(store.activeIds()[0], aId);
    assert.equal(store.activeIds()[1], bId);
});

test('TrackStore releases inactive payloads across repeated deselection and explicit restoration', () => {
    const store = new TrackStore([result('/a.wav'), result('/b.wav')], runtime);
    const bId = store.activeIds()[1];
    for (let cycle = 0; cycle < 50; cycle++) {
        const aId = store.activeIds()[0];
        store.reconcile([result('/b.wav')], next => next);
        assert.equal(store.get(aId), undefined, 'deselection must release the old analysis payload');
        store.reconcile([result('/a.wav'), result('/b.wav')], next => next);
        const restoredId = store.activeIds()[0];
        store.remove(restoredId);
        store.allowExplicitSelection('/a.wav');
        assert.equal(store.get(restoredId), undefined, 'restoration must not retain the removed payload');
        store.reconcile([result('/a.wav'), result('/b.wav')], next => next);
        assert.equal(store.activeIds()[1], bId);
    }
});

test('TrackStore globalSpan covers visible, error-free tracks including their offsets', () => {
    const store = new TrackStore([result('/a.wav'), result('/b.wav'), result('/c.wav'), result('/d.wav')], runtime);
    const [aId, bId, cId, dId] = store.activeIds();
    store.require(aId).runtime.offsetSeconds = -0.5;
    store.require(bId).runtime.offsetSeconds = 2;
    store.require(cId).runtime.offsetSeconds = 10;
    store.require(cId).runtime.hidden = true;
    store.require(dId).result.error = 'failed';
    store.require(dId).runtime.offsetSeconds = -5;

    assert.deepEqual(store.globalSpan(), { startSec: -0.5, endSec: 3, spanSec: 3.5 });
});

test('TrackStore globalSpan falls back to a one-second span when no track is visible', () => {
    const store = new TrackStore([result('/a.wav')], runtime);
    const [aId] = store.activeIds();
    store.require(aId).runtime.hidden = true;
    assert.deepEqual(store.globalSpan(), { startSec: 0, endSec: 1, spanSec: 1 });

    store.require(aId).runtime.hidden = false;
    store.require(aId).result.durationSeconds = 0;
    store.require(aId).runtime.offsetSeconds = 4;
    assert.deepEqual(store.globalSpan(), { startSec: 4, endSec: 5, spanSec: 1 });
});

test('an analysis update keeps the audio source a track already plays from and hands back the protocol-ordered results', () => {
    const store = new TrackStore([{ ...result('/a.wav'), audioSource: 'blob:a' }], runtime);
    const [aId] = store.activeIds();
    const update = store.applyAnalysisUpdate([{ ...result('/b.wav'), audioSource: 'blob:b' }, { ...result('/a.wav', 0.9), audioSource: 'blob:new-a' }]);
    assert.equal(update.protocolOrderChanged, true);
    assert.deepEqual(update.results.map(item => item.filePath), ['/b.wav', '/a.wav']);
    assert.deepEqual(update.results.map(item => item.audioSource), ['blob:b', 'blob:a']);
    assert.equal(update.results[1].channels[0].peakAbsolute, 0.9);
    assert.equal(update.results[1].trackId, aId);
    assert.deepEqual(update.results, store.activeResults());
});

test('a new track without an audio source gets an empty one', () => {
    const store = new TrackStore([], runtime);
    const update = store.applyAnalysisUpdate([result('/a.wav')]);
    assert.equal(update.results[0].audioSource, '');
    assert.equal(update.added.length, 1);
});

test('TrackStore gives each new track the own colour least in use: a file swapped in again and again never takes the colour of the one kept', () => {
    const store = new TrackStore([result('/a.wav'), result('/b.wav')], runtime);
    const colourOf = (path: string): number | undefined => store.activeResults().map((r) => store.require(r.trackId!)).find((record) => record.result.filePath === path)?.runtime.ownColorIndex;
    assert.deepEqual([colourOf('/a.wav'), colourOf('/b.wav')], [0, 1]);
    for (const other of ['/c.wav', '/d.wav', '/e.wav', '/f.wav']) {
        store.applyAnalysisUpdate([result('/a.wav'), result(other)]);
        assert.equal(colourOf('/a.wav'), 0, 'the kept track keeps its colour');
        assert.notEqual(colourOf(other), 0, `${other} has a colour of its own`);
    }
    store.applyAnalysisUpdate([result('/a.wav'), result('/f.wav'), result('/g.wav'), result('/h.wav')]);
    assert.deepEqual(new Set(['/a.wav', '/f.wav', '/g.wav', '/h.wav'].map(colourOf)).size, 4, 'four tracks, four colours');
});

test('TrackStore gives a file opened twice two colours', () => {
    const store = new TrackStore([result('/same.wav'), result('/same.wav')], runtime);
    assert.deepEqual(store.activeIds().map((id) => store.require(id).runtime.ownColorIndex), [0, 1]);
});

