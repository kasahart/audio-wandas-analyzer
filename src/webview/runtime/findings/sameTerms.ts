import { channelOfRecipe } from '../../../shared/recipe/channelSelection';
import type { RecipeDocument } from '../../../shared/recipe/recipeSelection';
import type { Region } from '../../state/comparison';

/** What a finding's number was computed under: its steps, and the range they cut out (null: the whole recordings). */
export interface FindingTerms { recipe: RecipeDocument; region: Region | null }

/** What the figures on screen are computed under now. A state of the page that changes their numbers is a field here. */
export interface ScreenTerms {
    recipe: RecipeDocument | null;
    region: Region | null;
    /** The step on show, by its id. */
    stage: string | undefined;
    /** A step is held: the figures show the chain without it. */
    held: boolean;
    /** The two recordings compared: how far each one's track is moved (s), and its channel (null: the only one there is). */
    recordings: ReadonlyArray<{ offset: number; channel: number | null }>;
}

/**
 * Whether a finding's number and the one on screen are of the same thing, so that one may be said to be like the other
 * or not. The one place that is decided: a difference looked for elsewhere is found one at a time (#1413).
 */
export function onSameTerms(finding: FindingTerms, now: ScreenTerms): boolean {
    const channel = channelOfRecipe(finding.recipe);
    return !now.held
        && now.region?.start === finding.region?.start && now.region?.end === finding.region?.end
        && now.stage === finding.recipe.output
        && JSON.stringify(now.recipe) === JSON.stringify(finding.recipe)
        && now.recordings.every(recording => !recording.offset && (recording.channel === null || recording.channel === channel));
}
