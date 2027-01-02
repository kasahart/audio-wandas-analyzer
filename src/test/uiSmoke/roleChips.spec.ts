import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { getStrings } from '../../shared/i18n/strings';
import { OWN_COLORS, ROLE_COLORS } from '../../shared/gui/roleColors';
import { entry100Results, openEntry, roleCell, type ScannedFile } from './entryHelpers';
import { rowFigure, seenFigure } from './tracksFigures';
import { setCondition, showView } from './viewSwitch';


let scanned: ScannedFile[] | undefined;
const STR = getStrings('en');
const NONE = 'Rule: no recording is given a number by itself (docs/design-spec.md D11). Fix: firstRoles() in src/webview/runtime/compare/comparisonView.ts, stageModeHeadline() in compare/trackStagePainter.ts';
test.beforeAll(() => { scanned = entry100Results(); });

type Posted = { type: string; requestId: string; filePaths: string[] };
const posted = (page: Page): Promise<Posted[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Posted[] }).__uiSmokePostedMessages);
/** The file in a slot, as the table's rows say it (its row's badge). */
const slotText = (page: Page, slot: number) => page.locator('[data-entry-rows] tr.entry-row').filter({ has: page.locator(`.role-cell.is-on.slot-${slot}`) }).first();

/** Shows two of the table's rows as tracks with ＋, as a host answers; `roles`: compared, as 1 and 2. */
async function twoTracks(page: Page, roles = false): Promise<string[]> {
    const recipe = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8'));
    await openEntry(page, scanned!, { recipe, docked: true });
    const rows = page.locator('[data-entry-rows] tr.entry-row');
    // Rows are a recording's channels: rows 0 and 2 are two recordings.
    const paths = [await rows.nth(0).getAttribute('data-file-path'), await rows.nth(2).getAttribute('data-file-path')] as string[];
    await rows.nth(0).locator('[data-action="entry-row-track"]').click();
    await rows.nth(2).locator('[data-action="entry-row-track"]').click();
    await expect.poll(async () => (await posted(page)).filter(message => message.type === 'analyze-selected-files').at(-1)?.filePaths).toEqual(paths);
    await page.evaluate(paths => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
    })) } })), paths);
    await expect(page.locator('.track-row')).toHaveCount(2);
    if (roles) for (const [at, filePath] of paths.entries()) await cellOf(page, filePath, at + 1).click();
    return paths;
}
const cellOf = (page: Page, filePath: string, slot: number) => roleCell(page.locator(`.track-row[data-file-path="${filePath}"]`), slot);

const scans = async (page: Page): Promise<Posted[]> => (await posted(page)).filter(message => message.type === 'compare-scan' && message.requestId.startsWith('track-stage'));
/** Answers a steps-mode scan as a host does. */
const answer = (page: Page, request: Posted): Promise<void> => page.evaluate(({ request, files }) => {
    for (const filePath of request.filePaths) {
        const file = files.find(item => item.filePath === filePath);
        if (file) window.postMessage({ type: 'compare-scan-result', requestId: request.requestId, filePath, result: { ...file.result, stage: { frame: 'SpectralFrame', kind: 'line', x: 'frequency', xScale: 'log', quantity: 'level', xs: [100, 1000, 5000], values: [-40, -30, -50] } } }, '*');
    }
    window.postMessage({ type: 'compare-scan-done', requestId: request.requestId }, '*');
}, { request, files: scanned! });

test('a track\'s cells give the numbers the list\'s do, by a press or 0–3 while one has the focus; a number taken off leaves the track', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const fix = 'Rule: one press on a track gives its number, and a press on it takes it off (docs/design-spec.md D11). Fix: src/webview/runtime/tracks/trackRoles.ts, entry/roleChip.ts';
    const [first, second] = await twoTracks(page);
    for (const slot of [0, 1, 2, 3, 4]) await expect(cellOf(page, first, slot), fix).toHaveAttribute('aria-pressed', 'false');
    await cellOf(page, first, 1).click();
    await expect(slotText(page, 1)).toContainText(first.split('/').pop()!);
    await expect(cellOf(page, first, 1), fix).toHaveAttribute('aria-pressed', 'true');
    await expect(cellOf(page, first, 1)).toHaveCSS('background-color', 'rgb(212, 178, 15)');
    // Focused, 2 puts the other in slot 2; the lanes' 0 (zoom reset) and the comparison's keys leave it alone.
    await cellOf(page, second, 1).focus();
    await page.keyboard.press('2');
    await expect(slotText(page, 2)).toContainText(second.split('/').pop()!);
    // The track keeps the focus through its redraw: the next key moves the same recording.
    await expect.poll(() => page.evaluate(() => document.activeElement?.closest<HTMLElement>('.track-row')?.dataset.filePath)).toBe(second);
    await page.keyboard.press('3');
    await expect(slotText(page, 3)).toContainText(second.split('/').pop()!);
    await expect(cellOf(page, second, 3)).toHaveAttribute('aria-pressed', 'true');
    await expect(cellOf(page, second, 2)).toHaveAttribute('aria-pressed', 'false');
    // Pressed on its own number: the file leaves its slot, its track stays.
    await cellOf(page, first, 1).click();
    await expect(cellOf(page, first, 1), fix).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator(`[data-entry-rows] tr.entry-row[data-file-path="${first}"] .role-cell.is-on`)).toHaveCount(0);
    await expect(page.locator('.track-row')).toHaveCount(2);
});

