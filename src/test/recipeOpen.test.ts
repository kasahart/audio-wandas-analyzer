import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { withBaseInput, withChannel } from '../shared/recipe/channelSelection';
import { openedRecipe } from '../shared/recipe/recipeOpen';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';
import { BYPASS_KEY, bypassedSteps, recipeChain, recipeNodes, slotReferenced, TIME_SLICE } from '../shared/recipe/recipeSteps';

const bundled = (name: string) => JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', 'python-backend', 'recipes', name), 'utf8')) as RecipeDocument;
/** The chain Compare started with up to version 0.5.0 (a high-pass, the region, the average spectrum), as people have it saved. */
const filtered = () => JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as RecipeDocument;
const opened = (value: unknown): RecipeDocument => {
    const result = openedRecipe(value);
    assert.ok('recipe' in result, JSON.stringify(result));
    return result.recipe;
};

test('a one-input chain opens as it is, measured on each recording\'s region from its first step when it has no time slice', () => {
    const entry = bundled('entry-scan.recipe.json');
    assert.equal(opened(entry), entry);
    for (const name of ['octave.recipe.json', 'filter-welch.recipe.json', 'loudness.recipe.json']) {
        const recipe = bundled(name);
        const chain = recipeChain(opened(recipe));
        assert.equal(chain[0].operation, 'wandas.frame.time_slice', name);
        assert.deepEqual(chain[0].inputs, ['input-0'], name);
        assert.deepEqual(chain.slice(1).map(node => node.operation), recipeChain(recipe).map(node => node.operation), name);
        assert.equal(opened(recipe).output, recipe.output, name);
    }
});

for (const [name, operation] of [['transfer-function.recipe.json', 'wandas.audio.transfer_function'], ['coherence.recipe.json', 'wandas.audio.coherence']] as const) {
    test(`${name}: the reference and response inputs open as one chain whose ${operation.split('.').pop()} pairs with the base slot`, () => {
        const recipe = opened(bundled(name));
        assert.deepEqual(recipe.inputs.map(input => input.id), ['input-0']);
        const chain = recipeChain(recipe);
        assert.deepEqual(chain.map(node => node.operation), ['wandas.frame.time_slice', 'wandas.frame.get_channel', operation]);
        assert.deepEqual(chain[0].inputs, ['input-0']);
        assert.equal(recipe.output, chain[2].id);
        assert.deepEqual(slotReferenced(recipe), [chain[2].id]);
        assert.equal(recipeNodes(recipe).length, 3);
    });
}

test('a transfer function saved from the app (each channel resampled, its pair picked as a row) opens as one chain on the base slot', () => {
    const saved = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', 'src', 'test', 'fixtures', 'savedTransfer.recipe.json'), 'utf8')) as RecipeDocument;
    const recipe = opened(saved);
    const chain = recipeChain(recipe);
    assert.deepEqual(chain.map(node => node.operation), ['wandas.frame.time_slice', 'wandas.frame.get_channel', 'wandas.audio.resampling', 'wandas.audio.transfer_function']);
    assert.equal(recipe.output, chain[3].id);
    assert.deepEqual(slotReferenced(recipe), [chain[3].id]);
});

