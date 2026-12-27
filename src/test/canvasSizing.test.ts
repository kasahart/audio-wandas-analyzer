import assert from 'node:assert/strict';
import test from 'node:test';
import { syncCanvasSize, type SizableCanvas } from '../webview/runtime/common/canvasSizing';

function trackedCanvas(width: number, height: number, styleWidth = '', styleHeight = '') {
    const writes: string[] = [];
    const style = { _w: styleWidth, _h: styleHeight };
    const canvas = {
        _w: width,
        _h: height,
        get width() { return this._w; },
        set width(v: number) { writes.push('width'); this._w = v; },
        get height() { return this._h; },
        set height(v: number) { writes.push('height'); this._h = v; },
        style: {
            get width() { return style._w; },
            set width(v: string) { writes.push('style.width'); style._w = v; },
            get height() { return style._h; },
            set height(v: string) { writes.push('style.height'); style._h = v; },
        },
    };
    return { canvas: canvas as SizableCanvas, writes };
}

test('syncCanvasSize rounds, clamps to 1px and writes bitmap and CSS size', () => {
    const { canvas } = trackedCanvas(10, 10);
    syncCanvasSize(canvas, 120.6, 0.2);
    assert.equal(canvas.width, 121);
    assert.equal(canvas.height, 1);
    assert.equal(canvas.style.width, '121px');
    assert.equal(canvas.style.height, '1px');
});

test('syncCanvasSize skips writes that would not change anything', () => {
    const { canvas, writes } = trackedCanvas(200, 100, '200px', '100px');
    syncCanvasSize(canvas, 200, 100);
    assert.deepEqual(writes, []);
});

test('syncCanvasSize leaves CSS size alone when syncStyle is false', () => {
    const { canvas, writes } = trackedCanvas(10, 10, '50%', 'auto');
    syncCanvasSize(canvas, 300, 150, { syncStyle: false });
    assert.deepEqual(writes, ['width', 'height']);
    assert.equal(canvas.style.width, '50%');
});

