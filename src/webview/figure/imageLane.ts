/**
 * An image lane of a Figure (a spectrogram, a roughness, a cepstrogram): its cells painted where the picture says
 * they are (配置: each cell's edges are layer 2's, figures/thinning.py), its colour bar, and the scale of its axis up
 * (logarithmic for frequencies). Signed values (a cepstrogram's coefficients) are painted blue below zero, white at
 * zero and red above, as wandas draws them (RdBu_r); every other value (a level) in the theme's level palette
 * (shell/levelColours.ts: one palette a theme, the same on every screen). Layer 3's
 * alone: a colour is a conversion between a level and what is seen, never a value; the colour range is the picture's
 * confirmed one (計算イ), not decided here. No cell is chosen or averaged here: every cell the picture sends is drawn.
 */
import type { AxisScale, ValueScale } from './axisScale';
import type { DrawnImage } from './picturePoints';
import { LEVEL_COLOR_POSITIONS, LIGHT_LEVEL_COLORS, DARK_LEVEL_COLORS, levelColorsAreLight } from '../shell/levelColours';

/** The room right of an image lane's plot for its colour bar: a gap, the bar, its tick labels and its name. */
export const COLOUR_BAR = { gap: 8, width: 10, labels: 36, name: 14 };
export const COLOUR_BAR_ROOM = COLOUR_BAR.gap + COLOUR_BAR.width + COLOUR_BAR.labels + COLOUR_BAR.name;

type Box = { left: number; top: number; width: number; height: number };

/** A level's shade on the colour axis `low` … `high`: 0 at and under the low end, 255 at and over the high end. */
export function shadeOf(value: number, low: number, high: number): number {
    const fraction = Math.max(0, Math.min(1, (value - low) / (high - low || 1)));
    return Math.round(fraction * 255);
}

type Rgb = readonly [number, number, number];

/** How an image's values are coloured: a level in the theme's level palette from the low end to the high end, or signed about zero. */
export type ImagePalette = 'level' | 'signed';

/** A palette's 256 colours: drawn between its stops, which are not evenly spaced. */
const shadesOf = (stops: readonly Rgb[]): readonly Rgb[] => Array.from({ length: 256 }, (_, shade): Rgb => {
    const place = shade / 255;
    let from = 0;
    while (from + 2 < stops.length && place > LEVEL_COLOR_POSITIONS[from + 1]) from += 1;
    const part = (place - LEVEL_COLOR_POSITIONS[from]) / (LEVEL_COLOR_POSITIONS[from + 1] - LEVEL_COLOR_POSITIONS[from]);
    const mix = (at: 0 | 1 | 2): number => Math.round(stops[from][at] + (stops[from + 1][at] - stops[from][at]) * part);
    return [mix(0), mix(1), mix(2)];
});
const LIGHT_SHADES = shadesOf(LIGHT_LEVEL_COLORS), DARK_SHADES = shadesOf(DARK_LEVEL_COLORS);
/** The level palette of the theme now: read as a picture is painted, so a repaint follows the theme. */
const levelShades = (): readonly Rgb[] => (levelColorsAreLight() ? LIGHT_SHADES : DARK_SHADES);

/** A value's colour on the colour axis `low` … `high` as red, green, blue. Signed: by its share of the larger end's magnitude, blue below zero, red above. */
function rgbOf(value: number, low: number, high: number, palette: ImagePalette): Rgb {
    if (palette === 'level') return levelShades()[shadeOf(value, low, high)];
    const amount = Math.max(-1, Math.min(1, value / Math.max(Math.abs(low), Math.abs(high), 1e-9)));
    const fade = Math.round(255 * (1 - Math.abs(amount)));
    return amount >= 0 ? [255, fade, fade] : [fade, fade, 255];
}

/** A value's colour on the colour axis `low` … `high`, as a canvas writes it. */
export function colourOf(value: number, low: number, high: number, palette: ImagePalette): string {
    const [r, g, b] = rgbOf(value, low, high, palette);
    return `rgb(${r},${g},${b})`;
}

/** The axis up a box as a ValueScale, from an AxisScale (logarithmic for a frequency axis). */
export function upScale(scale: AxisScale, box: { top: number; height: number }): ValueScale {
    const yOf = (value: number): number => box.top + (1 - scale.fraction(value)) * box.height;
    return {
        yOf,
        yAt: value => Math.max(box.top, Math.min(box.top + box.height, yOf(value))),
        pixelsPerUnit: scale.log ? box.height / Math.log(scale.high / scale.low) : box.height / (scale.high - scale.low || 1),
        levelOf: y => scale.at(1 - (y - box.top) / box.height),
    };
}

