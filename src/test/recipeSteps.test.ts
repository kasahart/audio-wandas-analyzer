import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { addableOperations, brokenStep, endsInEvents, bypassedSteps, SELECT_PAIR, decodeParam, encodeNumber, isRecipeChain, movedStep, recipeKey, recipeNodes, recipeSteps, withBypass, withDefaults, withParam, withoutSteps, withStep, withSlotReference, slotReferenced, activeSlotReferenced, withoutBypassed, recipeChain, REFERENCE_KEY, BYPASS_KEY, STEP_PARAMS, APP_SET_PARAMS, TRIGGER, PAIRED_ON_ADD, CROSS_CHANNEL, SLOT_REFERABLE } from '../shared/recipe/recipeSteps';
import { operationGroup, operationHint } from '../shared/recipe/operationGuide';
import { catalogOperation, takes } from '../shared/recipe/recipeCatalog';
import { WANDAS_OPERATIONS } from '../shared/recipe/generated/wandasOperations';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';
import { recipeWithout, runnableRecipe, unpairedRecipe } from '../webview/runtime/steps/stepBar';

const entry = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as RecipeDocument;

test('floats are written as wandas does: big-endian IEEE 754 bytes in hex', () => {
    assert.deepEqual(encodeNumber(25.5, 'float'), { $type: 'number', kind: 'python-float', data: '4039800000000000' });
    // A non-integer for an integer parameter is kept as typed, so validation refuses it instead of rounding it.
    assert.equal(encodeNumber(2048, 'int'), 2048);
    assert.equal(decodeParam(encodeNumber(2.5, 'int')), 2.5);
    assert.equal(decodeParam({ $type: 'number', kind: 'python-float', data: '3fe0000000000000' }), 0.5);
});

test('the entry Recipe reads as its chain of steps, with the parameters the step bar may edit', () => {
    const steps = recipeSteps(entry, 16000);
    assert.deepEqual(steps.map(step => [step.name, step.invalid]), [['highpass_filter', undefined], ['time_slice', undefined], ['welch', undefined]]);
    assert.equal(steps[0].params['cutoff'], 20);
    // The analyzer's own fields first, then every other value wandas describes, in wandas' order.
    assert.deepEqual(steps[2].editable.map(param => param.name), ['n_fft', 'window', 'hop_length', 'win_length', 'average']);
});

/** The entry Recipe with `operation` added after its high-pass filter (the time signal). */
function withOperation(operation: string): { recipe: RecipeDocument; id: string } {
    const hpf = recipeSteps(entry).find(step => step.name === 'highpass_filter')!;
    return withStep(entry, hpf.id, catalogOperation(operation)!);
}

test('every parameter wandas describes is a field of its step, or is left out with why', () => {
    // A field per plain value (wandas' annotation: a number, on/off, a choice, text); left out: values that are not
    // one plain value (lists, arrays, callables, channel names or numbers), and those the app sets elsewhere.
    const silent: string[] = [];
    for (const operation of WANDAS_OPERATIONS) {
        const fields = new Set((STEP_PARAMS[operation.id] ?? []).map(param => param.name));
        for (const param of operation.params) {
            if (fields.has(param.name) || APP_SET_PARAMS[operation.id]?.[param.name]) continue;
            if (param.kind === undefined) continue;
            silent.push(`${operation.id}:${param.name}`);
        }
    }
    assert.deepEqual(silent, []);
    // An app-set parameter names why; a field is never also app-set.
    for (const [id, params] of Object.entries(APP_SET_PARAMS)) {
        for (const [name, why] of Object.entries(params)) {
            assert.ok(why.length > 10, `${id}:${name}`);
            assert.ok(!(STEP_PARAMS[id] ?? []).some(param => param.name === name), `${id}:${name}`);
        }
    }
});

test('sound_level offers its weightings and dB, each at wandas\' default', () => {
    const { recipe, id } = withOperation('wandas.audio.sound_level');
    const step = recipeSteps(recipe, 48000).find(item => item.id === id)!;
    assert.deepEqual(step.editable, [
        { name: 'freq_weighting', kind: 'enum', options: ['A', 'C', 'Z'], nullable: true, default: 'Z' },
        { name: 'time_weighting', kind: 'enum', options: ['Fast', 'Slow'], default: 'Fast' },
        { name: 'dB', kind: 'bool', default: false },
    ]);
    assert.deepEqual(step.params, { freq_weighting: 'Z', time_weighting: 'Fast', dB: false });
    assert.equal(step.invalid, undefined);
    // Nothing is written until a value is changed: the new step runs as wandas' defaults.
    assert.deepEqual(recipeNodes(recipe).find(node => node.id === id)!.params.entries, []);
});

test('a value wandas picks itself (None) is an empty field, not a number', () => {
    const welch = recipeSteps(entry).find(step => step.name === 'welch')!;
    const hop = welch.editable.find(param => param.name === 'hop_length')!;
    assert.deepEqual(hop, { name: 'hop_length', kind: 'int', nullable: true });
    assert.equal(welch.params['hop_length'], undefined);
    // A window is offered as the windows the step bar draws with, on every operation that takes one.
    const { recipe, id } = withOperation('wandas.audio.coherence');
    const coherence = recipeSteps(recipe).find(step => step.id === id)!;
    assert.deepEqual(coherence.editable.find(param => param.name === 'window'), { name: 'window', kind: 'enum', options: ['hann', 'hamming', 'blackman', 'boxcar'], default: 'hann' });
    assert.deepEqual(coherence.editable.find(param => param.name === 'detrend'), { name: 'detrend', kind: 'str', default: 'constant' });
});

test('a changed value is written in wandas\' encoding: on/off as true/false, none as null, text as it is', () => {
    const { recipe, id } = withOperation('wandas.audio.sound_level');
    const [frequency, time, dB] = recipeSteps(recipe).find(item => item.id === id)!.editable;
    let next = withParam(recipe, id, frequency, null);
    next = withParam(next, id, time, 'Slow');
    next = withParam(next, id, dB, true);
    assert.deepEqual(recipeNodes(next).find(node => node.id === id)!.params.entries, [['dB', true], ['freq_weighting', null], ['time_weighting', 'Slow']]);
    const step = recipeSteps(next, 48000).find(item => item.id === id)!;
    assert.deepEqual(step.params, { freq_weighting: null, time_weighting: 'Slow', dB: true });
    assert.equal(step.invalid, undefined);
    // An exported Recipe writes every default, so it reads as it runs: dB false, not left out.
    const exported = recipeNodes(withDefaults(recipe)).find(node => node.id === id)!.params.entries;
    assert.deepEqual(exported, [['dB', false], ['freq_weighting', 'Z'], ['time_weighting', 'Fast']]);
    // A cleared number wandas picks itself is None again.
    const welch = recipeSteps(entry).find(item => item.name === 'welch')!;
    const hop = welch.editable.find(param => param.name === 'hop_length')!;
    const set = withParam(entry, welch.id, hop, 512);
    assert.equal(recipeSteps(set).find(item => item.name === 'welch')!.params['hop_length'], 512);
    assert.equal(recipeSteps(withParam(set, welch.id, hop, null)).find(item => item.name === 'welch')!.params['hop_length'], null);
});

