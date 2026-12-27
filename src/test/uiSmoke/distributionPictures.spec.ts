import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, settled, test, type Page } from './canvasAudit';
import { backendRequired, openEntry, pickCsv, type ScannedFile } from './entryHelpers';
import { bridgeComparison, bridgeTiles, RealBackend } from './realBackend';
import { getStrings } from '../../shared/i18n/strings';

/**
 * The distribution alone in the window with its recordings as small pictures (screens/distributionFigure.ts,
 * docs/display-rules.md R4), through the REAL backend: they stand where the figure service says each value is, name
 * themselves under the pointer, are picked and played by a press, and move with the axis; more than are told apart by
 * eye are counts, and the readout says which it is.
 */
const STR = getStrings('en');
const RATE = 8000;
const RULE = 'Rule: alone in the window the distribution shows each recording as its small picture at its value, 60 in view at most (docs/display-rules.md R4).';
const FIX = 'Fix: src/webview/screens/distributionFigure.ts';
let folder = '';
let backend: RealBackend | undefined;
let backendError = '';
const NAMES = Array.from({ length: 70 }, (_, index) => `fan_${String(index + 1).padStart(2, '0')}.wav`);

function wav(amplitude: number, hz: number): Buffer {
    const data = Buffer.alloc(RATE * 2);
    for (let index = 0; index < RATE; index++) data.writeInt16LE(Math.round(amplitude * 32767 * Math.sin(2 * Math.PI * hz * index / RATE)), index * 2);
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
    head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}
test.beforeAll(() => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'awa-dist-pictures-'));
    NAMES.forEach((name, index) => writeFileSync(path.join(folder, name), wav(0.01 * (index + 1), 300 + 40 * index)));
    try { backend = new RealBackend(); } catch (error) { backendError = error instanceof Error ? error.message : String(error); }
});
test.afterAll(() => {
    backend?.close();
    if (folder) rmSync(folder, { recursive: true, force: true });
});
const ready = (): boolean => {
    if (!backend && backendRequired()) throw new Error(`the Python backend is required here (AWA_REQUIRE_BACKEND, or the repo's .venv) but could not be used: ${backendError}`);
    return !!backend;
};

interface Picture { file: string; drawn: boolean; middle: number; left: number; top: number; width: number; height: number }
interface Lane { left: number; right: number; foot: number; range: [number, number]; bars: number; places: Record<string, number>; pictured: boolean; yTicks: number }
interface Seen { pictures: Picture[]; lane: Lane; waiting: boolean }
const HOST = '[data-entry-dist-figure] canvas[data-figure]';
const seen = (page: Page): Promise<Seen> => page.evaluate(selector => {
    type Inspected = HTMLCanvasElement & { __figureInspect: () => { waiting: boolean; lanes: Array<{ frame: { left: number; top: number; width: number; height: number }; range: { x: [number, number] }; yTicks: unknown[]; pictured?: boolean; bins: { bars: unknown[]; dots: Array<{ key: string; px: number }>; ticks: Array<{ key: string; px: number }> } }> } };
    const canvas = document.querySelector<Inspected>(selector)!, figure = canvas.__figureInspect(), own = canvas.getBoundingClientRect(), [lane] = figure.lanes;
    return {
        waiting: figure.waiting,
        pictures: [...document.querySelectorAll<HTMLElement>('.entry-dist-pictures:not([hidden]) .entry-dist-picture')].map(host => { const box = host.getBoundingClientRect(); return { file: host.dataset.key ?? '', drawn: host.classList.contains('is-drawn') && !!host.querySelector('canvas'), middle: box.left + box.width / 2, left: box.left, top: box.top, width: box.width, height: box.height }; }),
        lane: { left: own.left + lane.frame.left, right: own.left + lane.frame.left + lane.frame.width, foot: own.top + lane.frame.top + lane.frame.height, range: lane.range.x, bars: lane.bins.bars.length, places: Object.fromEntries([...lane.bins.dots, ...lane.bins.ticks].map(row => [row.key, own.left + row.px])), pictured: lane.pictured === true, yTicks: lane.yTicks.length },
    };
}, HOST);
/** What the readout's row says: the point read, and the note where none is. */
const said = (page: Page): Promise<string> => page.locator('.entry-dist-note').innerText();

