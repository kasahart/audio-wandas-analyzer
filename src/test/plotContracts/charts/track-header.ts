import { t, tt, type ChartContract } from '../model';

/** トラックの見出しとツールバーの数（カーソルの時刻、ずらし、ピーク、解析窓） */
export const trackHeader: ChartContract = {
    chart: {
        id: 'track-header', name: 'トラックの見出しとツールバーの数（カーソルの時刻、ずらし、ピーク、解析窓）',
        paintedBy: ['src/webview/runtime/tracks/calibrationDecorations.ts:channelMetricSummaryHtml', 'src/webview/runtime/tracks/cursorPlace.ts:show'],
        requires: ['summary', 'label'],
    },
    rows: [
        {
            id: 'track-header.peak', value: 'summary', what: 'チャンネルのピーク（振幅とレベル）',
            computedIn: ['src/webview/runtime/tracks/calibrationDecorations.ts:channelMetricSummaryHtml', 'src/webview/runtime/tracks/calibrationDecorations.ts:levelText', 'src/webview/runtime/tracks/calibrationDecorations.ts:peakText', 'python-backend/services/analyzer.py:analyze_from_frame'],
            from: 'full', trace: 'バックエンドが全サンプルのピークと wandas のレベルを返し、webview は計算し直さない。',
            tests: [
                tt('python-backend/test_analyzer.py', 'test_channel_peak_is_every_samples_largest_magnitude'),
                t('src/test/renderScript.integration.test.ts', 'renderScript: channel peak metrics use backend-provided levels without recalculating dB'),
                t('src/test/calibrationContracts.test.ts', 'calibration row helpers draw badges, peak text and requests'),
            ],
        },
        {
            id: 'track-header.meta', value: 'summary', what: 'チャンネル数とサンプリング周波数（kHz）、音割れの印の点の数',
            computedIn: ['src/webview/runtime/tracks/trackLaneHtml.ts:trackRowHtml', 'src/webview/runtime/tracks/calibrationDecorations.ts:clipBadgeHtml'],
            from: 'input', trace: 'ファイルのメタデータと、バックエンドが校正前の全サンプルで数えた上限の点の数（analyzer.py clipping_of）。サンプリング周波数は読み値と同じ frequencyText で書く（48 kHz、44.1 kHz）。',
            tests: [
                t('src/test/trackLaneHtml.test.ts', 'a track row writes its sample rate as every plot writes a frequency (plotText.frequencyText)'),
                t('src/test/calibrationContracts.test.ts', 'the clipping badge says its worst channel: clipped, over 1 or possibly clipped, with the count of samples'),
            ],
        },
        {
            id: 'track-header.cursor', value: 'label', what: 'カーソルの時刻、再生の時刻、ループの範囲',
            computedIn: ['src/webview/runtime/tracks/cursorPlace.ts:show', 'src/webview/runtime/tracks/cursorSpectrumPanel.ts:writeCursorTime', 'src/webview/runtime/tracks/trackExports.ts:writeCsvWhenAnswered', 'src/webview/runtime/playback/playbackDisplay.ts:update', 'src/webview/runtime/common/bottomControls.ts:sync'],
            from: 'input', trace: 'カーソル・再生・ループの位置（利用者の操作）を m:ss.ss で書く。カーソル位置のスペクトルの CSV は、ファイルの名前に同じ時刻を書く（値はすべて図の処理部の答え）。',
            tests: [
                t('src/test/uiSmoke/toolbar.spec.ts', 'the cursor readout is labelled and follows a loop drag to where it was released'),
                t('src/test/playbackDisplay.test.ts', 'createPlaybackDisplay shows the prefixed clock time while playing and hides it when stopped'),
                t('src/test/sharedFormat.test.ts', 'time and channel labels share one implementation'),
            ],
            exception: { rule: 'R7', quote: 'クリックで決めるカーソル（カーソルスペクトルの時刻と解析窓）はこれとは別です。' },
        },
        {
            id: 'track-header.held', value: 'label', what: '留めた線の時刻（見出し、名札、線の名前、もう一方の時刻のレベルの前）',
            computedIn: ['writeHeld', 'holdLine', 'name', 'beside'].map(name => `src/webview/runtime/tracks/cursorSpectrumPanel.ts:${name}`).concat('src/webview/runtime/tracks/heldSpectrum.ts:span'),
            from: 'input', trace: '線を留めたときのカーソルの位置（利用者の操作）に、トラックのずらしを足した時刻を m:ss.ss で書く。レベルは図のサービスの読み値。',
            tests: [
                t('src/test/heldSpectrum.test.ts', 'a place outside the recording holds nothing, and the mark is of the samples the line is of, on the timeline'),
                t('src/test/uiSmoke/heldSpectrum.spec.ts', 'a line held stays behind the cursor\'s as the cursor goes on, both levels are read at one frequency, and its ✕ takes it off (R6, R7)'),
            ],
        },
        {
            id: 'track-header.offset', value: 'label', what: 'トラックのずらし（+0.000s。重ねるでは録音の名前の後ろの −0.100 s）',
            computedIn: ['src/webview/runtime/tracks/trackRowsBox.ts:syncOffsets', 'src/webview/runtime/compare/trackStageMode.ts:named', 'src/webview/runtime/compare/trackStageMode.ts:offsetNote'],
            from: 'input', trace: '利用者が入れたずらし。',
            tests: [
                t('src/test/renderScript.integration.test.ts', 'renderScript: Enter commits inline offset edit'),
                t('src/test/trackStagePainter.test.ts', 'a recording with a time offset says so beside its name, a group how many of its have one; with none, the legend is as it was'),
            ],
        },
        {
            id: 'track-header.analysis-window', value: 'label', what: '解析窓の時刻の範囲と長さ（ms）',
            computedIn: ['src/webview/runtime/tracks/cursorSpectrumPanel.ts:analysisWindowCaption'],
            from: 'whole', trace: 'バックエンドがスライスに付けた窓の始まりと終わり（windowStartNorm / EndNorm）。描くために間引いた形はない。',
            tests: [
                t('src/test/uiSmoke/analysisWindow.spec.ts', 'analysis window band follows the cursor on the waveform only and the header names it'),
            ],
        },
    ],
    knownGaps: {},
};
