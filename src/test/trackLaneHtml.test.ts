import assert from 'node:assert/strict';
import type { ChannelSummary } from '../shared/analysis/analysisTypes';
import test from 'node:test';
import { shownNames } from '../webview/runtime/common/nameParts';
import { channelLaneHtml, trackNameHtml, trackRowHtml, type ChannelLaneSpec, type TrackRowSpec, type TrackRowStrings } from '../webview/runtime/tracks/trackLaneHtml';

const base: ChannelLaneSpec = {
    trackId: 't1',
    trackIndex: 1,
    channelIndex: 0,
    channelCount: 1,
    channelLabel: 'Ch 1',
    metricSummaryHtml: '<span>Peak 80.0 dB</span>',
    splitHint: 'Drag the split',
    splitLabel: 'Split',
};

test('single-channel lane has no header and its Figure\'s box has an unsuffixed id', () => {
    const html = channelLaneHtml(base);
    assert.ok(!html.includes('track-channel-lane-header'));
    assert.ok(!html.includes('Peak 80.0 dB'));
    assert.ok(html.includes('<div class="track-row-figure" id="track-row-figure-1"><canvas class="track-row-layer" aria-hidden="true"></canvas><div class="track-row-says" hidden></div></div>'));
    assert.ok(!html.includes('track-canvas-wrap') && !html.includes('track-axis-canvas'), 'a lane holds no canvas of its own beside its Figure\'s box');
});

test('multi-channel lane shows the label header with the metric summary', () => {
    const html = channelLaneHtml({ ...base, channelIndex: 1, channelCount: 2, channelLabel: 'Ch <2>' });
    assert.ok(html.includes('<span class="track-channel-lane-label">Ch &lt;2&gt;</span><span>Peak 80.0 dB</span>'));
    assert.ok(html.includes('id="track-row-figure-1-1"'));
    // The lane and the split between its Figure's two lanes.
    assert.equal(html.match(/data-track-id="t1" data-channel-index="1"/g)?.length, 2);
});

test('the split between a lane\'s waveform and spectrogram is a separator the keyboard reaches', () => {
    const html = channelLaneHtml(base);
    assert.ok(html.includes('role="separator" tabindex="0" aria-orientation="horizontal" aria-label="Split"'));
});

const rowStrings = {
    ariaDragHandle: 'Drag', uiLocale: 'en', clipBadgePossible: 'CLIP?', clipBadgeOver: 'Over 1', clipBadgeTitle: 'Clipped', clipBadgePossibleTitle: 'Possibly', clipBadgeOverTitle: 'Over', cutBadge: 'Cut off', cutBadgeTitle: '{seconds} of {declared}',
    trackPlayTitle: 'Play', ariaTrackPlay: 'Play track', trackStopTitle: 'Stop', ariaTrackStop: 'Stop track',
    ariaRemoveTrack: 'Remove',
    calibrationButtonLabel: 'Cal', calibrationButtonTitle: 'Calibrate', calibrationButtonAria: 'Calibrate track',
    trackOffsetResetHint: 'Reset', ariaOffsetValue: 'Offset', ariaOffsetUp: 'Up', ariaOffsetDown: 'Down',
    ariaResizeTrackHeight: 'Track height',
    hintRemoveTrack: 'Remove this track', hintOffsetUp: '+10 ms', hintOffsetDown: '-10 ms', hintTrackHeightResizer: 'Drag height',
    trackMore: 'Time', trackMoreHint: 'Time offset', offsetStepUp: '+10 ms', offsetStepDown: '−10 ms', offsetEdit: 'Type…', offsetReset: 'Reset to 0', trackUp: 'Row up', trackDown: 'Row down',
    trackNoAudio: 'No audio', reanalyzeChanged: 'Analyse again', reanalyzeChangedHint: 'Changed on disk',
    peakLabel: 'Pk', calibrationBadgeUncalibratedHint: 'Full scale', calibrationBadgeRawHint: 'Raw', calibrationBadgePartialHint: 'Partial', calibrationBadgePartial: 'Partly calibrated', entryCalibrated: 'Calibrated', entryUncalibrated: 'Uncalibrated', calibrationFactorLabel: 'k', calibrationBadgeSourceChangedHint: '{n} changed',
} satisfies TrackRowStrings;

