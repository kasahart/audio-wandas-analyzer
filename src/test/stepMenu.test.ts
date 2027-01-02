import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { placeOfNew, recipeSteps, TIME_SLICE, withoutSteps, withStep } from '../shared/recipe/recipeSteps';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';
import { WANDAS_OPERATIONS } from '../shared/recipe/generated/wandasOperations';
import { catalogOperation, INPUT_FRAME } from '../shared/recipe/recipeCatalog';
import { operationHint } from '../shared/recipe/operationGuide';
import { stepLabel, stepNamed } from '../webview/runtime/steps/stepLabels';
import { stepMenuAt, stepMenuHtml, stepMenuKey, stepMenuListHtml, type StepMenuContext } from '../webview/runtime/steps/stepMenu';

const entry = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as RecipeDocument;
const strings = getStrings('en');
const context = (extra: Partial<StepMenuContext> = {}): StepMenuContext => ({ recipe: entry, state: { recipe: entry, sampleRate: 16000 }, strings, lacks: new Set(), regionSettable: false, ...extra });
const parse = (html: string): DocumentFragment => JSDOM.fragment(`<div>${html}</div>`);
const ops = (root: DocumentFragment, selector: string): string[] => Array.from(root.querySelectorAll(selector), item => item.getAttribute('data-op') ?? '');

test('＋ opens on the Frame where it is: the input before the first step, the step\'s own after it', () => {
    const [hpf, , welch] = recipeSteps(entry, 16000);
    assert.deepEqual(stepMenuAt(entry, { recipe: entry }, null), { after: null, frame: INPUT_FRAME, filter: '' });
    assert.equal(stepMenuAt(entry, { recipe: entry }, hpf.id).frame, hpf.output);
    assert.equal(stepMenuAt(entry, { recipe: entry, sampleRate: 16000 }, welch.id).frame, welch.output);
});

test('the menu lists what takes the Frame here by group, what fits an earlier place there, and the rest with why', () => {
    const [, , welch] = recipeSteps(entry, 16000);
    const root = parse(stepMenuListHtml(stepMenuAt(entry, { recipe: entry, sampleRate: 16000 }, welch.id), context()));
    const earlier = root.querySelector('[data-group="earlier"]');
    assert.ok(earlier, 'operations on a time signal fit before the spectrum');
    const filter = earlier.querySelector<HTMLElement>('[data-op="wandas.audio.highpass_filter"]');
    assert.ok(filter?.hasAttribute('data-after'), 'the high-pass goes in at an earlier place');
    assert.match(filter!.textContent ?? '', /highpass_filter/);
    // An earlier place's operation is pressable; one that cannot go anywhere is greyed.
    assert.equal(earlier.querySelectorAll('.is-off').length, 0);
    assert.ok(Array.from(root.querySelectorAll('[data-group="off"] .step-menu-item')).every(item => item.getAttribute('aria-disabled') === 'true'));
    assert.ok(ops(root, '.step-menu-item').length > 0);
});

test('the filter narrows the list by name or what an operation does', () => {
    const menu = { ...stepMenuAt(entry, { recipe: entry }, null), filter: 'LOWPASS' };
    const root = parse(stepMenuListHtml(menu, context()));
    assert.deepEqual(ops(root, '.step-menu-item'), ['wandas.audio.lowpass_filter']);
    assert.equal(stepMenuListHtml({ ...menu, filter: 'no such operation' }, context()), '');
    // As the word is written in prose, or in wandas (#1456).
    for (const filter of ['low-pass', 'Low pass', 'lowpass_filter', 'lowpass filter']) assert.deepEqual(ops(parse(stepMenuListHtml({ ...menu, filter }, context())), '.step-menu-item'), ['wandas.audio.lowpass_filter'], filter);
    for (const filter of ['band-stop', 'high-pass']) assert.deepEqual(ops(parse(stepMenuListHtml({ ...menu, filter }, context())), '.step-menu-item'), [`wandas.audio.${filter.replace('-', '')}_filter`]);
});

