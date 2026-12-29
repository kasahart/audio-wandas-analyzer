export interface RecipeInput {
    id: string;
    name: string;
    kind: string;
}

/** A wandas Recipe as written by `RecipePlan.save()`; the backend's wandas validates the graph. */
export interface RecipeDocument {
    schema: 'wandas.recipe';
    inputs: RecipeInput[];
    [key: string]: unknown;
}

export function isRecipeDocument(value: unknown): value is RecipeDocument {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
    const recipe = value as Record<string, unknown>;
    const inputs = recipe['inputs'];
    return recipe['schema'] === 'wandas.recipe'
        && Array.isArray(inputs)
        && inputs.every(input => !!input && typeof input === 'object'
            && (['id', 'name', 'kind'] as const).every(key => typeof (input as RecipeInput)[key] === 'string'));
}
