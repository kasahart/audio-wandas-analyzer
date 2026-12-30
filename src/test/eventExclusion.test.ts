import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { recipeChain, STEP_PARAMS, TIME_SLICE, TRIGGER, withBypass, withoutBypassed, withoutSteps, withParam, withStep } from '../shared/recipe/recipeSteps';
import { catalogOperation } from '../shared/recipe/recipeCatalog';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';
import { dropNode, EXCLUDED_KEY, eventCondition, eventsInRegion, eventsKey, eventsPart, excludedList, excludedOf, exclusionsLapse, leftOutElsewhere, pairedStretch, SKIPPED_ENDS_S, withDroppedEvents, withEventExcluded } from '../shared/recipe/eventExclusion';

const entry = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as RecipeDocument;
// highpass → time_slice → trigger → average: the chain the step bar builds with ＋.
const triggered = withStep(withoutSteps(entry, ['node-2']), 'node-1', catalogOperation(TRIGGER)!);
const chain = withStep(triggered.recipe, triggered.id, catalogOperation('wandas.segments.average')!).recipe;
const trigger = triggered.id;
const key = eventsKey(trigger, '/data/a.wav', 2);

test('events left out are kept per trigger, recording and channel beside the nodes, and wandas never sees the key', () => {
    let recipe = withEventExcluded(chain, key, 3, true);
    recipe = withEventExcluded(recipe, key, 1, true);
    recipe = withEventExcluded(recipe, eventsKey(trigger, '/data/b.wav', null), 0, true);
    assert.deepEqual(excludedOf(recipe, key), [1, 3]);
    assert.deepEqual(excludedOf(recipe, eventsKey(trigger, '/data/a.wav', 1)), []);
    assert.deepEqual(excludedOf(recipe, eventsKey('node-9', '/data/a.wav', 2)), []);
    // Put back, the recording's list goes; the last one put back takes the key along.
    recipe = withEventExcluded(withEventExcluded(recipe, key, 1, false), key, 3, false);
    assert.deepEqual(Object.keys(recipe[EXCLUDED_KEY] as object), [eventsKey(trigger, '/data/b.wav', null)]);
    assert.equal(EXCLUDED_KEY in withEventExcluded(recipe, eventsKey(trigger, '/data/b.wav', null), 0, false), false);
    assert.equal(EXCLUDED_KEY in withoutBypassed(withEventExcluded(chain, key, 3, true)), false);
});

test('the steps after a trigger run without its events left out: wandas.segments.drop right after that trigger', () => {
    const dropped = withDroppedEvents(chain, [{ trigger, ids: [1, 3] }]);
    assert.deepEqual(recipeChain(dropped).map(node => node.operation.split('.').pop()), ['highpass_filter', 'time_slice', 'trigger', 'drop', 'average']);
    const drop = recipeChain(dropped).find(node => node.id === dropNode(trigger))!;
    assert.deepEqual(drop.params.entries, [['event_ids', { $type: 'list', items: [1, 3] }]]);
    // Nothing left out, no such trigger, or no trigger: the Recipe as it is; a recording paired later keeps an empty drop.
    assert.equal(withDroppedEvents(chain, [{ trigger, ids: [] }]), chain);
    assert.equal(withDroppedEvents(chain, [{ trigger: 'node-0', ids: [1] }]), chain);
    assert.equal(withDroppedEvents(entry, [{ trigger, ids: [1] }]), entry);
    assert.ok(recipeChain(withDroppedEvents(chain, [{ trigger, ids: [] }], true)).some(node => node.id === dropNode(trigger)));
    // A trigger at the chain's end is the drop's input, and the drop is the output.
    assert.equal(withDroppedEvents(triggered.recipe, [{ trigger, ids: [0] }]).output, dropNode(trigger));
    // Two triggers: each one's drop goes after it.
    const second = withStep(chain, recipeChain(chain).at(-1)!.id, catalogOperation(TRIGGER)!).recipe;
    const triggers = recipeChain(second).filter(node => node.operation === TRIGGER).map(node => node.id);
    assert.equal(triggers.length, 2);
    const both = recipeChain(withDroppedEvents(second, triggers.map((id, at) => ({ trigger: id, ids: [at] }))));
    for (const id of triggers) assert.equal(both[both.findIndex(node => node.id === id) + 1].id, dropNode(id));
    // Leaving out one of the first trigger's events makes the second trigger's events others: its exclusions go.
    const later = withEventExcluded(second, eventsKey(triggers[1], '/data/a.wav', null), 0, true);
    const changed = withEventExcluded(later, eventsKey(triggers[0], '/data/b.wav', null), 2, true);
    assert.deepEqual(excludedOf(changed, eventsKey(triggers[1], '/data/a.wav', null)), []);
    assert.deepEqual(excludedOf(changed, eventsKey(triggers[0], '/data/b.wav', null)), [2]);
});

