import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, settled, test, type Page } from './canvasAudit';
import { getStrings } from '../../shared/i18n/strings';
import { buildUiSmokeRowFiguresHtml } from './buildHtml';
import { backendRequired } from './entryHelpers';
import { bridgeComparison, backendPython, RealBackend } from './realBackend';
import { answerBandAsks, laneOf, pointOnLane, pointOnRowAxis, ROW_WAVE, seenFigure, type Seen } from './tracksFigures';

/**
 * The Tracks screen's rows on the Figure path: a channel's waveform and spectrogram are one Figure,
 * drawn by the figure service from the answers the REAL backend keeps (`track-answers`), on the screen's own state.
 *
 * Checked: the row asks its answers once and draws both lanes beside the rows' axis column; a click puts the cursor
 * at the time of the sample read there; an Alt+drag box on the waveform is the screen's time on screen (the ruler's too),
 * and the R key is the screen's reset; Shift+drag shifts the recording's place in time; a row zoomed past the
 * whole file's columns, or boxed to a narrow band, shows the frames and the bins that are there (R3); zoomed or
 * scrolled, the waveform's range up stays the whole recording's (R16); a drag shows its loop while dragged (R17).
 */
const RATE = 8000, SECONDS = 2, LONG_SECONDS = 120;
const ROW = '#track-row-figure-0 canvas[data-figure]';
let backend: RealBackend | undefined;
let folder = '';
let sound = '';
let longSound = '';
/** A shorter recording of a lower rate, for a second row: 1 s, up to 1.6 kHz. */
let lowSound = '';
const LOW_RATE = 3200, LOW_SECONDS = 1;
const LOW_ROW = '#track-row-figure-1 canvas[data-figure]';
let backendError = '';

/** 2 s of a tone: 440 Hz at half of full scale, then 1 kHz at a quarter of it (16-bit PCM, mono). */
function writeSound(filePath: string, seconds = SECONDS, rate = RATE): void {
    const count = rate * seconds;
    const data = Buffer.alloc(count * 2);
    for (let i = 0; i < count; i += 1) {
        const late = i >= count / 2;
        data.writeInt16LE(Math.round(32767 * (late ? 0.25 : 0.5) * Math.sin((2 * Math.PI * (late ? 1000 : 440) * i) / rate)), i * 2);
    }
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
    head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28);
    head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
    writeFileSync(filePath, Buffer.concat([head, data]));
}

test.beforeAll(() => {
    folder = mkdtempSync(path.join(tmpdir(), 'row-figures-ui-'));
    sound = path.join(folder, 'two-tones.wav');
    writeSound(sound);
    longSound = path.join(folder, 'two-tones-long.wav');
    writeSound(longSound, LONG_SECONDS);
    lowSound = path.join(folder, 'two-tones-low.wav');
    writeSound(lowSound, LOW_SECONDS, LOW_RATE);
    if (!backendPython()) { backendError = 'no Python found'; return; }
    try { backend = new RealBackend(); } catch (error) { backendError = error instanceof Error ? error.message : String(error); }
});
test.afterAll(() => {
    backend?.close();
    if (folder) rmSync(folder, { recursive: true, force: true });
});

const ready = (): boolean => {
    if (!backend && backendRequired()) throw new Error(`the Python backend is required here (AWA_REQUIRE_BACKEND, or the repo's .venv) but could not run: ${backendError}`);
    return !!backend;
};

async function openRows(page: Page, file = sound, seconds = SECONDS, autoStft = false, playable = false): Promise<() => Promise<string[]>> {
    await page.setViewportSize({ width: 1280, height: 900 });
    // With the automatic settings the track is the backend's own analysis of the file, as in the product: it names
    // the file's version and the STFT of the analysis, and the page takes a row's answers only when they are of both.
    const analysis = autoStft ? await backend!.request({ cmd: 'analyze', filePath: file }) : undefined;
    // (`playable`: the page plays the recording itself, as the panel's resource address would give it.)
    const audioSource = playable ? `data:audio/wav;base64,${readFileSync(file).toString('base64')}` : undefined;
    await page.setContent(buildUiSmokeRowFiguresHtml(file, { sampleRateHz: RATE, durationSeconds: seconds, autoStft, analysis, ...(audioSource ? { audioSource } : {}) }), { waitUntil: 'domcontentloaded' });
    return bridgeComparison(page, backend!, {}, true);
}
/** The recording and the shorter one of a lower rate under it, both playable. */
async function openTwoRows(page: Page): Promise<() => Promise<string[]>> {
    await page.setViewportSize({ width: 1280, height: 900 });
    const audio = (file: string): string => `data:audio/wav;base64,${readFileSync(file).toString('base64')}`;
    await page.setContent(buildUiSmokeRowFiguresHtml(sound, { sampleRateHz: RATE, durationSeconds: SECONDS, audioSource: audio(sound), more: [{ filePath: lowSound, sampleRateHz: LOW_RATE, durationSeconds: LOW_SECONDS, audioSource: audio(lowSound) }] }), { waitUntil: 'domcontentloaded' });
    const stop = await bridgeComparison(page, backend!, {}, true);
    await drawnRow(page);
    await expect.poll(async () => { const now = await seenFigure(page, LOW_ROW).catch(() => null); return !!now && !now.waiting && !!now.lanes[1]?.image; }, { timeout: 30_000, message: 'the second row drew its spectrogram' }).toBe(true);
    await soundsWatched(page);
    return stop;
}
/** The row's Figure once both its lanes are drawn and it waits for no other picture. */
async function drawnRow(page: Page): Promise<Seen> {
    await expect.poll(async () => {
        const now = await seenFigure(page, ROW).catch(() => null);
        return !!now && !now.waiting && now.pictureId !== null && now.lanes.length === 2 && now.lanes[0].lines.length > 0 && !!now.lanes[1].image;
    }, { timeout: 30_000, message: 'the row drew its waveform and its spectrogram' }).toBe(true);
    return seenFigure(page, ROW);
}
const cursorAt = (page: Page): Promise<number> => page.locator('#tracks-wrapper').evaluate(el => Number((el as HTMLElement).dataset.cursorAt));

test('a row on the Figure path draws its waveform and spectrogram from the answers the backend keeps', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openRows(page);
    const seen = await drawnRow(page);
    expect(seen.lanes.map(lane => lane.id)).toEqual(['wave', 'spectrogram']);
    // Beside the rows' axis column, one time axis for both lanes: the whole recording.
    expect(seen.lanes[0].frame.left).toBe(64);
    expect(seen.lanes[1].frame.left).toBe(64);
    expect(seen.lanes[0].range?.x).toEqual([0, SECONDS]);
    expect(seen.lanes[1].range?.x).toEqual([0, SECONDS]);
    // Up the spectrogram: 0 Hz to Nyquist, on the frequency axis setting's default, a linear axis (R18).
    expect(seen.lanes[1].range?.y).toEqual([0, RATE / 2]);
    expect(seen.lanes[1].yLog).toBe(false);
    // The time grid down the waveform is drawn over its band, as the old lanes drew it: a tone fills the lane, and a
    // line under it would not show, so no time could be read down the row (docs/display-rules/R03.md, Tracks 行の縦線).
    const wave = seen.lanes[0];
    const line = (wave.grid ?? []).find(px => px > wave.frame.left + 4 && px < wave.frame.left + wave.frame.width - 4);
    expect(line, 'a time grid line down the waveform').toBeDefined();
    const colours = await page.locator(ROW).evaluate((canvas, at) => {
        const own = canvas as HTMLCanvasElement, ctx = own.getContext('2d')!, ratio = own.width / own.clientWidth;
        const pixel = (x: number): number[] => [...ctx.getImageData(Math.round(x * ratio), Math.round(at.y * ratio), 1, 1).data.slice(0, 3)];
        return { on: pixel(at.x), beside: pixel(at.x + 3) };
    }, { x: line!, y: wave.frame.top + wave.frame.height / 2 });
    expect(colours.on, 'the grid line shows through the waveform\'s band, not hidden under it').not.toEqual(colours.beside);
    // The lanes' own canvases are out of sight, the row says nothing, and its answers were asked once.
    await expect(page.locator('#track-canvas-0')).toBeHidden();
    await expect(page.locator('#track-row-figure-0 .track-row-says')).toBeHidden();
    const asked = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; answers?: string }> }).__uiSmokePostedMessages.filter(message => message.type === 'request-track-detail'));
    expect(asked.map(message => message.answers)).toEqual(['linear']);
    expect(await stop()).toEqual([]);
});

test('a recording added to the tracks or taken off leaves the others\' pictures on screen: the same plots, never empty, no answer of theirs asked again (R3)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openTwoRows(page);
    await page.evaluate(() => {
        const kept = document.querySelector<HTMLCanvasElement>('#track-row-figure-1 canvas[data-figure]')!;
        const world = window as unknown as { __kept: HTMLCanvasElement; __empty: number; __frames: number };
        Object.assign(world, { __kept: kept, __empty: 0, __frames: 0 });
        const look = (): void => {
            world.__frames += 1;
            const shown = kept.isConnected && kept.width > 0 && kept.getContext('2d')!.getImageData(0, 0, kept.width, kept.height).data.some((value, at) => at % 4 === 0 && value > 120);
            if (!shown) world.__empty += 1;
            requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
    });
    const asked = (): Promise<string[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; filePath: string }> }).__uiSmokePostedMessages.filter(message => message.type === 'request-track-detail').map(message => message.filePath));
    const before = (await asked()).filter(file => file === lowSound).length;
    const update = (files: readonly string[]): Promise<void> => page.evaluate(files => {
        const { results } = (window as unknown as { __APP_STATE__: { results: Array<{ filePath: string }> } }).__APP_STATE__;
        window.postMessage({ type: 'analysis-update', results: files.map(file => ({ ...results.find(result => result.filePath === file)! })) }, '*');
    }, files);
    // The first is taken off: the second is the first of the host's list now. Then it is back, behind it.
    await update([lowSound]);
    await expect(page.locator('.track-row')).toHaveCount(1);
    await settled(page);
    expect(await page.evaluate(() => document.querySelector('#track-row-figure-0 canvas[data-figure]') === (window as unknown as { __kept: Element }).__kept)).toBe(true);
    await update([lowSound, sound]);
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect.poll(async () => { const now = await seenFigure(page, LOW_ROW).catch(() => null); return !!now && !now.waiting && !!now.lanes[1]?.image; }, { timeout: 30_000 }).toBe(true);
    await settled(page);
    const world = await page.evaluate(() => { const { __empty, __frames } = window as unknown as { __empty: number; __frames: number }; return { empty: __empty, frames: __frames }; });
    expect(world.frames).toBeGreaterThan(5);
    expect(world.empty, 'frames the recording that stays was not drawn in').toBe(0);
    expect((await asked()).filter(file => file === lowSound).length).toBe(before);
    expect(await page.evaluate(() => document.querySelector('#track-row-figure-0 canvas[data-figure]') === (window as unknown as { __kept: Element }).__kept)).toBe(true);
    expect(await stop()).toEqual([]);
});

