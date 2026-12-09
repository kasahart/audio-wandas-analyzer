import assert from 'node:assert/strict';
import test from 'node:test';
import { filledEnds, inOrder, longestOf, TILE, TILE_SIZES, tileAcross, tileBeside, tileFollow, tileHeads, tileLayout, tilePlace, tileWindow, type TileRow } from '../webview/runtime/tilePanel';
import { neighbourOf, tilesByGroup } from '../webview/runtime/entryRuntime';
import { tileSpec, tileView } from '../webview/screens/tileFigure';

const FIX = 'Fix: src/webview/runtime/tilePanel.ts';

test('tiles fill the room across, the frequency axis taking its room once a row', () => {
    const step = TILE.width + TILE.gap;
    assert.equal(tileLayout(TILE.axis + TILE.width, 10).columns, 1, FIX);
    assert.equal(tileLayout(TILE.axis + TILE.width + step - 1, 10).columns, 1, FIX);
    assert.equal(tileLayout(TILE.axis + TILE.width + step, 10).columns, 2, FIX);
    const ten = tileLayout(TILE.axis + 4 * step, 10);
    assert.deepEqual([ten.columns, ten.rows, ten.rowHeight, ten.height], [4, 3, TILE.height + TILE.caption + TILE.tools + TILE.gap, 3 * ten.rowHeight]);
    assert.equal(tileLayout(0, 3).columns, 1, 'a room not measured yet still has a column');
    assert.equal(tileLayout(1000, 0).rows, 0);
});

test('the first tile of a row is wider by the axis, and every picture is as wide as the others', () => {
    const layout = tileLayout(TILE.axis + 3 * (TILE.width + TILE.gap), 7);
    const places = [0, 1, 2, 3].map(index => tilePlace(index, layout));
    assert.deepEqual(places.map(place => place.axis), [TILE.axis, 0, 0, TILE.axis]);
    assert.deepEqual(places.map(place => place.width - place.axis), [TILE.width, TILE.width, TILE.width, TILE.width], FIX);
    // The pictures' left edges are a tile and a gap apart, the first after the axis.
    assert.deepEqual(places.slice(0, 3).map(place => place.left + place.axis), [TILE.axis, TILE.axis + TILE.width + TILE.gap, TILE.axis + 2 * (TILE.width + TILE.gap)]);
    assert.equal(places[3].top, layout.rowHeight);
});

/** 100 tiles, 4 a line; a line is H high. */
const FOUR = tileLayout(TILE.axis + 4 * (TILE.width + TILE.gap), 100);
const H = FOUR.rowHeight;

test('only the rows of tiles on screen are in the window: none before, none after', () => {
    assert.equal(FOUR.columns, 4);
    assert.deepEqual(tileWindow(0, 2.5 * H, 100, FOUR), { first: 0, last: 12 });
    assert.deepEqual(tileWindow(H, 2 * H, 100, FOUR), { first: 4, last: 12 }, `${FIX}: a row scrolled wholly off the top is not drawn`);
    assert.deepEqual(tileWindow(1.5 * H, 2 * H, 100, FOUR), { first: 4, last: 16 });
    assert.deepEqual(tileWindow(24 * H, 2 * H, 100, FOUR), { first: 96, last: 100 });
    assert.deepEqual(tileWindow(99999, 2 * H, 100, FOUR), { first: 100, last: 100 });
    assert.deepEqual(tileWindow(0, 0, 100, FOUR), { first: 0, last: 4 * Math.ceil(600 / H) }, 'a height not known yet counts as 600 px');
});

test('a row picked by the keyboard is scrolled to by the least scroll; a row on screen moves nothing', () => {
    assert.equal(tileFollow(5, 0, 2.5 * H, FOUR), 0, 'the second row is on screen');
    assert.equal(tileFollow(9, 0, 2.5 * H, FOUR), 0.5 * H, `${FIX}: a row cut at the bottom is brought wholly in`);
    assert.equal(tileFollow(40, 0, 2.5 * H, FOUR), 8.5 * H);
    assert.equal(tileFollow(2, 8.5 * H, 2.5 * H, FOUR), 0, `${FIX}: a row above the screen is brought to its top`);
    assert.equal(tileFollow(40, 8.5 * H, 2.5 * H, FOUR), 8.5 * H);
    assert.equal(tileFollow(0, 0, 0.6 * H, FOUR), 0, `${FIX}: a room lower than a row shows the row's top`);
    assert.equal(tileFollow(5, 0, 0.6 * H, FOUR), H);
});

