import assert from 'node:assert/strict';
import test from 'node:test';
import { TILE, tileFollow, tileLayout, tilePlace, tileWindow } from '../webview/runtime/tilePanel';
import { neighbourOf } from '../webview/runtime/entryRuntime';
import { tileSpec, tileView } from '../webview/screens/tileFigure';

const FIX = 'Fix: src/webview/runtime/tilePanel.ts';

test('tiles fill the room across, the frequency axis taking its room once a row', () => {
    const step = TILE.width + TILE.gap;
    assert.equal(tileLayout(TILE.axis + TILE.width, 10).columns, 1, FIX);
    assert.equal(tileLayout(TILE.axis + TILE.width + step - 1, 10).columns, 1, FIX);
    assert.equal(tileLayout(TILE.axis + TILE.width + step, 10).columns, 2, FIX);
    assert.deepEqual(tileLayout(TILE.axis + 4 * step, 10), { columns: 4, rows: 3, rowHeight: TILE.height + TILE.caption + TILE.tools + TILE.gap });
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

test('only the rows of tiles on screen are in the window: none before, none after', () => {
    const layout = { columns: 4, rowHeight: 100 };
    assert.deepEqual(tileWindow(0, 250, 100, layout), { first: 0, last: 12 });
    assert.deepEqual(tileWindow(100, 200, 100, layout), { first: 4, last: 12 }, `${FIX}: a row scrolled wholly off the top is not drawn`);
    assert.deepEqual(tileWindow(150, 200, 100, layout), { first: 4, last: 16 });
    assert.deepEqual(tileWindow(2400, 200, 100, layout), { first: 96, last: 100 });
    assert.deepEqual(tileWindow(99999, 200, 100, layout), { first: 100, last: 100 });
    assert.deepEqual(tileWindow(0, 0, 100, layout), { first: 0, last: 24 }, 'a height not known yet counts as 600 px');
});

test('a row picked by the keyboard is scrolled to by the least scroll; a row on screen moves nothing', () => {
    const layout = { columns: 4, rowHeight: 100 };
    assert.equal(tileFollow(5, 0, 250, layout), 0, 'the second row is on screen');
    assert.equal(tileFollow(9, 0, 250, layout), 50, `${FIX}: a row cut at the bottom is brought wholly in`);
    assert.equal(tileFollow(40, 0, 250, layout), 850);
    assert.equal(tileFollow(2, 850, 250, layout), 0, `${FIX}: a row above the screen is brought to its top`);
    assert.equal(tileFollow(40, 850, 250, layout), 850);
    assert.equal(tileFollow(0, 0, 60, layout), 0, `${FIX}: a room lower than a row shows the row's top`);
    assert.equal(tileFollow(5, 0, 60, layout), 100);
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
