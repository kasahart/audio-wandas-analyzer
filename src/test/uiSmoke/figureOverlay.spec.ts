import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, settled, test, type Page } from './canvasAudit';
import { ROLE_COLORS } from '../../shared/gui/roleColors';
import { getStrings } from '../../shared/i18n/strings';
import { backendRequired, openEntry, type ScannedFile } from './entryHelpers';
import { bridgeComparison, RealBackend, runFixture } from './realBackend';

/**
 * The comparison's spectrum overlay on the new path (one Figure, src/webview/figure/, drawn and read by the
 * figure service, python-backend/figures/), through the REAL backend as the host runs it (backend_server.py): two
 * recordings that differ in one tone a bin wide beside a louder tone both have (src/test/fixtures/narrow). What is
 * checked is what the Figure drew and reads (its inspection on its canvas, in canvas CSS px), and what the readout row
 * writes:
 *
 * - R2, R3: the whole spectrum is thinned to the screen, yet the narrow tone is drawn at its full level; zoomed onto it,
 *   the window is drawn again from every one of its own bins (the service draws from every value at any range);
 * - R7: the point read is a real bin with its exact value, the mark at it (< 1 px), and ← / → step one bin per key;
 * - R9: typed ends give the confirmed range today's rule gives (123.456789 Hz is 123.457 Hz), taken by layer 2 as given;
 * - R13: a double click resets the zoom only, its first press doing nothing (the overlay's click acts on nothing).
 */
const repoRoot = path.resolve(__dirname, '..', '..', '..');
let files: ScannedFile[] | undefined;
let backend: RealBackend | undefined;
let folder = '';
let recipe: Record<string, unknown> = {};
let fixtureError = '';

test.beforeAll(async () => {
    folder = mkdtempSync(path.join(tmpdir(), 'figure-ui-'));
    const written = runFixture(path.join('src', 'test', 'fixtures', 'narrow', 'generate.py'), [folder]);
    if (!written.out) { fixtureError = written.error ?? ''; return; }
    recipe = JSON.parse(readFileSync(path.join(repoRoot, 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as Record<string, unknown>;
    const welch = (recipe.nodes as Array<{ operation: string; params: { entries: Array<[string, unknown]> } }>).find(node => node.operation === 'wandas.audio.welch')!;
    welch.params.entries = welch.params.entries.map(([name, value]) => [name, name === 'n_fft' ? 8192 : value]);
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
    if (!files && backendRequired()) throw new Error(`the Python backend is required here (AWA_REQUIRE_BACKEND, or the repo's .venv) but the narrow fixture could not be analysed: ${fixtureError}`);
    return !!files;
};

type Point = [number, number];
interface Seen {
    waiting: boolean; held: boolean; pictureId: string | null; readout: string; headline: string; generation: number;
    lanes: Array<{ id: string; xLog?: boolean; frame: { left: number; top: number; width: number; height: number }; range: { x: [number, number]; y: [number, number] } | null; axisNames: { x: string; y: string }; order: string[]; lines: Array<{ id: string; colour: string; points: Array<Point | null> }> }>;
    names: Array<{ line: string; text: string; left: number; top: number; width: number; height: number; joined?: boolean }>;
    mark: { lane: string; line: string; index: number; x: number; value: number; px: number; py: number } | null;
}
const FIGURE = '[data-stage-figure] canvas[data-figure]';
/** The last draw the overlay's own Figure asked for (another Figure of the comparison, its two spectrograms, asks for its own). */
const lastDraw = async <T>(page: Page): Promise<T> => {
    const { figureId } = await page.locator(FIGURE).evaluate(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => { figureId: string } }).__figureInspect());
    return page.evaluate(id => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; command?: string; payload?: Record<string, unknown> }> }).__uiSmokePostedMessages
        .filter(message => message.type === 'figure-request' && message.command === 'figure-draw' && message.payload?.figureId === id).at(-1)!.payload!, figureId) as Promise<T>;
};
/** What the overlay's Figure drew and reads now. */
const seen = (page: Page): Promise<Seen> => page.locator(FIGURE).evaluate(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => Seen }).__figureInspect());

/**
 * The base recording in slot 0, the compared one in slot 1, the comparison opened on the Welch spectrum, drawn.
 * `audioSource`: what each track plays (none by default: the tracks have no ▶).
 */