test('by group, each group begins a line of its own under its heading; ↑ ↓ go to the tile above or under as they lie', () => {
    const hint = `Rule: with rows per group a group's tiles begin a new line under the group's heading. ${FIX} tileLayout()`;
    // 4 a line; groups of 5, 2 and 4 tiles.
    const layout = tileLayout(TILE.axis + 4 * (TILE.width + TILE.gap), 11, TILE_SIZES.medium, [{ label: 'a', count: 5 }, { label: 'b', count: 2 }, { label: 'c', count: 4 }]);
    assert.deepEqual(layout.heads.map(head => [head.label, head.top, head.count]), [['a', 0, 5], ['b', TILE.head + 2 * H, 2], ['c', 2 * TILE.head + 3 * H, 4]], hint);
    assert.deepEqual(layout.lines.map(line => [line.first, line.count]), [[0, 4], [4, 1], [5, 2], [7, 4]], hint);
    assert.equal(layout.height, 3 * TILE.head + 4 * H, hint);
    assert.deepEqual(tilePlace(5, layout), { left: 0, top: 2 * TILE.head + 2 * H, width: TILE.axis + TILE.width, axis: TILE.axis }, `${hint}: a group's first tile has the axis`);
    assert.equal(tilePlace(6, layout).left, TILE.axis + TILE.width + TILE.gap);
    // The window takes whole lines, also across headings; the headings on screen are those the screen cuts.
    assert.deepEqual(tileWindow(TILE.head + H, H, 11, layout), { first: 4, last: 5 });
    assert.deepEqual(tileHeads(TILE.head + H, H + TILE.head, layout).map(head => head.label), ['b']);
    // A group's first line is followed with its heading.
    assert.equal(tileFollow(5, 0, H, layout), TILE.head + 2 * H, `${FIX} tileFollow(): the heading comes with the group's first line`);
    const beside = 'Rule: ↓ ↑ pick the tile under or above as the tiles lie; under a short line, that line\'s last. Fix: src/webview/runtime/tilePanel.ts tileBeside()';
    assert.equal(tileBeside(2, 1, layout), 4, beside);
    assert.equal(tileBeside(4, 1, layout), 5, beside);
    assert.equal(tileBeside(6, 1, layout), 8, beside);
    assert.equal(tileBeside(10, -1, layout), 6, beside);
    assert.equal(tileBeside(0, -1, layout), null, beside);
    assert.equal(tileBeside(9, 1, layout), null, beside);
});

test('a tile\'s size changes how many lie in a line, not the room of the axis', () => {
    const width = TILE.axis + 4 * (TILE.width + TILE.gap);
    assert.ok(tileLayout(width, 50, TILE_SIZES.small).columns > 4, FIX);
    assert.ok(tileLayout(width, 50, TILE_SIZES.large).columns < 4, FIX);
    const large = tileLayout(width, 50, TILE_SIZES.large);
    assert.deepEqual(tilePlace(1, large), { left: TILE.axis + TILE_SIZES.large.width + TILE.gap, top: 0, width: TILE_SIZES.large.width, axis: 0 });
    assert.equal(large.rowHeight, TILE_SIZES.large.height + TILE.caption + TILE.tools + TILE.gap);
});

test('a tile is an image lane of its kept picture that shares its colour range with the other tiles on screen', () => {
    const alone = tileSpec({ key: 'a', calibrated: false, scaleWith: [], frequency: null });
    assert.deepEqual(alone, { lanes: [{ id: 'tile', kind: 'image', lines: [{ id: 'tile', of: { key: 'a' } }] }], keys: [{ key: 'a', state: 'usable', version: 'a', calibrated: false }] });
    const shared = tileSpec({ key: 'a', calibrated: true, scaleWith: [{ key: 'e2', calibrated: false }, { key: 'e3', calibrated: true }], frequency: null });
    assert.deepEqual(shared.lanes[0], { id: 'tile', kind: 'image', lines: [{ id: 'tile', of: { key: 'a' } }], scaleWith: ['e2', 'e3'] });
    assert.deepEqual(shared.keys.map(key => [key.key, key.calibrated]), [['a', true], ['e2', false], ['e3', true]], 'Fix: src/webview/screens/tileFigure.ts: every key the spec names is listed, each with its own recording\'s calibration');
});