test('a field only wandas describes is checked for its kind, and its range is left to wandas', () => {
    const { recipe, id } = withOperation('wandas.audio.roughness_dw');
    const overlap = recipeSteps(recipe).find(item => item.id === id)!.editable[0];
    assert.deepEqual(overlap, { name: 'overlap', kind: 'float', default: 0.5 });
    // 5 is not an overlap wandas takes, but that is wandas' to say (the step then shows wandas' reason).
    assert.equal(recipeSteps(withParam(recipe, id, overlap, 5), 48000).find(item => item.id === id)!.invalid, undefined);
    const failed = recipeSteps(withParam(recipe, id, overlap, 5), { sampleRate: 48000, failed: { [id]: 'overlap must be in [0, 1]' } }).find(item => item.id === id)!;
    assert.deepEqual(failed.reason, { kind: 'failed', limit: 0, text: 'overlap must be in [0, 1]' });
    // An integer field takes no fraction.
    const { recipe: rms, id: rmsId } = withOperation('wandas.audio.power');
    const exponent = recipeSteps(rms).find(item => item.id === rmsId)!.editable[0];
    assert.equal(exponent.kind, 'float');
    const integrate = withOperation('wandas.audio.integrate');
    const order = recipeSteps(integrate.recipe).find(item => item.id === integrate.id)!.editable[0];
    assert.equal(recipeSteps(withParam(integrate.recipe, integrate.id, order, 2.5)).find(item => item.id === integrate.id)!.invalid, 'order');
});

test('an operation without parameters has nothing to set and is not marked as running on defaults only', () => {
    const entryFor = (id: string) => addableOperations('ChannelFrame').find(item => item.operation.id === id)!;
    assert.equal(entryFor('wandas.audio.a_weighting').settable, true);
    assert.equal(entryFor('wandas.audio.sound_level').settable, true);
    assert.equal(STEP_PARAMS['wandas.audio.a_weighting'], undefined);
});

test('recipeNodes reads the nodes RecipeDocument leaves untyped, and none of a missing or malformed Recipe', () => {
    assert.deepEqual(recipeNodes(entry).map(node => node.id), recipeChain(entry).map(node => node.id));
    assert.deepEqual(recipeNodes(null), []);
    assert.deepEqual(recipeNodes(undefined), []);
    assert.deepEqual(recipeNodes({ ...entry, nodes: 'none' }), []);
});

test('an invalid setting marks its step and the scans leave that step out', () => {
    const [hpf, , welch] = recipeSteps(entry, 16000);
    const aboveNyquist = withParam(entry, hpf.id, hpf.editable[0], 9000);
    assert.equal(recipeSteps(aboveNyquist, 16000)[0].invalid, 'cutoff');
    assert.equal(recipeSteps(aboveNyquist, 48000)[0].invalid, undefined);
    assert.equal(recipeSteps(withParam(entry, welch.id, welch.editable[0], 1000), 16000)[2].invalid, 'n_fft');
    // The chain cannot run past it: the steps after it cannot either, and none of them is run without it.
    assert.deepEqual(recipeSteps(aboveNyquist, 16000).map(step => step.reason?.kind), ['below', 'after', 'after']);
    const runnable = runnableRecipe(aboveNyquist, 16000) as unknown as { nodes: Array<{ id: string; operation: string; inputs: string[] }>; output: string };
    assert.deepEqual(runnable.nodes, []);
    assert.equal(withoutSteps(entry, []), entry);
});

test('edits change the Recipe key; stored Recipes are checked before use', () => {
    const [hpf] = recipeSteps(entry, 16000);
    assert.notEqual(recipeKey(withParam(entry, hpf.id, hpf.editable[0], 25)), recipeKey(entry));
    assert.equal(recipeKey(JSON.parse(JSON.stringify(entry))), recipeKey(entry));
    // The key is the Recipe itself (canonical JSON), not a hash: equal keys only for equal Recipes, whatever the key order.
    assert.deepEqual(JSON.parse(recipeKey(entry)), JSON.parse(JSON.stringify(entry)));
    const reordered = Object.fromEntries(Object.entries(entry).reverse()) as typeof entry;
    assert.equal(recipeKey(reordered), recipeKey(entry));
    assert.notEqual(recipeKey(withParam(entry, hpf.id, hpf.editable[0], 26)), recipeKey(withParam(entry, hpf.id, hpf.editable[0], 25)));
    assert.ok(isRecipeChain(entry));
    assert.equal(isRecipeChain({ schema: 'wandas.recipe', nodes: 'x', output: 'node-0' }), false);
    assert.equal(isRecipeChain({ version: 1 }), false);
});

test('an FFT longer than the shortest file is refused, with the limit as its reason', () => {
    const welch = recipeSteps(entry, 16000)[2];
    const long = withParam(entry, welch.id, welch.editable[0], 65536);
    const step = recipeSteps(long, { sampleRate: 16000, shortestSamples: 32000 })[2];
    assert.equal(step.invalid, 'n_fft');
    // The limit is the largest power of two that fits, so it can be typed as it reads.
    assert.deepEqual(step.reason, { kind: 'pow2', limit: 16384 });
    assert.equal(recipeSteps(long, { sampleRate: 16000, shortestSamples: 100000 })[2].invalid, undefined);
});

test('a parameter the Recipe leaves out shows and is written as wandas\' default', () => {
    const hpf = recipeSteps(entry).find(step => step.name === 'highpass_filter')!;
    assert.equal(hpf.params['order'], 4);
    const written = recipeSteps(withDefaults(entry)).find(step => step.name === 'highpass_filter')!;
    assert.equal(written.params['order'], 4);
    assert.ok(JSON.stringify(withDefaults(entry)).includes('"order"'));
});

