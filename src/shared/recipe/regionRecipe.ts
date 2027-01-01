import type { EntryRegion } from '../analysis/entryScan';
import type { RecipeDocument } from './recipeSelection';
import { recipeNodes, recipeSteps, TIME_SLICE, withDefaults, withParam } from './recipeSteps';
import { settlesBeforeSlice, withSettledStart } from './settledStart';

/**
 * The chain with the region compared as its time slice and every default written out, so wandas replays it as asked.
 * `placed`: a recording has a time offset, and the region is of the tracks' timeline. One Recipe is for every recording,
 * so it holds none of theirs: its slice is of source time, which a Frame given its own offset is cut by at its own part.
 * The start of a sharpness is trimmed as on screen; after one, the region is of source time too.
 * `later`: how much later (s) than the region its slice is (`laterBy`).
 */
export function reportRecipe(recipe: RecipeDocument, region: EntryRegion | null, placed = false, later = 0): RecipeDocument {
    const full = withSettledStart(withDefaults(recipe));
    const slice = recipeSteps(full).find(step => step.operation === TIME_SLICE);
    if (!slice || !region) return full;
    const cut = withParam(withParam(full, slice.id, { name: 'start', kind: 'float' }, region.start + later), slice.id, { name: 'end', kind: 'float' }, region.end + later);
    if (!placed && !settlesBeforeSlice(recipe)) return cut;
    const sourced = withParam(cut, slice.id, { name: 'reference', kind: 'str' }, 'source');
    // (A slice of source times is version 2's.)
    return { ...sourced, nodes: recipeNodes(sourced).map(node => (node.id === slice.id ? { ...node, version: 2 } : node)) };
}