async function openComparison(page: Page, audioSource = '', shown = files!): Promise<() => Promise<string[]>> {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openEntry(page, shown, { language: 'en', recipe });
    const stop = await bridgeComparison(page, backend!, recipe);
    await page.keyboard.press('0');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
    await expect(page.locator('#entry-screen')).not.toHaveClass(/is-max/);
    const paths = shown.map(file => file.filePath);
    await page.evaluate(({ paths, audioSource }) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource, sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
        channels: [{ label: 'L', peakAbsolute: 0.1, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 1.1], maxT: [0.4, 1.4], absolutePeak: 0.1 } }],
    })) } })), { paths, audioSource });
    await expect(page.locator('.track-stage')).toBeVisible();
    const bar = page.locator('.track-stage-bar');
    const welch = bar.locator('[data-step-hold="node-2"]');
    await expect(welch).toBeVisible();
    // The bar is drawn again while the comparison opens, and a click landing in between is lost (no step is
    // shown, and this wait ran out under load): the click is made again until the step is the one shown.
    await expect(async () => {
        if ((await bar.getAttribute('data-stage')) !== 'node-2') await welch.click();
        await expect(bar).toHaveAttribute('data-stage', 'node-2', { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.locator('.track-stage')).toHaveAttribute('data-figure', 'true', { timeout: 30_000 });
    await expect.poll(async () => {
        const now = await seen(page);
        return !now.waiting && (now.lanes[0]?.lines.length ?? 0) >= 2;
    }, { timeout: 30_000, message: 'the Figure drew the base and the compared recording' }).toBe(true);
    return stop;
}

/** Moves the pointer to `at` (canvas CSS px) and waits for the readout of a point read there. */
type EveryValue = { xs: number[]; values: Array<number | null> };
let everyValueAsked = 0;

/**
 * Every value of the lines the page's Figure last drew, as the backend itself writes them out (its figure-export of
 * the same declaration, whole: none thinned, none rounded), by line id. Asked of the backend apart from the page.
 */
async function everyValue(page: Page): Promise<Map<string, EveryValue>> {
    const draw = await lastDraw<Record<string, unknown>>(page);
    // A Figure of its own each time: the backend takes no older generation of a Figure it has drawn before.
    const figureId = `every-value-${++everyValueAsked}`;
    const asked = await backend!.request({ cmd: 'figure-draw', ...draw, view: null, figureId, generation: 1, requestNumber: 1 }) as { status: string; dataId: string };
    expect(asked.status, 'the backend draws the declaration the page last drew').toBe('picture');
    const exported = await backend!.request({ cmd: 'figure-export', spec: draw.spec, view: null, dataId: asked.dataId, requestNumber: 1 }) as { columns: Array<{ line: string } & EveryValue> };
    await backend!.request({ cmd: 'figure-release', figureId });
    return new Map(exported.columns.map(column => [column.line, { xs: column.xs, values: column.values }]));
}

async function hover(page: Page, at: Point): Promise<Seen> {
    const box = (await page.locator(FIGURE).boundingBox())!;
    await page.mouse.move(box.x + at[0], box.y + at[1]);
    await expect.poll(async () => (await seen(page)).mark !== null, { timeout: 15_000 }).toBe(true);
    await settled(page);
    return seen(page);
}

/** The highest point drawn on lane `lane` (least y), away from `apart` px across of each of `not`. */
async function highest(page: Page, lane = 'overlay', not: number[] = [], apart = 12): Promise<Point> {
    const drawn = (await seen(page)).lanes.find(item => item.id === lane)!;
    const points = drawn.lines.flatMap(line => line.points).filter((point): point is Point => !!point && point[0] >= drawn.frame.left && point[0] <= drawn.frame.left + drawn.frame.width)
        .filter(([x]) => not.every(other => Math.abs(x - other) > apart));
    expect(points.length, 'the Figure drew lines').toBeGreaterThan(0);
    return points.reduce((best, point) => (point[1] < best[1] ? point : best));
}

const BIN_HZ = 16000 / 8192;

test('the spectrum overlay is one Figure on the new path: the old overlay and Δ canvases are not shown, its lines are in the declared order and the roles\' colours', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    test.setTimeout(120_000);
    const stop = await openComparison(page);
    await expect(page.locator('[data-stage-canvas="overlay"]')).toBeHidden();
    await expect(page.locator('[data-stage-canvas="diff"]')).toBeHidden();
    const now = await seen(page);
    // The spec carries every key its lines name, each with the state and the version the answer store gave it (the
    // version of a usable one is its kept values' key, as the backend names them): what the service counts by.
    type Spec = { lanes: Array<{ lines: Array<{ of: { key?: string; median?: string[]; delta?: { compare: string; base: string[] } } }> }>; keys: Array<{ key: string; state: string; version: string }> };
    const { spec } = await lastDraw<{ spec: Spec }>(page);
    const named = new Set(spec.lanes.flatMap(lane => lane.lines.flatMap(line => [line.of.key, ...(line.of.median ?? []), line.of.delta?.compare, ...(line.of.delta?.base ?? [])])).filter((key): key is string => !!key));
    expect([...named].sort()).toEqual(spec.keys.map(entry => entry.key).sort());
    for (const entry of spec.keys) {
        expect(['usable', 'pending', 'stale', 'failed', 'evicted']).toContain(entry.state);
        expect(entry.version, `${entry.key}: a version`).not.toBe('');
        if (entry.state === 'usable') expect(entry.version).toBe(entry.key);
    }
    expect(spec.keys.every(entry => entry.state === 'usable'), 'both recordings scanned: usable').toBe(true);
    // Spec 1: the base (slot 0), then compare 1; no right-hand axis (spec 2): one value axis per lane.
    expect(now.lanes.map(lane => lane.id)).toEqual(['overlay']);
    expect(now.lanes[0].order).toEqual(['base', 'compare1']);
    expect(now.lanes[0].lines.map(line => line.colour)).toEqual(['#3b82f6', '#d4b20f']);
    // R6 on the canvas itself, not only as the Figure says it: drawn again, the base's line is stroked first and the
    // compared one's after it (over it). A painter that strokes in another order than it declares fails here.
    // Only this Figure's canvas is watched, and only its latest painting (a painting starts where the Figure clears
    // its canvas), so another Figure's lines or an earlier painting cannot stand in for this one.
    await page.locator(FIGURE).evaluate(target => {
        const w = window as unknown as { __figureStrokes: string[]; __figurePaintings: number };
        w.__figureStrokes = [];
        w.__figurePaintings = 0;
        const proto = CanvasRenderingContext2D.prototype as unknown as { stroke: (...rest: unknown[]) => void; clearRect: (...rest: unknown[]) => void };
        const stroke = proto.stroke;
        proto.stroke = function(this: CanvasRenderingContext2D, ...args: unknown[]): void {
            if (this.canvas === target && typeof this.strokeStyle === 'string') w.__figureStrokes.push(this.strokeStyle);
            stroke.apply(this, args);
        };
        const clearRect = proto.clearRect;
        proto.clearRect = function(this: CanvasRenderingContext2D, ...args: unknown[]): void {
            if (this.canvas === target && Number(args[0]) === 0 && Number(args[1]) === 0) { w.__figureStrokes = []; w.__figurePaintings += 1; }
            clearRect.apply(this, args);
        };
    });
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: size.width - 60, height: size.height });
    const roleStrokes = async (): Promise<string[]> => (await page.evaluate(() => (window as unknown as { __figureStrokes: string[] }).__figureStrokes)).filter(colour => colour === '#3b82f6' || colour === '#d4b20f');
    await expect.poll(() => page.evaluate(() => (window as unknown as { __figurePaintings: number }).__figurePaintings), { timeout: 15_000, message: 'the overlay\'s Figure must paint again after the page is resized' }).toBeGreaterThanOrEqual(1);
    await expect.poll(async () => !(await seen(page)).waiting, { timeout: 30_000 }).toBe(true);
    await expect.poll(async () => (await roleStrokes()).length, { timeout: 15_000 }).toBe(2);
    expect(await roleStrokes(), 'the lines are stroked in the declared order: the base, then compare 1 over it (R6). Fix: the Figure\'s painter must stroke lane.lines in their order (src/webview/figure/figure.ts)').toEqual(['#3b82f6', '#d4b20f']);
    expect(now.lanes[0].axisNames).toEqual({ x: 'Frequency [Hz]', y: expect.stringMatching(/^Level.*\[dBFS\]$/u) as unknown as string });
    // Where the two differ most is said from the first look on, the Δ not drawn yet (R7).
    const said = 'Rule: the largest Δ is said over the plots from the first look on, the Δ lane drawn or not (docs/display-rules.md R7). Fix: src/webview/screens/deltaHeadline.ts, trackStageMode.ts [data-stage-figure-head]';
    const headline = page.locator('[data-stage-figure-headline]');
    await expect(headline, said).toHaveText(/^largest Δ \(Compare 1 − Base\) 1\.5\d* kHz \+\d+\.\d dB · ▶ 1\.4\d* kHz–1\.5\d* kHz$/u, { timeout: 30_000 });
    const [first, before] = [await headline.textContent(), (await page.locator('[data-stage-figure-head]').boundingBox())!];
    // Δ: a lane under the overlay, sharing the axis across.
    await page.locator('[data-action="stage-diff"]').click();
    await expect.poll(async () => (await seen(page)).lanes.map(lane => lane.id), { timeout: 30_000 }).toEqual(['overlay', 'delta']);
    await expect.poll(async () => !(await seen(page)).waiting, { timeout: 30_000 }).toBe(true);
    const both = await seen(page);
    expect(both.lanes[1].range!.x).toEqual(both.lanes[0].range!.x);
    expect(both.lanes[1].axisNames.y).toBe('Δ = Compare 1 − Base [dB]');
    // The Δ headline: where the difference is largest, the narrow tone, in the readout's form, then the band it stands in.
    await expect(headline, 'the same words with the Δ drawn').toHaveText(first!);
    // It stands in the row of buttons over the plots, where it stood before the Δ was drawn (R7): on no plot.
    const canvasBox = (await page.locator(FIGURE).boundingBox())!;
    const headBox = (await page.locator('[data-stage-figure-head]').boundingBox())!;
    expect(headBox.y + headBox.height, said).toBeLessThanOrEqual(canvasBox.y + 1);
    expect(headBox.y, `${said}. It moves no line when the Δ is drawn`).toBeCloseTo(before.y, 0);
    // The compared recording given another role is named by it: the same answer in other words.
    const compared = page.locator(`[data-stage-legend] details.role-chip[data-file-path^="${files![1].filePath}"]`).first();
    await compared.locator('summary').click();
    await compared.locator('[data-action="track-role-set"][data-slot="2"]').click();
    await expect(headline, `${said}, by the role it has now`).toHaveText(/^largest Δ \(Compare 2 − Base\) 1\.5/u, { timeout: 30_000 });
    expect(await stop(), 'the backend answered every request').toEqual([]);
    // Another step asked for, its answers not in: the picture before stays, and the sentence with what it is of.
    const sentence = page.locator('[data-stage-conclusion]'), of = page.locator('[data-stage-conclusion-of]');
    await expect(of).toContainText('Average spectrum');
    const whole = [await sentence.textContent(), await of.textContent()];
    expect(whole[0]).toMatch(/ higher than /u);
    await page.locator('.track-stage-bar [data-step-hold="node-input"]').click();
    await expect(page.locator('.track-stage-bar')).toHaveAttribute('data-stage', 'node-input');
    expect([await sentence.textContent(), await of.textContent()], 'Rule: the sentence says what its own numbers are of, not what is still being computed (docs/display-rules.md R1). Fix: conclusion.of in paintFigure (compare/trackStageMode.ts), show in screens/compareOverlay.ts').toEqual(whole);
});

