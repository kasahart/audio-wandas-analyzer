import assert from 'node:assert/strict';
import { withoutRecipeEnding } from '../shared/recipe/recipeFileName';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { SKIPPED_ENDS_S } from '../shared/recipe/eventExclusion';
import { presetOf, presetRecipe, RECIPE_PRESETS } from '../shared/recipe/recipePresets';
import { catalogOperation } from '../shared/recipe/recipeCatalog';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';
import { recipeNodes, recipeSteps, withBypass, withParam, withStep, STEP_PARAMS } from '../shared/recipe/recipeSteps';
import { createStepBar, presetMenuHtml } from '../webview/runtime/steps/stepBar';

const entry = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8')) as RecipeDocument;
const preset = (id: string) => RECIPE_PRESETS.find(item => item.id === id)!;

test('the presets are the six one-input chains, the first the entry Recipe, and each runs at 16 and 48 kHz', () => {
    assert.deepEqual(RECIPE_PRESETS.map(item => item.id), ['spectrum', 'octave', 'spectrogram', 'level', 'loudness', 'roughness']);
    assert.equal(presetOf(entry)?.id, 'spectrum');
    for (const item of RECIPE_PRESETS) {
        for (const sampleRate of [16000, 48000]) {
            const broken = recipeSteps(item.recipe, { sampleRate, channels: 1 }).filter(step => step.invalid !== undefined);
            assert.deepEqual(broken.map(step => step.operation), [], `${item.id} at ${sampleRate} Hz`);
        }
    }
});

test('a chain is its preset whatever its region or node ids; an edit, a bypass or a new step makes it none', () => {
    const octave = presetRecipe(preset('octave'));
    assert.equal(presetOf(octave)?.id, 'octave');
    // The region's bounds are the comparison's, not the preset's.
    const sliced = JSON.parse(JSON.stringify(octave)) as RecipeDocument & { nodes: Array<{ operation: string; params: { entries: unknown[] } }> };
    sliced.nodes.find(node => node.operation === 'wandas.frame.time_slice')!.params.entries = [['start', 1], ['end', 2]];
    assert.equal(presetOf(sliced)?.id, 'octave');
    const bands = recipeSteps(octave).at(-1)!;
    assert.equal(presetOf(withParam(octave, bands.id, STEP_PARAMS[bands.operation][0], 40)), undefined);
    assert.equal(presetOf(withBypass(octave, bands.id, true)), undefined);
    assert.equal(presetOf(withStep(octave, null, catalogOperation('wandas.audio.normalize')!).recipe), undefined);
    // presetRecipe hands out a copy: editing it leaves the preset as generated.
    assert.notEqual(octave, preset('octave').recipe);
});

