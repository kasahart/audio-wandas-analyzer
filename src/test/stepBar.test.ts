import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { recipeSteps, TIME_SLICE, withBypass, withoutSteps, withStep } from '../shared/recipe/recipeSteps';
import { catalogOperation } from '../shared/recipe/recipeCatalog';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';
import { createStepBar } from '../webview/runtime/steps/stepBar';

const entry = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as RecipeDocument;
const strings = getStrings('en');

/** A step bar on a page of its own (jsdom), with the browser globals the bar reads. */
function mountBar(mode: 'entry' | 'compare' = 'compare', presets = false) {
    const dom = new JSDOM('<!doctype html><body><div id="hint-footer"></div></body>', { pretendToBeVisual: true });
    const globals = globalThis as unknown as Record<string, unknown>;
    globals['CSS'] = { escape: (text: string) => text.replace(/["\\]/g, '\\$&') };
    globals['HTMLInputElement'] = dom.window.HTMLInputElement;
    globals['Event'] = dom.window.Event;
    const errors: string[] = [];
    dom.window.addEventListener('error', event => errors.push(event.message));
    const changes: RecipeDocument[] = [];
    const shown: string[] = [];
    const bar = createStepBar({ document: dom.window.document, strings, mode, presets, onChange: recipe => changes.push(recipe), onRegionSet: () => undefined, onStepSelect: () => undefined, onStepShown: id => shown.push(id) });
    dom.window.document.body.append(bar.element);
    const type = (selector: string, value: string): void => {
        const input = bar.element.querySelector<HTMLInputElement>(selector);
        assert.ok(input, selector);
        input.value = value;
        input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    };
    return { dom, bar, errors, changes, shown, type, footer: () => dom.window.document.getElementById('hint-footer')?.textContent ?? '' };
}

test('a cross-channel step\'s form checks its values beside the reference choice, which has none', () => {
    const operation = catalogOperation('wandas.audio.cross_correlation');
    assert.ok(operation);
    const { recipe, id } = withStep(entry, null, operation);
    const { bar, errors, type, footer } = mountBar();
    bar.set({ recipe, sampleRate: 16000, channels: 2 });
    bar.element.querySelector<HTMLElement>(`[data-action="step-settings"][data-step="${id}"]`)?.click();
    assert.ok(bar.element.querySelector('[data-step-form] .step-reference'), 'the form has the reference choice');
    type('[data-step-param="max_lag"]', '');
    assert.deepEqual(errors, []);
    assert.equal(bar.element.querySelector<HTMLButtonElement>('[data-step-form] [data-action="step-apply"]')?.disabled, true);
    assert.equal(footer(), strings.stepNeedValue);
    assert.equal(bar.element.querySelector('[data-step-form] .step-reference')?.classList.contains('is-invalid'), false);
});

test('a step\'s settings are applied from its form, and the chips take the edit at once', () => {
    const { dom, bar, changes } = mountBar('entry');
    bar.set({ recipe: entry, sampleRate: 16000 });
    const gear = bar.element.querySelector<HTMLElement>('.step-chip [data-action="step-settings"]');
    const stepId = gear?.getAttribute('data-step');
    gear?.click();
    const cutoff = bar.element.querySelector<HTMLInputElement>('[data-step-form] [data-step-param="cutoff"]');
    assert.ok(cutoff);
    cutoff.value = '40';
    cutoff.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    assert.equal(changes.length, 1);
    assert.equal(bar.element.querySelector('[data-step-form]'), null);
    assert.match(bar.element.querySelector(`[data-step-id="${stepId}"] .step-body`)?.textContent ?? '', /40 Hz/);
    // ↶ takes it back.
    bar.element.querySelector<HTMLElement>('[data-action="step-undo"]')?.click();
    assert.equal(changes.length, 2);
    assert.equal(changes[1], entry);
});

test('↶ and ↷ show the step that was on show in the state they go back to, not the one pressed since', () => {
    const { dom, bar, changes, shown } = mountBar();
    const steps = recipeSteps(entry).map(step => step.id);
    const filter = steps[0], spectrum = steps[steps.length - 1];
    bar.set({ recipe: entry, sampleRate: 16000, stage: spectrum });
    bar.element.querySelector(`[data-step-hold="${filter}"]`)?.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'm', bubbles: true }));
    assert.equal(changes.length, 1, 'an edit while the spectrum is on show');
    // Then the filter's own step is pressed to look at it.
    bar.set({ recipe: changes[0], sampleRate: 16000, stage: filter });
    bar.element.querySelector<HTMLElement>('[data-action="step-undo"]')?.click();
    const rule = 'Rule: what ↶ or ↷ goes back to is on screen as it was. Fix: stepBar.ts travel, the snapshot\'s stage.';
    assert.deepEqual(shown, [spectrum], rule);
    bar.element.querySelector<HTMLElement>('[data-action="step-redo"]')?.click();
    assert.deepEqual(shown, [spectrum, filter], rule);
    // The step already on show is not shown anew (its zoom would be lost).
    bar.set({ recipe: changes[0], sampleRate: 16000, stage: spectrum });
    bar.element.querySelector<HTMLElement>('[data-action="step-undo"]')?.click();
    assert.deepEqual(shown, [spectrum, filter]);
});

