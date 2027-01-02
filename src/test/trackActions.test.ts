import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import type { ComparisonTrackState } from '../webview/runtime/common/types';
import { SelectionSync } from '../webview/runtime/common/selectionSync';
import { createTrackActions } from '../webview/runtime/tracks/trackActions';
import { createTrackLookup } from '../webview/runtime/tracks/trackLookup';
import { TrackStore } from '../webview/runtime/tracks/trackStore';

const STR = getStrings('en');
const recording = (filePath: string, more: Partial<ComparisonTrackState> = {}): ComparisonTrackState => ({ filePath, sourceVersion: 'one', durationSeconds: 10, sampleRateHz: 8000, channels: [], ...more }) as unknown as ComparisonTrackState;

function mount() {
    const opened = [recording('/a.wav'), recording('/b.wav', { sampleRateHz: 48000 }), recording('/a.wav')];
    const chosen = new SelectionSync({ rootLabel: '', listedFilePaths: [], selectedFilePaths: ['/a.wav', '/b.wav'], listsFiles: true });
    const store = new TrackStore(opened, () => ({ offsetSeconds: 0, hidden: false }), path => chosen.isPassing(path));
    const { document } = new JSDOM('<!doctype html><body><div id="stacked-wrap"><p id="track-row-0"></p><p id="track-row-1"></p><p id="track-row-2"></p></div></body>').window;
    const calls: string[] = [], changes: boolean[] = [];
    const say = (what: string) => () => { calls.push(what); };
    const tracks = createTrackLookup(store, say('out of date'));
    const actions = createTrackActions({
        document, strings: STR, store, tracks,
        selection: chosen,
        ask: none => { calls.push(none ? 'ask none' : 'ask'); }, count: () => undefined, leaving: record => { calls.push('leaves ' + record.result.filePath); },
        // (A host may answer at once with the tracks left: the one released is off by then.)
        release: path => { calls.push(`release ${path}, ${store.activeIds().length} left`); }, gone: path => { calls.push('gone ' + path); },
        changing: goingOn => { changes.push(goingOn === true); }, changed: say('table'), offsetChanged: say('offset'), syncShown: say('shown'), redraw: () => undefined, askAtCursor: say('cursor'), announce: text => { calls.push(text); }, say: text => { calls.push(text); },
    });
    const rows = () => [...document.querySelectorAll('p')].map(row => row.id.slice(-1)).join('');
    return { store, tracks, actions, chosen, calls, changes, rows, ids: store.activeIds() };
}

test('a track is found by its place, its row or its file; an answer of another version of the file is of none', () => {
    const { store, tracks, ids, calls } = mount();
    assert.equal(tracks.ofFile('/a.wav')?.id, ids[0], 'the first of a file listed twice');
    assert.equal(tracks.fromElement({ getAttribute: () => ids[1] }), ids[1]);
    assert.equal(tracks.fromElement({ getAttribute: () => 'track-99' }), null);
    assert.equal(tracks.topFrequency(), 24000);
    const closed = mount();
    closed.store.remove(closed.ids[1]);
    assert.equal(closed.tracks.topFrequency(), 24000, 'a closed recording still counts');
    assert.throws(() => tracks.runtimeAt(9), /Invalid track protocol index: 9/);
    assert.equal(tracks.ofAnswer(1, { type: 'x', sourceVersion: 'one' }), ids[1]);
    assert.equal(tracks.ofAnswer(1, { type: 'x', sourceVersion: 'two' }), null);
    assert.deepEqual(calls, []);
    assert.equal(tracks.ofAnswer(1, { type: 'x', sourceVersion: 'one', staleSource: true }), null);
    assert.deepEqual([store.require(ids[1]).sourceChanged, tracks.peakTrack(1), calls], [true, null, ['out of date']]);
    tracks.fileWritten('/a.wav');
    assert.deepEqual([store.require(ids[0]).sourceChanged, store.require(ids[2]).sourceChanged], [true, true], 'every track of the file');
});

test('after the host\'s new results the tracks answer with them: the analysis at a place, of a file, and the highest frequency', () => {
    const { store, tracks, ids } = mount();
    store.applyAnalysisUpdate([recording('/a.wav', { sampleRateHz: 44100 }), recording('/b.wav', { error: 'not read' })]);
    assert.deepEqual([tracks.resultAt(0)?.sampleRateHz, tracks.resultAt(0)?.trackId], [44100, ids[0]]);
    assert.equal(tracks.analysisOf('/a.wav')?.sampleRateHz, 44100);
    assert.equal(tracks.analysisOf('/b.wav'), undefined, 'one that failed has no analysis');
    assert.deepEqual([tracks.resultAt(2), tracks.topFrequency()], [undefined, 22050]);
});

