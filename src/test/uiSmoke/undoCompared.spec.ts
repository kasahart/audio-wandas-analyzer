import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, settled, test, type Page } from './canvasAudit';
import { getStrings } from '../../shared/i18n/strings';
import { fillTemplate } from '../../shared/i18n/strings';
import { entry100Results, openEntry, type ScannedFile } from './entryHelpers';
import { setCondition, showView } from './viewSwitch';

/**
 * What is compared, changed on any screen, is taken back with ↶ and Ctrl+Z and made again with ↷ (#1487,
 * runtime/compare/comparedEdits.ts): the recordings, the base, the band, a time offset, a recording left out, the region.
 */
const RULE = 'Rule: every change of what is compared is one undo (docs/display-rules/R06.md). Fix: src/webview/runtime/compare/comparedEdits.ts, keptComparisons.ts changed()';
const STR = getStrings('en');
const recipe = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as Record<string, unknown>;
let scanned: ScannedFile[] | undefined;
test.beforeAll(() => { scanned = entry100Results(); });

const act = (page: Page, actions: unknown[]): Promise<void> => page.evaluate(list => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actions: list } })); }, actions);
interface EntrySeen { slots: (string | null)[]; excluded: string[] }
const entrySeen = (page: Page): Promise<EntrySeen> => page.evaluate(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actionId: 'undo', actions: [] } }));
    return (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; renderedUi: { entry: EntrySeen } }> }).__uiSmokePostedMessages.filter(message => message.type === 'comparison-panel-test-snapshot').at(-1)!.renderedUi.entry;
});
const compared = async (page: Page): Promise<(string | null)[]> => (await entrySeen(page)).slots.slice(0, 2);
const rows = (page: Page) => page.locator('[data-entry-rows] tr.entry-row');
const pick = async (page: Page, row: number, key: string): Promise<void> => { await rows(page).nth(row).locator('.entry-nm').click(); await page.keyboard.press(key); };
const undo = (page: Page): Promise<void> => page.keyboard.press('Control+z');
const redo = (page: Page): Promise<void> => page.keyboard.press('Control+Shift+z');
/** What was undone or made again, as the page says it. */
const says = (page: Page, said: string, what: string) => expect(page.locator('#task-status'), RULE).toContainText(fillTemplate(STR.stepTravelled, { said, what }));

/** Rows 0 and 2 compared, both tracks of 2 s. */
async function open(page: Page): Promise<string[]> {
    await openEntry(page, scanned!, { recipe, docked: true });
    const keys = await Promise.all([0, 2, 4].map(async at => (await rows(page).nth(at).getAttribute('data-key'))!));
    const paths = await Promise.all([0, 2].map(async at => (await rows(page).nth(at).getAttribute('data-file-path'))!));
    await pick(page, 0, '0');
    await pick(page, 2, '1');
    await expect.poll(() => compared(page)).toEqual(keys.slice(0, 2));
    await page.evaluate(paths => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
    })) } })), paths);
    await expect(page.locator('.track-row')).toHaveCount(2);
    return keys;
}

test('another recording, the base and a recording left out are taken back one by one, in Compare and in the table over it', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const [a, b, c] = await open(page);
    await showView(page, 'compare');
    await pick(page, 4, '1');
    await expect.poll(() => compared(page)).toEqual([a, c]);
    await page.locator('[data-action="step-undo"]').click();
    await expect.poll(() => compared(page), { message: RULE }).toEqual([a, b]);
    await expect(page.locator('#hint-footer')).toContainText(STR.editCompared);
    await page.locator('[data-action="step-redo"]').click();
    await expect.poll(() => compared(page), { message: RULE }).toEqual([a, c]);
    // In the table over the whole window, where the bar is not.
    await showView(page, 'table');
    // The one compared is left out, and nothing takes its place: one undo brings it back with its number.
    await rows(page).nth(4).hover();
    await rows(page).nth(4).locator('[data-action="entry-row-exclude"]').click();
    await expect.poll(async () => (await entrySeen(page)).excluded, { message: RULE }).toEqual([c]);
    const taken = await compared(page);
    expect(taken).not.toEqual([a, c]);
    await undo(page);
    await says(page, STR.stepUndone, STR.editLeftOut);
    await expect.poll(async () => [(await entrySeen(page)).excluded, await compared(page)], { message: RULE }).toEqual([[], [a, c]]);
    await undo(page);
    await expect.poll(() => compared(page), { message: RULE }).toEqual([a, b]);
    await redo(page);
    await redo(page);
    await says(page, STR.stepRedone, STR.editLeftOut);
    await expect.poll(async () => [(await entrySeen(page)).excluded, await compared(page)], { message: RULE }).toEqual([[c], taken]);
});

