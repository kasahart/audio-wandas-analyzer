import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { backendRequired, openEntry, roleCell, type ScannedFile } from './entryHelpers';
import { bridgeComparison, RealBackend, runFixture } from './realBackend';
import { openStaticPage, tinyWav } from './staticPage';
import { ADD_MENU, KEPT_MENU, pressInMenu, setCondition, showView } from './viewSwitch';

/**
 * A comparison kept under a name and gone back to (#1479, runtime/compare/keptComparisons.ts): its recordings, base,
 * region, band and steps come back with one press, ↶ takes them back at once, the folder's session keeps it, and one
 * whose recording is not listed says which and changes nothing.
 */
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const menu = (page: Page) => page.locator(KEPT_MENU);
const kept = (page: Page) => menu(page).locator('.kept-go');
type Saved = { type: string; session: Record<string, unknown> };
const lastSaved = (page: Page): Promise<Record<string, unknown> | undefined> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Saved[] }).__uiSmokePostedMessages.filter(message => message.type === 'entry-save-session').at(-1)?.session);
const slots = async (page: Page): Promise<(string | null)[]> => (await page.evaluate(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actionId: 'kept', actions: [] } }));
    return (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; renderedUi: { entry: { slots: (string | null)[] } } }> }).__uiSmokePostedMessages.filter(message => message.type === 'comparison-panel-test-snapshot').at(-1)!.renderedUi.entry.slots;
})).map(key => key && path.basename(key));
/** The recordings' tracks as the host analysed them (3 s at 16 kHz). */
const analysed = (page: Page, shown: readonly string[]): Promise<boolean> => page.evaluate(results => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results } })), shown.map(filePath => ({
    filePath, fileName: path.basename(filePath), audioSource: '', sampleRateHz: 16000, durationSeconds: 3, channelCount: 1, sampleCount: 48000,
    channels: [{ label: 'ch1', peakAbsolute: 0.1, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 1.1], maxT: [0.4, 1.4], absolutePeak: 0.1 } }],
})));
const press = async (page: Page, name: string, key: string): Promise<void> => {
    await page.locator('#entry-dock tr.entry-row', { hasText: name }).locator('.entry-nm').click();
    await page.keyboard.press(key);
};
const region = (page: Page) => page.locator('#loop-time-display');
async function openMenu(page: Page): Promise<void> {
    if (!await menu(page).evaluate(element => (element as HTMLDetailsElement).open)) await menu(page).locator('summary').click();
}
async function type(page: Page, stretch: 'region' | 'band', from: string, to: string): Promise<void> {
    const more = page.locator('#bottom-controls [data-bc-more]');
    if (!await more.evaluate(element => (element as HTMLDetailsElement).open)) await more.locator('summary').first().click();
    const typed = page.locator(`#bottom-controls [data-stretch="${stretch}"] input[type="text"], #bottom-controls [data-stretch="${stretch}"] input[type="number"], #bottom-controls [data-stretch="${stretch}"] input:not([type])`);
    await typed.nth(0).fill(from);
    await typed.nth(1).fill(to);
    await page.locator(`[data-action="play-${stretch}-set"]`).click();
    await more.locator('summary').first().click();
}

