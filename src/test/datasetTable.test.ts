import assert from 'node:assert/strict';
import test from 'node:test';
import { auditAudioMatches, finiteNumber, parseCSV, resolveAudio, summarizeAudioCandidates, AUDIO_REASON_CANDIDATE_LIMIT } from '../shared/dataset/asdData';
import { CSVColumnCountError, csvColumnCountMessage, csvErrorText, type CsvFault } from '../shared/dataset/csvDiagnostics';
import { annotatedCsv, tableCsv, baseGroupMembers, columnValues, datasetRows, inValueRange, matchCsv, middleEllipsis, readDatasetCsv, valueOf, visibleRows, type ColumnId, type DatasetFilter, type DatasetRow } from '../shared/dataset/datasetTable';
import { csvRecords } from '../shared/utils/csv';
import { getStrings } from '../shared/i18n/strings';
import { baseOptionsHtml, filterChipText, rowWindow } from '../webview/runtime/entry/entryTableHtml';

const file = (name: string): { name: string } => ({ name });
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

// ---- asd-insight's own cases (tests/production/audio-resolution.test.mjs, commit 40ea4a0), on the ported code

test('audio resolution reports only evidence from the existing matching rule', () => {
    assert.equal(resolveAudio({ id: 'normal01', audio_file: 'normal01.wav' }, 0, 'id', 'audio_file', new Map()).reason, 'no-files');
    const blankColumn = resolveAudio({ id: 'normal02', audio_file: '' }, 1, 'id', 'audio_file', new Map([['normal01.wav', file('normal01.wav')]]));
    assert.equal(blankColumn.reason, 'audio-column-empty');
    assert.equal(blankColumn.sourceColumn, 'audio_file');
    assert.equal(resolveAudio({ id: '', audio_file: '' }, 2, 'id', '', new Map([['normal01.wav', file('normal01.wav')]])).reason, 'source-id-empty');
    const extension = resolveAudio({ id: '' }, 2, 'id', '', new Map([['.wav', file('.wav')]]));
    assert.equal(extension.reason, 'matched');
    assert.equal(extension.file?.name, '.wav');
    const mismatch = resolveAudio({ id: 'normal03' }, 3, 'id', '', new Map([['normal01.wav', file('normal01.wav')]]));
    assert.equal(mismatch.reason, 'name-mismatch');
    assert.deepEqual(mismatch.expectedNames.slice(0, 2), ['normal03', 'normal03.wav']);
    // An absolute Windows path names no recording below the folder.
    assert.equal(resolveAudio({ id: 'normal01', audio_file: 'C:\\audio\\normal01.wav' }, 0, 'id', 'audio_file', new Map([['normal01.wav', file('normal01.wav')]])).reason, 'name-mismatch');
});

test('folder keys distinguish equal names, and basename-only references require a unique candidate', () => {
    const normal = file('001.wav'), review = file('001.wav');
    const files = new Map([['正常/設備A/001.wav', normal], ['要確認/設備B/001.wav', review]]);
    assert.equal(resolveAudio({ audio_file: '正常\\設備A\\001.wav' }, 0, '', 'audio_file', files).file, normal);
    assert.equal(resolveAudio({ audio_file: '要確認/設備B/001.wav' }, 1, '', 'audio_file', files).file, review);
    const ambiguous = resolveAudio({ audio_file: '001.wav' }, 2, '', 'audio_file', files);
    assert.equal(ambiguous.reason, 'ambiguous');
    assert.deepEqual(ambiguous.candidates, [...files.keys()]);
    assert.equal(resolveAudio({ audio_file: 'missing/001.wav' }, 3, '', 'audio_file', files).reason, 'name-mismatch');
    assert.equal(resolveAudio({ audio_file: '001.wav' }, 0, '', 'audio_file', new Map([['正常/設備A/001.wav', normal]])).file, normal);
    // Case-sensitive.
    assert.equal(resolveAudio({ audio_file: '正常/設備A/001.WAV' }, 0, '', 'audio_file', files).reason, 'name-mismatch');
});