test('samples with no room to be kept: the words stand in the waveform\'s own lane, and the spectrogram stays under it', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.setContent(buildUiSmokeRowFiguresHtml(sound, { sampleRateHz: RATE, durationSeconds: SECONDS }), { waitUntil: 'domcontentloaded' });
    // The backend's own answers, but for the samples' key: as it answers where the store could not keep them.
    const short = Object.create(backend!) as RealBackend;
    short.request = async command => {
        const reply = await backend!.request(command);
        if (command.cmd === 'track-answers') for (const channel of reply.channels as Array<{ signal?: string }>) delete channel.signal;
        return reply;
    };
    const stop = await bridgeComparison(page, short, {}, true);
  await expect.poll(async () => { const now = await seenFigure(page, ROW).catch(() => null); return !!now && !now.waiting && !!now.lanes[0]?.image; }, { timeout: 30_000, message: 'the row drew its spectrogram' }).toBe(true);
    const [spectrogram] = (await seenFigure(page, ROW)).lanes;
    expect(spectrogram.id).toBe('spectrogram');
    const says = page.locator('#track-row-figure-0 .track-row-says');
    await expect(says).toHaveText(getStrings('en').rowTooLarge);
    const canvas = (await page.locator(ROW).boundingBox())!, words = (await says.boundingBox())!;
    const waveHeight = Number.parseFloat(await page.locator('#tracks-wrapper').evaluate(el => (el as HTMLElement).style.getPropertyValue('--row-wave')));
    expect(waveHeight).toBeGreaterThan(20);
    expect(spectrogram.frame.top, 'Rule: the spectrogram keeps its place under the waveform\'s lane. Fix: figure.ts, keepsEmptyLanes.').toBeGreaterThanOrEqual(waveHeight);
    expect(words.height).toBeCloseTo(waveHeight, 0);
    expect(words.y + words.height, 'Rule: words about a lane stand in that lane. Fix: trackRowsScreen.ts, says.').toBeLessThanOrEqual(canvas.y + spectrogram.frame.top);
    if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
    expect(await stop()).toEqual([]);
});

test('Tracks in a narrow window: a track\'s name and buttons stand over its figures, which take the width; the ruler\'s times stay over them (D02)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    const stop = await openRows(page);
    await drawnRow(page);
    const row = page.locator('.track-row').first(), canvas = page.locator(ROW);
    const places = async (): Promise<{ plot: number; left: number; ruler: number; header: number; top: number }> => {
        const [lane] = (await seenFigure(page, ROW)).lanes;
        const [head, box, ruler] = [(await row.locator('.track-header').boundingBox())!, (await canvas.boundingBox())!, (await page.locator('#ruler-canvas').boundingBox())!];
        return { plot: lane.frame.width, left: Math.round(box.x + lane.frame.left), ruler: Math.round(ruler.x), header: head.width, top: Math.round(box.y - head.y) };
    };
    const FIX = 'Rule: the figures take the width a narrow window has (docs/design-spec.md, D02). Fix: trackStyles.ts, TRACK_NARROW, and arrangeGeometry.ts trackHeaderBeside.';
    for (const [width, least] of [[390, 250], [600, 450]]) {
        await page.setViewportSize({ width, height: 800 });
        await expect.poll(async () => (await places()).plot, { message: `${FIX} (${width} px)` }).toBeGreaterThanOrEqual(least);
        const now = await places();
        expect(now.top, `${FIX} The header is over the figures, on two lines.`).toBeGreaterThan(40);
        expect(now.top).toBeLessThan(90);
        expect(Math.abs(now.left - now.ruler), `${FIX} The ruler starts where the plots do.`).toBeLessThanOrEqual(1);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    }
    await page.setViewportSize({ width: 700, height: 800 });
    await expect.poll(async () => { const now = await places(); return now.top < 2 && Math.abs(now.left - now.ruler) <= 1; }, { message: 'wider, the header is beside the figures again' }).toBe(true);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('a theme switched while open paints the spectrogram, its colour bar and the cursor over it in that theme\'s level colours, asking for no picture (R5)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openRows(page);
    const seen = await drawnRow(page);
    const frame = laneOf(seen, 'spectrogram').frame;
    // The cursor a quarter along (at the lane's very edge half of its line is cut off).
    const at = await pointOnLane(page, ROW, 'wave', 0.25);
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => cursorAt(page)).toBeGreaterThan(0);
    await page.mouse.move(0, 0);
    await drawnRow(page);
    await settled(page);
    const cursorPx = frame.left + (await cursorAt(page)) / SECONDS * frame.width;
    const fix = 'Rule: docs/display-rules.md R5 (レベルの絵の色はテーマごとに 1 つ). Fix: src/webview/shell/levelColours.ts, src/webview/figure/figure.ts (onLevelColors), src/webview/runtime/common/themeWatch.ts.';
    const look = () => page.locator(ROW).evaluate((canvas, { frame, cursorPx }) => {
        const own = canvas as HTMLCanvasElement, ctx = own.getContext('2d')!, ratio = own.width / own.clientWidth;
        const pixel = (x: number, y: number): number[] => [...ctx.getImageData(Math.round(x * ratio), Math.round(y * ratio), 1, 1).data.slice(0, 3)];
        // The colour bar is 8 px right of the plot and 10 px wide (figure/imageLane.ts COLOUR_BAR); two pixels in from an end is within a step or two of that end's colour.
        const bar = frame.left + frame.width + 13;
        // The cursor's line on the row's layer of marks, down the spectrogram lane (16 px of it: dashes and gaps): every colour drawn there.
        const layer = own.parentElement!.querySelector<HTMLCanvasElement>('canvas.track-row-layer')!;
        const layerRatio = layer.width / layer.clientWidth;
        const data = layer.getContext('2d')!.getImageData(Math.round((cursorPx - 6) * layerRatio), Math.round((frame.top + frame.height / 2) * layerRatio), Math.round(12 * layerRatio), Math.round(16 * layerRatio)).data;
        const marks: number[][] = [];
        for (let at = 0; at < data.length; at += 4) if (data[at + 3] > 100) marks.push([data[at], data[at + 1], data[at + 2]]);
        return { low: pixel(bar, frame.top + frame.height - 2), high: pixel(bar, frame.top + 2), quiet: pixel(frame.left + frame.width * 0.75, frame.top + frame.height * 0.1), marks, picture: (own as HTMLCanvasElement & { __figureInspect: () => { pictureId: string | null } }).__figureInspect().pictureId };
    }, { frame, cursorPx });
    const near = (actual: number[], expected: number[], what: string): void => expect(actual.every((part, at) => Math.abs(part - expected[at]) <= 14), `${what}: ${actual.join(',')} is not near ${expected.join(',')}. ${fix}`).toBe(true);
    const has = (marks: number[][], expected: number[]): boolean => marks.some(mark => mark.every((part, at) => Math.abs(part - expected[at]) <= 8));
    const dark = await look();
    near(dark.low, [34, 16, 62], 'the dark theme\'s bar at its low end');
    near(dark.high, [252, 244, 170], 'the dark theme\'s bar at its high end');
    expect(has(dark.marks, [255, 255, 255]), `the cursor over a dark spectrogram is white. ${fix}`).toBe(true);
    await page.evaluate(() => document.body.setAttribute('data-theme-kind', 'light'));
    await expect.poll(async () => (await look()).low[0], { message: fix }).toBeGreaterThan(240);
    await settled(page);
    const light = await look();
    near(light.low, [255, 246, 196], 'the light theme\'s bar at its low end');
    near(light.high, [52, 12, 84], 'the light theme\'s bar at its high end');
    // A quiet part of the picture (far above the tones) is near the low end in both: dark on the dark theme, pale on the light one.
    expect(dark.quiet[0] + dark.quiet[1] + dark.quiet[2], fix).toBeLessThan(300);
    expect(light.quiet[0] + light.quiet[1] + light.quiet[2], fix).toBeGreaterThan(540);
    expect(has(light.marks, [26, 16, 35]), `the cursor over a light spectrogram is dark ink. ${fix}`).toBe(true);
    expect(has(light.marks, [255, 255, 255]), `with a white halo beside it. ${fix}`).toBe(true);
    expect(light.picture, 'a colour is no value: the same picture, painted again').toBe(dark.picture);
    expect(await stop()).toEqual([]);
});

test('a click, a box and Shift+drag on a row are the screen\'s cursor, time on screen and offset', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openRows(page);
    await drawnRow(page);
    // A click a quarter across: the cursor is at the time of the sample read there.
    const quarter = await pointOnLane(page, ROW, 'wave', 0.25);
    await page.mouse.move(quarter.x, quarter.y);
    await settled(page);
    await page.mouse.click(quarter.x, quarter.y);
    await expect.poll(() => cursorAt(page), { message: 'the cursor went to the time clicked' }).toBeCloseTo(0.5, 1);
    // A box from a quarter to a half across the waveform: the time on screen, on both lanes.
    const half = await pointOnLane(page, ROW, 'wave', 0.5, 0.9);
    await page.mouse.move(quarter.x, quarter.y - 10);
    await page.evaluate(() => {
        const seen: string[] = [];
        Object.assign(window, { altKeys: seen });
        for (const type of ['keydown', 'keyup'] as const) window.addEventListener(type, event => seen.push(`${type} ${event.key}`));
    });
    await page.keyboard.down('Alt');
    await page.mouse.down();
    await page.mouse.move(half.x, half.y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    // Another key between Alt down and up: VS Code does not take the drag for a press of Alt alone, its menu bar's key (#1206).
    expect(await page.evaluate(() => (window as unknown as { altKeys: string[] }).altKeys)).toEqual(['keydown Alt', 'keydown Unidentified', 'keydown Unidentified', 'keyup Alt']);
    await expect.poll(async () => (await seenFigure(page, ROW)).lanes[1].range?.x.map(end => Math.round(end * 100) / 100), { timeout: 15_000, message: 'both lanes show the box\'s time' }).toEqual([0.5, 1]);
    const zoomed = await drawnRow(page);
    expect(zoomed.lanes[0].range?.x.map(end => Math.round(end * 100) / 100)).toEqual([0.5, 1]);
    // The R key over the row is the screen's reset: the whole recording again.
    await page.keyboard.press('r');
    await expect.poll(async () => (await seenFigure(page, ROW)).lanes[0].range?.x, { timeout: 15_000 }).toEqual([0, SECONDS]);
    await drawnRow(page);
    // Shift+drag to the right: the recording starts later.
    const from = await pointOnLane(page, ROW, 'wave', 0.25);
    const to = await pointOnLane(page, ROW, 'wave', 0.5);
    await page.mouse.move(from.x, from.y);
    await page.keyboard.down('Shift');
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect(page.locator('#offset-val-0')).toHaveText(/^\+0\.[45]\d\ds$/);
    expect(await stop()).toEqual([]);
});

