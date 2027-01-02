import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, settled, test, type Page } from './canvasAudit';
import { backendRequired, charactersSeen, openEntry, readLargest, type ScannedFile } from './entryHelpers';
import { bridgeComparison, RealBackend, runFixture } from './realBackend';

/**
 * The comparison's choice to lay the compared recording's spectrogram over the base's (docs/display-rules.md R6),
 * through the REAL backend, on the stackPair fixture: a pair of which two heights clearly differ, a pair of which
 * nothing differs on average, and a pair of other lengths.
 *
 * Checked: the comparison opens with it, its own lines not waiting for it; turned off it asks for nothing and stays off;
 * one Figure draws both recordings in one lane (the picture says so), the row above it says the two levels of the fading and that faint is not silent,
 * and the comparison's lines and Δ stay as they were; the heights that stay are the ones the Δ lane shows; a click on
 * one plays the compared recording through its band, a click on a faint one says there is none; where nothing differs
 * no row stays and the picture is still drawn; recordings of other lengths are not laid over one another, with no box until a press asks why: then they are
 * shown a lane each with the reason in words; the picture's PNG is written.
 */
const repoRoot = path.resolve(__dirname, '..', '..', '..');
let files: ScannedFile[] | undefined;
let backend: RealBackend | undefined;
let folder = '';
let recipe: Record<string, unknown> = {};
let fixtureError = '';

test.beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'figure-stack-ui-'));
    const written = runFixture(path.join('src', 'test', 'fixtures', 'stackPair', 'generate.py'), [folder]);
    if (!written.out) { fixtureError = written.error ?? ''; return; }
    recipe = JSON.parse(readFileSync(path.join(repoRoot, 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as Record<string, unknown>;
    try {
        backend = new RealBackend();
        const scanned: ScannedFile[] = [];
        for (const filePath of written.out.trim().split('\n')) scanned.push({ filePath, result: await backend.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) });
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
    if (!files && backendRequired()) throw new Error(`the Python backend is required here (AWA_REQUIRE_BACKEND, or the repo's .venv) but the stackPair fixture could not be analysed: ${fixtureError}`);
    return !!files;
};

interface Seen {
    waiting: boolean; pictureId: string | null; dataId: string | null; readout: string; failure: string | null; headline: string; headlineBand: [number, number] | null;
    stacks: Array<{ lane: string; status: string; gone?: number; full?: number; rows?: number; over?: number; under?: number }>;
    lanes: Array<{
        id: string; frame: { left: number; top: number; width: number; height: number }; range: { x: [number, number]; y: [number, number] } | null;
        yLog: boolean; lines: Array<{ id: string }>; part: { x: { start: number; end: number }; y: { start: number; end: number } } | null;
        image?: { line: string; rows: number; columns: number; colour: [number, number] };
    }>;
}
const STACK = '[data-stage-stack-figure] canvas[data-figure]';
const LINES = '[data-stage-figure] > canvas[data-figure]';
const seen = (page: Page, canvas: string): Promise<Seen> => page.locator(canvas).evaluate(element => (element as HTMLCanvasElement & { __figureInspect: () => Seen }).__figureInspect());
const posted = (page: Page, type: string): Promise<Array<Record<string, unknown>>> => page.evaluate(wanted => (window as unknown as { __uiSmokePostedMessages: Array<Record<string, unknown>> }).__uiSmokePostedMessages.filter(message => message.type === wanted), type);
/** Each track's sound to play: a WAV of no samples stands for the recording's own, which is never played here. */
const SILENT_WAV = `data:audio/wav;base64,${Buffer.concat([Buffer.from('RIFF'), Buffer.from([36, 0, 0, 0]), Buffer.from('WAVEfmt '), Buffer.from([16, 0, 0, 0, 1, 0, 1, 0, 0x80, 0x3e, 0, 0, 0, 0x7d, 0, 0, 2, 0, 16, 0]), Buffer.from('data'), Buffer.from([0, 0, 0, 0])]).toString('base64')}`;
/** The four recordings of the fixture, by the order its script writes them in. */
const ROW = { base: 0, differs: 1, same: 2, shorter: 3 } as const;
const DURATION = [3, 3, 3, 2];

/** The base in slot 0, `compared` in slot 1, the comparison opened on the average spectrum with its Δ shown. */
async function openComparison(page: Page, compared: keyof typeof ROW, options: { language?: string; theme?: 'light' | 'dark'; size?: { width: number; height: number }; fresh?: boolean; files?: ScannedFile[] } = {}): Promise<() => Promise<string[]>> {
    const listed = options.files ?? files!;
    await page.setViewportSize(options.size ?? { width: 1400, height: 900 });
    await openEntry(page, listed, { language: options.language ?? 'en', recipe, fresh: options.fresh ?? false });
    if (options.theme) await page.evaluate(theme => document.body.setAttribute('data-theme-kind', theme), options.theme);
    const stop = await bridgeComparison(page, backend!, recipe);
    await page.keyboard.press('0');
    for (let down = 0; down < ROW[compared]; down += 1) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
    await expect(page.locator('#entry-screen')).not.toHaveClass(/is-max/);
    const shown = [listed[ROW.base], listed[ROW[compared]]].map((file, at) => ({ filePath: file.filePath, seconds: DURATION[at ? ROW[compared] : 0] }));
    await page.evaluate(({ shown, audio }) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: shown.map(({ filePath, seconds }) => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: audio, sampleRateHz: 16000, durationSeconds: seconds, channelCount: 1, sampleCount: 16000 * seconds,
        channels: [{ label: 'L', peakAbsolute: 0.1, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 1.1], maxT: [0.4, 1.4], absolutePeak: 0.1 } }],
    })) } })), { shown, audio: SILENT_WAV });
    await expect(page.locator('.track-stage')).toBeVisible();
    await expect(page.locator('.track-stage')).toHaveAttribute('data-figure', 'true', { timeout: 30_000 });
    await page.locator('[data-action="stage-diff"]').click();
    await expect.poll(async () => { const now = await seen(page, LINES); return !now.waiting && now.lanes.length === 2 && now.headline !== ''; }, { timeout: 30_000, message: 'the lines and their Δ are drawn' }).toBe(true);
    return stop;
}
const stackSaid = (page: Page): Promise<string | null> => page.locator('.track-stage-stack').getAttribute('data-stack');
/** The picture laid over one another, once it is drawn and at rest (a picture on its way for a new size has gone by). */
const drawnStack = async (page: Page): Promise<Seen> => {
    await expect.poll(() => stackSaid(page), { timeout: 60_000 }).toBe('drawn');
    await expect.poll(async () => { const now = await seen(page, STACK); return !now.waiting && now.stacks[0]?.status === 'drawn' && !!now.lanes[0]?.image; }, { timeout: 30_000, message: 'the two spectrograms are drawn in one lane' }).toBe(true);
    await settled(page);
    return seen(page, STACK);
};
const shot = async (page: Page, name: string): Promise<void> => {
    if (!process.env.AWA_SHOT_DIR) return;
    mkdirSync(process.env.AWA_SHOT_DIR, { recursive: true });
    await settled(page);
    await page.screenshot({ path: path.join(process.env.AWA_SHOT_DIR, `${name}.png`) });
};

