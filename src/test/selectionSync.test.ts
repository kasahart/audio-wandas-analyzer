import assert from 'node:assert/strict';
import test from 'node:test';
import { SelectionSync } from '../webview/runtime/common/selectionSync';

function setup(overrides: Partial<ConstructorParameters<typeof SelectionSync>[0]> = {}) {
    return new SelectionSync({ rootLabel: '/data', listedFilePaths: ['a.wav', 'b.wav', 'c.wav'], selectedFilePaths: [], listsFiles: true, ...overrides });
}

test('the bootstrap selection keeps its string paths, in order, once each', () => {
    const selection = setup({ selectedFilePaths: ['b.wav', 7, 'a.wav', 'b.wav'] });
    assert.deepEqual(selection.paths, ['b.wav', 'a.wav']);
    assert.equal(selection.listedCount, 3);
    assert.equal(selection.rootLabel, '/data');
});

test('a page that lists no files counts none, whatever it was opened with', () => {
    assert.equal(setup({ listsFiles: false }).listedCount, 0);
});

test('a table of conditions beside the recordings is not one of them: "Recordings: N" says as many as the entry table has rows', () => {
    const selection = setup({ listedFilePaths: ['a.wav', 'b.wav', 'scores.csv'] });
    assert.equal(selection.listedCount, 2);
    selection.showListing('/other', ['1.wav', 'scores.csv', 'notes.tsv'], true);
    assert.equal(selection.listedCount, 1);
});

test('a CSV whose first rows were read as a signal is counted with the recordings', () => {
    const selection = setup({ listedFilePaths: ['1.csv', '2.csv', 'scores.csv'] });
    assert.equal(selection.listedCount, 0);
    assert.equal(selection.recount(path => /^[12]/.test(path)), 0, 'what the count was: there was nothing to offer');
    assert.equal(selection.listedCount, 2);
    assert.equal(selection.recount(path => /^[12]/.test(path)), null, 'nothing changed');
    selection.showListing('/d', ['1.csv', '2.csv', 'scores.csv', 'rpm.csv'], false);
    assert.equal(selection.listedCount, 2, 'a table joining them: the recordings already read stay counted');
    selection.showListing('/other', ['1.csv'], true);
    assert.equal(selection.listedCount, 0, 'a new folder: its CSVs are not read yet');
});

test('a new folder starts with no tracks; files listed beside it keep them', () => {
    const selection = setup({ selectedFilePaths: ['a.wav'] });
    selection.showListing('more', ['1.wav', '2.wav', '3.wav', '4.wav', '5.wav'], false);
    assert.deepEqual(selection.paths, ['a.wav']);
    assert.equal(selection.listedCount, 5);
    assert.equal(selection.rootLabel, 'more');
    selection.showListing('/other', ['1.wav', '2.wav'], true);
    assert.deepEqual(selection.paths, []);
    assert.equal(selection.listedCount, 2);
});

test('only files the host newly reports selected are returned; the reported list becomes the tracks', () => {
    const selection = setup();
    assert.deepEqual(selection.adoptHostSelection(['a.wav', 'b.wav']), ['a.wav', 'b.wav']);
    selection.remove('b.wav');
    // An update that crossed the removal still reports b.wav: it is not new.
    assert.deepEqual(selection.adoptHostSelection(['a.wav', 'b.wav', 'c.wav']), ['c.wav']);
    assert.deepEqual(selection.paths, ['a.wav', 'b.wav', 'c.wav']);
});

test('each request to analyse the tracks has its own id and a copy of the paths', () => {
    const selection = setup({ selectedFilePaths: ['a.wav'] });
    const first = selection.nextRequest('s1');
    const second = selection.nextRequest('s1', true);
    assert.deepEqual(first, { requestId: 'selection-s1-1', filePaths: ['a.wav'] });
    assert.deepEqual(second, { requestId: 'selection-s1-2', filePaths: ['a.wav'], clearAll: true });
    selection.add('b.wav');
    assert.deepEqual(first.filePaths, ['a.wav']);
});

test('a file chosen is on its way only until the host answers for it, so the count never waits for good (#853)', () => {
    const selection = setup({ selectedFilePaths: ['a.wav', 'b.wav'] });
    // Not asked for by this page (its tracks came with it): nothing is on its way.
    assert.deepEqual(selection.readProgress(() => false), { read: 2, total: 2 });
    selection.nextRequest('s1');
    assert.deepEqual(selection.readProgress(() => false), { read: 0, total: 2 });
    assert.deepEqual(selection.readProgress(path => path === 'a.wav'), { read: 1, total: 2 });
    // The browser build: a.wav in, b.wav still loading (the host reports it selected, with no result yet).
    selection.noteAnswer(['a.wav'], ['a.wav', 'b.wav']);
    assert.deepEqual(selection.readProgress(path => path === 'a.wav'), { read: 1, total: 2 });
    // An answer that crossed a removal: b.wav has a result the track store keeps off (no track): answered all the same.
    selection.noteAnswer(['a.wav', 'b.wav'], ['a.wav', 'b.wav']);
    assert.deepEqual(selection.readProgress(path => path === 'a.wav'), { read: 2, total: 2 });
    // A cancelled analysis: the host no longer reports the files it did not analyse.
    selection.add('c.wav');
    selection.nextRequest('s1');
    selection.noteAnswer(['a.wav'], ['a.wav']);
    assert.deepEqual(selection.readProgress(path => path === 'a.wav'), { read: 3, total: 3 });
    assert.deepEqual(setup().readProgress(() => false), { read: 0, total: 0 });
});
