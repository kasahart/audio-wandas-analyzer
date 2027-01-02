import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { conditionKey, setKey } from '../../shared/dataset/conditions';
import { getStrings } from '../../shared/i18n/strings';
import { expect, settled, test, type Page } from './canvasAudit';
import { answerProbe, backendRequired, openEntry, roleCell, pickCsv, type ScannedFile } from './entryHelpers';
import { bridgeComparison, bridgeTiles, RealBackend } from './realBackend';
import { KEPT_MENU, setCondition, showView } from './viewSwitch';

/**
 * A condition (several recordings of one folder, one value of a table's column, one beginning of the file name) is
 * chosen, compared and measured as one (docs/design-spec.md D11). Three designs through the REAL backend: the original,
 * plan A at half its amplitude in every recording, and plan B at a quarter: the means are 6.02 and 12.04 dB lower.
 */
// (1/3 octave bands up to 6.3 kHz need this rate.)
const RATE = 16000, SECONDS = 1.5, STR = getStrings('en');
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const DESIGNS = { orig: { gain: 1, count: 5 }, planA: { gain: 0.5, count: 5 }, planB: { gain: 0.25, count: 3 } } as const;
let backend: RealBackend | undefined;
let folder = '';
let files: ScannedFile[] | undefined;
let recipe: Record<string, unknown> = {};
let fixtureError = '';

/** Mono 32-bit float: a recording at half the amplitude is exactly that. */
function wav(samples: Float32Array): Buffer {
    const data = Buffer.from(samples.buffer), head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
    head.writeUInt16LE(3, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(32, 34);
    head.write('data', 36); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}

test.beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'compare-conditions-ui-'));
    recipe = JSON.parse(readFileSync(path.join(repoRoot, 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8')) as Record<string, unknown>;
    try {
        backend = new RealBackend();
        const scanned: ScannedFile[] = [];
        for (const [design, { gain, count }] of Object.entries(DESIGNS)) for (let take = 1; take <= count; take++) {
            let seed = 1000 + take;
            const random = (): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
            mkdirSync(path.join(folder, design), { recursive: true });
            const filePath = path.join(folder, design, `${design}_${take}.wav`);
            writeFileSync(filePath, wav(Float32Array.from({ length: RATE * SECONDS }, () => gain * (1 + take / 20) * 0.5 * random())));
            scanned.push({ filePath, result: await backend.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) });
        }
        files = scanned;
    } catch (error) {
        fixtureError = error instanceof Error ? error.message : String(error);
    }
});
test.afterAll(() => {
    backend?.close();
    if (folder) rmSync(folder, { recursive: true, force: true });
});
test.beforeEach(() => {
    if (!files && backendRequired()) throw new Error(`the Python backend is required here (AWA_REQUIRE_BACKEND, or the repo's .venv) but the recordings could not be analysed: ${fixtureError}`);
    test.skip(!files, `no Python backend with wandas for the recordings: ${fixtureError}`);
});

const FIX = 'Fix: src/webview/runtime/entry/entryLines.ts, entryCompared.ts';
const RULE = `Rule: a condition is chosen as a recording is (docs/design-spec.md D11). ${FIX}`;
const csv = (): { name: string; text: string } => ({ name: 'plans.csv', text: ['audio_file,plan,load', ...files!.map(({ filePath }, at) => `${path.basename(filePath)},${path.basename(path.dirname(filePath))},${at % 2 ? 'low' : 'high'}`)].join('\n') });
const plan = (name: string): string => conditionKey('csv:plan', name);
const conditions = (page: Page) => page.locator('[data-entry-rows] tr.is-condition');
const recordings = (page: Page) => page.locator('[data-entry-rows] tr.entry-row:not(.is-condition)');
const posted = <T>(page: Page, type: string): Promise<T[]> => page.evaluate(wanted => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string }> }).__uiSmokePostedMessages.filter(message => message.type === wanted), type) as Promise<T[]>;
const slots = (page: Page): Promise<Array<string | null>> => page.evaluate(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actionId: 'entry-snapshot', actions: [] } }));
    const messages = (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; renderedUi: { entry: { slots: Array<string | null> } } }> }).__uiSmokePostedMessages;
    return messages.filter(message => message.type === 'comparison-panel-test-snapshot').at(-1)!.renderedUi.entry.slots;
});
/** The distribution's groups, as its Figure drew them: each with how many recordings. */
const counted = (page: Page): Promise<Array<[string, number]>> => page.evaluate(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actionId: 'entry-snapshot', actions: [] } }));
    const messages = (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; renderedUi: { entry: { dist: { groups: Array<{ name: string; n: number }> } | null } } }> }).__uiSmokePostedMessages;
    return (messages.filter(message => message.type === 'comparison-panel-test-snapshot').at(-1)!.renderedUi.entry.dist?.groups ?? []).map(group => [group.name, group.n]);
});
/** Grouped by plan, by hand: its conditions are listed closed. */
async function open(page: Page): Promise<void> {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEntry(page, files!, { recipe });
    await pickCsv(page, csv().name, csv().text);
    await setCondition(page, 'entry-group', 'none');
    await setCondition(page, 'entry-group', 'csv:plan');
    await expect(conditions(page)).toHaveCount(3);
}

interface Seen { waiting: boolean; failure: string | null; lanes: Array<{ id: string; frame: { left: number; top: number; width: number; height: number }; range: { x: [number, number]; y: [number, number] } | null; lines: Array<{ id: string; points: Array<[number, number] | null> }> }> }
const seen = (page: Page): Promise<Seen> => page.locator('[data-stage-figure] > canvas[data-figure]').evaluate(element => (element as HTMLCanvasElement & { __figureInspect: () => Seen }).__figureInspect());
/** A line's mean level over the middle of the axis, in the axis's unit. */
async function level(page: Page, line: string): Promise<number> {
    const [lane] = (await seen(page)).lanes, [low, high] = lane.range!.y, { left, top, width, height } = lane.frame;
    const points = (lane.lines.find(item => item.id === line)?.points ?? []).filter((point): point is [number, number] => !!point && point[0] > left + width * 0.2 && point[0] < left + width * 0.8);
    return points.reduce((sum, [, y]) => sum + high - (y - top) / height * (high - low), 0) / points.length;
}
const compared = async (page: Page): Promise<void> => {
    await settled(page);
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.failure === null && (now.lanes[0]?.lines.length ?? 0) > 0; }, { timeout: 60_000, message: 'the comparison is drawn' }).toBe(true);
};

