import assert from 'node:assert/strict';
import test from 'node:test';
import { boxBetween, columnWidth, comparedPair, ease, namesWithTime, placeAt, placesOf, sheetPosition, stopWeight, timeInName, travelTime, type Box, type Geometry, type Place, type SheetRow } from '../webview/runtime/arrange/arrangeLayout';
import { JSDOM } from 'jsdom';
import { roundEnds, trackCanvas } from '../webview/runtime/arrange/arrangeGeometry';
import { ARRANGE_STOPS, nearestUsable, placeAlong, positionAt } from '../webview/runtime/arrange/arrangeSwitch';
import { TILE, TILE_SIZES, tileLayout, tilePlace } from '../webview/runtime/common/tileLayout';

const FIX = 'Fix: src/webview/runtime/arrange/arrangeLayout.ts';
const RULE = 'Rule: between two stops of the switch a recording lies between its places in the two arrangements (docs/display-rules.md R10).';
const row = (file: string, over: Partial<SheetRow> = {}): SheetRow => ({ file, key: file, channel: 0, name: file, value: '', number: null, group: '', line: null, tile: null, at: null, slot: -1, track: null, ...over });
const box = (left: number, top: number, width: number, height: number): Box => ({ left, top, width, height });
const room = { top: 0, bottom: 800 };

test('a table row\'s picture lies on its row, a tile\'s where the tile view lays it, a track\'s and the compared pair\'s on their figures', () => {
    const rows = [row('a', { line: 0, tile: 0, slot: 0, track: 1 }), row('b', { line: 1, tile: 1, slot: 1, track: 0 }), row('c', { line: 2, tile: 2 })];
    const table: Geometry = { stop: 'table', room, first: 91, rowHeight: 24, picture: { left: 23, width: 64, height: 20 }, name: 95, right: 852, drawn: true };
    assert.deepEqual([...placesOf(table, rows).values()].map(place => place.picture), [box(23, 93, 64, 20), box(23, 117, 64, 20), box(23, 141, 64, 20)], `${FIX} placesOf (table)`);
    const measured = placesOf({ ...table, tops: new Map([['b', 200]]) }, rows);
    assert.equal(measured.get('b')?.picture.top, 202, 'a row read on the page lies where it was read');

    const tiles = tileLayout(840, 3, TILE_SIZES.medium);
    const places = placesOf({ stop: 'tiles', room, left: 10, top: 150, tiles }, rows);
    for (const [index, file] of ['a', 'b', 'c'].entries()) {
        const own = tilePlace(index, tiles);
        assert.deepEqual(places.get(file)?.picture, box(10 + own.left + own.axis, 150 + own.top, tiles.size.width, tiles.size.height), `Rule: the tiles' places are the tile view's own (tileLayout.ts tilePlace), without a second layout of them. ${FIX}`);
        assert.equal(places.get(file)?.said, 1);
    }
    assert.equal(places.get('a')?.picture.left, 10 + TILE.axis);

    const plot = box(400, 180, 800, 470);
    const pair = placesOf({ stop: 'compare', room, plot, dock: null }, rows);
    assert.deepEqual([...pair.keys()].sort(), ['a', 'b'], 'Rule: in Compare the base and the recording compared lie over one another, the others are not there');
    assert.deepEqual([pair.get('a')?.picture, pair.get('b')?.picture], [plot, plot]);
    assert.deepEqual(comparedPair(rows, 'c'), { base: 'a', over: 'b' }, 'a recording with no role is not the one compared');
    assert.deepEqual(comparedPair([row('x', { track: 1 }), row('y', { track: 0 })], null), { base: 'y', over: 'x' }, 'with no role given: the first two tracks');
});

