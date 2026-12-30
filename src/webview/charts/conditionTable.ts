/**
 * What the table under the comparison's spectrum is read from (screens/conditionTable.ts): the figure spec, data only.
 * One lane has the levels, the base's mean and each compared line's (a condition's mean; a lone recording as it is);
 * the other each one's difference from the base's mean, a condition's with its 95 % interval. It is drawn on no page:
 * the figure service computes and counts it as it does the figure's own lines. The lines have the figure's roles: whose
 * unit and reference the others are matched against goes by them (R4), so the two are of the same recordings.
 */
import type { FigureKey, FigureLine, FigureSpec } from '../figure/index';

export const TABLE_LINE = { base: 'base', level: (n: number): string => `level${n}`, delta: (n: number): string => `delta${n}` } as const;

export interface ConditionTableInputs {
    /** The base's recordings. */
    readonly base: readonly string[];
    /** What is compared, in the order listed; a list is a condition. */
    readonly compare: ReadonlyArray<string | readonly string[]>;
    readonly keys: readonly FigureKey[];
}

export const conditionTable = (s: ConditionTableInputs): FigureSpec => {
    const base = [...s.base];
    const levels: FigureLine[] = [
        { id: TABLE_LINE.base, of: { mean: base }, role: 'base' },
        ...s.compare.map((item, at): FigureLine => ({ id: TABLE_LINE.level(at + 1), of: typeof item === 'string' ? { key: item } : { mean: [...item] }, role: `compare${at + 1}` })),
    ];
    const deltas = s.compare.map((item, at): FigureLine => ({ id: TABLE_LINE.delta(at + 1), of: typeof item === 'string' ? { delta: { compare: item, base, of: 'mean' } } : { meanDelta: { compare: [...item], base } }, role: `compare${at + 1}` }));
    const named = new Set([...base, ...s.compare.flat()]);
    return { lanes: [{ id: 'levels', kind: 'lines', lines: levels }, { id: 'deltas', kind: 'lines', lines: deltas }], keys: s.keys.filter(key => named.has(key.key)) };
};
