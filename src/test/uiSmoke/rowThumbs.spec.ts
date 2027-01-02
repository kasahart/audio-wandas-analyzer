import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { backendRequired, entry100Metadata, entry100Results, openEntry, pickCsv, type ScannedFile } from './entryHelpers';
import { setCondition } from './viewSwitch';
import { bridgeComparison, bridgeTiles, RealBackend } from './realBackend';
import { getStrings } from '../../shared/i18n/strings';
import { ENTRY_ROW_HEIGHT } from '../../webview/runtime/common/listSizes';
import { THUMB_NAME_LEAST_PX } from '../../webview/runtime/common/rowThumbs';
import { SESSION_VERSION } from '../../webview/runtime/entry/entrySession';
import { LARGE_BASE } from '../../webview/runtime/common/unaskedLimit';

/**
 * The small spectrogram at the left of each row of the folder table (runtime/common/rowThumbs.ts), through the REAL backend
 * and the extension's own tile host: the rows in view get the picture the tile view keeps, the table reads no
 * recording that is not in view and never more than the project reads unasked, and Pictures takes them off.
 */
const STR = getStrings('en');
const RATE = 8000;
const COUNT = 60;
const RULE = 'Rule: the table\'s small pictures are asked for only for the rows in view, once the table rests, and for no more recordings at a time than the project reads unasked (docs/display-rules.md R1, LARGE_BASE).';
const FIX = 'Fix: src/webview/runtime/common/rowThumbs.ts (rowsInView, thumbsToAsk), entryRuntime.ts placeThumbs() and tilePanel.ts askMore()';
let folder = '';
let backend: RealBackend | undefined;
let backendError = '';
const NAMES = Array.from({ length: COUNT }, (_, index) => `fan_${String(index + 1).padStart(3, '0')}.wav`);

function wav(amplitude: number, hz: number): Buffer {
    const data = Buffer.alloc(RATE * 2);
    for (let index = 0; index < RATE; index++) data.writeInt16LE(Math.round(amplitude * 32767 * Math.sin(2 * Math.PI * hz * index / RATE)), index * 2);
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
    head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}

test.beforeAll(() => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'awa-thumbs-'));
    NAMES.forEach((name, index) => writeFileSync(path.join(folder, name), wav(0.01 * (index + 1), 300 + 50 * index)));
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

interface Thumbs { hosts: Array<{ file: string; drawn: boolean; top: number; bottom: number; left: number; height: number }>; view: { top: number; bottom: number }; column: boolean; layerHidden: boolean }
const thumbs = (page: Page): Promise<Thumbs> => page.evaluate(() => {
    const wrap = document.querySelector<HTMLElement>('.entry-table-wrap')!.getBoundingClientRect();
    const headBottom = document.querySelector<HTMLElement>('[data-entry-head]')!.getBoundingClientRect().bottom;
    const layer = document.querySelector<HTMLElement>('[data-entry-thumbs]')!;
    return {
        hosts: [...layer.querySelectorAll<HTMLElement>('.entry-thumb')].map(host => { const box = host.getBoundingClientRect(); return { file: host.dataset.filePath ?? '', drawn: host.classList.contains('is-drawn') && !!host.querySelector('canvas[data-figure]'), top: box.top, bottom: box.bottom, left: box.left, height: box.height }; }),
        view: { top: headBottom, bottom: wrap.bottom }, column: !!document.querySelector('[data-entry-thumb-head]'), layerHidden: layer.hidden,
    };
});
const tileMessages = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; file?: string }> }).__uiSmokePostedMessages.filter(message => message.type === 'tile').map(message => message.file ?? ''));