test('ambiguous reasons show a bounded candidate sample and total', () => {
    const candidates = Array.from({ length: AUDIO_REASON_CANDIDATE_LIMIT + 17 }, (_, index) => `folder-${index}/shared.wav`);
    for (const [language, more] of [['ja', 'ほか17件'], ['en', '17 more']] as const) {
        const words = getStrings(language);
        const summary = summarizeAudioCandidates(candidates, { separator: words.dsListSeparator, more: words.dsMoreCandidates });
        assert.ok(summary.includes(candidates[0]));
        assert.ok(summary.endsWith(words.dsListSeparator + more), summary);
        assert.ok(!summary.includes(candidates.at(-1)!));
    }
});

test('audit lists missing, ambiguous, unused and repeated attachments before import', () => {
    const data = {
        name: 'inspection.csv', columns: ['audio_file', 'score', 'group'],
        rows: [
            { audio_file: '正常/設備A/001.wav', score: '0.1', group: 'A' },
            { audio_file: '正常/設備A/001.wav', score: '0.2', group: 'A' },
            { audio_file: '001.wav', score: '0.3', group: 'B' },
            { audio_file: 'missing.wav', score: '0.4', group: 'B' },
        ],
    };
    const files = new Map([['正常/設備A/001.wav', file('001.wav')], ['要確認/設備B/001.wav', file('001.wav')], ['未使用/other.wav', file('other.wav')]]);
    const audit = auditAudioMatches(data, '', 'audio_file', files);
    assert.equal(audit.matched, 2);
    assert.deepEqual(audit.missing.map(({ row }) => row), [4]);
    assert.deepEqual(audit.ambiguous.map(({ row }) => row), [3]);
    assert.deepEqual(audit.unused, ['要確認/設備B/001.wav', '未使用/other.wav']);
    assert.deepEqual(audit.repeated, [{ key: '正常/設備A/001.wav', rows: [1, 2] }]);
});

test('a CSV is read as asd-insight reads it: strict numbers, one numeric column needed, column counts checked', () => {
    assert.equal(finiteNumber('1.2e-3'), 0.0012);
    for (const text of ['1,000', '0x10', 'Inf', 'NaN', '']) assert.equal(finiteNumber(text), null);
    assert.throws(() => parseCSV('name,label\na,b'), /csvFaultNoNumbers/);
    const rule = 'Rule: a table of files and their conditions needs no numbers; numbers written another way are still refused (docs/design-spec.md D11). Fix: namesConditions() in src/shared/dataset/asdData.ts';
    assert.deepEqual(parseCSV('audio_file,plan\n1.wav,A\n2.wav,B').rows.map(row => row.plan), ['A', 'B'], rule);
    assert.throws(() => parseCSV('audio_file,score\n1.wav,"1,5"\n2.wav,"2,5"'), /csvFaultNoNumbers/, rule);
    assert.throws(() => parseCSV('score,label\n1,OK,extra', 'bad.csv'), (error: unknown) => {
        assert.ok(error instanceof CSVColumnCountError);
        // The message follows the UI's language: the same facts in English and Japanese.
        assert.equal(csvColumnCountMessage(error.diagnostic, getStrings('en')),
            'Data row 1 (line 2 of the file) has 3 columns, but the header (line 1) has 2. Look for a delimiter at the end of the row, or a comma (,) inside a cell that is not in double quotes.');
        assert.match(csvColumnCountMessage(error.diagnostic, getStrings('ja')), /^データ行 1（ファイル2行目）の列数がヘッダーと一致しません。.*カンマ（,）/);
        return true;
    });
    assert.throws(() => parseCSV('score,score\n1,2'), /csvFaultRepeatedColumn/);
    const tsv = parseCSV('\n\nscore\tlabel\n0.5\t"a\tb"\n');
    assert.deepEqual(tsv.columns, ['score', 'label']);
    assert.equal(tsv.rows[0].label, 'a\tb');
});

