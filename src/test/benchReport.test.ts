import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';
import { openedRecipe } from '../shared/recipe/recipeOpen';
import { recipeNodes, recipeSteps, withDefaults } from '../shared/recipe/recipeSteps';

import { getStrings } from '../shared/i18n/strings';
import { excludedList, SKIPPED_ENDS_S } from '../shared/recipe/eventExclusion';
import { reportCsv, reportDefinitions, reportFiles, reportFolderName, reportRecipes, type ReportFile, type ReportInput } from '../webview/runtime/compare/compareReport';
import { reportRecipe } from '../shared/recipe/regionRecipe';
import { COMPARE_MANIFEST_NAME, linesRead, localIsoTime, type ManifestInput } from '../webview/runtime/compare/compareManifest';
import { reportCalibrated } from '../webview/runtime/compare/reportPage';
import type { ReportRow } from '../webview/runtime/common/reportRow';

import { testPython } from './helpers/python';
import { withChannel } from '../shared/recipe/channelSelection';

const repoRoot = path.resolve(__dirname, '..', '..');
const entry = JSON.parse(readFileSync(path.join(repoRoot, 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as RecipeDocument;

test('the report folder is named after the Recipe and the moment it was written', () => {
    assert.equal(reportFolderName('entry-scan', new Date(2026, 9, 22, 7, 5, 9)), 'entry-scan_20261022-070509');
});

test('the report Recipe carries the region as its time slice and still loads in wandas', (t) => {
    const withRegion = reportRecipe(entry, { start: 0.5, end: 1.5 });
    const slice = recipeSteps(withRegion).find(step => step.name === 'time_slice')!;
    assert.deepEqual(slice.params, { end: 1.5, start: 0.5 });
    assert.deepEqual(recipeSteps(reportRecipe(entry, null)).find(step => step.name === 'time_slice')!.params, { end: null, start: 0 });
    const python = testPython();
    if (!python) { t.skip('no Python'); return; }
    const run = spawnSync(python.command, [...python.args, '-c', 'import json,sys; from wandas.pipeline import RecipePlan; print(len(RecipePlan.from_dict(json.load(sys.stdin)).to_dict()["nodes"]))'], { input: JSON.stringify(withRegion), encoding: 'utf8' });
    if (/No module named 'wandas'/.test(run.stderr)) { t.skip('wandas is not installed'); return; }
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout.trim(), '3');
});

test('a compared channel is a get_channel step in the exported Recipe, and wandas loads it', (t) => {
    const recipe = reportRecipe(withChannel(entry, 2), { start: 0.5, end: 1.5 });
    const steps = recipeSteps(recipe);
    assert.equal(steps[0].operation, 'wandas.frame.get_channel');
    assert.deepEqual(steps[0].params, { channel_idx: 1 });
    const python = testPython();
    if (!python) { t.skip('no Python'); return; }
    const run = spawnSync(python.command, [...python.args, '-c', 'import json,sys; from wandas.pipeline import RecipePlan; print(len(RecipePlan.from_dict(json.load(sys.stdin)).to_dict()["nodes"]))'], { input: JSON.stringify(recipe), encoding: 'utf8' });
    if (/No module named 'wandas'/.test(run.stderr)) { t.skip('wandas is not installed'); return; }
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout.trim(), '4');
});

const strings = getStrings('en');

/** A comparison of run2 (slot 1) and run3 channel 2 (slot 2) against the group of run1 and run4, as the entry table has them. */
function reportInput(over: Partial<ReportInput> = {}): ReportInput {
    const rows: Record<string, ReportRow> = {
        '/d/run2.wav': { label: 'run2', value: '12.5', memo: 'rattle, "loud"', channel: null, calibrations: [], cells: ['L1', 'night'], base: { kind: 'group', group: { column: 'line', name: 'L1' }, channel: null, filters: ['shift: night'], files: ['run1.wav', 'run4.wav'] } },
        '/d/run3.wav': { label: 'run3 ch2', value: '', memo: '', channel: 2, calibrations: [], cells: ['L1', ''], base: { kind: 'file', file: 'run1', channel: null, filters: [], files: ['run1.wav'] } },
    };
    return {
        slots: [null, '/d/run2.wav', '/d/run3.wav', null], region: { start: 0.5, end: 1.5 }, recipe: entry, recipeName: 'entry-scan', now: new Date(2026, 9, 22, 7, 5, 9),
        columns: ['line', ''], row: path => rows[path], selection: { value: 'torque', group: 'line', filters: ['shift: night'], excluded: 1 }, ...over,
    };
}

test('報告.csv has one row per compared slot, in words only: the recording, its conditions, the region, its base and its memo', () => {
    const csv = reportCsv(reportInput(), strings);
    assert.equal(csv, '﻿' + [
        'File,line,Cond. 2,Start s,End s,Base group files,ch,Shown: torque,Memo,Base definition',
        'run2,L1,night,0.50,1.50,run1.wav;run4.wav,,12.5,"rattle, ""loud""",Base group line L1 · shift: night',
        'run3 ch2,L1,,0.50,1.50,run1.wav,2,,,Base run1',
        '',
    ].join('\r\n'));
    // The whole file, nothing narrowed: the region's cells are empty and the shown value has no column.
    const whole = reportCsv(reportInput({ region: null, selection: undefined }), strings).split('\r\n');
    assert.equal(whole[0], '﻿File,line,Cond. 2,Start s,End s,Base group files,ch,Memo,Base definition');
    assert.equal(whole[1], 'run2,L1,night,,,run1.wav;run4.wav,,"rattle, ""loud""",Base group line L1 · shift: night');
});

const textOf = (file: ReportFile): string => { assert.ok('text' in file, `${file.name} is a text file`); return file.text; };

test('with no figure on show a report is of words only: its files are 報告.csv, the Recipe and 定義.json', () => {
    const { folder, files } = reportFiles(reportInput(), strings);
    assert.equal(folder, 'entry-scan_20261022-070509');
    // Slots of different channels get one Recipe each: the channels together, and channel 2.
    assert.deepEqual(files.map(file => file.name), ['report.csv', 'entry-scan.recipe.json', 'entry-scan.ch2.recipe.json', 'definitions.json']);
    assert.ok(files.every(file => 'text' in file), 'text files only: no PNG');
    const ch2 = JSON.parse(textOf(files[2])) as RecipeDocument;
    assert.equal(recipeSteps(ch2)[0].operation, 'wandas.frame.get_channel');
    assert.deepEqual(recipeSteps(ch2).find(step => step.name === 'time_slice')!.params, { end: 1.5, start: 0.5 });
    const definitions = JSON.parse(textOf(files[3])) as Record<string, unknown>;
    // 定義.json names the Recipe files written (both), not one of a fixed name.
    assert.deepEqual(definitions, JSON.parse(JSON.stringify(reportDefinitions(reportInput(), [], ['entry-scan.recipe.json', 'entry-scan.ch2.recipe.json']))));
    assert.deepEqual(Object.keys(definitions), ['region', 'recipes', 'steps', 'selection', 'calibrationsSay', 'calibrations', 'comparisons']);
    assert.deepEqual(definitions['region'], { startS: 0.5, endS: 1.5 });
    assert.deepEqual((definitions['comparisons'] as Array<{ slot: number; file: string }>).map(item => [item.slot, item.file]), [[1, 'run2'], [2, 'run3 ch2']]);
});

test('the figure on show goes into the report as it was handed over: its PNG, the table of its lines, and its data id in 定義.json', () => {
    const figure = { dataId: 'd41c', png: 'iVBORw0KGgo=', table: { header: ['run2 Frequency [Hz]', 'run2 Level [dBFS]'], rows: [['100', '-12.5'], ['200', '-0.1']] } };
    const { files } = reportFiles(reportInput({ figure }), strings);
    assert.deepEqual(files.map(file => file.name), ['report.csv', 'entry-scan.recipe.json', 'entry-scan.ch2.recipe.json', 'definitions.json', 'figure.png', 'figure.csv']);
    // The bytes and the cells are the ones handed over: nothing is measured, rounded or reordered here.
    assert.deepEqual(files[4], { name: 'figure.png', base64: 'iVBORw0KGgo=' });
    assert.equal(textOf(files[5]), '\uFEFF' + ['run2 Frequency [Hz],run2 Level [dBFS]', '100,-12.5', '200,-0.1', ''].join('\r\n'));
    const definitions = JSON.parse(textOf(files[3])) as Record<string, unknown>;
    assert.deepEqual(definitions['figure'], { dataId: 'd41c', files: ['figure.png', 'figure.csv'] });
    // A figure of time signals or images only has no line to tabulate: its PNG alone.
    const pictured = reportFiles(reportInput({ figure: { ...figure, table: null } }), strings).files;
    assert.deepEqual(pictured.map(file => file.name).slice(-2), ['definitions.json', 'figure.png']);
    assert.deepEqual((JSON.parse(textOf(pictured[3])) as { figure: unknown }).figure, { dataId: 'd41c', files: ['figure.png'] });
});

test('定義.json names the Recipe files the folder holds, the step the figure shows, and the events left out of each recording', () => {
    // Slots of channel 1 and channel 2: a Recipe a channel, and none without a channel to name.
    const rows: Record<string, ReportRow> = {
        '/d/run2.wav': { label: 'run2 ch1', value: '', memo: '', channel: 1, calibrations: [], cells: [], base: { kind: 'file', file: 'run1', channel: null, filters: [], files: ['run1.wav'] } },
        '/d/run3.wav': { label: 'run3 ch2', value: '', memo: '', channel: 2, calibrations: [], cells: [], base: { kind: 'file', file: 'run1', channel: null, filters: [], files: ['run1.wav'] } },
    };
    const input = reportInput({ row: path => rows[path], stage: 'node-fft', excluded: [{ trigger: 'node-trigger', path: '/d/run2.wav', channel: 1, ids: [0, 3] }] });
    const { files } = reportFiles(input, strings);
    const recipes = files.map(file => file.name).filter(name => name.endsWith('.recipe.json'));
    assert.deepEqual(recipes, ['entry-scan.ch1.recipe.json', 'entry-scan.ch2.recipe.json']);
    const definitions = JSON.parse(textOf(files.find(file => file.name === 'definitions.json')!)) as Record<string, unknown>;
    assert.deepEqual(Object.keys(definitions['recipes'] as object), recipes, 'every Recipe 定義.json names is a file of the folder');
    assert.equal(definitions['shownStep'], 'node-fft');
    assert.deepEqual(definitions['excludedEvents'], [{ step: 'node-trigger', file: 'run2.wav', path: '/d/run2.wav', channel: 1, eventIds: [0, 3] }]);
    // The events are read back from the Recipe's own keys (trigger|path#channel), a path with those marks in it too.
    assert.deepEqual(excludedList({ ...entry, awaExcludedEvents: { 'node-trigger|/d/a|b#1.wav#2': [3, 0], 'node-trigger|/d/c.wav#*': [1] } }), [
        { trigger: 'node-trigger', path: '/d/a|b#1.wav', channel: 2, part: '', ids: [0, 3] }, { trigger: 'node-trigger', path: '/d/c.wav', channel: null, part: '', ids: [1] },
    ]);
    // The input shown (no step chosen) is said as null; with nothing said of the step or no event left out, no key.
    assert.equal((reportDefinitions(reportInput({ stage: null })) as { shownStep?: unknown }).shownStep, null);
    assert.ok(!('shownStep' in reportDefinitions(reportInput())) && !('excludedEvents' in reportDefinitions(reportInput({ excluded: [] }))));
});

test('a report says the time offset of each recording that has one, and its Recipe, which holds none, cuts by source time; with none, no file of it changes', () => {
    const offsets = [{ path: '/d/run3.wav', seconds: -0.1 }];
    const csv = reportCsv(reportInput({ offsets }), strings).split('\r\n');
    assert.equal(csv[0], '\uFEFFFile,line,Cond. 2,Start s,End s,Time offset s,Base group files,ch,Shown: torque,Memo,Base definition');
    assert.deepEqual(csv.slice(1, 3).map(line => line.split(',').slice(3, 6)), [['0.50', '1.50', '0'], ['0.50', '1.50', '-0.1']]);
    const definitions = reportDefinitions(reportInput({ offsets }));
    assert.deepEqual(definitions['timeOffsets'], [{ file: 'run3.wav', path: '/d/run3.wav', offsetS: -0.1 }]);
    assert.match(Object.values(definitions['recipes'] as Record<string, string>)[0], /it holds no time offset/u);
    // A region that starts before 0 s, where wandas does not cut: the Recipe keeps it for the app, and a second one starts at 0 for wandas.
    const rule = 'Rule: a report\'s Recipe opened again is the region compared, and one of them runs in wandas (docs/display-rules.md). Fix: laterBy in src/webview/runtime/compare/compareReport.ts';
    const early = reportFiles(reportInput({ offsets: [{ path: '/d/run3.wav', seconds: -2 }], region: { start: -1.5, end: 3 } }), strings).files;
    const recipes = early.filter(file => file.name.endsWith('.recipe.json') && !file.name.includes('.ch2'));
    assert.deepEqual(recipes.map(file => file.name), ['entry-scan.recipe.json', 'entry-scan.from0.recipe.json'], rule);
    assert.deepEqual(recipes.map(file => { const again = openedRecipe(JSON.parse(textOf(file))); return 'range' in again && again.range; }), [{ start: -1.5, end: 3 }, { start: 0, end: 4.5 }], rule);
    const words = (JSON.parse(textOf(early.find(file => file.name === 'definitions.json')!)) as { recipes: Record<string, string> }).recipes;
    assert.match(words['entry-scan.recipe.json'], /open in the app again.*take the file entry-scan\.from0\.recipe\.json/u);
    assert.match(words['entry-scan.from0.recipe.json'], /start and end are 1\.5 s later than the region, so add 1\.5 s to the offsetS of every file/u);
    // Any other region: one Recipe, and no word of it.
    assert.doesNotMatch(Object.values(definitions['recipes'] as Record<string, string>).join(), /before 0|from0/u);
    // One Recipe for every recording: opened again it is the same chain, and carries no file's offset to another.
    const written = JSON.parse(textOf(reportFiles(reportInput({ offsets }), strings).files.find(file => file.name.endsWith('.recipe.json'))!)) as RecipeDocument;
    const opened = openedRecipe(written);
    assert.ok('recipe' in opened);
    const nodes = recipeNodes(written);
    assert.ok(!nodes.some(node => node.operation === 'wandas.frame.with_source_time_offset'));
    const slice = nodes.find(node => node.operation === 'wandas.frame.time_slice');
    assert.deepEqual([slice?.version, slice?.params.entries], [2, [['end', 1.5], ['reference', 'source'], ['start', 0.5]]]);
    // Its range comes back as the app's one region.
    assert.deepEqual(opened.range, { start: 0.5, end: 1.5 });
    assert.deepEqual(reportFiles(reportInput({ offsets: [] }), strings), reportFiles(reportInput(), strings));
    assert.ok(!('timeOffsets' in reportDefinitions(reportInput())));
});

test('定義.json says what the comparison leaves out at a recording\'s ends, which the Recipe file does not: the length the backend skips', () => {
    const spec = readFileSync(path.join(repoRoot, 'python-backend', 'frames', 'analysis_spec.py'), 'utf8');
    assert.equal(Number(/^EDGE_GUARD_S = ([\d.]+)$/mu.exec(spec)?.[1]), SKIPPED_ENDS_S, 'Rule: the report names the ends the scan skips. Fix: SKIPPED_ENDS_S in src/shared/recipe/eventExclusion.ts');
    for (const region of [null, { start: 0.5, end: 1.5 }]) assert.match(Object.values(reportDefinitions(reportInput({ region }))['recipes'] as Record<string, string>)[0], /first and last 0\.15 s of each recording/u);
});

test('the module that writes a report makes no number: it reaches no answer, no figure and no canvas', () => {
    const source = readFileSync(path.join(repoRoot, 'src', 'webview', 'runtime', 'compare', 'compareReport.ts'), 'utf8');
    const imported = [...source.matchAll(/from '([^']+)'/g)].map(match => path.basename(match[1]));
    assert.deepEqual(imported.filter(name => /answer|figure|stage|scan|pane|levels|canvas/i.test(name) && name !== 'entryScan'), []);
    assert.doesNotMatch(source, /leqDb|thirdOct|spectrumDb|toDataURL|getContext|Math\.|parseFloat|Number\(/);
});

test('定義.json gives the calibration of every file compared and of its base, as the app applies it (#1290)', () => {
    const pascal = { channelIndex: 1, source: 'manual' as const, factor: 10, unit: 'Pa', referenceValue: 2e-5 };
    const row = (calibrations: ReportRow['calibrations']): ReportRow => ({ label: 'x', value: '', memo: '', channel: 2, calibrations, cells: [], base: { kind: 'file', file: 'run1', channel: 2, filters: [], files: ['run1.wav'] } });
    const base = { path: '/d/run1.wdf', channels: [{ ...pascal, source: 'embedded' as const }] };
    const rows: Record<string, ReportRow> = { '/d/run2.wav': row([{ path: '/d/run2.wav', channels: [pascal] }, base]), '/d/run3.wav': row([{ path: '/d/run3.wav', channels: null }, base]) };
    const said = reportDefinitions(reportInput({ row: path => rows[path] }));
    assert.deepEqual(said.calibrations, [
        { file: 'run2.wav', path: '/d/run2.wav', channels: [{ channel: 2, factor: 10, unit: 'Pa', reference: 2e-5 }] },
        { file: 'run1.wdf', path: '/d/run1.wdf', inFile: true, channels: [] },
        { file: 'run3.wav', path: '/d/run3.wav', channels: null },
    ], 'Rule: whoever runs the Recipe again gets the calibration the numbers are of (#1290). Fix: calibrationsIn() in compareReport.ts.');
    assert.match(String(said.calibrationsSay), /not named is uncalibrated.*inFile.*null: not known/u);
    for (const note of Object.values(said.recipes as Record<string, string>)) assert.match(note, /it holds no calibration.*with_calibration/u);
    assert.doesNotMatch(JSON.stringify(reportDefinitions(reportInput()).recipes), /with_calibration/u, 'nothing is calibrated: nothing to give');
});

const scanned = (hash: string, over: object = {}): ManifestInput['lines'][number]['answer'] => ({
    ok: true, wandasVersion: '0.17.0',
    input: { id: hash, fs: 16000, channels: [0, 1], durationS: 3, unit: '', ref: 1, levelReferenceLabel: 'dBFS', calibrationStatus: 'uncalibrated', fullScale: true, channelCalibration: ['uncalibrated', 'uncalibrated'], sourceContentId: `sha256:${hash}`, ...over },
});
test('a base the step is made of as a pair is told by its pairs: it has no answer of its own (#1396)', () => {
    const base = scanned('base'), pair = scanned('s', { base: base?.input });
    const lines = linesRead(['/d/base.wav'], ['/d/base.wav', null, '/d/s.wav', null], line => (line === '/d/s.wav' ? pair : undefined));
    assert.deepEqual(lines.map(item => [item.line, item.base, item.answer?.input?.sourceContentId]), [['/d/base.wav', true, 'sha256:base'], ['/d/s.wav', false, 'sha256:s']], 'Fix: linesRead() in compareManifest.ts');
    assert.deepEqual(linesRead(['/d/base.wav'], ['/d/base.wav', '/d/s.wav'], line => (line === '/d/s.wav' ? scanned('s') : undefined))[0].answer, undefined, 'a base not analysed yet stays so');
});
test('a recording of the base group that is compared too is in the file as both, and one that could not be read is left out (#1396)', () => {
    const group = { kind: 'group' as const, group: { column: 'line', name: 'L1' }, channel: 1, filters: [], files: ['b.wav', 's.wav'] };
    const row: ReportRow = { label: 'x', value: '', memo: '', channel: 2, calibrations: [], cells: [], base: group };
    const lines = linesRead(['/d/b.wav', '/d/s.wav'], [null, '/d/t.wav', '/d/s.wav', null], line => (line === '/d/t.wav' ? { ok: false, reason: 'unreadable' } : scanned(line)));
    const said = manifestOf(reportInput({ slots: [null, '/d/t.wav', '/d/s.wav', null], row: () => row, manifest: { appVersion: null, nameOf: path => path.slice(3), lines } }));
    assert.deepEqual((said['recordings'] as Array<Record<string, unknown>>).map(item => [item['role'], item['slot'], item['path'], item['channel'], item['leftOutOfFigure']]), [
        ['base', null, 'b.wav', 1, null], ['base', null, 's.wav', 1, null], ['compared', 1, 't.wav', 2, 'failed'], ['compared', 2, 's.wav', 2, null],
    ], 'Rule: a recording is said in each role it has, with that role\'s channel. Fix: linesRead() and linesOf() in compareManifest.ts');
});
test('a condition compared is in the report as its recordings, each under the condition\'s name', () => {
    const rule = 'Rule: a report names the recordings the figure is of. Fix: comparedRows() in src/webview/runtime/compare/compareReport.ts';
    const row = (line: string): ReportRow => ({ label: line.slice(3), value: '', memo: '', channel: null, calibrations: [], cells: [], base: { kind: 'none', channel: null, filters: [], files: [] } });
    const input = reportInput({
        slots: [null, 'condition:["prefix","A"]', '/d/b1.wav', null], conditions: new Map([['condition:["prefix","A"]', { name: 'A', members: ['/d/a1.wav', '/d/a2.wav'] }]]), row, columns: [], selection: undefined,
        manifest: { appVersion: null, nameOf: path => path.slice(3), lines: linesRead([], [null, '/d/a1.wav', '/d/a2.wav', '/d/b1.wav'], line => scanned(line)) },
    });
    const lines = reportCsv(input, strings).split('\r\n').map(line => line.split(',').slice(0, 2));
    assert.deepEqual(lines.slice(1, 4), [['A', 'a1.wav'], ['A', 'a2.wav'], ['', 'b1.wav']], rule);
    assert.equal(lines[0][0].slice(1), strings.reportCondition);
    const said = manifestOf(input);
    assert.deepEqual((said['recordings'] as Array<Record<string, unknown>>).map(item => [item['slot'], item['condition'], item['path']]), [[1, 'A', 'a1.wav'], [1, 'A', 'a2.wav'], [2, undefined, 'b1.wav']], rule);
    assert.equal(said['base'], null, 'no base was chosen, and none is said');
    assert.equal(said['version'], '1.2');
});
const manifestOf = (input: ReportInput, language: 'en' | 'ja' = 'en'): Record<string, unknown> =>
    JSON.parse((reportFiles(input, getStrings(language)).files.find(file => file.name === COMPARE_MANIFEST_NAME) as { text: string }).text) as Record<string, unknown>;

test('wavegaze-compare.json says the comparison for a program: the same in every language but for the other files\' names (#1396)', () => {
    const pascal = { channelIndex: 1, source: 'embedded' as const, factor: 10, unit: 'Pa', referenceValue: 2e-5 };
    const group = { kind: 'group' as const, group: { column: 'line', name: 'L1' }, channel: 2, filters: ['shift: night'], files: ['run1.wdf', 'run4.wav'] };
    const row = (channel: number | null): ReportRow => ({ label: 'x', value: '', memo: 'private words', channel, calibrations: [{ path: '/d/a/run1.wdf', channels: [pascal] }], cells: [], base: group });
    const calibrated = { unit: 'Pa', ref: 2e-5, levelReferenceLabel: 'dB SPL', fullScale: false, channelCalibration: ['uncalibrated', 'calibrated'] };
    const input = reportInput({
        result: { said: [], of: '', steps: 'input', calibrated: null, base: { line: 'mean', band: 'mean-95-interval' } },
        slots: ['/d/other.wav', '/d/s.wav#ch1', '/d/s.wav#ch2', null], row: line => row(line.endsWith('#ch1') ? 1 : 2), stage: null, offsets: [{ path: '/d/s.wav', seconds: -0.25 }],
        excluded: [{ trigger: 'node-3', path: '/d/s.wav', channel: 2, ids: [1, 4] }], figure: { dataId: 'd1', png: 'iVBORw0=', table: { header: ['Hz'], rows: [['1']] } },
        manifest: {
            appVersion: '1.2.3', nameOf: path => path.slice(3),
            lines: [
                { line: '/d/a/run1.wdf', base: true, answer: scanned('one', calibrated) }, { line: '/d/run4.wav', base: true, answer: { ok: false, reason: 'unreadable' }, leftOut: 'failed' },
                { line: '/d/s.wav#ch1', base: false, answer: scanned('s') }, { line: '/d/s.wav#ch2', base: false, answer: scanned('s') },
            ],
        },
    });
    const said = manifestOf(input), rule = 'Fix: compareManifest() in src/webview/runtime/compare/compareManifest.ts';
    const recordings = said['recordings'] as Array<Record<string, unknown>>;
    assert.deepEqual(recordings.map(item => [item['role'], item['slot'], item['path'], item['channel'], item['contentId'], item['offsetS'], item['leftOutOfFigure']]), [
        ['base', null, 'a/run1.wdf', 2, 'sha256:one', 0, null], ['base', null, 'run4.wav', 2, null, 0, 'failed'],
        ['compared', 1, 's.wav', 1, 'sha256:s', -0.25, null], ['compared', 2, 's.wav', 2, 'sha256:s', -0.25, null],
    ], `Rule: slot 0 is no part of a comparison against a group, and what is not known is null. ${rule}`);
    assert.deepEqual(recordings[0]['calibration'], [{ channel: 2, calibrated: true, factor: 10, unit: 'Pa', reference: 2e-5, from: 'file' }], `Rule: the channel compared says its calibration, and whether the file holds it. ${rule}`);
    assert.deepEqual(recordings[0]['level'], { unit: 'Pa', reference: 2e-5, label: 'dB SPL' });
    assert.equal(recordings[1]['calibration'], null);
    assert.deepEqual([recordings[2]['calibration'], recordings[2]['level']], [[{ channel: 1, calibrated: false }], { unit: 'FS', reference: 1, label: 'dBFS' }]);
    assert.deepEqual(said['base'], { kind: 'group', channel: 2, column: 'line', name: 'L1', filters: ['shift: night'], line: 'mean', band: 'mean-95-interval' });
    assert.deepEqual([said['region'], said['skippedEndsS'], said['shownStep'], said['figureDataId'], said['appVersion'], said['wandasVersion']], [{ startS: 0.5, endS: 1.5, axis: 'shared' }, SKIPPED_ENDS_S, 'input', 'd1', '1.2.3', '0.17.0']);
    assert.deepEqual(said['eventsLeftOut'], [{ step: 'node-3', path: 's.wav', channel: 2, eventIds: [1, 4] }]);
    assert.ok((said['steps'] as Array<{ id: string }>).every(step => step.id));
    // Every file it names is in the folder, and every other file of the folder is named.
    const named = said['files'] as Record<string, unknown> & { recipes: Array<{ name: string }>; programs: string[] };
    const names = Object.values(named).flatMap(value => (Array.isArray(value) ? value.map((item: string | { name: string }) => (typeof item === 'string' ? item : item.name)) : value === null ? [] : [value]));
    assert.deepEqual([...names, COMPARE_MANIFEST_NAME].sort(), reportFiles(input, strings).files.map(file => file.name).sort(), rule);
    // Neither where the folder lies on this machine nor the user's memo goes into it.
    assert.doesNotMatch(JSON.stringify(said), /\/d\/|private words/u);
    const { files: inEnglish, ...rest } = said, { files: inJapanese, ...same } = manifestOf(input, 'ja');
    assert.deepEqual(same, rest, `Rule: a program reads one file whatever the screen's language. ${rule}`);
    assert.deepEqual(Object.keys(inJapanese as object), Object.keys(inEnglish as object));
});

test('the folder has the program that makes its numbers again, which lines are of which recordings, and the two lines to run it with (#1488)', () => {
    const rule = 'Rule: whoever has the folder and the recordings can make its numbers again with wandas alone. Fix: recomputeFiles() in compareReport.ts, compareManifest() in compareManifest.ts';
    const group = { kind: 'group' as const, group: { column: 'line', name: 'L1' }, channel: null, filters: [], files: ['b1.csv', 'b2.wdf'] };
    const delta = { of: { role: 'compared' as const, rows: ['/d/s.wav'], by: 'recording' as const }, minus: { role: 'base' as const, rows: ['/d/b2.wdf', '/d/s.wav'], by: 'median' as const }, ends: 'difference-95-interval' as const };
    const lines = [{ of: { ...delta.minus, by: 'median' as const }, minus: null, ends: 'min-max' as const, columns: 4 }, { of: { role: null, rows: ['/d/else.wav'], by: 'recording' as const }, minus: null, ends: 'min-max' as const, columns: 2 }, { ...delta, columns: 2 }];
    const figure = { dataId: 'd1', png: 'iVBORw0=', table: { header: ['Hz'], rows: [['1']], lines } };
    const input = reportInput({
        figure, slots: [null, '/d/s.wav', null, null], row: () => ({ ...reportInput().row('/d/run2.wav'), base: group }), result: { said: [], of: '', steps: '', calibrated: null },
        manifest: { appVersion: null, nameOf: path => path.slice(3), lines: linesRead(['/d/b1.csv', '/d/b2.wdf', '/d/s.wav'], [null, '/d/s.wav'], line => scanned(line)) },
    });
    const said = manifestOf(input), { files } = reportFiles(input, strings);
    assert.deepEqual(said['figureLines'], [
        { column: 1, of: { recordings: [1, 2], by: 'median' }, minus: null, ends: 'min-max' }, { column: 5, of: { recordings: [null], by: 'recording' }, minus: null, ends: null },
        { column: 7, of: { recordings: [3], by: 'recording' }, minus: { recordings: [1, 2], by: 'median' }, ends: null },
    ], `a recording compared that is of the base too is told by its role. ${rule}`);
    assert.ok(!('pageDifference' in said), `no difference is named of the app's own accord (#1530). ${rule}`);
    assert.deepEqual([(said['files'] as { programs: unknown }).programs, said['recomputeRequires'], said['stepsPickChannels']], [['recompute.py', 'csv_source.py'], 'wandas[io]==0.17.0', false], rule);
    assert.equal(textOf(files.find(file => file.name === 'recompute.py')!), readFileSync(path.join(repoRoot, 'python-backend', 'batch', 'recompute.py'), 'utf8'), 'Fix: node scripts/generate-run-recipe-script.mjs');
    assert.match(textOf(files[0]), /<pre>pip install "wandas\[io\]==0\.17\.0"\npython recompute\.py &quot;&lt;folder of the recordings&gt;&quot;<\/pre>/u, rule);
    assert.ok(textOf(files[0]).includes(strings.reportPageRecomputeHow), rule);
    // No number of the figure in the folder (sounds, images): nothing to make again, and no word of it.
    const pictured = reportFiles({ ...input, figure: { ...figure, table: null } }, strings).files;
    assert.ok(!pictured.some(file => file.name.endsWith('.py')) && !textOf(pictured[0]).includes('recompute.py'), rule);
});

test('wavegaze-compare.json against one recording, with nothing analysed yet: slot 0 is the base, its files say which Recipe to run, and the rest of the folder is as it was (#1396)', () => {
    const manifest: ManifestInput = { appVersion: null, nameOf: path => path.slice(3), lines: [] };
    const over = { slots: ['/d/run1.wav', '/d/run3.wav', null, null], region: { start: -1.5, end: 1 }, offsets: [{ path: '/d/run3.wav', seconds: -2 }], row: (line: string) => ({ ...reportInput().row('/d/run3.wav'), channel: line === '/d/run3.wav' ? 1 : null }) };
    const said = manifestOf(reportInput({ ...over, manifest }));
    assert.deepEqual((said['recordings'] as Array<Record<string, unknown>>).map(item => [item['role'], item['slot'], item['contentId'], item['level'], item['calibration']]), [['base', 0, null, null, null], ['compared', 1, null, null, null]]);
    assert.deepEqual([said['wandasVersion'], said['appVersion'], said['shownStep'], said['base']], [null, null, null, { kind: 'recording', channel: null }]);
    assert.deepEqual((said['files'] as { recipes: unknown }).recipes, [{ name: 'entry-scan.recipe.json', channel: null, run: false, open: true }, { name: 'entry-scan.from0.recipe.json', channel: null, run: true, open: false }]);
    assert.deepEqual(reportFiles(reportInput({ ...over, manifest }), strings).files.slice(0, -1), reportFiles(reportInput(over), strings).files);
    assert.match(localIsoTime(new Date(2026, 0, 2, 3, 4, 5)), /^2026-01-02T03:04:05[+-]\d\d:\d\d$/u);
    assert.equal(Date.parse(localIsoTime(new Date(2026, 0, 2, 3, 4, 5))), new Date(2026, 0, 2, 3, 4, 5).getTime());
});

test('two channels of one file in two compared slots are two rows of the report, each its own channel (#1027)', () => {
    const base = { kind: 'group' as const, group: { column: '', name: '' }, channel: null, filters: [], files: [] };
    const rows: Record<string, ReportRow> = {
        '/d/stereo.wav#ch1': { label: 'stereo.wav ch1', value: '', memo: '', channel: 1, calibrations: [], cells: [], base },
        '/d/stereo.wav#ch2': { label: 'stereo.wav ch2', value: '', memo: '', channel: 2, calibrations: [], cells: [], base },
    };
    const input = reportInput({ slots: [null, '/d/stereo.wav#ch1', '/d/stereo.wav#ch2', null], columns: [], selection: undefined, row: key => rows[key] });
    const comparisons = (reportDefinitions(input) as { comparisons: Array<{ slot: number; file: string; channel: number | null }> }).comparisons;
    assert.deepEqual(comparisons.map(item => [item.slot, item.file, item.channel]), [[1, 'stereo.wav ch1', 1], [2, 'stereo.wav ch2', 2]],
        'Rule: the report has a row per slotted row, as the comparison has a line per row (#1027). Fix: build the report from comparison.slots() (state/comparison.ts).');
    const lines = reportCsv(input, strings).split('\r\n').filter(Boolean);
    assert.equal(lines.length, 3);
    assert.match(lines[1], /^stereo\.wav ch1,/);
    assert.match(lines[2], /^stereo\.wav ch2,/);
});

test('the first file to open is one page: Compare\'s own sentence, the figure in it, what it is of, and which files repeat the calculation; with no words of Compare the folder is as it was (#1131)', () => {
    const result = { said: [{ text: 'Largest Δ at 3.5 kHz: ' }, { text: 'run<2>', color: '#d4b20f' }, { text: ' is 25.8 dB higher than ' }, { text: 'run1', color: '#3b82f6' }], of: 'Not calibrated: a different recording gain shows as a difference too. One point of: <b>', steps: 'HPF 20 Hz → Average spectrum', calibrated: false };
    const figure = { dataId: 'd1', png: 'iVBORw0=', table: { header: ['Hz'], rows: [['1']] } };
    const before = reportFiles(reportInput({ figure }), strings).files, { files } = reportFiles(reportInput({ figure, result }), strings);
    assert.deepEqual(files.slice(1), before, 'the files there were are as they were');
    assert.equal(files[0].name, '0-result.html');
    const page = (files[0] as { text: string }).text;
    // Each name is underlined in the colour of its line in the figure.
    assert.ok(page.includes('<h1>Largest Δ at 3.5 kHz: <b style="border-color:#d4b20f">run&lt;2&gt;</b> is 25.8 dB higher than <b style="border-color:#3b82f6">run1</b></h1>'), 'Fix: reportPageHtml in src/webview/runtime/compare/reportPage.ts');
    assert.ok(page.includes('<title>Largest Δ at 3.5 kHz: run&lt;2&gt; is 25.8 dB higher than run1</title>'));
    assert.match(page, /<\/h1>\n<p class="warn">Not calibrated: a different recording gain shows as a difference too\. One point of: &lt;b&gt;<\/p>/u);
    assert.match(page, /<img alt="[^"]+" src="data:image\/png;base64,iVBORw0=">/u);
    // The rows of the CSV: the conditions, the memo and the base in words; a name is text, whatever is in it.
    assert.match(page, /<td>Compare 1<\/td><td>run2<\/td><td>L1<\/td><td>night<\/td><td>Base group line L1 · shift: night<\/td><td>rattle, &quot;loud&quot;<\/td>/u);
    assert.match(page, /<dt>Region<\/dt><dd>0\.50–1\.50 s · The first and last 0\.15 s of each recording are not used\.<\/dd>/u);
    assert.match(page, /<dd>HPF 20 Hz → Average spectrum<\/dd>/u);
    for (const file of before) assert.ok(page.includes(`<td>${file.name}</td>`), `${file.name} is said`);
    assert.match(page, /<td>entry-scan\.recipe\.json<\/td><td>Repeats the calculation/u);
    // It runs nothing and loads nothing.
    assert.doesNotMatch(page, /<script|https?:|\son\w+=/iu);
    const [none] = reportFiles(reportInput({ result: { said: [], of: '', steps: 'input', calibrated: null } }), strings).files;
    assert.match((none as { text: string }).text, /<h1>Compared recordings<\/h1>\n<h2>/u);
    // What a person or a program wrote of it stands first, with who wrote it; the page writes none of its own (#1531).
    const noted = (notes?: Array<{ text: string; by: string[] }>): string => (reportFiles(reportInput({ result, notes }), strings).files[0] as { text: string }).text;
    assert.match(noted([{ text: 'the whine <is> gone', by: ['Written by Aoi', '2027-01-02'] }, { text: 'no words on who', by: [] }]),
        /<h2>Findings<\/h2>\n<p class="note">the whine &lt;is&gt; gone<\/p>\n<p class="by">Written by Aoi · 2027-01-02<\/p>\n<p class="note">no words on who<\/p>\n<h2>Recordings/u);
    assert.match(noted(), /<h2>Findings<\/h2>\n<p>None was written\.<\/p>/u);
    // Two conditions of one name (a CSV's column named as a folder's): both are there.
    const twins = reportFiles(reportInput({ columns: ['Folder 1', 'Folder 1'], result }), strings).files[0] as { text: string };
    assert.match(twins.text, /<th>Folder 1<\/th><th>Folder 1<\/th>/u);
    assert.match(twins.text, /<td>run2<\/td><td>L1<\/td><td>night<\/td>/u);
    // The Δ's own words, or why there is none, are no title; and of two Recipes each says which it is.
    const early = reportFiles(reportInput({ region: { start: -1.5, end: 1 }, offsets: [{ path: '/d/run2.wav', seconds: 2 }], result: { said: [], of: 'No Δ: another unit', steps: 'input', calibrated: null } }), strings).files;
    const said = (early[0] as { text: string }).text;
    assert.match(said, /<h1>Compared recordings<\/h1>\n<p>No Δ: another unit<\/p>/u);
    assert.match(said, /<td>entry-scan\.recipe\.json<\/td><td>The steps to open in the app again[^<]*Time offsets and events left out are not in it: definitions\.json has them\.<\/td>/u);
    assert.match(said, /<td>entry-scan\.from0\.recipe\.json<\/td><td>Repeats the calculation in wandas/u);
});

test('the page says calibrated only when every recording in its table is, those of slots 2 and 3 too (#1131)', () => {
    const yes = { calibrationStatus: 'calibrated' }, no = { calibrationStatus: 'uncalibrated' };
    assert.equal(reportCalibrated(true, { sides: [yes, yes], slotted: [yes] }), true);
    assert.equal(reportCalibrated(true, { sides: [yes, yes], slotted: [no] }), false, 'the Δ is of two calibrated ones, slot 2 is not');
    // Of a base group the service says which it took: one it left out does not count.
    assert.equal(reportCalibrated(true, { sides: [yes, no], slotted: [] }), true);
    assert.equal(reportCalibrated(undefined, { sides: [yes, no], slotted: [] }), false);
    assert.equal(reportCalibrated(undefined, { sides: [yes, undefined], slotted: [] }), null);
    assert.equal(reportCalibrated(undefined, { sides: [], slotted: [] }), null, 'nothing compared');
});

test('the chain saved alone is the folder\'s own Recipe files, and opened again gives the same steps and region', () => {
    const one = reportInput({ slots: [null, '/d/run2.wav', null, null] });
    const saved = reportRecipes(one);
    assert.deepEqual(saved.map(file => file.name), ['entry-scan.recipe.json']);
    for (const input of [one, reportInput()]) {
        assert.deepEqual(reportRecipes(input), reportFiles(input, strings).files.filter(file => file.name.endsWith('.recipe.json')), 'Rule: one chain is written one way (#1150). Fix: reportFiles in compareReport.ts');
    }
    const opened = openedRecipe(JSON.parse(saved[0].text));
    assert.ok('recipe' in opened);
    assert.deepEqual(opened.range, { start: 0.5, end: 1.5 });
    const steps = (recipe: RecipeDocument): unknown => recipeSteps(withDefaults(recipe)).map(step => [step.operation, step.params]);
    assert.deepEqual(steps(opened.recipe), steps(entry));
});
