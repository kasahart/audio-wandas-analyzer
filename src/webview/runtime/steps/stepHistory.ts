/** The step bar's undo / redo: every edit from the bar keeps what was there before, the last `limit` of them. */
export interface StepHistory<T> {
    /** An edit is made while `here` is on screen: `here` can be gone back to, and what was undone is dropped. */
    record(here: T): void;
    /**
     * What ↶ goes back to, keeping `here` for ↷; undefined when there is nothing to undo, or nothing on screen
     * (`here` null) to come back to, which drops the step undone.
     */
    undo(here: T | null): T | undefined;
    /** What ↷ goes forward to, keeping `here` for ↶; undefined as for undo. */
    redo(here: T | null): T | undefined;
    /**
     * The last edit recorded is taken back as if it was never made (a click on a plot that a double click's second press
     * takes back, R13): what it recorded is returned, and what ↷ had before it comes back; undefined with none.
     */
    retract(): T | undefined;
    /** What ↶ goes back to, left where it is; undefined with nothing to undo. */
    last(): T | undefined;
    /** Nothing is there to undo or redo any more: what it was of is gone. */
    forget(): void;
    canUndo(): boolean;
    canRedo(): boolean;
}

export const STEP_HISTORY_LIMIT = 50;

export function createStepHistory<T>(limit = STEP_HISTORY_LIMIT): StepHistory<T> {
    const past: T[] = [], future: T[] = [];
    /** What ↷ had before the last edit dropped it, for retract. */
    let dropped: T[] = [];
    function travel(from: T[], to: T[], here: T | null): T | undefined {
        const target = from.pop();
        if (target === undefined || here === null) return undefined;
        to.push(here);
        return target;
    }
    return {
        record(here) {
            past.push(here);
            if (past.length > limit) past.shift();
            dropped = future.splice(0);
        },
        retract() {
            const here = past.pop();
            if (here !== undefined) future.splice(0, future.length, ...dropped);
            dropped = [];
            return here;
        },
        undo: here => travel(past, future, here),
        redo: here => travel(future, past, here),
        last: () => past.at(-1),
        forget() { past.length = 0; future.length = 0; dropped = []; },
        canUndo: () => past.length > 0,
        canRedo: () => future.length > 0,
    };
}
