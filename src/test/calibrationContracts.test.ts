import type { ChannelSummary } from '../shared/analysis/analysisTypes';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { isConfigureCalibrationMessage } from '../shared/utils/audioTarget';
import { cutBadgeHtml } from '../webview/runtime/common/cutBadge';
import { calibrationBadgeHtml, calibrationRequest, calibrationSummary, channelMetricSummaryHtml, clipBadgeHtml, peakText } from '../webview/runtime/tracks/calibrationDecorations';
import type { ComparisonTrackState } from '../webview/runtime/common/types';
import { BackendRequestError } from '../shared/protocol/backendProtocol';
import { getStrings } from '../shared/i18n/strings';
import { calibrationPickerStrings, describeChannelCalibration } from '../shared/analysis/calibrationModel';

const STR = getStrings('en');

test('configure-calibration message guard accepts exact channel metadata', () => {
    assert.equal(isConfigureCalibrationMessage({
        type: 'configure-calibration',
        trackIndex: 2,
        filePath: '/tmp/audio.wav',
        channels: [
            { channelIndex: 0, label: 'microphone' },
            { channelIndex: 1, label: 'accelerometer' },
        ],
    }), true);
});

test('configure-calibration message guard rejects malformed payloads', () => {
    assert.equal(isConfigureCalibrationMessage({
        type: 'configure-calibration',
        trackIndex: 0,
        filePath: '',
        channels: [],
    }), false);
    assert.equal(isConfigureCalibrationMessage({
        type: 'configure-calibration',
        trackIndex: 0,
        filePath: '/tmp/audio.wav',
        channels: [],
    }), false);
    assert.equal(isConfigureCalibrationMessage({
        type: 'configure-calibration',
        trackIndex: 0.5,
        filePath: '/tmp/audio.wav',
        channels: [{ channelIndex: 0, label: 'microphone' }],
    }), false);
    assert.equal(isConfigureCalibrationMessage({
        type: 'configure-calibration',
        trackIndex: 0,
        filePath: '/tmp/audio.wav',
        channels: [{ channelIndex: -1, label: 'microphone' }],
    }), false);
    assert.equal(isConfigureCalibrationMessage({
        type: 'configure-calibration',
        trackIndex: 0,
        filePath: '/tmp/audio.wav',
        channels: [{ channelIndex: 0, label: '   ' }],
    }), false);
    assert.equal(isConfigureCalibrationMessage({
        type: 'configure-calibration',
        trackIndex: 0,
        filePath: '/tmp/audio.wav',
        channels: [{ channelIndex: '0', label: 'microphone' }],
    }), false);
});

test('calibration webview runtime exposes the GUI and calibrated evidence output', () => {
    const source = readFileSync(path.resolve(process.cwd(), 'src/webview/runtime/tracks/calibrationDecorations.ts'), 'utf8');

    assert.match(source, /data-action="configure-calibration"/);
    assert.match(source, /peakLevelDb/);
    assert.doesNotMatch(source, /rmsLevelDb/);
    assert.match(source, /clippingSampleCount/);
    assert.match(source, /levelReferenceLabel/);
    assert.match(source, /calibration-overlay-warning/);
    assert.doesNotMatch(source, /Spectrum overlay is unavailable/);
    assert.doesNotMatch(source, /calibration-reload/);
    assert.doesNotMatch(source, /stopImmediatePropagation/);
    assert.doesNotMatch(source, /request-calibration-refresh/);
});