test('on the value axis each recording lies at its value, in its group\'s lane, stacked where two would cover one another; one with no number has no place', () => {
    const frame = box(64, 100, 1000, 250), low = box(64, 400, 1000, 250);
    const rows = [row('a', { number: 0.2, group: 'A' }), row('b', { number: 0.21, group: 'A' }), row('c', { number: 0.9, group: 'B' }), row('d', { group: 'A' })];
    const places = placesOf({ stop: 'distribution', room, pictured: true, dots: new Map(), lanes: [{ group: 'A', frame, values: [0, 1] }, { group: 'B', frame: low, values: [0, 1] }] }, rows);
    const middle = (file: string): number => { const own = places.get(file)?.picture as Box; return own.left + own.width / 2; };
    assert.ok(Math.abs(middle('a') - 264) < 1e-6 && Math.abs(middle('b') - 274) < 1e-6 && Math.abs(middle('c') - 964) < 1e-6, `Rule: a sheet's middle is at its value on the axis. ${FIX} placesOf (distribution)`);
    const a = places.get('a')?.picture as Box, b = places.get('b')?.picture as Box, c = places.get('c')?.picture as Box;
    assert.ok(b.top + b.height <= a.top, 'the second of two near values stands on the first');
    assert.ok(a.top + a.height <= frame.top + frame.height && c.top > low.top && c.top + c.height <= low.top + low.height, 'each inside its group\'s lane');
    assert.equal(places.has('d'), false);
    // Three hundred recordings on one lane stay inside it: the stacks are drawn lower.
    const many = Array.from({ length: 300 }, (_, index) => row(`r${index}`, { number: (index % 30) / 30, group: 'A' }));
    const crowd = placesOf({ stop: 'distribution', room, pictured: true, dots: new Map(), lanes: [{ group: 'A', frame, values: [0, 1] }] }, many);
    assert.ok([...crowd.values()].every(place => place.picture.top >= frame.top - 1e-6), `${FIX} placesOf: a stack higher than its lane`);
    assert.deepEqual(roundEnds(0.09, 0.93), [0, 1]);
    assert.deepEqual(roundEnds(3, 3), [2.5, 3.5]);
});

test('with the folder\'s list docked beside them, a recording that is no track goes to its place in the list, and a track\'s second sheet to the track\'s; without the list they have no place', () => {
    const rows = [row('a', { line: 0, tile: 0, slot: 0, track: 0 }), row('b', { line: 1, tile: 1, slot: 1, track: 1 }), row('c', { line: 2, tile: 2 }), row('a+', { line: 0, tile: 0, copyOf: 'a' })];
    const list: Extract<Geometry, { stop: 'table' }> = { stop: 'table', room, first: 160, rowHeight: 24, picture: { left: 14, width: 64, height: 20 }, name: 90, right: 380, drawn: true };
    const lanes = new Map([['a', box(560, 150, 700, 150)], ['b', box(560, 330, 700, 150)]]), dock = { frame: box(0, 100, 400, 700), list };
    const tracks = placesOf({ stop: 'tracks', room, rows: lanes, dock }, rows);
    const why = `Rule: beside the tracks the docked list is part of the arrangement: what is listed there travels there (docs/display-rules.md R10). ${FIX} placesOf`;
    assert.deepEqual([tracks.get('a')?.picture, tracks.get('b')?.picture], [lanes.get('a'), lanes.get('b')]);
    assert.deepEqual([tracks.get('c')?.picture, tracks.get('c')?.docked], [box(14, 210, 64, 20), 1], why);
    assert.deepEqual([tracks.get('a+')?.picture, tracks.get('a+')?.docked, tracks.get('a')?.docked], [box(14, 162, 64, 20), 1, 0], why);
    const compare = placesOf({ stop: 'compare', room, plot: box(500, 180, 700, 300), dock }, rows);
    assert.deepEqual([compare.get('a')?.picture, compare.get('c')?.picture], [box(500, 180, 700, 300), box(14, 210, 64, 20)]);
    assert.deepEqual([...placesOf({ stop: 'tracks', room, rows: lanes, dock: null }, rows).keys()].sort(), ['a', 'b']);
    // The second sheet is of these two arrangements alone: with both, one row's picture is not drawn twice in the table.
    assert.deepEqual([...placesOf(list, rows).keys()].sort(), ['a', 'b', 'c']);
    // On the way it is there from the start: half-way between the list and the lane nothing has faded.
    assert.equal(placeAt(new Map([[2, placesOf(list, rows)], [3, placesOf(list, rows)], [4, tracks]]), 'c', 3.5)?.shown, 1, why);
});

