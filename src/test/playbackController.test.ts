import assert from 'node:assert/strict';
import test from 'node:test';
import type { AudioFader } from '../webview/runtime/playback/audioFade';
import { createTrackTimeMapping } from '../webview/runtime/playback/playback';
import { PlaybackController, clipTimeMapping, type PlaybackChange, type PlaybackClip, type PlaybackControllerDeps } from '../webview/runtime/playback/playbackController';
import type { LoopRegion, TrackId } from '../webview/runtime/common/types';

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

function setup(options: { loop?: LoopRegion | null; viewMoves?: boolean; active?: () => boolean; offsetSeconds?: number; band?: (idx: number, startNorm: number, endNorm: number) => Promise<PlaybackClip> | null; holds?: () => boolean; outside?: () => boolean; loopPlace?: () => number | null } = {}) {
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
        ...(options.loopPlace ? { loopPlace: options.loopPlace } : {}),
        moveCursor: (norm, playing) => { cursor.norm = norm; calls.push('cursor ' + norm.toFixed(2) + (playing ? ' playing' : '')); },
        centerOn: norm => { centered.push(norm); return options.viewMoves !== false; },
        invalidateSpectrumRequests: () => { calls.push('invalidate'); },
        scheduleRender: () => { calls.push('render'); },
        refreshSpectrum: mode => { calls.push('spectrum ' + mode); },
        showTime: seconds => { calls.push('time ' + (seconds === null ? '-' : seconds.toFixed(1))); },
        syncLoopBadge: () => { calls.push('badge'); },
        requestAnimationFrame: callback => { frames.set(++frameId, callback); return frameId; },
        cancelAnimationFrame: id => { frames.delete(id); },
        holdsLoop: () => options.holds?.() === true,
        outsideRegion: () => options.outside?.() === true,
        notThere: (idx, short) => { calls.push(`${short ? 'little' : 'not'} there ${idx}`); },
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
    const { playback, audios } = setup({ band: () => (band ? Promise.resolve({ url: 'blob:band', startSeconds: 2, durationSeconds: 8 }) : null) });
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

test('the loop moved past the recording\'s end while its band clip is made: nothing plays, rather than its first second', async () => {
    const asked: number[] = [];
    let arrive: (clip: PlaybackClip) => void = () => undefined;
    // The recording ends 5 s into the timeline.
    const options = { offsetSeconds: -5, loop: { start: 0.1, end: 0.2 }, band: (_idx: number, startNorm: number) => { asked.push(startNorm); return new Promise<PlaybackClip>(done => { arrive = done; }); } };
    const { playback, audios } = setup(options);
    playback.toggle(A);
    options.loop = { start: 0.6, end: 0.8 };
    arrive({ url: 'blob:first', startSeconds: 6, durationSeconds: 1 });
    await settled();
    assert.equal(asked.length, 1, 'no other stretch is asked for');
    assert.deepEqual([audios[0].paused, playback.waitingTrackId], [true, null]);
});

test('while the loop is dragged (holdsLoop) a band clip plays on over the stretch it was made for, and the new stretch is asked for once, at the release', async () => {
    const asked: Array<[number, number]> = [];
    let held = false;
    const options: { loop: LoopRegion; band: (idx: number, startNorm: number, endNorm: number) => Promise<PlaybackClip>; holds: () => boolean } = {
        loop: { start: 0.5, end: 0.8 },
        band: async (_idx, startNorm, endNorm) => { asked.push([startNorm, endNorm]); return { url: `blob:${asked.length}`, startSeconds: startNorm * 10, durationSeconds: (endNorm - startNorm) * 10 }; },
        holds: () => held,
    };
    const { playback, audios, runFrame } = setup(options);
    const rule = 'Rule: the frame moved while it plays asks for its sound once, at the release (docs/display-rules.md R17). Fix: holdsLoop in src/webview/runtime/playback/playbackController.ts.';
    playback.toggle(A);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(audios[0].src, 'blob:1');
    // Dragged: the loop moves at every frame, and nothing is asked.
    held = true;
    for (const start of [0.45, 0.4, 0.3]) {
        options.loop = { start, end: start + 0.3 };
        runFrame();
        await Promise.resolve();
    }
    assert.equal(asked.length, 1, rule);
    assert.equal(playback.playingTrackId(), A, 'it plays on while dragged');
    // Past the end of the stretch the clip was made for, it goes back to that stretch's start: not the dragged loop's.
    audios[0].currentTime = 3.2;
    runFrame();
    assert.equal(audios[0].currentTime, 0, `${rule} (the clip's own loop while held)`);
    // Let go: the loop as it is now is asked for, once, and played.
    held = false;
    runFrame();
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(asked.map(([a, b]) => [a.toFixed(2), b.toFixed(2)]), [['0.50', '0.85'], ['0.30', '0.65']], rule);
    assert.equal(audios[0].src, 'blob:2');
    assert.equal(playback.playingTrackId(), A);
});

test('a press on a recording\'s picture plays it from the cursor whatever plays: itself elsewhere, or another recording, which stops (playFrom)', () => {
    const { playback, audios, cursor } = setup();
    const rule = 'Rule: a touch on a row plays that recording from there (docs/display-rules.md R1). Fix: playFrom in src/webview/runtime/playback/playbackController.ts.';
    playback.toggle(A);
    assert.equal(audios[0].currentTime, 2);
    // The same recording touched elsewhere: it plays on from there.
    cursor.norm = 0.6;
    playback.playFrom(A);
    assert.equal(audios[0].currentTime, 6, rule);
    assert.equal(audios[0].paused, false, `${rule} (it goes on playing)`);
    assert.equal(playback.playingTrackId(), A);
    // Another recording touched: the first stops, the cursor stays where it was put, and the other plays from it.
    cursor.norm = 0.3;
    playback.playFrom(B);
    assert.equal(audios[0].paused, true, `${rule} (one sound at a time)`);
    assert.equal(audios[1].currentTime, 3, rule);
    assert.equal(playback.playingTrackId(), B);
    assert.equal(cursor.norm, 0.3, 'the cursor is not sent back to where the first began');
    // Nothing playing: it plays.
    playback.stop(B);
    cursor.norm = 0.1;
    playback.playFrom(A);
    assert.equal(audios[0].currentTime, 1);
    assert.equal(playback.playingTrackId(), A);
});

test('another recording is heard in place of the one that sounds from the same time, in a loop too, and a stop goes back to where the first was started; with no sound there it plays from the start and says so (playInstead)', () => {
    const rule = 'Rule: a role pressed while another recording sounds goes on from the same time (docs/display-rules.md R1). Fix: src/webview/runtime/playback/playbackController.ts playInstead';
    const { playback, audios, calls, cursor } = setup();
    assert.equal(playback.soundingAt(), null);
    playback.toggle(A);
    audios[0].currentTime = 4;
    assert.equal(playback.soundingAt(), 0.4);
    playback.playInstead(B, 0.4);
    assert.deepEqual([audios[0].paused, audios[1].paused, audios[1].currentTime, playback.playingTrackId()], [true, false, 4, B], rule);
    audios[1].currentTime = 6;
    playback.playInstead(A, 0.6);
    assert.equal(audios[0].currentTime, 6, rule);
    assert.ok(!calls.some(call => call.startsWith('not there')));
    playback.stop(A);
    assert.equal(cursor.norm, 0.2, 'a stop goes back to where the person started the first one');
    // Past its end: said, and from its first second; a stop still goes back to where the first one was started.
    playback.toggle(A);
    playback.playInstead(B, 1.2);
    assert.ok(calls.includes('not there 1'), rule);
    assert.equal(audios[1].currentTime, 0);
    playback.stop(B);
    assert.equal(cursor.norm, 0.2);

    // Less than 1 s left from there: from its first second too, and said; with 1 s left it goes on.
    for (const [at, from, said] of [[0.901, 0, true], [0.9, 9, false]] as const) {
        const end = setup();
        end.playback.toggle(A);
        end.playback.playInstead(B, at);
        assert.equal(end.audios[1].currentTime, from, 'Rule: with less than 1 s left in the recording gone to it plays from its start (see docs/display-rules/R01.md). Fix: src/webview/runtime/playback/playbackController.ts playInstead');
        assert.equal(end.calls.includes('little there 1'), said);
    }

    const looped = setup({ loop: { start: 0.5, end: 0.8 } });
    looped.playback.toggle(A);
    looped.audios[0].currentTime = 7;
    looped.playback.playInstead(B, 0.7);
    assert.equal(looped.audios[1].currentTime, 7, rule);
    looped.audios[1].currentTime = 8.01;
    looped.runFrame();
    assert.equal(looped.audios[1].currentTime, 5, 'the loop is gone round');

    const refused = { now: false };
    const none = setup({ loop: { start: 0.5, end: 0.8 }, outside: () => refused.now });
    none.playback.toggle(A);
    refused.now = true;
    none.playback.playInstead(B, 0.7);
    assert.deepEqual([none.playback.playingTrackId(), none.audios[1].paused, none.calls.some(call => call.startsWith('not there'))], [null, true, false], 'none of it in the region: nothing plays, and the region\'s own words are said');
});

test('through a band the recording heard in place of another waits for its sound, and a third pressed meanwhile goes on from the same time', async () => {
    const asked: Array<[number, number]> = [];
    const { playback, audios, cursor } = setup({ band: (idx, start) => { asked.push([idx, start]); return Promise.resolve({ url: `blob:${idx}-${start}`, startSeconds: start * 10, durationSeconds: 5 }); } });
    playback.toggle(A);
    await settle();
    audios[0].currentTime = 2;
    assert.equal(playback.soundingAt(), 0.4, 'the clip begins at 2 s');
    playback.playInstead(B, 0.4);
    assert.deepEqual([audios[0].paused, playback.waitingTrackId, playback.soundingAt()], [true, B, 0.4]);
    playback.playInstead(A, 0.4);
    await settle();
    assert.deepEqual(asked, [[0, 0.2], [1, 0.4], [0, 0.4]]);
    assert.deepEqual([playback.playingTrackId(), audios[0].currentTime, audios[1].paused], [A, 0, true]);
    playback.playInstead(B, 0.4);
    cursor.norm = 0.4;
    playback.stop(B, { keepCursor: true });
    assert.equal(cursor.norm, 0.4, 'Esc takes the press back where it is');
    cursor.norm = 0.2;
    playback.toggle(A);
    await settle();
    cursor.norm = 0.4;
    playback.playInstead(B, 0.4);
    playback.stop(B);
    assert.deepEqual([cursor.norm, playback.waitingTrackId], [0.2, null], 'a stop goes back to where the person started the first one, also while the sound is made');
});

test('the band or the region switched, or the loop moved, while the recording heard in place of another waits for its sound: it keeps its time, and a stop still goes back to where the first was started', async () => {
    const rule = 'Rule: a stop after a role switch goes back to where the first recording was started (docs/display-rules.md R1). Fix: src/webview/runtime/playback/playbackController.ts askAgain';
    let banded = true;
    const asked: Array<[number, number]> = [];
    const options: { loop: LoopRegion | null; band: (idx: number, start: number) => Promise<PlaybackClip> | null } = {
        loop: null,
        band: (idx, start) => {
            if (!banded) return null;
            asked.push([idx, start]);
            return Promise.resolve({ url: `blob:${idx}-${start}`, startSeconds: start * 10, durationSeconds: 5 });
        },
    };
    const { playback, audios, cursor } = setup(options);
    const whileBWaits = async (change: () => void) => {
        banded = true; options.loop = null; cursor.norm = 0.2;
        playback.toggle(A);
        await settle();
        playback.playInstead(B, 0.4);
        cursor.norm = 0.45;
        asked.length = 0;
        assert.equal(playback.waitingTrackId, B);
        change();
    };
    await whileBWaits(() => { banded = false; playback.heardChanged(); });
    assert.deepEqual([playback.playingTrackId(), audios[1].currentTime], [B, 4], rule);
    playback.stop(B);
    assert.equal(cursor.norm, 0.2, rule);

    await whileBWaits(() => {
        playback.heardChanged();
        assert.deepEqual([asked, playback.waitingTrackId], [[[1, 0.4]], B], rule);
        playback.stop(B);
    });
    assert.equal(cursor.norm, 0.2, rule);

    await whileBWaits(() => { options.loop = { start: 0.6, end: 0.8 }; });
    await settle();
    assert.deepEqual([asked, playback.playingTrackId()], [[[1, 0.6]], B], 'a loop that does not hold the time is played from its start');
    playback.stop(B);
    assert.equal(cursor.norm, 0.2, rule);
});

test('a click in the last 50 ms of a recording plays what is left from there, also through a band; ▶ there begins again from its start', async () => {
    const rule = 'Rule: a touch on a row plays that recording from there (docs/display-rules.md R1). Fix: playFrom and bandClipFor in src/webview/runtime/playback/playbackController.ts.';
    const { playback, audios, cursor } = setup();
    cursor.norm = 0.998;
    playback.playFrom(A);
    assert.equal(audios[0].currentTime.toFixed(3), '9.980', rule);
    assert.equal(playback.playingTrackId(), A, rule);
    playback.stop(A);
    cursor.norm = 0.998;
    playback.toggle(A);
    assert.equal(audios[0].currentTime, 0);
    // The band's clip begins 50 ms before the end (a few samples cannot be filtered) and is played from the place clicked.
    const asked: string[] = [];
    const band = setup({ band: async (_idx, start, end) => { asked.push(`${start.toFixed(3)}-${end.toFixed(3)}`); return { url: 'blob:end', startSeconds: start * 10, durationSeconds: (end - start) * 10 }; } });
    band.cursor.norm = 0.998;
    band.playback.playFrom(A);
    await settled();
    assert.deepEqual(asked, ['0.995-1.000'], rule);
    assert.equal(band.audios[0].currentTime.toFixed(3), '0.030', rule);
});

test('a place clicked in the loop is where it is played from, and the loop is gone round; through a band the whole loop is made once, and a list plays it from its start', async () => {
    const rule = 'Rule: a click in the frame keeps it and plays from there (docs/display-rules.md R1). Fix: loopPlace in src/webview/runtime/playback/playbackController.ts.';
    const loop = { start: 0.4, end: 0.8 }, place = { at: 0.6 as number | null };
    const plain = setup({ loop, loopPlace: () => place.at });
    plain.playback.playFrom(A);
    assert.equal(plain.audios[0].currentTime, 6, rule);
    plain.audios[0].currentTime = 8;
    plain.runFrame();
    assert.equal(plain.audios[0].currentTime, 4, `${rule} (its end goes back to its start)`);
    place.at = 0.6;
    plain.playback.stop(A);
    plain.playback.toggleFromStart(A);
    assert.equal(plain.audios[0].currentTime, 4, `${rule} (a row of a list is heard from the loop's start)`);
    const asked: string[] = [];
    const band = setup({ loop, loopPlace: () => place.at, band: async (_idx, start, end) => { asked.push(`${start.toFixed(1)}-${end > 0.8}`); return { url: 'blob:loop', startSeconds: 4, durationSeconds: 4.5 }; } });
    band.playback.playFrom(A);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(asked, ['0.4-true'], `${rule} (the whole loop is made)`);
    assert.equal(band.audios[0].currentTime.toFixed(6), '2.000000', `${rule} (2 s into its sound)`);
});

test('a touch through a band asks for the stretch from where it was touched, and one that comes after a later touch is not played', async () => {
    const asked: number[] = [];
    const { playback, audios, cursor } = setup({ band: async (_idx, startNorm) => { asked.push(startNorm); return { url: `blob:${asked.length}`, startSeconds: startNorm * 10, durationSeconds: 5 }; } });
    cursor.norm = 0.2;
    playback.playFrom(A);
    cursor.norm = 0.5;
    playback.playFrom(A);
    await Promise.resolve();
    await Promise.resolve();
    assert.deepEqual(asked.map(norm => norm.toFixed(2)), ['0.20', '0.50']);
    assert.equal(audios[0].src, 'blob:2', 'only the last touch\'s stretch is played');
    assert.equal(playback.playingTrackId(), A);
});

test('the track whose press waits for the band\'s sound is said (the ▶ shows it), and no more once it plays or stops', async () => {
    let resolve: (clip: PlaybackClip) => void = () => undefined;
    const { playback } = setup({ band: () => new Promise<PlaybackClip>(done => { resolve = done; }) });
    assert.equal(playback.waitingTrackId, null);
    playback.toggle(A);
    assert.equal(playback.waitingTrackId, A);
    resolve({ url: 'blob:band', startSeconds: 2, durationSeconds: 8 });
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(playback.waitingTrackId, null);
    playback.toggle(B);
    assert.equal(playback.waitingTrackId, B);
    playback.stop(B);
    assert.equal(playback.waitingTrackId, null);
});

/** Two presses through a band, the first one's stretch given up while its element loads it. */
async function twoPresses() {
    const made: Array<(clip: PlaybackClip) => void> = [];
    const page = setup({ band: () => new Promise<PlaybackClip>(done => { made.push(done); }) });
    const { playback, audios, cursor } = page;
    playback.attachAudio(audios[0] as unknown as HTMLAudioElement, A);
    let refuse: (error: Error) => void = () => undefined;
    audios[0].playResult = new Promise<void>((_done, no) => { refuse = no; });
    playback.playFrom(A);
    made[0]({ url: 'blob:first', startSeconds: 2, durationSeconds: 8 });
    await settled();
    assert.equal(audios[0].src, 'blob:first');
    cursor.norm = 0.5;
    playback.playFrom(A);
    audios[0].playResult = Promise.resolve();
    return { ...page, refuse, arrive: () => made[1]({ url: 'blob:second', startSeconds: 5, durationSeconds: 5 }) };
}
const settled = (): Promise<void> => new Promise(resolve => setImmediate(resolve));

test('two quick presses through a band: the first one\'s stretch failing to load, or its late play event, does not drop the press that waits', async () => {
    const rule = 'Rule: the last press on a recording is heard (docs/display-rules.md R1). Fix: onError and onPlay in src/webview/runtime/playback/playbackController.ts.';
    const { playback, audios, arrive } = await twoPresses();
    // The events of the start given up come late: its play, then the failure of its address, let go with the new ask.
    audios[0].emit('play');
    audios[0].emit('error');
    assert.equal(playback.waitingTrackId, A, rule);
    arrive();
    await settled();
    assert.equal(audios[0].src, 'blob:second', rule);
    assert.equal(playback.playingTrackId(), A, rule);
});

test('two quick presses through a band: the first play() refused late (its source was replaced) does not stop the second', async () => {
    const rule = 'Rule: the last press on a recording is heard (docs/display-rules.md R1). Fix: `starts` in src/webview/runtime/playback/playbackController.ts.';
    const before = await twoPresses();
    // Refused while the second press waits for its sound.
    before.refuse(new Error('AbortError'));
    await settled();
    assert.equal(before.playback.waitingTrackId, A, rule);
    before.arrive();
    await settled();
    assert.equal(before.playback.playingTrackId(), A, rule);
    // Refused once the second plays.
    const after = await twoPresses();
    after.arrive();
    await Promise.resolve();
    after.refuse(new Error('AbortError'));
    await settled();
    assert.equal(after.playback.playingTrackId(), A, rule);
});

test('a second press of ▶ while its sound is being made takes the press back, and the sound that arrives is not played', async () => {
    const made: Array<(clip: PlaybackClip) => void> = [];
    const { playback, audios, calls, changes } = setup({ band: () => new Promise<PlaybackClip>(done => { made.push(done); }) });
    const rule = 'Rule: a sound being made can be stopped by what would stop it playing (docs/display-rules.md R1). Fix: toggle in src/webview/runtime/playback/playbackController.ts.';
    playback.toggle(A);
    changes.length = 0;
    playback.toggle(A);
    assert.equal(playback.waitingTrackId, null, rule);
    assert.equal(calls.at(-1), 'band none track-a', 'the … goes');
    assert.deepEqual(changes, ['playback']);
    assert.equal(made.length, 1, 'nothing is asked for again');
    made[0]({ url: 'blob:late', startSeconds: 2, durationSeconds: 8 });
    await settled();
    assert.equal(audios[0].paused, true, rule);
    // A press on another recording while one waits is that recording's.
    playback.toggle(A);
    playback.toggle(B);
    assert.equal(playback.waitingTrackId, B);
});

test('a sound that arrives while the frame is being moved plays over the stretch it was made for; the new stretch is asked for once, at the release', async () => {
    const asked: string[] = [];
    let held = false;
    const made: Array<() => void> = [];
    const options: { loop: LoopRegion; band: (idx: number, startNorm: number, endNorm: number) => Promise<PlaybackClip>; holds: () => boolean } = {
        loop: { start: 0.5, end: 0.8 },
        band: (_idx, startNorm, endNorm) => { asked.push(startNorm.toFixed(2)); const clip = { url: `blob:${asked.length}`, startSeconds: startNorm * 10, durationSeconds: (endNorm - startNorm) * 10 }; return new Promise(done => { made.push(() => done(clip)); }); },
        holds: () => held,
    };
    const { playback, audios, runFrame } = setup(options);
    const rule = 'Rule: the frame moved asks for its sound once, at the release (docs/display-rules.md R17). Fix: the clip\'s arrival in toggle, src/webview/runtime/playback/playbackController.ts.';
    playback.toggle(A);
    held = true;
    options.loop = { start: 0.4, end: 0.7 };
    made[0]();
    await settled();
    assert.deepEqual(asked, ['0.50'], rule);
    assert.equal(playback.playingTrackId(), A);
    options.loop = { start: 0.3, end: 0.6 };
    runFrame();
    assert.deepEqual(asked, ['0.50'], rule);
    held = false;
    runFrame();
    made[1]();
    await settled();
    assert.deepEqual(asked, ['0.50', '0.30'], rule);
    assert.equal(audios[0].src, 'blob:2');
});

test('past the end of a recording there is nothing to play: said of a place, and the frame moved there while it plays ends its sound', async () => {
    let made = 0;
    // The recording is the timeline's 5–15 s seen as 0.5–1.5: its end is at 1.5, its last start 50 ms before.
    const options = { loop: { start: 0.6, end: 0.8 }, offsetSeconds: 5, band: async (_idx: number, startNorm: number, endNorm: number) => { made += 1; return { url: `blob:${made}`, startSeconds: startNorm * 10, durationSeconds: (endNorm - startNorm) * 10 }; } };
    const { playback, runFrame } = setup(options);
    const rule = 'Rule: past a recording\'s end nothing sounds (docs/display-rules.md R1). Fix: soundsFrom in src/webview/runtime/playback/playbackController.ts.';
    assert.equal(playback.soundsFrom(A, 0.2), true, 'before its start it plays from its start');
    assert.equal(playback.soundsFrom(A, 1.49), true);
    assert.equal(playback.soundsFrom(A, 1.498), false, rule);
    assert.equal(playback.soundsFrom(A, 2), false, rule);
    assert.equal(playback.soundsFrom(A, 1.498, true), true, 'a click there has 20 ms to play');
    assert.equal(playback.soundsFrom(A, 1.5, true), false, rule);
    playback.toggle(A);
    await settled();
    assert.equal(playback.playingTrackId(), A);
    options.loop = { start: 1.6, end: 1.8 };
    runFrame();
    await settled();
    assert.equal(made, 1, rule);
    assert.equal(playback.playingTrackId(), null, rule);
});

test('where no cursor is seen a recording plays from its first second, another one too; the one paused goes on, a loop is played from its start', () => {
    const rule = 'Rule: from a list a recording is heard from its start (docs/display-rules.md R1). Fix: toggleFromStart in src/webview/runtime/playback/playbackController.ts.';
    // A recording that stands 1 s into the timeline starts there, not at the timeline's start.
    const moved = setup({ offsetSeconds: 1 });
    moved.cursor.norm = 0.97;
    const moves = moved.calls.length;
    moved.playback.toggleFromStart(A);
    assert.equal(moved.audios[0].currentTime, 0, rule);
    assert.ok(moved.calls.slice(moves).includes('cursor 0.10'), moved.calls.join(' | '));
    const options: { loop: LoopRegion | null } = { loop: null };
    const { playback, audios, cursor } = setup(options);
    cursor.norm = 0.97;
    playback.toggleFromStart(A);
    assert.deepEqual([playback.playingTrackId(), audios[0].currentTime], [A, 0], rule);
    audios[0].currentTime = 6;
    playback.toggleFromStart(B);
    assert.deepEqual([playback.playingTrackId(), audios[1].currentTime, audios[0].paused], [B, 0, true], rule);
    audios[1].currentTime = 4;
    playback.toggleFromStart(B);
    assert.equal(playback.playingTrackId(), null, 'pressed again it pauses');
    const paused = cursor.norm;
    playback.toggleFromStart(B);
    assert.equal(playback.playingTrackId(), B);
    assert.deepEqual([audios[1].currentTime, cursor.norm], [4, paused], `${rule} The one paused goes on where it was.`);
    options.loop = { start: 0.5, end: 0.8 };
    playback.toggleFromStart(A);
    assert.ok(Math.abs(audios[0].currentTime - 5) < 1e-6, `with a loop it plays the loop: ${audios[0].currentTime}`);
});

test('a press heard from the start plays from the first second wherever the recording was paused or stopped, a loop from its start; pressed while it sounds, or while its sound is made, it stops', async () => {
    const rule = 'Rule: the largest Δ is always heard from the recording\'s start (docs/display-rules.md R1). Fix: listenFromStart in src/webview/runtime/playback/playbackController.ts.';
    const options: { loop: LoopRegion | null } = { loop: null };
    const { playback, audios, cursor } = setup(options);
    // Paused at 9.3 s by the ordinary ▶, which goes on from there.
    playback.toggle(A);
    audios[0].currentTime = 9.3;
    playback.toggle(A);
    assert.ok(Math.abs(cursor.norm - 0.93) < 1e-9, String(cursor.norm));
    playback.listenFromStart(A);
    assert.deepEqual([playback.playingTrackId(), audios[0].currentTime, cursor.norm], [A, 0, 0], rule);
    audios[0].currentTime = 4;
    playback.listenFromStart(A);
    assert.equal(playback.playingTrackId(), null, `${rule} Pressed while it sounds it stops.`);
    playback.listenFromStart(A);
    assert.deepEqual([playback.playingTrackId(), audios[0].currentTime], [A, 0], rule);
    // Played to its end: from the start again. Another recording playing gives way.
    audios[0].paused = true;
    playback.stop(A);
    playback.listenFromStart(A);
    assert.deepEqual([playback.playingTrackId(), audios[0].currentTime], [A, 0], rule);
    playback.listenFromStart(B);
    assert.deepEqual([playback.playingTrackId(), audios[1].currentTime, audios[0].paused], [B, 0, true], rule);
    playback.toggle(B);
    options.loop = { start: 0.5, end: 0.8 };
    playback.listenFromStart(B);
    assert.ok(Math.abs(audios[1].currentTime - 5) < 1e-6, `with a loop, from its start: ${audios[1].currentTime}`);
    // Through a band, whose stretch the backend makes first.
    const asked: number[] = [];
    const band = setup({ band: async (_idx, startNorm) => { asked.push(startNorm); return { url: 'blob:band', startSeconds: startNorm * 10, durationSeconds: 10 - startNorm * 10 }; } });
    band.cursor.norm = 0.93;
    band.playback.listenFromStart(A);
    assert.equal(band.playback.waitingTrackId, A);
    band.playback.listenFromStart(A);
    assert.equal(band.playback.waitingTrackId, null, `${rule} Pressed while its sound is made, the press is taken back.`);
    band.playback.listenFromStart(A);
    await Promise.resolve();
    await Promise.resolve();
    assert.equal(band.playback.playingTrackId(), A);
    assert.deepEqual(asked, [0, 0], rule);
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

const settle = async (): Promise<void> => { for (let turn = 0; turn < 4; turn++) await Promise.resolve(); };
const GOES_ON = 'Rule: the region or the band switched while it plays, the sound goes on from the same place (docs/display-rules.md R1). Fix: src/webview/runtime/playback/playbackController.ts heardChanged';

test('switched off and on while it plays, a band leaves the recording going from the same place, and its sound is asked for before what plays stops', async () => {
    const asked: number[] = [], through = { on: true };
    let answer: ((clip: PlaybackClip) => void) | null = null;
    const { playback, audios, runFrame, cursor } = setup({ band: (_idx, start) => {
        if (!through.on) return null;
        asked.push(start);
        return new Promise(resolve => { answer = resolve; });
    } });
    const come = async (startSeconds: number): Promise<void> => { answer?.({ url: `blob:${startSeconds}`, startSeconds, durationSeconds: 10 - startSeconds }); await settle(); };
    playback.toggle(A);
    await come(2);
    audios[0].currentTime = 1.5;
    through.on = false;
    playback.heardChanged();
    assert.deepEqual([audios[0].src, audios[0].currentTime, audios[0].paused], ['recording.wav', 3.5, false], GOES_ON);
    audios[0].currentTime = 4;
    through.on = true;
    playback.heardChanged();
    assert.deepEqual([audios[0].src, audios[0].paused, playback.waitingTrackId], ['recording.wav', false, A], `${GOES_ON}: the old sound plays on while the new one is made`);
    audios[0].currentTime = 4.5;
    runFrame();
    await come(4);
    assert.deepEqual([audios[0].src, audios[0].currentTime.toFixed(3), playback.playingTrackId()], ['blob:4', '0.500', A], GOES_ON);
    assert.deepEqual(asked, [0.2, 0.4]);
    // The start is still where the person put it.
    playback.stop(A);
    assert.equal(cursor.norm, 0.2);
});

test('switched on while it plays outside it, a region is played from its start; inside it, nothing is heard to change', () => {
    const options = { loop: null as LoopRegion | null };
    const { playback, audios } = setup(options);
    playback.toggle(A);
    audios[0].currentTime = 6;
    options.loop = { start: 0.5, end: 0.8 };
    playback.heardChanged();
    assert.equal(audios[0].currentTime, 6);
    audios[0].currentTime = 9;
    playback.heardChanged();
    assert.deepEqual([audios[0].currentTime, playback.playingTrackId()], [5, A], GOES_ON);
});

test('a region switched off under a band: its clip goes round until the longer one is here, then plays on past the region', async () => {
    const options = { loop: { start: 0.2, end: 0.4 } as LoopRegion | null, band: async (_idx: number, start: number, end: number): Promise<PlaybackClip> => ({ url: `blob:${start}-${end}`, startSeconds: start * 10, durationSeconds: (end - start) * 10 }) };
    const { playback, audios, runFrame } = setup(options);
    playback.toggle(A);
    await settle();
    audios[0].currentTime = 1;
    options.loop = null;
    playback.heardChanged();
    runFrame();
    assert.equal(playback.playingTrackId(), A, 'the clip of the old stretch is not stopped by the loop gone');
    await settle();
    assert.deepEqual([audios[0].src, audios[0].currentTime.toFixed(3), audios[0].paused], ['blob:0.2-1', '1.000', false], GOES_ON);
});

test('a region switched off under a band whose clip begins its round again before the longer one is here: it goes on from there', async () => {
    let answer: (() => void) | null = null;
    const options = { loop: { start: 0.2, end: 0.4 } as LoopRegion | null, band: (_idx: number, start: number, end: number): Promise<PlaybackClip> => new Promise(resolve => { answer = () => { resolve({ url: `blob:${start}-${end}`, startSeconds: start * 10, durationSeconds: (end - start) * 10 }); }; }) };
    const { playback, audios, runFrame } = setup(options);
    const come = async (): Promise<void> => { answer?.(); await settle(); };
    playback.toggle(A);
    await come();
    audios[0].currentTime = 1.8;
    options.loop = null;
    playback.heardChanged();
    audios[0].currentTime = 2.01;
    runFrame();
    assert.equal(audios[0].currentTime, 0);
    audios[0].currentTime = 0.25;
    await come();
    assert.deepEqual([audios[0].src, audios[0].currentTime.toFixed(3), audios[0].paused], ['blob:0.2-1', '0.250', false], GOES_ON);
});

test('switched off and on within the fade between the two sounds, what plays sounds on until the band\'s is here', async () => {
    const { playback, audios, fader } = setup({ band: async (_idx, start) => ({ url: 'blob:band', startSeconds: start * 10, durationSeconds: 8 }) });
    playback.toggle(A);
    await settle();
    audios[0].currentTime = 1;
    // A fade that takes its time; turned up again it is taken back.
    let fading = false;
    fader.pauseSmoothly = () => { fading = true; };
    fader.isPausing = () => fading;
    fader.fadeTo = (_el, value) => { if (value === 1) fading = false; };
    playback.heardChanged();
    await settle();
    assert.equal(fading, true, 'the new sound is here: what plays fades out for it');
    playback.heardChanged();
    assert.deepEqual([fading, audios[0].paused, playback.playingTrackId()], [false, false, A], GOES_ON);
});

test('▶ pressed, or the sound failing, while a switched band is made: it pauses, or stops and says why', async () => {
    const through = { on: false };
    const { playback, audios, calls } = setup({ band: () => through.on ? Promise.reject(new Error('no backend')) : null });
    playback.toggle(A);
    through.on = true;
    playback.heardChanged();
    playback.toggle(A);
    await settle();
    assert.deepEqual([audios[0].paused, playback.waitingTrackId, calls.some(call => call.startsWith('band failed'))], [true, null, false]);
    through.on = false;
    playback.toggle(A);
    through.on = true;
    playback.heardChanged();
    await settle();
    assert.deepEqual([playback.playingTrackId(), calls.includes('band failed track-a no backend')], [null, true]);
    // Nothing plays: a switch starts nothing.
    playback.heardChanged();
    assert.equal(playback.waitingTrackId, null);
});

test('a band switched off just before a loop\'s end, which is the recording\'s: the loop goes on from its start', async () => {
    const through = { on: true };
    const { playback, audios, fader } = setup({ loop: { start: 0.5, end: 1 }, band: () => (through.on ? Promise.resolve({ url: 'blob:band', startSeconds: 5, durationSeconds: 5 }) : null) });
    playback.attachAudio(audios[0] as unknown as HTMLAudioElement, A);
    playback.toggle(A);
    await settle();
    let faded: (() => void) | undefined, seconds: number | undefined;
    fader.pauseSmoothly = (_el, after, given) => { faded = after; seconds = given; };
    audios[0].currentTime = 4.95;
    through.on = false;
    playback.heardChanged();
    assert.ok(seconds !== undefined && seconds <= 0.051, `the fade ends with the sound: ${seconds} s`);
    // The element reaches its end before the fade is over.
    audios[0].currentTime = 5;
    audios[0].ended = true;
    audios[0].paused = true;
    audios[0].emit('pause');
    audios[0].emit('ended');
    audios[0].ended = false;
    faded?.();
    assert.deepEqual([audios[0].src, audios[0].currentTime, playback.playingTrackId()], ['recording.wav', 5, A], GOES_ON);
});

test('the sound as it was, played on while its band is made and put in its place, is not the one asked for: it is heard from the switch on (#1559)', async () => {
    const rule = 'Rule: a recording counts as heard from when its sound begins, not from the press (docs/display-rules/R01.md). Fix: isHeard in src/webview/runtime/playback/playbackController.ts';
    let on = false, resolve: (clip: PlaybackClip) => void = () => undefined, faded: () => void = () => undefined;
    const { playback, audios, fader } = setup({ band: () => (on ? new Promise<PlaybackClip>(done => { resolve = done; }) : null) });
    Object.assign(audios[0], { readyState: 4 });
    playback.toggle(A);
    assert.equal(playback.isHeard(), true);
    on = true;
    playback.heardChanged();
    assert.deepEqual([playback.isRunning(), playback.isHeard()], [true, false], `its band is being made. ${rule}`);
    fader.pauseSmoothly = (el, after) => { faded = () => { el.pause(); after?.(); }; };
    resolve({ url: 'blob:band', startSeconds: 2, durationSeconds: 8 });
    await settled();
    assert.deepEqual([playback.isRunning(), playback.isHeard()], [true, false], `the sound before fades out. ${rule}`);
    faded();
    await settled();
    assert.deepEqual([audios[0].src, playback.isHeard()], ['blob:band', true]);
});
