import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { backendRequired, openEntry, pickCsv, type ScannedFile } from './entryHelpers';
import { bridgeComparison, bridgeTiles, RealBackend } from './realBackend';
import { fillTemplate, getStrings } from '../../shared/i18n/strings';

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

/** `seconds` (one by default) of a tone as a 16-bit WAV of `channels` channels (the same tone in each): `amplitude` of full scale at `hz`. */
function wav(amplitude: number, hz: number, rate = RATE, channels = 1, seconds = 1): Buffer {
    const frames = Math.round(rate * seconds);
    const data = Buffer.alloc(frames * 2 * channels);
    for (let index = 0; index < frames; index++) for (let channel = 0; channel < channels; channel++) data.writeInt16LE(Math.round(amplitude * 32767 * Math.sin(2 * Math.PI * hz * index / rate)), (index * channels + channel) * 2);
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(channels, 22);
    head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2 * channels, 28); head.writeUInt16LE(2 * channels, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}

test.beforeAll(() => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-'));
    // Louder and higher by the number: the tiles differ, and the first is the quietest.
    // The second is sampled twice as fast: its picture ends at 8 kHz, the others' at 4 kHz. The last has two channels
    // (two rows of the table, one tile).
    NAMES.forEach((name, index) => writeFileSync(path.join(folder, name), wav(0.01 * (index + 1), 300 + 50 * index, index === 1 ? FAST : RATE, index === COUNT - 1 ? 2 : 1)));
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
    const files: ScannedFile[] = NAMES.map((name, index) => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: index === COUNT - 1 ? [{}, {}] : [{}], durationS: 1, fs: RATE } } }));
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

        // The ranges and the colour key stand from the start, so the tiles under them stay where they are when the
        // first pictures come (#1039).
        await expect(page.locator('[data-tiles-ranges]')).toBeVisible();
        await expect(page.locator('[data-tiles-key]')).toBeVisible();
        const topBefore = (await page.locator('.entry-tile').first().boundingBox())?.y;
        // Only the tiles on screen are there, in the table's order, each drawn by the figure service.
        const onScreen = await page.locator('.entry-tile').count();
        expect(onScreen, 'tiles on screen, not all 60').toBeGreaterThan(4);
        expect(onScreen).toBeLessThan(COUNT);
        await expect.poll(async () => (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && tile.seen.lanes.length === 1 && !tile.note), { timeout: 120_000, message: 'every tile on screen drew its picture' }).toBe(true);
        expect((await page.locator('.entry-tile').first().boundingBox())?.y, 'Rule: the tiles do not jump when their pictures come (#1039). Fix: tilePanel.ts writeRanges / writeColours keep their place while open').toBe(topBefore);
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

        // The keys are the picked tile's, also after a press on its picture: → the next tile, ↓ the tile under it.
        const keysOf = async (): Promise<string[]> => page.locator('.entry-tile').evaluateAll(tiles => tiles.map(tile => (tile as HTMLElement).dataset.key ?? ''));
        const pickedNow = (): Promise<string | null> => page.locator('.entry-tile.is-picked').getAttribute('data-key');
        const order = await keysOf();
        const columns = await page.locator('.entry-tile').evaluateAll(tiles => new Set(tiles.map(tile => (tile as HTMLElement).style.left)).size);
        await page.keyboard.press('ArrowRight');
        expect(await pickedNow(), 'Rule: → picks the next tile. Fix: entryRuntime.ts moveTile()').toBe(order[3]);
        await page.keyboard.press('ArrowLeft');
        expect(await pickedNow()).toBe(order[2]);
        await page.keyboard.press('ArrowDown');
        expect(await pickedNow(), 'Rule: ↓ picks the tile under the picked one. Fix: entryRuntime.ts (row-down with tileColumns)').toBe(order[2 + columns]);
        await page.keyboard.press('ArrowUp');
        expect(await pickedNow()).toBe(order[2]);

        // The picked tile has the table's row tools under it; 0 puts it in the base slot, and its caption says so
        // without the picture being drawn anew.
        await expect(third.locator('[data-tile-tools] button')).toHaveCount(4);
        await expect(page.locator('.entry-tile:not(.is-picked) [data-tile-tools] button')).toHaveCount(0);
        // Tab goes from the tiles' list to the picked tile's tools: no picture is a stop on the way, and a press on a
        // picture leaves the keyboard with the list (not with that picture's canvas, from where Tab would pass by the
        // tools of a tile picked before it).
        expect(await page.evaluate(() => document.activeElement?.hasAttribute('data-entry-tiles')), 'Rule: a press on a tile\'s picture leaves the focus on the tiles\' list. Fix: tilePanel.ts onPress()').toBe(true);
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => document.activeElement?.closest('.entry-tile')?.getAttribute('data-key')), 'Rule: Tab from the tiles\' list reaches the picked tile\'s tools. Fix: tilePanel.ts onPress()').toBe(order[1]);
        await third.click({ position: { x: 90, y: 50 } });
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'Rule: a tile\'s picture is no Tab stop (FigureOptions.keys false). Fix: figure.ts canvas.tabIndex').toBe('entry-row-play');
        await third.click({ position: { x: 90, y: 50 } });
        await third.locator('canvas[data-figure]').evaluate(canvas => { (canvas as HTMLCanvasElement & { kept?: boolean }).kept = true; });
        await page.keyboard.press('0');
        await expect(third.locator('[data-tile-caption] .entry-slot-0')).toHaveText('0');
        expect(await third.locator('canvas[data-figure]').evaluate(canvas => (canvas as HTMLCanvasElement & { kept?: boolean }).kept), 'Rule: a tile whose words change keeps its picture. Fix: tilePanel.ts place()').toBe(true);
        // ✎ opens the memo at the tile; what is written marks the tile.
        await third.locator('[data-action="entry-row-memo"]').click();
        const memo = page.locator('[data-entry-memo-text]');
        await expect(memo).toBeVisible();
        await memo.fill('rattle');
        await page.locator('[data-action="entry-memo-close"]').click();
        await expect(third.locator('.entry-tile-memo')).toHaveAttribute('title', 'rattle');
        await page.keyboard.press('0');
        await expect(third.locator('[data-tile-caption] .entry-badge')).toHaveCount(0);

        // Down past the screen: the tiles scroll after the picked tile, which stays on screen.
        await third.click({ position: { x: 90, y: 50 } });
        for (let press = 0; press < 12; press++) await page.keyboard.press('ArrowDown');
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

        // Delete excludes the picked recording (both rows of this two-channel one: a tile is a recording) and picks the
        // next (at the end: the one before).
        const last = page.locator('.entry-tile').last();
        const lastKey = await last.getAttribute('data-key');
        await last.click({ position: { x: 90, y: 50 } });
        const before = (await keysOf()).length;
        // The button under the tile does what Delete does: the recording goes, the tile beside is picked.
        await last.locator('[data-action="entry-row-exclude"]').click();
        await expect(page.locator('.entry-tile').filter({ hasText: 'fan_060' }), 'Rule: under a tile the exclude button takes the recording, as Delete does. Fix: entryRuntime.ts actions entry-row-exclude').toHaveCount(0);
        expect(await pickedNow(), 'Rule: the exclude button under a tile moves on to a neighbour. Fix: entryRuntime.ts actions entry-row-exclude').toContain('fan_059');
        await page.locator('.entry-tile.is-picked').click({ position: { x: 90, y: 50 } });
        await page.keyboard.press('Delete');
        await expect(page.locator(`.entry-tile[data-key="${lastKey}"]`)).toHaveCount(0);
        await expect(page.locator('.entry-tile').filter({ hasText: 'fan_060' }), 'Rule: a tile is a recording: Delete takes every row of it, so no tile of its other channel stays. Fix: entryRuntime.ts excludeFocused()').toHaveCount(0);
        expect((await keysOf()).length, 'two recordings went: one by the button, one by Delete').toBe(before - 2);
        const after = await pickedNow();
        expect(after, 'Rule: Delete moves on to a neighbour. Fix: entryRuntime.ts excludeFocused()').toContain('fan_058');

        await expect(key, 'the colour key is the tiles\': gone with them').toBeVisible();
        await tableButton.click();
        await expect(key).toBeHidden();
        await expect(box).toBeHidden();
        await expect(page.locator('.entry-table-wrap')).toBeVisible();
        await expect(page.locator('.entry-tile')).toHaveCount(0);
        await expect(page.locator(`[data-entry-rows] tr[data-key="${after}"]`), 'the tile picked is the table\'s picked row').toHaveClass(/is-focused/);
        // In the table Delete takes the picked row alone, and the row beside it is picked.
        await page.locator(`[data-entry-rows] tr[data-key="${after}"] .entry-nm`).click();
        await page.keyboard.press('Delete');
        await expect(page.locator(`[data-entry-rows] tr[data-key="${after}"]`)).toHaveCount(0);
        await expect(page.locator('[data-entry-rows] tr.is-focused')).toHaveCount(1);
        expect(await page.locator('[data-entry-rows] tr.is-focused').getAttribute('data-key'), 'Rule: Delete moves on to the row beside. Fix: entryRuntime.ts excludeFocused()').toContain('fan_057');
    } finally {
        await tiles.stop();
        await stopFigures();
    }
});

