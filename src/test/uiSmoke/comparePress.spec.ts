/**
 * What is compared is chosen by pressing it (docs/design-spec.md D11): a recording pressed is the compared one in the
 * place of the one compared now, ＋ adds, × takes off, and the base stands over the list with a field to change it.
 */
import { expect, test, type Page } from '@playwright/test';
import { entry100Results, openEntry, type ScannedFile } from './entryHelpers';
import { showView } from './viewSwitch';

let scanned: ScannedFile[] | undefined;
test.beforeAll(() => { scanned = entry100Results(); });
test.beforeEach(() => { test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture'); });

const FIX = 'Fix: src/webview/runtime/entry/entryCompared.ts';
const PRESS = `Rule: a recording pressed is the compared one, in the place of the one compared now (docs/design-spec.md D11). ${FIX} press()`;
const rows = (page: Page) => page.locator('[data-entry-rows] tr.entry-row');
const slots = (page: Page): Promise<Array<string | null>> => page.evaluate(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actionId: 'entry-snapshot', actions: [] } }));
    const messages = (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; renderedUi: { entry: { slots: Array<string | null> } } }> }).__uiSmokePostedMessages;
    return messages.filter(message => message.type === 'comparison-panel-test-snapshot').at(-1)!.renderedUi.entry.slots;
});
const keyOf = async (page: Page, row: number): Promise<string> => (await rows(page).nth(row).getAttribute('data-key'))!;
/** The rows' keys: rows are channels, two to a recording, so every other one is another recording. */
const keysOf = async (page: Page, count: number): Promise<string[]> => Promise.all(Array.from({ length: count }, (_, at) => keyOf(page, at * 2)));
const row = (page: Page, key: string) => page.locator(`[data-entry-rows] tr.entry-row[data-key="${key}"]`);
const name = (page: Page, key: string) => row(page, key).locator('.entry-nm');
const mark = (page: Page, key: string) => row(page, key).locator('[data-action="entry-row-track"]');
const current = (page: Page) => page.locator('[data-entry-rows] tr.entry-row.is-compared');

test('a recording pressed is the compared one in the place of the last; ＋ adds up to a fourth without a number; one compared already becomes the current one and none leaves; × takes one off', async ({ page }) => {
    await openEntry(page, scanned!);
    const [a, b, c, d, e] = await keysOf(page, 5);
    await name(page, a).click();
    await expect.poll(() => slots(page), { message: PRESS }).toEqual([null, a, null, null]);
    await name(page, b).click();
    await expect.poll(() => slots(page), { message: PRESS }).toEqual([null, b, null, null]);
    await mark(page, c).click();
    await mark(page, d).click();
    await mark(page, e).click();
    await expect.poll(() => slots(page), { message: `Rule: ＋ adds one more, the others stay; from the fourth without a number. ${FIX} toggle()` }).toEqual([null, b, c, d, e]);
    await expect(row(page, d).locator('.entry-badge')).toHaveText('3');
    await expect(row(page, e).locator('.entry-badge')).toHaveClass(/entry-slot-more/);
    await expect(row(page, e).locator('.entry-badge')).not.toHaveText(/\d/);
    // Pressing one of them only makes it the current one; the next one pressed takes that one's place.
    await name(page, c).click();
    await expect(current(page)).toHaveAttribute('data-key', c);
    expect(await slots(page), PRESS).toEqual([null, b, c, d, e]);
    await name(page, a).click();
    await expect.poll(() => slots(page), { message: PRESS }).toEqual([null, b, a, d, e]);
    await mark(page, e).click();
    await expect.poll(async () => (await slots(page)).slice(0, 4)).toEqual([null, b, a, d]);
    expect((await slots(page)).slice(4).filter(Boolean)).toEqual([]);
    // Ctrl+click is ＋ and ×.
    await name(page, c).click({ modifiers: ['Control'] });
    await expect.poll(async () => (await slots(page)).includes(c)).toBe(true);
    expect((await slots(page)).slice(0, 4)).toEqual([null, b, a, d]);
});

test('↓ compares the row it stops on; 1, ↓, 2 is two recordings compared, however long ↓ took', async ({ page }) => {
    await openEntry(page, scanned!);
    const [a, b, c] = [await keyOf(page, 0), await keyOf(page, 1), await keyOf(page, 2)];
    await page.locator('[data-entry-table]').focus();
    await page.keyboard.press('1');
    for (const key of [b, c]) {
        await page.keyboard.press('ArrowDown');
        await expect.poll(() => slots(page), { message: `Rule: ↑ and ↓ compare the row they stop on. ${FIX} settle()` }).toEqual([null, key, null, null]);
    }
    await page.keyboard.press('2');
    await expect.poll(() => slots(page), { message: `Rule: a row only passed by leaves its place to the one that was there. ${FIX} put()` }).toEqual([null, a, c, null]);
});

