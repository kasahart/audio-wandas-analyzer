/**
 * An image lane of the Figure (a spectrogram on the new path) against a stand-in of the figure service: the
 * draw request says the plot's width and the lane's own height (the service makes the cells for them), the cells are
 * painted where the picture's edges say (配置), the axis up is logarithmic, the colour axis is the picture's confirmed
 * one, a read carries the pointer's time and frequency, the readout writes the cell the service answered (time,
 * frequency, level), the mark is at the cell's place, and the arrow keys step a column or a row from the cell read.
 * The Figure chooses no cell and makes no value: every number checked here is the stand-in's.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import type { FigureDrawPayload, FigureDrawResult, FigureReadPayload, FigureReadResult, FigureSpec, FigureView } from '../shared/protocol/generated/backendProtocolSchema';
import { axisScale } from '../webview/figure/axisScale';
import { axisInk, DARK_LEVEL_COLORS, LEVEL_COLOR_POSITIONS, LIGHT_LEVEL_COLORS, onLevelColors, useLightLevelColors } from '../webview/shell/levelColours';
import { COLOUR_BAR_ROOM, colourOf, emptyColourOf, imagePixelsOf, noValueColour, shadeOf, WHOLE_IMAGE_PIXELS } from '../webview/figure/imageLane';
import { FRAME_GRIP_PX, FRAME_MIN_PX, type FigureFrame, type FigureFramePart } from '../webview/figure/index';
import { figurePage, type FigurePage } from './helpers/figureStandIn';

const SIZE = { size: { width: 56 + 600 + 14 + COLOUR_BAR_ROOM, height: 10 + 256 + 30 } };
const FRAME = { left: 56, top: 10, width: 600, height: 256 };
const SPEC: FigureSpec = {
    lanes: [{ id: 'image', kind: 'image', lines: [{ id: 'sound', of: { key: 'rec' } }] }],
    keys: [{ key: 'rec', state: 'usable', version: 'v1' }],
};
const WHOLE = { x: [0, 2], y: [20, 4000], colour: [-100, 0] };
/** Four columns across 0 … 2 s and three rows 20 … 4000 Hz (edges at 20, 200, 2000, 4000). */
const IMAGE = { line: 'sound', key: 'rec', columnEdges: [0, 0.5, 1, 1.5, 2], rowEdges: [20, 200, 2000, 4000], cells: [[-90, -80, -70, -60], [-50, -40, null, -20], [-10, -5, -3, 0]] };

function picture(draw: FigureDrawPayload, id: string): FigureDrawResult {
    const lane = draw.view?.lanes?.find(item => item.lane === 'image');
    const range = { x: [draw.view?.x?.[0] ?? WHOLE.x[0], draw.view?.x?.[1] ?? WHOLE.x[1]], y: [lane?.y[0] ?? WHOLE.y[0], lane?.y[1] ?? WHOLE.y[1]], colour: WHOLE.colour };
    return {
        status: 'picture', figureId: draw.figureId, generation: draw.generation, requestNumber: draw.requestNumber, pictureId: id, dataId: `data-${id}`,
        lanes: [{
            id: 'image', kind: 'image', lines: [], guides: [], image: IMAGE as never, range, whole: WHOLE,
            axis: { quantity: 'level', unit: 'Pa', reference: 2e-5, referenceLabel: 'dB SPL', calibration: 'calibrated', xScale: 'linear', yScale: 'log' },
        }],
        headlines: [],
        members: { shown: { used: ['rec'], n: 1, excluded: [] }, combined: { used: ['rec'], n: 1, excluded: [] }, calibration: 'calibrated', lines: [{ line: 'sound', drawn: true, used: ['rec'], excluded: [] }] },
    };
}
const cell = (read: FigureReadPayload, index: number, row: number, x: number, y: number, value: number): FigureReadResult => ({
    status: 'point', figureId: read.figureId, pictureId: read.pictureId, requestNumber: read.requestNumber, lane: 'image', line: 'sound', version: 'sound@v1',
    point: { index, row, x, y, value, xStep: 0.004, yStep: 31.25, key: 'rec' },
});
function shown(page: FigurePage, view: FigureView | null = null) {
    const figure = page.figure(undefined, SIZE);
    figure.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: SIZE.size.width, height: SIZE.size.height, right: SIZE.size.width, bottom: SIZE.size.height, x: 0, y: 0, toJSON: () => ({}) });
    figure.show(SPEC, view);
    const [draw] = page.draws();
    const payload = draw.message.payload as FigureDrawPayload;
    draw.answer(picture(payload, 'p1'));
    return { figure, payload };
}
const near = (actual: number, expected: number, what: string, tolerance = 1): void => assert.ok(Math.abs(actual - expected) < tolerance, `${what}: ${actual} is not within ${tolerance} of ${expected}`);
const yPx = (hz: number, low = 20, high = 4000): number => FRAME.top + (1 - Math.log(hz / low) / Math.log(high / low)) * FRAME.height;

test('an image lane\'s draw request says the plot\'s width (the colour bar\'s room left out) and the lane\'s own height', () => {
    const page = figurePage();
    const { payload } = shown(page);
    assert.equal(payload.width, 600);
    assert.deepEqual(payload.laneHeights, [{ lane: 'image', height: 256 }]);
});

test('an image lane is drawn where the picture\'s edges say: time across, frequency up a log axis, the colour axis beside it', () => {
    const page = figurePage();
    const { figure } = shown(page);
    const [lane] = figure.inspect().lanes;
    assert.deepEqual(lane.frame, FRAME);
    assert.deepEqual(lane.axisNames, { x: 'Time [s]', y: 'Frequency [Hz]' });
    assert.deepEqual(lane.lines, []);
    const image = lane.image;
    assert.ok(image, 'the lane has its image');
    assert.deepEqual([image.rows, image.columns, image.colour], [3, 4, [-100, 0]]);
    assert.equal(image.colourName, 'Level [dB SPL]');
    near(image.edges.left, FRAME.left, 'the first column\'s left edge');
    near(image.edges.right, FRAME.left + FRAME.width, 'the last column\'s right edge');
    near(image.edges.bottom, FRAME.top + FRAME.height, 'the first row\'s lower edge');
    near(image.edges.top, FRAME.top, 'the last row\'s upper edge');
    // The axis up is logarithmic: 200 Hz is at its place between 20 Hz and 4 kHz, never at a linear one.
    const tick = lane.yTicks.find(item => item.value === 200);
    assert.ok(tick, 'a tick at 200 Hz');
    near(tick.px, yPx(200), 'the 200 Hz tick');
    // The colour axis's ticks are of the picture's confirmed colour range, up the bar: 0 dB at its top, −100 dB at its bottom.
    near(image.colourTicks.find(item => item.value === 0)?.px ?? NaN, FRAME.top, 'the colour axis\'s top');
    near(image.colourTicks.find(item => item.value === -100)?.px ?? NaN, FRAME.top + FRAME.height, 'the colour axis\'s bottom');
    assert.deepEqual([shadeOf(-100, -100, 0), shadeOf(-50, -100, 0), shadeOf(0, -100, 0), shadeOf(-140, -100, 0), shadeOf(6, -100, 0)], [0, 128, 255, 0, 255]);
});