test('in the track view, each recording without a role has its own colour on its lane and its cells, as in Compare; a role gives it the role\'s colour', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const [first, second] = await twoTracks(page);
    // Each recording without a role has a colour of its own, so their lines are told apart.
    await expect(cellOf(page, second, 4)).toHaveAttribute('style', new RegExp(`--cell:\\s*${OWN_COLORS[1]}`));
    // The colour the row's Figure draws the recording's waveform in.
    const drawnIn = async (): Promise<string | undefined> => (await seenFigure(page, rowFigure(0)).catch(() => null))?.lanes[0]?.lines[0]?.colour.toLowerCase();
    await expect(cellOf(page, first, 4)).toHaveAttribute('style', new RegExp(`--cell:\\s*${OWN_COLORS[0]}`));
    await page.setViewportSize({ width: 1281, height: 900 });
    await expect.poll(drawnIn).toBe(OWN_COLORS[0]);
    await cellOf(page, first, 1).click();
    await expect.poll(drawnIn).toBe(ROLE_COLORS[1]);
});

test('opened with no number, the comparison gives none and says where to press; the legend\'s chips change the roles there', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const [first, second] = await twoTracks(page);
    await showView(page, 'compare');
    await expect(page.locator('.track-stage')).toBeVisible();
    // A legend chip names its line: a slotted channel row's key (#1027), else the file's path.
    const legendChip = (filePath: string) => page.locator(`[data-stage-legend] details.role-chip[data-file-path="${filePath}"], [data-stage-legend] details.role-chip[data-file-path^="${filePath}#ch"]`).first();
    const setRole = async (filePath: string, slot: number | ''): Promise<void> => {
        await legendChip(filePath).locator('summary').click();
        await legendChip(filePath).locator(`[data-action="track-role-set"][data-slot="${slot}"]`).click();
    };
    // Nothing is compared by itself: the page asks for the recording to be Compare 1, and the two stay without a number.
    await expect.poll(async () => (await scans(page)).length).toBeGreaterThan(0);
    await answer(page, (await scans(page)).at(-1)!);
    await expect(page.locator('[data-stage-headline]'), NONE).toHaveText(STR.stageChooseInList);
    await expect(page.locator('[data-entry-rows] .role-cell.is-on'), NONE).toHaveCount(0);
    const assigned = (await scans(page)).length;
    let answered = assigned;
    await expect.poll(async () => {
        for (const request of (await scans(page)).slice(answered)) { await answer(page, request); answered++; }
        return page.locator('[data-stage-headline]').textContent();
    }).toBe(STR.stageChooseInList);
    await expect(page.locator('[data-action="stage-diff"]')).toBeDisabled();
    // There the chip says what it is for: 「Role ▾」 without one, on a button's faint ground, in no track's colour.
    await expect(legendChip(first).locator('summary')).toHaveText(`${STR.roleChoose} ▾`);
    await expect(legendChip(first).locator('summary')).toHaveCSS('background-color', / \/ 0\.09\)$/);
    await setRole(first, 1);
    await expect(legendChip(first).locator('summary')).toHaveText(`${STR.dsSlotCompare.replace('{n}', '1')} ▾`);
    await expect(slotText(page, 1)).toContainText(first.split('/').pop()!);
    await expect.poll(async () => {
        for (const request of (await scans(page)).slice(answered)) { await answer(page, request); answered++; }
        return page.locator('.track-stage').getAttribute('data-compared');
    }).toBe('1');
    await setRole(second, 0);
    await expect(slotText(page, 0)).toContainText(second.split('/').pop()!);
    await expect(page.locator('[data-action="stage-diff"]')).toBeEnabled();
});

