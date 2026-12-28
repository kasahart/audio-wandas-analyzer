/**
 * A lane's lazy answers are of the file version its track shows (class sweep 2, #8): every request names the track's
 * sourceVersion (a required key, so no request can leave it out), the backend answers only of that version
 * (stale-source otherwise, python-backend/test_analysis_engine.py), the answers are kept under it, and an answer of
 * another version is never drawn over the track: the file rewritten (recorded again) under a track never mixes two
 * versions on one screen.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
const getStringsEn = () => getStrings('en');
import type { PairSourceRef, SpectrumSliceRequest, TrackDetailRequest } from '../shared/utils/audioTarget';
import { isRequestPairSpectrumMessage, isRequestTrackDetailMessage } from '../shared/utils/audioTarget';
import { isOfShownVersion } from '../webview/runtime/tracks/lazyResponses';
import { answerKey, createAnswerStore, FAILED_RETRY_MS } from '../webview/runtime/common/answerStore';
import { BackendRequestError } from '../shared/protocol/backendProtocol';
import { ComparisonSessionController, type ComparisonSessionPorts, type SessionPublication } from '../shared/session/comparisonSessionController';
import { mock } from 'node:test';

const repoRoot = path.resolve(__dirname, '..', '..');

test('every lane request names the version of its file: a request without one does not compile', () => {
    // @ts-expect-error sourceVersion is required
    const detail: TrackDetailRequest = { type: 'request-track-detail', requestId: 'r', analysisId: 'a', settingsSignature: 's', trackIndex: 0, filePath: '/a.wav', answers: 'log' };
    // @ts-expect-error sourceVersion is required
    const slice: SpectrumSliceRequest = { type: 'request-spectrum-slice', requestId: 'r', analysisId: 'a', settingsSignature: 's', trackIndex: 0, filePath: '/a.wav', cursorNorm: 0.5 };
    // @ts-expect-error sourceVersion is required
    const source: PairSourceRef = { filePath: '/a.wav', channelIndex: 0, offsetSeconds: 0 };
    void [detail, slice, source];
    assert.equal(isRequestTrackDetailMessage({ ...detail, sourceVersion: 7 }), false, 'a version is a string');
    assert.equal(isRequestPairSpectrumMessage({ type: 'request-pair-spectrum', requestId: 'r', analysisId: 'a', settingsSignature: 's',
        reference: { ...source, sourceVersion: 'v1' }, responses: [{ ...source, sourceVersion: 'v1' }], answers: 'log' }), true);
});

test('an answer of another version than the track shows is not drawn; a track with no version takes any', () => {
    assert.equal(isOfShownVersion({ sourceVersion: 'v1' }, { sourceVersion: 'v1' }), true);
    assert.equal(isOfShownVersion({ sourceVersion: 'v1' }, { sourceVersion: 'v2' }), false, 'the file was analysed again since');
    assert.equal(isOfShownVersion({ sourceVersion: 'v1' }, {}), false, 'an answer that names no version is not of v1');
    assert.equal(isOfShownVersion({}, { sourceVersion: 'v2' }), true);
    // The STFT is the backend's own word for the one it computed with (stftSignature), never the settings it echoes.
    assert.equal(isOfShownVersion({ sourceVersion: 'v1', stftSignature: '1024/256/hann' }, { sourceVersion: 'v1', stftSignature: '4096/1024/hann' }), false, 'computed with another STFT');
    assert.equal(isOfShownVersion({ sourceVersion: 'v1', stftSignature: '1024/256/hann' }, { sourceVersion: 'v1', stftSignature: '1024/256/hann' }), true);
    assert.equal(isOfShownVersion({ sourceVersion: 'v1', stftSignature: '1024/256/hann' }, { sourceVersion: 'v1' }), true, 'a waveform answer has no STFT');
});

test('each lane answer handler of the track view passes the one version gate', () => {
    const text = readFileSync(path.join(repoRoot, 'src/webview/runtime/comparisonRuntime.ts'), 'utf8');
    const lookup = readFileSync(path.join(repoRoot, 'src/webview/runtime/tracks/trackLookup.ts'), 'utf8');
    const gate = lookup.slice(lookup.indexOf('ofAnswer('), lookup.indexOf('fileWritten('));
    assert.match(gate, /isOfShownVersion\(record\.result, answer\)/);
    const at = text.indexOf(`msg.type !== 'track-answers-result'`);
    assert.ok(at > 0, 'track-answers-result');
    assert.match(text.slice(at, text.indexOf('messaging.onMessage', at)), /tracks\.ofAnswer\(msg\.trackIndex, msg\)/, 'track-answers-result goes through the version gate');
    // The cursor spectrum's answers are taken in by tracks/cursorAnswers.ts, which is handed the gate.
    const cursor = readFileSync(path.join(repoRoot, 'src/webview/runtime/tracks/cursorAnswers.ts'), 'utf8');
    assert.match(text, /trackOf: tracks\.ofAnswer,/, 'cursor-answers-result is given the version gate');
    assert.match(cursor.slice(cursor.indexOf(`msg.type !== 'cursor-answers-result'`)), /^[\s\S]*?deps\.trackOf\(msg\.trackIndex, msg\)[\s\S]*?cursorAnswers\.set\(/, 'cursor-answers-result goes through the version gate');
    // The requests of a track's data name the version of its file: the cursor spectrum's in tracks/cursorAnswers.ts, a row's in screens/trackRows.ts.
    const requests = [...cursor.matchAll(/type: 'request-spectrum-slice',[\s\S]*?\}\);/g)];
    assert.equal(requests.length, 1);
    for (const request of requests) assert.match(request[0], /sourceVersion: /, request[0].slice(0, 60));
    const rows = readFileSync(path.join(repoRoot, 'src/webview/screens/trackRows.ts'), 'utf8');
    const rowRequests = [...rows.matchAll(/type: 'request-track-detail', requestId,[\s\S]*?\}\);/g)];
    assert.equal(rowRequests.length, 1);
    assert.match(rowRequests[0][0], /sourceVersion: track\.sourceVersion/);
});

test('the host says which failures asking again cannot mend: a file changed since its track was analysed', async () => {
    const published: SessionPublication[] = [];
    let code: 'stale-source' | 'input-error' = 'stale-source';
    const fail = () => Promise.reject(new BackendRequestError(code, 'invalid-input', 'a.wav changed on disk since it was analysed'));
    const ports = {
        strings: getStringsEn(),
        scope: () => ({ isCurrent: () => true, canPublish: () => true }),
        publish: (message: SessionPublication) => { published.push(message); },
        stftOptions: () => undefined,
        lazyContext: () => ({ analysisRevision: 0 }),
        client: { requestTrackAnswers: fail, requestPairAnswers: fail },
    } as unknown as ComparisonSessionPorts;
    const controller = new ComparisonSessionController(ports);
    const detail = { type: 'request-track-detail' as const, requestId: 'd', analysisId: 'a', settingsSignature: 's', trackIndex: 0, filePath: '/a.wav', sourceVersion: 'v1', answers: 'log' as const };
    await controller.handle(detail);
    const source = { filePath: '/a.wav', sourceVersion: 'v1', channelIndex: 0, offsetSeconds: 0 };
    await controller.handle({ type: 'request-pair-spectrum', requestId: 'p', analysisId: 'a', settingsSignature: 's', reference: source, responses: [source], answers: 'log' });
    assert.deepEqual(published.map(message => [message.type, 'staleSource' in message && message.staleSource]),
        [['track-detail-error', true], ['pair-spectrum-error', true]]);
    published.length = 0;
    code = 'input-error';
    await controller.handle({ ...detail, requestId: 'd2' });
    assert.deepEqual(published.map(message => [message.type, 'staleSource' in message]), [['track-detail-error', false]], 'a passing failure is asked again as before');
});

test('a lasting failure is not asked again after the pause, and nobody is told to ask', () => {
    mock.timers.enable({ apis: ['setTimeout'] });
    try {
        let clock = 0, told = 0;
        const store = createAnswerStore<number>({ capacity: 4, now: () => clock, retried: () => { told++; } });
        const key = answerKey({ ask: 'pair', version: { by: 'request' } });
        store.ask(key);
        store.fail(key, 'changed', true);
        clock += FAILED_RETRY_MS * 10;
        mock.timers.tick(FAILED_RETRY_MS * 10);
        assert.equal(store.ask(key), false);
        assert.equal(store.reason(key), 'changed');
        assert.equal(told, 0);
        store.fail(key, 'busy');
        mock.timers.tick(FAILED_RETRY_MS + 20);
        clock += FAILED_RETRY_MS;
        assert.equal(told, 1);
        assert.equal(store.ask(key), true, 'a passing failure is asked again');
    } finally {
        mock.timers.reset();
    }
});

test('a track told its file changed asks nothing more until analysed again, and offers the one way on', () => {
    const lookup = readFileSync(path.join(repoRoot, 'src/webview/runtime/tracks/trackLookup.ts'), 'utf8');
    const gate = lookup.slice(lookup.indexOf('ofAnswer('), lookup.indexOf('fileWritten('));
    assert.match(gate, /answer\.staleSource[\s\S]*record\.sourceChanged = true/);
    // Its rows are told (a row drawn of what is kept is never read, and no zoom window is asked: screens/trackRowsScreen.ts),
    // its cursor spectrum is not asked, and its peak is read by no region.
    assert.match(readFileSync(path.join(repoRoot, 'src/webview/runtime/tracks/shownRows.ts'), 'utf8'), /changed: !!record\.sourceChanged/, 'the rows are told the file changed');
    assert.match(readFileSync(path.join(repoRoot, 'src/webview/screens/trackRowsScreen.ts'), 'utf8'), /zoomWindow: \(track, whole, width\) => \(rowOf\(track\)\?\.changed \? null :/, 'no zoom window asked');
    assert.match(readFileSync(path.join(repoRoot, 'src/webview/runtime/tracks/cursorAnswers.ts'), 'utf8'), /!record\.runtime\.hidden && !record\.result\.error && !record\.sourceChanged;/, 'no cursor spectrum asked');
    assert.match(lookup.slice(lookup.indexOf('peakTrack(')), /^[^}]*if \(!record \|\| record\.sourceChanged\) return null;/, 'no peak read');
    const store = readFileSync(path.join(repoRoot, 'src/webview/runtime/tracks/trackStore.ts'), 'utf8');
    assert.match(store.slice(store.indexOf('private clearAnalysisState')), /^[\s\S]*?record\.sourceChanged = false/, 'analysed again: the track asks again');
});
