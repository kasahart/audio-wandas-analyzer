import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, settled, test, type Page } from './canvasAudit';
import { backendRequired, openEntry, pickCsv, type ScannedFile } from './entryHelpers';
import { bridgeComparison, bridgeTiles, RealBackend } from './realBackend';
import { fillTemplate, getStrings } from '../../shared/i18n/strings';
import { SESSION_VERSION } from '../../webview/runtime/entry/entrySession';
import { useVscodeTheme, VSCODE_THEMES, wordsOn, type ThemeKind } from './vscodeThemes';
import { pressInMenu, showView, viewSwitch } from './viewSwitch';

/**
 * The tile view of the folder table (runtime/tiles/tilePanel.ts), through the REAL backend and the extension's own tile
 * host (extension/tileHost.ts): [Table | Tiles] shows the table's rows as small spectrograms in the table's order;
 * only the tiles on screen are asked for and drawn (by the figure service), all on one colour range; a tile picked
 * is the table's picked row; a tile scrolled away gives its canvas up; Table gives the table back.
 */
const STR = getStrings('en');
/**
 * The folder's session these tests open with: the table's own small pictures off (rowThumbs.spec.ts tests those), so
 * every picture asked for here is one the tile view asked for.
 */
const TABLE_READS_NOTHING = { version: SESSION_VERSION, pictures: false };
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

interface Seen { waiting: boolean; failure: string | null; lanes: Array<{ yLog: boolean; range: { x: [number, number]; y: [number, number] }; image?: { colour: [number, number]; colourName: string } }> }
/** The tiles' recordings as they lie, line after line from the left (the page's elements are in the order they came on screen). */
const keysAsTheyLie = (page: Page): Promise<string[]> => page.locator('.entry-tile').evaluateAll(tiles => (tiles as HTMLElement[])
    .sort((a, b) => a.offsetTop - b.offsetTop || a.offsetLeft - b.offsetLeft).map(tile => tile.dataset.key ?? ''));
const tilesSeen = (page: Page): Promise<Array<{ key: string; seen: Seen | null; note: string }>> => page.locator('.entry-tile').evaluateAll(tiles => tiles.map(tile => {
    const canvas = tile.querySelector<HTMLCanvasElement & { __figureInspect?: () => unknown }>('canvas[data-figure]');
    return { key: (tile as HTMLElement).dataset.key ?? '', seen: (canvas?.__figureInspect?.() ?? null) as Seen | null, note: tile.querySelector('[data-tile-note]:not([hidden])')?.textContent ?? '' };
}));

test('Tiles shows the rows on screen as spectrograms on one colour range; a pick is the table\'s; Table gives the table back', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const files: ScannedFile[] = NAMES.map((name, index) => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: index === COUNT - 1 ? [{}, {}] : [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession });
    const tableButton = viewSwitch(page, 'table');
    const tilesButton = viewSwitch(page, 'tiles');
    const box = page.locator('[data-entry-tiles]');
    try {
        // The table first; nothing is asked of a recording until Tiles is pressed.
        await expect(tableButton).toHaveAttribute('aria-checked', 'true');
        await expect(box).toBeHidden();
        expect(tiles.asked, 'Rule: with its pictures off the table reads no recording. Fix: tilePanel.ts asks only while the tile view is open, or for the rows the table\'s pictures want').toEqual([]);

        await pressInMenu(tilesButton);
        await expect(tilesButton).toHaveAttribute('aria-checked', 'true');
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
        const keysOf = (): Promise<string[]> => keysAsTheyLie(page);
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

        // The picked tile has the table's row tools under it, × first; 0 puts it in the base slot, and its caption says so
        // without the picture being drawn anew.
        await expect(third.locator('[data-tile-tools] button:not(.role-cell)')).toHaveCount(5);
        await expect(third.locator('[data-tile-tools] .role-cell')).toHaveCount(5);
        // (Every tile has its cells, ＋ or × and ▶; the memo and taking it out are the picked one's.)
        for (const action of ['entry-row-track', 'entry-row-play']) await expect(page.locator(`.entry-tile:not(.is-picked) [data-tile-tools] [data-action="${action}"]`).first()).toBeVisible();
        await expect(page.locator('.entry-tile:not(.is-picked) [data-tile-tools] button:visible:is([data-action="entry-row-memo"], [data-action="entry-row-exclude"])')).toHaveCount(0);
        // Tab goes from the tiles' list to the picked tile's tools: no picture is a stop on the way, and a press on a
        // picture leaves the keyboard with the list (not with that picture's canvas, from where Tab would pass by the
        // tools of a tile picked before it).
        expect(await page.evaluate(() => document.activeElement?.hasAttribute('data-entry-tiles')), 'Rule: a press on a tile\'s picture leaves the focus on the tiles\' list. Fix: tilePanel.ts onPress()').toBe(true);
        await page.keyboard.press('ArrowLeft');
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => document.activeElement?.closest('.entry-tile')?.getAttribute('data-key')), 'Rule: Tab from the tiles\' list reaches the picked tile\'s tools. Fix: tilePanel.ts onPress()').toBe(order[1]);
        await third.click({ position: { x: 90, y: 50 } });
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => document.activeElement?.getAttribute('data-action')), 'Rule: a tile\'s picture is no Tab stop (FigureOptions.keys false). Fix: figure.ts canvas.tabIndex').toBe('entry-row-track');
        await third.click({ position: { x: 90, y: 50 } });
        await third.locator('canvas[data-figure]').evaluate(canvas => { (canvas as HTMLCanvasElement & { kept?: boolean }).kept = true; });
        await page.keyboard.press('0');
        await expect(third.locator('.role-cell.is-on.slot-0')).toHaveText('0');
        expect(await third.locator('canvas[data-figure]').evaluate(canvas => (canvas as HTMLCanvasElement & { kept?: boolean }).kept), 'Rule: a tile whose words change keeps its picture. Fix: tilePanel.ts place()').toBe(true);
        // ✎ opens the memo at the tile; what is written marks the tile.
        await third.locator('[data-action="entry-row-memo"]').click();
        const memo = page.locator('[data-entry-memo-text]');
        await expect(memo).toBeVisible();
        await memo.fill('rattle');
        await page.locator('[data-action="entry-memo-close"]').click();
        await expect(third.locator('.entry-tile-memo')).toHaveAttribute('title', 'rattle');
        await page.keyboard.press('0');
        await expect(third.locator('.role-cell.is-on.slot-0'), 'Rule: the base stays when its own 0 is pressed again (docs/design-spec.md D11). Fix: entryCompared.ts put()').toHaveCount(1);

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
        await pressInMenu(tableButton);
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

test('the tiles fill the width of their area at any width; dragged, they are stretched and asked for again once it rests; the distribution stands beside them when asked for', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1400, height: 900 });
    const files: ScannedFile[] = NAMES.slice(0, 12).map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession });
    const drawn = async (): Promise<boolean> => { const seen = await tilesSeen(page); return seen.length > 0 && seen.every(tile => tile.seen && !tile.seen.waiting && !tile.note); };
    const room = () => page.evaluate(() => {
        const inner = document.querySelector<HTMLElement>('[data-entry-tiles-inner]')!.getBoundingClientRect();
        const pictures = [...document.querySelectorAll<HTMLElement>('.entry-tile')].map(tile => tile.getBoundingClientRect());
        const first = pictures.filter(tile => tile.top === pictures[0].top);
        return { inner: inner.width, empty: inner.right - Math.max(...first.map(tile => tile.right)), columns: first.length };
    });
    // The pictures' own size, as the figure service was last asked to draw them; and how many were asked for.
    const widths = (): Promise<number[]> => page.locator('.entry-tile canvas[data-figure]').evaluateAll(canvases => [...new Set(canvases.map(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => { lanes: Array<{ frame: { width: number } }> } }).__figureInspect().lanes[0]?.frame.width ?? 0))]);
    const asked = (): Promise<number> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string }> }).__uiSmokePostedMessages.filter(message => message.type === 'figure-request').length);
    const hint = 'Rule: docs/display-rules.md R10: the tiles share the width of their area, and are drawn anew at a size only once it rests. Fix: tileLayout.ts tileLayout(), stretch()';
    const side = page.locator('.entry-side'), beside = page.locator('[data-action="entry-dist-beside"]');
    try {
        await showView(page, 'tiles');
        await expect.poll(drawn, { timeout: 120_000 }).toBe(true);
        await expect(side, 'Rule: the tiles have the whole width: the distribution has an arrangement of its own. Fix: distributionStyles.ts .is-dist-beside').toBeHidden();
        const wide = await room();
        expect(wide.inner).toBeGreaterThan(1300);
        expect(wide.columns).toBe(4);
        expect(wide.empty, hint).toBeLessThan(wide.columns);
        // Dragged narrower a few pixels at a time: at each width the tiles fill the room, and no picture is asked for on the way.
        const before = await asked();
        await page.evaluate(async () => {
            const box = document.querySelector<HTMLElement>('[data-entry-tiles]')!;
            box.style.flex = 'none';
            for (let at = 0; at < 24; at++) { box.style.width = `${1390 - 5 * at}px`; await new Promise(resolve => requestAnimationFrame(resolve)); }
        });
        expect((await room()).empty, hint).toBeLessThan(4);
        const onTheWay = await asked() - before;
        await expect.poll(widths, { message: hint }).toEqual([Math.floor(((await room()).inner - 56 + 8) / 4) - 8]);
        await expect.poll(drawn, { timeout: 60_000 }).toBe(true);
        const shown = await page.locator('.entry-tile').count();
        expect(await asked() - before, `${hint}: 24 widths, ${shown} tiles, ${onTheWay} asked on the way`).toBeLessThanOrEqual(2 * shown);
        expect(await page.locator('.entry-tile-figure').evaluateAll(hosts => hosts.map(host => (host as HTMLElement).style.transform).filter(Boolean)), 'drawn at its own size, no picture is stretched').toEqual([]);
        await page.evaluate(() => { document.querySelector<HTMLElement>('[data-entry-tiles]')!.removeAttribute('style'); });

        // The distribution beside them, asked for in the row of conditions; the tiles fill what is left.
        await pressInMenu(beside);
        await expect(side).toBeVisible();
        await expect.poll(async () => (await room()).inner).toBeLessThan(1000);
        expect((await room()).empty, hint).toBeLessThan((await room()).columns);
        await pressInMenu(beside);
        await expect(side).toBeHidden();
    } finally {
        await tiles.stop();
        await stopFigures();
    }
});