test('a read on an image lane carries the pointer\'s time and frequency; the readout writes the cell answered and the mark is at its place', () => {
    const page = figurePage();
    const { figure } = shown(page);
    page.mouse(figure.canvas, 'mousemove', FRAME.left + 300, yPx(1000), { buttons: 0 });
    const [read] = page.reads();
    const payload = read.message.payload as FigureReadPayload;
    assert.equal(payload.pointer?.lane, 'image');
    near(payload.pointer?.x ?? NaN, 1, 'the pointer\'s time', 1e-9);
    near((payload.pointer?.y ?? NaN) / 1000, 1, 'the pointer\'s frequency (as a ratio)', 1e-9);
    read.answer(cell(payload, 250, 32, 1, 1000, -12.540070305527902));
    const seen = figure.inspect();
    assert.equal(seen.readout, 'sound / 1.000 s / 1 kHz / −12.5 dB SPL');
    assert.deepEqual([seen.mark?.index, seen.mark?.row, seen.mark?.x, seen.mark?.y, seen.mark?.value], [250, 32, 1, 1000, -12.540070305527902]);
    near(seen.mark?.px ?? NaN, FRAME.left + 300, 'the mark across');
    near(seen.mark?.py ?? NaN, yPx(1000), 'the mark up');
    assert.deepEqual(seen.mark?.cross, { top: FRAME.top, bottom: FRAME.top + FRAME.height, left: FRAME.left, right: FRAME.left + FRAME.width }, 'a cross through the cell read, across the lane (R7)');
});

test('a cell that is the largest of a stretch of a long recording says so in the readout (#1299)', () => {
    const page = figurePage();
    const { figure } = shown(page);
    page.mouse(figure.canvas, 'mousemove', FRAME.left + 300, yPx(1000), { buttons: 0 });
    const [read] = page.reads();
    const said = cell(read.message.payload as FigureReadPayload, 250, 32, 1, 1000, -12.5);
    assert.ok(said.status === 'point');
    // An hour, 31 s and 70 s at 48 kHz: two digits of the stretch, however short.
    read.answer({ ...said, point: { ...said.point, xSpan: 5.0069 } });
    const rule = 'Rule: a column\'s largest value is never read as the value at one time (docs/display-rules.md R2). Fix: the readout in src/webview/figure/figure.ts';
    assert.equal(figure.inspect().readout, 'sound / 1.000 s / 1 kHz / −12.5 dB SPL (highest in 5.0 s)', rule);
    for (const [xSpan, words] of [[0.0431, '0.043 s'], [0.0973, '0.097 s']] as const) {
        page.mouse(figure.canvas, 'mousemove', FRAME.left + 300 + xSpan * 100, yPx(1000), { buttons: 0 });
        const next = page.reads().at(-1);
        assert.ok(next);
        const other = cell(next.message.payload as FigureReadPayload, 250, 32, 1, 1000, -12.5);
        assert.ok(other.status === 'point');
        next.answer({ ...other, point: { ...other.point, xSpan } });
        assert.equal(figure.inspect().readout, `sound / 1.000 s / 1 kHz / −12.5 dB SPL (highest in ${words})`, rule);
    }
});

test('the arrow keys step a column (← →) or a row (↑ ↓) from the cell read, by its name', () => {
    const page = figurePage();
    const { figure } = shown(page);
    page.mouse(figure.canvas, 'mousemove', FRAME.left + 300, yPx(1000), { buttons: 0 });
    const [read] = page.reads();
    read.answer(cell(read.message.payload as FigureReadPayload, 250, 32, 1, 1000, -12.5));
    page.key('ArrowUp');
    const [up] = page.reads();
    const upPayload = up.message.payload as FigureReadPayload;
    assert.deepEqual(upPayload.step, { lane: 'image', line: 'sound', key: 'rec', version: 'sound@v1', index: 250, steps: 0, row: 32, rows: 1 });
    assert.deepEqual([upPayload.dataId, upPayload.generation], ['data-p1', figure.inspect().generation]);
    up.answer(cell(upPayload, 250, 33, 1, 1031.25, -18.4));
    assert.equal(figure.inspect().mark?.row, 33);
    page.key('ArrowRight');
    const [right] = page.reads();
    assert.deepEqual((right.message.payload as FigureReadPayload).step, { lane: 'image', line: 'sound', key: 'rec', version: 'sound@v1', index: 250, steps: 1, row: 33, rows: 0 });
});

test('after a redraw, the cell the arrow keys marked is read again by its name with its column (which of the columns at one place it is: a trend\'s recordings made at one time)', () => {
    const page = figurePage();
    const { figure } = shown(page);
    page.mouse(figure.canvas, 'mousemove', FRAME.left + 300, yPx(1000), { buttons: 0 });
    const [read] = page.reads();
    read.answer(cell(read.message.payload as FigureReadPayload, 250, 32, 1, 1000, -12.5));
    page.key('ArrowRight');
    const [right] = page.reads();
    right.answer(cell(right.message.payload as FigureReadPayload, 251, 32, 1.004, 1000, -13));
    figure.resize(SIZE.size.width - 40, SIZE.size.height);
    const redraw = page.draws().at(-1);
    assert.ok(redraw, 'the resize draws again');
    redraw.answer(picture(redraw.message.payload as FigureDrawPayload, 'p2'));
    const [again] = page.reads();
    const asked = again.message.payload as FigureReadPayload;
    assert.deepEqual(asked.name, { lane: 'image', line: 'sound', key: 'rec', x: 1.004, y: 1000, column: 251 }, 'Fix: src/webview/figure/figure.ts readAgain sends point.index as column for an image cell');
    assert.equal(asked.pointer, undefined);
    figure.dispose();
});

