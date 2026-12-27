/**
 * The loop a drag on a row makes, and the frame (the loop and the band listened to) as it is moved. A drag on the
 * plot is a new loop, the stretch between the press and the release. A drag begun on the frame (the Figure says which
 * part was grabbed: FigureSignals.framing) moves it whole, or the edges grabbed; the arrow keys do the same from the
 * frame's handle. Places are parts of the tracks' whole time (0 to 1); frequencies are Hz.
 */
export interface LoopStretch { start: number; end: number }
export interface FrameBand { low: number; high: number }
/** The edges of the frame that move; none: the frame moves whole. */
export interface FrameEdges { left: boolean; right: boolean; top: boolean; bottom: boolean }

/** The shortest loop an end can be dragged to: the ends never meet or cross. */
export const MIN_LOOP_SPAN = 0.001;

const within = (place: number): number => Math.max(0, Math.min(1, place));

/** The loop a drag from `pressed` to `released` makes. Null when it has no length. */
export function loopAfterDrag(pressed: number, released: number): LoopStretch | null {
    const start = within(Math.min(pressed, released)), end = within(Math.max(pressed, released));
    return end > start ? { start, end } : null;
}

/**
 * The loop a drag of the frame asks for (where the drag put its ends), kept within the whole time: moved whole it
 * keeps its length, an end alone stops at the whole time's end and short of the other end. `length`: how long it was
 * (one shorter than the least a drag makes, as typed in a long recording, is drawn in to half of it at a time).
 */
export function loopAfterGrip(asked: LoopStretch, edges: Pick<FrameEdges, 'left' | 'right'>, length = 2 * MIN_LOOP_SPAN): LoopStretch {
    const least = Math.min(MIN_LOOP_SPAN, length / 2);
    let { start, end } = asked;
    if (!edges.left && !edges.right) {
        if (start >= 0 && end <= 1) return { start, end };
        const whole = Math.min(1, end - start);
        start = Math.max(0, Math.min(1 - whole, start));
        return { start, end: start + whole };
    }
    if (edges.left) start = Math.max(0, Math.min(end - least, start));
    if (edges.right) end = Math.min(1, Math.max(start + least, end));
    return { start, end };
}

/** One press of an arrow key moves the frame this part of the time on screen, or of the frequency axis as drawn. */
export const FRAME_KEY_STEP = 0.02;

export interface FrameKeyGround {
    /** The part of the whole time on screen. */
    viewSpan: number;
    /** The frequencies the spectrograms show (Hz), and whether their axis is logarithmic. */
    shown: FrameBand;
    log: boolean;
    /** The foot of the whole frequency axis (Hz), which zooming in does not move: a band goes no lower on a logarithmic one. */
    foot: number;
    /** The highest frequency a band may reach (the recordings' Nyquist). */
    top: number;
}

export type FrameKey = 'ArrowLeft' | 'ArrowRight' | 'ArrowUp' | 'ArrowDown';
export interface Frame { loop: LoopStretch | null; band: FrameBand | null }

/**
 * The frame after an arrow key on its handle. `whole`: the frame moves (← → in time, ↑ ↓ in frequency, keeping its
 * height on the axis as drawn: its ratio on a logarithmic axis). `far`: the key moves the right end (← →) or the top
 * (↑ ↓) alone; `near`: the left end or the foot. A part the frame does not have (no loop, no band) is not made.
 * Null: the key moved nothing.
 */
export function frameAfterKey(frame: Frame, key: FrameKey, edge: 'whole' | 'far' | 'near', ground: FrameKeyGround): Frame | null {
    const sign = key === 'ArrowRight' || key === 'ArrowUp' ? 1 : -1;
    if (key === 'ArrowLeft' || key === 'ArrowRight') {
        if (!frame.loop) return null;
        const by = sign * ground.viewSpan * FRAME_KEY_STEP;
        const next = loopAfterGrip({ start: frame.loop.start + (edge === 'far' ? 0 : by), end: frame.loop.end + (edge === 'near' ? 0 : by) }, { left: edge === 'near', right: edge === 'far' }, frame.loop.end - frame.loop.start);
        return next.start === frame.loop.start && next.end === frame.loop.end ? null : { loop: next, band: frame.band };
    }
    if (!frame.band) return null;
    const { low, high } = frame.band;
    // On a logarithmic axis 0 Hz has no place: a foot there is taken at the axis's own foot.
    const foot = ground.log ? (ground.foot > 0 ? ground.foot : 1) : 0;
    const floor = ground.log ? Math.min(foot, low > 0 ? low : foot) : 0;
    const from = Math.max(low, floor);
    const ratio = ground.log ? (ground.shown.high / Math.max(foot, ground.shown.low)) ** (sign * FRAME_KEY_STEP) : null;
    const step = sign * (ground.shown.high - ground.shown.low) * FRAME_KEY_STEP;
    const moved = (hz: number): number => (ratio !== null ? hz * ratio : hz + step);
    let nextLow = low, nextHigh = high;
    if (edge === 'whole') {
        nextLow = moved(from); nextHigh = moved(high);
        if (nextHigh > ground.top) { nextLow = ratio !== null ? nextLow * (ground.top / nextHigh) : nextLow - (nextHigh - ground.top); nextHigh = ground.top; }
        if (nextLow < floor) { nextHigh = Math.min(ground.top, ratio !== null ? nextHigh * (floor / nextLow) : nextHigh + (floor - nextLow)); nextLow = floor; }
    } else if (edge === 'far') {
        // (A band already narrower than the least one is not widened by the key that narrows it.)
        nextHigh = Math.min(ground.top, Math.max(moved(high), Math.min(high, ratio !== null ? from * 1.01 : from + Math.abs(step) / 2)));
    } else {
        nextLow = Math.max(floor, Math.min(moved(from), Math.max(from, ratio !== null ? high / 1.01 : high - Math.abs(step) / 2)));
    }
    // (A band from below the axis's foot that is not lifted off it still begins where it did: at 0 Hz.)
    if (low < from && nextLow <= from) nextLow = low;
    // In whole hertz, one at least: however small a step is on a narrow band zoomed into, every press moves it.
    const kept = (was: number, next: number): number => (Math.abs(next - was) < 1e-6 ? was : Math.max(0, Math.min(ground.top, Math.round(next) === Math.round(was) ? was + Math.sign(next - was) : Math.round(next))));
    [nextLow, nextHigh] = [kept(low, nextLow), kept(high, nextHigh)];
    // (The end that moves stops a hertz short of the other: a narrow band is drawn in to that, not refused.)
    if (nextHigh <= nextLow && edge === 'far') nextHigh = Math.min(high, nextLow + 1);
    if (nextHigh <= nextLow && edge === 'near') nextLow = Math.max(low, nextHigh - 1);
    if (!(nextHigh > nextLow) || (nextLow === low && nextHigh === high)) return null;
    return { loop: frame.loop, band: { low: nextLow, high: nextHigh } };
}