test('while pictures come one by one, and as the tiles are scrolled, all tiles are on one colour range, drawn again a few times only', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const files: ScannedFile[] = NAMES.map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession });
    const hint = 'Rule: docs/display-rules.md R9: one colour range for the folder\'s pictures, taken anew when the screen\'s are all in, not with each. Fix: src/webview/runtime/common/sharedScale.ts';
    // The colour ranges on screen, in one reading: null while a tile there is not drawn yet. `end`: of the list's end, else of its start.
    const colours = async (end: boolean): Promise<string[] | null> => {
        const seen = await tilesSeen(page), there = seen.some(tile => tile.key.includes(end ? 'fan_060' : 'fan_001'));
        return there && seen.every(tile => tile.seen && !tile.seen.waiting && !tile.note && tile.seen.lanes[0]?.image) ? [...new Set(seen.map(tile => JSON.stringify(tile.seen?.lanes[0].image?.colour)))] : null;
    };
    const settled = async (end = false): Promise<string[]> => {
        await expect.poll(() => colours(end), { timeout: 120_000 }).not.toBeNull();
        return await colours(end) ?? [];
    };
    const asked = (): Promise<number> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string }> }).__uiSmokePostedMessages.filter(message => message.type === 'figure-request').length);
    const box = page.locator('[data-entry-tiles]');
    try {
        await showView(page, 'tiles');
        const quietAlone = await settled();
        const shown = await page.locator('.entry-tile').count();
        expect(quietAlone, hint).toHaveLength(1);
        // Each tile's own picture, and again at the 4th, the 16th and the last to come, at most.
        expect(await asked(), `${hint}: ${shown} tiles`).toBeLessThanOrEqual(5 * shown);
        // To the end and back: the louder recordings raise the range's top for all, and it stays when they are out of sight.
        await box.evaluate(element => { element.scrollTop = element.scrollHeight; });
        const all = await settled(true);
        expect(all, hint).toHaveLength(1);
        expect(JSON.parse(all[0])[1]).toBeGreaterThan(JSON.parse(quietAlone[0])[1]);
        await box.evaluate(element => { element.scrollTop = 0; });
        await expect.poll(() => colours(false), { timeout: 60_000, message: hint }).toEqual(all);
    } finally {
        await tiles.stop();
        await stopFigures();
    }
});

