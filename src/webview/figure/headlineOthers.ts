/** Where else a Δ of levels is large, in the Figure's words: the places are the figure service's (figures/headline.py `other_peaks`), none is chosen here (#1518). */
import type { FigureHeadline } from '../answers/protocol';

/** Largest first, each with its point (`x`, `value`) and the range across to look at it in; how many `more` there are. */
export interface HeadlineOthers { named: ReadonlyArray<{ at: string; amount: string; above: boolean; x: number; value: number; near: [number, number] }>; more: number }

/** The headline's other places; null: where else cannot be told. `across` and `level` write a place and a level as the headline does. */
export function headlineOthers(others: FigureHeadline['others'], across: (x: number, step: number | undefined) => string, level: (value: number) => string): HeadlineOthers | null {
    if (!others) return null;
    return {
        named: others.named.map(item => ({ at: across(item.x, item.xStep), amount: level(item.value).replace(/^[+−]/u, ''), above: item.value > 0, x: item.x, value: item.value, near: [item.near.low, item.near.high] })),
        more: others.more,
    };
}
