/**
 * A press on a recording's picture, on a track's row and outside the rows alike (docs/display-rules.md R13, R17): the
 * cursor goes to the time pressed and the recording sounds from there, a drag places the frame, and the frame is
 * painted over the picture with what it spans.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { fileOfKey } from '../../../shared/dataset/datasetTable';
import { secondsSpanText } from '../../../shared/utils/numberText';
import { loopAfterDrag, loopAfterGrip } from '../../screens/loopDrag';
import type { PictureGestures } from '../../screens/pictureFrame';
import type { ComparisonState } from '../../state/comparison';
import { drawDashedTimeLine, levelCursorLineStyle, levelLoopOutside, paintListened, paintLoopRegion, paintOverPlots, paintPlacedFrame } from '../common/canvasOverlays';
import type { LayoutSettings } from '../common/layoutSettings';
import type { LoopRegion, TrackId } from '../common/types';
import { heardBandText } from '../playback/bandAudio';
import type { ListenBandState } from '../playback/listenBand';
import type { PlaybackController } from '../playback/playbackController';
import type { LaneViewState } from './laneViewState';
import type { RegionInView } from './regionInView';

export interface PictureTouchDeps {
    window: { readonly devicePixelRatio: number };
    strings: UiStrings;
    layout: Pick<LayoutSettings, 'touchPlays'>;
    view: Pick<LaneViewState, 'cursor' | 'loop'>;
    comparison: Pick<ComparisonState, 'region' | 'setRegion'>;
    region: Pick<RegionInView, 'secondsAt' | 'normAt' | 'setLoop' | 'off' | 'show'>;
    band: Pick<ListenBandState, 'now' | 'off' | 'heard'>;
    playback: Pick<PlaybackController, 'soundsFrom' | 'stop' | 'playFrom' | 'trackId' | 'waitingTrackId'>;
    /** The track that sounds, or whose sound is being made. */
    sounding(): TrackId | null;
    recordOf(filePath: string): { id: TrackId; runtime: { hidden: boolean } } | null | undefined;
    moveCursor(norm: number): void;
    /** A press, with the frequency of the sound it began, null where it began none, and the figure's own readout (playback/bandMissed.ts); returns how to take back what it said. */
    pressed(hz: number | null, readout?: HTMLElement): () => void;
    /** The spectra at the cursor are asked for at once. */
    askAtCursor(): void;
    placeFrame(loop: LoopRegion | null, band: readonly [number, number] | null): void;
    redraw(): void;
}

/** The frame's sides on a lane as drawn (CSS px); null: it has none there. */
interface PlacedBox { left: number | null; right: number | null; top: number | null; bottom: number | null }

