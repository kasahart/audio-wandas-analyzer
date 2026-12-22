import assert from 'node:assert/strict';
import test from 'node:test';
import type { AudioFader } from '../webview/runtime/audioFade';
import { createTrackTimeMapping } from '../webview/runtime/playback';
import { PlaybackController, clipTimeMapping, type PlaybackChange, type PlaybackClip, type PlaybackControllerDeps } from '../webview/runtime/playbackController';
import type { LoopRegion, TrackId } from '../webview/runtime/types';

class FakeAudio {
    paused = true;
    ended = false;
    currentTime = 0;
    duration = 10;
    src = 'recording.wav';
    getAttribute(name: string): string | null { return name === 'src' ? this.src : null; }
    playResult: Promise<void> = Promise.resolve();
    private readonly listeners = new Map<string, Array<() => void>>();
    addEventListener(type: string, listener: () => void): void {
        this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener]);
    }
    emit(type: string): void {
        (this.listeners.get(type) ?? []).forEach(listener => listener());
    }
    play(): Promise<void> {
        this.paused = false;
        return this.playResult;
    }
    pause(): void {
        this.paused = true;
    }
}

function fakeFader(): AudioFader & { fades: Array<[number, number]> } {
    const fades: Array<[number, number]> = [];
    return {
        fades,
        prepare: () => true,
        fadeTo: (_el, value, seconds) => { fades.push([value, seconds]); },
        pauseSmoothly: (el, after) => { el.pause(); after?.(); },
        isPausing: () => false,
        release: () => undefined,
        contextState: () => null,
    };
}

const A = 'track-a' as TrackId;
const B = 'track-b' as TrackId;

function setup(options: { loop?: LoopRegion | null; viewMoves?: boolean; active?: () => boolean; offsetSeconds?: number; band?: (idx: number, startNorm: number, endNorm: number) => Promise<PlaybackClip> } = {}) {
    const audios = [new FakeAudio(), new FakeAudio()];
    const frames = new Map<number, () => void>();
    let frameId = 0;
    const calls: string[] = [];
    const changes: PlaybackChange[] = [];
    const cursor = { norm: 0.2 };
    const fader = fakeFader();
    const centered: number[] = [];
    // Both tracks span the whole 10 s timeline.
    const mapping = createTrackTimeMapping(10, options.offsetSeconds ?? 0, { startSeconds: 0, spanSeconds: 10 });
    const deps: PlaybackControllerDeps = {
        fader,
        audioFor: idx => (audios[idx] as unknown as HTMLAudioElement) ?? null,
        indexOf: id => (options.active?.() === false ? null : id === A ? 0 : id === B ? 1 : null),
        requireIndex: id => (id === A ? 0 : 1),
        timeMapping: () => mapping,
        globalNormAt: (_idx, seconds) => seconds / 10,
        durationSeconds: () => 10,
        loopRegion: () => options.loop ?? null,
        cursorNorm: () => cursor.norm,
        moveCursor: (norm, playing) => { cursor.norm = norm; calls.push('cursor ' + norm.toFixed(2) + (playing ? ' playing' : '')); },
        centerOn: norm => { centered.push(norm); return options.viewMoves !== false; },
        invalidateSpectrumRequests: () => { calls.push('invalidate'); },
        scheduleRender: () => { calls.push('render'); },
        refreshSpectrum: mode => { calls.push('spectrum ' + mode); },
        showTime: seconds => { calls.push('time ' + (seconds === null ? '-' : seconds.toFixed(1))); },
        syncLoopBadge: () => { calls.push('badge'); },
        requestAnimationFrame: callback => { frames.set(++frameId, callback); return frameId; },
        cancelAnimationFrame: id => { frames.delete(id); },
        ...(options.band ? {
            bandClip: (idx: number, startNorm: number, endNorm: number) => options.band?.(idx, startNorm, endNorm) ?? null,
            bandState: (state: 'making' | 'failed' | null, trackId: TrackId, why?: string) => { calls.push(`band ${state ?? 'none'} ${trackId}${why ? ' ' + why : ''}`); },
        } : {}),
    };
    const playback = new PlaybackController(deps);
    playback.onChange(change => changes.push(change));
    const runFrame = () => {
        const pending = [...frames.values()];
        frames.clear();
        pending.forEach(frame => frame());
    };
    return { playback, audios, frames, runFrame, calls, changes, cursor, fader, centered };
}