/** The loop as the bottom bar says it, or null: the whole recording. */
const loopText = (page: Page): Promise<string | null> => page.locator('#loop-time-display').evaluate(element => (element.getClientRects().length ? element.textContent : null));
/** The loop's ends as the bar writes them, in seconds (under a minute here). */
const loopSpan = async (page: Page): Promise<[number, number]> => {
    const ends = [...(await loopText(page) ?? '').matchAll(/(\d+):(\d+\.\d+)/g)].map(end => Number(end[1]) * 60 + Number(end[2]));
    return [ends[0], ends[1]];
};
const boxDrawn = (page: Page): Promise<{ height: number } | null> => page.locator(ROW).evaluate(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => { box: { height: number } | null } }).__figureInspect().box);

test('a drag on a row shows the loop while it is dragged, never a zoom box; dragging an end moves that end; let go where pressed puts the loop back (R17)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openRows(page);
    await drawnRow(page);
    const rule = 'R17: a drag on a row shows the loop it makes from its first move, not the box zoom\'s rubber band (figure.ts ranging, trackRowsScreen.ts ranging)';
    const at = (across: number) => pointOnLane(page, ROW, 'wave', across);
    const quarter = await at(0.25), middle = await at(0.5), late = await at(0.75);
    expect(await loopText(page)).toBeNull();
    // Pressed a quarter across, held, moved to the middle: the loop is there already, 0.5 s to 1 s, and no box.
    await page.mouse.move(quarter.x, quarter.y);
    await page.mouse.down();
    await page.mouse.move(middle.x, middle.y, { steps: 4 });
    await expect.poll(() => loopText(page), { message: `${rule}: the loop shows mid-drag` }).toMatch(/0:00\.50 – 0:01\.00/);
    expect(await boxDrawn(page), `${rule}: no zoom box is drawn`).toBeNull();
    // Further on, still held: the loop follows the pointer, from the same press.
    await page.mouse.move(late.x, late.y, { steps: 4 });
    await expect.poll(() => loopText(page), { message: `${rule}: the loop follows the pointer` }).toMatch(/0:00\.50 – 0:01\.50/);
    // The cursor readout reads the pointer's time all through the drag; drawing the loop does not take it back (R7).
    await settled(page);
    await expect(page.locator('#cursor-display'), `${rule}: the readout is the pointer's time while dragging`).toHaveText(/0:01\.50/);
    await page.mouse.up();
    await expect.poll(() => loopText(page)).toMatch(/0:00\.50 – 0:01\.50/);
    // Its end pressed and dragged back to the middle: the end moves while held, the start stays.
    await page.mouse.move(late.x, late.y);
    await page.mouse.down();
    await page.mouse.move(middle.x, middle.y, { steps: 4 });
    await expect.poll(() => loopText(page), { message: `${rule}: the end follows, the start stays` }).toMatch(/0:00\.50 – 0:01\.00/);
    await page.mouse.up();
    // A new loop dragged out and brought back to its press: let go there, it picks nothing, and the loop before is back.
    const early = await at(0.1);
    await page.mouse.move(early.x, early.y);
    await page.mouse.down();
    await page.mouse.move(quarter.x, quarter.y, { steps: 4 });
    await expect.poll(() => loopText(page)).toMatch(/0:00\.20 – 0:00\.50/);
    await page.mouse.move(early.x, early.y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => loopText(page), { message: `${rule}: a drag that picks nothing puts the loop at its press back` }).toMatch(/0:00\.50 – 0:01\.00/);
    expect(await boxDrawn(page)).toBeNull();
    expect(await stop()).toEqual([]);
});

test('a box dragged on a row\'s spectrogram is the frame: its width is the loop, its height the band ▶ plays through, the box shows while dragged, and nothing plays on the release (R1); a loop end moved there keeps the band; the band is drawn across the spectrogram', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openRows(page);
    await drawnRow(page);
    const rule = 'a box on the spectrogram picks the loop and the listening band (figure.ts FigureRange.y, trackRowsScreen.ts ranged band)';
    const at = (across: number, up: number) => pointOnLane(page, ROW, 'spectrogram', across, up);
    const from = await at(0.25, 0.25), to = await at(0.5, 0.75);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await expect.poll(() => loopText(page), { message: `${rule}: the loop shows mid-drag` }).toMatch(/0:00\.50 – 0:01\.00/);
    expect(await boxDrawn(page), `${rule}: the box is drawn while dragged`).not.toBeNull();
    await page.mouse.up();
    expect(await boxDrawn(page)).toBeNull();
    await expect.poll(() => loopText(page)).toMatch(/0:00\.50 – 0:01\.00/);
    // The spectrogram reaches 4 kHz (8 kHz sampling): a quarter to three quarters up is 1 kHz to 3 kHz.
    await expect(page.locator('[data-bc-band-said]'), `${rule}: the band is said in the bottom bar`).toBeVisible();
    const said = await page.locator('[data-bc-band-said]').textContent() ?? '';
    const [low, high] = (said.replace(/,/g, '').match(/[\d.]+/g) ?? []).map(Number).map(value => (/kHz/.test(said) ? value * 1000 : value));
    expect(Math.abs(low - 1000), said).toBeLessThan(80);
    expect(Math.abs(high - 3000), said).toBeLessThan(80);
    const asked = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string }> }).__uiSmokePostedMessages.filter(message => message.type === 'request-band-audio').length);
    expect(asked, `${rule}: letting go plays nothing (▶ does)`).toBe(0);
    // The row's spectrogram draws the band's edges across it (the figure service's guide lines, listen:low/high).
    await expect.poll(async () => laneOf(await seenFigure(page, ROW), 'spectrogram').guides.filter(guide => guide.id?.startsWith('listen:')).map(guide => Math.round(guide.at / 100) * 100),
        'Rule: the band ▶ plays through is drawn across every row\'s spectrogram. Fix: trackRow listen (charts/trackRow.ts), _image_guides (figures/service.py).').toEqual([low, high].map(hz => Math.round(hz / 100) * 100));
    // The loop's end grabbed on the spectrogram and moved, the hand drifting up: the end moves, the band stays, no box.
    const end = await at(0.5, 0.4), later = await at(0.75, 0.7);
    await page.mouse.move(end.x, end.y);
    await page.mouse.down();
    await page.mouse.move(later.x, later.y, { steps: 4 });
    await expect.poll(() => loopText(page)).toMatch(/0:00\.50 – 0:01\.50/);
    expect(await boxDrawn(page), `${rule}: moving a loop end draws no box`).toBeNull();
    await page.mouse.up();
    expect(await page.locator('[data-bc-band-said]').textContent(), `${rule}: moving a loop end keeps the band`).toBe(said);
    // The whole height boxed: the loop only, the band stays as it was.
    const top = await at(0.1, 0.995), foot = await at(0.2, 0.005);
    await page.mouse.move(top.x, top.y);
    await page.mouse.down();
    await page.mouse.move(foot.x, foot.y, { steps: 4 });
    await page.mouse.up();
    await expect.poll(() => loopText(page)).toMatch(/0:00\.20 – 0:00\.40/);
    expect(await page.locator('[data-bc-band-said]').textContent()).toBe(said);
    // A press at a frequency the band leaves out says so at the readout; one in it, or on the waveform, does not (#1580).
    const missed = page.locator('#plot-readout .band-missed'), missedRule = 'Rule: a press at a frequency the band leaves out says so, with the way to switch the band off (docs/display-rules.md R1). Fix: src/webview/runtime/playback/bandMissed.ts';
    const press = async (lane: string, up: number) => { const place = await pointOnLane(page, ROW, lane, 0.15, up); await page.mouse.click(place.x, place.y); };
    const room = await page.locator('#plot-readout').boundingBox();
    await press('spectrogram', 0.1);
    await expect(missed, missedRule).toContainText(/Hz/);
    if (process.env.AWA_SHOT) await page.screenshot({ path: `${process.env.AWA_SHOT}/missed-tracks.png` });
    expect((await page.locator('#plot-readout').boundingBox())!.height, 'Rule: words at the readout move nothing (docs/display-rules.md R7). Fix: .band-missed in toolbarStyles.ts').toBe(room!.height);
    await press('spectrogram', 0.5);
    await expect(missed, missedRule).toHaveCount(0);
    await press('spectrogram', 0.1);
    await expect(missed).toBeVisible();
    await press('wave', 0.5);
    await expect(missed, missedRule).toHaveCount(0);
    await press('spectrogram', 0.1);
    await missed.locator('button').click();
    await expect(missed, missedRule).toHaveCount(0);
    await expect(page.locator('[data-action="play-band-through"]'), `${missedRule}: the band stays placed`).toHaveAttribute('aria-checked', 'false');
    expect(await page.locator('[data-bc-band-said]').textContent()).toBe(said);
    expect(await stop()).toEqual([]);
});

test('the toolbar\'s Box zoom armed, the next plain drag on a row zooms into its box and ends it; Esc and the button again end it too; Alt+drag zooms at any time (R13)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openRows(page);
    await drawnRow(page);
    const rule = 'Rule: on a track a plain drag places the frame; a box zoom is Alt+drag, or the toolbar\'s Box zoom and then a drag, once (docs/display-rules.md R13). Fix: createZoomDrag (common/pressedSettings.ts), FigureOptions.picksRange (figure.ts).';
    const button = page.locator('[data-action="zoom-drag"]');
    const at = (across: number, up: number) => pointOnLane(page, ROW, 'spectrogram', across, up);
    const shown = async () => (await seenFigure(page, ROW)).lanes[1].range?.x.map(end => Math.round(end * 100) / 100);
    const tip = page.locator('#zoom-drag-tip');
    await expect(tip).toBeHidden();
    // On and off by the button, and off by Esc.
    await button.click();
    await expect(button, rule).toHaveAttribute('aria-pressed', 'true');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await button.click();
    await page.keyboard.press('Escape');
    await expect(button, `${rule} (Esc ends it)`).toHaveAttribute('aria-pressed', 'false');
    // Armed: the tip stays in sight, the drag draws the zoom's box and zooms; no loop and no band come of it.
    await button.click();
    const from = await at(0.25, 0.25), to = await at(0.5, 0.75);
    await page.mouse.move(from.x, from.y);
    await expect(tip, 'what to do stays in sight while the pointer moves').toBeVisible();
    expect(await tip.evaluate(element => element.scrollWidth <= element.clientWidth), 'the tip is whole, not cut').toBe(true);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    expect(await boxDrawn(page), 'the zoom\'s box is drawn while dragged').not.toBeNull();
    await page.mouse.up();
    await expect.poll(shown, { timeout: 15_000, message: rule }).toEqual([0.5, 1]);
    expect(await loopText(page), `${rule} (a zoom places no frame)`).toBeNull();
    await expect(page.locator('[data-bc-band-said]')).toBeHidden();
    await expect(button, `${rule} (the zoom ends it)`).toHaveAttribute('aria-pressed', 'false');
    await expect(tip).toBeHidden();
    // Armed again, Esc while the drag is held ends it and lets the drag go: nothing zooms.
    await drawnRow(page);
    await button.click();
    const a = await at(0.3, 0.3), b = await at(0.6, 0.6);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(button, `${rule} (Esc mid-drag ends it)`).toHaveAttribute('aria-pressed', 'false');
    expect(await shown(), `${rule} (Esc mid-drag zooms nothing)`).toEqual([0.5, 1]);
    // Not armed, Alt+drag zooms all the same.
    await page.keyboard.down('Alt');
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await expect.poll(shown, { timeout: 15_000, message: `${rule} (Alt+drag)` }).toEqual([0.65, 0.8]);
    expect(await loopText(page)).toBeNull();
    expect(await stop()).toEqual([]);
});

