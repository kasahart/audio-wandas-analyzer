/**
 * The step bar's row of chips: ↶ ↷, the Recipe's name (on the comparison, the recipe button), the input, every step as a round chip joined by →, and
 * ＋ at the end; and the list of the steps, for a row too short to hold them. Markup only: the bar answers the buttons.
 */
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import { recipeSteps, TIME_SLICE, type RecipeStep } from '../../../shared/recipe/recipeSteps';
import { INPUT_FRAME } from '../../../shared/recipe/recipeCatalog';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { titledHintAttr as hintAttr } from '../common/hintFooter';
import { currentStepId, INPUT_STAGE, lastRunningStep, orderedSteps, removable, shownStep, stepFlow, stepLimits, type StepBarState, type StepBarStrings } from './stepBarModel';
import { invalidReason, stepLabel } from './stepLabels';
import type { StepMenuState } from './stepMenu';

/** What the chips are drawn from: the Recipe and the bar's state, and what is open on it. */
export interface StepChipsContext {
    recipe: RecipeDocument;
    state: StepBarState;
    strings: StepBarStrings;
    mode: 'entry' | 'compare';
    /** The step whose settings form is open. */
    open: string | null;
    menu: StepMenuState | null;
    /** Comparison only: the region chip is set and cleared from the bar. */
    regionSettable: boolean;
    /** Comparison only: the input is a chip, pressed to show the files' waveforms. */
    inputSelectable: boolean;
    /** The step right before the one on screen. */
    before?: string;
    /** The list of the steps is open (stepListHtml). */
    listed?: boolean;
    canUndo: boolean;
    canRedo: boolean;
    /** Comparison only: the recipe button in place of the bar's name, what it reads and whether its menu is open. */
    preset?: { label: string; open: boolean };
}

/** Icons drawn in the text colour of the chip they sit in. */
const ICON = {
    more: '<svg class="step-icon step-dots" viewBox="0 0 12 12" aria-hidden="true"><circle cx="2" cy="6" r="1.1"/><circle cx="6" cy="6" r="1.1"/><circle cx="10" cy="6" r="1.1"/></svg>',
    open: '<svg class="step-icon" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 5l3 3 3-3"/></svg>',
    invalid: '<svg class="step-icon" viewBox="0 0 12 12" aria-hidden="true"><path d="M6 2v5M6 9.5v.5"/></svg>',
};

/**
 * One step: a round chip with a dot in its Frame's colour. Its body is pressed to see the step's Frame and
 * held to see what the step does; … (shown on the chip on screen, and on one pointed at) opens its settings with
 * everything else done to it (stepForm.ts); the chip is dragged to move it. On the comparison a region other than the entry table's has ↺.
 */
export function stepChipHtml(step: RecipeStep, context: StepChipsContext): string {
    const { recipe, state, strings, open } = context;
    const comparison = context.mode === 'compare';
    const region = step.operation === TIME_SLICE && context.regionSettable;
    const differs = comparison && step.operation === TIME_SLICE && !!state.regionDiffers;
    const what = strings.stepFrameHint.replace('{op}', step.name).replace('{frame}', step.output);
    const label = escapeHtml(stepLabel(step, strings, state));
    const current = currentStepId(recipe, state, context.mode);
    const order = orderedSteps(stepFlow(recipe, state));
    const classes = ['step-chip'];
    if (step.id === current) classes.push('is-current');
    // The steps after the one on screen are dimmed.
    else if (order.findIndex(item => item.id === step.id) > order.findIndex(item => item.id === current)) classes.push('is-after');
    // The one right before it stays in the row the longest where the row is short (stepBar.ts, fit).
    if (context.before === step.id) classes.push('is-before');
    if (step.invalid !== undefined) classes.push('is-invalid');
    if (step.bypassed) classes.push('is-bypassed');
    if (open === step.id) classes.push('is-open');
    if (differs) classes.push('is-differs');
    const movable = removable(step);
    const why = step.invalid !== undefined ? invalidReason(step, strings, recipeSteps(recipe, stepLimits(state))) : strings.stepTapHint;
    const dot = `<span class="step-dot" data-kind="${escapeHtml(step.invalid === undefined ? step.output : '')}" aria-hidden="true"></span>`;
    const body = `<button type="button" class="step-body" data-step-hold="${escapeHtml(step.id)}" ${hintAttr(`${why} — ${what}${movable ? ` · ${strings.stepDragHint}` : ''}`)}>${dot}<span class="step-chip-text">${label}</span></button>`;
    const gearIcon = step.invalid !== undefined ? ICON.invalid : open === step.id ? ICON.open : ICON.more;
    const gear = removable(step) || region
        ? `<button type="button" class="step-gear" data-action="step-settings" data-step="${escapeHtml(step.id)}" aria-label="${escapeHtml(strings.stepSettings)}" ${hintAttr(step.invalid !== undefined ? why : strings.stepSettings)}>${gearIcon}</button>` : '';
    const reset = differs ? `<button type="button" class="step-reset" data-step-region ${hintAttr(strings.hintRegionMark)}>↺</button>` : '';
    return `<span class="${classes.join(' ')}" data-step-id="${escapeHtml(step.id)}"${movable ? ' draggable="true"' : ''}>${body}${gear}${reset}</span>`;
}

