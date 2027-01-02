import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, settled, test, type Page } from './canvasAudit';
import { backendRequired, openEntry, type ScannedFile } from './entryHelpers';
import { bridgeComparison, RealBackend, runFixture } from './realBackend';

/**
 * The curve of the filter whose settings are open over the comparison's spectrum (#1435), through the REAL backend: a
 * drag of its handle, the keys on it and the number field give the same step; what is compared is computed once for one
 * drag, at the release; Esc puts a drag back, then closes the settings without leaving the comparison; the curve goes
 * with the settings.
 */
const repoRoot = path.resolve(__dirname, '..', '..', '..');
let folder = '', fixtureError = '';
let recipe: Record<string, unknown> = {};
let files: ScannedFile[] | undefined;
let backend: RealBackend | undefined;
let stop: (() => Promise<string[]>) | undefined;

test.beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'filter-curve-ui-'));
    const written = runFixture(path.join('src', 'test', 'fixtures', 'stackPair', 'generate.py'), [folder]);
    if (!written.out) { fixtureError = written.error ?? ''; return; }
    recipe = JSON.parse(readFileSync(path.join(repoRoot, 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as Record<string, unknown>;
    try {
        backend = new RealBackend();
        const scanned: ScannedFile[] = [];
        for (const filePath of written.out.trim().split('\n').slice(0, 2)) scanned.push({ filePath, result: await backend.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) });
        files = scanned;
    } catch (error) { fixtureError = String(error); }
});
test.afterAll(() => { backend?.close(); rmSync(folder, { recursive: true, force: true }); });
test.beforeEach(async ({ page }) => {
    if (!files && backendRequired()) throw new Error(`the Python backend is required here but the stackPair fixture could not be analysed: ${fixtureError}`);
    test.skip(!files, `no Python backend with wandas: ${fixtureError}`);
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEntry(page, files!, { language: 'en', recipe, fresh: false });
    stop = await bridgeComparison(page, backend!, recipe);
    await page.keyboard.press('0');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
    await page.evaluate(paths => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 3, channelCount: 1, sampleCount: 48000,
        channels: [{ label: 'L', peakAbsolute: 0.1, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 1.1], maxT: [0.4, 1.4], absolutePeak: 0.1 } }],
    })) } })), files!.map(file => file.filePath));
    await expect(page.locator('.track-stage')).toHaveAttribute('data-figure', 'true', { timeout: 30_000 });
    await drawn(page);
    const steps = page.locator('[data-action="stage-steps"][aria-expanded="false"]');
    if (await steps.count()) await steps.click();
});
test.afterEach(async () => { expect(await stop?.() ?? []).toEqual([]); stop = undefined; });

interface Seen { waiting: boolean; lanes: Array<{ frame: { left: number; top: number; width: number; height: number }; lines: unknown[] }> }
const seen = (page: Page): Promise<Seen> => page.locator('[data-stage-figure] > canvas[data-figure]').evaluate(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => Seen }).__figureInspect());
const drawn = async (page: Page): Promise<void> => {
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && !!now.lanes[0]?.lines.length; }, { timeout: 30_000 }).toBe(true);
    await settled(page);
};
const HANDLE = '[data-stage-figure] .filter-handle';
const chip = (page: Page) => page.locator('.track-stage-bar .step-chip', { hasText: 'HPF' });
const field = (page: Page) => page.locator('[data-step-form] [data-step-param="cutoff"]');
const openSettings = async (page: Page): Promise<void> => {
    await chip(page).locator('[data-action="step-settings"]').click();
    await expect(page.locator(HANDLE)).toBeVisible();
    await settled(page);
};
/** The chains the comparison asked its recordings for, one entry a chain (every recording is asked with it). */
const cutoffsAsked = (page: Page): Promise<number[]> => page.evaluate(() => {
    const scans = (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; recipe?: { nodes: Array<{ operation: string; params: { entries: Array<[string, unknown]> } }> } }> }).__uiSmokePostedMessages;
    const asked = scans.filter(message => message.type === 'compare-scan').flatMap(message => message.recipe?.nodes.filter(node => node.operation.endsWith('highpass_filter')) ?? []);
    return [...new Set(asked.map(node => { const value = node.params.entries.find(([name]) => name === 'cutoff')?.[1]; return Number(typeof value === 'number' ? value : (value as { value?: unknown }).value ?? JSON.stringify(value).match(/[\d.]+/u)?.[0]); }))];
});
const middle = async (page: Page): Promise<{ x: number; y: number }> => { const box = (await page.locator(HANDLE).boundingBox())!; return { x: box.x + box.width / 2, y: box.y + box.height / 2 }; };

