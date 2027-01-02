import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import {
    BACKEND_ERROR_KINDS, BackendKilledError, BackendRequestError, settleBackendRequest, userErrorText,
    type BackendErrorKind, type PendingBackendRequest,
} from '../shared/protocol/backendProtocol';
import { BACKEND_PROTOCOL_SCHEMA } from '../shared/protocol/generated/backendProtocolSchema';
import { ComparisonSessionController, type ComparisonSessionPorts, type SessionPublication } from '../shared/session/comparisonSessionController';
import { spectrogramFailureText } from '../webview/runtime/tracks/spectrogramRaster';
import { LoadFailures } from '../webview/runtime/web/staticSources';

const SCIPY = 'recipe error: Recipe operation failed\nCause: Parameter n must be >= ceil(m_num/2) = 32!';
const en = getStrings('en');
const ja = getStrings('ja');

/** The error a host's request rejects with when the backend answers `payload`. */
function rejectedWith(payload: unknown): Error {
    let rejected: Error | undefined;
    const pending = new Map<string, PendingBackendRequest<unknown>>([['r1', { command: 'track-detail', complete: () => undefined, reject: (error) => { rejected = error; } }]]);
    settleBackendRequest(pending, 'r1', { error: payload }, payload);
    assert.ok(rejected);
    return rejected;
}

test('a backend error reads as the summary of its kind in the UI language, then the backend text', () => {
    const error = rejectedWith({ code: 'input-error', kind: 'analysis-settings', message: SCIPY });

    assert.equal(userErrorText(error, en), `These settings don't fit this file (e.g. its length or sample rate). Review the settings, Recipe or region.\n${SCIPY}`);
    assert.equal(userErrorText(error, ja), `この解析設定はこのファイルに合いません（長さやサンプリング周波数など）。設定・Recipe・区間を見直してください。\n${SCIPY}`);
});

test('the settings summary names no single cause: a filter cutoff above Nyquist is not fixed by a smaller FFT', () => {
    for (const strings of [en, ja]) assert.doesNotMatch(strings.errorAnalysisSettings, /FFT/);
});

test('every error kind has its own summary in English and Japanese', () => {
    const summaries = (strings: typeof en) => BACKEND_ERROR_KINDS.map((kind: BackendErrorKind) =>
        userErrorText(new BackendRequestError('internal-error', kind, 'detail'), strings).split('\n'));
    for (const strings of [en, ja]) {
        const lines = summaries(strings);
        assert.ok(lines.every(([summary, detail]) => summary && detail === 'detail'));
        assert.equal(new Set(lines.map(([summary]) => summary)).size, BACKEND_ERROR_KINDS.length);
    }
    assert.ok(summaries(ja).every(([summary], index) => summary !== summaries(en)[index][0]), 'Japanese is not the English text');
});

test('the summary comes from the backend error in the cause chain; other errors keep their own message', () => {
    const backend = new BackendRequestError('internal-error', 'out-of-memory', 'Unable to allocate 8.00 GiB');
    const wrapped = new Error('analysis failed', { cause: backend });

    assert.equal(userErrorText(wrapped, ja), `${ja.errorOutOfMemory}\nUnable to allocate 8.00 GiB`);
    assert.equal(userErrorText(new Error('Python backend exited'), ja), 'Python backend exited');
    assert.equal(userErrorText('plain', en), 'plain');
});

test('a CSV that is no recording says which row to change, in the UI language and without the general summary (#1239)', () => {
    const faults = BACKEND_PROTOCOL_SCHEMA.$defs.BackendErrorPayload.properties.csv.properties.fault.enum;
    const said = (strings: typeof en, fault: typeof faults[number]): string => userErrorText(rejectedWith({
        code: 'input-error', kind: 'invalid-input', message: 'English', csv: { fault, line: 7, count: 3, found: 4, expected: 2, column: '$& V', value: '1,5' },
    }), strings);
    for (const strings of [en, ja]) {
        const texts = faults.map(fault => said(strings, fault));
        assert.equal(new Set(texts).size, faults.length);
        for (const text of texts) assert.doesNotMatch(text, /[{}]|English/, 'Fix: csvRecording… in src/shared/i18n/strings.ts');
    }
    assert.equal(said(ja, 'text-cell'), 'この CSV の「$& V」列は、7 行目が文字です（1,5）。時刻より右の列は数値だけにしてください。');
});

