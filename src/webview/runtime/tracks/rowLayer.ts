/**
 * A row's layer: the lines that follow the cursor and the loop (and on the waveform the stretch the cursor spectrum is
 * of), over each lane its Figure drew, in the layer's own pixels. Never a hover's readout.
 */
import { TRACK_SPECTROGRAM_LANE, TRACK_WAVE_LANE } from '../../charts/trackRow';
import type { ScreenRow, TrackRowsScreen, TrackRowsScreenDeps } from '../../screens/trackRowsScreen';
import { drawAnalysisWindowBand, drawDashedTimeLine, levelCursorLineStyle, levelLoopOutside, paintFrameOutline, paintHeldSpan, paintLoopRegion, paintOverPlots, waveformCursorLineStyle } from '../common/canvasOverlays';
import type { NormalizedRange } from '../common/waveformInteraction';
import type { CursorAnswersKeeper } from './cursorAnswers';
import type { HeldSpectrum } from './heldSpectrum';
import type { createFrameControlsBox } from './frameControlsBox';
import type { createPictureTouch } from './pictureTouch';
import { trackRowFigureId } from './trackCanvasIds';

export interface RowLayerDeps {
    document: Document;
    window: Window;
    rows: Pick<TrackRowsScreen, 'inspect' | 'frameBox'>;
    cursor(): number;
    loop(): NormalizedRange | null;
    /** The part of the tracks' time on screen. */
    shown(): NormalizedRange;
    /** A frame is being dragged, and a band is listened through. */
    frameDragged(): boolean;
    banded(): boolean;
    /** The region is placed and not listened through. */
    regionOff(): boolean;
    picture: Pick<ReturnType<typeof createPictureTouch>, 'paintFrame' | 'frameWords'>;
    controls: Pick<ReturnType<typeof createFrameControlsBox>, 'row' | 'place'>;
    windowBands: Pick<CursorAnswersKeeper, 'windowBand' | 'forgetWindowBands'>;
    /** The time whose spectrum line is held, marked on its row. */
    held: Pick<HeldSpectrum, 'span'>;
    /** The cursor spectrum shows no spectrum the band would be of: it is folded, or what plays moves on. */
    noSpectrum(): boolean;
    light(): boolean;
}

export function createRowLayer(deps: RowLayerDeps): TrackRowsScreenDeps['layer'] {
    const { document, window } = deps;
    const paintLoop = (ctx: CanvasRenderingContext2D, width: number, height: number, outside?: string): void => {
        const loop = deps.loop(), shown = deps.shown();
        if (loop) paintLoopRegion(ctx, width, height, loop.start, loop.end, shown.start, shown.end, outside);
    };
    /** A loop not listened through: its two ends alone, dashed, nothing dimmed. */
    const paintLoopOff = (ctx: CanvasRenderingContext2D, width: number, height: number): void => {
        const loop = deps.loop(), shown = deps.shown(), across = (norm: number): number => (norm - shown.start) / (shown.end - shown.start) * width;
        if (loop) paintFrameOutline(ctx, { left: across(loop.start), right: across(loop.end), top: -height, bottom: 2 * height }, window.devicePixelRatio || 1, true);
    };
    const paintCursor = (ctx: CanvasRenderingContext2D, width: number, height: number, style = levelCursorLineStyle()): void => drawDashedTimeLine(ctx, deps.cursor(), deps.shown(), width, height, style);
    /** The span behind the spectrum currently shown for this track, on the tracks' time; none when that spectrum is not a backend slice. */
    const paintAnalysisWindow = (ctx: CanvasRenderingContext2D, width: number, height: number, row: ScreenRow): void => {
        // (The bands from before playback are not shown again when it stops.)
        if (deps.noSpectrum()) { deps.windowBands.forgetWindowBands(); return; }
        const band = deps.windowBands.windowBand(row.index);
        if (band) drawAnalysisWindowBand(ctx, band, deps.shown(), width, height, deps.light());
    };
    /** The time held: one frame down the row's lanes, open where the next lane goes on, its tag on the first channel's first lane. */
    const paintHeld = (ctx: CanvasRenderingContext2D, width: number, height: number, row: ScreenRow, ends: { first: boolean; last: boolean; tag: boolean }): void => {
        const span = deps.held.span(row.id), shown = deps.shown();
        if (!span) return;
        const across = (norm: number): number => (norm - shown.start) / (shown.end - shown.start) * width;
        paintHeldSpan(ctx, width, height, { from: across(span.startNorm), to: across(span.endNorm), ...ends }, window.devicePixelRatio || 1, ends.tag ? span.tag : null);
    };
    return (row, channel, lanes) => {
        const host = document.getElementById(trackRowFigureId(row.index, channel));
        const layer = host?.querySelector<HTMLCanvasElement>('canvas.track-row-layer');
        if (!host || !layer) return;
        // Where the loop and the band cross on the spectrogram: the frame (not while the Figure draws the box dragged itself;
        // an end moved across draws none there, and the frame goes along here).
        const boxed = deps.frameDragged() && !!deps.rows.inspect(row.id, channel)?.box;
        const box = boxed ? null : deps.rows.frameBox(row.id, channel, TRACK_SPECTROGRAM_LANE);
        const spectrogram = lanes.find(item => item.id === TRACK_SPECTROGRAM_LANE)?.frame;
        paintOverPlots(layer, { width: host.clientWidth, height: host.clientHeight }, window.devicePixelRatio || 1, lanes, (ctx, width, height, lane) => {
            const ends = { first: lanes[0]?.id === lane, last: lanes[lanes.length - 1]?.id === lane, tag: channel === 0 && lanes[0]?.id === lane };
            if (lane === TRACK_WAVE_LANE) {
                if (deps.regionOff()) paintLoopOff(ctx, width, height); else paintLoop(ctx, width, height);
                paintAnalysisWindow(ctx, width, height, row);
                paintHeld(ctx, width, height, row, ends);
                paintCursor(ctx, width, height, waveformCursorLineStyle(window.getComputedStyle(document.body).getPropertyValue('--text').trim()));
                return;
            }
            const loopAlone = (): void => paintLoop(ctx, width, height, levelLoopOutside());
            if (spectrogram && box) deps.picture.paintFrame(ctx, width, height, box, spectrogram, deps.picture.frameWords(), loopAlone);
            else if (!boxed || !deps.banded()) loopAlone();
            paintHeld(ctx, width, height, row, ends);
            paintCursor(ctx, width, height);
        });
        if (channel === 0 && row.id === deps.controls.row()) deps.controls.place(row, host, lanes);
    };
}
