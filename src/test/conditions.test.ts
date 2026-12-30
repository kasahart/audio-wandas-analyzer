/** Conditions: a set of recordings listed and compared as one (docs/design-spec.md D11, #1399). */
import assert from 'node:assert/strict';
import test from 'node:test';
import { conditionKey, conditionOf, conditionRows, isCondition, makesConditions, subjectOf } from '../shared/dataset/conditions';
import { datasetRows, fileOfKey, filteredRows, lineKey, rowKey, type DatasetFilter, type DatasetRow, type GroupId } from '../shared/dataset/datasetTable';
import { comparedSets } from '../webview/runtime/compare/comparedSets';
import { createEntryLines } from '../webview/runtime/entry/entryLines';
import { createEntryPools } from '../webview/runtime/entry/entryPools';

const PATHS = ['/d/a_10.wav', '/d/a_2.wav', '/d/a_1.wav', '/d/b_1.wav', '/d/b_2.wav', '/d/c_1.wav'];
const PLAN = new Map(PATHS.map((path, at) => [path, { plan: path[3], load: String([5, 1, 2, 9, 8, 0][at]) }]));
const rows = datasetRows(PATHS, '/d', PLAN, new Map(PATHS.map(path => [path, path.endsWith('b_1.wav') ? 2 : 1])));
const [A, B, C] = ['a', 'b', 'c'].map(name => conditionKey('csv:plan', name));

const NO_SETS = { sets: { keys: () => [], has: () => false, members: () => [] }, baseCondition: () => null };

function linesOf(group: GroupId, options: { own?: boolean; filters?: DatasetFilter[]; slots?: string[]; sort?: string; unread?: readonly DatasetRow[] } = {}) {
    const filtered = filteredRows({ rows, filters: options.filters ?? [], excluded: new Set() });
    const lines = createEntryLines({
        chosen: () => ({ group, value: 'csv:load', sort: { column: options.sort ?? 'name', descending: false }, mode: 'all', tracksOnly: false }),
        all: () => rows.filter(row => !options.unread?.includes(row)), unread: () => options.unread ?? [], filtered: () => filtered, pool: () => filtered, shown: () => filtered, slots: () => options.slots ?? [], blank: 'blank', ...NO_SETS,
    } as Parameters<typeof createEntryLines>[0]);
    lines.pick(group, options.own ?? true);
    return lines;
}
const said = (lines: readonly DatasetRow[] | null): string[] | null => lines && lines.map(line => (line.condition ? `${line.name} ${line.condition.count}` : `  ${line.name}`));

test('a condition\'s key says its grouping and its name, whatever is in them, and is no recording\'s', () => {
    for (const name of ['a', '', 'Plan "A" · 1500', '条件#ch2', ']']) assert.deepEqual(conditionOf(conditionKey('csv:plan', name)), { group: 'csv:plan', name });
    assert.equal(conditionOf('/d/a_1.wav#ch1'), null);
    assert.equal(conditionOf('condition:{'), null);
    assert.ok(isCondition(A) && !isCondition(PATHS[0]));
});

test('a condition is its recordings, each once however many channels it has, in the order of their names', () => {
    assert.deepEqual(conditionRows(A, rows).map(row => row.name), ['a_1.wav', 'a_2.wav', 'a_10.wav']);
    assert.deepEqual(conditionRows(B, rows).map(row => row.name), ['b_1.wav', 'b_2.wav'], 'Rule: N is of recordings, not of channels. Fix: onePerFile() in conditions.ts');
    assert.ok(makesConditions(rows, 'csv:plan') && !makesConditions(rows, 'none') && !makesConditions(rows, 'ch'));
    assert.ok(!makesConditions(rows.filter(row => row.attributes?.plan === 'a'), 'csv:plan'), 'one group sets nothing apart');
});

test('grouped by the user the conditions are listed closed, but for one with a recording compared; grouped by the page itself, opened', () => {
    const fix = 'Fix: grouping() in src/webview/runtime/entry/entryLines.ts';
    assert.deepEqual(said(linesOf('csv:plan').lines()), ['a 3', 'b 2', 'c 1']);
    assert.deepEqual(said(linesOf('csv:plan', { slots: ['/d/c_1.wav'] }).lines()), ['a 3', 'b 2', 'c 1', '  c_1.wav'], `Rule: what is compared stays listed. ${fix}`);
    assert.equal(linesOf('csv:plan', { own: false }).lines()?.length, 3 + rows.length, `Rule: a folder opens on its recordings. ${fix}`);
    assert.equal(linesOf('none').lines(), null);
    const lines = linesOf('csv:plan');
    lines.lines();
    lines.toggle(B);
    assert.deepEqual(said(lines.lines()), ['a 3', 'b 2', '  b_1.wav', '  b_1.wav', '  b_2.wav', 'c 1']);
    lines.toggle(B);
    lines.reveal(rows.find(row => row.filePath === '/d/c_1.wav'));
    assert.deepEqual(said(lines.lines()), ['a 3', 'b 2', 'c 1', '  c_1.wav']);
});