test('a folder opens with its recordings listed under their conditions; grouped by hand the conditions are listed, ▸ opens one, and a filter narrows them all', async ({ page }) => {
    await openEntry(page, files!, { recipe });
    await pickCsv(page, csv().name, csv().text);
    // Grouped by the table's first column of words, which the page chose itself: every recording is there.
    await expect(conditions(page)).toHaveCount(3);
    await expect(recordings(page), `Rule: a folder opens on its recordings. ${FIX}`).toHaveCount(13);
    await setCondition(page, 'entry-group', 'prefix');
    await expect(conditions(page)).toHaveCount(3);
    await expect(recordings(page)).toHaveCount(0);
    await expect(conditions(page).locator('.entry-nm')).toHaveText(['orig', 'planA', 'planB']);
    await expect(conditions(page).locator('.entry-condition-n')).toHaveText([5, 5, 3].map(n => STR.conditionCount.replace('{n}', String(n))));
    await expect(page.locator('.entry-thumb'), 'Rule: a condition\'s line has no picture and no frame for one (docs/display-rules/R04.md). Fix: src/webview/runtime/entry/entryRuntime.ts placeThumbs()').toHaveCount(0);
    await conditions(page).nth(2).locator('[data-action="entry-condition-open"]').click();
    await expect(page.locator('.entry-thumb')).toHaveCount(3);
    await expect(recordings(page).locator('.entry-nm')).toContainText(['planB_1.wav', 'planB_2.wav', 'planB_3.wav']);
    await conditions(page).nth(2).locator('[data-action="entry-condition-open"]').click();
    await expect(recordings(page)).toHaveCount(0);
    await page.locator('[data-action="entry-fadd"]').click();
    await page.locator('[data-action="entry-fcol"]').selectOption('csv:load');
    await page.locator('[data-entry-fvalue="low"]').uncheck();
    await page.locator('[data-action="entry-fok"]').click();
    await expect(conditions(page).locator('.entry-condition-n'), `Rule: a filter applies to every condition. ${FIX}`).toHaveText([3, 2, 2].map(n => STR.conditionCount.replace('{n}', String(n))));
});

test('a condition\'s cells give its number and take it off, a press only chooses it, ＋ and the button over the list compare without a number; no base is taken unasked, and a base changes places with the one compared', async ({ page }) => {
    await open(page);
    const [orig, a, b] = [plan('orig'), plan('planA'), plan('planB')];
    const base = page.locator('[data-action="entry-base"]');
    await conditions(page).nth(1).locator('.entry-nm').click();
    expect(await slots(page), RULE).toEqual([null, null, null, null]);
    await roleCell(conditions(page).nth(1), 1).click();
    await expect.poll(() => slots(page), { message: RULE }).toEqual([null, a, null, null]);
    await roleCell(conditions(page).nth(2), 1).click();
    await expect.poll(() => slots(page), { message: RULE }).toEqual([null, b, null, null]);
    const asks = 'Rule: listed by condition, the base is asked for and never taken unasked (docs/design-spec.md D11). Fix: src/webview/runtime/entry/entryBase.ts undecided()';
    await expect(base.locator('option:checked'), asks).toHaveText(STR.dsBaseAsk);
    await expect(page.locator('[data-entry-rows] .role-cell.is-on.slot-0'), asks).toHaveCount(0);
    await base.selectOption('group:orig');
    await roleCell(conditions(page).nth(1), 2).click();
    await expect.poll(() => slots(page), { message: RULE }).toEqual([null, b, a, null]);
    // The one compared made the base: the base there was is compared in its place.
    await base.selectOption('group:planB');
    await expect.poll(() => slots(page), { message: `${RULE} makeBase()` }).toEqual([null, orig, a, null]);
    await base.selectOption('group:orig');
    await expect.poll(() => slots(page)).toEqual([null, b, a, null]);
    await page.locator('[data-action="entry-tracks-all"]').click();
    await expect.poll(() => slots(page), { message: 'Rule: all but the base are compared: × takes them all off.' }).toEqual([null, null, null, null]);
    await page.locator('[data-action="entry-tracks-all"]').click();
    await expect.poll(() => slots(page), { message: 'Rule: a condition has no track: ＋ compares it, without a number. Fix: src/webview/runtime/entry/entryCompared.ts toggleConditions()' }).toEqual([null, null, null, null, a, b]);
    // A recording beside them, of a condition compared too.
    await conditions(page).nth(1).locator('[data-action="entry-condition-open"]').click();
    await roleCell(recordings(page).first(), 3).click();
    await expect.poll(async () => (await slots(page))[3], { message: 'Rule: recordings and conditions are compared side by side.' }).toMatch(/planA_1\.wav$/);
});

test('with a condition the base and what was compared taken off, the comparison names the list, where a press on 1 compares another (#1522)', async ({ page }) => {
    await open(page);
    const stop = await bridgeComparison(page, backend!, recipe);
    try {
        await setCondition(page, 'entry-base', 'group:orig');
        await roleCell(conditions(page).nth(1), 1).click();
        await showView(page, 'compare');
        await compared(page);
        const headline = page.locator('[data-stage-headline]'), rule = 'Rule: a hint names a control that leads on. Fix: baseAlone in src/webview/runtime/compare/trackStageMode.ts';
        await conditions(page).nth(1).locator('[data-action="entry-row-track"]').click();
        await expect.poll(() => slots(page)).toEqual([null, null, null, null]);
        await expect(headline, rule).toHaveText(STR.stageChooseInList);
        await roleCell(conditions(page).nth(1), 1).click();
        await expect.poll(() => slots(page), { message: rule }).toEqual([null, plan('planA'), null, null]);
        await compared(page);
        await expect(headline, rule).not.toHaveText(STR.stageChooseInList);
    } finally { await stop(); }
});

