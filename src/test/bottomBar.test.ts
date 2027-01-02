import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { createComparisonState } from '../webview/state/comparison';
import { createAtHand } from '../webview/runtime/playback/atHand';
import { createBottomBar } from '../webview/runtime/playback/bottomBar';
import { createListenBand } from '../webview/runtime/playback/listenBand';
import type { Nearest } from '../webview/runtime/common/nearest';
import type { LoopRegion, TrackId } from '../webview/runtime/common/types';
import { lineKeys } from './helpers/lineKeys';

const strings = getStrings('en');

/** Two recordings as tracks, /a.wav and /b.wav, 10 s long; every part notes what it is asked. */
function mount(options: { stop?: string; touchPlays?: boolean; hidden?: string[]; tilePlaying?: string } = {}) {
    const calls: string[] = [];
    const page = { loop: null as LoopRegion | null, sounding: null as TrackId | null, chosen: null as string | null, tile: options.tilePlaying ?? null, path: null as string | null, at: null as number | null, median: null as { name: string; chosen: boolean } | null, near: { state: 'ready', file: '/a.wav', name: 'a.wav' } as Nearest };
    const tracks = ['a', 'b'].map(name => ({ id: name as unknown as TrackId, result: { filePath: `/${name}.wav` }, runtime: { hidden: options.hidden?.includes(name) === true } }));
    const comparison = createComparisonState();
    const layout = { touchPlays: options.touchPlays === true, setTouchPlays(next: boolean) { layout.touchPlays = next; } };
    const band = createListenBand({ audio: { clear: () => undefined }, changing: () => undefined, changed: () => undefined });
    let through = true;
    const bar = createBottomBar({
        document: new JSDOM('<!doctype html><body></body>').window.document, strings, layout, comparison,
        say: text => { calls.push(`said ${text}`); },
        arrangement: () => options.stop ?? 'tracks',
        playback: { trackId: null, waitingTrackId: null, follow: false, isActive: () => false, toggle: id => { calls.push(`toggle ${String(id)}`); }, stop: () => undefined, heardChanged: () => { calls.push('playback goes on'); } },
        band, region: { off: () => !through, listenThrough: on => { through = on; calls.push(`region ${on ? 'on' : 'off'}`); } },
        tracks: { displayOrder: tracks.map(track => track.id), require: id => tracks.find(track => track.id === id)!, activeIds: () => tracks.map(track => track.id), globalSpan: () => ({ startSec: 0, spanSec: 10 }) },
        recordOf: filePath => tracks.find(track => track.result.filePath === filePath),
        entry: { isListed: () => true, under: { shown: () => false }, roleNames: () => ['Base'], baseCondition: () => null, baseMedian: () => page.median, fileTitle: filePath => filePath.slice(1), playTarget: hand => hand ?? '/b.wav', playPicked: hand => { if (hand) calls.push(`picked plays ${hand}`); return !!hand; }, pickedLine: () => null, pickHidden: () => false, setTrackRole: (filePath, slot) => { calls.push(`role ${slot} ${filePath}`); } },
        compare: () => ({ hasRegion: () => false, playTarget: () => '/a.wav#ch1', play: (line, at) => { calls.push(`compare plays ${line ?? 'its own'}${at ? ` at ${at}` : ''}`); return true; } }),
        tiles: { playing: () => page.tile, stopSound: () => { calls.push('tile stopped'); page.tile = null; }, chains: () => true, setChain: () => undefined, playSlot: (slot, at) => { calls.push(`tile of role ${slot}${at === null ? '' : ` at ${at}`}`); }, heardChanged: () => { calls.push('tile goes on'); } },
        nearest: { now: () => page.near, none: () => undefined, press: (_place, compared, _group, _allowed, at) => { calls.push(`nearest for ${compared}${at === null ? '' : ` at ${at}`}`); } },
        play: filePath => { calls.push(`plays ${filePath}`); }, inList: filePath => filePath !== '/gone.wav',
        playingPath: () => page.path, sounding: () => page.sounding, sharedTime: () => page.at, playInstead: (id, at) => { calls.push(`${String(id)} instead at ${at}`); }, eventHeard: () => null,
        chosen: () => page.chosen, choose: filePath => { calls.push(`chose ${filePath}`); }, showTrack: filePath => { calls.push(`shown ${filePath}`); },
        loop: () => page.loop, heardChanged: () => undefined, toggleFollow: () => { calls.push('follow'); },
        topFrequency: () => 8000, redraw: () => undefined,
    });
    return { bar, calls, page, comparison, band: () => band.now(), heard: () => [through, band.heard()] };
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
    assert.deepEqual(tiles.calls, ['tile stopped', 'picked plays /a.wav']);
    const none = mount({ stop: 'tiles' });
    none.bar.act({ kind: 'play' });
    assert.deepEqual(none.calls, [`said ${strings.playBarNothing}`]);
});