test('the menu names an operation as its chip will, with the wandas name beside it, and finds it by either', () => {
    const ja = getStrings('ja');
    const root = parse(stepMenuListHtml(stepMenuAt(entry, { recipe: entry }, null), context({ strings: ja })));
    const item = root.querySelector('[data-op="wandas.audio.highpass_filter"]');
    assert.equal(item?.querySelector('.step-menu-name')?.textContent, ja.stepHighpass);
    assert.equal(item?.querySelector('.step-menu-id')?.textContent, 'highpass_filter');
    const typed = { ...stepMenuAt(entry, { recipe: entry }, null), filter: ja.stepLowpass };
    assert.deepEqual(ops(parse(stepMenuListHtml(typed, context({ strings: ja }))), '.step-menu-item'), ['wandas.audio.lowpass_filter']);
    // A-weighting by the word the Recipe presets use, and by its wandas name.
    for (const [language, filter] of [['ja', 'A特性'], ['en', 'A-weighting'], ['ja', 'a_weighting']] as const) {
        const found = parse(stepMenuListHtml({ ...typed, filter }, context({ strings: getStrings(language) })));
        const weighting = found.querySelector('[data-op="wandas.audio.a_weighting"]');
        assert.deepEqual([weighting?.querySelector('.step-menu-name')?.textContent, weighting?.querySelector('.step-menu-id')?.textContent], [language === 'ja' ? 'A特性' : 'A-weighting', 'a_weighting'],
            `Rule: a step goes by the word the page uses for it (#1156). Fix: stepShortName in stepLabels.ts, for "${filter}"`);
    }
});

test('on the comparison the region is set from the menu: here at the input, at an earlier place, or greyed once there is one', () => {
    const [, slice, welch] = recipeSteps(entry, 16000);
    const atInput = parse(stepMenuListHtml(stepMenuAt(entry, { recipe: entry }, null), context({ regionSettable: true })));
    assert.ok(atInput.querySelector(`[data-group="prepare"] [data-op="${TIME_SLICE}"]:not(.is-off)`));
    // After the spectrum, the nearest place a time signal is at.
    const later = parse(stepMenuListHtml(stepMenuAt(entry, { recipe: entry, sampleRate: 16000 }, welch.id), context({ regionSettable: true })));
    assert.equal(later.querySelector(`[data-group="earlier"] [data-op="${TIME_SLICE}"]`)?.getAttribute('data-after'), slice.id);
    const set = context({ regionSettable: true, state: { recipe: entry, regionRange: { start: 0, end: 1 } } });
    assert.ok(parse(stepMenuListHtml(stepMenuAt(entry, { recipe: entry }, null), set)).querySelector(`[data-group="off"] [data-op="${TIME_SLICE}"].is-off`));
    assert.equal(parse(stepMenuListHtml(stepMenuAt(entry, { recipe: entry }, null), context())).querySelector(`[data-op="${TIME_SLICE}"]`), null);
});

test('the menu keeps its typed filter in the field and is titled by the Frame here', () => {
    const root = parse(stepMenuHtml({ after: null, frame: INPUT_FRAME, filter: 'fil<ter' }, context()));
    assert.equal(root.querySelector<HTMLInputElement>('[data-step-menu-filter]')?.value, 'fil<ter');
    assert.equal(root.querySelector('.step-menu-title')?.textContent, strings.stepMenuTitle.replace('{frame}', INPUT_FRAME));
    assert.ok(root.querySelector('[data-step-menu] .step-menu-list'));
});

test('in the menu Esc closes it, and Enter in the filter adds the first operation unless it ends an IME composition', () => {
    const root = JSDOM.fragment('<input data-step-menu-filter><button class="step-menu-item"></button>');
    const filter = root.querySelector('input'), item = root.querySelector('button');
    const key = (name: string, target: Element | null, ime: Partial<Pick<KeyboardEvent, 'isComposing' | 'keyCode'>> = {}) => stepMenuKey({ key: name, target, isComposing: false, keyCode: 13, ...ime });
    assert.equal(key('Escape', item), 'close');
    assert.equal(key('Enter', filter), 'add-first');
    assert.equal(key('Enter', filter, { isComposing: true }), null);
    assert.equal(key('Enter', filter, { keyCode: 229 }), null);
    assert.equal(key('Enter', item), null, 'an item\'s own Enter presses it');
    assert.equal(key('a', filter), null);
});