test('calibration badges summarize the channel calibration and raw clipping', () => {
    const measurement = (linearUnit: string) => ({
        calibrationStatus: 'calibrated' as const, calibrationSource: 'manual' as const, factor: 2, linearUnit,
        referenceValue: 2e-5, referenceUnit: 'Pa', levelUnit: 'dB SPL', levelReferenceLabel: 'dB SPL re 20 µPa',
    });
    const channel = (extra: object) => ({ label: 'ch', peakAbsolute: 0.5, fullScale: true, sourceUnit: 'FS', sourceLevelReferenceLabel: 'dBFS', ...extra });
    assert.deepEqual(calibrationSummary([channel({})], STR), { text: 'Uncalibrated dBFS', title: 'Uncalibrated full scale (dBFS)' });
    assert.deepEqual(calibrationSummary([channel({ fullScale: false })], STR), { text: 'Uncalibrated', title: 'Uncalibrated raw input units (dB re 1 input unit)' }, 'a CSV source has no full scale');
    assert.deepEqual(calibrationSummary([channel({ fullScale: false })], getStrings('ja')), { text: '未校正', title: '未校正の生の入力単位 (dB re 1 input unit)' });
    assert.equal(calibrationSummary([channel({ fullScale: false, measurement: measurement('m/s^2') })], STR).text, 'Calibrated: m/s^2', 'a calibrated CSV reads its unit');
    assert.equal(calibrationSummary([channel({ measurement: measurement('Pa') }), channel({})], STR).text, 'Partly calibrated');
    assert.deepEqual(calibrationSummary([channel({ measurement: measurement('Pa') })], STR), { text: 'Calibrated: Pa', title: 'Pa; factor 2; dB SPL re 20 µPa' });
    assert.equal(calibrationSummary([channel({ measurement: measurement('Pa') }), channel({ measurement: measurement('m/s^2') })], STR).text, 'Calibrated');
    assert.deepEqual(calibrationSummary([channel({ measurement: measurement('Pa') })], getStrings('ja')), { text: '校正済み: Pa', title: 'Pa; 係数 2; dB SPL re 20 µPa' });
    const setAside = { calibrationStatus: 'uncalibrated' as const, calibrationSource: 'manual' as const, factor: 1, linearUnit: 'FS',
        referenceValue: 1, referenceUnit: 'FS', levelUnit: 'dBFS', levelReferenceLabel: 'dBFS', calibrationSourceChanged: true };
    const changed = calibrationSummary([channel({ measurement: setAside }), channel({ measurement: measurement('Pa') })], STR);
    assert.equal(changed.text, 'Partly calibrated !', 'Rule: a stored calibration set aside because the file content changed is said on the track row (#913). Fix: calibrationSummary in calibrationDecorations.ts must append " !" when any channel has measurement.calibrationSourceChanged');
    assert.match(changed.title, /^Calibration of 1 channel\(s\) not applied: the file's content changed/, 'the hint names how many channels were set aside');
    assert.equal(changed.sourceChanged, true);
    assert.match(calibrationBadgeHtml([channel({ measurement: setAside })], getStrings('ja')), /class="calibration-badge is-source-changed"[^>]*data-hint="1 チャンネルの校正を当てていません/);
    assert.equal(calibrationSummary([channel({ measurement: measurement('Pa') })], STR).sourceChanged, undefined, 'an applied calibration has no mark');
});

test('the clipping badge says its worst channel: clipped, over 1 or possibly clipped, with the count of samples', () => {
    const at = (clipping: 'none' | 'possible' | 'clipped' | 'over' | null, clippingSampleCount: number) => ({ label: 'ch', clipping, clippingSampleCount }) as unknown as ChannelSummary;
    assert.equal(clipBadgeHtml([at('none', 0), at(null, 0), { label: 'ch', peakAbsolute: 1 } as unknown as ChannelSummary], STR), '', 'loud alone, a CSV and an answer without the field have none');
    assert.match(clipBadgeHtml([at('possible', 2), at('clipped', 1398), at('clipped', 5), at('over', 9)], STR), /^<span class="clip-badge" [^>]*At full scale: 1,398 samples[^>]*>CLIP<\/span>$/);
    assert.match(clipBadgeHtml([at('possible', 2), at('over', 9)], STR), /class="clip-badge is-unsure"[^>]*over 1 \(full scale\): 9 samples[^>]*>Over 1</);
    assert.match(clipBadgeHtml([at('possible', 2), at('none', 0)], getStrings('ja')), /上限に達した点が 1 チャンネルに 2 個 \(3 個以上で CLIP\)[^>]*>CLIP\?</);
});

const AUDIO_SOURCE = { unit: 'FS', levelReferenceLabel: 'dBFS' };
const CSV_SOURCE = { unit: '', levelReferenceLabel: 'dB re 1 input unit' };

test('the calibration picker words the uncalibrated choice in wandas\' unit and level label for the source', () => {
    assert.deepEqual(calibrationPickerStrings(STR, AUDIO_SOURCE), {
        calUncalibratedSummary: 'Uncalibrated full scale (FS / dBFS)',
        calResetAllLabel: 'Reset all channels to full scale',
        calResetDone: 'Calibration reset to full scale: {file}',
        calModeCalibratedDescription: 'Convert values in full scale to a physical quantity before analysis',
        calModeUncalibratedLabel: 'Uncalibrated full scale',
        calModeUncalibratedDescription: 'Use full scale (FS / dBFS) for this channel',
        calFactorPrompt: 'Physical value = value in full scale × factor',
    });
    assert.deepEqual(calibrationPickerStrings(STR, CSV_SOURCE), {
        calUncalibratedSummary: 'Uncalibrated raw input units (dB re 1 input unit)',
        calResetAllLabel: 'Reset all channels to raw input units',
        calResetDone: 'Calibration reset to raw input units: {file}',
        calModeCalibratedDescription: 'Convert values in raw input units to a physical quantity before analysis',
        calModeUncalibratedLabel: 'Uncalibrated raw input units',
        calModeUncalibratedDescription: 'Use raw input units (dB re 1 input unit) for this channel',
        calFactorPrompt: 'Physical value = value in raw input units × factor',
    });
    assert.deepEqual(calibrationPickerStrings(getStrings('ja'), AUDIO_SOURCE), {
        calUncalibratedSummary: '未校正のフルスケール (FS / dBFS)',
        calResetAllLabel: 'すべてのチャンネルをフルスケールに戻す',
        calResetDone: '校正をフルスケールに戻しました: {file}',
        calModeCalibratedDescription: '解析の前にフルスケールの値を物理量に換算します',
        calModeUncalibratedLabel: '未校正のフルスケール',
        calModeUncalibratedDescription: 'このチャンネルはフルスケール (FS / dBFS) で扱います',
        calFactorPrompt: '物理量 = フルスケールの値 × 係数',
    });
    assert.deepEqual(calibrationPickerStrings(getStrings('ja'), CSV_SOURCE), {
        calUncalibratedSummary: '未校正の生の入力単位 (dB re 1 input unit)',
        calResetAllLabel: 'すべてのチャンネルを生の入力単位に戻す',
        calResetDone: '校正を生の入力単位に戻しました: {file}',
        calModeCalibratedDescription: '解析の前に生の入力単位の値を物理量に換算します',
        calModeUncalibratedLabel: '未校正の生の入力単位',
        calModeUncalibratedDescription: 'このチャンネルは生の入力単位 (dB re 1 input unit) で扱います',
        calFactorPrompt: '物理量 = 生の入力単位の値 × 係数',
    });
    for (const language of ['en', 'ja'] as const) {
        const raw = calibrationPickerStrings(getStrings(language), CSV_SOURCE);
        for (const text of Object.values(raw)) assert.doesNotMatch(text, /FS|フルスケール|full scale/i, text);
    }
});

test('the calibration picker names a calibrated channel\'s reference with wandas\' label from the analysis', () => {
    const wording = calibrationPickerStrings(STR, AUDIO_SOURCE);
    const stored = { channelIndex: 0, expectedLabel: 'L', status: 'calibrated' as const, source: 'manual' as const, factor: 2, unit: 'Pa', referenceValue: 2e-5 };
    const analyzed = {
        calibrationStatus: 'calibrated' as const, calibrationSource: 'manual' as const, factor: 2, linearUnit: 'Pa',
        referenceValue: 2e-5, referenceUnit: 'Pa', levelUnit: 'dB SPL', levelReferenceLabel: 'dB SPL re 20 µPa',
    };
    assert.equal(describeChannelCalibration(STR, wording, stored, analyzed), 'factor 2; Pa; dB SPL re 20 µPa');
    assert.equal(describeChannelCalibration(getStrings('ja'), wording, stored, analyzed), '係数 2; Pa; dB SPL re 20 µPa');
    assert.equal(describeChannelCalibration(STR, wording, { ...stored, referenceValue: 1 }, analyzed), 'factor 2; Pa', 'an analysis of another calibration names no reference');
    assert.equal(describeChannelCalibration(STR, wording, stored, undefined), 'factor 2; Pa');
    assert.equal(describeChannelCalibration(STR, wording, { ...stored, status: 'uncalibrated' }, analyzed), 'Uncalibrated full scale (FS / dBFS)');
});

test('the calibration picker says a channel with nothing entered uses the calibration saved in its file (.wdf)', () => {
    const wording = calibrationPickerStrings(STR, { unit: 'Pa', levelReferenceLabel: 'dB SPL re 20 µPa' });
    const nothingEntered = { channelIndex: 0, expectedLabel: 'L', status: 'uncalibrated' as const, source: 'default' as const, factor: 1, unit: '', referenceValue: 1 };
    const analyzed = {
        calibrationStatus: 'calibrated' as const, calibrationSource: 'embedded' as const, factor: 20, linearUnit: 'Pa',
        referenceValue: 2e-5, referenceUnit: 'Pa', levelUnit: 'dB SPL', levelReferenceLabel: 'dB SPL re 20 µPa',
    };
    assert.equal(describeChannelCalibration(STR, wording, nothingEntered, analyzed), 'Saved in the file (factor 20; Pa; dB SPL re 20 µPa)');
    assert.equal(describeChannelCalibration(getStrings('ja'), wording, nothingEntered, analyzed), 'ファイルに保存されている校正 (係数 20; Pa; dB SPL re 20 µPa)');
});

/** The calibration store loaded afresh with `vscodeMock` standing for the vscode module (the cached copy is put back). */
function loadCalibrationStoreWith(vscodeMock: unknown): typeof import('../extension/calibrationStore') {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
    const originalLoad = NodeModule._load;
    const kept = ['calibrationStore', 'calibrationDialogs', 'notify'].map(name => {
        const modulePath = require.resolve(`../extension/${name}`);
        const cached = require.cache[modulePath];
        delete require.cache[modulePath];
        return { modulePath, cached };
    });
    NodeModule._load = function(request, parent, isMain): unknown {
        if (request === 'vscode') return vscodeMock;
        return originalLoad.call(this, request, parent, isMain);
    };
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        return require('../extension/calibrationStore') as typeof import('../extension/calibrationStore');
    } finally {
        NodeModule._load = originalLoad;
        for (const { modulePath, cached } of kept) if (cached) require.cache[modulePath] = cached; else delete require.cache[modulePath];
    }
}

test('the calibration picker takes the source\'s unit and level label from the displayed track', async () => {
    const picks: Array<Array<{ label: string; description?: string }>> = [];
    let language = 'en';
    const vscodeMock = {
        env: { get language() { return language; } },
        window: {
            showInformationMessage() {},
            showQuickPick: async (items: Array<{ label: string; description?: string }>) => {
                picks.push(items);
                return picks.length === 1 ? items[0] : undefined;
            },
        },
    };
    const calibrationStore = loadCalibrationStoreWith(vscodeMock);
    const filePath = path.resolve('/tmp/picker-wording.csv');
    const calibrated = { channelIndex: 0, expectedLabel: 'acc', status: 'calibrated' as const, source: 'manual' as const, factor: 2, unit: 'm/s^2', referenceValue: 1 };
    const stored: Record<string, unknown> = { 'audioWandasAnalyzer.calibrationProfiles.v1': { [filePath]: { schemaVersion: 1, channels: [calibrated, { ...calibrated, channelIndex: 1, expectedLabel: 'raw', status: 'uncalibrated', source: 'default', factor: 1, unit: '', referenceValue: 1 }] } } };
    const store = new calibrationStore.CalibrationStore({
        workspaceState: { get: <T>(key: string, fallback: T): T => (stored[key] as T | undefined) ?? fallback, update: async () => {} },
    } as unknown as import('vscode').ExtensionContext);
    const waveform = { min: [], max: [], samples: [], absolutePeak: 0 };
    const csvChannel = { peakAbsolute: 1, fullScale: false, sourceUnit: '', sourceLevelReferenceLabel: 'dB re 1 input unit', waveform };
    const csv = {
        filePath, fileName: 'picker-wording.csv', sampleRateHz: 100, durationSeconds: 1, channelCount: 2, sampleCount: 100,
        channels: [
            { ...csvChannel, label: 'acc', measurement: { calibrationStatus: 'calibrated' as const, calibrationSource: 'manual' as const, factor: 2, linearUnit: 'm/s^2', referenceValue: 1, referenceUnit: 'm/s^2', levelUnit: 'dB', levelReferenceLabel: 'dB re 1 m/s^2' } },
            { ...csvChannel, label: 'raw' },
        ],
    };
    await store.configureTrack(csv);
    assert.deepEqual(picks.map(items => items.map(item => [item.label, item.description])), [
        [
            ['$(settings-gear) Channel 1: acc', 'factor 2; m/s^2; dB re 1 m/s^2'],
            ['$(settings-gear) Channel 2: raw', 'Uncalibrated raw input units (dB re 1 input unit)'],
            // Last, never the first entry, which a bare Enter takes: it drops the saved values.
            ['$(discard) Reset all channels to raw input units', 'Remove the saved calibration profile for this file'],
        ],
        [
            ['Calibrated physical quantity', 'Convert values in raw input units to a physical quantity before analysis'],
            ['Uncalibrated raw input units', 'Use raw input units (dB re 1 input unit) for this channel'],
        ],
    ]);
    picks.length = 0;
    language = 'ja';
    const audioChannel = { peakAbsolute: 1, fullScale: true, sourceUnit: 'FS', sourceLevelReferenceLabel: 'dBFS', waveform };
    await store.configureTrack({ ...csv, filePath: path.resolve('/tmp/picker-wording.wav'), fileName: 'picker-wording.wav', channelCount: 1, channels: [{ ...audioChannel, label: 'L' }] });
    assert.deepEqual(picks.map(items => items.map(item => item.description ?? item.label)), [
        ['未校正のフルスケール (FS / dBFS)', 'このファイルの保存済み校正プロファイルを削除します'],
        ['解析の前にフルスケールの値を物理量に換算します', 'このチャンネルはフルスケール (FS / dBFS) で扱います'],
    ]);
    assert.equal(picks[0][1].label, '$(discard) すべてのチャンネルをフルスケールに戻す');
    assert.equal(picks[1][1].label, '未校正のフルスケール');
});

test('a calibration made for other content of the file is offered for confirmation and re-bound channel by channel', async () => {
    const picks: Array<Array<{ label: string; description?: string }>> = [];
    const prefilled: string[] = [];
    const vscodeMock = {
        env: { language: 'en' },
        window: {
            showInformationMessage() {},
            // The first channel, then "calibrated".
            showQuickPick: async (items: Array<{ label: string; description?: string }>) => {
                picks.push(items);
                return items[0];
            },
            // Every value as it is offered: the stored factor, unit and reference.
            showInputBox: async (options: { value: string }) => { prefilled.push(options.value); return options.value; },
        },
    };
    const calibrationStore = loadCalibrationStoreWith(vscodeMock);
    const filePath = path.resolve('/tmp/replaced.wav');
    const made = (channelIndex: number, expectedLabel: string) => ({
        channelIndex, expectedLabel, status: 'calibrated' as const, source: 'manual' as const, factor: 20, unit: 'Pa', referenceValue: 2e-5, sourceContentId: 'sha256:old',
    });
    const stored: Record<string, unknown> = { 'audioWandasAnalyzer.calibrationProfiles.v1': { [filePath]: { schemaVersion: 1, channels: [made(0, 'L'), made(1, 'R')] } } };
    const store = new calibrationStore.CalibrationStore({
        workspaceState: {
            get: <T>(key: string, fallback: T): T => (stored[key] as T | undefined) ?? fallback,
            update: async (key: string, value: unknown) => { stored[key] = value; },
        },
    } as unknown as import('vscode').ExtensionContext);
    // What the backend answers for the replaced file: neither stored calibration is applied.
    const unapplied = {
        calibrationStatus: 'uncalibrated' as const, calibrationSource: 'default' as const, factor: 1, linearUnit: 'FS', referenceValue: 1,
        referenceUnit: 'FS', levelUnit: 'dBFS', levelReferenceLabel: 'dBFS', calibrationSourceChanged: true,
    };
    const channel = { peakAbsolute: 0.5, rawPeakFullScale: 0.5, fullScale: true, sourceUnit: 'FS', sourceLevelReferenceLabel: 'dBFS', measurement: unapplied };
    await store.configureTrack({
        filePath, fileName: 'replaced.wav', sampleRateHz: 8000, durationSeconds: 1, channelCount: 2, sampleCount: 8000, sourceContentId: 'sha256:new',
        channels: [{ ...channel, label: 'L' }, { ...channel, label: 'R' }],
    });

    assert.deepEqual(picks[0].slice(0, -1).map(item => item.description), [
        'Not applied: the file\'s content changed since it was calibrated. Confirm again (factor 20; Pa)',
        'Not applied: the file\'s content changed since it was calibrated. Confirm again (factor 20; Pa)',
    ]);
    assert.deepEqual(prefilled, ['20', 'Pa', '0.00002']);
    // Only the channel confirmed is of the new content; the other keeps the content it was made for, so it stays unapplied.
    assert.deepEqual(store.profile(filePath)?.channels.map(entry => [entry.factor, entry.sourceContentId]), [[20, 'sha256:new'], [20, 'sha256:old']]);
});

test('a 2-channel recording replaced and confirmed again on channel 1: the store\'s half of calibration-replace-2ch.json (#901)', async () => {
    type Profile = import('../shared/analysis/analysisTypes').CalibrationProfile;
    const fixture = JSON.parse(readFileSync(path.resolve(process.cwd(), 'src/test/fixtures/calibration-replace-2ch.json'), 'utf8')) as {
        labels: string[];
        steps: Array<{ step: string; profile: Profile; onDisk: 'old' | 'new'; applied: string[] }>;
    };
    const contents = { old: 'sha256:old', new: 'sha256:new' };
    const named = (profile: Profile): Profile => ({
        ...profile,
        channels: profile.channels.map(channel => (channel.sourceContentId
            ? { ...channel, sourceContentId: channel.sourceContentId === '<old>' ? contents.old : contents.new }
            : channel)),
    });
    const vscodeMock = {
        env: { language: 'en' },
        window: {
            showInformationMessage() {},
            // Channel 1, then "calibrated"; every value as offered (the stored ones).
            showQuickPick: async (items: Array<{ label: string }>) => items[0],
            showInputBox: async (options: { value: string }) => options.value,
        },
    };
    const calibrationStore = loadCalibrationStoreWith(vscodeMock);
    const filePath = path.resolve('/tmp/replaced-2ch.wav');
    const storageKey = 'audioWandasAnalyzer.calibrationProfiles.v1';
    const [stored0, bound, replaced, confirmed] = fixture.steps;
    const stored: Record<string, unknown> = { [storageKey]: { [filePath]: named(stored0.profile) } };
    const store = new calibrationStore.CalibrationStore({
        workspaceState: {
            get: <T>(key: string, fallback: T): T => (stored[key] as T | undefined) ?? fallback,
            update: async (key: string, value: unknown) => { stored[key] = value; },
        },
    } as unknown as import('vscode').ExtensionContext);
    const why = (step: { step: string }) => `Rule: the store follows calibration-replace-2ch.json at "${step.step}" (#901). Fix: CalibrationStore.contentRead / configureTrack`;
    // The folder table marks each channel whose calibration applies (CalibrationStore.applies), as the fixture says.
    const marked = (step: { applied: string[] }) => step.applied.flatMap((said, channel) => (said === 'calibrated' ? [channel] : []));

    // The analysis of the old content under the stored profile binds it.
    await store.contentRead(filePath, store.profile(filePath), contents[stored0.onDisk]);
    assert.deepEqual(store.profile(filePath), named(bound.profile), why(bound));
    assert.deepEqual(store.applies(filePath), marked(bound), why(bound));
    // The file replaced and analysed again: nothing is bound anew, and the folder table says uncalibrated.
    await store.contentRead(filePath, store.profile(filePath), contents[replaced.onDisk]);
    assert.deepEqual(store.profile(filePath), named(replaced.profile), why(replaced));
    assert.deepEqual(store.applies(filePath), marked(replaced), why(replaced));
    // Channel 1 confirmed again from the track (the backend's answer: neither applied, both set aside).
    const unapplied = {
        calibrationStatus: 'uncalibrated' as const, calibrationSource: 'default' as const, factor: 1, linearUnit: 'FS', referenceValue: 1,
        referenceUnit: 'FS', levelUnit: 'dBFS', levelReferenceLabel: 'dBFS', calibrationSourceChanged: true,
    };
    const channel = { peakAbsolute: 0.5, rawPeakFullScale: 0.5, fullScale: true, sourceUnit: 'FS', sourceLevelReferenceLabel: 'dBFS', measurement: unapplied };
    await store.configureTrack({
        filePath, fileName: 'replaced-2ch.wav', sampleRateHz: 8000, durationSeconds: 1, channelCount: 2, sampleCount: 8000,
        sourceContentId: contents[confirmed.onDisk], channels: fixture.labels.map(label => ({ ...channel, label })),
    });
    assert.deepEqual(store.profile(filePath), named(confirmed.profile), why(confirmed));
    assert.deepEqual(store.applies(filePath), marked(confirmed), why(confirmed));
});

test('calibration row helpers draw badges, peak text and requests', () => {
    const measurement = (linearUnit: string, levelReferenceLabel: string) => ({
        calibrationStatus: 'calibrated' as const, calibrationSource: 'manual' as const, factor: 2, linearUnit,
        referenceValue: 2e-5, referenceUnit: linearUnit, levelUnit: 'dB SPL', levelReferenceLabel,
    });
    const channel = (extra: object) => ({ label: 'L', peakAbsolute: 5, fullScale: true, sourceUnit: 'FS', sourceLevelReferenceLabel: 'dBFS', peakLevelDb: 80, ...extra });
    const track = (channels: object[]) => ({ filePath: '/a.wav', fileName: 'a.wav', channels }) as unknown as ComparisonTrackState;
    const pa = measurement('Pa', 'dB SPL re 20 µPa');

    assert.equal(calibrationBadgeHtml([channel({ measurement: measurement('<b>', 'x') })], STR), '<span class="calibration-badge" data-hint="&lt;b&gt;; factor 2; x" aria-description="&lt;b&gt;; factor 2; x">Calibrated: &lt;b&gt;</span>');
    assert.equal(peakText(channel({}), 'Peak'), null, 'uncalibrated channels keep the runtime dBFS text');
    assert.match(peakText(channel({ measurement: pa }), 'Peak') ?? '', /^Peak 5\.00 Pa/);
    assert.equal(channelMetricSummaryHtml(channel({}), 'Peak'), '<span>Peak 80.0 dBFS</span>');
    assert.equal(channelMetricSummaryHtml(channel({ peakLevelDb: Number.NEGATIVE_INFINITY }), 'Peak'), '<span>Peak —</span>');
    assert.equal(channelMetricSummaryHtml(channel({ peakLevelDb: Number.NaN }), 'Peak'), '<span>Peak —</span>');
    assert.equal(channelMetricSummaryHtml(undefined, 'Peak'), '<span>Peak —</span>');
    assert.match(channelMetricSummaryHtml(channel({ measurement: pa }), 'Peak'), /^<span>Peak 5\.00 Pa/);
    assert.deepEqual(calibrationRequest(3, track([channel({}), channel({ label: '' })])), {
        type: 'configure-calibration', trackIndex: 3, filePath: '/a.wav',
        channels: [{ channelIndex: 0, label: 'L' }, { channelIndex: 1, label: 'Channel 2' }],
    });
});

test('calibration uses composition rather than global prototype or panel-method patches', () => {
    const source = readFileSync(path.resolve(process.cwd(), 'src/extension/calibrationPanelRuntime.ts'), 'utf8');
    assert.doesNotMatch(source, /prototype|ComparisonPanel\.show\s*=/u);
    assert.match(source, /ComparisonPanel\.setShownListener\(/u);
});

test('ComparisonPanel result ownership follows accepted in-place reanalysis', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as {
        _load: (request: string, parent: unknown, isMain: boolean) => unknown;
    };
    const originalLoad = NodeModule._load;
    NodeModule._load = function patchedLoad(request: string, parent: unknown, isMain: boolean): unknown {
        if (request === 'vscode') { return {}; }
        return originalLoad.call(this, request, parent, isMain);
    };

    let ComparisonPanel: typeof import('../webview/panels/ComparisonPanel').ComparisonPanel;
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        ComparisonPanel = require('../webview/panels/ComparisonPanel').ComparisonPanel;
    } finally {
        NodeModule._load = originalLoad;
    }

    const panel = {};
    const original = {
        filePath: '/tmp/replaced.wav',
        fileName: 'replaced.wav',
        sampleRateHz: 8_000,
        durationSeconds: 1,
        channelCount: 1,
        sampleCount: 8_000,
        analysisRevision: 0,
        channels: [],
    };
    const updated = { ...original, channelCount: 2, analysisRevision: 1 };

    ComparisonPanel.updateResults(panel, [original]);
    ComparisonPanel.updateResults(panel, [updated]);

    assert.equal(ComparisonPanel.getResults(panel)[0], updated);

    const retained = { ...updated, filePath: '/tmp/retained.wav', fileName: 'retained.wav' };
    ComparisonPanel.updateResults(panel, [updated, retained]);
    const replacement = { ...updated, analysisRevision: 2 };
    assert.deepEqual(ComparisonPanel.replaceResult(panel, replacement), [replacement, retained]);
    assert.deepEqual(ComparisonPanel.getResults(panel), [replacement, retained]);
});