test('a value below the minimum names the minimum; an order of 2.5 is refused, not rounded', () => {
    const hpf = recipeSteps(entry).find(step => step.name === 'highpass_filter')!;
    const negative = recipeSteps(withParam(entry, hpf.id, hpf.editable[0], -5), 16000).find(step => step.name === 'highpass_filter')!;
    assert.deepEqual(negative.reason, { kind: 'above', limit: 0 });
    const order = recipeSteps(withParam(entry, hpf.id, hpf.editable[1], 2.5), 16000).find(step => step.name === 'highpass_filter')!;
    assert.equal(order.invalid, 'order');
    assert.deepEqual(order.reason, { kind: 'integer', limit: 0 });
});

test('each step takes the Frame the step before gives; one that cannot is left out and passes its Frame on', async () => {
    const { catalogOperation } = await import('../shared/recipe/recipeCatalog');
    const { chainOutput, withStep, timeSignalStep, addableOperations } = await import('../shared/recipe/recipeSteps');
    assert.deepEqual(recipeSteps(entry, 16000).map(step => [step.input, step.output]), [['ChannelFrame', 'ChannelFrame'], ['ChannelFrame', 'ChannelFrame'], ['ChannelFrame', 'SpectralFrame']]);
    assert.equal(chainOutput(entry, 16000), 'SpectralFrame');
    // stft after the average spectrum: it takes a time signal, so it is left out and the chain still ends in the spectrum.
    const { recipe: after, id } = withStep(entry, 'node-2', catalogOperation('wandas.audio.stft')!);
    const stft = recipeSteps(after, 16000).find(step => step.id === id)!;
    assert.deepEqual([stft.invalid, stft.reason?.kind, stft.reason?.text], ['', 'frame', 'SpectralFrame']);
    assert.equal(chainOutput(after, 16000), 'SpectralFrame');
    assert.deepEqual(recipeSteps(runnableRecipe(after, 16000)).map(step => step.name), ['highpass_filter', 'time_slice', 'welch']);
    // Added after the region, a filter starts at its initial cutoff and the time signal is now its output.
    const { recipe: filtered, id: lpf } = withStep(entry, 'node-1', catalogOperation('wandas.audio.lowpass_filter')!);
    assert.deepEqual(recipeSteps(filtered, 16000).map(step => step.name), ['highpass_filter', 'time_slice', 'lowpass_filter', 'welch']);
    assert.equal(recipeSteps(filtered, 16000)[2].params['cutoff'], 1000);
    assert.equal(timeSignalStep(filtered, 16000)!.id, lpf);
    // A Recipe lists a node after the node it reads, so wandas accepts it.
    const order = (filtered as unknown as { nodes: Array<{ id: string; inputs: string[] }> }).nodes;
    order.forEach((node, index) => node.inputs.forEach(input => assert.ok(input.startsWith('input') || order.slice(0, index).some(item => item.id === input))));
    // A step failed on a file is left out with wandas' reason.
    assert.equal(recipeSteps(filtered, { sampleRate: 16000, failed: { [lpf]: 'boom' } })[2].reason?.kind, 'failed');
    // ＋ after a spectrum: welch is off (it takes a time signal); ifft is on.
    const menu = addableOperations('SpectralFrame');
    assert.equal(menu.find(item => item.name === 'welch')!.off, 'frame');
    assert.equal(menu.find(item => item.operation.id === 'wandas.spectral.ifft')!.off, undefined);
    // After a metric's series (rms_trend), what fails on it whatever the file is (HPSS crashes there) is off with the
    // reason; a time range, a filter and a Welch are on, and judged at the series' rate when placed.
    const { recipe: trended, id: trend } = withStep(entry, 'node-0', catalogOperation('wandas.audio.rms_trend')!);
    const series = recipeSteps(trended, 16000).find(step => step.id === trend)!.series;
    assert.equal(recipeSteps(entry, 16000)[0].series, undefined, 'a filtered recording is a sound signal');
    assert.equal(series, 'ChannelFrame:wandas.audio.rms_trend');
    const afterMetric = addableOperations('ChannelFrame', undefined, undefined, undefined, series);
    assert.equal(afterMetric.find(item => item.name === 'hpss_harmonic')!.off, 'refuses');
    assert.ok(afterMetric.find(item => item.name === 'hpss_harmonic')!.why);
    for (const name of ['trim', 'welch', 'lowpass_filter']) assert.equal(afterMetric.find(item => item.name === name)!.off, undefined, name);
    assert.equal(addableOperations('ChannelFrame').find(item => item.name === 'welch')!.off, undefined, 'a recording takes it');
    // A required parameter the app cannot set keeps an operation off; the time slice is never offered twice.
    assert.equal(addableOperations('ChannelFrame').find(item => item.name === 'remove_channel')!.off, 'required');
    // wandas.numpy.ufunc needs a NumPy function name the app cannot set: it is not offered at all.
    assert.equal(addableOperations('ChannelFrame').find(item => item.operation.id === 'wandas.numpy.ufunc'), undefined);
    assert.ok(!addableOperations('ChannelFrame').some(item => item.operation.id === 'wandas.frame.time_slice'));
    // HPSS runs where librosa is (VS Code); a runtime that lists what it carries without it (the Web version) has it off.
    assert.equal(addableOperations('ChannelFrame').find(item => item.name === 'hpss_harmonic')!.off, undefined);
    const web = addableOperations('ChannelFrame', new Set(['librosa', 'scikit_learn'])).find(item => item.name === 'hpss_harmonic')!;
    assert.equal(web.off, 'unavailable');
    assert.match(web.why!, /librosa/);
    assert.equal(addableOperations('ChannelFrame', new Set(['librosa'])).find(item => item.name === 'a_weighting')!.off, undefined);
    // get_channel and fix_length need one of their optional values: the step bar sets it, so they run.
    const getChannel = addableOperations('SpectralFrame').find(item => item.name === 'get_channel')!;
    assert.deepEqual([getChannel.off, getChannel.settable], [undefined, true]);
    const { recipe: picked, id: channelStep } = withStep(entry, 'node-1', catalogOperation('wandas.frame.get_channel')!);
    assert.equal(recipeSteps(picked, { sampleRate: 16000, channels: 2 }).find(step => step.id === channelStep)!.params['channel_idx'], 0);
    // A channel the files do not have is refused.
    const third = withParam(picked, channelStep, STEP_PARAMS['wandas.frame.get_channel'][0], 2);
    assert.equal(recipeSteps(third, { sampleRate: 16000, channels: 2 }).find(step => step.id === channelStep)!.invalid, 'channel_idx');
    // fix_length starts at the length it is given (the region's).
    const { recipe: fixed, id: lengthStep } = withStep(entry, 'node-1', catalogOperation('wandas.audio.fix_length')!, { duration: 0.75 });
    assert.equal(recipeSteps(fixed, 16000).find(step => step.id === lengthStep)!.params['duration'], 0.75);
    // noct_synthesis runs at 48 kHz only: on where the rate is unknown or 48 kHz, off (with the rate it needs) elsewhere.
    assert.equal(addableOperations('SpectralFrame').find(item => item.name === 'noct_synthesis')!.off, undefined);
    assert.equal(addableOperations('SpectralFrame', undefined, undefined, 48000).find(item => item.name === 'noct_synthesis')!.off, undefined);
    const slow = addableOperations('SpectralFrame', undefined, undefined, 16000).find(item => item.name === 'noct_synthesis')!;
    assert.deepEqual([slow.off, slow.why], ['rate', '48000']);
    // Recordings of two rates: all have to be at 48 kHz, whichever is the lowest.
    const mixed = addableOperations('SpectralFrame', undefined, undefined, 48000, undefined, 96000).find(item => item.name === 'noct_synthesis')!;
    const RULE = 'Rule: a step that cannot run on every recording is not offered (docs/display-rules.md R8). Fix: wrongRate in src/shared/recipe/recipeSteps.ts';
    assert.deepEqual([mixed.off, mixed.why], ['rate', '48000'], RULE);
    const { recipe: synthesis, id: synthesisStep } = withStep(entry, recipeSteps(entry, 48000).find(step => step.output === 'SpectralFrame')!.id, catalogOperation('wandas.spectral.noct_synthesis')!);
    const judged = (limits: { sampleRate: number; fastestRate?: number }) => recipeSteps(synthesis, limits).find(step => step.id === synthesisStep)!.reason;
    assert.equal(judged({ sampleRate: 48000, fastestRate: 48000 }), undefined);
    assert.deepEqual(judged({ sampleRate: 48000, fastestRate: 96000 }), { kind: 'rate', limit: 48000, text: '96000' }, RULE);
    assert.equal(addableOperations('SpectrogramFrame').find(item => item.operation.id === 'wandas.spectrogram.cepstrum')!.off, undefined);
});