test('a pair of which two heights differ: both spectrograms in one lane, the heights the Δ shows stay, the mouse on it is a track\'s, the PNG is written', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the stackPair fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await openComparison(page, 'differs');
    const button = page.locator('[data-action="stage-stack"]');
    // Turned off, there is nothing of it, and the lines are what the comparison is of.
    await drawnStack(page);
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.track-stage-stack')).toBeHidden();
    await settled(page);
    const before = await seen(page, LINES);
    expect(before.headlineBand, 'the largest Δ stands in a band').not.toBeNull();

    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    const stack = await drawnStack(page);
    expect(stack.failure).toBeNull();
    expect(stack.lanes.map(lane => lane.id)).toEqual(['stack']);
    // The two-colour bar says whose each colour is, the base's first as in the bar.
    const names = page.locator('[data-stage-stack-names] .stack-bar-name');
    await expect(names).toHaveCount(2);
    for (const [at, file] of [files![ROW.base], files![ROW.differs]].entries()) await expect(names.nth(at)).toContainText(path.basename(file.filePath, '.wav'));
    const [said] = stack.stacks;
    expect(said).toMatchObject({ lane: 'stack', status: 'drawn', gone: 3, full: 9 });
    // Two heights stay (the band the compared recording has more in, the tone the base has more of); most are faint.
    expect(said.over!).toBeGreaterThan(0);
    expect(said.under!).toBeGreaterThan(0);
    expect(said.over! + said.under!).toBeLessThan(said.rows! / 2);
    // The row above the picture says the rule with its numbers, who is under and over, and that faint is not silent.
    const note = page.locator('[data-stage-stack-note]');
    await expect(note).toContainText('base.wav under, differs.wav over');
    await expect(note).toContainText('|Δ| ≤ 3 dB: faint grey');
    await expect(note).toContainText('≥ 9 dB: full strength');
    // How many of the drawn heights differ depends on the picture's height: not a measured value, so not said.
    await expect(note).not.toContainText('heights differ');
    await expect(note).toContainText('Faint is not silent');
    // The comparison's own lines and Δ are as they were: no value changed.
    await settled(page);
    const after = await seen(page, LINES);
    expect(after.headline).toBe(before.headline);
    expect(after.headlineBand).toEqual(before.headlineBand);
    expect(after.lanes.map(lane => lane.lines.map(line => line.id))).toEqual(before.lanes.map(lane => lane.lines.map(line => line.id)));
    await shot(page, 'differs');

    // The mouse is a track's (R13): a drag places the frame, its stretch across and its band up, and the comparison is
    // of that region, one step; a click is heard from there; an Alt+drag zooms the picture and touches nothing else.
    const rule = 'Rule: every spectrogram answers the same mouse (docs/display-rules.md R13). Fix: src/webview/screens/pictureFrame.ts, gestures (pictureTouch.ts)';
    const [lane] = stack.lanes;
    const box = (await page.locator(STACK).boundingBox())!;
    const [low, high] = lane.range!.y, [from, to] = lane.range!.x;
    const up = (hz: number): number => (lane.yLog ? Math.log(hz / low) / Math.log(high / low) : (hz - low) / (high - low));
    const spot = (seconds: number, hz: number): [number, number] => [box.x + lane.frame.left + lane.frame.width * ((seconds - from) / (to - from)), box.y + lane.frame.top + lane.frame.height * (1 - up(hz))];
    const drag = async (from: [number, number], to: [number, number]): Promise<void> => {
        await page.mouse.move(...from);
        await page.mouse.down();
        await page.mouse.move(...to, { steps: 5 });
        await page.mouse.up();
    };
    await page.mouse.move(...spot(1.5, 3000));
    // (The cell read is the compared recording's own: its name, a time, a frequency, a level.)
    await expect.poll(async () => (await seen(page, STACK)).readout, { timeout: 15_000 }).toMatch(/differs\.wav.* s \/ [\d.]+ k?Hz \/ −?[\d.]+ dB/u);
    await expect(page.locator('#hint-footer')).toContainText('Drag: place the frame');
    const dataBefore = stack.dataId;
    await drag(spot(1.5, 1000), spot(2.5, 5000));
    await expect(page.locator('[data-bc-band-said]'), rule).toHaveText(/^[\d.]+–[\d.]+ kHz$/);
    // The comparison is of the region now: what is laid over one another covers it alone, with the frame drawn on it.
    await expect.poll(async () => { const now = await seen(page, STACK); return !now.waiting && now.dataId !== dataBefore && now.lanes[0]?.range ? now.lanes[0].range.x.map(at => Math.round(at * 10) / 10) : null; }, { timeout: 60_000, message: rule }).toEqual([1.5, 2.5]);
    await settled(page);
    await shot(page, 'framed');
    await expect(page.locator('[data-stage-stack-figure] .picture-frame-layer'), rule).toHaveCount(1);
    // An Alt+drag is the box zoom: the picture alone, nothing asked of the comparison.
    const region = await page.locator('.track-stage').getAttribute('data-region');
    await page.keyboard.down('Alt');
    await drag(spot(1, 3000), spot(2, 6000));
    await page.keyboard.up('Alt');
    await expect.poll(async () => { const now = await seen(page, STACK); return !now.waiting && !!now.lanes[0]?.range && now.lanes[0].range.y[0] > 2500; }, { timeout: 15_000, message: rule }).toBe(true);
    expect(await page.locator('.track-stage').getAttribute('data-region'), rule).toBe(region);
    // One step takes the region back.
    await page.locator('[data-action="step-undo"]').click();
    await expect.poll(async () => { const now = await seen(page, STACK); return !now.waiting && now.dataId === dataBefore; }, { timeout: 60_000, message: `${rule}: one ↶ takes the region back` }).toBe(true);
    await settled(page);

    // The picture's PNG, named by the data id of the picture on screen.
    const dataId = (await seen(page, STACK)).dataId;
    await page.evaluate(() => {
        const written: string[] = [];
        // eslint-disable-next-line @typescript-eslint/unbound-method -- called on its canvas below
        const plain = CanvasRenderingContext2D.prototype.fillText;
        (window as unknown as { __written: string[] }).__written = written;
        CanvasRenderingContext2D.prototype.fillText = function (text, ...at) { written.push(text); plain.call(this, text, ...at); };
    });
    await page.locator('[data-action="stage-stack-png"]').click();
    const downloads = (): Promise<Array<{ download: string; href: string }>> => page.evaluate(() => (window as unknown as { __uiSmokeDownloads: Array<{ download: string; href: string }> }).__uiSmokeDownloads.map(item => ({ download: item.download, href: item.href })));
    await expect.poll(async () => (await downloads()).map(item => item.download), { timeout: 30_000 }).toContain(`spectrogram-overlay_${dataId}.png`);
    const png = (await downloads()).find(item => item.download === `spectrogram-overlay_${dataId}.png`)!;
    expect(png.href.startsWith('data:image/png;base64,'), 'the PNG is an image').toBe(true);
    expect(await page.evaluate(() => (window as unknown as { __written: string[] }).__written.join(' ')), 'the PNG says its steps and region, as the lines\' does. Fix: conditions (stageStack.ts)').toMatch(/→.*·/s);
    if (process.env.AWA_SHOT_DIR) { mkdirSync(process.env.AWA_SHOT_DIR, { recursive: true }); writeFileSync(path.join(process.env.AWA_SHOT_DIR, 'exported.png'), Buffer.from(png.href.slice('data:image/png;base64,'.length), 'base64')); }

    // Pressed again: the picture goes and its Figure with it; the lines stay as they were.
    await button.click();
    await expect(page.locator('.track-stage-stack')).toBeHidden();
    await expect(page.locator(STACK)).toHaveCount(0);
    // (They are drawn again at the height the picture leaves, and say nothing until they are.)
    await expect.poll(async () => (await seen(page, LINES)).headline, { timeout: 15_000 }).toBe(before.headline);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('a height the band leaves out, pressed on the two laid over one another, is said to be missing in that picture\'s own row (#1580)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the stackPair fixture: ${fixtureError}`);
    test.setTimeout(150_000);
    const rule = 'Rule: what a press says stands in the row of the figure pressed (docs/display-rules.md R7). Fix: gestures in src/webview/runtime/compare/stageStack.ts';
    const stop = await openComparison(page, 'differs');
    const stack = await drawnStack(page), [lane] = stack.lanes, box = (await page.locator(STACK).boundingBox())!;
    const down = (part: number): [number, number] => [box.x + lane.frame.left + lane.frame.width / 2, box.y + lane.frame.top + lane.frame.height * part];
    if (!await page.locator('#bottom-controls [data-stretch="band"]').isVisible()) await page.locator('[data-action="play-band-open"]').or(page.locator('[data-action="play-details"]')).first().click();
    const ends = page.locator('#bottom-controls [data-stretch="band"] input');
    await ends.nth(0).fill('2000');
    await ends.nth(1).fill('3500');
    await page.locator('[data-action="play-band-set"]').click();
    await page.keyboard.press('Escape');
    await settled(page);
    await page.mouse.click(...down(0.05));
    await expect(page.locator('.track-stage-stack .band-missed'), rule).toContainText(/Hz.*2–3\.5 kHz/u);
    await expect(page.locator('.track-stage-words .band-missed'), rule).toHaveCount(0);
    expect((await page.locator(STACK).boundingBox())!, 'Rule: words at the readout move no plot (docs/display-rules.md R7). Fix: .band-missed in toolbarStyles.ts').toEqual(box);
    await shot(page, 'missed-stack');
    // (Its switch is folded under Details here.) Silent, a press says nothing, and what the one before said goes.
    await page.locator('#bottom-controls [data-action="touch-plays"]').dispatchEvent('click');
    await page.mouse.click(...down(0.06));
    await expect(page.locator('.band-missed'), rule).toHaveCount(0);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('Compare opens with the two spectrograms laid over one another, its lines not waiting for them; turned off it stays off', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the stackPair fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await openComparison(page, 'differs');
    const button = page.locator('[data-action="stage-stack"]');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    expect((await drawnStack(page)).lanes.map(lane => lane.id)).toEqual(['stack']);
    // The lines' own scan went first: what is laid over one another is one more picture, after them.
    const scans = await posted(page, 'compare-scan') as unknown as Array<{ stage: string; recipe?: { nodes: Array<{ operation: string }> } }>;
    const pictures = scans.map(scan => (scan.recipe?.nodes ?? []).some(node => node.operation.endsWith('.stft')));
    expect(pictures[0], `Rule: the first line figure does not wait for the overlay (docs/display-rules.md R6). Fix: src/webview/runtime/compare/trackStageMode.ts paintStack`).toBe(false);
    expect(pictures).toContain(true);

    // Turned off: the picture goes, the choice is told to the host, which keeps it, and nothing is asked for it any more.
    await button.click();
    await expect(page.locator('.track-stage-stack')).toBeHidden();
    const kept = (await posted(page, 'update-view-settings')).at(-1) as { settings?: Record<string, unknown> };
    expect(kept.settings, 'Rule: the choice is kept beyond the page (docs/display-rules.md R6). Fix: src/shared/analysis/savedViewSettings.ts').toMatchObject({ stackSpectrograms: false });
    const asked = (await posted(page, 'compare-scan')).length;
    // To another step and back: it is still off.
    await page.locator('.track-stage-bar [data-step-hold="node-input"]').click();
    await expect(page.locator('.track-stage-bar')).toHaveAttribute('data-stage', 'node-input');
    await page.locator('.track-stage-bar [data-step-hold]').last().click();
    await expect(button).toBeVisible();
    await settled(page);
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.track-stage-stack')).toBeHidden();
    const later = (await posted(page, 'compare-scan')).slice(asked) as unknown as Array<{ recipe?: { nodes: Array<{ operation: string }> } }>;
    expect(later.filter(scan => (scan.recipe?.nodes ?? []).some(node => node.operation.endsWith('.stft'))), 'off, it asks for nothing').toEqual([]);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('a recording whose line is drawn but not its picture is named over the picture, and a press lays it there (R6)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the stackPair fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await openComparison(page, 'differs');
    await drawnStack(page);
    const row = page.locator('[data-stage-stack-missing]');
    await expect(row, 'both recordings are in the picture').toBeHidden();
    // A third track, with no role: its line is drawn, its picture is not.
    const shown = [ROW.base, ROW.differs, ROW.same].map(at => files![at].filePath);
    await page.evaluate(({ shown, audio }) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: shown.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: audio, sampleRateHz: 16000, durationSeconds: 3, channelCount: 1, sampleCount: 48000,
        channels: [{ label: 'L', peakAbsolute: 0.1, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 1.1], maxT: [0.4, 1.4], absolutePeak: 0.1 } }],
    })) } })), { shown, audio: SILENT_WAV });
    await expect(row).toContainText('Not in the spectrogram: same.wav', { timeout: 30_000 });
    await shot(page, 'stack-missing');

    await row.locator('button[data-action="stage-stack-with"]').click();
    // The picture is of it, it has the free role, and the one that gave way is named with its own.
    await expect(page.locator('[data-stage-stack-note]')).toContainText('base.wav under, same.wav over', { timeout: 60_000 });
    await drawnStack(page);
    await expect(row).toContainText('Not in the spectrogram: 1 differs.wav');
    await expect(page.locator('.bottom-controls .bc-role.slot-2, .bc-role.slot-2').first()).toContainText('same.wav');

    // A narrow window: the notes are one line, and the two levels are under How to read.
    await page.setViewportSize({ width: 390, height: 800 });
    const brief = page.locator('[data-stage-stack-short]');
    await expect(brief, 'the caution first: long names are cut at the end').toHaveText(/^Faint is not silent/u);
    await expect(page.locator('[data-action="stage-layout"]'), 'the short label keeps its whole name').toHaveAccessibleName('One lane per track');
    await expect(page.locator('[data-stage-stack-note]')).toBeHidden();
    await page.locator('[data-stage-stack-how] summary').click();
    await expect(page.locator('[data-stage-stack-levels]')).toContainText('|Δ| ≤ 3 dB');
    // Esc closes it alone; the next one leaves the comparison.
    await page.keyboard.press('Escape');
    const how = page.locator('[data-stage-stack-how]');
    const rule = 'Rule: one Esc closes one thing (docs/design-spec.md D17). Fix: the key context in stageStack.ts';
    await expect(how, rule).not.toHaveAttribute('open', '');
    await expect(how, rule).toBeVisible();
    await expect(how.locator('summary')).toBeFocused();
    await expect(page.locator('.entry-screen.is-max:not([hidden])'), rule).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.entry-screen.is-max:not([hidden])'), 'the second Esc goes back to the table').toBeVisible();
    expect(await stop()).toEqual([]);
});

