import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, settled, test, type Page } from './canvasAudit';
import { backendRequired, openEntry, type ScannedFile } from './entryHelpers';
import { pressStepTool } from './stepTools';
import { showView } from './viewSwitch';
import { bridgeComparison, RealBackend } from './realBackend';

/**
 * A track's time offset is in effect in Compare too: each recording is drawn, paired and played at the place on the
 * time axis that Tracks shows it at. Two recordings through the REAL backend, the second half as loud and 100 ms late:
 *
 * - with −100 ms the loudest sample of both is at one time, their correlation peaks at lag 0, and Compare says the
 *   offset beside the recording's name;
 * - back at 0, the peak is at +0.1 s, nothing is said, and what is asked of the backend has no word of an offset;
 * - ▶ in Compare plays the region of the time axis: the late recording from 100 ms further into its file.
 */
const RATE = 16000, SECONDS = 3, LATE = 1600, CLICK_AT = 1.5;
const repoRoot = path.resolve(__dirname, '..', '..', '..');
let backend: RealBackend | undefined;
let folder = '';
let files: ScannedFile[] | undefined;
let recipe: Record<string, unknown> = {};
let fixtureError = '';

/** Mono 16-bit PCM. */
function wav(samples: Float64Array): Buffer {
    const data = Buffer.alloc(samples.length * 2), head = Buffer.alloc(44);
    samples.forEach((value, at) => data.writeInt16LE(Math.round(value * 32767), at * 2));
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
    head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
    head.write('data', 36); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}

test.beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'compare-offset-ui-'));
    let seed = 12345;
    const random = (): number => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648 - 0.5; };
    const sound = Float64Array.from({ length: RATE * SECONDS }, () => 0.2 * random());
    sound[CLICK_AT * RATE] = 0.8;
    const late = Float64Array.from(sound, (_, at) => (at < LATE ? 0 : sound[at - LATE] / 2));
    recipe = JSON.parse(readFileSync(path.join(repoRoot, 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8')) as Record<string, unknown>;
    try {
        backend = new RealBackend();
        const scanned: ScannedFile[] = [];
        for (const [name, samples] of [['a.wav', sound], ['b.wav', late]] as const) {
            const filePath = path.join(folder, name);
            writeFileSync(filePath, wav(samples));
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
const ready = (): boolean => {
    if (!files && backendRequired()) throw new Error(`the Python backend is required here (AWA_REQUIRE_BACKEND, or the repo's .venv) but the two recordings could not be analysed: ${fixtureError}`);
    return !!files;
};

interface Seen {
    waiting: boolean; failure: string | null;
    lanes: Array<{ id: string; frame: { left: number; top: number; width: number; height: number }; range: { x: [number, number]; y: [number, number] } | null; lines: Array<{ id: string; points: Array<[number, number] | null> }> }>;
}
const LINES = '[data-stage-figure] > canvas[data-figure]';
const seen = (page: Page): Promise<Seen> => page.locator(LINES).evaluate(element => (element as HTMLCanvasElement & { __figureInspect: () => Seen }).__figureInspect());
/** Where across (in the axis's unit) a line drawn is highest. */
async function highest(page: Page, line: string): Promise<number> {
    const lane = (await seen(page)).lanes[0];
    const points = (lane.lines.find(item => item.id === line)?.points ?? []).filter((point): point is [number, number] => !!point);
    const [px] = points.reduce((best, point) => (point[1] < best[1] ? point : best));
    const [low, high] = lane.range!.x;
    return low + (px - lane.frame.left) / lane.frame.width * (high - low);
}
type Scan = { type: string; filePaths: string[]; stage: string; offsetSeconds?: number; region?: { start: number; end: number }; reference?: { offsetSeconds?: number } };
const scans = (page: Page): Promise<Scan[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Scan[] }).__uiSmokePostedMessages.filter(message => message.type === 'compare-scan'));
const act = (page: Page, actions: object[]): Promise<void> => page.evaluate(list => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actions: list } })); }, actions);
const setOffset = (page: Page, seconds: number): Promise<void> => act(page, [{ action: 'set-track-offset', trackIndex: 1, payload: { offsetSeconds: seconds } }]);
const drawn = async (page: Page): Promise<void> => {
    await settled(page);
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.failure === null && (now.lanes[0]?.lines.length ?? 0) > 0; }, { timeout: 30_000, message: 'the comparison is drawn' }).toBe(true);
};
const shot = async (page: Page, name: string): Promise<void> => {
    if (!process.env.AWA_SHOT_DIR) return;
    mkdirSync(process.env.AWA_SHOT_DIR, { recursive: true });
    await page.screenshot({ path: path.join(process.env.AWA_SHOT_DIR, `${name}.png`) });
};
/** The first recording the base, the second compared, both tracks, in Tracks. */
async function open(page: Page): Promise<() => Promise<string[]>> {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEntry(page, files!, { language: 'en', recipe });
    const stop = await bridgeComparison(page, backend!, recipe);
    await page.keyboard.press('0');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
    await page.evaluate(({ paths, audio, seconds, rate }) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: audio, sampleRateHz: rate, durationSeconds: seconds, channelCount: 1, sampleCount: rate * seconds,
        channels: [{ label: 'L', peakAbsolute: 0.8, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 1.1], maxT: [0.4, 1.4], absolutePeak: 0.8 } }],
    })) } })), { paths: files!.map(file => file.filePath), audio: `data:audio/wav;base64,${wav(new Float64Array(RATE * SECONDS)).toString('base64')}`, seconds: SECONDS, rate: RATE });
    await expect(page.locator('.track-stage')).toHaveAttribute('data-figure', 'true', { timeout: 30_000 });
    return stop;
}

