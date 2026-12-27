/**
 * Where the distribution lays the recordings' pictures (screens/distributionFigure.ts, picturesOnAxis): at their values,
 * none over another while they fit, in part over one another where they do not, and none where even that has no room.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { PICTURED_MOST, picturesOnAxis, type PictureBox } from '../webview/screens/distributionFigure';

const RULE = 'Rule: a recording\'s picture stands on the value axis at its value, in its group\'s lane (docs/display-rules.md R4).';
const FIX = 'Fix: src/webview/screens/distributionFigure.ts picturesOnAxis';
const frame = (top: number, height: number, width = 1000): PictureBox => ({ left: 60, top, width, height });
const rows = (count: number, at: (index: number) => number) => Array.from({ length: count }, (_, index) => ({ key: `r${index}`, x: at(index) }));
const across = (a: PictureBox, b: PictureBox): number => Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
const down = (a: PictureBox, b: PictureBox): number => Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);

test('each picture\'s middle is at its row\'s value, on the lane\'s foot, or on another where it would cover it; none leaves its lane', () => {
    const lanes = [{ frame: frame(20, 300), rows: rows(12, index => 100 + index * 25) }, { frame: frame(360, 300), rows: [{ key: 's', x: 500 }] }];
    const laid = picturesOnAxis(lanes);
    assert.ok(laid);
    assert.deepEqual(laid.size, { width: 66, height: 42 });
    for (const lane of lanes) for (const { key, x } of lane.rows) {
        const box = laid.boxes.get(key) as PictureBox;
        assert.ok(Math.abs(box.left + box.width / 2 - x) < 1e-9, `${RULE} ${FIX}`);
        assert.ok(box.top >= lane.frame.top && box.top + box.height <= lane.frame.top + lane.frame.height + 1e-9, `${key} is in its lane. ${FIX}`);
    }
    const boxes = [...laid.boxes.values()];
    for (const [index, a] of boxes.entries()) for (const b of boxes.slice(index + 1)) assert.ok(across(a, b) <= 0 || down(a, b) <= 0, `no picture covers another while they fit. ${FIX}`);
    assert.equal((laid.boxes.get('s') as PictureBox).top + 42, 660, 'one alone stands on the foot');
});

test('stacks too high for a lane take smaller pictures, then lie over one another in part; where not even their edges would show there are none', () => {
    const one = (count: number, height: number) => picturesOnAxis([{ frame: frame(0, height), rows: rows(count, () => 400) }]);
    assert.deepEqual(one(4, 300)?.size, { width: 66, height: 42 });
    const smaller = one(8, 220);
    assert.ok(smaller && smaller.size.width < 66 && smaller.size.width >= 30, `${FIX} (smaller before covered)`);
    const tops = [...smaller.boxes.values()].map(box => box.top).sort((a, b) => a - b);
    assert.ok(tops.slice(1).every((top, index) => top - tops[index] >= smaller.size.height), 'none covered yet');
    const covered = one(20, 220);
    assert.ok(covered && covered.size.width === 30, `${FIX} (covered in part)`);
    assert.ok(Math.min(...[...covered.boxes.values()].map(box => box.top)) >= 0, 'still inside the lane');
    assert.equal(one(PICTURED_MOST, 100), null, `Rule: where the pictures have no room the rows are counted (bars, dots), as with more than ${PICTURED_MOST} in view. ${FIX}`);
});