const addHtml = (after: RecipeStep | undefined, context: StepChipsContext): string => {
    const { strings, menu } = context;
    return `<button type="button" class="step-add" data-action="step-add" data-after="${escapeHtml(after?.id ?? '')}" aria-label="${escapeHtml(strings.stepAdd)}" aria-expanded="${!!menu && menu.after === (after?.id ?? null)}" ${hintAttr(strings.stepMenuTitle)}>＋</button>`;
};

/** The bar's row of chips. */
export function stepChipsHtml(context: StepChipsContext): string {
    const { recipe, state, strings } = context;
    const { chain, tail } = stepFlow(recipe, state);
    const name = context.preset
        ? `<button type="button" class="step-preset" data-brief="${escapeHtml(strings.stepPresetBrief)}" aria-label="${escapeHtml(context.preset.label)}" data-action="step-preset-open" aria-haspopup="menu" aria-expanded="${context.preset.open}" ${hintAttr(strings.stepPresetMenu)}><span class="step-preset-label">${escapeHtml(context.preset.label)}</span>${ICON.open}</button>`
        : `<span class="step-label step-name" ${hintAttr(strings.stepRecipeName)}>${escapeHtml(strings.btnStage)}</span>`;
    const current = currentStepId(recipe, state, context.mode);
    const inputText = `<span class="step-dot" data-kind="${INPUT_FRAME}" aria-hidden="true"></span>${escapeHtml(state.files ? strings.stepInputFiles.replace('{n}', String(state.files)) : strings.stepInput)}`;
    // On the comparison the input is a chip too: pressed, it shows the files as they come in.
    const input = context.inputSelectable
        ? `<span class="step-chip step-input${current === INPUT_STAGE ? ' is-current' : ''}" data-step-input data-step-id="${INPUT_STAGE}"><button type="button" class="step-body" data-step-hold="${INPUT_STAGE}" ${hintAttr(strings.stepInputHint)}>${inputText}</button></span>`
        : `<span class="step-input" data-step-input>${inputText}</span>`;
    const steps = [...chain, ...tail].filter(step => shownStep(step, state));
    const last = lastRunningStep(recipe, state);
    const link = '<span class="step-arrow" aria-hidden="true">→</span>';
    const at = steps.findIndex(step => step.id === current);
    const node = (step: RecipeStep): string => stepChipHtml(step, { ...context, before: steps[at - 1]?.id });
    // Where the row is too short for every chip, the steps are behind this button (shown then only).
    const list = `<button type="button" class="step-list" data-action="step-list" aria-haspopup="menu" aria-expanded="${!!context.listed}" ${hintAttr(strings.stepListHint)}>${escapeHtml(strings.stepList.replace('{n}', String(steps.length)))}${ICON.open}</button>`;
    const history = `<span class="step-history">`
        + `<button type="button" class="step-undo" data-action="step-undo" aria-label="${escapeHtml(strings.stepUndo)}" ${hintAttr(strings.stepUndo)}${context.canUndo ? '' : ' disabled'}>↶</button>`
        + `<button type="button" class="step-redo" data-action="step-redo" aria-label="${escapeHtml(strings.stepRedo)}" ${hintAttr(strings.stepRedo)}${context.canRedo ? '' : ' disabled'}>↷</button></span>`;
    const parts: string[] = [history, name, list, input];
    steps.forEach(step => parts.push(link, node(step)));
    parts.push(`<span class="step-end"><span class="step-arrow" aria-hidden="true">→</span>${addHtml(last, context)}</span>`);
    return `<div class="step-row">${parts.join('')}</div>`;
}

/** Every step in the chain's order, each to be shown or to have its settings opened: what the row's short form leaves out. */
export function stepListHtml(context: StepChipsContext): string {
    const { recipe, state, strings } = context;
    const { chain, tail } = stepFlow(recipe, state);
    const current = currentStepId(recipe, state, context.mode);
    const item = (id: string, text: string, gear: boolean): string => `<div class="step-list-item"><button type="button" class="step-list-body" data-action="step-list-pick" data-step="${escapeHtml(id)}"${id === current ? ' aria-current="step"' : ''}>${escapeHtml(text)}</button>`
        + (gear ? `<button type="button" class="step-gear" data-action="step-settings" data-step="${escapeHtml(id)}" aria-label="${escapeHtml(strings.stepSettings)}" ${hintAttr(strings.stepSettings)}>${ICON.more}</button>` : '') + '</div>';
    return `<div class="step-menu step-list-menu" role="dialog" aria-label="${escapeHtml(strings.btnStage)}" data-step-list-menu>${context.inputSelectable ? item(INPUT_STAGE, strings.stepInput, false) : ''}`
        + [...chain, ...tail].filter(step => shownStep(step, state)).map(step => item(step.id, stepLabel(step, strings, state), removable(step) || (step.operation === TIME_SLICE && context.regionSettable))).join('')
        + `<button type="button" class="step-list-add" data-action="step-add" data-after="${escapeHtml(lastRunningStep(recipe, state)?.id ?? '')}">＋ ${escapeHtml(strings.stepAdd)}</button></div>`;
}

/** What a key does in the open list: Esc closes it. */
export function stepListKey(event: Pick<KeyboardEvent, 'key'>): 'close' | null {
    return event.key === 'Escape' ? 'close' : null;
}
