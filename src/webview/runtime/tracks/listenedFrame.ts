/**
 * The frame: what is listened to, the loop in time and the band in frequency as one box (docs/display-rules.md R17).
 * Here it is placed and moved, by a drag or by the arrow keys on its handle, and what sounded through it before
 * sounds on through it after. The loop is the view's, the band listenBand.ts's; the buttons beside the frame are
 * frameControlsBox.ts's.
 */
import type { FigureInspection } from '../../figure/index';
import { frameAfterKey, type FrameKey } from '../../screens/loopDrag';
import type { ListenBand } from '../playback/bandAudio';
import type { ListenBandState } from '../playback/listenBand';
import type { PlaybackController } from '../playback/playbackController';
import type { LoopRegion, TrackId } from '../common/types';
import type { TrackStore } from './trackStore';

export interface ListenedFrameDeps {
    window: { setTimeout(run: () => void, ms: number): number; clearTimeout(id: number): void };
    band: Pick<ListenBandState, 'now' | 'set' | 'pick'>;
    playback: Pick<PlaybackController, 'soundsFrom' | 'toggle'>;
    trackStore: Pick<TrackStore, 'get' | 'require'>;
    /** The loop as the view draws it, in its places on the tracks' time span. */
    loop(): LoopRegion | null;
    /** The loop playback goes round: none while the region is switched off. */
    heardLoop(): LoopRegion | null;
    /** The loop put somewhere else (null: taken away), the view no longer following the cursor. */
    setLoop(loop: LoopRegion | null): void;
    /** The track that sounds, or whose sound is being made. */
    sounding(): TrackId | null;
    /** A tile sounds, which nothing here starts over. */
    tileSounds(): boolean;
    /** How much of the time span is on screen, and the spectrogram's lane the handle stands beside. */
    viewSpan(): number;
    shownLane(): FigureInspection['lanes'][number] | undefined;
    /** The highest frequency any track has (Hz). */
    topFrequency(): number;
    /** The frame is being placed or moved on this track's row. */
    movedOn(trackId: TrackId): void;
    redraw(): void;
}

export type ListenedFrame = ReturnType<typeof createListenedFrame>;

export function createListenedFrame(deps: ListenedFrameDeps) {
    const { band } = deps;
    /**
     * The frame is being placed or moved: by a drag (trackRowsScreen.ts `adjusting`), or by a run of arrow keys on its
     * handle. While that goes on, a loop's stretch playing through the band is kept (playbackController.ts
     * `holdsLoop`); a new band stops what plays (listenBand.ts, whose `changing` notes it in `resume`). At its end the frame's
     * sound is asked for once, unless something else was started or the sound was stopped meanwhile.
     */
    let drag: { resume: TrackId | null } | null = null;
    let keys: { resume: TrackId | null; timer: number } | null = null;
    /** A run of arrow keys has ended this long after its last key was let go (a key whose release is never seen: the longer). */
    const FRAME_KEYS_REST_MS = 200, FRAME_KEYS_LOST_MS = 1500;
    function soundFrame(resume: TrackId | null): void {
        if (resume === null || deps.sounding() !== null || deps.tileSounds()) return;
        if (!deps.trackStore.get(resume)?.active || deps.trackStore.require(resume).runtime.hidden) return;
        const loop = deps.heardLoop();
        if (!loop || deps.playback.soundsFrom(resume, loop.start)) deps.playback.toggle(resume);
    }
    function adjusting(on: boolean, trackId: TrackId | null): void {
        if (on) {
            drag = { resume: null };
            if (trackId) deps.movedOn(trackId);
            return;
        }
        const resume = drag?.resume ?? null;
        drag = null;
        soundFrame(resume);
        deps.redraw();
    }
    /** The run of arrow keys goes on (`ms`: how long it waits for another), or a first key begins one. */
    function keepKeys(ms: number): void {
        if (keys) deps.window.clearTimeout(keys.timer);
        const timer = deps.window.setTimeout(() => {
            const resume = keys?.resume ?? null;
            keys = null;
            soundFrame(resume);
        }, ms);
        keys = { resume: keys?.resume ?? null, timer };
    }
    /** The frame after an arrow key on its handle (loopDrag.ts frameAfterKey), on what the frame's row shows now. */
    function key(pressed: FrameKey, edge: 'whole' | 'far' | 'near'): boolean {
        const lane = deps.shownLane();
        const top = deps.topFrequency();
        const heard = band.now();
        const loop = deps.loop();
        const shown = lane?.range ? { low: lane.range.y[0], high: lane.range.y[1] } : { low: 0, high: top };
        const next = frameAfterKey({ loop, band: heard }, pressed, edge, { viewSpan: deps.viewSpan(), shown, foot: lane?.wholeY ? Math.min(...lane.wholeY) : shown.low, log: lane?.yLog === true, top });
        if (!next) return false;
        // What played through the frame plays on through it as it is once the keys rest.
        keepKeys(FRAME_KEYS_LOST_MS);
        if (next.loop && (next.loop.start !== loop?.start || next.loop.end !== loop.end)) deps.setLoop(next.loop);
        if (next.band && (next.band.low !== heard?.low || next.band.high !== heard.high)) band.set(next.band);
        deps.redraw();
        return true;
    }
    /** The frame is taken away: no loop and no band (the handle's Delete). */
    function clear(): void {
        deps.setLoop(null);
        band.set(null);
        deps.redraw();
    }
    /** The frame put here by a drag outside the rows; what sounded through the old one goes on through it. */
    function placed(loop: LoopRegion | null, hz: readonly [number, number] | null): void {
        adjusting(true, null);
        if (loop) deps.setLoop(loop);
        if (hz) band.pick(hz);
        adjusting(false, null);
    }

    return {
        adjusting, placed, key, clear,
        /** A drag moves the frame now. */
        dragged: (): boolean => drag !== null,
        /** The frame is placed or moved now: a loop's stretch playing through the band is kept. */
        moving: (): boolean => drag !== null || keys !== null,
        /** An arrow key on the handle was let go: the run ends unless another follows. */
        keyReleased(): void { if (keys) keepKeys(FRAME_KEYS_REST_MS); },
        /** The band is about to change: what sounds through it now sounds on at the end of the move. */
        bandChanging(next: ListenBand | null): void {
            const moving = drag ?? keys;
            if (moving) moving.resume = next === null ? null : deps.sounding() ?? moving.resume;
        },
    };
}