test('the rows in view have their recording\'s small spectrogram; no row out of view is read, never more than the limit at a time; Pictures takes them off and is remembered', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const files: ScannedFile[] = NAMES.map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession });
    try {
        // A place for each row in view from the start (a quiet frame until its picture is drawn), in a column of its own.
        await expect.poll(async () => (await thumbs(page)).hosts.length, { message: `the rows in view have a place for their picture. ${FIX}` }).toBeGreaterThan(20);
        const first = await thumbs(page);
        expect(first.column).toBe(true);
        expect(first.hosts.length, 'not a place for every row of the folder').toBeLessThan(COUNT);
        for (const host of first.hosts) {
            // (The row is in view, cut or whole, as rowsInView counts it: its picture stands a few px inside it.)
            const inset = (ENTRY_ROW_HEIGHT - host.height) / 2;
            expect(host.bottom + inset, 'in view').toBeGreaterThan(first.view.top);
            expect(host.top - inset).toBeLessThan(first.view.bottom);
            expect(host.height, 'lower than a row').toBeLessThanOrEqual(ENTRY_ROW_HEIGHT - 2);
        }
        for (const height of await page.locator('[data-entry-rows] tr.entry-row').evaluateAll(rows => rows.slice(0, 12).map(row => row.getBoundingClientRect().height))) {
            expect(height, 'Rule: a row is ENTRY_ROW_HEIGHT tall whatever it holds (R10, #781). Fix: rowThumbs.ts THUMB, entryPicturesStyles.ts .entry-thumb').toBe(ENTRY_ROW_HEIGHT);
        }
        // Rested, the rows in view are asked for: those only, and no more than the limit.
        const inView = first.hosts.map(host => host.file);
        const most = Math.min(inView.length, LARGE_BASE);
        await expect.poll(() => new Set(tiles.asked).size, { timeout: 120_000, message: `${RULE} ${FIX}` }).toBe(most);
        expect([...new Set(tiles.asked)].sort(), `${RULE} The rows asked for are the first in view. ${FIX}`).toEqual(inView.slice(0, most).sort());
        await expect.poll(async () => (await thumbs(page)).hosts.filter(host => host.drawn).length, { timeout: 120_000, message: 'each row asked for drew its picture (the figure service\'s, of the kept tile picture)' }).toBe(most);
        expect(new Set(tiles.asked).size, `${RULE} Nothing more was asked while the pictures were drawn. ${FIX}`).toBe(most);
        // The pointer goes through a picture to its row.
        const third = (await thumbs(page)).hosts[2];
        await page.mouse.click(third.left + 20, (third.top + third.bottom) / 2);
        await expect(page.locator('[data-entry-rows] tr.entry-row.is-focused')).toHaveAttribute('data-file-path', third.file);

        // Scrolled: the rows that came into view are asked for once the table rests, and still none that never was in view.
        await page.locator('.entry-table-wrap').evaluate((wrap, rows) => { wrap.scrollTop = rows * 24; }, 12);
        await expect.poll(async () => (await thumbs(page)).hosts.every(host => host.drawn), { timeout: 120_000, message: 'the rows now in view drew their pictures' }).toBe(true);
        const second = (await thumbs(page)).hosts.map(host => host.file);
        const seen = new Set([...inView, ...second]);
        expect(seen.size, 'the table was not scrolled to its end').toBeLessThan(COUNT);
        for (const file of new Set(tiles.asked)) expect(seen.has(file), `${RULE} ${path.basename(file)} was never in view. ${FIX}`).toBe(true);
        const askedSoFar = tiles.asked.length;
        expect(askedSoFar, 'a picture kept is not asked for twice').toBe(new Set(tiles.asked).size);

        // Tiles and back: the pictures are the same kept ones, so the rows in view are drawn again without a read.
        await page.locator('#arrange-switch [data-stop="tiles"]').click();
        await expect(page.locator('[data-entry-thumbs]')).toBeHidden();
        await expect.poll(async () => page.locator('.entry-tile canvas[data-figure]').count(), { timeout: 60_000 }).toBeGreaterThan(4);
        const afterTiles = new Set(tiles.asked);
        await page.locator('#arrange-switch [data-stop="table"]').click();
        await expect.poll(async () => { const now = await thumbs(page); return now.hosts.length > 0 && now.hosts.every(host => host.drawn || !afterTiles.has(host.file)); }, { timeout: 60_000, message: 'Rule: the table\'s pictures are the tile view\'s kept ones. Fix: tilePanel.ts thumbs (the one store)' }).toBe(true);
        expect(tiles.asked.length, 'a picture kept is not asked for twice, whichever arrangement asked first').toBe(new Set(tiles.asked).size);

        // Pictures off: the column and the pictures go, nothing more is read, and the folder's session remembers it.
        const pictures = page.locator('[data-action="entry-pictures"]');
        await expect(pictures).toBeChecked();
        await pictures.uncheck();
        await expect(page.locator('[data-entry-thumbs]')).toBeHidden();
        // (Counted once they are off: until then the rows the tiles had not asked for are still read, one at a time.)
        const before = tiles.asked.length;
        expect((await thumbs(page)).column).toBe(false);
        await page.locator('.entry-table-wrap').evaluate(wrap => { wrap.scrollTop = wrap.scrollHeight; });
        await expect.poll(async () => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; session?: { pictures?: boolean } }> }).__uiSmokePostedMessages.filter(message => message.type === 'entry-save-session').at(-1)?.session?.pictures),
            { timeout: 15_000, message: 'Fix: entryRuntime.ts sessionOf() writes pictures: false' }).toBe(false);
        expect(tiles.asked.length, 'Rule: with Pictures off the table reads no recording. Fix: entryRuntime.ts picturesOn()').toBe(before);
        // Beside the tracks the table has no room for them.
        await pictures.check();
        await expect.poll(async () => (await thumbs(page)).column).toBe(true);
        await page.locator('#arrange-switch [data-stop="tracks"]').click();
        await expect(page.locator('#entry-screen')).not.toHaveClass(/is-max/);
        await expect(page.locator('[data-entry-thumbs]')).toBeHidden();
        expect((await thumbs(page)).column, 'Rule: the side panel\'s table has no pictures\' column. Fix: entryRuntime.ts picturesOn()').toBe(false);
    } finally {
        await tiles.stop();
        const failures = await stopFigures();
        expect(failures, 'the backend refused no request').toEqual([]);
    }
});

