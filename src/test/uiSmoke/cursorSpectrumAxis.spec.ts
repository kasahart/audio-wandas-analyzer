import { expect, test, type Page } from './canvasAudit';
import { buildUiSmokeLouderEndHtml } from './buildHtml';
import { drawnFigure, drawnRow, laneOf, pointOnLane, rowFigure, ROW_WAVE, seenFigure } from './tracksFigures';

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