test('a recording pressed is meant, one the keys rest on may be passed by: press, ↓, 2 keeps both', async ({ page }) => {
    await openEntry(page, scanned!);
    const [a, b] = [await keyOf(page, 0), await keyOf(page, 1)];
    await name(page, a).click();
    await page.locator('[data-entry-table]').focus();
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => slots(page)).toEqual([null, b, null, null]);
    await page.keyboard.press('2');
    await expect.poll(() => slots(page), { message: `Rule: a recording pressed is not lost to ↓ and a number. ${FIX} press()` }).toEqual([null, a, b, null]);
});

test('a number, × and Undo act on what is seen, whatever ↓ had just begun', async ({ page }) => {
    await openEntry(page, scanned!);
    const [a, b, c] = [await keyOf(page, 0), await keyOf(page, 1), await keyOf(page, 2)];
    await page.locator('[data-entry-table]').focus();
    // Faster than the keys settle: 1, ↓, 2, ↓ compares the third in the second's place.
    await page.evaluate(() => {
        const table = document.querySelector('[data-entry-table]')!;
        for (const key of ['1', 'ArrowDown', '2', 'ArrowDown']) table.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
    await expect.poll(() => slots(page), { message: `Rule: the row given a number is the compared one. ${FIX} put()` }).toEqual([null, a, c, null]);
    // ↓ onto a compared row and T at once: it is off, and stays off.
    await mark(page, b).click();
    await expect.poll(() => slots(page)).toEqual([null, a, c, b]);
    await name(page, a).click();
    await page.evaluate(() => {
        const table = document.querySelector('[data-entry-table]')!;
        for (const key of ['ArrowDown', 't']) table.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    });
    await expect.poll(() => slots(page)).toEqual([null, a, c, null]);
    await page.waitForTimeout(300);
    expect(await slots(page), `Rule: a row just taken off is not compared again by a key pressed before. ${FIX} set()`).toEqual([null, a, c, null]);
});

test('the compared recording excluded from another row: Undo compares it again', async ({ page }) => {
    await openEntry(page, scanned!);
    const [a, b] = await keysOf(page, 2);
    await page.locator('[data-action="entry-base"]').selectOption(`row:${b}`);
    await name(page, a).click();
    await name(page, b).click();
    await row(page, a).hover();
    await row(page, a).locator('[data-action="entry-row-exclude"]').click();
    await expect.poll(async () => (await slots(page)).includes(a)).toBe(false);
    await page.locator('[data-action="entry-undo-exclude"]').click();
    await expect.poll(() => slots(page), { message: 'Rule: Undo brings back the one that was compared. Fix: entryRuntime.ts entry-undo-exclude' }).toEqual([b, a, null, null]);
});

test('a tile stands for every channel of its recording: its × takes off the one compared', async ({ page }) => {
    await openEntry(page, scanned!);
    const second = await keyOf(page, 1), first = await keyOf(page, 0);
    expect(second).toMatch(/#ch2$/);
    await name(page, second).click();
    await showView(page, 'tiles');
    const tools = page.locator(`.entry-tile[data-key="${first}"] [data-tile-tools]`);
    await expect(tools.locator('.entry-rbtn-mark'), 'Fix: entryRuntime.ts tileLine()').toHaveText('×');
    await expect(tools.locator('.entry-badge')).toHaveText('1');
    await tools.locator('.entry-rbtn-mark').click();
    await expect.poll(() => slots(page)).toEqual([null, null, null, null]);
});

test('the base is changed in the field over the list; one compared made the base changes places with it', async ({ page }) => {
    await openEntry(page, scanned!);
    const [a, b] = await keysOf(page, 2);
    const base = page.locator('[data-action="entry-base"]');
    await expect(base).toBeVisible();
    await base.selectOption(`row:${a}`);
    await expect.poll(() => slots(page)).toEqual([a, null, null, null]);
    await name(page, b).click();
    await expect.poll(() => slots(page), { message: 'the base stays the base' }).toEqual([a, b, null, null]);
    // The base pressed is not compared with itself.
    await name(page, a).click();
    expect(await slots(page)).toEqual([a, b, null, null]);
    await base.selectOption(`row:${b}`);
    await expect.poll(() => slots(page), { message: `Rule: the base and the compared one change places. ${FIX} makeBase()` }).toEqual([b, a, null, null]);
});

test('the compared recording excluded: the next one is compared in its place, and it is back when that is undone', async ({ page }) => {
    await openEntry(page, scanned!);
    const [first, next] = [await keyOf(page, 0), await keyOf(page, 1)];
    await name(page, first).click();
    await page.keyboard.press('Delete');
    await expect(row(page, first)).toHaveCount(0);
    await expect.poll(() => slots(page), { message: 'Rule: nothing taken out of the list stays the compared one. Fix: entryRuntime.ts excludeFocused()' }).toEqual([null, next, null, null]);
    await page.locator('[data-action="entry-undo-exclude"]').click();
    await expect.poll(() => slots(page)).toEqual([null, first, null, null]);
    // Taken out again: a number given to the next one does not bring it back.
    await page.keyboard.press('Delete');
    await expect.poll(() => slots(page)).toEqual([null, next, null, null]);
    await page.keyboard.press('2');
    await expect.poll(() => slots(page), { message: 'Rule: a recording taken out is not compared again by a number given to another. Fix: entryRuntime.ts excludeFocused()' }).toEqual([null, null, next, null]);
});

test('the compared recording excluded beside one compared already: its place is left empty, and both are back when that is undone', async ({ page }) => {
    await openEntry(page, scanned!);
    const [first, next] = [await keyOf(page, 0), await keyOf(page, 1)];
    await name(page, first).click();
    await row(page, next).locator('[data-action="entry-row-track"]').click();
    await expect.poll(() => slots(page)).toEqual([null, first, next, null]);
    await name(page, first).click();
    await page.keyboard.press('Delete');
    await expect.poll(() => slots(page), { message: 'Rule: nothing taken out of the list stays compared. Fix: src/webview/runtime/entry/entryCompared.ts handOver()' }).toEqual([null, null, next, null]);
    await page.locator('[data-action="entry-undo-exclude"]').click();
    await expect.poll(() => slots(page)).toEqual([null, first, next, null]);
});

for (const width of [1400, 900, 390]) {
    test(`at ${width} px one press changes what is compared in the table and among the tiles`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await openEntry(page, scanned!);
        const [a, b] = await keysOf(page, 2);
        await name(page, a).click();
        await expect.poll(async () => (await slots(page))[1], { message: PRESS }).toBe(a);
        await showView(page, 'tiles');
        await page.locator(`.entry-tile[data-key="${b}"] [data-tile-caption]`).click();
        await expect.poll(async () => (await slots(page))[1], { message: PRESS }).toBe(b);
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'nothing is wider than the page').toBeLessThanOrEqual(0);
    });
}

test('a row compared but not the one compared now, excluded by its own button, is compared no more; undone, it is again', async ({ page }) => {
    await openEntry(page, scanned!);
    const [first, next] = await keysOf(page, 2);
    await name(page, first).click();
    await row(page, next).locator('[data-action="entry-row-track"]').click();
    await expect.poll(() => slots(page)).toEqual([null, first, next, null]);
    await name(page, next).click();
    // (The picked row is another: this is the row's own 除外, not Delete.)
    await row(page, first).hover();
    await row(page, first).locator('[data-action="entry-row-exclude"]').click();
    await expect.poll(() => slots(page), { message: `Rule: nothing taken out of the list stays compared. ${FIX} handOver()` }).toEqual([null, null, next, null]);
    await page.locator('[data-action="entry-undo-exclude"]').click();
    await expect.poll(() => slots(page)).toEqual([null, first, next, null]);
});

test('a recording taken off the tracks leaves every place its channels were compared in, and ＋ over the list adds it again', async ({ page }) => {
    await openEntry(page, scanned!);
    // Two rows of one recording: its two channels.
    const [one, two] = [await keyOf(page, 0), await keyOf(page, 1)], file = one.replace(/#ch\d+$/u, '');
    for (const key of [one, two]) await row(page, key).locator('[data-action="entry-row-track"]').click();
    await expect.poll(() => slots(page)).toEqual([null, one, two, null]);
    await page.evaluate(filePath => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: [{
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
    }] } })), file);
    await page.locator('[data-action="remove-track"]').first().dispatchEvent('click');
    await expect.poll(() => slots(page), { message: 'Rule: a recording taken off the tracks is compared in no place. Fix: entryRuntime.ts trackRemoved()' }).toEqual([null, null, null, null]);
    // (So many recordings are asked about first.)
    await page.locator('[data-action="entry-tracks-all"]').click();
    await page.locator('[data-action="entry-tracks-all-go"]').click();
    await expect.poll(async () => (await slots(page)).filter(key => key?.startsWith(file)).length, { message: `Rule: ＋ over the list adds every recording listed. ${FIX} addAll()` }).toBe(1);
});