test('every tile is shown over the screen\'s one frequency range, so a row\'s one axis is true of all its tiles', () => {
    assert.equal(tileView({ key: 'a', calibrated: false, scaleWith: [], frequency: null }), null);
    assert.deepEqual(tileView({ key: 'a', calibrated: false, scaleWith: [], frequency: [0, 24000] }), { lanes: [{ lane: 'tile', y: [0, 24000] }] }, 'Fix: src/webview/screens/tileFigure.ts tileView');
});

test('Delete in the tile view picks the tile beside, not a row of another channel listed later', () => {
    // Rows sorted by a value: [A#1, B#1, C#1, B#2, D#1] → tiles [A#1, B#1, C#1, D#1].
    const tiles = ['A#1', 'B#1', 'C#1', 'D#1'].map(key => ({ key }));
    const hint = 'Rule: after Delete the pick moves to the next tile shown, at the end to the one before. Fix: entryRuntime.ts neighbourOf() / excludeFocused()';
    assert.equal(neighbourOf(tiles, 2, new Set(['C#1'])), 'D#1', hint);
    assert.equal(neighbourOf(tiles, 3, new Set(['D#1'])), 'C#1', hint);
    assert.equal(neighbourOf(tiles, 1, new Set(['B#1', 'B#2'])), 'C#1', hint);
    assert.equal(neighbourOf([{ key: 'A#1' }], 0, new Set(['A#1'])), null, hint);
});

test('by group the tiles of a group lie together, also when two groups\' names count as the same number', () => {
    const hint = 'Rule: with rows per group each group is gathered once (by its exact name), the table\'s order kept inside it. Fix: entryRuntime.ts tilesByGroup()';
    const of = (groups: string[]): string[] => tilesByGroup(groups.map((group, index) => ({ group, index }))).map(tile => `${tile.group}:${tile.index}`);
    assert.deepEqual(of(['b', 'a', 'b', 'a']), ['a:1', 'a:3', 'b:0', 'b:2'], hint);
    assert.deepEqual(of(['1', '01', '1', '01']), ['1:0', '1:2', '01:1', '01:3'], hint);
    assert.deepEqual(of(['1500', '900', '', '900']), ['900:1', '900:3', '1500:0', ':2'], `${hint} (numbers by value, the blank last)`);
});

test('the tiles\' time range: one typed for all (a blank end at the screen\'s), else to the longest recording (together), else each its own', () => {
    const row = (seconds?: number): TileRow => ({ key: String(seconds), filePath: 'f', channel: 0, name: 'f', value: '', slot: -1, memo: '', group: '', ...(seconds === undefined ? {} : { seconds }) });
    assert.equal(longestOf([row(), row(1), row(2), row(Number.NaN), row(0.5)]), 2, 'Fix: tilePanel.ts longestOf (lengths not known are left out)');
    assert.equal(longestOf([row()]), null);
    assert.deepEqual(tileAcross('together', null, 2), [0, 2], 'Fix: tilePanel.ts tileAcross: fit together = 0 to the longest');
    assert.equal(tileAcross('own', null, 2), null, 'each its own: no range for all');
    assert.deepEqual(tileAcross('own', [0.2, 0.4], 2), [0.2, 0.4], 'a typed range holds whatever the fit');
    assert.deepEqual(tileAcross('together', [0.5, null], 2), [0.5, 2], 'Rule: a blank end is the screen\'s own end (R4). Fix: tilePanel.ts filledEnds');
    assert.deepEqual(filledEnds([null, 2000], [0, 8000]), [0, 2000]);
    assert.deepEqual(tileAcross('together', [1.5, null], 0.5), [0, 0.5], 'Rule: a typed range whose blank end no longer lies after the other is not drawn (no inverted range is asked). Fix: tilePanel.ts tileAcross');
    assert.deepEqual(filledEnds(null, [0, 8000]), [0, 8000]);
    assert.equal(inOrder([3, 2]), false);
    assert.equal(inOrder([3, null]), true);
});

test('a tile\'s view carries the screen\'s time and colour ranges', () => {
    assert.deepEqual(tileView({ key: 'a', calibrated: false, scaleWith: [], frequency: null, across: [0, 2], colour: [-90, -30] }), { x: [0, 2], lanes: [{ lane: 'tile', y: [null, null], colour: [-90, -30] }] }, 'Fix: src/webview/screens/tileFigure.ts tileView');
});
