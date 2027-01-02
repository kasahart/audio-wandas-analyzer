import assert from 'node:assert/strict';
import test from 'node:test';
import { createPressedPlay, type PressedPlayDeps } from '../webview/runtime/tracks/pressedPlay';

type Heard = { path: string; start: number; end: number };

/** One track, /a.wav, 2 s into the shared 10 s; /b.wav is none. */
function mount(withTiles = true) {
    const calls: string[] = [];
    const page = { sounds: null as string | null, heard: null as Heard | null, band: null as { low: number; high: number; without?: boolean } | null, tableOpen: false, tiles: false, tile: null as string | null, hidden: false };
    const say = (what: string) => (id: unknown) => { calls.push(`${what} ${String(id)}`); };
    const play = createPressedPlay({
        sounds: { player: { waitingTrackId: null, playingTrackId: () => (page.sounds ? 'one' : null), toggle: say('toggle'), toggleFromStart: say('start'), listenFromStart: say('listen'), stop: say('stop') }, playingFile: () => page.sounds, globalNorm: (_index: number, seconds: number) => seconds / 10, playInstead: (id: string, at: number) => { calls.push(`instead ${id} ${at}`); } },
        tracks: { ofFile: (path: string) => (path === '/a.wav' ? { id: 'one', runtime: { hidden: page.hidden } } : undefined), indexOf: () => 0, offsets: () => new Map([['/a.wav', 2]]) },
        region: { event: () => page.heard, show: () => { calls.push('region'); }, hear: (event: Heard, at: { start: number; end: number }) => { calls.push(`hear ${at.start}-${at.end}`); } },
        band: { heard: () => page.band, setRead: (band: { low: number }, of: readonly string[]) => { calls.push(`band ${band.low}${of.length ? ` of ${of.join()}` : ''}`); } },
        tableOpen: () => page.tableOpen, redraw: () => undefined,
        tiles: () => (withTiles ? { shown: page.tiles, playing: () => page.tile, play: say('tile'), stopSound: () => { calls.push('tile stops'); }, playPicture: (path: string, at?: number) => { calls.push(`picture ${path}${at === undefined ? '' : ` at ${at}`}`); } } : undefined),
    } as unknown as PressedPlayDeps);
    return { play, page, calls };
}

test('a line plays its file; an event of it is heard over its own stretch, on the tracks\' time', () => {
    const { play, page, calls } = mount();
    play.line('/a.wav', null);
    assert.deepEqual(calls.splice(0), ['toggle one']);
    play.line('/a.wav', { start: 5, end: 6 });
    assert.deepEqual(calls.splice(0), ['region', 'hear 0.3-0.4', 'toggle one']);
    page.sounds = '/a.wav';
    page.heard = { path: '/a.wav', start: 5, end: 6 };
    play.line('/a.wav', { start: 5, end: 6 });
    assert.deepEqual(calls.splice(0), ['toggle one'], 'the same event again stops');
    play.line('/a.wav', { start: 7, end: 8 });
    assert.deepEqual(calls.splice(0), ['stop one', 'region', 'hear 0.5-0.6', 'toggle one'], 'another is played instead');
    page.hidden = true;
    play.line('/a.wav', null);
    play.line('/b.wav', null);
    assert.deepEqual(calls, []);
});

test('a line heard in place of another goes on from its time, out of an event of the other; the one that sounds stops', () => {
    const { play, page, calls } = mount();
    page.sounds = '/b.wav';
    page.heard = { path: '/b.wav', start: 5, end: 6 };
    play.line('/a.wav', null, false, 4);
    assert.deepEqual(calls.splice(0), ['region', 'instead one 4']);
    page.sounds = '/a.wav';
    play.line('/a.wav', null, false, 4);
    assert.deepEqual(calls, ['toggle one']);
});

test('a line through a band sets it, unless it plays through that band already', () => {
    const { play, page, calls } = mount();
    play.lineThrough('/a.wav', { low: 100, high: 200 }, true, ['/a.wav#ch1', '/b.wav']);
    assert.deepEqual(calls.splice(0), ['band 100 of /a.wav,/b.wav', 'listen one']);
    page.sounds = '/a.wav';
    page.band = { low: 100, high: 200 };
    play.lineThrough('/a.wav', { low: 100, high: 200 });
    assert.deepEqual(calls.splice(0), ['toggle one']);
    page.band = { low: 100, high: 200, without: true };
    play.lineThrough('/a.wav', { low: 100, high: 200 });
    assert.deepEqual(calls, ['band 100', 'toggle one'], 'everything but the band sounds: the press asks for the band alone');
});

test('a recording of the table plays as its track, by its tile in the tiles, and by its picture where it is no track', () => {
    const { play, page, calls } = mount();
    play.listed('/a.wav');
    page.tableOpen = true;
    play.listed('/a.wav');
    play.listed('/b.wav');
    assert.deepEqual(calls.splice(0), ['toggle one', 'start one', 'picture /b.wav']);
    page.tile = '/a.wav';
    play.listed('/a.wav');
    assert.deepEqual(calls.splice(0), ['tile stops'], 'its picture sounds: its ■ starts nothing');
    page.tiles = true;
    page.tile = null;
    play.listed('/a.wav');
    page.sounds = '/a.wav';
    play.listed('/a.wav');
    assert.deepEqual(calls.splice(0), ['tile /a.wav', 'stop one'], 'a track sounding from before the tiles stops');
    const web = mount(false);
    web.play.listed('/b.wav');
    assert.deepEqual(web.calls, []);
});

test('the recording heard for a median is played as its own track, or only listened to where it is none or the tiles show; again it stops (#1561)', () => {
    const rule = 'Rule: what is heard for a median is made no track and changes nothing on show (see docs/display-rules/R01.md). Fix: src/webview/runtime/tracks/pressedPlay.ts near, lineThrough';
    const { play, page, calls } = mount();
    play.near('/a.wav', null);
    play.near('/a.wav', 4);
    play.near('/b.wav', null);
    play.near('/b.wav', 4);
    assert.deepEqual(calls.splice(0), ['toggle one', 'instead one 4', 'picture /b.wav', 'picture /b.wav at 4'], rule);
    page.tiles = true;
    play.near('/a.wav', 4);
    assert.deepEqual(calls.splice(0), ['picture /a.wav at 2'], rule + ' (from the same time: its offset taken off)');
    page.tile = '/b.wav';
    play.near('/b.wav', null);
    assert.deepEqual(calls.splice(0), ['tile stops'], rule);
    // Through the band of a difference: what it sounds as now stops, and it starts through the band.
    Object.assign(page, { tiles: false, tile: null });
    play.lineThrough('/b.wav', { low: 100, high: 200 }, true);
    assert.deepEqual(calls.splice(0), ['tile stops', 'band 100', 'picture /b.wav'], rule);
    Object.assign(page, { sounds: '/b.wav', tile: '/b.wav', band: { low: 100, high: 200 } });
    play.lineThrough('/b.wav', { low: 100, high: 200 }, true);
    assert.deepEqual(calls, ['tile stops'], rule);
});