test('▶ plays the recording heard last, or the one chosen since, in every arrangement, and the bar names it before the press (#1564)', () => {
    const rule = 'Rule: Stop then Play is the same recording, a choice since then is the one (docs/display-rules/R01.md). Fix: src/webview/runtime/playback/atHand.ts';
    for (const stop of ['trend', 'distribution', 'table', 'tiles', 'tracks', 'compare']) {
        const plays = stop === 'tracks' || stop === 'compare' ? 'plays' : 'picked plays', { bar, calls, page } = mount({ stop });
        const press = (): unknown => { const named = bar.state().at; bar.act({ kind: 'play' }); return [named, calls.splice(0)]; };
        // Heard from the list, where it is no track: stopped, it is the one.
        page.tile = '/c.wav';
        bar.state();
        assert.deepEqual(press(), ['c.wav', ['tile stopped']]);
        assert.deepEqual(press(), ['c.wav', [`${plays} /c.wav`]], `${stop}. ${rule}`);
        bar.chose('/b.wav');
        assert.deepEqual(press(), ['b.wav', [`${plays} /b.wav`]], `${stop}: chosen since. ${rule}`);
        // Chosen while another sounds: that one is stopped, and the chosen one plays next.
        page.tile = '/c.wav';
        bar.state();
        bar.chose('/a.wav');
        assert.deepEqual(press(), ['c.wav', ['tile stopped']]);
        assert.deepEqual(press(), ['a.wav', [`${plays} /a.wav`]], `${stop}. ${rule}`);
    }
    const { bar, calls } = mount();
    bar.chose('/gone.wav');
    bar.act({ kind: 'play' });
    assert.deepEqual(calls, ['toggle a'], 'one that is neither listed nor a track is not asked for');
});

test('a track taken off is no longer what ▶ plays (#1564)', () => {
    let track = true;
    const hand = createAtHand({ sounding: () => null, isTrack: () => track, playable: () => true });
    hand.chose('/a.wav');
    assert.equal(hand.file(), '/a.wav');
    track = false;
    assert.equal(hand.file(), null, 'Fix: src/webview/runtime/playback/atHand.ts');
    // The press on its ✕ chooses it, and nothing asks for it until it is gone.
    track = true;
    hand.chose('/a.wav');
    track = false;
    assert.equal(hand.file(), null, 'chosen by the press that takes it off. Fix: src/webview/runtime/playback/atHand.ts chose');
});

test('a role with a recording is gone to, and heard where a press plays; one without is given to the recording chosen', () => {
    for (const { options, wanted } of [
        { options: {}, wanted: ['chose /b.wav'] },
        { options: { touchPlays: true }, wanted: ['chose /b.wav', 'toggle b'] },
        { options: { touchPlays: true, stop: 'compare' }, wanted: ['chose /b.wav', 'compare plays /b.wav'] },
        { options: { touchPlays: true, stop: 'tiles' }, wanted: ['tile of role 1'] },
    ]) {
        const { bar, calls, comparison } = mount(options);
        comparison.setSlots(lineKeys(null, '/b.wav', null, null));
        bar.act({ kind: 'role', slot: 1 });
        assert.deepEqual(calls, wanted);
    }
    const { bar, calls, page } = mount();
    bar.act({ kind: 'role', slot: 2 });
    page.chosen = '/a.wav';
    bar.act({ kind: 'role', slot: 2 });
    assert.deepEqual(calls, [`said ${strings.roleBarNoChosen}`, 'role 2 /a.wav', 'shown /a.wav']);
});

test('a median the user chose as the base has its name in role 0 and the recording nearest to it; a press hears that one and leaves the base and what is compared as they are (#1555, #1561)', () => {
    const rule = 'Rule: a median chosen as the base is no empty role, and its nearest recording is heard for it (see docs/display-rules/R01.md). Fix: src/webview/runtime/playback/bottomBar.ts roleAtHand, medianRole';
    const { bar, calls, page, comparison } = mount({ stop: 'compare' });
    comparison.setSlots(lineKeys(null, '/b.wav', null, null));
    Object.assign(page, { median: { name: 'Median of All', chosen: true }, chosen: '/b.wav' });
    assert.deepEqual(bar.state().roles[0], { name: 'Median of All', playing: false, median: 'chosen', near: page.near }, rule);
    bar.act({ kind: 'role', slot: 0 });
    Object.assign(page, { path: '/b.wav', at: 2.5 });
    bar.act({ kind: 'role', slot: 0 });
    assert.deepEqual(calls, ['nearest for /a.wav#ch1', 'nearest for /a.wav#ch1 at 2.5'], rule);
    page.path = '/a.wav';
    assert.equal(bar.state().roles[0]?.playing, true, rule);
    Object.assign(page, { path: null, at: null });
    // No base chosen yet: the median taken is named, and the role is given to the recording chosen.
    page.median = { name: 'Median of All', chosen: false };
    assert.deepEqual(bar.state().roles[0], { name: 'Median of All', playing: false, median: 'taken' });
    calls.length = 0;
    bar.act({ kind: 'role', slot: 0 });
    assert.deepEqual(calls, ['role 0 /b.wav', 'shown /b.wav']);
});

