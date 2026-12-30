/**
 * The place a finding names, marked on the comparison's figures (#1412): the two edges of its band, dashed, and the
 * finding's number between them, on a layer over the plots as the frame's is (pictureFrame.ts). Nothing of it is in the
 * figure itself: the PNG and the CSV are of the data alone, and marking a place asks for no picture.
 */
import type { Figure } from '../figure/index';
import type { MarkedPlace } from './pictureFrame';

export interface PlaceMarks { attach(figure: Figure): void; paint(): void; detach(): void }

export interface MarkAt { axis: 'x' | 'y'; low: number; high: number }

/** The band on a lane, cut to its plot; null: none of it is in sight. */
export function markOnLane(frame: { left: number; top: number; width: number; height: number }, axis: 'x' | 'y', ends: readonly [number, number]): MarkAt | null {
    const [from, to] = axis === 'x' ? [frame.left, frame.left + frame.width] : [frame.top, frame.top + frame.height];
    const low = Math.max(from, Math.min(...ends)), high = Math.min(to, Math.max(...ends));
    return low < high ? { axis, low, high } : null;
}

export function createPlaceMarks(document: Document, host: HTMLElement, place: () => MarkedPlace | null): PlaceMarks {
    let figure: Figure | null = null;
    let layer: HTMLElement | null = null;
    const paint = (): void => {
        if (!layer || !figure) return;
        const now = place(), drawn = figure;
        layer.replaceChildren(...(now ? drawn.inspect().lanes : []).flatMap(({ id, frame }) => {
            const low = now && drawn.frequencyAt(id, now.band[0]), high = now && drawn.frequencyAt(id, now.band[1]);
            const at = low && high && markOnLane(frame, low.axis, [low.px, high.px]);
            if (!at) return [];
            const band = document.createElement('div'), number = document.createElement('span');
            band.className = `finding-band is-${at.axis}`;
            const box = at.axis === 'x' ? { left: at.low, top: frame.top, width: at.high - at.low, height: frame.height } : { left: frame.left, top: at.low, width: frame.width, height: at.high - at.low };
            for (const side of ['left', 'top', 'width', 'height'] as const) band.style[side] = `${box[side]}px`;
            number.className = 'finding-number';
            number.textContent = String(now.number);
            band.append(number);
            return [band];
        }));
    };
    return {
        attach(made) {
            figure = made;
            layer = document.createElement('div');
            layer.className = 'finding-marks';
            layer.setAttribute('aria-hidden', 'true');
            host.append(layer);
            made.on('placed', paint);
        },
        paint,
        detach() { layer?.remove(); layer = null; figure = null; },
    };
}
