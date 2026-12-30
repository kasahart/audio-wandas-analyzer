import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pickLocale, getStrings, getAllStrings, fillTemplate, fileCountLabel } from '../shared/i18n/strings';

test('pickLocale: VS Code 言語 "ja" は ja', () => {
    assert.equal(pickLocale('ja'), 'ja');
});

test('pickLocale: "ja-JP" や "JA" も ja に正規化', () => {
    assert.equal(pickLocale('ja-JP'), 'ja');
    assert.equal(pickLocale('JA'), 'ja');
});

test('pickLocale: "en", "en-US", "fr" などは en にフォールバック', () => {
    assert.equal(pickLocale('en'), 'en');
    assert.equal(pickLocale('en-US'), 'en');
    assert.equal(pickLocale('fr'), 'en');
    assert.equal(pickLocale('zh-CN'), 'en');
});

test('pickLocale: undefined / 空文字 / 非文字列は en', () => {
    assert.equal(pickLocale(undefined), 'en');
    assert.equal(pickLocale(''), 'en');
    // @ts-expect-error: deliberately passing a non-string to verify defensive default
    assert.equal(pickLocale(null), 'en');
});

test('getStrings: ja で日本語、en で英語の対応キーを返す', () => {
    const ja = getStrings('ja');
    const en = getStrings('en-US');
    assert.equal(ja.arrangeTracks, '並べる');
    assert.equal(en.arrangeTracks, 'Tracks');
    assert.equal(ja.btnStage, '重ねる');
    assert.equal(en.btnStage, 'Compare');
});

test('getStrings: en と ja は同じキー集合を持つ (キー欠落の防止)', () => {
    const all = getAllStrings();
    const enKeys = Object.keys(all.en).sort();
    const jaKeys = Object.keys(all.ja).sort();
    assert.deepEqual(jaKeys, enKeys, '英日辞書のキー集合が一致すること');
});

test('getStrings: すべての値が非空文字列', () => {
    for (const locale of ['en', 'ja'] as const) {
        const dict = getStrings(locale);
        for (const [key, value] of Object.entries(dict)) {
            assert.equal(typeof value, 'string', `${locale}.${key} は string`);
            assert.ok(value.length > 0, `${locale}.${key} は非空`);
        }
    }
});


test('non-overlapping WAV selection info uses shared en/ja wording', () => {
    assert.equal(getStrings('ja').exportWavNoOverlap, '選択した時間区間に重なる表示トラックがありません。');
    assert.equal(getStrings('en').exportWavNoOverlap, 'Selected time range does not overlap a visible track.');
});

test('browser input limits have Japanese wording in the shared dictionary', () => {
    const ja = getStrings('ja');
    assert.match(ja.browserInputTooLarge, /選択/);
    assert.match(ja.browserAggregateLimit, /外し/);
    assert.match(getStrings('en').browserAggregateLimit, /\{count\} files \/ \{mib\} MiB/);
    assert.match(getStrings('en').browserInputTooLarge, /\{mib\} MiB/);
});

test('fillTemplate fills named placeholders and leaves unknown ones', () => {
    assert.equal(fillTemplate('{a} / {b} / {c}', { a: 1, b: 'x' }), '1 / x / {c}');
    assert.equal(fileCountLabel(getStrings('en'), 1), '1 file');
    assert.equal(fileCountLabel(getStrings('en'), 3), '3 files');
    assert.equal(fileCountLabel(getStrings('ja'), 3), '3 ファイル');
    assert.equal(
        fillTemplate(getStrings('ja').calFactorTitle, { channel: fillTemplate(getStrings('ja').calChannelLabel, { n: 2, label: 'R' }) }),
        '校正係数 — チャンネル 2: R',
    );
});

