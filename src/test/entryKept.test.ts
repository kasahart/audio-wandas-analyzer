/** The table's part of a comparison kept under a name (#1479): what it holds, what of it is not here, and putting it back. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { conditionKey, conditionRows, setKey } from '../shared/dataset/conditions';
import { datasetRows, filteredRows, groupOf, lineKey, type DatasetFilter, type DatasetRow, type LineKey, type ValueId } from '../shared/dataset/datasetTable';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';
import { createComparisonState } from '../webview/state/comparison';
import { settledKey } from '../webview/runtime/common/entrySlots';
import type { KeptTable, KeptView } from '../webview/runtime/common/keptComparison';
import { createEntryKept, readKept } from '../webview/runtime/entry/entryKept';
import { createEntrySets } from '../webview/runtime/entry/entrySets';

const PATHS = ['/d/a_1.wav', '/d/a_2.wav', '/d/b_1.wav', '/d/b_2.wav'];
const RECIPE = { schema: 'wandas.recipe', version: 2, inputs: [{ id: 'in', name: 'signal', kind: 'frame' }], nodes: [], output: 'in' } as unknown as RecipeDocument;
const VIEW: KeptView = { region: { start: 1, end: 2 }, band: { low: 100, high: 200, off: true }, offsets: [['/d/a_1.wav', 0.5]], recipe: RECIPE, stage: null };
const A = conditionKey('prefix', 'a'), B = conditionKey('prefix', 'b');
const FIX = 'Fix: src/webview/runtime/entry/entryKept.ts';

function setup() {
    const comparison = createComparisonState(), excluded = new Set<string>();
    const folder = { files: [...PATHS], channels: new Map<string, number>(PATHS.map(path => [path, 1])) };
    let table: KeptTable = { value: 'none', group: 'none', groupPicked: false, filters: [] };
    const rows = (): DatasetRow[] => datasetRows(folder.files, '/d', new Map(), folder.channels);
    const through = (filters: readonly DatasetFilter[]): DatasetRow[] => filteredRows({ rows: rows(), filters: [...filters], excluded });
    const sets = createEntrySets({ rowOf: key => rows().find(row => row.key === key), unread: () => [], excluded, rows });
    const kept = createEntryKept({
        comparison, sets, rows, through, excluded, isListed: file => folder.files.includes(file),
        settled: key => settledKey(lineKey(key), new Set(rows().map(row => row.key)), folder.channels),
        groups: () => ['prefix', 'none'], table: () => ({ ...table, filters: [...table.filters] }), list: next => { if (next) table = next; },
        compare: (slots, compared) => { comparison.setSlots(slots); comparison.setCompared(compared); },
        conditionFiles: key => (sets.has(key) ? sets.members(key) : conditionRows(key, through(table.filters))).map(row => row.filePath),
        baseFiles: () => through(table.filters).filter(row => groupOf(row, table.group) === comparison.baseGroup()).map(row => row.filePath),
        nameOf: key => key.replace('/d/', ''), fileTitle: file => file.replace('/d/', ''), blank: 'blank', changed: () => undefined,
    });
    const compare = (...slots: (string | null)[]): void => comparison.setSlots(slots.map(key => (key === null ? null : lineKey(key))));
    return { comparison, excluded, folder, sets, kept, compare, table: () => table, group: (next: Partial<KeptTable>) => { table = { ...table, ...next }; } };
}
const filter = (...values: string[]): DatasetFilter => ({ column: 'name', kind: 'values', values });

test('recordings against a recording are kept without the table, which stays as it is when they come back', () => {
    const { comparison, kept, compare, group, table } = setup();
    compare(PATHS[0], PATHS[2]);
    group({ group: 'prefix', filters: [filter('a_1.wav')] });
    assert.equal(kept.add('one', VIEW), 'one');
    assert.equal(kept.list()[0].place.table, null, `Rule: a comparison that does not depend on the table does not change it. ${FIX}`);
    group({ group: 'none', filters: [] });
    compare(PATHS[1], PATHS[3], PATHS[2]);
    kept.put(kept.list()[0].place);
    assert.deepEqual(comparison.slots().slice(0, 4), [PATHS[0], PATHS[2], null, null].slice(0, comparison.slots().length));
    assert.equal(table().group, 'none');
    assert.ok(kept.same(kept.now(), kept.list()[0].place));
});

test('conditions and a base group come back with the grouping and the filters they are made by, and say what is another', () => {
    const { comparison, folder, kept, compare, group, table } = setup();
    group({ group: 'prefix', groupPicked: true });
    comparison.setBaseGroup('a');
    compare(null, B);
    kept.add('groups', VIEW);
    const { place } = kept.list()[0];
    assert.deepEqual(place.members, [[B, [PATHS[2], PATHS[3]]], ['', [PATHS[0], PATHS[1]]]]);
    group({ group: 'none', filters: [filter('b_1.wav')] });
    comparison.setBaseGroup(null);
    compare(PATHS[0], PATHS[1]);
    assert.deepEqual(kept.notHere(place), []);
    kept.put(place);
    assert.equal(table().group, 'prefix');
    assert.deepEqual(table().filters, []);
    assert.equal(comparison.baseGroup(), 'a');
    assert.equal(comparison.slots()[1], B);
    assert.deepEqual(kept.changes(place, kept.now()), { gone: [], more: 0 });
    // A recording fewer in one, one more in the other: it is gone back to, and what differs is said.
    folder.files = [PATHS[0], PATHS[1], '/d/a_3.wav', PATHS[2]];
    assert.deepEqual(kept.notHere(place), []);
    assert.deepEqual(kept.changes(place, kept.now()), { gone: ['b_2.wav'], more: 1 });
    folder.files = [PATHS[2], PATHS[3]];
    assert.deepEqual(kept.notHere(place), [{ name: 'a', why: 'gone' }], `Rule: a base that is not here is named. ${FIX}`);
});

test('the base group is narrowed as the table narrows it: the shown value is part of the comparison, and a base it empties is not here', () => {
    const { comparison, excluded, kept, compare, group } = setup();
    // Recordings listed: the filter on the value shown is not the base's.
    group({ value: 'name' as ValueId, filters: [filter('a_1.wav')] });
    comparison.setBaseGroup('');
    compare(null, PATHS[2]);
    kept.add('against all', VIEW);
    assert.ok(kept.same(kept.now(), kept.list()[0].place));
    group({ value: 'none' });
    assert.ok(!kept.same(kept.now(), kept.list()[0].place), `Rule: a base of other recordings is another comparison. ${FIX}`);
    // Conditions listed: every filter is.
    group({ group: 'prefix', value: 'name' as ValueId, filters: [filter('a_1.wav', 'b_1.wav', 'b_2.wav')] });
    comparison.setBaseGroup('a');
    compare(null, B);
    kept.add('against a', VIEW);
    const { place } = kept.list()[1];
    assert.deepEqual(kept.notHere(place), []);
    excluded.add(PATHS[0]);
    assert.deepEqual(kept.notHere(place), [{ name: 'a', why: 'gone' }], `Rule: a base with no recording left is named, and nothing is changed. ${FIX}`);
});

test('what is not here is named: a recording not listed, one left out, a channel gone', () => {
    const { excluded, folder, kept, compare } = setup();
    compare(PATHS[0], PATHS[1], PATHS[2], `${PATHS[3]}#ch2`);
    folder.channels.set(PATHS[3], 2);
    kept.add('three', VIEW);
    const { place } = kept.list()[0];
    assert.deepEqual(kept.notHere(place), []);
    folder.files = folder.files.filter(path => path !== PATHS[1]);
    excluded.add(PATHS[2]);
    folder.channels.set(PATHS[3], 1);
    assert.deepEqual(kept.notHere(place), [{ name: 'a_2.wav', why: 'gone' }, { name: 'b_1.wav', why: 'excluded' }, { name: 'b_2.wav ch2', why: 'gone' }], FIX);
    // (The base is chosen by itself: left out of the list, it is the base all the same.)
    excluded.clear();
    excluded.add(PATHS[0]);
    assert.ok(!kept.notHere(place).some(item => item.name === 'a_1.wav'));
});

test('a set ungrouped meanwhile is made again, beside another of its name, and goes when the change is taken back', () => {
    const { comparison, sets, kept, compare } = setup();
    const key = sets.make('mine', [{ key: lineKey(PATHS[0]) }, { key: lineKey(PATHS[2]) }]);
    compare(PATHS[3], key);
    kept.add('set', VIEW);
    const { place } = kept.list()[0];
    assert.deepEqual(kept.put(place), [], 'there already');
    sets.dissolve(key);
    const other = sets.make('mine', [{ key: lineKey(PATHS[1]) }]);
    const made = kept.put(place);
    assert.deepEqual(made, [setKey('mine (2)')]);
    assert.equal(comparison.slots()[1] as LineKey, setKey('mine (2)'));
    assert.deepEqual(sets.members(other).map(row => row.filePath), [PATHS[1]], 'the other of that name is as it was');
    kept.dissolve(made);
    assert.deepEqual(sets.stored().map(own => own.name), ['mine']);
});

test('a name in use gets a number, a removed one goes back to its place, and the session holds them as they were', () => {
    const { kept, compare, group } = setup();
    compare(null, A);
    group({ group: 'prefix', filters: [{ column: 'duration', kind: 'range', low: 2, high: Infinity }] });
    assert.deepEqual([kept.add('x', VIEW), kept.add('x', VIEW), kept.add('y', VIEW)], ['x', 'x (2)', 'y']);
    assert.equal(kept.rename(kept.list()[2], 'x'), 'x (3)');
    assert.equal(kept.rename(kept.list()[2], 'x (3)'), 'x (3)', 'its own name is free to it');
    const back = kept.remove(kept.list()[1]);
    assert.deepEqual(kept.list().map(item => item.name), ['x', 'x (3)']);
    back();
    assert.deepEqual(kept.list().map(item => item.name), ['x', 'x (2)', 'x (3)']);
    const recipe = { ...RECIPE, nodes: [{ id: 'n', operation: 'wandas.audio.welch', version: 3, inputs: ['in'], params: { $type: 'map', entries: [] } }], output: 'n' };
    const stored = kept.list().map(item => ({ ...item, view: { ...item.view, recipe } }));
    assert.deepEqual(readKept(JSON.parse(JSON.stringify(stored))), stored, 'an open end of a range too, which JSON has no number for');
    assert.deepEqual(readKept([null, {}, { name: 'z', place: {}, view: {} }, { ...stored[0], place: { ...stored[0].place, slots: [PATHS[0]] } }]), [], 'one with nothing compared is none');
    assert.deepEqual(readKept('x'), []);
});