test('calibration inputs reject values that can overflow or underflow analysis', async () => {
    const { validateCalibrationFactorInput, validateCalibrationValueInput } = await import('../shared/analysis/calibrationModel');
    const strings = getStrings('en');
    assert.equal(validateCalibrationValueInput('1e-150', strings), undefined);
    assert.equal(validateCalibrationValueInput('1e150', strings), undefined);
    assert.match(validateCalibrationValueInput('1e-151', strings) ?? '', /1e-150/);
    assert.match(validateCalibrationValueInput('1e151', strings) ?? '', /1e150/);
    assert.equal(validateCalibrationFactorInput('1e24', 1e10, strings), undefined);
    assert.match(validateCalibrationFactorInput('1.1e24', 1e10, strings) ?? '', /largest sample/);
});

test('calibration profile writes serialize read-modify-write updates', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as {
        _load: (request: string, parent: unknown, isMain: boolean) => unknown;
    };
    const originalLoad = NodeModule._load;
    NodeModule._load = function patchedLoad(request: string, parent: unknown, isMain: boolean): unknown {
        if (request === 'vscode') { return {}; }
        return originalLoad.call(this, request, parent, isMain);
    };
    let calibrationStore: typeof import('../extension/calibrationStore');
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        calibrationStore = require('../extension/calibrationStore');
    } finally {
        NodeModule._load = originalLoad;
    }
    const storageKey = 'audioWandasAnalyzer.calibrationProfiles.v1';
    const firstPath = path.resolve('/tmp/concurrent-a.wav');
    const secondPath = path.resolve('/tmp/concurrent-b.wav');
    const profile = (label: string) => ({
        schemaVersion: 1 as const,
        channels: [{
            channelIndex: 0,
            expectedLabel: label,
            status: 'calibrated' as const,
            source: 'manual' as const,
            factor: 2,
            unit: 'Pa',
            referenceValue: 2e-5,
        }],
    });
    const firstProfile = profile('a');
    const secondProfile = profile('b');
    const stored: Record<string, unknown> = {
        [storageKey]: {
            [firstPath]: firstProfile,
            [secondPath]: secondProfile,
        },
    };
    let releaseFirst: (() => void) | undefined;
    const firstWriteGate = new Promise<void>((resolve) => { releaseFirst = resolve; });
    let updateCalls = 0;
    const context = {
        workspaceState: {
            get: <T>(key: string, fallback: T): T => (stored[key] as T | undefined) ?? fallback,
            update: async (key: string, value: unknown): Promise<void> => {
                updateCalls += 1;
                if (updateCalls === 1) {
                    await firstWriteGate;
                }
                stored[key] = value;
            },
        },
    } as unknown as import('vscode').ExtensionContext;
    const store = new calibrationStore.CalibrationStore(context);

    const first = store.discardStale(
        firstPath,
        new BackendRequestError('stale-calibration', 'invalid-input', 'Calibration channel label mismatch'),
        firstProfile,
    );
    const second = store.discardStale(
        secondPath,
        new BackendRequestError('stale-calibration', 'invalid-input', 'Calibration channel label mismatch'),
        secondProfile,
    );
    await new Promise<void>((resolve) => { setImmediate(resolve); });
    assert.equal(updateCalls, 1);
    releaseFirst?.();
    await Promise.all([first, second]);

    assert.equal(updateCalls, 2);
    assert.deepEqual(stored[storageKey], {});
});