test('of a track\'s row the figure taken is the channel\'s the recording is listed as; a channel with no figure has none', () => {
    const { document } = new JSDOM('<div id="row"><div class="track-row-figure"><canvas data-figure="1"></canvas></div><div class="track-row-figure"><canvas data-figure="2"></canvas></div></div>').window;
    const found = [0, 1, 2].map(channel => trackCanvas(document.getElementById('row')!, channel)?.dataset.figure ?? null);
    assert.deepEqual(found, ['1', '2', null], 'Rule: a sheet is a copy of its own channel\'s picture (docs/display-rules.md R10). Fix: src/webview/runtime/arrange/arrangeGeometry.ts trackCanvas');
});

test('on the time axis a recording is a column at the time in its name, one step wide; a name without a time has none', () => {
    const day = 86400, rows = [0, 1, 2, 5].map(days => row(`d${days}`, { at: 1000 * day + days * day }));
    rows.push(row('undated'));
    const plot = box(66, 491, 1200, 152);
    const places = placesOf({ stop: 'trend', room, plot, times: [999.5 * day, 1005.5 * day] }, rows);
    assert.deepEqual([...places.keys()], ['d0', 'd1', 'd2', 'd5']);
    assert.ok(Math.abs((places.get('d0')?.picture.left ?? NaN) - 66) < 1e-6 && Math.abs((places.get('d0')?.picture.width ?? NaN) - 200) < 1e-6 && Math.abs((places.get('d5')?.picture.left ?? NaN) - 1066) < 1e-6, `${FIX} placesOf (trend), columnWidth`);
    assert.equal(columnWidth([0, 1, 2, 5]), 1, 'a gap in the series does not widen the columns');
    assert.equal(placesOf({ stop: 'trend', room, plot, times: [0, 1] }, [row('only', { at: 5 })]).size, 0, 'one dated recording is no trend');
});

test('the time in a name is read as the backend reads it (recording_time.py)', () => {
    const at = (...parts: [number, number, number, number?, number?, number?]): number => Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3] ?? 0, parts[4] ?? 0, parts[5] ?? 0) / 1000;
    const said = 'Rule: a sheet\'s column lies where the trend will draw the recording\'s own. The same names as python-backend/test_recording_time.py. Fix: arrangeLayout.ts timeInName';
    for (const [name, expected] of [
        ['mic1_20260305_143000.wav', at(2026, 3, 5, 14, 30)], ['20260305T143000.wav', at(2026, 3, 5, 14, 30)], ['2026-03-05 14.30.00.wav', at(2026, 3, 5, 14, 30)], ['2026-03-05_14-30.wav', at(2026, 3, 5, 14, 30)],
        ['pump_2026.03.05.wav', at(2026, 3, 5)], ['rec-20260305-ch1.wav', at(2026, 3, 5)], ['rec_20260305_2401.wav', at(2026, 3, 5)], ['rec_20260305_7001.wav', at(2026, 3, 5)], ['pump_20260305_1460.wav', at(2026, 3, 5)],
        ['take1.wav', null], ['serial123456789012.wav', null], ['20261305.wav', null], ['19690101.wav', null], ['', null],
    ] as const) assert.equal(timeInName(name), expected, `${said} (${name})`);
    assert.deepEqual(namesWithTime(['/20260305/a.wav', '/d/20260305.wav', '/d/20260305.wav', 'C:\\\\d\\\\x_2026-03-06.wav']), { named: 2, all: 3 }, 'a file counts once, and a folder\'s date is not its name\'s');
});

