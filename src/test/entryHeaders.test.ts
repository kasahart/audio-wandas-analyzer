import assert from 'node:assert/strict';
import test from 'node:test';
import { createHeaderProbe } from '../webview/runtime/entry/entryHeaders';

test('headers are asked for once per file not read yet; answers of another request are stale', () => {
    const probe = createHeaderProbe();
    let ids = 0;
    const nextId = (): string => `probe-${++ids}`;
    assert.deepEqual(probe.start(['/a', '/b'], nextId), { type: 'entry-probe', requestId: 'probe-1', filePaths: ['/a', '/b'] });
    assert.deepEqual(probe.progress(), { done: 0, total: 2 });
    assert.equal(probe.take({ type: 'entry-probe-result', requestId: 'probe-0', filePath: '/a', channels: 2 }), 'stale');
    assert.equal(probe.take({ type: 'entry-probe-result', requestId: 'probe-1', filePath: '/a', channels: 2, durationS: 3 }), 'result');
    assert.equal(probe.take({ type: 'entry-probe-result', requestId: 'probe-1', filePath: '/b', error: 'not audio' }), 'result');
    assert.deepEqual(probe.progress(), { done: 2, total: 2 });
    assert.equal(probe.channels.get('/a'), 2);
    assert.deepEqual(probe.info.get('/a'), { durationS: 3 });
    // The host says the file has a calibration for its second channel now: its information says so, its header as it was.
    const second = { channelIndex: 1, source: 'manual' as const, factor: 10, unit: 'Pa', referenceValue: 2e-5 };
    probe.calibrated('/a', [second]);
    assert.deepEqual(probe.info.get('/a'), { durationS: 3, calibrated: [second] });
    assert.deepEqual(probe.calibrations(['/a', '/b', '/a']), [{ path: '/a', channels: [second] }, { path: '/b', channels: null }]);
    assert.equal(probe.errors.get('/b'), 'not audio');
    assert.equal(probe.take({ type: 'entry-probe-done', requestId: 'probe-1' }), 'done');
    assert.equal(probe.progress(), null);
    assert.equal(probe.start(['/a', '/b'], nextId), null, 'every header is read: nothing is asked');
    assert.equal(ids, 1, 'no request id is spent on nothing');
    assert.deepEqual(probe.start(['/a', '/c'], nextId)?.filePaths, ['/c']);
    assert.equal(probe.cancel(), true);
    assert.equal(probe.cancel(), false);
    assert.equal(probe.take({ type: 'entry-probe-result', requestId: 'probe-2', filePath: '/c', channels: 1 }), 'stale');
    probe.clear();
    assert.equal(probe.channels.size + probe.errors.size + probe.info.size, 0);
});

test('a file written again is read again, and keeps what its header said until the new one is in: its rows and channels do not go and come back', () => {
    let written = 0;
    const probe = createHeaderProbe(path => (path === '/a' ? written : 0));
    let ids = 0;
    const nextId = (): string => `probe-${++ids}`;
    probe.start(['/a', '/b'], nextId);
    probe.take({ type: 'entry-probe-result', requestId: 'probe-1', filePath: '/a', channels: 2, durationS: 3 });
    probe.take({ type: 'entry-probe-result', requestId: 'probe-1', filePath: '/b', channels: 1, durationS: 5 });
    probe.take({ type: 'entry-probe-done', requestId: 'probe-1' });
    written++;
    assert.equal(probe.channels.get('/a'), 2, 'still two channels while it is read again');
    assert.deepEqual(probe.info.get('/a'), { durationS: 3 });
    assert.deepEqual(probe.start(['/a', '/b'], nextId)?.filePaths, ['/a'], 'only the file written again is asked for');
    probe.take({ type: 'entry-probe-result', requestId: 'probe-2', filePath: '/a', channels: 1, durationS: 4 });
    assert.equal(probe.channels.get('/a'), 1, 'the new header');
    assert.deepEqual(probe.info.get('/a'), { durationS: 4 });
    probe.take({ type: 'entry-probe-done', requestId: 'probe-2' });
    assert.equal(probe.start(['/a', '/b'], nextId), null, 'read once: not asked for again');
});

test('a header asked for before the file was written again is not taken for the new file\'s: it is read once more', () => {
    let written = 0;
    const probe = createHeaderProbe(() => written);
    probe.start(['/a'], () => 'probe-1');
    written++;
    probe.take({ type: 'entry-probe-result', requestId: 'probe-1', filePath: '/a', channels: 2, durationS: 3 });
    probe.take({ type: 'entry-probe-done', requestId: 'probe-1' });
    assert.equal(probe.channels.get('/a'), 2, 'shown meanwhile');
    assert.deepEqual(probe.start(['/a'], () => 'probe-2')?.filePaths, ['/a'],
        'Rule: an answer is of the version it was asked under (docs/plot-layers.md, layer 1). Fix: the version take() keeps in src/webview/runtime/entry/entryHeaders.ts');
});

test('a CSV is listed once its first rows are read as a recording, a table never, and one whose reading was stopped as the other files not read are', () => {
    let version = 0;
    const probe = createHeaderProbe(() => version);
    const listed = (): string[] => ['/a.wav', '/s.csv', '/t.csv'].filter(probe.isRecording);
    assert.deepEqual(listed(), ['/a.wav'], 'nothing is read yet: a CSV may be a table');
    probe.start(['/a.wav', '/s.csv', '/t.csv'], () => 'p1');
    probe.take({ type: 'entry-probe-result', requestId: 'p1', filePath: '/s.csv', channels: 2 });
    probe.take({ type: 'entry-probe-result', requestId: 'p1', filePath: '/t.csv', table: true });
    probe.take({ type: 'entry-probe-result', requestId: 'p1', filePath: '/a.wav', channels: 1 });
    probe.take({ type: 'entry-probe-done', requestId: 'p1' });
    assert.deepEqual(listed(), ['/a.wav', '/s.csv']);
    assert.equal(probe.isTable('/t.csv'), true);
    assert.equal(probe.start(['/a.wav', '/s.csv', '/t.csv'], () => 'p2'), null, 'a table is read: not asked for again');
    // Written again, each as the other.
    version = 1;
    probe.start(['/s.csv', '/t.csv'], () => 'p3');
    probe.take({ type: 'entry-probe-result', requestId: 'p3', filePath: '/s.csv', table: true });
    probe.take({ type: 'entry-probe-result', requestId: 'p3', filePath: '/t.csv', channels: 3 });
    assert.deepEqual(listed(), ['/a.wav', '/t.csv']);
    assert.equal(probe.channels.has('/s.csv'), false, 'a table has no channels');
    probe.clear();
    probe.start(['/s.csv'], () => 'p4');
    probe.cancel();
    assert.deepEqual(listed(), ['/a.wav', '/s.csv', '/t.csv']);
});
