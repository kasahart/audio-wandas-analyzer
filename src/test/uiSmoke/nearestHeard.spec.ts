import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { getStrings } from '../../shared/i18n/strings';
import { backendRequired, openEntry, readLargest, roleCell, type ScannedFile } from './entryHelpers';
import { bridgeComparison, bridgeTiles, RealBackend, runFixture } from './realBackend';

/**
 * With a median as the base, the recording nearest to it is heard for it and named (#1561; runtime/compare/
 * nearestRecording.ts). Through the real backend: base.wav is as the compared one (again.wav), and the other three have a tone it
 * has not, so the median is theirs, and the first of them is the nearest (fixtures/narrow).
 */
const RULE = 'Rule: what is heard for a median is the recording nearest to it, named beside ▶ (docs/display-rules/R01.md). Fix: src/webview/runtime/compare/nearestRecording.ts';
const repoRoot = path.resolve(__dirname, '..', '..', '..');
let files: ScannedFile[] | undefined;
let backend: RealBackend | undefined;
let folder = '';
let recipe: Record<string, unknown> = {};
let why = '';

test.beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'nearest-'));
    recipe = JSON.parse(readFileSync(path.join(repoRoot, 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as Record<string, unknown>;
    const written = runFixture(path.join('src', 'test', 'fixtures', 'narrow', 'generate.py'), [folder]);
    if (!written.out) { why = written.error ?? ''; return; }
    const [base, compare] = written.out.trim().split('\n');
    const copy = (from: string, name: string): string => { const to = path.join(folder, name); copyFileSync(from, to); return to; };
    try {
        backend = new RealBackend();
        const scanned: ScannedFile[] = [];
        for (const filePath of [copy(base, 'again.wav'), base, compare, copy(compare, 'other.wav'), copy(compare, 'third.wav')]) scanned.push({ filePath, result: await backend.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) });
        files = scanned;
    } catch (error) { why = String(error); }
});
test.afterAll(() => {
    backend?.close();
    if (folder) rmSync(folder, { recursive: true, force: true });
});

const sound = (file: string): string => `data:audio/wav;base64,${readFileSync(file).toString('base64')}`;
/** (The page under test plays nothing by itself: an element counts as playing from its play() to its pause().) */
const playable = (page: Page): Promise<void> => page.evaluate(() => {
    const playing = new WeakSet<HTMLMediaElement>();
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) { playing.add(this); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) { playing.delete(this); };
    Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get(this: HTMLMediaElement) { return !playing.has(this); } });
});
interface Ask { type: string; filePath: string }
const asks = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Ask[] }).__uiSmokePostedMessages.filter(message => message.type === 'request-band-audio').map(message => message.filePath));

/** Goes through them in this language; the recordings asked for through the band in the end. */
async function heardFor(page: Page, language: 'en' | 'ja'): Promise<string[]> {
    test.skip(!files && !backendRequired(), `no Python backend with wandas for the narrow fixture: ${why}`);
    test.setTimeout(120_000);
    const strings = getStrings(language), named = strings.nearestName.replace('{name}', 'compare.wav');
    await page.setViewportSize({ width: 1280, height: 900 });
    await openEntry(page, files!, { language, recipe });
    const stop = await bridgeComparison(page, backend!, recipe);
    const tiles = bridgeTiles(page, backend!, { files: files!.map(file => file.filePath), notListed: strings.fileNotInSession, audio: sound });
    try {
        await playable(page);
        const rows = page.locator('[data-entry-rows] tr.entry-row');
        await roleCell(rows.nth(0), 1).click();
        await page.locator('[data-action="entry-base"]').selectOption(`row:${await rows.nth(1).getAttribute('data-key')}`);
        await page.locator('[data-action="entry-base"]').selectOption('auto');
        const role = page.locator('#bottom-controls [data-action="role-chip"][data-slot="0"]');
        await expect(role, RULE).toHaveAttribute('aria-label', new RegExp(`${named}$`, 'u'), { timeout: 30_000 });
        await page.locator('[data-entry-table]').focus();
        await page.keyboard.press('Enter');
        await page.evaluate(result => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: [result] } })), {
            filePath: files![0].filePath, fileName: 'again.wav', audioSource: sound(files![0].filePath), sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
            channels: [{ label: 'L', peakAbsolute: 0.1, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 1.1], maxT: [0.4, 1.4], absolutePeak: 0.1 } }],
        });
        await expect(page.locator('.track-stage')).toBeVisible();
        const near = page.locator('[data-stage-legend] [data-action="stage-base-nearest"]');
        await expect(near, RULE).toHaveText(`▶ ${named}`);
        await expect(page.locator('[data-stage-legend]'), 'the figure counted the median\'s recordings').toContainText(language === 'ja' ? '4 件の中央値' : 'median of 4');
        const heading = await page.locator('[data-stage-legend]').textContent(), compared = await page.locator('[data-stage-conclusion]').textContent();
        await near.focus();
        await page.keyboard.press('Enter');
        await expect(near, RULE).toHaveText(`■ ${named}`);
        await expect(near, 'the keyboard stays on the button').toBeFocused();
        await expect(role, RULE).toHaveAttribute('aria-pressed', 'true');
        await page.screenshot({ path: test.info().outputPath(`nearest-${language}.png`) });
        await role.click();
        await expect(near, `${RULE} press; src/webview/runtime/tracks/pressedPlay.ts near`).toHaveText(`▶ ${named}`);
        await role.click();
        await expect(near).toHaveText(`■ ${named}`);
        await near.click();
        await expect(role).toHaveAttribute('aria-pressed', 'false');
        expect([await page.locator('[data-stage-legend]').textContent(), await page.locator('[data-stage-conclusion]').textContent()], `${RULE}: the base and what is compared stay`).toEqual([heading, compared]);
        // Through the band the two differ most in, as a base that is one recording.
        await readLargest(page);
        const through = page.locator('[data-action="stage-delta-listen-base"]');
        await expect(through, `${RULE}: baseHeard in src/webview/runtime/compare/trackStageMode.ts`).toBeVisible();
        await through.click();
        await expect(through).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(() => asks(page), { message: `${RULE}: src/webview/runtime/playback/listenBand.ts heardOn` }).toHaveLength(1);
        await expect(page.locator('[data-bc-band-said]')).toContainText('Hz');
        return await asks(page);
    } finally { await tiles.stop(); expect(await stop()).toEqual([]); }
}

test('with the median as the base, ▶ in the legend, 0 in the bar and the base\'s ▶ of the largest Δ hear the recording nearest to it, by name; nothing compared changes (#1561)', async ({ page }) => {
    expect(await heardFor(page, 'en'), RULE).toEqual([files![2].filePath]);
});
test('in Japanese too the recording heard for a median is named beside its ▶ (#1561)', async ({ page }) => {
    expect(await heardFor(page, 'ja'), RULE).toEqual([files![2].filePath]);
});