test('a calibration that could not be saved is said to its caller, and the ones after it are saved (#1252)', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
    const originalLoad = NodeModule._load;
    NodeModule._load = function patchedLoad(request: string, parent: unknown, isMain: boolean): unknown {
        return request === 'vscode' ? {} : originalLoad.call(this, request, parent, isMain);
    };
    let calibrationStore: typeof import('../extension/calibrationStore');
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        calibrationStore = require('../extension/calibrationStore');
    } finally {
        NodeModule._load = originalLoad;
    }
    const storageKey = 'audioWandasAnalyzer.calibrationProfiles.v1';
    const paths = ['a', 'b', 'c'].map(name => path.resolve(`/tmp/failed-save-${name}.wav`));
    const profile = { schemaVersion: 1 as const, channels: [{ channelIndex: 0, expectedLabel: 'x', status: 'calibrated' as const, source: 'manual' as const, factor: 2, unit: 'Pa', referenceValue: 2e-5 }] };
    const stored: Record<string, unknown> = { [storageKey]: Object.fromEntries(paths.map(file => [file, profile])) };
    let calls = 0;
    const store = new calibrationStore.CalibrationStore({
        workspaceState: {
            get: <T>(key: string, fallback: T): T => (stored[key] as T | undefined) ?? fallback,
            update: async (key: string, value: unknown): Promise<void> => {
                calls += 1;
                if (calls === 1) throw new Error('disk full');
                stored[key] = value;
            },
        },
    } as unknown as import('vscode').ExtensionContext);
    const discard = (file: string) => store.discardStale(file, new BackendRequestError('stale-calibration', 'invalid-input', 'Calibration channel label mismatch'), profile);
    // The second waits in the queue behind the one that fails; the third is asked for once both are over.
    const [first, second] = await Promise.allSettled([discard(paths[0]), discard(paths[1])]);
    const why = 'Rule: one failed save blocks no other (#1252). Fix: src/shared/calibration/calibrationStore.ts: enqueueWrite';
    assert.equal(first.status, 'rejected', why);
    assert.equal(second.status, 'fulfilled', why);
    await discard(paths[2]);
    assert.deepEqual(Object.keys(stored[storageKey] as object), [paths[0]], why);
});

