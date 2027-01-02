import { expect, settled, test, type Page } from './canvasAudit';
import { fileOfKey } from '../../shared/dataset/datasetTable';
import { getStrings } from '../../shared/i18n/strings';
import { entry100Metadata, entry100Results, openConditions, openEntry, roleCell, pickCsv, type ScannedFile } from './entryHelpers';

/**
 * The entry table's session survives a reload: what the user chose is saved to the host a moment after each
 * change, and given back with the stored results when the folder opens again. Memos and exclusions go back to
 * whoever made the CSV as that CSV with two columns more.
 */
let scanned: ScannedFile[] | undefined;
test.beforeAll(() => { scanned = entry100Results(); });

type Saved = { type: string; rootPath: string; session: Record<string, unknown>; csv?: { name: string; text: string } | null };
const saves = (page: Page): Promise<Saved[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Saved[] }).__uiSmokePostedMessages.filter(message => message.type === 'entry-save-session'));
/** The files each "show these as tracks" request to the host named, in the order asked. */
const trackAskings = (page: Page): Promise<string[][]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; filePaths?: string[] }> })
    .__uiSmokePostedMessages.filter(message => message.type === 'analyze-selected-files').map(message => message.filePaths ?? []));
const snapshot = (page: Page) => page.evaluate(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actionId: 'entry-snapshot', actions: [] } }));
    return (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; renderedUi: { entry: Record<string, unknown> & { dist: { base: string | null } | null } } }> })
        .__uiSmokePostedMessages.filter(message => message.type === 'comparison-panel-test-snapshot').at(-1)!.renderedUi.entry;
});

test('a folder\'s own table is named as not listed while the CSV of the folder before it is attached, also when the folder is opened again (#1230)', async ({ page }) => {
    const STR = getStrings('en'), rule = 'Rule: no file of the folder is left out of the table without a word. Fix: attached.fromBefore in entryRuntime.ts';
    const files: ScannedFile[] = [{ filePath: '/entry100/a.wav', result: { ok: true, input: { channels: [{}], durationS: 2, fs: 1000 } } }];
    const own = { metadataPath: '/entry100/scores.csv', headers: { '/entry100/scores.csv': { table: true as const } } }, keptCsv = { name: 'scores.csv', text: 'filename,score\na.wav,0.2\n' };
    const left = page.locator('[data-action="entry-view-unmatched"]'), one = STR.dsNotListed.replace('{n}', '1');
    await openEntry(page, files, { ...own, keptCsv });
    await expect(left, rule).toHaveText(one);
    await page.locator('[data-entry-table]').focus();
    await page.keyboard.press('1');
    await expect.poll(async () => (await saves(page)).some(item => item.csv?.name === 'scores.csv')).toBe(true);
    const { session, csv } = (await saves(page)).find(item => item.csv)!;
    await openEntry(page, files, { ...own, session, csv: csv! });
    await expect(page.locator('[data-entry-source]'), 'the CSV is attached again').toContainText('scores.csv');
    await expect(left, rule).toHaveText(one);
    // Picked here, it is taken for the folder's own.
    await pickCsv(page, keptCsv.name, keptCsv.text);
    await expect(left).toBeHidden();
});

