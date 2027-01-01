import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { batchBundle, batchCount, batchTargets, scriptExtras, scriptWandasRange } from '../shared/batch/batchBundle';
import { CSV_SOURCE_PY, RECOMPUTE_PY, RUN_RECIPE_PY } from '../shared/batch/runRecipeScript';
import { SKIPPED_ENDS_S } from '../shared/recipe/eventExclusion';
import { datasetRows } from '../shared/dataset/datasetTable';
import type { AppliedCalibration } from '../shared/analysis/calibrationModel';
import { csvRecords } from '../shared/utils/csv';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';

const repoRoot = path.resolve(__dirname, '..', '..');
const recipe = JSON.parse(readFileSync(path.join(repoRoot, 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8')) as RecipeDocument;

test('the bundle\'s run_recipe.py is python-backend/batch/run_recipe.py (node scripts/generate-run-recipe-script.mjs copies it)', () => {
    const source = readFileSync(path.join(repoRoot, 'python-backend', 'batch', 'run_recipe.py'), 'utf8');
    assert.equal(RUN_RECIPE_PY, source);
    assert.equal(RECOMPUTE_PY, readFileSync(path.join(repoRoot, 'python-backend', 'batch', 'recompute.py'), 'utf8'));
    assert.equal(CSV_SOURCE_PY, readFileSync(path.join(repoRoot, 'python-backend', 'services', 'csv_source.py'), 'utf8'));
});

test('a recording whose channels are all targets runs whole; one with only some runs per channel, with that channel\'s Recipe', () => {
    const attributes = new Map([['/d/L1/a.wav', { sample_id: 'S1' }], ['/d/L2/b.wav', { sample_id: 'S2' }], ['/d/m.wav', { sample_id: 'S3' }]]);
    const all = datasetRows(['/d/L1/a.wav', '/d/L2/b.wav', '/d/m.wav'], '/d', attributes, new Map([['/d/L1/a.wav', 2], ['/d/L2/b.wav', 2], ['/d/m.wav', 1]]));
    // Filtered: a.wav both channels, b.wav ch 2 only, m.wav (mono).
    const rows = all.filter(row => row.filePath !== '/d/L2/b.wav' || row.ch === 2);
    assert.deepEqual(batchCount(rows), { recordings: 3, channels: 4 });
    assert.deepEqual(batchTargets({ rows, allRows: all, rootPath: '/d', idColumn: 'sample_id', recipeName: 'Standard' }), [
        { filePath: '/d/L1/a.wav', path: 'L1/a.wav', channel: null, recipe: 'Standard.recipe.json', id: 'S1' },
        { filePath: '/d/L2/b.wav', path: 'L2/b.wav', channel: 2, recipe: 'Standard.ch2.recipe.json', id: 'S2' },
        { filePath: '/d/m.wav', path: 'm.wav', channel: null, recipe: 'Standard.recipe.json', id: 'S3' },
    ]);
    const { folder, files } = batchBundle({ recipe, recipeName: 'Standard', rows, allRows: all, rootPath: '/d', idColumn: 'sample_id', now: new Date(2026, 9, 26, 1, 2, 3), calibrations: () => [] });
    assert.equal(folder, 'Standard_batch_20261026-010203');
    assert.deepEqual(files.map(file => file.name), ['Standard.recipe.json', 'Standard.ch2.recipe.json', 'targets.csv', 'run_recipe.py', 'csv_source.py', 'README.txt']);
    assert.equal(JSON.parse(files[1].text).nodes[0].operation, 'wandas.frame.get_channel');
    assert.equal(files[2].text, '\uFEFFpath,channel,recipe,factor,unit,reference,content_id,sample_id\r\nL1/a.wav,,Standard.recipe.json,,,,,S1\r\nL2/b.wav,2,Standard.ch2.recipe.json,,,,,S2\r\nm.wav,,Standard.recipe.json,,,,,S3\r\n');
    const readme = files[5].text;
    assert.ok(readme.indexOf('実行') < readme.indexOf('Run (wandas'), 'Japanese first, English under it');
    assert.match(readme, /--root "\/d"/);
});

test('the README installs only the wandas run_recipe.py accepts (#854: an open ">=" installed a newer wandas the script then refused)', () => {
    const rows = datasetRows(['/d/a.wav'], '/d', new Map(), new Map([['/d/a.wav', 1]]));
    const readme = batchBundle({ recipe, recipeName: 'Standard', rows, allRows: rows, rootPath: '/d', now: new Date(2026, 9, 26), calibrations: () => [] }).files.find(file => file.name === 'README.txt')?.text ?? '';
    const { from, before } = scriptWandasRange();
    // The range as run_recipe.py checks it: REQUIRES_WANDAS <= wandas.__version__ < BEFORE_WANDAS.
    assert.match(RUN_RECIPE_PY, new RegExp(`REQUIRES_WANDAS = \\(${from.split('.').join(', ')}\\)`));
    assert.match(RUN_RECIPE_PY, new RegExp(`BEFORE_WANDAS = \\(${before.split('.').join(', ')}\\)`));
    const installs = readme.match(/pip install[^\n]*/g) ?? [];
    assert.ok(installs.length > 0, 'the README says how to install wandas');
    for (const line of installs) {
        assert.ok(line.includes(`"wandas[io]>=${from},<${before}"`),
            `Rule: the README's install line names the range run_recipe.py accepts (>=${from},<${before}). Found: ${line}. Fix: build it from scriptWandasRange() in batchBundle.ts.`);
    }
    assert.throws(() => scriptWandasRange('print(1)\n'), /REQUIRES_WANDAS/);
});

test('a CSV id column called path, channel or recipe is written as id_<name>, so it does not hide the column run_recipe.py reads', () => {
    const attributes = new Map([['/d/a.wav', { path: '/archive/a_original.wav' }]]);
    const all = datasetRows(['/d/a.wav'], '/d', attributes, new Map([['/d/a.wav', 1]]));
    const { files } = batchBundle({ recipe, recipeName: 'Standard', rows: all, allRows: all, rootPath: '/d', idColumn: 'path', now: new Date(2026, 9, 26), calibrations: () => [] });
    assert.equal(files.find(file => file.name === 'targets.csv')?.text, '\uFEFFpath,channel,recipe,factor,unit,reference,content_id,id_path\r\na.wav,,Standard.recipe.json,,,,,/archive/a_original.wav\r\n');
});

test('a Recipe that compares two channels of a recording runs on whole recordings: one Recipe, no channel targets', () => {
    const all = datasetRows(['/d/a.wav', '/d/b.wav'], '/d', new Map(), new Map([['/d/a.wav', 2], ['/d/b.wav', 2]]));
    const nodes = (recipe as unknown as { nodes: Array<{ id: string }> }).nodes;
    const cross = { ...recipe, nodes: [...nodes, { id: 'node-9', operation: 'wandas.audio.coherence', version: 2, inputs: [nodes.at(-1)!.id], params: { $type: 'map', entries: [] } }], output: 'node-9' } as unknown as RecipeDocument;
    // a.wav's ch 2 and both of b.wav's channels.
    const rows = all.filter(row => row.filePath !== '/d/a.wav' || row.ch === 2);
    const { files } = batchBundle({ recipe: cross, recipeName: 'Pair', rows, allRows: all, rootPath: '/d', idColumn: '', now: new Date(2026, 9, 26), calibrations: () => [] });
    assert.deepEqual(files.map(file => file.name), ['Pair.recipe.json', 'targets.csv', 'run_recipe.py', 'csv_source.py', 'README.txt']);
    assert.equal(files[1].text, '\uFEFFpath,channel,recipe,factor,unit,reference,content_id\r\na.wav,,Pair.recipe.json,,,,\r\nb.wav,,Pair.recipe.json,,,,\r\n');
});

test('the README says that the Recipe uses the ends of a recording which the plots leave out (R1)', () => {
    const rows = datasetRows(['/d/a.wav'], '/d', new Map(), new Map([['/d/a.wav', 1]]));
    const readme = batchBundle({ recipe, recipeName: 'Standard', rows, allRows: rows, rootPath: '/d', now: new Date(2026, 9, 26), calibrations: () => [] }).files.find(file => file.name === 'README.txt')?.text ?? '';
    for (const said of [`始めと終わりの ${SKIPPED_ENDS_S} 秒を使わない`, `leave out the first and last ${SKIPPED_ENDS_S} s`]) assert.ok(readme.includes(said), `Rule: a Recipe handed over says what it computes otherwise than the plots (see docs/display-rules.md R1). Missing: ${said}. Fix: readme() in batchBundle.ts.`);
});

test('the bundle hands on each recording\'s calibration, and names those that have none (#1290)', () => {
    const files = ['/d/both.wav', '/d/one.wav', '/d/ch2.wav', '/d/plain.wav', '/d/own.wdf', '/d/late.wav'];
    const all = datasetRows(files, '/d', new Map(), new Map([[files[0], 2], [files[1], 2], [files[2], 2], [files[3], 1], [files[4], 1], [files[5], 1]]));
    const pascal = (channelIndex: number, factor: number): AppliedCalibration => ({ channelIndex, source: 'manual', factor, unit: 'Pa', referenceValue: 2e-5 });
    const known: Record<string, AppliedCalibration[]> = {
        '/d/both.wav': [pascal(0, 0.1), { ...pascal(1, 12.345678901234567), unit: 'V;rms', referenceValue: 1e-6, sourceContentId: 'sha256:ab' }], '/d/one.wav': [pascal(1, 10)], '/d/ch2.wav': [pascal(0, 3), pascal(1, 10)], '/d/plain.wav': [],
        // Its own calibration comes with the file: given again, the factor would count twice.
        '/d/own.wdf': [{ ...pascal(0, 20), source: 'embedded' }],
    };
    const rows = all.filter(row => row.filePath !== '/d/ch2.wav' || row.ch === 2);
    const written = batchBundle({ recipe, recipeName: 'Standard', rows, allRows: all, rootPath: '/d', now: new Date(2026, 9, 26), calibrations: path => known[path] }).files;
    const text = (name: string): string => written.find(file => file.name === name)?.text ?? '';
    assert.deepEqual(csvRecords(text('targets.csv')), [
        ['path', 'channel', 'recipe', 'factor', 'unit', 'reference', 'content_id'],
        ['both.wav', '', 'Standard.recipe.json', '0.1;12.345678901234567', 'Pa;"V;rms"', '0.00002;0.000001', ';sha256:ab'],
        ['one.wav', '', 'Standard.recipe.json', ';10', ';Pa', ';0.00002', ';'],
        ['ch2.wav', '2', 'Standard.ch2.recipe.json', '10', 'Pa', '0.00002', ''],
        ['plain.wav', '', 'Standard.recipe.json', '', '', '', ''],
        ['own.wdf', '', 'Standard.recipe.json', '', '', '', ''],
        ['late.wav', '', 'Standard.recipe.json', '', '', '', ''],
    ], 'Rule: a bundle holds the calibration the app\'s numbers are of (#1290). Fix: calibrationCells() in batchBundle.ts.');
    const readme = text('README.txt');
    for (const said of ['次の 2 件は、校正していません', 'Uncalibrated (2)', 'not read yet when this was exported (1)', '次の 1 件は、書き出したときに校正をまだ読めていませんでした', '\n    one.wav ch1\n    plain.wav\n', '\n    late.wav\n']) {
        assert.ok(readme.includes(said), `Rule: the README names the recordings that run uncalibrated (#1290). Missing: ${said}. Fix: uncalibratedOf() and readme() in batchBundle.ts.`);
    }
    assert.ok(!readme.includes('own.wdf') && !readme.includes('both.wav') && !readme.includes('ch2.wav'), readme);
});

test('a README names the first 20 uncalibrated recordings and counts the rest', () => {
    const files = Array.from({ length: 23 }, (_, index) => `/d/${index}.wav`);
    const all = datasetRows(files, '/d', new Map(), new Map(files.map(file => [file, 1])));
    const readme = batchBundle({ recipe, recipeName: 'Standard', rows: all, allRows: all, rootPath: '/d', now: new Date(2026, 9, 26), calibrations: () => [] }).files.at(-1)!.text;
    assert.ok(readme.includes('次の 23 件') && readme.includes('19.wav\n    ほか 3 件') && readme.includes('19.wav\n    and 3 more'), readme);
});

test('the install line has the extras the Recipe\'s operations need, by the script\'s own table (#1290)', () => {
    const presets = readdirSync(path.join(repoRoot, 'python-backend', 'recipes')).filter(name => name.endsWith('.recipe.json'));
    const extras = Object.fromEntries(presets.map(name => [name.replace('.recipe.json', ''), scriptExtras(JSON.parse(readFileSync(path.join(repoRoot, 'python-backend', 'recipes', name), 'utf8')) as RecipeDocument)]));
    const needing = Object.keys(extras).filter(name => extras[name].length);
    assert.deepEqual(needing.sort(), ['loudness', 'octave', 'roughness', 'roughness-heatmap']);
    const step = (operation: string): RecipeDocument => ({ ...recipe, nodes: [{ id: 'a', operation, version: 1, inputs: ['signal'], params: {} }], output: 'a' });
    assert.deepEqual(scriptExtras(step('wandas.audio.hpss_harmonic')), ['effects']);
    assert.deepEqual(scriptExtras(step('wandas.audio.welch')), []);
    assert.throws(() => scriptExtras(recipe, 'print(1)\n'), /EXTRAS/);
});
