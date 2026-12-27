/**
 * The controls beside the frame on a track's row (the loop and the band listened to, placed by a drag on the row):
 * a handle the arrow keys move the frame from, "zoom to the frame", and the two that take a part of it away ("whole
 * sound": no band; "whole time": no loop). They are buttons in the row's box, over the picture and beside the frame,
 * so what the frame can do is where the frame is; each is also in the toolbar or on a key.
 *
 * This module says where they go and what they are; the screen (comparisonRuntime.ts) knows the frame and acts.
 */
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import type { UiStrings } from '../../../shared/i18n/strings';
import { hintAttr } from './hintFooter';

export interface FrameBox { left: number; top: number; width: number; height: number }

/** The room kept between the controls and the frame's edge, so its edge can still be grabbed (CSS px). */
export const FRAME_CONTROLS_GAP = 8;

/**
 * Where the controls go in the row's box (their left and top, CSS px), off the frame so its inside and its edges can
 * be grabbed: right-aligned to the frame's right edge and just over its top; where there is no room over it (a frame
 * at the lane's top, a loop with no band), under its foot; then right of it, then left of it, level with its top;
 * then, with a band, over the lane, on the foot of the one above it in the same row (`over`: that one's top); and only when none has
 * room, inside its top. Always inside the row's lanes, also when the frame itself is out of view.
 * `frame`: its edges on screen; null where it has no edge (no loop: the lane's sides; no band: its top and foot).
 */
export function frameControlsPlace(
    lane: FrameBox, frame: { left: number | null; right: number | null; top: number | null; bottom: number | null }, size: { width: number; height: number }, over = lane.top,
): { left: number; top: number } {
    const laneRight = lane.left + lane.width, laneBottom = lane.top + lane.height;
    const held = (place: { left: number; top: number }): { left: number; top: number } => ({
        left: Math.max(lane.left, Math.min(laneRight - size.width, place.left)), top: Math.max(lane.top, Math.min(laneBottom - size.height, place.top)),
    });
    const frameLeft = Math.max(lane.left, Math.min(laneRight, frame.left ?? lane.left)), frameRight = Math.max(lane.left, Math.min(laneRight, frame.right ?? laneRight));
    const top = Math.max(lane.top, Math.min(laneBottom, frame.top ?? lane.top)), bottom = Math.max(lane.top, Math.min(laneBottom, frame.bottom ?? laneBottom));
    const alignedRight = frameRight - size.width;
    if (top - FRAME_CONTROLS_GAP - size.height >= lane.top) return held({ left: alignedRight, top: top - FRAME_CONTROLS_GAP - size.height });
    if (frame.bottom !== null && bottom + FRAME_CONTROLS_GAP + size.height <= laneBottom) return held({ left: alignedRight, top: bottom + FRAME_CONTROLS_GAP });
    if (frame.right !== null && frameRight + FRAME_CONTROLS_GAP + size.width <= laneRight) return held({ left: frameRight + FRAME_CONTROLS_GAP, top });
    if (frame.left !== null && frameLeft - FRAME_CONTROLS_GAP - size.width >= lane.left) return held({ left: frameLeft - FRAME_CONTROLS_GAP - size.width, top });
    // (Off the frame first of all: a press in it is heard from there. A loop with no band spans the lane above as well.)
    if (frame.top !== null && lane.top - FRAME_CONTROLS_GAP - size.height >= over) return { left: held({ left: alignedRight, top }).left, top: lane.top - FRAME_CONTROLS_GAP - size.height };
    return held({ left: alignedRight, top: top + FRAME_CONTROLS_GAP });
}

export type FrameControlsStrings = Pick<UiStrings, 'frameHandle' | 'hintFrameHandle' | 'btnFrameZoom' | 'hintFrameZoom' | 'btnFrameWholeSound' | 'hintFrameWholeSound' | 'btnFrameWholeTime' | 'typedBandClear' | 'typedRegionClear' | 'hintFrameWholeTime' | 'frameControlsLabel'>;

/** The controls of a frame with a loop, a band, or both, as the buttons of `trackId`'s row. */
export function frameControlsHtml(strings: FrameControlsStrings, spec: { trackId: string; loop: boolean; band: boolean; waiting: boolean }): string {
    const of = ' data-track-id="' + escapeHtml(spec.trackId) + '"';
    return '<button class="frame-handle" data-action="frame-handle"' + of + hintAttr(strings.hintFrameHandle) + ' aria-label="' + escapeHtml(strings.frameHandle) + '">' + (spec.waiting ? '…' : '✥') + '</button>'
        + '<button class="frame-btn" data-action="zoom-to-selection"' + of + hintAttr(strings.hintFrameZoom) + '>' + escapeHtml(strings.btnFrameZoom) + '</button>'
        + (spec.band ? '<button class="frame-btn" data-action="listen-band-clear"' + of + hintAttr(strings.hintFrameWholeSound) + ' aria-label="' + escapeHtml(strings.typedBandClear) + '">' + escapeHtml(strings.btnFrameWholeSound) + '</button>' : '')
        + (spec.loop ? '<button class="frame-btn" data-action="loop-clear"' + of + hintAttr(strings.hintFrameWholeTime) + ' aria-label="' + escapeHtml(strings.typedRegionClear) + '">' + escapeHtml(strings.btnFrameWholeTime) + '</button>' : '');
}
