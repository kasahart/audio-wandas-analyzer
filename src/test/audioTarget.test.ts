import test from 'node:test';
import assert from 'node:assert/strict';
import {
    DESKTOP_SOURCE_DIALOG_EXTENSIONS,
    hasPlayableAudio,
    isDesktopSourceFile,
    isAnalyzeSelectedFilesMessage,
    isExportWavLoopMessage,
    isRequestSpectrumSliceMessage,
    isRequestTrackDetailMessage,
    isSelectPythonEnvironmentMessage,
    isSelectTargetMessage,
    isSupportedAudioFile,
} from '../shared/utils/audioTarget';

test('isSupportedAudioFile accepts supported extensions case-insensitively', () => {
    assert.equal(isSupportedAudioFile('mixdown.WAV'), true);
    assert.equal(isSupportedAudioFile('archive.take.FlAc'), true);
    assert.equal(isSupportedAudioFile('notes.txt'), false);
    assert.equal(isSupportedAudioFile('no-extension'), false);
});

test('the VS Code version opens a .wdf beside the audio formats; the browser version\'s list does not have it', () => {
    assert.equal(isDesktopSourceFile('pump.WDF'), true);
    assert.equal(isDesktopSourceFile('mixdown.wav'), true);
    assert.equal(isDesktopSourceFile('notes.txt'), false);
    assert.equal(isSupportedAudioFile('pump.wdf'), false);
    assert.deepEqual(DESKTOP_SOURCE_DIALOG_EXTENSIONS.slice(-2), ['csv', 'wdf']);
    assert.equal(hasPlayableAudio('pump.wdf'), false);
});

test('hasPlayableAudio excludes formats Chromium cannot decode', () => {
    assert.equal(hasPlayableAudio('take.flac'), true);
    assert.equal(hasPlayableAudio('take.MP3'), true);
    assert.equal(hasPlayableAudio('take.opus'), true);
    assert.equal(hasPlayableAudio('accel.CSV'), false);
    assert.equal(hasPlayableAudio('take.aif'), false);
    assert.equal(hasPlayableAudio('take.snd'), false);
    assert.equal(hasPlayableAudio('take.caf'), false);
    assert.equal(hasPlayableAudio('notes.txt'), false);
});

test('isSelectTargetMessage only accepts supported target kinds', () => {
    assert.equal(isSelectTargetMessage({ type: 'select-target', targetKind: 'file' }), true);
    assert.equal(isSelectTargetMessage({ type: 'select-target', targetKind: 'directory' }), true);
    assert.equal(isSelectTargetMessage({ type: 'select-target', targetKind: 'folder' }), false);
    assert.equal(isSelectTargetMessage({ type: 'compare-files', targetKind: 'file' }), false);
    assert.equal(isSelectTargetMessage(undefined), false);
});

test('isAnalyzeSelectedFilesMessage only accepts string file path arrays and a true clearAll', () => {
    assert.equal(isAnalyzeSelectedFilesMessage({ type: 'analyze-selected-files', requestId: 'req-1', filePaths: ['/tmp/a.wav'] }), true);
    assert.equal(isAnalyzeSelectedFilesMessage({ type: 'analyze-selected-files', requestId: 'req-2', filePaths: [] }), true);
    assert.equal(isAnalyzeSelectedFilesMessage({ type: 'analyze-selected-files', requestId: 'req-4', filePaths: [], clearAll: true }), true);
    assert.equal(isAnalyzeSelectedFilesMessage({ type: 'analyze-selected-files', requestId: 'req-5', filePaths: [], clearAll: false }), false);
    assert.equal(isAnalyzeSelectedFilesMessage({ type: 'analyze-selected-files', filePaths: ['/tmp/a.wav'] }), false);
    assert.equal(isAnalyzeSelectedFilesMessage({ type: 'analyze-selected-files', requestId: 'req-3', filePaths: ['/tmp/a.wav', 42] }), false);
    assert.equal(isAnalyzeSelectedFilesMessage({ type: 'select-target', filePaths: ['/tmp/a.wav'] }), false);
    assert.equal(isAnalyzeSelectedFilesMessage(undefined), false);
});

test('isSelectPythonEnvironmentMessage only accepts the dedicated message type', () => {
    assert.equal(isSelectPythonEnvironmentMessage({ type: 'select-python-environment' }), true);
    assert.equal(isSelectPythonEnvironmentMessage({ type: 'select-target', targetKind: 'file' }), false);
    assert.equal(isSelectPythonEnvironmentMessage(undefined), false);
});