test('no error is thrown in Japanese outside strings.ts: an English page would show it as it is (#1242)', () => {
    const root = path.resolve(__dirname, '..', '..', 'src');
    const files = readdirSync(root, { recursive: true, encoding: 'utf8' }).filter(file => /\.ts$/u.test(file) && !file.split(path.sep).includes('test'));
    const found = files.flatMap(file => [...readFileSync(path.join(root, file), 'utf8').matchAll(/new \w*Error\((['"`])(?:(?!\1).)*[ぁ-んァ-ヶ一-龠]/gu)].map(match => `${file}: ${match[0]}`));
    assert.deepEqual(found, [], 'Rule: what the page says is in its language. Fix: throw a code and word it in src/shared/i18n/strings.ts (as csvDiagnostics.ts CsvFaultError)');
});

test('the folder-opened message names what a row really has to compare its recording: a press, and ＋ for one more (#843)', () => {
    for (const locale of ['en', 'ja'] as const) {
        const text = getStrings(locale).browserFolderOpened;
        assert.ok(text.includes('＋'), `${locale}: ${text}`);
        assert.ok(!text.includes('☐'), `${locale}: ${text}`);
    }
});

test('the harmonic lines\' heading names their base without calling it a peak: with no peak beside the click it is the clicked frequency', () => {
    // harmonicsAfterClick (charts/cursorSpectrum.ts) starts at the peak beside the click, else at the click itself.
    const fix = 'Rule: words say what the picture is. Fix: src/shared/i18n/strings.ts harmonicsShown';
    for (const locale of ['en', 'ja'] as const) {
        const strings = getStrings(locale);
        assert.ok(!/peak|ピーク/iu.test(strings.harmonicsShown), `${locale}: ${fix}`);
        // The hint and the help say both cases.
        for (const said of [strings.hintSpectrumPlot, strings.helpRowHarmonics]) assert.match(said, locale === 'en' ? /where there is none/u : /なければクリックした所/u, `${locale}: ${fix}`);
    }
});

test('taking something away is worded by what goes: a region, band, loop or filter 解除, a step 削除, a recording 除外 (D18)', () => {
    const rule = 'Rule: 「外す」 is said of a role, an event, a track and a switch alone (docs/design-spec.md D18). Fix: src/shared/i18n/strings.ts';
    for (const [key, said] of Object.entries(getStrings('ja'))) {
        if (typeof said !== 'string') continue;
        assert.doesNotMatch(said, /(?:区間|帯|枠|ループ|絞り込み|手順|録音)を外/u, `${key}: ${rule}`);
        // × and Esc clear a chip: a filter, a region or a band, whichever the words name before it.
        assert.doesNotMatch(said, /(?:×|Esc)[^。\t\n]{0,12}外[すしせさ]/u, `${key}: ${rule}`);
    }
});

test('one thing has one name in Japanese, and a track is taken off (外す), never deleted (D18, #1246)', () => {
    const instead: ReadonlyArray<readonly [RegExp, string]> = [
        [/トラック(?:\{n\})?(?:を|から)(?:削除|消)|トラックに表示・解除|表示・解除/u, '外す (no file is deleted)'],
        [/サンプルレート|サンプリングレート|標本化周波数/u, 'サンプリング周波数'],
        [/矩形ズーム/u, '囲んで拡大, as on the button'],
        [/フォロー/u, '追いかける, as on the button'],
        [/エクスポート|出力(?:を開始|失敗|フォルダ)|として出力/u, '書き出し'],
        [/ブラウザ(?!ー)/u, 'ブラウザー'],
        [/フォルダー/u, 'フォルダ'],
    ];
    for (const [key, said] of Object.entries(getStrings('ja'))) {
        if (typeof said !== 'string') continue;
        for (const [other, word] of instead) assert.doesNotMatch(said, other, `${key}: Rule: one thing has one name (docs/design-spec.md D18). Fix: src/shared/i18n/strings.ts: write ${word}`);
    }
    // Help calls a button what is written on it.
    const ja = getStrings('ja');
    for (const [said, button] of [[ja.helpRowDrag, ja.btnZoomDrag], [ja.helpRowFollowCursor, ja.playModeFollow]]) assert.ok(said.includes(`「${button}」`), `${said}: Rule: Help names a button by its words. Fix: src/shared/i18n/strings.ts: write 「${button}」`);
});
