import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { datasetRows, type DatasetRow, type FileInfo } from '../shared/dataset/datasetTable';
import { datasetRowsHtml, type DatasetScreenView } from '../webview/runtime/entry/entryTableHtml';
import { ENTRY_ROW_HEIGHT } from '../webview/runtime/common/listSizes';
import { writeKeptRows } from '../webview/runtime/entry/keptRows';

const strings = getStrings('en');
const files = ['/d/a.wav', '/d/b.wav', '/d/c.wav'];
/** The rows with the headers read so far (`info`): a file's length, sample rate and calibration arrive after its row is drawn. */
const rowsWith = (info: ReadonlyMap<string, FileInfo>): DatasetRow[] => datasetRows(files, '/d', new Map(), new Map(files.map(file => [file, 1])), path => info.get(path));
const rows = rowsWith(new Map());
const view = (info: ReadonlyMap<string, FileInfo>, extra: Partial<DatasetScreenView> = {}): DatasetScreenView => ({
    rows: rowsWith(info), group: 'none', value: 'none', mode: 'all', unmatched: [], filtered: new Set(),
    columns: {
        name: { id: 'name', label: 'File', numeric: false }, ch: { id: 'ch', label: 'ch', numeric: true },
        info: [{ id: 'duration', label: 'Length [s]', numeric: true }, { id: 'fs', label: 'fs [Hz]', numeric: true }, { id: 'calibration', label: 'Calibration', numeric: false }],
    },
    filters: [], sort: { column: 'name', descending: false }, slots: [null, null, null, null], focused: null, playing: null, memo: new Map(), ...extra,
});
const header = (durationS: number): FileInfo => ({ durationS, sampleRate: 48000, calibrated: false, calibration: 'Uncalibrated' });
const tbody = (): HTMLElement => {
    const { document } = new JSDOM('<table><tbody></tbody></table>').window;
    return document.querySelector('tbody')!;
};
const write = (body: HTMLElement, screen: DatasetScreenView, first = 0, last = rows.length): void => writeKeptRows(body, datasetRowsHtml(screen, first, last, ENTRY_ROW_HEIGHT, strings));
const infoCells = (body: HTMLElement): string[][] => [...body.querySelectorAll('tr.entry-row')].map(row => [...row.querySelectorAll('.entry-col-info')].map(cell => cell.textContent ?? ''));

test('a file\'s information that arrives goes into the cells that were drawn while its header was not read: no row or cell is drawn anew (#781)', () => {
    const body = tbody();
    write(body, view(new Map()));
    const cells = [...body.querySelectorAll('tr.entry-row td')];
    assert.deepEqual(infoCells(body), [['—', '—', '—'], ['—', '—', '—'], ['—', '—', '—']]);
    write(body, view(new Map([['/d/a.wav', header(2)]])));
    write(body, view(new Map(files.map((file, index) => [file, header(2 + index * 10)]))));
    assert.deepEqual(infoCells(body), [['2.00', '48000', 'Uncalibrated'], ['12.0', '48000', 'Uncalibrated'], ['22.0', '48000', 'Uncalibrated']]);
    const now = [...body.querySelectorAll('tr.entry-row td')];
    assert.equal(now.length, cells.length);
    assert.ok(now.every((cell, index) => cell === cells[index]), 'each cell is the one drawn while its header was not read');
});

test('the rows end as the markup says: a focused row\'s class, a row scrolled out and its spacer, attributes the runtime added taken off', () => {
    const body = tbody();
    write(body, view(new Map()));
    const second = body.querySelector('tr[data-key="/d/b.wav"]')!;
    second.classList.add('is-linked');
    // Scrolled by one row: the first row becomes a spacer, the other two stay the same elements.
    write(body, view(new Map(), { focused: '/d/c.wav' }), 1, 3);
    assert.equal(body.querySelector('tr[data-key="/d/b.wav"]'), second, 'a row still drawn is kept');
    assert.equal(second.classList.contains('is-linked'), false, 'what the runtime added after the last write is taken off, as a rewrite would');
    assert.equal(body.querySelector('tr[data-key="/d/a.wav"]'), null);
    assert.equal(body.firstElementChild!.className, 'entry-spacer-row');
    assert.equal((body.firstElementChild as HTMLElement).style.height, `${ENTRY_ROW_HEIGHT}px`);
    assert.ok(body.querySelector('tr[data-key="/d/c.wav"]')!.classList.contains('is-focused'));
    // The DOM is exactly what a fresh write of the same markup gives.
    const fresh = tbody();
    fresh.innerHTML = datasetRowsHtml(view(new Map(), { focused: '/d/c.wav' }), 1, 3, ENTRY_ROW_HEIGHT, strings);
    assert.equal(body.innerHTML, fresh.innerHTML);
});

test('rows sorted anew keep their elements in the new order', () => {
    const body = tbody();
    write(body, view(new Map()));
    const before = new Map([...body.querySelectorAll<HTMLElement>('tr.entry-row')].map(row => [row.dataset.key!, row]));
    write(body, view(new Map(), { rows: [...rows].reverse(), sort: { column: 'name', descending: true } }));
    const after = [...body.querySelectorAll<HTMLElement>('tr.entry-row')];
    assert.deepEqual(after.map(row => row.dataset.key), ['/d/c.wav', '/d/b.wav', '/d/a.wav']);
    assert.ok(after.every(row => before.get(row.dataset.key!) === row));
    assert.equal(body.children.length, 3);
});

test('a recording listed under a set and by itself: only the line the focus is on is drawn as focused', () => {
    const [a, b] = rows, lines = [{ ...a, inSet: 'x' }, a, b];
    const focused = (extra: Partial<DatasetScreenView>): string[] => {
        const body = tbody();
        const drawn = view(new Map(), { lines, focused: a.key, ...extra });
        write(body, drawn, 0, drawn.lines!.length);
        const on = [...body.querySelectorAll('tr.is-focused')];
        assert.deepEqual([on.length, body.querySelectorAll('[aria-selected="true"]').length, body.querySelectorAll('.entry-mark[tabindex="0"]').length], [1, 1, 1], 'Rule: one line is the focused one, for the eye, the screen reader and Tab. Fix: focusedLine() in src/webview/runtime/entry/entryTableHtml.ts');
        return on.map(row => row.getAttribute('data-in-set') ?? 'itself');
    };
    assert.deepEqual(focused({ focusedInSet: 'x' }), ['x']);
    assert.deepEqual(focused({}), ['itself']);
    assert.deepEqual(focused({ focusedInSet: 'closed' }), ['x'], 'no longer listed there: its first line');
    assert.deepEqual(focused({ lines: [lines[0], b] }), ['x'], 'its own line folded away: the one under the set');
});

test('a row that stays is not taken out of the page when rows before it go or come: a button pressed while the list scrolls keeps its click (#1483)', async () => {
    const body = tbody(), { MutationObserver } = body.ownerDocument.defaultView!;
    write(body, view(new Map()));
    const last = body.querySelector('tr[data-key="/d/c.wav"]')!, left: Node[] = [];
    const seen = new MutationObserver(changes => { for (const change of changes) left.push(...change.removedNodes); });
    seen.observe(body, { childList: true });
    write(body, view(new Map()), 2, 3);
    write(body, view(new Map()), 0, 3);
    await new Promise(resolve => { setTimeout(resolve, 0); });
    seen.disconnect();
    assert.ok(body.contains(last));
    assert.ok(left.length > 0 && !left.includes(last), 'Rule: a row kept is not moved. Fix: writeKeptRows() in src/webview/runtime/entry/keptRows.ts takes out the rows gone before it puts in the new ones');
});
