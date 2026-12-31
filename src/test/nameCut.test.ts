import assert from 'node:assert/strict';
import test from 'node:test';
import { middleEllipsis } from '../shared/dataset/datasetTable';
import { graphemes } from '../shared/utils/graphemes';
import { nameHtml } from '../webview/runtime/entry/entryTableHtml';
import { listedNames, sharedEnd, shortTailLength, tailLength } from '../webview/runtime/common/nameTail';
import { fittedText } from '../webview/runtime/common/exportDownloads';
import { fitted } from '../webview/figure/pngLegend';

// Rule (#845): a shortened or split name (folder table, track header, PNG export labels and legend) is cut between characters as seen (graphemes), never inside one: not inside a
// surrogate pair (an emoji, shown as two �), not between a base and its combining mark (a macOS name in NFD: カ + ゙
// would draw ゙ alone). If this fails, count with `graphemes()` (src/shared/utils/graphemes.ts), not `.length`/`.slice`.
const NAMES = [
    '20261025_計測_前方マイク_ガギグゲゴ_パピプペポ_0042.wav'.normalize('NFD'),
    'L1_900rpm_microphone_front_🎵🎵🎵🎵🎵🎵🎵🎵🎵🎵🎵🎵🎵🎵_run001.wav',
    'L1_900rpm_microphone_front_👍🏽👍🏽👍🏽👍🏽👍🏽👍🏽👍🏽👍🏽👍🏽👍🏽👍🏽👍🏽_run001.wav',
    'L1_900rpm_microphone_front_👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧👨‍👩‍👧_run001.wav',
];
const cutInside = (before: string, after: string): boolean =>
    /[\uD800-\uDBFF]$/.test(before) || /^[\uDC00-\uDFFF]/.test(after) || /^[\p{M}\u{1F3FB}-\u{1F3FF}‍]/u.test(after) || /‍$/.test(before);

test('the folder table\'s shortened name cuts between characters as seen (#845)', () => {
    for (const name of NAMES) {
        for (const max of [12, 18, 24, 34, 48]) {
            const short = middleEllipsis(name, max);
            assert.equal(graphemes(short).length, Math.min(max, graphemes(name).length), `${name} @${max}`);
            const [head, tail] = short.split('…');
            assert.ok(!cutInside(head, tail ?? ''), `${name} @${max}: ${head} | ${tail}`);
            assert.ok(name.startsWith(head) && name.endsWith(tail ?? ''), `${name} @${max}`);
        }
    }
    // ASCII names are cut as before.
    assert.equal(middleEllipsis('20261025_motorA_L2_1500rpm_0042.wav', 24), '20261025_…00rpm_0042.wav');
});

test('the folder table\'s split name keeps its two halves whole characters, and the whole name for screen readers (#845)', () => {
    for (const name of [...NAMES, 'L1_900rpm_ガ12345678.wav'.normalize('NFD'), 'L1_900rpm_🎵12345678.wav']) {
        const html = nameHtml(name, '/m/x');
        const parts = /<span class="entry-nm-head" aria-hidden="true">(.*?)<\/span><span class="entry-nm-tail" aria-hidden="true">(.*?)<\/span>/u.exec(html);
        assert.ok(parts, name);
        assert.ok(!cutInside(parts[1], parts[2]), `${name}: ${parts[1]} | ${parts[2]}`);
        assert.equal(graphemes(parts[2]).length, 10, name);
        assert.ok(html.includes(`<span class="entry-nm-full">${name}</span>`), name);
    }
    assert.equal(nameHtml('Rec_0012.wav', '/m/Rec_0012.wav'), '<span class="entry-nm" title="/m/Rec_0012.wav">Rec_0012.wav</span>');
});

test('graphemes keep marks, skin tones and joined emoji with their base, with or without Intl.Segmenter', () => {
    const expected = ['ガ'.normalize('NFD'), '👍🏽', '👨‍👩‍👧', 'a'];
    assert.deepEqual(graphemes(expected.join('')), expected);
    const saved = (Intl as { Segmenter?: unknown }).Segmenter;
    try {
        (Intl as { Segmenter?: unknown }).Segmenter = undefined;
        assert.deepEqual(graphemes(expected.join('')), expected);
    } finally {
        (Intl as { Segmenter?: unknown }).Segmenter = saved;
    }
});

test('the PNG export\'s row labels and legend names are cut between characters as seen, as on the page (#845)', () => {
    // A stand-in for a canvas: every UTF-16 code unit 6 px wide.
    const ctx = { measureText: (text: string) => ({ width: text.length * 6 }) } as Pick<CanvasRenderingContext2D, 'measureText'>;
    for (const fit of [fittedText, fitted]) {
        for (const name of NAMES) {
            for (const width of [60, 102, 150, 240]) {
                const short = fit(ctx, name, width);
                const [head, tail] = short.split('…');
                assert.ok(!cutInside(head, tail ?? ''), `${fit.name} ${name} @${width}: ${head} | ${tail}`);
                assert.ok(name.startsWith(head) && name.endsWith(tail ?? ''), `${fit.name} ${name} @${width}`);
            }
        }
    }
});

