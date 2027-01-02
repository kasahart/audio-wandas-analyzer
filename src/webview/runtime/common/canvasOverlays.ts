import type { LevelPlot } from '../../figure/index';
import { PLOT_TEXT_PX } from '../../figure/ticks';
import { levelColorsAreLight, levelInk } from '../../shell/levelColours';
import { type NormalizedRange } from './waveformInteraction';

interface DashedLineStyle {
    color: string;
    alpha: number;
    /** A solid line under the dashes, two pixels wider: over a level picture, which is as light as any one colour somewhere. */
    halo?: string;
}

export const CURSOR_LINE_STYLE: DashedLineStyle = { color: '#ffffff', alpha: 0.7 };

/** The cursor over a spectrogram lane: the theme's ink for a level picture, on its halo (R5). */
export function levelCursorLineStyle(): DashedLineStyle {
    const { ink, halo } = levelInk();
    return { color: ink, alpha: 1, halo };
}

/** The cursor over a waveform lane takes the theme's text colour: white vanishes on a light lane. */
export function waveformCursorLineStyle(textColor: string): DashedLineStyle {
    return textColor ? { color: textColor, alpha: CURSOR_LINE_STYLE.alpha } : CURSOR_LINE_STYLE;
}

export function drawDashedTimeLine(
    ctx: CanvasRenderingContext2D,
    norm: number,
    view: NormalizedRange,
    width: number,
    height: number,
    style: DashedLineStyle,
): void {
    const span = view.end - view.start;
    if (span <= 0) {
        return;
    }
    const at = (norm - view.start) / span * width;
    if (at < 0 || at > width) {
        return;
    }
    // With a halo, on a pixel's middle: a line one pixel wide between two pixels is two pixels of half its colour, and
    // over its halo no longer the ink.
    const x = style.halo ? Math.min(Math.max(0.5, Math.floor(at) + 0.5), Math.max(0.5, Math.ceil(width) - 0.5)) : at;
    ctx.save();
    if (style.halo) {
        ctx.strokeStyle = style.halo;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
    }
    ctx.strokeStyle = style.color;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.globalAlpha = style.alpha;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
    ctx.restore();
}

export interface AnalysisWindowBand {
    startNorm: number;
    endNorm: number;
    window?: string;
}

/** The band's colour, for a dark and a light lane: a neutral grey, since every hue is a role's (R5). */
export const ANALYSIS_WINDOW_COLORS = { dark: '201, 209, 217', light: '87, 96, 106' } as const;
const ANALYSIS_WINDOW_MIN_PX = 3;
const ANALYSIS_WINDOW_CURVE_MIN_PX = 12;

/** Weight of the named STFT window at phase 0..1, matching the backend's window names. */
export function analysisWindowWeight(window: string | undefined, phase: number): number {
    const a = 2 * Math.PI * phase;
    switch (window) {
        case 'hann': return 0.5 - 0.5 * Math.cos(a);
        case 'hamming': return 0.54 - 0.46 * Math.cos(a);
        case 'blackman': return Math.max(0, 0.42 - 0.5 * Math.cos(a) + 0.08 * Math.cos(2 * a));
        default: return 1;
    }
}

/**
 * Shades the samples behind the cursor-linked spectrum and draws the window's weighting curve over them,
 * so the parts of the waveform the window suppresses stay visible. Narrow bands keep a minimum width.
 */
