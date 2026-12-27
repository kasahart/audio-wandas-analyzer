/**
 * The first values of a sharpness series are of a calculation still settling (MoSQITo's loudness filters start from
 * silence), and can be many times the sound's own. wandas gives them, so the Recipe that is run, and the one written to
 * a file, trims them with wandas' own trim: the same Recipe on screen and in the file, so the same numbers. The step bar
 * keeps the one step the user added.
 */
import type { RecipeDocument } from './recipeSelection';
import { bypassedSteps, decodeParam, encodeNumber, plainFloats, recipeChain, recipeNodes, TIME_SLICE, type RecipeNode } from './recipeSteps';

/** How much of the start of a sharpness series is left out (s). */
export const SETTLING_S = 0.3;
/** Not the loudness itself: it only rises from 0, never above the sound's own, so it decides no largest Δ (docs/display-rules.md R1). */
const SETTLES = 'wandas.audio.sharpness_din';
const TRIM = 'wandas.audio.trim';
/** What the calculation is named by in a Recipe with its start trimmed: the trim has the step's own id, so the step's result is the trimmed one (scan_service.py SETTLING_MARK). */
const SETTLING_MARK = '-settling';

/** Whether `operation` gives values over time whose start is left out. */
export const settles = (operation: string | undefined): boolean => operation === SETTLES;

/** The Recipe with the start of every sharpness series trimmed. */
export function withSettledStart(recipe: RecipeDocument): RecipeDocument {
    const nodes = recipeNodes(recipe);
    if (!nodes.some(node => settles(node.operation))) return recipe;
    const params: RecipeNode['params'] = { $type: 'map', entries: [['start', encodeNumber(SETTLING_S, 'float', plainFloats(recipe))]] };
    return { ...recipe, nodes: nodes.flatMap(node => (settles(node.operation)
        ? [{ ...node, id: node.id + SETTLING_MARK }, { id: node.id, operation: TRIM, version: 1, inputs: [node.id + SETTLING_MARK], params }]
        : [node])) };
}

/** The step bar's step that node `id` of a Recipe with its starts trimmed belongs to. */
export const settledStep = (id: string): string => (id.endsWith(SETTLING_MARK) ? id.slice(0, -SETTLING_MARK.length) : id);

/** A Recipe opened: a sharpness with its start trimmed is the one step again, whatever its nodes are named, so its start is not trimmed twice. */
export function withoutSettledStart(recipe: RecipeDocument): RecipeDocument {
    const nodes = recipeNodes(recipe), bypassed = bypassedSteps(recipe);
    const byId = new Map(nodes.map(node => [node.id, node]));
    const folded = new Set<string>();
    const kept = nodes.map(node => {
        const source = byId.get(node.inputs[0]);
        if (!source || !settles(source.operation) || !trimsSettling(node) || bypassed.includes(node.id) || bypassed.includes(source.id)) return node;
        if (recipe.output === source.id || nodes.filter(other => other.inputs.includes(source.id)).length !== 1) return node;
        folded.add(source.id);
        return { ...source, id: node.id };
    });
    return folded.size ? { ...recipe, nodes: kept.filter(node => !folded.has(node.id)) } : recipe;
}

function trimsSettling(node: RecipeNode): boolean {
    const at = (name: string): unknown => decodeParam(node.params.entries.find(([key]) => key === name)?.[1] ?? null);
    return node.operation === TRIM && at('start') === SETTLING_S && at('end') === null;
}

/** Whether a sharpness stands before the time slice: the slice then cuts a series that begins later than the recording, so its times are the recording's own (source times). */
export function settlesBeforeSlice(recipe: RecipeDocument): boolean {
    const chain = recipeChain(recipe);
    return chain.slice(0, Math.max(0, chain.findIndex(node => node.operation === TIME_SLICE))).some(node => settles(node.operation));
}