test('the base chosen in its list is taken back from there', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const [a, b] = await open(page);
    await showView(page, 'table');
    const group = page.locator('[data-action="entry-group"]'), base = page.locator('[data-action="entry-base"]');
    const by = await group.locator('option').evaluateAll(options => options.map(option => (option as HTMLOptionElement).value).find(value => value !== 'none')!);
    await setCondition(page, 'entry-group', by);
    await expect.poll(() => base.locator('option[value^="group:"]').count()).toBeGreaterThan(0);
    const before = await base.inputValue(), wanted = (await base.locator('option[value^="group:"]').first().getAttribute('value'))!;
    await base.focus();
    await base.selectOption(wanted);
    await expect.poll(() => compared(page)).not.toEqual([a, b]);
    await undo(page);
    await says(page, STR.stepUndone, STR.editBase);
    await expect.poll(() => compared(page), { message: RULE }).toEqual([a, b]);
    await expect(base).toHaveValue(before);
    await redo(page);
    await expect(base, RULE).toHaveValue(wanted);
});

test('the band, a time offset dragged and the region are each one undo in Tracks; another folder has nothing to undo', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const [a, b] = await open(page);
    await showView(page, 'tracks');
    await act(page, [{ action: 'set-loop-region', payload: { start: 0.25, end: 0.5 } }]);
    const region = page.locator('#loop-time-display'), offset = page.locator('#offset-val-0');
    await expect(region).toHaveText(/0:00\.50.*0:01\.00/u);
    // A drag in steps, as the pointer's: one edit.
    await settled(page);
    const row = page.locator('.track-row canvas[data-figure]').first(), box = (await row.boundingBox())!;
    const start = { x: box.x + box.width * 0.4, y: box.y + box.height * 0.25 };
    await page.mouse.move(start.x, start.y);
    await page.keyboard.down('Shift');
    await page.mouse.down();
    await page.mouse.move(start.x + box.width * 0.05, start.y, { steps: 3 });
    await page.mouse.move(start.x + box.width * 0.15, start.y, { steps: 3 });
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect(offset).toHaveText(/^\+0\.[1-9]\d*s$/u);
    const moved = (await offset.textContent())!;
    const more = page.locator('#bottom-controls [data-bc-more]');
    await more.locator('summary').first().click();
    const band = page.locator('#bottom-controls [data-stretch="band"] input');
    await band.nth(0).fill('1000');
    await band.nth(1).fill('1500');
    await page.locator('[data-action="play-band-set"]').click();
    await more.locator('summary').first().click();
    const bar = page.locator('#bottom-controls');
    await expect(bar).toContainText('1–1.5 kHz');
    await page.locator('body').evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

    await undo(page);
    await says(page, STR.stepUndone, STR.editBand);
    await expect(bar, RULE).not.toContainText('1–1.5 kHz');
    await expect(offset).toHaveText(moved);
    await undo(page);
    await says(page, STR.stepUndone, STR.editOffset);
    await expect(offset, RULE).not.toHaveText(moved);
    await undo(page);
    await says(page, STR.stepUndone, STR.editRegion);
    await expect(region, RULE).toBeHidden();
    for (let time = 0; time < 3; time++) await redo(page);
    await expect(region, RULE).toHaveText(/0:00\.50.*0:01\.00/u);
    await expect(offset, RULE).toHaveText(moved);
    await expect(bar, RULE).toContainText('1–1.5 kHz');
    await expect.poll(() => compared(page)).toEqual([a, b]);

    // Compare has the region by now; another folder takes it away by itself, which is nothing to undo either.
    await showView(page, 'compare');
    await expect(page.locator('.track-stage-bar .step-chip', { hasText: STR.stepRegion })).toHaveCount(1);
    await page.evaluate(files => window.dispatchEvent(new MessageEvent('message', { data: { type: 'directory-selection', filePaths: files, rootPath: '/other', entry: true } })), scanned!.map(file => file.filePath));
    await expect(page.locator('[data-action="step-undo"]')).toBeDisabled();
    await expect(page.locator('.track-stage-bar .step-chip', { hasText: STR.stepRegion })).toHaveCount(0);
    await settled(page);
    await expect(page.locator('[data-action="step-undo"]'), RULE).toBeDisabled();
});

/** The rows of Tracks: each one's file and its time offset. */
const tracks = (page: Page): Promise<string[][]> => page.locator('.track-row').evaluateAll(all => all.map(row => [row.getAttribute('data-file-path') ?? '', row.querySelector('.track-offset-val')?.textContent ?? '']));
/** The host's answer to the files chosen now. */
async function answered(page: Page): Promise<string[]> {
    return page.evaluate(() => {
        const asked = (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; filePaths: string[] }> }).__uiSmokePostedMessages.filter(message => message.type === 'analyze-selected-files').at(-1)!.filePaths;
        window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: asked.map(filePath => ({
            filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
            channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
        })) } }));
        return asked;
    });
}