test('half-way between two arrangements a recording is half-way between its two places; in one it has no place in, it fades where it is', () => {
    const place = (picture: Box, said = 1): Place => ({ picture, said, wordsFrom: 0, docked: 0, shown: 1 });
    const stops = new Map([
        [2, new Map([['a', place(box(20, 100, 64, 20), 0)], ['b', place(box(20, 124, 64, 20), 0)]])],
        [3, new Map([['a', place(box(66, 150, 180, 110))], ['b', place(box(254, 150, 180, 110))]])],
        [4, new Map([['a', place(box(538, 197, 676, 96))]])],
    ]);
    assert.deepEqual(placeAt(stops, 'a', 2)?.picture, box(20, 100, 64, 20));
    assert.deepEqual(placeAt(stops, 'a', 2.5), { picture: box(43, 125, 122, 65), said: 0.5, wordsFrom: 0, shown: 1, docked: 0 }, `${RULE} ${FIX} placeAt`);
    assert.deepEqual(placeAt(stops, 'a', 3)?.picture, box(66, 150, 180, 110));
    assert.deepEqual(boxBetween(box(0, 0, 10, 10), box(100, 0, 20, 10), 0.25), box(25, 0, 12.5, 10));
    const leaving = placeAt(stops, 'b', 3.5);
    assert.deepEqual([leaving?.picture, leaving?.shown], [box(254, 150, 180, 110), 0.5], 'a recording that is no track fades out over its tile on the way to Tracks');
    assert.equal(placeAt(stops, 'b', 4)?.shown, 0);
    assert.equal(placeAt(stops, 'elsewhere', 3), null);
    stops.set(5, new Map([['b', place(box(454, 250, 580, 310))]]));
    assert.deepEqual([placeAt(stops, 'b', 4)?.picture, placeAt(stops, 'b', 4)?.shown], [box(354, 200, 380, 210), 1], 'a recording compared that is no track goes past Tracks on its way to Compare: it does not vanish and come back');
    // The way is without a leap: a step of the position moves a sheet by a step.
    let last = placeAt(stops, 'a', 2)!.picture;
    for (let at = 2.01; at <= 4; at += 0.01) { const now = placeAt(stops, 'a', at)!.picture; assert.ok(Math.abs(now.left - last.left) < 6 && Math.abs(now.top - last.top) < 6, `no leap at ${at}`); last = now; }
});

test('a stop pressed is travelled to at the motion\'s pace: longer the farther, the last sheet a little after the first, both exactly at their places at the ends', () => {
    assert.deepEqual(travelTime(2, 3), { each: 420, stagger: 110 });
    assert.deepEqual(travelTime(2.8, 3), { each: 420, stagger: 0 }, 'let go near a stop, all settle together');
    assert.equal(travelTime(0, 5).each, 420 * 1.6);
    const time = travelTime(2, 4);
    for (const [index, count] of [[0, 12], [11, 12], [0, 1]]) {
        assert.equal(sheetPosition(2, 4, 0, index, count, time), 2);
        assert.equal(sheetPosition(2, 4, time.each + time.stagger, index, count, time), 4);
    }
    const middle = (time.each + time.stagger) / 2;
    assert.ok(sheetPosition(2, 4, middle, 0, 12, time) > sheetPosition(2, 4, middle, 11, 12, time), `Rule: the sheets set off one after another in the table's order. ${FIX} sheetPosition`);
    let last = 0;
    for (let part = 0; part <= 1; part += 0.05) { assert.ok(ease(part) >= last); last = ease(part); }
    assert.ok(ease(0.1) < 0.01 && ease(0.9) > 0.99, 'slow off and slow in');
    assert.equal(stopWeight(3, 3), 1);
    assert.equal(stopWeight(3.6, 3), 0, 'an arrangement\'s own marks are gone six tenths of a stop away');
});

test('the switch is even between any two stops, however wide their names; the plate let go goes to the nearest stop that can be gone to', () => {
    const centres = [100, 200, 260, 400, 500, 640], fix = 'Fix: src/webview/runtime/arrange/arrangeSwitch.ts positionAt, placeAlong';
    assert.deepEqual([0, 100, 150, 230, 640, 900].map(x => positionAt(x, centres)), [0, 0, 0.5, 1.5, 5, 5], fix);
    for (let at = 0; at <= 5; at += 0.125) assert.ok(Math.abs(positionAt(placeAlong(at, centres), centres) - at) < 1e-9, fix);
    assert.equal(nearestUsable(1.2, () => true), 'tiles');
    assert.equal(nearestUsable(0.2, stop => !['table', 'tiles'].includes(stop)), 'distribution');
    assert.equal(nearestUsable(4.9, stop => stop === 'tracks'), 'tracks');
    assert.equal(nearestUsable(3, () => false), null);
    assert.equal(ARRANGE_STOPS.length, centres.length);
});
