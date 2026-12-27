import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { NAME_HEIGHT, placeLineNames, type NamedLine, type PlacedName } from '../webview/figure/lineNames';

const frame = { left: 50, top: 10, width: 600, height: 240 };
const line = (id: string, up: (x: number) => number, width = 80): NamedLine =>
    ({ id, width, points: Array.from({ length: 301 }, (_, at): [number, number] => [frame.left + at * 2, up(at * 2)]) });
const inside = (name: PlacedName): boolean => name.left >= frame.left && name.top >= frame.top && name.left + name.width <= frame.left + frame.width && name.top + name.height <= frame.top + frame.height;
/** The least distance up or down from a name to a line, over the name's own width. */
const near = (name: PlacedName, of: NamedLine): number => Math.min(...of.points.flatMap(point => (point && point[0] >= name.left && point[0] <= name.left + name.width
    ? [point[1] < name.top ? name.top - point[1] : point[1] > name.top + name.height ? point[1] - name.top - name.height : 0] : [])));
const apart = (one: PlacedName, other: PlacedName): boolean => one.left + one.width <= other.left || other.left + other.width <= one.left || one.top + one.height <= other.top || other.top + other.height <= one.top;

test('a name stands beside its own line, nearer to it than to any other, on no line and on no other name (R6)', () => {
    const lines = [
        line('base', x => 170 + 8 * Math.sin(x / 40)),
        line('compare1', x => 140 - 15 * Math.exp(-(((x - 300) / 25) ** 2)) + 8 * Math.sin(x / 40)),
        line('other1', x => 200 - 15 * Math.exp(-(((x - 200) / 5) ** 2)) + 8 * Math.sin(x / 40)),
    ];
    const names = placeLineNames(lines, frame);
    assert.deepEqual(names.map(name => name.line), ['base', 'compare1', 'other1'], 'each line has its name');
    for (const name of names) {
        assert.ok(inside(name) && name.height === NAME_HEIGHT, `${name.line} is in the plot`);
        assert.equal(names.every(other => other === name || apart(name, other)), true, `${name.line} is on no other name`);
        const own = lines.find(item => item.id === name.line)!;
        assert.ok(near(name, own) > 0, `${name.line} covers its own line nowhere, its peak neither`);
        if (!name.joined) for (const other of lines) if (other !== own) assert.ok(near(name, other) > near(name, own) + 5, `${name.line} is plainly nearer to its own line than to ${other.id}`);
    }
});

test('a peak only one line has is named at its side, so whose it is can be told without colour (R6)', () => {
    const floor = (x: number): number => 180 + 4 * Math.sin(x / 9);
    const lines = [line('base', floor), line('compare1', x => floor(x) - 110 * Math.exp(-(((x - 360) / 30) ** 2))), line('other1', x => floor(x) + 3 - 120 * Math.exp(-(((x - 200) / 5) ** 2)))];
    const names = new Map(placeLineNames(lines, frame).map(name => [name.line, name]));
    for (const [id, peak, top] of [['compare1', 360, 70], ['other1', 200, 63]] as const) {
        const name = names.get(id)!;
        assert.ok(Math.min(Math.abs(name.left - frame.left - peak), Math.abs(name.left + name.width - frame.left - peak)) <= 40, `${id} is named within reach of its peak`);
        assert.ok(name.top > top - 5 && name.top < 170, `${id} is named along its peak's height`);
        assert.equal(name.joined, undefined);
    }
});

test('lines that lie on one another have their names at the right end, joined to them, none over another (R6)', () => {
    const lines = ['base', 'compare1', 'compare2'].map(id => line(id, x => 120 + 20 * Math.sin(x / 15)));
    const names = placeLineNames(lines, frame);
    assert.equal(names.length, 3);
    for (const name of names) {
        assert.ok(name.joined, `${name.line} is joined to its line`);
        assert.ok(name.joined.x < name.left, 'the joined place is in sight, left of the name');
        assert.ok(inside(name) && names.every(other => other === name || apart(name, other)));
        assert.equal(name.left + name.width, frame.left + frame.width - 6);
    }
});

test('a line of bands is named by its bars; a line with nothing in the plot, and a plot too small for a name, have none (R6)', () => {
    const bars: NamedLine = { id: 'base', width: 60, points: [], bars: [[60, 160, 100], [160, 260, 60], null, [300, 400, 130]] };
    const [name] = placeLineNames([bars, { id: 'gone', width: 60, points: [null, null] }], frame);
    assert.equal(name.line, 'base');
    assert.equal(placeLineNames([{ id: 'gone', width: 60, points: [null, [900, 20], [950, 30]] }], frame).length, 0);
    assert.equal(placeLineNames([line('base', () => 100, 700)], frame).length, 0);
});

test('zoomed in on one line, another that is all over the plot has no name there (R6)', () => {
    const names = placeLineNames([line('base', x => 150 + 8 * Math.sin(x / 40)), line('loud', x => -200 + 8 * Math.sin(x / 40))], frame);
    assert.deepEqual(names.map(name => name.line), ['base'], 'Rule: a name stands beside a line in sight (docs/display-rules.md R6). Fix: src/webview/figure/lineNames.ts extentOf');
});