test("after a metric, a filter or an FFT is judged at the metric's series rate and length, not the recording's", async () => {
    const { catalogOperation } = await import('../shared/recipe/recipeCatalog');
    const { recipe: trended, id: trend } = withStep(entry, 'node-0', catalogOperation('wandas.audio.rms_trend')!);
    // rms_trend's series of a 2 s file at 16 kHz is 31.25 Hz over 62 points: a 1 kHz cutoff is above its Nyquist,
    // and a Welch's FFT longer than 32 points has nothing to average.
    const limits = { sampleRate: 16000, shortestSamples: 32000 };
    const { recipe: trendLow, id: low } = withStep(trended, trend, catalogOperation('wandas.audio.lowpass_filter')!);
    const lowStep = recipeSteps(trendLow, limits).find(step => step.id === low)!;
    assert.deepEqual([lowStep.invalid, lowStep.reason], ['cutoff', { kind: 'below', limit: 15.625 }]);
    assert.equal(lowStep.sampleRate, 31.25);
    const { recipe: trendWelch, id: welch } = withStep(trended, trend, catalogOperation('wandas.audio.welch')!);
    assert.deepEqual(recipeSteps(trendWelch, limits).find(step => step.id === welch)!.reason, { kind: 'pow2', limit: 32 });
    // A longer file's series takes a longer FFT; a loudness series is at 500 Hz whatever the recording's rate.
    assert.equal(recipeSteps(withParam(trendWelch, welch, STEP_PARAMS['wandas.audio.welch'].find(param => param.name === 'n_fft')!, 256), { sampleRate: 16000, shortestSamples: 160000 }).find(step => step.id === welch)!.invalid, undefined);
    const { recipe: loud, id: loudness } = withStep(entry, 'node-0', catalogOperation('wandas.audio.loudness_zwtv')!);
    assert.equal(recipeSteps(loud, 48000).find(step => step.id === loudness)!.sampleRate, 500);
    // A roughness gives one value per 200 ms window, so its rate follows their overlap (wandas' own is 0.5).
    const { recipe: rough, id: roughness } = withStep(entry, 'node-0', catalogOperation('wandas.audio.roughness_dw')!);
    const overlap = { name: 'overlap', kind: 'float', min: 0 } as const;
    const rateAt = (recipe: typeof rough): number => recipeSteps(recipe, 48000).find(step => step.id === roughness)!.sampleRate!;
    assert.deepEqual([rateAt(rough), rateAt(withParam(rough, roughness, overlap, 0)), rateAt(withParam(rough, roughness, overlap, 0.75))], [10, 5, 20]);
});

test('a cut at given times keeps the rate for what follows, and is no metric, wherever the ＋ menu lists it (#1585)', () => {
    const rule = 'Rule: a value that cannot run is marked before it runs (docs/display-rules.md R8). Fix: rateAfter and MEASURES (recipeSteps.ts) do not follow the groups of the menu.';
    const { recipe: cut, id: segments } = withStep(entry, 'node-0', catalogOperation('wandas.audio.segment')!);
    const { recipe: averaged, id: mean } = withStep(cut, segments, catalogOperation('wandas.segments.average')!);
    const { recipe, id: high } = withStep(averaged, mean, catalogOperation('wandas.audio.highpass_filter')!, { cutoff: 9000 });
    const step = recipeSteps(recipe, 16000).find(item => item.id === high)!;
    assert.deepEqual([step.sampleRate, step.invalid, step.reason], [16000, 'cutoff', { kind: 'below', limit: 8000 }], rule);
    const { recipe: loud, id: loudness } = withStep(entry, 'node-0', catalogOperation('wandas.audio.loudness_zwtv')!);
    const series = recipeSteps(loud, 48000).find(item => item.id === loudness)!.series;
    for (const id of ['segment', 'trigger', 'cross_correlation'].map(name => `wandas.audio.${name}`)) assert.notEqual(addableOperations('ChannelFrame', undefined, undefined, undefined, series).find(item => item.operation.id === id)?.off, 'metric', `${id}. ${rule}`);
});