test('a killed Python process reads as memory running out, with the recordings it was working on (#1221)', () => {
    const killed = (files: string[]) => new Error('analysis failed', { cause: new BackendKilledError('PythonBackendServer exited unexpectedly (signal SIGKILL)', files) });
    for (const strings of [en, ja]) {
        const text = userErrorText(killed(['3h $& stereo.wav', 'b.wav']), strings);
        assert.ok(text.includes('3h $& stereo.wav, b.wav'), text);
        for (const said of [text, userErrorText(killed([]), strings)]) assert.doesNotMatch(said, /SIGKILL|PythonBackendServer|\{files\}/, 'Fix: backendProtocol.ts userErrorText');
    }
});

test('a failed spectrogram request reaches the lane as the localized summary with the backend text as detail', async () => {
    const published: SessionPublication[] = [];
    const announced: string[] = [];
    const ports = {
        strings: ja,
        scope: () => ({ isCurrent: () => true, canPublish: () => true }),
        publish: (message: SessionPublication) => { published.push(message); },
        stftOptions: () => undefined,
        lazyContext: () => ({ analysisRevision: 0 }),
        lazyFailed: (_request: unknown, reason: string) => { announced.push(reason); },
        client: {
            requestTrackAnswers: () => Promise.reject(rejectedWith({ code: 'input-error', kind: 'analysis-settings', message: SCIPY })),
        },
    } as unknown as ComparisonSessionPorts;

    await new ComparisonSessionController(ports).handle({
        type: 'request-track-detail', requestId: 'd1', analysisId: 'a', settingsSignature: 's', trackIndex: 0, filePath: '/short.wav', sourceVersion: undefined, answers: 'log',
    });

    const expected = `${ja.errorAnalysisSettings}\n${SCIPY}`;
    assert.deepEqual(announced, [expected]);
    assert.equal(published.length, 1);
    assert.deepEqual(published[0], {
        type: 'track-detail-error', requestId: 'd1', analysisId: 'a', settingsSignature: 's', trackIndex: 0, filePath: '/short.wav', error: expected,
    });
});

test('the spectrogram lane draws the summary on the first line and the backend text on the second', () => {
    const reason = userErrorText(new BackendRequestError('input-error', 'analysis-settings', 'Parameter n must be >= ceil(m_num/2) = 32!'), en);

    assert.equal(spectrogramFailureText(en, reason),
        `Spectrogram failed: ${en.errorAnalysisSettings}\nParameter n must be >= ceil(m_num/2) = 32!`);
    assert.equal(spectrogramFailureText(ja, userErrorText(new BackendRequestError('input-error', 'analysis-settings', 'x'), ja)),
        `スペクトログラムを計算できませんでした: ${ja.errorAnalysisSettings}\nx`);
    assert.equal(spectrogramFailureText(en, 'no host'), 'Spectrogram failed: no host');
});

test('a browser load failure is announced with the localized summary and the Worker text', () => {
    const failures = new LoadFailures();
    failures.add('a.wav', new BackendRequestError('input-error', 'unreadable-file', 'Unable to read audio: invalid or unsupported data'), '/sources/a.wav');

    assert.equal(failures.announcement(ja, 'a.wav', 0), ja.browserFileFailed.replace('{file}', 'a.wav')
        .replace('{error}', `${ja.errorUnreadableFile}\nUnable to read audio: invalid or unsupported data`));
});
