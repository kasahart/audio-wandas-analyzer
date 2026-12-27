import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { batchBundle, batchCount, batchTargets, scriptWandasRange } from '../shared/batch/batchBundle';
import { RUN_RECIPE_PY } from '../shared/batch/runRecipeScript';
import { SKIPPED_ENDS_S } from '../shared/recipe/eventExclusion';
import { datasetRows } from '../shared/dataset/datasetTable';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';

const repoRoot = path.resolve(__dirname, '..', '..');
const recipe = JSON.parse(readFileSync(path.join(repoRoot, 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8')) as RecipeDocument;

test('the bundle\'s run_recipe.py is python-backend/batch/run_recipe.py (node scripts/generate-run-recipe-script.mjs copies it)', () => {
    const source = readFileSync(path.join(repoRoot, 'python-backend', 'batch', 'run_recipe.py'), 'utf8');
    assert.equal(RUN_RECIPE_PY, source);
});

test('a recording whose channels are all targets runs whole; one with only some runs per channel, with that channel\'s Recipe', () => {
    const attributes = new Map([['/d/L1/a.wav', { sample_id: 'S1' }], ['/d/L2/b.wav', { sample_id: 'S2' }], ['/d/m.wav', { sample_id: 'S3' }]]);
    const all = datasetRows(['/d/L1/a.wav', '/d/L2/b.wav', '/d/m.wav'], '/d', attributes, new Map([['/d/L1/a.wav', 2], ['/d/L2/b.wav', 2], ['/d/m.wav', 1]]));
    // Filtered: a.wav both channels, b.wav ch 2 only, m.wav (mono).
    const rows = all.filter(row => row.filePath !== '/d/L2/b.wav' || row.ch === 2);
    assert.deepEqual(batchCount(rows), { recordings: 3, channels: 4 });
    assert.deepEqual(batchTargets({ rows, allRows: all, rootPath: '/d', idColumn: 'sample_id', recipeName: 'Standard' }), [
        { path: 'L1/a.wav', channel: null, recipe: 'Standard.recipe.json', id: 'S1' },
        { path: 'L2/b.wav', channel: 2, recipe: 'Standard.ch2.recipe.json', id: 'S2' },
        { path: 'm.wav', channel: null, recipe: 'Standard.recipe.json', id: 'S3' },
    ]);
    const { folder, files } = batchBundle({ recipe, recipeName: 'Standard', rows, allRows: all, rootPath: '/d', idColumn: 'sample_id', now: new Date(2026, 9, 26, 1, 2, 3) });
    assert.equal(folder, 'Standard_batch_20261026-010203');
    assert.deepEqual(files.map(file => file.name), ['Standard.recipe.json', 'Standard.ch2.recipe.json', 'targets.csv', 'run_recipe.py', 'README.txt']);
    assert.equal(JSON.parse(files[1].text).nodes[0].operation, 'wandas.frame.get_channel');
    assert.equal(files[2].text, '\uFEFFpath,channel,recipe,sample_id\r\nL1/a.wav,,Standard.recipe.json,S1\r\nL2/b.wav,2,Standard.ch2.recipe.json,S2\r\nm.wav,,Standard.recipe.json,S3\r\n');
    const readme = files[4].text;
    assert.ok(readme.indexOf('実行') < readme.indexOf('Run (wandas'), 'Japanese first, English under it');
    assert.match(readme, /--root "\/d"/);
});

test('the README installs only the wandas run_recipe.py accepts (#854: an open ">=" installed a newer wandas the script then refused)', () => {
    const rows = datasetRows(['/d/a.wav'], '/d', new Map(), new Map([['/d/a.wav', 1]]));
    const readme = batchBundle({ recipe, recipeName: 'Standard', rows, allRows: rows, rootPath: '/d', now: new Date(2026, 9, 26) }).files.find(file => file.name === 'README.txt')?.text ?? '';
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
    const { files } = batchBundle({ recipe, recipeName: 'Standard', rows: all, allRows: all, rootPath: '/d', idColumn: 'path', now: new Date(2026, 9, 26) });
    assert.equal(files.find(file => file.name === 'targets.csv')?.text, '\uFEFFpath,channel,recipe,id_path\r\na.wav,,Standard.recipe.json,/archive/a_original.wav\r\n');
});

test('a Recipe that compares two channels of a recording runs on whole recordings: one Recipe, no channel targets', () => {
    const all = datasetRows(['/d/a.wav', '/d/b.wav'], '/d', new Map(), new Map([['/d/a.wav', 2], ['/d/b.wav', 2]]));
    const nodes = (recipe as unknown as { nodes: Array<{ id: string }> }).nodes;
    const cross = { ...recipe, nodes: [...nodes, { id: 'node-9', operation: 'wandas.audio.coherence', version: 2, inputs: [nodes.at(-1)!.id], params: { $type: 'map', entries: [] } }], output: 'node-9' } as unknown as RecipeDocument;
    // a.wav's ch 2 and both of b.wav's channels.
    const rows = all.filter(row => row.filePath !== '/d/a.wav' || row.ch === 2);
    const { files } = batchBundle({ recipe: cross, recipeName: 'Pair', rows, allRows: all, rootPath: '/d', idColumn: '', now: new Date(2026, 9, 26) });
    assert.deepEqual(files.map(file => file.name), ['Pair.recipe.json', 'targets.csv', 'run_recipe.py', 'README.txt']);
    assert.equal(files[1].text, '\uFEFFpath,channel,recipe\r\na.wav,,Pair.recipe.json\r\nb.wav,,Pair.recipe.json\r\n');
});

test('the README says that the Recipe uses the ends of a recording which the plots leave out (R1)', () => {
    const rows = datasetRows(['/d/a.wav'], '/d', new Map(), new Map([['/d/a.wav', 1]]));
    const readme = batchBundle({ recipe, recipeName: 'Standard', rows, allRows: rows, rootPath: '/d', now: new Date(2026, 9, 26) }).files.find(file => file.name === 'README.txt')?.text ?? '';
    for (const said of [`始めと終わりの ${SKIPPED_ENDS_S} 秒を使わない`, `leave out the first and last ${SKIPPED_ENDS_S} s`]) assert.ok(readme.includes(said), `Rule: a Recipe handed over says what it computes otherwise than the plots (see docs/display-rules.md R1). Missing: ${said}. Fix: readme() in batchBundle.ts.`);
});