test('a folder whose session has the pictures off opens with none: no column, Pictures unticked, and no recording is asked for', async ({ page }) => {
    const scanned = entry100Results();
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await openEntry(page, scanned!, { session: { version: SESSION_VERSION, pictures: false } });
    await expect(page.locator('[data-action="entry-pictures"]')).not.toBeChecked();
    await expect(page.locator('[data-entry-thumb-head]')).toHaveCount(0);
    await page.locator('.entry-table-wrap').evaluate(wrap => { wrap.scrollTop = 600; });
    // Past the table's rest (THUMB_REST_MS), after which a picture wanted would have been asked for.
    await page.waitForTimeout(600);
    expect(await tileMessages(page), 'Rule: with Pictures off the table reads no recording. Fix: entryRuntime.ts picturesOn()').toEqual([]);
});

/** A CSV's value and group beside the file's own columns: the widest table a folder has. */
const withColumns = async (page: Page): Promise<void> => {
    await pickCsv(page, 'motor.csv', entry100Metadata());
    await setCondition(page, 'entry-value', 'csv:temp_c');
    await setCondition(page, 'entry-group', 'csv:line');
};

test('a table too narrow for the pictures beside the file names shows none and says why; widened, they are back', async ({ page }) => {
    const scanned = entry100Results();
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEntry(page, scanned!);
    const head = page.locator('[data-entry-thumb-head]');
    const pictures = page.locator('[data-action="entry-pictures"]');
    await expect(head).toHaveCount(1);
    const nameWidth = (): Promise<number> => page.locator('[data-entry-head] th[data-column="name"]').evaluate(cell => cell.getBoundingClientRect().width);
    expect(await nameWidth(), 'beside the pictures the name keeps its room').toBeGreaterThanOrEqual(THUMB_NAME_LEAST_PX);
    // As narrow as a side panel, with a value and a group of a CSV: the columns leave the name less than it needs beside the pictures.
    await withColumns(page);
    await page.setViewportSize({ width: 400, height: 900 });
    await expect(head, `Rule: the pictures are shown only where the file's name keeps ${THUMB_NAME_LEAST_PX} px beside them. Fix: entryRuntime.ts fitPictures()`).toHaveCount(0);
    await expect(page.locator('[data-entry-thumbs]')).toBeHidden();
    await expect(pictures, 'the choice stays, greyed').toBeChecked();
    await expect(pictures).toBeDisabled();
    await expect(page.locator('[data-entry-pictures]')).toHaveAttribute('data-hint', STR.hintCondPicturesNoRoom);
    await page.setViewportSize({ width: 1400, height: 900 });
    await expect(head).toHaveCount(1);
    await expect(pictures).toBeEnabled();
    await expect(page.locator('[data-entry-pictures]')).toHaveAttribute('data-hint', STR.hintCondPictures);
});

test('at any width of a narrow window the table settles on pictures or none, and the page goes on answering', async ({ page }) => {
    const scanned = entry100Results();
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1400, height: 700 });
    await openEntry(page, scanned!, { language: 'ja' });
    await withColumns(page);
    await expect(page.locator('[data-entry-thumb-head]')).toHaveCount(1);
    const RULE = 'Rule: whether the pictures have room is settled once for a width of the table: with them and without them the columns measure differently, and the table must not go back and forth between the two. Fix: entryRuntime.ts fitPictures()';
    for (let width = 960; width >= 300; width -= 10) {
        await page.setViewportSize({ width, height: 700 });
        const answered = await Promise.race([
            page.evaluate(() => new Promise<string>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve('answered'))))),
            new Promise<string>(resolve => setTimeout(() => resolve('no answer in 5 s'), 5000)),
        ]);
        expect(answered, `${RULE} (window ${width} px wide)`).toBe('answered');
    }
});