test('the largest Δ headline is a button: a press plays the compared recording through the band the figure service says that Δ stands in, again stops, the bottom bar says that band; a Δ over time has no button', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const fix = 'Rule: docs/display-rules.md R1 (最大 Δ の見出しを押すと、その山の帯で比較の録音が鳴る). Fix: python-backend/figures/headline.py peak_band, src/webview/figure/figure.ts headlineBand, src/webview/runtime/compare/trackStageMode.ts listenToDelta, src/webview/runtime/tracks/pressedPlay.ts lineThrough.';
    // (Each track with a sound to play: a WAV of no samples stands for the recording's own, which is never played here.)
    const stop = await openComparison(page, `data:audio/wav;base64,${Buffer.concat([Buffer.from('RIFF'), Buffer.from([36, 0, 0, 0]), Buffer.from('WAVEfmt '), Buffer.from([16, 0, 0, 0, 1, 0, 1, 0, 0x80, 0x3e, 0, 0, 0, 0x7d, 0, 0, 2, 0, 16, 0]), Buffer.from('data'), Buffer.from([0, 0, 0, 0])]).toString('base64')}`);
    await page.locator('[data-action="stage-diff"]').click();
    const button = page.locator('[data-action="stage-delta-listen"]');
    await expect(page.locator('[data-stage-figure-headline]'), fix).toHaveText(/ · ▶ 1\.4\d* kHz–1\.5\d* kHz$/u, { timeout: 30_000 });
    await expect(button).toHaveAttribute('aria-disabled', 'false');
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(button).toHaveAttribute('data-hint', /compared recording from its start through this band/u);
    // The band is the backend's own (figures/headline.py), not the page's: the same declaration asked of it apart from the page.
    // (The last draw that declares the Δ lane: another Figure of the page may have asked for a picture since. Asked
    // again until the backend draws it: a draw posted a moment ago may be of answers it is still taking.)
    type Own = { status: string; dataId: string; headlines: Array<{ line: string; x: number; value: number; band?: { low: number; high: number } }> };
    let own = {} as Own, exported = {} as { columns: Array<{ line: string } & EveryValue> };
    await expect(async () => {
        const draw = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; command?: string; payload?: { spec: { lanes: Array<{ id: string }> }; [field: string]: unknown } }> }).__uiSmokePostedMessages
            .filter(message => message.type === 'figure-request' && message.command === 'figure-draw' && message.payload?.spec.lanes.some(lane => lane.id === 'delta')).at(-1)!.payload!);
        const figureId = `delta-band-${++everyValueAsked}`;
        own = await backend!.request({ cmd: 'figure-draw', ...draw, figureId, generation: 1, requestNumber: 1 }) as Own;
        if (own.status === 'picture') exported = await backend!.request({ cmd: 'figure-export', spec: draw.spec, view: draw.view ?? null, dataId: own.dataId, requestNumber: 1 }) as typeof exported;
        await backend!.request({ cmd: 'figure-release', figureId });
        expect(own.status).toBe('picture');
        expect(own.headlines[0]?.band, 'the Δ\'s headline carries its band').toBeTruthy();
    }).toPass({ timeout: 30_000 });
    const band = own.headlines[0].band!;
    expect(band.low, 'the band holds its peak').toBeLessThan(own.headlines[0].x);
    expect(band.high).toBeGreaterThan(own.headlines[0].x);
    // Every bin inside the band keeps half the peak's height (and 3 dB), the bin past each end does not: of every value, as the backend writes them out.
    const delta = exported.columns.find(column => column.line === own.headlines[0].line)!;
    const least = Math.max(Math.abs(own.headlines[0].value) / 2, 3);
    const inside = delta.xs.map((x, at) => at).filter(at => delta.xs[at] > band.low && delta.xs[at] < band.high);
    expect(inside.length).toBeGreaterThan(0);
    for (const at of inside) expect(delta.values[at]! * Math.sign(own.headlines[0].value), `the bin at ${delta.xs[at]} Hz is in the band`).toBeGreaterThanOrEqual(least);
    for (const at of [inside[0] - 1, inside.at(-1)! + 1]) expect((delta.values[at] ?? 0) * Math.sign(own.headlines[0].value) >= least, `the bin at ${delta.xs[at]} Hz is past the band`).toBe(false);

    // A press: the band is the one ▶ plays through, and the compared recording is asked of the backend through it.
    type Ask = { type: string; requestId: string; filePath: string; startNorm: number; endNorm: number; lowHz: number; highHz: number };
    const asks = (): Promise<Ask[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Ask[] }).__uiSmokePostedMessages.filter(message => message.type === 'request-band-audio'));
    // (This page's play() is a stand-in that plays nothing (buildHtml.ts): here an element counts as playing from its
    // play() to its pause(), which is what the page asks a browser's element.)
    await page.evaluate(() => {
        const playing = new WeakSet<HTMLMediaElement>();
        HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) { playing.add(this); return Promise.resolve(); };
        HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) { playing.delete(this); };
        Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get(this: HTMLMediaElement) { return !playing.has(this); } });
    });
    await button.click();
    await expect.poll(async () => (await asks()).length, { message: fix }).toBe(1);
    const [ask] = await asks();
    expect([ask.filePath, ask.lowHz, ask.highHz], fix).toEqual([files![1].filePath, band.low, band.high]);
    // The line says the same difference as a sentence, and what it is of (R1).
    const line = page.locator('[data-stage-conclusion]');
    await expect(line, 'Fix: src/webview/runtime/compare/conclusionLine.ts').toHaveText(/^Largest Δ at 1\.5\d* kHz: compare\.wav is \d+\.\d dB higher than base\.wav$/u);
    const amount = /\+(\d+\.\d dB)/u.exec((await page.locator('[data-stage-figure-headline]').textContent())!)![1];
    await expect(line, 'the number is the headline\'s own').toContainText(` ${amount} `);
    await expect(page.locator('[data-stage-conclusion-of]')).toHaveText(/^Not calibrated: a different recording gain shows as a difference too\. One point of: Average spectrum( \d+)?, within the 0 Hz–8 kHz shown\.$/u);
    // Exported from the button beside it, the folder's first page says the same (#1131).
    await page.locator('[data-action="stage-conclusion-report"]').click();
    const folder = (): Promise<Array<{ name: string; text?: string }> | undefined> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; files?: Array<{ name: string; text?: string }> }> }).__uiSmokePostedMessages.find(message => message.type === 'save-report-folder')?.files);
    await expect.poll(async () => (await folder())?.[0].name, { timeout: 30_000 }).toBe('0-result.html');
    const heading = /<h1>(.*)<\/h1>/u.exec((await folder())![0].text!)![1];
    expect(heading.replace(/<[^>]*>/gu, ''), 'Fix: src/webview/runtime/compare/reportPage.ts').toBe(await line.textContent());
    expect([...heading.matchAll(/<b style="border-color:(#\w+)">([^<]*)</gu)].map(([, color, name]) => [name, color]), 'each name has its line\'s colour. Fix: words() in src/webview/runtime/compare/conclusionLine.ts')
        .toEqual([['compare.wav', ROLE_COLORS[1]], ['base.wav', ROLE_COLORS[0]]]);
    // The bottom bar says the band ▶ now plays through, as on every arrangement (R1).
    const chip = page.locator('[data-bc-band-said]');
    await expect(chip, fix).toHaveText(/^1\.\d+–1\.\d+ kHz…?$/u);
    // The sound is wandas' own (the backend's band-audio of that stretch and band); once it plays, the button is pressed.
    const made = await backend!.request({ cmd: 'band-audio', filePath: ask.filePath, startNorm: ask.startNorm, endNorm: ask.endNorm, lowHz: ask.lowHz, highHz: ask.highHz });
    await page.evaluate(message => window.postMessage(message, '*'), { ...made, type: 'band-audio-result', requestId: ask.requestId });
    await expect(button, fix).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
    await expect(page.locator('[data-stage-legend] [data-action="compare-play"][aria-pressed="true"]')).toHaveCount(1);
    // Everything but the band: the compared recording goes on with it, the Δ and its band are as they were, and the headline's button is no longer of what sounds; pressed, it asks for the band alone.
    const said = [await line.textContent(), await page.locator('[data-stage-figure-headline]').textContent()];
    await page.locator('[data-action="play-band-without"]').click();
    await expect.poll(async () => (await asks()).length, { message: fix }).toBe(2);
    const less = (await asks())[1] as Ask & { without?: boolean };
    expect([less.filePath, less.lowHz, less.highHz, less.without]).toEqual([ask.filePath, band.low, band.high, true]);
    const rest = await backend!.request({ cmd: 'band-audio', filePath: less.filePath, startNorm: less.startNorm, endNorm: less.endNorm, lowHz: less.lowHz, highHz: less.highHz, without: true });
    await page.evaluate(message => window.postMessage(message, '*'), { ...rest, type: 'band-audio-result', requestId: less.requestId });
    await expect(button, 'Rule: docs/display-rules.md R1. Fix: listeningTo in src/webview/runtime/compare/trackStageMode.ts').toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-stage-legend] [data-action="compare-play"][aria-pressed="true"]')).toHaveCount(1);
    expect([await line.textContent(), await page.locator('[data-stage-figure-headline]').textContent()], 'Rule: only what is heard changes, the comparison\'s numbers stay (docs/display-rules.md R1)').toEqual(said);
    await button.click();
    await expect.poll(async () => (await asks()).length, { message: fix }).toBe(3);
    const alone = (await asks())[2] as Ask & { without?: boolean };
    expect([alone.lowHz, alone.highHz, alone.without], 'Fix: lineThrough in src/webview/runtime/tracks/pressedPlay.ts').toEqual([band.low, band.high, undefined]);
    await page.evaluate(message => window.postMessage(message, '*'), { ...made, type: 'band-audio-result', requestId: alone.requestId });
    await expect(button, fix).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
    // Again: it stops; the band stays until its × gives the whole sound back.
    await button.click();
    await expect(button, fix).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('[data-stage-legend] [data-action="compare-play"][aria-pressed="true"]')).toHaveCount(0);
    await expect(chip).toBeVisible();
    expect((await asks()).length, 'stopping asks for nothing').toBe(3);
    // Without a mouse: Shift+Tab from the comparison's controls reaches it, the footer says what it does, Space plays the band, Enter stops it.
    await page.locator('[data-action="stage-diff"]').focus();
    await expect(async () => { await page.keyboard.press('Shift+Tab'); await expect(button).toBeFocused({ timeout: 50 }); }).toPass({ intervals: [0], timeout: 10_000 });
    await expect(page.locator('#hint-footer'), 'Fix: attachFocusHint for the headline (comparisonRuntime.ts)').toHaveText(/compared recording from its start through this band/u);
    await page.keyboard.press('Space');
    await expect(button, fix).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
    await page.keyboard.press('Enter');
    await expect(button, fix).toHaveAttribute('aria-pressed', 'false');
    await page.locator('[data-action="play-band-clear"]').click();
    await expect(chip).toBeHidden();
    // The base through the same band, from its own button: to hear the two one after the other.
    const base = page.locator('[data-action="stage-delta-listen-base"]');
    await button.focus();
    await page.keyboard.press('Tab');
    await expect(base).toBeFocused();
    await expect(page.locator('#hint-footer'), 'Rule: the footer says what the button in focus does. Fix: attachFocusHint for the base\'s button (comparisonRuntime.ts)').toHaveText(/base recording from its start through the same band/u);
    await base.click();
    await expect.poll(async () => (await asks()).length, { message: fix }).toBe(4);
    const second = (await asks())[3];
    expect([second.filePath, second.lowHz, second.highHz], fix).toEqual([files![0].filePath, band.low, band.high]);
    const madeOfBase = await backend!.request({ cmd: 'band-audio', filePath: second.filePath, startNorm: second.startNorm, endNorm: second.endNorm, lowHz: second.lowHz, highHz: second.highHz });
    await page.evaluate(message => window.postMessage(message, '*'), { ...madeOfBase, type: 'band-audio-result', requestId: second.requestId });
    await expect(base, fix).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await base.click();
    await expect(base, fix).toHaveAttribute('aria-pressed', 'false');
    await page.locator('[data-action="play-band-clear"]').click();
    await expect(chip).toBeHidden();

    // A Δ over time (the input's samples): its headline names a time, no band, and is no button to press; no sentence is made of it.
    await page.locator('.track-stage-bar [data-step-hold="node-input"]').click();
    await expect(page.locator('[data-stage-figure-headline]')).toHaveText(/^largest Δ .* s .*$/u, { timeout: 30_000 });
    await expect(page.locator('[data-stage-figure-headline]')).toBeVisible();
    await expect(page.locator('[data-stage-figure-headline]')).not.toHaveText(/▶/u);
    await expect(line).toHaveText('');
    await expect(base).toBeHidden();
    await expect(button, fix).toHaveAttribute('aria-disabled', 'true');
    await expect(button).toHaveAttribute('data-hint', /not over frequency/u);
    // (Pressed all the same, as a pointer can: Playwright itself waits for a button not marked disabled.)
    await button.click({ force: true });
    await expect(page.locator('#hint-footer'), 'the press says why nothing plays').toHaveText(/not over frequency/u);
    await expect(chip).toBeHidden();
    expect((await asks()).length, 'no band: nothing more is asked').toBe(4);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('the largest Δ is always heard from the recording\'s start, wherever a sound was last stopped: by mouse, Enter and Space alike; the ordinary ▶ still goes on from there', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const fix = 'Rule: docs/display-rules.md R1 (最大 Δ の見出しは、いつも録音の始めから). Fix: listenToDelta in src/webview/runtime/compare/trackStageMode.ts, listenFromStart in playbackController.ts.';
    const stop = await openComparison(page, `data:audio/wav;base64,${Buffer.concat([Buffer.from('RIFF'), Buffer.from([36, 0, 0, 0]), Buffer.from('WAVEfmt '), Buffer.from([16, 0, 0, 0, 1, 0, 1, 0, 0x80, 0x3e, 0, 0, 0, 0x7d, 0, 0, 2, 0, 16, 0]), Buffer.from('data'), Buffer.from([0, 0, 0, 0])]).toString('base64')}`);
    // (An element counts as playing from its play() to its pause(); its time is the test's, so a stop falls where the test says.)
    await page.evaluate(() => {
        const playing = new WeakSet<HTMLMediaElement>(), times = new WeakMap<HTMLMediaElement, number>();
        HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) { playing.add(this); return Promise.resolve(); };
        HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) { playing.delete(this); };
        Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get(this: HTMLMediaElement) { return !playing.has(this); } });
        Object.defineProperty(HTMLMediaElement.prototype, 'currentTime', { configurable: true, get(this: HTMLMediaElement) { return times.get(this) ?? 0; }, set(this: HTMLMediaElement, value: number) { times.set(this, value); } });
    });
    const sound = page.locator('#track-audio-1');
    const time = (): Promise<number> => sound.evaluate(audio => (audio as HTMLAudioElement).currentTime);
    await page.locator('[data-action="stage-diff"]').click();
    const button = page.locator('[data-action="stage-delta-listen"]');
    await expect(button).toHaveAttribute('aria-disabled', 'false', { timeout: 30_000 });
    // The compared recording listened to by its ordinary ▶ and stopped near its end.
    const play = page.locator(`[data-stage-legend] [data-action="compare-play"][data-path="${files![1].filePath}"]`);
    await play.click();
    await expect(play).toHaveText('■');
    await sound.evaluate(audio => { (audio as HTMLAudioElement).currentTime = 1.8; });
    await play.click();
    await expect(play).toHaveText('▶');
    type Ask = { type: string; requestId: string; filePath: string; startNorm: number; endNorm: number; lowHz: number; highHz: number };
    const asks = (): Promise<Ask[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Ask[] }).__uiSmokePostedMessages.filter(message => message.type === 'request-band-audio'));
    let answered = 0;
    const answer = async (): Promise<Ask> => {
        await expect.poll(async () => (await asks()).length, { message: fix }).toBe(answered + 1);
        const ask = (await asks())[answered++];
        const made = await backend!.request({ cmd: 'band-audio', filePath: ask.filePath, startNorm: ask.startNorm, endNorm: ask.endNorm, lowHz: ask.lowHz, highHz: ask.highHz });
        await page.evaluate(message => window.postMessage(message, '*'), { ...made, type: 'band-audio-result', requestId: ask.requestId });
        return ask;
    };
    const heardFromStart = async (how: string): Promise<void> => {
        await expect(button, `${how}. ${fix}`).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
        expect(await time(), `${how}: from the start. ${fix}`).toBe(0);
        // Stopped by the same press again, near the end.
        await sound.evaluate(audio => { (audio as HTMLAudioElement).currentTime = 1.8; });
    };
    await button.click();
    const first = await answer();
    expect([first.filePath, first.startNorm, first.endNorm], fix).toEqual([files![1].filePath, 0, 1]);
    await heardFromStart('a click');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    for (const key of ['Enter', 'Space']) {
        await button.focus();
        await page.keyboard.press(key);
        await heardFromStart(key);
        await page.keyboard.press(key);
        await expect(button, `${key} again stops it`).toHaveAttribute('aria-pressed', 'false');
    }
    expect((await asks()).length, 'the same stretch is made once').toBe(1);
    // The ordinary ▶ goes on from where the sound was stopped, through the band.
    await expect.poll(() => sound.evaluate(audio => (audio as HTMLAudioElement).paused), { message: 'the stop has faded out' }).toBe(true);
    await play.click();
    const resumed = await answer();
    expect(Math.abs(resumed.startNorm - 0.9), 'the ordinary ▶ goes on from where it was stopped').toBeLessThan(0.01);
    await expect(play).toHaveText('■', { timeout: 15_000 });
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('a narrow tone is drawn at its full level on the thinned whole spectrum, and zoomed onto it the window is drawn from every one of its own bins (R2, R3)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await openComparison(page);
    // On a log frequency axis (R18), where six notches bring the window down onto the 1.5 kHz tone.
    await page.locator('#toolbar [data-action="frequency-scale"]').click();
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.lanes[0].xLog; }, { timeout: 30_000 }).toBe(true);
    const whole = await seen(page);
    const frame = whole.lanes[0].frame;
    const drawnPoints = Math.max(...whole.lanes[0].lines.map(line => line.points.filter(Boolean).length));
    expect(drawnPoints, 'the whole spectrum is thinned to the plot\'s width, far fewer points than its 4096 bins').toBeLessThanOrEqual(Math.min(2048, Math.ceil(frame.width) * 3));
    const loudAt = await highest(page);
    const loud = (await hover(page, loudAt)).mark!;
    expect(Math.abs(loud.x - 3000)).toBeLessThan(10);
    const narrowAt = await highest(page, 'overlay', [loudAt[0]]);
    const narrow = (await hover(page, narrowAt)).mark!;
    expect(Math.abs(narrow.x - 1500)).toBeLessThan(10);
    expect(loud.value - narrow.value, 'the narrow tone keeps its level when thinned: 34 dB under the loud one').toBeLessThan(36);
    // The whole spectrum's drawn points placed on the frequency axis, to count how many of them a window held.
    const across = (x: number, range: [number, number], left: number, width: number): number => (whole.lanes[0].xLog
        ? range[0] * (range[1] / range[0]) ** ((x - left) / width)
        : range[0] + (range[1] - range[0]) * ((x - left) / width));
    const wholeX = whole.lanes[0].range!.x;
    const wholeIn = (low: number, high: number): number => Math.max(...whole.lanes[0].lines.map(line => line.points.filter((point): point is Point => !!point && across(point[0], wholeX, frame.left, frame.width) >= low && across(point[0], wholeX, frame.left, frame.width) <= high).length));
    /** Ctrl+wheel about the narrow tone, `notches` times, until the Figure has drawn the new range. */
    const zoomOnto = async (notches: number): Promise<Seen> => {
        const box = (await page.locator(FIGURE).boundingBox())!;
        const at = await highest(page, 'overlay', [loudAt[0]]);
        await page.mouse.move(box.x + at[0], box.y + at[1]);
        await page.keyboard.down('Control');
        for (let notch = 0; notch < notches; notch++) { await page.mouse.wheel(0, -240); await settled(page); }
        await page.keyboard.up('Control');
        await page.mouse.move(1, 1);
        await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.lanes[0].range!.x[1] < 3000; }, { timeout: 30_000 }).toBe(true);
        return seen(page);
    };
    // (Each picture in its own frame: the plot can gain a few pixels of height while the page comes to rest.)
    const inWindow = (now: Seen): Point[] => now.lanes[0].lines.find(line => line.id === 'compare1')!.points.filter((point): point is Point => !!point && point[0] >= now.lanes[0].frame.left - 0.5 && point[0] <= now.lanes[0].frame.left + now.lanes[0].frame.width + 0.5);
    // Zoomed onto the tone: the window is drawn again from its own bins (R3), not the thinned line stretched: many more
    // points than the whole spectrum held there, and the tone at the level the whole spectrum drew it.
    const zoomed = await zoomOnto(6);
    const [low, high] = zoomed.lanes[0].range!.x;
    expect(inWindow(zoomed).length, 'more points than the thinned whole spectrum held in the window').toBeGreaterThan(2 * wholeIn(low, high));
    // No peak or dip lost (R2 at every zoom: each column of a pixel keeps its lowest and highest bin): every bin of the window,
    // as the figure service exports it unthinned, lies inside the drawn envelope of its own column.
    const lane = zoomed.lanes[0];
    const draw = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; command?: string; payload?: Record<string, unknown> }> }).__uiSmokePostedMessages
        .filter(message => message.type === 'figure-request' && message.command === 'figure-draw' && (message.payload as { spec: { lanes: Array<{ id: string }> } }).spec.lanes.some(lane => lane.id === 'overlay')).at(-1)!.payload!);
    const asked = await backend!.request({ cmd: 'figure-draw', ...draw, figureId: 'r3-check', generation: 1, requestNumber: 1 }) as { dataId: string };
    const exported = await backend!.request({ cmd: 'figure-export', spec: draw.spec, view: draw.view, dataId: asked.dataId, requestNumber: 1 }) as { columns: Array<{ line: string; xs: number[]; values: Array<number | null> }> };
    await backend!.request({ cmd: 'figure-release', figureId: 'r3-check' });
    const every = exported.columns.find(column => column.line === 'compare1')!;
    const [bottom, topY] = lane.range!.y;
    const pxOf = (x: number): number => lane.frame.left + Math.log(x / low) / Math.log(high / low) * lane.frame.width;
    const pyOf = (value: number): number => lane.frame.top + (1 - (value - bottom) / (topY - bottom)) * lane.frame.height;
    const drawnCompare = inWindow(zoomed);
    let held = 0;
    every.xs.forEach((x, at) => {
        const value = every.values[at];
        // Inside the window and the value axis, and not silence (the line is cut there).
        if (value === null || x < low || x > high || value > topY || value < bottom || value <= -250) return;
        const column = drawnCompare.filter(([px]) => Math.abs(px - pxOf(x)) <= 2.5);
        const y = pyOf(value);
        expect(column.some(([, py]) => py <= y + 0.5) && column.some(([, py]) => py >= y - 0.5), `the bin at ${x} Hz (${value} dB) is inside the drawn envelope of its column`).toBe(true);
        held += 1;
    });
    expect(held, 'bins of the window checked').toBeGreaterThan(100);
    const top = (await hover(page, await highest(page))).mark!;
    expect(Math.abs(top.x - 1500)).toBeLessThan(5);
    expect(Math.abs(top.value - narrow.value), 'zoomed, the tone at the level the whole spectrum drew it').toBeLessThanOrEqual(0.15);
    // Zoomed in until the window holds fewer bins than the plot has columns of two pixels:
    // every bin of it is drawn, a bin apart.
    const deep = await zoomOnto(8);
    const [deepLow, deepHigh] = deep.lanes[0].range!.x;
    const points = inWindow(deep).sort((a, b) => a[0] - b[0]);
    const bins = (deepHigh - deepLow) / BIN_HZ;
    expect(bins, 'the window holds fewer bins than the plot has two-pixel columns').toBeLessThan(frame.width / 2);
    expect(Math.abs(points.length - bins) / bins, `${points.length} points drawn for the ${Math.round(bins)} bins of ${deepLow}–${deepHigh} Hz`).toBeLessThan(0.05);
    const gaps = points.slice(1).map((point, at) => across(point[0], [deepLow, deepHigh], frame.left, frame.width) - across(points[at][0], [deepLow, deepHigh], frame.left, frame.width)).sort((a, b) => a - b);
    expect(Math.abs(gaps[Math.floor(gaps.length / 2)] - BIN_HZ) / BIN_HZ, 'points a bin apart').toBeLessThan(0.03);
    // The Δ under it, on the same window: its highest point is the narrow tone's difference, the only one, and every
    // bin of the window is drawn, a bin apart (the Δ of every bin, 1 層目).
    await page.locator('[data-action="stage-diff"]').click();
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.lanes.map(item => item.id).join(); }, { timeout: 30_000 }).toBe('overlay,delta');
    const withDelta = await seen(page);
    const deltaFrame = withDelta.lanes[1].frame;
    const deltaIn = (now: Seen): Point[] => now.lanes[1].lines[0].points.filter((point): point is Point => !!point && point[0] >= deltaFrame.left - 0.5 && point[0] <= deltaFrame.left + deltaFrame.width + 0.5).sort((one, two) => one[0] - two[0]);
    const zoomedDelta = (await hover(page, await highest(page, 'delta'))).mark!;
    expect(zoomedDelta.lane).toBe('delta');
    expect(Math.abs(zoomedDelta.x - 1500), 'zoomed, the Δ\'s highest point is the narrow tone').toBeLessThan(5);
    expect(zoomedDelta.value, 'its difference, far above the rest').toBeGreaterThan(20);
    const deltaPoints = deltaIn(withDelta);
    const [dLow, dHigh] = withDelta.lanes[1].range!.x;
    const deltaBins = (dHigh - dLow) / BIN_HZ;
    expect(Math.abs(deltaPoints.length - deltaBins) / deltaBins, `${deltaPoints.length} Δ points for the ${Math.round(deltaBins)} bins of the window`).toBeLessThan(0.05);
    const deltaGaps = deltaPoints.slice(1).map((point, at) => across(point[0], [dLow, dHigh], deltaFrame.left, deltaFrame.width) - across(deltaPoints[at][0], [dLow, dHigh], deltaFrame.left, deltaFrame.width)).sort((one, two) => one - two);
    expect(Math.abs(deltaGaps[Math.floor(deltaGaps.length / 2)] - BIN_HZ) / BIN_HZ, 'Δ points a bin apart').toBeLessThan(0.03);
    // Back to the whole spectrum: the Δ is thinned, and the narrow difference keeps its height (R2).
    const figureBox = (await page.locator(FIGURE).boundingBox())!;
    await page.mouse.move(figureBox.x + deltaFrame.left + deltaFrame.width / 2, figureBox.y + deltaFrame.top + deltaFrame.height / 2);
    await page.keyboard.press('r');
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.lanes[1].range!.x[1] > 3000; }, { timeout: 30_000 }).toBe(true);
    const wholeDelta = (await hover(page, await highest(page, 'delta'))).mark!;
    expect(Math.abs(wholeDelta.x - 1500), 'thinned, the Δ\'s highest point is still the narrow tone').toBeLessThan(10);
    expect(Math.abs(wholeDelta.value - zoomedDelta.value), 'thinned, the Δ keeps the narrow difference at its full height').toBeLessThanOrEqual(0.15);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('a hover reads a real bin at its exact value, the mark on it, and the arrow keys step one bin per key (R7)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await openComparison(page);
    const loudAt = await highest(page);
    const first = await hover(page, loudAt);
    const mark = first.mark!;
    expect(Math.abs(mark.x - 3000), 'the loud tone is read').toBeLessThan(10);
    // The readout writes the point read: its line's name, where, and the level in the axis's reference.
    expect(first.readout).toMatch(/ \/ 3(\.0+)? kHz \/ −?\d+\.\d dBFS$/u);
    await expect(page.locator('.track-stage-controls [data-figure-readout]')).toHaveText(first.readout);
    // The mark is at the point read, within a pixel of where the line through it is drawn.
    const drawn = first.lanes[0].lines.find(line => line.id === mark.line)!.points.filter((point): point is Point => !!point);
    expect(Math.min(...drawn.map(([x, y]) => Math.hypot(x - mark.px, y - mark.py))), 'the mark is on its line').toBeLessThan(1.5);
    const visited: Array<{ x: number; value: number; line: string; index: number }> = [{ x: mark.x, value: mark.value, line: mark.line, index: mark.index }];
    for (const key of [...Array<string>(12).fill('ArrowRight'), ...Array<string>(4).fill('ArrowLeft')]) {
        const from = visited[visited.length - 1];
        await page.keyboard.press(key);
        await expect.poll(async () => (await seen(page)).mark?.x, { timeout: 15_000 }).not.toBe(from.x);
        const next = (await seen(page)).mark!;
        expect(Math.abs(Math.abs(next.x - from.x) - BIN_HZ), `${key} from ${from.x} Hz to ${next.x} Hz`).toBeLessThan(1e-6);
        expect(next.index - from.index).toBe(key === 'ArrowRight' ? 1 : -1);
        visited.push({ x: next.x, value: next.value, line: next.line, index: next.index });
    }
    // Each value read is exactly the backend's own bin of the line read (every value of it, as the backend writes it
    // out), at the place read, never a drawn point's or another line's.
    expect(new Set(visited.map(item => item.line)).size, 'the keys step along the one line read').toBe(1);
    const answer = (await everyValue(page)).get(visited[0].line)!;
    for (const item of visited) {
        const index = answer.xs.findIndex(x => x === item.x);
        expect(index, `${item.x} Hz is a bin of the line read`).toBeGreaterThanOrEqual(0);
        expect(item.value, `${item.x} Hz reads the line's own bin there, exactly`).toBe(answer.values[index]);
    }
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('each line of the overlay has its recording\'s name beside it, which a pointer over the figure does not move (R6)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    const stop = await openComparison(page);
    await settled(page);
    const before = await seen(page);
    const names = files!.map(file => file.filePath.split('/').at(-1)!);
    expect(before.names.map(name => name.text).sort()).toEqual([`0 ${names[0]}`, `1 ${names[1]}`]);
    const { frame } = before.lanes[0];
    for (const name of before.names) {
        expect(name.left).toBeGreaterThanOrEqual(frame.left);
        expect(name.left + name.width).toBeLessThanOrEqual(frame.left + frame.width);
    }
    const over = await hover(page, await highest(page));
    expect(over.names).toEqual(before.names);
    expect(await stop()).toEqual([]);
});

