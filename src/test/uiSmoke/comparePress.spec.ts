/**
 * What is compared is chosen by its number (docs/design-spec.md D11): the cells 0 1 2 3 Other of a recording, or the
 * keys 0–3, give it and take it off; a press on a recording only chooses it, or, beside the tracks, adds it to them.
 * Nothing is given a number by itself.
 */
import { expect, test, type Page } from '@playwright/test';
import { entry100Results, openEntry, roleCell, type ScannedFile } from './entryHelpers';
import { showView } from './viewSwitch';

let scanned: ScannedFile[] | undefined;
test.beforeAll(() => { scanned = entry100Results(); });
test.beforeEach(() => { test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture'); });

const FIX = 'Fix: src/webview/runtime/entry/entryCompared.ts';
const PRESS = `Rule: a press on a recording gives it no number (docs/design-spec.md D11). ${FIX} press()`;
const NUMBER = `Rule: a number is given and taken off by its cell or key alone (docs/design-spec.md D11). ${FIX} put()`;
const rows = (page: Page) => page.locator('[data-entry-rows] tr.entry-row');
interface Entry { slots: Array<string | null>; shown: string[]; focused: string | null }
const entry = (page: Page): Promise<Entry> => page.evaluate(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actionId: 'entry-snapshot', actions: [] } }));
    const messages = (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; renderedUi: { entry: Entry } }> }).__uiSmokePostedMessages;
    return messages.filter(message => message.type === 'comparison-panel-test-snapshot').at(-1)!.renderedUi.entry;
});
const slots = async (page: Page): Promise<Array<string | null>> => (await entry(page)).slots;
const keyOf = async (page: Page, row: number): Promise<string> => (await rows(page).nth(row).getAttribute('data-key'))!;
/** The rows' keys: rows are channels, two to a recording, so every other one is another recording. */
const keysOf = async (page: Page, count: number): Promise<string[]> => Promise.all(Array.from({ length: count }, (_, at) => keyOf(page, at * 2)));
const row = (page: Page, key: string) => page.locator(`[data-entry-rows] tr.entry-row[data-key="${key}"]`);
const name = (page: Page, key: string) => row(page, key).locator('.entry-nm');
const mark = (page: Page, key: string) => row(page, key).locator('[data-action="entry-row-track"]');
const cell = (page: Page, key: string, slot: number) => roleCell(row(page, key), slot);

test('the cells give a number and take it off; the one that had it, and one it is taken off, stay tracks; "other" compares without a number', async ({ page }) => {
    await openEntry(page, scanned!);
    const [a, b, c] = await keysOf(page, 3);
    await name(page, a).click();
    expect(await slots(page), PRESS).toEqual([null, null, null, null]);
    await expect(mark(page, a), 'over the window a press only chooses').toHaveText('＋');
    await cell(page, a, 1).click();
    await expect.poll(() => slots(page), { message: NUMBER }).toEqual([null, a, null, null]);
    await expect(cell(page, a, 1)).toHaveAttribute('aria-pressed', 'true');
    await expect(mark(page, a), 'what is compared is a track').toHaveText('×');
    await cell(page, b, 1).click();
    await expect.poll(() => slots(page), { message: NUMBER }).toEqual([null, b, null, null]);
    await expect(mark(page, a), `Rule: a recording that loses its number keeps its track. ${FIX} set()`).toHaveText('×');
    await cell(page, c, 4).click();
    await expect.poll(async () => (await slots(page)).slice(4)).toEqual([c]);
    await expect(cell(page, c, 4)).toHaveAttribute('aria-pressed', 'true');
    await cell(page, c, 4).click();
    await cell(page, b, 1).click();
    await expect.poll(async () => (await slots(page)).filter(Boolean), { message: NUMBER }).toEqual([]);
    for (const key of [a, b, c]) await expect(mark(page, key)).toHaveText('×');
    // Ctrl+click is ＋ and ×.
    await name(page, c).click({ modifiers: ['Control'] });
    await expect(mark(page, c)).toHaveText('＋');
});