test('a track\'s time offset is in effect in Compare: the two waveforms meet, their correlation peaks at lag 0, and the offset stands beside the name', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the two recordings: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await open(page);
    const offset = page.locator('[data-stage-legend] .compare-offset');
    await expect(offset).toHaveCount(0);
    await page.locator('[data-step-input] .step-body').first().click();
    await drawn(page);
    // A pixel of this plot is some 3 ms wide.
    expect(await highest(page, 'base1')).toBeCloseTo(CLICK_AT, 1);
    expect(Math.abs(await highest(page, 'compare1') - CLICK_AT - 0.1)).toBeLessThan(0.01);
    expect((await scans(page)).every(scan => scan.offsetSeconds === undefined && scan.reference?.offsetSeconds === undefined), 'with every offset 0 no request names one').toBe(true);

    await setOffset(page, -0.1);
    await expect(offset).toHaveText('−0.100 s');
    await expect(offset).toHaveAttribute('data-hint', /Time offset set in Tracks/);
    await drawn(page);
    expect(Math.abs(await highest(page, 'compare1') - await highest(page, 'base1')), 'the two loudest samples are drawn at one time').toBeLessThan(0.01);
    expect((await seen(page)).lanes[0].range!.x[0], 'the axis begins where the recording moved earlier does').toBeCloseTo(-0.1, 6);
    await shot(page, 'input-aligned');

    // ＋ → the cross-correlation, measured over the base.
    await page.locator('[data-action="step-add"]:visible').last().click();
    await page.keyboard.type('cross_corr');
    await page.keyboard.press('Enter');
    await expect.poll(async () => { await settled(page); return (await scans(page)).at(-1)?.reference !== undefined; }, { timeout: 30_000 }).toBe(true);
    await drawn(page);
    expect(Math.abs(await highest(page, 'compare1')), 'the peak is at lag 0').toBeLessThan(0.0005);
    expect((await scans(page)).at(-1)).toMatchObject({ offsetSeconds: -0.1, reference: { offsetSeconds: 0 } });
    await shot(page, 'correlation-aligned');

    await setOffset(page, 0);
    await expect(offset).toHaveCount(0);
    await drawn(page);
    expect(Math.abs(await highest(page, 'compare1') - 0.1), 'back at 0 the peak is at the 100 ms it is late by').toBeLessThan(0.0005);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('▶ in Compare plays the region of the tracks\' time axis: a recording with a time offset from its own part of it', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the two recordings: ${fixtureError}`);
    test.setTimeout(120_000);
    const stop = await open(page);
    await showView(page, 'tracks');
    // Each track's sound stood in for: it says from where it was played.
    await page.evaluate(() => {
        for (const audio of document.querySelectorAll<HTMLAudioElement>('audio[id^="track-audio-"]')) {
            let paused = true, at = 0;
            Object.defineProperty(audio, 'paused', { configurable: true, get: () => paused });
            Object.defineProperty(audio, 'currentTime', { configurable: true, get: () => at, set: (value: number) => { at = value; } });
            audio.play = async () => { paused = false; };
            audio.pause = () => { paused = true; };
        }
    });
    // −0.1 to 3 s in all: 1–2 s of the axis.
    await act(page, [{ action: 'set-track-offset', trackIndex: 1, payload: { offsetSeconds: -0.1 } }, { action: 'set-loop-region', payload: { start: 1.1 / 3.1, end: 2.1 / 3.1 } }]);
    await showView(page, 'compare');
    await expect(page.locator('.track-stage')).toHaveAttribute('data-region', '1.00–2.00');
    await drawn(page);
    const last = (await scans(page)).slice(-2);
    expect(last.map(scan => [path.basename(scan.filePaths[0]), scan.offsetSeconds, scan.region?.start])).toEqual(expect.arrayContaining([['b.wav', -0.1, expect.closeTo(1, 6)]]));
    const startOf = (index: number): Promise<number> => page.locator(`#track-audio-${index}`).evaluate(element => (element as HTMLAudioElement).currentTime);
    for (const [index, name, start] of [[1, 'b.wav', 1.1], [0, 'a.wav', 1]] as const) {
        const play = page.locator(`[data-stage-legend] [data-action="compare-play"][data-path$="${name}"]`);
        await play.click();
        await expect(play).toHaveText('■');
        expect(await startOf(index)).toBeCloseTo(start, 6);
        await play.click();
    }
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('fifty recordings, each at a time offset of its own, are all drawn, and each is asked for once', async ({ page }) => {
    test.setTimeout(120_000);
    test.skip(!backend && !backendRequired(), fixtureError);
    const count = 50, seconds = 0.5;
    const many: ScannedFile[] = Array.from({ length: count }, (_, index) => {
        const filePath = path.join(folder, `many-${String(index).padStart(2, '0')}.wav`);
        writeFileSync(filePath, wav(Float64Array.from({ length: RATE * seconds }, (_value, at) => 0.3 * Math.sin(2 * Math.PI * (200 + 20 * index) * at / RATE))));
        return { filePath, result: { ok: true, input: { channels: [{}], durationS: seconds, fs: RATE } } };
    });
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEntry(page, many, { language: 'en', recipe });
    const stop = await bridgeComparison(page, backend!, recipe);
    await page.evaluate(({ paths, seconds, rate }) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: rate, durationSeconds: seconds, channelCount: 1, sampleCount: rate * seconds,
        channels: [{ label: 'L', peakAbsolute: 0.3, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 0.3], maxT: [0.2, 0.4], absolutePeak: 0.3 } }],
    })) } })), { paths: many.map(file => file.filePath), seconds, rate: RATE });
    await expect(page.locator('.track-row')).toHaveCount(count);
    await act(page, many.map((_, trackIndex) => ({ action: 'set-track-offset', trackIndex, payload: { offsetSeconds: (trackIndex + 1) / 1000 } })));
    await showView(page, 'compare');
    await page.locator('[data-step-input] .step-body').first().click();
    const rule = 'Rule: every answer the picture on show needs is kept, however many time offsets there are (docs/plot-layers.md, layer 1). Fix: src/webview/runtime/compare/stageSource.ts drawing';
    await expect(page.locator('.track-stage'), rule).toHaveAttribute('data-pending', '', { timeout: 60_000 });
    await drawn(page);
    expect((await seen(page)).lanes[0].lines.length, rule).toBeGreaterThanOrEqual(count);
    const asked = (await scans(page)).filter(scan => scan.offsetSeconds !== undefined).map(scan => `${scan.stage} ${scan.filePaths.join()} ${scan.offsetSeconds}`);
    expect(new Set(asked).size, 'each at its own offset').toBeGreaterThanOrEqual(count);
    expect(asked.length, rule).toBe(new Set(asked).size);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('the frame and the cursor stay at the times they were set at when a track\'s offset changes, there and back', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the two recordings: ${fixtureError}`);
    await open(page);
    await showView(page, 'tracks');
    const rule = 'Rule: a region is seconds of the tracks\' time axis (docs/display-rules/R06.md, 時間オフセット). Fix: keepTimes in src/webview/runtime/tracks/regionInView.ts';
    await act(page, [{ action: 'set-loop-region', payload: { start: 1 / 3, end: 2 / 3 } }]);
    const loop = page.locator('#loop-time-display'), before = await loop.textContent();
    expect(before).toMatch(/0:01\.00.*0:02\.00/u);
    const cursor = page.locator('#cursor-display'), at = await cursor.textContent();
    for (const seconds of [-0.1, 0.5, -2.5, 0]) {
        await setOffset(page, seconds);
        await expect(loop, `${rule} (offset ${seconds} s)`).toHaveText(before!);
        await expect(cursor, `${rule} (offset ${seconds} s)`).toHaveText(at!);
    }
    await showView(page, 'compare');
    await expect(page.locator('.track-stage'), rule).toHaveAttribute('data-region', '1.00–2.00');
});

test('an event left out is the one picked, whichever recording is compared and wherever a track is moved: in another part of it all are in again, and said to be', async ({ page }) => {
    test.setTimeout(120_000);
    test.skip(!backend && !backendRequired(), fixtureError);
    const RULE = 'Rule: an event left out names the event picked (docs/display-rules/R06.md, 区間は一つ). Fix: eventsOf in src/webview/runtime/compare/trackStageMode.ts';
    const clicked = (clicks: readonly number[]): Float64Array => {
        const sound = Float64Array.from({ length: RATE * SECONDS }, (_, at) => 0.001 * Math.sin(at));
        for (const at of clicks) for (let k = 0; k < 40; k++) sound[Math.round(at * RATE) + k] = 0.8 * (k % 2 ? -1 : 1);
        return sound;
    };
    const events: ScannedFile[] = [];
    for (const [name, clicks] of [['events-a.wav', [0.7, 1.7, 2.3]], ['events-b.wav', [0.8, 1.8, 2.4]], ['events-c.wav', [0.6, 1.2]]] as const) {
        const filePath = path.join(folder, name);
        writeFileSync(filePath, wav(clicked(clicks)));
        events.push({ filePath, result: await backend!.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) });
    }
    const act = (actions: object[]): Promise<void> => page.evaluate(list => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actions: list } })); }, actions);
    interface Under { lanes: Array<{ guides: Array<{ axis: string; at: number; out?: boolean }> }> }
    /** The base's events as its lane marks them: when each is (to 0.1 s), those left out with a cross. */
    const marks = (lane = 0): Promise<string> => page.locator('[data-stage-lanes-figure] canvas[data-figure]').evaluate((canvas, at) => ((canvas as HTMLCanvasElement & { __figureInspect: () => Under }).__figureInspect().lanes[at]?.guides ?? [])
        .filter(guide => guide.axis === 'x').map(guide => guide.at.toFixed(1) + (guide.out ? '×' : '')).join(' '), lane);
    await openEntry(page, events, { language: 'en', recipe });
    const stop = await bridgeComparison(page, backend!, recipe);
    await page.keyboard.press('0');
    for (const slot of ['1', '2']) { await page.keyboard.press('ArrowDown'); await page.keyboard.press(slot); }
    await page.keyboard.press('Enter');
    await page.evaluate(({ paths, seconds, rate }) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: rate, durationSeconds: seconds, channelCount: 1, sampleCount: rate * seconds,
        channels: [{ label: 'L', peakAbsolute: 0.8, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 1.1], maxT: [0.4, 1.4], absolutePeak: 0.8 } }],
    })) } })), { paths: events.map(file => file.filePath), seconds: SECONDS, rate: RATE });
    await expect(page.locator('.track-stage')).toHaveAttribute('data-figure', 'true', { timeout: 30_000 });
    // The third stands 1 s later: compared, only 1.0-2.8 s of the region 0.5-2.8 s is computed.
    await act([{ action: 'set-track-offset', trackIndex: 2, payload: { offsetSeconds: 1 } }]);
    await act([{ action: 'set-loop-region', payload: { start: 0.5 / 4, end: 2.8 / 4 } }]);
    const bar = page.locator('.track-stage-bar');
    await pressStepTool(bar.locator('.step-chip', { hasText: 'Average spectrum' }), 'step-remove');
    await bar.locator('[data-action="step-add"]').click();
    await bar.locator('[data-step-menu-filter]').fill('trigger');
    await bar.locator('.step-menu-item[data-op="wandas.audio.trigger"]').click();
    await page.keyboard.press('1');
    await expect.poll(marks, { timeout: 30_000 }).toBe('0.7 1.7 2.3');
    await page.locator(`[data-action="stage-event-toggle"][data-event="0"][data-path="${events[0].filePath}"]`).click({ force: true });
    await expect.poll(marks, { timeout: 30_000 }).toBe('0.7× 1.7 2.3');
    const said = page.locator('#task-status'), back = 'The conditions changed, so the events left out are back';
    await page.keyboard.press('2');
    await expect.poll(marks, { timeout: 30_000, message: RULE }).toBe('1.7 2.3');
    await expect(said).toHaveText(back);
    await page.keyboard.press('1');
    await expect.poll(marks, { timeout: 30_000, message: `${RULE}; compared with the first again it is out again` }).toBe('0.7× 1.7 2.3');
    // An offset given as it was changes nothing; the compared recording moved changes the part again.
    await act([{ action: 'set-track-offset', trackIndex: 1, payload: { offsetSeconds: 0 } }]);
    await expect.poll(marks, { timeout: 30_000, message: RULE }).toBe('0.7× 1.7 2.3');
    await act([{ action: 'set-track-offset', trackIndex: 1, payload: { offsetSeconds: 1 } }]);
    await expect.poll(marks, { timeout: 30_000, message: RULE }).toBe('1.7 2.3');
    await stop();
});