test('the offsets are by file, none of 0', () => {
    const { tracks, actions, calls, changes } = mount();
    actions.moveBy(1, 0.01);
    assert.deepEqual([...tracks.offsets()], [['/b.wav', 0.01]]);
    assert.deepEqual(calls, ['offset', 'cursor']);
    actions.moveBy(1, -0.01);
    assert.equal(tracks.offsets().size, 0);
    calls.length = 0;
    actions.setOffset(0, 2, false);
    assert.deepEqual([tracks.offsetOf('/a.wav'), tracks.offsetOf('/none.wav'), calls], [2, 0, ['offset']], 'while it is dragged no spectrum is asked');
    assert.deepEqual(changes, [false, false, true], 'each is a change for ↶, the drag one that goes on');
});

test('a track moves one place among those shown, over a hidden one', () => {
    const { store, actions, ids, rows, calls } = mount();
    store.require(ids[1]).runtime.hidden = true;
    actions.step(ids[0], 1);
    assert.equal(rows(), '120');
    calls.length = 0;
    actions.step(ids[0], 1);
    assert.deepEqual([rows(), calls], ['120', [STR.trackLast]]);
});

test('a track taken off is let go of before it is forgotten, and leaves the table\'s choice', () => {
    const { store, actions, ids, rows, chosen, calls } = mount();
    actions.remove(ids[1]);
    assert.deepEqual([rows(), [...chosen.paths], store.activeIds()], ['02', ['/a.wav'], [ids[0], ids[2]]]);
    assert.deepEqual(calls, ['leaves /b.wav', 'release /b.wav, 2 left', 'gone /b.wav', STR.announceTrackRemoved.replace('{n}', '2'), 'shown', 'cursor']);
    calls.length = 0;
    actions.remove(ids[1]);
    assert.deepEqual(calls, [], 'once');
});

test('files shown or taken off are asked for in one request, and none where nothing changes', () => {
    const { store, actions, ids, chosen, calls } = mount();
    actions.setShown(['/a.wav'], true);
    assert.deepEqual(calls, ['table']);
    store.require(ids[0]).runtime.hidden = true;
    calls.length = 0;
    actions.setShown(['/a.wav', '/c.wav', '/d.wav'], true);
    assert.deepEqual([store.require(ids[0]).runtime.hidden, calls], [false, ['shown', 'ask', 'table']]);
    calls.length = 0;
    actions.setShown(['/c.wav', '/d.wav', '/e.wav'], false);
    assert.deepEqual([[...chosen.paths], calls], [['/a.wav', '/b.wav'], ['ask', 'table']]);
    calls.length = 0;
    actions.select(['/b.wav'], true);
    assert.deepEqual([[...chosen.paths], calls], [['/b.wav'], ['ask']]);
    actions.hideAll();
    assert.deepEqual([chosen.paths.length, calls.at(-1)], [0, 'ask none']);
});

test('a track put back stands where it stood, in the rows and in what the host is asked; one chosen anew stands last (#1503)', () => {
    const rule = 'Rule: a recording that comes back to the comparison stands where it did. Fix: puttingBack() in trackActions.ts, returnsAfter() in trackStore.ts';
    const { store, actions, chosen } = mount();
    const files = (): string[] => store.displayOrder.map(id => store.require(id).result.filePath);
    const answer = (): void => { store.applyAnalysisUpdate(chosen.paths.map(path => recording(path))); };
    answer();
    assert.deepEqual(files(), ['/a.wav', '/b.wav']);
    const { files: stood } = actions.stand();
    actions.setShown(['/c.wav'], true);
    actions.setShown(['/a.wav'], false);
    answer();
    assert.deepEqual(files(), ['/b.wav', '/c.wav']);
    assert.deepEqual(actions.puttingBack(stood, () => actions.setShown(['/a.wav'], true)), ['/a.wav']);
    assert.deepEqual(chosen.paths, ['/a.wav', '/b.wav', '/c.wav'], rule);
    answer();
    assert.deepEqual(files(), ['/a.wav', '/b.wav', '/c.wav'], rule);
    // Taken off and chosen again by hand: it is the last one chosen.
    actions.setShown(['/a.wav'], false);
    answer();
    actions.setShown(['/a.wav'], true);
    answer();
    assert.deepEqual([chosen.paths, files()], [['/b.wav', '/c.wav', '/a.wav'], ['/b.wav', '/c.wav', '/a.wav']]);
    // Rows put in another order by hand: it comes back among them as they stood.
    actions.reorder(store.displayOrder[2], store.displayOrder[0]);
    const { files: moved } = actions.stand();
    assert.deepEqual(moved, ['/a.wav', '/b.wav', '/c.wav']);
    actions.setShown(['/b.wav'], false);
    answer();
    actions.puttingBack(moved, () => actions.setShown(['/b.wav'], true));
    answer();
    assert.deepEqual(files(), ['/a.wav', '/b.wav', '/c.wav'], rule);
});