test('Tiles by group lie in rows of their own under the group\'s name; S and L change the tiles\' size; ↓ goes to the tile under', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    // Recordings of three lines (5, 2 and 4 of them), listed in another order than by line: a CSV names each one's line.
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-groups-'));
    const lines = ['line_a', 'line_b', 'line_c', 'line_a', 'line_a', 'line_c', 'line_b', 'line_a', 'line_c', 'line_c', 'line_a'];
    const count: Record<string, number> = {};
    const names = lines.map((line, index) => { count[line] = (count[line] ?? 0) + 1; return `${String(index + 1).padStart(2, '0')}_${line.slice(-1)}_${count[line]}.wav`; });
    // The first recording has two channels: two rows of the table, one tile.
    names.forEach((name, index) => writeFileSync(path.join(root, name), wav(0.02 * (index + 1), 400 + 100 * index, RATE, index === 0 ? 2 : 1)));
    const files: ScannedFile[] = names.map((name, index) => ({ filePath: path.join(root, name), result: { ok: true, input: { channels: index === 0 ? [{}, {}] : [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en' });
    await pickCsv(page, 'lines.csv', `filename,line,score\n${names.map((name, index) => `${name},${lines[index]},${index + 1}`).join('\n')}\n`);
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession });
    const sizes = page.locator('[data-tiles-sizes]');
    const groups = page.locator('[data-tiles-groups]');
    try {
        // The tiles' controls are theirs: not there while the table is shown.
        await expect(sizes).toBeHidden();
        await expect(groups).toBeHidden();
        await expect(page.locator('[data-action="entry-group"]')).toHaveValue('csv:line');
        await page.locator('[data-action="entry-view-tiles"]').click();
        await expect(sizes).toBeVisible();
        await expect(groups).toBeVisible();
        await expect(page.locator('.entry-tile')).toHaveCount(11);
        await expect(page.locator('.entry-tile-head')).toHaveCount(0);
        const tops = (): Promise<number[]> => page.locator('.entry-tile').evaluateAll(found => [...new Set(found.map(tile => (tile as HTMLElement).offsetTop))].sort((a, b) => a - b));
        const widthOf = (): Promise<number> => page.locator('.entry-tile canvas[data-figure]').nth(1).evaluate(canvas => canvas.getBoundingClientRect().width);
        await expect.poll(async () => (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);
        const linesBefore = (await tops()).length;

        // Rows per group: each folder begins a line of its own under its name and count.
        await groups.locator('input').check();
        await expect(page.locator('.entry-tile-head'), 'Rule: with rows per group each group has its heading. Fix: tilePanel.ts place()').toHaveCount(3);
        await expect(page.locator('.entry-tile-head')).toHaveText([/line_a.*5/, /line_b.*2/, /line_c.*4/]);
        expect((await tops()).length, 'a group begins a line of its own').toBeGreaterThanOrEqual(Math.max(3, linesBefore));
        expect(await page.locator('.entry-tile [data-tile-caption] .entry-tile-name').allTextContents().then(found => found.map(name => name.replace(/^\d+_|\.wav.*$/g, ''))), 'Rule: by group the tiles come group after group, in the table\'s order inside a group. Fix: entryRuntime.ts tileRows()').toEqual(['a_1', 'a_2', 'a_3', 'a_4', 'a_5', 'b_1', 'b_2', 'c_1', 'c_2', 'c_3', 'c_4']);
        const firstOf = (name: string): Promise<{ left: number; top: number }> => page.locator('.entry-tile').filter({ hasText: name }).evaluate(tile => ({ left: (tile as HTMLElement).offsetLeft, top: (tile as HTMLElement).offsetTop }));
        expect((await firstOf('b_1')).left, 'Rule: a group\'s first tile begins the line. Fix: tilePanel.ts tileLayout()').toBe(0);
        expect((await firstOf('c_1')).left).toBe(0);
        expect((await firstOf('c_1')).top).toBeGreaterThan((await firstOf('b_1')).top);
        await expect.poll(async () => (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);

        // ↓ from a group's tile goes to the tile under it in the next group; ↑ comes back to the line above.
        await page.locator('.entry-tile').filter({ hasText: 'b_2' }).click({ position: { x: 90, y: 50 } });
        await page.keyboard.press('ArrowDown');
        await expect(page.locator('.entry-tile.is-picked'), 'Rule: ↓ picks the tile under the picked one as the tiles lie. Fix: tilePanel.ts tileBeside()').toContainText('c_2');
        await page.keyboard.press('ArrowUp');
        await expect(page.locator('.entry-tile.is-picked')).toContainText('b_2');
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('ArrowLeft');
        await expect(page.locator('.entry-tile.is-picked'), '← goes on into the group before').toContainText('a_5');

        // S and L: the same tiles, smaller and larger; the pressed size says so.
        const medium = await widthOf();
        await sizes.locator('[data-size="large"]').click();
        await expect(sizes.locator('[data-size="large"]')).toHaveAttribute('aria-pressed', 'true');
        await expect(sizes.locator('[data-size="medium"]')).toHaveAttribute('aria-pressed', 'false');
        await expect.poll(widthOf, { message: 'Rule: L draws the tiles larger. Fix: tilePanel.ts TILE_SIZES' }).toBeGreaterThan(medium);
        await expect(page.locator('.entry-tile.is-picked'), 'the picked tile stays picked and on screen').toBeInViewport();
        await sizes.locator('[data-size="small"]').click();
        await expect.poll(widthOf).toBeLessThan(medium);
        await expect(page.locator('.entry-tile-head')).toHaveCount(3);
        await expect.poll(async () => (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);

        // The table's group taken away and chosen again: the tiles lie by group at once, each group once.
        await page.locator('[data-action="entry-group"]').selectOption('none');
        await expect(page.locator('.entry-tile-head')).toHaveCount(0);
        await expect(groups).toBeHidden();
        await page.locator('[data-action="entry-group"]').selectOption('csv:line');
        await expect(page.locator('.entry-tile-head'), 'Rule: by group each group has one heading, also right after the group column comes back. Fix: tilePanel.ts grouped() / entryRuntime.ts tileRows()').toHaveText([/line_a.*5/, /line_b.*2/, /line_c.*4/]);
        // Unchecked: the table's own order again, no heading.
        await groups.locator('input').uncheck();
        await expect(page.locator('.entry-tile-head')).toHaveCount(0);

        // Excluded, then given back from the excluded list's tile: the recording comes back whole (both its rows), so
        // nothing is left excluded and the list of all recordings is shown again.
        await page.locator('.entry-tile').filter({ hasText: 'a_1' }).click({ position: { x: 40, y: 30 } });
        await page.keyboard.press('Delete');
        await expect(page.locator('.entry-tile')).toHaveCount(10);
        await page.locator('[data-action="entry-view-excluded"]').click();
        await expect(page.locator('.entry-tile')).toHaveCount(1);
        await page.locator('.entry-tile').click({ position: { x: 40, y: 30 } });
        await page.locator('.entry-tile [data-action="entry-row-restore"]').click();
        await expect(page.locator('.entry-tile'), 'Rule: under a tile the restore button gives the recording back whole, as Delete took it. Fix: entryRuntime.ts actions entry-row-restore').toHaveCount(11);
    } finally {
        await tiles.stop();
        await stopFigures();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a tile plays without becoming a track; again stops it; when it ends the next tile is picked and played', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const files: ScannedFile[] = NAMES.map((name, index) => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: index === COUNT - 1 ? [{}, {}] : [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    // The page plays the recording itself (as the panel's resource address would give it); `silent` it cannot play,
    // and its answer is held back until the test lets it go, so the chain reaches it before it is known.
    const silent = NAMES[3];
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, held: file => path.basename(file) === silent, audio: file => (path.basename(file) === silent ? '' : `data:audio/wav;base64,${readFileSync(file).toString('base64')}`) });
    const chain = page.locator('[data-tiles-chain]');
    const playingTiles = page.locator('.entry-tile.is-playing');
    const sound = page.locator('audio[data-tiles-sound]');
    const tracks = (): Promise<number> => page.locator('audio[id^="track-audio-"]').count();
    const pickedNow = (): Promise<string | null> => page.locator('.entry-tile.is-picked').getAttribute('data-key');
    try {
        await expect(chain).toBeHidden();
        const tracksBefore = await tracks();
        await page.locator('[data-action="entry-view-tiles"]').click();
        await expect(chain).toBeVisible();
        await expect(chain.locator('input')).toBeChecked();
        const order = await page.locator('.entry-tile').evaluateAll(found => found.map(tile => (tile as HTMLElement).dataset.key ?? ''));
        await page.locator('.entry-tile').first().locator('[data-tile-caption]').click();
        expect(await pickedNow()).toBe(order[0]);

        // Space plays the picked tile: its caption says so, the table's ▶ under it turns to ■, and no track is made.
        await page.keyboard.press('Space');
        await expect(playingTiles, 'Rule: Space in the tile view plays the picked tile. Fix: comparisonRuntime.ts play() → tilePanel.play()').toHaveCount(1);
        await expect(playingTiles).toHaveAttribute('data-key', order[0]);
        await expect(playingTiles.locator('.entry-tile-playing')).toHaveText(STR.tilesPlaying);
        await expect(page.locator('.entry-tile.is-picked [data-action="entry-row-play"]')).toHaveText('■');
        // (This page's play() does nothing: the sound element is asked to play the recording, and its end is told it.)
        const source = (): Promise<string> => sound.evaluate(element => element.getAttribute('src') ?? '');
        const end = (): Promise<void> => sound.evaluate(element => { element.dispatchEvent(new Event('ended')); });
        expect(await source(), 'the tile\'s own recording is played, from the address the host gave').toMatch(/^data:audio\/wav;base64,/);
        expect(await tracks(), 'Rule: a tile is listened to without making the recording a track. Fix: tilePanel.ts startSound()').toBe(tracksBefore);

        // Space again stops it.
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveCount(0);
        await expect(page.locator('.entry-tile.is-picked [data-action="entry-row-play"]')).toHaveText('▶');
        expect(await source(), 'stopped: the sound lets its recording go').toBe('');

        // Played to its end, the next tile is picked and plays (「続けて再生する」 is on); the ▶ under a tile plays it too.
        await page.locator('.entry-tile.is-picked [data-action="entry-row-play"]').click();
        await expect(playingTiles).toHaveAttribute('data-key', order[0]);
        const firstSource = await source();
        await end();
        await expect.poll(pickedNow, { message: 'Rule: when a tile\'s sound ends the next is picked and played. Fix: tilePanel.ts playNext()' }).toBe(order[1]);
        await expect(playingTiles).toHaveAttribute('data-key', order[1]);
        expect(await source()).not.toBe(firstSource);
        // One the page cannot play, found out only after the chain has reached it (its answer was held back), is
        // passed over without a word, and the one after it plays.
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveCount(0);
        const fileOf = (key: string | null): string => path.basename((key ?? '').split('#')[0]);
        expect(fileOf(order[3]), 'the held recording is the fourth tile').toBe(silent);
        await page.locator(`.entry-tile[data-key="${order[2]}"] [data-tile-caption]`).click();
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveAttribute('data-key', order[2]);
        await end();
        await expect.poll(pickedNow, { message: 'the chain reaches the held recording first' }).toBe(order[3]);
        tiles.release();
        // (The held answer is made by the one backend after the pictures asked before it, which the figure service
        // draws meanwhile: under load that takes longer than a poll's default 5 s.)
        await expect.poll(async () => fileOf(await pickedNow()), { timeout: 60_000, message: 'Rule: 「続けて再生する」 passes over a recording the page cannot play, also one found out late. Fix: tilePanel.ts heard() / cannot()' }).toBe(fileOf(order[4]));
        await expect.poll(async () => fileOf(await playingTiles.getAttribute('data-key'))).toBe(fileOf(order[4]));
        expect(await page.locator('#a11y-announce').textContent() ?? '', 'passed over without a word').not.toContain(STR.tilesCannotPlay.replace('{name}', '').trim());

        // Off: the sound ends and nothing follows.
        await chain.locator('input').uncheck();
        await end();
        await expect(playingTiles).toHaveCount(0);
        expect(fileOf(await pickedNow())).toBe(fileOf(order[4]));
        expect(await tracks()).toBe(tracksBefore);

        // Back to the table: nothing of the tiles plays.
        await page.locator('.entry-tile.is-picked [data-tile-caption]').click();
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveCount(1);
        await page.locator('[data-action="entry-view-table"]').click();
        expect(await source(), 'Rule: leaving the tile view stops its sound. Fix: tilePanel.ts setOpen()').toBe('');
    } finally {
        await tiles.stop();
        await stopFigures();
    }
});

test('in a narrow side panel the [Table | Tiles] switch keeps each word on one line (ja)', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 700 });
    const files: ScannedFile[] = NAMES.slice(0, 3).map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    // Docked in the side panel, made narrow.
    await openEntry(page, files, { language: 'ja', docked: true });
    await page.evaluate(() => { const dock = document.getElementById('entry-dock'); if (dock) { dock.style.width = '220px'; dock.style.flex = 'none'; } });
    // The tile view's own controls stand in the same row then.
    await page.locator('[data-action="entry-view-tiles"]').click();
    for (const action of ['entry-view-table', 'entry-view-tiles']) {
        const button = page.locator(`[data-action="${action}"]`);
        await expect(button).toBeVisible();
        const { height, line } = await button.evaluate(element => ({ height: element.getBoundingClientRect().height, line: parseFloat(getComputedStyle(element).lineHeight) || parseFloat(getComputedStyle(element).fontSize) * 1.4 }));
        expect(height, `Rule: a switch's word is not broken letter by letter (${action}). Fix: comparisonDocument.ts .entry-view-switch > button { white-space: nowrap }`).toBeLessThan(line * 2);
    }
    // Three slots filled: their buttons wrap inside the panel instead of running past it.
    await page.locator('[data-action="entry-view-table"]').click();
    for (const [index, key] of [[0, '0'], [1, '1'], [2, '2']] as const) {
        await page.locator('[data-entry-rows] tr').nth(index).locator('td').first().click();
        await page.keyboard.press(key);
    }
    await page.locator('[data-action="entry-view-tiles"]').click();
    const slotButtons = page.locator('[data-tiles-slots] [data-action="entry-tiles-slot"]');
    await expect(slotButtons).toHaveCount(3);
    const right = await page.locator('#entry-dock').evaluate(element => element.getBoundingClientRect().right);
    for (const edge of await slotButtons.evaluateAll(buttons => buttons.map(button => button.getBoundingClientRect().right))) {
        expect(edge, 'Rule: the slot buttons stay inside a narrow panel. Fix: comparisonDocument.ts .entry-tiles-slots (flex-wrap, min-width 0)').toBeLessThanOrEqual(right + 0.5);
    }
});

test('the tiles\' time, frequency and colour ranges are set once for all; recordings of other lengths lie on one time scale or each on its own', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-ranges-'));
    const lengths = [1, 2, 0.5];
    const names = lengths.map((_, index) => `r_${index + 1}.wav`);
    names.forEach((name, index) => writeFileSync(path.join(root, name), wav(0.05 * (index + 1), 500 + 200 * index, RATE, 1, lengths[index])));
    const files: ScannedFile[] = names.map((name, index) => ({ filePath: path.join(root, name), result: { ok: true, input: { channels: [{}], durationS: lengths[index], fs: RATE } } }));
    await openEntry(page, files, { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    // The second recording is calibrated (Pa): its level does not compare with the others' (dBFS), so a colour range
    // typed for theirs never holds for it (R1).
    const calibrated = path.join(root, names[1]);
    const profile = { schemaVersion: 1, channels: [{ channelIndex: 0, expectedLabel: 'ch0', status: 'calibrated', source: 'manual', factor: 2, unit: 'Pa', referenceValue: 2e-5 }] };
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, calibration: file => (file === calibrated ? profile : undefined) });
    const ranges = page.locator('[data-tiles-ranges]');
    const pop = page.locator('#entry-tiles-range-popover');
    const drawn = async (): Promise<Seen[]> => (await tilesSeen(page)).map(tile => tile.seen as Seen);
    const apply = async (min: string, max: string): Promise<void> => {
        await page.locator('#entry-tiles-range-min').fill(min);
        await page.locator('#entry-tiles-range-max').fill(max);
        await page.locator('#entry-tiles-range-apply').click();
        await expect(pop).toBeHidden();
    };
    try {
        await expect(ranges).toBeHidden();
        await page.locator('[data-action="entry-view-tiles"]').click();
        await expect.poll(async () => (await tilesSeen(page)).length === 3 && (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);
        await expect(ranges).toBeVisible();

        // Same for all (the default): every tile from 0 to the longest recording's end, whatever its own length.
        const acrossOf = async (): Promise<unknown[]> => (await drawn()).map(seen => seen?.lanes[0]?.range.x);
        await expect.poll(acrossOf, { message: 'Rule: recordings of other lengths lie on one time scale, to the longest one\'s end. Fix: tilePanel.ts tileAcross()' }).toEqual([[0, 1], [0, 2], [0, 0.5]].map(() => [0, 2]));
        await expect(ranges.locator('[data-axis="x"]')).toHaveText('Time 0–2 s');

        // Frequency first, from a row's own frequency axis (a double click left of the first tile's picture): for all
        // tiles, and the time range the Figure hands back with it is not taken as typed (it stays automatic).
        const first = page.locator('.entry-tile').first().locator('canvas[data-figure]');
        const box = (await first.boundingBox())!;
        await first.dblclick({ position: { x: 20, y: box.height / 2 } });
        await page.locator('[id$="-range-min"]:visible').fill('500');
        await page.locator('[id$="-range-max"]:visible').fill('');
        await page.locator('[id$="-range-apply"]:visible').click();
        const upOf = async (): Promise<unknown[]> => (await drawn()).map(seen => seen.lanes[0].range.y);
        await expect.poll(upOf, { message: 'Rule: a frequency range set on one tile\'s axis holds for every tile, a blank end at the screen\'s own end. Fix: tileFigure.ts viewed → tilePanel.ts viewed() / filledEnds()' }).toEqual([[500, RATE / 2], [500, RATE / 2], [500, RATE / 2]]);
        await expect(ranges.locator('[data-axis="y"]')).toHaveText(`Frequency 500–${RATE / 2} Hz`);

        // Each its own, from the time range's field (opened from the keys: under its button): the choice stays open,
        // says what is drawn, and the fields follow it.
        await ranges.locator('[data-axis="x"]').focus();
        await page.keyboard.press('Enter');
        await expect(pop).toBeVisible();
        const opener = (await ranges.locator('[data-axis="x"]').boundingBox())!;
        expect((await pop.boundingBox())!.y, 'opened from the keys, the field lies under its button').toBeGreaterThan(opener.y);
        await page.locator('#entry-tiles-range-choice-own').click();
        await expect(pop).toBeVisible();
        await expect(page.locator('#entry-tiles-range-choice-own')).toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#entry-tiles-range-choices-note')).toHaveText(STR.tilesFitOwnNote);
        await expect.poll(acrossOf, { message: 'Rule: a range the Figure handed back untouched is not held as typed. Fix: tilePanel.ts viewed()' }).toEqual([[0, 1], [0, 2], [0, 0.5]]);
        await expect(ranges.locator('[data-axis="x"]')).toHaveText(STR.tilesRangeTimeOwn);
        // Pressed again it says that it is so already; Space on a choice is the button's (nothing behind it acts).
        await page.locator('#entry-tiles-range-choice-own').click();
        await expect(page.locator('#entry-tiles-range-choices-note')).toContainText(STR.tilesFitAlready.replace('{note}', '').trim());
        await page.locator('#entry-tiles-range-choice-together').focus();
        await page.keyboard.press('Space');
        await expect(page.locator('#entry-tiles-range-choice-together'), 'Rule: Space on the popover\'s buttons presses them. Fix: rangePopover.ts keydown').toHaveAttribute('aria-pressed', 'true');
        await expect(page.locator('#entry-tiles-range-min')).toHaveValue('0');
        await expect(page.locator('#entry-tiles-range-max')).toHaveValue('2');
        await page.locator('#entry-tiles-range-choice-own').click();
        // Applied as shown, nothing changes (the fit stays each its own); Esc gives the focus back to the button.
        await page.locator('#entry-tiles-range-apply').click();
        await expect(pop).toBeHidden();
        await expect.poll(acrossOf, { message: 'Rule: Apply with the fields as shown changes nothing (R9). Fix: tilePanel.ts openRange() apply' }).toEqual([[0, 1], [0, 2], [0, 0.5]]);
        await expect(ranges.locator('[data-axis="x"]'), 'the focus is back on the button that opened the field').toBeFocused();
        // A range typed across holds for all tiles (and puts them on one scale again); one past the whole is refused.
        await ranges.locator('[data-axis="x"]').click();
        await page.locator('#entry-tiles-range-min').fill('3');
        await page.locator('#entry-tiles-range-max').fill('4');
        await page.locator('#entry-tiles-range-apply').click();
        await expect(page.locator('#entry-tiles-range-error')).toHaveText(STR.specRangeErrorOutside);
        await apply('0.2', '0.4');
        await expect.poll(acrossOf, { message: 'Rule: a time range typed once holds for every tile. Fix: tilePanel.ts openRange()' }).toEqual([[0.2, 0.4], [0.2, 0.4], [0.2, 0.4]]);
        // Same for all takes a typed range off.
        await ranges.locator('[data-axis="x"]').click();
        await expect(page.locator('#entry-tiles-range-choices-note')).toHaveText(STR.tilesFitTypedNote);
        await page.locator('#entry-tiles-range-choice-together').click();
        await expect.poll(acrossOf).toEqual([[0, 2], [0, 2], [0, 2]]);
        // Applied as the choice wrote the fields, the range stays automatic (not typed).
        await page.locator('#entry-tiles-range-apply').click();
        await expect(pop).toBeHidden();
        await ranges.locator('[data-axis="x"]').click();
        await expect(page.locator('#entry-tiles-range-choices-note'), 'Rule: Apply with the fields a choice wrote changes nothing (R9). Fix: tilePanel.ts openRange() shownText').toHaveText(STR.tilesFitTogetherNote.replace('{s}', '2'));
        await page.keyboard.press('Escape');
        await expect(pop).toBeHidden();

        // Colour, from the colour key: one range a level, and what is typed for one level holds for every tile of it,
        // never for a level that does not compare (R1).
        const keys = page.locator('[data-tiles-key] .entry-tiles-key-item');
        await expect(keys, 'one colour range for each level on screen').toHaveCount(2);
        const uncalibrated = (await drawn())[0].lanes[0].image?.colourName ?? '';
        const own = keys.filter({ hasText: uncalibrated });
        await expect(own).toHaveCount(1);
        const otherBefore = (await drawn())[1].lanes[0].image?.colour;
        // Each level's range is a button of its own: the other level's is reached by the keys and opens its own field.
        const other = keys.filter({ hasNotText: uncalibrated });
        await other.focus();
        await page.keyboard.press('Enter');
        await expect(pop).toBeVisible();
        await expect(pop, 'Rule: each level\'s colour range opens its own field. Fix: tilePanel.ts writeColours (a button a level)').not.toContainText(uncalibrated);
        await page.keyboard.press('Escape');
        await expect(other).toBeFocused();
        await own.click();
        await expect(pop).toBeVisible();
        await expect(page.locator('#entry-tiles-range-popover')).toContainText(uncalibrated);
        await apply('-90', '-30');
        await expect.poll(async () => (await drawn()).map(seen => seen.lanes[0].image?.colour), { message: 'Rule: a colour range typed holds for every tile of its level and for no other level (R1). Fix: tilePanel.ts colourTyped / openRange()' }).toEqual([[-90, -30], otherBefore, [-90, -30]]);

        // Automatic again.
        await keys.filter({ hasText: uncalibrated }).click();
        await page.locator('#entry-tiles-range-auto').click();
        await expect.poll(async () => (await drawn()).map(seen => JSON.stringify(seen.lanes[0].image?.colour))).not.toContain('[-90,-30]');

        // A typed range set aside (from 1.5 s on, its blank end out of order once the 2 s recording is taken out) is
        // drawn as automatic, and a field edited from what is shown applies what is shown (no hidden end is used).
        await ranges.locator('[data-axis="x"]').click();
        await page.locator('#entry-tiles-range-min').fill('1.5');
        await page.locator('#entry-tiles-range-max').fill('');
        await page.locator('#entry-tiles-range-apply').click();
        await expect.poll(acrossOf).toEqual([[1.5, 2], [1.5, 2], [1.5, 2]]);
        await page.locator(`.entry-tile[data-key^="${calibrated}"] [data-tile-caption]`).click();
        await page.keyboard.press('Delete');
        await expect.poll(async () => (await tilesSeen(page)).length).toBe(2);
        await expect.poll(acrossOf, { message: 'Rule: a typed range out of order is not drawn. Fix: tilePanel.ts tileAcross()' }).toEqual([[0, 1], [0, 1]]);
        await ranges.locator('[data-axis="x"]').click();
        await expect(page.locator('#entry-tiles-range-max')).toHaveValue('1');
        await page.locator('#entry-tiles-range-max').fill('0.8');
        await page.locator('#entry-tiles-range-apply').click();
        await expect.poll(acrossOf, { message: 'Rule: an end left as shown is the drawn one, not a typed range set aside. Fix: tilePanel.ts typedDrawn()' }).toEqual([[0, 0.8], [0, 0.8]]);
    } finally {
        await tiles.stop();
        await stopFigures();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a frequency range typed on a low-rate tile\'s own axis, up to its top, holds at that top for every tile (not the screen\'s)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-rates-'));
    const rates = [RATE, FAST];
    const names = rates.map((_, index) => `q_${index + 1}.wav`);
    names.forEach((name, index) => writeFileSync(path.join(root, name), wav(0.1, 700, rates[index], 1, 1)));
    const files: ScannedFile[] = names.map((name, index) => ({ filePath: path.join(root, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: rates[index] } } }));
    await openEntry(page, files, { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession });
    try {
        await page.locator('[data-action="entry-view-tiles"]').click();
        await expect.poll(async () => (await tilesSeen(page)).length === 2 && (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);
        const upOf = async (): Promise<unknown[]> => (await tilesSeen(page)).map(tile => tile.seen?.lanes[0].range.y);
        await expect.poll(upOf).toEqual([[0, FAST / 2], [0, FAST / 2]]);
        // The row's first tile is the 8 kHz one: its own picture ends at 4000 Hz.
        const first = page.locator('.entry-tile').first().locator('canvas[data-figure]');
        const box = (await first.boundingBox())!;
        await first.dblclick({ position: { x: 20, y: box.height / 2 } });
        await page.locator('[id$="-range-min"]:visible').fill('500');
        await page.locator('[id$="-range-max"]:visible').fill(String(RATE / 2));
        await page.locator('[id$="-range-apply"]:visible').click();
        await expect.poll(upOf, { message: 'Rule: an end a tile\'s own axis holds at its picture\'s top is that top, for every tile (R4). Fix: tilePanel.ts onAxisDouble → openRange()' }).toEqual([[500, RATE / 2], [500, RATE / 2]]);
        // Min only, Max left as shown (the screen's top, past this tile's own): the top stays the screen's.
        await first.dblclick({ position: { x: 20, y: box.height / 2 } });
        await expect(page.locator('#entry-tiles-range-popover'), 'Rule: a tile\'s frequency axis opens the screen\'s field. Fix: tilePanel.ts onAxisDouble').toBeVisible();
        await page.locator('#entry-tiles-range-auto').click();
        await expect.poll(upOf).toEqual([[0, FAST / 2], [0, FAST / 2]]);
        await first.dblclick({ position: { x: 20, y: box.height / 2 } });
        await expect(page.locator('#entry-tiles-range-max')).toHaveValue(String(FAST / 2));
        await page.locator('#entry-tiles-range-min').fill('500');
        await page.locator('#entry-tiles-range-apply').click();
        await expect.poll(upOf, { message: 'Rule: an end left as shown keeps what it was. Fix: tilePanel.ts openRange() asShown' }).toEqual([[500, FAST / 2], [500, FAST / 2]]);
    } finally {
        await tiles.stop();
        await stopFigures();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a tile plays only the time shown; a filled slot plays from its own button, the picked tile staying and nothing following', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-span-'));
    const lengths = [1, 2, 0.5];
    const names = lengths.map((_, index) => `s_${index + 1}.wav`);
    names.forEach((name, index) => writeFileSync(path.join(root, name), wav(0.05 * (index + 1), 500 + 200 * index, RATE, 1, lengths[index])));
    const files: ScannedFile[] = names.map((name, index) => ({ filePath: path.join(root, name), result: { ok: true, input: { channels: [{}], durationS: lengths[index], fs: RATE } } }));
    await openEntry(page, files, { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const address = (file: string): string => `data:audio/wav;base64,${readFileSync(file).toString('base64')}`;
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, audio: address });
    const sound = page.locator('audio[data-tiles-sound]');
    const source = (): Promise<string> => sound.evaluate(element => element.getAttribute('src') ?? '');
    const end = (): Promise<void> => sound.evaluate(element => { element.dispatchEvent(new Event('ended')); });
    const playingTiles = page.locator('.entry-tile.is-playing');
    const pickedNow = (): Promise<string | null> => page.locator('.entry-tile.is-picked').getAttribute('data-key');
    const slots = page.locator('[data-tiles-slots]');
    const tileOf = (index: number) => page.locator(`.entry-tile[data-key^="${files[index].filePath}"]`);
    const announced = (): Promise<string> => page.locator('#a11y-announce').evaluate(element => element.textContent ?? '');
    try {
        await page.locator('[data-action="entry-view-tiles"]').click();
        await expect.poll(async () => (await tilesSeen(page)).length === 3 && (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);
        await expect(slots, 'no slot filled: no slot buttons').toBeHidden();

        // The first recording in the base slot: its button shows above the tiles.
        await tileOf(0).locator('[data-tile-caption]').click();
        await page.keyboard.press('0');
        await expect(slots).toBeVisible();
        const base = slots.locator('[data-action="entry-tiles-slot"][data-slot="0"]');
        await expect(base).toHaveText(new RegExp(`^▶ ${STR.entryBase} `));

        // Another tile picked, the base slot's button plays the base: the picked tile stays, and nothing follows it.
        await tileOf(1).locator('[data-tile-caption]').click();
        const picked = await pickedNow();
        await base.click();
        await expect(playingTiles, 'Rule: a filled slot\'s button plays that slot\'s recording. Fix: tilePanel.ts onClick (entry-tiles-slot)').toHaveCount(1);
        await expect(playingTiles).toHaveAttribute('data-key', new RegExp(`^${files[0].filePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
        expect(await source(), 'no time typed: the whole recording').toBe(address(files[0].filePath));
        await expect(base).toHaveText(new RegExp('^■ '));
        expect(await pickedNow(), 'Rule: playing a slot leaves the picked tile where it was. Fix: tilePanel.ts startSound(slot)').toBe(picked);
        await end();
        await expect(playingTiles, 'Rule: a slot played by its button is listened to alone. Fix: tilePanel.ts finished()').toHaveCount(0);
        expect(await pickedNow()).toBe(picked);
        await expect(base).toHaveText(new RegExp('^▶ '));
        // From the keys: Enter plays it, the button keeps the focus, and Enter again stops it.
        await base.focus();
        await page.keyboard.press('Enter');
        await expect(base).toHaveText(new RegExp('^■ '));
        await expect(base, 'Rule: a slot button pressed from the keys keeps the focus while what plays changes. Fix: tilePanel.ts writeSlots()').toBeFocused();
        await page.keyboard.press('Enter');
        await expect(playingTiles).toHaveCount(0);
        await expect(base).toHaveText(new RegExp('^▶ '));

        // A time range typed for all: ▶ plays only that time (the address says where to start and stop).
        await page.locator('[data-tiles-ranges] [data-axis="x"]').click();
        await page.locator('#entry-tiles-range-min').fill('1.2');
        await page.locator('#entry-tiles-range-max').fill('1.8');
        await page.locator('#entry-tiles-range-apply').click();
        await expect(page.locator('#entry-tiles-range-popover')).toBeHidden();
        await page.locator('[data-entry-tiles]').focus();
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveCount(1);
        expect(await source(), 'Rule: a tile plays only the time shown. Fix: tilePanel.ts begin() / shownSpan()').toBe(`${address(files[1].filePath)}#t=1.2,1.8`);
        // Another time typed while it plays: the sound of the old time stops.
        await page.locator('[data-tiles-ranges] [data-axis="x"]').click();
        await page.locator('#entry-tiles-range-min').fill('1.1');
        await page.locator('#entry-tiles-range-apply').click();
        await expect(playingTiles, 'Rule: the time shown changed while playing stops the sound of the old time. Fix: tilePanel.ts draw() (spanSaid)').toHaveCount(0);
        expect(await source()).toBe('');
        await page.locator('[data-entry-tiles]').focus();
        await page.keyboard.press('Space');
        expect(await source()).toBe(`${address(files[1].filePath)}#t=1.1,1.8`);
        // (This page's sound never plays: where it pauses is said to it.)
        const pauseAt = (seconds: number): Promise<void> => sound.evaluate((element, at) => {
            Object.defineProperty(element, 'currentTime', { configurable: true, get: () => at });
            element.dispatchEvent(new Event('pause'));
            delete (element as { currentTime?: number }).currentTime;
        }, seconds);
        // Paused before the end of the time shown (the system's media keys): it stops.
        await pauseAt(1.4);
        await expect(playingTiles, 'Rule: a sound paused from outside stops (the tile no longer says it plays). Fix: tilePanel.ts audio() pause').toHaveCount(0);
        // Paused at the end of the time shown: that is its end, and the next tile follows; the next one (0.5 s) has
        // no sound in the time shown and is passed over without being picked; none follows it, so nothing plays and
        // the pick stays.
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveCount(1);
        const playedFrom = await pickedNow();
        await pauseAt(1.8);
        await expect(playingTiles).toHaveCount(0);
        expect(await pickedNow(), 'Rule: 「続けて再生する」 passes over a tile with no sound in the time shown without picking it. Fix: tilePanel.ts playNext()').toBe(playedFrom);
        expect(await announced()).not.toContain(STR.tilesNothingShown.replace('{name}', '').trim());

        // The base slot (a 1 s recording) under that time: it says it has no sound there.
        await base.click();
        await expect(playingTiles).toHaveCount(0);
        await expect.poll(announced).toContain(STR.tilesNothingShown.replace('{name}', '').trim());

        // A recording that ends before the time shown begins plays nothing, and says why.
        await page.locator('#a11y-announce').evaluate(element => { element.textContent = ''; });
        await tileOf(0).locator('[data-tile-caption]').click();
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveCount(0);
        await expect.poll(announced, { message: 'Rule: a tile with no sound in the time shown says so. Fix: tilePanel.ts startSound()' }).toContain(STR.tilesNothingShown.replace('{name}', '').trim());
        expect(await source()).toBe('');
    } finally {
        await tiles.stop();
        await stopFigures();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a double click on a tile\'s picture shows it larger with the base beside it, on the tiles\' ranges; ← → follow the pick; Esc closes', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-large-'));
    const names = ['l_1.wav', 'l_2.wav', 'l_3.wav'];
    names.forEach((name, index) => writeFileSync(path.join(root, name), wav(0.05 * (index + 1), 500 + 200 * index, RATE, 1, 1)));
    const files: ScannedFile[] = names.map(name => ({ filePath: path.join(root, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession });
    const large = page.locator('[data-tiles-large]');
    const tileOf = (index: number) => page.locator(`.entry-tile[data-key^="${files[index].filePath}"]`);
    const partSeen = (part: string): Promise<Seen | null> => page.locator(`[data-tiles-large] [data-large-part="${part}"] canvas[data-figure]`).evaluate(canvas => ((canvas as HTMLCanvasElement & { __figureInspect?: () => unknown }).__figureInspect?.() ?? null) as Seen | null).catch(() => null);
    try {
        await page.locator('[data-action="entry-view-tiles"]').click();
        await expect.poll(async () => (await tilesSeen(page)).length === 3 && (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);
        await expect(large).toBeHidden();
        const picture = tileOf(1).locator('canvas[data-figure]');
        const box = (await picture.boundingBox())!;
        // No base yet: the larger view says how to put one beside.
        await picture.dblclick({ position: { x: box.width - 20, y: box.height / 2 } });
        await expect(large.locator('[data-large-note]:not([hidden])')).toHaveText(STR.tilesLargeNoBase);
        await page.keyboard.press('Escape');
        await expect(large).toBeHidden();
        // The first recording in the base slot.
        await tileOf(0).locator('[data-tile-caption]').click();
        await page.keyboard.press('0');

        // A double click on the second tile's picture (right of its frequency axis): it is picked, and seen larger
        // with the base beside it, both over the tiles' frequency and colour ranges.
        await picture.dblclick({ position: { x: box.width - 20, y: box.height / 2 } });
        await expect(large, 'Rule: a double click on a tile\'s picture opens the larger view. Fix: tilePanel.ts onAxisDouble() → openLarge()').toBeVisible();
        await expect(tileOf(1)).toHaveClass(/is-picked/);
        await expect.poll(async () => !!(await partSeen('picked')) && !!(await partSeen('base')), { timeout: 60_000 }).toBe(true);
        await expect(large.locator('[data-large-part="base"] .entry-tiles-large-caption')).toHaveText(STR.tilesLargeBase.replace('{name}', '').trim() + ' l_1.wav');
        const tileSeen = (await tilesSeen(page)).find(tile => tile.key.startsWith(files[1].filePath))!.seen!;
        await expect.poll(async () => (await partSeen('picked'))?.lanes[0]?.range.y, { message: 'Rule: the larger view is drawn over the tiles\' frequency range. Fix: tilePanel.ts drawLarge()' }).toEqual(tileSeen.lanes[0].range.y);
        await expect.poll(async () => (await partSeen('base'))?.lanes[0]?.image?.colour, { message: 'Rule: the larger view and the tiles share one colour range. Fix: tilePanel.ts drawLarge() scaleWith' }).toEqual(tileSeen.lanes[0].image?.colour);

        // Its axes open the tiles' range fields (for all tiles), not a Figure's own.
        const big = large.locator('[data-large-part="picked"] canvas[data-figure]');
        const bigBox = (await big.boundingBox())!;
        await big.dblclick({ position: { x: 20, y: 60 } });
        await expect(page.locator('#entry-tiles-range-popover'), 'Rule: the larger view\'s frequency axis opens the tiles\' range field. Fix: tilePanel.ts onLargeDouble()').toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#entry-tiles-range-popover')).toBeHidden();
        await big.dblclick({ position: { x: bigBox.width / 2, y: bigBox.height - 10 } });
        await expect(page.locator('#entry-tiles-range-choice-together'), 'Rule: the larger view\'s time axis opens the tiles\' time field (with the time fit). Fix: tilePanel.ts onLargeDouble()').toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#entry-tiles-range-popover')).toBeHidden();
        await expect(large, 'Esc closes the range field first').toBeVisible();

        // → picks the next tile: the larger view follows it, the base stays beside it (the keys stayed with the
        // tiles after the presses in the larger view).
        await page.keyboard.press('ArrowRight');
        await expect(tileOf(2)).toHaveClass(/is-picked/);
        await expect(large.locator('[data-large-part="picked"] .entry-tiles-large-caption')).toHaveText('l_3.wav');
        // ← twice: the base's own tile; the larger view says it is the base.
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('ArrowLeft');
        await expect(large.locator('[data-large-note]:not([hidden])')).toHaveText(STR.tilesLargeIsBase);

        // In a narrow room (a side panel) the two lie one over the other, each inside the view.
        await large.evaluate(element => { element.style.width = '400px'; });
        await page.keyboard.press('ArrowRight');
        await expect(large.locator('[data-tiles-large-figures]')).toHaveClass(/is-stacked/);
        const room = (await large.boundingBox())!;
        for (const part of await large.locator('canvas[data-figure]').evaluateAll(found => found.map(canvas => canvas.getBoundingClientRect().right))) {
            expect(part, 'Rule: the larger view\'s pictures stay inside a narrow room. Fix: tilePanel.ts drawLarge() (is-stacked)').toBeLessThanOrEqual(room.x + room.width + 0.5);
        }
        await large.evaluate(element => { element.style.width = ''; });

        // Esc closes it.
        await page.keyboard.press('Escape');
        await expect(large, 'Rule: Esc closes the larger view. Fix: entryRuntime.ts (closeTileLarge) → tilePanel.closeLarge()').toBeHidden();
        // × closes it too.
        await picture.dblclick({ position: { x: box.width - 20, y: box.height / 2 } });
        await expect(large).toBeVisible();
        await large.locator('[data-action="entry-tiles-large-close"]').click();
        await expect(large).toBeHidden();
    } finally {
        await tiles.stop();
        await stopFigures();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a base of its own level, off the tiles, has its colour range in the key while seen larger, and the key opens it', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-large-level-'));
    const names = ['m_1.wav', 'm_2.wav'];
    names.forEach((name, index) => writeFileSync(path.join(root, name), wav(0.05 * (index + 1), 500 + 200 * index, RATE, 1, 1)));
    const files: ScannedFile[] = names.map(name => ({ filePath: path.join(root, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    // The first recording is calibrated (Pa): its level is not the other's (dBFS).
    const calibrated = files[0].filePath;
    const profile = { schemaVersion: 1, channels: [{ channelIndex: 0, expectedLabel: 'ch0', status: 'calibrated', source: 'manual', factor: 2, unit: 'Pa', referenceValue: 2e-5 }] };
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, calibration: file => (file === calibrated ? profile : undefined) });
    const large = page.locator('[data-tiles-large]');
    const keys = page.locator('[data-tiles-key] .entry-tiles-key-item');
    const pop = page.locator('#entry-tiles-range-popover');
    const baseSeen = (): Promise<Seen | null> => page.locator('[data-tiles-large] [data-large-part="base"] canvas[data-figure]').evaluate(canvas => ((canvas as HTMLCanvasElement & { __figureInspect?: () => unknown }).__figureInspect?.() ?? null) as Seen | null).catch(() => null);
    try {
        await page.locator('[data-action="entry-view-tiles"]').click();
        await expect.poll(async () => (await tilesSeen(page)).length === 2 && (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);
        // The calibrated recording in the base slot, then taken off the tiles: the other is the only tile.
        await page.locator(`.entry-tile[data-key^="${calibrated}"] [data-tile-caption]`).click();
        await page.keyboard.press('0');
        await page.keyboard.press('Delete');
        await expect.poll(async () => (await tilesSeen(page)).length).toBe(1);
        await expect(keys).toHaveCount(1);
        const picture = page.locator('.entry-tile').first().locator('canvas[data-figure]');
        const box = (await picture.boundingBox())!;
        await picture.dblclick({ position: { x: box.width - 20, y: box.height / 2 } });
        await expect(large).toBeVisible();
        await expect.poll(async () => (await baseSeen())?.lanes[0]?.image?.colourName ?? '', { timeout: 60_000 }).not.toBe('');
        const baseName = (await baseSeen())!.lanes[0].image!.colourName;
        await expect(keys, 'the base\'s level has its own colour range in the key').toHaveCount(2);
        await keys.filter({ hasText: baseName }).click();
        await expect(pop, 'Rule: the colour range of a level only the larger view draws opens its field. Fix: tilePanel.ts drawnRanges() reads the larger view too').toBeVisible();
        await expect(pop).toContainText(baseName);
        await page.locator('#entry-tiles-range-min').fill('-60');
        await page.locator('#entry-tiles-range-max').fill('20');
        await page.locator('#entry-tiles-range-apply').click();
        await expect.poll(async () => (await baseSeen())?.lanes[0]?.image?.colour).toEqual([-60, 20]);
    } finally {
        await tiles.stop();
        await stopFigures();
        rmSync(root, { recursive: true, force: true });
    }
});

test('the tiles\' pictures are kept on disk; the line says how many are left and Make the rest makes them, the screen\'s first', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1000, height: 700 });
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-make-'));
    const storage = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-store-'));
    const names = Array.from({ length: 24 }, (_, index) => `k_${String(index + 1).padStart(2, '0')}.wav`);
    names.forEach((name, index) => writeFileSync(path.join(root, name), wav(0.02 * (index + 1), 300 + 40 * index, RATE, 1, 0.5)));
    const files: ScannedFile[] = names.map(name => ({ filePath: path.join(root, name), result: { ok: true, input: { channels: [{}], durationS: 0.5, fs: RATE } } }));
    await openEntry(page, files, { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, folder: root, storage, noStore: STR.tilesNoStore });
    const line = page.locator('[data-tiles-make]');
    const state = line.locator('[data-tiles-make-state]');
    const make = line.locator('[data-action="entry-tiles-make"]');
    try {
        await expect(line, 'the line is the tiles\': hidden with the table').toBeHidden();
        // Large tiles: only some of the 24 are on screen, and only those are made by being shown.
        await page.locator('[data-action="entry-view-tiles"]').click();
        await page.locator('[data-action="entry-tiles-size"][data-size="large"]').click();
        await expect(line).toBeVisible();
        await expect.poll(async () => { const seen = await tilesSeen(page); return seen.length > 0 && seen.every(tile => tile.seen && !tile.seen.waiting && !tile.note); }, { timeout: 120_000 }).toBe(true);
        const onScreen = (await tilesSeen(page)).length;
        expect(onScreen).toBeLessThan(names.length);
        // Counted afresh (the table and back): the tiles drawn are kept (with any drawn before the size changed), the
        // rest are to be made.
        await page.locator('[data-action="entry-view-table"]').click();
        await page.locator('[data-action="entry-view-tiles"]').click();
        const counted = new RegExp(`^${fillTemplate(STR.tilesMakeToMake, { kept: '(\\d+)', total: names.length, todo: '(\\d+)' })}$`, 'u');
        await expect(state, 'Rule: the tiles shown are kept on disk, and the line counts the rest. Fix: tileHost.ts storePath / tileMaking.ts count()').toHaveText(counted, { timeout: 30_000 });
        const [, kept, todo] = counted.exec((await state.textContent()) ?? '')!.map(Number);
        expect(kept, 'every tile drawn is kept on disk').toBeGreaterThanOrEqual(onScreen);
        expect(kept + todo).toBe(names.length);
        expect(todo).toBeGreaterThan(0);
        await expect(make).toBeVisible();
        await make.click();
        await expect(state, 'Rule: Make the rest makes every tile\'s picture and then says so. Fix: tile_builds.py / tileMaking.ts follow()').toHaveText(
            fillTemplate(STR.tilesMakeCurrent, { n: names.length }), { timeout: 180_000 });
        await expect(make).toBeHidden();
        await expect(line.locator('[data-action="entry-tiles-make-stop"]')).toBeHidden();
    } finally {
        await tiles.stop();
        await stopFigures();
        rmSync(root, { recursive: true, force: true });
        rmSync(storage, { recursive: true, force: true });
    }
});

test('another list (a Clear, another folder) lets go of the tiles\' pictures and requests on their way: the tiles ask afresh (#993)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const files: ScannedFile[] = NAMES.map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    // No answer comes (as in the Web version, where a list cleared drops the replies to it).
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, held: () => true });
    const posted = (): Promise<number> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string }> }).__uiSmokePostedMessages.filter(message => message.type === 'tile').length);
    try {
        await page.locator('[data-action="entry-view-tiles"]').click();
        await expect.poll(posted, { message: 'four on their way at a time' }).toBe(4);
        // The pictures on their way: the ranges and the key keep their place, saying "…" (#1039).
        const waitingRanges = page.locator('[data-tiles-ranges] [data-axis]');
        await expect(waitingRanges).toHaveText([STR.tileWaiting, STR.tileWaiting]);
        await expect(waitingRanges.first()).toBeDisabled();
        await expect(page.locator('[data-tiles-key] [data-tiles-key-waiting]')).toBeVisible();
        // The list cleared, then what the pictures are made from changes: the tiles ask again, not behind the four.
        await page.evaluate(() => window.postMessage({ type: 'directory-selection', rootPath: '/sources', rootLabel: '', filePaths: [] }, '*'));
        await page.evaluate(() => window.postMessage({ type: 'reanalyze-start', count: 0 }, '*'));
        await expect.poll(posted, { message: 'Rule: another list drops the requests on their way, whose replies may never come. Fix: tilePanel.ts forget()' }).toBe(8);
    } finally {
        await tiles.stop();
        await stopFigures();
    }
});