/** `count` recordings with a score each, the distribution of it alone in the window. */
async function openAlone(page: Page, count: number): Promise<{ files: string[]; asked: () => string[]; done: () => Promise<void> }> {
    await page.setViewportSize({ width: 1280, height: 900 });
    const files: ScannedFile[] = NAMES.slice(0, count).map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, audio: file => `data:audio/wav;base64,${readFileSync(file).toString('base64')}` });
    await pickCsv(page, 'scores.csv', `filename,score\n${NAMES.slice(0, count).map((name, index) => `${name},${(index + 1) / (count + 1)}`).join('\n')}\n`);
    await page.locator('[data-action="entry-value"]').selectOption('csv:score');
    await page.locator('#arrange-switch [data-stop="distribution"]').click();
    await expect(page.locator('#arrange-switch')).toHaveAttribute('data-stop', 'distribution');
    await expect(page.locator('canvas.arrange-travel')).toHaveCount(0);
    return { files: files.map(file => file.filePath), asked: () => [...tiles.asked], done: async () => { await tiles.stop(); expect(await stopFigures(), 'the backend refused no request').toEqual([]); } };
}
const zoom = async (page: Page, at: { x: number; y: number }, turns: number): Promise<void> => {
    await page.mouse.move(at.x, at.y);
    await page.keyboard.down('Control');
    for (let turn = 0; turn < Math.abs(turns); turn += 1) await page.mouse.wheel(0, Math.sign(turns) * -200);
    await page.keyboard.up('Control');
};

test('each recording stands on the value axis as its picture: the pointer names it, a press picks and plays it, zooming moves them with the axis, and Pictures off is dots and bars again', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    const { files, asked, done } = await openAlone(page, 12);
    await expect.poll(async () => { const now = await seen(page); return now.pictures.filter(item => item.drawn).length; }, { timeout: 60_000, message: `${RULE} ${FIX}` }).toBe(12);
    let now = await seen(page);
    expect(now.pictures.map(item => item.file).sort()).toEqual([...files].sort());
    for (const picture of now.pictures) expect(Math.abs(picture.middle - now.lane.places[picture.file]), `${RULE} Its middle is where the figure service put the value (${path.basename(picture.file)}). ${FIX} picturesOnAxis`).toBeLessThan(1);
    expect(now.lane, 'no count axis beside pictures that stand where they fit').toMatchObject({ pictured: true, yTicks: 0 });
    expect(new Set(asked()).size, 'only the recordings shown are read').toBe(12);
    await page.mouse.move(now.lane.right - 4, now.lane.foot - 200);
    await expect.poll(() => said(page)).toContain(STR.dsDistPictures);

    // Anywhere on a picture the pointer reads its recording: its name and its value.
    const fourth = now.pictures.find(item => item.file === files[3])!;
    await page.mouse.move(fourth.left + fourth.width * 0.8, fourth.top + 6);
    await expect.poll(() => said(page), { message: `Rule: a picture names its recording (docs/display-rules.md R7). ${FIX}` }).toMatch(/fan_04\.wav \/ 0\.308/u);
    await expect(page.locator('.entry-dist-picture.is-read')).toHaveAttribute('data-key', files[3]);
    // A press picks and plays it; again stops it.
    const playing = (): Promise<string> => page.evaluate(() => document.querySelector('audio[data-tiles-sound]')?.getAttribute('src') ?? '');
    await page.mouse.click(fourth.left + fourth.width * 0.8, fourth.top + 6);
    await expect(page.locator('.entry-dist-picture.is-chosen')).toHaveAttribute('data-key', files[3]);
    await expect.poll(playing, { message: `Rule: a press on a recording's picture plays it while "Touch plays" is on (docs/display-rules.md R1). ${FIX}, entryRuntime.ts pickRow` }).toMatch(/^data:audio\/wav;base64,/u);
    await expect(page.locator('#arrange-switch'), 'a press on a picture leaves the distribution where it is').toHaveAttribute('data-stop', 'distribution');
    await settled(page);
    await page.mouse.click(fourth.left + fourth.width * 0.8, fourth.top + 6);
    await expect.poll(playing).toBe('');

    // Zoomed, the pictures stand at the values' new places; those out of view are gone.
    const readBefore = asked().length;
    await zoom(page, { x: (now.lane.left + now.lane.right) / 2, y: now.lane.foot - 200 }, 3);
    await expect.poll(async () => { const zoomed = await seen(page); return !zoomed.waiting && zoomed.pictures.length > 0 && zoomed.pictures.length < 12; }, { message: `${RULE} ${FIX} place` }).toBe(true);
    await settled(page);
    now = await seen(page);
    for (const picture of now.pictures) expect(Math.abs(picture.middle - now.lane.places[picture.file]), `${RULE} After a zoom too.`).toBeLessThan(1);
    expect(asked().length, 'a zoom reads no recording again').toBe(readBefore);
    await page.mouse.dblclick(now.lane.left + 40, now.lane.foot - 200);
    await expect.poll(async () => (await seen(page)).pictures.length).toBe(12);

    // Pictures off: dots or bars, as beside the table; on again, the kept pictures come without a read.
    await page.locator('[data-action="entry-pictures"]').uncheck();
    await expect.poll(async () => { const off = await seen(page); return [off.pictures.length, off.lane.pictured]; }).toEqual([0, false]);
    expect((await seen(page)).lane.yTicks, 'the count axis is back').toBeGreaterThan(0);
    await page.locator('[data-action="entry-pictures"]').check();
    await expect.poll(async () => (await seen(page)).pictures.filter(item => item.drawn).length).toBe(12);
    expect(asked().length).toBe(readBefore);

    // What plays by its picture stops as the distribution goes: a tile plays the time the tiles show.
    await settled(page);
    const again = (await seen(page)).pictures.find(item => item.file === files[3])!;
    await page.mouse.click(again.left + again.width * 0.8, again.top + 6);
    await expect.poll(playing).not.toBe('');
    await page.locator('#arrange-switch [data-stop="tiles"]').click();
    await expect(page.locator('#arrange-switch')).toHaveAttribute('data-stop', 'tiles');
    await expect.poll(playing, { message: 'Rule: a recording played by its picture stops as that arrangement goes. Fix: setOpen in src/webview/runtime/tiles/tilePanel.ts' }).toBe('');
    await done();
});

