import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { backendRequired, openEntry, readLargest, type ScannedFile } from './entryHelpers';
import { bridgeComparison, RealBackend } from './realBackend';

/**
 * The point of the largest Δ is the same on a linear and a log frequency axis (#1583): two recordings of one noise, the
 * second with a strong tone at 15.625 Hz, left of a log axis's 20 Hz, and a weaker one at 1 kHz.
 */
const RULE = 'Rule: how the frequency axis is drawn changes no largest difference, and a point left of the log axis is said to be there (docs/display-rules/R18.md). Fix: searched in python-backend/figures/service.py, src/webview/figure/largestDelta.ts';
const RATE = 16000;
let files: ScannedFile[] | undefined;
let backend: RealBackend | undefined;
let folder = '';
let recipe: Record<string, unknown> = {};
let why = '';

function wav(tones: ReadonlyArray<readonly [number, number]>): Buffer {
    const samples = Buffer.alloc(RATE * 2 * 2);
    for (let at = 0, seed = 1; at < RATE * 2; at++) {
        seed = (seed * 48271) % 2147483647;
        const value = 0.01 * (seed / 1073741823.5 - 1) + tones.reduce((sum, [hz, height]) => sum + height * Math.sin(2 * Math.PI * hz * at / RATE), 0);
        samples.writeInt16LE(Math.round(value * 32767), at * 2);
    }
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + samples.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
    head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28);
    head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(samples.length, 40);
    return Buffer.concat([head, samples]);
}

test.beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'both-axes-'));
    recipe = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8').replace('"cutoff",\n            20.0', '"cutoff",\n            1.0')) as Record<string, unknown>;
    writeFileSync(path.join(folder, 'base.wav'), wav([]));
    writeFileSync(path.join(folder, 'low.wav'), wav([[15.625, 0.1], [1000, 0.01]]));
    try {
        backend = new RealBackend();
        const scanned: ScannedFile[] = [];
        for (const name of ['base.wav', 'low.wav']) { const filePath = path.join(folder, name); scanned.push({ filePath, result: await backend.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) }); }
        files = scanned;
    } catch (error) { why = String(error); }
});
test.afterAll(() => {
    backend?.close();
    if (folder) rmSync(folder, { recursive: true, force: true });
});

const readout = (page: Page): Promise<string> => page.evaluate(() => (document.querySelector('[data-stage-figure] canvas') as HTMLCanvasElement & { __figureInspect?: () => { readout: string } }).__figureInspect?.().readout ?? '');

test('the largest Δ is the same point on a linear and a log axis; left of the log one the line says so and shows it on a linear one (#1583)', async ({ page }) => {
    test.skip(!files && !backendRequired(), `no Python backend with wandas: ${why}`);
    test.setTimeout(60_000);
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEntry(page, files!, { language: 'en', recipe });
    const stop = await bridgeComparison(page, backend!, recipe);
    for (const key of ['0', 'ArrowDown', '1', 'Enter']) await page.keyboard.press(key);
    // The host's answer: tracks that can be played.
    await page.evaluate(results => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results } })), files!.map(({ filePath }) => ({
        filePath, fileName: path.basename(filePath), audioSource: `data:audio/wav;base64,${readFileSync(filePath).toString('base64')}`, sampleRateHz: RATE, durationSeconds: 2, channelCount: 1, sampleCount: RATE * 2,
        channels: [{ label: 'L', peakAbsolute: 0.1, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 1.1], maxT: [0.4, 1.4], absolutePeak: 0.1 } }],
    })));
    const bar = page.locator('.track-stage-bar');
    await expect(async () => {
        if ((await bar.getAttribute('data-stage')) !== 'node-2') await bar.locator('[data-step-hold="node-2"]').click();
        await expect(bar).toHaveAttribute('data-stage', 'node-2', { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    const axis = page.locator('[data-action="frequency-scale"]:not(.entry-cond)'), show = page.locator('[data-action="stage-delta-show"]');
    await expect(axis).toHaveAttribute('data-frequency-scale', 'linear');
    const words = await readLargest(page), linear = (await words.textContent())!;
    expect(linear, RULE).toMatch(/Largest Δ: 15\.6\d* Hz/u);
    await expect.poll(() => readout(page), { message: RULE }).toContain('15.6');
    await expect(show).toBeHidden();
    const room = async (): Promise<number> => (await page.locator('.stage-conclusion').boundingBox())!.height, height = await room();
    // (Not asked again: it is the point that was read.)
    await axis.click();
    await expect(words, RULE).toHaveText(`${linear} · off this axis`);
    await expect(page.locator('[data-action="stage-delta-listen"]'), 'its band can still be heard').toBeVisible();
    expect(await room(), 'Rule: the figures do not move for the first line (docs/design-spec.md D03). Fix: stage-delta-show in src/webview/runtime/compare/compareStyles.ts').toBe(height);
    if (process.env.AWA_SHOT) await page.screenshot({ path: `${process.env.AWA_SHOT}-largest-log.png` });
    // (By the keys: they go to the button beside it when this one goes away.)
    await show.press('Enter');
    await expect(page.locator('[data-action="stage-delta-read"]'), 'Rule: a button that goes away when pressed hands the keys on. Fix: paint in src/webview/runtime/compare/conclusionLine.ts').toBeFocused();
    await expect(axis, RULE).toHaveAttribute('data-frequency-scale', 'linear');
    await expect(words, RULE).toHaveText(linear);
    await expect(show).toBeHidden();
    await expect.poll(() => readout(page), { message: RULE }).toContain('15.6');
    if (process.env.AWA_SHOT) await page.screenshot({ path: `${process.env.AWA_SHOT}-largest-linear.png` });
    expect(await stop()).toEqual([]);
});