test('stale persisted calibration is discarded and advances the analysis revision', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as {
        _load: (request: string, parent: unknown, isMain: boolean) => unknown;
    };
    const originalLoad = NodeModule._load;
    NodeModule._load = function patchedLoad(request: string, parent: unknown, isMain: boolean): unknown {
        if (request === 'vscode') { return {}; }
        return originalLoad.call(this, request, parent, isMain);
    };

    let calibrationStore: typeof import('../extension/calibrationStore');
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        calibrationStore = require('../extension/calibrationStore');
    } finally {
        NodeModule._load = originalLoad;
    }

    const filePath = '/tmp/replaced.wav';
    const storageKey = 'audioWandasAnalyzer.calibrationProfiles.v1';
    const profile = {
        schemaVersion: 1 as const,
        channels: [{
            channelIndex: 0,
            expectedLabel: 'old-channel',
            status: 'calibrated' as const,
            source: 'manual' as const,
            factor: 2,
            unit: 'Pa',
            referenceValue: 2e-5,
        }],
    };
    const stored: Record<string, unknown> = {
        [storageKey]: {
            [path.resolve(filePath)]: profile,
        },
    };
    const context = {
        workspaceState: {
            get: <T>(key: string, fallback: T): T => (stored[key] as T | undefined) ?? fallback,
            update: async (key: string, value: unknown): Promise<void> => { stored[key] = value; },
        },
    } as unknown as import('vscode').ExtensionContext;
    const store = new calibrationStore.CalibrationStore(context);

    assert.equal(await store.discardStale(
        filePath,
        new BackendRequestError('stale-calibration', 'invalid-input', 'Calibration channel label mismatch'),
        profile,
    ), true);
    assert.equal(store.profile(filePath), undefined);
    assert.equal(store.analysisRevision(filePath), 1);
    stored[storageKey] = { [path.resolve(filePath)]: profile };
    assert.equal(await store.discardStale(
        filePath,
        new BackendRequestError('stale-calibration', 'invalid-input', 'Calibration factor for channel 0 exceeds the safe limit 1e+24 for source peak 1e+10'),
        profile,
    ), true);
    const replacementProfile = {
        ...profile,
        channels: [{ ...profile.channels[0], factor: 3 }],
    };
    stored[storageKey] = { [path.resolve(filePath)]: replacementProfile };
    assert.equal(await store.discardStale(
        filePath,
        new BackendRequestError('stale-calibration', 'invalid-input', 'Calibration factor for channel 0 exceeds the safe limit 1e+24 for source peak 1e+10'),
        profile,
    ), false);
    assert.deepEqual(store.profile(filePath), replacementProfile);
    assert.equal(await store.discardStale(
        filePath,
        new Error('unrelated backend failure'),
        replacementProfile,
    ), false);
    assert.equal(await store.discardStale(
        filePath,
        new BackendRequestError('input-error', 'invalid-input', 'Calibration channel label mismatch'),
        replacementProfile,
    ), false, 'only the stale-calibration code discards, whatever the message says');
    assert.deepEqual(store.profile(filePath), replacementProfile);
});