test('a box zoom drawn nearly level on a waveform zooms the time alone, its amplitudes as they were; a higher box zooms both (R13)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openRows(page);
    await drawnRow(page);
    const rule = 'Rule: on a waveform a zoom\'s box 8 px high or lower is not meant as amplitudes (docs/display-rules.md R13). Fix: zoomsTimeOnly (src/webview/figure/figure.ts).';
    const lane = async () => (await seenFigure(page, ROW)).lanes[0];
    const time = async () => (await lane()).range?.x.map(end => Math.round(end * 100) / 100);
    const whole = (await lane()).range?.y;
    const button = page.locator('[data-action="zoom-drag"]');
    /** Drags across a quarter of the waveform, `high` px up, and gives the height of the box drawn on the way. */
    const drag = async (high: number): Promise<number | undefined> => {
        const from = await pointOnLane(page, ROW, ROW_WAVE, 0.25, 0.4), to = await pointOnLane(page, ROW, ROW_WAVE, 0.5, 0.4);
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y - high, { steps: 4 });
        const box = await boxDrawn(page);
        await page.mouse.up();
        return box?.height;
    };
    for (const [by, high] of [['Box zoom', 3], ['Alt', 8]] as const) {
        if (by === 'Alt') await page.keyboard.down('Alt'); else await button.click();
        expect(await drag(high), `${rule} (${by}, ${high} px: the box says so, over the whole height)`).toBeCloseTo((await lane()).frame.height, 0);
        if (by === 'Alt') await page.keyboard.up('Alt');
        await expect.poll(time, { timeout: 15_000, message: rule }).toEqual([0.5, 1]);
        await drawnRow(page);
        expect((await lane()).range?.y, `${rule} (${by}, ${high} px)`).toEqual(whole);
        await page.locator('[data-action="zoom-reset"]').first().click();
        await expect.poll(time, { timeout: 15_000 }).toEqual([0, 2]);
        await drawnRow(page);
    }
    await button.click();
    expect(await drag(12)).toBeCloseTo(12, 0);
    await expect.poll(time, { timeout: 15_000 }).toEqual([0.5, 1]);
    await expect.poll(async () => { const now = (await lane()).range?.y; return !!now && !!whole && now[1] - now[0] < (whole[1] - whole[0]) / 2; }, { timeout: 15_000, message: 'a higher box zooms the amplitudes too' }).toBe(true);
    expect(await stop()).toEqual([]);
});

/** The band the bottom bar says ▶ plays through, in Hz (low, high). */
async function bandSaid(page: Page): Promise<[number, number]> {
    const said = await page.locator('[data-bc-band-said]').textContent() ?? '';
    const [low, high] = (said.replace(/,/g, '').match(/[\d.]+/g) ?? []).map(Number).map(value => (/kHz/.test(said) ? value * 1000 : value));
    return [low, high];
}
const bandAsks = (page: Page): Promise<number> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string }> }).__uiSmokePostedMessages.filter(message => message.type === 'request-band-audio').length);

test('the frame on a row is grabbed: a drag inside moves its loop and band together, an edge alone; the controls beside it zoom to it and take its band or its loop away; its handle moves it by a drag and with the arrow keys (R17)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openRows(page);
    await drawnRow(page);
    const rule = 'Rule: docs/display-rules.md R17 (枠は中をつかんで動かし、辺で幅と帯を変える。そばに「枠へ寄る」「音ぜんぶ」「時間ぜんぶ」、キーでも). Fix: frameGripAt (figure.ts), framing (trackRowsScreen.ts), frameControls.ts, key (listenedFrame.ts).';
    const at = (across: number, up: number) => pointOnLane(page, ROW, 'spectrogram', across, up);
    const drag = async (from: { x: number; y: number }, to: { x: number; y: number }, held?: () => Promise<void>): Promise<void> => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 4 });
        if (held) await held();
        await page.mouse.up();
    };
    // The frame: 0.5 s to 1 s, a quarter to three quarters up the 0–4 kHz axis (1 kHz to 3 kHz).
    await drag(await at(0.25, 0.25), await at(0.5, 0.75));
    await expect.poll(() => loopText(page)).toMatch(/0:00\.50 – 0:01\.00/);
    const [low0, high0] = await bandSaid(page);
    expect(Math.abs(low0 - 1000) + Math.abs(high0 - 3000), `the band placed: ${low0}–${high0}`).toBeLessThan(160);
    // Its controls are beside it, inside the row's box, and off its edges.
    const controls = page.locator('.frame-controls');
    await expect(controls, `${rule} (the controls show with the frame)`).toBeVisible();
    await expect(controls.locator('button')).toHaveCount(4);
    const host = (await page.locator('#track-row-figure-0').boundingBox())!, chip = (await controls.boundingBox())!;
    expect(chip.x >= host.x && chip.x + chip.width <= host.x + host.width && chip.y >= host.y && chip.y + chip.height <= host.y + host.height, `${rule} (the controls are inside the row: ${JSON.stringify(chip)} in ${JSON.stringify(host)})`).toBe(true);
    // The pointer says what a press grabs.
    const inside = await at(0.375, 0.5);
    await page.mouse.move(inside.x, inside.y);
    await expect.poll(() => page.locator(ROW).evaluate(canvas => getComputedStyle(canvas).cursor), rule).toBe('move');
    const side = await at(0.5, 0.5);
    await page.mouse.move(side.x, side.y);
    await expect.poll(() => page.locator(ROW).evaluate(canvas => getComputedStyle(canvas).cursor), rule).toBe('ew-resize');
    // Grabbed inside and dragged a quarter across and a tenth up: the loop follows while held, the band waits for the release.
    await drag(inside, await at(0.625, 0.6), async () => {
        await expect.poll(() => loopText(page), { message: `${rule} (the loop follows the drag)` }).toMatch(/0:01\.00 – 0:01\.50/);
        expect(await bandSaid(page), `${rule} (the band is set at the release, not at every move)`).toEqual([low0, high0]);
        expect(await boxDrawn(page), `${rule} (the frame's box is drawn where it is dragged to)`).not.toBeNull();
    });
    await expect.poll(async () => (await bandSaid(page))[0], { message: `${rule} (the band moved with the frame)` }).toBeGreaterThan(low0 + 300);
    const [low1, high1] = await bandSaid(page);
    expect(Math.abs((high1 - low1) - (high0 - low0)), `${rule} (moved whole, the band keeps its height: ${low1}–${high1})`).toBeLessThan(40);
    await expect.poll(() => loopText(page)).toMatch(/0:01\.00 – 0:01\.50/);
    // Its top edge dragged up: the band's top alone.
    const top = await at(0.625, high1 / (RATE / 2));
    await drag(top, await at(0.7, high1 / (RATE / 2) + 0.1));
    await expect.poll(async () => (await bandSaid(page))[1], { message: `${rule} (the top edge moves the band's top)` }).toBeGreaterThan(high1 + 300);
    expect((await bandSaid(page))[0], `${rule} (the foot stays)`).toBe(low1);
    expect(await loopText(page), `${rule} (the loop stays)`).toMatch(/0:01\.00 – 0:01\.50/);
    // Its right edge dragged and back: the Figure draws no box for that, so the frame itself goes along on the picture.
    const outlined = (): Promise<number> => page.evaluate(() => {
        const w = window as unknown as { __outlined?: number };
        if (w.__outlined === undefined) {
            w.__outlined = 0;
            const proto = CanvasRenderingContext2D.prototype as unknown as { strokeRect: (...rest: unknown[]) => void };
            const strokeRect = proto.strokeRect;
            proto.strokeRect = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
                if (this.canvas.classList.contains('track-row-layer')) w.__outlined! += 1;
                strokeRect.apply(this, args);
            };
        }
        return w.__outlined;
    });
    const edgeUp = (low1 + high1) / RATE;
    const before = await outlined();
    await drag(await at(0.75, edgeUp), await at(0.8, edgeUp), async () => {
        await expect.poll(() => loopText(page)).toMatch(/0:01\.00 – 0:01\.60/);
        await expect.poll(outlined, { message: 'Rule: the frame stays in sight while an end of it is dragged (docs/display-rules.md R17). Fix: createRowLayer (tracks/rowLayer.ts)' }).toBeGreaterThan(before);
    });
    await drag(await at(0.8, edgeUp), await at(0.75, edgeUp));
    await expect.poll(() => loopText(page)).toMatch(/0:01\.00 – 0:01\.50/);
    expect(await bandAsks(page), 'nothing plays, so no sound was asked for').toBe(0);
    // "Zoom to frame": the time on screen is the loop's and the frequencies the band's, with a little room.
    const [low2, high2] = await bandSaid(page);
    await controls.locator('[data-action="zoom-to-selection"]').click();
    await expect.poll(async () => { const lane = (await seenFigure(page, ROW)).lanes[1]; return lane.range ? [lane.range.x[0] > 0.9 && lane.range.x[1] < 1.6, lane.range.y[0] > low2 - 300 && lane.range.y[0] <= low2 && lane.range.y[1] >= high2 && lane.range.y[1] < high2 + 300] : null; }, { timeout: 15_000, message: `${rule} (zoom to the frame)` }).toEqual([true, true]);
    await drawnRow(page);
    await expect(controls, 'the controls stay with the frame when zoomed').toBeVisible();
    await page.keyboard.press('r');
    await expect.poll(async () => (await seenFigure(page, ROW)).lanes[1].range?.x, { timeout: 15_000 }).toEqual([0, SECONDS]);
    await drawnRow(page);
    // The handle dragged a tenth of the row back: the frame moves whole, as from its inside; no box zoom, no new frame.
    const knob = controls.locator('[data-action="frame-handle"]');
    const tenth = (await at(0.2, 0.5)).x - (await at(0.1, 0.5)).x;
    const middle = async (): Promise<{ x: number; y: number }> => { const box = (await knob.boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };
    const grabbed = await middle();
    await drag(grabbed, { x: grabbed.x - tenth, y: grabbed.y });
    await expect.poll(() => loopText(page), { message: `${rule} (a drag from ✥ moves the frame: figure.ts grabFrame)` }).toMatch(/0:00\.80 – 0:01\.30/);
    expect(await bandSaid(page), `${rule} (dragged straight across, the band stays)`).toEqual([low2, high2]);
    await expect(controls, `${rule} (the controls come back at the release)`).toBeVisible();
    const again = await middle();
    await drag(again, { x: again.x + tenth, y: again.y });
    await expect.poll(() => loopText(page)).toMatch(/0:01\.00 – 0:01\.50/);
    // A click on it still gives it the focus for the keys, and moves nothing.
    await knob.click();
    await expect(knob).toBeFocused();
    expect(await loopText(page)).toMatch(/0:01\.00 – 0:01\.50/);
    // The handle's keys: → moves the loop a step of the time on screen, Shift+→ its end alone, ↑ the band, Delete takes the frame away.
    const handle = controls.locator('[data-action="frame-handle"]');
    await handle.focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => loopText(page), { message: `${rule} (→ on the handle moves the frame)` }).toMatch(/0:01\.04 – 0:01\.54/);
    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => loopText(page), { message: `${rule} (Shift+→ moves its end alone)` }).toMatch(/0:01\.04 – 0:01\.58/);
    await page.keyboard.press('Control+ArrowLeft');
    await expect.poll(() => loopText(page), { message: `${rule} (Ctrl+← moves its start alone)` }).toMatch(/0:01\.00 – 0:01\.58/);
    await page.keyboard.press('ArrowDown');
    await expect.poll(async () => (await bandSaid(page))[1], { message: `${rule} (↓ moves the band down)` }).toBeLessThan(high2);
    await expect(handle, 'the handle keeps the focus while its keys move the frame').toBeFocused();
    // "Band ×" takes the band away and leaves the loop; "Region ×" the loop.
    await controls.locator('[data-action="listen-band-clear"]').click();
    await expect(page.locator('[data-bc-band-said]'), `${rule} (Band ×)`).toBeHidden();
    expect(await loopText(page)).toMatch(/0:01\.00 – 0:01\.58/);
    await expect(controls.locator('[data-action="listen-band-clear"]')).toHaveCount(0);
    await controls.locator('[data-action="loop-clear"]').click();
    await expect.poll(() => loopText(page), { message: `${rule} (Region ×)` }).toBeNull();
    await expect(controls, 'no frame: no controls').toBeHidden();
    // Delete on the handle takes a frame away whole.
    await drag(await at(0.25, 0.25), await at(0.5, 0.75));
    await expect(controls).toBeVisible();
    await handle.focus();
    await page.keyboard.press('Delete');
    await expect.poll(() => loopText(page), { message: `${rule} (Delete on the handle)` }).toBeNull();
    await expect(page.locator('[data-bc-band-said]')).toBeHidden();
    expect(await stop()).toEqual([]);
});

