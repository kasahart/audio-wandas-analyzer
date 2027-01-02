import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { ALL_BASE, conditionKey, conditionRows, onePerFile, setKey, setOf } from '../shared/dataset/conditions';
import { datasetRows, fileOfKey, type DatasetRow, type GroupId, type LineKey } from '../shared/dataset/datasetTable';
import { channelOfRow, createEntryBase, type EntryBase } from '../webview/runtime/entry/entryBase';
import { regionCells } from '../webview/runtime/common/reportRow';
import { countedSet } from '../webview/runtime/common/figureModel';

const strings = getStrings('en');

/** Six recordings of two lines (a CSV column); run6 is of two channels, the others of one. */
function table(options: { slots: (string | null)[]; group?: GroupId; baseGroup?: string | null; baseOwn?: boolean; conditions?: boolean; pool?: (row: DatasetRow) => boolean; sets?: Record<string, string[]>; narrowedBy?: string[] }): { base: EntryBase; rows: DatasetRow[]; key(name: string, ch?: number): string } {
    const paths = [1, 2, 3, 4, 5, 6].map(n => `/d/run${n}.wav`);
    const attributes = new Map(paths.map((path, index) => [path, { line: index < 3 ? 'L1' : 'L2' }]));
    const rows = datasetRows(paths, '/d', attributes, new Map(paths.map(path => [path, path.endsWith('run6.wav') ? 2 : 1])));
    const key = (name: string, ch = 1): LineKey => rows.find(row => row.name === `${name}.wav` && row.ch === ch)!.key;
    const slots = options.slots.map(slot => { if (!slot) return null; const [name, ch] = slot.split('#'); return key(name, ch ? Number(ch) : 1); });
    const rowOf = (found: string | null): DatasetRow | undefined => rows.find(row => row.key === found);
    const setRows = (found: string): DatasetRow[] => (options.sets?.[setOf(found) ?? ''] ?? []).flatMap(name => rows.filter(row => row.name === `${name}.wav`));
    const base = createEntryBase({
        setRows,
        strings, slots: () => slots, rows: () => rows, rowOf, members: found => (setOf(found) === null ? conditionRows(found, rows) : onePerFile(setRows(found))), pool: () => rows.filter(options.pool ?? (() => true)),
        group: () => options.group ?? 'none', baseGroup: () => options.baseGroup ?? null, baseOwn: () => !!options.baseOwn, listsConditions: () => !!options.conditions, narrowedBy: () => options.narrowedBy ?? [],
        groupLabel: id => id.replace(/^csv:/, ''), rowName: found => { const row = rowOf(found)!; return (row.channels ?? 1) > 1 ? `${row.name} ch${row.ch}` : row.name; },
        fileName: path => path.slice(path.lastIndexOf('/') + 1),
    });
    return { base, rows, key };
}

test('a base is the slot-0 recording, else the compared recording\'s group without the compared ones: only which recordings, no value of them', () => {
    const file = table({ slots: ['run1', 'run2', null, null], group: 'csv:line' });
    const single = file.base.resolve('/d/run2.wav');
    assert.deepEqual(single.members, ['/d/run1.wav']);
    assert.equal(single.name, 'Base · run1.wav');
    assert.deepEqual(single.definition, { kind: 'file', file: 'run1.wav', channel: null, filters: [], files: ['run1.wav'] });
    assert.equal(file.base.text(), 'run1.wav');
    assert.equal(file.base.groupName(), null);
    // The same slots, asked for the group although slot 0 is filled: run2's line without run2 itself.
    assert.deepEqual(file.base.resolve('/d/run2.wav', true).members, ['/d/run1.wav', '/d/run3.wav']);

    const group = table({ slots: [null, 'run4', 'run5', null], group: 'csv:line' });
    const of = group.base.resolve('/d/run4.wav');
    assert.deepEqual(of.members, ['/d/run6.wav'], 'the line\'s recordings without the compared one and the other compared slot');
    assert.equal(of.name, 'Base group line L2');
    assert.deepEqual(of.definition, { kind: 'group', group: { column: 'line', name: 'L2' }, channel: null, filters: [], files: ['run6.wav'] });
    assert.equal(group.base.groupName(), 'L2');
    assert.equal(group.base.text(), 'Base group line L2');
    // The heading says why the median is of fewer than the line's recordings: its own compared ones are not in it.
    assert.equal(of.heading(countedSet(['/d/run6.wav'], [])), 'Base group line L2 · median of 1 · 2 compared left out');
    // What a base holds is which recordings and words: every field is a string, a path list or a channel number.
    assert.deepEqual(Object.keys(of).sort(), ['channel', 'definition', 'fewer', 'heading', 'members', 'name']);
});