test('calibration profile lookup uses the same real filesystem path as the backend', (context) => {
    const directory = mkdtempSync(path.join(os.tmpdir(), 'awa-calibration-'));
    context.after(() => { rmSync(directory, { recursive: true, force: true }); });
    // The alias goes through a linked folder: a junction on Windows, which needs no extra rights there (a file
    // symlink would need developer mode or an administrator), and a symlink elsewhere ('junction' is ignored).
    mkdirSync(path.join(directory, 'real'));
    symlinkSync(path.join(directory, 'real'), path.join(directory, 'alias'), 'junction');
    const targetPath = path.join(directory, 'real', 'target.wav');
    const symlinkPath = path.join(directory, 'alias', 'target.wav');
    writeFileSync(targetPath, 'fixture');

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const calibrationStore = require('../extension/calibrationStore') as typeof import('../extension/calibrationStore');
    const profile = {
        schemaVersion: 1 as const,
        channels: [{
            channelIndex: 0,
            expectedLabel: 'input',
            status: 'calibrated' as const,
            source: 'manual' as const,
            factor: 2,
            unit: 'Pa',
            referenceValue: 2e-5,
        }],
    };
    const extensionContext = {
        workspaceState: {
            get: <T>(_key: string, _fallback: T): T => ({
                [realpathSync.native(targetPath)]: profile,
            } as T),
        },
    } as unknown as import('vscode').ExtensionContext;
    const store = new calibrationStore.CalibrationStore(extensionContext);

    assert.deepEqual(store.profile(symlinkPath), profile);
});

test('native injected calibration retry preserves cancellation token and request error revision', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
    const originalLoad = NodeModule._load;
    class CancellationError extends Error {}
    NodeModule._load = function(request, parent, isMain): unknown {
        if (request === 'vscode') return { CancellationError };
        if (request === './pythonEnvironment') return { resolveConfiguredPythonCommand: (command: string) => command };
        return originalLoad.call(this, request, parent, isMain);
    };
    let backendModule: typeof import('../extension/pythonBackendServer');
    let calibrationStore: typeof import('../extension/calibrationStore');
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        backendModule = require('../extension/pythonBackendServer');
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        calibrationStore = require('../extension/calibrationStore');
    } finally { NodeModule._load = originalLoad; }
    const { BackendStartupCancelledError } = await import('../extension/backendIpc');
    const profile = { schemaVersion: 1 as const, channels: [] };
    const storageKey = 'audioWandasAnalyzer.calibrationProfiles.v1';
    const stored: Record<string, unknown> = { [storageKey]: { [path.resolve('source')]: profile } };
    const extensionContext = {
        workspaceState: {
            get: <T>(key: string, fallback: T): T => (stored[key] as T | undefined) ?? fallback,
            update: async (key: string, value: unknown): Promise<void> => { stored[key] = value; },
        },
    } as unknown as import('vscode').ExtensionContext;
    const store = new calibrationStore.CalibrationStore(extensionContext);
    let revision = 2;
    const tokens: unknown[] = [];
    const token = { isCancellationRequested: false } as import('vscode').CancellationToken;
    const server = new class extends backendModule.PythonBackendServer {
        failCancellation = false;
        constructor() {
            super('unused', () => ({ command: 'python3', args: [] }), () => {}, () => {}, {
                current: () => ({ calibrationProfile: profile, analysisRevision: revision }),
                discardStale: async (filePath, error, attempted) => {
                    if (!(error instanceof backendModule.AnalysisRequestError)) return false;
                    assert.equal(error.analysisRevision, 2);
                    // The real predicate must still see the backend code through the wrapper.
                    const discarded = await store.discardStale(
                        filePath, error, attempted.calibrationProfile!,
                    );
                    if (discarded) revision = 3;
                    return discarded;
                },
            });
        }
        protected override async request<K extends import('../shared/protocol/backendProtocol').BackendCommand>(
            _command: K, _payload: import('../shared/protocol/backendProtocol').BackendPayload<K>, _id?: string,
            cancellation?: import('vscode').CancellationToken,
        ): Promise<import('../shared/protocol/backendProtocol').BackendResult<K>> {
            tokens.push(cancellation);
            if (this.failCancellation) throw new BackendStartupCancelledError();
            if (tokens.length === 1) throw new BackendRequestError('stale-calibration', 'invalid-input', 'Calibration channel label mismatch');
            return {};
        }
    }();
    await server.analyze('source', {}, token);
    assert.deepEqual(tokens, [token, token]);
    assert.equal(store.profile('source'), undefined);
    server.failCancellation = true;
    await assert.rejects(server.analyze('source', {}, token), CancellationError);
    assert.equal(tokens.length, 3);
});

test('the calibration command follows the panel in front, its live results and recreated panels', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
    const originalLoad = NodeModule._load;
    const configured: Array<{ path: string; labels: string[] }> = [];
    const result = (filePath: string, label: string) => ({ filePath, fileName: filePath, channels: [{ label }] });
    const results = new Map<object, ReturnType<typeof result>[]>();
    const panel = () => {
        const messages = new Set<(message: unknown) => unknown>();
        const disposals: Array<() => void> = [];
        const views: Array<(event: { webviewPanel: object }) => void> = [];
        return { active: true, messages, disposals, views,
            webview: { onDidReceiveMessage: (listener: (message: unknown) => unknown) => {
                messages.add(listener); return { dispose: () => messages.delete(listener) };
            } },
            onDidDispose: (listener: () => void) => { disposals.push(listener); },
            onDidChangeViewState: (listener: (event: { webviewPanel: object }) => void) => { views.push(listener); },
        };
    };
    let shown!: (value: ReturnType<typeof panel>) => void;
    let configureActive!: () => Promise<void>;
    NodeModule._load = function(request, parent, isMain): unknown {
        if (request === 'vscode') return {
            env: { language: 'en' },
            commands: { registerCommand: (_name: string, action: () => Promise<void>) => { configureActive = action; return { dispose() {} }; } },
            window: { showInformationMessage() {}, showQuickPick: async (items: unknown[]) => items[0] },
        };
        if (request === '../webview/panels/ComparisonPanel') return { ComparisonPanel: {
            setShownListener: (listener: typeof shown) => { shown = listener; },
            getResults: (value: object) => results.get(value) ?? [],
        } };
        return originalLoad.call(this, request, parent, isMain);
    };
    // notify.ts may have been loaded by an earlier test with another vscode.
    delete require.cache[require.resolve('../extension/notify')];
    let runtime: typeof import('../extension/calibrationPanelRuntime');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    try { runtime = require('../extension/calibrationPanelRuntime'); }
    finally { NodeModule._load = originalLoad; }
    const store = { configureTrack: async (track: { filePath: string; channels: Array<{ label: string }> }) => {
        configured.push({ path: track.filePath, labels: track.channels.map(channel => channel.label) });
    } } as unknown as import('../extension/calibrationStore').CalibrationStore;
    const panels = new runtime.CalibrationPanels(store);
    const first = panel(); results.set(first, [result('/a.wav', 'old')]);
    shown(first); shown(first);
    assert.equal(first.messages.size, 0, 'the panel button goes through PanelController, not a second listener');
    assert.equal(first.views.length, 1);
    assert.equal(first.disposals.length, 1);
    results.set(first, [result('/a.wav', 'updated')]);
    await configureActive();
    first.active = false;
    first.views.forEach(view => view({ webviewPanel: first }));
    await configureActive();
    assert.equal(configured.length, 1, 'a panel that left the front is not configured');
    first.disposals.forEach(dispose => dispose());
    const recreated = panel(); results.set(recreated, [result('/b.wav', 'new')]);
    shown(recreated); await configureActive();
    assert.deepEqual(configured, [{ path: '/a.wav', labels: ['updated'] }, { path: '/b.wav', labels: ['new'] }]);
    panels.dispose();
});