test('a small window shows the recording touched, of a compared condition and of a base its filter leaves out of the table, and plays it', async ({ page }) => {
    test.setTimeout(180_000);
    await open(page);
    const stop = await bridgeComparison(page, backend!, recipe);
    try {
        // The base is a set of plan A's "low" recordings, and the table lists the "high" ones.
        await page.locator('[data-action="entry-fadd"]').click();
        await page.locator('[data-action="entry-fcol"]').selectOption('csv:load');
        await page.locator('[data-entry-fvalue="high"]').uncheck();
        await page.locator('[data-action="entry-fcol"]').selectOption('csv:plan');
        for (const other of ['orig', 'planB']) await page.locator(`[data-entry-fvalue="${other}"]`).uncheck();
        await page.locator('[data-action="entry-fset"]').click();
        const set = setKey('low · planA');
        await page.locator('[data-action="entry-base"]').selectOption(`group:${set}`);
        await page.locator('[data-action="entry-fadd"]').click();
        await page.locator('[data-action="entry-fcol"]').selectOption('csv:load');
        await page.locator('[data-entry-fvalue="low"]').uncheck();
        await page.locator('[data-action="entry-fok"]').click();
        await roleCell(conditions(page).filter({ hasText: 'orig' }), 1).click();
        await showView(page, 'compare');
        await expect(page.locator('.track-stage')).toHaveAttribute('data-figure', 'true', { timeout: 60_000 });
        await compared(page);
        const lines = page.locator('[data-action="stage-spread"][data-spread="lines"]');
        if (await lines.isVisible()) await lines.click();
        await compared(page);
        const host = (await page.locator('[data-stage-figure] > canvas[data-figure]').boundingBox())!, [lane] = (await seen(page)).lanes;
        const rule = 'Rule: a small window shows the recording whose line is touched, and a click plays it (docs/display-rules.md R6)';
        for (const [line, name, fix] of [['compare1.2', /^orig_\d\.wav$/u, 'the lines given in src/webview/runtime/compare/trackStageMode.ts'], ['base2', /^planA_\d\.wav$/u, 'recording() in src/webview/runtime/entry/entryRuntime.ts']] as const) {
            const shown = page.locator('.stage-focus:visible [data-focus-name]');
            let found = false;
            for (const point of lane.lines.find(item => item.id === line)!.points.filter((at, index) => at && index % 9 === 4).slice(0, 25)) {
                await page.mouse.move(host.x + point![0], host.y + point![1]);
                found = await expect.poll(() => shown.innerText({ timeout: 100 }).catch(() => ''), { timeout: 400, intervals: [50] }).toMatch(name).then(() => true, () => false);
                if (found) { await page.mouse.click(host.x + point![0], host.y + point![1]); break; }
            }
            expect(found, `${rule}. Fix: ${fix}`).toBe(true);
            const file = await shown.innerText();
// (It is no track: its sound is asked for as a tile's.)
            await expect.poll(async () => (await posted<{ file: string }>(page, 'tile')).map(message => path.basename(message.file)), { message: `${rule}. Fix: ${fix}` }).toContain(file);
            await page.keyboard.press('Escape');
        }
    } finally {
        await stop();
    }
});

test('the median of every recording stays the base when the grouping changes; a group\'s goes with its grouping, and the page says which and puts it back (#1560)', async ({ page }) => {
    const rule = 'Rule: the median of every recording stays the base whatever the table is grouped by; a group\'s goes with its grouping, and the page says so with the way back (docs/design-spec.md D11). Fix: regroup() in src/webview/runtime/entry/entryBaseField.ts';
    await openEntry(page, files!, { language: 'en', recipe, csv: csv() });
    const base = page.locator('[data-action="entry-base"]'), shown = (): Promise<string> => base.evaluate(select => (select as HTMLSelectElement).selectedOptions[0]?.text ?? '');
    const all = STR.dsBaseGroupMedian.replace('{group}', STR.dsDistAll), bar = page.locator('[data-entry-undo]');
    await setCondition(page, 'entry-group', 'none');
    await roleCell(recordings(page).first(), 1).click();
    await expect.poll(shown).toBe(all);
    for (const group of ['csv:plan', 'csv:load', 'none', 'csv:plan']) {
        await setCondition(page, 'entry-group', group);
        await expect.poll(shown, `${rule} (${group})`).toBe(all);
        await expect(bar, rule).toBeHidden();
    }
    // A condition as the base is of its grouping.
    await base.selectOption({ label: 'orig' });
    await expect.poll(shown).toBe('orig');
    const before = await slots(page);
    await setCondition(page, 'entry-group', 'csv:load');
    await expect(bar.locator('.entry-undo-text'), rule).toContainText(STR.dsBaseGone.replace('{name}', 'orig'));
    await expect.poll(shown, rule).toBe(STR.dsBaseAsk);
    await bar.locator('[data-action="entry-undo-base"]').click();
    await expect.poll(shown, rule).toBe('orig');
    await expect(page.locator('[data-action="entry-group"]')).toHaveValue('csv:plan');
    expect(await slots(page), 'what is compared is as it was').toEqual(before);
    await expect(bar).toBeHidden();
    // Another base chosen meanwhile: the one that went is offered no more.
    await setCondition(page, 'entry-group', 'csv:load');
    await expect(bar).toBeVisible();
    await base.selectOption({ label: all });
    await expect(bar, rule).toBeHidden();
    await expect.poll(shown, rule).toBe(all);
    // (A comparison kept with it is named by it, not as a group without a name.)
    await roleCell(conditions(page).first(), 1).click();
    await page.locator(`${KEPT_MENU} > summary`).click();
    await expect(page.locator('#kept-new-name'), 'Fix: comparedText in src/webview/runtime/compare/keptComparisons.ts').toHaveValue(new RegExp(`${all}$`, 'u'));
    await page.keyboard.press('Escape');
    // So it is with one chosen by its cell 0.
    await base.selectOption((await base.locator('option[value^="group:"]').last().getAttribute('value')));
    const went = await shown();
    await setCondition(page, 'entry-group', 'csv:plan');
    await expect(bar.locator('.entry-undo-text'), rule).toContainText(went);
    await roleCell(conditions(page).nth(1), 0).click();
    await expect(bar, `${rule}; baseNow in src/webview/runtime/entry/entryUndo.ts`).toBeHidden();
    // Another CSV takes the grouping away by itself: the field still names the base.
    await base.selectOption({ label: all });
    await expect.poll(shown, rule).toBe(all);
    await pickCsv(page, 'numbers.csv', `audio_file,score\n${files!.map((file, index) => `${path.basename(file.filePath)},${index}`).join('\n')}\n`);
    await expect(page.locator('[data-action="entry-group"]')).toHaveValue('none');
    await expect.poll(shown, `${rule}; paint() in src/webview/runtime/entry/entryBaseField.ts`).toBe(all);
});

