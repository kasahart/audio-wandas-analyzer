import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { batchBundle } from '../shared/batch/batchBundle';
import { datasetRows } from '../shared/dataset/datasetTable';
import { catalogOperation } from '../shared/recipe/recipeCatalog';
import { openedRecipe } from '../shared/recipe/recipeOpen';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';
import { recipeChain, recipeSteps, withBypass, withStep, withoutSteps } from '../shared/recipe/recipeSteps';
import { settledStep, settlesBeforeSlice, SETTLING_S, withoutSettledStart, withSettledStart } from '../shared/recipe/settledStart';
import { brokenText } from '../webview/figure/figure';
import { compareOverlay } from '../webview/charts/compareOverlay';
import { reportRecipe } from '../webview/runtime/compare/compareReport';
import { stageSpec } from '../webview/runtime/compare/trackStageModel';
import { testPython } from './helpers/python';

const repoRoot = path.resolve(__dirname, '..', '..');
const entry = JSON.parse(readFileSync(path.join(repoRoot, 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as RecipeDocument;
const SHARPNESS = catalogOperation('wandas.audio.sharpness_din')!;
/** The entry chain with a sharpness in the average spectrum's place, or (`after` null) before the time slice. */
const sharpened = (after: string | null = 'node-1'): { recipe: RecipeDocument; id: string } => withStep(withoutSteps(entry, ['node-2']), after, SHARPNESS);
const operations = (recipe: RecipeDocument): string[] => recipeChain(recipe).map(node => node.operation.split('.').pop()!);
const RULE = 'Rule: a sharpness leaves out its first 0.3 s, on screen and in the file alike (see docs/display-rules.md R1). Fix: src/shared/recipe/settledStart.ts';

test('a sharpness runs and is written with wandas\' trim of its start, which has the step\'s own id; other Recipes are as they were (R1)', () => {
    const { recipe, id } = sharpened();
    const run = stageSpec({ recipe, runRecipe: recipe }, null, id).message.recipe!;
    assert.deepEqual(operations(run), ['highpass_filter', 'time_slice', 'sharpness_din', 'trim'], RULE);
    const [calculation, trim] = recipeChain(run).slice(-2);
    assert.deepEqual([trim.id, run.output, recipeSteps(run).at(-1)!.params.start], [id, id, SETTLING_S], RULE);
    assert.equal(settledStep(calculation.id), id, 'a failure of the calculation is the step\'s own');
    assert.equal(settledStep(id), id);
    const channel = stageSpec({ recipe, runRecipe: recipe }, null, id, 2).message.recipe!;
    assert.deepEqual(operations(channel), ['get_channel', ...operations(run)], RULE);
    assert.deepEqual(operations(reportRecipe(recipe, { start: 0.5, end: 1.5 })), operations(run), RULE);
    const rows = datasetRows(['/d/a.wav'], '/d', new Map(), new Map([['/d/a.wav', 1]]));
    const batch = (of: RecipeDocument) => batchBundle({ recipe: of, recipeName: 'S', rows, allRows: rows, rootPath: '/d', now: new Date(2026, 9, 26), calibrations: () => [] }).files;
    assert.deepEqual(operations(JSON.parse(batch(recipe)[0].text) as RecipeDocument), operations(run), RULE);
    const readme = batch(recipe).at(-1)!.text;
    for (const said of [`始めの ${SETTLING_S} 秒`, `first ${SETTLING_S} s`]) assert.ok(readme.includes(said), RULE);
    assert.ok(!batch(entry).at(-1)!.text.includes('trim'), 'a Recipe without a sharpness says nothing of it');
    assert.equal(withSettledStart(entry), entry);
    const loudness = withStep(withoutSteps(entry, ['node-2']), 'node-1', catalogOperation('wandas.audio.loudness_zwtv')!).recipe;
    assert.equal(withSettledStart(loudness), loudness, 'Rule: a loudness over time keeps its start, which only rises from 0 (see docs/display-rules.md R1). Fix: src/shared/recipe/settledStart.ts');
});

test('a Recipe written with its start trimmed opens as the one step, so written again it is the same file (R1)', () => {
    const { recipe } = sharpened();
    const written = reportRecipe(recipe, null);
    const opened = openedRecipe(written);
    assert.ok('recipe' in opened);
    assert.deepEqual(operations(opened.recipe), operations(recipe), RULE);
    assert.deepEqual(reportRecipe(opened.recipe, null), written, RULE);
    // A trim the user has of its own is another: another start, an end, set aside, or not right after the sharpness.
    const trimmed = (params: Array<[string, unknown]>): RecipeDocument => {
        const settled = withSettledStart(recipe);
        return { ...settled, nodes: recipeChain(settled).map(node => (node.id === settled.output ? { ...node, params: { $type: 'map', entries: params } } : node)) };
    };
    for (const own of [trimmed([['start', 0.5]]), trimmed([['end', 1], ['start', SETTLING_S]]), withBypass(withSettledStart(recipe), recipe.output as string, true)]) assert.equal(withoutSettledStart(own), own);
    const twice = withSettledStart(withSettledStart(recipe));
    assert.deepEqual(operations(withoutSettledStart(twice)).slice(-2), ['sharpness_din', 'trim'], 'one start is taken back, not two');
});

test('after a sharpness the written region is of the recording\'s own times, and wandas loads the Recipe', (t) => {
    const { recipe } = sharpened(null);
    assert.equal(settlesBeforeSlice(recipe), true);
    assert.equal(settlesBeforeSlice(sharpened().recipe), false);
    const written = reportRecipe(recipe, { start: 0.5, end: 1.5 });
    assert.deepEqual(recipeSteps(written).find(step => step.name === 'time_slice')!.params, { end: 1.5, reference: 'source', start: 0.5 });
    const python = testPython();
    if (!python) { t.skip('no Python'); return; }
    const run = spawnSync(python.command, [...python.args, '-c', 'import json,sys; from wandas.pipeline import RecipePlan; print(len(RecipePlan.from_dict(json.load(sys.stdin)).to_dict()["nodes"]))'], { input: JSON.stringify(written), encoding: 'utf8' });
    if (/No module named 'wandas'/.test(run.stderr)) { t.skip('wandas is not installed'); return; }
    assert.equal(run.status, 0, run.stderr);
    assert.equal(run.stdout.trim(), String(recipeChain(written).length));
});

test('every lane of lines shades the start left out, the Δ\'s too, so their times stay one under the other', () => {
    const inputs = { others: [], base: ['a'], compare: ['b'], delta: true, keys: [] };
    assert.deepEqual(compareOverlay({ ...inputs, settling: SETTLING_S }).lanes.map(lane => lane.settling), [SETTLING_S, SETTLING_S]);
    assert.ok(compareOverlay(inputs).lanes.every(lane => !('settling' in lane)));
    assert.ok(compareOverlay({ ...inputs, signals: true, settling: SETTLING_S }).lanes.every(lane => !('settling' in lane)), 'a sound leaves nothing out');
});

test('the words in a shaded stretch are broken between words, and between any two Japanese characters', () => {
    const measure = (text: string): number => text.length * 10;
    assert.deepEqual(brokenText('First 0.3 s left out', 110, measure), ['First 0.3 s', 'left out']);
    assert.deepEqual(brokenText('始めの 0.3 秒は除く', 60, measure), ['始めの', '0.3 秒は', '除く']);
    assert.deepEqual(brokenText('', 60, measure), []);
});