for (const by of ['a recording', 'recordings ticked', 'a group', 'the median of all, the rows grouped'] as const) test(`with ${by} as the base, Compare gives no recording a number, says where to press, and the base stays (#1511, #1558)`, async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const [first, second] = await twoTracks(page);
    const base = page.locator('[data-action="entry-base"]');
    if (by === 'a recording') {
        // One not shown as a track: it is drawn too.
        const other = page.locator('[data-entry-rows] tr.entry-row').nth(4);
        await roleCell(other, 0).click();
        const path = (await other.getAttribute('data-file-path'))!;
        await expect.poll(async () => (await posted(page)).filter(message => message.type === 'analyze-selected-files').at(-1)?.filePaths, 'Rule: the base chosen is drawn too. Fix: src/webview/runtime/entry/entryRuntime.ts').toContain(path);
    } else if (by === 'recordings ticked') {
        const box = (name: string) => page.locator('[data-entry-bpick] label', { hasText: name }).locator('input');
        await base.selectOption('pick');
        for (const input of await page.locator('[data-entry-bpick] label input:checked').all()) await input.uncheck();
        for (const name of [first.split('/').pop()!, 'L1_900rpm_run003.wav']) await box(name).check();
        await page.locator('[data-action="entry-base-pick"]').click();
        await expect(page.locator('[data-entry-bpick]')).toHaveCount(0);
    } else {
        await setCondition(page, 'entry-group', by === 'a group' ? 'prefix' : 'ch');
        if (by === 'a group') await setCondition(page, 'entry-base', 'group:L2');
    }
    const chosen = await base.inputValue();
    await showView(page, 'compare');
    await expect.poll(async () => (await scans(page)).length).toBeGreaterThan(0);
    for (const request of await scans(page)) await answer(page, request);
    await expect(page.locator('[data-stage-headline]'), NONE).toHaveText(STR.stageChooseInList);
    for (const slot of [1, 2, 3]) await expect(slotText(page, slot), NONE).toHaveCount(0);
    // (Grouped, the list has the groups.)
    await roleCell(by === 'a group' ? page.locator('[data-entry-rows] tr.is-condition', { hasText: 'L1' }) : page.locator(`[data-entry-rows] tr.entry-row[data-file-path="${second}"]`).first(), 1).click();
    await expect(page.locator('.track-stage'), NONE).toHaveAttribute('data-compared', '1');
    await expect(base, 'the base stays').toHaveValue(chosen);
});

for (const width of [1400, 390]) test(`with the base alone on show (${width} wide), the comparison names the list, where a press on 1 compares a recording (#1522)`, async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await page.setViewportSize({ width, height: 900 });
    const recipe = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8'));
    await openEntry(page, scanned!, { recipe, docked: true });
    const rows = page.locator('[data-entry-rows] tr.entry-row');
    const [base, other] = [await rows.nth(0).getAttribute('data-file-path'), await rows.nth(2).getAttribute('data-file-path')] as string[];
    await setCondition(page, 'entry-base', `row:${await rows.nth(0).getAttribute('data-key')}`);
    const read = (...filePaths: string[]): Promise<void> => page.evaluate(filePaths => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: filePaths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5], max: [0.5], minT: [0.1], maxT: [0.4], absolutePeak: 0.5 } }],
    })) } })); }, filePaths);
    await read(base);
    await showView(page, 'compare');
    const scan = async (): Promise<Posted | undefined> => (await posted(page)).filter(message => message.type === 'compare-scan' && message.requestId.startsWith('track-stage')).at(-1);
    await expect.poll(async () => (await scan())?.filePaths).toEqual([base]);
    await page.evaluate(({ requestId, file }) => {
        window.postMessage({ type: 'compare-scan-result', requestId, filePath: file.filePath, result: { ...file.result, stage: { frame: 'SpectralFrame', kind: 'line', x: 'frequency', xScale: 'log', quantity: 'level', xs: [100, 1000, 5000], values: [-40, -30, -50] } } }, '*');
        window.postMessage({ type: 'compare-scan-done', requestId }, '*');
    }, { requestId: (await scan())!.requestId, file: scanned!.find(file => file.filePath === base)! });
    const rule = 'Rule: a hint names a control that leads on. Fix: stageModeHeadline() in src/webview/runtime/compare/trackStagePainter.ts';
    await expect(page.locator('[data-stage-headline]'), rule).toHaveText(STR.stageChooseInList);
    if (width < 1200) await page.locator('#selection-list-button').click();
    await roleCell(rows.nth(2), 1).click();
    await expect(slotText(page, 1), rule).toHaveAttribute('data-file-path', other);
    await read(base, other);
    await expect(page.locator('.track-stage'), rule).toHaveAttribute('data-compared', '1');
    await expect(page.locator('[data-stage-headline]')).not.toHaveText(STR.stageChooseInList);
    await expect(slotText(page, 0)).toHaveAttribute('data-file-path', base);
});