test('0 makes a recording the base; the compared one made the base changes places with it, and the base does not go by its own 0', async ({ page }) => {
    await openEntry(page, scanned!);
    const [a, b] = await keysOf(page, 2);
    await cell(page, a, 0).click();
    await cell(page, b, 1).click();
    await expect.poll(() => slots(page)).toEqual([a, b, null, null]);
    await cell(page, a, 0).click();
    expect(await slots(page), `Rule: the base is changed by another's 0, and never left empty by its own. ${FIX} put()`).toEqual([a, b, null, null]);
    await cell(page, b, 0).click();
    await expect.poll(() => slots(page), { message: `Rule: the base and the compared one change places. ${FIX} makeBase()` }).toEqual([b, a, null, null]);
});

test('↑ and ↓ only choose; 1, ↓, 2 is two recordings compared; a number pressed again takes it off', async ({ page }) => {
    await openEntry(page, scanned!);
    const [a, b] = [await keyOf(page, 0), await keyOf(page, 1)];
    await page.locator('[data-entry-table]').focus();
    await page.keyboard.press('1');
    await page.keyboard.press('ArrowDown');
    await expect.poll(async () => (await entry(page)).focused).toBe(b);
    expect(await slots(page), `Rule: ↑ and ↓ compare nothing (docs/design-spec.md D11). Fix: src/webview/runtime/entry/entryRuntime.ts`).toEqual([null, a, null, null]);
    await page.keyboard.press('2');
    await expect.poll(() => slots(page), { message: NUMBER }).toEqual([null, a, b, null]);
    await page.keyboard.press('2');
    await expect.poll(() => slots(page), { message: NUMBER }).toEqual([null, a, null, null]);
});

test('beside the tracks a press adds nothing to them (#1589); ＋, and Enter on the row the keys are on, add a recording without a number and leave the others', async ({ page }) => {
    await openEntry(page, scanned!, { docked: true });
    const [a, b, c] = await keysOf(page, 3);
    for (const key of [a, b]) {
        await name(page, key).click();
        await expect(mark(page, key), `Rule: beside the tracks a press shows a recording for now, and adds none to them (docs/design-spec.md D11). ${FIX} press()`).toHaveText('＋');
    }
    for (const key of [a, b]) await mark(page, key).click();
    for (const key of [a, b]) await expect(mark(page, key), `Rule: ＋ adds to the tracks, and takes none off (docs/design-spec.md D11). ${FIX} toggle()`).toHaveText('×');
    await name(page, a).click();
    await expect(mark(page, a), 'a press on a track only goes to it').toHaveText('×');
    await page.locator('[data-entry-table]').focus();
    for (let step = 0; step < 4; step++) await page.keyboard.press('ArrowDown');
    await expect.poll(async () => (await entry(page)).focused).toBe(c);
    await expect(mark(page, c)).toHaveText('＋');
    await page.keyboard.press('Enter');
    await expect(mark(page, c)).toHaveText('×');
    expect((await slots(page)).filter(Boolean), PRESS).toEqual([]);
});

test('the compared recording excluded: nothing takes its place, and it is back when that is undone', async ({ page }) => {
    await openEntry(page, scanned!);
    const [first, next] = await keysOf(page, 2);
    await cell(page, first, 1).click();
    await cell(page, next, 2).click();
    await name(page, first).click();
    await page.keyboard.press('Delete');
    await expect(row(page, first)).toHaveCount(0);
    await expect.poll(() => slots(page), { message: `Rule: nothing taken out of the list stays compared, and nothing takes its place by itself. ${FIX} handOver()` }).toEqual([null, null, next, null]);
    await page.locator('[data-action="entry-undo-exclude"]').click();
    await expect.poll(() => slots(page)).toEqual([null, first, next, null]);
    // By the row's own button, with another row picked.
    await name(page, next).click();
    await row(page, first).hover();
    await row(page, first).locator('[data-action="entry-row-exclude"]').click();
    await expect.poll(() => slots(page)).toEqual([null, null, next, null]);
    await page.locator('[data-action="entry-undo-exclude"]').click();
    await expect.poll(() => slots(page)).toEqual([null, first, next, null]);
});