test('↑ pressed again while its read is on its way is kept: the next step moves the rows not yet asked, with the columns', () => {
    const page = figurePage();
    const { figure } = shown(page);
    page.mouse(figure.canvas, 'mousemove', FRAME.left + 300, yPx(1000), { buttons: 0 });
    const [read] = page.reads();
    read.answer(cell(read.message.payload as FigureReadPayload, 250, 32, 1, 1000, -12.5));
    page.key('ArrowUp');
    const [up] = page.reads();
    // Before the first reply: two more rows up and one column right, none of them asked yet (one read at a time).
    page.key('ArrowUp');
    page.key('ArrowUp');
    page.key('ArrowRight');
    assert.equal(page.reads().length, 0);
    up.answer(cell(up.message.payload as FigureReadPayload, 250, 33, 1, 1031.25, -18.4));
    const [rest] = page.reads();
    assert.deepEqual((rest.message.payload as FigureReadPayload).step, { lane: 'image', line: 'sound', key: 'rec', version: 'sound@v1', index: 250, steps: 1, row: 33, rows: 2 });
    rest.answer(cell(rest.message.payload as FigureReadPayload, 251, 35, 1.004, 1093.75, -20.1));
    assert.deepEqual([figure.inspect().mark?.index, figure.inspect().mark?.row], [251, 35]);
    assert.equal(page.reads().length, 0);
});

test('a box dragged on an image lane asks for its time span and its frequency span on the log axis', () => {
    const page = figurePage();
    const { figure } = shown(page);
    const views: FigureView[] = [];
    figure.on('view', view => { views.push(view); });
    page.mouse(figure.canvas, 'mousedown', FRAME.left + 150, yPx(2000));
    page.mouse(page.document, 'mousemove', FRAME.left + 450, yPx(200), { buttons: 1 });
    page.mouse(page.document, 'mouseup', FRAME.left + 450, yPx(200));
    const [view] = views;
    assert.ok(view, 'a view is asked for');
    near(view.x?.[0] ?? NaN, 0.5, 'the low time', 0.01);
    near(view.x?.[1] ?? NaN, 1.5, 'the high time', 0.01);
    const [low, high] = view.lanes?.find(lane => lane.lane === 'image')?.y ?? [];
    near((low ?? NaN) / 200, 1, 'the low frequency (as a ratio)', 0.01);
    near((high ?? NaN) / 2000, 1, 'the high frequency (as a ratio)', 0.01);
});

/** A Tracks row's Figure: its plots start where the rows' time ruler does, with no axis across of its own. */
const ROW = { size: { width: 40 + 600 + COLOUR_BAR_ROOM, height: 96 }, margin: { left: 40, right: 0, top: 0, bottom: 0 }, acrossAxis: false };

test('a Figure given its margins and no axis across fills its box: the plot starts at the margin, nothing is ticked across, and the draw asks for that plot', () => {
    const page = figurePage();
    const figure = page.figure(undefined, ROW);
    figure.show(SPEC, null);
    const [draw] = page.draws();
    const payload = draw.message.payload as FigureDrawPayload;
    draw.answer(picture(payload, 'p1'));
    assert.equal(payload.width, 600);
    assert.deepEqual(payload.laneHeights, [{ lane: 'image', height: 96 }]);
    const [lane] = figure.inspect().lanes;
    assert.deepEqual(lane.frame, { left: 40, top: 0, width: 600, height: 96 });
    assert.deepEqual(lane.xTicks, [], 'the screen draws the axis across once for all its rows');
    assert.ok(lane.yTicks.length > 0, 'the axis up is still the Figure\'s');
});

const RULE_PALETTE = 'Rule: docs/display-rules.md R5 (レベルの絵の色はテーマごとに 1 つ). Fix: src/webview/shell/levelColours.ts and src/webview/figure/imageLane.ts.';

test('a level is coloured in the theme\'s level palette: dark theme from dark purple (small) to pale yellow (large), light theme from pale yellow (small) to dark purple (large), held at the ends (R5)', () => {
    try {
        useLightLevelColors(false);
        assert.equal(colourOf(-100, -100, 0, 'level'), 'rgb(34,16,62)', RULE_PALETTE);
        assert.equal(colourOf(0, -100, 0, 'level'), 'rgb(252,244,170)', RULE_PALETTE);
        assert.equal(colourOf(-140, -100, 0, 'level'), colourOf(-100, -100, 0, 'level'));
        assert.equal(colourOf(6, -100, 0, 'level'), colourOf(0, -100, 0, 'level'));
        useLightLevelColors(true);
        assert.equal(colourOf(-100, -100, 0, 'level'), 'rgb(255,246,196)', RULE_PALETTE);
        assert.equal(colourOf(0, -100, 0, 'level'), 'rgb(52,12,84)', RULE_PALETTE);
        assert.equal(colourOf(-140, -100, 0, 'level'), colourOf(-100, -100, 0, 'level'));
        assert.equal(colourOf(6, -100, 0, 'level'), colourOf(0, -100, 0, 'level'));
    } finally { useLightLevelColors(false); }
});

test('the level palette\'s middle stops are at 30 % and 68 % of the colour range, in either theme (R5)', () => {
    // (A shade is one of 256: the stop's own colour is the nearest shade's, within a step of its channels.)
    const rgb = (value: number): number[] => (colourOf(value, 0, 255, 'level').match(/\d+/g) ?? []).map(Number);
    const within = (actual: number[], expected: readonly number[], what: string): void => assert.ok(actual.every((part, at) => Math.abs(part - expected[at]) <= 3), `${what}: ${actual.join(',')} is not ${expected.join(',')}. ${RULE_PALETTE}`);
    try {
        for (const light of [false, true]) {
            useLightLevelColors(light);
            const stops = light ? LIGHT_LEVEL_COLORS : DARK_LEVEL_COLORS;
            assert.deepEqual(LEVEL_COLOR_POSITIONS, [0, 0.3, 0.68, 1]);
            LEVEL_COLOR_POSITIONS.forEach((position, at) => within(rgb(Math.round(position * 255)), stops[at], `${light ? 'light' : 'dark'} stop ${at}`));
        }
    } finally { useLightLevelColors(false); }
});