test('a chain opened from a file is named after the file, and after it as edited once changed; ↶ brings the name before it back', () => {
    const { bar } = mountBar('compare', true);
    const name = (): string => bar.element.querySelector('.step-preset-label')?.textContent ?? '';
    bar.set({ recipe: entry, sampleRate: 16000 });
    const before = name();
    const { recipe } = withStep(entry, null, catalogOperation('wandas.audio.remove_dc')!);
    bar.edit(recipe, 'opened', undefined, 'my chain');
    assert.equal(name(), strings.stepPresetButton.replace('{name}', 'my chain'));
    const steps = recipeSteps(recipe);
    bar.element.querySelector(`[data-step-hold="${steps[0].id}"]`)?.dispatchEvent(new (bar.element.ownerDocument.defaultView!.KeyboardEvent)('keydown', { key: 'm', bubbles: true }));
    assert.equal(name(), strings.stepPresetButton.replace('{name}', strings.stepPresetEdited.replace('{name}', 'my chain')));
    for (let step = 0; step < 2; step++) bar.element.querySelector<HTMLElement>('[data-action="step-undo"]')?.click();
    assert.equal(name(), before);
});

test('the conditions a figure is of are said in words, for its PNG: the steps that run up to the one shown, and the region (D15)', () => {
    const { bar } = mountBar();
    const steps = recipeSteps(entry), chips = (): string[] => Array.from(bar.element.querySelectorAll('.step-chip[draggable="true"] .step-chip-text'), chip => chip.textContent ?? '');
    bar.set({ recipe: entry, sampleRate: 16000, stage: steps.at(-1)!.id });
    assert.equal(bar.conditions(), `${[strings.stepInput, ...chips()].join(' → ')} · ${strings.stepRegion} ${strings.stepAll}`);
    const regionRange = { start: 0.5, end: 1.5 }, slice = steps.find(step => step.operation === TIME_SLICE)!;
    bar.set({ recipe: entry, sampleRate: 16000, stage: slice.id, regionRange });
    assert.match(bar.conditions(), new RegExp(` · ${strings.stepRegion} 0\\.50?–1\\.50? s$`, 'u'));
    // A region longer than the recordings: the stretch computed is the one said.
    bar.set({ recipe: entry, sampleRate: 16000, stage: slice.id, regionRange, regionReached: { start: 0.5, end: 1.2 } });
    assert.match(bar.conditions(), new RegExp(` · ${strings.stepRegion} 0\\.50?–1\\.20? s$`, 'u'));
    // What is of the whole recording says so: the input (as any step before the slice), and a chain with the slice bypassed.
    const why = 'Rule: a PNG says the conditions its figure was computed under (D15). Fix: conditions in src/webview/runtime/steps/stepBar.ts';
    bar.set({ recipe: entry, sampleRate: 16000, stage: 'node-input', regionRange });
    assert.equal(bar.conditions(), `${strings.stepInput} · ${strings.stepRegion} ${strings.stepAll}`, why);
    bar.set({ recipe: withBypass(entry, slice.id, true), sampleRate: 16000, stage: steps.at(-1)!.id, regionRange });
    assert.ok(bar.conditions().endsWith(` · ${strings.stepRegion} ${strings.stepAll}`), why);
});

