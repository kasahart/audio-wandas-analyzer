import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { getStrings } from '../../shared/i18n/strings';
import { expect, test, type Page } from './canvasAudit';
import { backendRequired, entry100Results, openEntry, roleCell, type ScannedFile } from './entryHelpers';
import { bridgeComparison, RealBackend, runFixture } from './realBackend';
import { showView } from './viewSwitch';
import { pressStepTool } from './stepTools';

/**
 * The level a new trigger starts at is half the peak of the compared channels over the region, read from every
 * sample (display rules R1): one answer of the backend's for them all ('region-peak', AnalysisService.region_peak),
 * which the page only asks for and keeps (comparisonRuntime.ts `peak`). Two things are checked here, in the real page:
 *
 * 1. End to end with the real backend (backend_server.py, as the host runs it), on recordings whose region's largest
 *    sample is NOT in the thinned picture this page is given for its rows (src/test/fixtures/triggerPeak, THINNED): the trigger starts at half the true
 *    peak; added while the read is still on its way it keeps its own level and the footer says so.
 * 2. With many files open, the samples are asked for only when ＋ can add a trigger, and only of the compared slots.
 *
 * If either fails, look at comparisonRuntime.ts (`peak:` given to the comparison), trackStageMode.ts (where it is
 * handed to the step bar) and stepBar.ts (`state.peak?.()`): the chain from the backend's answer to the new step.
 */
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const STR = getStrings('en');
const TRIGGER = 'wandas.audio.trigger';
const REGION = { start: 1, end: 1.5 };
/** The fixture's recordings: 4 s at 8 kHz; over the region the base peaks at 0.32, the compared one at 0.20. */
const SECONDS = 4, SAMPLES = 32_000, TRUE_PEAK = 0.32;

type PeakSource = { filePath: string; channels: number[]; startNorm: number; endNorm: number; sourceVersion?: string };
type PeakRequest = { type: string; requestId: string; sources: PeakSource[] };
type Envelope = { min: number[]; max: number[]; minT: number[]; maxT: number[]; absolutePeak: number };

/**
 * The peaks the page has asked the backend for ('request-region-peak': one request names every compared recording,
 * its channels and its stretch). `stretch` (the file's 0..1) keeps those of one stretch; without it, every one.
 */
const peakReads = async (page: Page, stretch?: [number, number]): Promise<PeakRequest[]> => (await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: PeakRequest[] }).__uiSmokePostedMessages
    .filter(message => message.type === 'request-region-peak')))
    .filter(message => !stretch || message.sources.every(source => source.startNorm === stretch[0] && source.endNorm === stretch[1]));

/** The trigger's level in the chain the comparison last asked the backend to run. */
const triggerLevel = (page: Page): Promise<unknown> => page.evaluate(TRIGGER => {
    type Scan = { type: string; requestId: string; recipe?: { nodes: Array<{ operation: string; params: { entries: Array<[string, unknown]> } }> } };
    const scans = (window as unknown as { __uiSmokePostedMessages: Scan[] }).__uiSmokePostedMessages.filter(message => message.type === 'compare-scan' && message.requestId.startsWith('track-stage'));
    return scans.at(-1)?.recipe?.nodes.find(node => node.operation === TRIGGER)?.params.entries.find(([name]) => name === 'threshold')?.[1];
}, TRIGGER);

/** Slot 0 from the table's first row and slot 1 from its first row of another file, then the comparison (Enter); the two files. */
async function compareTwoFiles(page: Page): Promise<[string, string]> {
    const rows = await page.locator('[data-entry-rows] tr.entry-row').evaluateAll(found => found.map(row => row.getAttribute('data-file-path')!));
    const other = rows.findIndex(filePath => filePath !== rows[0]);
    await page.keyboard.press('0');
    for (let step = 0; step < other; step++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
    await expect(page.locator('#entry-screen')).not.toHaveClass(/is-max/);
    return [rows[0], rows[other]];
}

/** The tracks' analysis as the host reports it, each file one channel with `envelope` as its drawn waveform. */
async function postAnalysis(page: Page, paths: string[], seconds: number, samples: number, envelope: (filePath: string) => Envelope): Promise<void> {
    const results = paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: samples / seconds, durationSeconds: seconds, channelCount: 1, sampleCount: samples,
        channels: [{ label: 'L', peakAbsolute: envelope(filePath).absolutePeak, fullScale: true, waveform: envelope(filePath) }],
    }));
    await page.evaluate(results => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results } })), results);
    await expect(page.locator('.track-stage')).toBeVisible();
}

