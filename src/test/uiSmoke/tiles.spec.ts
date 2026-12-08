import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { backendRequired, openEntry, type ScannedFile } from './entryHelpers';
import { bridgeComparison, bridgeTiles, RealBackend } from './realBackend';
import { getStrings } from '../../shared/i18n/strings';

/**
 * The tile view of the folder table (runtime/tilePanel.ts), through the REAL backend and the extension's own tile
 * host (extension/tileHost.ts): [Table | Tiles] shows the table's rows as small spectrograms in the table's order;
 * only the tiles on screen are asked for and drawn (by the figure service), all on one colour range; a tile picked
 * is the table's picked row; a tile scrolled away gives its canvas up; Table gives the table back.
 */
const STR = getStrings('en');
const RATE = 8000;
const FAST = 16000;
const COUNT = 60;
let folder = '';
let backend: RealBackend | undefined;
let backendError = '';
const NAMES = Array.from({ length: COUNT }, (_, index) => `fan_${String(index + 1).padStart(3, '0')}.wav`);

/** One second of a tone as a 16-bit mono WAV: `amplitude` of full scale at `hz`. */
function wav(amplitude: number, hz: number, rate = RATE): Buffer {
    const data = Buffer.alloc(rate * 2);
    for (let index = 0; index < rate; index++) data.writeInt16LE(Math.round(amplitude * 32767 * Math.sin(2 * Math.PI * hz * index / rate)), index * 2);
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
    head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}