test('a metric after a metric is refused: it would take sones or aspers for a sound (R8)', async () => {
    const { catalogOperation } = await import('../shared/recipe/recipeCatalog');
    const { recipe: loud, id: loudness } = withStep(entry, 'node-0', catalogOperation('wandas.audio.loudness_zwtv')!);
    const series = recipeSteps(loud, 48000).find(step => step.id === loudness)!.series;
    const metrics = ['loudness_zwtv', 'roughness_dw', 'roughness_dw_spec', 'sharpness_din', 'rms_trend', 'sound_level'];
    const off = (after?: string) => metrics.map(name => addableOperations('ChannelFrame', undefined, undefined, undefined, after).find(item => item.operation.id === `wandas.audio.${name}`)?.off);
    assert.deepEqual(off(series), metrics.map(() => 'metric'), 'Rule: ＋ offers what gives a meaningful result (docs/display-rules.md R8). Fix: measuresSound (recipeSteps.ts).');
    assert.deepEqual(off(), metrics.map(() => undefined), 'a sound takes each');
    // One in a Recipe file is marked, and so never drawn; with the loudness skipped it takes the sound.
    const { recipe: both, id: sharp } = withStep(loud, loudness, catalogOperation('wandas.audio.sharpness_din')!);
    assert.equal(recipeSteps(both, 48000).find(step => step.id === sharp)!.reason?.kind, 'metric');
    assert.equal(recipeSteps(withBypass(both, loudness, true), 48000).find(step => step.id === sharp)!.reason, undefined);
});

test('a step moved by dragging keeps its parameters and the chain stays one chain', () => {
    const entry = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as RecipeDocument;
    const { recipe, id } = withStep(entry, 'node-1', catalogOperation('wandas.audio.a_weighting')!);
    const names = (doc: RecipeDocument): string[] => recipeSteps(doc).map(step => step.name);
    assert.deepEqual(names(recipe), ['highpass_filter', 'time_slice', 'a_weighting', 'welch']);
    const first = movedStep(recipe, id, null);
    assert.deepEqual(names(first), ['a_weighting', 'highpass_filter', 'time_slice', 'welch']);
    assert.ok(isRecipeChain(first));
    // Moved to the end, it becomes the Recipe's output; the HPF keeps its cutoff.
    const last = movedStep(recipe, 'node-0', 'node-2');
    assert.deepEqual(names(last), ['time_slice', 'a_weighting', 'welch', 'highpass_filter']);
    assert.equal((last as unknown as { output: string }).output, 'node-0');
    assert.deepEqual(recipeSteps(last).at(-1)!.params, recipeSteps(entry)[0].params);
    assert.equal(movedStep(recipe, id, id), recipe);
});

test('the ＋ menu groups operations by what they do, with a hint in the UI\'s language', () => {
    assert.equal(operationGroup('wandas.audio.highpass_filter'), 'filter');
    assert.equal(operationGroup('wandas.audio.normalize'), 'prepare');
    assert.equal(operationGroup('wandas.audio.loudness_zwtv'), 'time');
    assert.equal(operationGroup('wandas.spectrogram.cepstrum'), 'frequency');
    assert.equal(operationGroup('wandas.operator.add'), 'other');
    assert.equal(operationHint('wandas.audio.highpass_filter', 'ja'), '低い音を消す');
    assert.equal(operationHint('wandas.audio.highpass_filter', 'en'), 'remove what is below a frequency');
    assert.equal(operationHint('wandas.operator.add', 'ja'), '数を足す');
    assert.equal(operationGroup('wandas.frame.get_channel'), 'arrange');
});

test('a bypassed step stays in the chain but is skipped: the Recipe run and exported has neither it nor the key', () => {
    const [hpf, slice] = recipeSteps(entry, 16000);
    const bypassed = withBypass(entry, hpf.id, true);
    assert.deepEqual(bypassedSteps(bypassed), [hpf.id]);
    const steps = recipeSteps(bypassed, 16000);
    assert.equal(steps.length, 3);
    assert.equal(steps[0].bypassed, true);
    // The step after it takes what the bypassed step took.
    assert.equal(steps[1].input, 'ChannelFrame');
    const run = runnableRecipe(bypassed, 16000) as unknown as Record<string, unknown> & { nodes: Array<{ operation: string }> };
    assert.deepEqual(run.nodes.map(node => node.operation), ['wandas.frame.time_slice', 'wandas.audio.welch']);
    assert.equal(BYPASS_KEY in run, false);
    // A bypassed region keeps its node: the screen sends no region instead.
    const region = runnableRecipe(withBypass(entry, slice.id, true), 16000) as unknown as Record<string, unknown> & { nodes: Array<{ operation: string }> };
    assert.equal(region.nodes.length, 3);
    assert.equal(BYPASS_KEY in region, false);
    // Off again, the Recipe is as it was.
    assert.deepEqual(withBypass(bypassed, hpf.id, false), entry);
    assert.notEqual(recipeKey(bypassed), recipeKey(entry));
});

test('channel_difference needs two channels: on one it subtracts the only channel from itself (all zeros)', () => {
    const offered = (channels?: number) => addableOperations('ChannelFrame', undefined, channels).find(item => item.name === 'channel_difference')!;
    assert.deepEqual([offered(1).off, offered(2).off, offered().off], ['channels', undefined, undefined]);
    const [, slice] = recipeSteps(entry, 16000);
    const { recipe, id } = withStep(entry, slice.id, catalogOperation('wandas.audio.channel_difference')!);
    assert.deepEqual(recipeSteps(recipe, { sampleRate: 16000, channels: 1 }).find(step => step.id === id)!.reason, { kind: 'channels', limit: 2 });
    assert.equal(recipeSteps(recipe, { sampleRate: 16000, channels: 2 }).find(step => step.id === id)!.invalid, undefined);
});