test('PlaybackController starts at the cursor and announces the change', () => {
    const { playback, audios, calls, changes } = setup();
    playback.toggle(A);
    assert.equal(audios[0].currentTime, 2);
    assert.equal(audios[0].paused, false);
    assert.equal(playback.trackId, A);
    assert.equal(playback.isRunning(), true);
    assert.equal(playback.playingTrackId(), A);
    assert.equal(playback.isActive(A), true);
    assert.equal(playback.isActive(B), false);
    assert.deepEqual(changes, ['playback']);
    assert.deepEqual(calls, ['invalidate', 'cursor 0.20', 'render', 'spectrum immediate']);
});

test('PlaybackController starts at the loop region rather than the cursor', () => {
    const { playback, audios } = setup({ loop: { start: 0.5, end: 0.8 } });
    playback.toggle(A);
    assert.equal(audios[0].currentTime, 5);
});

test('each playback frame moves the cursor as playing and keeps the view on it while following', () => {
    const { playback, audios, runFrame, calls, centered } = setup();
    playback.toggle(A);
    calls.length = 0;
    audios[0].currentTime = 3;
    runFrame();
    // The cursor alone moves: the moveCursor 'playing' redraw is the only one, not a full render.
    assert.deepEqual(calls, ['cursor 0.30 playing', 'spectrum playback', 'time 3.0', 'badge']);
    assert.deepEqual(centered, []);
    assert.equal(playback.setFollow(true), true);
    assert.equal(playback.setFollow(true), false);
    calls.length = 0;
    audios[0].currentTime = 4;
    runFrame();
    assert.deepEqual(centered, [0.4]);
    // The view scrolled with the cursor, so everything is drawn again.
    assert.deepEqual(calls, ['render', 'cursor 0.40 playing', 'spectrum playback', 'time 4.0', 'badge']);
});

test('following a cursor whose view cannot scroll (the whole timeline shown) still redraws only the cursor', () => {
    const { playback, audios, runFrame, calls, centered } = setup({ viewMoves: false });
    playback.toggle(A);
    playback.setFollow(true);
    calls.length = 0;
    audios[0].currentTime = 3;
    runFrame();
    assert.deepEqual(centered, [0.3]);
    assert.deepEqual(calls, ['cursor 0.30 playing', 'spectrum playback', 'time 3.0', 'badge']);
});

test('toggling the playing track pauses it and leaves the cursor where it stopped', () => {
    const { playback, audios, frames, cursor, changes } = setup();
    playback.toggle(A);
    audios[0].currentTime = 6;
    playback.toggle(A);
    assert.equal(audios[0].paused, true);
    assert.equal(cursor.norm, 0.6);
    assert.equal(playback.isRunning(), false);
    assert.equal(playback.playingTrackId(), null);
    // The paused track keeps the element (its ■ stays enabled) and the frame loop stops.
    assert.equal(playback.isActive(A), true);
    assert.equal(frames.size, 0);
    assert.deepEqual(changes, ['playback', 'playback']);
});

test('the element pausing asks again for the spectra where it stopped, after dropping the ones asked for mid-play', () => {
    const { playback, audios, calls } = setup();
    playback.attachAudio(audios[0] as unknown as HTMLAudioElement, A);
    playback.toggle(A);
    audios[0].currentTime = 6;
    playback.toggle(A);
    calls.length = 0;
    audios[0].emit('pause');
    // The pause drops every slice asked for: without asking again, each track keeps a window from mid-play.
    assert.deepEqual(calls.filter(call => call === 'invalidate' || call.startsWith('spectrum')), ['invalidate', 'spectrum immediate']);
});

test('stop puts the cursor back where playback started and clears the track', () => {
    const { playback, audios, cursor, calls } = setup();
    playback.toggle(A);
    audios[0].currentTime = 7;
    cursor.norm = 0.7;
    calls.length = 0;
    playback.stop(A);
    assert.equal(cursor.norm, 0.2);
    assert.equal(audios[0].currentTime, 0);
    assert.equal(playback.trackId, null);
    assert.equal(playback.isActive(A), false);
    assert.deepEqual(calls, ['cursor 0.20', 'invalidate', 'badge', 'time -', 'render', 'render', 'spectrum immediate']);
});