test('the place of no cell is the quiet end of the theme\'s palette; signed values keep white at zero in either theme (R5)', () => {
    try {
        useLightLevelColors(false);
        assert.deepEqual([emptyColourOf('level'), emptyColourOf('signed'), colourOf(0, -6, 6, 'signed')], ['rgb(34,16,62)', '#fff', 'rgb(255,255,255)']);
        const signedDark = [colourOf(-6, -6, 6, 'signed'), colourOf(6, -6, 6, 'signed')];
        useLightLevelColors(true);
        assert.deepEqual([emptyColourOf('level'), emptyColourOf('signed'), colourOf(0, -6, 6, 'signed')], ['rgb(255,246,196)', '#fff', 'rgb(255,255,255)']);
        assert.deepEqual([colourOf(-6, -6, 6, 'signed'), colourOf(6, -6, 6, 'signed')], signedDark, 'a signed picture is the same in both themes');
    } finally { useLightLevelColors(false); }
});

test('a theme switched tells every listener once, and none after it stopped listening; the same theme again tells no one', () => {
    let told = 0;
    const stop = onLevelColors(() => { told += 1; });
    try {
        useLightLevelColors(true);
        useLightLevelColors(true);
        assert.equal(told, 1);
        useLightLevelColors(false);
        assert.equal(told, 2);
        stop();
        useLightLevelColors(true);
        assert.equal(told, 2);
    } finally { stop(); useLightLevelColors(false); }
});

test('a Figure shown is painted again when the theme is switched, asking for no picture, and no more once disposed (R5)', () => {
    const page = figurePage();
    const { figure } = shown(page);
    const asked = page.draws().length;
    let painted = 0;
    const context = figure.canvas.getContext.bind(figure.canvas);
    figure.canvas.getContext = ((...args: Parameters<typeof context>) => { painted += 1; return context(...args); }) as typeof figure.canvas.getContext;
    try {
        useLightLevelColors(true);
        assert.ok(painted > 0, `the Figure was not painted again on a theme switch. ${RULE_PALETTE}`);
        assert.equal(page.draws().length, asked, 'a colour is not a value: no picture is asked for again');
        figure.dispose();
        painted = 0;
        useLightLevelColors(false);
        assert.equal(painted, 0, 'a disposed Figure no longer listens');
    } finally { useLightLevelColors(false); }
});

test('every number and name beside a Figure\'s lanes and its colour bar is written in the theme\'s axis ink (R5)', () => {
    const page = figurePage();
    const written: Array<[string, string]> = [];
    const state: Record<string, unknown> = { canvas: null };
    const context = new Proxy(state, {
        get: (own, name) => (name === 'measureText' ? (text: string) => ({ width: text.length * 6 })
            : name === 'fillText' ? (text: string) => { written.push([text, String(own.fillStyle)]); }
                : name === 'getLineDash' ? () => [] : name in own ? own[String(name)] : () => undefined),
        set: (own, name, value) => { own[String(name)] = value; return true; },
    });
    const { figure } = shown(page);
    figure.canvas.getContext = (() => context) as unknown as typeof figure.canvas.getContext;
    try {
        for (const light of [true, false]) {
            written.length = 0;
            useLightLevelColors(light);
            assert.ok(written.length > 4, 'the axes and the colour bar are written');
            assert.deepEqual(written.filter(([, colour]) => colour !== axisInk()), [], 'Rule: docs/display-rules.md R5. Fix: figure.ts, axisInk');
        }
        figure.dispose();
    } finally { useLightLevelColors(false); }
});

// ── An image's pixels (imagePixelsOf) ────────────────────────────────────────────────────────────────────────────────

const UP = axisScale(20, 4000, true);
const pixelAt = (pixels: ReturnType<typeof imagePixelsOf>, data: Uint8ClampedArray, px: number, py: number): number[] => [...data.slice((py * pixels.width + px) * 4, (py * pixels.width + px) * 4 + 4)];
/** The pixel row of a frequency in a plot 256 px tall on 20 Hz … 4 kHz. */
const rowPx = (hz: number): number => Math.round((1 - UP.fraction(hz)) * 256);

test('an image\'s pixels are its cells where its edges say: a cell\'s colour all over it, clear where it has no value', () => {
    const pixels = imagePixelsOf(IMAGE as never, 600, 256, axisScale(0, 2, false), UP, [-100, 0]);
    assert.deepEqual([pixels.left, pixels.width, pixels.height, pixels.whole], [0, 600, 256, true]);
    const data = pixels.data();
    assert.equal(data.length, 600 * 256 * 4);
    const shade = (value: number): number[] => [...(colourOf(value, -100, 0, 'level').match(/\d+/g) ?? []).map(Number), 255];
    // The first row (20 … 200 Hz) is at the bottom, the first column (0 … 0.5 s) at the left.
    assert.deepEqual(pixelAt(pixels, data, 10, rowPx(60)), shade(-90));
    assert.deepEqual(pixelAt(pixels, data, 590, rowPx(60)), shade(-60));
    assert.deepEqual(pixelAt(pixels, data, 10, rowPx(3000)), shade(-10));
    // A cell's last pixel and its neighbour's first: no seam, no cell drawn over another.
    assert.deepEqual([pixelAt(pixels, data, 149, rowPx(60)), pixelAt(pixels, data, 150, rowPx(60))], [shade(-90), shade(-80)]);
    assert.deepEqual(pixelAt(pixels, data, 400, rowPx(600)), [0, 0, 0, 0], 'a cell with no value is clear: what lies under shows');
});

test('an image moved across has the same pixels at another place: none is made again for a pan', () => {
    const at = imagePixelsOf(IMAGE as never, 600, 256, axisScale(0, 2, false), UP, [-100, 0]);
    const moved = imagePixelsOf(IMAGE as never, 600, 256, axisScale(0.5, 2.5, false), UP, [-100, 0]);
    assert.deepEqual([moved.left, moved.width, moved.whole], [-150, 600, true], 'put 150 px further left');
    assert.deepEqual([...moved.data()], [...at.data()]);
    // Looked at more closely it has other pixels (twice as wide), and is still the whole image's.
    const closer = imagePixelsOf(IMAGE as never, 600, 256, axisScale(0.5, 1.5, false), UP, [-100, 0]);
    assert.deepEqual([closer.left, closer.width, closer.whole], [-300, 1200, true]);
});

