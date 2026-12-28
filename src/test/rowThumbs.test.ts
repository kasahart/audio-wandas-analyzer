import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { datasetColsHtml, datasetHeadHtml, datasetRowsHtml, entryScreenHtml, type DatasetScreenView } from '../webview/runtime/entry/entryTableHtml';
import { ENTRY_ROW_HEIGHT } from '../webview/runtime/common/listSizes';
import { readStoredSession, SESSION_VERSION } from '../webview/runtime/entry/entrySession';
import { rowsInView, THUMB, THUMB_COLUMN_PX, thumbsToAsk } from '../webview/runtime/common/rowThumbs';
import { LARGE_BASE } from '../webview/runtime/common/unaskedLimit';

const STR = getStrings('en');
const RULE = 'Rule: a row\'s small picture is asked for only while the row is in view, never more recordings at a time than the project reads unasked (docs/display-rules.md R1, LARGE_BASE).';
const FIX = 'Fix: src/webview/runtime/common/rowThumbs.ts';

test('the rows in view are those under the head for the scroll position; a table with no height has none', () => {
    assert.deepEqual(rowsInView(0, 50 + 24 * 10, 50, 24, 100), { first: 0, last: 10 });
    assert.deepEqual(rowsInView(24 * 3 + 5, 50 + 24 * 10, 50, 24, 100), { first: 3, last: 14 }, 'a row cut at the top or the foot is in view');
    assert.deepEqual(rowsInView(0, 50 + 24 * 10, 50, 24, 4), { first: 0, last: 4 }, 'no more than the rows there are');
    assert.deepEqual(rowsInView(0, 0, 50, 24, 100), { first: 0, last: 0 }, `a table not on screen has no row in view: nothing is asked for it. ${FIX} rowsInView`);
    assert.deepEqual(rowsInView(0, 40, 50, 24, 100), { first: 0, last: 0 }, 'nor one whose head alone shows');
    assert.deepEqual(rowsInView(24 * 500, 600, 50, 24, 100), { first: 100, last: 100 }, 'scrolled past the end (rows just filtered away)');
});

test('the rows asked a picture for have none kept, in the rows\' order, of no more recordings than the limit; a recording\'s channels count once', () => {
    const rows = Array.from({ length: 80 }, (_, index) => ({ key: `f${Math.floor(index / 2)}#${index % 2}`, filePath: `f${Math.floor(index / 2)}` }));
    const none = thumbsToAsk(rows, () => false, LARGE_BASE);
    assert.equal(new Set(none.map(row => row.filePath)).size, LARGE_BASE, `${RULE} ${FIX} thumbsToAsk`);
    assert.equal(none.length, LARGE_BASE * 2, 'both channels of each of those recordings');
    assert.deepEqual(none.map(row => row.key), rows.slice(0, LARGE_BASE * 2).map(row => row.key), 'from the top, in the rows\' order');
    const kept = new Set(rows.slice(0, 10).map(row => row.key));
    const rest = thumbsToAsk(rows, row => kept.has(row.key), LARGE_BASE);
    assert.equal(rest[0].key, rows[10].key, 'a row whose picture is kept is not asked for again');
    assert.equal(new Set(rest.map(row => row.filePath)).size, LARGE_BASE);
    assert.deepEqual(thumbsToAsk(rows.slice(0, 6), () => true, LARGE_BASE), []);
    const long = [{ filePath: 'a', seconds: 1000 }, { filePath: 'a', seconds: 1000 }, { filePath: 'b', seconds: 1000 }, { filePath: 'c', seconds: 500 }];
    assert.deepEqual(thumbsToAsk(long, () => false, LARGE_BASE, 1800).map(row => row.filePath), ['a', 'a', 'c'], `nor of more audio at a time than the project reads unasked (LARGE_BASE_S). ${FIX} thumbsToAsk`);
});

test('a row keeps its height with a picture: the picture is lower than a row, in a column of its own', () => {
    assert.ok(THUMB.height <= ENTRY_ROW_HEIGHT - 2, `Rule: every row of the table is ENTRY_ROW_HEIGHT tall whatever it holds (R10, #781). ${FIX} THUMB`);
    assert.ok(THUMB_COLUMN_PX > THUMB.width);
});

test('the table has the pictures\' column only where it is asked for; the row of conditions offers Pictures for the table and the distribution', () => {
    const view = (pictures: boolean): DatasetScreenView => ({
        rows: [{ key: '/f/a.wav#1', filePath: '/f/a.wav', name: 'a.wav', ch: 1, channels: 1, attributes: {} } as unknown as DatasetScreenView['rows'][number]],
        group: 'none', value: 'none', columns: { name: { id: 'name', label: 'File', numeric: false }, ch: { id: 'ch', label: 'ch', numeric: true }, info: [] },
        filters: [], sort: { column: 'name', descending: false }, slots: [null, null, null, null], focused: null, playing: null, memo: new Map(), mode: 'all', unmatched: [], filtered: new Set(), pictures,
    });
    const table = (pictures: boolean): Document => new JSDOM(`<table><colgroup>${datasetColsHtml(view(pictures))}</colgroup><thead>${datasetHeadHtml(view(pictures), STR)}</thead><tbody>${datasetRowsHtml(view(pictures), 0, 1, ENTRY_ROW_HEIGHT, STR)}</tbody></table>`).window.document;
    const on = table(true), off = table(false);
    assert.equal(on.querySelectorAll('col').length, off.querySelectorAll('col').length + 1);
    assert.equal(on.querySelectorAll('thead th').length, on.querySelectorAll('col').length, 'a head cell for every column');
    assert.equal(on.querySelectorAll('tbody tr.entry-row td').length, on.querySelectorAll('col').length, 'a cell for every column');
    assert.ok(on.querySelector('col.entry-col-mark-w + col.entry-col-thumb-w'), 'the pictures stand at the row\'s left, after its mark');
    assert.equal(on.querySelector('[data-entry-thumb-head]')?.getAttribute('aria-label'), STR.thumbHead);
    assert.equal(off.querySelector('[data-entry-thumb-head], .entry-thumb-cell, .entry-col-thumb-w'), null);
    const screen = new JSDOM(entryScreenHtml(STR)).window.document;
    const pick = screen.querySelector('[data-cond="pictures"]');
    assert.equal(pick?.getAttribute('data-for'), 'table distribution', 'Pictures is a condition of the table and of the distribution');
    assert.ok(pick?.querySelector('input[type="checkbox"][data-action="entry-pictures"]'), 'a way to hide the pictures');
    assert.ok(screen.querySelector('.entry-table-wrap > [data-entry-thumbs][aria-hidden="true"]'), 'the pictures lie in a layer over the table, not in its cells (a row drawn again keeps its picture)');
});

test('the pictures turned off are remembered with the folder\'s session', () => {
    const files = new Set(['/f/a.wav']);
    assert.equal(readStoredSession({ version: SESSION_VERSION, pictures: false }, files)?.pictures, false);
    assert.equal(readStoredSession({ version: SESSION_VERSION }, files)?.pictures, undefined, 'a session of before says nothing: the pictures are on');
    assert.equal(readStoredSession({ version: SESSION_VERSION, pictures: 'no' }, files)?.pictures, undefined);
});