test('each reason a CSV cannot be read is said in the UI\'s language (#1242)', () => {
    const read = (text: string) => (): unknown => readDatasetCsv(bytes(text), 'a.csv');
    const faults: Record<CsvFault, () => unknown> = {
        csvFaultNotCsv: () => readDatasetCsv(bytes('score\n1'), 'data.txt'),
        csvFaultTooLarge: () => readDatasetCsv(new Uint8Array(20 * 1024 ** 2 + 1), 'big.csv'),
        csvFaultNotUtf8: () => readDatasetCsv(new Uint8Array([0x82, 0xa0, 0x2c, 0x31]), 'sjis.csv'),
        csvFaultEmpty: read(' \n'),
        csvFaultTooManyColumns: read(Array.from({ length: 129 }, (_, at) => `c${at}`).join(',') + '\n'),
        csvFaultUnnamedColumn: read('score,,x\n1,2,3'),
        csvFaultRepeatedColumn: read('score,score\n1,2'),
        csvFaultAfterQuote: read('score\n"1"x'),
        csvFaultQuoteInside: read('score\n1"2'),
        csvFaultOpenQuote: read('score\n"1'),
        csvFaultNoRows: read('score\n'),
        csvFaultNoNumbers: read('name\na'),
    };
    for (const [fault, run] of Object.entries(faults) as Array<[CsvFault, () => unknown]>) {
        assert.throws(run, (error: unknown) => {
            const [en, ja] = (['en', 'ja'] as const).map(language => csvErrorText(error, getStrings(language)));
            assert.equal(en, getStrings('en')[fault]);
            assert.equal(ja, getStrings('ja')[fault]);
            assert.doesNotMatch(en, /[ぁ-んァ-ヶ一-龠]/u, 'Rule: English words on the English page. Fix: strings.ts');
            assert.match(ja, /[ぁ-んァ-ヶ一-龠]/u);
            return true;
        }, fault);
    }
});

test('a picked CSV must be UTF-8, at most 20 MB, a .csv or .tsv', () => {
    assert.throws(() => readDatasetCsv(new Uint8Array([0x82, 0xa0, 0x2c, 0x31]), 'sjis.csv'), /csvFaultNotUtf8/);
    assert.throws(() => readDatasetCsv(bytes('score\n1'), 'data.txt'), /csvFaultNotCsv/);
    assert.throws(() => readDatasetCsv(new Uint8Array(20 * 1024 ** 2 + 1), 'big.csv'), /csvFaultTooLarge/);
    const csv = readDatasetCsv(bytes('\uFEFFaudio_file,line,score\nL1/a.wav,L1,0.2\n'), 'motor.csv');
    assert.deepEqual([csv.audioColumn, csv.idColumn, csv.attributes], ['audio_file', 'audio_file', ['line', 'score']]);
    assert.deepEqual(csv.numeric, { audio_file: false, line: false, score: true });
});

// ---- the Analyzer's dataset: rows per recording and channel

