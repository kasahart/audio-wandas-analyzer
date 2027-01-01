import path from 'node:path';
import { expect, settled, test } from './canvasAudit';
import { backendError, openAlone, ready, said, seen, STR, withRecordings, zoom } from './distributionAlone';

/**
 * The distribution alone in the window with its recordings as small pictures (screens/distributionFigure.ts,
 * docs/display-rules.md R4), through the REAL backend: they stand where the figure service says each value is, name
 * themselves under the pointer, are picked and played by a press, and move with the axis; more than are told apart by
 * eye are counts, and the readout says which it is.
 */
const RULE = 'Rule: alone in the window the distribution shows each recording as its small picture at its value, 60 in view at most (docs/display-rules.md R4).';
const FIX = 'Fix: src/webview/screens/distributionFigure.ts';
withRecordings();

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
