import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { getStrings } from '../../shared/i18n/strings';
import { OWN_COLORS, ROLE_COLORS } from '../../shared/gui/roleColors';
import { entry100Results, openEntry, type ScannedFile } from './entryHelpers';
import { rowFigure, seenFigure } from './tracksFigures';
import { setCondition, showView } from './viewSwitch';


let scanned: ScannedFile[] | undefined;
const STR = getStrings('en');
test.beforeAll(() => { scanned = entry100Results(); });

type Posted = { type: string; requestId: string; filePaths: string[] };
const posted = (page: Page): Promise<Posted[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Posted[] }).__uiSmokePostedMessages);
/** The file in a slot, as the table's rows say it (its row's badge). */
const slotText = (page: Page, slot: number) => page.locator('[data-entry-rows] tr.entry-row').filter({ has: page.locator(`.entry-badge.entry-slot-${slot}`) }).first();

/** Shows two of the table's rows as tracks with ＋ (Compare 1 and 2), as a host answers; `roles` false: neither has a role then. */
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
    // Taken off by its track's own menu, a role leaves the track there.
    if (!roles) for (const filePath of paths) {
        await chipOf(page, filePath).locator('summary').click();
        await chipOf(page, filePath).locator('[data-action="track-role-set"][data-slot=""]').click();
        await expect(page.locator(`[data-entry-rows] tr.entry-row[data-file-path="${filePath}"] .entry-badge`)).toHaveCount(0);
    }
    return paths;
}
const chipOf = (page: Page, filePath: string) => page.locator(`.track-header details.role-chip[data-file-path="${filePath}"]`);

test('a track\'s role chip sets the entry table\'s slots from the track view, by its menu or 0–3 while focused; taking the role off keeps the track', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const [first, second] = await twoTracks(page);
    const firstChip = chipOf(page, first);
    await expect(firstChip.locator('.role-chip-face')).toHaveText('＋');
    // Its menu: base, compare 1–3 and none; compare 1 puts the file in slot 1, as 1 on its row would.
    await firstChip.locator('summary').click();
    await expect(firstChip.locator('[data-action="track-role-set"]')).toHaveText([/^0Base0$/, /^1Compare 11$/, /^2Compare 22$/, /^3Compare 33$/, /^·None$/]);
    // The open menu is drawn over the lanes, not clipped by the header: its last item is what is under it.
    const none = firstChip.locator('[data-action="track-role-set"][data-slot=""]');
    const box = (await none.boundingBox())!;
    expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('[data-action="track-role-set"]')?.getAttribute('data-slot'), { x: box.x + box.width / 2, y: box.y + box.height / 2 })).toBe('');
    await firstChip.locator('[data-action="track-role-set"][data-slot="1"]').click();
    await expect(firstChip).not.toHaveAttribute('open', '');
    await expect(slotText(page, 1)).toContainText(first.split('/').pop()!);
    await expect(firstChip.locator('.role-chip-face')).toHaveText(/^1( ch\d)?$/);
    await expect(firstChip.locator('.role-chip-face')).toHaveAttribute('style', /background:\s*#d4b20f/);
    // Focused, 2 puts the other in slot 2; the lanes' 0 (zoom reset) and the comparison's keys leave it alone.
    await chipOf(page, second).locator('summary').focus();
    await page.keyboard.press('2');
    await expect(slotText(page, 2)).toContainText(second.split('/').pop()!);
    // The chip keeps the focus through its redraw: the next key moves the same recording.
    await expect.poll(() => page.evaluate(() => (document.activeElement?.closest('details.role-chip') as HTMLElement | null)?.dataset.filePath)).toBe(second);
    await page.keyboard.press('3');
    await expect(slotText(page, 3)).toContainText(second.split('/').pop()!);
    await expect(chipOf(page, second).locator('.role-chip-face')).toHaveText(/^3( ch\d)?$/);
    // Esc closes an open menu and leaves the focus on its chip.
    await chipOf(page, second).locator('summary').click();
    await page.keyboard.press('Escape');
    await expect(chipOf(page, second)).not.toHaveAttribute('open', '');
    await expect(page.locator('.track-row')).toHaveCount(2);
    // None: the file leaves its slot, its track stays.
    await firstChip.locator('summary').click();
    await firstChip.locator('[data-action="track-role-set"][data-slot=""]').click();
    await expect(page.locator(`[data-entry-rows] tr.entry-row[data-file-path="${first}"] .entry-badge`)).toHaveCount(0);
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect(firstChip.locator('.role-chip-face')).toHaveText('＋');
    // The row's exclusion says what it does.
    const row = page.locator('[data-entry-rows] tr.entry-row').nth(4);
    await row.hover();
    await expect(row.locator('[data-action="entry-row-exclude"]')).toHaveText(STR.dsRowExcludeShort);
});