test('isRequestTrackDetailMessage accepts a row\'s request for its kept answers, which names how the frequency axis is drawn', () => {
    assert.equal(isRequestTrackDetailMessage({
        type: 'request-track-detail',
        requestId: 'detail-1',
        analysisId: 'analysis-1',
        settingsSignature: 'settings-1',
        trackIndex: 0,
        filePath: '/tmp/a.wav',
        answers: 'log',
    }), true);
    assert.equal(isRequestTrackDetailMessage({
        type: 'request-track-detail',
        requestId: 'detail-1',
        analysisId: 'analysis-1',
        settingsSignature: 'settings-1',
        trackIndex: '0',
        filePath: '/tmp/a.wav',
        answers: 'log',
    }), false);
    assert.equal(isRequestTrackDetailMessage({
        type: 'request-track-detail',
        requestId: 'detail-1',
        analysisId: 'analysis-1',
        settingsSignature: 'settings-1',
        trackIndex: 0,
        filePath: '/tmp/a.wav',
    }), false, 'the old request for a picture (no answers) is not one');
});

test('isRequestSpectrumSliceMessage accepts cursor spectrum slice requests', () => {
    assert.equal(isRequestSpectrumSliceMessage({
        type: 'request-spectrum-slice',
        requestId: 'slice-1',
        analysisId: 'analysis-1',
        settingsSignature: 'settings-1',
        trackIndex: 0,
        filePath: '/tmp/a.wav',
        cursorNorm: 0.25,
        answers: 'linear',
    }), true);
    // A request names the scale its kept lines are of: one without it is refused (the old reply is gone).
    assert.equal(isRequestSpectrumSliceMessage({
        type: 'request-spectrum-slice',
        requestId: 'slice-1',
        analysisId: 'analysis-1',
        settingsSignature: 'settings-1',
        trackIndex: 0,
        filePath: '/tmp/a.wav',
        cursorNorm: 0.25,
    }), false);
    assert.equal(isRequestSpectrumSliceMessage({
        type: 'request-spectrum-slice',
        requestId: 'slice-1',
        analysisId: 'analysis-1',
        settingsSignature: 'settings-1',
        trackIndex: 0,
        filePath: '/tmp/a.wav',
        cursorNorm: '0.25',
        answers: 'linear',
    }), false);
    assert.equal(isRequestSpectrumSliceMessage({
        type: 'request-spectrum-slice',
        requestId: 'slice-1',
        analysisId: 'analysis-1',
        settingsSignature: 'settings-1',
        trackIndex: 0,
        filePath: '/tmp/a.wav',
        cursorNorm: undefined,
        answers: 'linear',
    }), false);
});


test('WAV export accepts bounded per-file timeline regions and preserves legacy requests', () => {
    const message = { type: 'export-wav-loop', filePaths: ['/a.wav'], startNorm: 0.2, endNorm: 0.8 };
    assert.equal(isExportWavLoopMessage(message), true);
    const region = { filePath: '/a.wav', startNorm: 0.4, endNorm: 1 };
    assert.equal(isExportWavLoopMessage({ ...message, fileRegions: [region] }), true);
    for (const invalid of [{ ...region, filePath: '/b.wav' }, { ...region, startNorm: -1 }, { ...region, endNorm: NaN }, { ...region, endNorm: 0.3 }]) {
        assert.equal(isExportWavLoopMessage({ ...message, fileRegions: [invalid] }), false);
    }
});

test('isRequestSpectrumSliceMessage accepts only 1 or 3 bands per octave', () => {
    const request = { type: 'request-spectrum-slice', requestId: 'slice-1', analysisId: 'analysis-1',
        settingsSignature: 'settings-1', trackIndex: 0, filePath: '/tmp/a.wav', cursorNorm: 0.25, answers: 'log' };
    assert.equal(isRequestSpectrumSliceMessage({ ...request, bandsPerOctave: 1 }), true);
    assert.equal(isRequestSpectrumSliceMessage({ ...request, bandsPerOctave: 3 }), true);
    assert.equal(isRequestSpectrumSliceMessage({ ...request, bandsPerOctave: 6 }), false);
    assert.equal(isRequestSpectrumSliceMessage({ ...request, bandsPerOctave: '3' }), false);
});
