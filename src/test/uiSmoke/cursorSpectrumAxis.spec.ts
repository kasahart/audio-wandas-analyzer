import { expect, test, type Page } from './canvasAudit';
import { buildUiSmokeLouderEndHtml } from './buildHtml';
import { CURSOR_FIGURE, drawnFigure, drawnRow, laneOf, pointOnLane, rowFigure, ROW_WAVE, seenFigure } from './tracksFigures';

type Spec = { lanes: Array<{ id: string; scaleWith?: string[] }> };
/** The last spec the cursor spectrum asked the figure service to draw. */
const lastCursorSpec = (page: Page): Promise<Spec | undefined> => page.evaluate(() => {
    const posted = (window as unknown as { __uiSmokePostedMessages: Array<{ type?: string; command?: string; payload?: { figureId?: string; spec?: Spec } }> }).__uiSmokePostedMessages;
    const draws = posted.filter(message => message.type === 'figure-request' && message.command === 'figure-draw' && message.payload?.spec?.lanes.some(lane => lane.id === 'spectrum'));
    return draws.at(-1)?.payload?.spec;
});

/** The page's first channel's loudest level in the spectrogram column nearest each fraction of the recording. */
const columnPeaks = (page: Page, at: readonly number[]): Promise<number[]> => page.evaluate((places) => {
    const result = (window as unknown as { __APP_STATE__: { results: Array<{ channels: Array<{ spectrogram: { values: number[][] } }> }> } }).__APP_STATE__.results[0];
    const columns = result.channels[0].spectrogram.values;
    return places.map(place => Math.max(...columns[Math.min(columns.length - 1, Math.floor(place * columns.length))]));
}, at);

test('the cursor spectrum\'s level axis is of the whole recording and stays still as the cursor moves (#1060)', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    // The last third is 40 dB louder: of the window alone, the axis there would be another than in the first two.
    await page.setContent(buildUiSmokeLouderEndHtml(0.7, 40), { waitUntil: 'domcontentloaded' });
    await drawnRow(page, 0, 0);
    await drawnFigure(page);
    const places = [0.15, 0.5, 0.85];
    const ranges: number[][] = [];
    for (const place of places) {
        const before = (await seenFigure(page)).pictureId;
        const at = await pointOnLane(page, rowFigure(0), ROW_WAVE, place);
        await page.mouse.click(at.x, at.y);
        await expect.poll(async () => { const seen = await seenFigure(page); return !seen.waiting && seen.pictureId !== before; }).toBe(true);
        ranges.push([...laneOf(await drawnFigure(page)).range!.y]);
    }
    const peaks = await columnPeaks(page, places);
    expect(Math.max(...peaks) - Math.min(...peaks), 'the test\'s places are of different levels').toBeGreaterThan(30);
    expect(ranges.every(range => range[0] === ranges[0][0] && range[1] === ranges[0][1]), `Rule: the cursor spectrum's automatic level axis does not follow the cursor (display-rules.md R16); got ${JSON.stringify(ranges)}. Fix: the lane's scaleWith (figures/service.py confirmed_range shared).`).toBe(true);
    expect(ranges[0][1], JSON.stringify({ ranges, peaks })).toBeGreaterThanOrEqual(Math.max(...peaks));
    const spec = await lastCursorSpec(page);
    expect(spec?.lanes[0].scaleWith?.length, 'Rule: the cursor spectrum names its recordings\' whole-file STFT extents (display-rules.md R16). Fix: renderOverlaySpectrum in comparisonRuntime.ts and cursorSpectrum.ts.').toBeGreaterThan(0);
});

/** The page's stand-in leaves the cursor spectrum's askings to the test below. */
const TEST_ANSWERS_READS = '<script>window.__uiSmokeTestAnswersReads = true;</script><script';

/**
 * Answers every cursor spectrum request asked so far as the backend does: a key a channel and the whole recording's
 * extent of what the line is. Band levels are 40 dB higher from 0.7 of the recording on; a spectrum is flat.
 */