test('two conditions are drawn as their means: half the amplitude in every recording is 6.02 dB lower, a quarter 12.04; the report names each recording under its condition', async ({ page }) => {
    test.setTimeout(180_000);
    await open(page);
    const stop = await bridgeComparison(page, backend!, recipe);
    try {
        await setCondition(page, 'entry-base', 'group:orig');
        await roleCell(conditions(page).nth(2), 2).click();
        await roleCell(conditions(page).nth(1), 1).click();
        await showView(page, 'compare');
        await expect(page.locator('.track-stage')).toHaveAttribute('data-figure', 'true', { timeout: 60_000 });
        await compared(page);
        const legend = page.locator('[data-stage-legend] .compare-legend-item');
        await expect(legend).toHaveCount(3);
        await expect(legend.nth(1), 'Rule: a condition is said with how many recordings its mean is of. Fix: src/webview/screens/compareOverlay.ts setWords()').toContainText('planA');
        await expect(legend.nth(1)).toContainText('5');
        await expect(legend.nth(2)).toContainText('planB');
        await expect(legend.nth(2)).toContainText('3');
        const base = await level(page, 'base');
        expect(base - await level(page, 'compare1'), 'plan A is half of the original').toBeCloseTo(6.02, 0);
        // (Plan B's three are the first three of the original's five: louder by the takes' own steps, 0.7 dB at most.)
        expect(Math.abs(base - await level(page, 'compare2') - 12.04)).toBeLessThan(0.8);
        await page.locator('#export-menu > summary').click();
        await page.locator('[data-action="stage-report"]').click();
        await expect.poll(async () => (await posted(page, 'save-report-folder')).length, { timeout: 30_000 }).toBe(1);
        const [saved] = await posted<{ files: Array<{ name: string; text?: string }> }>(page, 'save-report-folder');
        const { comparisons } = JSON.parse(saved.files.find(file => file.name === 'definitions.json')!.text!) as { comparisons: Array<{ slot: number; condition?: string; file: string; base: { group: { name: string }; files: string[] } }> };
        const rule = 'Rule: a report names the recordings the figure is of (docs/design-spec.md D11). Fix: src/webview/runtime/compare/compareReport.ts comparedRows()';
        expect(comparisons.map(item => [item.slot, item.condition, item.file]), rule).toEqual([
            ...[1, 2, 3, 4, 5].map(take => [1, 'planA', `planA_${take}.wav`]), ...[1, 2, 3].map(take => [2, 'planB', `planB_${take}.wav`]),
        ]);
        expect(comparisons[0].base.files, rule).toEqual([1, 2, 3, 4, 5].map(take => `orig_${take}.wav`));
        // In Tracks a condition has no lane: the page says where it is compared.
        await showView(page, 'tracks');
        await expect(page.locator('#empty-state p')).toHaveText(STR.emptyConditions);
    } finally {
        await stop();
    }
});

test('of bands, the table under the figure has the mean level of the base and of each condition, and marks the bands whose difference has 0 outside its interval', async ({ page }) => {
    test.setTimeout(180_000);
    await open(page);
    const stop = await bridgeComparison(page, backend!, recipe);
    const FIX_TABLE = 'Fix: src/webview/screens/conditionTable.ts, compareOverlay.ts writeTable(), runtime/compare/stageTable.ts';
    try {
        await setCondition(page, 'entry-base', 'group:orig');
        await roleCell(conditions(page).nth(2), 2).click();
        await roleCell(conditions(page).nth(1), 1).click();
        await showView(page, 'compare');
        await expect(page.locator('.track-stage')).toHaveAttribute('data-figure', 'true', { timeout: 60_000 });
        await compared(page);
        const table = page.locator('.stage-table');
        await expect(table, `Rule: the table is of bands: a spectrum of lines has none. ${FIX_TABLE}`).toBeHidden();
        await page.locator('[data-action="step-preset-open"]').click();
        await page.locator('[data-preset="octave"]').click();
        await expect(table.locator('tbody tr'), `Rule: with three rows the table is open. ${FIX_TABLE}`).toHaveCount(3, { timeout: 60_000 });
        await compared(page);
        const row = (at: number): Promise<number[]> => table.locator('tbody tr').nth(at).locator('td').evaluateAll(cells => cells.map(cell => Number(/−?[\d.]+/u.exec([...cell.childNodes].filter(node => node.nodeType === 3).map(node => node.textContent).join(''))![0].replace('−', '-'))));
        const [base, planA] = [await row(0), await row(1)];
        expect(base.length).toBeGreaterThan(10);
        // (Each written to a tenth: two of them are off by a tenth at most.)
        for (const [at, value] of base.entries()) expect(Math.abs(value - planA[at] - 6.02), 'plan A is half of the original in every band').toBeLessThan(0.13);
        // (The takes differ by their own noise: in the lowest bands, of few hertz, the interval may reach 0.)
        const marks = await table.locator('tbody tr').nth(1).locator('td').evaluateAll(cells => cells.map(cell => [cell.classList.contains('is-apart'), (cell as HTMLElement).title] as const));
        for (const [apart, title] of marks) {
            const ends = /difference −6\.0 dB \(95 % interval ([+−][\d.]+) dB to ([+−][\d.]+) dB\)$/u.exec(title);
            expect(ends, title).not.toBeNull();
            expect(apart, `Rule: marked where the interval leaves 0 out. ${FIX_TABLE} (${title})`).toBe(ends![1][0] === ends![2][0]);
        }
        expect(marks.filter(([apart]) => apart).length).toBeGreaterThan(20);
        // Scrolled, the values pass under the heading row and the first column: both stand on the page's own ground.
        for (const theme of ['dark', 'light']) {
            await page.evaluate(kind => { document.body.dataset.themeKind = kind; }, theme);
            const grounds = await table.evaluate(element => ['thead td', 'thead th', 'tbody tr > :first-child'].map(cell => getComputedStyle(element.querySelector(cell)!).backgroundColor));
            const ground = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
            expect(grounds, `Rule: no value shows through the headings, in the ${theme} theme (#1544). Fix: .stage-table in src/webview/runtime/compare/compareStyles.ts`).toEqual([ground, ground, ground]);
        }
        const button = table.locator('[data-action="stage-table"]');
        await button.click();
        await expect(button).toHaveAttribute('aria-expanded', 'false');
        await expect(table.locator('table')).toHaveCount(0);
        await button.click();
        await expect(table.locator('tbody tr')).toHaveCount(3);
    } finally {
        await stop();
    }
});

