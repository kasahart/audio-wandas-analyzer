/**
 * The gestures of a spectrogram outside the Tracks rows, the same as a row's (docs/display-rules.md R13): a plain drag
 * places the frame (the app's one region across, the band ▶ plays through up), a drag begun on the frame moves it or
 * the edge grabbed, a click is heard from the time clicked, and an Alt+drag is the box zoom. A lane of these is a
 * picture over the recordings' time; on any other lane of the same Figure (lines, a picture over another axis) the
 * gestures stay every other plot's.
 *
 * The Figure draws the frame while it is dragged; the screen sets it at the release, once: what is computed over the
 * region is asked for anew. Where the frame and the cursor are is painted on a layer over the plots, by the page
 * (`paint`). This module holds neither the region nor the band and knows no rule of them.
 */
import type { Figure, FigureFramePart, FigureOptions, HeadlinePeak } from '../figure/index';

export interface PictureStretch { start: number; end: number }

/** A lane's plot on the layer (CSS px in the Figure's box), with where the frame and the cursor are on it; null: none there. */
export interface PictureMarks {
    id: string;
    frame: { left: number; top: number; width: number; height: number };
    /** The frame's edges; an edge is null where the frame has no stretch on that axis. */
    box: { left: number | null; right: number | null; top: number | null; bottom: number | null } | null;
    cursor: number | null;
}

/** The place on the figures a finding names (#1412): the band it stands in, and the number its marks carry. */
export interface MarkedPlace { number: number; band: readonly [number, number] }

export interface PictureGestures {
    /**
     * The place marked on the comparison's figures, null while none is; and told what the comparison says of it: the
     * largest difference in that band, null where it has none, undefined while it is worked out.
     */
    marked?: { place(): MarkedPlace | null; said(peak: HeadlinePeak | null | undefined): void };
    /** The region (seconds of the pictures' time) and the band (Hz), as they are now. */
    region(): PictureStretch | null;
    band(): { low: number; high: number } | null;
    /** Where the cursor is; null: the screen has none on these pictures. */
    cursor(): number | null;
    /** A drag boxed this: the region, and the band where the box has a height of its own. */
    framed(region: PictureStretch, band: readonly [number, number] | null): void;
    /** A drag on the frame put it here; `part`: the edges that moved (none: the whole frame). */
    moved(region: PictureStretch | null, band: readonly [number, number] | null, part: FigureFramePart): void;
    /** A click on a recording's picture at a time (and a frequency, where its rows are those); returns how to take it back. Left out: a click is the screen's own (a tile's, which chooses a recording). `readout`: the picture's own, where it has one beside the screen's. */
    touched?(recording: string, seconds: number, hz?: number, readout?: HTMLElement): () => void;
    /** `said`: the stretch the frame's corners say, in the seconds of the axis under it (left out: the region as it is; null: nothing is said). */
    paint(layer: HTMLCanvasElement, size: { width: number; height: number }, lanes: readonly PictureMarks[], said?: PictureStretch | null): void;
}

export interface PictureFrame {
    options: Pick<FigureOptions, 'picksRange' | 'frame'>;
    /** Takes a new Figure's gestures, and lays the layer over it. */
    attach(figure: Figure): void;
    /** Paints the frame and the cursor again (they moved, or the plots did). */
    paint(): void;
    /** The Figure went: its layer goes too. */
    detach(): void;
}

/** `recording`: whose picture a lane is (its line's key), null where it is none's. */
export function createPictureFrame(document: Document, host: HTMLElement, gestures: PictureGestures, recording: (lane: string) => string | null): PictureFrame {
    let figure: Figure | null = null;
    let layer: HTMLCanvasElement | null = null;
    let moving = false;
    /** Whether a lane is a spectrogram over the recordings' time, and whether its rows are frequencies (the band is of those only). */
    const taken = (lane: string): { frequency: boolean } | null => {
        const axes = figure?.axes(lane);
        return axes?.image && axes.x === 'time' && recording(lane) !== null ? { frequency: axes.y === undefined || axes.y === 'frequency' } : null;
    };
    const paint = (): void => {
        if (!figure || !layer) return;
        const of = figure;
        // (While the frame is dragged its box is the Figure's.)
        const cursor = gestures.cursor();
        const lanes = of.inspect().lanes.filter(lane => taken(lane.id)).map(lane => ({ id: lane.id, frame: lane.frame, box: moving ? null : of.frameBox(lane.id), cursor: cursor === null ? null : of.acrossAt(lane.id, cursor) }));
        // (The Figure's own size, whose places the lanes are at: its host may be laid out larger.)
        const size = { width: of.canvas.clientWidth, height: of.canvas.clientHeight };
        layer.style.width = `${size.width}px`;
        layer.style.height = `${size.height}px`;
        gestures.paint(layer, size, lanes);
    };
    return {
        options: {
            picksRange: lane => (taken(lane) ? true : null),
            frame: lane => {
                const of = taken(lane);
                const region = gestures.region(), band = of?.frequency ? gestures.band() : null;
                return of && (region || band) ? { x: region ? [region.start, region.end] : null, y: band ? [band.low, band.high] : null } : null;
            },
        },
        attach(made) {
            figure = made;
            layer = document.createElement('canvas');
            layer.className = 'picture-frame-layer';
            layer.setAttribute('aria-hidden', 'true');
            host.append(layer);
            made.on('range', range => gestures.framed({ start: range.x[0], end: range.x[1] }, range.y && taken(range.lane)?.frequency ? range.y : null));
            made.on('framing', drag => {
                const was = moving;
                moving = !!drag && !drag.done;
                if (was !== moving) paint();
                if (drag?.done) gestures.moved(drag.x && { start: drag.x[0], end: drag.x[1] }, drag.y, drag.part);
            });
            if (gestures.touched) made.on('place', at => { const of = recording(at.lane); return of === null ? undefined : gestures.touched?.(of, at.x, at.hz); });
            made.on('placed', paint);
        },
        paint,
        detach() {
            layer?.remove();
            layer = null;
            figure = null;
            moving = false;
        },
    };
}
