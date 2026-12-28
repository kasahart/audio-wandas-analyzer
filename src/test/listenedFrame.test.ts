import assert from 'node:assert/strict';
import test from 'node:test';
import { createListenBand } from '../webview/runtime/playback/listenBand';
import { createListenedFrame } from '../webview/runtime/tracks/listenedFrame';
import type { LoopRegion, TrackId } from '../webview/runtime/common/types';

const TRACK = 'track' as TrackId;

function mount(options: { hidden?: boolean; tile?: boolean } = {}) {
    let loop: LoopRegion | null = { start: 0.2, end: 0.4 };
    let sounding: TrackId | null = null;
    let timer: { run: () => void; ms: number } | null = null;
    const started: TrackId[] = [];
    const record = { active: true, runtime: { hidden: options.hidden === true } };
    const band = createListenBand({
        audio: { clear: () => undefined },
        changing: next => frame.bandChanging(next),
        // A new band stops what plays, as the player does.
        changed: () => { sounding = null; },
    });
    const frame = createListenedFrame({
        window: { setTimeout: (run, ms) => { timer = { run, ms }; return 1; }, clearTimeout: () => { timer = null; } },
        band,
        playback: { soundsFrom: () => true, toggle: id => { started.push(id); sounding = id; } },
        trackStore: { get: () => record, require: () => record } as never,
        loop: () => loop,
        heardLoop: () => loop,
        setLoop: next => { loop = next; },
        sounding: () => sounding,
        tileSounds: () => options.tile === true,
        viewSpan: () => 1,
        shownLane: () => undefined,
        topFrequency: () => 8000,
        movedOn: () => undefined,
        redraw: () => undefined,
    });
    return {
        frame, band, started,
        loop: () => loop,
        plays: (id: TrackId | null) => { sounding = id; },
        wait: () => timer?.ms ?? null,
        rest: () => { const run = timer?.run; timer = null; run?.(); },
    };
}

test('what sounded through the frame sounds on through the one put in its place, asked for once', () => {
    const { frame, band, started, plays, loop } = mount();
    plays(TRACK);
    frame.placed({ start: 0.5, end: 0.6 }, [500, 1500]);
    assert.deepEqual(loop(), { start: 0.5, end: 0.6 });
    assert.deepEqual(band.now(), { low: 500, high: 1500 });
    assert.deepEqual(started, [TRACK]);
    assert.equal(frame.moving(), false);
});

test('nothing starts by itself: not when nothing sounded, the track is hidden, or a tile sounds', () => {
    for (const { options, sounds } of [{ options: {}, sounds: null }, { options: { hidden: true }, sounds: TRACK }, { options: { tile: true }, sounds: TRACK }]) {
        const { frame, started, plays } = mount(options);
        plays(sounds);
        frame.placed(null, [500, 1500]);
        assert.deepEqual(started, []);
    }
});

test('a run of arrow keys is one move: its sound comes back when the keys rest', () => {
    const { frame, band, started, plays, rest, wait } = mount();
    band.set({ low: 1000, high: 2000 });
    plays(TRACK);
    assert.equal(frame.key('ArrowUp', 'whole'), true);
    assert.equal(frame.key('ArrowUp', 'whole'), true);
    assert.equal(frame.moving(), true);
    assert.equal(frame.dragged(), false);
    const lost = wait();
    frame.keyReleased();
    assert.ok(wait()! < lost!, 'a key let go is waited for less than one whose release is not seen');
    assert.deepEqual(started, []);
    rest();
    assert.deepEqual(started, [TRACK]);
    assert.equal(frame.moving(), false);
});

test('a key let go without a run begins none', () => {
    const { frame, wait } = mount();
    frame.keyReleased();
    assert.equal(wait(), null);
    assert.equal(frame.moving(), false);
});

test('the frame taken away leaves no loop, no band and no sound', () => {
    const { frame, band, loop, started, plays } = mount();
    band.set({ low: 1000, high: 2000 });
    plays(TRACK);
    frame.clear();
    assert.equal(loop(), null);
    assert.equal(band.now(), null);
    assert.deepEqual(started, []);
});
