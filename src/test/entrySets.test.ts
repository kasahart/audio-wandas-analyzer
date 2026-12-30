/** Sets of recordings the user made: a name and its rows, listed and compared as a condition is (docs/design-spec.md D11, #1399). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { conditionKey, conditionOf, isCondition, setKey, setOf } from '../shared/dataset/conditions';
import { datasetRows, type DatasetRow, type GroupId } from '../shared/dataset/datasetTable';
import { createEntryLines } from '../webview/runtime/entry/entryLines';
import { createEntrySets, readStoredSets } from '../webview/runtime/entry/entrySets';

const PATHS = ['/d/a_10.wav', '/d/a_2.wav', '/d/b_1.wav', '/d/c_1.wav'];
const PLAN = new Map(PATHS.map(path => [path, { plan: path[3] }]));
const FIX = 'Fix: src/webview/runtime/entry/entrySets.ts';

function setup(options: { channels?: Map<string, number>; unread?: string[]; group?: GroupId; shown?: string[] } = {}) {
    const state = { channels: options.channels ?? new Map(PATHS.map(path => [path, 1])), slots: [] as (string | null)[], base: null as string | null, tracksOnly: false };
    const excluded = new Set<string>(), unread = options.unread ?? [];
    const rowsNow = (): DatasetRow[] => datasetRows(PATHS.filter(path => !unread.includes(path)), '/d', PLAN, state.channels);
    const sets = createEntrySets({ rowOf: key => rowsNow().find(row => row.key === key), unread: () => datasetRows(unread, '/d', PLAN, new Map()), excluded, rows: rowsNow });
    const shown = (): DatasetRow[] => rowsNow().filter(row => !excluded.has(row.key) && (options.shown ?? PATHS).includes(row.filePath));
    const lines = createEntryLines({
        chosen: () => ({ group: options.group ?? 'none', value: 'none', sort: { column: 'name', descending: false }, mode: 'all', tracksOnly: state.tracksOnly }),
        sets, baseCondition: () => state.base, all: rowsNow, unread: () => datasetRows(unread, '/d', PLAN, new Map()), filtered: shown, pool: shown, shown, slots: () => state.slots, blank: 'blank',
    });
    const said = (): string[] | null => { lines.reset(); return lines.lines()?.map(line => (line.condition ? `${line.name} ${line.condition.count}` : `${line.inSet ? '> ' : ''}${line.name}`)) ?? null; };
    return { sets, lines, said, rows: rowsNow, state, excluded };
}

test('a set\'s key is a condition\'s, of no grouping of the table', () => {
    assert.ok(isCondition(setKey('x')));
    assert.deepEqual(conditionOf(setKey('Plan A · 1500')), { group: 'set', name: 'Plan A · 1500' });
    assert.equal(setOf(setKey('x')), 'x');
    assert.equal(setOf(conditionKey('csv:plan', 'x')), null);
    assert.equal(setOf('/d/a.wav'), null);
});

test('sets are listed over the rest, whatever is filtered, and opened to their recordings', () => {
    const { sets, lines, said, rows, state } = setup({ shown: ['/d/c_1.wav'] });
    assert.equal(said(), null);
    const key = sets.make('two', rows().slice(0, 2));
    assert.deepEqual(said(), ['two 2', 'c_1.wav'], `Rule: a filter does not narrow a set. ${FIX}`);
    lines.toggle(key);
    assert.deepEqual(said(), ['two 2', '> a_2.wav', '> a_10.wav', 'c_1.wav']);
    state.tracksOnly = true;
    assert.equal(said(), null, 'what is compared only: this one is not');
    state.base = key;
    assert.deepEqual(said()?.[0], 'two 2');
    assert.ok(!lines.gone(key, []));
    sets.dissolve(key);
    assert.ok(lines.gone(key, []));
    assert.equal(said(), null);
});

test('beside the conditions of a grouping, and sharing recordings with them and with each other', () => {
    const { sets, said, rows, lines } = setup({ group: 'csv:plan' });
    lines.pick('csv:plan');
    const one = sets.make('x', rows().slice(0, 3)), two = sets.make('y', rows().slice(2));
    assert.deepEqual(said(), ['x 3', 'y 2', 'a 2', 'b 1', 'c 1']);
    assert.ok(lines.members(one).some(row => row.key === lines.members(two)[0].key));
});

test('the same set again is that set; another of its name has a number', () => {
    const { sets, rows } = setup();
    const key = sets.make('x', rows().slice(0, 2));
    assert.equal(sets.make('x', rows().slice(0, 2)), key);
    assert.equal(setOf(sets.make('x', rows().slice(1, 3))), 'x (2)');
    assert.equal(sets.keys().length, 2);
});

test('a recording taken out is in no set, one that cannot be read stays a member, two channels are one recording', () => {
    const { sets, lines, rows, excluded } = setup({ unread: ['/d/b_1.wav'], channels: new Map([['/d/a_10.wav', 2], ['/d/a_2.wav', 1], ['/d/c_1.wav', 1]]) });
    const key = sets.make('x', [...rows(), ...datasetRows(['/d/b_1.wav'], '/d', PLAN, new Map())]);
    assert.deepEqual(sets.members(key).map(row => row.name).sort(), ['a_10.wav', 'a_2.wav', 'b_1.wav', 'c_1.wav']);
    excluded.add('/d/c_1.wav');
    assert.equal(sets.members(key).length, 3);
    for (const row of sets.channelRows(key)) excluded.add(row.key);
    assert.deepEqual([sets.keys(), lines.gone(key, [])], [[], true], `Rule: a set with no recording left is not listed, compared or the base, as a condition is not. ${FIX} keys(), has()`);
    excluded.clear();
    assert.deepEqual(sets.keys(), [key], 'taken out no more, they are its recordings again');
});

test('a set comes back with the folder\'s session: before the channels are known, and with a file not there kept for later', () => {
    const first = setup({ channels: new Map([['/d/a_10.wav', 2], ['/d/a_2.wav', 2]]) });
    first.sets.make('ch 2', first.rows().filter(row => row.ch === 2));
    const stored = readStoredSets(JSON.parse(JSON.stringify(first.sets.stored())));
    const again = setup({ channels: new Map() });
    again.sets.restore([{ name: stored[0].name, rows: [...stored[0].rows, '/d/elsewhere.wav'] }]);
    const key = setKey('ch 2');
    assert.equal(again.sets.members(key).length, 2, `Rule: a set is kept with the folder. ${FIX}`);
    again.state.channels = new Map([['/d/a_10.wav', 2], ['/d/a_2.wav', 2]]);
    assert.deepEqual(again.sets.members(key).map(row => row.ch), [2, 2]);
    assert.equal(again.sets.stored()[0].rows.length, 3);
    assert.deepEqual(readStoredSets([null, { name: 1, rows: [] }, { name: 'x', rows: [3] }]), []);
    assert.deepEqual(readStoredSets('x'), []);
});

test('as a base a set has every channel of its recordings: the base is of the channel compared with it', () => {
    const { sets, rows, excluded } = setup({ channels: new Map([['/d/a_10.wav', 2], ['/d/a_2.wav', 2]]) });
    const key = sets.make('x', rows().filter(row => row.name.startsWith('a_') && row.ch === 1));
    assert.deepEqual(sets.channelRows(key).map(row => row.key), ['/d/a_10.wav#ch1', '/d/a_10.wav#ch2', '/d/a_2.wav#ch1', '/d/a_2.wav#ch2'], `Rule: a base is of the compared channel. ${FIX} channelRows()`);
    excluded.add('/d/a_2.wav#ch2');
    assert.equal(sets.channelRows(key).length, 3);
});