test('rows are a recording and its channel; CSV attributes and the file\'s own information follow every channel', () => {
    const csv = readDatasetCsv(bytes('audio_file,line,score\nL1/a.wav,L1,0.2\nL2/b.wav,L2,0.9\nL2/b.wav,L2,0.1\nzzz.wav,L3,0.5\n'), 'm.csv');
    const files = ['/d/L1/a.wav', '/d/L2/b.wav', '/d/L2/c.wav'];
    const match = matchCsv(csv, files, '/d');
    assert.deepEqual([...match.attributes.keys()], ['/d/L1/a.wav', '/d/L2/b.wav']);
    // The first row for a recording wins; the rest are said why.
    assert.equal(match.attributes.get('/d/L2/b.wav')!.score, '0.9');
    assert.deepEqual(match.unmatched.map(item => [item.reason, item.row ?? item.filePath]), [['missing', 4], ['repeated', 3], ['no-row', '/d/L2/c.wav']]);
    // The headers say the channels, the lengths and the sample rates; the host, which file has a calibration.
    const info = new Map([['/d/L1/a.wav', { durationS: 2, sampleRate: 48000, calibrated: true, calibration: 'Calibrated' }], ['/d/L2/b.wav', { durationS: 12.5, sampleRate: 44100, calibrated: false, calibration: 'Uncalibrated' }]]);
    const rows = datasetRows(files, '/d', match.attributes, new Map([['/d/L1/a.wav', 1], ['/d/L2/b.wav', 2]]), path => info.get(path));
    assert.deepEqual(rows.map(row => [row.key, row.ch, row.channels]), [['/d/L1/a.wav', 1, 1], ['/d/L2/b.wav#ch1', 1, 2], ['/d/L2/b.wav#ch2', 2, 2], ['/d/L2/c.wav', 1, undefined]]);
    assert.deepEqual(rows.map(row => row.folders), [['L1'], ['L2'], ['L2'], ['L2']]);
    const ch2 = rows[2];
    assert.equal(valueOf(ch2, 'csv:score'), 0.9);
    assert.equal(valueOf(ch2, 'duration'), 12.5);
    assert.equal(valueOf(ch2, 'fs'), 44100);
    // No value of the table is computed from the sound: a file with no CSV row and no header read has none.
    assert.equal(valueOf(rows[3], 'csv:score'), null);
    assert.equal(valueOf(rows[3], 'duration'), null);
    assert.equal(valueOf(ch2, 'none'), null);
    // Filters: ch 2 only; a range on the score; the order by value, a missing value last.
    const view = (extra: object = {}) => visibleRows({ rows, group: 'csv:line', value: 'csv:score', filters: [], sort: { column: 'value', descending: true }, excluded: new Set(), ...extra }).map((row: DatasetRow) => row.key);
    assert.deepEqual(view(), ['/d/L2/b.wav#ch1', '/d/L2/b.wav#ch2', '/d/L1/a.wav', '/d/L2/c.wav']);
    assert.deepEqual(view({ filters: [{ column: 'ch', kind: 'values', values: ['2'] }] }), ['/d/L2/b.wav#ch2']);
    assert.deepEqual(view({ filters: [{ column: 'csv:score', kind: 'range', low: 0.5, high: 1 }] }), ['/d/L2/b.wav#ch1', '/d/L2/b.wav#ch2']);
    assert.deepEqual(view({ excluded: new Set(['/d/L1/a.wav']), sort: { column: 'name', descending: false } }), ['/d/L2/b.wav#ch1', '/d/L2/b.wav#ch2', '/d/L2/c.wav']);
    assert.deepEqual(columnValues(rows, 'csv:line'), [['', 1], ['L1', 1], ['L2', 2]]);
    // A file's information orders and narrows the table as any column does: by length, by sample rate (a range takes
    // its low end, not its high), by the calibration's word (the calibrated first, those not known last).
    assert.deepEqual(view({ sort: { column: 'duration', descending: false } }), ['/d/L1/a.wav', '/d/L2/b.wav#ch1', '/d/L2/b.wav#ch2', '/d/L2/c.wav']);
    assert.deepEqual(view({ sort: { column: 'fs', descending: false } }), ['/d/L2/b.wav#ch1', '/d/L2/b.wav#ch2', '/d/L1/a.wav', '/d/L2/c.wav']);
    assert.deepEqual(view({ sort: { column: 'calibration', descending: false } }), ['/d/L1/a.wav', '/d/L2/b.wav#ch1', '/d/L2/b.wav#ch2', '/d/L2/c.wav']);
    assert.deepEqual(view({ filters: [{ column: 'fs', kind: 'range', low: 44100, high: 48000 }] }), ['/d/L2/b.wav#ch1', '/d/L2/b.wav#ch2']);
    assert.deepEqual(view({ filters: [{ column: 'calibration', kind: 'values', values: ['Calibrated'] }] }), ['/d/L1/a.wav']);
    assert.deepEqual(columnValues(rows, 'calibration'), [['', 1], ['Calibrated', 1], ['Uncalibrated', 2]]);
    assert.deepEqual(columnValues(rows, 'fs'), [['', 1], ['44100', 2], ['48000', 1]]);
});

test('a row of a file with several channels says its own channel\'s calibration; before the header is read, the file\'s', () => {
    const asked: Array<number | undefined> = [];
    const rows = datasetRows(['/d/a.wav', '/d/b.wav'], '/d', new Map(), new Map([['/d/a.wav', 2]]), (_path, channel) => { asked.push(channel); return { calibrated: channel === 1 }; });
    assert.deepEqual(asked, [0, 1, undefined], 'Fix: datasetRows asks infoOf for each row\'s channel');
    assert.deepEqual(rows.map(row => row.info?.calibrated), [false, true, false]);
});