/**
 * The page's sound elements as stand-ins that remember whether they play (this page's play() does nothing), with every
 * play() counted: a test sees what sounds without a sound card.
 */
async function soundsWatched(page: Page): Promise<void> {
    await page.evaluate(() => {
        const seen = window as unknown as { __plays: string[] };
        seen.__plays = [];
        const playing = new WeakSet<HTMLMediaElement>();
        Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get(this: HTMLMediaElement) { return !playing.has(this); } });
        HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) { playing.add(this); seen.__plays.push(this.id); return Promise.resolve(); };
        HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) { playing.delete(this); };
    });
}

test('a click on a row plays from there, also inside the frame, which stays and is played round from there (▶ too, and with "touch plays" off); the frame placed or moved while it plays asks for its sound once, at the release; a double click takes its click back; the keys, the focus and a click with "touch plays" off are silent (R1)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    test.setTimeout(120_000);
    const stop = await openRows(page, sound, SECONDS, false, true);
    await drawnRow(page);
    await expect(page.locator('#track-audio-0'), 'the page has the recording to play').toHaveCount(1);
    await soundsWatched(page);
    const rule = 'Rule: docs/display-rules.md R1 (触れると鳴る). Fix: touched (pictureTouch.ts), playFrom / holdsLoop (playbackController.ts), FigureSignals.place (figure.ts).';
    const plays = (): Promise<number> => page.evaluate(() => (window as unknown as { __plays: string[] }).__plays.length);
    const sounding = (): Promise<boolean> => page.evaluate(() => !(document.getElementById('track-audio-0') as HTMLAudioElement).paused);
    const button = page.locator('[data-action="toggle-playback"]').first();
    const wave = (across: number) => pointOnLane(page, ROW, 'wave', across);
    const spec = (across: number, up: number) => pointOnLane(page, ROW, 'spectrogram', across, up);
    const drag = async (from: { x: number; y: number }, to: { x: number; y: number }, held?: () => Promise<void>): Promise<void> => {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 4 });
        if (held) await held();
        await page.mouse.up();
    };
    // Nothing sounds before a press: the page opened, the pointer over the row, the row focused, the cursor moved by the keys.
    const quarter = await wave(0.25);
    await page.mouse.move(quarter.x, quarter.y);
    await page.locator(ROW).focus();
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Shift+ArrowRight');
    await settled(page);
    expect(await plays(), `${rule} (no sound before a press: not on a hover, a focus or a key)`).toBe(0);
    // A click a quarter across the waveform: the cursor is there, and the recording plays from there.
    await page.mouse.click(quarter.x, quarter.y);
    await expect.poll(() => cursorAt(page), { message: `${rule} (the cursor goes where it was touched)` }).toBeCloseTo(0.5, 1);
    await expect.poll(plays, { message: `${rule} (a touch plays)` }).toBe(1);
    expect(await sounding()).toBe(true);
    await expect(button).toHaveText('⏸');
    // A click elsewhere on the recording while it plays (on the spectrogram this time): playback goes there.
    const later = await spec(0.6, 0.5);
    await page.mouse.click(later.x, later.y);
    await expect.poll(() => cursorAt(page), { message: `${rule} (a touch while it plays moves the playback there)` }).toBeCloseTo(1.2, 1);
    await expect.poll(plays).toBe(2);
    expect(await sounding()).toBe(true);
    // The frame placed while it plays: its sound (through its band) is asked for once, at the release, and ▶ waits with "…".
    await drag(await spec(0.25, 0.25), await spec(0.5, 0.75), async () => {
        expect(await bandAsks(page), `${rule} (nothing is asked while the frame is dragged)`).toBe(0);
    });
    await expect.poll(() => bandAsks(page), { message: `${rule} (the frame's sound is asked for at the release)` }).toBe(1);
    await expect(button, `${rule} (▶ says it waits for the sound)`).toHaveText('…');
    await expect(page.locator('.frame-controls [data-action="frame-handle"]')).toHaveText('…');
    expect(await answerBandAsks(page)).toBe(1);
    await expect(button, `${rule} (what played plays again through the frame)`).toHaveText('⏸');
    await expect.poll(() => page.evaluate(() => (document.getElementById('track-audio-0') as HTMLAudioElement).getAttribute('src'))).toMatch(/^blob:/);
    await expect(page.locator('.frame-controls [data-action="frame-handle"]')).toHaveText('✥');
    // Moved while it plays: it plays on while held, with nothing asked; let go, the new stretch is asked for once.
    await drag(await spec(0.375, 0.5), await spec(0.5, 0.5), async () => {
        await expect.poll(() => loopText(page)).toMatch(/0:00\.75 – 0:01\.25/);
        expect(await bandAsks(page), `${rule} (moving the frame asks nothing until it is let go)`).toBe(1);
        expect(await sounding(), `${rule} (it plays on while the frame is moved)`).toBe(true);
    });
    await expect.poll(() => bandAsks(page), { message: `${rule} (one asking at the release)` }).toBe(2);
    await expect(button).toHaveText('…');
    expect(await answerBandAsks(page)).toBe(1);
    await expect(button).toHaveText('⏸');
    // A click inside the playing frame: the frame stays, and plays from there (its sound is kept: nothing asked).
    const inside = await spec(0.55, 0.5);
    const before = await plays();
    await page.mouse.click(inside.x, inside.y);
    await expect.poll(plays, { message: `${rule} (a click inside the playing frame plays from there)` }).toBe(before + 1);
    await expect.poll(() => cursorAt(page), { message: `${rule} (from the place clicked, not the frame's start)` }).toBeCloseTo(1.1, 1);
    // (The element plays the frame's own sound, which begins at 0.75 s.)
    expect(await page.evaluate(() => (document.getElementById('track-audio-0') as HTMLAudioElement).currentTime), rule).toBeCloseTo(0.35, 1);
    expect(await loopText(page), 'the frame stays').toMatch(/0:00\.75 – 0:01\.25/);
    expect(await bandAsks(page), 'the frame\'s sound was kept').toBe(2);
    // Stopped and played again by its button: from the place clicked, too.
    await button.click();
    await expect(button).toHaveText('▶');
    await button.click();
    await expect(button).toHaveText('⏸');
    await expect.poll(() => cursorAt(page), { message: `${rule} (▶ plays from the place clicked in the frame)` }).toBeCloseTo(1.1, 1);
    await button.click();
    await expect(button).toHaveText('▶');
    // A double click outside the frame resets the zoom only: its first press is taken back, with the sound it began; nothing sounds twice.
    const count = await plays(), cursor = await cursorAt(page);
    const outside = await wave(0.9);
    await page.mouse.dblclick(outside.x, outside.y);
    await expect(button, `${rule} (a double click leaves nothing playing)`).toHaveText('▶');
    await expect.poll(sounding).toBe(false);
    expect(await loopText(page), `${rule} (a double click leaves the frame)`).toMatch(/0:00\.75 – 0:01\.25/);
    expect(await cursorAt(page), `${rule} (and the cursor)`).toBeCloseTo(cursor, 3);
    expect(await plays() - count, `${rule} (a double click never sounds twice)`).toBeLessThanOrEqual(1);
    // "Touch plays" switched off with one press: a click puts the cursor silently; inside the frame the frame stays, outside it goes.
    const toggle = page.locator('#bottom-controls [data-action="touch-plays"]');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    // (In a bar without room for it, it is under Details.)
    if (!await toggle.isVisible()) await page.locator('#bottom-controls [data-bc-more] > summary').click();
    await toggle.click();
    await expect(toggle, `${rule} (one press turns it off)`).toHaveAttribute('aria-pressed', 'false');
    const silent = await plays();
    const within = await wave(0.45);
    await page.mouse.click(within.x, within.y);
    await expect.poll(() => cursorAt(page)).toBeCloseTo(0.9, 1);
    await settled(page);
    expect(await loopText(page), `${rule} (switched off, a click inside the frame keeps it)`).toMatch(/0:00\.75 – 0:01\.25/);
    const early = await wave(0.1);
    await page.mouse.click(early.x, early.y);
    await expect.poll(() => cursorAt(page)).toBeCloseTo(0.2, 1);
    await expect.poll(() => loopText(page)).toBeNull();
    await settled(page);
    expect(await plays(), `${rule} (switched off, a click is silent)`).toBe(silent);
    await expect(button).toHaveText('▶');
    await page.mouse.move(early.x + 40, early.y);
    await expect(page.locator('#hint-footer'), 'the footer says what a click does now').toContainText(getStrings('en').hintRowClickPlaces);
    // ▶ plays as ever: from the cursor, through the band that is still there (its sound is asked for first).
    await button.click();
    await expect(button).toHaveText('…');
    await answerBandAsks(page);
    await expect(button).toHaveText('⏸');
    await button.click();
    await expect(button).toHaveText('▶');
    expect(await stop()).toEqual([]);
});