const baseRow: TrackRowSpec = {
    trackId: 'track-3',
    trackIndex: 2,
    fileName: 'a&b.wav',
    filePath: '/x/a&b.wav',
    channelCount: 2,
    sampleRateHz: 48000,
    channels: [],
    roleCellsHtml: '<i>chip</i>',
    playable: true,
    lanesHtml: '<i>lanes</i>',
};

test('track row renders header, controls and the given lanes', () => {
    const html = trackRowHtml(baseRow, rowStrings);
    assert.ok(html.startsWith('<div class="track-row" id="track-row-2" data-track-id="track-3" data-file-path="/x/a&amp;b.wav">'));
    assert.ok(html.includes('<i>chip</i>'));
    assert.ok(html.includes('<div class="track-name" data-hint="/x/a&amp;b.wav" aria-description="/x/a&amp;b.wav">a&amp;b.wav</div>'));
    // The badges follow the channels and the rate on the meta line, so the name has the title row to itself (#943).
    assert.match(html, /<div class="track-meta">2 ch &nbsp;48 kHz<span class="calibration-badge"[^>]*>[^<]*<\/span><\/div>/u);
    assert.ok(html.indexOf('class="calibration-badge') > html.indexOf('class="track-meta"'));
    assert.ok(html.includes('id="offset-val-2"'));
    // The offset menu is named in words, not a bare …, so the header says what it moves (#1047).
    assert.match(html, /<summary class="track-btn"[^>]*>Time ▾<\/summary>/u);
    assert.ok(html.includes('<div class="track-channel-lanes"><i>lanes</i></div>'));
    assert.ok(html.includes('aria-label="Track height"'));
    assert.ok(html.includes('data-action="toggle-playback"') && html.includes('data-action="stop-playback"'));
    assert.ok(!html.includes(' disabled'));
    assert.ok(!html.includes('clip-badge'));
});

test('a track row writes its sample rate as every plot writes a frequency (plotText.frequencyText)', () => {
    for (const [rate, text] of [[48000, '48 kHz'], [44100, '44.1 kHz'], [22050, '22.05 kHz'], [16000, '16 kHz'], [8000, '8 kHz']] as const) {
        assert.ok(trackRowHtml({ ...baseRow, sampleRateHz: rate }, rowStrings).includes(`<div class="track-meta">2 ch &nbsp;${text}<span class="calibration-badge`), text);
    }
});

test('a row\'s ☑, ▶ and ■ say whose they are: every row has the same buttons', () => {
    const html = trackRowHtml(baseRow, rowStrings);
    for (const words of ['Remove', 'Play track', 'Stop track']) assert.ok(html.includes(`aria-label="${words}: a&amp;b.wav"`), `${words}. Fix: trackLaneHtml.ts trackRowHtml`);
});

test('track row disables transport buttons without audio', () => {
    const html = trackRowHtml({ ...baseRow, playable: false }, rowStrings);
    assert.equal(html.match(/ disabled>/g)?.length, 2);
    assert.ok(!html.includes('toggle-mute'));
    // A disabled button says why in its hint.
    assert.equal(html.match(/data-hint="No audio"/g)?.length, 2);
});

test('mono track row appends the channel summary to the meta line', () => {
    const channel = { label: 'L', peakAbsolute: 1.5, peakLevelDb: 80, fullScale: true, sourceLevelReferenceLabel: 'dBFS', clipping: 'clipped', clippingSampleCount: 3 } as unknown as ChannelSummary;
    const html = trackRowHtml({ ...baseRow, channelCount: 1, channels: [channel] }, rowStrings);
    assert.match(html, /<div class="track-meta">1 ch &nbsp;48 kHz<span class="clip-badge"[^>]*>CLIP<\/span><span class="calibration-badge"[^>]*>Uncalibrated dBFS<\/span> &nbsp; <span>Pk 80.0 dBFS<\/span><\/div>/u);
    assert.ok(html.includes('data-hint="Full scale"'));
    assert.ok(html.includes('class="clip-badge"'));
    const csv = trackRowHtml({ ...baseRow, channelCount: 1, channels: [{ ...channel, fullScale: false, sourceLevelReferenceLabel: 'dB re 1 input unit', clipping: null, clippingSampleCount: 0 }] }, rowStrings);
    assert.ok(csv.includes('data-hint="Raw"') && csv.includes('>Uncalibrated</span>'), 'a CSV track is uncalibrated in raw input units, not dBFS');
    assert.ok(!csv.includes('dBFS</span>'));
});