test('a lane a recording, of spectra and of spectrograms: the base condition\'s recordings are there beside the compared one\'s', async ({ page }) => {
    test.setTimeout(180_000);
    await open(page);
    const stop = await bridgeComparison(page, backend!, recipe);
    try {
        await setCondition(page, 'entry-base', 'group:orig');
        await roleCell(conditions(page).nth(2), 1).click();
        await showView(page, 'compare');
        await expect(page.locator('.track-stage')).toHaveAttribute('data-figure', 'true', { timeout: 60_000 });
        await compared(page);
        const lanes = (kind: string): string[] => [...[1, 2, 3, 4, 5].map(n => `${kind}-base${n}`), ...[1, 2, 3].map(n => `${kind}-compare${n}`)];
        const drawn = async (): Promise<string[]> => { const now = await seen(page); return now.waiting ? [] : now.lanes.map(lane => lane.id); };
        const rule = 'Rule: where nothing is laid over, a condition and its base are drawn a recording at a time (docs/display-rules/R06.md). Fix: src/webview/runtime/compare/comparedSets.ts withBase()';
        await page.locator('[data-action="stage-layout"]').click();
        await expect.poll(drawn, { timeout: 60_000, message: rule }).toEqual(lanes('own'));
        await page.locator('[data-action="step-preset-open"]').click();
        await page.locator('[data-preset="spectrogram"]').click();
        await expect.poll(drawn, { timeout: 60_000, message: rule }).toEqual(lanes('image'));
    } finally {
        await stop();
    }
});

test('conditions compared, their base and the grouping come back when the folder opens again; with none of its recordings there, one does not', async ({ page }) => {
    await open(page);
    await setCondition(page, 'entry-base', 'group:orig');
    await roleCell(conditions(page).nth(1), 1).click();
    await expect.poll(async () => (await posted<{ session?: { slots?: unknown[]; baseGroup?: string } }>(page, 'entry-save-session')).at(-1)?.session?.slots?.[1] ?? null, { timeout: 5000 }).toBe(plan('planA'));
    const { session } = (await posted<{ session: Record<string, unknown> }>(page, 'entry-save-session')).at(-1)!;
    await openEntry(page, files!, { recipe, session, csv: csv() });
    await expect.poll(() => slots(page)).toEqual([null, plan('planA'), null, null]);
    await expect(page.locator('[data-action="entry-base"]')).toHaveValue('group:orig');
    await expect(recordings(page), 'Rule: a grouping the user chose lists its conditions closed, also on reopening. Fix: src/webview/runtime/entry/entrySession.ts groupPicked').toHaveCount(0);
    // (Another window: the page before would go on drawing its own recordings.)
    await page.goto('about:blank');
    await openEntry(page, files!.slice(0, 3), { recipe, session, csv: csv() });
    await expect.poll(() => slots(page), { message: 'Rule: a condition none of whose recordings the folder has is not compared. Fix: src/webview/runtime/entry/entryLines.ts gone()' }).toEqual([null, null, null, null]);
    // Its recordings are there and none can be read: it stays compared, for the figure to say so.
    await page.goto('about:blank');
    await openEntry(page, files!, { recipe, session, csv: csv(), headers: null });
    await answerProbe(page, Object.fromEntries(files!.map(({ filePath }) => [filePath, filePath.includes('planA_') ? 'no fmt chunk' : 1])));
    await expect(conditions(page).locator('.entry-nm')).toHaveText(['orig', 'planB']);
    expect(await slots(page), 'Rule: recordings that could not be read are left out of no comparison unsaid (docs/display-rules/R06.md). Fix: src/webview/runtime/entry/entryLines.ts gone()').toEqual([null, plan('planA'), null, null]);
});

test('"Compared only" with a condition compared: the distribution counts its recordings, as the table lists them', async ({ page }) => {
    await open(page);
    await pickCsv(page, 'scores.csv', ['audio_file,plan,score', ...files!.map(({ filePath }, at) => `${path.basename(filePath)},${path.basename(path.dirname(filePath))},${at / 10}`)].join('\n'));
    await setCondition(page, 'entry-value', 'csv:score');
    await setCondition(page, 'entry-base', 'group:orig');
    await roleCell(conditions(page).nth(2), 1).click();
    await page.locator('[data-action="entry-tracks-only"]').click();
    await expect(conditions(page)).toHaveCount(2);
    await expect.poll(() => counted(page), { timeout: 15_000, message: 'Rule: the distribution draws the recordings the table lists (docs/display-rules/R06.md). Fix: src/webview/runtime/entry/entryRuntime.ts distributionRows()' }).toEqual([['orig', 5], ['planB', 3]]);
    await conditions(page).nth(1).locator('[data-action="entry-row-track"]').click();
    const follows = 'Rule: "Compared only" follows what is compared, a condition too. Fix: src/webview/runtime/entry/entryRuntime.ts changed of createEntryCompared()';
    await expect(conditions(page).locator('.entry-nm'), follows).toHaveText(['orig']);
    await expect.poll(() => counted(page), { timeout: 15_000, message: follows }).toEqual([['orig', 5]]);
});