test('an image far wider than the plot is made for the plot\'s part alone', () => {
    const far = axisScale(1, 1.0001, false);
    const pixels = imagePixelsOf(IMAGE as never, 600, 256, far, UP, [-100, 0]);
    assert.ok(2 / 0.0001 * 600 > WHOLE_IMAGE_PIXELS);
    assert.deepEqual([pixels.left, pixels.width, pixels.whole], [0, 600, false]);
    const data = pixels.data();
    // 1 s … 1.0001 s is inside the third column (1 … 1.5 s): its cell of the first row all across.
    const shade = [...(colourOf(-70, -100, 0, 'level').match(/\d+/g) ?? []).map(Number), 255];
    assert.deepEqual([pixelAt(pixels, data, 0, rowPx(60)), pixelAt(pixels, data, 599, rowPx(60))], [shade, shade]);
});

test('levels and signed values are the pixels colourOf says, in either theme', () => {
    const rgba = (text: string): number[] => [...(text.match(/\d+/g) ?? []).map(Number), 255];
    try {
        for (const light of [false, true]) for (const palette of ['level', 'signed'] as const) {
            useLightLevelColors(light);
            const pixels = imagePixelsOf(IMAGE as never, 600, 256, axisScale(0, 2, false), UP, [-100, 0], palette);
            assert.deepEqual(pixelAt(pixels, pixels.data(), 200, rowPx(600)), rgba(colourOf(-40, -100, 0, palette)), palette);
        }
    } finally { useLightLevelColors(false); }
});

test('where an image over recordings has no value is a grey that no signed value has, in either theme: never the white of 0', () => {
    try {
        for (const light of [false, true]) {
            useLightLevelColors(light);
            const [r, g, b] = [1, 3, 5].map(at => parseInt(noValueColour().slice(at, at + 2), 16));
            assert.ok(r === g && g === b && r < 230, 'Rule: docs/display-rules.md R5. Fix: src/webview/figure/imageLane.ts noValueColour (a signed value is white, or bluish, or reddish)');
        }
    } finally { useLightLevelColors(false); }
});

test('past its whole axis across (a recording\'s end) an image lane paints nothing: the colour of no value is the recording\'s alone', () => {
    const page = figurePage();
    // The recording is 0 … 2 s; the screen shows 1 … 3 s (a longer recording's row beside it sets the time on screen).
    const { figure } = shown(page, { x: [1, 3] });
    const image = figure.inspect().lanes[0].image;
    assert.ok(image);
    near(image.ground[0], FRAME.left, 'painted from the plot\'s left side');
    near(image.ground[1], FRAME.left + FRAME.width / 2, 'to the recording\'s end (2 s), not to the plot\'s right side');
    // The whole recording on screen: the whole plot.
    const whole = shown(figurePage()).figure.inspect().lanes[0].image;
    assert.deepEqual(whole?.ground, [FRAME.left, FRAME.left + FRAME.width]);
});

test('the screen\'s own ticks across are drawn down an image lane too, where the screen says they are (acrossGrid)', () => {
    const page = figurePage();
    const figure = page.figure(undefined, { ...SIZE, acrossAxis: false, acrossGrid: () => [0.25, 0.5, 1.5, -0.1] });
    figure.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: SIZE.size.width, height: SIZE.size.height, right: SIZE.size.width, bottom: SIZE.size.height, x: 0, y: 0, toJSON: () => ({}) });
    figure.show(SPEC, null);
    const [draw] = page.draws();
    draw.answer(picture(draw.message.payload as FigureDrawPayload, 'p1'));
    const lane = figure.inspect().lanes[0];
    assert.deepEqual(lane.xTicks, [], 'the Figure has no ticks across of its own');
    assert.deepEqual(lane.grid, [lane.frame.left + lane.frame.width * 0.25, lane.frame.left + lane.frame.width * 0.5].map(Math.round), 'a line at each tick inside the plot, none outside it');
    // With no such axis told, none.
    assert.equal(shown(figurePage()).figure.inspect().lanes[0].grid, undefined);
});

// ── The image kept under (FigureOptions.imageUnder) ──────────────────────────────────────────────────────────────────

test('the widest picture of the answer a lane keeps under stays under the picture drawn: of that answer alone, and never read', () => {
    const page = figurePage();
    let under: string | undefined = 'rec';
    const figure = page.figure(undefined, { ...SIZE, imageUnder: () => under });
    figure.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: SIZE.size.width, height: SIZE.size.height, right: SIZE.size.width, bottom: SIZE.size.height, x: 0, y: 0, toJSON: () => ({}) });
    figure.show(SPEC, null);
    const first = page.draws()[0];
    first.answer(picture(first.message.payload as FigureDrawPayload, 'p1'));
    // A zoom's own answer (another key), reaching 0.75 … 1.25 s, drawn on 0.5 … 1.5 s.
    const zoomSpec: FigureSpec = { lanes: [{ id: 'image', kind: 'image', lines: [{ id: 'sound', of: { key: 'zoom' } }] }], keys: [{ key: 'zoom', state: 'usable', version: 'v1' }] };
    figure.show(zoomSpec, { x: [0.5, 1.5] });
    const second = page.draws().at(-1);
    assert.ok(second);
    const reply = picture(second.message.payload as FigureDrawPayload, 'p2');
    (reply.lanes ?? [])[0].image = { ...IMAGE, key: 'zoom', columnEdges: [0.75, 0.875, 1, 1.125, 1.25] } as never;
    second.answer(reply);
    const image = figure.inspect().lanes[0].image;
    assert.ok(image);
    assert.equal(image.key, 'zoom', 'the picture drawn, and read, is the zoom\'s');
    near(image.edges.left, FRAME.left + 150, 'the zoom\'s own left edge');
    assert.ok(image.under, 'the whole file\'s picture is kept under it');
    near(image.under.left, FRAME.left - 300, 'the whole file\'s first edge (0 s) on the view 0.5 … 1.5 s');
    near(image.under.right, FRAME.left + 900, 'its last edge (2 s)');
    // The screen names another answer (other settings): the one kept is of nothing now.
    under = 'other';
    assert.equal(figure.inspect().lanes[0].image?.under, undefined);
});