/** The chain cut back to the time signal (the average spectrum's step deleted), so ＋ offers a trigger. */
async function toTimeSignal(page: Page): Promise<void> {
    const bar = page.locator('.track-stage-bar');
    await pressStepTool(bar.locator('.step-chip', { hasText: STR.stepAverage }), 'step-remove');
}

/** The region 1.0–1.5 s set with the region chip (＋ → region). */
async function setRegion(page: Page): Promise<void> {
    const bar = page.locator('.track-stage-bar');
    await bar.locator('[data-action="step-add"]').click();
    await bar.locator('.step-menu-item[data-op="wandas.frame.time_slice"]').click();
    await bar.locator('[data-step-region-param="start"]').fill(String(REGION.start));
    await bar.locator('[data-step-region-param="end"]').fill(String(REGION.end));
    await bar.locator('[data-step-region-param="end"]').press('Enter');
    await expect(page.locator('.track-stage')).toHaveAttribute('data-region', '1.00–1.50');
}

/** ＋ opened, and the trigger picked from its menu. */
async function openAdd(page: Page): Promise<void> {
    const bar = page.locator('.track-stage-bar');
    await bar.locator('[data-action="step-add"]').click();
    await expect(bar.locator(`.step-menu-item[data-op="${TRIGGER}"]`)).toBeVisible();
}
const pickTrigger = (page: Page): Promise<void> => page.locator(`.track-stage-bar .step-menu-item[data-op="${TRIGGER}"]`).click();

// ---------------------------------------------------------------------------------------------------------------
// 1. End to end, the real backend.

let backend: RealBackend | undefined;
let files: ScannedFile[] | undefined;
/** The page's known data for each row (fullReadStandIn.ts): a picture thinned to two points, without the region's peak. */
const THINNED: Envelope = { min: [-0.25, -0.25], max: [0.25, 0.25], minT: [0.3, 0.8], maxT: [0.3, 0.8], absolutePeak: 0.25 };
let folder = '';
let recipe: Record<string, unknown> = {};
let fixtureError = '';