test('a group chosen on the base select is the base whatever the compared row\'s group; ungrouped, every other recording is', () => {
    const chosen = table({ slots: [null, 'run4', null, null], group: 'csv:line', baseGroup: 'L1' });
    assert.deepEqual(chosen.base.resolve('/d/run4.wav').members, ['/d/run1.wav', '/d/run2.wav', '/d/run3.wav']);
    assert.equal(chosen.base.groupName(), 'L1');
    const all = table({ slots: [null, 'run4', null, null] });
    assert.deepEqual(all.base.resolve('/d/run4.wav').members, ['/d/run1.wav', '/d/run2.wav', '/d/run3.wav', '/d/run5.wav', '/d/run6.wav']);
    assert.equal(all.base.resolve('/d/run4.wav').name, 'Base group All');
    assert.equal(all.base.groupName(), null);
});

test('the median of every recording is the base whatever the table is grouped by, with conditions listed too (#1560)', () => {
    const rule = 'Rule: the median of all stays the base when the grouping changes (docs/design-spec.md D11). Fix: ofAll() in src/webview/runtime/entry/entryBase.ts';
    const plain = table({ slots: [null, 'run4', null, null] }).base.resolve('/d/run4.wav');
    for (const conditions of [false, true]) {
        const { base } = table({ slots: [null, 'run4', null, null], group: 'csv:line', baseGroup: ALL_BASE, conditions });
        const { members, name, definition } = base.resolve('/d/run4.wav');
        assert.deepEqual({ members, name, definition }, { members: plain.members, name: plain.name, definition: plain.definition }, rule);
        assert.deepEqual([base.asked(), base.groupName()], [false, null], rule);
    }
});

test('the base is taken within the table\'s filters and exclusions (the pool), and its name says which', () => {
    const narrowed = table({ slots: [null, 'run1', null, null], group: 'csv:line', pool: row => row.name !== 'run3.wav', narrowedBy: ['name: run'] });
    const of = narrowed.base.resolve('/d/run1.wav');
    assert.deepEqual(of.members, ['/d/run2.wav']);
    assert.equal(of.name, 'Base group line L1 (within name: run)');
    assert.deepEqual(of.definition.filters, ['name: run']);
});

test('a channel row is compared as its channel: the base is of that channel, and recordings without it are named as left out', () => {
    const channel = table({ slots: [null, 'run6#2', null, null], group: 'csv:line' });
    assert.equal(channelOfRow(channel.rows.find(row => row.key === channel.key('run6', 2))), 2);
    assert.equal(channelOfRow(channel.rows.find(row => row.name === 'run1.wav')), null, 'a recording of one channel is compared as it is');
    const of = channel.base.resolve('/d/run6.wav');
    assert.equal(of.channel, 2);
    assert.deepEqual(of.members, [], 'run4 and run5 have no channel 2');
    assert.deepEqual(of.fewer, ['/d/run4.wav', '/d/run5.wav']);
    assert.equal(of.name, 'Base group line L2 · ch2');
    // The comparison draws each file with the channel of its role: a base member as the compared row's channel.
    const single = table({ slots: ['run6#2', 'run5', null, null] });
    assert.equal(single.base.stageChannel('/d/run6.wav', '/d/run5.wav'), 2, 'slot 0\'s row is channel 2');
    assert.equal(single.base.stageChannel('/d/run5.wav', '/d/run5.wav'), null);
    assert.equal(fileOfKey(single.key('run6', 2)), '/d/run6.wav');
});