test('a picture refused for good over a memory budget is asked again when the tracks change (the budget counts them) (#993)', async ({ page }) => {
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const files: ScannedFile[] = NAMES.map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en' });
    type Asked = { type: string; requestId: string; file: string };
    const asked = (): Promise<Asked[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Asked[] }).__uiSmokePostedMessages.filter(message => message.type === 'tile'));
    await page.locator('[data-action="entry-view-tiles"]').click();
    await expect.poll(async () => (await asked()).length).toBeGreaterThanOrEqual(1);
    const first = (await asked())[0];
    // The host says no picture on screen fits the memory left, for good (each refusal frees a place for the next tile).
    const replied = new Set<string>();
    await expect.poll(async () => {
        const fresh = (await asked()).filter(message => !replied.has(message.requestId));
        for (const message of fresh) {
            replied.add(message.requestId);
            await page.evaluate(reply => window.postMessage(reply, '*'), { type: 'tile-result', requestId: message.requestId, error: 'Loading exceeds browser estimated memory budget; remove another track', lasting: true });
        }
        return fresh.length;
    }, { message: 'every tile on screen asked once and refused' }).toBe(0);
    await expect(page.locator('.entry-tile').first().locator('[data-tile-note]:not([hidden])')).toContainText('memory budget');
    expect((await asked()).filter(message => message.file === first.file).length, 'a picture refused for good is not asked again by itself').toBe(1);
    // A track taken off: the memory may be there now, and the tile asks again.
    await page.evaluate(() => window.postMessage({ type: 'analysis-update', results: [] }, '*'));
    await expect.poll(async () => (await asked()).filter(message => message.file === first.file).length,
        { message: 'Rule: a picture refused over a budget is asked again when the tracks change. Fix: tilePanel.ts tracksChanged()' }).toBe(2);
    // The tracks change again while that ask is on its way: its refusal was judged on the memory before, so it is not
    // kept for good and the tile asks once more after the usual pause (the other tiles' asks answered as they come).
    await page.evaluate(() => window.postMessage({ type: 'analysis-update', results: [] }, '*'));
    await expect.poll(async () => {
        for (const message of (await asked()).filter(on => !replied.has(on.requestId))) {
            replied.add(message.requestId);
            await page.evaluate(reply => window.postMessage(reply, '*'), { type: 'tile-result', requestId: message.requestId, error: 'Loading exceeds browser estimated memory budget; remove another track', lasting: true });
        }
        return (await asked()).filter(message => message.file === first.file).length;
    }, { message: 'Rule: a refusal judged before the tracks changed is not kept for good. Fix: tilePanel.ts tracksTurn', timeout: 20_000 }).toBe(3);
});