test('the table\'s CSV writes every row with its file\'s information, the picked CSV\'s columns, its slot, memo and exclusion: no analysis value', () => {
    const rows = datasetRows(['/d/L1/a.wav', '/d/b.wav'], '/d', new Map([['/d/L1/a.wav', { line: 'L1', score: '0.2' }]]), new Map([['/d/b.wav', 2]]),
        path => (path === '/d/b.wav' ? { durationS: 12.5, sampleRate: 44100, calibrated: false, calibration: '未校正' } : undefined));
    const text = tableCsv(rows, ['line', 'score'], { file: 'File', ch: 'ch', duration: 'Length [s]', rate: 'fs [Hz]', calibration: 'Calibration', slot: 'Slot', memo: 'Memo', excluded: 'Excluded', findings: 'Findings' },
        key => (key === '/d/b.wav#ch2' ? 'Base' : ''), new Map([['/d/L1/a.wav', 'hum, low']]), new Set(['/d/b.wav#ch1']), filePath => (filePath === '/d/b.wav' ? '1: a whine, high' : ''));
    assert.deepEqual(csvRecords(text), [
        ['File', 'ch', 'Length [s]', 'fs [Hz]', 'Calibration', 'line', 'score', 'Slot', 'Memo', 'Excluded', 'Findings'],
        ['L1/a.wav', '1', '', '', '', 'L1', '0.2', '', 'hum, low', '', ''],
        ['b.wav', '1', '12.5', '44100', '未校正', '', '', '', '', '1', '1: a whine, high'],
        ['b.wav', '2', '12.5', '44100', '未校正', '', '', 'Base', '', '', '1: a whine, high'],
    ]);
});

test('rows sort by name in natural order, also after the folder changes and through a filter', () => {
    const byName = (paths: string[], extra: object = {}): string[] => visibleRows({ rows: datasetRows(paths, '/d', new Map()), group: 'none', value: 'none', filters: [], sort: { column: 'name', descending: false }, excluded: new Set(), ...extra }).map((row: DatasetRow) => row.name);
    assert.deepEqual(byName(['/d/run10.wav', '/d/Run2.wav', '/d/run9.wav', '/d/run1.wav']), ['run1.wav', 'Run2.wav', 'run9.wav', 'run10.wav']);
    // Another folder: its own names, in their own order.
    assert.deepEqual(byName(['/d/b100.wav', '/d/a.wav', '/d/b20.wav']), ['a.wav', 'b20.wav', 'b100.wav']);
    assert.deepEqual(byName(['/d/b100.wav', '/d/a.wav', '/d/b20.wav'], { excluded: new Set(['/d/a.wav']), sort: { column: 'name', descending: true } }), ['b100.wav', 'b20.wav']);
});

test('before anything is computed, the headers split a recording into its channels', () => {
    const rows = datasetRows(['/d/a.wav', '/d/b.wav'], '/d', new Map(), new Map([['/d/a.wav', 2]]));
    assert.deepEqual(rows.map(row => [row.key, row.ch, row.channels]), [['/d/a.wav#ch1', 1, 2], ['/d/a.wav#ch2', 2, 2], ['/d/b.wav', 1, undefined]]);
});

test('a long name keeps its start and its end', () => {
    assert.equal(middleEllipsis('short.wav'), 'short.wav');
    const long = middleEllipsis('20261025_東工場_motorA_L2_1500rpm_0042.wav', 24);
    assert.equal(long.length, 24);
    assert.ok(long.endsWith('_0042.wav') && long.includes('…'));
});