test('a pair of which nothing differs on average: no height stays, both recordings are still drawn, and the row says faint is not silent', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the stackPair fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await openComparison(page, 'same');
    const stack = await drawnStack(page);
    const [said] = stack.stacks;
    expect(said).toMatchObject({ status: 'drawn', gone: 3, full: 9, over: 0, under: 0 });
    expect(said.rows!).toBeGreaterThan(50);
    // Both recordings' cells are in the picture (a lane of the compared one's image, over the base's): nothing is taken out.
    expect(stack.lanes[0].image!.line).toBe('compare1');
    expect(stack.lanes[0].image!.rows).toBe(said.rows);
    const note = page.locator('[data-stage-stack-note]');
    await expect(note).toContainText('Faint is not silent: a brief difference can hide there');
    // The picture is painted, not blank: the faint coats show the tones both recordings have.
    const painted = await page.locator(STACK).evaluate((element, frame) => {
        const canvas = element as HTMLCanvasElement;
        const ratio = canvas.width / canvas.clientWidth;
        const data = canvas.getContext('2d')!.getImageData(Math.round((frame.left + 4) * ratio), Math.round((frame.top + 4) * ratio), Math.round((frame.width - 8) * ratio), Math.round((frame.height - 8) * ratio)).data;
        const shades = new Set<number>();
        for (let at = 0; at < data.length; at += 4 * 97) shades.add(data[at]);
        return shades.size;
    }, stack.lanes[0].frame);
    expect(painted, 'the faint picture has many shades (the sound is drawn)').toBeGreaterThan(8);
    await shot(page, 'same');
    // The plot's own gestures (R13): Ctrl+wheel zooms about the pointer and the laid-over picture is drawn again for
    // that part; a double click shows the whole again.
    const box = (await page.locator(STACK).boundingBox())!;
    const frame = stack.lanes[0].frame;
    const middle = { x: box.x + frame.left + frame.width / 2, y: box.y + frame.top + frame.height / 2 };
    const across = async (): Promise<number> => { const part = (await seen(page, STACK)).lanes[0]?.part?.x; return part ? part.end - part.start : 1; };
    await page.mouse.move(middle.x, middle.y);
    await page.keyboard.down('Control');
    await page.mouse.wheel(0, -240);
    await page.keyboard.up('Control');
    await expect.poll(across).toBeLessThan(0.999);
    expect((await drawnStack(page)).stacks[0]).toMatchObject({ status: 'drawn', over: 0, under: 0 });
    await page.mouse.dblclick(middle.x, middle.y);
    await expect.poll(across).toBeGreaterThanOrEqual(0.999);
    expect((await drawnStack(page)).stacks[0].status).toBe('drawn');
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('recordings of other lengths are not laid over one another: shown a lane each, as they are, with the reason in words', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the stackPair fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await openComparison(page, 'shorter');
    // Unasked there is no empty box and no error: the comparison is its lines. A press asks why.
    await settled(page);
    await expect(page.locator('.track-stage-stack'), 'Rule: where the two cannot be laid over one another nothing stands in for it (docs/display-rules.md R6). Fix: src/webview/runtime/compare/stageStack.ts paint').toBeHidden();
    await page.locator('[data-action="stage-stack"]').click();
    await expect.poll(() => stackSaid(page), { timeout: 60_000 }).toBe('apart:other-length');
    await expect.poll(async () => { const now = await seen(page, STACK); return now.waiting ? null : now.lanes.map(lane => lane.id); }, { timeout: 30_000 }).toEqual(['image-base1', 'image-compare1']);
    const lanes = await seen(page, STACK);
    expect(lanes.stacks).toEqual([]);
    expect(lanes.lanes.map(lane => lane.image?.line)).toEqual(['base1', 'compare1']);
    const note = page.locator('[data-stage-stack-note]');
    await expect(note).toHaveText('Not laid over one another: the two recordings are of different lengths (a region compares the same stretch of both). Shown one above the other, as they are.');
    await shot(page, 'other-length');
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('a step that is not a spectrum of the sound does not offer the choice', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the stackPair fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await openComparison(page, 'differs');
    const button = page.locator('[data-action="stage-stack"]');
    await expect(button).toBeVisible();
    // (On a narrow page it is behind 「表示」.)
    const opens = page.locator('[data-action="stage-view-menu"]'), size = page.viewportSize()!;
    await page.setViewportSize({ width: 800, height: 700 });
    await expect(opens).toBeVisible();
    await page.setViewportSize(size);
    // The sound itself (the input) has no spectrum to fade by: the choice is not offered there.
    await page.locator('.track-stage-bar [data-step-hold="node-input"]').click();
    await expect(page.locator('.track-stage-bar')).toHaveAttribute('data-stage', 'node-input');
    await expect(button).toBeHidden();
    // Nor, on a narrow page, is there a button that opens the choices with none in them.
    await page.setViewportSize({ width: 800, height: 700 });
    await expect(opens, 'Rule: no button opens an empty box. Fix: compareStyles.ts .stage-view').toBeHidden();
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

for (const language of ['en', 'ja'] as const) for (const theme of ['light', 'dark'] as const) for (const size of [{ width: 1400, height: 900 }, { width: 900, height: 700 }]) {
    test(`the picture fits its panel and its words are whole: ${language}, ${theme}, ${size.width}x${size.height}`, async ({ page }) => {
        test.skip(!ready(), `no Python backend with wandas for the stackPair fixture: ${fixtureError}`);
        test.setTimeout(180_000);
        const stop = await openComparison(page, 'differs', { language, theme, size });
        const stack = await drawnStack(page);
        // The row of words is whole (never cut), over the picture and not on it; the picture and the lines under it both keep a height to be read at.
        // (Where the picture's panel is narrow the words are the one-line ones.)
        const words = page.locator('[data-stage-stack-note]:visible, [data-stage-stack-short]:visible');
        const note = (await words.boundingBox())!;
        const picture = (await page.locator(STACK).boundingBox())!;
        const lines = (await page.locator(LINES).boundingBox())!;
        expect(await words.evaluate(element => element.scrollWidth <= element.clientWidth + 1 && element.scrollHeight <= element.clientHeight + 1), 'the words are not cut').toBe(true);
        expect(note.y + note.height).toBeLessThanOrEqual(picture.y + 1);
        expect(picture.y + picture.height).toBeLessThanOrEqual(lines.y + 1);
        expect(stack.lanes[0].frame.height, 'the picture keeps a height to be read at').toBeGreaterThanOrEqual(80);
        expect((await seen(page, LINES)).lanes.every(lane => lane.frame.height >= 36), 'the lines and the Δ keep a height to be read at').toBe(true);
        await shot(page, `differs-${language}-${theme}-${size.width}x${size.height}`);
        expect(await stop(), 'the backend answered every request').toEqual([]);
    });
}

/** Each name of the first line as it is seen. */
const namesSeen = (page: Page): Promise<string[]> => charactersSeen(page.locator('.stage-conclusion-name'));

for (const [base, compared, differs] of [['anomaly_id_00_00000000.wav', 'normal_id_00_00000000.wav', ['anom', 'norm']], ['fan_1500rpm_20260901_080000.wav', 'fan_1500rpm_20260902_080000.wav', ['1_08', '2_08']]] as const) {
    test(`the comparison's first line tells two long names apart at the usual widths of a page: ${compared} (#1457)`, async ({ page }) => {
        test.skip(!ready(), `no Python backend with wandas for the stackPair fixture: ${fixtureError}`);
        test.setTimeout(180_000);
        const named: ScannedFile[] = [];
        for (const [row, name] of [[ROW.base, base], [ROW.differs, compared]] as const) {
            const filePath = path.join(folder, name);
            copyFileSync(files![row].filePath, filePath);
            named.push({ filePath, result: await backend!.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) });
        }
        const stop = await openComparison(page, 'differs', { files: named });
        const line = page.locator('[data-stage-conclusion]');
        for (const width of [1920, 1400, 1200, 900, 700, 600, 390]) {
            await page.setViewportSize({ width, height: 900 });
            await settled(page);
            const [first, second] = await namesSeen(page);
            const rule = `Rule: the first line keeps the part in which two names differ, at ${width} px (docs/design-spec.md, D03). Fix: nameCuts in conclusionLine.ts, .stage-conclusion-name in compareStyles.ts`;
            expect(first, rule).toContain(differs[1]);
            expect(second, rule).toContain(differs[0]);
            expect(await line.evaluate(element => element.scrollWidth - element.clientWidth), rule).toBeLessThanOrEqual(0);
            await shot(page, `long-names-${compared}-${width}`);
        }
        await expect(line, 'the names are whole for a screen reader and the report').toContainText(`${compared} compared with ${base}`);
        expect(await stop(), 'the backend answered every request').toEqual([]);
    });
}

/** The least the two figures' plots keep together (CSS px²), by the page's size (docs/design-spec.md, D03). */
const PLOT_AREA = [{ width: 1400, height: 900, least: 400_000 }, { width: 900, height: 700, least: 180_000 }, { width: 390, height: 800, least: 90_000 }];
test('the two figures keep their room at every width: both in the first screen, the steps in one row, nothing past the page\'s side (D02–D04)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the stackPair fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await openComparison(page, 'differs', { language: 'ja' });
    await drawnStack(page);
    const diff = page.locator('[data-action="stage-diff"]');
    if (await diff.getAttribute('aria-pressed') === 'true') await diff.click();
    for (const size of PLOT_AREA) {
        await page.setViewportSize(size);
        const plots = async (): Promise<Array<{ width: number; height: number; bottom: number }>> => {
            const all = [];
            for (const canvas of [STACK, LINES]) {
                const top = (await page.locator(canvas).boundingBox())!.y;
                for (const lane of (await seen(page, canvas)).lanes) all.push({ width: lane.frame.width, height: lane.frame.height, bottom: top + lane.frame.top + lane.frame.height });
            }
            return all;
        };
        await expect.poll(async () => (await plots()).reduce((sum, plot) => sum + plot.width * plot.height, 0), { message: `Rule: the figures keep ${size.least} px² at ${size.width}×${size.height} (docs/design-spec.md, D03). Fix: the narrow page's rules in compareStyles.ts` }).toBeGreaterThanOrEqual(size.least);
        const bar = (await page.locator('#bottom-controls').boundingBox())!.y;
        for (const plot of await plots()) {
            expect(plot.width, 'each plot is at least 250 px wide').toBeGreaterThanOrEqual(250);
            expect(plot.bottom, 'both plots are over the bar of controls, unscrolled').toBeLessThanOrEqual(bar);
        }
        // The first line says what is compared, and no place or number of its own accord (#1530).
        const line = page.locator('[data-stage-conclusion]');
        await expect(line).toHaveText('base.wav と differs.wav の比較');
        expect(await line.evaluate(element => element.scrollWidth - element.clientWidth), 'Rule: the first line is one line at any width (D03). Fix: .stage-conclusion-say in compareStyles.ts').toBeLessThanOrEqual(0);
        // Nor what the sentence is of, under it (#1512): it takes as many lines as it needs.
        expect(await page.locator('.stage-conclusion-note').evaluate(element => [element.scrollWidth - element.clientWidth, element.scrollHeight - element.clientHeight].map(over => over > 1)), `Rule: the line under the conclusion is never cut, at ${size.width} px (D03). Fix: .stage-conclusion-note in compareStyles.ts`).toEqual([false, false]);
        const row = await page.locator('.track-stage-bar .step-row').evaluate(element => ({ height: element.clientHeight, over: element.scrollWidth - element.clientWidth }));
        expect(row, 'Rule: the steps are one row at any width (D04). Fix: stepBar.ts fit').toEqual({ height: 32, over: 0 });
        expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), 'nothing past the page\'s side').toBeLessThanOrEqual(0);
    }
    // Read: both values, the difference and the ▶ through the band, and no figure moves for it on a page of the usual widths.
    const top = async (): Promise<number> => (await page.locator(STACK).boundingBox())!.y;
    for (const size of PLOT_AREA) {
        await page.setViewportSize(size);
        await settled(page);
        await page.locator('[data-action="stage-diff"]').hover();
        const readAt = async (): Promise<number> => Math.round((await page.locator('[data-action="stage-delta-read"]').boundingBox())!.x), readBefore = await readAt();
        const before = await top(), rule = `Rule: reading the largest Δ moves no figure and cuts no value, at ${size.width} px (docs/design-spec.md, D03). Fix: .stage-conclusion-acts in compareStyles.ts`;
        const said = await readLargest(page);
        await expect(said, rule).toHaveText(/^差が最大の点：2\.\d+ kHz · 基準 −\d+\.\d dBFS · 比較 1 −\d+\.\d dBFS · 差 \+\d+\.\d dB$/u);
        expect(await said.evaluate(element => element.scrollWidth - element.clientWidth), rule).toBeLessThanOrEqual(0);
        expect(await readAt(), `Rule: the button pressed stays where it is, at ${size.width} px (docs/design-spec.md, D03). Fix: the order of .stage-delta-listen in compareStyles.ts`).toBe(readBefore);
        for (const action of ['stage-delta-listen', 'stage-delta-listen-base', 'stage-conclusion-report']) await expect(page.locator(`[data-action="${action}"]`), rule).toBeInViewport({ ratio: 1 });
        // (A phone's width has one more line of words for it.)
        const line = size.width < 560 ? 14 : 0;
        expect(await top() - before, rule).toBeLessThanOrEqual(line);
        await shot(page, `largest-${size.width}`);
        // Each zoom is of another range: its picture on the way, the line keeps its height (#1512), and the reading is gone.
        await page.locator(LINES).hover();
        await page.keyboard.down('Control');
        await page.mouse.wheel(0, -200);
        await page.keyboard.up('Control');
        await expect(page.locator('[data-action="stage-delta-listen"]'), 'Rule: of another range the largest Δ is asked for again. Fix: readLargest in compareOverlay.ts').toBeHidden();
        await settled(page);
        expect(await top(), rule).toBe(before);
        await page.keyboard.press('r');
    }
    // Two presses reach the settings of a step the row leaves out: the list, then the step's ….
    await page.locator('.track-stage-bar [data-action="step-list"]').click();
    await page.locator('[data-step-list-menu] [data-action="step-settings"]').first().click();
    await expect(page.locator('[data-step-form] [data-step-param="cutoff"]')).toBeVisible();
    const form = (await page.locator('[data-step-form]').boundingBox())!;
    expect(form.x).toBeGreaterThanOrEqual(0);
    expect(form.x + form.width).toBeLessThanOrEqual(390);
    await page.keyboard.press('Escape');
    // The choices of how the figures are drawn are behind 「表示」 and work from there.
    // The choices used most are on the row: the difference and the lanes.
    for (const action of ['stage-diff', 'stage-layout']) await expect(page.locator(`[data-action="${action}"]`)).toBeVisible();
    const side = page.locator('[data-action="stage-stack"]');
    await expect(side).toBeHidden();
    await page.locator('[data-action="stage-view-menu"]').click();
    await expect(side).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(side).toBeHidden();
    await expect(page.locator('[data-action="stage-view-menu"]')).toBeFocused();
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('the steps are one line of words until it is pressed: the bar then opens and stays, and folded the figures have its room (#1118)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the stackPair fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const rule = 'Rule: docs/design-spec.md D04 (手順は 1 行にたたんで始まる). Fix: src/webview/runtime/compare/stepsFold.ts';
    const stop = await openComparison(page, 'differs', { fresh: true });
    await drawnStack(page);
    const fold = page.locator('[data-action="stage-steps"]'), bar = page.locator('.track-stage-bar'), height = async (): Promise<number> => (await page.locator(LINES).boundingBox())!.height;
    await expect(bar, rule).toBeHidden();
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await expect(fold, 'the steps up to the one on screen, in their order').toHaveText(/^Steps: .+ → Average spectrum/u);
    const folded = await height();
    await fold.click();
    await expect(bar, rule).toBeVisible();
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(height, { message: 'the open bar takes its room from the figures' }).toBeLessThan(folded);
    // The input shown, and folded again: the line says what is on screen now.
    await bar.locator('[data-step-hold="node-input"]').click();
    await fold.click();
    await expect(bar).toBeHidden();
    await expect(fold).toHaveText(/^Steps: input$/iu);
    // Esc in a step's settings, the line folded meanwhile: the keyboard is on the line, not lost.
    await fold.click();
    await bar.locator('.step-chip:not([data-step-input]) [data-action="step-settings"]').last().click();
    await fold.focus();
    await page.keyboard.press('Enter');
    await expect(bar, 'a form is open: the bar stays').toBeVisible();
    await bar.locator('[data-step-form] input, [data-step-form] button').first().focus();
    await page.keyboard.press('Escape');
    await expect(bar).toBeHidden();
    await expect(fold, 'Rule: the place of the keyboard is always seen. Fix: render in steps/stepBar.ts (held), compare/stepsFold.ts').toBeFocused();
    // A change of the steps is taken back while they are folded; a step that cannot run brings the bar.
    await fold.click();
    await bar.locator('.step-chip:not([data-step-input]) [data-step-hold]').first().focus();
    await page.keyboard.press('m');
    await expect(bar.locator('.step-chip.is-bypassed')).toHaveCount(1);
    await fold.click();
    await expect(bar).toBeHidden();
    await fold.blur();
    await page.keyboard.press('Control+z');
    await expect(bar.locator('.step-chip.is-bypassed'), 'Rule: Ctrl+Z takes a change of the steps back, folded or not. Fix: inFront in steps/stepBar.ts').toHaveCount(0);
    // From the keyboard: Enter opens it, and the focus stays on the line.
    await fold.focus();
    await page.keyboard.press('Enter');
    await expect(bar).toBeVisible();
    await expect(fold).toBeFocused();
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('narrower than 1200 px the recordings\' list opens over the figures, and its close, a press beside it and Esc give the keyboard back to its button (D02)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the stackPair fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await openComparison(page, 'differs', { language: 'ja', size: { width: 1200, height: 800 } });
    const list = page.locator('#selection-sidebar'), button = page.locator('#selection-list-button');
    await expect(list).toBeVisible();
    await expect(button).toBeHidden();
    const beside = (await page.locator('#selection-results-pane').boundingBox())!;
    expect(beside.x).toBeGreaterThanOrEqual(240);
    await page.setViewportSize({ width: 1199, height: 800 });
    await expect(list).toBeHidden();
    await expect(button).toHaveText(`録音 ${files!.length} 本`);
    const figures = (await page.locator('#selection-results-pane').boundingBox())!;
    expect(figures.x).toBe(0);
    const closes: Array<() => Promise<void>> = [
        () => page.locator('#selection-sidebar [data-action="toggle-selection-sidebar"]').click(),
        () => page.locator('#selection-list-scrim').click({ position: { x: 900, y: 300 } }),
        () => page.keyboard.press('Escape'),
    ];
    for (const close of closes) {
        await button.click();
        await expect(list).toBeVisible();
        expect((await page.locator('#selection-results-pane').boundingBox())!, 'the figures stay where they are').toEqual(figures);
        await close();
        await expect(list).toBeHidden();
        await expect(button).toBeFocused();
    }
    // Wide enough again, the list is beside the figures as it was.
    await page.setViewportSize({ width: 1400, height: 900 });
    await expect(list).toBeVisible();
    expect(await stop(), 'the backend answered every request').toEqual([]);
});