test.beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'trigger-peak-ui-'));
    const written = runFixture(path.join('src', 'test', 'fixtures', 'triggerPeak', 'generate.py'), [folder]);
    if (!written.out) { fixtureError = written.error ?? ''; return; }
    recipe = JSON.parse(readFileSync(path.join(repoRoot, 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8')) as Record<string, unknown>;
    try {
        backend = new RealBackend();
        const scanned: ScannedFile[] = [];
        for (const filePath of written.out.trim().split('\n')) {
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

/** What a calculation on the drawn points would give: the largest |extreme| of the picture whose time is in the region. */
function envelopePeak(envelope: Envelope): number {
    const from = REGION.start / SECONDS, to = REGION.end / SECONDS;
    let peak = 0;
    for (const [values, at] of [[envelope.min, envelope.minT], [envelope.max, envelope.maxT]]) {
        values.forEach((value, index) => { if (at[index] >= from && at[index] <= to) peak = Math.max(peak, Math.abs(value)); });
    }
    return peak;
}

test('a trigger added on a region starts at half the region\'s true peak, read from every sample by the real backend; added while that read is on its way it keeps its own level and the footer says so (R1)', async ({ page }) => {
    if (!files && backendRequired()) throw new Error(`the Python backend is required here (AWA_REQUIRE_BACKEND, or the repo's .venv) but the triggerPeak fixture could not be analysed: ${fixtureError}`);
    test.skip(!files, `no Python backend with wandas: ${fixtureError}`);
    test.setTimeout(120_000);
    const paths = files!.map(file => file.filePath);
    // The premise: the picture the page holds for its rows does not hold the region's largest sample, so only the
    // backend's read of every sample can give it.
    expect(Math.abs(envelopePeak(THINNED) - TRUE_PEAK), 'the drawn picture must not hold the region\'s peak').toBeGreaterThan(0.01);
    await page.setViewportSize({ width: 1280, height: 900 });
    await openEntry(page, files!, { language: 'en', recipe });
    // The lanes' reads are answered by this test from the real backend, not by the page's stand-in.
    await page.evaluate(() => { (window as unknown as { __uiSmokeTestAnswersReads: boolean }).__uiSmokeTestAnswersReads = true; });
    const stop = await bridgeComparison(page, backend!, recipe);
    await compareTwoFiles(page);
    await postAnalysis(page, paths, SECONDS, SAMPLES, () => THINNED);
    await toTimeSignal(page);
    await setRegion(page);
    /** The real backend's answer to each request, posted as the host does ('region-peak'); the peaks it gave. */
    const answerReads = async (asked: PeakRequest[]): Promise<number[]> => {
        const peaks: number[] = [];
        for (const read of asked) {
            const result = await backend!.request({ cmd: 'region-peak', sources: read.sources.map(({ sourceVersion: _version, ...source }) => source) }) as { peak: number };
            peaks.push(result.peak);
            await page.evaluate(message => window.postMessage(message, '*'), { type: 'region-peak-result', requestId: read.requestId, peak: result.peak });
        }
        return peaks;
    };
    // The ＋ opened to set the region offered a trigger too, over the whole file then: that request is answered first.
    // The region's own samples have not been asked for yet.
    await expect.poll(async () => (await peakReads(page)).length).toBe(1);
    // (Over the whole file the peak is the 0.70 just outside the region.)
    expect(await answerReads(await peakReads(page))).toEqual([expect.closeTo(0.7, 12)]);
    const stretch: [number, number] = [REGION.start / SECONDS, REGION.end / SECONDS];
    expect(await peakReads(page, stretch), 'the region\'s samples are not asked for before ＋ can add a trigger on it').toHaveLength(0);

    // ＋ offers a trigger: one request names each compared recording's channel over the region, as the file's 0..1.
    await openAdd(page);
    await expect.poll(async () => (await peakReads(page, stretch)).length).toBe(1);
    const reads = await peakReads(page, stretch);
    expect(reads[0].sources.map(source => source.filePath).sort()).toEqual([...paths].sort());
    expect(reads[0].sources.map(source => source.channels)).toEqual([[0], [0]]);

    // Not answered yet: a trigger added now keeps the step's own level, and the footer says the peak is not read.
    await pickTrigger(page);
    const chip = page.locator('.track-stage-bar .step-chip', { hasText: STR.stepTrigger });
    // (The footer names the step as the menu does; the words after its name are the message.)
    await expect(page.locator('#hint-footer')).toContainText(STR.stepPeakUnread.split('{op}')[1]);
    await expect.poll(() => triggerLevel(page)).toBe(0.1);
    // The bar is drawn again as each scan of the new chain comes in from the backend, so the × is pressed as one
    // event on the button there now, without waiting for it to stand still.
    await pressStepTool(chip, 'step-remove');
    await expect(chip).toHaveCount(0);

    // The real backend answers: the region's true peak, the larger of the two recordings' (0.32 and 0.20), not the
    // 0.70 just outside the region nor what the drawn envelope holds.
    expect(await answerReads(reads), 'the backend\'s peak of the region').toEqual([expect.closeTo(TRUE_PEAK, 12)]);

    // Added again: half the true peak of the louder channel, to two figures; nothing is asked a second time.
    await openAdd(page);
    await pickTrigger(page);
    await expect(page.locator('#hint-footer')).toContainText(STR.stepAdded.split('{op}')[1]);
    await expect.poll(() => triggerLevel(page), 'the trigger starts at half the region\'s true peak (0.32 → 0.16); 0.1 means the peak never reached the step bar (comparisonRuntime `peak:` → trackStageMode → stepBar)').toBe(0.16);
    await expect(chip).toHaveText(`${STR.stepTrigger} 0.16`);
    expect(await peakReads(page, stretch), 'the answer is kept (laneReads.ts): not asked again').toHaveLength(1);
    expect(await stop(), 'the backend refused no request').toEqual([]);
});

// ---------------------------------------------------------------------------------------------------------------
// 2. Many files: who is asked, and when.

let scanned: ScannedFile[] | undefined;
test.beforeAll(() => { scanned = entry100Results(); });

test('with a hundred files open and thirty of them on the tracks, the samples for a trigger\'s level are asked only when ＋ offers a trigger, and only of the two compared slots (R1)', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const entryRecipe = JSON.parse(readFileSync(path.join(repoRoot, 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8')) as Record<string, unknown>;
    await openEntry(page, scanned!, { language: 'en', recipe: entryRecipe });
    const compared = await compareTwoFiles(page);
    // Thirty files are analysed and on the tracks (the two compared ones first); the page's stand-in answers reads.
    const onTracks = [...new Set([...compared, ...scanned!.map(file => file.filePath)])].slice(0, 30);
    expect(onTracks).toHaveLength(30);
    const envelope: Envelope = { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 };
    await postAnalysis(page, onTracks, 2, 32_000, () => envelope);
    await toTimeSignal(page);
    const bar = page.locator('.track-stage-bar');
    // Drawn, repainted and hovered, with no menu open: nothing is asked.
    // The overlay of the sound itself: the new path's Figure.
    const overlay = (await page.locator('[data-stage-figure] > canvas[data-figure]').boundingBox())!;
    await page.mouse.move(overlay.x + overlay.width / 2, overlay.y + overlay.height / 2);
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.mouse.move(0, 0);
    expect(await peakReads(page), 'no samples are asked for while the comparison is only drawn').toHaveLength(0);

    // ＋ offers a trigger: one request, of the two compared slots (each one channel), none of the other 28 files.
    await openAdd(page);
    await expect.poll(async () => (await peakReads(page)).length).toBe(1);
    expect((await peakReads(page))[0].sources.map(source => source.filePath).sort()).toEqual([...compared].sort());
    // Picked, closed and opened again, and repainted: still that one (the answer is kept).
    await pickTrigger(page);
    await expect(bar.locator('.step-chip', { hasText: STR.stepTrigger })).toHaveText(`${STR.stepTrigger} 0.25`);
    await page.setViewportSize({ width: 1280, height: 900 });
    await bar.locator('[data-action="step-add"]').click();
    await page.keyboard.press('Escape');
    expect(await peakReads(page), 'one request in all, of two recordings, for thirty files on the tracks').toHaveLength(1);
});

test('opened from the tracks with 31 recordings, two of them given a number, the comparison is of those two and only they are read for a trigger\'s level: never all 31 (R1)', async ({ page }) => {
    // The limit itself (more than 30 recordings start no read, 30 do) is proved where it lives, in
    // src/test/regionPeak.test.ts: the page cannot be brought to compare more than its slots, as this test shows.
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const entryRecipe = JSON.parse(readFileSync(path.join(repoRoot, 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8')) as Record<string, unknown>;
    await openEntry(page, scanned!, { language: 'en', recipe: entryRecipe, docked: true });
    const onTracks = [...new Set(scanned!.map(file => file.filePath))].slice(0, 31);
    expect(onTracks).toHaveLength(31);
    const envelope: Envelope = { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 };
    const results = onTracks.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32_000,
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: envelope }],
    }));
    await page.evaluate(results => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results } })), results);
    for (const [at, slot] of [0, 1].entries()) await roleCell(page.locator(`.track-row[data-file-path="${onTracks[at]}"] .track-header`), slot).click();
    await showView(page, 'compare');
    await expect(page.locator('.track-stage')).toBeVisible();
    await toTimeSignal(page);
    await openAdd(page);
    await expect.poll(async () => (await peakReads(page)).length).toBe(1);
    await pickTrigger(page);
    await expect(page.locator('#hint-footer')).toContainText(STR.stepAdded.split('{op}')[1]);
    expect(new Set((await peakReads(page)).flatMap(read => read.sources.map(source => source.filePath))).size, 'the two recordings compared, of 31 on the tracks').toBe(2);
});