export function drawAnalysisWindowBand(
    ctx: CanvasRenderingContext2D,
    band: AnalysisWindowBand,
    view: NormalizedRange,
    width: number,
    height: number,
    light = false,
): void {
    const color = light ? ANALYSIS_WINDOW_COLORS.light : ANALYSIS_WINDOW_COLORS.dark;
    const span = view.end - view.start;
    if (span <= 0 || !(band.endNorm > band.startNorm)) {
        return;
    }
    const x0 = (band.startNorm - view.start) / span * width;
    const x1 = (band.endNorm - view.start) / span * width;
    if (x1 < 0 || x0 > width) {
        return;
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, width, height);
    ctx.clip();
    if (x1 - x0 < ANALYSIS_WINDOW_CURVE_MIN_PX) {
        const mid = (x0 + x1) / 2;
        const half = Math.max(ANALYSIS_WINDOW_MIN_PX, x1 - x0) / 2;
        ctx.fillStyle = 'rgba(' + color + ', 0.45)';
        ctx.fillRect(mid - half, 0, half * 2, height);
        ctx.restore();
        return;
    }
    ctx.fillStyle = 'rgba(' + color + ', 0.08)';
    ctx.fillRect(x0, 0, x1 - x0, height);
    const steps = Math.max(8, Math.min(256, Math.ceil(x1 - x0)));
    // Mirrored about the centre line, the curve reads as the envelope the window imposes on the waveform.
    const centre = height / 2;
    const reach = centre - height * 0.04;
    const xAt = (i: number) => x0 + (i / steps) * (x1 - x0);
    const offsetAt = (i: number) => analysisWindowWeight(band.window, i / steps) * reach;
    ctx.beginPath();
    ctx.moveTo(x0, centre);
    for (let i = 0; i <= steps; i++) {
        ctx.lineTo(xAt(i), centre - offsetAt(i));
    }
    for (let i = steps; i >= 0; i--) {
        ctx.lineTo(xAt(i), centre + offsetAt(i));
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(' + color + ', 0.18)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(' + color + ', 0.9)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();
}

/**
 * A layer laid over a box of several plots (a Tracks row's Figure: its waveform and spectrogram lanes): sized to the
 * box in device pixels, cleared, then `paint` is called once a plot, drawing in that plot's own pixels (its top left
 * at 0, 0) and cut to it. `plots`: where each was drawn in the box (CSS px).
 */
export function paintOverPlots(
    layer: HTMLCanvasElement, box: { width: number; height: number }, ratio: number,
    plots: ReadonlyArray<{ id: string; frame: { left: number; top: number; width: number; height: number } }>,
    paint: (ctx: CanvasRenderingContext2D, width: number, height: number, plot: string) => void,
): void {
    const ctx = layer.getContext('2d');
    if (!ctx) return;
    const width = Math.max(1, Math.round(box.width * ratio)), height = Math.max(1, Math.round(box.height * ratio));
    if (layer.width !== width) layer.width = width;
    if (layer.height !== height) layer.height = height;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, width, height);
    for (const plot of plots) {
        const w = Math.round(plot.frame.width * ratio), h = Math.round(plot.frame.height * ratio);
        ctx.save();
        ctx.translate(Math.round(plot.frame.left * ratio), Math.round(plot.frame.top * ratio));
        ctx.beginPath();
        ctx.rect(0, 0, w, h);
        ctx.clip();
        paint(ctx, w, h, plot.id);
        ctx.restore();
    }
}

const LOOP_OUTSIDE_DARK = 'rgba(0, 0, 0, 0.35)';
/**
 * What is outside the loop over a spectrogram lane: darkened on the dark theme's palette; on the light theme's, whose
 * quiet end is pale, faded towards white (darkened there it would read as louder).
 */
export const levelLoopOutside = (): string => (levelColorsAreLight() ? 'rgba(255, 255, 255, 0.55)' : LOOP_OUTSIDE_DARK);

/**
 * The loop region over a row: what is outside it dimmed, the region tinted, a grip line and a corner mark at each
 * end. `loopStart`/`loopEnd` and the window shown (`zoomStart`..`zoomEnd`) are fractions of the timeline.
 */
export function paintLoopRegion(
    ctx: CanvasRenderingContext2D,
    W: number,
    H: number,
    loopStart: number,
    loopEnd: number,
    zoomStart: number,
    zoomEnd: number,
    outside = LOOP_OUTSIDE_DARK,
): void {
    if (loopStart >= loopEnd) { return; }
    const span = zoomEnd - zoomStart;
    if (span <= 0) { return; }
    const toX = (norm: number) => (norm - zoomStart) / span * W;
    const x0 = toX(loopStart);
    const x1 = toX(loopEnd);
    const left = Math.max(0, x0);
    const right = Math.min(W, x1);
    if (right <= left) { return; }

    ctx.save();
    ctx.setLineDash([]);

    // 区間外を暗く
    ctx.fillStyle = outside;
    ctx.fillRect(0, 0, left, H);
    ctx.fillRect(right, 0, W - right, H);

    // 区間内を青くハイライト
    ctx.fillStyle = 'rgba(100, 160, 255, 0.15)';
    ctx.fillRect(left, 0, right - left, H);

    // グリップハンドル（縦線）
    ctx.strokeStyle = 'rgba(100, 160, 255, 0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(left, 0);
    ctx.lineTo(left, H);
    ctx.moveTo(right, 0);
    ctx.lineTo(right, H);
    ctx.stroke();

    // 三角マーカー
    const TH = 8;
    ctx.fillStyle = 'rgba(100, 160, 255, 0.9)';
    ctx.beginPath();
    ctx.moveTo(left, 0);
    ctx.lineTo(left + TH, 0);
    ctx.lineTo(left, TH);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(right, 0);
    ctx.lineTo(right - TH, 0);
    ctx.lineTo(right, TH);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
}

