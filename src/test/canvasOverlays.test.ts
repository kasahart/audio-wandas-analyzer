import assert from 'node:assert/strict';
import test from 'node:test';
import { useLightLevelColors } from '../webview/shell/levelColours';
import { analysisWindowWeight, CURSOR_LINE_STYLE, drawAnalysisWindowBand, drawDashedTimeLine, levelCursorLineStyle, levelLoopOutside, paintFrameOutline, paintListened, paintLoopRegion, paintPlacedFrame, waveformCursorLineStyle } from '../webview/runtime/common/canvasOverlays';

function recordingContext() {
    const calls: Array<[string, unknown[]]> = [];
    const ctx = new Proxy<Record<string, unknown>>({}, {
        get(target, key: string) {
            if (key in target) { return target[key]; }
            return (...args: unknown[]) => { calls.push([key, args]); };
        },
        set(target, key: string, value) {
            target[key] = value;
            calls.push(['set:' + key, [value]]);
            return true;
        },
    }) as unknown as CanvasRenderingContext2D;
    return { ctx, calls };
}

test('drawDashedTimeLine draws only when the time is inside the view', () => {
    const inside = recordingContext();
    drawDashedTimeLine(inside.ctx, 0.5, { start: 0, end: 1 }, 200, 40, CURSOR_LINE_STYLE);
    assert.deepEqual(inside.calls.find(([name]) => name === 'moveTo'), ['moveTo', [100, 0]]);
    const outside = recordingContext();
    drawDashedTimeLine(outside.ctx, 0.9, { start: 0, end: 0.5 }, 200, 40, CURSOR_LINE_STYLE);
    assert.equal(outside.calls.length, 0);
    const collapsed = recordingContext();
    drawDashedTimeLine(collapsed.ctx, 0.5, { start: 0.5, end: 0.5 }, 200, 40, CURSOR_LINE_STYLE);
    assert.equal(collapsed.calls.length, 0);
});

test('the waveform cursor takes the theme text colour and falls back to white without one', () => {
    assert.deepEqual(waveformCursorLineStyle('#1e1e1e'), { color: '#1e1e1e', alpha: CURSOR_LINE_STYLE.alpha });
    assert.equal(waveformCursorLineStyle(''), CURSOR_LINE_STYLE);
});