test('the folder table and the tiles keep in sight where the names listed differ: recordings named by date keep their date (#943)', () => {
    const names = ['fan_1500rpm_20260901_080000.wav', 'fan_1500rpm_20260902_080000.wav', 'fan_3000rpm_20260914_080000.wav'];
    const shared = sharedEnd(names);
    assert.equal(shared, '_080000.wav'.length);
    const tails = names.map(name => /entry-nm-tail" aria-hidden="true">([^<]*)</u.exec(nameHtml(name, '/m/x', listedNames(names)))?.[1]);
    assert.deepEqual(tails, ['20260901_080000.wav', '20260902_080000.wav', '20260914_080000.wav'], 'Rule: names listed together stay told apart (#943). Fix: src/webview/runtime/common/nameTail.ts tailLength, from the word of the last difference');
    // Run numbers, or a name alone: the run number and the extension, as before (#841).
    assert.equal(tailLength(graphemes('L1_900rpm_run001.wav'), sharedEnd(['L1_900rpm_run001.wav', 'L1_900rpm_run002.wav'])), 'run001.wav'.length);
    // The word of the last difference too long: from that character, else the fixed tail, whose head shows the difference.
    const speeds = ['fan_1500rpm_20260901_080000.wav', 'fan_3000rpm_20260901_080000.wav'];
    assert.equal(tailLength(graphemes(speeds[0]), sharedEnd(speeds)), 10, 'Rule: a tail that would hide the difference in its head gives way to the fixed one. Fix: src/webview/runtime/common/nameTail.ts tailLength');
    // A name with no separator is still cut in the middle, the run number in sight.
    const runs = ['microphonefront001.wav', 'microphonefront002.wav'];
    assert.equal(tailLength(graphemes(runs[0]), sharedEnd(runs)), 10, 'Rule: a tail leaves a head to cut. Fix: src/webview/runtime/common/nameTail.ts tailLength');
    assert.equal(sharedEnd(['same.wav', 'same.wav']), 0);
    assert.equal(tailLength(graphemes('a_very_long_recording_name.wav'), 0), 10);
});

test('a short name is cut before the part that tells it from the others, never at its end ("fan-…" for each)', () => {
    const names = Array.from({ length: 12 }, (_, index) => `fan-${String(index + 1).padStart(2, '0')}.wav`);
    const rule = 'Rule: names listed together stay told apart in a narrow column (#943). Fix: src/webview/runtime/common/nameTail.ts shortTailLength';
    const tails = names.map(name => /entry-nm-tail" aria-hidden="true">([^<]*)</u.exec(nameHtml(name, '/m/x', listedNames(names)))?.[1]);
    assert.deepEqual(tails, names.map(name => name.slice(4)), rule);
    // Nothing before the part that differs, or nothing known of the others: the name whole.
    assert.equal(shortTailLength(graphemes('01.wav'), sharedEnd(['01.wav', '02.wav'])), 0);
    assert.equal(nameHtml('fan-01.wav', '/m/x'), '<span class="entry-nm" title="/m/x">fan-01.wav</span>');
});

test('listed names that end alike and differ before that give up first what they begin with alike (#1481)', () => {
    const rule = 'Rule: names listed together stay told apart (docs/design-spec.md, D21). Fix: listedNames in src/webview/runtime/common/nameTail.ts';
    const parts = (names: string[]): string[] => {
        const listed = listedNames(names);
        return names.map(name => [...nameHtml(name, '/m/x', listed).matchAll(/entry-nm-(?:begun|head|tail)" aria-hidden="true">([^<]*)</gu)].map(found => found[1]).join('|'));
    };
    const pair = ['section_00_source_test_anomaly_20260901_080000_strong.wav', 'section_00_source_test_normal_20260901_080000_strong.wav'];
    assert.deepEqual(parts(pair), ['section_00_source_test_|anomaly_20260901_080000_|strong.wav', 'section_00_source_test_|normal_20260901_080000_|strong.wav'], rule);
    // A name of another kind in the list changes nothing: its tail is its own.
    assert.deepEqual(parts([...pair, 'readme_of_the_measurement.wav']).slice(0, 2), parts(pair), rule);
    // Told apart by their tails, or from their first word on: as before.
    assert.deepEqual(parts(['fan_1500rpm_20260901_080000.wav', 'fan_1500rpm_20260902_080000.wav']), ['fan_1500rpm_|20260901_080000.wav', 'fan_1500rpm_|20260902_080000.wav']);
    assert.deepEqual(parts(['anomaly_run_20260901_080000_strong.wav', 'normal_run_20260901_080000_strong.wav']), ['anomaly_run_20260901_080000_|strong.wav', 'normal_run_20260901_080000_|strong.wav']);
    // One name's head begins the other's: its last word stays.
    assert.deepEqual(parts(['line1_motor_20260901_strong.wav', 'line1_motor_20260901_noisy_strong.wav', 'line1_motor_20260902.flac']).slice(0, 2), ['line1_motor_|20260901_|strong.wav', 'line1_motor_|20260901_noisy_|strong.wav'], rule);
    assert.deepEqual(parts(['pump_A_test_strong.wav', 'pump_A_test_retake_strong.wav', 'notes.flac']).slice(0, 2), ['pump_A_|test_|strong.wav', 'pump_A_|test_retake_|strong.wav'], rule);
    // Characters as seen are not split.
    const marks = ['計測_前方マイク_ガギ_前半_20260901_080000_終わり.wav', '計測_前方マイク_ガギ_後半_20260901_080000_終わり.wav'].map(name => name.normalize('NFD'));
    for (const text of parts(marks)) for (const part of text.split('|')) assert.ok(!/^\p{M}/u.test(part), text);
});