test('an event left out is left out in the part of the recording it was found in, and in no other: its number names another event there', () => {
    const FIX = 'Fix: eventsPart, eventsKey and leftOutElsewhere in src/shared/recipe/eventExclusion.ts';
    const region = { start: 0.5, end: 2.8 }, recording = { offset: 0, seconds: 4 };
    const held = (cuts: Array<{ start: number; end: number }>, at = recording): string => eventsKey(trigger, '/data/a#1@b.wav', 2, eventsPart(at, cuts));
    const out = withEventExcluded(chain, held([region]), 0, true);
    assert.deepEqual(excludedOf(out, held([region])), [0], FIX);
    // Compared with a recording that begins at 1 s, the region is cut there: its event 0 is another one. Back again, it is out.
    const cut = held([{ start: 1, end: 2.8 }]);
    assert.deepEqual(excludedOf(out, cut), [], FIX);
    assert.equal(leftOutElsewhere(out, cut), true, FIX);
    assert.equal(leftOutElsewhere(out, held([region])), false, FIX);
    // Moved in time with its region, the recording has the same part; moved alone, another.
    assert.equal(held([{ start: 1.5, end: 3.8 }], { offset: 1, seconds: 4 }), held([region]), FIX);
    assert.notEqual(held([region], { offset: 1, seconds: 4 }), held([region]), FIX);
    // Paired with one that ends sooner, only what both have; the whole recording needs no part.
    assert.equal(held([region, { start: 0, end: 2 }]), held([{ start: 0.5, end: 2 }]), FIX);
    assert.equal(held([]), eventsKey(trigger, '/data/a#1@b.wav', 2), FIX);
    assert.equal(held([{ start: -1, end: 9 }]), held([]), FIX);
    // A pair has neither what a scan skips at the ends of either recording nor what a trim took: a base moved by 50 ms
    // starts the pair 50 ms later (1.05 s, 1.10 s), though both recordings have begun where the region does.
    const pairKey = (recipe: RecipeDocument, base: number): string => held([{ start: 1, end: 2 }, ...[0, base].map(offset => pairedStretch(recipe, { offset, seconds: 4 }))]);
    assert.notEqual(pairKey(chain, 0.9), pairKey(chain, 0.95), FIX);
    assert.equal(pairKey(chain, 0.5), pairKey(chain, 0.6), 'the region starts the pair at both');
    const trim = withStep(chain, 'node-0', catalogOperation('wandas.audio.trim')!), trimmed = withParam(trim.recipe, trim.id, { name: 'start', kind: 'float' }, 0.5);
    assert.deepEqual(pairedStretch(trimmed, { offset: 0.6, seconds: 4 }), { start: 0.6 + 0.5, end: 0.6 + (4 - SKIPPED_ENDS_S) }, FIX);
    assert.notEqual(pairKey(trimmed, 0.6), pairKey(trimmed, 0.7), FIX);
    const fixed = withStep(trimmed, trim.id, catalogOperation('wandas.audio.fix_length')!), shorter = withParam(fixed.recipe, fixed.id, { name: 'duration', kind: 'float' }, 2);
    assert.deepEqual(pairedStretch(shorter, { offset: 0, seconds: 4 }), { start: 0.5, end: 2.5 }, FIX);
    // A report's list reads the key back.
    assert.deepEqual(excludedList(out), [{ trigger, path: '/data/a#1@b.wav', channel: 2, part: '0.50000-2.80000', ids: [0] }], FIX);
    // A trigger before the slice finds its events in the whole recording.
    assert.equal(eventsInRegion(chain, trigger), true);
    const first = withStep(withoutSteps(entry, ['node-2']), 'node-0', catalogOperation(TRIGGER)!);
    assert.equal(eventsInRegion(first.recipe, first.id), false);
});

test('another trigger level, another step before it, another region or the region bypassed brings the events left out back; a step after it does not', () => {
    const out = withEventExcluded(chain, key, 3, true);
    const region = { start: 0, end: 1 };
    const threshold = STEP_PARAMS[TRIGGER].find(param => param.name === 'threshold')!;
    assert.equal(exclusionsLapse(out, region, withParam(out, trigger, threshold, 0.3), region), true);
    assert.equal(exclusionsLapse(out, region, withBypass(out, 'node-0', true), region), true);
    assert.equal(exclusionsLapse(out, region, out, { start: 0, end: 2 }), true);
    const slice = recipeChain(out).find(node => node.operation === TIME_SLICE)!.id;
    const bypassed = withBypass(out, slice, true);
    assert.equal(exclusionsLapse(out, region, bypassed, region), true);
    assert.equal(exclusionsLapse(bypassed, region, withBypass(bypassed, slice, false), region), true);
    const after = recipeChain(out).at(-1)!.id;
    assert.equal(exclusionsLapse(out, region, withoutSteps(out, [after]), region), false);
    // Nothing left out: nothing comes back.
    assert.equal(exclusionsLapse(chain, region, withParam(chain, trigger, threshold, 0.3), region), false);
    assert.equal(eventCondition(entry, region), '');
});
