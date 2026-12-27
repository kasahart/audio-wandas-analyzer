import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SPECTROGRAM_SETTINGS } from '../shared/analysis/analysisTypes';
import { parsePanelMessage } from '../shared/protocol/panelMessages';

test('parsePanelMessage returns discriminated messages for controller dispatch', () => {
    const messages: unknown[] = [
        { type: 'analyze-selected-files', requestId: 'r1', filePaths: ['/tmp/a.wav'] },
        { type: 'select-python-environment' },
        { type: 'select-target', targetKind: 'directory' },
        { type: 'open-samples', set: 'monitor' },
        {
            type: 'comparison-panel-ready',
            calibrationRevisions: [{ filePath: '/tmp/a.wav', analysisRevision: 2 }],
        },
        { type: 'request-reanalyze', settings: DEFAULT_SPECTROGRAM_SETTINGS },
        { type: 'update-spectrogram-settings', settings: DEFAULT_SPECTROGRAM_SETTINGS },
        { type: 'update-view-settings', settings: { touchPlays: false, frequencyScaleOwn: { compare: 'log' } } },
        { type: 'update-view-settings', settings: {} },
        {
            type: 'request-track-detail',
            requestId: 'r1',
            analysisId: 'a1',
            settingsSignature: 's1',
            trackIndex: 0,
            filePath: '/tmp/a.wav',
            answers: 'linear',
        },
        {
            type: 'release-track-detail',
            analysisId: 'a1',
            settingsSignature: 's1',
            trackIndex: 0,
            filePath: '/tmp/a.wav',
        },
        {
            type: 'request-spectrum-slice',
            requestId: 'r1',
            analysisId: 'a1',
            settingsSignature: 's1',
            trackIndex: 0,
            channelIndex: 0,
            cursorNorm: 0.5,
            filePath: '/tmp/a.wav',
            answers: 'linear',
        },
        { type: 'export-wav-loop', filePaths: ['/tmp/a.wav'], startNorm: 0, endNorm: 1 },
        {
            type: 'export-report-options',
            defaultName: 'report',
            markdownContent: '# Report',
            notebookContent: '{}',
        },
        { type: 'show-info', message: 'done' },
        { type: 'configure-calibration', trackIndex: 0, filePath: '/tmp/a.wav', channels: [{ channelIndex: 0, label: 'L' }] },
    ];

    assert.deepEqual(
        messages.map((message) => parsePanelMessage(message)?.type),
        messages.map((message) => (message as { type: string }).type),
    );
});

test('parsePanelMessage rejects malformed and unknown messages', () => {
    assert.equal(parsePanelMessage(null), undefined);
    assert.equal(parsePanelMessage({ type: 'select-target', targetKind: 'other' }), undefined);
    assert.equal(parsePanelMessage({ type: 'open-samples', set: '../elsewhere' }), undefined);
    assert.equal(parsePanelMessage({ type: 'show-info', message: 1 }), undefined);
    assert.equal(parsePanelMessage({
        type: 'request-reanalyze',
        settings: DEFAULT_SPECTROGRAM_SETTINGS,
        reason: 'calibration',
    }), undefined);
    assert.equal(parsePanelMessage({
        type: 'request-reanalyze',
        settings: { ...DEFAULT_SPECTROGRAM_SETTINGS, auto: 'yes' },
    }), undefined);
    assert.equal(parsePanelMessage({
        type: 'comparison-panel-ready',
        calibrationRevisions: [{ filePath: '/tmp/a.wav', analysisRevision: -1 }],
    }), undefined);
    assert.equal(parsePanelMessage({ type: 'configure-calibration', trackIndex: 0, filePath: '/tmp/a.wav', channels: [] }), undefined);
    assert.equal(parsePanelMessage({ type: 'unknown' }), undefined);
});

test('a comparison\'s scan may name a place on the tracks\' time axis: a number of seconds, its region before 0 too', () => {
    const scan = { type: 'compare-scan', requestId: 'track-stage-1', filePaths: ['/d/b.wav'], stage: 'node-2', region: { start: -0.1, end: 1 }, offsetSeconds: -0.1 };
    assert.deepEqual(parsePanelMessage(scan), scan);
    for (const wrong of [{ offsetSeconds: '1' }, { offsetSeconds: Number.NaN }, { region: { start: 1, end: 1 } }]) assert.equal(parsePanelMessage({ ...scan, ...wrong }), undefined);
});

test('a report folder or file named . or .. is refused so the report stays inside the chosen folder', () => {
    const report = (folder: string, name = 'report.md') => ({ type: 'save-report-folder', requestId: 'save-file-1', folder, files: [{ name, text: '# Report' }] });

    assert.equal(parsePanelMessage(report('..'))?.type, undefined);
    assert.equal(parsePanelMessage(report('.'))?.type, undefined);
    assert.equal(parsePanelMessage(report('run', '..'))?.type, undefined);
    assert.equal(parsePanelMessage(report('..run'))?.type, 'save-report-folder');
    assert.equal(parsePanelMessage(report('run'))?.type, 'save-report-folder');
    assert.equal(parsePanelMessage({ ...report('run'), requestId: undefined }), undefined, 'the page waits for its answer');
});