test('a few recordings without their pictures are dots, and the readout says that a dot is a recording and can be pressed', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    const { files, done } = await openAlone(page, 5);
    await page.locator('[data-action="entry-pictures"]').uncheck();
    await expect.poll(() => said(page), { message: `Rule: what a dot is and does is said where dots are drawn. ${FIX} tellShown` }).toContain(STR.dsDistDots);
    const { lane } = await seen(page), x = lane.places[files[2]];
    let y = lane.foot;
    await expect.poll(async () => { y -= 5; await page.mouse.move(x, y); return said(page); }, { intervals: [60], message: 'the dot stands at its value, over the foot' }).toContain('fan_03.wav');
    await page.mouse.click(x, y);
    await expect.poll(() => page.evaluate(() => document.querySelector('[data-entry-rows] tr.is-focused')?.getAttribute('data-key') ?? ''), { message: 'pressed, its recording is the one chosen' }).toContain('fan_03.wav');
    await done();
});

test('more than 60 recordings in view are counts, and the readout says so; zoomed in to fewer they are pictures', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    const { done } = await openAlone(page, 70);
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.lane.bars > 0; }).toBe(true);
    const now = await seen(page);
    expect([now.pictures.length, now.lane.pictured], `${RULE} ${FIX} PICTURED_MOST`).toEqual([0, false]);
    await page.mouse.move(now.lane.left + 4, 4);
    await expect.poll(() => said(page)).toContain('70 recordings in view are too many for pictures');
    await zoom(page, { x: (now.lane.left + now.lane.right) / 2, y: now.lane.foot - 150 }, 3);
    await expect.poll(async () => (await seen(page)).pictures.length, { message: `${RULE} ${FIX} place` }).toBeGreaterThan(5);
    expect((await seen(page)).pictures.length).toBeLessThanOrEqual(60);
    await page.mouse.move(now.lane.left + 4, 4);
    await expect.poll(() => said(page)).toContain(STR.dsDistPictures);
    await done();
});