test('switching tracks stops the first one at its start position', () => {
    const { playback, audios, cursor } = setup();
    playback.toggle(A);
    cursor.norm = 0.9;
    playback.toggle(B);
    assert.equal(audios[0].paused, true);
    assert.equal(audios[0].currentTime, 0);
    assert.equal(playback.trackId, B);
    // B starts from where A started, not from where A's cursor had got to.
    assert.equal(audios[1].currentTime, 2);
});

test('at the end of the track the cursor goes back to where playback started', () => {
    const { playback, audios, cursor } = setup();
    playback.attachAudio(audios[0] as unknown as HTMLAudioElement, A);
    playback.toggle(A);
    audios[0].paused = true;
    cursor.norm = 0.95;
    audios[0].ended = true;
    audios[0].emit('pause');
    assert.equal(cursor.norm, 0.2);
    assert.equal(playback.trackId, null);
});

test('an element started outside the controller becomes the current track', () => {
    const { playback, audios, changes } = setup();
    playback.attachAudio(audios[1] as unknown as HTMLAudioElement, B);
    audios[1].paused = false;
    audios[1].emit('play');
    assert.equal(playback.trackId, B);
    assert.equal(playback.isRunning(), true);
    assert.deepEqual(changes, ['playback']);
});

test('a refused play is recorded and clears the playback', async () => {
    const { playback, audios } = setup();
    audios[0].playResult = Promise.reject(new Error('blocked'));
    playback.toggle(A);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(playback.lastPlayRejection, 'Error: blocked');
    assert.equal(playback.trackId, null);
});

test('follow changes are announced once per change', () => {
    const { playback, changes } = setup();
    playback.setFollow(false);
    playback.setFollow(true);
    playback.setFollow(false);
    assert.deepEqual(changes, ['follow', 'follow']);
    assert.equal(playback.follow, false);
});

test('a band clip is a stretch of the file: its own time maps onto the file\'s from where it starts', () => {
    const file = createTrackTimeMapping(10, 0, { startSeconds: 0, spanSeconds: 20 });
    assert.ok(file);
    const clip = clipTimeMapping(file, { startSeconds: 4, durationSeconds: 2 });
    // The clip's 0 s is the file's 4 s (0.2 of a 20 s timeline), its 2 s the file's 6 s.
    assert.equal(clip.trackStart, 0.2);
    assert.equal(clip.trackDurRatio, 0.1);
    assert.equal(clip.durationSeconds, 2);
});

test('through a band, a press asks for the stretch from the cursor, then plays the clip in the file\'s time', async () => {
    const asked: Array<[number, number, number]> = [];
    const clip = { url: 'blob:band', startSeconds: 2, durationSeconds: 8 };
    const { playback, audios, runFrame, calls, cursor } = setup({ band: async (idx, startNorm, endNorm) => { asked.push([idx, startNorm, endNorm]); return clip; } });
    playback.toggle(A);
    // Nothing plays until the clip is here; the press says it waits.
    assert.equal(audios[0].paused, true);
    assert.deepEqual(asked, [[0, 0.2, 1]]);
    assert.ok(calls.includes('band making track-a'));
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(audios[0].src, 'blob:band');
    assert.equal(audios[0].paused, false);
    // The cursor at 0.2 is the clip's start: the element starts at 0 s of the clip.
    assert.equal(audios[0].currentTime, 0);
    audios[0].currentTime = 1;
    runFrame();
    assert.equal(cursor.norm.toFixed(2), '0.30');
});

test('through a band, a loop is the stretch asked for, a little past its end, and playback jumps back at the end', async () => {
    const asked: Array<[number, number]> = [];
    const { playback, audios, runFrame } = setup({ loop: { start: 0.5, end: 0.8 }, band: async (_idx, startNorm, endNorm) => { asked.push([startNorm, endNorm]); return { url: 'blob:loop', startSeconds: 5, durationSeconds: 3.5 }; } });
    playback.toggle(A);
    await Promise.resolve();
    await Promise.resolve();
    // 8 s + BAND_LOOP_TAIL_SECONDS (0.5 s) of the 10 s file: the clip goes on past the loop's end.
    assert.deepEqual(asked.map(([a, b]) => [a.toFixed(2), b.toFixed(2)]), [['0.50', '0.85']]);
    assert.equal(audios[0].currentTime, 0);
    assert.equal(audios[0].src, 'blob:loop');
    // Crossing the loop's end (3 s into the clip, before the clip's own end) goes back to its start, still in the clip.
    audios[0].currentTime = 3.02;
    runFrame();
    assert.equal(audios[0].currentTime, 0);
    assert.equal(audios[0].paused, false);
    assert.equal(playback.playingTrackId(), A);
});

