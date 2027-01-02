import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { createArrangements, type ArrangementsDeps } from '../webview/runtime/arrange/arrangements';
import type { TrackId } from '../webview/runtime/common/types';
import { createChosenRecording } from '../webview/runtime/tracks/chosenRecording';
import { lineKeys } from './helpers/lineKeys';

const strings = getStrings('en');

/** The screens as the switch sees them: their states held here, each change noted. */
function mount(options: { listed?: boolean; tracks?: Array<{ path: string; hidden?: boolean; error?: string; looked?: boolean }>; slots?: Array<string | null>; trend?: boolean; tiles?: ArrangementsDeps['entry']['tileRows'] } = {}) {
    const now = { maximized: false, distribution: false, trend: false, tiles: false, comparing: false }, calls: string[] = [];
    const tracks = options.tracks ?? [], slots = lineKeys(...options.slots ?? [null, null, null, null]);
    const arrangements = createArrangements({
        strings, comparison: { slots: () => slots },
        tracks: { displayOrder: tracks.map((_, index) => String(index) as TrackId), isPassing: id => tracks[Number(id)].looked === true, require: id => { const track = tracks[Number(id)]; return { result: { filePath: track.path, error: track.error }, runtime: { hidden: track.hidden === true } }; } },
        isTrack: path => tracks.some(track => track.path === path),
        entry: {
            isOpen: () => now.maximized, isListed: () => options.listed !== false, distributionOnly: () => now.distribution, distributionRefusal: () => 'no values',
            setDistributionOnly: on => { now.distribution = on; }, setMaximized: on => { now.maximized = on; },
            openCompare: () => { if (!slots.slice(1).some(Boolean)) return false; now.comparing = true; now.maximized = false; calls.push('opened on the slots'); return true; },
            tileRows: options.tiles ?? (() => ({ tiles: [] })),
        },
        trend: options.trend === false ? undefined : { isOpen: () => now.trend, setOpen: open => { now.trend = open; } },
        tiles: { isOpen: () => now.tiles, setOpen: open => { now.tiles = open; }, covered: () => { calls.push('tiles covered'); } },
        comparing: () => now.comparing, openComparison: () => { now.comparing = true; calls.push('as the toolbar'); }, showTracks: () => { now.comparing = false; },
        openedFrom: from => { calls.push(`from ${from}`); }, forgetTilesLeft: () => undefined,
    });
    return { arrangements, now, calls };
}

test('each stop gone to is the one on screen', () => {
    const { arrangements } = mount({ tracks: [{ path: '/a.wav' }] });
    for (const stop of ['tiles', 'table', 'trend', 'distribution', 'tracks', 'compare', 'tiles', 'compare', 'tracks', 'trend', 'table'] as const) {
        arrangements.goTo(stop);
        assert.equal(arrangements.now(), stop);
    }
});

test('the comparison opens on the slots from the folder, and from the tracks where a slot\'s recording is no track yet; Esc goes back to where it was gone to from', () => {
    const fromTable = mount({ tracks: [{ path: '/a.wav' }], slots: ['/a.wav', '/b.wav', null, null] });
    fromTable.arrangements.goTo('table');
    fromTable.arrangements.goTo('compare');
    assert.deepEqual(fromTable.calls, ['opened on the slots']);
    const fromTracks = mount({ tracks: [{ path: '/a.wav' }], slots: ['/a.wav', '/b.wav', null, null] });
    fromTracks.arrangements.goTo('compare');
    assert.deepEqual(fromTracks.calls, ['opened on the slots', 'from tracks']);
    const allTracks = mount({ tracks: [{ path: '/a.wav' }, { path: '/b.wav' }], slots: ['/a.wav', '/b.wav', null, null] });
    allTracks.arrangements.goTo('compare');
    assert.deepEqual(allTracks.calls, ['as the toolbar']);
    const noRole = mount({ tracks: [{ path: '/a.wav' }] });
    noRole.arrangements.goTo('table');
    noRole.arrangements.goTo('compare');
    assert.deepEqual(noRole.calls, ['as the toolbar', 'from table']);
});

test('a stop that cannot be gone to says why', () => {
    const empty = mount({ listed: false, tracks: [{ path: '/a.wav', hidden: true }, { path: '/b.wav', error: 'unreadable' }], trend: false }).arrangements;
    assert.deepEqual([empty.refused('tracks'), empty.refused('compare'), empty.refused('table')], [null, strings.arrangeNothingToCompare, strings.arrangeNeedsFolder]);
    const folder = mount({ trend: false, slots: [null, '/a.wav', null, null] }).arrangements;
    assert.deepEqual([folder.refused('compare'), folder.refused('tiles'), folder.refused('distribution')], [null, null, 'no values']);
});

test('the recordings travel as the table lists them, then the tracks it does not list; a value written with a true minus sign is a number', () => {
    const { arrangements } = mount({
        tracks: [{ path: '/dir/c.wav' }, { path: '/dir/a.wav' }, { path: '/dir/hidden.wav', hidden: true }], slots: [null, '/dir/c.wav', null, null],
        tiles: () => ({ tiles: [{ key: '/dir/a.wav', filePath: '/dir/a.wav', channel: 0, name: 'a', value: '\u22123.5', group: 'g', line: 4, slot: -1 }] }),
    });
    assert.deepEqual(arrangements.rows().map(row => [row.file, row.name, row.number, row.line, row.tile, row.slot, row.track]), [
        ['/dir/a.wav', 'a', -3.5, 4, 0, -1, 1],
        ['/dir/c.wav', 'c.wav', null, null, null, 1, 0],
    ]);
});

test('a recording chosen anywhere is picked in the table, marked on its track and shown compared, and is not sent back to where it was chosen', () => {
    const { window } = new JSDOM('<!doctype html><body><div class="track-row" data-file-path="/a.wav"></div><div class="track-row" data-file-path="/b.wav"></div></body>');
    const calls: string[] = [];
    const heard: string[] = [];
    let picked: string | null = null;
    const chosen = createChosenRecording({
        document: window.document, table: { pickedFile: () => picked, pickFile: (path, line) => { picked = path; calls.push(`table ${path}${line ?? ''}`); } },
        showCompared: path => { calls.push(`compare ${path}`); }, pickedInTable: path => { calls.push(`trend ${path}`); }, chose: path => { heard.push(path); }, marked: () => undefined,
    });
    const marked = (): Array<string | undefined> => Array.from(window.document.querySelectorAll<HTMLElement>('.track-row.is-chosen[aria-current="true"]')).map(row => row.dataset.filePath);
    chosen.choose('/a.wav', 'tracks');
    assert.deepEqual([calls, marked(), chosen.file()], [['compare /a.wav', 'table /a.wav'], ['/a.wav'], '/a.wav'],
        'Rule: the table marks the one compared now, so that is set first. Fix: choose() in chosenRecording.ts');
    calls.length = 0;
    chosen.choose('/a.wav', 'tracks');
    chosen.choose('/b.wav', 'compare');
    assert.deepEqual([calls, marked()], [['table /b.wav'], ['/b.wav']]);
    assert.deepEqual(heard, ['/a.wav', '/a.wav', '/b.wav'], 'Rule: each choice is what Play plays next, the same one chosen again too (docs/display-rules/R01.md). Fix: choose() in chosenRecording.ts');
    calls.length = 0;
    picked = '/a.wav';
    chosen.followTable();
    chosen.followTable();
    assert.deepEqual([calls, marked()], [['trend /a.wav', 'compare /a.wav'], ['/a.wav']]);
    chosen.forget();
    chosen.mark();
    assert.deepEqual([marked(), chosen.file()], [[], null]);
});