test('a base group is the group\'s other recordings in the pool, of the compared channel; recordings without it are left out and counted', () => {
    const attributes = new Map([['/d/a.wav', { rpm: '900' }], ['/d/b.wav', { rpm: '900' }], ['/d/m.wav', { rpm: '900' }], ['/d/c.wav', { rpm: '1500' }]]);
    const rows = datasetRows(['/d/a.wav', '/d/b.wav', '/d/m.wav', '/d/c.wav'], '/d', attributes, new Map([['/d/a.wav', 2], ['/d/b.wav', 2], ['/d/m.wav', 1], ['/d/c.wav', 2]]));
    assert.deepEqual(baseGroupMembers(rows, '/d/a.wav', 'csv:rpm', '900', 2), { paths: ['/d/b.wav'], fewerChannels: 1, fewerPaths: ['/d/m.wav'] });
    assert.deepEqual(baseGroupMembers(rows, '/d/a.wav', 'csv:rpm', '900', null), { paths: ['/d/b.wav', '/d/m.wav'], fewerChannels: 0, fewerPaths: [] });
    // The pool is what the filters left: ch = 2 only leaves the mono recording out before any channel is asked for.
    const ch2 = rows.filter(row => row.ch === 2);
    assert.deepEqual(baseGroupMembers(ch2, '/d/a.wav', 'csv:rpm', '900', 2), { paths: ['/d/b.wav'], fewerChannels: 0, fewerPaths: [] });
    assert.deepEqual(baseGroupMembers(rows, '/d/a.wav', 'none', '', 2).paths, ['/d/b.wav', '/d/c.wav']);
});

test('memos and exclusions go back as the picked CSV with two columns after: per channel when a recording has several', () => {
    const csv = readDatasetCsv(bytes('audio_file,line,score\nL1/a.wav,L1,0.2\nL2/b.wav,L2,0.9\nmissing.wav,L3,0.5\nL1/m.wav,L1,0.1\n'), 'm.csv');
    const files = ['/d/L1/a.wav', '/d/L2/b.wav', '/d/L1/m.wav'];
    const match = matchCsv(csv, files, '/d');
    const rows = datasetRows(files, '/d', match.attributes, new Map([['/d/L1/a.wav', 2], ['/d/L2/b.wav', 2], ['/d/L1/m.wav', 1]]));
    const memo = new Map([['/d/L1/a.wav#ch2', 'rattle, 3 kHz'], ['/d/L1/m.wav', 'quiet']]);
    const excluded = new Set(['/d/L2/b.wav#ch1', '/d/L2/b.wav#ch2', '/d/L1/a.wav#ch1']);
    const text = annotatedCsv(csv, match, files, '/d', rows, memo, excluded);
    assert.ok(text.startsWith('\uFEFF'));
    assert.deepEqual(text.slice(1).trimEnd().split('\r\n'), [
        'audio_file,line,score,memo,excluded',
        'L1/a.wav,L1,0.2,"ch2: rattle, 3 kHz",ch1',
        'L2/b.wav,L2,0.9,,1',
        'missing.wav,L3,0.5,,',
        'L1/m.wav,L1,0.1,quiet,',
    ]);
    // Without a CSV: one row per recording, by its path below the folder.
    assert.deepEqual(annotatedCsv(null, null, files, '/d', rows, memo, excluded).slice(1).trimEnd().split('\r\n')[0], 'audio_file,memo,excluded');
});

test('filter chips speak the panel language', () => {
    const label = (column: ColumnId): string => (column === 'name' ? 'line' : 'score');
    const format = (_column: ColumnId, value: number): string => value.toFixed(1);
    const values: DatasetFilter = { column: 'name', kind: 'values', values: ['L1', 'L2', 'L3'] };
    const range: DatasetFilter = { column: 'leq' as ColumnId, kind: 'range', low: 0.3, high: 0.9 };

    assert.equal(filterChipText(values, label, format, getStrings('en')), 'line = L1 +2 more');
    assert.equal(filterChipText(range, label, format, getStrings('en')), 'score 0.3 – 0.9');
    assert.equal(filterChipText(values, label, format, getStrings('ja')), 'line = L1 ほか 2');
    assert.equal(filterChipText(range, label, format, getStrings('ja')), 'score 0.3 〜 0.9');
    // An open end is said by its other end alone, never "Infinity".
    assert.equal(filterChipText({ ...range, high: Infinity }, label, format, getStrings('en')), 'score ≥ 0.3');
    assert.equal(filterChipText({ ...range, low: -Infinity }, label, format, getStrings('en')), 'score ≤ 0.9');
});

