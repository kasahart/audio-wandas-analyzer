import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { createComparisonState } from '../webview/state/comparison';
import { createBottomBar, type BottomBarDeps } from '../webview/runtime/playback/bottomBar';
import type { LoopRegion, TrackId } from '../webview/runtime/common/types';

const strings = getStrings('en');

/** Two recordings as tracks, /a.wav and /b.wav, 10 s long; every part notes what it is asked. */
function mount(options: { stop?: string; touchPlays?: boolean; hidden?: string[]; tilePlaying?: string } = {}) {
    const calls: string[] = [];
    const page = { loop: null as LoopRegion | null, sounding: null as TrackId | null, chosen: null as string | null, tile: options.tilePlaying ?? null };
    const tracks = ['a', 'b'].map(name => ({ id: name as unknown as TrackId, result: { filePath: `/${name}.wav` }, runtime: { hidden: options.hidden?.includes(name) === true } }));
    const comparison = createComparisonState();
    const layout = { touchPlays: options.touchPlays === true, setTouchPlays(next: boolean) { layout.touchPlays = next; } };
    let band: ReturnType<BottomBarDeps['band']['now']> = null;
    const bar = createBottomBar({
        document: new JSDOM('<!doctype html><body></body>').window.document, strings, layout, comparison,
        say: text => { calls.push(`said ${text}`); },
        arrangement: () => options.stop ?? 'tracks',
        playback: { trackId: null, waitingTrackId: null, follow: false, isActive: () => false, toggle: id => { calls.push(`toggle ${String(id)}`); }, stop: () => undefined },
        band: { now: () => band, set: next => { band = next; }, making: () => false },
        tracks: { displayOrder: tracks.map(track => track.id), require: id => tracks.find(track => track.id === id)!, activeIds: () => tracks.map(track => track.id), globalSpan: () => ({ startSec: 0, spanSec: 10 }) },
        recordOf: filePath => tracks.find(track => track.result.filePath === filePath),
        entry: { isListed: () => true, roleNames: () => ['Base'], fileTitle: filePath => filePath.slice(1), playTarget: () => '/b.wav', playPicked: () => false, pickedLine: () => null, pickHidden: () => false, setTrackRole: (filePath, slot) => { calls.push(`role ${slot} ${filePath}`); } },
        compare: () => ({ hasRegion: () => false, playTarget: () => '/a.wav#ch1', play: line => { calls.push(`compare plays ${line ?? 'its own'}`); return true; } }),
        tiles: { playing: () => page.tile, stopSound: () => { calls.push('tile stopped'); page.tile = null; }, chains: () => true, setChain: () => undefined, playSlot: slot => { calls.push(`tile of role ${slot}`); } },
        playingPath: () => null, sounding: () => page.sounding, eventHeard: () => null,
        chosen: () => page.chosen, choose: filePath => { calls.push(`chose ${filePath}`); }, showTrack: filePath => { calls.push(`shown ${filePath}`); },
        loop: () => page.loop, endLoop: () => { page.loop = null; calls.push('loop ended'); }, toggleFollow: () => { calls.push('follow'); },
        topFrequency: () => 8000, redraw: () => undefined,
    });
    return { bar, calls, page, comparison, band: () => band };
}

test('▶ stops what sounds; else it plays what the arrangement on screen has at hand, and the bar names its file, also for one channel', () => {
    const first = mount({ hidden: ['a'] });
    assert.equal(first.bar.state().at, 'b.wav');
    first.bar.act({ kind: 'play' });
    assert.deepEqual(first.calls, ['toggle b']);
    first.page.sounding = 'a' as unknown as TrackId;
    first.bar.act({ kind: 'play' });
    assert.deepEqual(first.calls, ['toggle b', 'toggle a']);
    const compare = mount({ stop: 'compare' });
    assert.equal(compare.bar.state().at, 'a.wav');
    compare.bar.act({ kind: 'play' });
    assert.deepEqual(compare.calls, ['compare plays its own']);
    const tiles = mount({ stop: 'tiles', tilePlaying: '/a.wav' });
    tiles.bar.act({ kind: 'play' });
    tiles.bar.act({ kind: 'play' });
    assert.deepEqual(tiles.calls, ['tile stopped', `said ${strings.playBarNothing}`]);
});

test('a role with a recording is gone to, and heard where a press plays; one without is given to the recording chosen', () => {
    for (const { options, wanted } of [
        { options: {}, wanted: ['chose /b.wav'] },
        { options: { touchPlays: true }, wanted: ['chose /b.wav', 'toggle b'] },
        { options: { touchPlays: true, stop: 'compare' }, wanted: ['chose /b.wav', 'compare plays /b.wav'] },
        { options: { touchPlays: true, stop: 'tiles' }, wanted: ['tile of role 1'] },
    ]) {
        const { bar, calls, comparison } = mount(options);
        comparison.setSlots([null, '/b.wav', null, null]);
        bar.act({ kind: 'role', slot: 1 });
        assert.deepEqual(calls, wanted);
    }
    const { bar, calls, page } = mount();
    bar.act({ kind: 'role', slot: 2 });
    page.chosen = '/a.wav';
    bar.act({ kind: 'role', slot: 2 });
    assert.deepEqual(calls, [`said ${strings.roleBarNoChosen}`, 'role 2 /a.wav', 'shown /a.wav']);
});

test('a region and a band typed are kept within the recordings; one wholly outside is refused in words', () => {
    const { bar, calls, comparison, band } = mount();
    bar.act({ kind: 'stretch', of: 'region', ends: { from: 2, to: 30 } });
    bar.act({ kind: 'stretch', of: 'band', ends: { from: 1000, to: 20000 } });
    assert.deepEqual(comparison.region(), { start: 2, end: 10 });
    assert.deepEqual(band(), { low: 1000, high: 8000 });
    assert.deepEqual(calls, []);
    bar.act({ kind: 'stretch', of: 'region', ends: { from: 10, to: 12 } });
    bar.act({ kind: 'stretch', of: 'band', ends: { from: 9000, to: 9500 } });
    assert.equal(calls.length, 2);
    assert.deepEqual(comparison.region(), { start: 2, end: 10 });
    assert.deepEqual(band(), { low: 1000, high: 8000 });
});

test('the loop is not chosen where nothing loops: among the tiles and in Compare the bar says why', () => {
    for (const [stop, words] of [['tiles', strings.playModeTiles], ['compare', strings.playModeCompare]] as const) {
        const { bar, calls } = mount({ stop });
        bar.act({ kind: 'mode', mode: 'repeat' });
        assert.deepEqual(calls, [`said ${words}`]);
    }
    const { bar, calls, page } = mount();
    bar.act({ kind: 'mode', mode: 'repeat' });
    page.loop = { start: 0.1, end: 0.2 };
    bar.act({ kind: 'mode', mode: 'through' });
    assert.deepEqual(calls, [`said ${strings.playModeNoLoop}`, 'loop ended']);
});