test('a pointer moving over the overlay draws the marks again, not its lines: the lines are kept as drawn (a dense signal took 100 ms and more to stroke again)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await openComparison(page);
    const loudAt = await highest(page);
    const box = (await page.locator(FIGURE).boundingBox())!;
    /** The pointer at `at`, once the mark read there is drawn. */
    const readAt = async (at: Point, before: number | null): Promise<{ px: number; line: string }> => {
        await page.mouse.move(box.x + at[0], box.y + at[1]);
        await expect.poll(async () => (await seen(page)).mark?.px ?? null, { timeout: 15_000 }).not.toBe(before);
        await settled(page);
        const mark = (await seen(page)).mark!;
        return { px: mark.px, line: mark.line };
    };
    // Two places on the overlay, each read once: the first read of a line paints the lanes with that line on top,
    // and keeps them (figure.ts keepLayer).
    const there: Point = [loudAt[0] + 40, loudAt[1]];
    const one = await readAt(loudAt, null);
    const other = await readAt(there, one.px);
    expect(other.px, 'the two places read two points').not.toBe(one.px);
    await page.locator(FIGURE).evaluate(target => {
        const w = window as unknown as { __lineStrokes: string[]; __otherStrokes: number };
        w.__lineStrokes = [];
        w.__otherStrokes = 0;
        const proto = CanvasRenderingContext2D.prototype as unknown as { stroke: (...rest: unknown[]) => void };
        const stroke = proto.stroke;
        proto.stroke = function(this: CanvasRenderingContext2D, ...args: unknown[]): void {
            if (this.canvas === target) {
                // (The cross read is dashed, in the colour of the line read: a line is stroked solid.)
                if ((this.strokeStyle === '#3b82f6' || this.strokeStyle === '#d4b20f') && !this.getLineDash().length) w.__lineStrokes.push(String(this.strokeStyle));
                else w.__otherStrokes += 1;
            }
            stroke.apply(this, args);
        };
    });
    // Back and forth: each move reads the other point again and draws its mark there.
    let last = other.px;
    for (let move = 0; move < 4; move += 1) last = (await readAt(move % 2 ? there : loudAt, last)).px;
    const strokes = await page.evaluate(() => { const w = window as unknown as { __lineStrokes: string[]; __otherStrokes: number }; return { __lineStrokes: w.__lineStrokes, __otherStrokes: w.__otherStrokes }; });
    expect(strokes.__otherStrokes, 'each move draws the mark again').toBeGreaterThan(0);
    expect(strokes.__lineStrokes, 'a move draws no line again: the lanes are copied as they were painted. Fix: the Figure\'s paint must keep its lanes (src/webview/figure/figure.ts layerKeyOf / keepLayer) and draw only the marks over them').toEqual([]);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('a range typed in the axis\'s popover is the confirmed range today\'s rule makes, taken by the figure service as given (R9)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    test.setTimeout(120_000);
    const stop = await openComparison(page);
    const now = await seen(page);
    const frame = now.lanes[0].frame;
    const box = (await page.locator(FIGURE).boundingBox())!;
    // A double click on the axis across (under the plot) opens its range.
    await page.mouse.dblclick(box.x + frame.left + frame.width / 2, box.y + frame.top + frame.height + 8);
    const popover = page.locator('[id$="range-popover"]:visible');
    await expect(popover).toHaveCount(1);
    const fields = popover.locator('input[id$="-min"], input[id$="-max"]');
    await fields.nth(0).fill('123.456789');
    await fields.nth(1).fill('4000');
    await popover.locator('button[id$="-apply"]').click();
    await expect.poll(async () => { const after = await seen(page); return after.waiting ? null : after.lanes[0].range!.x; }, { timeout: 30_000 }).toEqual([123.457, 4000]);
    // The draw asked for exactly those ends: layer 2 does not round them again. (Of the draws with ends: the headline's
    // own draw, asked before the range was typed, may be posted after it on a slow machine.)
    const asked = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; command?: string; payload?: { view?: { x?: Array<number | null> } } }> }).__uiSmokePostedMessages
        .filter(message => message.type === 'figure-request' && message.command === 'figure-draw').map(message => message.payload?.view?.x).filter(x => x?.some(end => end !== null)).at(-1));
    expect(asked).toEqual([123.457, 4000]);
    // Opened again, the fields write the confirmed ends as they are.
    await page.mouse.dblclick(box.x + frame.left + frame.width / 2, box.y + frame.top + frame.height + 8);
    await expect(popover.locator('input[id$="-min"]')).toHaveValue('123.457');
    await expect(popover.locator('input[id$="-max"]')).toHaveValue('4000');
    await page.keyboard.press('Escape');
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('a level range typed wider than the automatic one is taken as typed: the value axis has no end of its own', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    test.setTimeout(120_000);
    const stop = await openComparison(page);
    const now = await seen(page);
    const frame = now.lanes[0].frame;
    const auto = now.lanes[0].range!.y;
    const box = (await page.locator(FIGURE).boundingBox())!;
    // A double click on the value axis (left of the plot) opens its range; 40 dB more at each end is typed.
    await page.mouse.dblclick(box.x + frame.left - 12, box.y + frame.top + frame.height / 2);
    const popover = page.locator('[id$="range-popover"]:visible');
    await expect(popover).toHaveCount(1);
    const wide = [Math.floor(auto[0]) - 40, Math.ceil(auto[1]) + 40];
    await popover.locator('input[id$="-min"]').fill(String(wide[0]));
    await popover.locator('input[id$="-max"]').fill(String(wide[1]));
    await popover.locator('button[id$="-apply"]').click();
    await expect.poll(async () => { const after = await seen(page); return after.waiting ? null : after.lanes[0].range!.y; }, { timeout: 30_000 }).toEqual(wide);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('a new picture drawn while a range field is open leaves the field the user is in: what is typed next goes to that field (R9)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    test.setTimeout(120_000);
    const stop = await openComparison(page);
    const now = await seen(page);
    const { frame } = now.lanes[0];
    const auto = now.lanes[0].range!.y;
    const wide = [Math.floor(auto[0]) - 40, Math.ceil(auto[1])];
    const box = (await page.locator(FIGURE).boundingBox())!;
    await page.mouse.dblclick(box.x + frame.left - 12, box.y + frame.top + frame.height / 2);
    const popover = page.locator('[id$="range-popover"]:visible');
    const min = popover.locator('input[id$="-min"]'), max = popover.locator('input[id$="-max"]');
    const shownMax = await max.inputValue();
    await min.click({ clickCount: 3 });
    // The page made narrower: a new picture is drawn between the press in the field and the first key.
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: size.width - 60, height: size.height });
    await expect.poll(async () => { const after = await seen(page); return !after.waiting && after.lanes[0].frame.width < frame.width; }, { timeout: 30_000 }).toBe(true);
    await expect(min).toBeFocused();
    await page.keyboard.type(String(wide[0]));
    await expect(min).toHaveValue(String(wide[0]));
    await expect(max).toHaveValue(shownMax);
    await popover.locator('button[id$="-apply"]').click();
    await expect.poll(async () => { const after = await seen(page); return after.waiting ? null : after.lanes[0].range!.y[0]; }, { timeout: 30_000 }).toBe(wide[0]);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('a double click on the overlay resets its zoom only: its first press acts on nothing, and the zoom is undone (R13)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    test.setTimeout(120_000);
    const stop = await openComparison(page);
    const whole = (await seen(page)).lanes[0].range!;
    const frame = (await seen(page)).lanes[0].frame;
    const box = (await page.locator(FIGURE).boundingBox())!;
    // A box dragged over the middle: a zoom into it.
    await page.mouse.move(box.x + frame.left + frame.width * 0.3, box.y + frame.top + frame.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + frame.left + frame.width * 0.7, box.y + frame.top + frame.height * 0.7, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.lanes[0].range!.x[0] > whole.x[0]; }, { timeout: 30_000 }).toBe(true);
    const legend = await page.locator('[data-stage-legend]').innerHTML();
    const postedBefore = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string }> }).__uiSmokePostedMessages.filter(message => message.type !== 'figure-request').length);
    await page.mouse.dblclick(box.x + frame.left + frame.width / 2, box.y + frame.top + frame.height / 2);
    await expect.poll(async () => { const now = await seen(page); return now.waiting ? null : now.lanes[0].range; }, { timeout: 30_000 }).toEqual(whole);
    // Nothing else was done: no edit, no request but the Figure's own, the legend as it was.
    const postedAfter = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string }> }).__uiSmokePostedMessages.filter(message => message.type !== 'figure-request').length);
    expect(postedAfter).toBe(postedBefore);
    expect(await page.locator('[data-stage-legend]').innerHTML()).toBe(legend);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