test('one thing is open in the bar at a time: ＋ or a step\'s … closes the recipe menu, and a chip pressed closes any of them and is marked', () => {
    const { bar } = mountBar('compare', true);
    const steps = recipeSteps(entry);
    bar.set({ recipe: entry, sampleRate: 16000, stage: steps.at(-1)!.id });
    const press = (selector: string): void => bar.element.querySelector<HTMLElement>(selector)!.click();
    const presets = (): Element | null => bar.element.querySelector('[data-step-preset-menu]');
    for (const other of ['[data-action="step-add"]', '[data-action="step-settings"]']) {
        press('[data-action="step-preset-open"]');
        assert.ok(presets());
        press(other);
        assert.equal(presets(), null, 'Fix: presetOpen in src/webview/runtime/steps/stepBar.ts');
        bar.close();
    }
    press('[data-action="step-preset-open"]');
    press(`[data-step-hold="${steps[0].id}"]`);
    assert.deepEqual([presets(), bar.opened()], [null, false]);
    bar.dispose();
});

test('a step pressed and ↶ before the screen has drawn it (a busy page): ↶ still shows the step that was on show', () => {
    const { dom, bar, shown } = mountBar();
    const steps = recipeSteps(entry).map(step => step.id);
    const filter = steps[0], spectrum = steps[steps.length - 1];
    bar.set({ recipe: entry, sampleRate: 16000, stage: spectrum });
    bar.element.querySelector(`[data-step-hold="${filter}"]`)?.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'm', bubbles: true }));
    // The screen hands the bar its state at its next frame; none comes between the two presses here.
    bar.element.querySelector<HTMLElement>(`[data-step-hold="${filter}"]`)?.click();
    bar.element.querySelector<HTMLElement>('[data-action="step-undo"]')?.click();
    const rule = 'Rule: what ↶ or ↷ goes back to is on screen as it was. Fix: stepBar.ts, a step pressed is the bar\'s state at once (onShow).';
    assert.deepEqual(shown, [spectrum], rule);
    bar.element.querySelector<HTMLElement>('[data-action="step-redo"]')?.click();
    assert.deepEqual(shown, [spectrum, filter], rule);
});

test('Delete on a chip removes its step, M bypasses it; a button naming no step does nothing', () => {
    const { dom, bar, changes, footer } = mountBar('entry');
    bar.set({ recipe: entry, sampleRate: 16000 });
    const key = (id: string, name: string): void => {
        bar.element.querySelector(`[data-step-hold="${id}"]`)?.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: name, bubbles: true }));
    };
    const [first] = Array.from(bar.element.querySelectorAll('.step-chip[draggable="true"]'), chip => chip.getAttribute('data-step-id') ?? '');
    key(first, 'm');
    assert.equal(changes.length, 1);
    assert.equal(bar.element.querySelector(`[data-step-id="${first}"]`)?.classList.contains('is-bypassed'), true);
    assert.match(footer(), /HPF/);
    key(first, 'Delete');
    assert.equal(changes.length, 2);
    assert.equal(bar.element.querySelector(`[data-step-id="${first}"]`), null);
    const stray = dom.window.document.createElement('button');
    stray.setAttribute('data-action', 'step-remove');
    bar.element.append(stray);
    stray.click();
    assert.equal(changes.length, 2);
});


test('M leaves the region alone: it is on or off for the app, by its ×', () => {
    const { dom, bar, changes } = mountBar('entry');
    const slice = recipeSteps(entry).find(step => step.operation === TIME_SLICE)!.id;
    bar.set({ recipe: entry, sampleRate: 16000, regionRange: { start: 0.5, end: 1.5 } });
    const chip = bar.element.querySelector(`[data-step-hold="${slice}"]`);
    assert.ok(chip, 'the region has a chip');
    chip.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'm', bubbles: true }));
    assert.equal(changes.length, 0, 'Rule: 重ねるの区間のチップに「一時的に外す」はありません (docs/display-rules.md). Fix: bypass in src/webview/runtime/steps/stepBar.ts');
});