test('in the track view, each recording without a role has its own colour on its lane and its chip, as in Compare; a role gives it the role\'s colour', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const [first, second] = await twoTracks(page);
    // Each recording without a role has a colour of its own, so their lines are told apart.
    await expect(chipOf(page, second).locator('.role-chip-face')).toHaveAttribute('style', new RegExp(`--role-fallback:\\s*${OWN_COLORS[1]}`));
    // The colour the row's Figure draws the recording's waveform in.
    const drawnIn = async (): Promise<string | undefined> => (await seenFigure(page, rowFigure(0)).catch(() => null))?.lanes[0]?.lines[0]?.colour.toLowerCase();
    await expect(chipOf(page, first).locator('.role-chip-face')).toHaveAttribute('style', new RegExp(`--role-fallback:\\s*${OWN_COLORS[0]}`));
    await page.setViewportSize({ width: 1281, height: 900 });
    await expect.poll(drawnIn).toBe(OWN_COLORS[0]);
    await chipOf(page, first).locator('summary').click();
    await chipOf(page, first).locator('[data-action="track-role-set"][data-slot="1"]').click();
    await expect.poll(drawnIn).toBe(ROLE_COLORS[1]);
});

test('opened with no role, the comparison starts with the first two tracks as base and compare 1; the legend\'s chips change the roles there', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const [first, second] = await twoTracks(page);
    await showView(page, 'compare');
    await expect(page.locator('.track-stage')).toBeVisible();
    const scans = async (): Promise<Posted[]> => (await posted(page)).filter(message => message.type === 'compare-scan' && message.requestId.startsWith('track-stage'));
    /** Answers a steps-mode scan as a host does. */
    const answer = (request: Posted): Promise<void> => page.evaluate(({ request, files }) => {
        for (const filePath of request.filePaths) {
            const file = files.find(item => item.filePath === filePath);
            if (file) window.postMessage({ type: 'compare-scan-result', requestId: request.requestId, filePath, result: { ...file.result, stage: { frame: 'SpectralFrame', kind: 'line', x: 'frequency', xScale: 'log', quantity: 'level', xs: [100, 1000, 5000], values: [-40, -30, -50] } } }, '*');
        }
        window.postMessage({ type: 'compare-scan-done', requestId: request.requestId }, '*');
    }, { request, files: scanned! });
    // A legend chip names its line: a slotted channel row's key (#1027), else the file's path.
    const legendChip = (filePath: string) => page.locator(`[data-stage-legend] details.role-chip[data-file-path="${filePath}"], [data-stage-legend] details.role-chip[data-file-path^="${filePath}#ch"]`).first();
    const setRole = async (filePath: string, slot: number | ''): Promise<void> => {
        await legendChip(filePath).locator('summary').click();
        await legendChip(filePath).locator(`[data-action="track-role-set"][data-slot="${slot}"]`).click();
    };
    // No line is left without a role: the first track is the base, the second compare 1, in the table too.
    await expect.poll(async () => (await scans()).length).toBeGreaterThan(0);
    await answer((await scans()).at(-1)!);
    await expect(slotText(page, 0)).toContainText(first.split('/').pop()!);
    await expect(slotText(page, 1)).toContainText(second.split('/').pop()!);
    await expect(legendChip(second).locator('summary')).toHaveText(`${STR.dsSlotCompare.replace('{n}', '1')} ▾`);
    await expect(page.locator('.track-stage')).toHaveAttribute('data-compared', '1');
    // Roles taken off there are not put back while the comparison stays open: it asks for one.
    const assigned = (await scans()).length;
    await setRole(second, '');
    await setRole(first, '');
    await expect(page.locator('[data-entry-rows] .entry-badge')).toHaveCount(0);
    // Each role taken off asks for its recording's picture again; every request is answered as it comes.
    let answered = assigned;
    await expect.poll(async () => {
        for (const request of (await scans()).slice(answered)) { await answer(request); answered++; }
        return page.locator('[data-stage-headline]').textContent();
    }).toBe(STR.stageChooseRoles);
    await expect(page.locator('[data-action="stage-diff"]')).toBeDisabled();
    // There the chip says what it is for: 「Role ▾」 without one, on a button's faint ground, in no track's colour.
    await expect(legendChip(first).locator('summary')).toHaveText(`${STR.roleChoose} ▾`);
    await expect(legendChip(first).locator('summary')).toHaveCSS('background-color', / \/ 0\.09\)$/);
    await setRole(first, 1);
    await expect(legendChip(first).locator('summary')).toHaveText(`${STR.dsSlotCompare.replace('{n}', '1')} ▾`);
    await expect(slotText(page, 1)).toContainText(first.split('/').pop()!);
    await expect.poll(async () => {
        for (const request of (await scans()).slice(answered)) { await answer(request); answered++; }
        return page.locator('.track-stage').getAttribute('data-compared');
    }).toBe('1');
    await expect(page.locator('[data-action="stage-diff"]')).toBeEnabled();
});