test('a chain with a step on the base slot, saved from the step bar, opens as the chain it was', () => {
    const rule = 'Rule: a Recipe that Save this recipe… writes opens again as its chain (#1150). Fix: withoutBaseInput in src/shared/recipe/channelSelection.ts, with withBaseInput';
    for (const entry of [filtered(), bundled('entry-scan.recipe.json')]) for (const operation of ['wandas.audio.coherence', 'wandas.audio.transfer_function', 'wandas.audio.csd']) {
        // (highpass →) region → the step, the step on the base slot.
        const end = String(entry.output), first = recipeChain(entry)[0];
        const nodes = recipeNodes(entry).map(node => (node.id === end ? { ...node, operation, version: 2, params: { $type: 'map' as const, entries: [] } }
            : node.operation === TIME_SLICE ? { ...node, params: { $type: 'map' as const, entries: [['end', 1.5], ['start', 0.5]] as Array<[string, unknown]> } } : node));
        const chain: RecipeDocument = { ...entry, nodes, output: end };
        const ch2 = withChannel(chain, 2, true), ch1 = withChannel(chain, 1, true);
        for (const [of, base] of [[chain, null], [chain, 1], [ch1, 1], [ch1, null], [ch2, 2]] as Array<[RecipeDocument, number | null]>) {
            const result = openedRecipe(JSON.parse(JSON.stringify(withBaseInput(of, end, { channel: base }))));
            assert.ok('recipe' in result, `${JSON.stringify(result)} ${operation} base ch ${base}. ${rule}`);
            assert.deepEqual(result.range, { start: 0.5, end: 1.5 }, rule);
            assert.deepEqual(recipeChain(result.recipe).map(node => [node.id, node.operation]), recipeChain(of).map(node => [node.id, node.operation]), rule);
            assert.deepEqual([slotReferenced(result.recipe), result.recipe.inputs, result.recipe.output], [[end], of.inputs, end], rule);
        }
        // Different channels on the two sides: one chain would take the same one of both, so it says that it cannot.
        for (const [of, base] of [[ch2, 1], [ch2, null], [chain, 2]] as Array<[RecipeDocument, number | null]>) {
            assert.deepEqual(openedRecipe(withBaseInput(of, end, { channel: base })), { reason: 'pair' });
        }
        // A side changed by hand is another analysis.
        const file = withBaseInput(chain, end);
        assert.deepEqual(openedRecipe({ ...file, nodes: recipeNodes(file).map(node => (node.id === `${first.id}-base` ? { ...node, params: { $type: 'map', entries: first.operation === TIME_SLICE ? [['end', 1.4], ['start', 0.5]] : [['cutoff', 99]] } } : node)) }), { reason: 'pair' });
        assert.deepEqual(openedRecipe({ ...file, nodes: recipeNodes(file).map(node => (node.id === `${first.id}-base` ? { ...node, version: 99 } : node)) }), { reason: 'pair' }, 'another version of an operation is another calculation');
    }
});

test('a chain that ends with a trigger\'s events, saved from the step bar, opens as the chain it was', () => {
    const entry = bundled('entry-scan.recipe.json');
    const chain: RecipeDocument = { ...entry, nodes: recipeNodes(entry).map(node => (node.id === entry.output ? { ...node, operation: 'wandas.audio.trigger', params: { $type: 'map' as const, entries: [] } } : node)) };
    assert.deepEqual(openedRecipe(JSON.parse(JSON.stringify(chain))), { recipe: chain, range: null }, 'Rule: stepsSavedEvents says that such a file opens again (#1150). Fix: recipeOpen.ts');
});

