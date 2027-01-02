import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { TIME_SLICE } from '../shared/recipe/recipeSteps';
import { createRecipeFiles, type RecipeFilesDeps } from '../webview/runtime/compare/recipeFiles';
import { tracksForRecipe } from '../webview/runtime/tracks/trackExports';

const strings = getStrings('en');
const entry = readFileSync(path.resolve(__dirname, '..', '..', 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8');

/** The bundled entry chain with its time slice from `start` to `end`. */
function sliced(start: number, end: number): string {
    const recipe = JSON.parse(entry) as { nodes: Array<{ operation: string; params: { entries: unknown[] } }> };
    recipe.nodes.find(node => node.operation === TIME_SLICE)!.params.entries = [['start', start], ['end', end]];
    return JSON.stringify(recipe);
}

function mount(extra: Partial<RecipeFilesDeps> = {}) {
    const posted: unknown[] = [], statuses: string[] = [], used: unknown[] = [], order: string[] = [];
    const files = createRecipeFiles({
        document: new JSDOM('').window.document, strings, messaging: { post: message => { posted.push(message); } }, taskStatus: (text, state) => { statuses.push(`${state}: ${text}`); },
        shownRecordings: () => [], timeline: () => ({ startSec: 0, spanSec: 2, empty: false }), pair: () => null, bandsPerOctave: () => 0,
        showComparison: () => { order.push('show'); }, use: (_recipe, said, region, name) => { order.push('use'); used.push({ said, region, name }); },
        ...extra,
    });
    return { files, posted, statuses, used, order };
}

test('a Recipe file opens into the comparison under its name, its range as the region', () => {
    const { files, statuses, used, order } = mount();
    files.read('mine.recipe.json', sliced(0.5, 1.5));
    assert.deepEqual(order, ['show', 'use'], 'the comparison is on screen first');
    const [{ region, name }] = used as Array<{ region: unknown; name: string }>;
    assert.deepEqual([region, name], [{ start: 0.5, end: 1.5 }, 'mine']);
    assert.ok(statuses[0].startsWith('done: '));
});

test('a file that is no Recipe, or whose range no recording reaches, changes nothing and says why', () => {
    const { files, statuses, used } = mount();
    files.read('notes.json', 'not json');
    files.read('late.recipe.json', sliced(5, 6));
    assert.deepEqual(statuses, [`failed: ${strings.recipeOpenNotRecipe.replace('{name}', 'notes.json')}`, `failed: ${strings.typedOutside.replace('{end}', '2.00 s')}`]);
    assert.equal(used.length, 0);
});

test('the Recipe saved is for the lowest sample rate shown; a pair\'s names both channels', () => {
    const spectrum = mount({ shownRecordings: () => [{ filePath: '/a.wav', sampleRateHz: 48000 }, { filePath: '/b.wav', sampleRateHz: 16000 }], bandsPerOctave: () => 3 });
    spectrum.files.save();
    assert.deepEqual(spectrum.posted, [{ type: 'save-recipe', filePath: '/b.wav', bandsPerOctave: 3 }]);
    const source = (filePath: string, channelIndex: number) => ({ filePath, channelIndex }) as NonNullable<ReturnType<RecipeFilesDeps['pair']>>['reference'];
    const pair = mount({ pair: () => ({ reference: source('/a.wav', 0), responses: [source('/a.wav', 1)] }) });
    pair.files.save();
    assert.deepEqual(pair.posted, [{ type: 'save-recipe', filePath: '/a.wav', referenceChannel: 0, responses: [{ filePath: '/a.wav', channelIndex: 1 }] }]);
    const none = mount();
    none.files.save();
    assert.deepEqual(none.posted, [{ type: 'show-info', message: strings.recipeSaveNoData }]);
});

test('the recording shown for a look decides nothing of the Recipe saved, nor does a hidden track or one not read (#1589)', () => {
    const track = (filePath: string, sampleRateHz: number, more: { hidden?: boolean; error?: string } = {}) => ({ runtime: { hidden: !!more.hidden }, result: { filePath, sampleRateHz, error: more.error } });
    const tracks = [track('/a.wav', 48000), track('/look.wav', 8000), track('/hidden.wav', 8000, { hidden: true }), track('/bad.wav', 0, { error: 'no' })];
    const store = { activeIds: () => tracks.map((_, index) => index), isPassing: (id: number) => id === 1, require: (id: number) => tracks[id] } as unknown as Parameters<typeof tracksForRecipe>[0];
    const saved = mount({ shownRecordings: () => tracksForRecipe(store) });
    saved.files.save();
    assert.deepEqual(saved.posted, [{ type: 'save-recipe', filePath: '/a.wav' }], 'Rule: the temporary recording is in no export (docs/design-spec.md D11). Fix: tracksForRecipe in src/webview/runtime/tracks/trackExports.ts');
});
