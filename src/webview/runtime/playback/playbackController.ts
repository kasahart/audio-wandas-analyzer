import { FADE_SECONDS, type AudioFader } from './audioFade';
import { AUDIO_THERE, endMargin, LEAST_HEARD_SECONDS, loopRestartTime, passFadeSeconds, playbackEndFade, playbackStartTime, trackTimeFromGlobalNorm, type TrackTimeMapping } from './playback';
import { attachTrackAudioListeners } from './trackAudioEvents';
import type { LoopRegion, TrackId } from '../common/types';

// Queuing the end fade further ahead would let a media stall silence the track before it reaches the end.
const END_FADE_LOOKAHEAD_SECONDS = 0.25;
/** Without a loop, a press through a band plays this much from the cursor (the backend makes the stretch first). */
export const BAND_CLIP_SECONDS = 60;
/**
 * A loop's clip runs on this far past the loop's end, so playback crosses the end and jumps back to its start the way
 * it does in the recording; a clip that ended right there would reach its own end first and stop.
 */
export const BAND_LOOP_TAIL_SECONDS = 0.5;

/** A stretch of a recording made through a band (bandAudio.ts): what an element plays instead of the recording. */
export interface PlaybackClip {
    url: string;
    /** Where the stretch starts in the file, and how long it is (seconds of the file's own time). */
    startSeconds: number;
    durationSeconds: number;
}

/** The element's own time and the file's differ by where its clip starts: the file's mapping, moved and shortened. */
export function clipTimeMapping(mapping: TrackTimeMapping, clip: Pick<PlaybackClip, 'startSeconds' | 'durationSeconds'>): TrackTimeMapping {
    return {
        durationSeconds: clip.durationSeconds,
        trackStart: mapping.trackStart + (clip.startSeconds / mapping.durationSeconds) * mapping.trackDurRatio,
        trackDurRatio: (clip.durationSeconds / mapping.durationSeconds) * mapping.trackDurRatio,
    };
}

/** 'playback': the track playing, or whether it runs, changed; 'follow': the view's following of the cursor did. */
export type PlaybackChange = 'playback' | 'follow';

export interface PlaybackControllerDeps {
    fader: AudioFader;
    audioFor(trackIndex: number): HTMLAudioElement | null;
    /** The protocol index of an active track; null once it is gone. */
    indexOf(trackId: TrackId): number | null;
    /** As `indexOf`, for a track that must be active. */
    requireIndex(trackId: TrackId): number;
    timeMapping(trackIndex: number): TrackTimeMapping | null;
    globalNormAt(trackIndex: number, seconds: number): number | null;
    /** The analysed duration of a track (0 when unknown). */
    durationSeconds(trackIndex: number): number;
    loopRegion(): LoopRegion | null;
    cursorNorm(): number;
    /** The place in the loop a click put the cursor at: a start is from there, and round the loop from then on. Null or left out: from the loop's start. */
    loopPlace?(): number | null;
    /** `playing`: a playback frame, which draws only the cursor again. */
    moveCursor(norm: number, playing?: boolean): void;
    /** Keeps the visible window on the cursor while the view follows it; returns whether the window moved. */
    centerOn(norm: number): boolean;
    invalidateSpectrumRequests(): void;
    scheduleRender(): void;
    refreshSpectrum(mode: 'immediate' | 'playback'): void;
    /** The playing time readout; null while nothing plays. */
    showTime(seconds: number | null): void;
    /** Every playback frame and on clearing: the loop badge follows whether the loop plays. */
    syncLoopBadge(): void;
    requestAnimationFrame(callback: () => void): number;
    cancelAnimationFrame(id: number): void;
    /**
     * Where a band is listened to through (the cursor spectrum's): the stretch of the file (its 0..1) through it, made
     * by the backend; null with no band, when a press plays the recording itself.
     */
    bandClip?(trackIndex: number, startNorm: number, endNorm: number): Promise<PlaybackClip> | null;
    /** A press waits for its band clip ('making'), could not have it ('failed', why), or neither any more (null). */
    bandState?(state: 'making' | 'failed' | null, trackId: TrackId, why?: string): void;
    /**
     * The loop is being dragged (the frame placed or moved): a band clip playing keeps to the stretch it was made for
     * until this says no, so the backend is asked for the new stretch once, at the release, not at every move.
     */
    holdsLoop?(): boolean;
    /** Whether the page's region has none of this recording: a press then plays nothing (the page says why), never another stretch. */
    outsideRegion?(trackIndex: number): boolean;
    /** A recording to go on with from the same time (playInstead) has no sound there, or less than LEAST_HEARD_SECONDS of it (`short`): it is played from the start, and the page says so. */
    notThere?(trackIndex: number, short: boolean): void;
}