test('the recordings a filter would leave are made one set: listed and compared beside the others, the filter as it was; it can be the base, comes back on reopening, and is dissolved', async ({ page }) => {
    await open(page);
    const rule = 'Rule: a set is made of a filter and leaves everything else as it was (docs/design-spec.md D11). Fix: src/webview/runtime/entry/entrySets.ts, entryRuntime.ts makeSet()';
    const [orig, a] = [plan('orig'), plan('planA')], base = page.locator('[data-action="entry-base"]');
    // Listed: the "high" recordings of each plan.
    await page.locator('[data-action="entry-fadd"]').click();
    await page.locator('[data-action="entry-fcol"]').selectOption('csv:load');
    await page.locator('[data-entry-fvalue="low"]').uncheck();
    await page.locator('[data-action="entry-fok"]').click();
    await base.selectOption('group:orig');
    await roleCell(conditions(page).nth(1), 1).click();
    await expect.poll(() => slots(page)).toEqual([null, a, null, null]);
    // Plan A's "low" ones, over two columns.
    await page.locator('[data-action="entry-fchip"]').click();
    await page.locator('[data-entry-fvalue="low"]').check();
    await page.locator('[data-entry-fvalue="high"]').uncheck();
    await page.locator('[data-action="entry-fcol"]').selectOption('csv:plan');
    for (const other of ['orig', 'planB']) await page.locator(`[data-entry-fvalue="${other}"]`).uncheck();
    const make = page.locator('[data-action="entry-fset"]');
    await expect(make).toHaveText(STR.dsFilterSet.replace('{n}', '3'));
    await make.click();
    const set = setKey('low · planA'), names = conditions(page).locator('.entry-nm');
    await expect(names, rule).toHaveText(['low · planA', 'orig', 'planA', 'planB']);
    await expect(conditions(page).locator('.entry-condition-n'), rule).toHaveText([3, 3, 2, 2].map(n => STR.conditionCount.replace('{n}', String(n))));
    await expect.poll(() => slots(page), { message: rule }).toEqual([null, a, set, null]);
    await expect(base, rule).toHaveValue('group:orig');
    // ▸ lists its recordings, though the filter leaves them out; ↓ goes through them and on.
    await conditions(page).first().locator('[data-action="entry-condition-open"]').click();
    await expect(recordings(page).locator('.entry-nm')).toContainText(['planA_1.wav', 'planA_3.wav', 'planA_5.wav']);
    await conditions(page).first().locator('[data-action="entry-condition-open"]').click();
    // It is a base as any condition is, whatever the table is grouped by.
    await base.selectOption(`group:${set}`);
    await expect.poll(() => slots(page), { message: rule }).toEqual([null, a, orig, null]);
    await setCondition(page, 'entry-group', 'none');
    await expect(base, 'Rule: a set stays the base when the table is grouped another way. Fix: src/webview/runtime/entry/entryRuntime.ts').toHaveValue(`group:${set}`);
    await expect(names).toHaveText(['low · planA']);
    await setCondition(page, 'entry-group', 'csv:plan');
    await expect.poll(async () => { const kept = (await posted<{ session?: { group?: string; baseGroup?: string; sets?: unknown[] } }>(page, 'entry-save-session')).at(-1)?.session; return [kept?.sets?.length, kept?.baseGroup, kept?.group]; }, { timeout: 5000 }).toEqual([1, set, 'csv:plan']);
    const { session } = (await posted<{ session: Record<string, unknown> }>(page, 'entry-save-session')).at(-1)!;
    await page.goto('about:blank');
    await openEntry(page, files!, { recipe, session, csv: csv() });
    await expect(names, 'Rule: a set comes back with its folder. Fix: src/webview/runtime/entry/entrySession.ts').toHaveText(['low · planA', 'orig', 'planA', 'planB']);
    await expect(base).toHaveValue(`group:${set}`);
    await conditions(page).first().hover();
    await conditions(page).first().locator('[data-action="entry-set-dissolve"]').click();
    await expect(names).toHaveText(['orig', 'planA', 'planB']);
    await expect(base.locator('option:checked'), 'Rule: with the set that was the base dissolved, the base is asked for.').toHaveText(STR.dsBaseAsk);
});

test('a recording listed under a set and under its own condition has its small picture on both lines, asked for once', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);
    const stop = await bridgeComparison(page, backend!, recipe);
    const tiles = bridgeTiles(page, backend!, { files: files!.map(file => file.filePath), notListed: STR.fileNotInSession });
    const rule = 'Rule: every line of a recording has its picture (docs/display-rules/R04.md). Fix: src/webview/runtime/entry/entryRuntime.ts placeThumbs() and src/webview/runtime/common/rowThumbs.ts';
    await page.locator('[data-action="entry-fadd"]').click();
    await page.locator('[data-action="entry-fcol"]').selectOption('csv:plan');
    for (const other of ['orig', 'planA']) await page.locator(`[data-entry-fvalue="${other}"]`).uncheck();
    await page.locator('[data-action="entry-fset"]').click();
    for (const at of [0, 3]) await conditions(page).nth(at).locator('[data-action="entry-condition-open"]').click();
    await expect(recordings(page).locator('.entry-nm')).toContainText(['planB_1.wav', 'planB_2.wav', 'planB_3.wav', 'planB_1.wav', 'planB_2.wav', 'planB_3.wav']);
    // Each line's file, and the files of the drawn pictures that stand on it.
    const drawn = (): Promise<string[][]> => page.evaluate(() => {
        const pictures = [...document.querySelectorAll<HTMLElement>('.entry-thumb.is-drawn')].map(host => ({ key: host.dataset.key!, box: host.getBoundingClientRect() }));
        return [...document.querySelectorAll<HTMLElement>('[data-entry-rows] tr.entry-row:not(.is-condition)')].map(line => {
            const { top, bottom } = line.getBoundingClientRect();
            return [line.dataset.key!, ...pictures.filter(({ box }) => (box.top + box.bottom) / 2 > top && (box.top + box.bottom) / 2 < bottom).map(({ key }) => key)];
        });
    });
    await expect.poll(async () => (await drawn()).map(([line, ...on]) => on.length === 1 && on[0] === line), { message: rule, timeout: 60_000 }).toEqual(Array(6).fill(true));
    expect(new Set(tiles.asked).size, 'Rule: a recording on two lines is read once. Fix: src/webview/runtime/common/rowThumbs.ts show()').toBe(tiles.asked.length);
    // The set closed: its lines' pictures go, the others stay.
    await conditions(page).first().locator('[data-action="entry-condition-open"]').click();
    await expect(page.locator('.entry-thumb')).toHaveCount(3);
    await expect.poll(async () => (await drawn()).map(([line, ...on]) => on.length === 1 && on[0] === line), { message: rule }).toEqual(Array(3).fill(true));
    await tiles.stop();
    expect(await stop(), 'the backend refused no request').toEqual([]);
});