/**
 * What is listened to, on a spectrogram lane where the loop and the band cross: one box, all that is outside it
 * dimmed (over it and under it too), and at two of its corners what it spans (`words`), where they fit in it. `box`:
 * its edges in the lane's own pixels, `ratio` of them to a CSS pixel. `without`: everything but the band is heard: what is
 * dimmed is the box itself and all beside it, and over and under it nothing. A narrow band is marked beside it only (#1584).
 */
export function paintListened(
    ctx: CanvasRenderingContext2D, W: number, H: number, box: { left: number; right: number; top: number; bottom: number }, ratio: number, words: { time: string; band: string } | null, without = false,
): void {
    const left = Math.max(0, Math.min(W, box.left)), right = Math.max(left, Math.min(W, box.right));
    const top = Math.max(0, Math.min(H, box.top)), bottom = Math.max(top, Math.min(H, box.bottom));
    // (A strip a few pixels high left undimmed would look like a line of the sound: with a narrow band only the time outside the loop is dimmed.)
    const narrow = isNarrow(box, ratio);
    ctx.save();
    ctx.fillStyle = levelLoopOutside();
    if (without || narrow) {
        ctx.fillRect(0, 0, left, H);
        ctx.fillRect(right, 0, W - right, H);
        if (without) ctx.fillRect(left, top, right - left, bottom - top);
    } else {
        ctx.fillRect(0, 0, W, top);
        ctx.fillRect(0, bottom, W, H - bottom);
        ctx.fillRect(0, top, left, bottom - top);
        ctx.fillRect(right, top, W - right, bottom - top);
    }
    ctx.restore();
    paintPlacedFrame(ctx, W, box, ratio);
    // (A plate would hide what is in a narrow band, as its edges would.)
    if (!words || narrow) return;
    const plate = (PLOT_TEXT_PX + 4) * ratio, pad = 4 * ratio, edge = 2 * ratio;
    ctx.save();
    ctx.font = `${PLOT_TEXT_PX * ratio}px sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const wide = (text: string): number => ctx.measureText(text).width + 2 * pad;
    // Both or none: the band at the top left, the time at the foot on the right, clear of one another.
    if (Math.max(wide(words.time), wide(words.band)) + 2 * edge <= right - left && 2 * (plate + edge) <= bottom - top) {
        const { plate: ground, plateText } = levelInk();
        for (const [text, x, y] of [[words.band, left + edge, top + edge], [words.time, right - edge - wide(words.time), bottom - edge - plate]] as const) {
            ctx.fillStyle = ground;
            ctx.fillRect(x, y, wide(text), plate);
            ctx.fillStyle = plateText;
            ctx.fillText(text, x + pad, y + plate / 2);
        }
    }
    ctx.restore();
}

/**
 * The frame over a spectrogram lane: the box where the loop and the band listened to cross, outlined in the theme's
 * ink for a level picture on its halo (R5), so the frame reads as one thing a press can grab. `box`: its edges in the
 * lane's own pixels (they may lie outside the lane, whose clip cuts them). `off`: placed and not listened through, dashed.
 */
export function paintFrameOutline(ctx: CanvasRenderingContext2D, box: { left: number; right: number; top: number; bottom: number }, ratio = 1, off = false): void {
    if (!(box.right > box.left) || !(box.bottom > box.top)) return;
    const { ink, halo } = levelInk();
    ctx.save();
    ctx.setLineDash(off ? [6 * ratio, 5 * ratio] : []);
    for (const [colour, width] of [[halo, 4], [ink, 2]] as const) {
        ctx.strokeStyle = colour;
        ctx.lineWidth = width * ratio;
        ctx.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
    }
    ctx.restore();
}

/** Under this height (CSS px) a band's edges would hide what is in it, or pass for a part of the sound: it has marks at its corners instead. */
const NARROW_BAND_PX = 40;
const isNarrow = (box: { top: number; bottom: number }, ratio: number): boolean => box.bottom - box.top < NARROW_BAND_PX * ratio;
/** How long a mark is, and how far it stays from the band (CSS px). */
const BAND_MARK_PX = 12, BAND_MARK_GAP_PX = 4;

/** The frame as placed: its outline, or the marks of a narrow band. `off`: placed and not listened through, dashed. */
export function paintPlacedFrame(ctx: CanvasRenderingContext2D, W: number, box: { left: number; right: number; top: number; bottom: number }, ratio: number, off = false): void {
    if (isNarrow(box, ratio)) paintBandMarks(ctx, W, box, ratio, off); else paintFrameOutline(ctx, box, ratio, off);
}

/** A narrow band's corners, clear of it: a short mark over and under it at each end, joined at the loop's ends by its side. */
function paintBandMarks(ctx: CanvasRenderingContext2D, W: number, box: { left: number; right: number; top: number; bottom: number }, ratio: number, off: boolean): void {
    if (!(box.right > box.left) || !(box.bottom > box.top)) return;
    const { ink, halo } = levelInk(), left = Math.max(0, box.left), right = Math.min(W, box.right);
    const top = box.top - BAND_MARK_GAP_PX * ratio, bottom = box.bottom + BAND_MARK_GAP_PX * ratio, long = Math.min(BAND_MARK_PX * ratio, (right - left) / 3);
    if (!(right > left)) return;
    ctx.save();
    ctx.setLineDash(off ? [3 * ratio, 3 * ratio] : []);
    ctx.beginPath();
    for (const [end, inward, side] of [[left, long, box.left >= 0], [right, -long, box.right <= W]] as const) {
        ctx.moveTo(end + inward, top); ctx.lineTo(end, top);
        if (side) ctx.lineTo(end, bottom); else ctx.moveTo(end, bottom);
        ctx.lineTo(end + inward, bottom);
    }
    for (const [colour, width] of [[halo, 4], [ink, 2]] as const) { ctx.strokeStyle = colour; ctx.lineWidth = width * ratio; ctx.stroke(); }
    ctx.restore();
}

/** The held span's frame is at least this far from its middle to each side (CSS px), so what it is of is seen inside it. */
const HELD_REACH_PX = 6;

/**
 * The time a spectrum line is held at, over a lane: a frame around it, never a line over the sound it is of. It is wider
 * than the samples where they are few. `first`, `last`: the lane is the row's first or last, where the frame is closed.
 * `words`: the tag beside it, on the side with more room.
 */
export function paintHeldSpan(
    ctx: CanvasRenderingContext2D, W: number, H: number, span: { from: number; to: number; first: boolean; last: boolean }, ratio: number, words: string | null,
): void {
    const middle = (span.from + span.to) / 2, reach = Math.max(HELD_REACH_PX * ratio, (span.to - span.from) / 2);
    const left = middle - reach, right = middle + reach;
    if (right < 0 || left > W) return;
    paintFrameOutline(ctx, { left, right, top: span.first ? ratio : -H, bottom: span.last ? H - ratio : 2 * H }, ratio);
    if (!words) return;
    const plate = (PLOT_TEXT_PX + 4) * ratio, pad = 4 * ratio, gap = 3 * ratio;
    const { plate: ground, plateText } = levelInk();
    ctx.save();
    ctx.font = `${PLOT_TEXT_PX * ratio}px sans-serif`;
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';
    const wide = ctx.measureText(words).width + 2 * pad;
    const x = Math.max(0, Math.min(W - wide, middle < W / 2 ? right + gap : left - gap - wide));
    ctx.fillStyle = ground;
    ctx.fillRect(x, 0, wide, plate);
    ctx.fillStyle = plateText;
    ctx.fillText(words, x + pad, plate / 2);
    ctx.restore();
}

/**
 * A filter's curve on the layer over a figure (compare/filterCurve.ts), what it takes away shaded: 0 dB `top` px under
 * the top of each plot, falling at that plot's own dB per pixel. The gains are the backend's.
 */
export function paintGainCurve(layer: HTMLCanvasElement, size: { clientWidth: number; clientHeight: number }, plots: readonly LevelPlot[], curve: { across: readonly number[]; gains: readonly number[] } | null, top: number): void {
    const view = layer.ownerDocument.defaultView, ratio = view?.devicePixelRatio ?? 1;
    layer.width = Math.round(size.clientWidth * ratio);
    layer.height = Math.round(size.clientHeight * ratio);
    const ctx = layer.getContext('2d');
    if (!ctx || !view || !curve?.across.length) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.fillStyle = ctx.strokeStyle = view.getComputedStyle(layer).color;
    ctx.lineWidth = 1.75;
    for (const plot of plots) {
        const { frame, pixelsPerDb } = plot;
        ctx.save();
        ctx.beginPath();
        ctx.rect(frame.left, frame.top, frame.width, frame.height);
        ctx.clip();
        const line = new Path2D();
        // (Far below the plot the line needs no true place: a canvas path is not taken past its own limits.)
        curve.across.forEach((hz, index) => line[index ? 'lineTo' : 'moveTo'](plot.px(hz), Math.min(frame.top + top - curve.gains[index] * pixelsPerDb, frame.top + frame.height * 2)));
        const removed = new Path2D(line);
        removed.lineTo(plot.px(curve.across[curve.across.length - 1]), frame.top);
        removed.lineTo(plot.px(curve.across[0]), frame.top);
        removed.closePath();
        ctx.globalAlpha = 0.1;
        ctx.fill(removed);
        ctx.globalAlpha = 1;
        ctx.stroke(line);
        ctx.restore();
    }
}