test('a filter narrows every condition, one left with no recording is not listed, and one the folder no longer has is gone', () => {
    const lines = linesOf('csv:plan', { filters: [{ column: 'csv:load', kind: 'range', low: 2, high: 9, closed: true }] });
    assert.deepEqual(said(lines.lines()), ['a 2', 'b 2'], 'Rule: a filter applies to every condition. Fix: lines() in entryLines.ts');
    assert.deepEqual(lines.members(A).map(row => row.name), ['a_1.wav', 'a_10.wav']);
    assert.equal(lines.row(C), undefined);
    assert.deepEqual(lines.row(A)?.condition?.span, { low: 2, high: 5 });
    assert.ok(!lines.gone(C, ['csv:plan']), 'filtered away is not gone: it is back with the filter off');
    assert.ok(lines.gone(C, ['none']) && lines.gone(conditionKey('csv:plan', 'd'), ['csv:plan']) && !lines.gone('/d/x.wav', []));
    assert.ok(!linesOf('csv:plan', { unread: conditionRows(C, rows) }).gone(C, ['csv:plan']), 'Rule: recordings that could not be read are left out of no comparison unsaid (docs/display-rules/R06.md). Fix: gone() in entryLines.ts');
});

test('sorted by a value the conditions come as their first recording does', () => {
    const sorted = [...rows].sort((a, b) => Number(a.attributes?.load) - Number(b.attributes?.load));
    const lines = createEntryLines({
        chosen: () => ({ group: 'csv:plan', value: 'csv:load', sort: { column: 'value', descending: false }, mode: 'all', tracksOnly: false }),
        all: () => rows, unread: () => [], filtered: () => sorted, pool: () => sorted, shown: () => sorted, slots: () => [], blank: 'blank', ...NO_SETS,
    });
    lines.pick('csv:plan');
    assert.deepEqual(said(lines.lines()), ['c 1', 'a 3', 'b 2']);
});

test('a condition holds the recordings that could not be read, and listed by condition the base is taken within every filter', () => {
    const filters: DatasetFilter[] = [{ column: 'csv:load', kind: 'range', low: 2, high: 9, closed: true }];
    const pools = (conditions: boolean) => createEntryPools({
        rows: () => rows, filters: () => filters, value: () => 'csv:load', excluded: new Set(), listsConditions: () => conditions, unread: () => ['/d/a_3.wav'], rootPath: () => '/d',
        attributes: () => new Map([['/d/a_3.wav', { plan: 'a', load: '3' }]]), channels: new Map(),
    });
    assert.deepEqual(conditionRows(A, pools(true).conditionPool()).map(row => row.name), ['a_1.wav', 'a_3.wav', 'a_10.wav'], 'Rule: one that failed is counted as failed, not left out unsaid. Fix: withUnread() in entryPools.ts');
    const rule = 'Rule: the base condition has as many recordings as its line in the list. Fix: baseFilters() in entryPools.ts';
    assert.deepEqual([pools(true).baseFilters().length, conditionRows(A, pools(true).basePool()).length], [1, 3], rule);
    // Listing recordings, the filter on the value shown does not narrow the base.
    assert.deepEqual([pools(false).baseFilters().length, conditionRows(A, pools(false).basePool()).length], [0, 4]);
});

test('a condition is asked for a recording at a time: one compared beside its condition is there once, and one that could not be read is declared, not asked', () => {
    const sets = comparedSets([
        { key: '/d/a_1.wav', filePath: '/d/a_1.wav', color: 'red' },
        { key: A, filePath: A, color: 'blue', members: [{ key: '/d/a_1.wav', read: true }, { key: '/d/a_2.wav', read: true }, { key: '/d/a_3.wav', read: false }] },
    ]);
    assert.deepEqual(sets.recordings.map(track => [track.key, track.color]), [['/d/a_1.wav', 'red'], ['/d/a_2.wav', 'blue']]);
    assert.deepEqual([[...sets.added], [...sets.unread]], [['/d/a_2.wav'], ['/d/a_3.wav']]);
    assert.deepEqual([sets.of(A), sets.declared(A).length, sets.of('/d/a_1.wav')], [['/d/a_1.wav', '/d/a_2.wav'], 3, ['/d/a_1.wav']]);
    assert.deepEqual([sets.isSet(A), sets.isSet('/d/a_1.wav'), sets.isSet(null), sets.most], [true, false, false, { count: 2, declared: 3 }]);
    const lanes = 'Rule: with a condition compared, its base is drawn a recording at a time too (docs/display-rules/R06.md). Fix: src/webview/runtime/compare/comparedSets.ts withBase()';
    assert.deepEqual(sets.withBase(sets.recordings, ['/d/b_1.wav', '/d/a_1.wav']).map(track => track.key), ['/d/b_1.wav', '/d/a_1.wav', '/d/a_2.wav'], lanes);
    const alone = comparedSets([{ key: '/d/a_1.wav', filePath: '/d/a_1.wav', color: 'red' }]);
    assert.deepEqual(alone.withBase(alone.recordings, ['/d/b_1.wav']).map(track => track.key), ['/d/a_1.wav'], 'a lone recording is measured from its base group\'s median, no lane of it');
});

test('a line that may be a condition is not read as a recording: that does not compile until its kind is asked', () => {
    const rule = 'Rule: a condition has no file. Fix: ask isCondition first, or take subjectOf (src/shared/dataset/conditions.ts)';
    const condition = conditionKey('prefix', 'a#ch2'), line = lineKey(condition), channel = rowKey('/d/a.wav', 2, 2);
    // @ts-expect-error A condition is no recording.
    fileOfKey(condition);
    // @ts-expect-error A line may be a condition. (This passing the compiler means that LineKey no longer tells the two apart.)
    fileOfKey(line);
    assert.equal(fileOfKey(channel), '/d/a.wav');
    assert.deepEqual([subjectOf(line), subjectOf(channel)], [condition, '/d/a.wav'], rule);
});