test('of files that each run by themselves, the one with the most channels bounds a channel index, and the one with the fewest a pair', () => {
    const rule = 'Rule: a recording handed over that has no such channel says so itself, and the others go on; what wandas makes of one channel without a word is refused (StepLimits.mostChannels). Fix: recipeSteps in src/shared/recipe/recipeSteps.ts';
    const mixed = { channels: 1, mostChannels: 2 };
    const { recipe: picked, id } = withStep(entry, null, catalogOperation('wandas.frame.get_channel')!);
    const second = (index: number): RecipeDocument => withParam(picked, id, STEP_PARAMS['wandas.frame.get_channel'][0], index);
    assert.equal(brokenStep(second(1), mixed), undefined, rule);
    assert.equal(brokenStep(second(2), mixed)?.id, id, rule);
    // Compared side by side, every recording needs it: the fewest bounds it.
    assert.equal(brokenStep(second(1), { channels: 1 })?.id, id, rule);
    const { recipe: difference, id: differenceStep } = withStep(entry, null, catalogOperation('wandas.audio.channel_difference')!);
    assert.deepEqual(brokenStep(difference, mixed)?.reason, { kind: 'channels', limit: 2 }, rule);
    assert.equal(brokenStep(difference, mixed)?.id, differenceStep, rule);
    // The last channel against the second: the same one in the files of two channels, which wandas would compare with itself.
    const { recipe: cross, id: coherence } = withStep(withoutSteps(entry, [recipeSteps(entry)[2].id]), recipeSteps(entry)[1].id, catalogOperation('wandas.audio.coherence')!);
    const { recipe: paired, id: pair } = withStep(cross, coherence, catalogOperation(SELECT_PAIR)!);
    const of = (output: number, input: number): RecipeDocument => withParam(withParam(paired, pair, STEP_PARAMS[SELECT_PAIR][0], output), pair, STEP_PARAMS[SELECT_PAIR][1], input);
    assert.deepEqual(brokenStep(of(-1, 1), { channels: 2, mostChannels: 3 })?.reason, { kind: 'pair', limit: 0 }, rule);
    assert.deepEqual([brokenStep(of(-1, 1), { channels: 3 }), brokenStep(of(-1, 0), { channels: 2, mostChannels: 3 }), brokenStep(of(2, 0), { channels: 2, mostChannels: 3 })], [undefined, undefined, undefined], rule);
});

