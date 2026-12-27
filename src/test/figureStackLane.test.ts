/**
 * Two spectrograms laid over one another on an image lane of the Figure (the picture's `stack`), against a stand-in
 * of the figure service: the lane is one lane of the compared recording's image with the base's under it; how
 * strongly a row is drawn is the picture's (配置), never worked out here; a faint row still paints both recordings'
 * sound, without colour; a row that stays is painted in the colour of the side the picture says has more there; the
 * Figure says what the picture says of the lane (drawn, with the two levels of the fading and how many rows stay, or
 * why not); a click carries the band the service read at that height. Every number checked is the stand-in's.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { FigureDrawPayload, FigureDrawResult, FigureReadPayload, FigureSpec } from '../shared/protocol/generated/backendProtocolSchema';
import { axisScale } from '../webview/figure/axisScale';
import { useLightLevelColors } from '../webview/shell/levelColours';
import { COLOUR_BAR_ROOM, STACK_FAINT, stackPixelsOf, stackTintsOf } from '../webview/figure/imageLane';
import type { FigurePick } from '../webview/figure/index';
import { compareStack, STACK_LANE } from '../webview/charts/compareOverlay';
import { figurePage, type FigurePage } from './helpers/figureStandIn';

const SIZE = { size: { width: 56 + 400 + 14 + COLOUR_BAR_ROOM, height: 10 + 200 + 30 } };
const SPEC: FigureSpec = compareStack({
    base: 'image-b', compare: 'image-c', fade: { compare: 'spectrum-c', base: ['spectrum-b'] },
    keys: ['image-b', 'image-c', 'spectrum-c', 'spectrum-b'].map(key => ({ key, state: 'usable' as const, version: key })),
});
const WHOLE = { x: [0, 2], y: [20, 4000], colour: [-100, 0] };
/** Two columns across 0 … 2 s; four rows up 20 … 4000 Hz. The compared recording over, the base under. */
const EDGES = { columnEdges: [0, 1, 2], rowEdges: [20, 100, 500, 2000, 4000] };
const OVER = { line: 'compare1', role: 'compare1', key: 'image-c', ...EDGES, cells: [[-50, -50], [-50, -50], [0, 0], [-100, -100]] };
const UNDER = { line: 'base1', role: 'base', key: 'image-b', ...EDGES, cells: [[-50, -50], [0, 0], [-50, -50], [-100, -100]] };
/** The rows from the lowest: faint; the base has more (at full strength); the compared one has more (half); no Δ there. */
const ROWS = [0, -1, 0.5, null];
const AXIS = { quantity: 'level' as const, unit: 'FS', reference: 1, referenceLabel: 'dBFS', calibration: 'uncalibrated' as const, xScale: 'linear' as const, yScale: 'log' as const, y: 'frequency' };
const MEMBERS = { shown: { used: ['image-b', 'image-c'], n: 2, excluded: [] }, combined: { used: ['image-b', 'image-c'], n: 2, excluded: [] }, calibration: 'uncalibrated' as const, lines: [] };

function picture(draw: FigureDrawPayload, id: string, status = 'drawn'): FigureDrawResult {
    const echo = { status: 'picture' as const, figureId: draw.figureId, generation: draw.generation, requestNumber: draw.requestNumber, pictureId: id, dataId: `data-${id}`, headlines: [], members: MEMBERS };
    if (status !== 'drawn') return { ...echo, lanes: [{ id: STACK_LANE, axis: { ...AXIS, y: undefined }, lines: [], guides: [], stack: { status } }] } as FigureDrawResult;
    return { ...echo, lanes: [{ id: STACK_LANE, kind: 'image', lines: [], guides: [], axis: AXIS as never, image: OVER as never, stack: { status: 'drawn', gone: 3, full: 9, rows: ROWS as never, under: UNDER as never }, range: WHOLE, whole: WHOLE }] };
}
function shown(page: FigurePage, status = 'drawn') {
    const figure = page.figure(undefined, { ...SIZE, stackColours: () => ({ under: '#0000ff', over: '#ff0000' }) });
    figure.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: SIZE.size.width, height: SIZE.size.height, right: SIZE.size.width, bottom: SIZE.size.height, x: 0, y: 0, toJSON: () => ({}) });
    figure.show(SPEC, null);
    const [draw] = page.draws();
    draw.answer(picture(draw.message.payload as FigureDrawPayload, 'p1', status));
    return figure;
}

test('the declaration: one image lane, the base\'s recording under the compared one\'s, and the Δ their heights are faded by named as the Δ lane names it', () => {
    assert.deepEqual(SPEC.lanes, [{
        id: 'stack', kind: 'image',
        lines: [{ id: 'base1', of: { key: 'image-b' }, role: 'base' }, { id: 'compare1', of: { key: 'image-c' }, role: 'compare1' }],
        fade: { compare: 'spectrum-c', base: ['spectrum-b'] },
    }]);
    assert.deepEqual(SPEC.keys.map(entry => entry.key), ['image-b', 'image-c', 'spectrum-c', 'spectrum-b']);
});

test('the Figure says what the picture says of the lane: drawn, the two levels of the fading, and how many rows stay towards each side', () => {
    const figure = shown(figurePage());
    const seen = figure.inspect();
    assert.deepEqual(seen.stacks, [{ lane: 'stack', status: 'drawn', gone: 3, full: 9, rows: 4, over: 1, under: 1 }]);
    // One lane: the compared recording's image is the lane's own (what a read reads), over the frequency axis it shares with the base's.
    assert.deepEqual(seen.lanes.map(lane => [lane.id, lane.image?.line, lane.image?.rows, lane.image?.columns, lane.yLog]), [['stack', 'compare1', 4, 2, true]]);
    assert.deepEqual(seen.lanes[0].image?.colour, [-100, 0]);
});