test('what cannot be one chain on each recording says why', () => {
    assert.deepEqual(openedRecipe({ hello: 1 }), { reason: 'not-recipe' });
    const three = bundled('coherence.recipe.json');
    assert.deepEqual(openedRecipe({ ...three, inputs: [...three.inputs, { id: 'input-2', name: 'more', kind: 'frame' }] }), { reason: 'inputs' });
    // Two inputs that are not paired for a cross-channel step (here: joined, then a spectrum).
    const joined = bundled('coherence.recipe.json');
    const nodes = recipeNodes(joined).slice(0, 3).concat([{ id: 'node-3', operation: 'wandas.audio.welch', version: 1, inputs: ['node-2'], params: { $type: 'map', entries: [] } }]);
    assert.deepEqual(openedRecipe({ ...joined, nodes, output: 'node-3' }), { reason: 'pair' });
    // A reference and a response on different channels: each compared recording runs the base side's chain, so it cannot open.
    const transfer = bundled('transfer-function.recipe.json');
    const otherChannel = recipeNodes(transfer).map(node => node.id === 'node-1' ? { ...node, params: { $type: 'map', entries: [['channel_idx', 1]] } } : node);
    assert.deepEqual(openedRecipe({ ...transfer, nodes: otherChannel }), { reason: 'pair' });
    // The reference over the response: the base slot gives the other direction, so it cannot open.
    const reversed = recipeNodes(transfer).map(node => node.operation === 'wandas.frame.select_pair' ? { ...node, params: { $type: 'map', entries: [['input', 1], ['output', 0]] } } : node);
    assert.deepEqual(openedRecipe({ ...transfer, nodes: reversed }), { reason: 'pair' });
    // Two channels on each side: the comparison pairs one channel of each recording, so it cannot open.
    const both = recipeNodes(transfer).map(node => node.operation === 'wandas.frame.get_channel' ? { ...node, params: { $type: 'map', entries: [['channel_idx', { $type: 'list', items: [0, 1] }]] } } : node);
    assert.deepEqual(openedRecipe({ ...transfer, nodes: both }), { reason: 'pair' });
    // An input named as the slice would be: the slice gets another id, so no loop.
    const named = bundled('octave.recipe.json');
    const renamed = JSON.parse(JSON.stringify(named).replaceAll('"input-0"', '"node-region"')) as RecipeDocument;
    const chain = recipeChain(opened(renamed));
    assert.deepEqual(chain[0].inputs, ['node-region']);
    assert.notEqual(chain[0].id, 'node-region');
    // A node that is its own input: not a chain (and opening it must not hang).
    const loop = bundled('entry-scan.recipe.json');
    const looped = recipeNodes(loop).map(node => node.id === 'node-0' ? { ...node, inputs: ['node-0'] } : node);
    assert.deepEqual(openedRecipe({ ...loop, nodes: looped }), { reason: 'not-chain' });
    // One input, but a node off the chain.
    const entry = bundled('entry-scan.recipe.json');
    const extra = { id: 'node-x', operation: 'wandas.audio.welch', version: 1, inputs: ['input-0'], params: { $type: 'map', entries: [] } };
    assert.deepEqual(openedRecipe({ ...entry, nodes: [...recipeNodes(entry), extra] }), { reason: 'not-chain' });
});

test('the range the time slice cuts out is given for the app\'s one region, and does not stay in the chain', () => {
    const entry = bundled('entry-scan.recipe.json');
    const cut = (entries: Array<[string, unknown]>, more: object = {}) => openedRecipe({ ...entry, ...more, nodes: recipeNodes(entry).map(node => (node.operation === TIME_SLICE ? { ...node, params: { $type: 'map', entries } } : node)) });
    const slice = recipeNodes(entry).find(node => node.operation === TIME_SLICE)!;
    const python = { $type: 'number', kind: 'python-float', data: '3ff8000000000000' };
    for (const [entries, range] of [
        [[['end', 1.6], ['start', 1.2]], { start: 1.2, end: 1.6 }],
        [[['end', python], ['reference', 'source'], ['start', 0.5]], { start: 0.5, end: 1.5 }],
        [[['end', '1min30s'], ['start', '500ms']], { start: 0.5, end: 90 }],
        [[['end', null], ['start', 1]], { start: 1, end: null }],
        [[['end', 2]], { start: null, end: 2 }],
        // Nothing cut out, or nothing left.
        [[['end', null], ['start', 0]], null],
        [[['end', 1], ['start', 1]], null],
    ] as Array<[Array<[string, unknown]>, unknown]>) {
        const result = cut(entries);
        assert.ok('recipe' in result);
        assert.deepEqual(result.range, range, JSON.stringify(entries));
        assert.deepEqual(result.recipe, entry, 'the chain is as with a slice on the whole recording');
    }
    // Set aside in the file: it cuts nothing out, and is in place for the region.
    const aside = cut([['end', 1.6], ['start', 1.2]], { [BYPASS_KEY]: [slice.id] });
    assert.ok('recipe' in aside);
    assert.equal(aside.range, null);
    assert.deepEqual(bypassedSteps(aside.recipe), []);
});

test('a chain cut in two places does not open: the app has one region', () => {
    const entry = bundled('entry-scan.recipe.json');
    const nodes = recipeNodes(entry), slice = nodes.find(node => node.operation === TIME_SLICE)!;
    const second = { ...slice, id: 'node-9', inputs: [slice.id] };
    const twice = nodes.flatMap(node => (node === slice ? [slice, second] : [{ ...node, inputs: node.inputs.map(id => (id === slice.id ? second.id : id)) }]));
    assert.deepEqual(openedRecipe({ ...entry, nodes: twice }), { reason: 'regions' });
});
