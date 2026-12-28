/**
 * The part of the answer store (docs/plot-layers.md, layer 1) that the webview and the extension host share: the
 * version an answer is of, how long a failure stands, and the latest answer of each file. The webview reads it through
 * runtime/common/answerStore.ts; the host keeps its analyses with it (panelSession.ts).
 */

/** How long a failed answer stands (ms): until then it reads as failed; after it, the next ask sends it again. */
export const FAILED_RETRY_MS = 5000;

/** Calls `then` once a failure's pause is over (a timer that keeps nothing alive). */
export function afterPause(then: (() => void) | undefined): void {
    if (!then) return;
    (setTimeout(then, FAILED_RETRY_MS + 10) as { unref?: () => void }).unref?.();
}

/**
 * Where an answer's file version and calibration are in its key, which every key says (never left out by default):
 * - `fileVersion` and `calibration` given apart;
 * - `basis`: one string the screen names both by (stageSource.stageBasis: the scan's condition and the track's calibration);
 * - `by`: the ask itself names them: the backend's data keys (each a hash of the file version, Recipe, region, channels,
 *   calibration and step), the full request as sent (a pair request names each file's sourceVersion), or the source
 *   the answer is kept in (itself kept under its track's file version and calibration). A track's analysis is no
 *   version: the file can be rewritten under it, so a lane's answers name the track's sourceVersion instead.
 */
export type AnswerVersion =
    | { fileVersion: string; calibration: string }
    | { basis: string }
    | { by: 'data-keys' | 'request' | 'source' };

/** The version's parts in one order, for a key. */
export const versionParts = (version: AnswerVersion): string[] =>
    ('by' in version ? ['by', version.by] : 'basis' in version ? ['basis', version.basis] : [version.fileVersion, version.calibration]);
const versionText = (version: AnswerVersion): string => JSON.stringify(versionParts(version));

/** What a latest answer was asked under: the recipe and condition, and the version of its subject (`wanted` reads it). */
export interface AskedUnder { recipeKey?: string; condition?: string; version?: AnswerVersion }

/**
 * The latest answer for each subject (a file, a track's channel): what a table shows of each file whatever it was last
 * asked under, with what it was asked under so a stale one is told apart. `view` is the ready values, for the readers
 * that take a map of them. A subject that changes (a file written again) is asked for when `wanted` says so: what it
 * has shows until the new answer is in, and an answer that was asked of an older version stays wanted.
 */
export interface LatestAnswers<T, K extends string | number = string> {
    readonly view: ReadonlyMap<K, T>;
    get(subject: K): T | undefined;
    has(subject: K): boolean;
    /** What the subject's answer was asked under, as it was set. */
    under(subject: K): AskedUnder | undefined;
    set(subject: K, value: T, under?: AskedUnder): void;
    /** The subject could not be answered, and why (a header that could not be read). */
    fail(subject: K, reason: string, under?: AskedUnder): void;
    /** Why the subject's answer failed, while it has none. */
    failure(subject: K): string | undefined;
    readonly failures: ReadonlyMap<K, string>;
    /** Whether the subject is to be asked for now: it has no answer of `version`, or its failure is FAILED_RETRY_MS old. */
    wanted(subject: K, version: AnswerVersion): boolean;
    delete(subject: K): void;
    clear(): void;
}

/** `retried`: called once a failure's pause is over, so the subject is asked for anew. */
export function createLatestAnswers<T, K extends string | number = string>(now: () => number = () => Date.now(), retried?: () => void): LatestAnswers<T, K> {
    const values = new Map<K, T>();
    const unders = new Map<K, AskedUnder>();
    const failures = new Map<K, string>();
    const retryAt = new Map<K, number>();
    const put = (subject: K, under: AskedUnder | undefined): void => {
        retryAt.delete(subject);
        if (under) unders.set(subject, under);
        else unders.delete(subject);
    };
    return {
        view: values,
        failures,
        get: subject => values.get(subject),
        has: subject => values.has(subject),
        under: subject => unders.get(subject),
        set(subject, value, under) {
            values.set(subject, value);
            failures.delete(subject);
            put(subject, under);
        },
        fail(subject, reason, under) {
            // The failure is the subject's answer now: what it had before is not shown for it.
            values.delete(subject);
            failures.set(subject, reason);
            put(subject, under);
            retryAt.set(subject, now() + FAILED_RETRY_MS);
            afterPause(retried);
        },
        failure: subject => failures.get(subject),
        wanted(subject, version) {
            const at = unders.get(subject)?.version;
            return !at || versionText(at) !== versionText(version) || now() >= (retryAt.get(subject) ?? Infinity);
        },
        delete(subject) { values.delete(subject); failures.delete(subject); put(subject, undefined); },
        clear() { values.clear(); unders.clear(); failures.clear(); retryAt.clear(); },
    };
}