async function answerSlices(page: Page): Promise<void> {
    await page.evaluate(() => {
        const win = window as unknown as {
            __answeredSlices?: Set<unknown>; __uiSmokePostedMessages: Array<Record<string, unknown>>; __APP_STATE__: { results: Array<{ filePath: string; channels?: unknown[] }> };
            uiSmokeCursorAnswers: (message: unknown, lines: unknown[], extra?: unknown) => unknown;
        };
        const answered = (win.__answeredSlices ??= new Set());
        const level = { unit: 'FS', ref: 1, label: 'dBFS' };
        for (const message of win.__uiSmokePostedMessages) {
            if (message.type !== 'request-spectrum-slice' || answered.has(message.requestId)) continue;
            answered.add(message.requestId);
            const channels = win.__APP_STATE__.results.find(result => result.filePath === message.filePath)?.channels?.length ?? 1;
            const banded = typeof message.bandsPerOctave === 'number';
            const xs = banded ? [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000] : Array.from({ length: 65 }, (_, bin) => bin * 62.5);
            const rise = banded && (message.cursorNorm as number) >= 0.7 ? 40 : 0;
            const lines = Array.from({ length: channels }, (_, channelIndex) => ({
                channelIndex, xs, level, extent: banded ? [-70, -10] : [-80, -40],
                values: xs.map((_, index) => (banded ? -70 + index + (index === 5 ? 10 + rise : 0) : -60)),
                ...(banded ? { x: 'band', xScale: 'log', xLimits: [22.39, 11313.7] } : { xLimits: [0, 4000] }),
            }));
            window.postMessage(win.uiSmokeCursorAnswers(message, lines, banded ? { bandsPerOctave: message.bandsPerOctave, window: 'boxcar' } : {}), '*');
        }
    });
}

test('in 1/3 octave the cursor spectrum\'s level axis is of the whole recording\'s band levels and stays still as the cursor moves (#1062)', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildUiSmokeLouderEndHtml(0.7, 40).replace('<script', TEST_ANSWERS_READS), { waitUntil: 'domcontentloaded' });
    await drawnRow(page, 0, 0);
    await expect.poll(async () => { await answerSlices(page); return (await page.locator(CURSOR_FIGURE).count()) > 0 && (await seenFigure(page)).pictureId !== null; }).toBe(true);
    await page.locator('[data-action="spectrum-octave-3"]').click();
    const drawn = async (): Promise<boolean> => (await page.locator(CURSOR_FIGURE).count()) > 0 && !(await seenFigure(page)).waiting;
    await expect.poll(async () => { await answerSlices(page); return drawn(); }).toBe(true);
    const ranges: number[][] = [];
    for (const place of [0.15, 0.5, 0.85]) {
        const before = (await seenFigure(page)).pictureId;
        const at = await pointOnLane(page, rowFigure(0), ROW_WAVE, place);
        await page.mouse.click(at.x, at.y);
        await expect.poll(async () => { await answerSlices(page); if (!await drawn()) return false; return (await seenFigure(page)).pictureId !== before; }).toBe(true);
        ranges.push([...laneOf(await drawnFigure(page)).range!.y]);
    }
    const spec = await lastCursorSpec(page);
    expect(spec?.lanes[0].scaleWith?.length, 'Rule: the band lines name their recording\'s whole band level extent (display-rules.md R16). Fix: renderOverlaySpectrum in comparisonRuntime.ts takes each answer\'s `extent`.').toBeGreaterThan(0);
    expect(ranges.every(range => range[0] === ranges[0][0] && range[1] === ranges[0][1]), `Rule: in 1/N octave too the cursor spectrum's automatic level axis does not follow the cursor (display-rules.md R16); got ${JSON.stringify(ranges)}. Fix: the cursor answers' \`extent\` (analysis_service.py _whole_extent_keys) as the lane's scaleWith.`).toBe(true);
    expect(ranges[0][1]).toBeGreaterThanOrEqual(-10);
});