const dragOn = async (page: Page, from: { x: number; y: number }, to: { x: number; y: number }, held?: () => Promise<void>): Promise<void> => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    if (held) await held();
    await page.mouse.up();
};
const playsOf = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __plays: string[] }).__plays.slice());

test('a recording of a lower rate and a shorter length under another: its frame moves by what it is dragged though it reaches over its axis (R17), and past its end a click plays nothing (R1)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openTwoRows(page);
    // The frame on the first row: 0.5–1 s, 0.5–2.8 kHz; the second row's axis ends at 1.6 kHz.
    await dragOn(page, await pointOnLane(page, ROW, 'spectrogram', 0.25, 0.125), await pointOnLane(page, ROW, 'spectrogram', 0.5, 0.7));
    await expect.poll(() => bandAsks(page)).toBe(0);
    const [low, high] = await bandSaid(page);
    expect(high).toBeGreaterThan(LOW_RATE / 2 + 1000);
    // (The row shows the same time as the first one: its own second, and nothing after it.)
    const span = laneOf(await seenFigure(page, LOW_ROW), 'spectrogram').range!.x;
    const atSeconds = (seconds: number, up: number) => pointOnLane(page, LOW_ROW, 'spectrogram', (seconds - span[0]) / (span[1] - span[0]), up);
    const inside = await atSeconds(0.75, 0.7);
    await dragOn(page, inside, { x: inside.x + 24, y: inside.y + 2 });
    await expect.poll(async () => (await loopSpan(page))[0]).toBeGreaterThan(0.51);
    const moved = await loopSpan(page);
    expect(moved[1] - moved[0], 'moved whole').toBeCloseTo(0.5, 1);
    const [low1, high1] = await bandSaid(page);
    expect(Math.abs(low1 - low) + Math.abs(high1 - high), `Rule: the frame moves by what it is dragged, on a recording of a lower rate too (docs/display-rules.md R17): ${low}–${high} Hz became ${low1}–${high1} Hz. Fix: framed in src/webview/figure/figure.ts.`).toBeLessThan(140);
    // The second recording is 1 s long, half of the first: a click at 1.6 s on its row puts the cursor there and plays nothing.
    const rule = 'Rule: past a recording\'s end a click plays nothing (docs/display-rules.md R1). Fix: touched (pictureTouch.ts), soundsFrom (playbackController.ts).';
    const past = await atSeconds(1.6, 0.05);
    await page.mouse.click(past.x, past.y);
    await expect.poll(() => cursorAt(page), { message: `${rule} (the cursor goes there)` }).toBeCloseTo(1.6, 1);
    await settled(page);
    expect(await bandAsks(page), rule).toBe(0);
    expect(await playsOf(page), rule).toEqual([]);
    // Nor does a click inside a frame that lies past its end.
    await dragOn(page, await pointOnLane(page, ROW, 'spectrogram', 0.7, 0.35), await pointOnLane(page, ROW, 'spectrogram', 0.9, 0.6));
    await expect.poll(() => loopText(page)).toMatch(/0:01\.40 – 0:01\.80/);
    await page.mouse.click(past.x, past.y - 40);
    await settled(page);
    expect(await bandAsks(page), `${rule} (a frame past its end)`).toBe(0);
    expect(await playsOf(page), rule).toEqual([]);
    expect(await stop()).toEqual([]);
});

test('a sound being made is taken back by ▶, Space, the bar\'s Play, ■ and Esc, and by the track\'s ×, after which Play plays another (R1)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openTwoRows(page);
    const rule = 'Rule: a sound being made (…) is stopped by what stops one playing (docs/display-rules.md R1). Fix: toggle (playbackController.ts), playAtHand (playback/bottomBar.ts), syncButtons (tracks/trackSounds.ts).';
    await dragOn(page, await pointOnLane(page, ROW, 'spectrogram', 0.1, 0.1), await pointOnLane(page, ROW, 'spectrogram', 0.3, 0.35));
    const button = page.locator('.track-row [data-action="toggle-playback"]').nth(1), bar = page.locator('#bottom-controls [data-action="play-chosen"]');
    const ways: Array<[string, () => Promise<void>]> = [
        ['▶', () => button.click()],
        ['the bar\'s Play', () => bar.click()],
        ['■', () => page.locator('.track-row [data-action="stop-playback"]').nth(1).click()],
        ['Space', async () => { await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); await page.keyboard.press('Space'); }],
        ['Esc', () => page.keyboard.press('Escape')],
    ];
    for (const [way, press] of ways) {
        await button.click();
        await expect(button).toHaveText('…');
        await expect(bar, 'the bar\'s button says what a press does').toHaveText(/…\s*Stop/);
        await press();
        await expect(page.locator('.track-row [data-action="toggle-playback"]'), `${rule} (${way}: nothing plays or waits)`).toHaveText(['▶', '▶']);
    }
    await answerBandAsks(page);
    await settled(page);
    expect(await playsOf(page), `${rule} (the sound that arrives is not played)`).toEqual([]);
    // Its track taken off while its sound is made: nothing waits any more, and Play plays the track there is.
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    // (Its sound is kept now: another stretch is asked for.)
    await page.locator('.frame-controls [data-action="frame-handle"]').focus();
    await page.keyboard.press('ArrowRight');
    await button.click();
    await expect(button).toHaveText('…');
    await page.locator('.track-row [data-action="remove-track"]').nth(1).click();
    await expect(page.locator('.track-row')).toHaveCount(1);
    await expect(bar, `${rule} (×)`).toHaveText(/▶\s*Play/);
    await bar.click();
    await answerBandAsks(page);
    await expect.poll(() => playsOf(page), { message: `${rule} (Play after ×)` }).toEqual(['track-audio-0']);
    expect(errors).toEqual([]);
    expect(await stop()).toEqual([]);
});

test('the frame moved by a run of arrow keys asks for its sound once, when the keys rest; Space stops what sounds whichever row has the focus, and another row played during a drag of the frame keeps playing; the focus stays with the row when the frame goes (R17)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openTwoRows(page);
    await dragOn(page, await pointOnLane(page, ROW, 'spectrogram', 0.1, 0.1), await pointOnLane(page, ROW, 'spectrogram', 0.2, 0.3));
    const first = page.locator('.track-row [data-action="toggle-playback"]').first(), second = page.locator('.track-row [data-action="toggle-playback"]').nth(1);
    const handle = page.locator('.frame-controls [data-action="frame-handle"]');
    const keysRule = 'Rule: the frame moved while it plays asks for its sound once, when it rests (docs/display-rules.md R17). Fix: keepKeys (listenedFrame.ts).';
    await first.click();
    await answerBandAsks(page);
    await expect(first).toHaveText('⏸');
    let asks = await bandAsks(page);
    for (const key of ['ArrowRight', 'ArrowUp']) {
        await handle.focus();
        // Eight presses in one go: sent one by one, a busy machine can leave more than the keys' rest (200 ms) between two of them, and the run is then two runs.
        // (On what has the focus, as keys are: the handle is written anew as its sound comes, and an old one hears nothing.)
        await page.evaluate(pressed => {
            for (let i = 0; i < 8; i += 1) for (const type of ['keydown', 'keyup']) document.activeElement!.dispatchEvent(new KeyboardEvent(type, { key: pressed, code: pressed, bubbles: true, cancelable: true }));
        }, key);
        await expect.poll(() => bandAsks(page), { message: `${keysRule} (${key})` }).toBe(asks + 1);
        await expect(first).toHaveText('…');
        await answerBandAsks(page);
        await expect(first, `${keysRule} (it plays on)`).toHaveText('⏸');
        expect(await bandAsks(page), `${keysRule} (${key})`).toBe(asks + 1);
        asks += 1;
    }
    // Space stops what sounds, whichever row has the focus (R1): it never starts the other row instead.
    const stopRule = 'Rule: Space stops what sounds, whichever row has the focus (docs/display-rules.md R1). Fix: togglePlayback (tracks/pageKeys.ts).';
    await page.locator(LOW_ROW).focus();
    await page.keyboard.press('Space');
    await expect(page.locator('.track-row [data-action="toggle-playback"]'), stopRule).toHaveText(['▶', '▶']);
    await first.click();
    await expect(first).toHaveText('⏸');
    // While the frame is dragged with its row playing, the other row is played: the release leaves it so.
    const box = await loopSpan(page);
    const [low, high] = await bandSaid(page);
    const inside = await pointOnLane(page, ROW, 'spectrogram', (box[0] + box[1]) / 2 / SECONDS, (low + high) / 2 / (RATE / 2));
    await dragOn(page, inside, { x: inside.x + 30, y: inside.y - 12 }, async () => {
        await second.evaluate(button => (button as HTMLElement).click());
        await answerBandAsks(page);
        await expect(second).toHaveText('⏸');
    });
    await expect(second, 'Rule: what is played during a drag of the frame is kept at its release (docs/display-rules.md R17). Fix: soundFrame (tracks/listenedFrame.ts), playback/listenBand.ts.').toHaveText('…');
    await expect(first).toHaveText('▶');
    await answerBandAsks(page);
    await expect(second).toHaveText('⏸');
    await second.click();
    // The last control of the frame pressed, or Delete on its handle: the row's figure has the focus, not the page.
    const focusRule = 'Rule: the focus goes to the row\'s figure when the frame goes (docs/display-rules.md R17). Fix: place (tracks/frameControlsBox.ts).';
    await page.locator('.frame-controls [data-action="listen-band-clear"]').click();
    await page.locator('.frame-controls [data-action="loop-clear"]').press('Enter');
    await expect(page.locator('.frame-controls')).toBeHidden();
    await expect(page.locator(ROW), `${focusRule} (Region ×)`).toBeFocused();
    await dragOn(page, await pointOnLane(page, ROW, 'spectrogram', 0.1, 0.1), await pointOnLane(page, ROW, 'spectrogram', 0.2, 0.3));
    // (The controls follow at the render after the release; focus() does not wait for what is still hidden.)
    await expect(handle).toBeVisible();
    await handle.focus();
    await page.keyboard.press('Delete');
    await expect(page.locator('.frame-controls')).toBeHidden();
    await expect(page.locator(ROW), `${focusRule} (Delete)`).toBeFocused();
    expect(await stop()).toEqual([]);
});

/** The askings of the rows' answers so far: the window each asked for (null: the whole file) and any band of frequencies. */
const askings = (page: Page): Promise<Array<{ window: [number, number] | null; band: boolean }>> => page.evaluate(() =>
    (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; answers?: string; startNorm?: number; endNorm?: number; lowHz?: number }> }).__uiSmokePostedMessages
        .filter(message => message.type === 'request-track-detail' && !!message.answers)
        .map(message => ({ window: typeof message.startNorm === 'number' && typeof message.endNorm === 'number' ? [message.startNorm, message.endNorm] as [number, number] : null, band: typeof message.lowHz === 'number' })));