test('the same chain handed in again keeps the bar\'s elements, so a step pressed while playback repaints still gets its click (#960)', () => {
    const { bar } = mountBar();
    bar.set({ recipe: entry, sampleRate: 16000, stage: undefined });
    const step = bar.element.querySelector('.step-body');
    assert.ok(step);
    // The compare view hands the bar its state on every frame of playback: nothing changed, nothing is rebuilt.
    for (let frame = 0; frame < 3; frame++) bar.set({ recipe: entry, sampleRate: 16000, stage: undefined });
    assert.equal(bar.element.querySelector('.step-body'), step, 'Rule: the step bar is rebuilt only when what it shows changes (see stepBar.ts render). Fix: compare the new HTML with the last drawn before replacing it.');
    // A change (another step shown) is drawn.
    const id = bar.element.querySelector('[data-step-id]')?.getAttribute('data-step-id') ?? undefined;
    bar.set({ recipe: entry, sampleRate: 16000, stage: id });
    assert.notEqual(bar.element.querySelector('.step-body'), step);
});

test('a step\'s … holds what is done to it: skip and back, earlier and later (off at an end), a step after it, Remove (D04)', () => {
    const { bar, changes } = mountBar();
    bar.set({ recipe: entry, sampleRate: 16000 });
    const order = (): string[] => Array.from(bar.element.querySelectorAll('.step-chip[draggable="true"]'), chip => chip.getAttribute('data-step-id') ?? '');
    const [filter, spectrum] = order();
    const gear = (id: string): void => bar.element.querySelector<HTMLElement>(`.step-chip [data-action="step-settings"][data-step="${id}"]`)!.click();
    const tool = (action: string): HTMLButtonElement => bar.element.querySelector<HTMLButtonElement>(`[data-step-form] [data-action="${action}"]`)!;
    gear(filter);
    assert.equal(tool('step-earlier').disabled, true);
    assert.equal(tool('step-later').disabled, false);
    // The region stands in the chain without a chip while none is set: a step added here goes after it.
    assert.equal(tool('step-insert').getAttribute('data-after'), recipeSteps(entry)[1].id);
    tool('step-later').click();
    assert.deepEqual(order(), [spectrum, filter]);
    assert.ok(bar.element.querySelector(`[data-step-form="${filter}"]`), 'its form stays open, to go on moving it');
    assert.equal(tool('step-later').disabled, true);
    tool('step-earlier').click();
    assert.deepEqual(order(), [filter, spectrum]);
    const back = 'Rule: a step moved and moved back leaves the region without a chip where it stood. Fix: shift() in src/webview/runtime/steps/stepBar.ts';
    assert.deepEqual(recipeSteps(changes.at(-1)!).map(step => step.id), recipeSteps(entry).map(step => step.id), back);
    // The other order: the step after the region goes earlier, then later again.
    gear(spectrum);
    tool('step-earlier').click();
    assert.deepEqual(order(), [spectrum, filter]);
    assert.deepEqual(recipeSteps(changes.at(-1)!)[1].id, recipeSteps(entry)[1].id, back);
    tool('step-later').click();
    assert.deepEqual(recipeSteps(changes.at(-1)!).map(step => step.id), recipeSteps(entry).map(step => step.id), back);
    gear(filter);
    assert.equal(tool('step-bypass').textContent, strings.stepBypassStart);
    tool('step-bypass').click();
    assert.equal(bar.element.querySelector(`[data-step-id="${filter}"]`)?.classList.contains('is-bypassed'), true);
    assert.equal(bar.element.querySelector('[data-step-form]'), null);
    gear(filter);
    assert.equal(tool('step-bypass').textContent, strings.stepBypassEnd);
    tool('step-remove').click();
    assert.deepEqual(order(), [spectrum]);
});