test('a recording taken off and brought back stands where it did in Tracks, at its time offset; one that loses its number stays there (#1503, #1558)', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const rule = 'Rule: a track that comes back stands where it did, at its offset. Fix: puttingBack() in src/webview/runtime/tracks/trackActions.ts and compare/keptComparisons.ts';
    await openEntry(page, scanned!, { recipe, docked: true });
    const [a, b] = await Promise.all([0, 2].map(async at => (await rows(page).nth(at).getAttribute('data-file-path'))!));
    await pick(page, 0, '1');
    await answered(page);
    await expect(page.locator('.track-row')).toHaveCount(1);
    await act(page, [{ action: 'set-track-offset', trackIndex: 0, payload: { offsetSeconds: 0.5 } }]);
    await expect.poll(() => tracks(page)).toEqual([[a, '+0.500s']]);
    // Another one takes its number: both are tracks.
    await pick(page, 2, '1');
    const both = [[a, '+0.500s'], [b, '+0.000s']];
    await expect.poll(async () => (await answered(page)).join(), { message: 'Rule: a recording that loses its number keeps its track. Fix: src/webview/runtime/entry/entryCompared.ts' }).toBe([a, b].join());
    await expect.poll(async () => (await tracks(page)), { message: rule }).toEqual(both);
    // The first one taken off by its ×, and that taken back.
    await rows(page).nth(0).locator('[data-action="entry-row-track"]').click();
    expect(await answered(page)).toEqual([b]);
    await expect(page.locator('.track-row')).toHaveCount(1);
    await undo(page);
    expect(await answered(page), rule).toEqual([a, b]);
    await expect.poll(async () => (await tracks(page)), { message: rule }).toEqual(both);
});

test('adding to the tracks by ＋, taking all without a number off, and a number taken off are each one undo (#1558)', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const [a, b, c] = await open(page);
    // (The host answers every change of the files chosen.)
    const files = async (): Promise<string[]> => { await answered(page); return (await tracks(page)).map(([file]) => file); }, own = (key: string): string => key.split('#')[0];
    await rows(page).nth(4).locator('[data-action="entry-row-track"]').click();
    await rows(page).nth(6).locator('[data-action="entry-row-track"]').click();
    await expect.poll(async () => (await files()).length).toBe(4);
    await page.locator('[data-action="tracks-drop-loose"]').click();
    await expect.poll(files, { message: 'Rule: only those without a number go (docs/design-spec.md D11). Fix: src/webview/runtime/tracks/trackRoles.ts' }).toEqual([own(a), own(b)]);
    await expect(page.locator('[data-action="tracks-drop-loose"]')).toHaveCount(0);
    await undo(page);
    await expect.poll(async () => (await files()).length, { message: RULE }).toBe(4);
    await undo(page);
    await expect.poll(files, { message: RULE }).toEqual([own(a), own(b), own(c)]);
    expect(await compared(page)).toEqual([a, b]);
    await pick(page, 2, '1');
    await expect.poll(() => compared(page)).toEqual([a, null]);
    await undo(page);
    await expect.poll(() => compared(page), { message: RULE }).toEqual([a, b]);
});

test('＋ pressed while the list still scrolls a little adds its recording to the tracks: the press is not lost (#1483)', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await openEntry(page, scanned!, { recipe });
    const wrap = page.locator('.entry-table-wrap');
    // Rows are drawn in a window that moves with the scroll: 20 px on, the first row of it goes.
    const height = await rows(page).first().evaluate(row => row.getBoundingClientRect().height);
    await wrap.evaluate((element, top) => { element.scrollTo(0, top); }, height * 35 - 10);
    await settled(page);
    const pressed = await wrap.evaluate(element => {
        const top = element.getBoundingClientRect().top + 200;
        const button = [...element.querySelectorAll('[data-action="entry-row-track"]')].find(one => one.getBoundingClientRect().top > top)!, box = button.getBoundingClientRect();
        return { file: button.closest('tr')!.getAttribute('data-file-path')!, x: box.x + box.width / 2, y: box.top + 2 };
    });
    const first = await rows(page).first().getAttribute('data-key');
    await page.mouse.move(pressed.x, pressed.y);
    await page.mouse.down();
    await wrap.evaluate(element => { element.scrollBy(0, 20); }); // (The pointer is still over the button, lower on it.)
    await expect.poll(() => rows(page).first().getAttribute('data-key'), { message: 'the rows are drawn anew under the press' }).not.toBe(first);
    await page.mouse.up();
    await expect.poll(() => page.locator('[data-entry-rows] tr.entry-row.is-shown').first().getAttribute('data-file-path').then(file => [file]), { message: 'Rule: a row kept is not moved, or its button loses the click. Fix: writeKeptRows() in src/webview/runtime/entry/keptRows.ts' }).toEqual([pressed.file]);
});