test('a drag of the handle, the keys and the number field give the same step, and one drag is computed once (#1435)', async ({ page }) => {
    await openSettings(page);
    expect(await middle(page).then(at => page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.filter-handle'), at)), 'nothing lies over the handle').toBe(true);
    const from = await middle(page), before = await cutoffsAsked(page);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    for (const by of [40, 90, 160, 200]) {
        await page.mouse.move(from.x + by, from.y);
        await expect(page.locator(`${HANDLE} > span`)).toHaveText(`${await field(page).inputValue()} Hz`);
    }
    const dragged = Number(await field(page).inputValue());
    expect(dragged).toBeGreaterThan(1000);
    expect((await middle(page)).x).toBeCloseTo(from.x + 200, -1);
    await settled(page);
    expect(await cutoffsAsked(page), 'nothing is computed while the handle moves').toEqual(before);
    await page.mouse.up();
    await expect(chip(page)).toContainText(`${dragged} Hz`);
    await drawn(page);
    expect(await cutoffsAsked(page), 'one computation for one drag').toEqual([...before, dragged]);
    await expect(page.locator(HANDLE), 'the settings and the curve stay').toBeFocused();

    // The keys: held for three presses, worked out when let go.
    await page.keyboard.down('ArrowRight');
    await page.keyboard.down('ArrowRight');
    await page.keyboard.down('ArrowRight');
    const keyed = Number(await field(page).inputValue());
    expect(keyed / dragged).toBeCloseTo(2 ** (3 / 24), 1);
    expect(await cutoffsAsked(page)).toEqual([...before, dragged]);
    await page.keyboard.up('ArrowRight');
    await expect(chip(page)).toContainText(`${keyed} Hz`);
    await drawn(page);

    // The field: the handle follows what is typed, and Apply gives a chain that was already asked for by the drag.
    await field(page).fill(String(dragged));
    await expect(page.locator(`${HANDLE} > span`)).toHaveText(`${dragged} Hz`);
    await field(page).press('Enter');
    await expect(chip(page)).toContainText(`${dragged} Hz`);
    await expect(page.locator(HANDLE), 'the curve goes with the settings').toHaveCount(0);
    await expect(page.locator('.filter-curve-layer')).toBeHidden();
    await drawn(page);
    expect(await cutoffsAsked(page), 'the same step as the drag\'s').toEqual([...before, dragged, keyed]);
});

test('Esc puts a cutoff being moved back, then closes the settings and stays in the comparison; ↶ takes back one drag (#1435)', async ({ page }) => {
    await openSettings(page);
    const from = await middle(page), before = await cutoffsAsked(page);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 120, from.y);
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveValue('20');
    await page.mouse.up();
    await expect(chip(page)).toContainText('20 Hz');
    expect(await cutoffsAsked(page)).toEqual(before);
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(from.x + 120, from.y);
    await page.mouse.up();
    await expect(chip(page)).not.toContainText(/(^|\s)20 Hz/u);
    // A cutoff typed with more digits than a handle gives goes back to every one of them, from the keys too.
    await field(page).fill('1234.5');
    await page.locator(HANDLE).focus();
    await page.keyboard.down('ArrowRight');
    await expect(field(page)).toHaveValue('1270');
    await page.keyboard.press('Escape');
    await expect(field(page)).toHaveValue('1234.5');
    await page.keyboard.up('ArrowRight');
    await page.keyboard.press('Escape');
    await expect(page.locator('[data-step-form]')).toHaveCount(0);
    await expect(page.locator(HANDLE)).toHaveCount(0);
    await expect(chip(page).locator('[data-action="step-settings"]')).toBeFocused();
    await expect(page.locator('.track-stage')).toBeVisible();
    await page.locator('[data-action="step-undo"]').click();
    await expect(chip(page)).toContainText('20 Hz');
    await drawn(page);
});

test('the settings stand clear of the handles, over one spectrum and over a lane a recording (#1435)', async ({ page }) => {
    const stack = page.locator('[data-action="stage-stack"]');
    if (await stack.getAttribute('aria-pressed') === 'true') await stack.click();
    for (const apart of [false, true]) {
        if (apart) { await page.keyboard.press('Escape'); await page.locator('[data-action="stage-layout"]').click(); }
        await drawn(page);
        await openSettings(page);
        const form = (await page.locator('[data-step-form]').boundingBox())!, at = await middle(page);
        expect(form.y, 'under the row the handles move along').toBeGreaterThan(at.y + 10);
        // (Too low a window for the settings under the row: they stand over it.)
        await page.setViewportSize({ width: 1400, height: Math.round(at.y + form.height) });
        await expect.poll(async () => { const low = (await page.locator('[data-step-form]').boundingBox())!, row = (await middle(page)).y; return low.y > row + 10 || low.y + low.height < row - 10; }).toBe(true);
        await page.setViewportSize({ width: 1400, height: 900 });
        await expect.poll(async () => (await page.locator('[data-step-form]').boundingBox())!.y > (await middle(page)).y + 10).toBe(true);
        await expect(page.locator(HANDLE), 'one handle, whatever the lanes').toHaveCount(1);
    }
});
