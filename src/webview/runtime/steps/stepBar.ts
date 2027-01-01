/**
 * The step bar: the scan Recipe as wandas runs it, a chain of wandas methods, the same on the entry table
 * and the comparison. One row: ↶ ↷, the recipe button, the input, then every step as a round chip (its name and one
 * value) joined by →, each with a dot in the shape of the Frame it gives; the stage on screen is framed, the steps
 * after it dimmed. Where the row is too short, the step on screen and the one before it stay and "Steps: N" lists all.
 * Pressing a chip shows that step's Frame (the input chip, the files' waveforms); holding it shows what the step does;
 * its … opens its settings, with skip (bypass: the step stays in place), earlier, later, a step after it, and Remove.
 * Dragging a chip moves it too; ↶ ↷ (Ctrl+Z, Ctrl+Shift+Z) undo and redo. ＋ at the end adds an
 * operation of wandas' registry: those that take the Frame there first, then those that fit an earlier place
 * (added there), then the rest with why. On the comparison the region is a chip of its own, only while one is
 * set: 区間 in ＋'s menu sets it, its … changes it or gives the whole file back. A step that cannot run
 * (a value out of range, a Frame it cannot take, a failure on a file) is marked and left out of the scans.
 */
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import { SKIPPED_ENDS_S } from '../../../shared/recipe/eventExclusion';
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import { addableOperations, CROSS_CHANNEL, PAIRED_ON_ADD, recipeKey, SLOT_REFERABLE, SELECT_PAIR, movedStep, recipeNodes, recipeSteps, withStep, withoutSteps, withBypass, withSlotReference, TIME_SLICE, TRIGGER, type RecipeStep, type StepLimits } from '../../../shared/recipe/recipeSteps';
import { catalogOperation, INPUT_FRAME } from '../../../shared/recipe/recipeCatalog';
import { keyRouterFor } from '../../shell/keyRouter';
import { currentStepId, frameAfter, INPUT_STAGE, orderedSteps, removable, shownStep, startValues, stepFlow, stepLimits, type RegionRange, type StepBarState } from './stepBarModel';
import { cutoffAt, hasCurve, isSpectrum, openFilter, type OpenFilter } from './filterStep';
import { fieldNumber, stepLabel, stepNamed } from './stepLabels';
import { secondsSpanText } from '../../../shared/utils/numberText';
import { createStepHistory } from './stepHistory';
import { stepChipsHtml, stepListHtml, stepListKey, type StepChipsContext } from './stepChips';
import { attachStepDrag, attachStepGrip, attachStepHold } from './stepGestures';
import { checkStepForm, regionFormDraft, regionLength, stepFormDraft, stepFormHtml, stepFormKey } from './stepForm';
import { menuPlace, stepMenuAt, stepMenuHtml, stepMenuKey, stepMenuListHtml, type StepMenuContext, type StepMenuState } from './stepMenu';
import { presetOf, presetRecipe, RECIPE_PRESETS, type RecipePreset } from '../../../shared/recipe/recipePresets';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { titledHintAttr as hintAttr } from '../common/hintFooter';
import type { StepBarStrings } from './stepBarModel';
import { exclusionsLapse, withoutExclusions } from '../../../shared/recipe/eventExclusion';

export { endsInSpectrum, INPUT_STAGE, recipeWithout, runnableRecipe, stepLimits, unpairedRecipe, type RegionRange, type StepBarState, type StepBarStrings } from './stepBarModel';
export { invalidReason, stepChipLabel } from './stepLabels';

export { STEP_TAP_MS } from './stepGestures';

/** What the comparison hands on of its step bar. */
export interface WholeEdits {
    /** The whole comparison changed as one edit, whether it is shown or not. */
    readonly whole: Pick<StepBar, 'whole' | 'wholeLast' | 'undoWhole' | 'snapshot' | 'noticed' | 'forget'>;
    /** The step chosen to be shown; null: the chain's end. */
    chosenStep(): string | null;
}

export interface StepBar {
    element: HTMLElement;
    set(state: StepBarState): void;
    /**
     * `set` for the bar that sets the region: one set, changed or taken away on another screen since the bar last had it
     * is taken as an edit ↶ takes back. True then: onRegionSet was called for it, and the bar is to be set anew.
     */
    follow(state: StepBarState): boolean;
    /** Closes an open settings form or menu; true when there was one, so Esc stops there. */
    close(): boolean;
    /**
     * An edit made on the comparison (an event left out), as ↶ takes back; `said` in the footer; `region`: left out, the one set stays (null: none). Returns how to take it
     * back as if never made (no ↷ for it), while it is still the last edit: a double click's second press (R13).
     */
    edit(recipe: RecipeDocument, said: string, region?: RegionRange | null, file?: string): () => void;
    /**
     * The whole comparison changed at once (a kept one gone back to), as one edit: ↶ and ↷ over it put back what the
     * bar does not hold too (`deps.whole`). The events the steps leave out are of their own region: none comes back.
     */
    whole(next: WholeSnapshot): void;
    /** Whether the last edit was such a change, for ↶ outside the bar; and that ↶, whose presser says so. */
    wholeLast(): boolean;
    undoWhole(): void;
    /** The whole comparison now, for `noticed` once it has changed; null: no steps are known yet. */
    snapshot(): WholeSnapshot | null;
    /**
     * What is compared was changed outside the bar, from `before`, whose `beside` holds what was changed alone: one edit
     * for ↶, which says `what` (its name). Returns how to take the edit out as if never made, while it is still the last one.
     */
    noticed(before: WholeSnapshot, what: string): () => boolean;
    /** Another folder: there is nothing to undo. */
    forget(): void;
    /** What the step on screen is of, in words (a PNG's strip): the steps that run up to it, and the region. */
    conditions(): string;
    /** The steps that run up to the one on screen, in words. */
    chain(): string;
    /** What the recipe button calls a chain of the app's: a preset's name, the one it was edited from, or Custom; `ofFile`: the name of a recipe file, where it is not the file's own. */
    recipeName: (recipe: RecipeDocument | null, ofFile?: (file: string) => string) => string;
    /** Whether a step's settings, a menu or the list of steps is open: Esc then closes that, and is no key of the screen. */
    opened(): boolean;
    /**
     * The filter whose settings are open, as its form stands (what is typed or dragged and not run yet counts); null:
     * none is, its values make no filter, or it is not among the steps that run up to the one on screen.
     */
    filter(): OpenFilter | null;
    /** A cutoff of that filter put at a frequency: its field takes the nearest value it can have, and nothing is run. */
    moveCutoff(name: string, hz: number): void;
    /** A cutoff moved and not let go put back: its field takes this value as it is, with no rounding. */
    restoreCutoff(name: string, hz: number): void;
    /** Runs what the open form says, as Apply does, and leaves it open; nothing where it says what already runs. */
    settle(): void;
    /** The row the cutoffs' handles stand on (client px; null: none is drawn): an open form that would lie over it stands under it, or over it where there is no room. */
    keepClear(row: number | null): void;
    /** Takes off its key context (keyRouter's clean-up promise), for an owner that tears the bar down. */
    dispose(): void;
}