test('Tiles by group lie in rows of their own under the group\'s name; S and L change the tiles\' size; ↓ goes to the tile under', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 1120 });
    // Recordings of three lines (5, 2 and 4 of them), listed in another order than by line: a CSV names each one's line.
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-groups-'));
    const lines = ['line_a', 'line_b', 'line_c', 'line_a', 'line_a', 'line_c', 'line_b', 'line_a', 'line_c', 'line_c', 'line_a'];
    const count: Record<string, number> = {};
    const names = lines.map((line, index) => { count[line] = (count[line] ?? 0) + 1; return `${String(index + 1).padStart(2, '0')}_${line.slice(-1)}_${count[line]}.wav`; });
    // The first recording has two channels: two rows of the table, one tile.
    names.forEach((name, index) => writeFileSync(path.join(root, name), wav(0.02 * (index + 1), 400 + 100 * index, RATE, index === 0 ? 2 : 1)));
    const files: ScannedFile[] = names.map((name, index) => ({ filePath: path.join(root, name), result: { ok: true, input: { channels: index === 0 ? [{}, {}] : [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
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
        await showView(page, 'tiles');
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
        expect((await firstOf('b_1')).left, 'Rule: a group\'s first tile begins the line. Fix: tileLayout.ts tileLayout()').toBe(0);
        expect((await firstOf('c_1')).left).toBe(0);
        expect((await firstOf('c_1')).top).toBeGreaterThan((await firstOf('b_1')).top);
        await expect.poll(async () => (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);

        // ↓ from a group's tile goes to the tile under it in the next group; ↑ comes back to the line above.
        await page.locator('.entry-tile').filter({ hasText: 'b_2' }).click({ position: { x: 90, y: 50 } });
        await page.keyboard.press('ArrowDown');
        await expect(page.locator('.entry-tile.is-picked'), 'Rule: ↓ picks the tile under the picked one as the tiles lie. Fix: tileLayout.ts tileBeside()').toContainText('c_2');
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
        await expect.poll(widthOf, { message: 'Rule: L draws the tiles larger. Fix: tileLayout.ts TILE_SIZES' }).toBeGreaterThan(medium);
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
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    // The page plays the recording itself (as the panel's resource address would give it); `silent` it cannot play,
    // and its answer is held back until the test lets it go, so the chain reaches it before it is known.
    const silent = NAMES[3];
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, held: file => path.basename(file) === silent, audio: file => (path.basename(file) === silent ? '' : `data:audio/wav;base64,${readFileSync(file).toString('base64')}`) });
    // "Play the next one after" is under Details of the bar at the bottom, while the tiles show.
    const details = page.locator('#bottom-controls [data-bc-more]');
    const chain = details.locator('[data-bc-chain]');
    const playingTiles = page.locator('.entry-tile.is-playing');
    const sound = page.locator('audio[data-tiles-sound]');
    const tracks = (): Promise<number> => page.locator('audio[id^="track-audio-"]').count();
    const pickedNow = (): Promise<string | null> => page.locator('.entry-tile.is-picked').getAttribute('data-key');
    try {
        await details.locator('> summary').click();
        await expect(chain, 'the table has no chain to choose').toBeHidden();
        await page.keyboard.press('Escape');
        const tracksBefore = await tracks();
        await showView(page, 'tiles');
        await details.locator('> summary').click();
        await expect(chain).toBeVisible();
        await expect(chain.locator('input'), 'Rule: one press plays one recording until "Play the next one after" is turned on (docs/display-rules/R01.md). Fix: chain in src/webview/runtime/tiles/tilePanel.ts').not.toBeChecked();
        await page.keyboard.press('Escape');
        const order = await keysAsTheyLie(page);
        await page.locator('.entry-tile').first().locator('[data-tile-caption]').click();
        expect(await pickedNow()).toBe(order[0]);

        // Space plays the picked tile: its caption says so, the table's ▶ under it turns to ■, and no track is made.
        await page.keyboard.press('Space');
        await expect(playingTiles, 'Rule: Space in the tile view plays the picked tile. Fix: tracks/pressedPlay.ts listed() → tilePanel.play()').toHaveCount(1);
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

        // One press plays one recording; with 「続けて再生する」 on, the next tile is picked and plays. The ▶ under a tile plays it too.
        await page.keyboard.press('Space');
        await end();
        await expect(playingTiles, 'Rule: one press plays one recording until "Play the next one after" is turned on. Fix: tilePanel.ts finished()').toHaveCount(0);
        expect(await pickedNow()).toBe(order[0]);
        await details.locator('> summary').click();
        await chain.locator('input').check();
        await page.keyboard.press('Escape');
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

        // Gone on to Tracks while it plays: it plays to its end, and nothing follows it there.
        await page.locator('#arrange-switch [data-stop="tracks"]').click();
        await expect(page.locator('#arrange-switch')).toHaveAttribute('data-stop', 'tracks');
        expect(await source(), 'the tile left plays on').not.toBe('');
        await end();
        expect(await source(), 'Rule: 「続けて再生する」 follows the tiles while they are the arrangement shown, not under Tracks or Compare. Fix: tilePanel.ts left()').toBe('');
        await page.locator('#arrange-switch [data-stop="tiles"]').click();
        await page.locator(`.entry-tile[data-key="${order[4]}"] [data-tile-caption]`).click();
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveAttribute('data-key', order[4]);

        // Off: the sound ends and nothing follows.
        await details.locator('> summary').click();
        await chain.locator('input').uncheck();
        await page.keyboard.press('Escape');
        await end();
        await expect(playingTiles).toHaveCount(0);
        expect(fileOf(await pickedNow())).toBe(fileOf(order[4]));
        expect(await tracks()).toBe(tracksBefore);

        // Back to the table: nothing of the tiles plays.
        await page.locator('.entry-tile.is-picked [data-tile-caption]').click();
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveCount(1);
        await showView(page, 'table');
        expect(await source(), 'Rule: leaving the tile view stops its sound. Fix: tilePanel.ts setOpen()').toBe('');

        // Two tiles compared: a tile that plays on into Compare is what Space stops there, and nothing starts beside it.
        await showView(page, 'tiles');
        for (const [slot, key] of [order[0], order[1]].entries()) {
            await page.locator(`.entry-tile[data-key="${key}"] [data-tile-caption]`).click();
            await page.keyboard.press(String(slot));
        }
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveCount(1);
        await page.locator('#arrange-switch [data-stop="compare"]').click();
        await expect(page.locator('#arrange-switch')).toHaveAttribute('data-stop', 'compare');
        expect(await source(), 'the tile left plays on').not.toBe('');
        await page.locator('body').press('Space');
        expect(await source(), 'Rule: Space stops what sounds, wherever it was started. Fix: trackStageMode.ts (Space), playback/bottomBar.ts stopWhatSounds()').toBe('');
        await expect(page.locator('.track-btn.is-playing')).toHaveCount(0);

        // A tile left sounding stops when its recording goes from the list of names, as it does among the tiles.
        await page.locator('#arrange-switch [data-stop="tiles"]').click();
        await page.locator(`.entry-tile[data-key="${order[2]}"] [data-tile-caption]`).click();
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveAttribute('data-key', order[2]);
        await page.locator('#arrange-switch [data-stop="tracks"]').click();
        await expect(page.locator('#arrange-switch')).toHaveAttribute('data-stop', 'tracks');
        expect(await source()).not.toBe('');
        await page.locator(`#entry-dock tr.entry-row[data-key="${order[2]}"] .entry-nm`).click();
        expect(await source()).not.toBe('');
        await page.keyboard.press('Delete');
        await expect(page.locator(`#entry-dock tr.entry-row[data-key="${order[2]}"]`)).toHaveCount(0);
        expect(await source(), 'Rule: the sound of a recording excluded or filtered out stops. Fix: tilePanel.ts soundKept()').toBe('');
    } finally {
        await tiles.stop();
        await stopFigures();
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
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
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
        await showView(page, 'tiles');
        await expect.poll(async () => (await tilesSeen(page)).length === 3 && (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);
        await expect(ranges).toBeVisible();

        // Same for all (the default): every tile from 0 to the longest recording's end, whatever its own length.
        const acrossOf = async (): Promise<unknown[]> => (await drawn()).map(seen => seen?.lanes[0]?.range.x);
        await expect.poll(acrossOf, { message: 'Rule: recordings of other lengths lie on one time scale, to the longest one\'s end. Fix: tileRanges.ts tileAcross()' }).toEqual([[0, 1], [0, 2], [0, 0.5]].map(() => [0, 2]));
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
        await expect.poll(upOf, { message: 'Rule: a frequency range set on one tile\'s axis holds for every tile, a blank end at the screen\'s own end. Fix: tileFigure.ts viewed → tilePanel.ts viewed(), tileRanges.ts filledEnds()' }).toEqual([[500, RATE / 2], [500, RATE / 2], [500, RATE / 2]]);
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
        await expect.poll(acrossOf, { message: 'Rule: a typed range out of order is not drawn. Fix: tileRanges.ts tileAcross()' }).toEqual([[0, 1], [0, 1]]);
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

test('the tiles\' own frequency axis button draws every tile on a log axis: it is the page\'s one setting, the toolbar\'s button says it too (R18)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1400, height: 900 });
    const files = NAMES.slice(2, 5).map(name => path.join(folder, name));
    await openEntry(page, files.map(filePath => ({ filePath, result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } })), { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files, notListed: STR.fileNotInSession });
    const button = page.locator('[data-entry-conds] [data-action="frequency-scale"]');
    const toolbar = page.locator('#toolbar [data-action="frequency-scale"]');
    try {
        await expect(button, 'the table has no figure for it to change').toBeHidden();
        await showView(page, 'tiles');
        await expect(button).toHaveText(STR.btnFrequencyLinear);
        const axes = async (): Promise<unknown[]> => (await tilesSeen(page)).map(tile => (tile.seen && !tile.seen.waiting && !tile.note ? [tile.seen.lanes[0].yLog, tile.seen.lanes[0].range.y] : null));
        await expect.poll(axes, { timeout: 60_000 }).toEqual(files.map(() => [false, [0, RATE / 2]]));
        const ranges = page.locator('[data-tiles-ranges] [data-axis="y"]');
        const [beside, own] = [(await ranges.boundingBox())!, (await button.boundingBox())!];
        expect(own.x - (beside.x + beside.width), 'beside the frequency range').toBeLessThan(40);
        expect(Math.abs(own.y + own.height / 2 - beside.y - beside.height / 2)).toBeLessThan(2);

        await button.click();
        const rule = 'Rule: one setting for every figure\'s frequency axis (docs/display-rules.md R18). Fix: src/webview/runtime/common/pressedSettings.ts';
        await expect(button, rule).toHaveText(STR.btnFrequencyLog);
        await expect(toolbar, rule).toHaveAttribute('data-frequency-scale', 'log');
        await expect.poll(axes, { timeout: 60_000, message: rule }).toEqual(files.map(() => [true, [20, RATE / 2]]));
        await button.click();
        await expect(toolbar, rule).toHaveText(STR.btnFrequencyLinear);
        await expect.poll(axes, { timeout: 60_000, message: rule }).toEqual(files.map(() => [false, [0, RATE / 2]]));
    } finally {
        await tiles.stop();
        await stopFigures();
    }
});

test('Enter in a field of the range box applies it, but not the Enter that confirms a Japanese conversion; its numbers are read on their ground in the browser version and in every VS Code theme', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    await openEntry(page, NAMES.slice(0, 3).map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } })), { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: NAMES.slice(0, 3).map(name => path.join(folder, name)), notListed: STR.fileNotInSession });
    const button = page.locator('[data-tiles-ranges] [data-axis="y"]');
    const pop = page.locator('#entry-tiles-range-popover');
    const [min, max] = ['min', 'max'].map(end => page.locator(`#entry-tiles-range-${end}`));
    try {
        await showView(page, 'tiles');
        await expect.poll(async () => (await tilesSeen(page)).length === 3 && (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 60_000 }).toBe(true);
        const upOf = async (): Promise<unknown[]> => (await tilesSeen(page)).map(tile => tile.seen?.lanes[0].range.y);
        await button.click();
        await max.fill('500');
        await max.dispatchEvent('keydown', { key: 'Enter', isComposing: true, bubbles: true, cancelable: true });
        await expect(pop, 'Rule: the Enter of a conversion is the conversion\'s (docs/display-rules.md R9). Fix: rangePopover.ts keydown').toBeVisible();
        await max.press('Enter');
        const rule = 'Rule: Enter in a range box\'s field does what Apply does (docs/display-rules.md R9). Fix: rangePopover.ts keydown';
        await expect(pop, rule).toBeHidden();
        await expect.poll(upOf, { message: rule }).toEqual([[0, 500], [0, 500], [0, 500]]);
        await expect(button, 'the focus is back on the button that opened the box').toBeFocused();
        // What Apply refuses, Enter refuses with the same words.
        await button.press('Enter');
        await expect(pop).toBeVisible();
        await min.fill('600');
        await min.press('Enter');
        await expect(page.locator('#entry-tiles-range-error')).not.toHaveText('');
        await expect(pop).toBeVisible();

        const faint = async (): Promise<string[]> => {
            const words = await wordsOn(page, '#entry-tiles-range-popover input');
            expect(words.map(word => word.text)).toEqual(['600', '500']);
            return words.filter(word => word.ratio < 4.5).map(word => `${word.text}: ${word.ink} on ${word.ground}, ${word.ratio}:1`);
        };
        const read = 'Rule: numbers are read at 4.5:1 or more on their ground (docs/display-rules.md R5). Fix: rangePopover.ts field(), the page\'s own colours where VS Code gives none';
        expect(await faint(), `the browser version, dark: ${read}`).toEqual([]);
        await page.evaluate(() => { document.body.dataset.themeKind = 'light'; });
        expect(await faint(), `the browser version, light: ${read}`).toEqual([]);
        await page.evaluate(() => { delete document.body.dataset.themeKind; });
        for (const kind of Object.keys(VSCODE_THEMES) as ThemeKind[]) {
            await useVscodeTheme(page, kind);
            expect(await faint(), `${kind}: ${read}`).toEqual([]);
        }
    } finally {
        await tiles.stop();
        await stopFigures();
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
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession });
    try {
        await showView(page, 'tiles');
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

test('a role pressed while another tile sounds goes on from the same time; one with less than 1 s left there plays from the start and says so (R1)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    const SAME = 'Rule: a role pressed while another recording sounds goes on from the same time (docs/display-rules.md R1). Fix: playSlot / begin in src/webview/runtime/tiles/tilePanel.ts';
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-instead-'));
    const lengths = [4, 2];
    const files: ScannedFile[] = lengths.map((seconds, index) => {
        const filePath = path.join(root, `s_${index + 1}.wav`);
        writeFileSync(filePath, wav(0.1, 500 + 200 * index, RATE, 1, seconds));
        return { filePath, result: { ok: true, input: { channels: [{}], durationS: seconds, fs: RATE } } };
    });
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const address = (file: string): string => `data:audio/wav;base64,${readFileSync(file).toString('base64')}`;
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, audio: address });
    const sound = page.locator('audio[data-tiles-sound]');
    const source = (): Promise<string> => sound.evaluate(element => element.getAttribute('src') ?? '');
    const put = async (seconds: number): Promise<void> => {
        await expect.poll(() => sound.evaluate(element => (element as HTMLAudioElement).readyState)).toBeGreaterThan(0);
        await sound.evaluate((element, at) => { (element as HTMLAudioElement).currentTime = at; }, seconds);
    };
    const roles = page.locator('#bottom-controls [data-action="role-chip"]');
    try {
        await showView(page, 'tiles');
        await expect.poll(async () => (await tilesSeen(page)).length === 2 && (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);
        for (const index of [0, 1]) {
            await page.locator(`.entry-tile[data-key^="${files[index].filePath}"] [data-tile-caption]`).click();
            await page.keyboard.press(String(index));
        }
        await roles.nth(0).click();
        await put(0.5);
        await roles.nth(1).click();
        await expect(roles.nth(1)).toHaveAttribute('aria-pressed', 'true');
        expect(await source(), SAME).toBe(`${address(files[1].filePath)}#t=0.5`);
        await put(0.75);
        await roles.nth(0).click();
        expect(await source(), SAME).toBe(`${address(files[0].filePath)}#t=0.75`);
        // Less than 1 s of it left, or none: from its start, and the page says which.
        for (const [seconds, words] of [[1.5, STR.littleAtThisTime], [2.5, STR.nothingAtThisTime]] as const) {
            if (await roles.nth(0).getAttribute('aria-pressed') !== 'true') await roles.nth(0).click();
            await put(seconds);
            await roles.nth(1).click();
            expect(await source(), SAME).toBe(address(files[1].filePath));
            await expect.poll(() => page.locator('#a11y-announce').evaluate(element => element.textContent ?? ''), SAME).toContain(words.replace('{name}', path.basename(files[1].filePath)));
        }
        await roles.nth(1).click();
        await expect(page.locator('.entry-tile.is-playing'), 'the role that sounds stops').toHaveCount(0);
    } finally {
        await tiles.stop();
        await stopFigures();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a tile plays only the time shown; a filled role plays from its chip in the bar at the bottom, the picked tile staying and nothing following', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-span-'));
    const lengths = [1, 2, 0.5];
    const names = lengths.map((_, index) => `s_${index + 1}.wav`);
    // (The third has two channels: its tile stands for both.)
    names.forEach((name, index) => writeFileSync(path.join(root, name), wav(0.05 * (index + 1), 500 + 200 * index, RATE, index === 2 ? 2 : 1, lengths[index])));
    const files: ScannedFile[] = names.map((name, index) => ({ filePath: path.join(root, name), result: { ok: true, input: { channels: index === 2 ? [{}, {}] : [{}], durationS: lengths[index], fs: RATE } } }));
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const address = (file: string): string => `data:audio/wav;base64,${readFileSync(file).toString('base64')}`;
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, audio: address });
    const sound = page.locator('audio[data-tiles-sound]');
    const source = (): Promise<string> => sound.evaluate(element => element.getAttribute('src') ?? '');
    const end = (): Promise<void> => sound.evaluate(element => { element.dispatchEvent(new Event('ended')); });
    const playingTiles = page.locator('.entry-tile.is-playing');
    const pickedNow = (): Promise<string | null> => page.locator('.entry-tile.is-picked').getAttribute('data-key');
    const roles = page.locator('#bottom-controls [data-action="role-chip"]');
    const tileOf = (index: number) => page.locator(`.entry-tile[data-key^="${files[index].filePath}"]`);
    const announced = (): Promise<string> => page.locator('#a11y-announce').evaluate(element => element.textContent ?? '');
    try {
        await showView(page, 'tiles');
        await expect.poll(async () => (await tilesSeen(page)).length === 3 && (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);
        await expect(roles, 'the four roles are in the bar at the bottom, empty or not').toHaveCount(4);
        const base = roles.nth(0);
        await expect(base, 'no role given yet').toHaveClass(/is-empty/);

        // The first recording in the base slot: its chip in the bar names it.
        await tileOf(0).locator('[data-tile-caption]').click();
        await page.keyboard.press('0');
        await expect(base).not.toHaveClass(/is-empty/);
        await expect(base).toHaveAttribute('aria-label', `0 ${STR.entryBase}: ${names[0]}`);
        await expect(base).toHaveAttribute('aria-pressed', 'false');

        // Another tile picked, the base's chip plays the base: the picked tile stays, and nothing follows it.
        await tileOf(1).locator('[data-tile-caption]').click();
        const picked = await pickedNow();
        await base.click();
        await expect(playingTiles, 'Rule: in Tiles a filled role\'s chip plays that role\'s recording (docs/display-rules.md R1). Fix: playback/bottomBar.ts roleAtHand / tilePanel.ts playSlot').toHaveCount(1);
        await expect(playingTiles).toHaveAttribute('data-key', new RegExp(`^${files[0].filePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
        expect(await source(), 'no time typed: the whole recording').toBe(address(files[0].filePath));
        await expect(base).toHaveAttribute('aria-pressed', 'true');
        expect(await pickedNow(), 'Rule: playing a role leaves the picked tile where it was. Fix: tilePanel.ts startSound(slot)').toBe(picked);
        // (This page's play() does nothing: the sound is put half a second on.)
        const position = page.locator('#playback-display');
        await sound.evaluate(element => { (element as HTMLAudioElement).currentTime = 0.5; });
        await expect(position, 'Rule: the position in the bar is of the tile that sounds. Fix: tilePanel.ts followSound / trackSounds.ts showTime').toHaveText('▶ 0:00.50');
        await end();
        await expect(position, 'nothing sounds: no position').toBeHidden();
        await expect(playingTiles, 'Rule: a role played by its chip is listened to alone. Fix: tilePanel.ts finished()').toHaveCount(0);
        expect(await pickedNow()).toBe(picked);
        await expect(base).toHaveAttribute('aria-pressed', 'false');
        // The third's second channel is Compare 3: played from there, its one tile says it, with the line of where it sounds.
        await showView(page, 'table');
        await page.locator(`tr.entry-row[data-key="${files[2].filePath}#ch2"]`).locator('.entry-nm').click();
        await page.keyboard.press('3');
        await showView(page, 'tiles');
        await roles.nth(3).click();
        const third = tileOf(2);
        await expect(third, 'Rule: a recording plays, not a row (docs/display-rules.md R17). Fix: tilePanel.ts setPlaying()').toHaveClass(/is-playing/);
        await expect.poll(() => third.locator('canvas.picture-frame-layer').evaluate(canvas => {
            const layer = canvas as HTMLCanvasElement;
            return layer.width > 0 && layer.getContext('2d')!.getImageData(0, 0, layer.width, layer.height).data.some(value => value !== 0);
        }), { message: 'Rule: the tile that plays shows where it sounds, whichever channel\'s row was pressed (docs/display-rules.md R17). Fix: tilePanel.ts cursor / paintMarks' }).toBe(true);
        await roles.nth(3).click();
        await expect(playingTiles).toHaveCount(0);
        await tileOf(1).locator('[data-tile-caption]').click();
        // From the keys: Enter plays it, the button keeps the focus, and Enter again stops it.
        await base.focus();
        await page.keyboard.press('Enter');
        await expect(base).toHaveAttribute('aria-pressed', 'true');
        await expect(base, 'Rule: a role\'s chip pressed from the keys keeps the focus while what plays changes. Fix: bottomControls.ts sync() (the chips are written in place)').toBeFocused();
        await page.keyboard.press('Enter');
        await expect(playingTiles).toHaveCount(0);
        await expect(base).toHaveAttribute('aria-pressed', 'false');

        // A time range typed for all: ▶ plays only that time (the address says where to start and stop).
        await page.locator('[data-tiles-ranges] [data-axis="x"]').click();
        await page.locator('#entry-tiles-range-min').fill('1.2');
        await page.locator('#entry-tiles-range-max').fill('1.8');
        await page.locator('#entry-tiles-range-apply').click();
        await expect(page.locator('#entry-tiles-range-popover')).toBeHidden();
        // (The role was heard last, so Space would play it: the second is chosen again.)
        await tileOf(1).locator('[data-tile-caption]').click();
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

test('a click on a tile\'s picture picks it and plays it from the time clicked, also while it plays; its caption picks without a sound; a double click opens the larger view and leaves nothing playing; with "touch plays" off a click only picks (R1)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-touch-'));
    const names = ['t_1.wav', 't_2.wav', 't_3.wav'];
    // (The third goes on through what is checked while it sounds.)
    const lasts = [1, 1, 8];
    names.forEach((name, index) => writeFileSync(path.join(root, name), wav(0.05 * (index + 1), 500 + 200 * index, RATE, 1, lasts[index])));
    const files: ScannedFile[] = names.map((name, index) => ({ filePath: path.join(root, name), result: { ok: true, input: { channels: [{}], durationS: lasts[index], fs: RATE } } }));
    await openEntry(page, files, { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, audio: file => `data:audio/wav;base64,${readFileSync(file).toString('base64')}` });
    const rule = 'Rule: docs/display-rules.md R1 (触れると鳴る: タイルは絵を押すと選んで鳴る). Fix: touched() in src/webview/runtime/tiles/tilePanel.ts, touchPlays in comparisonRuntime.ts.';
    const tileOf = (index: number) => page.locator(`.entry-tile[data-key^="${files[index].filePath}"]`);
    const playingTiles = page.locator('.entry-tile.is-playing');
    // (The tiles' sound element is made at the first sound: none yet reads as no address.)
    const source = (): Promise<string> => page.evaluate(() => document.querySelector('audio[data-tiles-sound]')?.getAttribute('src') ?? '');
    try {
        await showView(page, 'tiles');
        await expect.poll(async () => (await tilesSeen(page)).length === 3 && (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);
        expect(await source(), `${rule} (nothing sounds before a press)`).toBe('');
        const picture = (index: number) => tileOf(index).locator('canvas[data-figure]');
        const box = (await picture(1).boundingBox())!;
        // (All lie on the longest one's 8 s: 0.5 s is near the left of each.)
        const place = async (index: number, seconds: number): Promise<{ position: { x: number; y: number } }> => {
            const frame = await picture(index).evaluate(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => { lanes: Array<{ frame: { left: number; width: number } }> } }).__figureInspect().lanes[0].frame);
            return { position: { x: frame.left + frame.width * seconds / 8, y: box.height / 2 } };
        };
        const on = await place(1, 0.5);
        // A click on the second tile's picture: it is picked and plays.
        await picture(1).click(on);
        await expect(tileOf(1), `${rule} (a click picks)`).toHaveClass(/is-picked/);
        await expect(playingTiles, `${rule} (and plays)`).toHaveCount(1);
        await expect(playingTiles).toHaveAttribute('data-key', new RegExp(`^${files[1].filePath.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`, 'u'));
        expect(await source(), `${rule} (from the time clicked)`).toMatch(/^data:audio\/wav;base64,.*#t=0\.[45]\d*$/);
        // Another tile's picture: that one plays instead (one sound at a time).
        await picture(2).click(on);
        await expect(tileOf(2)).toHaveClass(/is-picked/);
        await expect(playingTiles).toHaveCount(1);
        await expect(tileOf(2), `${rule} (the tile touched is the one that plays)`).toHaveClass(/is-playing/);
        // The playing tile's picture again, further on: it goes on from there, and Space stops it.
        await picture(2).click(await place(2, 4));
        await expect.poll(source, { message: `${rule} (a click on the playing tile plays from there)` }).toMatch(/#t=(?:3\.9|4)\d*(?:\.\d+)?$/);
        await expect(tileOf(2)).toHaveClass(/is-playing/);
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveCount(0);
        expect(await source()).toBe('');
        // Past a recording's own end there is no sound: it is picked alone.
        await picture(1).click(await place(1, 5));
        await expect(tileOf(1)).toHaveClass(/is-picked/);
        await expect(playingTiles, `${rule} (past its end)`).toHaveCount(0);
        // A tile's caption picks without a sound.
        await tileOf(0).locator('[data-tile-caption]').click();
        await expect(tileOf(0)).toHaveClass(/is-picked/);
        await expect(playingTiles, `${rule} (the caption picks silently)`).toHaveCount(0);
        // A double click opens the larger view; the sound its first press began is taken back.
        await picture(1).dblclick(on);
        await expect(page.locator('[data-tiles-large]')).toBeVisible();
        await expect(playingTiles, `${rule} (a double click leaves nothing playing)`).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(page.locator('[data-tiles-large]')).toBeHidden();
        // "Touch plays" off, by its switch in the bar at the bottom: a click only picks.
        const toggle = page.locator('#bottom-controls [data-action="touch-plays"]');
        await expect(toggle).toHaveCount(1);
        await toggle.click();
        await expect(toggle).toHaveAttribute('aria-pressed', 'false');
        await picture(2).click(on);
        await expect(tileOf(2)).toHaveClass(/is-picked/);
        await expect(playingTiles, `${rule} (switched off, a click only picks)`).toHaveCount(0);
        // Space still plays the picked tile.
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveCount(1);
        // No press here touched the sound: a double click opens the larger view and what plays goes on.
        await picture(1).dblclick(on);
        await expect(page.locator('[data-tiles-large]')).toBeVisible();
        await expect(tileOf(2), `${rule} (switched off, a double click stops nothing)`).toHaveClass(/is-playing/);
        await page.keyboard.press('Escape');
        await expect(page.locator('[data-tiles-large]')).toBeHidden();
        await picture(2).click(on);
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveCount(0);
    } finally {
        await tiles.stop();
        await stopFigures();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a drag on a tile places the frame, drawn on every tile, and every tile then plays it alone, through its band; the frame is grabbed; an Alt+drag zooms every tile; × in the bottom bar takes the frame away (R13)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-frame-'));
    const lengths = [2, 2, 0.5, 2];
    const names = lengths.map((_, index) => `f_${index + 1}.wav`);
    names.forEach((name, index) => writeFileSync(path.join(root, name), wav(0.05 * (index + 1), 500 + 200 * index, RATE, 1, lengths[index])));
    const files: ScannedFile[] = names.map((name, index) => ({ filePath: path.join(root, name), result: { ok: true, input: { channels: [{}], ...(index < 3 ? { durationS: lengths[index] } : {}), fs: RATE } } }));
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, failing: file => file === files[3].filePath, audio: file => `data:audio/wav;base64,${readFileSync(file).toString('base64')}` });
    const rule = 'Rule: every spectrogram answers the same mouse, and a tile plays the frame alone (docs/display-rules.md R13). Fix: mouse() / shownSpan() / begin() in src/webview/runtime/tiles/tilePanel.ts, screens/pictureFrame.ts';
    const tileOf = (index: number) => page.locator(`.entry-tile[data-key^="${files[index].filePath}"]`);
    const playingTiles = page.locator('.entry-tile.is-playing');
    /** The frame, as the bottom bar says it: its time and its band, each taken off by its own ×. */
    const region = page.locator('#loop-time-display'), band = page.locator('[data-bc-band-said]');
    const source = (): Promise<string> => page.evaluate(() => document.querySelector('audio[data-tiles-sound]')?.getAttribute('src') ?? '');
    interface Ask { type: string; requestId: string; filePath: string; startNorm: number; endNorm: number; lowHz: number; highHz: number; without?: boolean }
    const asks = (): Promise<Ask[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Ask[] }).__uiSmokePostedMessages.filter(message => message.type === 'request-band-audio'));
    /** A place on a tile's picture, in the recording's seconds and Hz (every tile is shown over 0–2 s, 0–4 kHz). */
    const at = async (index: number, seconds: number, hz: number): Promise<[number, number]> => {
        const box = (await tileOf(index).locator('canvas[data-figure]').boundingBox())!;
        const frame = await tileOf(index).locator('canvas[data-figure]').evaluate(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => { lanes: Array<{ frame: { left: number; top: number; width: number; height: number } }> } }).__figureInspect().lanes[0].frame);
        return [box.x + frame.left + frame.width * seconds / 2, box.y + frame.top + frame.height * (1 - hz / 4000)];
    };
    const drag = async (from: [number, number], to: [number, number]): Promise<void> => {
        await page.mouse.move(...from);
        await page.mouse.down();
        await page.mouse.move(...to, { steps: 4 });
        await page.mouse.up();
    };
    /** Whether the frame's outline is drawn on a tile (any ink on its layer). */
    const marked = (index: number): Promise<boolean> => tileOf(index).locator('canvas.picture-frame-layer').evaluate(canvas => {
        const layer = canvas as HTMLCanvasElement;
        return layer.width > 0 && layer.getContext('2d')!.getImageData(0, 0, layer.width, layer.height).data.some(value => value !== 0);
    });
    const ranges = async (): Promise<unknown[]> => (await tilesSeen(page)).map(tile => tile.seen?.lanes[0].range.x);
    try {
        await showView(page, 'tiles');
        await expect.poll(async () => (await tilesSeen(page)).length === 4 && (await tilesSeen(page)).every((tile, index) => (index < 3 ? tile.seen && !tile.seen.waiting && !tile.note : !!tile.note)), { timeout: 120_000 }).toBe(true);
        await expect(region).toBeHidden();
        expect(await marked(0), 'no frame yet').toBe(false);
        await page.mouse.move(...await at(0, 1, 2000));
        await expect(page.locator('#hint-footer')).toContainText(STR.hintPictureDrag);

        // A drag on the first tile: the frame, on every tile; nothing zooms and nothing sounds.
        await drag(await at(0, 0.6, 1000), await at(0, 1.4, 3000));
        await expect(band, rule).toHaveText(/^[\d.]+–[\d.]+ kHz$/);
        expect([await marked(0), await marked(1)], `${rule}: every tile shows it`).toEqual([true, true]);
        // (No recording is a track here: the bar says the frame's own seconds, not a part of the tracks' time.)
        await expect(page.locator('#loop-time-display'), rule).toHaveText(/^0:00\.[56]\d – 0:01\.[34]\d$/);
        expect((await ranges()).slice(0, 3), `${rule}: a plain drag zooms nothing`).toEqual([[0, 2], [0, 2], [0, 2]]);
        await expect(playingTiles).toHaveCount(0);

        // Another tile clicked in the frame: it plays the frame alone, through its band (wandas' own, made by the backend).
        await page.mouse.click(...await at(1, 0.7, 200));
        await expect(playingTiles).toHaveCount(1);
        await expect.poll(async () => (await asks()).length).toBe(1);
        // (200 Hz is not in it: said at the tiles' readout, #1580.)
        const missed = page.locator('[data-tiles-readout] .band-missed'), missedRule = 'Rule: a press at a frequency the band leaves out says so, and none in it does (docs/display-rules.md R1). Fix: src/webview/runtime/playback/bandMissed.ts';
        await expect(missed, missedRule).toBeVisible();
        if (process.env.AWA_SHOT) await page.screenshot({ path: `${process.env.AWA_SHOT}/missed-tiles.png` });
        const [ask] = await asks();
        expect(ask.filePath).toBe(files[1].filePath);
        expect([ask.startNorm, ask.endNorm].map(part => Math.round(part * 10) / 10), `${rule}: the frame's stretch`).toEqual([0.3, 0.7]);
        expect([ask.lowHz, ask.highHz].map(hz => Math.round(hz / 500) * 500), `${rule}: the frame's band`).toEqual([1000, 3000]);
        const made = await backend!.request({ cmd: 'band-audio', filePath: ask.filePath, startNorm: ask.startNorm, endNorm: ask.endNorm, lowHz: ask.lowHz, highHz: ask.highHz });
        await page.evaluate(message => window.postMessage(message, '*'), { ...made, type: 'band-audio-result', requestId: ask.requestId });
        await expect.poll(source, { message: rule }).toMatch(/^blob:/);

        // The frame grabbed while it sounds, on another tile: it moves whole, and what sounds goes on through it.
        await drag(await at(0, 1, 2000), await at(0, 1.3, 2000));
        await expect(region, rule).toHaveText(/^0:00\.[89]\d – 0:01\.[67]\d$/);
        await expect.poll(async () => (await asks()).length, { message: `${rule}: what sounded goes on through the frame as it is now` }).toBe(2);
        expect(Math.round((await asks())[1].startNorm * 20) / 20).toBe(0.45);

        // A click in the frame while it plays: from there, in the sound made for the frame (nothing is asked).
        const again = await backend!.request({ cmd: 'band-audio', filePath: files[1].filePath, startNorm: 0.45, endNorm: 0.85, lowHz: 1000, highHz: 3000 });
        await page.evaluate(message => window.postMessage(message, '*'), { ...again, type: 'band-audio-result', requestId: (await asks())[1].requestId });
        await expect.poll(source, { message: rule }).toMatch(/^blob:[^#]*$/);
        await page.mouse.click(...await at(1, 1.3, 2000));
        await expect.poll(source, { message: `${rule}: a click in the frame plays from there` }).toMatch(/^blob:.*#t=0\.[34]/);
        await expect(missed, missedRule).toHaveCount(0);
        await expect(playingTiles).toHaveCount(1);
        expect((await asks()).length, rule).toBe(2);
        // A: the tile goes on through neither the region nor the band, from the same place; again: through both, just as they were.
        const framed = [await region.textContent(), await band.textContent()];
        const heardRule = 'Rule: the frame switched off and on, a tile goes on from the same place, and the frame stays placed (docs/display-rules.md R1). Fix: heardChanged in src/webview/runtime/tiles/tilePanel.ts';
        await page.keyboard.press('a');
        await expect.poll(source, { message: heardRule }).toMatch(/^data:audio.*#t=1\.\d+$/);
        await expect(playingTiles).toHaveCount(1);
        expect([await region.textContent(), await band.textContent(), await marked(0)], heardRule).toEqual([...framed, true]);
        await page.keyboard.press('a');
        await expect.poll(async () => (await asks()).length > 2 || /^blob:/.test(await source()), { message: heardRule }).toBe(true);
        if ((await asks()).length > 2) {
            const { requestId } = (await asks()).slice(-1)[0];
            await page.evaluate(message => window.postMessage(message, '*'), { ...again, type: 'band-audio-result', requestId });
        }
        await expect.poll(source, { message: heardRule }).toMatch(/^blob:/);
        // Everything but the band: the tile goes on with that sound from the same place, and back to the band alone.
        const lessRule = 'Rule: with a band placed, everything but it can be heard on a tile too (docs/display-rules.md R1). Fix: heardChanged in src/webview/runtime/tiles/tilePanel.ts, shownKey in tileHeard.ts';
        for (const [action, less] of [['play-band-without', true], ['play-band-only', undefined]] as const) {
            const count = (await asks()).length, was = await source();
            await page.locator(`[data-action="${action}"]`).click();
            await expect.poll(async () => (await asks()).length, { message: lessRule }).toBe(count + 1);
            const sent = (await asks()).slice(-1)[0];
            expect([sent.filePath, sent.without], lessRule).toEqual([files[1].filePath, less]);
            const clip = await backend!.request({ cmd: 'band-audio', filePath: sent.filePath, startNorm: sent.startNorm, endNorm: sent.endNorm, lowHz: sent.lowHz, highHz: sent.highHz, ...(less ? { without: true } : {}) });
            await page.evaluate(message => window.postMessage(message, '*'), { ...clip, type: 'band-audio-result', requestId: sent.requestId });
            await expect.poll(async () => { const now = await source(); return now !== was && /^blob:.*#t=/.test(now); }, { message: lessRule }).toBe(true);
            await expect(playingTiles).toHaveCount(1);
        }
        // (Its switch may be folded under Details.) A press that plays nothing says nothing, and what the one before said goes.
        await page.mouse.click(...await at(1, 1, 200));
        await expect(missed, missedRule).toBeVisible();
        await page.locator('#bottom-controls [data-action="touch-plays"]').dispatchEvent('click');
        await page.mouse.click(...await at(1, 1.1, 200));
        await expect(missed, missedRule).toHaveCount(0);
        await page.locator('#bottom-controls [data-action="touch-plays"]').dispatchEvent('click');
        // The same click let go just over the picture's edge is still one click of the picture: it goes on sounding, from there.
        const [edgeX, edgeY] = await at(1, 1, 4000);
        await page.mouse.move(edgeX, edgeY + 1);
        await page.mouse.down();
        await page.mouse.move(edgeX, edgeY - 1);
        await page.mouse.up();
        await expect.poll(source, { message: `${rule}: a click is where its press began` }).toMatch(/^blob:.*#t=0\.(?:09|1)/);
        await expect(playingTiles, `${rule}: one click sounds once`).toHaveCount(1);

        // The larger view is the same picture: the frame is on it, and a click plays the recording through it. (The double click
        // is outside the frame: what its first click took away is back.)
        const kept = await region.textContent();
        await page.mouse.dblclick(...await at(1, 0.1, 200));
        const large = page.locator('[data-tiles-large] canvas[data-figure]').first();
        await expect(large).toBeVisible();
        await expect(page.locator('[data-tiles-large] canvas.picture-frame-layer')).toHaveCount(1);
        await expect(playingTiles).toHaveCount(0);
        await expect(region, `${rule}: a double click leaves the frame as it was`).toHaveText(kept!);
        const inLarge = async (seconds: number): Promise<{ position: { x: number; y: number } }> => {
            const frame = await large.evaluate(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => { lanes: Array<{ frame: { left: number; width: number } }> } }).__figureInspect().lanes[0].frame);
            return { position: { x: frame.left + frame.width * seconds / 2, y: 40 } };
        };
        await expect.poll(() => large.evaluate(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => { waiting: boolean; lanes: unknown[] } }).__figureInspect().lanes.length)).toBe(1);
        // (The double click's first click asked for the whole recording through the band: the frame's stretch may be asked for again.)
        const sentBefore = (await asks()).length;
        await large.click(await inLarge(1));
        await expect(tileOf(1), `${rule} (the larger view)`).toHaveClass(/is-playing/);
        await expect.poll(async () => (await asks()).length > sentBefore || /^blob:/.test(await source()), { message: rule }).toBe(true);
        if ((await asks()).length > sentBefore) {
            const { requestId } = (await asks()).slice(-1)[0];
            await page.evaluate(message => window.postMessage(message, '*'), { ...again, type: 'band-audio-result', requestId });
        }
        await expect.poll(source, { message: rule }).toMatch(/^blob:.*#t=0\.[01]/);
        await large.click(await inLarge(1.3));
        await expect.poll(source, { message: `${rule} (the larger view, again: from there)` }).toMatch(/^blob:.*#t=0\.[34]/);
        await expect(region, rule).toHaveText(kept!);
        // (Little of the frame is left there, and the next tile may have begun meanwhile: Space stops whichever it is.)
        await expect.poll(async () => { if (await playingTiles.count()) await page.keyboard.press('Space'); return playingTiles.count(); }, { intervals: [300] }).toBe(0);
        await page.keyboard.press('Escape');
        await expect(page.locator('[data-tiles-large]')).toBeHidden();

        // The third recording (0.5 s) has nothing in the frame, and says so.
        await tileOf(2).locator('[data-action="entry-row-play"]').click();
        await expect(playingTiles).toHaveCount(0);
        await expect.poll(() => page.locator('#a11y-announce').evaluate(element => element.textContent ?? '')).toContain(STR.nothingInFrame.replace('{name}', '').trim());

        // The fourth has no picture and no length in the list: its length is read first, never the whole of it played.
        const before = (await asks()).length;
        await tileOf(3).locator('.entry-tile-caption').click();
        await tileOf(3).locator('[data-action="entry-row-play"]').click();
        await expect.poll(async () => (await asks()).length, { message: rule }).toBe(before + 1);
        const [blind] = (await asks()).slice(-1);
        expect([blind.filePath, Math.round(blind.startNorm * 20) / 20, blind.endNorm < 1], `${rule}: a recording whose length is not known yet`).toEqual([files[3].filePath, 0.45, true]);
        await tileOf(3).locator('[data-action="entry-row-play"]').click();
        await expect(playingTiles).toHaveCount(0);

        // The top edge pulled up on the third (0.5 s): the frame, which goes on past its end, keeps its time everywhere.
        await drag(await at(0, 0.3, 1000), await at(0, 1.4, 3000));
        await expect(region, rule).toHaveText(/^0:00\.[23]\d – 0:01\.[34]\d$/);
        await expect(band, rule).toHaveText(/–(2\.9|3)[\d.]* kHz$/);
        const times = await region.textContent();
        await drag(await at(2, 0.4, 3000), await at(2, 0.4, 3500));
        await expect(band, rule).toHaveText(/–3\.[45]\d* kHz$/);
        expect(await region.textContent(), `${rule}: only the band changed`).toBe(times);

        // A click in the frame, but past the third's own end: nothing sounds there, and no other tile starts.
        const asked = (await asks()).length;
        await page.mouse.click(...await at(2, 1, 2000));
        await settled(page);
        await expect(playingTiles, `${rule}: past a recording's end its frame has no sound`).toHaveCount(0);
        expect((await asks()).length, rule).toBe(asked);
        // A press the picture has no place for (here beside its plot; a picture still on its way likewise): the frame from its start.
        const beside = (await tileOf(0).locator('canvas[data-figure]').boundingBox())!;
        await page.mouse.click(beside.x + 8, beside.y + beside.height / 2);
        await expect(tileOf(0), `${rule}: a press the picture did not hear`).toHaveClass(/is-playing/);
        await tileOf(0).locator('[data-action="entry-row-play"]').click();
        await expect(playingTiles).toHaveCount(0);

        // A click outside the frame, as on a track: its time goes, its band stays, and the tile plays from there.
        await page.mouse.click(...await at(1, 0.1, 2000));
        await expect(region, `${rule}: a click outside takes the time away`).toBeHidden();
        await expect(band, rule).toBeVisible();
        await expect(tileOf(1), rule).toHaveClass(/is-playing/);
        await expect.poll(async () => { const last = (await asks()).slice(-1)[0]; return [last.filePath, last.startNorm, last.endNorm]; }, { message: rule }).toEqual([files[1].filePath, 0, 1]);
        await page.keyboard.press('Space');
        await expect(playingTiles).toHaveCount(0);
        // (Begun off the band's edges, which would be grabbed.)
        await drag(await at(0, 0.3, 500), await at(0, 1.4, 3000));
        await expect(region, rule).toBeVisible();

        // An Alt+drag is the box zoom of every tile; the frame stays.
        const said = [await region.textContent(), await band.textContent()];
        await page.keyboard.down('Alt');
        await drag(await at(0, 0.5, 500), await at(0, 1.5, 3500));
        await page.keyboard.up('Alt');
        await expect.poll(async () => (await tilesSeen(page)).slice(0, 2).every(tile => tile.seen && !tile.seen.waiting && tile.seen.lanes[0].range.x[0] > 0.3), { message: rule }).toBe(true);
        expect([await region.textContent(), await band.textContent()], rule).toEqual(said);

        // × on each: no frame, on no tile; a tile plays the time shown again.
        await page.locator('[data-action="play-band-clear"]').click();
        await expect(band).toBeHidden();
        await expect(region, `${rule}: the band alone went`).toHaveText(said[0]!);
        await page.locator('[data-action="play-region-clear"]').click();
        await expect(region).toBeHidden();
        expect(await marked(0), rule).toBe(false);
    } finally {
        await tiles.stop();
        await stopFigures();
        rmSync(root, { recursive: true, force: true });
    }
});

test('the frame on a tile says its time on the tile\'s own axis, also of a recording moved on the tracks\' time (R17)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-moved-'));
    const filePath = path.join(root, 'moved.wav');
    writeFileSync(filePath, wav(0.1, 500, RATE, 1, 2));
    const files: ScannedFile[] = [{ filePath, result: { ok: true, input: { channels: [{}], durationS: 2, fs: RATE } } }];
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: [filePath], notListed: STR.fileNotInSession });
    try {
        // The recording is a track, 0.5 s later on the tracks' time.
        await page.evaluate(({ filePath }) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: [{
            filePath, fileName: 'moved.wav', audioSource: '', sampleRateHz: 8000, durationSeconds: 2, channelCount: 1, sampleCount: 16000,
            channels: [{ label: 'L', peakAbsolute: 0.1, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.1 } }],
        }] } })), { filePath });
        await showView(page, 'tracks');
        await page.locator('[data-action="offset-edit"]').first().evaluate(button => { (button as HTMLElement).click(); });
        await page.locator('.track-offset-input').first().fill('500');
        await page.keyboard.press('Enter');
        await expect(page.locator('#offset-val-0')).toHaveText(/0\.50/);
        await showView(page, 'tiles');
        await expect.poll(async () => (await tilesSeen(page)).length === 1 && !!(await tilesSeen(page))[0].seen && !(await tilesSeen(page))[0].seen!.waiting, { timeout: 120_000 }).toBe(true);
        // What is written on the tile's marks, as it is written.
        await page.evaluate(() => {
            const said: string[] = [];
            (window as unknown as { __marksSaid: string[] }).__marksSaid = said;
            const proto = CanvasRenderingContext2D.prototype as unknown as { fillText: (...rest: unknown[]) => void };
            const fillText = proto.fillText;
            proto.fillText = function (this: CanvasRenderingContext2D, ...args: unknown[]) {
                if (this.canvas.classList.contains('picture-frame-layer')) said.push(String(args[0]));
                fillText.apply(this, args);
            };
        });
        const canvas = page.locator('.entry-tile canvas[data-figure]');
        const box = (await canvas.boundingBox())!;
        const frame = await canvas.evaluate(element => (element as HTMLCanvasElement & { __figureInspect: () => { lanes: Array<{ frame: { left: number; top: number; width: number; height: number } }> } }).__figureInspect().lanes[0].frame);
        const at = (seconds: number, hz: number): [number, number] => [box.x + frame.left + frame.width * seconds / 2, box.y + frame.top + frame.height * (1 - hz / 4000)];
        await page.mouse.move(...at(0.2, 500));
        await page.mouse.down();
        await page.mouse.move(...at(1.8, 3500), { steps: 4 });
        await page.mouse.up();
        await page.locator('.entry-tile [data-tile-caption]').click();
        await expect(page.locator('#loop-time-display'), 'the bar says the tracks\' time').toHaveText(/^0:00\.[67]\d – 0:02\.[23]\d$/);
        const spans = (): Promise<string | undefined> => page.evaluate(() => (window as unknown as { __marksSaid: string[] }).__marksSaid.filter(text => / s$/u.test(text)).at(-1));
        await expect.poll(spans, { message: 'Rule: the words on a picture are of the axis under it (docs/display-rules.md R17). Fix: tilePanel.ts mouse() paint, tracks/pictureTouch.ts frameWords()' }).toMatch(/^0\.[12]\d*–1\.[78]\d* s$/);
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
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession });
    const large = page.locator('[data-tiles-large]');
    const tileOf = (index: number) => page.locator(`.entry-tile[data-key^="${files[index].filePath}"]`);
    const partSeen = (part: string): Promise<Seen | null> => page.locator(`[data-tiles-large] [data-large-part="${part}"] canvas[data-figure]`).evaluate(canvas => ((canvas as HTMLCanvasElement & { __figureInspect?: () => unknown }).__figureInspect?.() ?? null) as Seen | null).catch(() => null);
    try {
        await showView(page, 'tiles');
        await expect.poll(async () => (await tilesSeen(page)).length === 3 && (await tilesSeen(page)).every(tile => tile.seen && !tile.seen.waiting && !tile.note), { timeout: 120_000 }).toBe(true);
        await expect(large).toBeHidden();
        const picture = tileOf(1).locator('canvas[data-figure]');
        const box = (await picture.boundingBox())!;
        // No base yet: the larger view says how to put one beside.
        await picture.dblclick({ position: { x: box.width - 20, y: box.height / 2 } });
        await expect(large.locator('[data-large-note]:not([hidden])')).toHaveText(STR.tilesLargeNoBase);
        await page.keyboard.press('Escape');
        await expect(large).toBeHidden();
        // The first recording in the base slot, with the pointer on its picture.
        await tileOf(0).locator('[data-tile-caption]').click();
        await tileOf(0).locator('canvas[data-figure]').hover();
        await page.keyboard.press('0');
        await expect(tileOf(0).locator('.role-cell.is-on.slot-0'), 'Rule: 0 is the base role, with the pointer on a plot too (see docs/display-rules.md R13). Fix: src/webview/shell/zoomKeys.ts').toHaveText('0');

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
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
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
        await showView(page, 'tiles');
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
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, folder: root, storage, noStore: STR.tilesNoStore });
    const line = page.locator('[data-tiles-make]');
    const state = line.locator('[data-tiles-make-state]');
    const make = line.locator('[data-action="entry-tiles-make"]');
    try {
        await expect(line, 'the line is the tiles\': hidden with the table').toBeHidden();
        // Large tiles: only some of the 24 are on screen, and only those are made by being shown.
        await showView(page, 'tiles');
        await page.locator('[data-action="entry-tiles-size"][data-size="large"]').click();
        await expect(line).toBeVisible();
        await expect.poll(async () => { const seen = await tilesSeen(page); return seen.length > 0 && seen.every(tile => tile.seen && !tile.seen.waiting && !tile.note); }, { timeout: 120_000 }).toBe(true);
        const onScreen = (await tilesSeen(page)).length;
        expect(onScreen).toBeLessThan(names.length);
        // The tiles drawn are kept (with any drawn before the size changed), the rest are to be made. The count asked as
        // the tiles opened may have come before their pictures were made: the line follows by itself.
        const counted = new RegExp(`^${fillTemplate(STR.tilesMakeToMake, { kept: '(\\d+)', total: names.length, todo: '(\\d+)' })}$`, 'u');
        await expect(state, 'Rule: the tiles shown are kept on disk, and the line counts the rest. Fix: tileHost.ts storePath / tileMaking.ts count()').toHaveText(counted, { timeout: 30_000 });
        const said = async (): Promise<number> => Number(counted.exec((await state.textContent()) ?? '')?.[1] ?? -1);
        const follows = 'Rule: every tile drawn is kept on disk, and the line says so without leaving the tiles. Fix: tilePanel.ts receive() → tileMaking.ts picturesCame()';
        await expect.poll(said, { message: follows }).toBeGreaterThanOrEqual(onScreen);
        const first = await said();
        // Scrolled to the last tiles: they are made as they come on screen and join the count.
        await page.locator('[data-entry-tiles]').evaluate((box: HTMLElement) => { box.scrollTop = box.scrollHeight; });
        await expect.poll(said, { message: follows, timeout: 60_000 }).toBeGreaterThan(first);
        const [, kept, todo] = counted.exec((await state.textContent()) ?? '')!.map(Number);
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

test('the tiles settle where the ranges\' row decides whether one more line of tiles is on screen: the line does not come and go', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1000, height: 900 });
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-tiles-edge-'));
    const names = Array.from({ length: 24 }, (_, index) => `e_${String(index + 1).padStart(2, '0')}.wav`);
    names.forEach((name, index) => writeFileSync(path.join(root, name), wav(0.02 * (index + 1), 300 + 40 * index, RATE, 1, 0.5)));
    const files: ScannedFile[] = names.map(name => ({ filePath: path.join(root, name), result: { ok: true, input: { channels: [{}], durationS: 0.5, fs: RATE } } }));
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession });
    const drawn = async (): Promise<boolean> => { const seen = await tilesSeen(page); return seen.length > 0 && seen.every(tile => tile.seen && !tile.seen.waiting && !tile.note); };
    const room = (): Promise<{ height: number; tops: number[] }> => page.evaluate(() => {
        const box = document.querySelector<HTMLElement>('[data-entry-tiles]')!;
        return { height: box.clientHeight, tops: [...new Set([...box.querySelectorAll<HTMLElement>('.entry-tile')].map(tile => Math.round(tile.getBoundingClientRect().top)))].sort((a, b) => a - b) };
    });
    try {
        await showView(page, 'tiles');
        await page.locator('[data-action="entry-tiles-size"][data-size="large"]').click();
        await expect.poll(drawn, { timeout: 120_000 }).toBe(true);
        // The window made so high that, with the ranges' row above the tiles, the third line of tiles begins just under
        // the tiles' room; without that row (it is as high as a line of the view row) it would be on screen.
        const before = await room();
        const line = before.tops[1] - before.tops[0];
        expect(line).toBeGreaterThan(100);
        await page.setViewportSize({ width: 1000, height: 900 + (2 * line - 6) - before.height });
        await expect.poll(async () => (await room()).height).toBe(2 * line - 6);
        await expect.poll(drawn, { timeout: 60_000 }).toBe(true);
        // The third line, on screen before, is taken away once, a moment after the window is lower: watched from there on.
        await expect.poll(async () => (await room()).tops.length, 'the lines of tiles in the room').toBe(2);
        const heights = await page.evaluate(async () => {
            const box = document.querySelector<HTMLElement>('[data-entry-tiles]')!;
            const seen: number[] = [];
            for (let frame = 0; frame < 30; frame++) { seen.push(box.clientHeight * 100 + box.querySelectorAll('.entry-tile').length); await new Promise(resolve => requestAnimationFrame(resolve)); }
            return [...new Set(seen)];
        });
        expect(heights, 'Rule: the tiles\' room and the tiles in it stay as they are once drawn: the ranges\' row keeps its place while pictures are drawn again. Fix: tilePanel.ts awaited()').toHaveLength(1);
    } finally {
        await tiles.stop();
        await stopFigures();
        rmSync(root, { recursive: true, force: true });
    }
});

test('another list (a Clear, another folder) lets go of the tiles\' pictures and requests on their way: the tiles ask afresh (#993)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const files: ScannedFile[] = NAMES.map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    const stopFigures = await bridgeComparison(page, backend!, {});
    // No answer comes (as in the Web version, where a list cleared drops the replies to it).
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, held: () => true });
    const posted = (): Promise<number> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string }> }).__uiSmokePostedMessages.filter(message => message.type === 'tile').length);
    try {
        await showView(page, 'tiles');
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
    await openEntry(page, files, { language: 'en', session: TABLE_READS_NOTHING });
    type Asked = { type: string; requestId: string; file: string };
    const asked = (): Promise<Asked[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Asked[] }).__uiSmokePostedMessages.filter(message => message.type === 'tile'));
    await showView(page, 'tiles');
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
