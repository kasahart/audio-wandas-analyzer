/**
 * The steps the recordings are analysed by: the one place they are held (docs/figure-design.md 第 8 節). What a chain is
 * made of is not known here (`Recipe` is the caller's type), as nothing outside this folder is.
 */

export interface StepsState<Recipe> {
    /** The chain in use: the edited one, else the host's own; null until the host has said it. */
    readonly current: () => Recipe | null;
    /** The host's own chain. */
    readonly standard: () => Recipe | null;
    setStandard(recipe: Recipe): void;
    /** The chain edited in the comparison's step bar, or opened from a file; null: the host's own is in use. */
    readonly edited: () => Recipe | null;
    /** A new chain, tried whole again: a step that failed under the old one may not now. */
    edit(recipe: Recipe): void;
    /** The edited chain as it was kept from before (a folder opened, its session back); nobody is told. */
    restore(recipe: Recipe | null): void;
    /** The steps that failed on a file, with the reason, by step id: the chain is broken until it changes. */
    readonly failed: () => Readonly<Record<string, string>>;
    fail(step: string, reason: string): void;
    /** Told of each new chain. */
    onEdit(listener: (recipe: Recipe) => void): void;
}

export function createStepsState<Recipe>(): StepsState<Recipe> {
    let standard: Recipe | null = null;
    let edited: Recipe | null = null;
    let failed: Readonly<Record<string, string>> = {};
    const listeners: Array<(recipe: Recipe) => void> = [];
    return {
        current: () => edited ?? standard,
        standard: () => standard,
        setStandard(recipe) { standard = recipe; },
        edited: () => edited,
        edit(recipe) {
            edited = recipe;
            failed = {};
            for (const listener of listeners) listener(recipe);
        },
        restore(recipe) { edited = recipe; },
        failed: () => failed,
        fail(step, reason) { failed = { ...failed, [step]: reason }; },
        onEdit(listener) { listeners.push(listener); },
    };
}