/** Where an image over recordings (a date axis) has no value, under signed values: a grey, which no signed value has. White there would be a difference of 0. */
export const noValueColour = (): string => (levelColorsAreLight() ? '#c4c4c4' : '#5a5a5a');

/** Where no cell is: the low end's colour under levels (silence, in the theme's palette), the zero's white under signed values. */
export const emptyColourOf = (palette: ImagePalette): string => (palette === 'signed' ? '#fff' : colourOf(0, 0, 1, 'level'));

/**
 * An image's cells as pixels: where they are when the plot is `plotWidth` × `height` pixels on the axes `x` and `y`.
 * The pixels are measured from the image's own first edge, not from the plot's side: an image moved across (a pan)
 * has the same pixels and is only put somewhere else, so it is not made again for every move. `left` says where its
 * first pixel is from the plot's left side. An image far wider than the plot (looked at closely) is made for the
 * plot's part alone: then its pixels are of this place and are made again when it moves (`whole` false).
 */
export interface ImagePixels {
    readonly left: number;
    readonly width: number;
    readonly height: number;
    /** True when the pixels are the whole image's: another place across needs no other pixels. */
    readonly whole: boolean;
    /** Red, green, blue, alpha a pixel, rows from the top; a pixel no cell covers is clear (alpha 0). */
    readonly data: () => Uint8ClampedArray;
}

/** As many pixels across as an image is kept whole for; a wider one is made for the plot's part alone. */
export const WHOLE_IMAGE_PIXELS = 8192;

export function imagePixelsOf(image: DrawnImage, plotWidth: number, height: number, x: AxisScale, y: AxisScale, colour: readonly [number, number], palette: ImagePalette = 'level'): ImagePixels {
    const first = x.fraction(image.columnEdges[0]);
    // Whole pixels from the image's first edge, so neighbouring cells meet without a seam wherever the image is put.
    const across = image.columnEdges.map(edge => Math.round((x.fraction(edge) - first) * plotWidth));
    const up = image.rowEdges.map(edge => Math.round((1 - y.fraction(edge)) * height));
    const start = Math.round(first * plotWidth);
    const span = across.reduce((most, edge) => Math.max(most, edge), 1);
    const whole = span <= WHOLE_IMAGE_PIXELS;
    const left = whole ? start : 0, width = whole ? span : Math.max(1, plotWidth);
    const shift = whole ? 0 : start;
    const data = (): Uint8ClampedArray => {
        const out = new Uint8ClampedArray(width * height * 4);
        // Which column a pixel across is of, and which row a pixel down is of (-1: no cell).
        const columnAt = new Int32Array(width).fill(-1), rowAt = new Int32Array(height).fill(-1);
        for (let c = 0; c + 1 < across.length; c += 1) {
            const from = Math.max(0, across[c] + shift), to = Math.min(width, across[c + 1] + shift);
            for (let px = from; px < to; px += 1) columnAt[px] = c;
        }
        for (let r = 0; r + 1 < up.length; r += 1) {
            const from = Math.max(0, Math.min(up[r], up[r + 1])), to = Math.min(height, Math.max(up[r], up[r + 1]));
            for (let py = from; py < to; py += 1) rowAt[py] = r;
        }
        // A level's colour is one of 256 (its shade); a signed value's is worked out for the value itself.
        const shades: readonly Rgb[] | null = palette === 'signed' ? null : levelShades();
        for (let py = 0; py < height; py += 1) {
            if (rowAt[py] < 0) continue;
            const row = image.cells[rowAt[py]];
            let at = py * width * 4;
            for (let px = 0; px < width; px += 1, at += 4) {
                const cell = columnAt[px] < 0 ? null : row[columnAt[px]];
                if (cell === null || cell === undefined) continue;
                const rgb = shades ? shades[shadeOf(cell, colour[0], colour[1])] : rgbOf(cell, colour[0], colour[1], palette);
                out[at] = rgb[0]; out[at + 1] = rgb[1]; out[at + 2] = rgb[2]; out[at + 3] = 255;
            }
        }
        return out;
    };
    return { left, width, height, whole, data };
}

