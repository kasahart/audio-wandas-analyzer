import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { getStrings } from '../../shared/i18n/strings';
import type { RecipeDocument } from '../../shared/recipe/recipeSelection';
import { catalogOperation } from '../../shared/recipe/recipeCatalog';
import { recipeSteps, STEP_PARAMS, withParam, withStep } from '../../shared/recipe/recipeSteps';
import { calibratedAt, entry100Metadata, entry100Results, openEntry, pickCsv, type ScannedFile } from './entryHelpers';

/** 「レシピをまとめて書き出す」: its rows follow the table's filters (or all), and the folder it hands the host. */
let scanned: ScannedFile[] | undefined;
test.beforeAll(() => { scanned = entry100Results(); });

type Folder = { type: string; folder: string; files: Array<{ name: string; text?: string }> };
const folders = (page: Page): Promise<Folder[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Folder[] }).__uiSmokePostedMessages.filter(message => message.type === 'save-report-folder'));

test('the bundle is for the filtered rows, said as recordings and channels, or for all; ch 2 alone gives the channel\'s Recipe', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const STR = getStrings('ja');
    const recipe = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8'));
    await openEntry(page, scanned!, { language: 'ja', recipe });
    await pickCsv(page, 'motor.csv', entry100Metadata());
    // Narrowed to L2 and ch 2.
    await page.locator('th[data-column="csv:line"] [data-action="entry-fhead"]').click();
    await page.locator('[data-entry-fall]').uncheck();
    await page.locator('[data-entry-fvalue="L2"]').check();
    await page.locator('[data-action="entry-fok"]').click();
    await page.locator('th[data-column="ch"] [data-action="entry-fhead"]').click();
    await page.locator('[data-entry-fvalue="1"]').uncheck();
    await page.locator('[data-action="entry-fok"]').click();
    const visible = await page.evaluate(() => {
        window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actionId: 'entry-snapshot', actions: [] } }));
        return (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; renderedUi: { entry: { visible: number } } }> }).__uiSmokePostedMessages.filter(message => message.type === 'comparison-panel-test-snapshot').at(-1)!.renderedUi.entry.visible;
    });
    // The table's exports are in its 書き出し menu.
    await page.locator('#export-menu > summary').click();
    await page.locator('#export-menu [data-action="entry-batch"]').click();
    const pop = page.locator('[data-entry-batch]');
    await expect(pop).toBeVisible();
    // Filtered is chosen: n recordings, each of them one channel (ch 2).
    await expect(pop.locator('.entry-batch-opt').first()).toHaveText(` ${STR.dsBatchFiltered.replace('{n}', String(visible)).replace('{m}', String(visible))}`);
    await expect(pop.locator('[data-entry-batch-scope][value="filtered"]')).toBeChecked();
    await expect(pop.locator('.entry-batch-opt').nth(1)).toHaveText(` ${STR.dsBatchAll.replace('{n}', '99').replace('{m}', '197')}`);
    await pop.locator('[data-action="entry-batch-go"]').click();
    const filtered = (await folders(page)).at(-1)!;
    expect(filtered.folder).toMatch(/_batch_\d{8}-\d{6}$/);
    expect(filtered.files.map(file => file.name)).toEqual(['標準.ch2.recipe.json', 'targets.csv', 'run_recipe.py', 'csv_source.py', 'README.txt'].map(name => name.replace('標準', STR.stepPresetCustom)));
    const targetsCsv = filtered.files.find(file => file.name === 'targets.csv')!.text!;
    // UTF-8 with a BOM and CRLF, as every CSV the Analyzer writes (src/shared/utils/csv.ts csvFile).
    expect(targetsCsv.startsWith('\uFEFF') && targetsCsv.endsWith('\r\n')).toBe(true);
    const targets = targetsCsv.slice(1).trimEnd().split('\r\n');
    expect(targets[0]).toBe('path,channel,recipe,factor,unit,reference,content_id,sample_id');
    expect(targets.length - 1).toBe(visible);
    expect(targets.slice(1).every(line => /^L2_[^,]+\.wav,2,[^,]+\.ch2\.recipe\.json,,,,,S\d+$/.test(line))).toBe(true);
    expect(JSON.parse(filtered.files[0].text!).nodes[0].operation).toBe('wandas.frame.get_channel');
    // Opened by the keyboard and closed by Esc, the keys go on from the table (#1234).
    const rule = 'Rule: a popover takes the focus as it opens and leaves it on the table. Fix: entryRuntime.ts renderPopovers()';
    const row = page.locator('[data-entry-rows] tr.is-focused');
    await page.locator('[data-entry-rows] tr.entry-row .entry-nm').first().click();
    for (const pressBlank of [false, true]) {
        await page.locator('#export-menu > summary').click();
        await page.locator('#export-menu [data-action="entry-batch"]').press('Enter');
        await expect(pop.locator('[data-entry-batch-scope]:checked'), rule).toBeFocused();
        if (pressBlank) await pop.locator('b').first().click();
        await page.keyboard.press('Escape');
        await expect(pop).toBeHidden();
        await expect(page.locator('[data-entry-table]'), rule).toBeFocused();
        const before = await row.getAttribute('data-key');
        await page.keyboard.press('ArrowDown');
        await expect(row, rule).not.toHaveAttribute('data-key', before!);
    }
    // All: every recording, whole (its channels together), with the Recipe as it is.
    // The table's exports are in its 書き出し menu.
    await page.locator('#export-menu > summary').click();
    await page.locator('#export-menu [data-action="entry-batch"]').click();
    await page.locator('[data-entry-batch-scope][value="all"]').check();
    await page.locator('[data-action="entry-batch-go"]').click();
    const all = (await folders(page)).at(-1)!;
    expect(all.files.map(file => file.name)[0]).toBe(`${STR.stepPresetCustom}.recipe.json`);
    expect(all.files.find(file => file.name === 'targets.csv')!.text!.trimEnd().split('\r\n').length - 1).toBe(99);
});