// ── The screen's frame (FigureOptions.frame): grabbed by a picking drag ─────────────────────────────────────────────

type Framing = { part: FigureFramePart; x: [number, number] | null; y: [number, number] | null; done: boolean } | null;
/** An image lane whose plain drag picks (a Tracks row), with the screen's frame on it and everything it is told. */
function framed(page: FigurePage, frame: () => FigureFrame | null) {
    const figure = page.figure(undefined, { ...SIZE, picksRange: () => true, frame });
    figure.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: SIZE.size.width, height: SIZE.size.height, right: SIZE.size.width, bottom: SIZE.size.height, x: 0, y: 0, toJSON: () => ({}) });
    const told: Framing[] = [];
    const ranges: number[][] = [];
    const views: FigureView[] = [];
    figure.on('framing', drag => { told.push(drag ? { part: drag.part, x: drag.x, y: drag.y, done: drag.done } : null); });
    figure.on('range', range => { ranges.push(range.x); });
    figure.on('view', view => { views.push(view); });
    figure.show(SPEC, null);
    const [draw] = page.draws();
    draw.answer(picture(draw.message.payload as FigureDrawPayload, 'p1'));
    const drag = (from: [number, number], by: [number, number], extra: MouseEventInit = {}): void => {
        page.mouse(figure.canvas, 'mousedown', from[0], from[1], extra);
        page.mouse(page.document, 'mousemove', from[0] + by[0], from[1] + by[1], { buttons: 1, ...extra });
    };
    const letGo = (at: [number, number]): void => page.mouse(page.document, 'mouseup', at[0], at[1]);
    return { figure, told, ranges, views, drag, letGo };
}
/** The frame of these tests: 0.5 s to 1.5 s across (150 px to 450 px of the 600), 200 Hz to 2 kHz up. */
const THE_FRAME: FigureFrame = { x: [0.5, 1.5], y: [200, 2000] };
const EDGE = { left: FRAME.left + 150, right: FRAME.left + 450, top: yPx(2000), bottom: yPx(200) };
const MIDDLE: [number, number] = [FRAME.left + 300, (EDGE.top + EDGE.bottom) / 2];
const RULE = 'Rule: docs/display-rules.md R17 (枠は中をつかんで動かし、辺で幅と帯を変える). Fix: frameGripAt / framed in src/webview/figure/figure.ts.';

test('a drag pressed inside the screen\'s frame moves it whole: told at every move and at the release, its size on screen kept, its stretch up held inside the axis (R17)', () => {
    const page = figurePage();
    const { figure, told, ranges, drag, letGo } = framed(page, () => THE_FRAME);
    drag(MIDDLE, [60, 0]);
    assert.equal(told.length, 1, `${RULE} (a move is told as it goes)`);
    assert.deepEqual(told[0]?.part, { left: false, right: false, top: false, bottom: false }, 'grabbed inside: no edge');
    near(told[0]?.x?.[0] ?? NaN, 0.7, 'its start, 60 px (0.2 s) later', 1e-9);
    near(told[0]?.x?.[1] ?? NaN, 1.7, 'its end as far later', 1e-9);
    assert.deepEqual(told[0]?.y, [200, 2000], 'moved across only, its stretch up is as the screen gave it');
    assert.equal(told[0]?.done, false);
    assert.ok(figure.inspect().box, 'the frame\'s box is drawn where it is dragged to');
    assert.match(figure.inspect().boxLabel ?? '', /0\.70.*1\.70.*200.*2/u, 'and says its time and its band');
    letGo([MIDDLE[0] + 60, MIDDLE[1]]);
    assert.equal(told.at(-1)?.done, true, `${RULE} (the release ends it)`);
    assert.equal(figure.inspect().box, null);
    assert.deepEqual(ranges, [], 'a frame grabbed picks no new stretch');
    // Up the logarithmic axis the frame keeps its height on screen: its ratio.
    told.length = 0;
    drag(MIDDLE, [0, -20]);
    const up = told[0]?.y ?? [NaN, NaN];
    assert.ok(up[0] > 200 && up[1] > 2000, 'both ends went up');
    near(up[1] / up[0], 10, 'a decade stays a decade', 1e-6);
    // Pushed past the top of the axis it stops there, as tall as it was.
    page.mouse(page.document, 'mousemove', MIDDLE[0], MIDDLE[1] - 1000, { buttons: 1 });
    const top = told.at(-1)?.y ?? [NaN, NaN];
    near(top[1], 4000, 'held under the axis\'s top', 1e-6);
    near(top[0], 400, 'as tall as it was', 1e-6);
    // Shift held: it keeps to the axis it went further along.
    page.mouse(page.document, 'mousemove', MIDDLE[0] + 90, MIDDLE[1] - 20, { buttons: 1, shiftKey: true });
    assert.deepEqual(told.at(-1)?.y, [200, 2000], 'further across than up: across only');
    letGo([MIDDLE[0] + 90, MIDDLE[1] - 20]);
    figure.dispose();
});

test('a frame reaching over the lane\'s axis (a band placed on a recording of a higher rate) moves by what it is dragged, and is not pushed back inside (R17)', () => {
    const page = figurePage();
    // The axis ends at 4 kHz.
    const { figure, told, drag, letGo } = framed(page, () => ({ x: [0.5, 1.5], y: [400, 16000] }));
    const pressed: [number, number] = [MIDDLE[0], yPx(1500)];
    drag(pressed, [60, 0]);
    assert.deepEqual(told.at(-1)?.y, [400, 16000], `${RULE} (across only: the band as it was)`);
    page.mouse(page.document, 'mousemove', pressed[0] + 60, pressed[1] + 3, { buttons: 1 });
    const down = told.at(-1)?.y ?? [NaN, NaN];
    near(down[1] / down[0], 40, `${RULE} (its height on screen kept)`, 1e-6);
    assert.ok(down[0] < 400 && down[0] > 360, `${RULE} (3 px down, not pushed down to the axis's end: ${down.join('–')} Hz)`);
    // Up it goes no farther over the end than it reaches.
    page.mouse(page.document, 'mousemove', pressed[0] + 60, pressed[1] - 30, { buttons: 1 });
    near(told.at(-1)?.y?.[1] ?? NaN, 16000, 'no higher', 1e-6);
    letGo([pressed[0] + 60, pressed[1]]);
    figure.dispose();
});