test('the list of a short row shows a step, or opens its …', () => {
    const { bar } = mountBar();
    bar.set({ recipe: entry, sampleRate: 16000 });
    const press = (selector: string): void => bar.element.querySelector<HTMLElement>(selector)!.click();
    const filter = recipeSteps(entry)[0].id;
    press('[data-action="step-list"]');
    assert.ok(bar.element.querySelector('[data-step-list-menu]'));
    press(`[data-step-list-menu] [data-action="step-settings"][data-step="${filter}"]`);
    assert.equal(bar.element.querySelector('[data-step-list-menu]'), null);
    assert.ok(bar.element.querySelector(`[data-step-form="${filter}"]`));
    press('[data-action="step-list"]');
    assert.equal(bar.close(), true, 'Esc closes the list');
    assert.equal(bar.element.querySelector('[data-step-list-menu]'), null);
});

test('a filter added from ＋ goes before the region\'s cut, with a region on screen or none; a place chosen after the region stays (#1418)', () => {
    const rule = 'Rule: a filter from ＋ is put before the region\'s cut (docs/display-rules/R06.md). Fix: placeOfNew in src/shared/recipe/recipeSteps.ts and menuPlace in src/webview/runtime/steps/stepMenu.ts';
    const names = (recipe: RecipeDocument): string[] => recipeSteps(recipe).map(step => step.name);
    // The chains the app starts with: the region first, then the spectrum.
    const start = withoutSteps(entry, [recipeSteps(entry)[0].id]), [slice] = recipeSteps(start);
    assert.deepEqual(names(start), ['time_slice', 'welch']);
    for (const regionRange of [undefined, { start: 0.5, end: 1.5 }]) {
        const { bar, changes } = mountBar();
        const press = (selector: string): void => { const item = bar.element.querySelector<HTMLElement>(selector); assert.ok(item, selector); item.click(); };
        bar.set({ recipe: start, sampleRate: 16000, ...(regionRange ? { regionRange } : {}) });
        const add = (name: string): void => { press('[data-action="step-add"]'); press(`[data-op="wandas.audio.${name}"]`); };
        add('highpass_filter');
        assert.deepEqual(names(changes.at(-1)!), ['highpass_filter', 'time_slice', 'welch'], rule);
        add('a_weighting');
        assert.deepEqual(names(changes.at(-1)!), ['highpass_filter', 'a_weighting', 'time_slice', 'welch'], `the order they were added in. ${rule}`);
        // Anything else stays where the menu says.
        add('normalize');
        assert.deepEqual(names(changes.at(-1)!), ['highpass_filter', 'a_weighting', 'time_slice', 'normalize', 'welch']);
        bar.dispose();
        if (!regionRange) continue;
        const [, welch] = recipeSteps(start);
        // "Add a step after this": after the region it stays there; after the spectrum, where no filter fits, that place is the menu's own.
        for (const [chip, order, why] of [
            [slice, ['time_slice', 'lowpass_filter', 'welch'], 'chosen: a step after the region'],
            [welch, ['lowpass_filter', 'time_slice', 'welch'], `after the spectrum: as from ＋. ${rule}`],
        ] as const) {
            const other = mountBar();
            other.bar.set({ recipe: start, sampleRate: 16000, regionRange });
            other.bar.element.querySelector<HTMLElement>(`[data-action="step-settings"][data-step="${chip.id}"]`)!.click();
            other.bar.element.querySelector<HTMLElement>('[data-step-form] [data-action="step-insert"]')!.click();
            other.bar.element.querySelector<HTMLElement>('[data-op="wandas.audio.lowpass_filter"]')!.click();
            assert.deepEqual(names(other.changes.at(-1)!), order, why);
            other.bar.dispose();
        }
    }
});

