import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import type { ComparisonTrackState } from '../webview/runtime/common/types';
import { createTrackSounds } from '../webview/runtime/tracks/trackSounds';
import { TrackStore } from '../webview/runtime/tracks/trackStore';

const recording = (filePath: string): ComparisonTrackState => ({ filePath, fileName: filePath.slice(1), durationSeconds: 10, sampleRateHz: 8000, channels: [] }) as unknown as ComparisonTrackState;

/** Two tracks with their ▶, ■ and <audio>; the second starts 10 s after the first. */
function mount() {
    const results = [recording('/a.wav'), recording('/b.wav')];
    const store = new TrackStore(results, () => ({ offsetSeconds: 0, hidden: false }));
    const [a, b] = store.activeIds();
    store.require(b).runtime.offsetSeconds = 10;
    const buttons = [a, b].map(id => `<button data-action="toggle-playback" data-track-id="${id}"></button><button data-action="stop-playback" data-track-id="${id}"></button>`).join('');
    const audios = '<audio id="track-audio-0" src="a.wav"></audio><audio id="track-audio-1" src="b.wav"></audio>';
    const { window } = new JSDOM(`<!doctype html><body><span id="playback-display"></span>${buttons}<div id="audio-host">${audios}</div></body>`);
    const document = window.document, calls: string[] = [];
    const playing = new WeakSet<Element>();
    Object.defineProperty(window.HTMLMediaElement.prototype, 'paused', { get(this: Element) { return !playing.has(this); } });
    window.HTMLMediaElement.prototype.play = function () { playing.add(this); this.dispatchEvent(new window.Event('play')); return Promise.resolve(); };
    window.HTMLMediaElement.prototype.pause = function () { if (playing.delete(this)) this.dispatchEvent(new window.Event('pause')); };
    const page = { region: null as { start: number; end: number } | null, tile: null as string | null, tileAt: null as number | null, tileHeard: false, frame: (): void => undefined };
    const sounds = createTrackSounds({
        document, strings: getStrings('en'), trackStore: store, bandAudio: { clip: () => Promise.reject(new Error('not asked')) },
        resultAt: index => results[index], loopRegion: () => null, cursorNorm: () => 0, moveCursor: () => undefined, centerOn: () => false,
        invalidateSpectrumRequests: () => undefined, scheduleRender: () => undefined, refreshSpectrum: () => undefined,
        requestAnimationFrame: callback => { page.frame = callback; return 1; }, cancelAnimationFrame: () => undefined,
        band: () => ({ heard: () => null, heardOn: () => null, sounding: () => undefined }), region: () => page.region,
        tile: () => ({ playing: () => page.tile, soundingAt: () => page.tileAt, placeAt: () => page.tileAt, isHeard: () => page.tileHeard, stopSound() { if (page.tile) calls.push('tile stops'); page.tile = null; } }),
        offsetOf: path => (path === '/b.wav' ? 10 : 0), say: text => { calls.push(text); }, failed: text => { calls.push(text); }, syncBar: () => undefined, fileChanged: () => { calls.push('file'); },
    });
    sounds.attach();
    sounds.syncButtons();
    const button = (action: string, id: string) => document.querySelector<HTMLButtonElement>(`[data-action="${action}"][data-track-id="${id}"]`)!;
    return { document, store, a, b, sounds, page, calls, audios, play: (id: string) => button('toggle-playback', id), stop: (id: string) => button('stop-playback', id) };
}

test('the track that plays shows it on its own buttons and to the folder\'s table, and stops a tile\'s sound', () => {
    const { sounds, a, b, page, calls, play, stop } = mount();
    assert.deepEqual([play(a).textContent, stop(a).disabled], ['▶', true]);
    page.tile = '/tile.wav';
    sounds.syncFile();
    assert.equal(sounds.soundingFile(), '/tile.wav');
    calls.length = 0;
    sounds.player.toggle(a);
    assert.deepEqual([play(a).textContent, stop(a).disabled, play(b).textContent, stop(b).disabled], ['⏸', false, '▶', true]);
    assert.deepEqual([sounds.playingFile(), sounds.soundingFile(), sounds.sounding()], ['/a.wav', '/a.wav', a]);
    assert.deepEqual(calls, ['tile stops', 'file']);
    sounds.player.stop(a);
    assert.deepEqual([play(a).textContent, stop(a).disabled, sounds.sounding()], ['▶', true, null]);
});