test('a calibration stored before it named its content is bound to the content an analysis under it read (#901)', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
    const originalLoad = NodeModule._load;
    NodeModule._load = function patchedLoad(request: string, parent: unknown, isMain: boolean): unknown {
        if (request === 'vscode') { return {}; }
        return originalLoad.call(this, request, parent, isMain);
    };
    let calibrationStore: typeof import('../extension/calibrationStore');
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        calibrationStore = require('../extension/calibrationStore');
    } finally {
        NodeModule._load = originalLoad;
    }
    const filePath = path.resolve('/tmp/bind-legacy.wav');
    const storageKey = 'audioWandasAnalyzer.calibrationProfiles.v1';
    const legacy = {
        schemaVersion: 1 as const,
        channels: [
            { channelIndex: 0, expectedLabel: 'ch0', status: 'calibrated' as const, source: 'manual' as const, factor: 2, unit: 'Pa', referenceValue: 2e-5 },
            { channelIndex: 1, expectedLabel: 'ch1', status: 'uncalibrated' as const, source: 'default' as const, factor: 1, unit: '', referenceValue: 1 },
            { channelIndex: 2, expectedLabel: 'ch2', status: 'calibrated' as const, source: 'manual' as const, factor: 3, unit: 'Pa', referenceValue: 2e-5, sourceContentId: 'sha256:earlier' },
        ],
    };
    const stored: Record<string, unknown> = { [storageKey]: { [filePath]: legacy } };
    let writes = 0;
    const store = new calibrationStore.CalibrationStore({
        workspaceState: {
            get: <T>(key: string, fallback: T): T => (stored[key] as T | undefined) ?? fallback,
            update: async (key: string, value: unknown): Promise<void> => { writes += 1; stored[key] = value; },
        },
    } as unknown as import('vscode').ExtensionContext);
    const events: unknown[] = [];
    store.onDidChange(event => { events.push(event); });

    // Another profile than the one stored was applied: nothing is bound (the analysis did not read under it).
    assert.equal(await store.bindContent(filePath, { ...legacy, channels: legacy.channels.map(channel => ({ ...channel, factor: 9 })) }, 'sha256:now'), false,
        'Rule: only the profile an analysis applied is bound to what it read (#901). Fix: CalibrationStore.bindContent compares the stored profile to the applied one');
    assert.equal(writes, 0);

    assert.equal(await store.bindContent(filePath, legacy, 'sha256:now'), true);
    const bound = store.profile(filePath);
    assert.deepEqual(bound?.channels.map(channel => channel.sourceContentId), ['sha256:now', undefined, 'sha256:earlier'],
        'Rule: an unbound calibrated channel takes the content read; an uncalibrated or already bound one keeps what it has (#901). Fix: CalibrationStore.bindContent');
    assert.deepEqual(bound?.channels.map(channel => channel.factor), [2, 1, 3], 'Fix: CalibrationStore.bindContent changes no value');
    assert.deepEqual(events, [], 'Rule: binding changes no value, so nothing is analysed again (#901). Fix: CalibrationStore.bindContent must not notify');
    assert.equal(store.analysisRevision(filePath), 0, 'Fix: CalibrationStore.bindContent must not bump the analysis revision');

    // An analysis that ran under the unbound profile and failed as stale (the file was replaced meanwhile) still
    // discards the bound one: the bind changed no value (Codex/Claude review on #902).
    const copy = { ...stored };
    assert.equal(await store.discardStale(filePath, new BackendRequestError('stale-calibration', 'invalid-input', 'Calibration channel label mismatch'), legacy), true,
        'Rule: a stale request under the unbound profile discards the profile bound since (#901). Fix: CalibrationStore.discardStale compares with sameExceptBinding');
    assert.equal(store.profile(filePath), undefined);
    Object.assign(stored, copy);

    // Bound once: a later analysis (of other content) does not move it.
    assert.equal(await store.bindContent(filePath, bound, 'sha256:replaced'), false);
    assert.equal(store.profile(filePath)?.channels[0].sourceContentId, 'sha256:now');
    assert.equal(writes, 2);
    // A profile bound to one content does not stand for another bound one.
    assert.equal(await store.discardStale(filePath, new BackendRequestError('stale-calibration', 'invalid-input', 'x'),
        { ...legacy, channels: legacy.channels.map(channel => (channel.channelIndex === 0 ? { ...channel, sourceContentId: 'sha256:else' } : channel)) }), false);
});

test('the folder table marks a file calibrated only while its stored calibration applies to what was read (#901)', async () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as { _load: (request: string, parent: unknown, isMain: boolean) => unknown };
    const originalLoad = NodeModule._load;
    NodeModule._load = function patchedLoad(request: string, parent: unknown, isMain: boolean): unknown {
        if (request === 'vscode') { return {}; }
        return originalLoad.call(this, request, parent, isMain);
    };
    let calibrationStore: typeof import('../extension/calibrationStore');
    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        calibrationStore = require('../extension/calibrationStore');
    } finally {
        NodeModule._load = originalLoad;
    }
    const filePath = path.resolve('/tmp/applies.wav');
    const storageKey = 'audioWandasAnalyzer.calibrationProfiles.v1';
    const calibrated = (channelIndex: number, sourceContentId?: string) => ({
        channelIndex, expectedLabel: `ch${channelIndex}`, status: 'calibrated' as const, source: 'manual' as const, factor: 2, unit: 'Pa', referenceValue: 2e-5,
        ...(sourceContentId ? { sourceContentId } : {}),
    });
    const legacy = { schemaVersion: 1 as const, channels: [calibrated(0)] };
    const stored: Record<string, unknown> = { [storageKey]: { [filePath]: legacy } };
    const store = new calibrationStore.CalibrationStore({
        workspaceState: {
            get: <T>(key: string, fallback: T): T => (stored[key] as T | undefined) ?? fallback,
            update: async (key: string, value: unknown): Promise<void> => { stored[key] = value; },
        },
    } as unknown as import('vscode').ExtensionContext);
    const changed: string[] = [];
    const events: unknown[] = [];
    store.onDidChangeApplied(key => { changed.push(key); });
    store.onDidChange(event => { events.push(event); });

    assert.deepEqual(store.applies('/tmp/none.wav'), [], 'no calibration stored: uncalibrated');
    assert.deepEqual(store.applies(filePath), [0], 'not read yet: a stored calibrated channel is taken to apply');
    // The first read binds the older calibration to the content read (a scan of a file only listed does this too).
    await store.contentRead(filePath, legacy, 'sha256:first');
    assert.equal(store.profile(filePath)?.channels[0].sourceContentId, 'sha256:first');
    assert.deepEqual(store.applies(filePath), [0]);
    const key = calibrationStore.calibrationFileKey(filePath);
    assert.deepEqual(changed, [key], 'Rule: an export names the content a calibration belongs to, also one just bound to it (#1348). Fix: CalibrationStore.contentRead compares applied(), not the channels alone');
    assert.equal(store.applied(filePath)[0].sourceContentId, 'sha256:first');
    await store.contentRead(filePath, store.profile(filePath), 'sha256:first');
    assert.equal(changed.length, 1, 'bound already: nothing to tell');
    // The file is replaced: the next read names other content, so the mark says uncalibrated, once, with nothing analysed again.
    const bound = store.profile(filePath)!;
    await store.contentRead(filePath, bound, 'sha256:replaced');
    assert.deepEqual(store.applies(filePath), [],
        'Rule: the folder table\'s calibrated mark follows what applies to the file as read, not "a profile is stored" (#901 item 3). Fix: CalibrationStore.applies compares each calibrated channel\'s sourceContentId with the content last read');
    assert.deepEqual(changed, [key, key], 'Fix: CalibrationStore.contentRead fires onDidChangeApplied when applied() changes');
    await store.contentRead(filePath, bound, 'sha256:replaced');
    assert.equal(changed.length, 2, 'the same content read again changes nothing');
    assert.deepEqual(events, [], 'a read changes no value: no change event, nothing analysed again');
    // One channel confirmed again for the new content applies; one only of the old content does not.
    stored[storageKey] = { [filePath]: { schemaVersion: 1, channels: [calibrated(0, 'sha256:first'), calibrated(1, 'sha256:replaced')] } };
    assert.deepEqual(store.applies(filePath), [1], 'Rule: a channel is marked calibrated by its own calibration, never by another channel\'s. Fix: CalibrationStore.applies');
    stored[storageKey] = { [filePath]: { schemaVersion: 1, channels: [{ ...calibrated(0), status: 'uncalibrated' as const }] } };
    assert.deepEqual(store.applies(filePath), [], 'a profile of uncalibrated channels only applies no calibration');

    // Read under no calibration (removed, the file replaced, opened again), then calibrated for the new content:
    // the mark compares with what the file holds now (agy review on #919).
    delete (stored[storageKey] as Record<string, unknown>)[filePath];
    await store.contentRead(filePath, undefined, 'sha256:h2');
    stored[storageKey] = { [filePath]: { schemaVersion: 1, channels: [calibrated(0, 'sha256:h2')] } };
    assert.deepEqual(store.applies(filePath), [0],
        'Rule: a read under no calibration still says what the file holds (#901). Fix: CalibrationStore.contentRead remembers the content without a profile');
    // A bulk write confirms its channel for the content its survey read, which is what the file holds now.
    await store.contentRead(filePath, undefined, 'sha256:h1');
    const profileNow = store.profile(filePath);
    const outcome = await store.writeBulk([{ filePath, expected: profileNow, next: { schemaVersion: 1, channels: [calibrated(0, 'sha256:h3')] }, contentRead: 'sha256:h3' }]);
    assert.deepEqual(outcome.written, [filePath]);
    assert.deepEqual(store.applies(filePath), [0],
        'Rule: what a calibration write read of the file is what it holds now (#901). Fix: CalibrationStore.writeBulk / persistChannel set readContent to the content confirmed');
});