test('one recording of a low rate, listed first, does not keep a folder from being handed over with a filter the others can run', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const standard = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as RecipeDocument;
    const filter = recipeSteps(standard).find(step => step.name === 'highpass_filter')!;
    const recipe = withParam(standard, filter.id, filter.editable.find(param => param.name === 'cutoff')!, 5000);
    const headers = Object.fromEntries(scanned!.map((file, index) => [file.filePath, { channels: 1, durationS: 2, sampleRate: index ? 48000 : 8000, calibrated: [] }]));
    await openEntry(page, scanned!, { recipe, headers });
    await expect(page.locator('.entry-row .entry-col-info').first()).toHaveText('2.00');
    await page.locator('#export-menu > summary').click();
    await page.locator('#export-menu [data-action="entry-batch"]').click();
    await page.locator('[data-action="entry-batch-go"]').click();
    await expect.poll(async () => (await folders(page)).length, 'Rule: a recording handed over that cannot run says so itself, and the others go on. Fix: sampleRate in src/webview/runtime/entry/entryRuntime.ts').toBe(1);
});

test('one mono recording does not keep a folder of stereo ones from being handed over with a Recipe that takes the second channel', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const standard = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as RecipeDocument;
    const { recipe: picked, id } = withStep(standard, null, catalogOperation('wandas.frame.get_channel')!);
    const recipe = withParam(picked, id, STEP_PARAMS['wandas.frame.get_channel'][0], 1);
    const headers = Object.fromEntries(scanned!.map((file, index) => [file.filePath, { channels: index ? 2 : 1, durationS: 2, sampleRate: 48000, calibrated: index === 1 ? [calibratedAt(1, 10)] : [] }]));
    await openEntry(page, scanned!, { recipe, headers });
    await expect(page.locator('.entry-row .entry-col-info').first()).toHaveText('2.00');
    await page.locator('#export-menu > summary').click();
    await page.locator('#export-menu [data-action="entry-batch"]').click();
    await page.locator('[data-action="entry-batch-go"]').click();
    await expect.poll(async () => (await folders(page)).length, 'Rule: a recording handed over that cannot run says so itself, and the others go on. Fix: channelCounts in src/webview/runtime/entry/entryRuntime.ts').toBe(1);
    // The calibration the host told of the second file goes with it (#1290).
    const targets = (await folders(page)).at(-1)!.files.find(file => file.name === 'targets.csv')!.text!.trimEnd().split('\r\n').slice(1);
    expect(targets.filter(line => line.includes(',;10,;Pa,;0.00002')).map(line => line.split(',')[0]),
        'Rule: a bundle holds the calibration the app\'s numbers are of (#1290). Fix: exportBatch in src/webview/runtime/entry/entryRuntime.ts').toEqual([path.basename(scanned![1].filePath)]);
});