/** The bar with its high-pass filter's settings open, the average spectrum after it on screen. */
function mountFilter() {
    const mounted = mountBar(), { bar } = mounted;
    const [filter, spectrum] = ['wandas.audio.highpass_filter', 'wandas.audio.welch'].map(operation => recipeSteps(entry).find(step => step.operation === operation)!.id);
    const show = (recipe: RecipeDocument, stage: string): void => bar.set({ recipe, stage, sampleRate: 16000, channels: 1 });
    const gear = (): void => bar.element.querySelector<HTMLElement>(`[data-action="step-settings"][data-step="${filter}"]`)!.click();
    const cutoff = (recipe: RecipeDocument | undefined): unknown => recipeSteps(recipe!).find(step => step.id === filter)?.params.cutoff;
    return { ...mounted, filter, spectrum, show, gear, cutoff };
}
const onFilter = (document: Document, told: () => void) => createStepBar({ document, strings, mode: 'compare', onChange: () => undefined, onStepShown: () => undefined, onFilter: told });

test('a cutoff moved by its handle, by the keys or in the field gives the same step: the field follows, and it runs once, when let go (#1435)', () => {
    const { bar, changes, show, gear, spectrum, cutoff, type } = mountFilter();
    show(entry, spectrum);
    assert.equal(bar.filter(), null, 'no settings are open');
    gear();
    assert.deepEqual(bar.filter()?.cutoffs, [{ name: 'cutoff', hz: 20 }]);
    for (const hz of [80, 90, 123.456]) bar.moveCutoff('cutoff', hz);
    assert.equal(bar.element.querySelector<HTMLInputElement>('[data-step-param="cutoff"]')?.value, '123');
    assert.equal(changes.length, 0, 'nothing runs while it moves');
    bar.settle();
    assert.deepEqual(changes.map(cutoff), [123]);
    assert.deepEqual(bar.filter()?.cutoffs, [{ name: 'cutoff', hz: 123 }], 'the settings stay open');
    bar.settle();
    assert.equal(changes.length, 1, 'let go where it was, nothing runs');
    // Typed: the curve follows before Apply, and Apply gives the same Recipe as the handle.
    const byHandle = JSON.stringify(changes[0]);
    bar.element.querySelector<HTMLElement>('[data-action="step-undo"]')!.click();
    gear();
    type('[data-step-param="cutoff"]', '123');
    assert.equal(bar.filter()?.cutoffs[0].hz, 123);
    bar.element.querySelector<HTMLElement>('[data-action="step-apply"]')!.click();
    assert.equal(JSON.stringify(changes.at(-1)), byHandle);
    assert.equal(bar.filter(), null, 'Apply closes the settings');
});

test('a filter has a curve only while its settings make one and what is on screen went through it (#1435)', () => {
    const { bar, show, gear, spectrum, filter, type } = mountFilter();
    show(entry, spectrum);
    gear();
    for (const typed of ['', '0', '8000']) { type('[data-step-param="cutoff"]', typed); assert.equal(bar.filter(), null, `"${typed}"`); }
    bar.moveCutoff('cutoff', 100);
    assert.equal(bar.element.querySelector<HTMLInputElement>('[data-step-param="cutoff"]')?.value, '8000', 'a value that makes no filter is the form\'s to put right');
    bar.close();
    show(withBypass(entry, filter, true), spectrum);
    gear();
    assert.equal(bar.filter(), null, 'a step skipped does nothing to the spectrum');
    bar.close();
    show(entry, 'node-input');
    gear();
    assert.equal(bar.filter(), null, 'the recording as it comes in went through no filter');
});