test('a tile stands for every channel of its recording: its cells show the number of the one compared, and its × takes it off', async ({ page }) => {
    await openEntry(page, scanned!);
    const second = await keyOf(page, 1), first = await keyOf(page, 0);
    expect(second).toMatch(/#ch2$/);
    await cell(page, second, 1).click();
    await showView(page, 'tiles');
    const tools = page.locator(`.entry-tile[data-key="${first}"] [data-tile-tools]`);
    await expect(tools.locator('.entry-rbtn-mark'), 'Fix: entryRuntime.ts tileLine()').toHaveText('×');
    await expect(roleCell(tools, 1)).toHaveAttribute('aria-pressed', 'true');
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
    await cell(page, b, 1).click();
    await expect.poll(() => slots(page), { message: 'the base stays the base' }).toEqual([a, b, null, null]);
    await base.selectOption(`row:${b}`);
    await expect.poll(() => slots(page), { message: `Rule: the base and the compared one change places. ${FIX} makeBase()` }).toEqual([b, a, null, null]);
});

for (const width of [1400, 900, 390]) {
    test(`at ${width} px one press gives a number in the table and among the tiles, small ones too`, async ({ page }) => {
        await page.setViewportSize({ width, height: 900 });
        await openEntry(page, scanned!);
        const [a, b, c] = await keysOf(page, 3);
        await cell(page, a, 1).click();
        await expect.poll(async () => (await slots(page))[1], { message: NUMBER }).toBe(a);
        await showView(page, 'tiles');
        const tile = (key: string) => page.locator(`.entry-tile[data-key="${key}"]`);
        await tile(b).locator('[data-tile-caption]').click();
        expect((await slots(page))[1], PRESS).toBe(a);
        await roleCell(tile(b), 1).click();
        await expect.poll(async () => (await slots(page))[1], { message: NUMBER }).toBe(b);
        if (width > 600) await page.locator('[data-action="entry-tiles-size"][data-size="small"]').click();
        await roleCell(tile(c), 4).click();
        await expect.poll(async () => (await slots(page)).slice(4), { message: 'Rule: every cell of a tile can be pressed, and its ▶ is in sight. Fix: src/webview/runtime/common/tileLayout.ts TILE_SIZES' }).toEqual([c]);
        await expect(tile(c).locator('[data-action="entry-row-play"]')).toBeInViewport();
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'nothing is wider than the page').toBeLessThanOrEqual(0);
    });
}

test('a recording taken off the tracks leaves every place its channels were compared in, and ＋ over the list adds it again, without a number', async ({ page }) => {
    await openEntry(page, scanned!);
    // Two rows of one recording: its two channels.
    const [one, two] = [await keyOf(page, 0), await keyOf(page, 1)], file = one.replace(/#ch\d+$/u, '');
    await cell(page, one, 1).click();
    await cell(page, two, 2).click();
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
    await expect(mark(page, one), `Rule: ＋ over the list adds every recording listed. ${FIX} addAll()`).toHaveText('×');
    expect((await slots(page)).filter(Boolean), PRESS).toEqual([]);
});

test('on a narrow page the list that opened by itself stays while recordings are pressed into the tracks, and closes on one that is there already', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openEntry(page, scanned!, { docked: true });
    const list = page.locator('#selection-sidebar'), rule = 'Rule: a list over the figures stays open while recordings are added (docs/design-spec.md D02). Fix: src/webview/runtime/entry/sourcesPanel.ts';
    await expect(list).toBeVisible();
    const keys = await keysOf(page, 3);
    for (const [at, key] of keys.entries()) {
        await name(page, key).click();
        await page.evaluate(files => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: files.map(filePath => ({
            filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
            channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
        })) } })), keys.slice(0, at + 1).map(own => own.replace(/#ch\d+$/u, '')));
        await expect(page.locator('.track-row')).toHaveCount(at + 1);
        await expect(list, rule).toBeVisible();
    }
    await name(page, keys[0]).click();
    await expect(list, rule).toBeHidden();
});
