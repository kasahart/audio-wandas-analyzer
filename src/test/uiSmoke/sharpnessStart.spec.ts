import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { sampleSet, wavBytes } from '../../shared/samples/sampleSet';
import { getStrings } from '../../shared/i18n/strings';
import { SETTLING_S } from '../../shared/recipe/settledStart';
import { expect, settled, test, type Page } from './canvasAudit';
import { backendRequired, openEntry, type ScannedFile } from './entryHelpers';
import { pressStepTool } from './stepTools';
import { bridgeComparison, RealBackend } from './realBackend';

/**
 * The start of a sharpness, where its calculation has not settled, is left out in Compare: through the REAL backend, on
 * two of the sample's fans (fan-09's bearing ticks four times a second). The largest Δ is then a tick, not the start
 * (−3.59 acum at 0.152 s), and the figure says what is left out and why.
 */
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const strings = getStrings('en');
const recipe = JSON.parse(readFileSync(path.join(repoRoot, 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8')) as Record<string, unknown>;
let backend: RealBackend | undefined;
let folder = '';
let fans: ScannedFile[] | undefined, short: ScannedFile[] | undefined;
let fixtureError = '';

test.beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'sharpness-start-ui-'));
    try {
        backend = new RealBackend();
        const scanned = async (files: ReadonlyArray<{ path: string; bytes: Uint8Array }>): Promise<ScannedFile[]> => {
            const out: ScannedFile[] = [];
            for (const file of files) {
                const filePath = path.join(folder, file.path);
                writeFileSync(filePath, file.bytes);
                out.push({ filePath, result: await backend!.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) });
            }
            return out;
        };
        const files = sampleSet('inspect').files();
        fans = await scanned(['fan-01.wav', 'fan-09.wav'].map(name => files.find(file => file.path === name)!));
        // 0.25 s is left of each once the scan leaves out its ends: enough for the average spectrum, not for a sharpness.
        short = await scanned(['a.wav', 'b.wav'].map((name, at) => ({ path: name, bytes: wavBytes(Float64Array.from({ length: 0.55 * 16000 }, (_, n) => 0.1 * Math.sin(n * (at + 1) / 3))) })));
    } catch (error) {
        fixtureError = error instanceof Error ? error.message : String(error);
    }
});
test.afterAll(() => {
    backend?.close();
    if (folder) rmSync(folder, { recursive: true, force: true });
});

interface Seen {
    waiting: boolean; failure: string | null;
    lanes: Array<{ id: string; frame: { left: number; width: number }; range: { x: [number, number]; y: [number, number] } | null; spans?: Array<{ start: number; end: number; left: number; right: number }>; lines: Array<{ id: string; points: Array<[number, number] | null> }> }>;
}
const seen = (page: Page): Promise<Seen> => page.locator('[data-stage-figure] canvas[data-figure]').evaluate(element => (element as HTMLCanvasElement & { __figureInspect: () => Seen }).__figureInspect());

/** The two recordings compared on a sharpness step after the region. */
async function open(page: Page, files: ScannedFile[], language: 'en' | 'ja' = 'en'): Promise<() => Promise<string[]>> {
    await openEntry(page, files, { language, recipe });
    const stop = await bridgeComparison(page, backend!, recipe);
    await page.keyboard.press('0');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
    // The two are read as tracks (their sound and length; their waveforms are not looked at here).
    await page.evaluate(tracks => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: tracks.map(({ filePath, audio, seconds }) => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: audio, sampleRateHz: 16000, durationSeconds: seconds, channelCount: 1, sampleCount: seconds * 16000,
        channels: [{ label: 'ch1', peakAbsolute: 0.1, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 0.2], maxT: [0.1, 0.2], absolutePeak: 0.1 } }],
    })) } })), files.map(({ filePath, result }) => ({ filePath, audio: `data:audio/wav;base64,${readFileSync(filePath).toString('base64')}`, seconds: (result.input as { durationS: number }).durationS })));
    await expect(page.locator('.track-stage')).toHaveAttribute('data-figure', 'true', { timeout: 30_000 });
    // In the average spectrum's place.
    await pressStepTool(page.locator('.step-chip', { hasText: strings.stepAverage }), 'step-remove');
    await page.locator('[data-action="step-add"]:visible').last().click();
    await page.keyboard.type('sharpness');
    await page.keyboard.press('Enter');
    return stop;
}

test('the first 0.3 s of a sharpness is in no line and no largest Δ, and the figure says so where it was', async ({ page }) => {
    test.skip(!fans && !backendRequired(), `no Python backend with wandas for the recordings: ${fixtureError}`);
    test.setTimeout(120_000);
    const stop = await open(page, fans!);
    await expect.poll(async () => { await settled(page); const now = await seen(page); return !now.waiting && !!now.lanes[0]?.spans?.length; }, { timeout: 60_000 }).toBe(true);

    const headline = page.locator('[data-stage-figure-head]');
    await expect(headline).toContainText('1.252 s');
    await expect(headline).toContainText('+1.78 acum');
    const [lane] = (await seen(page)).lanes;
    const starts = lane.range!.x[0];
    expect(starts, 'the axis begins where the region does').toBeCloseTo(0.15, 2);
    expect(lane.spans).toHaveLength(1);
    expect(lane.spans![0].start).toBeCloseTo(starts, 6);
    expect(lane.spans![0].end).toBeCloseTo(starts + SETTLING_S, 6);
    for (const line of lane.lines) expect(Math.min(...line.points.flatMap(point => (point ? [point[0]] : []))), line.id).toBeGreaterThan(lane.spans![0].right - 1);
    expect(lane.range!.y[1], 'the axis up is of the sound, not of the start').toBeLessThan(5);
    if (process.env.AWA_SHOT_DIR) {
        mkdirSync(process.env.AWA_SHOT_DIR, { recursive: true });
        await page.screenshot({ path: path.join(process.env.AWA_SHOT_DIR, 'after.png') });
    }
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('recordings too short to leave a sharpness value say so in place of the figure, and the step stays', async ({ page }) => {
    test.skip(!short && !backendRequired(), `no Python backend with wandas for the recordings: ${fixtureError}`);
    test.setTimeout(120_000);
    const stop = await open(page, short!);
    const why = strings.stageUnsettled.replace('{s}', String(SETTLING_S));
    await expect(page.locator('[data-stage-message]')).toHaveText(strings.stageNothingComputedWhy.replace('{why}', why), { timeout: 60_000 });
    await expect(page.locator('.step-chip.is-failed, .step-chip[data-failed]')).toHaveCount(0);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});