test('a role pressed while another recording sounds is heard in its place from the same time; the one that sounds stops', () => {
    const [base, compared] = [0, 1] as const;
    const rule = 'Rule: a role pressed while another recording sounds goes on from the same time (docs/display-rules.md R1). Fix: src/webview/runtime/playback/bottomBar.ts roleAtHand';
    for (const [stop, wanted] of [['tracks', ['chose /b.wav', 'b instead at 2.5']], ['compare', ['chose /b.wav', 'compare plays /b.wav at 2.5']], ['tiles', ['tile of role 1 at 2.5']], ['table', ['chose /b.wav']]] as const) {
        const { bar, calls, comparison, page } = mount({ touchPlays: true, stop });
        comparison.setSlots(lineKeys('/a.wav', '/b.wav', null, null));
        Object.assign(page, { path: '/a.wav', sounding: 'a', at: 2.5 });
        bar.act({ kind: 'role', slot: compared });
        assert.deepEqual(calls, [...wanted], rule);
        calls.length = 0;
        bar.act({ kind: 'role', slot: base });
        assert.deepEqual(calls.filter(call => !call.startsWith('chose')), stop === 'table' ? [] : ['toggle a'], 'the role that sounds stops');
    }
    // A tile's sound going on in Tracks is stopped by its role, and starts no track.
    const { bar, calls, comparison } = mount({ touchPlays: true, tilePlaying: '/b.wav' });
    comparison.setSlots(lineKeys(null, '/b.wav', null, null));
    bar.act({ kind: 'role', slot: 1 });
    assert.deepEqual(calls, ['chose /b.wav', 'tile stopped']);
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
    page.loop = null;
    bar.act({ kind: 'mode', mode: 'repeat' });
    assert.deepEqual(calls, [`said ${strings.playModeNoLoop}`, 'region off', 'playback goes on', 'tile goes on', 'region on', 'playback goes on', 'tile goes on']);
});

test('the region and the band are switched off and on again as they were, each alone or both by A', () => {
    const rule = 'Rule: a region or band switched off stays placed, and comes back the same (docs/display-rules.md R1). Fix: src/webview/runtime/playback/bottomBar.ts switchTo / flip';
    const { bar, calls, comparison, band, heard } = mount();
    bar.act({ kind: 'flip' });
    assert.deepEqual(calls, [`said ${strings.listenSwitchNothing}`], 'nothing placed: A says so');
    const region = { start: 2, end: 4 }, placed = { low: 1000, high: 2000 };
    bar.act({ kind: 'stretch', of: 'region', ends: { from: 2, to: 4 } });
    bar.act({ kind: 'stretch', of: 'band', ends: { from: 1000, to: 2000 } });
    const both = [true, placed];
    assert.deepEqual(heard(), both);
    bar.act({ kind: 'through', of: 'band', on: false });
    assert.deepEqual(heard(), [true, null], rule);
    assert.deepEqual(bar.state().through, { region: true, band: false });
    bar.act({ kind: 'flip' });
    assert.deepEqual(heard(), [false, null], `${rule}: one of the two on, A switches both off`);
    assert.deepEqual([comparison.region(), band()], [region, placed], rule);
    bar.act({ kind: 'flip' });
    assert.deepEqual(heard(), both, rule);
    // Typed again just as it was, one switched off is listened through.
    bar.act({ kind: 'flip' });
    bar.act({ kind: 'stretch', of: 'region', ends: { from: 2, to: 4 } });
    bar.act({ kind: 'stretch', of: 'band', ends: { from: 1000, to: 2000 } });
    assert.deepEqual(heard(), both);
});

test('the band alone or everything but it: what plays goes on from its place, the band placed stays, and A leaves the choice', () => {
    const rule = 'Rule: with a band placed, everything but it can be heard, and only what is heard changes (docs/display-rules.md R1). Fix: src/webview/runtime/playback/bottomBar.ts act';
    const { bar, calls, comparison, band, heard } = mount();
    const placed = { low: 1000, high: 2000 };
    bar.act({ kind: 'stretch', of: 'band', ends: { from: 1000, to: 2000 } });
    assert.equal(bar.state().without, false);
    const region = comparison.region();
    bar.act({ kind: 'without', on: true });
    assert.deepEqual([heard(), band(), comparison.region()], [[true, { ...placed, without: true }], placed, region], rule);
    assert.deepEqual(calls, ['playback goes on', 'tile goes on'], rule);
    bar.act({ kind: 'flip' });
    assert.deepEqual([heard()[1], bar.state().without], [null, true], 'A: the sound as recorded, to compare with');
    bar.act({ kind: 'flip' });
    assert.deepEqual(heard()[1], { ...placed, without: true }, rule);
    bar.act({ kind: 'without', on: false });
    assert.deepEqual(heard()[1], placed);
});