test('the cursor over a spectrogram is the theme\'s ink on a halo, and the loop\'s outside is darkened on the dark palette and faded on the light one (R5)', () => {
    const fix = 'Rule: docs/display-rules.md R5 (レベルの絵の上の線は縁取りで読める). Fix: src/webview/runtime/common/canvasOverlays.ts levelCursorLineStyle / levelLoopOutside.';
    try {
        const seen = [false, true].map(light => {
            useLightLevelColors(light);
            const style = levelCursorLineStyle();
            const line = recordingContext();
            drawDashedTimeLine(line.ctx, 0.5, { start: 0, end: 1 }, 200, 40, style);
            const strokes = line.calls.filter(([name]) => name === 'set:strokeStyle').map(([, args]) => args[0]);
            assert.deepEqual(strokes, [style.halo, style.color], `the halo is stroked under the line. ${fix}`);
            assert.deepEqual(line.calls.filter(([name]) => name === 'set:lineWidth').map(([, args]) => args[0]), [3, 1], fix);
            const loop = recordingContext();
            paintLoopRegion(loop.ctx, 200, 40, 0.25, 0.5, 0, 1, levelLoopOutside());
            return { ink: style.color, halo: style.halo, outside: loop.calls.find(([name]) => name === 'set:fillStyle')?.[1][0] };
        });
        assert.notEqual(seen[0].ink, seen[1].ink, fix);
        assert.notEqual(seen[0].halo, seen[1].halo, fix);
        assert.match(String(seen[0].outside), /^rgba\(0, 0, 0,/u, fix);
        assert.match(String(seen[1].outside), /^rgba\(255, 255, 255,/u, fix);
    } finally { useLightLevelColors(false); }
});

test('the frame over a spectrogram is outlined in the theme\'s ink on its halo; a frame with no width or height draws nothing (R5)', () => {
    const fix = 'Rule: docs/display-rules.md R5 (レベルの絵の上の線は縁取りで読める). Fix: src/webview/runtime/common/canvasOverlays.ts paintFrameOutline.';
    try {
        for (const light of [false, true]) {
            useLightLevelColors(light);
            const style = levelCursorLineStyle();
            const frame = recordingContext();
            paintFrameOutline(frame.ctx, { left: 20, right: 80, top: 10, bottom: 30 });
            assert.deepEqual(frame.calls.filter(([name]) => name === 'set:strokeStyle').map(([, args]) => args[0]), [style.halo, style.color], fix);
            assert.deepEqual(frame.calls.filter(([name]) => name === 'strokeRect').map(([, args]) => args), [[20, 10, 60, 20], [20, 10, 60, 20]], fix);
        }
        const none = recordingContext();
        paintFrameOutline(none.ctx, { left: 20, right: 20, top: 10, bottom: 30 });
        assert.equal(none.calls.length, 0);
    } finally { useLightLevelColors(false); }
});

test('the frame over a spectrogram is one box: all outside it is dimmed, nothing is tinted, and its corners say what it spans where that fits (R17)', () => {
    const fix = 'Rule: docs/display-rules.md R17 (鳴る所は 1 つの枠). Fix: src/webview/runtime/common/canvasOverlays.ts paintListened.';
    const box = { left: 50, right: 150, top: 10, bottom: 60 }, words = { time: '1–2 s', band: '1–2 kHz' };
    const drawn = (size: typeof box, without = false): { dimmed: unknown[][]; said: unknown[] } => {
        const { ctx, calls } = recordingContext();
        (ctx as unknown as { measureText(text: string): { width: number } }).measureText = text => ({ width: 6 * text.length });
        paintListened(ctx, 200, 80, size, 1, words, without);
        const outside = levelLoopOutside(), dimmed: unknown[][] = [];
        let fill: unknown = null;
        for (const [name, args] of calls) { if (name === 'set:fillStyle') fill = args[0]; else if (name === 'fillRect' && fill === outside) dimmed.push(args); }
        return { dimmed, said: calls.filter(([name]) => name === 'fillText').map(([, args]) => args[0]) };
    };
    const seen = drawn(box);
    assert.deepEqual(seen.dimmed, [[0, 0, 200, 10], [0, 60, 200, 20], [0, 10, 50, 50], [150, 10, 50, 50]], fix);
    assert.deepEqual(seen.said, [words.band, words.time], fix);
    // Everything but the band is heard: the box itself is dimmed, and the time beside it, not what is over and under it.
    assert.deepEqual(drawn(box, true).dimmed, [[0, 0, 50, 80], [150, 0, 50, 80], [50, 10, 100, 50]], fix);
    assert.deepEqual(drawn({ ...box, bottom: 30 }).said, [], `${fix} (a low box says nothing)`);
    assert.deepEqual(drawn({ ...box, right: 80 }).said, [], `${fix} (nor a narrow one)`);
});

test('a narrow band is marked at its ends, clear of it: no line along it, and no strip of it left bright, listened through or not (#1584)', () => {
    const fix = 'Rule: docs/display-rules.md R17 (狭い帯は端の印だけ). Fix: paintBandMarks in src/webview/runtime/common/canvasOverlays.ts.';
    for (const ratio of [1, 2]) for (const [left, right] of [[-400, 800], [50, 150]]) for (const off of [false, true]) {
        const { ctx, calls } = recordingContext(), box = { left: left * ratio, right: right * ratio, top: 30 * ratio, bottom: 36 * ratio };
        if (off) paintPlacedFrame(ctx, 200 * ratio, box, ratio, true); else paintListened(ctx, 200 * ratio, 80 * ratio, box, ratio, null);
        assert.equal(calls.filter(([name]) => name === 'strokeRect').length, 0, fix);
        let at = [0, 0];
        for (const [name, args] of calls) {
            const to = args as number[];
            if (name === 'lineTo' && to[1] === at[1]) {
                assert.ok(Math.abs(to[0] - at[0]) <= 12 * ratio, `${fix} A mark is short.`);
                assert.ok(to[1] + 2 * ratio < box.top || to[1] - 2 * ratio > box.bottom, `${fix} It lies clear of the band, its halo too.`);
            }
            if (name === 'lineTo' || name === 'moveTo') at = to;
            if (name === 'fillRect') assert.deepEqual([to[1], to[3]], [0, 80 * ratio], `${fix} Only the time outside the loop is dimmed.`);
        }
    }
    // The plates with what it spans have room from 36 px on, and stay out of a band until it has its outline (40 px).
    for (const height of [36, 39, 40]) for (const without of [false, true]) {
        const { ctx, calls } = recordingContext();
        (ctx as unknown as { measureText(text: string): { width: number } }).measureText = text => ({ width: 6 * text.length });
        paintListened(ctx, 400, 200, { left: 20, right: 380, top: 50, bottom: 50 + height }, 1, { time: '1.00–2.00 s', band: '1–2 kHz' }, without);
        assert.equal(calls.filter(([name]) => name === 'fillText').length, height < 40 ? 0 : 2, `${fix} No words in a band of ${height} px.`);
    }
});

test('analysisWindowWeight follows the named window and treats boxcar as flat', () => {
    assert.equal(analysisWindowWeight('hann', 0), 0);
    assert.equal(analysisWindowWeight('hann', 0.5), 1);
    assert.ok(Math.abs(analysisWindowWeight('hamming', 0) - 0.08) < 1e-12);
    assert.ok(Math.abs(analysisWindowWeight('blackman', 0.5) - 1) < 1e-12);
    assert.equal(analysisWindowWeight('boxcar', 0.1), 1);
});

test('drawAnalysisWindowBand traces the window shape across the band', () => {
    const { ctx, calls } = recordingContext();
    drawAnalysisWindowBand(ctx, { startNorm: 0.25, endNorm: 0.75, window: 'hann' }, { start: 0, end: 1 }, 200, 40);
    const points = calls.filter(([name]) => name === 'lineTo').map(([, args]) => args as number[]);
    assert.equal(points[0][0], 50);
    assert.equal(points[0][1], 20);
    const peak = points.reduce((best, p) => (p[1] < best[1] ? p : best));
    const trough = points.reduce((best, p) => (p[1] > best[1] ? p : best));
    assert.equal(peak[0], 100);
    assert.equal(trough[0], 100);
    assert.ok(peak[1] < 5);
    assert.equal(peak[1] + trough[1], 40);
});

test('drawAnalysisWindowBand keeps a visible minimum width and skips bands outside the view', () => {
    const narrow = recordingContext();
    drawAnalysisWindowBand(narrow.ctx, { startNorm: 0.5, endNorm: 0.5001, window: 'hann' }, { start: 0, end: 1 }, 200, 40);
    const fill = narrow.calls.find(([name]) => name === 'fillRect');
    assert.ok(fill && (fill[1][2] as number) >= 3);
    assert.equal(narrow.calls.some(([name]) => name === 'lineTo'), false);
    const outside = recordingContext();
    drawAnalysisWindowBand(outside.ctx, { startNorm: 0.8, endNorm: 0.9 }, { start: 0, end: 0.5 }, 200, 40);
    assert.equal(outside.calls.length, 0);
});

test('drawAnalysisWindowBand is a neutral grey, not a role\'s or the failure\'s hue, on a dark and a light lane (R5)', () => {
    for (const light of [false, true]) {
        const { ctx, calls } = recordingContext();
        drawAnalysisWindowBand(ctx, { startNorm: 0.25, endNorm: 0.75, window: 'hann' }, { start: 0, end: 1 }, 200, 40, light);
        const styles = calls.filter(([name]) => name === 'set:strokeStyle' || name === 'set:fillStyle').map(([, args]) => String(args[0]));
        assert.ok(styles.length > 0);
        for (const style of styles) {
            const [r, g, b] = style.match(/\d+/g)!.map(Number);
            assert.ok(Math.max(r, g, b) - Math.min(r, g, b) <= 20, `${style} is a grey`);
            assert.ok(light ? r < 128 : r > 128, `${style} stands out on the lane`);
        }
    }
});