test.beforeAll(() => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-'));
    // Louder and higher by the number: the tiles differ, and the first is the quietest.
    // The second is sampled twice as fast: its picture ends at 8 kHz, the others' at 4 kHz.
    NAMES.forEach((name, index) => writeFileSync(path.join(folder, name), wav(0.01 * (index + 1), 300 + 50 * index, index === 1 ? FAST : RATE)));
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

interface Seen { waiting: boolean; failure: string | null; lanes: Array<{ range: { x: [number, number]; y: [number, number] }; image?: { colour: [number, number]; colourName: string } }> }
const tilesSeen = (page: Page): Promise<Array<{ key: string; seen: Seen | null; note: string }>> => page.locator('.entry-tile').evaluateAll(tiles => tiles.map(tile => {
    const canvas = tile.querySelector<HTMLCanvasElement & { __figureInspect?: () => unknown }>('canvas[data-figure]');
    return { key: (tile as HTMLElement).dataset.key ?? '', seen: (canvas?.__figureInspect?.() ?? null) as Seen | null, note: tile.querySelector('[data-tile-note]:not([hidden])')?.textContent ?? '' };
}));

test('Tiles shows the rows on screen as spectrograms on one colour range; a pick is the table\'s; Table gives the table back', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const files: ScannedFile[] = NAMES.map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession });
    const tableButton = page.locator('[data-action="entry-view-table"]');
    const tilesButton = page.locator('[data-action="entry-view-tiles"]');
    const box = page.locator('[data-entry-tiles]');
    try {
        // The table first; nothing is asked of a recording until Tiles is pressed.
        await expect(tableButton).toHaveAttribute('aria-pressed', 'true');
        await expect(box).toBeHidden();
        expect(tiles.asked, 'Rule: the table reads no recording. Fix: tilePanel.ts asks only while the tile view is open').toEqual([]);

        await tilesButton.click();
        await expect(tilesButton).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('.entry-table-wrap')).toBeHidden();
        await expect(box).toBeVisible();

        // Only the tiles on screen are there, in the table's order, each drawn by the figure service.
        const onScreen = await page.locator('.entry-tile').count();
        expect(onScreen, 'tiles on screen, not all 60').toBeGreaterThan(4);
        expect(onScreen).toBeLessThan(COUNT);
        await expect.poll(async () => (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && tile.seen.lanes.length === 1 && !tile.note), { timeout: 120_000, message: 'every tile on screen drew its picture' }).toBe(true);
        const first = await tilesSeen(page);
        expect(first.map(tile => path.basename(tile.key.split('#')[0] ?? tile.key)).slice(0, 3).join(' '), 'the table\'s order (by name)').toContain('fan_001');
        expect(new Set(tiles.asked).size, 'Rule: only the tiles on screen are made unasked. Fix: tilePanel.ts askMore()').toBe(onScreen);
        // One colour range for all of them, though the recordings' levels differ; the whole second, up to Nyquist.
        const colours = new Set(first.map(tile => JSON.stringify(tile.seen?.lanes[0].image?.colour ?? null)));
        expect(colours.size, `one colour range: ${[...colours].join(' ')}`).toBe(1);
        expect([...colours][0]).not.toBe('null');
        for (const tile of first) {
            expect(tile.seen?.failure).toBeNull();
            expect(tile.seen?.lanes[0].range.x).toEqual([0, 1]);
            expect(tile.seen?.lanes[0].range.y, 'Rule: only a row\'s first tile has a frequency axis, so every tile is shown over one range, the widest of the screen\'s (R4). Fix: tilePanel.ts frequency()').toEqual([0, FAST / 2]);
        }
        // What the colours mean is written once for all tiles: both ends and the level with its unit (R4).
        const key = page.locator('[data-tiles-key]');
        await expect(key).toBeVisible();
        await expect(key.locator('.entry-tiles-key-item')).toHaveCount(1);
        expect(await key.locator('.entry-tiles-key-name').textContent(), 'Rule: the colour says its quantity and unit (R4). Fix: tilePanel.ts writeColours()').toMatch(/\[dBFS\]/);
        const range = first[0].seen?.lanes[0].image?.colour ?? [NaN, NaN];
        expect((await key.locator('.entry-tiles-key-end').allTextContents()).map(text => Number(text.replace('−', '-')))).toEqual(range.map(end => Math.round(end * 10) / 10));

        // A tile pressed is picked, and is the table's picked row when the table comes back.
        const third = page.locator('.entry-tile').nth(2);
        const pickedKey = await third.getAttribute('data-key');
        await third.click({ position: { x: 90, y: 50 } });
        await expect(third).toHaveClass(/is-picked/);
        await expect(page.locator('.entry-tile.is-picked')).toHaveCount(1);

        // The table's arrow keys move the picked row here too: the tiles scroll after it, so the picked tile stays on screen.
        // (Pressed on its caption: a press on the picture gives the keys to the picture.)
        await third.click({ position: { x: 90, y: 120 } });
        for (let press = 0; press < onScreen + 2; press++) await page.keyboard.press('ArrowDown');
        await expect(page.locator('.entry-tile.is-picked'), 'Rule: a row picked by the keyboard is on screen. Fix: tilePanel.ts follow()').toHaveCount(1);
        expect(await box.evaluate(element => element.scrollTop)).toBeGreaterThan(0);
        await expect(page.locator('.entry-tile.is-picked')).toBeInViewport();
        await box.evaluate(element => { element.scrollTop = 0; });
        await page.locator(`.entry-tile[data-key="${pickedKey}"]`).click({ position: { x: 90, y: 50 } });

        // Scrolled to the end: the first tiles' canvases are gone, the last recording is drawn.
        await box.evaluate(element => { element.scrollTop = element.scrollHeight; });
        await expect(page.locator(`.entry-tile[data-key="${pickedKey}"]`)).toHaveCount(0);
        await expect.poll(async () => (await tilesSeen(page)).some(tile => tile.key.includes('fan_060')), { timeout: 30_000 }).toBe(true);
        expect(await page.locator('.entry-tile canvas[data-figure]').count(), 'canvases stay bounded by the screen').toBeLessThanOrEqual(onScreen + 8);
        await expect.poll(async () => (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);

        await expect(key, 'the colour key is the tiles\': gone with them').toBeVisible();
        await tableButton.click();
        await expect(key).toBeHidden();
        await expect(box).toBeHidden();
        await expect(page.locator('.entry-table-wrap')).toBeVisible();
        await expect(page.locator('.entry-tile')).toHaveCount(0);
        await expect(page.locator(`[data-entry-rows] tr[data-key="${pickedKey}"]`), 'the tile picked is the table\'s picked row').toHaveClass(/is-focused/);
    } finally {
        await tiles.stop();
        await stopFigures();
    }
});