test('a step that compares two channels needs two: one channel (or one picked by get_channel) has only itself', () => {
    const [, slice, welch] = recipeSteps(entry, 16000);
    const base = withoutSteps(entry, [welch.id]);
    const { recipe: cross, id: coherence } = withStep(base, slice.id, catalogOperation('wandas.audio.coherence')!);
    const { recipe: paired, id: pair } = withStep(cross, coherence, catalogOperation(SELECT_PAIR)!);
    // A new pair is ch2 over the reference ch1 (wandas' indices 1 and 0).
    const stereo = recipeSteps(paired, { sampleRate: 16000, channels: 2 });
    assert.deepEqual(stereo.map(step => [step.name, step.invalid]), [['highpass_filter', undefined], ['time_slice', undefined], ['coherence', undefined], ['select_pair', undefined]]);
    assert.deepEqual([stereo[3].params['output'], stereo[3].params['input']], [1, 0]);
    // One channel: the coherence cannot run, and says why; the pair after it cannot either.
    const mono = recipeSteps(paired, { sampleRate: 16000, channels: 1 });
    assert.deepEqual(mono.find(step => step.id === coherence)!.reason, { kind: 'channels', limit: 2 });
    assert.equal(mono.find(step => step.id === pair)!.reason?.kind, 'after');
    // The channels are unknown until a file is scanned: nothing is refused yet.
    assert.equal(brokenStep(paired, 16000), undefined);
    // get_channel leaves one channel of two.
    const { recipe: picked } = withStep(paired, null, catalogOperation('wandas.frame.get_channel')!);
    // …and the reason names that step, not the files.
    const narrowed = recipeSteps(picked, { sampleRate: 16000, channels: 2 });
    assert.deepEqual(narrowed.find(step => step.id === coherence)!.reason, { kind: 'channels', limit: 2, text: narrowed[0].id });
    // A list of channels keeps as many: two selected still make a pair.
    const listed = JSON.parse(JSON.stringify(picked)) as { nodes: Array<{ operation: string; params: { entries: Array<[string, unknown]> } }> };
    listed.nodes.find(node => node.operation === 'wandas.frame.get_channel')!.params.entries = [['channel_idx', { $type: 'list', items: [0, 1] }]];
    assert.equal(recipeSteps(listed as unknown as RecipeDocument, { sampleRate: 16000, channels: 2 }).find(step => step.id === coherence)!.reason, undefined);
    // On a pairwise Frame, get_channel selects pair rows: the recording keeps its channels, and a pair can follow.
    const rows = JSON.parse(JSON.stringify(paired)) as { nodes: Array<{ id: string; operation: string; version: number; inputs: string[]; params: unknown }>; output: string };
    const pairNode = rows.nodes.find(node => node.id === pair)!;
    rows.nodes.splice(rows.nodes.indexOf(pairNode), 0, { id: 'rows', operation: 'wandas.frame.get_channel', version: 1, inputs: [coherence], params: { $type: 'map', entries: [['channel_idx', 1]] } });
    pairNode.inputs = ['rows'];
    assert.equal(recipeSteps(rows as unknown as RecipeDocument, { sampleRate: 16000, channels: 2 }).find(step => step.id === pair)!.invalid, undefined);
    // Its rows are n² of n channels: row 3 of two channels is there, row 4 is not.
    const row = (index: number) => { rows.nodes.find(node => node.id === 'rows')!.params = { $type: 'map', entries: [['channel_idx', index]] }; return recipeSteps(rows as unknown as RecipeDocument, { sampleRate: 16000, channels: 2 }).find(step => step.id === 'rows')!.invalid; };
    assert.equal(row(3), undefined);
    assert.equal(row(4), 'channel_idx');
    row(1);
    // sum and mean leave one channel too.
    for (const one of ['wandas.audio.sum', 'wandas.audio.mean']) {
        const { recipe: summed } = withStep(paired, slice.id, catalogOperation(one)!);
        assert.equal(recipeSteps(summed, { sampleRate: 16000, channels: 2 }).find(step => step.id === coherence)!.reason?.kind, 'channels');
    }
    // Bypassed, coherence and its pair do not run, so they do not break the chain on one channel.
    assert.equal(brokenStep(withBypass(withBypass(paired, coherence, true), pair, true), { sampleRate: 16000, channels: 1 }), undefined);
    // Referenced to the base slot, it compares the recording with the base slot's: one channel is enough, and the
    // pair chip goes (each recording gives its channel); back to a channel, the pair comes back.
    const slotted = withSlotReference(paired, coherence, true);
    assert.deepEqual(slotReferenced(slotted), [coherence]);
    assert.equal(recipeChain(slotted).some(node => node.operation === SELECT_PAIR), false);
    const onSlot = recipeSteps(slotted, { sampleRate: 16000, channels: 1 }).find(step => step.id === coherence)!;
    assert.equal(onSlot.reference, 'slot');
    assert.equal(onSlot.invalid, undefined);
    assert.equal(REFERENCE_KEY in (withoutBypassed(slotted) as unknown as Record<string, unknown>), false);
    // The scans run it on one channel too, and the Recipe they run has no app key.
    const run = runnableRecipe(slotted, { sampleRate: 16000, channels: 1 });
    assert.equal(recipeChain(run).some(node => node.id === coherence), true);
    assert.equal(REFERENCE_KEY in (run as unknown as Record<string, unknown>), false);
    // Holding the filter on that run Recipe shows the coherence without it: the editor's reference goes with it.
    const filter = recipeChain(slotted)[0].id;
    const held = recipeWithout(run, filter, coherence, { sampleRate: 16000, channels: 1 }, slotReferenced(slotted));
    assert.equal(!!held && recipeChain(held).some(node => node.id === coherence), true);
    assert.equal(recipeWithout(run, filter, coherence, { sampleRate: 16000, channels: 1 }), null);
    const back = withSlotReference(slotted, coherence, false);
    assert.deepEqual(slotReferenced(back), []);
    assert.equal(recipeChain(back).filter(node => node.operation === SELECT_PAIR).length, 1);
    // A CSD back to a channel keeps its auto-spectra: no pair chip comes with it.
    const csdDoc = JSON.parse(JSON.stringify(slotted)) as { nodes: Array<{ id: string; operation: string }> };
    csdDoc.nodes.find(node => node.id === coherence)!.operation = 'wandas.audio.csd';
    assert.equal(recipeChain(withSlotReference(csdDoc as unknown as RecipeDocument, coherence, false)).some(node => node.operation === SELECT_PAIR), false);
    // On one channel, a CSD against the base runs on the joined pair: a pair chip after it picks the recording over the base.
    const csdPaired = withStep(csdDoc as unknown as RecipeDocument, coherence, catalogOperation(SELECT_PAIR)!);
    const monoCsd = recipeSteps(csdPaired.recipe, { sampleRate: 16000, channels: 1 });
    assert.equal(monoCsd.find(step => step.id === csdPaired.id)!.invalid, undefined);
    assert.equal(recipeChain(runnableRecipe(csdPaired.recipe, { sampleRate: 16000, channels: 1 })).some(node => node.id === csdPaired.id), true);
    // A bypassed one pairs nothing: the scans and the report do not take a channel of each recording for it.
    assert.deepEqual(activeSlotReferenced(slotted), [coherence]);
    assert.deepEqual(activeSlotReferenced(withBypass(slotted, coherence, true)), []);
    // The table's and a region's scans do not pair the base: they run the chain before the step measured against it.
    const unpaired = unpairedRecipe(runnableRecipe(csdPaired.recipe, { sampleRate: 16000, channels: 1 }), csdPaired.recipe)!;
    assert.deepEqual(recipeChain(unpaired).map(node => node.operation.split('.').pop()), ['highpass_filter', 'time_slice']);
    assert.equal(unpairedRecipe(run, withBypass(slotted, coherence, true)), run);
    // A spectrogram's CSD has no join of two recordings: it keeps to channels, and ＋ greys it on one.
    assert.equal(addableOperations('SpectrogramFrame', undefined, 1).find(item => item.operation.id === 'wandas.spectrogram.csd')!.off, 'channels');
    assert.equal(addableOperations('ChannelFrame', undefined, 1).find(item => item.name === 'coherence')!.off, undefined);
    const spectrogramCsd = JSON.parse(JSON.stringify(slotted)) as { nodes: Array<{ id: string; operation: string }> };
    spectrogramCsd.nodes.find(node => node.id === coherence)!.operation = 'wandas.spectrogram.csd';
    assert.deepEqual(slotReferenced(spectrogramCsd as unknown as RecipeDocument), []);
    // A channel over itself compares nothing; a channel past the last is refused.
    const [output, input] = STEP_PARAMS[SELECT_PAIR];
    const self = withParam(paired, pair, output, 0);
    assert.deepEqual(recipeSteps(self, { sampleRate: 16000, channels: 2 }).find(step => step.id === pair)!.reason, { kind: 'pair', limit: 0 });
    // A pair named by source ids is wandas' to resolve: kept, unless it is a channel with itself.
    const named = JSON.parse(JSON.stringify(paired)) as { nodes: Array<{ id: string; params: { entries: Array<[string, unknown]> } }> };
    named.nodes.find(node => node.id === pair)!.params.entries = [['output', 'c1'], ['input', 'c0']];
    assert.equal(recipeSteps(named as unknown as RecipeDocument, { sampleRate: 16000, channels: 2 }).find(step => step.id === pair)!.invalid, undefined);
    named.nodes.find(node => node.id === pair)!.params.entries = [['output', 'c0'], ['input', 'c0']];
    assert.deepEqual(recipeSteps(named as unknown as RecipeDocument, { sampleRate: 16000, channels: 2 }).find(step => step.id === pair)!.reason, { kind: 'pair', limit: 0 });
    // A negative channel counts from the last (wandas resolves it): -1 over 0 is ch2 over ch1; -1 over 1 is ch2 with itself.
    named.nodes.find(node => node.id === pair)!.params.entries = [['output', -1], ['input', 0]];
    assert.equal(recipeSteps(named as unknown as RecipeDocument, { sampleRate: 16000, channels: 2 }).find(step => step.id === pair)!.invalid, undefined);
    named.nodes.find(node => node.id === pair)!.params.entries = [['output', -1], ['input', 1]];
    assert.equal(recipeSteps(named as unknown as RecipeDocument, { sampleRate: 16000, channels: 2 }).find(step => step.id === pair)!.reason?.kind, 'pair');
    // A fraction is no channel, counted from the last or not.
    named.nodes.find(node => node.id === pair)!.params.entries = [['output', -1.5], ['input', 0]];
    assert.deepEqual(recipeSteps(named as unknown as RecipeDocument, { sampleRate: 16000, channels: 2 }).find(step => step.id === pair)!.reason, { kind: 'integer', limit: 0 });
    const beyond = withParam(paired, pair, input, 2);
    assert.equal(recipeSteps(beyond, { sampleRate: 16000, channels: 2 }).find(step => step.id === pair)!.invalid, 'input');
});

test('a new cross-correlation keeps lags within ±0.1 s, and the limit can be set', () => {
    const [, slice, welch] = recipeSteps(entry, 16000);
    const { recipe, id } = withStep(withoutSteps(entry, [welch.id]), slice.id, catalogOperation('wandas.audio.cross_correlation')!);
    const maxLag = (document: RecipeDocument) => recipeSteps(document, { sampleRate: 16000, channels: 2 }).find(item => item.id === id)!.params['max_lag'];
    assert.equal(maxLag(recipe), 0.1);
    assert.equal(addableOperations('ChannelFrame').find(item => item.name === 'cross_correlation')!.settable, true);
    assert.equal(maxLag(withParam(recipe, id, STEP_PARAMS['wandas.audio.cross_correlation'][0], 0.5)), 0.5);
});