test('a track put back and taken off again before the host answered has no place kept: opened later by the host, it stands last (#1503)', () => {
    const takeOff: Array<[string, (actions: ReturnType<typeof mount>['actions']) => void]> = [
        ['setShown', actions => actions.setShown(['/a.wav'], false)], ['hideAll', actions => actions.hideAll()], ['select, replacing', actions => actions.select(['/b.wav'], true)],
    ];
    for (const [name, off] of takeOff) {
        const { store, actions, chosen } = mount();
        store.applyAnalysisUpdate([recording('/b.wav')]);
        chosen.remove('/a.wav');
        actions.puttingBack(['/a.wav', '/b.wav'], () => actions.setShown(['/a.wav'], true));
        off(actions);
        store.applyAnalysisUpdate([recording('/b.wav')]);
        store.applyAnalysisUpdate([recording('/b.wav'), recording('/c.wav'), recording('/a.wav')]);
        assert.deepEqual(store.displayOrder.map(id => store.require(id).result.filePath), ['/b.wav', '/c.wav', '/a.wav'], `${name}. Rule: one chosen anew stands last. Fix: takeOff() and clear() in trackActions.ts`);
    }
});

test('seven recordings looked at in turn leave the tracks as they are, with the last one alone under them; kept, it is a track', () => {
    const { store, actions, chosen, changes } = mount(), rule = 'Rule: a look adds no track, and the next takes its place (docs/design-spec.md D11). Fix: look() in src/webview/runtime/tracks/trackActions.ts';
    const answer = (): void => { const asked = chosen.nextRequest('s').filePaths; chosen.noteAnswer(asked, asked); chosen.adoptHostSelection(asked); store.applyAnalysisUpdate(asked.map(path => recording(path))); };
    const drawn = (): string[] => store.displayOrder.map(id => store.require(id).result.filePath);
    for (let n = 1; n <= 7; n += 1) {
        actions.look(`/look${n}.wav`);
        answer();
        assert.deepEqual([[...chosen.paths], drawn(), actions.stand().files], [['/a.wav', '/b.wav'], ['/a.wav', '/b.wav', `/look${n}.wav`], ['/a.wav', '/b.wav']], rule);
    }
    assert.deepEqual(changes, [], `${rule}: no edit to undo`);
    const looked = store.displayOrder.find(id => store.isPassing(id))!;
    actions.step(store.displayOrder[1], 1);
    assert.equal(store.displayOrder.at(-1), looked, `${rule}: it stays under the tracks`);
    actions.setShown(['/c.wav'], true);
    answer();
    assert.deepEqual([drawn().slice(-2), chosen.passing], [['/c.wav', '/look7.wav'], '/look7.wav'], `${rule}: a track added stands over it`);
    actions.keep(looked);
    assert.deepEqual([chosen.passing, [...chosen.paths], store.isPassing(looked), changes.length], [null, ['/a.wav', '/b.wav', '/c.wav', '/look7.wav'], false, 1], 'Rule: kept, it is a track, which ↶ takes back. Fix: keep() in trackActions.ts');
    // (As ↶ does of one kept: it is looked at again.)
    actions.look('/look7.wav');
    assert.deepEqual([chosen.passing, chosen.paths.includes('/look7.wav')], ['/look7.wav', false]);
    actions.remove(looked);
    assert.deepEqual([chosen.passing, drawn()], [null, ['/a.wav', '/b.wav', '/c.wav']], rule);
});

test('the host\'s answer never makes a track of one looked at, late or early', () => {
    const { chosen } = mount(), rule = 'Rule: a look is no track, whatever the host reports of it. Fix: adoptHostSelection in src/webview/runtime/common/selectionSync.ts';
    const answer = (...paths: string[]): string[] => { chosen.noteAnswer(paths, paths); chosen.adoptHostSelection(paths); return [...chosen.paths]; };
    chosen.lookAt('/x.wav');
    assert.deepEqual([answer('/a.wav'), chosen.passing], [['/a.wav'], '/x.wav'], `${rule} (an answer sent before it was asked for)`);
    assert.deepEqual([answer('/a.wav', '/x.wav'), chosen.nextRequest('s').passing], [['/a.wav'], '/x.wav'], rule);
    chosen.lookAt('/y.wav');
    assert.deepEqual([answer('/a.wav', '/x.wav'), chosen.isPassing('/x.wav')], [['/a.wav'], true], `${rule} (the one before, still reported)`);
    assert.deepEqual([answer('/a.wav', '/y.wav'), chosen.isPassing('/x.wav')], [['/a.wav'], false], rule);
    assert.deepEqual([answer('/a.wav', '/x.wav'), chosen.passing], [['/a.wav', '/x.wav'], null], 'Rule: opened again by hand it is a track, and a look the host let go is none. Fix: selectionSync.ts');
});