test('a region is written as two cells in seconds, finer where its ends would read alike; the whole file as two empty cells', () => {
    assert.deepEqual(regionCells(null), ['', '']);
    assert.deepEqual(regionCells({ start: 0.5, end: 1.5 }), ['0.50', '1.50']);
    assert.deepEqual(regionCells({ start: 1.0001, end: 1.0004 }), ['1.00010', '1.00040']);
});

test('only the entry base builds a base group: no screen, file or report makes its own', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const path = await import('node:path');
    const root = path.resolve(__dirname, '..', '..', 'src');
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
        const full = path.join(dir, entry.name);
        return entry.isDirectory() ? (entry.name === 'test' ? [] : files(full)) : full.endsWith('.ts') ? [full] : [];
    });
    const allowed: Record<string, string[]> = {
        'baseGroupMembers(': ['webview/runtime/entry/entryBase.ts', 'shared/dataset/datasetTable.ts'],
    };
    for (const file of files(root)) {
        const text = readFileSync(file, 'utf8');
        const name = path.relative(root, file).split(path.sep).join('/');
        for (const [call, places] of Object.entries(allowed)) {
            assert.ok(!text.includes(call) || places.includes(name), `${name} calls ${call}: a base is resolved only in entryBase.ts`);
        }
    }
});

test('listed by condition the base is asked for and none is taken unasked; not listed so, it is as before', () => {
    const rule = 'Rule: a base nobody chose is not drawn while conditions are listed (docs/design-spec.md D11). Fix: undecided() in src/webview/runtime/entry/entryBase.ts';
    const of = (over: Partial<Parameters<typeof table>[0]>) => table({ slots: [null, 'run4', null, null], group: 'csv:line', conditions: true, ...over }).base;
    const asked = of({});
    assert.deepEqual([asked.asked(), asked.groupName(), asked.text(), asked.resolve('/d/run4.wav').members, asked.resolve('/d/run4.wav').definition.kind], [true, null, '', [], 'none'], rule);
    // Its own condition's median is one of the answers; so is a condition by name, and a recording.
    assert.deepEqual([of({ baseOwn: true }).asked(), of({ baseOwn: true }).groupName()], [false, 'L2']);
    assert.deepEqual([of({ baseGroup: 'L1' }).asked(), of({ baseGroup: 'L1' }).text()], [false, 'Base group L1']);
    assert.equal(of({ slots: ['run1', 'run4', null, null] }).asked(), false);
    assert.equal(of({ conditions: false }).asked(), false);
    // A condition against a condition: the base is all of its recordings but one compared by itself, as for a recording, so that every compared line has one base.
    const against = (slot: string | null): string[] => of({ slots: [null, slot, null, null], baseGroup: 'L1' }).resolve(conditionKey('csv:line', 'L2')).members;
    assert.deepEqual(against(null), ['/d/run1.wav', '/d/run2.wav', '/d/run3.wav']);
    assert.deepEqual(against('run1'), ['/d/run2.wav', '/d/run3.wav']);
});

test('a set the user made is the base as it was made: no filter and no grouping of the table is in it', () => {
    const { base } = table({ slots: [null, 'run2', null, null], group: 'csv:line', conditions: true, baseGroup: setKey('three'), sets: { three: ['run1', 'run2', 'run5'] }, narrowedBy: ['line = L1'], pool: row => row.name === 'run2.wav' });
    const of = base.resolve('/d/run2.wav');
    assert.deepEqual(of.members, ['/d/run1.wav', '/d/run5.wav'], 'Rule: a set is what it was made of. Fix: resolve() in src/webview/runtime/entry/entryBase.ts');
    assert.equal(of.name, 'Base group three');
    assert.deepEqual(of.definition, { kind: 'group', group: { column: '', name: 'three' }, channel: null, filters: [], files: ['run1.wav', 'run5.wav'] });
    assert.ok(!base.asked());
    assert.equal(base.groupName(), null, 'it is no group of the table');
    const besideSet = table({ slots: [null, null, null, null], baseGroup: setKey('three'), sets: { three: ['run1', 'run2', 'run5'], two: ['run2', 'run3'] } });
    assert.deepEqual(besideSet.base.resolve(setKey('two')).members, ['/d/run1.wav', '/d/run2.wav', '/d/run5.wav'], 'beside another set, all of it');
});