test('the CSV, value, group, filters, base, slots, memo and exclusions are saved to the host and come back when the folder opens again', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const STR = getStrings('ja');
    await openEntry(page, scanned!, { language: 'ja' });
    // Nothing is saved for a folder just opened: its stored session (none) came back and nothing changed.
    await settled(page);
    expect(await saves(page)).toEqual([]);
    await pickCsv(page, 'motor.csv', entry100Metadata());
    await page.locator('[data-action="entry-value"]').selectOption('csv:temp_c');
    await page.locator('[data-action="entry-group"]').selectOption('csv:rpm');
    await page.locator('th[data-column="ch"] [data-action="entry-fhead"]').click();
    await page.locator('[data-entry-fvalue="1"]').uncheck();
    await page.locator('[data-action="entry-fok"]').click();
    await page.locator('[data-action="entry-base"]').selectOption('group:1500');
    await openConditions(page);
    const rows = page.locator('[data-entry-rows] tr.entry-row:not(.is-condition)');
    const [first, second] = [await rows.nth(0).getAttribute('data-key'), await rows.nth(1).getAttribute('data-key')];
    await roleCell(rows.first(), 1).click();
    await page.locator('[data-entry-table]').focus();
    await page.keyboard.press('m');
    await page.locator('[data-entry-memo-text]').fill('ベアリングかも');
    await page.keyboard.press('Escape');
    await rows.nth(1).hover();
    await rows.nth(1).locator('[data-action="entry-row-exclude"]').click();
    // A region set meanwhile is not the folder's: it is not saved, and the folder opens again on the whole recordings (D20).
    await page.locator('#bottom-controls [data-bc-more] > summary').click();
    const typed = page.locator('#bottom-controls [data-stretch="region"] input');
    await typed.nth(0).fill('0.1');
    await typed.nth(1).fill('0.4');
    await page.locator('[data-action="play-region-set"]').click();
    await expect(page.locator('[data-action="play-region-clear"]')).toBeEnabled();
    // Saved once things settle, with the CSV (it changed).
    await expect.poll(async () => (await saves(page)).length, { timeout: 5000 }).toBeGreaterThan(0);
    await settled(page);
    const all = await saves(page);
    const last = all.at(-1)!;
    expect(last.rootPath).toBe('/entry100');
    expect(all.some(item => item.csv?.name === 'motor.csv')).toBe(true);
    expect(last.session).toMatchObject({ version: 1, value: 'csv:temp_c', group: 'csv:rpm', baseGroup: '1500', memo: [[first, 'ベアリングかも']], excluded: [second] });
    expect((last.session.filters as Array<{ column: string }>).map(filter => filter.column)).toEqual(['ch']);
    expect((last.session.slots as string[])[1]).toBe(first);
    expect(Object.keys(last.session).filter(name => /region|loop/iu.test(name)), 'Rule: a region is not kept with the folder (docs/design-spec.md D20). Fix: entryRuntime.ts sessionOf()').toEqual([]);
    const csv = all.find(item => item.csv)!.csv!;

    // Reopened: the host gives the session back with the stored results; the table is as it was, and nothing is saved by the opening itself.
    const asked = await trackAskings(page);
    await openEntry(page, scanned!, { language: 'ja', session: last.session, csv });
    // A slot that comes back shows its file as a track, as a slot set by hand does (#883): without it the
    // comparison had slots and no recordings, and said "This step cannot be shown ()".
    await expect.poll(async () => (await trackAskings(page)).slice(asked.length).flat(), {
        message: 'A folder opened again gave its slots back without asking for their tracks.\n'
            + 'Rule: a slot is a track; slots that come back at open show their files (see docs/architecture.md, 7.2 比較台).\n'
            + 'Fix: showSlotted() in src/webview/runtime/entry/entryRuntime.ts must run once the stored session is applied.',
    }).toContain(fileOfKey(first!));
    await expect(page.locator('[data-entry-source]')).toContainText('motor.csv');
    await expect.poll(async () => (await snapshot(page)).value).toBe('csv:temp_c');
    // (The distribution comes once the values are counted.)
    await expect.poll(async () => (await snapshot(page)).dist?.base).toBe('1500');
    const restored = await snapshot(page);
    await expect(page.locator('[data-action="play-region-clear"]'), 'opened again: no region').toBeHidden();
    expect(restored).toMatchObject({ group: 'csv:rpm', memo: { [first!]: 'ベアリングかも' }, excluded: [second] });
    expect((restored.filters as Array<{ column: string }>).map(filter => filter.column)).toEqual(['ch']);
    expect((restored.slots as string[])[1]).toBe(first);
    await expect(page.locator('[data-action="entry-base"]')).toHaveValue('group:1500');
    // setContent keeps the window: the saves posted so far are the first page's; the reopening adds none.
    const before = (await saves(page)).length;
    await settled(page);
    expect((await saves(page)).length).toBe(before);

    // 「メモと除外を CSV に書き出す」: the CSV as it was, with memo and excluded after its columns.
    // The table's exports are in its 書き出し menu.
    await page.locator('#export-menu > summary').click();
    await page.locator('#export-menu [data-action="entry-export-notes"]').click();
    await expect(page.locator('#export-menu [data-action="entry-export-notes"]')).toHaveText(STR.dsExportNotes);
    const text = await page.evaluate(async () => {
        const downloads = (window as unknown as { __uiSmokeDownloads: Array<{ download: string; href: string }> }).__uiSmokeDownloads;
        const last = downloads.at(-1)!;
        return { name: last.download, text: await (await fetch(last.href)).text() };
    });
    expect(text.name).toBe('motor-notes.csv');
    const lines = text.text.replace(/^﻿/, '').trimEnd().split('\r\n');
    expect(lines[0]).toBe('sample_id,audio_file,line,rpm,temp_c,load_pct,memo,excluded');
    expect(lines.length).toBe(entry100Metadata().replace(/^﻿/, '').trimEnd().split('\n').length);
    const name = (key: string): string => key.replace(/#ch\d$/, '').split('/').pop()!;
    expect(lines.find(line => line.includes(`,${name(first!)},`))).toMatch(/,ch2: ベアリングかも,/);
});

test('the memo and the exclusion of a file missing for one visit are saved with a change made then, and are back with the file (#1231)', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    test.setTimeout(90_000);
    const rows = page.locator('[data-entry-rows] tr.entry-row');
    const keyAt = async (index: number): Promise<string> => (await rows.nth(index).getAttribute('data-key'))!;
    await openEntry(page, scanned!, { language: 'en' });
    await settled(page);
    // (Rows 0 and 1 are the channels of one file.)
    const here = await keyAt(0), missing = await keyAt(2);
    expect(fileOfKey(missing)).not.toBe(fileOfKey(here));
    /** A visit of its own: a page set over another in the same window would still hear that one's messages. */
    const visit = async (files: ScannedFile[], session: Record<string, unknown>): Promise<void> => {
        await page.goto('about:blank');
        await openEntry(page, files, { language: 'en', session });
        await settled(page);
    };
    const session = { version: 1, value: 'none', memo: [[missing, 'bearing?']], excluded: [missing] };
    await visit(scanned!.filter(item => item.filePath !== fileOfKey(missing)), session);
    await expect(page.locator('[data-action="entry-view-excluded"]'), 'a file not here is not counted as left out').toBeHidden();
    expect(await keyAt(0)).toBe(here);
    await rows.first().hover();
    await rows.first().locator('[data-action="entry-row-memo"]').click();
    await page.locator('[data-entry-memo-text]').fill('louder');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await saves(page)).at(-1)?.session, { timeout: 5000, message: 'Rule: a note on a file not listed now is set aside, never dropped. Fix: entryRuntime.ts sessionOf()' })
        .toMatchObject({ memo: [[here, 'louder'], [missing, 'bearing?']], excluded: [missing] });
    await visit(scanned!, (await saves(page)).at(-1)!.session);
    expect(await snapshot(page)).toMatchObject({ memo: { [here]: 'louder', [missing]: 'bearing?' }, excluded: [missing] });
});