/** Opens the long recording, boxes a fortieth of it (3 s) on the waveform, and waits until the spectrogram there has more than twice the columns a second the whole file's had. */
async function zoomedLong(page: Page, autoStft: boolean): Promise<{ stop: () => Promise<string[]>; shown: [number, number] }> {
    const stop = await openRows(page, longSound, LONG_SECONDS, autoStft);
    const whole = (await drawnRow(page)).lanes[1];
    expect(whole.range?.x).toEqual([0, LONG_SECONDS]);
    // Not zoomed, the whole file's columns serve: nothing more is asked.
    expect(await askings(page)).toEqual([{ window: null, band: false }]);
    const perSecond = whole.image!.columns / LONG_SECONDS;
    const from = await pointOnLane(page, ROW, 'wave', 0.5, 0.2);
    const to = await pointOnLane(page, ROW, 'wave', 0.525, 0.8);
    await page.mouse.move(from.x, from.y);
    await page.keyboard.down('Alt');
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await expect.poll(async () => {
        const now = await seenFigure(page, ROW);
        const image = now.lanes[1];
        return !now.waiting && !!image?.image && !!image.range && image.range.x[1] - image.range.x[0] < 4 ? image.image.columns / (image.range.x[1] - image.range.x[0]) : 0;
    }, { timeout: 30_000, message: 'R3: the zoomed spectrogram is drawn from the frames that are there, not from the whole file\'s columns stretched' }).toBeGreaterThan(perSecond * 2);
    return { stop, shown: (await seenFigure(page, ROW)).lanes[1].range!.x };
}

test('a row zoomed or scrolled onto its quiet half keeps the waveform\'s range up: the whole recording\'s (R16)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openRows(page);
    const whole = (await drawnRow(page)).lanes[0].range!.y;
    // The tone is at half of full scale in the first second and at a quarter in the second: ± the half, with room.
    expect(whole[1]).toBeGreaterThan(0.5);
    // Ctrl+wheel zooms the time about the pointer at three quarters across (1.5 s) until only the quiet second is on
    // screen: the louder half is off screen. (A box would set the range up too: that is a range the user gives.)
    const quiet = await pointOnLane(page, ROW, 'wave', 0.75, 0.5);
    await page.mouse.move(quiet.x, quiet.y);
    await page.keyboard.down('Control');
    for (let notch = 0; notch < 8; notch += 1) await page.mouse.wheel(0, -100);
    await page.keyboard.up('Control');
    await expect.poll(async () => (await seenFigure(page, ROW)).lanes[0].range?.x[0] ?? 0, { timeout: 15_000, message: 'the row shows only the quiet second' }).toBeGreaterThan(1.05);
    const rule = 'R16: a waveform\'s automatic range up is of the whole recording, never of the part on screen (python-backend/figures/ranges.py whole_band)';
    expect((await drawnRow(page)).lanes[0].range!.y, `${rule}: zoomed onto the quiet half`).toEqual(whole);
    // Scrolled back by Shift+wheel: still the whole recording's.
    const start = (await seenFigure(page, ROW)).lanes[0].range!.x[0];
    await page.keyboard.down('Shift');
    await page.mouse.wheel(0, -100);
    await page.keyboard.up('Shift');
    await expect.poll(async () => (await seenFigure(page, ROW)).lanes[0].range!.x[0], { timeout: 15_000, message: 'the wheel across moved the time on screen' }).not.toBe(start);
    expect((await drawnRow(page)).lanes[0].range!.y, `${rule}: scrolled`).toEqual(whole);
    expect(await stop()).toEqual([]);
});

test('with the automatic STFT, a row zoomed past the whole file\'s columns asks for the window on screen and draws that window\'s own frames (R3)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    test.setTimeout(120_000);
    const { stop, shown } = await zoomedLong(page, true);
    // The window asked for covers the time on screen and is a part of the file.
    const asked = (await askings(page)).filter(item => item.window).at(-1)?.window;
    expect(asked, 'the zoomed row asked for a window').toBeTruthy();
    expect(asked![0] * LONG_SECONDS).toBeLessThanOrEqual(shown[0] + 1e-3);
    expect(asked![1] * LONG_SECONDS).toBeGreaterThanOrEqual(shown[1] - 1e-3);
    expect(asked![1] - asked![0]).toBeLessThan(1);
    // Reset: the whole file's columns again, and no window is asked for.
    const count = (await askings(page)).length;
    await page.keyboard.press('r');
    await expect.poll(async () => (await seenFigure(page, ROW)).lanes[1].range?.x, { timeout: 15_000 }).toEqual([0, LONG_SECONDS]);
    await drawnRow(page);
    expect((await askings(page)).length).toBe(count);
    expect(await stop()).toEqual([]);
});

test('with STFT settings given, a zoomed row draws the frames of the whole file\'s STFT that are there, with nothing more asked (R3)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    test.setTimeout(120_000);
    const { stop } = await zoomedLong(page, false);
    expect(await askings(page)).toEqual([{ window: null, band: false }]);
    expect(await stop()).toEqual([]);
});

test('a zoomed row scrolled across shows at once what its last picture was drawn ahead: no blank strip while the next picture is on its way', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    test.setTimeout(120_000);
    const { stop, shown } = await zoomedLong(page, false);
    const before = await seenFigure(page, ROW);
    const [wave, image] = before.lanes;
    // The picture reaches the time shown again past each end (at least 0.4 of it here): the waveform's points and the spectrogram's cells.
    const xs = wave.lines[0].points.flatMap(point => (point ? [point[0]] : []));
    const ahead = 0.4 * wave.frame.width;
    expect(Math.min(...xs), 'the waveform is drawn ahead on the left').toBeLessThan(wave.frame.left - ahead);
    expect(Math.max(...xs), 'the waveform is drawn ahead on the right').toBeGreaterThan(wave.frame.left + wave.frame.width + ahead);
    expect(image.image!.edges.left, 'the spectrogram is drawn ahead on the left').toBeLessThan(image.frame.left - ahead);
    expect(image.image!.edges.right, 'the spectrogram is drawn ahead on the right').toBeGreaterThan(image.frame.left + image.frame.width + ahead);
    // The confirmed range is the time on screen all the same: what is read is unchanged.
    expect(image.range!.x).toEqual(shown);
    // Scrolled a third of the screen: on the first frame the range has moved, before the next picture is there, the
    // last picture covers the whole frame of both lanes.
    const at = await pointOnLane(page, ROW, 'wave', 0.5, 0.5);
    await page.mouse.move(at.x, at.y);
    const first = await page.evaluate(async ({ selector, x, y, by }) => {
        const canvas = document.querySelector(selector) as HTMLCanvasElement & { __figureInspect: () => { waiting: boolean; mapped: boolean; lanes: Array<{ frame: { left: number; width: number }; range: { x: [number, number] } | null; lines: Array<{ points: Array<[number, number] | null> }>; image?: { edges: { left: number; right: number } } }> } };
        const start = canvas.__figureInspect().lanes[0].range!.x[0];
        canvas.dispatchEvent(new WheelEvent('wheel', { deltaX: by, deltaY: 0, clientX: x, clientY: y, bubbles: true, cancelable: true }));
        for (let frame = 0; frame < 30; frame += 1) {
            const now = canvas.__figureInspect();
            if (now.lanes[0]?.range && now.lanes[0].range.x[0] !== start) {
                const points = now.lanes[0].lines[0].points.flatMap(point => (point ? [point[0]] : []));
                return { waiting: now.waiting, mapped: now.mapped, moved: now.lanes[0].range.x[0] - start, frame: now.lanes[0].frame, low: Math.min(...points), high: Math.max(...points), edges: now.lanes[1].image?.edges ?? null };
            }
            await new Promise(resolve => requestAnimationFrame(() => resolve(null)));
        }
        return null;
    }, { selector: ROW, x: at.x, y: at.y, by: wave.frame.width / 3 });
    expect(first, 'the wheel across moved the time on screen').not.toBeNull();
    expect(first!.moved).toBeGreaterThan(0);
    expect([first!.waiting, first!.mapped], 'the next picture is still on its way: the last one is drawn on the new range').toEqual([true, true]);
    expect(first!.low, 'the waveform reaches the frame\'s left edge').toBeLessThanOrEqual(first!.frame.left);
    expect(first!.high, 'the waveform reaches the frame\'s right edge').toBeGreaterThanOrEqual(first!.frame.left + first!.frame.width);
    expect(first!.edges!.left, 'the spectrogram reaches the frame\'s left edge').toBeLessThanOrEqual(first!.frame.left);
    expect(first!.edges!.right, 'the spectrogram reaches the frame\'s right edge').toBeGreaterThanOrEqual(first!.frame.left + first!.frame.width);
    await drawnRow(page);
    expect(await stop()).toEqual([]);
});

test('a zoomed row scrolled on and on shows the pictures asked on the way, not only the one after the last move', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    test.setTimeout(120_000);
    const { stop } = await zoomedLong(page, false);
    const at = await pointOnLane(page, ROW, 'wave', 0.5, 0.5);
    await page.mouse.move(at.x, at.y);
    // A tenth of the screen every 60 ms, never resting. The picture drawn before the first move reaches one screen
    // past the frame (ROW_AHEAD), so from the 25th move on nothing of it is on screen: whatever covers the frame
    // then, while the newest picture is still waited for, is a picture asked on the way.
    const seen = await page.evaluate(async ({ selector, x, y }) => {
        const canvas = document.querySelector(selector) as HTMLCanvasElement & { __figureInspect: () => { waiting: boolean; lanes: Array<{ frame: { left: number; width: number }; lines: Array<{ points: Array<[number, number] | null> }>; image?: { edges: { left: number; right: number } } }> } };
        const covered: number[] = [];
        for (let move = 0; move < 110; move += 1) {
            const frame = canvas.__figureInspect().lanes[0].frame;
            canvas.dispatchEvent(new WheelEvent('wheel', { deltaX: frame.width / 10, deltaY: 0, clientX: x, clientY: y, bubbles: true, cancelable: true }));
            await new Promise(resolve => setTimeout(resolve, 60));
            const now = canvas.__figureInspect();
            const edges = now.lanes[1]?.image?.edges;
            const points = (now.lanes[0]?.lines[0]?.points ?? []).flatMap(point => (point ? [point[0]] : []));
            const left = Math.max(now.lanes[0].frame.left, edges?.left ?? Infinity, points.length ? Math.min(...points) : Infinity);
            const right = Math.min(now.lanes[0].frame.left + now.lanes[0].frame.width, edges?.right ?? -Infinity, points.length ? Math.max(...points) : -Infinity);
            covered.push(now.waiting ? Math.max(0, right - left) / now.lanes[0].frame.width : -1);
            if (move >= 25 && covered[move] > 0) break;
        }
        return covered;
    }, { selector: ROW, x: at.x, y: at.y });
    expect(seen.length, 'the row was scrolled past its first picture').toBeGreaterThan(25);
    expect(seen.at(-1), `the part of the frame covered while waiting, at each move (-1: not waiting): ${seen.map(part => part.toFixed(1)).join(' ')}`).toBeGreaterThan(0);
    await drawnRow(page);
    expect(await stop()).toEqual([]);
});