test('a drag pressed on an edge of the frame moves that edge alone, a corner its two; an edge is grabbed within 5 px on either side, and never dragged past the other (R17)', () => {
    const page = figurePage();
    const { figure, told, ranges, drag, letGo } = framed(page, () => THE_FRAME);
    assert.ok(2 * FRAME_GRIP_PX >= 8, `${RULE} (an edge's hit area is at least 8 px)`);
    // The left edge, pressed 5 px outside it, dragged 30 px left: the start alone moves; no box where the screen shows
    // the loop itself as it is dragged (`ranging`: a Tracks row), a box where it does not (a spectrogram of 比較解析).
    const off = figure.on('ranging', () => undefined);
    drag([EDGE.left - FRAME_GRIP_PX, MIDDLE[1]], [-30, 12]);
    assert.deepEqual(told[0]?.part, { left: true, right: false, top: false, bottom: false }, RULE);
    near(told[0]?.x?.[0] ?? NaN, 0.4, 'the start, 30 px (0.1 s) earlier', 1e-9);
    assert.equal(told[0]?.x?.[1], 1.5, 'the end stays as the screen gave it');
    assert.deepEqual(told[0]?.y, [200, 2000], 'and so does the band, whatever the hand does up and down');
    assert.equal(figure.inspect().box, null, 'an end of the loop moved draws no box');
    // Dragged past the other end it stops short of it.
    page.mouse(page.document, 'mousemove', EDGE.right + 80, MIDDLE[1], { buttons: 1 });
    const crossed = told.at(-1)?.x ?? [NaN, NaN];
    assert.ok(crossed[0] < crossed[1], `${RULE} (the ends never cross)`);
    near(crossed[1] - crossed[0], (FRAME_MIN_PX / 600) * 2, 'the least width, 9 px', 1e-9);
    letGo([EDGE.right + 80, MIDDLE[1]]);
    off();
    drag([EDGE.left, MIDDLE[1]], [-30, 0]);
    assert.ok(figure.inspect().box, 'nothing else shows the end moving: the box does');
    letGo([EDGE.left - 30, MIDDLE[1]]);
    // The top edge, pressed 5 px inside it: the band's high end alone, and the box is drawn.
    told.length = 0;
    drag([MIDDLE[0], EDGE.top + FRAME_GRIP_PX], [25, -10]);
    assert.deepEqual(told[0]?.part, { left: false, right: false, top: true, bottom: false }, RULE);
    assert.deepEqual(told[0]?.x, [0.5, 1.5], 'the loop stays');
    assert.equal(told[0]?.y?.[0], 200, 'the foot stays');
    assert.ok((told[0]?.y?.[1] ?? 0) > 2000, 'the top went up');
    assert.ok(figure.inspect().box, 'the band moving is drawn as a box');
    letGo([MIDDLE[0] + 25, EDGE.top - 5]);
    // The foot's right corner: the end and the foot.
    told.length = 0;
    drag([EDGE.right, EDGE.bottom], [20, 10]);
    assert.deepEqual(told[0]?.part, { left: false, right: true, top: false, bottom: true }, RULE);
    near(told[0]?.x?.[1] ?? NaN, 1.5 + 20 / 300, 'the end', 1e-9);
    assert.ok((told[0]?.y?.[0] ?? 999) < 200, 'the foot went down');
    letGo([EDGE.right + 20, EDGE.bottom + 10]);
    // 6 px outside the left edge is the plot: a new stretch is picked, nothing grabbed.
    told.length = 0;
    drag([EDGE.left - FRAME_GRIP_PX - 1, MIDDLE[1]], [-60, 0]);
    letGo([EDGE.left - FRAME_GRIP_PX - 61, MIDDLE[1]]);
    assert.deepEqual([told.length, ranges.length], [0, 1], `${RULE} (past the hit area a drag picks anew)`);
    figure.dispose();
});

test('a frame smaller on screen than the least a drag makes is not made larger by it: its end drawn sideways leaves the band, and it can be drawn in (R17)', () => {
    const page = figurePage();
    // 100 Hz at 1 kHz is a few px high; 0.01 s is 3 px wide.
    const small: FigureFrame = { x: [0.5, 0.51], y: [1000, 1100] };
    assert.ok(yPx(1000) - yPx(1100) < FRAME_MIN_PX, 'lower than the least');
    const { figure, told, drag, letGo } = framed(page, () => small);
    const right = FRAME.left + 153, middle = (yPx(1000) + yPx(1100)) / 2;
    drag([right + 2, middle], [30, 0]);
    assert.equal(told[0]?.part.right, true, RULE);
    assert.deepEqual(told[0]?.y, [1000, 1100], `${RULE} (the band is as it was)`);
    near(told[0]?.x?.[1] ?? NaN, 0.61, 'the end, 30 px (0.1 s) later', 1e-9);
    page.mouse(page.document, 'mousemove', right - 2, middle, { buttons: 1 });
    const x = told.at(-1)?.x ?? [NaN, NaN];
    assert.ok(x[1] > x[0] && x[1] < 0.51, `${RULE} (drawn in: ${x.join('–')} s)`);
    letGo([right - 2, middle]);
    figure.dispose();
});