/**
 * Two spectrograms laid over one another as pixels (the figure service's `stack`), placed as `imagePixelsOf` places the
 * upper one's. Nothing of the two is compared or combined here: each pixel is three coats of paint, one over another,
 * every coat as strong as its own cell's shade on the colour axis (silence leaves none):
 *
 * 1. the lower image's cell in `ink` at `STACK_FAINT`, then the upper's the same: both recordings stay to be seen,
 *    faint and without colour, at every height;
 * 2. where the row's strength is not 0, the cell of the side the picture says has more there (above 0: the upper
 *    image, in `tints.over`; under 0: the lower, in `tints.under`) at that strength.
 *
 * So a height drawn faint still shows the sound that is there. A row with no strength said (no Δ there) gets the
 * faint coats alone. The lower image is read at the upper's rows (they are on the same rows, as the service lays
 * only such over one another) and at its own columns.
 */
export const STACK_FAINT = 0.3;
export interface StackTints { paper: string; ink: string; under: string; over: string }
/** The paints of the theme now: a plain ground (not the level palette's, which these pictures are not drawn in) and its ink, with the two sides' own colours. */
export const stackTintsOf = (sides: { under: string; over: string }): StackTints => (levelColorsAreLight() ? { paper: '#ffffff', ink: '#1a1023', ...sides } : { paper: '#14121a', ink: '#ffffff', ...sides });

const rgbOfHex = (colour: string): Rgb => {
    const hex = /^#([0-9a-f]{6})$/iu.exec(colour)?.[1] ?? '808080';
    return [parseInt(hex.slice(0, 2), 16), parseInt(hex.slice(2, 4), 16), parseInt(hex.slice(4, 6), 16)];
};

export function stackPixelsOf(over: DrawnImage, under: DrawnImage, rows: ReadonlyArray<number | null>, plotWidth: number, height: number, x: AxisScale, y: AxisScale, colour: readonly [number, number], tints: StackTints): ImagePixels {
    const first = x.fraction(over.columnEdges[0]);
    const pixelsOf = (image: DrawnImage): number[] => image.columnEdges.map(edge => Math.round((x.fraction(edge) - first) * plotWidth));
    const across = pixelsOf(over), acrossUnder = pixelsOf(under);
    const up = over.rowEdges.map(edge => Math.round((1 - y.fraction(edge)) * height));
    const start = Math.round(first * plotWidth);
    const span = Math.max(1, ...across, ...acrossUnder);
    const whole = span <= WHOLE_IMAGE_PIXELS;
    const left = whole ? start : 0, width = whole ? span : Math.max(1, plotWidth);
    const shift = whole ? 0 : start;
    const data = (): Uint8ClampedArray => {
        const out = new Uint8ClampedArray(width * height * 4);
        const columnsOf = (edges: readonly number[]): Int32Array => {
            const at = new Int32Array(width).fill(-1);
            for (let c = 0; c + 1 < edges.length; c += 1) {
                const from = Math.max(0, edges[c] + shift), to = Math.min(width, edges[c + 1] + shift);
                for (let px = from; px < to; px += 1) at[px] = c;
            }
            return at;
        };
        const columnAt = columnsOf(across), columnUnder = columnsOf(acrossUnder);
        const rowAt = new Int32Array(height).fill(-1);
        for (let r = 0; r + 1 < up.length; r += 1) {
            const from = Math.max(0, Math.min(up[r], up[r + 1])), to = Math.min(height, Math.max(up[r], up[r + 1]));
            for (let py = from; py < to; py += 1) rowAt[py] = r;
        }
        const paper = rgbOfHex(tints.paper), ink = rgbOfHex(tints.ink), tintOver = rgbOfHex(tints.over), tintUnder = rgbOfHex(tints.under);
        const span = colour[1] - colour[0] || 1;
        /** A cell's share of the colour axis (0: at or under its low end, or no cell; 1: at or over its high end). */
        const shade = (cell: number | null | undefined): number => (cell === null || cell === undefined ? 0 : Math.max(0, Math.min(1, (cell - colour[0]) / span)));
        for (let py = 0; py < height; py += 1) {
            const row = rowAt[py];
            if (row < 0) continue;
            const cellsOver = over.cells[row], cellsUnder = under.cells[row];
            const strength = rows[row] ?? 0;
            const tint = strength > 0 ? tintOver : tintUnder, strong = Math.abs(strength);
            let at = py * width * 4;
            for (let px = 0; px < width; px += 1, at += 4) {
                const top = columnAt[px] < 0 ? null : cellsOver?.[columnAt[px]], below = columnUnder[px] < 0 ? null : cellsUnder?.[columnUnder[px]];
                if ((top === null || top === undefined) && (below === null || below === undefined)) continue;
                // The three coats, one over another: the lower image's and the upper's in ink, then the side that stays in its colour.
                const first = shade(below) * STACK_FAINT, second = shade(top) * STACK_FAINT, third = strong ? shade(strength > 0 ? top : below) * strong : 0;
                for (let part = 0; part < 3; part += 1) {
                    let value = paper[part];
                    value += (ink[part] - value) * first;
                    value += (ink[part] - value) * second;
                    value += (tint[part] - value) * third;
                    out[at + part] = value;
                }
                out[at + 3] = 255;
            }
        }
        return out;
    };
    return { left, width, height, whole, data };
}