/** The steps, the region and the step on show, with what an edit of the whole comparison changes beside them. */
export interface WholeSnapshot { recipe: RecipeDocument; region: RegionRange | null; stage?: string; beside: unknown }

/** The room a cutoff's handle takes over and under its row (px). */
const HANDLE_PX = 18;

/** Fields whose typing the browser undoes itself; a list, a tick or a slider has none of its own. */
const OWN_UNDO = 'input:not([type="checkbox"], [type="radio"], [type="range"], [type="button"]), textarea, [contenteditable]';

/** What names one control of the bar, the same before and after it is drawn anew. */
const FOCUS_ATTRIBUTE = /^data-(action|step|step-hold|after|preset|op|mode)$/u;

export function createStepBar(deps: {
    document: Document;
    strings: UiStrings;
    mode: 'entry' | 'compare';
    /** A new Recipe from the settings, ＋ or Remove; the caller scans with `runnableRecipe(recipe)`. */
    onChange(recipe: RecipeDocument): void;
    /** A chip's body pressed (a tap): show that step's Frame. */
    onStepSelect?(step: RecipeStep): void;
    /** A step just added or moved: the comparison shows its result. */
    onStepShown?(stepId: string): void;
    /**
     * A chip's body held: show what that step does (the result without it, its output); null on release.
     * Which steps a hold shows something for is `canHold`; holding any other is a tap.
     */
    onStepHold?(step: RecipeStep | null): void;
    /** Whether holding this step shows something on this screen now. */
    canHold?(step: RecipeStep): boolean;
    /** A click on the region chip's ↺ (comparison only): back to the entry table's region. */
    onRegion?(): void;
    /** Comparison only: the region set, changed or removed (null) from the bar. */
    onRegionSet?(region: RegionRange | null): void;
    /** Comparison only: the input chip pressed, to show the files' waveforms. */
    onInputSelect?(): void;
    /** Comparison only: the bar's name is the recipe button, whose menu replaces the chain with a preset. */
    presets?: boolean;
    /** Comparison only: in the recipe menu after the presets, a wandas .recipe.json of the user's own put in the bar (#1050). */
    openRecipe?(): void;
    /** Comparison only: the recipe menu's last item, the chain on the bar saved as a .recipe.json (#1150). */
    saveRecipe?(): void;
    /** The bar is drawn anew, with a form or a menu open or none: before that is put in its place. `held`: the keyboard was in the bar. */
    onOpened?(held: boolean): void;
    /** Comparison only: a filter's settings opened, closed or changed in the form (`filter()`), for its curve over the spectrum. */
    onFilter?(): void;
    /**
     * Comparison only: the whole comparison as it is now, on any screen (null: no steps are known yet), and `target`
     * put back over it: `here` is what `now` gave, for what the way back needs to know; what it answers is said too.
     * `settle`: a change still on its way is `noticed` now. `missed`: the region was set by hand before there were steps to keep it with, once. `anywhere`: the undo keys are the bar's on the
     * screen in front, though the bar is not on it. `shown`: the bar is on it (under the wide table it is laid out all the same).
     */
    whole?: { now(): WholeSnapshot | null; put(target: unknown, here: unknown): string | void; settle?(): void; missed?(): boolean; anywhere?(): boolean; shown?(): boolean };
    /** A notice that stays a moment (the footer is the pointer's): what an edit did besides what was asked. */
    notify?(text: string): void;
}): StepBar {
    const { document, strings } = deps;
    const element = document.createElement('nav');
    element.className = 'step-bar';
    element.setAttribute('data-step-bar', deps.mode);
    let state: StepBarState = { recipe: null };
    let open: string | null = null;
    /** ＋'s menu, while it is open, and the step whose … opened it (null: ＋ at the end). */
    let menu: StepMenuState | null = null;
    let menuUnder: string | null = null;
    /** The recipe button's menu, while it is open. */
    let presetOpen = false;
    /** The list of the steps, while it is open (the row too short for every chip). */
    let listed = false;
    /** The preset the chain was last equal to, or the file it was opened from (by its name, and the chain it held): an edited chain is named after it. */
    type Origin = string | { file: string; chain: string };
    let origin: Origin | null = null;
    const limits = (): StepLimits => stepLimits(state);
    /** The optional packages the runtime cannot import, where its host says (the Web version). */
    const lacks = (): ReadonlySet<string> => {
        const view = document.defaultView;
        return new Set(view && '__AWA_RUNTIME_LACKS__' in view ? view.__AWA_RUNTIME_LACKS__ as readonly string[] | undefined : undefined);
    };
    /** A cutoff's handle on the filter's curve (compare/filterCurve.ts): it is the open form's, though it stands on the plot. */
    const onCurve = (target: EventTarget | null): boolean => !!(target as Element | null)?.closest?.('[data-filter-handle]');
    const footer = (text: string): void => { document.getElementById('hint-footer')?.replaceChildren(text); };

    // ---- undo / redo: every edit from the bar keeps what was there before (the Recipe and the region).
    // The step the panes showed is kept too, so ↶ after a preset puts back the step that was on screen.
    type Snapshot = { recipe: RecipeDocument; region: RegionRange | null; origin?: Origin | null; stage?: string; /** The edit made from here, or undone to come here, changed the whole comparison: what it held beside these. */ beside?: unknown; /** That edit was `whole`. */ whole?: true; /** The name of what the edit changed outside the bar. */ what?: string };
    const edits = createStepHistory<Snapshot>();
    const now = (): Snapshot | null => (state.recipe ? { recipe: state.recipe, region: state.regionRange ?? null, origin, stage: state.stage } : null);
    function applySnapshot(next: Snapshot): void {
        if (next.origin !== undefined) origin = next.origin;
        presetOpen = false;
        const recipeChanged = JSON.stringify(next.recipe) !== JSON.stringify(state.recipe);
        const regionChanged = JSON.stringify(next.region) !== JSON.stringify(state.regionRange ?? null);
        // Taken at once, so the bar draws the edit even before the screen hands the new state back.
        state = { ...state, recipe: next.recipe, regionRange: next.region };
        menu = null;
        if (recipeChanged) deps.onChange(next.recipe);
        if (regionChanged) deps.onRegionSet?.(next.region);
        render();
    }
    /**
     * The step put on show from the bar is its state at once: the screen hands the state back at its next frame, and an
     * edit or ↶ made before that (a busy page) would keep, or compare with, the step shown before.
     */
    function onShow(stage: string): void { state = { ...state, stage }; }
    function show(stepId: string): void {
        onShow(stepId);
        deps.onStepShown?.(stepId);
    }
    /** How many edits, undos and redos were made: an edit is taken back only while it is the last of them (edit's take-back). */
    let emitted = 0;
    /** `recorded` false: who makes the edit keeps what was there before (`noticed`). */
    function emit(recipe: RecipeDocument, given?: RegionRange | null, recorded = true): void {
        if (recorded) deps.whole?.settle?.();
        const region = given === undefined ? state.regionRange ?? null : given;
        emitted += 1;
        const here = now();
        if (here && recorded) edits.record(here);
        // Events found another way are other events: the ones left out come back (↶ puts the edit and them back).
        const lapse = exclusionsLapse(state.recipe, state.regionRange ?? null, recipe, region);
        applySnapshot({ recipe: lapse ? withoutExclusions(recipe) : recipe, region });
        if (lapse) {
            footer(strings.stageEventsBack);
            deps.notify?.(strings.stageEventsBack);
        }
    }
    /** The whole comparison now, which another screen may have changed since the bar was handed it. */
    function wholeNow(): Snapshot | null {
        const fresh = deps.whole?.now();
        if (!fresh) return null;
        state = { ...state, recipe: fresh.recipe, regionRange: fresh.region, stage: fresh.stage };
        return { ...fresh, origin };
    }
    function travel(way: 'undo' | 'redo', said: string): void {
        deps.whole?.settle?.();
        const here = deps.whole ? wholeNow() : now(), target = edits[way](here);
        if (!here || !target) return;
        emitted += 1;
        open = null;
        if (target.beside === undefined) delete here.beside;
        else Object.assign(here, { whole: target.whole, what: target.what });
        const more = arrive(target, here);
        const text = [said && target.what ? fillTemplate(strings.stepTravelled, { said, what: target.what }) : said, ...(more ? [more] : [])].join(' ');
        footer(text);
        // (On another screen what was undone may be out of sight.)
        if (text && (more || !(deps.whole?.shown?.() ?? inFront(element)))) deps.notify?.(text);
    }
    function arrive(target: Snapshot, here: Snapshot | null): string | void {
        const before = state.stage, moved = !sameRegion(target.region, state.regionRange ?? null);
        applySnapshot(target);
        const said = target.beside === undefined ? undefined : deps.whole?.put(target.beside, here?.beside);
        // (Another recording or band leaves the step on show, and its zoom, as they are.)
        if (target.what !== undefined && !moved) return said;
        // The step on show in the state gone back to comes back with it (else its last): a view left on another step
        // (a ⚠ one pressed to read why, say) would draw that step's result and not the picture that was there.
        const shown = target.stage ?? (before !== undefined && typeof target.recipe.output === 'string' ? target.recipe.output : undefined);
        if (shown !== undefined && (shown !== before || target.whole)) show(shown);
        return said;
    }
    const undo = (): void => travel('undo', strings.stepUndone);
    const redo = (): void => travel('redo', strings.stepRedone);
    /** The chain's steps in the order they run. */
    const all = (recipe: RecipeDocument): RecipeStep[] => orderedSteps(stepFlow(recipe, state));
    const chipsContext = (recipe: RecipeDocument): StepChipsContext => ({ recipe, state, strings, mode: deps.mode, open, menu, listed, regionSettable: !!deps.onRegionSet, inputSelectable: !!deps.onInputSelect, canUndo: edits.canUndo(), canRedo: edits.canRedo(), ...(deps.presets ? { preset: { label: presetLabel(), open: presetOpen } } : {}) });
    /** The steps that run up to the one on screen, and their names (the region is said apart). */
    const doneSteps = (recipe: RecipeDocument): RecipeStep[] => {
        const run = all(recipe), shown = currentStepId(recipe, state, deps.mode);
        return run.slice(0, run.findIndex(step => step.id === shown) + 1).filter(step => !step.bypassed && step.invalid === undefined);
    };
    const doneNames = (done: RecipeStep[]): string[] => done.filter(step => step.operation !== TIME_SLICE).map(step => stepLabel(step, strings, state));
    const chipsHtml = (): string => (state.recipe ? stepChipsHtml(chipsContext(state.recipe)) : '');
    /** The steps in the order they stand on the bar. */
    const onBar = (recipe: RecipeDocument): RecipeStep[] => all(recipe).filter(step => shownStep(step, state));
    /** For a filter whose curve the step on screen does not show (its own waveform, say): the last spectrum made after it. */
    function spectrumFor(filter: RecipeStep): string | undefined {
        if (!deps.onFilter || !state.recipe || !hasCurve(filter) || filter.bypassed) return undefined;
        const run = all(state.recipe), after = run.slice(run.findIndex(step => step.id === filter.id) + 1).filter(step => isSpectrum(step));
        const shown = currentStepId(state.recipe, state, deps.mode);
        return after.some(step => step.id === shown) ? undefined : after.at(-1)?.id;
    }
    const formHtml = (step: RecipeStep): string => {
        const steps = state.recipe ? onBar(state.recipe) : [];
        // A region not set is no chip, but it stands in the chain: a step added after the one before it goes after it, and
        // so runs over the region once one is set.
        const next = state.recipe ? all(state.recipe)[all(state.recipe).findIndex(item => item.id === step.id) + 1] : undefined;
        return stepFormHtml(step, state, strings, { first: steps[0]?.id === step.id, last: steps[steps.length - 1]?.id === step.id, insertAfter: next && !shownStep(next, state) ? next.id : step.id, spectrum: spectrumFor(step) });
    };
    function menuContext(recipe: RecipeDocument): StepMenuContext {
        return { recipe, state, strings, lacks: lacks(), regionSettable: !!deps.onRegionSet };
    }
    const opened = (): boolean => !!(open || menu || presetOpen || listed);
    const menuListHtml = (): string => (menu && state.recipe ? stepMenuListHtml(menu, menuContext(state.recipe)) : '');
    const menuHtml = (): string => (menu && state.recipe ? stepMenuHtml(menu, menuContext(state.recipe)) : '');
    /** What the bar last drew, and its first node, so that a repaint with the same chain keeps the same elements. */
    let drawn: { html: string; first: ChildNode | null } | null = null;
    /** Drawing waits for the release of the chip or button pressed, or the chip dragged. */
    let drawLate = false;
    function render(): void {
        const steps = state.recipe ? recipeSteps(state.recipe, limits()) : [];
        const form = open ? steps.find(step => step.id === open) : undefined;
        const html = chipsHtml() + (form ? formHtml(form) : '') + (listed && state.recipe ? stepListHtml(chipsContext(state.recipe)) : '') + menuHtml() + (presetOpen ? presetMenuHtml(state.recipe, strings, lacks(), { open: !!deps.openRecipe, save: !!deps.saveRecipe }) : '');
        // The compare view repaints on every frame of playback and hands the bar the same chain each time: rebuilding
        // it then would replace a step between its press and its release, and the click would be lost (#960).
        if (drawn && drawn.html === html && drawn.first === element.firstChild && element.firstChild) return;
        const curved = !!form && hasCurve(form) || !!element.querySelector('[data-step-form]');
        // Nor under a press or a drag: it is drawn at the release.
        if (gripped()) { drawLate = true; return; }
        drawLate = false;
        const focused = keyboardFocus(), held = element.contains(document.activeElement);
        element.innerHTML = html;
        drawn = { html, first: element.firstChild };
        deps.onOpened?.(held);
        if (focused) element.querySelector<HTMLElement>(focused)?.focus({ preventScroll: true });
        fit();
        if (form) place(`[data-step-id="${CSS.escape(form.id)}"]`, '[data-step-form]');
        if (listed) place('[data-action="step-list"]', '[data-step-list-menu]');
        if (presetOpen) place('[data-action="step-preset-open"]', '[data-step-preset-menu]');
        if (menu) place(menuUnder ? `[data-step-id="${CSS.escape(menuUnder)}"]` : '[data-action="step-add"]', '[data-step-menu]');
        if (curved) deps.onFilter?.();
    }
    /**
     * The row is one line at any width (D04): where every chip does not fit, the step on screen and the one before it
     * stay with the list of all the steps, then the step on screen alone.
     */
    function fit(): void {
        const row = element.querySelector<HTMLElement>('.step-row');
        if (!row) return;
        for (const short of ['', 'pair', 'one']) {
            row.dataset.short = short;
            if (row.scrollWidth <= row.clientWidth) return;
        }
    }
    /** The bar's control the keyboard is on (its outline is seen), as a selector that finds it in the bar drawn anew; null with none. */
    function keyboardFocus(): string | null {
        const active = document.activeElement;
        if (!active || !element.contains(active) || !active.matches(':focus-visible')) return null;
        const named = Array.from(active.attributes).filter(item => FOCUS_ATTRIBUTE.test(item.name));
        return named.length ? named.map(item => `[${item.name}="${CSS.escape(item.value)}"]`).join('') : null;
    }
    /** A form or menu opens under what opened it, not at the bar's start. */
    function place(anchorSelector: string, popupSelector: string): void {
        // A chip the short row leaves out is in its list: what it opens stands under the list's button.
        const anchor = Array.from(element.querySelectorAll<HTMLElement>(anchorSelector)).find(item => item.getClientRects().length > 0) ?? element.querySelector<HTMLElement>('[data-action="step-list"]');
        const popup = element.querySelector<HTMLElement>(popupSelector);
        if (!anchor || !popup) return;
        const left = anchor.getBoundingClientRect().left - element.getBoundingClientRect().left;
        popup.style.left = `${Math.max(0, Math.min(left, element.clientWidth - popup.offsetWidth))}px`;
    }
    const formElement = (): HTMLElement | null => element.querySelector<HTMLElement>('[data-step-form]');
    const draft = (): RecipeDocument | null => stepFormDraft(formElement(), state.recipe, limits());
    const lengthOf = (): number | undefined => regionLength(state);
    const regionDraft = (): RegionRange | null => regionFormDraft(element, lengthOf(), state.earliestS);
    const checkForm = (): void => { checkStepForm(formElement(), { recipe: state.recipe, state, strings, footer }); deps.onFilter?.(); };
    /** What was typed into the open form and not applied yet, for the form drawn anew: put back by the function returned. */
    function typedFields(): () => void {
        const fields = (): Array<HTMLInputElement | HTMLSelectElement> => [...element.querySelectorAll<HTMLInputElement | HTMLSelectElement>('[data-step-form] :is([data-step-param], [data-step-region-param])')];
        const nameOf = (field: HTMLElement): string | undefined => field.dataset.stepParam ?? field.dataset.stepRegionParam;
        const typed = new Map(fields().map(field => [nameOf(field), { value: field.value, checked: 'checked' in field && field.checked }]));
        return () => {
            for (const field of fields()) {
                const was = typed.get(nameOf(field));
                if (!was || (field.value === was.value && (!('checked' in field) || field.checked === was.checked))) continue;
                field.value = was.value;
                if ('checked' in field) field.checked = was.checked;
                field.dispatchEvent(new Event('input', { bubbles: true }));
            }
        };
    }
    /** The Recipe the open form gives, when every value of it can run; null otherwise. */
    function settled(): { recipe: RecipeDocument; step: RecipeStep } | null {
        const next = draft();
        // (An emptied field is not a value: one wandas fills itself is.)
        if (!next || Array.from(element.querySelectorAll<HTMLInputElement>('[data-step-form] input[data-step-param]:not([data-step-nullable]):not([type="checkbox"])')).some(input => input.value.trim() === '')) return null;
        const step = recipeSteps(next, limits()).find(item => item.id === open);
        return step && step.invalid === undefined ? { recipe: next, step } : null;
    }
    const shownFilter = (): OpenFilter | null => {
        if (!open || !state.recipe || !doneSteps(state.recipe).some(step => step.id === open)) return null;
        const now = settled();
        return now && openFilter(now.step);
    };
    function apply(): void {
        const form = formElement();
        const stepId = form?.getAttribute('data-step-form');
        if (!form || stepId == null) return;
        if (form.hasAttribute('data-step-form-region')) {
            const range = regionDraft();
            if (!range || !state.recipe) { checkForm(); return; }
            open = null;
            emit(state.recipe, range);
            element.querySelector<HTMLElement>(`[data-action="step-settings"][data-step="${CSS.escape(stepId)}"]`)?.focus();
            return;
        }
        const next = draft();
        if (!next || !form.querySelector('[data-action="step-apply"]')) return;
        // Invalid values never leave the form: the Recipe the scans run stays valid.
        // An empty field wandas fills itself (auto) is a value; on/off always is one.
        const blank = Array.from(form.querySelectorAll<HTMLInputElement>('input[data-step-param]:not([data-step-nullable]):not([type="checkbox"])')).some(input => input.value.trim() === '');
        if (blank || recipeSteps(next, limits()).find(item => item.id === stepId)?.invalid) { checkForm(); return; }
        open = null;
        emit(next);
        // Focus goes back to the gear the form came from, so the next Esc stays in the bar instead of leaving the screen.
        element.querySelector<HTMLElement>(`[data-action="step-settings"][data-step="${CSS.escape(stepId)}"]`)?.focus();
    }
    function remove(stepId: string): void {
        if (!state.recipe) return;
        const step = recipeSteps(state.recipe, limits()).find(item => item.id === stepId);
        if (!step || !removable(step)) return;
        open = null;
        // A cross-channel step takes the pair it was added with along.
        const pair = CROSS_CHANNEL.has(step.operation) ? pairAfter(stepId) : undefined;
        emit(withoutSteps(state.recipe, pair ? [stepId, pair] : [stepId]));
        footer(strings.stepRemoved.replace('{op}', stepNamed(step.name, strings)));
    }
    /** A cross-channel step's reference: the base slot's recording, or a channel of the same one (with its pair chip). */
    function setReference(stepId: string, slot: boolean): void {
        if (!state.recipe) return;
        const step = recipeSteps(state.recipe, limits()).find(item => item.id === stepId);
        if (!step || (step.reference === 'slot') === slot) return;
        emit(withSlotReference(state.recipe, stepId, slot));
        footer(strings.stepReferenceSet.replace('{op}', stepNamed(step.name, strings)).replace('{reference}', slot ? strings.stepReferenceSlot : strings.stepReferenceChannel));
        element.querySelector<HTMLElement>(`[data-action="step-reference"][data-step="${CSS.escape(stepId)}"][data-mode="${slot ? 'slot' : 'channel'}"]`)?.focus();
    }
    /** The select_pair step that reads `stepId`, if one does. */
    function pairAfter(stepId: string): string | undefined {
        return recipeNodes(state.recipe).find(node => node.operation === SELECT_PAIR && node.inputs[0] === stepId)?.id;
    }
    /** The step a place earlier or later, as a drag of its chip does: its form stays open on it, to go on moving it. */
    function shift(stepId: string, by: -1 | 1): void {
        if (!state.recipe) return;
        const steps = onBar(state.recipe);
        const at = steps.findIndex(item => item.id === stepId);
        if (at < 0 || !steps[at + by]) return;
        // The two change places, and a region without a chip (none set) stays where it stands: before them, between
        // them or after them. So a step moved and moved back is where it was, and a region set later is cut there.
        const every = all(state.recipe), place = (id: string): number => every.findIndex(item => item.id === id);
        const [first, second] = by > 0 ? [stepId, steps[at + 1].id] : [steps[at - 1].id, stepId];
        const between = every.slice(place(first) + 1, place(second)).find(item => item.operation === TIME_SLICE);
        const swapped = movedStep(state.recipe, second, every[place(first) - 1]?.id ?? null);
        // What was typed and not applied yet stays in the form.
        const restore = typedFields();
        emit(between ? movedStep(swapped, first, between.id) : swapped);
        show(stepId);
        render();
        restore();
        footer(strings.stepMoved.replace('{op}', stepNamed(steps[at].name, strings)));
        const press = (action: string): HTMLButtonElement | null => element.querySelector(`[data-step-form] [data-action="${action}"]`);
        const again = press(by < 0 ? 'step-earlier' : 'step-later');
        (again?.disabled ? press(by < 0 ? 'step-later' : 'step-earlier') : again)?.focus();
    }
    /** Bypass on or off: the step stays in place; the chain runs without it meanwhile. */
    function bypass(stepId: string): void {
        if (!state.recipe) return;
        const step = recipeSteps(state.recipe, limits()).find(item => item.id === stepId);
        // (Not the region: a figure of the whole beside a region set would be a second region. × takes it off.)
        if (!step || !removable(step)) return;
        // A cross-channel step's pair goes with it: alone, it would have no pairs to pick from.
        const pair = CROSS_CHANNEL.has(step.operation) ? pairAfter(stepId) : undefined;
        const bypassed = withBypass(state.recipe, stepId, !step.bypassed);
        // From the form, the keyboard goes back to its …; M on a chip leaves it on the chip.
        const fromForm = open === stepId;
        open = null;
        emit(pair ? withBypass(bypassed, pair, !step.bypassed) : bypassed);
        const name = stepLabel(step, strings, state);
        footer(step.bypassed ? strings.stepUnbypassed.replace('{op}', name) : strings.stepBypassed.replace('{op}', name));
        if (fromForm) element.querySelector<HTMLElement>(`[data-action="step-settings"][data-step="${CSS.escape(stepId)}"]`)?.focus();
    }
    /** The region chip set from ＋: the Recipe's time slice moved to `after`, a region in the middle of the files, its form open. */
    function addRegion(after: string | null): void {
        if (!state.recipe) return;
        const slice = recipeSteps(state.recipe, limits()).find(step => step.operation === TIME_SLICE);
        const operation = catalogOperation(TIME_SLICE);
        const placed = slice ? { recipe: movedStep(state.recipe, slice.id, after), id: slice.id } : operation ? withStep(state.recipe, after, operation) : null;
        if (!placed) return;
        const length = lengthOf() ?? 2;
        const range = { start: Math.round(length * 25) / 100, end: Math.round(length * 75) / 100 };
        menu = null;
        open = placed.id;
        emit(placed.recipe, range);
        show(placed.id);
        footer(strings.stepRegionAdded);
        element.querySelector<HTMLElement>('[data-step-region-param]')?.focus();
    }
    /** The same region, exactly: both are the seconds the app holds, and a smaller difference can be another sample. */
    const sameRegion = (one: RegionRange | null, other: RegionRange | null): boolean => (one && other ? one.start === other.start && one.end === other.end : one === other);
    /** The region set or taken away (null) on another screen, as an edit ↶ takes back; false when there is nothing to change. */
    function importRegion(range: RegionRange | null, recorded = true): boolean {
        if (!state.recipe || !deps.onRegionSet) return false;
        if (!range) { if (!state.regionRange) return false; clearRegion(recorded); return true; }
        const slice = recipeSteps(state.recipe, limits()).find(step => step.operation === TIME_SLICE);
        const operation = catalogOperation(TIME_SLICE);
        const placed = slice ? { recipe: state.recipe } : operation ? withStep(state.recipe, null, operation) : null;
        if (!placed) return false;
        // A region a chain has set aside is in use again, as a new one is.
        emit(slice?.bypassed ? withBypass(placed.recipe, slice.id, false) : placed.recipe, range, recorded);
        footer(strings.stepRegionImported);
        return true;
    }
    function clearRegion(recorded = true): void {
        if (!state.recipe || !state.regionRange) return;
        open = null;
        // A bypassed region goes with it: the next region starts in use.
        const slice = recipeSteps(state.recipe, limits()).find(step => step.operation === TIME_SLICE);
        emit(slice?.bypassed ? withBypass(state.recipe, slice.id, false) : state.recipe, null, recorded);
        footer(strings.stepRegionCleared);
    }
    /** Adds an operation from ＋'s menu: at ＋, or at the earlier place the menu named (`after`). */
    function add(operationId: string, placeAfter?: string | null): void {
        if (!menu || !state.recipe) return;
        const after = menuPlace(menu, state, state.recipe, operationId, placeAfter === undefined ? menu.after : placeAfter);
        if (operationId === TIME_SLICE) { if (deps.onRegionSet && !state.regionRange) addRegion(after); return; }
        const operation = catalogOperation(operationId);
        if (!operation) return;
        const steps = recipeSteps(state.recipe, limits());
        const before = after ? steps.find(step => step.id === after) : undefined;
        const channels = before ? before.channels : limits().channels;
        const { sampleRate, fastestRate } = before ?? limits();
        const series = before && frameAfter(before) === before.output ? before.series : undefined;
        const entry = addableOperations(before ? frameAfter(before) : INPUT_FRAME, lacks(), channels, sampleRate, series, fastestRate).find(item => item.operation.id === operationId);
        // An operation that cannot go there says why instead of being added.
        if (!entry || entry.off) { footer(element.querySelector(`[data-op="${CSS.escape(operationId)}"]`)?.getAttribute('data-hint') ?? ''); return; }
        const length = state.lengthS ?? (state.shortestSamples && state.sampleRate ? state.shortestSamples / state.sampleRate : undefined);
        // The tracks' peak is read only for a trigger (StepBarState.peak): asked when the menu opened, in hand by now.
        const peak = operationId === TRIGGER ? state.peak?.() : undefined;
        let { recipe, id } = withStep(state.recipe, after, operation, startValues(operationId, { peak }, length));
        // A cross-channel step compares one pair, named in the chain: ch2 over the reference ch1 to start with; where
        // there is one channel, the recording over the base slot's.
        const select = PAIRED_ON_ADD.has(operationId) ? catalogOperation(SELECT_PAIR) : undefined;
        if (SLOT_REFERABLE.has(operationId) && channels !== undefined && channels < 2) recipe = withSlotReference(recipe, id, true);
        else if (select) ({ recipe, id } = withStep(recipe, id, select));
        menu = null;
        emit(recipe);
        show(id);
        // A trigger added before the tracks' peak is read (or after its read failed) starts at its own initial level,
        // not at half the peak: the footer says so instead of the usual line, so the number is not taken for the data's.
        const unread = peak?.state === 'pending' || peak?.state === 'failed';
        // And one whose peak is not read at all, because more recordings than the limit would have to be read for it.
        const said = peak?.state === 'tooMany' ? strings.stepPeakTooMany.replace('{limit}', String(peak.limit)) : unread ? strings.stepPeakUnread : strings.stepAdded;
        footer(said.replace('{op}', stepNamed(entry.name, strings)));
    }
    function openMenu(after: string | null, chosen = false): void {
        if (!state.recipe) return;
        menu = menu && menu.after === after ? null : stepMenuAt(state.recipe, state, after, chosen);
        menuUnder = open;
        open = null;
        listed = false;
        presetOpen = false;
        render();
        element.querySelector<HTMLElement>('[data-step-menu-filter]')?.focus();
        // The menu offers a trigger: its starting level is half the tracks' peak, so the peak is asked for now
        // (StepBarState.peak) and is in hand by the time the trigger is picked. Not asked for otherwise.
        if (menu && element.querySelector(`.step-menu-item[data-op="${CSS.escape(TRIGGER)}"]:not(.is-off)`)) state.peak?.();
    }
    /** A chain's name: the preset it is, the one it was edited from, or Custom. */
    function recipeName(recipe: RecipeDocument | null, ofFile = (file: string): string => file): string {
        const matched = presetOf(recipe);
        const edited = (of: string): string => strings.stepPresetEdited.replace('{name}', () => of);
        return matched ? presetName(matched.id, strings) : !origin ? strings.stepPresetCustom
            : typeof origin === 'string' ? edited(presetName(origin, strings))
            : recipeKey(recipe ?? undefined) === origin.chain ? ofFile(origin.file) : edited(ofFile(origin.file));
    }
    /** What the recipe button reads. */
    function presetLabel(): string {
        origin = presetOf(state.recipe)?.id ?? origin;
        return strings.stepPresetButton.replace('{name}', () => recipeName(state.recipe));
    }
    function togglePresets(): void {
        presetOpen = !presetOpen;
        open = null;
        menu = null;
        listed = false;
        render();
        element.querySelector<HTMLElement>(presetOpen ? '[data-step-preset-menu] [aria-checked="true"], [data-step-preset-menu] [data-preset]' : '[data-action="step-preset-open"]')?.focus();
    }
    /** The chain replaced with a preset's, as one edit ↶ takes back; the region stays, the last step is shown. */
    function choosePreset(id: string): void {
        const preset = RECIPE_PRESETS.find(item => item.id === id);
        presetOpen = false;
        const missing = preset ? presetLacks(preset, lacks()) : [];
        // One this runtime cannot run says why instead of replacing the chain.
        if (missing.length) { footer(strings.stepOffUnavailable.replace('{packages}', missing.join(', '))); render(); return; }
        if (!preset || !state.recipe) { render(); return; }
        if (presetOf(state.recipe)?.id === id) { render(); element.querySelector<HTMLElement>('[data-action="step-preset-open"]')?.focus(); return; }
        const recipe = presetRecipe(preset);
        emit(recipe);
        origin = id;
        if (typeof recipe.output === 'string') show(recipe.output);
        render();
        element.querySelector<HTMLElement>('[data-action="step-preset-open"]')?.focus();
        footer(strings.stepPresetApplied.replace('{name}', presetName(id, strings)));
    }
    function close(): boolean {
        if (presetOpen) { presetOpen = false; render(); element.querySelector<HTMLElement>('[data-action="step-preset-open"]')?.focus(); return true; }
        if (listed) { listed = false; render(); element.querySelector<HTMLElement>('[data-action="step-list"]')?.focus(); return true; }
        if (!open && !menu) return false;
        // The keyboard goes back to what opened it, where the form or the menu held it.
        const from = open ?? menuUnder;
        const held = !!element.querySelector('[data-step-form], [data-step-menu]')?.contains(document.activeElement) || onCurve(document.activeElement);
        const back = from ? `[data-action="step-settings"][data-step="${CSS.escape(from)}"]` : '[data-action="step-add"]';
        open = null;
        menu = null;
        render();
        if (held) element.querySelector<HTMLElement>(back)?.focus();
        return true;
    }

    function toggleList(): void {
        listed = !listed;
        open = null;
        menu = null;
        presetOpen = false;
        render();
        element.querySelector<HTMLElement>(listed ? '[data-step-list-menu] [aria-current], [data-step-list-menu] button' : '[data-action="step-list"]')?.focus();
    }
    /** A step's Frame on show: its chip pressed, or its line in the list. */
    function pick(stepId: string | null): void {
        if (stepId === INPUT_STAGE) { if (deps.onInputSelect) { onShow(INPUT_STAGE); deps.onInputSelect(); } return; }
        const step = state.recipe ? all(state.recipe).find(item => item.id === stepId) : undefined;
        if (step && deps.onStepSelect) { onShow(step.id); deps.onStepSelect(step); }
    }

    const view = document.defaultView;
    if (!view) throw new Error('createStepBar: the document has no window');
    element.addEventListener('click', event => {
        const target = (event.target as HTMLElement).closest<HTMLElement>('[data-action], [data-step-hold], [data-step-region]');
        if (!target) return;
        const action = target.getAttribute('data-action');
        // A button without the step (or operation) it names finds none: the edit's own lookup does nothing then.
        const named = (attribute: string): string => target.getAttribute(attribute) ?? '';
        if (target.hasAttribute('data-step-hold')) {
            if (hold.swallowed()) return;
            const step = target.getAttribute('data-step-hold');
            // Another step pressed is done with the form, a menu or the list: open, it would keep the bar as drawn, the step pressed unmarked.
            if (open || menu || presetOpen || listed) { open = null; menu = null; presetOpen = false; listed = false; render(); }
            pick(step);
        }
        else if (action === 'step-list') toggleList();
        else if (action === 'step-list-pick') { listed = false; render(); pick(named('data-step')); element.querySelector<HTMLElement>('[data-action="step-list"]')?.focus(); }
        else if (action === 'step-settings') {
            open = open === target.getAttribute('data-step') ? null : target.getAttribute('data-step');
            menu = null;
            listed = false;
            presetOpen = false;
            render();
            // The keyboard goes straight to the first field, or to the first thing done to the step when there is none.
            element.querySelector<HTMLElement>('[data-step-param], [data-step-region-param], .step-form-tools > button')?.focus();
        }
        else if (action === 'step-apply') apply();
        else if (action === 'step-remove') remove(named('data-step'));
        else if (action === 'step-reference') setReference(named('data-step'), target.getAttribute('data-mode') === 'slot');
        else if (action === 'step-add' || action === 'step-insert') openMenu(target.getAttribute('data-after') || null, action === 'step-insert');
        else if (action === 'step-add-op') add(named('data-op'), target.hasAttribute('data-after') ? target.getAttribute('data-after') || null : undefined);
        else if (action === 'step-earlier') shift(named('data-step'), -1);
        else if (action === 'step-later') shift(named('data-step'), 1);
        else if (action === 'step-filter-spectrum') {
            const restore = typedFields();
            show(named('data-step'));
            render();
            restore();
            element.querySelector<HTMLElement>('[data-step-form] [data-step-param]')?.focus();
        }
        else if (action === 'step-bypass') bypass(named('data-step'));
        else if (action === 'step-region-clear') clearRegion();
        else if (action === 'step-undo') undo();
        else if (action === 'step-preset-open') togglePresets();
        else if (action === 'step-preset') choosePreset(named('data-preset'));
        else if (action === 'step-open-recipe') { presetOpen = false; render(); deps.openRecipe?.(); }
        else if (action === 'step-save-recipe') { close(); deps.saveRecipe?.(); }
        else if (action === 'step-redo') redo();
        else if (target.hasAttribute('data-step-region')) deps.onRegion?.();
    });
    element.addEventListener('keydown', event => {
        const body = (event.target as HTMLElement).closest?.('[data-step-hold]');
        // In the open form or menu, the keys are theirs (stepFormKey, stepMenuKey).
        const formKey = open ? stepFormKey(event) : null;
        const menuKey = menu ? stepMenuKey(event) : null;
        if (formKey === 'close' || menuKey === 'close' || (listed && stepListKey(event) === 'close') || (presetOpen && event.key === 'Escape')) { event.stopPropagation(); close(); }
        // In the recipe menu ↑ ↓ Home End move between the presets (Enter and Space choose, as on any button).
        else if (presetOpen && ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
            const items = Array.from(element.querySelectorAll<HTMLElement>('[data-step-preset-menu] [data-preset], [data-step-preset-menu] [role="menuitem"]'));
            const at = items.indexOf(document.activeElement as HTMLElement);
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1
                : (at + (event.key === 'ArrowDown' ? 1 : items.length - 1 + (at < 0 ? 1 : 0))) % items.length;
            event.preventDefault();
            event.stopPropagation();
            items[next]?.focus();
        }
        // Esc in the bar with nothing open is the screen's own (back to the table).
        else if (event.key === 'Escape') { (document.activeElement as HTMLElement | null)?.blur?.(); }
        else if (formKey === 'apply') { event.preventDefault(); event.stopPropagation(); apply(); }
        // The menu's filter: Enter adds the first operation that can go here.
        else if (menuKey === 'add-first') {
            event.preventDefault();
            event.stopPropagation();
            const first = element.querySelector<HTMLElement>('.step-menu-item:not(.is-off)');
            if (first) add(first.getAttribute('data-op') ?? '', first.hasAttribute('data-after') ? first.getAttribute('data-after') || null : undefined);
        }
        // Delete on a chip takes its step out, as Remove does.
        else if ((event.key === 'Delete' || event.key === 'Backspace') && body) { event.preventDefault(); event.stopPropagation(); remove(body.getAttribute('data-step-hold') ?? ''); }
        // M on a chip bypasses its step (or brings it back).
        else if ((event.key === 'm' || event.key === 'M') && body && !event.ctrlKey && !event.metaKey && !event.altKey) { event.preventDefault(); event.stopPropagation(); bypass(body.getAttribute('data-step-hold') ?? ''); }
    });
    // Ctrl+Z / Ctrl+Shift+Z (or Ctrl+Y) undo and redo the bar's edits: with the focus in the bar, or nowhere in
    // particular while this bar is the one in front (the comparison's over the table's; folded away, it still is), and
    // on the other screens, where what is compared is changed too.
    const inFront = (bar: HTMLElement): boolean => (bar.closest('.track-stage') ?? bar).getClientRects().length > 0;
    const removeKeys = keyRouterFor(view).add({
        layer: 'step-bar',
        keydown(event) {
            if (!(event.ctrlKey || event.metaKey) || event.altKey) return false;
            const key = event.key.toLowerCase();
            if (key !== 'z' && key !== 'y') return false;
            const active = document.activeElement as HTMLElement | null;
            const inBar = !!active && element.contains(active);
            if (!inBar) {
                if (!element.isConnected || !(inFront(element) || deps.whole?.anywhere?.()) || (active && active !== document.body && active.closest(OWN_UNDO))) return false;
                const front = document.querySelector<HTMLElement>('[data-step-bar="compare"]');
                if (deps.mode === 'entry' && front && inFront(front)) return false;
            } else if (active?.closest('input, select, textarea')) return false;
            event.preventDefault();
            if (key === 'y' || event.shiftKey) redo(); else undo();
            return true;
        },
    });
    element.addEventListener('input', event => {
        if ((event.target as HTMLElement).matches('[data-step-menu-filter]') && menu) {
            // Only the list is drawn again: the field keeps its focus, its caret and an IME composition in progress.
            menu.filter = (event.target as HTMLInputElement).value;
            const list = element.querySelector<HTMLElement>('[data-step-menu] .step-menu-list');
            if (list) list.innerHTML = menuListHtml();
            return;
        }
        checkForm();
    });
    element.addEventListener('change', event => { if (!(event.target as HTMLElement).matches('[data-step-menu-filter]')) checkForm(); });
    // A click anywhere else drops the draft and the menu, like Esc.
    function putCutoff(name: string, hz: number): void {
        const field = formElement()?.querySelector<HTMLInputElement>(`input[data-step-param="${CSS.escape(name)}"]`);
        if (!field) return;
        field.value = fieldNumber(hz);
        checkForm();
    }
    const pressedOutside = (event: Event): void => { if ((open || menu || presetOpen || listed) && !element.contains(event.target as Node) && !onCurve(event.target)) close(); };
    document.addEventListener('pointerdown', pressedOutside, true);
    // The row is fitted again as its width changes (jsdom has no layout, nor this).
    const observer = typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(fit) : null;
    observer?.observe(element);
    const gripped = attachStepGrip(element, view, () => { if (drawLate) render(); });
    const hold = attachStepHold(element, view, {
        stepAt: id => (state.recipe ? all(state.recipe).find(item => item.id === id) : undefined),
        canHold: step => deps.canHold?.(step) ?? false,
        onHold: step => deps.onStepHold?.(step),
    });
    attachStepDrag(element, document, {
        steps: () => (state.recipe ? recipeSteps(state.recipe, limits()) : null),
        move(step, after) {
            if (!state.recipe) return;
            emit(movedStep(state.recipe, step.id, after));
            show(step.id);
            footer(strings.stepMoved.replace('{op}', stepNamed(step.name, strings)));
        },
    });
    function set(next: StepBarState): void {
        state = next;
        // Re-rendering would wipe what the user is typing into an open form or the menu's filter.
        if (!open && !menu && !presetOpen && !listed) render();
    }
    return {
        element,
        dispose() { removeKeys(); document.removeEventListener('pointerdown', pressedOutside, true); observer?.disconnect(); },
        set,
        follow(next: StepBarState): boolean {
            const before = state.regionRange ?? null, region = next.regionRange ?? null;
            if (sameRegion(before, region)) { set(next); return false; }
            // (Until the chain is there the bar keeps the region it had: the edit is made once there is one to edit.)
            set({ ...next, regionRange: before });
            // (One the app took away itself, with the folder it was of, is no edit; the user's own was `noticed`, or will be.)
            return importRegion(region, !deps.whole || deps.whole.missed?.() === true);
        },
        close,
        recipeName,
        opened,
        filter: shownFilter,
        moveCutoff(name, hz) {
            const now = shownFilter();
            if (now) putCutoff(name, cutoffAt(now, name, hz));
        },
        restoreCutoff: putCutoff,
        keepClear(row) {
            const form = formElement();
            if (!form) return;
            const bar = element.getBoundingClientRect(), height = form.offsetHeight;
            const covers = row !== null && row + HANDLE_PX > bar.bottom && row - HANDLE_PX < bar.bottom + height;
            // Under the row, or over it (and over a part of the bar) where the window ends too soon; in a window with room for neither, at its foot.
            const under = (row ?? 0) + HANDLE_PX, over = (row ?? 0) - HANDLE_PX - height, last = (view?.innerHeight || Infinity) - height;
            const top = covers ? `${(under <= last ? under : over >= 0 ? over : last) - bar.top}px` : '';
            if (form.style.top !== top) form.style.top = top;
        },
        settle() {
            const now = settled();
            if (now && shownFilter() && recipeKey(now.recipe) !== recipeKey(state.recipe ?? undefined)) emit(now.recipe);
        },
        whole(next) {
            deps.whole?.settle?.();
            const here = wholeNow();
            if (!here) return;
            emitted += 1;
            edits.record(Object.assign(here, { whole: true as const }));
            open = null;
            listed = false;
            arrive({ ...next, origin: null, whole: true }, here);
            footer('');
        },
        wholeLast: () => edits.last()?.whole === true,
        undoWhole() { if (edits.last()?.whole) travel('undo', ''); },
        snapshot() {
            const fresh = deps.whole?.now();
            return fresh ? { ...fresh, origin } : null;
        },
        noticed(before, what) {
            const fresh = deps.whole?.now();
            if (!fresh) return () => false;
            state = { ...state, recipe: fresh.recipe, stage: fresh.stage, ...(state.recipe ? {} : { regionRange: before.region }) };
            if (!sameRegion(state.regionRange ?? null, fresh.region)) importRegion(fresh.region, false);
            emitted += 1;
            edits.record({ ...before, what });
            render();
            const mine = emitted;
            return () => {
                if (emitted !== mine) return false;
                emitted += 1;
                edits.retract();
                render();
                return true;
            };
        },
        forget() { edits.forget(); render(); },
        conditions() {
            if (!state.recipe) return '';
            const done = doneSteps(state.recipe);
            // (A step before the slice, or with the slice bypassed, is of the whole recording.)
            const range = done.some(step => step.operation === TIME_SLICE) ? state.regionReached ?? state.regionRange : undefined;
            return `${[strings.stepInput, ...doneNames(done)].join(' → ')} · ${strings.stepRegion} ${range ? secondsSpanText(range.start, range.end) : strings.stepAll}`;
        },
        chain: () => (state.recipe && doneNames(doneSteps(state.recipe)).join(' → ')) || strings.stepInput,
        edit(recipe, said, region, file) {
            const here = now();
            emit(recipe, region);
            // No longer the chain it was: named after the file it came from.
            if (file !== undefined) { origin = { file, chain: recipeKey(recipe) }; render(); }
            footer(said);
            const mine = emitted;
            return () => {
                if (emitted !== mine || !here) return;
                emitted += 1;
                edits.retract();
                applySnapshot(here);
            };
        },
    };
}