test('a recording listed only under a set is taken out by Delete; a set dissolved while a recording stands over it as the base does not come back as it', async ({ page }) => {
    await open(page);
    const base = page.locator('[data-action="entry-base"]'), count = conditions(page).first().locator('.entry-condition-n');
    // A set of plan B, and the table filtered to plan A: the set's recordings are listed under it alone.
    await page.locator('[data-action="entry-fadd"]').click();
    await page.locator('[data-action="entry-fcol"]').selectOption('csv:plan');
    for (const other of ['orig', 'planA']) await page.locator(`[data-entry-fvalue="${other}"]`).uncheck();
    await page.locator('[data-action="entry-fset"]').click();
    const set = (await slots(page)).find(key => key !== null)!;
    await page.locator('[data-action="entry-fadd"]').click();
    await page.locator('[data-action="entry-fcol"]').selectOption('csv:plan');
    for (const other of ['orig', 'planB']) await page.locator(`[data-entry-fvalue="${other}"]`).uncheck();
    await page.locator('[data-action="entry-fok"]').click();
    await conditions(page).first().locator('[data-action="entry-condition-open"]').click();
    await expect(count).toHaveText(STR.conditionCount.replace('{n}', '3'));
    await recordings(page).first().locator('.entry-nm').click();
    await page.keyboard.press('Delete');
    await expect(count, 'Rule: Delete takes out the recording the focus is on, wherever it is listed. Fix: excludeFocused() in src/webview/runtime/entry/entryRuntime.ts').toHaveText(STR.conditionCount.replace('{n}', '2'));
    await expect(page.locator('[data-action="entry-view-excluded"]')).toHaveText(STR.dsExcluded.replace('{n}', '1'));
    // The set is the base, then a recording is; the set is dissolved, and the recording is the base no more.
    await base.selectOption(`group:${set}`);
    await base.selectOption({ label: 'planA_1.wav' });
    const stored = async (): Promise<unknown> => { const session = (await posted<{ session?: { baseGroup?: string | null; sets?: unknown[] } }>(page, 'entry-save-session')).at(-1)?.session; return [session?.sets?.length ?? 0, session?.baseGroup]; };
    await expect.poll(stored).toEqual([1, set]);
    await conditions(page).first().hover();
    await conditions(page).first().locator('[data-action="entry-set-dissolve"]').click();
    await expect(conditions(page)).toHaveCount(1);
    await expect.poll(stored, { message: 'Rule: a set dissolved is the base no more, also under a recording that is. Fix: dropGone() in src/webview/runtime/entry/entryRuntime.ts' }).toEqual([0, null]);
});

test('a recording listed under a set and under its condition: ↓ and ↑ go through every line once', async ({ page }) => {
    await open(page);
    await page.locator('[data-action="entry-fadd"]').click();
    await page.locator('[data-action="entry-fcol"]').selectOption('csv:plan');
    for (const other of ['orig', 'planA']) await page.locator(`[data-entry-fvalue="${other}"]`).uncheck();
    await page.locator('[data-action="entry-fset"]').click();
    await conditions(page).first().locator('[data-action="entry-condition-open"]').click();
    await conditions(page).nth(3).locator('[data-action="entry-condition-open"]').click();
    await expect(recordings(page)).toHaveCount(6);
    await conditions(page).first().locator('.entry-nm').click();
    await page.locator('[data-entry-table]').focus();
    const focused = page.locator('[data-entry-rows] tr.is-focused .entry-nm');
    const gone: string[] = [];
    for (let step = 0; step < 9; step++) { await page.keyboard.press('ArrowDown'); await expect(focused).toHaveCount(1); gone.push((await focused.textContent())!); }
    // (A recording's name is written whole beside its two halves.)
    const takes = ['planB_1.wav', 'planB_2.wav', 'planB_3.wav'].map(name => name + name);
    expect(gone, 'Rule: ↓ goes on from the line it is on, not from the first of that recording. Fix: moveFocus() in src/webview/runtime/entry/entryRuntime.ts').toEqual([...takes, 'orig', 'planA', 'planB', ...takes]);
    // ＋ by the keyboard on the line under the set: the focus stays on that line.
    const under = page.locator('[data-entry-rows] tr[data-in-set]').first();
    await under.locator('.entry-nm').click();
    await expect(under).toHaveClass(/is-focused/);
    await under.locator('[data-action="entry-row-track"]').focus();
    await page.keyboard.press('Space');
    await expect.poll(async () => (await slots(page)).filter(key => key?.includes('planB_1'))).toHaveLength(0);
    await expect(under, 'Rule: the focus is on the line operated on, by the pointer or the keyboard. Fix: withKey() in src/webview/runtime/entry/entryRuntime.ts').toHaveClass(/is-focused/);
    await expect(page.locator('[data-entry-rows] tr.is-focused')).toHaveCount(1);
    // Delete on a recording's own line goes on to the line after it there, not after it under the set; undone, the focus is back on it.
    const rule = 'Rule: after Delete the focus is on the line beside. Fix: excludeFocused() in src/webview/runtime/entry/entryRuntime.ts', now = page.locator('[data-entry-rows] tr.is-focused');
    const last = page.locator('[data-entry-rows] tr.entry-row:not([data-in-set])', { hasText: 'planB_3.wav' });
    await last.locator('.entry-nm').click();
    await page.keyboard.press('Delete');
    await expect(now, rule).toContainText('planB_2.wav');
    await expect(now, rule).not.toHaveAttribute('data-in-set', /./);
    await page.locator('[data-action="entry-undo-exclude"]').click();
    await expect(last, 'Rule: a recording taken back has the focus on its line again. Fix: entry-undo-exclude in src/webview/runtime/entry/entryRuntime.ts').toHaveClass(/is-focused/);
});

