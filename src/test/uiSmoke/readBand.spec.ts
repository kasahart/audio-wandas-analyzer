import { copyFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { getStrings } from '../../shared/i18n/strings';
import { backendRequired, openEntry, roleCell, pickCsv, readLargest, type ScannedFile } from './entryHelpers';
import { bridgeComparison, bridgeTiles, RealBackend, runFixture } from './realBackend';
import { setCondition, showView } from './viewSwitch';

/**
 * The band of the largest Δ goes with the recordings it was read on (#1548; runtime/playback/listenBand.ts), a band the
 * user set stays. Through the real backend: base.wav, and a recording with a tone it has not, twice (fixtures/narrow).
 */
const RULE = 'Rule: a band the page set on a difference is heard on the recordings it was read on, and on no other (docs/display-rules/R01.md). Fix: src/webview/runtime/playback/listenBand.ts readOn, src/webview/state/comparison.ts pair';
const STR = getStrings('en');
const repoRoot = path.resolve(__dirname, '..', '..', '..');
let files: ScannedFile[] | undefined;
let backend: RealBackend | undefined;
let folder = '';
let recipe: Record<string, unknown> = {};
let why = '';

test.beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'read-band-'));
    recipe = JSON.parse(readFileSync(path.join(repoRoot, 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as Record<string, unknown>;
    const written = runFixture(path.join('src', 'test', 'fixtures', 'narrow', 'generate.py'), [folder]);
    if (!written.out) { why = written.error ?? ''; return; }
    const [base, one] = written.out.trim().split('\n'), other = path.join(folder, 'other.wav');
    copyFileSync(one, other);
    try {
        backend = new RealBackend();
        const scanned: ScannedFile[] = [];
        for (const filePath of [base, one, other]) scanned.push({ filePath, result: await backend.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) });
        files = scanned;
    } catch (error) { why = String(error); }
});
test.afterAll(() => {
    backend?.close();
    if (folder) rmSync(folder, { recursive: true, force: true });
});

interface Ask { type: string; requestId: string; filePath: string }
const asks = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Ask[] }).__uiSmokePostedMessages.filter(message => message.type === 'request-band-audio').map(message => message.filePath));
const sound = (file: string): string => `data:audio/wav;base64,${readFileSync(file).toString('base64')}`;

/** The host's answer for these recordings: tracks that can be played. */
const tracksRead = (page: Page, which: readonly number[]): Promise<unknown> => page.evaluate(results => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results } })), which.map(at => files![at]).map(({ filePath }) => ({
        filePath, fileName: path.basename(filePath), audioSource: sound(filePath), sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
        channels: [{ label: 'L', peakAbsolute: 0.1, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 1.1], maxT: [0.4, 1.4], absolutePeak: 0.1 } }],
    })));
/** base.wav and the first recording compared on their spectrum, the third in the list (`third`: compared too); the band of their largest Δ is what ▶ plays. */
async function openRead(page: Page, third = false): Promise<() => Promise<unknown>> {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openEntry(page, files!, { language: 'en', recipe });
    const stop = await bridgeComparison(page, backend!, recipe);
    for (const key of ['0', 'ArrowDown', '1', ...(third ? ['ArrowDown', '2', 'ArrowUp'] : []), 'Enter']) await page.keyboard.press(key);
    await tracksRead(page, third ? [0, 1, 2] : [0, 1]);
    await expect(page.locator('.track-stage')).toBeVisible();
    const bar = page.locator('.track-stage-bar'), welch = bar.locator('[data-step-hold="node-2"]');
    await expect(async () => {
        if ((await bar.getAttribute('data-stage')) !== 'node-2') await welch.click();
        await expect(bar).toHaveAttribute('data-stage', 'node-2', { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await readLargest(page);
    await page.locator('[data-action="stage-delta-listen"]').click();
    await expect.poll(() => asks(page)).toEqual([files![1].filePath]);
    return stop;
}
/** (The page under test plays nothing by itself: an element counts as playing from its play() to its pause().) */
const playable = (page: Page): Promise<void> => page.evaluate(() => {
    const playing = new WeakSet<HTMLMediaElement>();
    HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) { playing.add(this); return Promise.resolve(); };
    HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) { playing.delete(this); };
    Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get(this: HTMLMediaElement) { return !playing.has(this); } });
});
const said = (page: Page) => page.locator('[data-bc-band-said]');
/** The cell 1 of a recording's row in the list: it is the one compared. */
const row = (page: Page, at: number) => roleCell(page.locator('[data-entry-rows] tr.entry-row').nth(at), 1);
const compared = (page: Page, at: number) => page.locator(`[data-entry-rows] tr.entry-row.is-compared[data-file-path="${files![at].filePath}"]`);
const played = (page: Page, at: number) => page.locator(`[data-stage-legend] [data-action="compare-play"][data-path="${files![at].filePath}"]`);

