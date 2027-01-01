/** The frame the screen shows on a lane (FigureOptions.frame), grabbed by its edges or its inside and dragged. */
import type { AxisScale } from './axisScale';

/**
 * The frame the screen shows on a lane (what a picking drag placed there: a Tracks row's loop and listening band), in
 * the lane's values: its stretch across, and on an image lane its stretch up. Null: it has none on that axis.
 */
export interface FigureFrame {
    x: readonly [number, number] | null;
    y: readonly [number, number] | null;
}
/** The edges of a frame a press grabbed; none of them: its inside (the frame is moved whole). */
export interface FigureFramePart { left: boolean; right: boolean; top: boolean; bottom: boolean }

/** A frame's edge is grabbed within this far of it (CSS px) on either side: a hit area 10 px wide. */
export const FRAME_GRIP_PX = 5;
/** A frame is never dragged narrower or lower than this (CSS px): its edges stay apart, and its height stays a band. */
export const FRAME_MIN_PX = 9;

/** A press on the screen's frame: the part grabbed and the frame's box at the press (CSS px; null: no stretch on that axis). */
export type FrameGrip = { part: FigureFramePart; x: [number, number] | null; y: [number, number] | null; frame: FigureFrame };
/** What a drag of it makes: the box on screen, and its values (null: no stretch on that axis). */
export interface FrameMade { box: { left: number; right: number; top: number; bottom: number }; x: [number, number] | null; y: [number, number] | null }
/** The lane it is on: its box (CSS px) and its axes. */
interface FramedLane { frame: { left: number; top: number; width: number; height: number }; x: AxisScale; up: AxisScale }

/** The pointer a press on that part of the frame is shown with. */
export const gripCursor = (part: FigureFramePart): string => {
    const across = part.left || part.right, up = part.top || part.bottom;
    if (across && up) return (part.left && part.top) || (part.right && part.bottom) ? 'nwse-resize' : 'nesw-resize';
    return across ? 'ew-resize' : up ? 'ns-resize' : 'move';
};
/**
 * The frame a drag of `grip` makes with the pointer `dx`, `dy` px from its press: the box on screen, and its
 * values. `lock`: a move whole keeps to the axis it went further along (Shift held). `highest`, `lowest`: where the
 * lane's whole axis up ends (px).
 */
export const frameDragged = (lane: FramedLane, grip: FrameGrip, dx: number, dy: number, lock: boolean, [highest, lowest]: readonly [number, number]): FrameMade => {
    const box = lane.frame, part = grip.part;
    const whole = !part.left && !part.right && !part.top && !part.bottom;
    if (whole && lock) { if (Math.abs(dx) >= Math.abs(dy)) dy = 0; else dx = 0; }
    let left = grip.x ? grip.x[0] : box.left, right = grip.x ? grip.x[1] : box.left + box.width;
    let top = grip.y ? grip.y[0] : box.top, bottom = grip.y ? grip.y[1] : box.top + box.height;
    // (A frame already smaller than the least is not made larger by the drag: it is drawn in to half of itself.)
    const least = (size: number): number => Math.min(FRAME_MIN_PX, size / 2);
    if (grip.x) {
        const min = least(right - left);
        if (whole) { left += dx; right += dx; }
        else if (part.left) left = Math.min(left + dx, right - min);
        else if (part.right) right = Math.max(right + dx, left + min);
    }
    // (An end held that did not move stays: a foot at 0 Hz has no place of its own on a logarithmic axis.)
    const wasTop = top, wasBottom = bottom;
    let movedUp = false;
    if (grip.y) {
        // Up, the frame stays inside the lane's whole axis: moved whole it keeps its height on screen. A frame that
        // already reaches over an end (a band placed on a recording of a higher rate) is not pushed back inside by it.
        if (whole) {
            const by = Math.max(Math.min(0, highest - top), Math.min(Math.max(0, lowest - bottom), dy));
            top += by; bottom += by;
            movedUp = by !== 0;
        } else {
            const min = least(bottom - top);
            if (part.top) top = Math.max(highest, Math.min(top + dy, bottom - min));
            if (part.bottom) bottom = Math.min(lowest, Math.max(bottom + dy, top + min));
        }
    }
    // An edge that did not move keeps its value as the screen gave it.
    const across = (px: number): number => lane.x.at((px - box.left) / box.width);
    const up = (px: number): number => lane.up.at(1 - (px - box.top) / box.height);
    const was = grip.frame;
    const x: [number, number] | null = grip.x && was.x ? [(whole && dx !== 0) || part.left ? across(left) : was.x[0], (whole && dx !== 0) || part.right ? across(right) : was.x[1]] : null;
    const y: [number, number] | null = grip.y && was.y ? [movedUp || bottom !== wasBottom ? up(bottom) : was.y[0], movedUp || top !== wasTop ? up(top) : was.y[1]] : null;
    return { box: { left, right, top, bottom }, x, y };
};