test('another unit starts from its own reference (0 dB), not from the one stored for the unit before; the same unit keeps the stored one', async () => {
    const filePath = path.resolve('/tmp/unit.wav');
    for (const [typed, offered] of [['V', '1'], ['Pa', '0.00005']]) {
        const prefilled: string[] = [];
        const calibrationStore = loadCalibrationStoreWith({
            env: { language: 'en' },
            window: {
                showInformationMessage() {}, showQuickPick: async (items: unknown[]) => items[0],
                // The factor as offered, the unit typed, the reference as offered.
                showInputBox: async (options: { value: string }) => { prefilled.push(options.value); return prefilled.length === 2 ? typed : options.value; },
            },
        });
        const stored: Record<string, unknown> = { 'audioWandasAnalyzer.calibrationProfiles.v1': { [filePath]: { schemaVersion: 1, channels: [
            { channelIndex: 0, expectedLabel: 'ch0', status: 'calibrated', source: 'manual', factor: 10, unit: 'Pa', referenceValue: 5e-5 }] } } };
        const store = new calibrationStore.CalibrationStore({ workspaceState: {
            get: <T>(key: string, fallback: T): T => (stored[key] as T | undefined) ?? fallback,
            update: async (key: string, value: unknown) => { stored[key] = value; },
        } } as unknown as import('vscode').ExtensionContext);
        await store.configureTrack({
            filePath, fileName: 'unit.wav', sampleRateHz: 8000, durationSeconds: 1, channelCount: 1, sampleCount: 8000,
            channels: [{ peakAbsolute: 0.5, rawPeakFullScale: 0.5, fullScale: true, sourceUnit: 'FS', sourceLevelReferenceLabel: 'dBFS', label: 'ch0' }],
        });
        assert.deepEqual(prefilled, ['10', 'Pa', offered], 'Rule: Enter on every prompt gives a level of the unit typed (a Pa reference under V is 94 dB off). Fix: calibrationStore.ts defaultReference');
    }
});

test('a scan tells the policy the content it read, so a file only listed is bound too (#901)', async () => {
    const { AnalysisClient } = await import('../shared/analysis/analysisClient');
    const told: Array<[string, unknown, string]> = [];
    const profile = { schemaVersion: 1 as const, channels: [{ channelIndex: 0, expectedLabel: 'ch0', status: 'calibrated' as const, source: 'manual' as const, factor: 2, unit: 'Pa', referenceValue: 2e-5 }] };
    let current: { calibrationProfile?: typeof profile; analysisRevision: number } = { calibrationProfile: profile, analysisRevision: 1 };
    let ok = true;
    class FakeClient extends AnalysisClient {
        protected async request(): Promise<never> {
            return (ok ? { ok: true, input: { sourceContentId: 'sha256:scanned' } } : { ok: false, reason: 'x' }) as never;
        }
    }
    const client = new FakeClient({
        current: () => current,
        analysed: async (filePath, applied, contentId) => { told.push([filePath, applied.calibrationProfile, contentId]); },
    });
    const payload = { filePath: '/tmp/listed.wav', recipe: {}, stage: 'input' } as unknown as Parameters<typeof client.scan>[0];
    await client.scan(payload);
    ok = false;
    await client.scan(payload);
    ok = true;
    current = { analysisRevision: 0 };
    await client.scan(payload);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(told, [['/tmp/listed.wav', profile, 'sha256:scanned'], ['/tmp/listed.wav', undefined, 'sha256:scanned']],
        'Rule: a scan reads the file as an analysis does, so the content it read is told the host, under the calibration it applied or none (#901). Fix: AnalysisClient.scan calls contextPolicy.analysed with the result\'s input.sourceContentId');
});

test('an analysis tells the policy the content it read, under a stored calibration or none (#901)', async () => {
    const { AnalysisClient } = await import('../shared/analysis/analysisClient');
    const told: Array<[string, unknown, string]> = [];
    const profile = { schemaVersion: 1 as const, channels: [{ channelIndex: 0, expectedLabel: 'ch0', status: 'calibrated' as const, source: 'manual' as const, factor: 2, unit: 'Pa', referenceValue: 2e-5 }] };
    let current: { calibrationProfile?: typeof profile; analysisRevision: number } = { calibrationProfile: profile, analysisRevision: 4 };
    class FakeClient extends AnalysisClient {
        protected async request(): Promise<never> {
            return { filePath: '/tmp/a.wav', sourceContentId: 'sha256:read' } as never;
        }
    }
    const client = new FakeClient({
        current: () => current,
        analysed: async (filePath, applied, contentId) => { told.push([filePath, applied.calibrationProfile, contentId]); },
    });
    await client.analyze('/tmp/a.wav', {});
    current = { analysisRevision: 0 };
    await client.analyze('/tmp/a.wav', {});
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(told, [['/tmp/a.wav', profile, 'sha256:read'], ['/tmp/a.wav', undefined, 'sha256:read']],
        'Rule: the content an analysis read binds the profile it applied, and is told under no calibration too, since a later calibration is compared with it (#901). Fix: AnalysisClient.analyzeWithContext calls contextPolicy.analysed after every analysis that names its content');
});

test('a file that ends before its header says has a mark that says both lengths; any other has none', () => {
    assert.equal(cutBadgeHtml(2, undefined, STR), '');
    assert.match(cutBadgeHtml(1, 2, STR), /1\.00 s of the 2\.00 s[^>]*>Cut off</);
    assert.match(cutBadgeHtml(1, 2, getStrings('ja')), /2\.00 秒のうち、1\.00 秒/);
});