test('the band of the largest Δ stays for the two it was read on, goes with another recording, and comes back with them; one the user set stays (#1548)', async ({ page }) => {
    test.skip(!files && !backendRequired(), `no Python backend with wandas for the narrow fixture: ${why}`);
    test.setTimeout(120_000);
    const stop = await openRead(page);
    await playable(page);
    const band = (await said(page).textContent())!.replace('…', '');
    expect(band, RULE).toMatch(/kHz/u);
    // The base in turn, through the same band.
    await page.locator('[data-action="stage-delta-listen-base"]').click();
    await expect.poll(() => asks(page), { message: RULE }).toEqual([files![1].filePath, files![0].filePath]);
    await expect(said(page), RULE).toContainText(band);

    await row(page, 2).click();
    await expect(compared(page, 2)).toBeVisible();
    await expect(said(page), RULE).toBeHidden();
    await tracksRead(page, [0, 2]);
    await played(page, 2).click();
    await expect(played(page, 2)).toHaveText('■');
    expect(await asks(page), `${RULE}: the other recording is heard as it is`).toHaveLength(2);
    await played(page, 2).click();

    // One undo: the recordings and their band; and with another recording it goes again.
    await page.keyboard.press('Control+z');
    await expect(compared(page, 1), RULE).toBeVisible();
    await expect(said(page), RULE).toContainText(band);
    await page.keyboard.press('Control+Shift+z');
    await expect(compared(page, 2), RULE).toBeVisible();
    await expect(said(page), RULE).toBeHidden();
    await page.keyboard.press('Control+z');
    await expect(said(page), RULE).toContainText(band);
    await row(page, 2).click();
    await expect(said(page), RULE).toBeHidden();

    // The user's own, typed: it is for every recording.
    await page.locator('#bottom-controls [data-bc-more] summary').first().click();
    const ends = page.locator('#bottom-controls [data-stretch="band"] input');
    await ends.nth(0).fill('1000');
    await ends.nth(1).fill('2000');
    await page.locator('[data-action="play-band-set"]').click();
    await expect(said(page)).toHaveText(/^1\.?0*–2\.?0* kHz/u);
    await page.keyboard.press('Escape');
    await row(page, 1).click();
    await expect(compared(page, 1)).toBeVisible();
    await expect(said(page), 'Rule: a band the user set stays, whatever is compared (docs/display-rules/R01.md)').toHaveText(/^1\.?0*–2\.?0* kHz/u);
    expect(await stop()).toEqual([]);
});

test('with three compared, the role of another pressed below plays it at once, without the band read on the one before (#1548)', async ({ page }) => {
    test.skip(!files && !backendRequired(), `no Python backend with wandas for the narrow fixture: ${why}`);
    test.setTimeout(120_000);
    const stop = await openRead(page, true);
    await playable(page);
    await expect(said(page)).toBeVisible();
    await page.locator('#bottom-controls [data-action="role-chip"][data-slot="2"]').click();
    await expect(said(page), RULE).toBeHidden();
    await expect(played(page, 2), `${RULE}, heardChanged in src/webview/runtime/playback/playbackController.ts`).toHaveText('■');
    await stop();
});

const sounding = (page: Page): Promise<string> => page.evaluate(() => document.querySelector('audio[data-tiles-sound]')?.getAttribute('src')?.slice(0, 14) ?? '');
for (const view of ['tiles', 'distribution'] as const) {
    test(`another recording pressed on its picture in ${view} plays at once, without the band read on the ones before it (#1548)`, async ({ page }) => {
        test.skip(!files && !backendRequired(), `no Python backend with wandas for the narrow fixture: ${why}`);
        test.setTimeout(120_000);
        const stop = await openRead(page);
        const tiles = bridgeTiles(page, backend!, { files: files!.map(file => file.filePath), notListed: STR.fileNotInSession, audio: sound });
        try {
            if (view === 'distribution') {
                await pickCsv(page, 'scores.csv', 'filename,score\nbase.wav,0.1\ncompare.wav,0.5\nother.wav,0.9\n');
                await setCondition(page, 'entry-value', 'csv:score');
            }
            await showView(page, view);
            const picture = page.locator(`${view === 'tiles' ? '.entry-tile' : '.entry-dist-picture'}[data-key^="${files![2].filePath}"] canvas`).first();
            await expect.poll(() => picture.evaluate(canvas => { const seen = (canvas as HTMLCanvasElement & { __figureInspect?: () => { waiting: boolean; lanes: Array<{ image?: unknown }> } }).__figureInspect?.(); return !!seen && !seen.waiting && !!seen.lanes[0]?.image; }), { timeout: 60_000 }).toBe(true);
            const box = (await picture.boundingBox())!;
            await page.mouse.click(box.x + box.width * 0.6, box.y + Math.min(30, box.height / 2));
            await expect(said(page), RULE).toBeHidden();
            await expect.poll(() => sounding(page), { message: `${RULE}: it sounds, from its own file; heardChanged in src/webview/runtime/tiles/tilePanel.ts` }).toBe('data:audio/wav');
            expect((await asks(page)).slice(1).filter(file => file !== files![2].filePath), RULE).toEqual([]);
        } finally { await tiles.stop(); await stop(); }
    });
}