test('a comparison kept under a name comes back whole with one press, goes with one undo, and is there when the folder opens again', async ({ page }) => {
    test.setTimeout(180_000);
    page.setDefaultTimeout(15_000);
    const folder = mkdtempSync(path.join(tmpdir(), 'kept-ui-'));
    let backend: RealBackend | undefined;
    try {
        const written = runFixture(path.join('src', 'test', 'fixtures', 'stackPair', 'generate.py'), [folder]);
        if (!written.out && backendRequired()) throw new Error(`the Python backend is required here but the stackPair fixture could not be written: ${written.error}`);
        test.skip(!written.out, `no Python backend: ${written.error}`);
        const recipe = JSON.parse(readFileSync(path.join(repoRoot, 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as Record<string, unknown>;
        backend = new RealBackend();
        const files: ScannedFile[] = [];
        for (const filePath of written.out!.trim().split('\n')) files.push({ filePath, result: await backend.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) });
        const at = (name: string): string => files.find(file => path.basename(file.filePath) === name)!.filePath;
        await page.setViewportSize({ width: 1400, height: 900 });
        await openEntry(page, files, { language: 'en', recipe, headers: null });
        const stop = await bridgeComparison(page, backend, recipe);

        await openMenu(page);
        await expect(menu(page).locator('[data-action="kept-keep"]'), 'nothing compared is nothing to keep').toBeDisabled();
        await page.keyboard.press('Escape');
        await press(page, 'base.wav', '0');
        await press(page, 'differs.wav', '1');
        await analysed(page, [at('base.wav'), at('differs.wav')]);
        await showView(page, 'compare');
        await type(page, 'region', '1', '2');
        await type(page, 'band', '1000', '1500');
        await expect(region(page)).toHaveText(/0:01\.00.*0:02\.00/u);
        const step = page.locator('.track-stage-bar');
        await step.locator('[data-action="step-settings"]').first().click();
        await step.locator('[data-step-param="cutoff"]').fill('30');
        await step.locator('[data-action="step-apply"]').click();

        await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actionId: 'offset', actions: [{ action: 'set-track-offset', trackIndex: 1, payload: { offsetSeconds: 0.25 } }] } })));
        await expect(page.locator('.track-stage')).toContainText('+0.250 s');

        await openMenu(page);
        await expect(page.locator('#kept-new-name')).toHaveValue(/^differs\S* vs base\S*$/u);
        await page.locator('#kept-new-name').fill('night run');
        await page.keyboard.press('Enter');
        await expect(kept(page)).toHaveText(/✓ night run.*differs.* against base.* · Region 1.*2.* · Band 1.*1\.5 kHz/u);
        // Renamed with the pen; the menu stays open for it, and Esc gives up a new name before it closes the menu.
        await menu(page).locator('[data-action="kept-rename"]').click();
        await page.locator('[data-kept-rename]').fill('no');
        await page.keyboard.press('Escape');
        await expect(kept(page)).toContainText('night run');
        await menu(page).locator('[data-action="kept-rename"]').click();
        await page.locator('[data-kept-rename]').fill('Night <1>');
        await page.keyboard.press('Enter');
        await expect(kept(page).locator('.kept-title')).toHaveText('✓ Night <1>');
        if (process.env.KEPT_SHOT) await page.screenshot({ path: `${process.env.KEPT_SHOT}-menu.png` });
        await page.keyboard.press('Escape');

        // Another recording, the whole of it, no band and the step as it was.
        await press(page, 'same.wav', '1');
        await analysed(page, [at('base.wav'), at('same.wav')]);
        await expect(page.locator('.track-stage')).not.toContainText('+0.250 s');
        await page.locator('.track-stage').click({ position: { x: 3, y: 3 } });
        await page.locator('[data-action="play-region-clear"]').click();
        await page.locator('[data-action="play-band-clear"]').click();
        await step.locator('[data-action="step-settings"]').first().click();
        await step.locator('[data-step-param="cutoff"]').fill('50');
        await step.locator('[data-action="step-apply"]').click();
        await showView(page, 'table');
        await openMenu(page);
        await expect(kept(page).locator('.kept-title'), 'something else is compared now').toHaveText('Night <1>');
        await kept(page).click();
        await expect(menu(page)).not.toHaveAttribute('open');
        await expect(page.locator('.track-stage')).toBeVisible();
        const back = async (): Promise<void> => {
            await expect.poll(() => slots(page)).toEqual(['base.wav', 'differs.wav', null, null]);
            await expect(region(page)).toHaveText(/0:01\.00.*0:02\.00/u);
            await expect(step).toContainText('HPF 30 Hz');
            await expect(page.locator('#bottom-controls')).toContainText('1–1.5 kHz');
        };
        await back();
        // (Its track was taken off meanwhile: read again, it is where it was on the shared time.)
        await analysed(page, [at('base.wav'), at('differs.wav')]);
        await expect(page.locator('.track-stage')).toContainText('+0.250 s');
        await expect(page.getByText(/differs\.wav compared with /u).first()).toBeVisible({ timeout: 60_000 });
        if (process.env.KEPT_SHOT) await page.screenshot({ path: `${process.env.KEPT_SHOT}-back.png` });

        // One undo is the whole of it, to the arrangement it was pressed in.
        await page.locator('.track-stage').click({ position: { x: 3, y: 3 } });
        await page.keyboard.press('Control+z');
        await expect.poll(() => slots(page)).toEqual(['base.wav', 'same.wav', null, null]);
        await expect(page.locator('#arrange-switch [data-stop="table"]')).toHaveAttribute('aria-checked', 'true');
        await expect(region(page)).not.toHaveText(/0:01\.00/u);
        await showView(page, 'compare');
        await expect(step).toContainText('HPF 50 Hz');
        await expect(page.locator('#bottom-controls')).not.toContainText('1–1.5 kHz');
        await page.locator('[data-action="step-redo"]').click();
        await back();
        // And from the menu, whatever arrangement is on screen.
        await showView(page, 'tracks');
        await openMenu(page);
        await menu(page).locator('[data-action="kept-undo"]').click();
        await expect.poll(() => slots(page)).toEqual(['base.wav', 'same.wav', null, null]);

        // Taken off the list and put back.
        await openMenu(page);
        await menu(page).locator('[data-action="kept-remove"]').click();
        await expect(kept(page)).toHaveCount(0);
        await menu(page).locator('[data-action="kept-put-back"]').click();
        await expect(kept(page)).toHaveCount(1);
        await expect.poll(async () => (await lastSaved(page))?.kept as unknown[] | undefined, { timeout: 5000 }).toHaveLength(1);
        await expect.poll(async () => ((await lastSaved(page))?.slots as string[]).map(key => key && path.basename(key))).toEqual(['base.wav', 'same.wav', null, null]);
        const session = (await lastSaved(page))!;
        await stop();

        // Opened again, the region stays away until the kept comparison is gone back to (D20).
        await page.goto('about:blank');
        await openEntry(page, files, { language: 'en', recipe, headers: null, session });
        await expect(region(page)).not.toHaveText(/0:01\.00/u);
        await openMenu(page);
        await kept(page).click();
        await back();

        // One of its recordings gone: it says which, and nothing changes.
        await page.goto('about:blank');
        await openEntry(page, files.filter(file => path.basename(file.filePath) !== 'differs.wav'), { language: 'en', recipe, headers: null, session });
        await openMenu(page);
        await expect(kept(page).locator('.kept-what')).toHaveText(/^Not listed now: differs/u);
        if (process.env.KEPT_SHOT) await page.screenshot({ path: `${process.env.KEPT_SHOT}-missing.png` });
        // (Greyed: a press says why.)
        await kept(page).click({ force: true });
        await expect(page.locator('#task-status')).toContainText('Cannot go back to “Night <1>”, nothing was changed. Not listed now: differs');
        expect(await slots(page)).toEqual(['base.wav', 'same.wav', null, null]);
        await expect(region(page)).not.toHaveText(/0:01\.00/u);
    } finally { backend?.close(); rmSync(folder, { recursive: true, force: true }); }
});