test('the rows drawn are those on screen with a margin, within the table, 600 px tall before the height is known', () => {
    assert.deepEqual(rowWindow(0, 240, 1000, 24), { first: 0, last: 30 });
    assert.deepEqual(rowWindow(2400, 240, 1000, 24), { first: 90, last: 120 });
    assert.deepEqual(rowWindow(2400, 0, 1000, 24), { first: 90, last: 135 });
    assert.deepEqual(rowWindow(23_990, 240, 1000, 24), { first: 989, last: 1000 });
    assert.deepEqual(rowWindow(0, 240, 3, 24), { first: 0, last: 3 });
});

test('the base select offers slot 1\'s group median, each group\'s median, and slot 0\'s recording while one is there', () => {
    const strings = getStrings('en');
    const groups = [{ name: '900', label: 'Median of rpm 900' }, { name: '1500', label: 'Median of rpm 1500' }];
    const none = { keys: [], toTick: false, name: (key: string): string => key.slice(1) };
    const values = (html: string): string[] => [...html.matchAll(/value="([^"]*)"/g)].map(match => match[1] ?? '');
    const selected = (html: string): string | undefined => /value="([^"]*)" selected/.exec(html)?.[1];
    const auto = baseOptionsHtml(groups, null, null, strings.dsBaseAuto, false, none, strings);
    assert.deepEqual(values(auto), ['auto', 'group:900', 'group:1500']);
    assert.equal(selected(auto), 'auto');
    assert.match(auto, />Median of rpm 1500</);
    assert.equal(selected(baseOptionsHtml(groups, '1500', null, strings.dsBaseAuto, false, none, strings)), 'group:1500');
    // A recording in slot 0 is the base: it comes first and is chosen; a median chosen takes it out.
    const row = baseOptionsHtml(groups, '1500', 'a <b>.wav', strings.dsBaseAuto, false, none, strings);
    assert.deepEqual(values(row), ['row', 'auto', 'group:900', 'group:1500']);
    assert.equal(selected(row), 'row');
    assert.match(row, />0 a &lt;b&gt;\.wav</);
    // Asked for: the question stands there, and no choice is taken for one.
    const asked = baseOptionsHtml(groups, null, null, null, true, none, strings);
    assert.deepEqual([values(asked), selected(asked)], [['ask', 'group:900', 'group:1500'], 'ask']);
    // The recordings listed can each be the base; those past the first are said, not offered.
    const listed = baseOptionsHtml([], null, null, 'Median of all', false, { keys: Array.from({ length: 207 }, (_, index) => `/${index}.wav`), toTick: true, name: none.name }, strings);
    assert.deepEqual([values(listed).length, ...values(listed).slice(0, 3)], [202, 'auto', 'pick', 'row:/0.wav']);
    assert.match(listed, />0\.wav</);
    assert.match(listed, /<option disabled>7 more/);
    assert.deepEqual(values(baseOptionsHtml([], null, 'a.wav', null, false, { ...none, toTick: true }, strings)), ['row', 'pick'], 'Rule: recordings can be ticked for the base whatever the filters leave listed. Fix: baseOptionsHtml() in src/webview/runtime/entry/entryTableHtml.ts');
});

test('a range takes its low end and not its high end, unless it is closed (the one rule of a selected range)', () => {
    // As a distribution's bin takes its values (python-backend/figures/members.py rows_picked): a picked bar's range
    // keeps exactly the rows the bar counts, and a range up to the top of the axis keeps the values on the top.
    assert.equal(inValueRange(1, { low: 1, high: 2 }), true);
    assert.equal(inValueRange(2, { low: 1, high: 2 }), false);
    assert.equal(inValueRange(2, { low: 1, high: 2, closed: true }), true);
    assert.equal(inValueRange(2.0001, { low: 1, high: 2, closed: true }), false);
    assert.equal(inValueRange(0.9999, { low: 1, high: 2, closed: true }), false);
});