/** The rows of a CSV the Analyzer writes (csvFile: a BOM, CRLF, a field quoted when it holds a comma, a quote or a break). */
function csvRows(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [], field = '', quoted = false;
    const body = text.replace(/^﻿/u, '');
    for (let at = 0; at < body.length; at++) {
        const char = body[at];
        if (quoted) {
            if (char === '"' && body[at + 1] === '"') { field += '"'; at++; } else if (char === '"') quoted = false; else field += char;
        } else if (char === '"') quoted = true;
        else if (char === ',') { row.push(field); field = ''; } else if (char === '\r') continue;
        else if (char === '\n') { row.push(field); rows.push(row); row = []; field = ''; } else field += char;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows;
}
type Download = { download: string; href: string };
const downloads = (page: Page): Promise<Download[]> => page.evaluate(() => (window as unknown as { __uiSmokeDownloads: Download[] }).__uiSmokeDownloads);
/**
 * The spectrum overlay's PNG or CSV, asked through the tests' own action (comparison-panel-test-action `export-figure`):
 * the menu offers the PNG, and the CSV only inside the report folder.
 */
async function exportFrom(page: Page, action: 'stage-export-png' | 'stage-export-csv'): Promise<void> {
    await page.evaluate(kind => window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actionId: `export-${kind}-${Date.now()}`, actions: [{ action: 'export-figure', payload: { kind } }] } })), action === 'stage-export-csv' ? 'csv' : 'png');
}

