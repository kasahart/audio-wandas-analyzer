/** The row of recordings under the distribution (runtime/entry/distributionRow.ts): its order, where a value leads, and where its pictures stand. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { leavesIn, leftOutPast } from '../webview/runtime/entry/distributionGroups';
import { leafAt, leafOrder, leafPage, leafSize, nearestLeaf } from '../webview/runtime/entry/distributionRow';

const FIX = 'Fix: src/webview/runtime/entry/distributionRow.ts';

test('the row is in the order of the value, equal ones by their key, and a value leads to the nearest recording: of several with one value to the first', () => {
    const items = leafOrder([{ key: 'd', value: 0.9 }, { key: 'c', value: 0.1 }, { key: 'a', value: 0.1 }, { key: 'b', value: 0.1 }, { key: 'e', value: 0.5 }]);
    assert.deepEqual(items.map(item => item.key), ['a', 'b', 'c', 'e', 'd'], `Rule: the row has the order the figure service gives the values (docs/display-rules.md R4). ${FIX} leafOrder`);
    const to = (value: number): string => items[nearestLeaf(items, value)].key;
    assert.deepEqual([-5, 0.1, 0.25, 0.31, 0.5, 0.69, 0.71, 7].map(to), ['a', 'a', 'a', 'e', 'e', 'e', 'd', 'd'], `Rule: a press goes to the recording nearest to the value (docs/display-rules.md R4). ${FIX} nearestLeaf`);
    assert.equal(nearestLeaf([], 1), -1);
});

test('the pictures of the row stand beside one another, the middle one larger, and its ends move it by those wholly in view', () => {
    for (const [width, room] of [[1264, 640], [374, 520], [900, 200]]) {
        const size = leafSize(width, room);
        for (let away = -4; away < 4; away += 0.25) {
            const [left, right] = [leafAt(away, size), leafAt(away + 1, size)];
            assert.ok(right.x - right.scale * size.width / 2 - (left.x + left.scale * size.width / 2) > 0, `Rule: no picture lies over its neighbour, at rest or on its way (${width} px, ${away}). ${FIX} leafAt`);
        }
        assert.deepEqual(leafAt(0, size), { x: 0, scale: 1 });
        assert.ok(size.height >= 72 && size.width <= width);
    }
    assert.equal(leafPage(1264, leafSize(1264, 640)), 5);
    assert.equal(leafPage(374, leafSize(374, 520)), 1, 'one on a phone');
});

test('a step past the last recording a range leaves is said only where the range left out another of the group further on (#1563)', () => {
    const group = (name: string, values: number[]) => ({ name, label: name, items: values.map(value => ({ key: `${name}${value}`, value })) });
    const groups = [group('a', [1, 2, 3, 4]), group('b', [2, 3])];
    const middle = { low: 1.5, high: 3.5 }, upper = { low: 1.5, high: 9 };
    assert.deepEqual(leavesIn(groups, middle).map(one => one.items.map(item => item.key)), [['a2', 'a3'], ['b2', 'b3']]);
    const rule = 'Rule: nothing is said of the filter where it took no recording away in that direction (docs/display-rules.md R4). Fix: leftOutPast in src/webview/runtime/entry/distributionGroups.ts';
    assert.deepEqual([leftOutPast(groups, middle, 'a3', 1), leftOutPast(groups, middle, 'a2', -1), leftOutPast(groups, upper, 'a2', -1)], [true, true, true], rule);
    assert.deepEqual([leftOutPast(groups, upper, 'a4', 1), leftOutPast(groups, middle, 'b3', 1), leftOutPast(groups, middle, 'b2', -1), leftOutPast(groups, null, 'a4', 1)], [false, false, false, false], rule);
    assert.deepEqual([leftOutPast(groups, { low: 7, high: 8 }, null, 1), leftOutPast(groups, { low: 0, high: 9 }, null, 1)], [true, false], rule);
});