test('the position written is of what sounds: a tile\'s while one plays, and a paused track\'s again after it', () => {
    const { document, sounds, a, page } = mount();
    const position = (): string => document.getElementById('playback-display')!.textContent ?? '';
    sounds.player.toggle(a);
    document.querySelector<HTMLAudioElement>('#track-audio-0')!.currentTime = 1.5;
    page.frame();
    assert.equal(position(), '▶ 0:01.50');
    sounds.player.toggle(a);
    page.tile = '/tile.wav';
    sounds.syncFile();
    assert.equal(position(), '', 'the tile\'s sound is on its way: no position, least of all the track\'s');
    page.tileAt = 0.25;
    sounds.showTime();
    assert.equal(position(), '▶ 0:00.25');
    page.tile = null;
    sounds.syncFile();
    assert.equal(position(), '▶ 0:01.50');
});

test('a track heard in place of another, or of a tile, goes on at the time they share, their offsets counted', () => {
    const rule = 'Rule: a role pressed while another recording sounds goes on at the time as aligned in the figure (docs/display-rules.md R1). Fix: src/webview/runtime/tracks/trackSounds.ts sharedTime / playInstead';
    const { document, store, sounds, a, b, page, calls } = mount();
    const audio = (index: number) => document.querySelector<HTMLAudioElement>(`#track-audio-${index}`)!;
    store.require(b).runtime.offsetSeconds = 3;
    assert.equal(sounds.sharedTime(), null);
    sounds.player.toggle(a);
    audio(0).currentTime = 5;
    assert.ok(Math.abs(sounds.sharedTime()! - 5) < 1e-9);
    sounds.playInstead(b, sounds.sharedTime()!);
    assert.ok(Math.abs(audio(1).currentTime - 2) < 1e-9, rule);
    assert.deepEqual([audio(0).paused, sounds.sounding()], [true, b]);
    calls.length = 0;
    // Past the end of the first: it has no sound there.
    audio(1).currentTime = 8;
    sounds.playInstead(a, sounds.sharedTime()!);
    assert.equal(audio(0).currentTime, 0);
    assert.ok(calls.includes('a.wav has no sound at this time: played from the start'), rule);
    // A tile of the moved recording (10 s, as the page says) sounds: the shared time counts it.
    sounds.player.stop(a);
    Object.assign(page, { tile: '/b.wav', tileAt: 0.5 });
    assert.equal(sounds.sharedTime(), 10.5);
    sounds.playInstead(b, 10.5);
    assert.ok(Math.abs(audio(1).currentTime - 7.5) < 1e-9, rule);
    assert.equal(page.tile, null);
});

test('a recording none of which is in the region plays nothing, and the page says why', () => {
    const { sounds, a, b, page, calls } = mount();
    page.region = { start: 12, end: 13 };
    calls.length = 0;
    sounds.player.toggle(a);
    assert.equal(sounds.sounding(), null);
    assert.equal(calls.length, 1);
    assert.match(calls[0], /a\.wav/);
    sounds.player.toggle(b);
    assert.equal(sounds.sounding(), b, 'the second is there: it starts 10 s in');
});

test('a time of a file is a place on the tracks\' shared time', () => {
    const { sounds } = mount();
    assert.equal(sounds.globalNorm(0, 5), 0.25);
    assert.equal(sounds.globalNorm(1, 5), 0.75);
    assert.equal(sounds.globalNorm(7, 5), null);
});

test('a track taken off, or gone from new results, is quiet; in another order the elements are made again', () => {
    const { document, store, sounds, a, b, audios } = mount();
    sounds.player.toggle(a);
    sounds.release(a, 0);
    assert.equal(sounds.sounding(), null);
    assert.equal(document.getElementById('track-audio-0'), null);
    sounds.player.toggle(b);
    sounds.letGoneStop();
    assert.equal(sounds.sounding(), b, 'still there: it plays on');
    store.remove(b);
    sounds.letGoneStop();
    assert.equal(sounds.sounding(), null);
    const before = document.getElementById('track-audio-1');
    sounds.replaceAll(() => audios);
    assert.notEqual(document.getElementById('track-audio-1'), before);
    assert.equal(document.querySelectorAll('#audio-host audio').length, 2);
});

test('what sounds has begun once its audio is there: a track that runs while it is read has not, nor a tile on its way to a time asked for (#1559)', () => {
    const rule = 'Rule: a recording counts as heard from when its sound begins, not from the press (docs/display-rules/R01.md). Fix: src/webview/runtime/tracks/trackSounds.ts begun';
    const { document, sounds, a, page } = mount();
    sounds.player.toggle(a);
    assert.equal(sounds.begun(), false, rule);
    Object.defineProperty(document.getElementById('track-audio-0'), 'readyState', { value: 4, configurable: true });
    assert.equal(sounds.begun(), true);
    Object.assign(page, { tile: '/b.wav', tileAt: 2.5 });
    assert.equal(sounds.begun(), false, rule);
    page.tileHeard = true;
    assert.equal(sounds.begun(), true);
});