test('a step dragged to where the next cannot run, that one pressed to read why, then Ctrl+Z: the order comes back with the spectrum\'s lines it had', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    const stop = await openComparison(page);
    const bar = page.locator('.track-stage-bar');
    const chips = (): Promise<Array<string | null>> => bar.locator('.step-chip:not([data-step-input])').evaluateAll(items => items.map(item => item.getAttribute('data-step-id')));
    const order = await chips();
    const filter = bar.locator('.step-chip', { hasText: 'HPF' });
    await bar.locator('[data-step-id="node-2"]').dragTo(filter, { targetPosition: { x: 4, y: 8 } });
    await expect(filter).toHaveClass(/is-invalid/);
    await filter.locator('[data-step-hold]').click();
    await expect(page.locator('.track-stage')).toHaveAttribute('data-figure', 'false');
    await page.keyboard.press('Control+z');
    await expect.poll(chips).toEqual(order);
    await expect(bar, 'Rule: ↶ also brings back the step that was on show. Fix: stepBar.ts travel').toHaveAttribute('data-stage', 'node-2');
    await expect(page.locator('.track-stage')).toHaveAttribute('data-figure', 'true');
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.lanes[0]?.lines.length; }, { timeout: 15_000 }).toBe(2);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('a step pressed for as long as a hold and then dragged moves: the bar stays under the pointer while the step is held (#1285)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    const stop = await openComparison(page);
    const bar = page.locator('.track-stage-bar'), stage = page.locator('.track-stage');
    const moving = bar.locator('.step-chip[data-step-id="node-2"]'), filter = bar.locator('.step-chip', { hasText: 'HPF' });
    await expect(page.locator('.stage-conclusion')).toBeVisible();
    await settled(page);
    const from = (await moving.boundingBox())!, to = (await filter.boundingBox())!;
    // (Where the step stands in every frame: the line above it goes only until the picture without the step is in, however soon that is.)
    await moving.evaluate(chip => {
        const tops = new Set<number>();
        (window as unknown as { __chipTops: Set<number> }).__chipTops = tops;
        const look = (): void => { tops.add(chip.getBoundingClientRect().top); requestAnimationFrame(look); };
        look();
    });
    await page.mouse.move(from.x + 12, from.y + from.height / 2);
    await page.mouse.down();
    await expect(stage).toHaveClass(/is-step-held/);
    await expect(stage, 'the picture without the held step is in').toHaveAttribute('data-pending', '', { timeout: 15_000 });
    const rule = 'Rule: the bar does not move under the pointer that holds a step. Fix: conclusionLine.ts of(), held';
    expect(await page.evaluate(() => [...(window as unknown as { __chipTops: Set<number> }).__chipTops]), rule).toEqual([from.y]);
    await page.mouse.move(to.x + 4, to.y + 8, { steps: 6 });
    await page.mouse.up();
    await expect(filter, rule).toHaveClass(/is-invalid/);
    await expect(stage).not.toHaveClass(/is-step-held/);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('a chip pressed for a while and then dragged is moved: the steps stay under the pointer, and are not drawn anew under it (#1250)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    const stop = await openComparison(page);
    await settled(page);
    const bar = page.locator('.track-stage-bar');
    const filter = bar.locator('.step-chip', { hasText: 'HPF' }), spectrum = bar.locator('[data-step-id="node-2"]');
    const from = (await spectrum.boundingBox())!, to = (await filter.boundingBox())!;
    // (Another chip has the focus, as after a press on it: this press takes it.)
    await filter.locator('.step-body').focus();
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    // Longer than a tap: the picture without the step is shown, which has no sentence over the steps.
    await expect(page.locator('.track-stage')).toHaveAttribute('data-held', 'node-2');
    await settled(page);
    expect(await spectrum.boundingBox(), 'Rule: a chip held stays under the pointer. Fix: of(), held, in src/webview/runtime/compare/conclusionLine.ts').toEqual(from);
    await page.mouse.move(to.x + 14, to.y + 8);
    await page.mouse.move(to.x + 4, to.y + 8);
    await page.mouse.up();
    await expect(filter, 'Rule: a drag moves the step however long the chip was pressed before it. Fix: attachStepGrip in src/webview/runtime/steps/stepGestures.ts').toHaveClass(/is-invalid/);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('a step let go beside a chip, where the mark stands in the gap before it, is moved there as on the chip itself', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    const stop = await openComparison(page);
    const bar = page.locator('.track-stage-bar');
    const chips = (): Promise<Array<string | null>> => bar.locator('.step-chip:not([data-step-input])').evaluateAll(items => items.map(item => item.getAttribute('data-step-id')));
    // (The answers that come in draw the steps anew: measured while they do, a step has no box.)
    await settled(page);
    const order = await chips();
    const moving = (await bar.locator('[data-step-id="node-2"]').first().boundingBox())!, filter = (await bar.locator('.step-chip', { hasText: 'HPF' }).boundingBox())!;
    await page.mouse.move(moving.x + 12, moving.y + moving.height / 2);
    await page.mouse.down();
    await page.mouse.move(filter.x + 10, filter.y + filter.height / 2, { steps: 6 });
    await expect(bar.locator('.step-drop')).toBeVisible();
    await page.mouse.move(filter.x - 3, filter.y + filter.height / 2, { steps: 2 });
    await expect(bar.locator('.step-drop'), 'the mark still says where it lands').toBeVisible();
    await page.mouse.up();
    await expect.poll(chips, { message: 'Rule: a step lands where the mark stands. Fix: attachStepDrag in src/webview/runtime/steps/stepGestures.ts (dragover between the chips).' }).toEqual(['node-2', ...order.filter(id => id !== 'node-2')]);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('the 書き出し menu offers the figure as PNG beside the report folder, and writes the picture on screen', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    const stop = await openComparison(page);
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.lanes.length > 0; }, { timeout: 30_000 }).toBe(true);
    const drawn = (): Promise<string | null> => page.locator(FIGURE).evaluate(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => { dataId: string | null } }).__figureInspect().dataId);
    // (No picture is on screen while the lanes come in or the plot is drawn again at another size: the one that stays is meant.)
    let shown = await drawn();
    await expect.poll(async () => { const before = shown; shown = await drawn(); return shown !== null && shown === before; }, { timeout: 30_000, intervals: [400] }).toBe(true);
    await page.locator('#export-menu > summary').click();
    const offered = await page.locator('#export-menu .tb-btn:visible').evaluateAll(buttons => buttons.map(button => button.getAttribute('data-action')));
    expect(offered.filter(action => action?.startsWith('stage-')), 'Rule: the figure alone, then the folder. Fix: toolbarHtml.ts exportGroupsHtml').toEqual(['stage-png', 'stage-report']);
    // VS Code's dialog is still open: nothing is said to be saved; called off, nothing at all is said; saved, its name is.
    const rule = 'Rule: "exported" is said once the file is saved. Fix: HostMessenger.saveFile (hostMessaging.ts), sayOnceSaved (fileSaving.ts)';
    const status = page.locator('#task-status');
    const dialog = (state: 'open' | 'cancel' | undefined): Promise<void> => page.evaluate(next => { (window as unknown as { __uiSmokeSaveDialog?: string }).__uiSmokeSaveDialog = next; }, state);
    const asked = (): Promise<Array<{ requestId: string; name: string }>> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; requestId: string; name: string }> }).__uiSmokePostedMessages.filter(message => message.type === 'save-file'));
    const png = page.locator('#export-menu [data-action="stage-png"]');
    const press = async (): Promise<void> => { if (!await png.isVisible()) await page.locator('#export-menu > summary').click(); await png.click(); };
    await dialog('open');
    await press();
    await expect.poll(async () => (await asked()).map(item => item.name)).toEqual([`spectrum-overlay_${shown}.png`]);
    await expect(status, rule).toHaveText(getStrings('en').exportPngBusy);
    await page.evaluate(requestId => window.postMessage({ type: 'save-file-result', requestId, saved: null }, '*'), (await asked())[0].requestId);
    await expect(status, `${rule} (called off)`).toBeHidden();
    await dialog(undefined);
    await press();
    await expect.poll(async () => (await downloads(page)).map(item => item.download)).toContain(`spectrum-overlay_${shown}.png`);
    await expect(status, rule).toHaveText(getStrings('en').exportPngDone.replace('{name}', `spectrum-overlay_${shown}.png`));
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('the spectrum overlay\'s CSV is every bin of every line exactly as the backend holds it, and its CSV and PNG are of the data id the screen drew', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await openComparison(page);
    await page.locator('[data-action="stage-diff"]').click();
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.lanes.map(lane => lane.id).join(); }, { timeout: 30_000 }).toBe('overlay,delta');
    // (Drawn again at another size, no picture is on screen for a moment: the one that stays is meant.)
    await settled(page);
    const shown = await page.locator(FIGURE).evaluate(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => { dataId: string } }).__figureInspect().dataId);
    expect(shown).toMatch(/^[0-9a-f]{32}$/u);
    // The CSV: named by the picture's data id.
    await exportFrom(page, 'stage-export-csv');
    await expect.poll(async () => (await downloads(page)).map(item => item.download)).toContain(`spectrum-overlay_${shown}.csv`);
    const csv = (await downloads(page)).find(item => item.download === `spectrum-overlay_${shown}.csv`)!;
    const rows = csvRows(decodeURIComponent(csv.href.replace(/^data:text\/csv;charset=utf-8,/u, '')));
    const [header, ...body] = rows;
    // Three lines (the base, compare 1, the Δ), each its frequencies and its answers.
    expect(header.length).toBe(6);
    expect(header[0]).toMatch(/Frequency \[Hz\]$/u);
    expect(header[5]).toMatch(/Δ = Compare 1 − Base \[dB\]$/u);
    // Every bin of each recording's answer (0 Hz to Nyquist), exactly as the backend itself writes it out.
    const every = await everyValue(page);
    const base = every.get('base')!, compare = every.get('compare1')!;
    const column = (at: number): Array<[number, number | null]> => body.filter(row => row[at] !== '').map(row => [Number(row[at]), row[at + 1] === '' ? null : Number(row[at + 1])]);
    const inRange = (points: EveryValue): Array<[number, number | null]> => points.xs.map((x, at) => [x, points.values[at]] as [number, number | null]);
    expect(column(0), 'the base: every bin, its exact value').toEqual(inRange(base));
    expect(column(2), 'compare 1: every bin, its exact value').toEqual(inRange(compare));
    expect(column(2).length, 'not thinned: more bins than the plot has pixels').toBeGreaterThan(2000);
    const delta = inRange(compare).map(([x, value], at) => [x, value === null || inRange(base)[at][1] === null ? null : value - inRange(base)[at][1]!] as [number, number | null]);
    expect(column(4), 'the Δ: compare 1 − the base at every bin').toEqual(delta);
    // The PNG: the same data id, drawn by its own Figure at the export's size, then let go.
    await exportFrom(page, 'stage-export-png');
    await expect.poll(async () => (await downloads(page)).map(item => item.download)).toContain(`spectrum-overlay_${shown}.png`);
    const png = (await downloads(page)).find(item => item.download === `spectrum-overlay_${shown}.png`)!;
    expect(png.href).toMatch(/^data:image\/png;base64,/u);
    const size = await page.evaluate(href => new Promise<[number, number]>(resolve => { const image = new Image(); image.onload = () => resolve([image.naturalWidth, image.naturalHeight]); image.src = href; }), png.href);
    // (700 px of figure under the 18 px strip that names its lines.)
    expect(size[0] / size[1]).toBeCloseTo(1200 / (700 + 18), 2);
    const released = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; command?: string; payload?: { figureId?: string } }> }).__uiSmokePostedMessages
        .filter(message => message.type === 'figure-request').map(message => [message.command, message.payload?.figureId]));
    const pngFigure = released.filter(([command]) => command === 'figure-draw').at(-1)![1];
    expect(released.some(([command, figure]) => command === 'figure-release' && figure === pngFigure), 'the PNG\'s Figure let go once drawn').toBe(true);
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('「One lane per track」 shows the same lines a lane a recording on the one Figure: the tracks\' rows are not drawn on, the lanes share one range, a point is read on its own lane, and its CSV and PNG are of the picture drawn', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas for the narrow fixture: ${fixtureError}`);
    test.setTimeout(180_000);
    const stop = await openComparison(page);
    const overlaid = await seen(page);
    const stage = page.locator('.track-stage');
    // What the page's Figure writes from here on (each lane's name in its corner).
    await page.evaluate(() => {
        const held = window as unknown as { __laneTexts: string[] };
        held.__laneTexts = [];
        // eslint-disable-next-line @typescript-eslint/unbound-method -- kept to be called on the context it was asked of (own.call below)
        const own = CanvasRenderingContext2D.prototype.fillText;
        CanvasRenderingContext2D.prototype.fillText = function (this: CanvasRenderingContext2D, text: string, x: number, y: number, maxWidth?: number): void {
            if (this.canvas.isConnected) held.__laneTexts.push(String(text));
            if (maxWidth === undefined) own.call(this, text, x, y); else own.call(this, text, x, y, maxWidth);
        };
    });
    await page.locator('[data-action="stage-layout"]').click();
    await expect(stage).toHaveAttribute('data-layout', 'lanes');
    // The same Figure, a lane a recording (the base's, then the compared one), each its own line; no Δ lane.
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.lanes.map(lane => lane.id).join(); }, { timeout: 30_000 }).toBe('own-base1,own-compare1');
    await expect(stage).toHaveAttribute('data-figure', 'true');
    await expect(page.locator('[data-stage-canvas="overlay"]')).toBeHidden();
    // The tracks' own rows are out of the way: nothing of the comparison is drawn on them.
    await expect(page.locator('#stacked-wrap')).toBeHidden();
    const now = await seen(page);
    expect(now.lanes.map(lane => lane.lines.map(line => line.id))).toEqual([['base1'], ['compare1']]);
    expect(now.lanes.map(lane => lane.lines[0].colour)).toEqual(['#3b82f6', '#d4b20f']);
    // Looked at together: the same part across and one range up (the overlay's own, of the same two answers), the axes named as the overlay's.
    expect(now.lanes[1].range).toEqual(now.lanes[0].range);
    expect(now.lanes[0].range).toEqual(overlaid.lanes[0].range);
    for (const lane of now.lanes) expect(lane.axisNames).toEqual(overlaid.lanes[0].axisNames);
    // Each lane has a height to be read at, one under the other.
    for (const lane of now.lanes) expect(lane.frame.height).toBeGreaterThan(80);
    expect(now.lanes[1].frame.top).toBeGreaterThanOrEqual(now.lanes[0].frame.top + now.lanes[0].frame.height);
    await expect(page.locator('.track-stage-bar')).toHaveAttribute('data-drawn', '2');
    // Each lane says whose it is, as a spectrogram's lane does: the lanes' colours alone did not tell them apart.
    const written = await page.evaluate(() => (window as unknown as { __laneTexts: string[] }).__laneTexts);
    for (const name of ['base.wav', 'compare.wav']) expect(written.some(text => text.startsWith(name)), `a lane is named ${name}; written: ${written.join(' | ')}`).toBe(true);
    // R7: the pointer on the compared recording's lane reads its own line, by the recording's name.
    // (The peak stands on the lane's top edge: the pointer a pixel inside the lane reads it, whatever fraction of a pixel the lane's top falls on.)
    const peak = await highest(page, 'own-compare1');
    const read = await hover(page, [peak[0], peak[1] + 1]);
    expect(read.mark!.lane).toBe('own-compare1');
    expect(read.mark!.line).toBe('compare1');
    expect(read.readout).toMatch(/^compare\.wav \/ .+ k?Hz \/ .+ dBFS$/u);
    // The CSV and the PNG are of this picture (its data id): each recording's every bin, no Δ column.
    await settled(page);
    const shown = await page.locator(FIGURE).evaluate(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => { dataId: string } }).__figureInspect().dataId);
    await exportFrom(page, 'stage-export-csv');
    await expect.poll(async () => (await downloads(page)).map(item => item.download)).toContain(`spectrum-overlay_${shown}.csv`);
    const csv = (await downloads(page)).find(item => item.download === `spectrum-overlay_${shown}.csv`)!;
    const [header, ...body] = csvRows(decodeURIComponent(csv.href.replace(/^data:text\/csv;charset=utf-8,/u, '')));
    expect(header.length).toBe(4);
    expect(body.filter(row => row[2] !== '').length, 'not thinned: more bins than the plot has pixels').toBeGreaterThan(2000);
    await exportFrom(page, 'stage-export-png');
    await expect.poll(async () => (await downloads(page)).map(item => item.download)).toContain(`spectrum-overlay_${shown}.png`);
    if (process.env.AWA_SHOT_DIR) await stage.screenshot({ path: path.join(process.env.AWA_SHOT_DIR, 'lines-a-lane-a-recording.png') });
    // Overlaid again: the one lane, with the base and the compared recording on it.
    await page.locator('[data-action="stage-layout"]').click();
    await expect.poll(async () => { const back = await seen(page); return !back.waiting && back.lanes.map(lane => lane.id).join(); }, { timeout: 30_000 }).toBe('overlay');
    await expect(stage).toHaveAttribute('data-layout', 'overlay');
    expect(await stop(), 'the backend answered every request').toEqual([]);
});

test('where else the two differ stands under the first line and in the folder exported; a press on a place shows it, and R the whole range again (#1518)', async ({ page }) => {
    test.skip(!ready(), `no Python backend: ${fixtureError}`);
    test.setTimeout(120_000);
    const fix = 'Rule: a second difference is said, not left to the curves (docs/display-rules/R01.md). Fix: other_peaks in python-backend/figures/headline.py, conclusionAlso in src/webview/runtime/compare/conclusionLine.ts';
    // (Two recordings known to differ in two places: 2.0 to 2.8 kHz 12 dB higher, 500 Hz 8 dB lower.)
    const two: ScannedFile[] = [];
    for (const name of ['recording-1.wav', 'recording-2.wav']) {
        const filePath = path.join(repoRoot, 'docs', 'first-use-check', 'recordings', name);
        two.push({ filePath, result: await backend!.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) });
    }
    await openComparison(page, '', two);
    const line = page.locator('[data-stage-conclusion]'), also = page.locator('[data-stage-conclusion-also]'), place = also.locator('button');
    await expect(line).toHaveText(/^Largest Δ at 2\.\d+ kHz: recording-2\.wav is 1\d\.\d dB higher than recording-1\.wav$/u);
    await expect(also, fix).toHaveText(/^Also different: (49|50)\d(\.\d+)? Hz \([78]\.\d dB lower\)$/u);
    const said = await also.textContent(), plot = page.locator('[data-stage-figure]');
    // (An export pressed while the figure is drawn again, as when this line has just taken its room, is refused and says so.)
    await settled(page);
    await expect.poll(async () => (await seen(page)).waiting).toBe(false);
    await page.locator('[data-action="stage-conclusion-report"]').click();
    const folder = (): Promise<Array<{ name: string; text?: string }> | undefined> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; files?: Array<{ name: string; text?: string }> }> }).__uiSmokePostedMessages.find(message => message.type === 'save-report-folder')?.files);
    await expect.poll(async () => (await folder())?.[0].name, { timeout: 30_000 }).toBe('0-result.html');
    const written = (await folder())!;
    expect(written[0].text, fix).toContain(`</h1>\n<p>${said}</p>`);
    const { others, othersMore } = (JSON.parse(written.find(file => file.name === 'wavegaze-compare.json')!.text!) as { pageDifference: { others: Array<{ at: number; value: number }>; othersMore: number } }).pageDifference;
    expect([others.length, othersMore, Math.round(others[0].at / 10)], fix).toEqual([1, 0, 50]);
    expect(said, 'the page and the file say one value').toContain(`(${Math.abs(others[0].value).toFixed(1)} dB lower)`);

    await settled(page);
    const top = (await plot.boundingBox())!.y;
    await place.click();
    await expect(line, fix).toHaveText(/^Largest Δ at (49|50)\d(\.\d+)? Hz: recording-2\.wav is [78]\.\d dB lower than recording-1\.wav$/u);
    await expect(also, 'none other in the range shown: nothing is said of it').toHaveText('');
    expect((await plot.boundingBox())!.y, 'the figures do not move').toBe(top);
    await page.keyboard.press('r');
    await expect(also, fix).toHaveText(said!);
    // On a narrow page it is whole too.
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(place).toBeVisible();
    const box = (await place.boundingBox())!;
    expect(box.x >= 0 && box.x + box.width <= 390, fix).toBe(true);
    await settled(page);
});