/** One track plays at a time: its element, the fades around starts, loops and ends, and the cursor following it. */
export class PlaybackController {
    private element: HTMLAudioElement | null = null;
    private current: TrackId | null = null;
    private rafId: number | null = null;
    private endFadeTarget: number | null = null;
    private passFade = FADE_SECONDS;
    /** Where the last start began (the loop's start, the place clicked in it, or the cursor): a stop, and the end of the recording, go back there. */
    private startNorm = 0;
    private following = false;
    private rejection: string | null = null;
    private readonly listeners = new Set<(change: PlaybackChange) => void>();
    /** The elements playing a band clip instead of their recording: the clip, and the recording's own source. */
    private readonly clips = new WeakMap<HTMLAudioElement, { clip: PlaybackClip; recording: string; loop: string; region: LoopRegion | null }>();
    /** Counts the presses through a band: a clip that arrives after a later press is not played. */
    private bandPresses = 0;
    /** Counts the starts: a `play()` of an earlier one that is refused later says nothing of what plays now. */
    private starts = 0;
    /** The track whose press waits for its band clip. */
    private waiting: TrackId | null = null;
    /** Where the press that waits begins, and where a stop after it goes back to (undefined: there too). */
    private waitingFrom: { at: number; backTo?: number } = { at: 0 };
    /** What plays is fading out to go on at once as another sound of the same place (goOn): it still plays. */
    private swapping = false;

    constructor(private readonly deps: PlaybackControllerDeps) {}

    get trackId(): TrackId | null {
        return this.current;
    }

    get follow(): boolean {
        return this.following;
    }

    /** The track whose press waits for its band clip (null: none). */
    get waitingTrackId(): TrackId | null {
        return this.waiting;
    }

    /** Why the browser last refused to play (tests read it). */
    get lastPlayRejection(): string | null {
        return this.rejection;
    }

    /** The track holds the playback element, running or paused. */
    isActive(trackId: TrackId): boolean {
        return this.current === trackId && this.element !== null;
    }

    /** Audible: neither paused nor fading out to a pause. */
    isRunning(): boolean {
        return this.element !== null && (this.swapping || (!this.element.paused && !this.deps.fader.isPausing(this.element)));
    }

    /** Running, and the sound asked for is there to be heard: none is being read, made, or put in place of the one before. */
    isHeard(): boolean {
        return this.isRunning() && !this.swapping && this.waiting === null && (this.element?.readyState ?? 0) >= AUDIO_THERE;
    }

    playingTrackId(): TrackId | null {
        return this.current !== null && this.element && this.isRunning() ? this.current : null;
    }

    isElementPlaying(): boolean {
        return this.element !== null && !this.element.paused;
    }