/** Each preset's name and the picture it gives, in the bar's language. */
const PRESET_TEXT: Record<string, [keyof StepBarStrings, keyof StepBarStrings]> = {
    spectrum: ['presetSpectrumName', 'presetSpectrumGraph'],
    octave: ['presetOctaveName', 'presetOctaveGraph'],
    spectrogram: ['presetSpectrogramName', 'presetSpectrogramGraph'],
    level: ['presetLevelName', 'presetLevelGraph'],
    loudness: ['presetLoudnessName', 'presetLoudnessGraph'],
    roughness: ['presetRoughnessName', 'presetRoughnessGraph'],
};

export function presetName(id: string, strings: StepBarStrings): string {
    const keys = PRESET_TEXT[id];
    return keys ? strings[keys[0]] : id;
}

/** The optional packages a preset's steps need that this runtime lacks (the Web version's). */
function presetLacks(preset: RecipePreset, lacks: ReadonlySet<string>): string[] {
    return [...new Set(recipeNodes(preset.recipe).flatMap(node => catalogOperation(node.operation)?.needs ?? []))].filter(name => lacks.has(name));
}

/** The recipe button's menu: one line per preset, its name and the picture it gives; the chain's own is checked, one this runtime cannot run greyed with why. */
export function presetMenuHtml(recipe: RecipeDocument | null, strings: StepBarStrings, lacks: ReadonlySet<string> = new Set(), files: { open?: boolean; save?: boolean } = {}): string {
    const current = presetOf(recipe)?.id;
    const items = RECIPE_PRESETS.map(preset => {
        const keys = PRESET_TEXT[preset.id];
        const missing = presetLacks(preset, lacks);
        const graph = missing.length ? strings.stepOffUnavailable.replace('{packages}', missing.join(', ')) : keys ? strings[keys[1]] : '';
        return `<button type="button" class="step-menu-item step-preset-item${missing.length ? ' is-off' : ''}" role="menuitemradio" aria-checked="${preset.id === current}"${missing.length ? ' aria-disabled="true"' : ''} data-action="step-preset" data-preset="${escapeHtml(preset.id)}" ${hintAttr(graph)}>`
            + `<span class="step-preset-name">${escapeHtml(presetName(preset.id, strings))}</span><span class="step-preset-graph">${escapeHtml(graph)}</span></button>`;
    }).join('');
    // A recipe file of one's own opens from the same menu as the presets, beside the chain it replaces (#1050); the chain
    // is saved from there too (#1150), and its hint says what the file alone computes otherwise (R1).
    const file = (action: string, name: string, hint: string): string => `<button type="button" class="step-menu-item step-preset-item" role="menuitem" ${action} ${hintAttr(hint)}><span class="step-preset-name">${escapeHtml(name)}</span><span class="step-preset-graph">.recipe.json</span></button>`;
    const own = (files.open ? file('data-action="step-open-recipe"', strings.btnOpenRecipe, strings.hintOpenRecipe) : '')
        + (files.save ? file('data-action="step-save-recipe"', strings.btnSaveSteps, fillTemplate(strings.hintSaveSteps, { ends: SKIPPED_ENDS_S })) : '');
    return `<div class="step-menu step-preset-menu" data-step-preset-menu role="menu" aria-label="${escapeHtml(strings.stepPresetMenu)}">${items}${own ? `<div class="step-menu-sep" role="separator"></div>${own}` : ''}</div>`;
}