/**
 * The colour bars of two spectrograms laid over one another, in the colour bar's place right of `frame`: the lower
 * image's paint beside the upper's, each from none (the low end of the colour axis, at the bottom) to full (the high end).
 */
export function paintStackBars(ctx: CanvasRenderingContext2D, frame: Box, tints: StackTints): void {
    const bar = colourBarBox(frame);
    const half = bar.width / 2;
    const steps = Math.max(1, Math.round(bar.height));
    const paper = rgbOfHex(tints.paper);
    [tints.under, tints.over].forEach((tint, side) => {
        const paint = rgbOfHex(tint);
        for (let at = 0; at < steps; at += 1) {
            const alpha = 1 - at / Math.max(1, steps - 1);
            ctx.fillStyle = `rgb(${paper.map((value, part) => Math.round(value + (paint[part] - value) * alpha)).join(',')})`;
            ctx.fillRect(bar.left + side * half, bar.top + at, half, 1);
        }
    });
    ctx.strokeStyle = '#555';
    ctx.lineWidth = 1;
    ctx.strokeRect(bar.left, bar.top, bar.width, bar.height);
}

/**
 * Beside the frame of two spectrograms laid over one another, in the gap before the colour bars: a mark at each drawn
 * row that is not faint, in the paint of the side that has more there and as strong as the row is drawn. It shows
 * which heights stay whether or not anything sounds there at the moment looked at.
 */
export function paintStackRows(ctx: CanvasRenderingContext2D, frame: Box, rowEdges: readonly number[], rows: ReadonlyArray<number | null>, y: AxisScale, tints: StackTints): void {
    const paper = rgbOfHex(tints.paper);
    const left = frame.left + frame.width + 2, wide = COLOUR_BAR.gap - 4;
    for (let row = 0; row + 1 < rowEdges.length; row += 1) {
        const strength = rows[row] ?? 0;
        if (!strength) continue;
        const from = frame.top + (1 - y.fraction(rowEdges[row + 1])) * frame.height, to = frame.top + (1 - y.fraction(rowEdges[row])) * frame.height;
        const top = Math.max(frame.top, Math.min(from, to)), bottom = Math.min(frame.top + frame.height, Math.max(from, to));
        if (bottom <= top) continue;
        const paint = rgbOfHex(strength > 0 ? tints.over : tints.under);
        ctx.fillStyle = `rgb(${paper.map((value, part) => Math.round(value + (paint[part] - value) * Math.abs(strength))).join(',')})`;
        ctx.fillRect(left, top, wide, Math.max(1, bottom - top));
    }
}

/** The colour bar's box right of `frame`. */
export const colourBarBox = (frame: Box): Box => ({ left: frame.left + frame.width + COLOUR_BAR.gap, top: frame.top, width: COLOUR_BAR.width, height: frame.height });

/** Paints the colour bar right of `frame`: the colours from the low end (bottom) to the high end (top) of `colour`. */
export function paintColourBar(ctx: CanvasRenderingContext2D, frame: Box, colour: readonly [number, number] = [0, 1], palette: ImagePalette = 'level'): void {
    const bar = colourBarBox(frame);
    const steps = Math.max(1, Math.round(bar.height));
    for (let at = 0; at < steps; at += 1) {
        ctx.fillStyle = colourOf(colour[1] - (at / Math.max(1, steps - 1)) * (colour[1] - colour[0]), colour[0], colour[1], palette);
        ctx.fillRect(bar.left, bar.top + at, bar.width, 1);
    }
    ctx.strokeStyle = '#555';
    ctx.lineWidth = 1;
    ctx.strokeRect(bar.left, bar.top, bar.width, bar.height);
}