test('a base not shown as a track stays the base: opening the comparison sets compare 1 alone, and the base comes beside it', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const tracks = await twoTracks(page);
    // A row further down, not shown as a track, takes the base.
    await page.locator('[data-entry-table]').focus();
    for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('0');
    await expect(slotText(page, 0)).toHaveCount(1);
    const otherPath = await slotText(page, 0).getAttribute('data-file-path');
    expect(tracks).not.toContain(otherPath);
    const [first] = tracks;
    await showView(page, 'compare');
    await expect(page.locator('.track-stage')).toBeVisible();
    await expect(slotText(page, 0)).toHaveAttribute('data-file-path', otherPath!);
    await expect(slotText(page, 1)).toHaveAttribute('data-file-path', first);
    await expect(page.locator('[data-entry-rows] .entry-badge')).toHaveCount(2);
    await expect.poll(async () => (await posted(page)).filter(message => message.type === 'analyze-selected-files').at(-1)?.filePaths, 'Rule: the base chosen is drawn too. Fix: setTrackRole() in src/webview/runtime/entry/entryRuntime.ts').toContain(otherPath);
});

for (const [at, name] of ['first', 'second'].entries()) test(`with the ${name} recording chosen as the base, the comparison opens on the other as compare 1 and the base stays (#1511)`, async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const tracks = await twoTracks(page);
    const key = await page.locator(`[data-entry-rows] tr.entry-row[data-file-path="${tracks[at]}"]`).first().getAttribute('data-key');
    await setCondition(page, 'entry-base', `row:${key}`);
    await expect(slotText(page, 0)).toHaveAttribute('data-file-path', tracks[at]);
    await showView(page, 'compare');
    const rule = 'Rule: the comparison opens on something compared, and a base chosen stays. Fix: firstRoles() in src/webview/runtime/compare/comparisonView.ts';
    await expect(page.locator('.track-stage'), rule).toHaveAttribute('data-compared', '1');
    await expect(slotText(page, 0), rule).toHaveAttribute('data-file-path', tracks[at]);
    await expect(slotText(page, 1), rule).toHaveAttribute('data-file-path', tracks[1 - at]);
    await expect(page.locator('[data-stage-headline]')).not.toHaveText(STR.stageChooseRoles);
});

for (const width of [1400, 390]) test(`with the base alone on show (${width} wide), the comparison names the list, where a press compares a recording (#1522)`, async ({ page }) => {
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
    await rows.nth(2).locator('.entry-name').click();
    await expect(slotText(page, 1), rule).toHaveAttribute('data-file-path', other);
    await read(base, other);
    await expect(page.locator('.track-stage'), rule).toHaveAttribute('data-compared', '1');
    await expect(page.locator('[data-stage-headline]')).not.toHaveText(STR.stageChooseInList);
    await expect(slotText(page, 0)).toHaveAttribute('data-file-path', base);
});

test('with several recordings ticked as the base, the comparison opens on another compared with them, and they stay the base (#1511)', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const [first, second] = await twoTracks(page);
    const base = page.locator('[data-action="entry-base"]'), box = (name: string) => page.locator('[data-entry-bpick] label', { hasText: name }).locator('input');
    await base.selectOption('pick');
    for (const input of await page.locator('[data-entry-bpick] label input:checked').all()) await input.uncheck();
    for (const name of [first.split('/').pop()!, 'L1_900rpm_run003.wav']) await box(name).check();
    await page.locator('[data-action="entry-base-pick"]').click();
    await expect(page.locator('[data-entry-bpick]')).toHaveCount(0);
    const chosen = await base.inputValue();
    await showView(page, 'compare');
    const rule = 'Rule: the comparison opens on something compared, and a base chosen stays. Fix: firstRoles() in src/webview/runtime/compare/comparisonView.ts';
    await expect(page.locator('.track-stage'), rule).toHaveAttribute('data-compared', '1');
    await expect(base, rule).toHaveValue(chosen);
    await expect(page.locator(`[data-stage-legend] details.role-chip[data-file-path^="${second}"] summary`), rule).toHaveText(`${STR.dsSlotCompare.replace('{n}', '1')} ▾`);
});

test('with a group chosen as the base, the comparison opens on a recording compared with it, and the group stays the base', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const [first] = await twoTracks(page);
    await setCondition(page, 'entry-group', 'prefix');
    await setCondition(page, 'entry-base', 'group:L2');
    await showView(page, 'compare');
    await expect(page.locator('.track-stage')).toHaveAttribute('data-compared', '1');
    await expect(page.locator('[data-action="entry-base"]')).toHaveValue('group:L2');
    await expect(page.locator(`[data-stage-legend] details.role-chip[data-file-path^="${first}"] summary`)).toHaveText(`${STR.dsSlotCompare.replace('{n}', '1')} ▾`);
});

test('with the rows grouped, the group\'s median is the base already: opening the comparison sets compare 1 alone', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const [first] = await twoTracks(page);
    await setCondition(page, 'entry-group', 'ch');
    await showView(page, 'compare');
    await expect(page.locator('.track-stage')).toBeVisible();
    await expect(slotText(page, 1)).toHaveAttribute('data-file-path', first);
    await expect(page.locator('[data-entry-rows] .entry-badge.entry-slot-0')).toHaveCount(0);
});