function mountBar(language: 'en' | 'ja' = 'en') {
    const dom = new JSDOM('<!doctype html><body><div id="hint-footer"></div></body>', { pretendToBeVisual: true });
    const globals = globalThis as unknown as Record<string, unknown>;
    globals['CSS'] = { escape: (text: string) => text.replace(/["\\]/g, '\\$&') };
    globals['HTMLInputElement'] = dom.window.HTMLInputElement;
    const strings = getStrings(language);
    const changes: RecipeDocument[] = [];
    const shown: string[] = [];
    const regions: unknown[] = [];
    const bar = createStepBar({
        document: dom.window.document, strings, mode: 'compare', presets: true,
        onChange: recipe => changes.push(recipe), onStepShown: id => shown.push(id), onRegionSet: region => regions.push(region),
    });
    dom.window.document.body.append(bar.element);
    const button = (): HTMLElement => bar.element.querySelector<HTMLElement>('[data-action="step-preset-open"]')!;
    const choose = (id: string): void => {
        button().click();
        bar.element.querySelector<HTMLElement>(`[data-step-preset-menu] [data-preset="${id}"]`)!.click();
    };
    return { dom, bar, strings, changes, shown, regions, button, choose, footer: () => dom.window.document.getElementById('hint-footer')?.textContent ?? '' };
}

test('the recipe button lists the presets by name and graph, and a choice replaces the chain as one edit ↶ takes back', () => {
    const { bar, strings, changes, shown, regions, button, choose, footer } = mountBar('ja');
    bar.set({ recipe: entry, sampleRate: 16000, channels: 1, regionRange: { start: 1, end: 2 } });
    assert.equal(button().textContent, 'レシピ: 平均スペクトル');
    button().click();
    const items = Array.from(bar.element.querySelectorAll('[data-step-preset-menu] [data-preset]'));
    assert.deepEqual(items.map(item => item.querySelector('.step-preset-name')?.textContent), ['平均スペクトル', '帯域別レベル（A特性、25 Hz–6.3 kHz）', '時間と周波数', 'レベルの時間変化', '聞こえの大きさ', '音の粗さ']);
    assert.equal(items[0].getAttribute('aria-checked'), 'true');
    assert.equal(items[1].querySelector('.step-preset-graph')?.textContent, strings.presetOctaveGraph);
    // Esc closes the menu without a change.
    bar.close();
    assert.equal(bar.element.querySelector('[data-step-preset-menu]'), null);

    choose('loudness');
    assert.equal(changes.length, 1);
    assert.equal(presetOf(changes[0])?.id, 'loudness');
    assert.equal(shown.at(-1), changes[0]['output']);
    assert.equal(button().textContent, 'レシピ: 聞こえの大きさ');
    assert.equal(footer(), '手順を「聞こえの大きさ」に置き換えました · ↶ で戻す');
    // The region stays.
    assert.deepEqual(regions, []);
    // Choosing the chain's own preset again changes nothing.
    choose('loudness');
    assert.equal(changes.length, 1);

    bar.element.querySelector<HTMLElement>('[data-action="step-undo"]')!.click();
    assert.equal(changes.at(-1), entry);
    assert.equal(button().textContent, 'レシピ: 平均スペクトル');
});

test('an edited preset reads "(edited)" after its name until it is that preset again', () => {
    const { bar, changes, button, choose } = mountBar('en');
    bar.set({ recipe: entry, sampleRate: 16000, channels: 1 });
    choose('octave');
    bar.element.querySelector<HTMLElement>('.step-chip:not([data-step-input]) [data-action="step-settings"]')!.click();
    bar.element.querySelector<HTMLElement>('[data-step-form] [data-action="step-bypass"]')!.click();
    assert.equal(button().textContent, 'Recipe: Band levels (A-weighted, 25 Hz–6.3 kHz) (edited)');
    assert.deepEqual([bar.recipeName(changes.at(-1)!), bar.recipeName(entry)], ['Band levels (A-weighted, 25 Hz–6.3 kHz) (edited)', 'Average spectrum'], 'Rule: a file is named as the button names the chain. Fix: recipeName in stepBar.ts');
    bar.element.querySelector<HTMLElement>('[data-action="step-undo"]')!.click();
    assert.equal(button().textContent, 'Recipe: Band levels (A-weighted, 25 Hz–6.3 kHz)');
    assert.equal(presetOf(changes.at(-1))?.id, 'octave');
});

test('every preset runs in the Web version: none of its steps needs a package the runtime may lack, so none is greyed', () => {
    for (const item of RECIPE_PRESETS) {
        for (const node of recipeNodes(item.recipe)) assert.deepEqual(catalogOperation(node.operation)?.needs ?? [], [], `${item.id}: ${node.operation}`);
    }
    assert.doesNotMatch(presetMenuHtml(entry, getStrings('en'), new Set(['librosa', 'mosqito'])), /is-off/);
    // After the presets the menu opens a recipe file of one's own, and saves the bar's chain, where the bar offers them (#1050, #1150).
    const withOpen = presetMenuHtml(entry, getStrings('en'), new Set(), { open: true, save: true });
    assert.match(withOpen, /data-action="step-open-recipe"[^>]*><span class="step-preset-name">Open recipe…<\/span>/);
    assert.ok(withOpen.lastIndexOf('data-action="step-preset"') < withOpen.indexOf('data-action="step-open-recipe"'));
    assert.ok(withOpen.indexOf('data-action="step-open-recipe"') < withOpen.indexOf('data-action="step-save-recipe"'));
    assert.doesNotMatch(presetMenuHtml(entry, getStrings('en')), /step-open-recipe|step-save-recipe|step-menu-sep/);
});

test('↶ after a preset shows the step that was on screen before it, and ↷ the preset\'s last step again', () => {
    const { bar, shown, choose } = mountBar('en');
    const steps = recipeSteps(entry);
    const before = steps[steps.length - 1].id;
    bar.set({ recipe: entry, sampleRate: 16000, channels: 1, stage: before });
    choose('loudness');
    const loudness = presetRecipe(preset('loudness'));
    assert.equal(shown.at(-1), loudness['output']);
    bar.element.querySelector<HTMLElement>('[data-action="step-undo"]')!.click();
    assert.equal(shown.at(-1), before);
    bar.element.querySelector<HTMLElement>('[data-action="step-redo"]')!.click();
    assert.equal(shown.at(-1), loudness['output']);
});

test('the recipe menu is used from the keyboard: ↓ ↑ Home End move between presets, Esc closes it', () => {
    const { dom, bar, button } = mountBar('en');
    bar.set({ recipe: entry, sampleRate: 16000, channels: 1 });
    button().click();
    const doc = dom.window.document;
    const focused = (): string | null => (doc.activeElement as HTMLElement | null)?.getAttribute('data-preset') ?? null;
    assert.equal(focused(), 'spectrum');
    const key = (name: string): void => { doc.activeElement?.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true })); };
    key('ArrowDown');
    assert.equal(focused(), 'octave');
    key('ArrowUp');
    key('ArrowUp');
    assert.equal(focused(), 'roughness');
    key('Home');
    assert.equal(focused(), 'spectrum');
    key('End');
    assert.equal(focused(), 'roughness');
    key('Escape');
    assert.equal(bar.element.querySelector('[data-step-preset-menu]'), null);
    assert.equal(doc.activeElement, button());
});

