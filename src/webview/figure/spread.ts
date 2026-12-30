/**
 * A line's spread (its recordings' smallest to largest at each point; a Δ of means' 95 % interval): how it is placed,
 * painted and said; and the bars of a line of bands, whose edges it follows. What it is comes with the picture (python-backend/figures/picture.py); nothing is computed here.
 */
import type { DrawnLine } from './picturePoints';

export interface SpreadWords {
    /** What goes with a line's value in the readout: its recordings' lowest and highest there; a mean's 95 % interval; a Δ of means'. */
    plotSpread: string;
    plotMeanInterval: string;
    plotInterval: string;
    /** What an exported table's columns of the two ends add to the value's column's name. */
    plotSpreadLow: string;
    plotSpreadHigh: string;
    plotMeanIntervalLow: string;
    plotMeanIntervalHigh: string;
    plotIntervalLow: string;
    plotIntervalHigh: string;
}

/** Closed outlines (px), one a stretch without a gap. */
export type SpreadOutlines = Array<Array<[number, number]>>;

/** How strongly a spread is filled: two lie over one another and both lines stay readable on them. */
const SPREAD_ALPHA = 0.2;

/** A line of bands as drawn: a bar a band between its edges' places, at its value's (a gap: no value). */
export const bandBars = (edges: readonly number[], values: ReadonlyArray<number | null>, xPx: (x: number) => number, yPx: (value: number) => number): Array<[number, number, number] | null> =>
    values.map((value, at) => (value === null || value === undefined ? null : [xPx(edges[at]), xPx(edges[at + 1]), yPx(value)]));

/** A line's spread as drawn, along its points; of bands, along their bars' edges. */
export function spreadOutlines(line: DrawnLine, xPx: (x: number) => number, yPx: (value: number) => number): SpreadOutlines {
    const spread = line.spread;
    if (!spread) return [];
    const outlines: SpreadOutlines = [];
    let top: Array<[number, number]> = [], bottom: Array<[number, number]> = [];
    const close = (): void => { if (top.length) outlines.push([...top, ...bottom.reverse()]); top = []; bottom = []; };
    spread.xs.forEach((x, at) => {
        const low = spread.low[at], high = spread.high[at];
        if (low === null || low === undefined || high === null || high === undefined) { close(); return; }
        for (const place of line.edges ? [line.edges[at], line.edges[at + 1]] : [x]) {
            top.push([xPx(place), yPx(high)]);
            bottom.push([xPx(place), yPx(low)]);
        }
    });
    close();
    return outlines;
}

/** Paints the lines' spreads, each in its line's colour: before every line, so none covers a line. */
export function paintSpreads(ctx: CanvasRenderingContext2D, lines: ReadonlyArray<{ colour: string; spread?: SpreadOutlines }>): void {
    for (const line of lines) {
        if (!line.spread) continue;
        ctx.save();
        ctx.globalAlpha = SPREAD_ALPHA;
        ctx.fillStyle = line.colour;
        for (const outline of line.spread) {
            ctx.beginPath();
            outline.forEach(([px, py], at) => { if (at) ctx.lineTo(px, py); else ctx.moveTo(px, py); });
            ctx.closePath();
            ctx.fill();
        }
        ctx.restore();
    }
}

/** What follows a point's value in the readout (R7): the ends of the spread there, to the value's own digits, its unit (written just before them) not said again; nothing without one. */
export function spreadText(words: SpreadWords, delta: boolean, point: { low?: number; high?: number; interval?: boolean }, valueText: (value: number) => string): string {
    const { low, high } = point;
    if (low === undefined || high === undefined) return '';
    const number = (value: number): string => valueText(value).split(' ')[0];
    return (delta ? words.plotInterval : point.interval ? words.plotMeanInterval : words.plotSpread).replace('{low}', () => number(low)).replace('{high}', () => number(high));
}
