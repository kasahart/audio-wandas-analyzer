/** The names of this page's session and of each analysis whose results it shows: an answer names the analysis it was asked under. */
export interface AnalysisIds {
    readonly session: string;
    now(this: void): string;
    /** New results are shown: what was asked before is of another analysis. */
    next(this: void): void;
}

export function createAnalysisIds(): AnalysisIds {
    const session = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    let generation = 1;
    return { session, now: () => `analysis-${session}-${generation.toString(36)}`, next: () => { generation += 1; } };
}