test('a filter shown by its own waveform offers the spectrum after it, keeping its settings open with what was typed (#1435)', () => {
    const { dom, spectrum, filter } = mountFilter();
    let told = 0;
    const bar = onFilter(dom.window.document, () => { told += 1; });
    dom.window.document.body.append(bar.element);
    bar.set({ recipe: entry, stage: filter, sampleRate: 16000, channels: 1 });
    bar.element.querySelector<HTMLElement>(`[data-action="step-settings"][data-step="${filter}"]`)!.click();
    const field = (): HTMLInputElement => bar.element.querySelector<HTMLInputElement>('[data-step-param="cutoff"]')!;
    field().value = '50';
    field().dispatchEvent(new dom.window.Event('input', { bubbles: true }));
    const offered = bar.element.querySelector<HTMLElement>('[data-action="step-filter-spectrum"]');
    assert.equal(offered?.dataset.step, spectrum);
    told = 0;
    offered?.click();
    assert.ok(told > 0, 'the curve is drawn');
    assert.equal(field().value, '50');
    assert.deepEqual(bar.filter()?.cutoffs, [{ name: 'cutoff', hz: 50 }]);
    assert.equal(bar.element.querySelector('[data-action="step-filter-spectrum"]'), null, 'it is on screen now');
    // A press on a handle, which stands on the plot, is no press outside the settings; one anywhere else is.
    const handle = dom.window.document.createElement('div');
    handle.dataset.filterHandle = 'cutoff';
    dom.window.document.body.append(handle);
    handle.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }));
    assert.ok(bar.filter());
    dom.window.document.body.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }));
    assert.equal(bar.filter(), null);
});

test('an edit of the whole comparison is one undo, puts back what the bar does not hold, and brings no event back', () => {
    const dom = new JSDOM('<!doctype html><body><div id="hint-footer"></div></body>', { pretendToBeVisual: true });
    // What another screen holds: the bar has not been handed the region set there since it was last drawn.
    let page = { recipe: entry, region: { start: 1, end: 2 } as { start: number; end: number } | null, stage: undefined as string | undefined, beside: 'before' };
    const put: Array<[unknown, unknown]> = [];
    const bar = createStepBar({
        document: dom.window.document, strings, mode: 'compare', onChange: recipe => { page = { ...page, recipe }; }, onRegionSet: region => { page = { ...page, region }; }, onStepShown: stage => { page = { ...page, stage }; },
        whole: { now: () => page, put: (target, here) => { put.push([target, here]); page = { ...page, beside: String(target) }; } },
    });
    dom.window.document.body.append(bar.element);
    bar.set({ recipe: entry, sampleRate: 16000 });
    assert.equal(bar.wholeLast(), false);
    const step = recipeSteps(entry)[0].id, kept = { ...withBypass(entry, step, true), 'wavegaze.excluded': { 'node-1|/a.wav#*': [2] } } as RecipeDocument;
    bar.whole({ recipe: kept, region: { start: 0, end: 0.5 }, stage: step, beside: 'kept' });
    assert.equal(dom.window.document.getElementById('hint-footer')?.textContent, '', 'who asked for the change says it, once');
    assert.deepEqual(put, [['kept', 'before']]);
    assert.deepEqual(page, { recipe: kept, region: { start: 0, end: 0.5 }, stage: step, beside: 'kept' }, 'Rule: the kept steps come back as they were kept. Fix: whole in stepBar.ts');
    assert.equal(bar.wholeLast(), true);
    // A step edited since is its own undo.
    bar.edit(entry, 'edited');
    assert.equal(bar.wholeLast(), false);
    const press = (action: string): void => bar.element.querySelector<HTMLElement>(`[data-action="${action}"]`)?.click();
    press('step-undo');
    assert.equal(put.length, 1, 'the undo of a step puts back no more than the step');
    assert.equal(page.recipe, kept);
    press('step-undo');
    assert.deepEqual(put.at(-1), ['before', 'kept']);
    assert.deepEqual([page.recipe, page.region, page.beside], [entry, { start: 1, end: 2 }, 'before'], 'the region set on another screen too');
    press('step-redo');
    assert.deepEqual(put.at(-1), ['kept', 'before']);
    assert.deepEqual([page.recipe, page.region, page.stage], [kept, { start: 0, end: 0.5 }, step]);
    bar.undoWhole();
    assert.equal(page.beside, 'before');
    bar.dispose();
});