export function createPictureTouch(deps: PictureTouchDeps) {
    const { strings, view, comparison, region, band, playback } = deps;
    /** What the frame spans, as its corners say it: `stretch` in the seconds of the axis under it, and the band. */
    function frameWords(stretch: { start: number; end: number } | null = comparison.region()): { time: string; band: string } | null {
        const heard = band.heard() ?? band.now();
        return stretch && heard ? { time: secondsSpanText(stretch.start, stretch.end), band: heardBandText(heard, strings.bandWithout) } : null;
    }
    /**
     * The frame on a spectrogram's lane, the same on every arrangement (R17): what is heard as one box, all outside it
     * dimmed; where everything but the band is heard, the time outside the loop and the band's part inside it. A side it has not (a band with no loop is of the whole time), or one out of view, is past the plot's own edge.
     * A part switched off limits nothing that is heard: the frame as placed is then a dashed outline over what is.
     * `loopAlone` paints the loop where no band is heard.
     */
    function paintFrame(ctx: CanvasRenderingContext2D, width: number, height: number, box: PlacedBox, frame: { left: number; top: number; width: number; height: number }, words: { time: string; band: string } | null, loopAlone: () => void): void {
        const ratio = deps.window.devicePixelRatio || 1;
        const edges = ({ left, right, top, bottom }: PlacedBox) => ({
            left: (left === null ? -frame.width : left - frame.left) * ratio, right: (right === null ? 2 * frame.width : right - frame.left) * ratio,
            top: (top === null ? -frame.height : top - frame.top) * ratio, bottom: (bottom === null ? 2 * frame.height : bottom - frame.top) * ratio,
        });
        const timeOff = box.left !== null && region.off(), bandOff = box.top !== null && band.off();
        const heard = { ...box, ...(timeOff ? { left: null, right: null } : {}), ...(bandOff ? { top: null, bottom: null } : {}) };
        if (heard.top !== null && heard.bottom !== null) paintListened(ctx, width, height, edges(heard), ratio, heard.left === null ? null : words, band.heard()?.without === true);
        else if (heard.left !== null) loopAlone();
        if (timeOff || bandOff) paintPlacedFrame(ctx, width, edges(box), ratio, true);
    }
    /** The loop a click was made in last, and so put the cursor in: while the loop is that one, it plays from the cursor. */
    let clicked: { start: number; end: number } | null = null;
    /** Where in the loop a start is from: the place clicked in it (the cursor, for as long as it is in the loop); null: its start. */
    function loopPlace(): number | null {
        const loop = view.loop, at = view.cursor;
        return loop && clicked?.start === loop.start && clicked.end === loop.end && at >= loop.start && at < loop.end ? at : null;
    }
    /**
     * A press on a row's picture or waveform (a click: never a drag, a key or a focus). The cursor goes there, and
     * with "touch plays" on that recording plays on from there, whatever played before; where it has nothing to play
     * (past its end), nothing sounds. With it off the cursor is put there silently. Inside the loop (the frame) the
     * loop stays, and is played from there and round (▶ and Space too: loopPlace); outside it the loop goes (one
     * switched off is not heard: it stays wherever the press is). Returns
     * how to take it back, for the second press of a double click (R13): the cursor and the loop as they were, and
     * the sound this press started stopped (a sound it stopped is not started again: one press never sounds twice).
     */
    function touched(norm: number, trackId: TrackId, hz?: number, readout?: HTMLElement): () => void {
        const cursorBefore = view.cursor, loopBefore = view.loop, regionBefore = comparison.region(), clickedBefore = clicked;
        // (On its very end the loop stays too; no sound of it is left after that place, so it plays from its start.)
        const inside = !!loopBefore && norm >= loopBefore.start && norm <= loopBefore.end;
        const sounding = deps.sounding(), sounds = playback.soundsFrom(trackId, norm, true);
        let started = false;
        // What plays would take the cursor along with it: it stops where the place pressed has no sound of its own.
        if (deps.layout.touchPlays && !sounds && sounding !== null) playback.stop(sounding, { keepCursor: true });
        deps.moveCursor(norm);
        if (inside) clicked = { ...loopBefore }; else if (region.off()) region.show(); else region.setLoop(null);
        deps.askAtCursor();
        if (deps.layout.touchPlays && sounds) { playback.playFrom(trackId); started = true; }
        const unsaid = deps.pressed(started ? hz ?? null : null, readout);
        return () => {
            unsaid();
            if (started && (playback.trackId === trackId || playback.waitingTrackId === trackId)) playback.stop(trackId, { keepCursor: true });
            clicked = clickedBefore;
            deps.moveCursor(cursorBefore); comparison.setRegion(regionBefore); deps.askAtCursor();
        };
    }
    /** What the mouse does on a spectrogram outside the rows, for the hint line. */
    function pictureHint(): string {
        return [deps.layout.touchPlays ? strings.hintRowClickPlays : strings.hintRowClickPlaces, strings.hintPictureDrag, strings.hintDoubleClickResetZoom].join(' / ');
    }
    /** And on a tile: a click there chooses a recording, and a double click sees it larger. */
    function tileHint(): string {
        return [deps.layout.touchPlays ? strings.hintTileClickPlays : strings.hintTileClick, strings.hintPictureDrag, strings.hintTileDoubleClick].join(' / ');
    }
    /**
     * A drag and a click on a spectrogram outside the rows (Compare's), as on a row (trackRowsScreen.ts): the frame is
     * the app's one region and the band ▶ plays through, set at the release; what played through the frame plays on.
     */
    const gestures: PictureGestures = {
        region: () => comparison.region(),
        band: () => band.now(),
        cursor: () => region.secondsAt(view.cursor),
        framed(stretch, hz) {
            const next = loopAfterDrag(region.normAt(stretch.start), region.normAt(stretch.end));
            if (next) deps.placeFrame(next, hz);
        },
        moved(stretch, hz, part) {
            const held = view.loop, heard = band.now();
            const next = stretch && loopAfterGrip({ start: region.normAt(stretch.start), end: region.normAt(stretch.end) }, part, held ? held.end - held.start : undefined);
            // (An edge across alone moves no band, and one up or down no region.)
            const across = part.left || part.right, up = part.top || part.bottom;
            deps.placeFrame(up && !across ? null : next, hz && (up || !across) && !(heard && heard.low === hz[0] && heard.high === hz[1]) ? hz : null);
        },
        touched(recording, seconds, hz, readout) {
            const record = deps.recordOf(fileOfKey(recording));
            if (!record || record.runtime.hidden) return () => undefined;
            const undo = touched(region.normAt(seconds), record.id, hz, readout);
            deps.redraw();
            return () => { undo(); deps.redraw(); };
        },
        paint(layer, size, lanes, said) {
            const ratio = deps.window.devicePixelRatio || 1;
            paintOverPlots(layer, size, ratio, lanes, (ctx, width, height, id) => {
                const lane = lanes.find(item => item.id === id);
                if (!lane) return;
                const { box, frame, cursor } = lane;
                if (box) {
                    const left = box.left === null ? -frame.width : box.left - frame.left, right = box.right === null ? 2 * frame.width : box.right - frame.left;
                    // (Compare draws the region alone, edge to edge: what is outside it is dimmed only where it is on screen.)
                    paintFrame(ctx, width, height, box, frame, frameWords(said), () => {
                        if (left > 1 || right < frame.width - 1) paintLoopRegion(ctx, width, height, left / frame.width, right / frame.width, 0, 1, levelLoopOutside());
                    });
                }
                if (cursor !== null) drawDashedTimeLine(ctx, (cursor - frame.left) / frame.width, { start: 0, end: 1 }, width, height, levelCursorLineStyle());
            });
        },
    };

    return { loopPlace, touched, gestures, pictureHint, tileHint, frameWords, paintFrame };
}