test('recordings ticked in the base field are the base together; one alone is the base by itself, and the base stays until some are', async ({ page }) => {
    await open(page);
    const rule = 'Rule: the base is a recording, a condition or any recordings ticked (docs/design-spec.md D11). Fix: src/webview/runtime/entry/entryBasePicker.ts';
    const base = page.locator('[data-action="entry-base"]'), go = page.locator('[data-action="entry-base-pick"]'), box = (name: string) => page.locator('[data-entry-bpick] label', { hasText: name }).locator('input');
    await base.selectOption('group:orig');
    await roleCell(conditions(page).nth(1), 1).click();
    await base.selectOption('pick');
    // Another popover takes its place.
    await page.locator('[data-action="entry-fadd"]').click();
    await expect(page.locator('[data-entry-fsearch]'), 'Rule: one popover is open at a time, the last asked for. Fix: shutAll() in src/webview/runtime/entry/entryRuntime.ts').toBeVisible();
    await expect(page.locator('[data-entry-bpick]')).toHaveCount(0);
    await base.selectOption('pick');
    await expect(page.locator('[data-entry-fsearch]')).toHaveCount(0);
    await expect(base, rule).toHaveValue('group:orig');
    await expect(go, 'the recordings of the base now are ticked').toHaveText(STR.dsBasePickGo.replace('{n}', '5'));
    for (const take of [3, 4, 5]) await box(`orig_${take}.wav`).uncheck();
    await page.locator('[data-entry-bsearch]').fill('planB_1');
    await box('planB_1.wav').check();
    await expect(go, 'what is ticked stays so, found by the search or not').toHaveText(STR.dsBasePickGo.replace('{n}', '3'));
    await go.click();
    await expect(conditions(page).first().locator('.entry-nm'), rule).toContainText('orig_1.wav');
    await expect(conditions(page).first().locator('.role-cell.is-on.slot-0'), rule).toHaveCount(1);
    await expect(conditions(page)).toHaveCount(4);
    await expect.poll(() => slots(page)).toEqual([null, plan('planA'), null, null]);
    await base.selectOption('pick');
    for (const file of ['orig_1.wav', 'planB_1.wav']) await box(file).uncheck();
    await go.click();
    await expect.poll(async () => (await slots(page))[0], { message: rule }).toMatch(/orig_2\.wav$/);
    // Esc leaves the base as it is.
    await base.selectOption('pick');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-entry-bpick]')).toHaveCount(0);
    await expect(base).toHaveValue('row');
});

for (const width of [900, 390]) test(`on a page ${width} px wide the list stays while recordings are given their numbers, folds once one compared already is pressed, and the base and what is compared are changed at the figure`, async ({ page }) => {
    const rule = 'Rule: on a narrow page the list stays for the next choice, and closes to show one compared already (docs/design-spec.md D02). Fix: src/webview/runtime/entry/entryRuntime.ts, sourcesPanel.ts fold()';
    const atFigure = 'Rule: the base and what is compared can be changed at the figure (docs/design-spec.md D11). Fix: src/webview/runtime/entry/entryAtFigure.ts, roleChip.ts';
    const list = page.locator('#selection-sidebar'), base = page.locator('[data-action="entry-base"]');
    await page.setViewportSize({ width, height: 844 });
    await openEntry(page, files!, { recipe, docked: true, csv: csv() });
    if (!await list.isVisible()) await page.locator('#selection-list-button').click();
    await setCondition(page, 'entry-group', 'none');
    await setCondition(page, 'entry-group', 'csv:plan');
    await expect(conditions(page)).toHaveCount(3);
    await base.selectOption('group:orig');
    await roleCell(conditions(page).nth(1), 1).click();
    await roleCell(conditions(page).nth(2), 2).click();
    await expect.poll(() => slots(page)).toEqual([null, plan('planA'), plan('planB'), null]);
    await expect(list, rule).toBeVisible();
    await roleCell(conditions(page).nth(2), 2).click();
    await expect.poll(() => slots(page)).toEqual([null, plan('planA'), null, null]);
    await expect(list, rule).toBeVisible();
    await conditions(page).nth(1).locator('.entry-nm').click();
    await expect(list, rule).toBeHidden();
    await expect(page.locator('#selection-list-button')).toBeFocused();
    await showView(page, 'compare');
    await expect(list).toBeHidden();

    const chip = (slot: number) => page.locator(`[data-stage-legend] .role-chip-face[data-role="${slot}"]`), other = page.locator('[data-stage-legend] [data-role-other]');
    await chip(1).click();
    await expect(other.locator('option'), atFigure).toHaveText(['planA', 'planB']);
    const box = (await other.boundingBox())!;
    expect(box.x, 'the menu is on the page').toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    await other.selectOption(plan('planB'));
    await expect.poll(() => slots(page), { message: atFigure }).toEqual([null, plan('planB'), null, null]);
    await expect(page.locator('[data-stage-legend]')).toContainText('planB');
    await expect(chip(1), 'the role’s chip keeps the focus').toBeFocused();
    // The base, from the ▾ of a condition; a recording that is the base has its chip.
    await page.locator('[data-action="stage-base-info"]').click();
    await page.locator('[data-stage-base-choice]').selectOption({ label: 'orig_2.wav' });
    await expect.poll(async () => (await slots(page))[0], { message: atFigure }).toMatch(/orig_2\.wav/);
    await chip(0).click();
    await other.selectOption({ label: 'orig_3.wav' });
    await expect.poll(async () => (await slots(page))[0], { message: atFigure }).toMatch(/orig_3\.wav/);
    // Ticking several is done in the list, which comes for it.
    await chip(0).click();
    await other.selectOption('pick');
    await expect(list, 'Rule: the list opens where it has something to ask. Fix: src/webview/runtime/entry/sourcesPanel.ts fold()').toBeVisible();
    await expect(page.locator('[data-entry-bpick]')).toBeVisible();
});