test('conditions come back with the grouping and the filter that make them, and what is another in them is said', async ({ page }) => {
    page.setDefaultTimeout(15_000);
    const files: ScannedFile[] = ['a_1', 'a_2', 'b_1', 'b_2'].map(name => ({ filePath: `/entry100/${name}.wav`, result: { ok: true, input: { channels: [{}], durationS: 2, fs: 1000 } } }));
    const recipe = JSON.parse(readFileSync(path.join(repoRoot, 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as Record<string, unknown>;
    await openEntry(page, files, { language: 'ja', recipe });
    const rows = page.locator('[data-entry-rows] tr.entry-row'), condition = (name: string) => page.locator('[data-entry-rows] tr.is-condition', { hasText: name });
    await setCondition(page, 'entry-group', 'prefix');
    await setCondition(page, 'entry-base', 'group:a');
    await roleCell(condition('b'), 1).click();
    await openMenu(page);
    await expect(page.locator('#kept-new-name')).toHaveValue('b と a');
    await menu(page).locator('[data-action="kept-keep"]').click();
    await expect(kept(page).locator('.kept-title')).toHaveText('✓ b と a');
    await page.keyboard.press('Escape');
    await setCondition(page, 'entry-group', 'none');
    await expect(rows).toHaveCount(4);
    await rows.nth(0).locator('.entry-nm').click();
    await openMenu(page);
    await kept(page).click();
    await expect(condition('b')).toHaveClass(/is-/u);
    await expect(page.locator('[data-action="entry-group"]')).toHaveValue('prefix');
    await expect(page.locator('[data-action="entry-base"]')).toHaveValue('group:a');
    await page.locator('.track-stage').click({ position: { x: 3, y: 3 } });
    await page.keyboard.press('Control+z');
    await expect(page.locator('[data-action="entry-group"]')).toHaveValue('none');
    await expect.poll(async () => (await lastSaved(page))?.kept as unknown[] | undefined).toHaveLength(1);
    const session = (await lastSaved(page))!;

    // A recording of a condition gone and one come: gone back to, and said.
    await page.goto('about:blank');
    await openEntry(page, [...files.slice(0, 3), { ...files[0], filePath: '/entry100/a_3.wav' }], { language: 'ja', recipe, session });
    await openMenu(page);
    await kept(page).click();
    await expect(page.locator('#task-status')).toHaveText('「b と a」に戻しました（Ctrl+Z で取り消し） 今は入っていない録音: b_2.wav。 増えた録音: 1 本。');
});

/** All the page keeps in the browser, as text. */
const savedInBrowser = (page: Page): Promise<string> => page.evaluate(async () => {
    const done = <T>(request: IDBRequest<T>): Promise<T> => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(new Error(String(request.error))); });
    let text = '';
    for (const { name } of await indexedDB.databases()) {
        const db = await done(indexedDB.open(name!));
        for (const store of db.objectStoreNames) text += JSON.stringify(await done(db.transaction(store).objectStore(store).getAll()));
        db.close();
    }
    return text;
});

test('the browser version keeps a comparison with its folder too', async ({ page }) => {
    page.setDefaultTimeout(15_000);
    const folder = mkdtempSync(path.join(tmpdir(), 'kept-web-')), rec = path.join(folder, 'rec');
    try {
        mkdirSync(rec);
        for (const name of ['a.wav', 'b.wav', 'c.wav']) writeFileSync(path.join(rec, name), tinyWav());
        const open = async (): Promise<void> => {
            const chooser = page.waitForEvent('filechooser');
            await pressInMenu(page.locator(`${ADD_MENU} [data-action="open-folder"]`));
            await (await chooser).setFiles(rec);
        };
        await openStaticPage(page, 'window.showDirectoryPicker = undefined;');
        await expect(menu(page), 'nothing is listed yet').toBeHidden();
        await open();
        await press(page, 'a.wav', '0');
        await press(page, 'b.wav', '1');
        await openMenu(page);
        await page.locator('#kept-new-name').fill('mine');
        await menu(page).locator('[data-action="kept-keep"]').click();
        await page.keyboard.press('Escape');
        await press(page, 'c.wav', '1');
        await expect.poll(() => savedInBrowser(page), 'the folder\'s session is saved a moment after the change: the name, and what was compared after it').toMatch(/"slots":\["[^"]*a\.wav","[^"]*c\.wav".*"name":"mine"/u);
        await page.reload();
        await open();
        await openMenu(page);
        await expect(kept(page).locator('.kept-title')).toHaveText('mine');
        await expect(kept(page)).toContainText('b.wav against a.wav');
        await kept(page).click();
        await expect(page.locator('.track-stage')).toBeVisible();
        await openMenu(page);
        await expect(kept(page).locator('.kept-title'), 'it is what is compared now').toHaveText('✓ mine');
    } finally { rmSync(folder, { recursive: true, force: true }); }
});