test('a clip that arrives after a stop, or one that failed, is not played', async () => {
    let fail = false;
    const { playback, audios, calls } = setup({ band: async () => { if (fail) throw new Error('above what it holds'); return { url: 'blob:late', startSeconds: 2, durationSeconds: 8 }; } });
    playback.toggle(A);
    playback.stop(A);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(audios[0].paused, true);
    assert.equal(audios[0].src, 'recording.wav');
    fail = true;
    playback.toggle(A);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(audios[0].paused, true);
    assert.ok(calls.includes('band failed track-a above what it holds'));
});

test('a band changed while its clip plays stops it, and a press with no band plays the recording again', async () => {
    let band = true;
    const { playback, audios } = setup({ band: () => (band ? Promise.resolve({ url: 'blob:band', startSeconds: 2, durationSeconds: 8 }) : null) as Promise<PlaybackClip> });
    playback.toggle(A);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(playback.playingTrackId(), A);
    band = false;
    playback.bandChanged();
    assert.equal(playback.playingTrackId(), null);
    playback.toggle(A);
    assert.equal(audios[0].src, 'recording.wav');
    assert.equal(audios[0].paused, false);
});

test('a band picked while the whole sound plays stops it (it would play on under "▶ plays only …")', () => {
    const { playback, audios } = setup();
    playback.toggle(A);
    assert.equal(audios[0].paused, false);
    playback.bandChanged();
    assert.equal(audios[0].paused, true);
    assert.equal(playback.playingTrackId(), null);
});

test('a clip that arrives after its track was taken off, or after a clear, is not played', async () => {
    let active = true;
    const { playback, audios } = setup({ active: () => active, band: async () => ({ url: 'blob:gone', startSeconds: 2, durationSeconds: 8 }) });
    playback.toggle(A);
    active = false;
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(audios[0].paused, true);
    assert.equal(playback.playingTrackId(), null);
    active = true;
    playback.toggle(A);
    playback.clear();
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(audios[0].paused, true);
    assert.equal(audios[0].src, 'recording.wav');
});

test('a loop that ends before an offset recording starts: the band clip is the usual stretch, not the loop tail', async () => {
    const asked: Array<[number, number]> = [];
    // The track starts 5 s into the timeline; the loop is 1–3 s, before it.
    const { playback } = setup({ offsetSeconds: 5, loop: { start: 0.1, end: 0.3 }, band: async (_idx, startNorm, endNorm) => { asked.push([startNorm, endNorm]); return { url: 'blob:on', startSeconds: 0, durationSeconds: 10 }; } });
    playback.toggle(A);
    await Promise.resolve();
    assert.deepEqual(asked.map(([a, b]) => [a.toFixed(2), b.toFixed(2)]), [['0.00', '1.00']]);
});

test('the loop moved while a band clip plays: the new stretch is asked for and played', async () => {
    const asked: Array<[number, number]> = [];
    const options: { loop: LoopRegion; band: (idx: number, startNorm: number, endNorm: number) => Promise<PlaybackClip> } = {
        loop: { start: 0.5, end: 0.8 },
        band: async (_idx, startNorm, endNorm) => { asked.push([startNorm, endNorm]); return { url: `blob:${asked.length}`, startSeconds: startNorm * 10, durationSeconds: (endNorm - startNorm) * 10 }; },
    };
    const { playback, audios, runFrame } = setup(options);
    playback.toggle(A);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(audios[0].src, 'blob:1');
    options.loop = { start: 0.2, end: 0.4 };
    runFrame();
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(asked.map(([a, b]) => [a.toFixed(2), b.toFixed(2)]), [['0.50', '0.85'], ['0.20', '0.45']]);
    assert.equal(audios[0].src, 'blob:2');
    assert.equal(audios[0].paused, false);
    assert.equal(playback.playingTrackId(), A);
});

test('the time shown while a band clip plays is the time in the recording', async () => {
    const { playback, audios, runFrame, calls } = setup({ band: async () => ({ url: 'blob:band', startSeconds: 2, durationSeconds: 8 }) });
    playback.toggle(A);
    await Promise.resolve();
    await Promise.resolve();
    audios[0].currentTime = 1;
    calls.length = 0;
    runFrame();
    assert.ok(calls.includes('time 3.0'), calls.join(' | '));
});