test('a lane the picture says is not laid over one another draws nothing and says why', () => {
    const figure = shown(figurePage(), 'other-length');
    const seen = figure.inspect();
    assert.deepEqual(seen.stacks, [{ lane: 'stack', status: 'other-length' }]);
    assert.deepEqual(seen.lanes, []);
});

test('a faint row paints both recordings\' sound without colour; a row that stays is painted in the colour of the side the picture says; nothing is painted of silence', () => {
    useLightLevelColors(true);
    try {
        const tints = stackTintsOf({ under: '#0000ff', over: '#ff0000' });
        assert.deepEqual([tints.paper, tints.ink], ['#ffffff', '#1a1023']);
        const pixels = stackPixelsOf(OVER as never, UNDER as never, ROWS, 4, 400, axisScale(0, 2, false), axisScale(20, 4000, true), [-100, 0], tints);
        assert.deepEqual([pixels.width, pixels.height, pixels.left, pixels.whole], [4, 400, 0, true]);
        const data = pixels.data();
        /** The pixel at the middle of a row (its rows are equal steps up a log axis: the edges are not). */
        const rowY = (low: number, high: number): number => Math.round((1 - (Math.log(Math.sqrt(low * high) / 20) / Math.log(4000 / 20))) * 400);
        const at = (y: number): number[] => [...data.slice(y * 4 * 4, y * 4 * 4 + 4)];
        const over = (ground: number, paint: number, alpha: number): number => ground + (paint - ground) * alpha;
        // Faint (strength 0): two coats of ink, each as strong as its own cell's shade (−50 dB of −100 … 0: half) × STACK_FAINT. No colour.
        const half = 128 / 255 * STACK_FAINT;
        const ink = [0x1a, 0x10, 0x23];
        const faint = ink.map(part => over(over(255, part, half), part, half));
        faint.forEach((value, part) => assert.ok(Math.abs(at(rowY(20, 100))[part] - value) <= 1, `the faint row's ${'rgb'[part]}: ${at(rowY(20, 100))[part]} is not ${value}`));
        // The base has more (strength −1): the base's own cell (0 dB: full shade) in the base's colour, whole.
        const [r1, g1, b1] = at(rowY(100, 500));
        assert.ok(b1 > 250 && r1 < 5 && g1 < 5, `the base's row is the base's colour: ${[r1, g1, b1].join(' ')}`);
        // The compared one has more (strength 0.5): its own cell (0 dB) in its colour at half, over the faint coats.
        const [r2, g2, b2] = at(rowY(500, 2000));
        assert.ok(r2 > g2 + 60 && r2 > b2 + 60 && g2 > 40, `the compared recording's row is its colour, at half strength: ${[r2, g2, b2].join(' ')}`);
        // No Δ said (null) and both silent there (−100 dB: the colour axis's low end): the paper, nothing painted on it.
        assert.deepEqual(at(rowY(2000, 4000)), [255, 255, 255, 255]);
        // A faint row is not the paper: the sound there is drawn.
        assert.notDeepEqual(at(rowY(20, 100)).slice(0, 3), [255, 255, 255]);
    } finally {
        useLightLevelColors(false);
    }
});

test('the paints follow the theme: a plain ground and its ink, never the level palette\'s', () => {
    useLightLevelColors(false);
    assert.deepEqual(stackTintsOf({ under: '#3b82f6', over: '#d4b20f' }), { paper: '#14121a', ink: '#ffffff', under: '#3b82f6', over: '#d4b20f' });
    useLightLevelColors(true);
    assert.deepEqual(stackTintsOf({ under: '#3b82f6', over: '#a08300' }), { paper: '#ffffff', ink: '#1a1023', under: '#3b82f6', over: '#a08300' });
    useLightLevelColors(false);
});

test('a click on a height carries the band the service read there; a height with none carries none', () => {
    const page = figurePage();
    const figure = shown(page);
    const picks: FigurePick[] = [];
    figure.on('pick', read => { picks.push(read); });
    const frame = figure.inspect().lanes[0].frame;
    const press = (x: number, y: number, band: { low: number; high: number } | null): void => {
        page.mouse(figure.canvas, 'mousemove', x, y, { buttons: 0 });
        const read = page.reads().at(-1);
        assert.ok(read, 'a read was asked');
        const payload = read.message.payload as FigureReadPayload;
        read.answer({ status: 'point', figureId: payload.figureId, pictureId: payload.pictureId, requestNumber: payload.requestNumber, lane: 'stack', line: 'compare1', role: 'compare1', version: 'v', near: true, point: { index: 0, row: 2, x: 0.5, y: 1000, value: 0, key: 'image-c', ...(band ? { band } : {}) } });
        page.mouse(figure.canvas, 'mousedown', x, y);
        page.mouse(figure.canvas, 'mouseup', x, y);
    };
    press(frame.left + 100, frame.top + 60, { low: 900, high: 1100 });
    press(frame.left + 100, frame.top + 150, null);
    assert.deepEqual(picks.map(pick => [pick.lane, pick.line, pick.point.band ?? null]), [['stack', 'compare1', { low: 900, high: 1100 }], ['stack', 'compare1', null]]);
});