test('with a step\'s form open, a press on another step shows that step and puts the form away: open, it would keep the pressed step unmarked', () => {
    const { dom, strings } = mountBar();
    const steps = recipeSteps(entry), picked: string[] = [];
    const bar = createStepBar({
        document: dom.window.document, strings, mode: 'compare', onChange: () => undefined, onStepShown: () => undefined, onRegionSet: () => undefined,
        onStepSelect: step => { picked.push(step.id); bar.set({ recipe: entry, sampleRate: 16000, channels: 1, stage: step.id }); },
    });
    dom.window.document.body.append(bar.element);
    bar.set({ recipe: entry, sampleRate: 16000, channels: 1, stage: steps[0].id });
    bar.element.querySelector<HTMLElement>('[data-action="step-settings"]')!.click();
    assert.ok(bar.element.querySelector('[data-step-form]'));
    const last = steps.at(-1)!.id;
    bar.element.querySelector<HTMLElement>(`[data-step-hold="${last}"]`)!.click();
    assert.deepEqual(picked, [last]);
    assert.equal(bar.element.querySelector('[data-step-form]'), null, 'Fix: src/webview/runtime/steps/stepBar.ts, the click on [data-step-hold]');
    assert.equal(bar.element.querySelector('.step-chip.is-current')?.getAttribute('data-step-id'), last);
});

test('a region changed on another screen comes to the bar as one edit ↶ takes back, once there is a chain', () => {
    const why = 'Rule: 区間は一つ (docs/display-rules.md): ↶ in Compare takes back a region set in Tracks too. Fix: follow in src/webview/runtime/steps/stepBar.ts';
    const { bar, regions } = mountBar();
    const region = { start: 1, end: 2 };
    assert.equal(bar.follow({ recipe: null, regionRange: region }), false, 'no chain yet: nothing to edit');
    assert.equal(bar.follow({ recipe: entry, sampleRate: 16000, channels: 1, regionRange: region }), true, why);
    assert.deepEqual(regions, [region], why);
    assert.equal(bar.follow({ recipe: entry, sampleRate: 16000, channels: 1, regionRange: region }), false, 'the same region again is no edit');
    bar.element.querySelector<HTMLElement>('[data-action="step-undo"]')!.click();
    assert.deepEqual(regions, [region, null], why);
});

test('the recipe menu saves the chain on the bar, and says what the file alone computes otherwise (R1)', () => {
    for (const language of ['en', 'ja'] as const) {
        const words = getStrings(language);
        const item = new JSDOM(presetMenuHtml(entry, words, new Set(), { save: true })).window.document.querySelector('[data-action="step-save-recipe"]');
        const hint = item?.getAttribute('data-hint') ?? '';
        assert.ok(hint.includes(`${SKIPPED_ENDS_S}`) && hint.includes('.recipe.json'), `Rule: where a Recipe is written out it says that it also uses the ends Compare leaves out (see docs/display-rules.md R1). Fix: hintSaveSteps in strings.ts (${language})`);
        // The Tracks item is another Recipe: it says so (a chain made in Compare is not in it).
        assert.match(words.hintSaveRecipe, language === 'ja' ? /重ねる/u : /Compare/, 'Rule: two Recipes that differ are told apart where they are saved (#1150). Fix: hintSaveRecipe in strings.ts');
        assert.notEqual(words.btnSaveRecipe, words.btnSaveSteps);
    }
});

test('a recipe opened from a file is named after it in the files made of it, without its ending, and says once it is edited', () => {
    const rule = 'Rule: a file is named as the button names the chain. Fix: recipeName in stepBar.ts';
    const { bar, button } = mountBar('en');
    const opened = presetRecipe(preset('octave')), other = { ...opened, nodes: recipeNodes(opened).slice(0, -1), output: recipeNodes(opened).at(-2)!.id } as RecipeDocument;
    bar.set({ recipe: entry, sampleRate: 16000, channels: 1 });
    bar.edit(other, '', undefined, 'a.json b.recipe.json');
    assert.equal(button().textContent, 'Recipe: a.json b.recipe.json');
    assert.equal(bar.recipeName(other, withoutRecipeEnding), 'a.json b', rule);
    const edited = { ...other, nodes: recipeNodes(other).slice(0, -1), output: recipeNodes(other).at(-2)!.id } as RecipeDocument;
    assert.equal(bar.recipeName(edited, withoutRecipeEnding), 'a.json b (edited)', rule);
});