test('a frame with a stretch across only (a loop) is grabbed by its ends, not inside; one up only (a band) by its top and foot; an Alt+drag on the frame is still the box zoom; Esc and a lost release tell null (R17)', () => {
    const page = figurePage();
    let frame: FigureFrame | null = { x: [0.5, 1.5], y: null };
    const { figure, told, ranges, views, drag, letGo } = framed(page, () => frame);
    drag(MIDDLE, [40, 0]);
    letGo([MIDDLE[0] + 40, MIDDLE[1]]);
    assert.deepEqual([told.length, ranges.length], [0, 1], `${RULE} (inside a loop a drag picks anew)`);
    drag([EDGE.right, FRAME.top + 4], [40, 0]);
    assert.deepEqual(told[0]?.part, { left: false, right: true, top: false, bottom: false }, 'a loop\'s end is grabbed over the lane\'s whole height');
    assert.equal(told[0]?.y, null);
    // Esc lets the drag go: the screen puts back what it showed.
    page.key('Escape');
    assert.equal(told.at(-1), null, `${RULE} (Esc tells null)`);
    letGo([EDGE.right + 40, FRAME.top + 4]);
    assert.equal(told.filter(drag => drag?.done).length, 0, 'nothing is done after Esc');
    // A band only: its top and foot over the lane's whole width, not its inside.
    frame = { x: null, y: [200, 2000] };
    told.length = 0; ranges.length = 0;
    drag([FRAME.left + 20, EDGE.bottom], [0, 15]);
    assert.deepEqual(told[0]?.part, { left: false, right: false, top: false, bottom: true }, 'a band\'s foot is grabbed anywhere across');
    assert.equal(told[0]?.x, null);
    // The release lost (a move with no button): null.
    page.mouse(page.document, 'mousemove', FRAME.left + 20, EDGE.bottom + 20, { buttons: 0 });
    assert.equal(told.at(-1), null, `${RULE} (a lost release tells null)`);
    // An Alt+drag on the frame zooms where the plain drag picks: the frame is not grabbed.
    frame = THE_FRAME;
    told.length = 0;
    drag(MIDDLE, [60, 40], { altKey: true });
    page.mouse(page.document, 'mouseup', MIDDLE[0] + 60, MIDDLE[1] + 40, { altKey: true });
    assert.deepEqual([told.length, views.length], [0, 1], 'Alt+drag is the box zoom, on the frame too');
    figure.dispose();
});

test('a band from 0 Hz keeps its foot on a logarithmic axis when it cannot go lower; zoomed in above its foot, only its top is there to grab (R17)', () => {
    const page = figurePage();
    let frame: FigureFrame = { x: [0.5, 1.5], y: [0, 2000] };
    const { figure, told, drag, letGo } = framed(page, () => frame);
    const inside: [number, number] = [FRAME.left + 300, EDGE.top + 60];
    drag(inside, [60, 40]);
    assert.deepEqual(told.at(-1)?.y, [0, 2000], `${RULE} (its foot is at the axis's: a move down leaves the band as it is)`);
    letGo([inside[0] + 60, inside[1] + 40]);
    // Zoomed in to 500 Hz and up: the foot is under the lane, so its lowest place is the inside of the frame, not its foot.
    const view: FigureView = { x: [null, null], lanes: [{ lane: 'image', y: [500, null] }] };
    figure.show(SPEC, view);
    const [draw] = page.draws();
    draw.answer(picture(draw.message.payload as FigureDrawPayload, 'p2'));
    told.length = 0;
    frame = { x: null, y: [0, 2000] };
    const foot: [number, number] = [FRAME.left + 300, FRAME.top + FRAME.height - 1];
    drag(foot, [0, -30]);
    assert.deepEqual(told, [], `${RULE} (no foot at the bottom of a lane zoomed in above it)`);
    figure.dispose();
});

test('a drag from the screen\'s handle beside the frame moves it whole, as one from its inside does; a press let go there does nothing on the plot (R17)', () => {
    const page = figurePage();
    let frame: FigureFrame | null = THE_FRAME;
    const { figure, told, ranges, views, drag, letGo } = framed(page, () => frame);
    const handle: [number, number] = [EDGE.right - 10, EDGE.top - 16];
    drag(MIDDLE, [60, 20]);
    letGo([MIDDLE[0] + 60, MIDDLE[1] + 20]);
    const fromInside = told.at(-1);
    assert.equal(fromInside?.done, true);
    told.length = 0;
    const press = (at: [number, number]): boolean => figure.grabFrame('image', new page.window.MouseEvent('mousedown', { button: 0, clientX: at[0], clientY: at[1] }));
    assert.equal(press(handle), true);
    page.mouse(page.document, 'mousemove', handle[0] + 60, handle[1] + 20, { buttons: 1 });
    letGo([handle[0] + 60, handle[1] + 20]);
    assert.deepEqual(told.at(-1), fromInside, `${RULE} (the same move of the pointer, the same frame: grabFrame)`);
    // Let go where it was pressed: no click of the plot, nothing picked, nothing zoomed.
    told.length = 0;
    press(handle);
    letGo(handle);
    assert.deepEqual([told.length, ranges.length, views.length], [0, 0, 0]);
    // A loop alone, not grabbed by its inside, is moved by its handle; no frame, nothing to grab.
    frame = { x: [0.5, 1.5], y: null };
    press(handle);
    page.mouse(page.document, 'mousemove', handle[0] + 30, handle[1], { buttons: 1 });
    near(told.at(-1)?.x?.[0] ?? NaN, 0.6, 'the loop moved', 1e-9);
    page.key('Escape');
    assert.equal(told.at(-1), null, `${RULE} (Esc puts it back)`);
    frame = null;
    assert.equal(press(handle), false);
    figure.dispose();
});

test('the pointer over the frame shows what a press there grabs, and where the frame is drawn is told to the screen (R17)', () => {
    const page = figurePage();
    const { figure } = framed(page, () => THE_FRAME);
    const move = (x: number, y: number): string => { page.mouse(figure.canvas, 'mousemove', x, y, { buttons: 0 }); return figure.canvas.style.cursor; };
    assert.equal(move(MIDDLE[0], MIDDLE[1]), 'move', `${RULE} (inside: move)`);
    assert.equal(move(EDGE.left, MIDDLE[1]), 'ew-resize', `${RULE} (a side: ↔)`);
    assert.equal(move(MIDDLE[0], EDGE.top), 'ns-resize', `${RULE} (top or foot: ↕)`);
    assert.equal(move(EDGE.left, EDGE.top), 'nwse-resize', 'the top left corner');
    assert.equal(move(EDGE.right, EDGE.top), 'nesw-resize', 'the top right corner');
    assert.equal(move(FRAME.left + 20, FRAME.top + 20), '', 'off the frame the pointer is the screen\'s');
    const box = figure.frameBox('image');
    assert.ok(box);
    near(box.left ?? NaN, EDGE.left, 'the frame\'s left edge as drawn', 1e-6);
    near(box.right ?? NaN, EDGE.right, 'its right edge', 1e-6);
    near(box.top ?? NaN, EDGE.top, 'its top (2 kHz on the log axis)', 1e-6);
    near(box.bottom ?? NaN, EDGE.bottom, 'its foot (200 Hz)', 1e-6);
    figure.dispose();
});