test('an earlier place is judged at its own sampling rate: noct_synthesis is not offered before a resampling to 48 kHz', async () => {
    const { withStep, withParam, STEP_PARAMS } = await import('../shared/recipe/recipeSteps');
    const { catalogOperation } = await import('../shared/recipe/recipeCatalog');
    // 16 kHz files: welch → ifft → resampling to 48 kHz. ＋ at the end is a time signal at 48 kHz.
    const [, , welch] = recipeSteps(entry, 16000);
    const { recipe: inverse, id: ifft } = withStep(entry, welch.id, catalogOperation('wandas.spectral.ifft')!);
    const { recipe: resampled, id: resample } = withStep(inverse, ifft, catalogOperation('wandas.audio.resampling')!);
    const recipe = withParam(resampled, resample, STEP_PARAMS['wandas.audio.resampling'][0], 48000);
    const state = { recipe, sampleRate: 16000 };
    const root = parse(stepMenuListHtml(stepMenuAt(recipe, state, resample), context({ recipe, state })));
    // The spectrum before it is at 16 kHz: noct_synthesis is greyed there with why, not offered as "goes in before".
    assert.deepEqual(ops(root, '[data-group="earlier"] [data-op="wandas.spectral.noct_synthesis"]'), []);
    assert.deepEqual(ops(root, '[data-group="off"] [data-op="wandas.spectral.noct_synthesis"]'), ['wandas.spectral.noct_synthesis']);
});

test('the menu says that a filter goes in before the region on screen; with a step between that it cannot pass, before that step (#1418)', () => {
    const start = withoutSteps(entry, [recipeSteps(entry)[0].id]), [slice, welch] = recipeSteps(start);
    const says = (recipe: RecipeDocument, after: string, chosen = false): string | null | undefined => {
        const state = { recipe, sampleRate: 16000, regionRange: { start: 0.5, end: 1.5 } };
        return parse(stepMenuListHtml(stepMenuAt(recipe, state, after, chosen), context({ recipe, state }))).querySelector('[data-op="wandas.audio.highpass_filter"] .step-menu-hint')?.textContent;
    };
    const region = `${operationHint('wandas.audio.highpass_filter', 'en')} · ${strings.stepGoesBefore.replace('{step}', stepLabel(slice, strings, { regionRange: { start: 0.5, end: 1.5 } }))}`;
    assert.equal(says(start, welch.id), region);
    assert.equal(says(start, slice.id), region);
    for (const filter of ['highpass_filter', 'lowpass_filter', 'bandpass_filter', 'bandstop_filter', 'a_weighting']) {
        assert.equal(placeOfNew(start, `wandas.audio.${filter}`, slice.id), null, `Rule: a filter goes before the region's cut (docs/display-rules/R06.md). Fix: FILTERS_BEFORE_REGION in recipeSteps.ts, for ${filter}`);
    }
    assert.notEqual(says(start, slice.id, true), region, 'a place chosen after the region');
    assert.equal(says(start, welch.id, true), region, 'the spectrum takes no filter after it: the menu moves it, before the region');
    const { recipe, id } = withStep(start, slice.id, catalogOperation('wandas.audio.normalize')!);
    assert.equal(placeOfNew(recipe, 'wandas.audio.highpass_filter', id), id);
    assert.notEqual(says(recipe, id), region);
});

for (const lang of ['en', 'ja'] as const) test(`every operation of the catalog has a name and a hint beside its wandas name (${lang}, #1585)`, () => {
    const words = getStrings(lang), unnamed: string[] = [], called = new Map<string, string>();
    for (const { id } of WANDAS_OPERATIONS) {
        const name = id.split('.').at(-1)!, title = stepNamed(name, words);
        if (title === name || title.includes('_') || !operationHint(id, lang)) unnamed.push(id);
        // Two operations of different names are not called the same, or the list shows one name twice.
        const other = called.get(title);
        if (other && other !== name) unnamed.push(`${id} = ${other}`);
        called.set(title, name);
    }
    const root = parse(stepMenuListHtml(stepMenuAt(entry, { recipe: entry, sampleRate: 16000 }, recipeSteps(entry)[0].id), context({ recipe: entry, state: { recipe: entry, sampleRate: 16000 }, strings: words })));
    const twice = [...root.querySelectorAll('.step-menu-item')].map(item => [item.querySelector('.step-menu-name')?.textContent?.toLowerCase(), item.querySelector('.step-menu-hint')?.textContent?.toLowerCase()]).filter(([name, hint]) => name === hint);
    assert.deepEqual(twice, [], 'Rule: a name that says it all is not said again under itself (see docs/display-rules/R06.md). Fix: does in src/webview/runtime/steps/stepMenu.ts');
    assert.deepEqual(unnamed, [], 'Rule: a step is listed by what it does, with its wandas name small beside it (see docs/display-rules/R06.md). Fix: NAMES and HINTS in src/shared/recipe/operationGuide.ts, in both languages');
});