    onChange(listener: (change: PlaybackChange) => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    /** Returns whether it changed. */
    setFollow(next: boolean): boolean {
        if (this.following === next) {
            return false;
        }
        this.following = next;
        this.notify('follow');
        return true;
    }

    /** `placed`: the start is where a picture was clicked, and is kept in the recording's last moments too (playbackStartTime). `backTo`: where a stop goes back to, when not the start. */
    toggle(trackId: TrackId, from?: number, placed = false, backTo?: number): void {
        const { deps } = this;
        const fader = deps.fader;
        const idx = deps.requireIndex(trackId);
        const audio = deps.audioFor(idx);
        if (!audio) {
            return;
        }
        if (this.current === trackId && this.element === audio && this.isRunning()) {
            // (Also while it was about to go on as another sound: that one is not played.)
            this.dropBandPress();
            this.swapping = false;
            this.pauseSmoothly(audio, () => {
                // Playback runs on through the fade-out, so resume from where it actually stopped.
                const pausedCursor = this.element === audio && audio.paused ? this.normAt(idx, audio.currentTime) : null;
                if (pausedCursor !== null) {
                    deps.moveCursor(pausedCursor);
                    deps.scheduleRender();
                    // Every track's spectrum (and its window band) at where playback actually stopped.
                    deps.refreshSpectrum('immediate');
                }
            });
            deps.invalidateSpectrumRequests();
            this.notify('playback');
            this.stopLoop();
            deps.refreshSpectrum('immediate');
            return;
        }
        if (this.current !== null && this.current !== trackId) {
            // The cursor goes back to where the other track started before switching.
            deps.moveCursor(this.startNorm);
            this.stop(this.current, { keepCursor: true });
        }
        if (this.current === trackId && this.element === audio && fader.isPausing(audio)) {
            // Still playing through the pause fade-out: turn the fade around instead of seeking or zeroing the gain.
            this.endFadeTarget = null;
            fader.fadeTo(audio, 1, passFadeSeconds(this.mappingOf(idx), audio.currentTime, deps.loopRegion(), this.duration(idx)));
            deps.invalidateSpectrumRequests();
            this.notify('playback');
            this.startLoop();
            deps.refreshSpectrum('immediate');
            return;
        }
        if (this.waiting === trackId) {
            // Pressed again while its sound is being made: the press is taken back.
            this.dropBandPress();
            this.notify('playback');
            return;
        }
        this.dropBandPress();
        if (deps.outsideRegion?.(idx)) { this.notify('playback'); return; }
        const loop = deps.loopRegion();
        const startNorm = from ?? (loop ? deps.loopPlace?.() ?? loop.start : deps.cursorNorm());
        const pressed = this.bandPresses;
        const clip = this.bandClipFor(idx, loop ? loop.start : startNorm, placed && !loop);
        const madeFor = loopKey(loop);
        const madeRegion = loop ? { ...loop } : null;
        if (clip) {
            // Through a band: the backend makes the stretch first; the element plays it once it is here.
            fader.prepare(audio);
            this.waiting = trackId;
            const asked = this.waitingFrom = { at: startNorm, backTo };
            deps.bandState?.('making', trackId);
            clip.then(made => {
                if (pressed !== this.bandPresses) return;
                this.waiting = null;
                deps.bandState?.(null, trackId);
                // The track was taken off, or its element replaced (a new analysis), while the clip was made.
                if (deps.indexOf(trackId) !== idx || deps.audioFor(idx) !== audio) return;
                // The loop moved while the clip was made: it holds another stretch, so the press asks again (while the
                // loop is still being moved, the clip plays as made, and the new stretch is asked for at the release).
                // (Moved past the recording's end, there is nothing to play.)
                if (loopKey(deps.loopRegion()) !== madeFor && deps.holdsLoop?.() !== true) {
                    const moved = deps.loopRegion();
                    if (!moved || this.soundsFrom(trackId, moved.start)) this.askAgain(trackId, asked);
                    return;
                }
                this.playClip(audio, made, madeFor, madeRegion);
                this.start(trackId, idx, audio, startNorm, placed, backTo);
            }, (error: unknown) => {
                if (pressed !== this.bandPresses) return;
                this.waiting = null;
                // A track taken off meanwhile is not said to have failed.
                if (deps.indexOf(trackId) !== idx) { deps.bandState?.(null, trackId); return; }
                deps.bandState?.('failed', trackId, error instanceof Error ? error.message : String(error));
            });
            return;
        }
        this.playRecording(audio);
        this.start(trackId, idx, audio, startNorm, placed, backTo);
    }

    /**
     * The region or the band is listened through, or no longer (each stays placed): what plays goes on from where it
     * is, as it sounds now. Through a band it plays on as it was until the backend has made the stretch. In a loop
     * that does not hold the place, it goes on from the loop's start.
     */
    heardChanged(): void {
        const { deps } = this;
        const trackId = this.playingTrackId(), waited = this.waiting;
        this.dropBandPress();
        if (trackId === null) {
            // A press still waiting for its sound asks for the one it is now.
            if (waited !== null) this.askAgain(waited, this.waitingFrom);
            return;
        }
        const idx = deps.indexOf(trackId), audio = this.element;
        if (idx === null || !audio) return;
        if (this.swapping) {
            // Switched again within the fade-out of the switch before: what plays sounds on until its next sound is here.
            if (deps.fader.isPausing(audio)) deps.fader.fadeTo(audio, 1, passFadeSeconds(this.mappingOf(idx), audio.currentTime, this.loopPlayed(audio), this.duration(idx)));
            this.swapping = false;
        }
        if (deps.outsideRegion?.(idx)) { this.stop(trackId, { keepCursor: true }); return; }
        const loop = deps.loopRegion(), madeFor = loopKey(loop), region = loop ? { ...loop } : null;
        const place = this.placeNow(idx, audio);
        const pressed = this.bandPresses;
        // (A clip goes round its old loop until then, and may begin again meanwhile: the new one holds that loop whole.)
        const round = this.clips.get(audio)?.region;
        const clip = round && !loop && place.at >= round.start && place.at < round.end
            ? this.bandClipFor(idx, round.start, true, round.end)
            : this.bandClipFor(idx, loop ? loop.start : place.goesOn, !loop);
        if (!clip) {
            // The recording itself plays already, and is where it may be: nothing is heard to change.
            if (!this.clips.has(audio) && place.goesOn === place.at) return;
            this.goOn(trackId, idx, audio, () => this.playRecording(audio));
            return;
        }
        this.waiting = trackId;
        deps.bandState?.('making', trackId);
        clip.then(made => {
            if (pressed !== this.bandPresses) return;
            this.waiting = null;
            deps.bandState?.(null, trackId);
            if (deps.indexOf(trackId) !== idx || deps.audioFor(idx) !== audio || this.element !== audio) return;
            // The loop moved while the clip was made: it holds another stretch (still being moved: asked for at the release).
            if (loopKey(deps.loopRegion()) !== madeFor && deps.holdsLoop?.() !== true) { this.heardChanged(); return; }
            this.goOn(trackId, idx, audio, () => this.playClip(audio, made, madeFor, region));
        }, (error: unknown) => {
            if (pressed !== this.bandPresses) return;
            this.waiting = null;
            deps.bandState?.('failed', trackId, error instanceof Error ? error.message : String(error));
            // Played on as it was, it would not be what the band's switch says.
            if (this.current === trackId) this.stop(trackId, { keepCursor: true });
        });
    }

    /** A press that waited asks for the sound it is now. One in place of another recording (playInstead) keeps its place, and where a stop goes back to. */
    private askAgain(trackId: TrackId, { at, backTo }: { at: number; backTo?: number }): void {
        if (backTo === undefined) { this.toggle(trackId); return; }
        const loop = this.deps.loopRegion();
        this.toggle(trackId, loop && !(at >= loop.start && at < loop.end) ? loop.start : at, true, backTo);
    }

    /** Where the element is, and where it goes on in the loop there is now (its start, from a place outside it). */
    private placeNow(idx: number, audio: HTMLAudioElement): { at: number; goesOn: number } {
        const at = this.normAt(idx, audio.currentTime) ?? this.deps.cursorNorm(), loop = this.deps.loopRegion();
        return { at, goesOn: loop && !(at >= loop.start && at < loop.end) ? loop.start : at };
    }

    /** What plays fades out and goes on from the same place with the source `swap` gives the element. */
    private goOn(trackId: TrackId, idx: number, audio: HTMLAudioElement, swap: () => void): void {
        const pressed = this.bandPresses;
        this.swapping = true;
        this.pauseSmoothly(audio, () => {
            // Stopped, paused or switched again meanwhile.
            if (pressed !== this.bandPresses || this.element !== audio || this.current !== trackId) return;
            const { goesOn } = this.placeNow(idx, audio);
            swap();
            // (No start of its own: a stop goes back to where the person started it.)
            this.start(trackId, idx, audio, goesOn, true, this.startNorm);
        });
    }

    /** The element plays a stretch made through the band, for the loop there was as it was asked. */
    private playClip(audio: HTMLAudioElement, made: PlaybackClip, loop: string, region: LoopRegion | null): void {
        const kept = this.clips.get(audio);
        if (kept?.clip.url === made.url) {
            kept.loop = loop;
            kept.region = region;
            return;
        }
        this.clips.set(audio, { clip: made, recording: kept?.recording ?? audio.getAttribute('src') ?? '', loop, region });
        audio.src = made.url;
    }

    /** A clip playing keeps to the stretch it was made for: the loop is dragged, or its next sound is on its way. */
    private holdsClip(): boolean {
        return this.swapping || (this.waiting !== null && this.waiting === this.current) || this.deps.holdsLoop?.() === true;
    }

    /**
     * Plays the track from the cursor, whatever plays now: another track stops, and this one playing elsewhere goes
     * there. A press on a recording's picture (the cursor was put where it was pressed, in the loop or with none).
     */
    playFrom(trackId: TrackId): void {
        // A press still waiting for its sound gives way: this one asks from where the cursor is now.
        this.dropBandPress();
        if (this.current !== null) this.stop(this.current, { keepCursor: true });
        this.toggle(trackId, undefined, true);
    }

    /** Where on the shared time what plays is, or where the press that waits for its sound begins; null: neither. */
    soundingAt(): number | null {
        const idx = this.playingTrackId() === null || this.current === null ? null : this.deps.indexOf(this.current);
        if (idx !== null && this.element) return this.normAt(idx, this.element.currentTime);
        return this.waiting === null ? null : this.waitingFrom.at;
    }

    /**
     * This recording is heard in place of the one that sounds, from the same place `at` on the shared time, so that one
     * moment of both is compared by ear. In a loop it goes on round it. A recording with no sound there is played from
     * its start (the loop's, in a loop), which is said; so is one with less than LEAST_HEARD_SECONDS left there, but in a loop it goes round. A stop goes back to where the person started the first one.
     */
    playInstead(trackId: TrackId, at: number): void {
        const { deps } = this;
        const idx = deps.requireIndex(trackId), mapping = deps.timeMapping(idx);
        const backTo = this.playingTrackId() !== null ? this.startNorm : this.waiting !== null ? this.waitingFrom.backTo ?? this.waitingFrom.at : at;
        this.dropBandPress();
        if (this.current !== null) this.stop(this.current, { keepCursor: true });
        if (deps.outsideRegion?.(idx)) { this.notify('playback'); return; }
        const loop = deps.loopRegion();
        // (Within a rounding of its first second counts as in it.)
        const there = !mapping || (at >= mapping.trackStart - 1e-9 && this.soundsFrom(trackId, at)), short = there && !!mapping && !loop && this.secondsLeft(mapping, at) < LEAST_HEARD_SECONDS - 1e-6;
        if (there && !short) {
            this.toggle(trackId, loop && !(at >= loop.start && at < loop.end) ? loop.start : at, true, backTo);
            return;
        }
        deps.notThere?.(idx, short);
        this.toggle(trackId, loop ? loop.start : mapping?.trackStart, false, backTo);
    }

    /**
     * As `toggle`, where no cursor is seen (a list of recordings): a recording not held yet plays from its first
     * second (with a loop, from the loop's start), not from the cursor. The one held pauses, or goes on where it was paused.
     */
    toggleFromStart(trackId: TrackId): void {
        if (this.isActive(trackId)) { this.toggle(trackId); return; }
        this.listenFromStart(trackId);
    }

    /**
     * A press that is always heard from the recording's first second (with a loop, from the loop's start), wherever
     * it was paused; pressed while it sounds, or while its sound is made, it stops.
     */
    listenFromStart(trackId: TrackId): void {
        const idx = this.deps.indexOf(trackId);
        const mapping = idx === null ? null : this.deps.timeMapping(idx);
        if (this.playingTrackId() === trackId || this.waiting === trackId || !mapping) { this.toggle(trackId); return; }
        this.dropBandPress();
        if (this.current !== null) this.stop(this.current, { keepCursor: true });
        const loop = this.deps.loopRegion();
        if (!loop) this.deps.moveCursor(mapping.trackStart);
        this.toggle(trackId, loop?.start);
    }

    /**
     * Whether the recording has anything to play from there: false past its end (or so near it that a start there
     * would begin again from its first second; one `placed`, by a click, does not).
     */
    soundsFrom(trackId: TrackId, norm: number, placed = false): boolean {
        const idx = this.deps.indexOf(trackId);
        const mapping = idx === null ? null : this.deps.timeMapping(idx);
        return !mapping || this.secondsLeft(mapping, norm) > (placed ? 0 : endMargin(mapping.durationSeconds));
    }

    /** How much of the recording is left from there (s). */
    private secondsLeft(mapping: TrackTimeMapping, norm: number): number {
        return mapping.durationSeconds - (norm - mapping.trackStart) / mapping.trackDurRatio * mapping.durationSeconds;
    }

    /** The band clip a press plays: of the whole loop, from its start (`startNorm`), else of BAND_CLIP_SECONDS from the press (from `beyond`, where a stretch from the press to there is played first). */
    private bandClipFor(idx: number, startNorm: number, placed: boolean, beyond = startNorm): Promise<PlaybackClip> | null {
        const { deps } = this;
        const mapping = deps.timeMapping(idx);
        const fileSeconds = deps.durationSeconds(idx);
        if (!deps.bandClip || !mapping || !(fileSeconds > 0)) return null;
        const loop = deps.loopRegion();
        // (Of a click in the last moments the clip begins a little before it: a few samples alone are too short to filter.)
        const from = Math.min(playbackStartTime(mapping, startNorm, fileSeconds, placed), fileSeconds - endMargin(fileSeconds));
        const loopEnd = loop ? trackTimeFromGlobalNorm(mapping, loop.end) : from;
        // A loop outside this recording (its end clamps to where the press starts): the press plays on from there.
        const to = loopEnd > from ? loopEnd + BAND_LOOP_TAIL_SECONDS : Math.max(from, trackTimeFromGlobalNorm(mapping, beyond)) + BAND_CLIP_SECONDS;
        return deps.bandClip(idx, from / fileSeconds, Math.min(1, to / fileSeconds));
    }

    /** The element plays its recording again (it played a band clip before). */
    private playRecording(audio: HTMLAudioElement): void {
        const kept = this.clips.get(audio);
        if (!kept) return;
        this.clips.delete(audio);
        audio.src = kept.recording;
    }

    /** The file's mapping, or where the element plays a band clip, the clip's (its own time starts at the clip). */
    private mappingOf(idx: number): TrackTimeMapping | null {
        const mapping = this.deps.timeMapping(idx);
        const audio = this.deps.audioFor(idx);
        const kept = audio ? this.clips.get(audio) : undefined;
        return mapping && kept ? clipTimeMapping(mapping, kept.clip) : mapping;
    }

    /** Where the element's time is on the global axis (a band clip's time is from the clip's start). */
    private normAt(idx: number, elementSeconds: number): number | null {
        const audio = this.deps.audioFor(idx);
        const kept = audio ? this.clips.get(audio) : undefined;
        return this.deps.globalNormAt(idx, elementSeconds + (kept?.clip.startSeconds ?? 0));
    }

    /** The loop the element goes round: while the loop is dragged, the one its band clip was made for. */
    private loopPlayed(audio: HTMLAudioElement): LoopRegion | null {
        const kept = this.clips.get(audio);
        return kept && this.holdsClip() ? kept.region : this.deps.loopRegion();
    }

    private start(trackId: TrackId, idx: number, audio: HTMLAudioElement, startNorm: number, placed: boolean, backTo = startNorm): void {
        const { deps } = this;
        const fader = deps.fader;
        this.swapping = false;
        this.current = trackId;
        this.element = audio;
        deps.invalidateSpectrumRequests();
        const durationSeconds = this.duration(idx);
        const loop = this.loopPlayed(audio);
        const startTime = playbackStartTime(this.mappingOf(idx), startNorm, durationSeconds, placed);
        try {
            audio.currentTime = startTime;
        }
        catch (_err) { }
        this.startNorm = backTo;
        fader.prepare(audio);
        fader.fadeTo(audio, 0, 0);
        this.endFadeTarget = null;
        const fadeInSeconds = passFadeSeconds(this.mappingOf(idx), startTime, loop, durationSeconds);
        this.passFade = fadeInSeconds;
        const fadeIn = () => {
            if (this.element === audio && !fader.isPausing(audio)) {
                fader.fadeTo(audio, 1, fadeInSeconds);
                this.endFadeTarget = null;
            }
        };
        const started = ++this.starts;
        const playPromise = audio.play();
        if (typeof playPromise?.then === 'function') {
            playPromise.then(fadeIn, (err: unknown) => {
                // A later start gave the element another source, which refuses the play of the one before.
                if (started !== this.starts) return;
                this.rejection = err instanceof Error ? err.name + ': ' + err.message : String(err);
                this.letGo();
            });
        }
        else {
            fadeIn();
        }
        const nextCursor = this.normAt(idx, audio.currentTime);
        if (nextCursor !== null) deps.moveCursor(nextCursor);
        this.notify('playback');
        this.startLoop();
        deps.scheduleRender();
        deps.refreshSpectrum('immediate');
    }

    /**
     * The band listened to through changed or went: a clip waited for is not played, and whatever plays stops (the
     * next press plays through the band there is then, or the recording itself); the whole sound playing on under
     * "▶ plays only …" would say what it does not do.
     */
    bandChanged(): void {
        this.dropBandPress();
        if (this.current !== null) this.stop(this.current, { keepCursor: true });
    }

    /** A clip still on its way is not played (a stop, another press). */
    private dropBandPress(): void {
        this.bandPresses++;
        if (this.waiting !== null) { this.deps.bandState?.(null, this.waiting); this.waiting = null; }
    }

    /** Stops a track (null: whatever element plays); stopping the current one puts the cursor back where it started. */
    stop(trackId: TrackId | null, options: { keepCursor?: boolean } = {}): void {
        const { deps } = this;
        // A press still waiting for its sound, nothing playing: what it would have gone back to.
        const waitedBack = trackId !== null && trackId === this.waiting && this.current === null ? this.waitingFrom.backTo ?? this.waitingFrom.at : null;
        this.dropBandPress();
        this.swapping = false;
        const trackIndex = trackId ? deps.indexOf(trackId) : null;
        const audio = trackIndex === null ? this.element : deps.audioFor(trackIndex);
        if (audio) {
            this.pauseSmoothly(audio, function () {
                try {
                    audio.currentTime = 0;
                }
                catch (_err) { }
            });
        }
        if (trackId === this.current) {
            if (options.keepCursor !== true) deps.moveCursor(this.startNorm);
            deps.invalidateSpectrumRequests();
            this.clear();
            deps.scheduleRender();
            deps.refreshSpectrum('immediate');
            return;
        }
        if (waitedBack !== null && options.keepCursor !== true) {
            deps.moveCursor(waitedBack);
            deps.invalidateSpectrumRequests();
            deps.scheduleRender();
            deps.refreshSpectrum('immediate');
        }
        this.notify('playback');
    }

    /** Nothing plays any more (the element fades out if it still does). */
    clear(): void {
        // A clip still being made is not played on elements this clears (a new analysis replaces them).
        this.dropBandPress();
        this.letGo();
    }

    /** The element holding the playback plays no more; a press waiting for its sound goes on waiting. */
    private letGo(): void {
        this.swapping = false;
        if (this.element) {
            this.pauseSmoothly(this.element);
        }
        this.element = null;
        this.current = null;
        this.stopLoop();
        this.notify('playback');
        this.deps.syncLoopBadge();
        this.deps.showTime(null);
        this.deps.scheduleRender();
    }

    attachAudio(audio: HTMLAudioElement, trackId: TrackId): void {
        const fader = this.deps.fader;
        audio.addEventListener('playing', () => {
            // A stall lets the queued end fade run ahead of the media; restore the gain and queue it again.
            if (this.element === audio && this.endFadeTarget !== null && !fader.isPausing(audio)) {
                fader.fadeTo(audio, 1, this.passFade);
                this.endFadeTarget = null;
            }
        });
        attachTrackAudioListeners(audio, trackId, {
            isCurrent: (id) => this.current === id,
            onPlay: (el, id) => {
                // The event comes after the start: one of a start stopped since is not a track playing.
                if (el.paused || fader.isPausing(el)) return;
                this.element = el;
                this.current = id;
                this.notify('playback');
                this.startLoop();
            },
            onPause: (id, ended) => {
                // Its end reached as it fades out for the next sound: that one is still to come (goOn), from the loop's start in a loop.
                if (ended && this.swapping) return;
                this.deps.invalidateSpectrumRequests();
                this.notify('playback');
                if (ended) {
                    // 'pause' fires before 'ended' and this clears the current track, so onEnded never runs after it.
                    this.stop(id);
                    return;
                }
                // The slices asked for where playback stopped were just dropped: ask again, or every track keeps one from mid-play.
                this.deps.refreshSpectrum('immediate');
            },
            onEnded: (id) => {
                if (this.swapping) return;
                // As a stop does, the cursor goes back to where playback started: at the end there is no sound left for its spectrum.
                this.stop(id);
            },
            onError: () => {
                // The source that failed may be a stretch given up for a later one: the press waiting for that one stands.
                this.deps.invalidateSpectrumRequests();
                this.letGo();
            },
        });
    }

    private notify(change: PlaybackChange): void {
        this.listeners.forEach(listener => listener(change));
    }

    private duration(idx: number): number {
        const audio = this.deps.audioFor(idx);
        const kept = audio ? this.clips.get(audio) : undefined;
        if (kept) return kept.clip.durationSeconds;
        return (this.element && this.element.duration) || this.deps.durationSeconds(idx);
    }

    private startLoop(): void {
        if (this.rafId !== null) {
            return;
        }
        const { deps } = this;
        const fader = deps.fader;
        const tick = () => {
            const playbackTrackIndex = this.current ? deps.indexOf(this.current) : null;
            const playing = this.element && playbackTrackIndex !== null && !this.element.paused && !fader.isPausing(this.element);
            const kept = playing && this.element ? this.clips.get(this.element) : undefined;
            // While the loop is dragged a band clip plays on over the stretch it was made for.
            const held = !!kept && this.holdsClip();
            if (kept && !held && this.current !== null && kept.loop !== loopKey(deps.loopRegion())) {
                // The loop moved under a band clip, which holds only the old stretch: play the new one through the band.
                const trackId = this.current, moved = deps.loopRegion();
                this.stop(trackId, { keepCursor: true });
                // The stop ended this frame loop; the new press starts its own once it plays.
                if (!moved || this.soundsFrom(trackId, moved.start)) this.toggle(trackId);
                return;
            }
            if (this.element && playbackTrackIndex !== null && !this.element.paused && !fader.isPausing(this.element)) {
                const mapping = this.mappingOf(playbackTrackIndex);
                const loopNow = this.loopPlayed(this.element);
                const loopStartTime = loopRestartTime(mapping, this.element.currentTime, loopNow);
                if (loopStartTime !== null) {
                    const fadeInSeconds = passFadeSeconds(mapping, loopStartTime, loopNow, this.duration(playbackTrackIndex));
                    this.passFade = fadeInSeconds;
                    this.endFadeTarget = null;
                    try {
                        this.element.currentTime = loopStartTime;
                        this.fadeInOnceSeeked(this.element, fadeInSeconds);
                        deps.invalidateSpectrumRequests();
                    }
                    catch (_err) {
                        fader.fadeTo(this.element, 1, fadeInSeconds);
                    }
                }
                else {
                    this.fadeBeforeEnd(this.element, playbackTrackIndex);
                }
                const nextCursor = this.normAt(playbackTrackIndex, this.element.currentTime);
                if (nextCursor !== null) {
                    // A view that scrolls with the cursor draws everything again; otherwise only the cursor moves (moveCursor).
                    if (this.following && deps.centerOn(nextCursor)) {
                        deps.scheduleRender();
                    }
                    deps.moveCursor(nextCursor, true);
                    deps.refreshSpectrum('playback');
                }
                // The time in the recording (a band clip's own time starts at the clip).
                deps.showTime(this.element.currentTime + (kept?.clip.startSeconds ?? 0));
            }
            else {
                deps.showTime(null);
            }
            deps.syncLoopBadge();
            this.rafId = deps.requestAnimationFrame(tick);
        };
        this.rafId = deps.requestAnimationFrame(tick);
    }

    private stopLoop(): void {
        if (this.rafId !== null) {
            this.deps.cancelAnimationFrame(this.rafId);
            this.rafId = null;
        }
    }

    private pauseSmoothly(audio: HTMLAudioElement, after?: () => void): void {
        const idx = audio === this.element && this.current ? this.deps.indexOf(this.current) : null;
        const fade = idx === null ? null : playbackEndFade(this.mappingOf(idx), audio.currentTime, this.loopPlayed(audio), this.duration(idx));
        // Never fade past the point where the track ends or the loop jumps back.
        this.deps.fader.pauseSmoothly(audio, after, fade ? Math.max(0, Math.min(FADE_SECONDS, fade.remaining)) : FADE_SECONDS);
    }

    private fadeInOnceSeeked(audio: HTMLAudioElement, seconds: number): void {
        // The seek takes effect asynchronously; fading in before it lands would let the old position through.
        audio.addEventListener('seeked', () => {
            if (this.element === audio && !this.deps.fader.isPausing(audio)) {
                this.deps.fader.fadeTo(audio, 1, seconds);
                this.endFadeTarget = null;
            }
        }, { once: true });
    }

    private fadeBeforeEnd(audio: HTMLAudioElement, idx: number): void {
        const fader = this.deps.fader;
        const fade = playbackEndFade(this.mappingOf(idx), audio.currentTime, this.loopPlayed(audio), this.duration(idx));
        if (!fade) {
            return;
        }
        const endTime = audio.currentTime + fade.remaining;
        if (this.endFadeTarget !== null && Math.abs(this.endFadeTarget - endTime) <= 1e-3) {
            return;
        }
        const fadeSeconds = Math.min(fade.fadeSeconds, this.passFade);
        if (this.endFadeTarget !== null && fade.remaining > fadeSeconds) {
            fader.fadeTo(audio, 1, fadeSeconds);
            this.endFadeTarget = null;
        }
        if (fade.remaining > fadeSeconds + END_FADE_LOOKAHEAD_SECONDS) {
            return;
        }
        // Queued on the audio clock so a late animation frame cannot skip the fade.
        fader.fadeTo(audio, 0, Math.max(0, Math.min(fadeSeconds, fade.remaining)), Math.max(0, fade.remaining - fadeSeconds));
        this.endFadeTarget = endTime;
    }
}

/** A loop as a key: which stretch a band clip was made for ('' when there is none). */
function loopKey(loop: { start: number; end: number } | null): string {
    return loop ? `${loop.start}:${loop.end}` : '';
}