test('a change of what is compared made outside the bar is one undo that says what, on any screen and with a list in focus', () => {
    const dom = new JSDOM('<!doctype html><body><div id="hint-footer"></div><select id="list"></select><input id="field"></body>', { pretendToBeVisual: true });
    const document = dom.window.document, said: string[] = [], put: Array<[unknown, unknown]> = [], shown: string[] = [];
    let page = { recipe: entry, region: null as { start: number; end: number } | null, stage: undefined as string | undefined, beside: 'a' };
    let anywhere = true, missed = false;
    const bar = createStepBar({
        document, strings, mode: 'compare', onChange: recipe => { page = { ...page, recipe }; }, onRegionSet: region => { page = { ...page, region }; }, onStepShown: stage => { shown.push(stage); }, notify: text => said.push(text),
        whole: { now: () => page, put: (target, here) => { put.push([target, here]); page = { ...page, beside: String(target) }; return target === 'gone' ? 'x is not here.' : undefined; }, anywhere: () => anywhere, missed: () => missed },
    });
    document.body.append(bar.element);
    bar.set({ recipe: entry, sampleRate: 16000 });
    const change = (beside: string, what: string): (() => boolean) => { const before = bar.snapshot()!; page = { ...page, beside }; return bar.noticed(before, what); };
    const key = (target: HTMLElement, shift = false): boolean => { (document.activeElement as HTMLElement | null)?.blur(); target.focus(); const event = new dom.window.KeyboardEvent('keydown', { key: shift ? 'Z' : 'z', ctrlKey: true, shiftKey: shift, bubbles: true, cancelable: true }); target.dispatchEvent(event); return event.defaultPrevented; };
    change('b', 'base');
    assert.equal(bar.wholeLast(), false, 'the menu of the kept comparisons offers its own undo alone');
    // The bar is on no screen (jsdom has no layout): the keys are its own all the same.
    assert.equal(key(document.getElementById('field')!), false, 'a field undoes its own typing');
    assert.equal(key(document.getElementById('list')!), true, 'Rule: a list has no undo of its own. Fix: OWN_UNDO in stepBar.ts');
    assert.deepEqual([page.beside, put, said, shown], ['a', [['a', 'b']], ['Undone: base'], []]);
    key(document.body, true);
    assert.deepEqual([page.beside, said.at(-1)], ['b', 'Redone: base']);
    anywhere = false;
    assert.equal(key(document.body), false);
    anywhere = true;
    // Taken back as if never made, but not once another edit is on it.
    const takeOut = change('c', 'band');
    assert.equal(takeOut(), true);
    const late = change('d', 'band');
    bar.edit(withBypass(entry, recipeSteps(entry)[0].id, true), 'edited');
    assert.equal(late(), false);
    key(document.body);
    assert.deepEqual([page.recipe, page.beside], [entry, 'd'], 'the step\'s undo leaves what is compared');
    key(document.body);
    assert.equal(page.beside, 'c');
    // The region it changed too: one edit, whose undo takes the region's step off again.
    const before = bar.snapshot()!;
    page = { ...page, region: { start: 0, end: 1 } };
    bar.noticed(before, 'region');
    assert.ok(recipeSteps(page.recipe).some(step => step.operation === TIME_SLICE));
    key(document.body);
    assert.deepEqual([page.region, page.recipe, said.at(-1)], [null, entry, 'Undone: region']);
    // What could not come back is said with it.
    page = { ...page, beside: 'gone' };
    change('e', 'recordings');
    key(document.body);
    assert.equal(said.at(-1), 'Undone: recordings x is not here.');
    // A region the app takes away with its folder, seen by the bar later, is no edit; one set by hand before there were steps is.
    page = { ...page, region: { start: 0, end: 1 } };
    bar.follow({ recipe: entry, sampleRate: 16000, regionRange: page.region });
    bar.forget();
    const none = (): boolean | undefined => bar.element.querySelector<HTMLButtonElement>('[data-action="step-undo"]')?.disabled;
    assert.equal(none(), true);
    bar.follow({ recipe: page.recipe, sampleRate: 16000, regionRange: null });
    assert.deepEqual([page.region, none()], [null, true], 'Rule: another folder has nothing to undo (R06). Fix: follow in stepBar.ts');
    missed = true;
    bar.follow({ recipe: page.recipe, sampleRate: 16000, regionRange: { start: 0, end: 1 } });
    assert.equal(none(), false);
    bar.dispose();
});