test('a lifter can follow a cepstrum or a cepstrogram: a new one keeps quefrencies below 2 ms, and its cutoff and side can be set', () => {
    for (const [frame, before, lifter] of [['CepstralFrame', 'wandas.audio.cepstrum', 'wandas.cepstral.lifter'], ['CepstrogramFrame', 'wandas.spectrogram.cepstrum', 'wandas.cepstrogram.lifter']] as const) {
        const offered = addableOperations(frame).find(item => item.operation.id === lifter)!;
        assert.equal(offered.off, undefined);
        assert.equal(offered.settable, true);
        const [, slice, welch] = recipeSteps(entry, 16000);
        let chain = withoutSteps(entry, [welch.id]);
        let after = slice.id;
        if (frame === 'CepstrogramFrame') ({ recipe: chain, id: after } = withStep(chain, after, catalogOperation('wandas.audio.stft')!));
        ({ recipe: chain, id: after } = withStep(chain, after, catalogOperation(before)!));
        const { recipe, id } = withStep(chain, after, catalogOperation(lifter)!);
        const step = (document: RecipeDocument) => recipeSteps(document, 16000).find(item => item.id === id)!;
        assert.deepEqual([step(recipe).input, step(recipe).output], [frame, frame]);
        assert.deepEqual([step(recipe).params['cutoff'], step(recipe).params['mode'], step(recipe).invalid], [0.002, 'low', undefined]);
        const [cutoff, mode] = STEP_PARAMS[lifter];
        const set = step(withParam(withParam(recipe, id, cutoff, 0.005), id, mode, 'high'));
        assert.deepEqual([set.params['cutoff'], set.params['mode'], set.invalid], [0.005, 'high', undefined]);
        // A quefrency is above 0; a side is low or high.
        assert.equal(step(withParam(recipe, id, cutoff, 0)).invalid, 'cutoff');
        assert.equal(step(withParam(recipe, id, cutoff, -0.002)).invalid, 'cutoff');
        assert.equal(step(withParam(recipe, id, mode, 'band')).invalid, 'mode');
    }
});

test('a trigger takes a time signal; after it ＋ offers only what takes its events, and a Frame step no longer runs', () => {
    const [, slice, welch] = recipeSteps(entry, 16000);
    assert.equal(addableOperations('ChannelFrame').find(item => item.name === 'trigger')?.off, undefined);
    const { recipe, id } = withStep(withoutSteps(entry, [welch.id]), slice.id, catalogOperation(TRIGGER)!);
    const step = recipeSteps(recipe, { sampleRate: 16000, channels: 2 }).find(item => item.id === id)!;
    // A new trigger fires at its initial level, keeps 0.2 s from the trigger on, on the first channel, as it rises.
    assert.deepEqual([step.output, step.params['threshold'], step.params['duration'], step.params['pre'], step.params['channel'], step.params['slope']], ['ChannelFrameSegments', 0.1, 0.2, 0, 0, 'rising']);
    // Ending with the events, the chain is compared but not exported: a Recipe runs only to a Frame. Their mean is one.
    assert.equal(endsInEvents(recipe, 16000), true);
    assert.equal(endsInEvents(withStep(recipe, id, catalogOperation('wandas.segments.average')!).recipe, 16000), false);
    assert.equal(endsInEvents(entry, 16000), false);
    const offered = addableOperations('ChannelFrameSegments', undefined, 2).filter(item => !item.off).map(item => item.operation.id);
    assert.deepEqual(offered.sort(), ['wandas.segments.average', 'wandas.segments.coherence', 'wandas.segments.transfer_function']);
    // The lists of event IDs or times the step bar has no field for are not on the menu at all.
    assert.equal(addableOperations('ChannelFrameSegments').some(item => ['drop', 'select', 'segment'].includes(item.name)), false);
    // A step of every Frame (a channel picked) cannot take the events; one of the events' own can.
    assert.equal(takes('*', 'ChannelFrameSegments'), false);
    assert.equal(takes('FrameSegments', 'ChannelFrameSegments'), true);
    const picked = withStep(recipe, id, catalogOperation('wandas.frame.get_channel')!);
    assert.equal(recipeSteps(picked.recipe, 16000).find(item => item.id === picked.id)?.reason?.kind, 'frame');
    // Their transfer function and coherence compare two channels: they come with their pair, never the base slot.
    assert.equal(PAIRED_ON_ADD.has('wandas.segments.transfer_function') && CROSS_CHANNEL.has('wandas.segments.coherence'), true);
    assert.equal(SLOT_REFERABLE.has('wandas.segments.transfer_function'), false);
    assert.equal(addableOperations('ChannelFrameSegments', undefined, 1).find(item => item.name === 'coherence' && item.operation.input === 'ChannelFrameSegments')?.off, 'channels');
});

test('a step wandas runs at one sampling rate only is marked at another rate, after any resampling before it', () => {
    const { recipe, id } = withStep(entry, 'node-2', catalogOperation('wandas.spectral.noct_synthesis')!);
    const at16k = recipeSteps(recipe, 16000).find(step => step.id === id)!;
    assert.deepEqual([at16k.invalid, at16k.reason], ['', { kind: 'rate', limit: 48000, text: '16000' }]);
    assert.equal(recipeSteps(recipe, 48000).find(step => step.id === id)!.invalid, undefined);
    // Unknown rate: not judged (the scan marks it if it fails).
    assert.equal(recipeSteps(recipe).find(step => step.id === id)!.invalid, undefined);
    // Resampled to 48 kHz first, it runs.
    const { recipe: resampled, id: resample } = withStep(recipe, null, catalogOperation('wandas.audio.resampling')!);
    const to48k = withParam(resampled, resample, STEP_PARAMS['wandas.audio.resampling'][0], 48000);
    const steps = recipeSteps(to48k, 16000);
    assert.equal(steps.find(step => step.id === id)!.invalid, undefined);
    assert.equal(steps.find(step => step.id === id)!.sampleRate, 48000);
    // After rms_trend the rate is the recording's over its hop: 96 kHz becomes 187.5 Hz, not 48 kHz.
    const { recipe: trend } = withStep(recipe, null, catalogOperation('wandas.audio.rms_trend')!);
    assert.deepEqual(recipeSteps(trend, 96000).find(step => step.id === id)!.reason, { kind: 'rate', limit: 48000, text: '187.5' });
    // Bypassed, it does not run, so the rate does not bound it.
    assert.equal(recipeSteps(withBypass(recipe, id, true), 16000).find(step => step.id === id)!.invalid, undefined);
});