test('a row boxed to a narrow band draws that band\'s own bins from the answers kept, with nothing more asked (R3)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openRows(page);
    const whole = (await drawnRow(page)).lanes[1];
    const perHz = whole.image!.rows / (RATE / 2);
    // A box over the whole time and a tenth of the lane's height, about the 1 kHz tone (a quarter up 0–4 kHz).
    const from = await pointOnLane(page, ROW, 'spectrogram', 0.02, 0.2);
    const to = await pointOnLane(page, ROW, 'spectrogram', 0.98, 0.3);
    await page.mouse.move(from.x, from.y);
    await page.keyboard.down('Alt');
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await expect.poll(async () => { const y = (await seenFigure(page, ROW)).lanes[1].range?.y; return y ? y[1] - y[0] : RATE; }, { timeout: 15_000, message: 'the lane shows the band boxed' }).toBeLessThan(600);
    const band = (await drawnRow(page)).lanes[1];
    expect(band.range!.y[0]).toBeLessThan(1000);
    expect(band.range!.y[1]).toBeGreaterThan(1000);
    // The band's own bins: more rows a hertz than the whole range's had (those were pooled to the lane's height).
    expect(band.image!.rows / (band.range!.y[1] - band.range!.y[0])).toBeGreaterThan(perHz * 2);
    // The figure service keeps every bin: the band is drawn from what the row asked at first.
    expect(await askings(page)).toEqual([{ window: null, band: false }]);
    expect(await stop()).toEqual([]);
});

test('the PNG of the rows is the ruler over each row\'s name and its Figure as drawn, the ruler over the plot as on the page, with the cursor line on the Figure, not beside it', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openRows(page);
    const seen = await drawnRow(page);
    const at = await pointOnLane(page, ROW, 'wave', 0.25);
    await page.mouse.click(at.x, at.y);
    await expect.poll(() => cursorAt(page)).toBeGreaterThan(0);
    await settled(page);
    await page.evaluate(() => document.querySelector<HTMLElement>('#toolbar [data-action="export-png"]')?.click());
    // The export waits for the cursor spectra asked for, which this page's bridge does not answer: the test does, with
    // the host's error (the image of the rows needs none of them).
    await expect.poll(() => page.evaluate(() => {
        const posted = (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; requestId: string; analysisId: string; settingsSignature: string; trackIndex: number; filePath: string }> }).__uiSmokePostedMessages;
        const answered = ((window as unknown as { __slicesAnswered?: Set<string> }).__slicesAnswered ??= new Set());
        for (const message of posted) {
            if (message.type !== 'request-spectrum-slice' || answered.has(message.requestId)) continue;
            answered.add(message.requestId);
            window.postMessage({ type: 'spectrum-slice-error', requestId: message.requestId, analysisId: message.analysisId, settingsSignature: message.settingsSignature, trackIndex: message.trackIndex, filePath: message.filePath, error: 'no spectra here' }, '*');
        }
        return (window as unknown as { __uiSmokeDownloads: Array<{ download: string }> }).__uiSmokeDownloads.some(saved => saved.download === 'waveform-export.png');
    }), { timeout: 20_000 }).toBe(true);
    const lane = seen.lanes[1].frame;
    const got = await page.evaluate(async ({ lane }) => {
        const href = (window as unknown as { __uiSmokeDownloads: Array<{ download: string; href: string }> }).__uiSmokeDownloads.find(saved => saved.download === 'waveform-export.png')!.href;
        const image = new Image();
        image.src = href;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width; canvas.height = image.height;
        const ctx = canvas.getContext('2d')!;
        ctx.drawImage(image, 0, 0);
        const ruler = document.getElementById('ruler-canvas') as HTMLCanvasElement;
        const figure = document.querySelector('#track-row-figure-0 canvas[data-figure]') as HTMLCanvasElement;
        const ratio = figure.width / figure.clientWidth;
        // The row's block starts under the ruler and the line its name is written on (18 CSS px); the ruler is as far
        // right of the Figure's left edge as the page has it (over the plot, past the axis room).
        const top = ruler.height + Math.round(18 * ratio);
        const rulerLeft = Math.round((ruler.getBoundingClientRect().left - figure.getBoundingClientRect().left) * ratio);
        // A cell in the middle of the spectrogram, away from the cursor: the image's, and the Figure's own.
        const x = Math.round((lane.left + lane.width * 0.6) * ratio), y = Math.round((lane.top + lane.height * 0.5) * ratio);
        const cursorX = Math.round((lane.left + lane.width * 0.25) * ratio);
        const pixel = (from: CanvasRenderingContext2D, px: number, py: number): number[] => [...from.getImageData(px, py, 1, 1).data.slice(0, 3)];
        const own = figure.getContext('2d')!;
        // Down the cursor's column of the row's block: how many pixels differ from the Figure's own (the line over it).
        let lined = 0;
        for (let py = 0; py < figure.height; py += 1) {
            const a = pixel(ctx, cursorX, top + py), b = pixel(own, cursorX, py);
            if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 24) lined += 1;
        }
        return { size: [image.width, image.height], stacked: [Math.max(rulerLeft + ruler.width, figure.width), top + figure.height], rulerLeft, cell: pixel(ctx, x, top + y), drawn: pixel(own, x, y), lined, rows: figure.height };
    }, { lane });
    expect(got.size, 'the ruler, and a name line and one block a row: the layer of lines is no block of its own').toEqual(got.stacked);
    expect(got.rulerLeft, 'the ruler starts right of the row\'s axis room').toBeGreaterThan(0);
    expect(got.cell, 'the row\'s block is its Figure as drawn, at its own place under the ruler').toEqual(got.drawn);
    expect(got.lined, 'the cursor line lies on the row').toBeGreaterThan(got.rows / 4);
    expect(await stop()).toEqual([]);
});


test('the frequency axis button draws the row\'s spectrogram on a log axis and back on a linear one, the same STFT levels (R18)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openRows(page);
    const button = page.locator('#toolbar [data-action="frequency-scale"]');
    const words = getStrings('en');
    await expect(button).toHaveAttribute('data-frequency-scale', 'linear');
    await expect(button).toHaveText(words.btnFrequencyLinear);
    const linear = await drawnRow(page);
    expect([linear.lanes[1].yLog, linear.lanes[1].range?.y]).toEqual([false, [0, RATE / 2]]);
    const details = (): Promise<number> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string }> }).__uiSmokePostedMessages
        .filter(message => message.type === 'request-track-detail').length);
    const asked = await details();

    await button.click();
    await expect(button).toHaveAttribute('data-frequency-scale', 'log');
    await expect(button).toHaveText(words.btnFrequencyLog);
    await expect.poll(async () => {
        const now = await seenFigure(page, ROW).catch(() => null);
        return now && !now.waiting ? [now.lanes[1]?.yLog, now.lanes[1]?.range?.y] : null;
    }, { timeout: 30_000, message: 'the row drew its spectrogram again on a log axis, from 20 Hz' }).toEqual([true, [20, RATE / 2]]);
    // On the short row, the decades are the labels written first (logRowTicks, R4): 100 and 1k read, never left blank.
    const labelled = (await seenFigure(page, ROW)).lanes[1].yTicks.filter(tick => tick.text).map(tick => tick.value);
    expect(labelled, 'the decades are labelled').toEqual(expect.arrayContaining([100, 1000]));
    // Only the picture is drawn again: the row asks the backend for no new answers (the setting is the figure's).
    expect(await details()).toBe(asked);

    await button.click();
    await expect.poll(async () => (await seenFigure(page, ROW)).lanes[1]?.yLog, { timeout: 30_000 }).toBe(false);
    await settled(page);
    expect(await stop()).toEqual([]);
});

test('the rows\' frequency axis may have a scale of its own, chosen where its range is typed: the toolbar no longer moves it, and Shared follows it again (R18, #882)', async ({ page }) => {
    test.skip(!ready(), 'no Python backend here');
    const stop = await openRows(page);
    const words = getStrings('en');
    const button = page.locator('#toolbar [data-action="frequency-scale"]');
    const rowLog = async (): Promise<boolean | null> => { const now = await seenFigure(page, ROW).catch(() => null); return now && !now.waiting ? now.lanes[1]?.yLog ?? null : null; };
    /** The row's frequency axis's range popover, and its scale button `name` pressed. */
    const choose = async (name: string): Promise<void> => {
        const axis = await pointOnRowAxis(page, 'frequency');
        await page.mouse.dblclick(axis.x, axis.y);
        const popover = page.locator('[id$="range-popover"]:visible');
        await expect(popover).toHaveCount(1);
        await expect(popover.locator('[id$="-range-scale"]'), 'a frequency axis offers its scale').toBeVisible();
        await popover.getByRole('button', { name, exact: true }).click();
        await expect(popover).toHaveCount(0);
    };
    await expect.poll(rowLog, { timeout: 30_000 }).toBe(false);
    await choose(words.rangeScaleLog);
    await expect.poll(rowLog, { timeout: 30_000, message: 'the rows draw on their own log axis' }).toBe(true);
    await expect(button, 'the shared setting is not changed').toHaveAttribute('data-frequency-scale', 'linear');
    // The axis says it is on a scale of its own, so it is not read as the toolbar's Hz linear (#1049).
    expect((await seenFigure(page, ROW)).lanes[1].axisNames.y).toBe(words.axisFrequency.replace(' [', `${words.axisOwnScaleLog} [`));
    // Opened again, the popover says the rows' own choice.
    const axis = await pointOnRowAxis(page, 'frequency');
    await page.mouse.dblclick(axis.x, axis.y);
    await expect(page.locator('[id$="range-popover"]:visible [data-scale="log"]')).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    // The toolbar toggled twice: the rows keep their own scale.
    await button.click();
    await button.click();
    await settled(page);
    expect(await rowLog()).toBe(true);
    // The amplitude axis has no scale to choose.
    const amplitude = await pointOnRowAxis(page, 'amplitude');
    await page.mouse.dblclick(amplitude.x, amplitude.y);
    await expect(page.locator('[id$="range-popover"]:visible [id$="-range-scale"]')).toBeHidden();
    await page.keyboard.press('Escape');
    // Shared: the rows follow the toolbar again (linear now).
    await choose(words.rangeScaleShared);
    await expect.poll(rowLog, { timeout: 30_000 }).toBe(false);
    expect((await seenFigure(page, ROW)).lanes[1].axisNames.y, 'a shared axis is named as it was').toBe(words.axisFrequency);
    // Its own Linear while the toolbar is linear: the scale stays, the name says it is the rows' own at once, and Shared
    // takes the word away again (#1049).
    await choose(words.rangeScaleLinear);
    expect((await seenFigure(page, ROW)).lanes[1].axisNames.y).toBe(words.axisFrequency.replace(' [', `${words.axisOwnScaleLinear} [`));
    await choose(words.rangeScaleShared);
    expect((await seenFigure(page, ROW)).lanes[1].axisNames.y).toBe(words.axisFrequency);
    await button.click();
    await expect.poll(rowLog, { timeout: 30_000 }).toBe(true);
    await settled(page);
    expect(await stop()).toEqual([]);
});