test('every track header control and the split between a row\'s lanes carry a footer hint', () => {
    const row = trackRowHtml(baseRow, rowStrings);
    for (const control of row.match(/<(button|span class="track-offset-val"|div class="height-resizer)\b[^>]*>/g) ?? []) {
        assert.match(control, / data-hint="[^"]+"/, control);
    }
    const lane = channelLaneHtml(base);
    // The row's picture is a Figure's, which tells the footer where the pointer is itself (FigureOptions.hint); the
    // markup's own control is the split between the two lanes.
    assert.match(lane, /class="track-split"[^>]* data-hint="[^"]+"/);
});

test('the reference button sits in a multi-channel lane header or in a mono track\'s buttons', () => {
    const button = '<button data-action="set-pair-reference"></button>';
    assert.ok(channelLaneHtml({ ...base, channelCount: 2, referenceButtonHtml: button }).includes('<span>Peak 80.0 dB</span>' + button + '</div>'));
    assert.ok(!channelLaneHtml({ ...base, referenceButtonHtml: button }).includes(button));
    const row = trackRowHtml({ ...baseRow, referenceButtonHtml: button }, rowStrings);
    assert.ok(row.indexOf(button) > row.indexOf('data-action="configure-calibration"'));
    assert.ok(row.indexOf(button) < row.indexOf('class="track-offset"'));
    assert.ok(!trackRowHtml(baseRow, rowStrings).includes('set-pair-reference'));
});

/** The runs a name is drawn as: a kept part as it is, a run that gives way as …; a name drawn whole as it is. */
function drawnParts(html: string): string[] {
    if (!html.includes('is-split')) return [/>([^<]*)<\/div>$/u.exec(html)![1]];
    return Array.from(html.matchAll(/<span class="track-name-(keep|gap)" aria-hidden="true">(.*?)<\/span>/gu), match => match[1] === 'keep' ? match[2] : '…' + match[2]);
}

test('a long track name gives way in its middle: the run number stays, a hidden copy holds the whole name (#841)', () => {
    const html = trackNameHtml('L1_900rpm_run001.wav', '/m/L1_900rpm_run001.wav');
    assert.equal(html, '<div class="track-name is-split" data-hint="/m/L1_900rpm_run001.wav" aria-description="/m/L1_900rpm_run001.wav">'
        + '<span class="track-name-gap" aria-hidden="true">L1_900rpm_</span><span class="track-name-keep" aria-hidden="true">run001</span>'
        + '<span class="track-name-ext" aria-hidden="true">.wav</span><span class="track-name-full">L1_900rpm_run001.wav</span></div>');
    // The cut never splits what is seen as one character: a base and its combining mark (a macOS name in NFD), an emoji.
    for (const name of ['計測_前方マイク_ガ12345.wav'.normalize('NFD'), 'L1_900rpm_🎵12345.wav', 'L1_900rpm_👍🏽12345.wav']) {
        const parts = drawnParts(trackNameHtml(name, '/m/x'));
        assert.equal(parts.length, 2, name);
        assert.ok(!/^\p{M}/u.test(parts[1]) && !/^[\uDC00-\uDFFF]/.test(parts[1]) && !/[\uD800-\uDBFF]$/.test(parts[0]), `${name}: ${parts.join(' | ')}`);
        assert.equal(parts.join('').slice(1) + '.wav', name);
        assert.equal(Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(parts[1])).length, 6);
    }
    // A short name is one box, as before.
    assert.equal(trackNameHtml('Rec_0012.wav', '/m/Rec_0012.wav'), '<div class="track-name" data-hint="/m/Rec_0012.wav" aria-description="/m/Rec_0012.wav">Rec_0012.wav</div>');
});

test('each name shown is split into its characters once, however many headers are told apart from it (#1218)', () => {
    const Segmenter = Intl.Segmenter, split: string[] = [];
    const names = Array.from({ length: 40 }, (_, index) => `L${1 + index % 2}_microphone_front_run${String(index).padStart(3, '0')}.wav`);
    const headers = (): string[] => { const shown = shownNames(names); return names.map(name => trackNameHtml(name, '/m/' + name, shown)); };
    const drawn = headers();
    Object.defineProperty(Intl, 'Segmenter', { configurable: true, writable: true, value: class { segment(text: string) { split.push(text); return new Segmenter(undefined, { granularity: 'grapheme' }).segment(text); } } });
    try { assert.deepEqual(headers(), drawn); } finally { Object.defineProperty(Intl, 'Segmenter', { configurable: true, writable: true, value: Segmenter }); }
    const counts = names.map(name => split.filter(text => text === name.replace('.wav', '')).length);
    assert.deepEqual([...new Set(counts)], [1], 'Rule: opening N tracks splits N names. Fix: take the characters from ShownNames in src/webview/runtime/common/nameParts.ts');
    // Its own name among those shown changes nothing, nor does another track of the same file.
    assert.equal(trackNameHtml(names[0], '/m/' + names[0], shownNames(names.slice(1))), drawn[0]);
});

test('a header keeps every part of its name that tells it from the other tracks shown: recordings named by date and time (#943)', () => {
    // Each name of a set, drawn beside the others: kept parts as they are, the runs that give way as ….
    const drawn = (names: string[]): string[] => names.map((name, index) =>
        drawnParts(trackNameHtml(name, '/m/' + name, shownNames(names.filter((_, other) => other !== index)))).map(part => part.startsWith('…') ? '…' : part).join(''));
    // The same hour on two days: 080000 is in both, so the day is what stays (with its month).
    assert.deepEqual(drawn(['L1_200901_080000.wav', 'L1_200902_080000.wav']), ['…0901…', '…0902…']);
    // Two months, with a part after the time that both have.
    assert.deepEqual(drawn(['L1_200801_080000_ch1.wav', 'L1_200901_080000_ch1.wav']), ['…0801…', '…0901…']);
    // Run numbers: the run number, as alone (#841); another folder's file of the same name asks nothing more.
    assert.deepEqual(drawn(['L1_900rpm_run001.wav', 'L1_900rpm_run002.wav']), ['…run001', '…run002']);
    assert.deepEqual(drawn(['L1_900rpm_run001.wav', 'L1_900rpm_run001.wav']), ['…run001', '…run001']);
    // Two ways a set differs: both stay, whether the first one is at the very start (L1, L2) or further in (Mic1,
    // Mic2), a word (Front, Rear), or the date beside the run number.
    assert.deepEqual(drawn(['L1_900rpm_microphone_front_run001.wav', 'L1_900rpm_microphone_front_run002.wav', 'L2_900rpm_microphone_front_run001.wav', 'L2_900rpm_microphone_front_run002.wav']),
        ['L1…run001', 'L1…run002', 'L2…run001', 'L2…run002']);
    assert.deepEqual(drawn(['L1_200901_080000.wav', 'L1_200902_080000.wav', 'L2_200901_080000.wav', 'L2_200902_080000.wav']),
        ['L1…0901…', 'L1…0902…', 'L2…0901…', 'L2…0902…']);
    assert.deepEqual(drawn(['Mic1_900rpm_microphone_front_run001.wav', 'Mic1_900rpm_microphone_front_run002.wav', 'Mic2_900rpm_microphone_front_run001.wav', 'Mic2_900rpm_microphone_front_run002.wav']),
        ['Mic1…run001', 'Mic1…run002', 'Mic2…run001', 'Mic2…run002']);
    assert.deepEqual(drawn(['Front_200901_080000.wav', 'Front_200902_080000.wav', 'Rear_200901_080000.wav', 'Rear_200902_080000.wav']),
        ['Front…0901…', 'Front…0902…', 'Rear…0901…', 'Rear…0902…']);
    assert.deepEqual(drawn(['L1_200901_080000_run001.wav', 'L1_200901_080000_run002.wav', 'L1_200902_080000_run001.wav', 'L1_200902_080000_run002.wav']),
        ['…0901…run001', '…0901…run002', '…0902…run001', '…0902…run002']);
    // Two tracks that differ twice, the speed and the day: both parts stay, not only where they first differ (#943).
    assert.deepEqual(drawn(['fan_1500rpm_20260901_080000.wav', 'fan_3000rpm_20260914_080000.wav']), ['…1500rpm…0901…', '…3000rpm…0914…']);
    // A name with no separator near the difference keeps a few characters around it, never the whole name.
    assert.deepEqual(drawn(['MicFrontLeft200901080000.wav', 'MicFrontLeft200902080000.wav']), ['…901080…', '…902080…']);
    // Counted in graphemes: a kept part (two characters before the difference in a long word) that starts at a base
    // with its combining mark (NFD) keeps them together.
    const nfd = ['ガガガガガガガガガガ1.wav'.normalize('NFD'), 'ガガガガガガガガガガ2.wav'.normalize('NFD')];
    for (const name of nfd) {
        const parts = drawnParts(trackNameHtml(name, '/m/x', shownNames(nfd.filter(other => other !== name))));
        assert.equal(parts.length, 2, parts.join(' | '));
        assert.ok(!/^\p{M}/u.test(parts[1]), parts.join(' | '));
        assert.equal(Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(parts[1])).length, 3);
        assert.equal(parts.join('').slice(1) + '.wav', name);
    }
    // A name that differs at a separator (Mic1_ against Mic10_) keeps the word that ends there, not the next one.
    assert.deepEqual(drawn(['Mic1_20260901_080000_run001.wav', 'Mic10_20260901_080000_run001.wav']), ['Mic1…', 'Mic10…']);
    // A long word that differs at its start keeps a few characters there, whatever its length.
    assert.deepEqual(drawn(['Measurement1_20260901_run001.wav', 'Calibration1_20260901_run001.wav']), ['Meas…', 'Cali…']);
    // Parts separated by one separator are drawn joined; a name kept whole is still drawn as kept, not cut at its end.
    assert.deepEqual(drawn(['FrontMic_run001.wav', 'FrontMic_run002.wav', 'RearMic_run001.wav', 'RearMic_run002.wav']),
        ['FrontMic_run001', 'FrontMic_run002', 'RearMic_run001', 'RearMic_run002']);
    assert.match(trackNameHtml('FrontMic_run001.wav', '/m/x', shownNames(['FrontMic_run002.wav', 'RearMic_run001.wav'])), /is-split"[^>]*><span class="track-name-keep" aria-hidden="true">FrontMic_run001<\/span><span class="track-name-ext"/u);
    // A short name beside others is drawn the same way: never one box that would cut its end (and the extension) off.
    assert.deepEqual(drawn(['前方マイク_001.wav', '前方マイク_002.wav', '後方マイク_001.wav', '後方マイク_002.wav']), ['前方マイク_001', '前方マイク_002', '後方マイク_001', '後方マイク_002']);
    // A suffix after the other name's end is what tells it; a different separator is kept with the word before it.
    assert.deepEqual(drawn(['L1_20260901_080000.wav', 'L1_20260901_080000_filtered.wav']), ['…080000', '…filtered']);
    assert.deepEqual(drawn(['L1_20260901_080000.wav', 'L1-20260901_080000.wav']), ['L1_…', 'L1-…']);
    assert.deepEqual(drawn(['L1_20260901_080000.wav', 'L1_20260901_080000 - filtered.wav']), ['…080000', '…filtered']);
    // Processed copies and their .wdf: the suffix and the extension both stay.
    assert.deepEqual(drawn(['L1_20260901_080000.wav', 'L1_20260901_080000.wdf', 'L1_20260901_080000_filtered.wav', 'L1_20260901_080000_filtered.wdf']),
        ['…080000.wav', '…080000.wdf', '…filtered.wav', '…filtered.wdf']);
    // A long word keeps characters inside itself only.
    assert.deepEqual(drawn(['L1_Measurement1_20260901_run001.wav', 'L1_Calibration1_20260901_run001.wav']), ['…Meas…', '…Cali…']);
    // A short gap at a name's start still gives way.
    assert.deepEqual(drawn(['前方計測データ1.wav', '前方計測データ2.wav']), ['…計測データ1', '…計測データ2']);
    // A recording and its .wdf: the extension tells them, kept with the name's end.
    assert.deepEqual(drawn(['L1_20260901_080000.wav', 'L1_20260901_080000.wdf']), ['…080000.wav', '…080000.wdf']);
    assert.deepEqual(drawn(['L1_20260901_080000.wav', 'L1_20260901_080000.wdf', 'L1_20270901_080000.wav', 'L1_20270901_080000.wdf']),
        ['…60901….wav', '…60901….wdf', '…70901….wav', '…70901….wdf']);
    // A difference in the year keeps the year's last digit with the month and day.
    assert.deepEqual(drawn(['L1_20260901_080000.wav', 'L1_20270901_080000.wav']), ['…60901…', '…70901…']);
});
