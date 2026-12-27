import { expect, test, type Page } from './canvasAudit';
import { buildExtensionHostPathUiSmokeHtml } from './buildHtml';
import { answerBandAsks, CURSOR_FIGURE, drawnFigure, laneOf, seenFigure } from './tracksFigures';

/**
 * Listening through a band (案 A, #listen-band): an Alt+drag across the cursor spectrum picks the band, the figure
 * service shades it with a line at each edge, the spectrum's header and each track's ▶ say it, and ▶ plays the
 * stretch wandas made through it (the backend's 'band-audio', answered here as the backend does).
 */

type Posted = Record<string, unknown>;
const posted = (page: Page): Promise<Posted[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Posted[] }).__uiSmokePostedMessages.slice());

test('an Alt+drag on the cursor spectrum picks the band every ▶ plays through, and ✕ plays the whole sound again', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildExtensionHostPathUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    await drawnFigure(page);
    const recording = await page.evaluate(() => (document.getElementById('track-audio-0') as HTMLAudioElement).getAttribute('src'));
    await expect(page.locator('#spectrum-listen')).toBeHidden();
    await expect(page.locator('.track-listen-band').first()).toBeHidden();

    // Alt+drag from 30 % to 60 % of the frequency axis.
    const lane = laneOf(await seenFigure(page));
    const box = (await page.locator(CURSOR_FIGURE).boundingBox())!;
    const [low, high] = lane.range!.x;
    const at = (fraction: number): number => box.x + lane.frame.left + fraction * lane.frame.width;
    const y = box.y + lane.frame.top + lane.frame.height / 2;
    await page.keyboard.down('Alt');
    await page.mouse.move(at(0.3), y);
    await page.mouse.down();
    await page.mouse.move(at(0.45), y, { steps: 4 });
    await page.mouse.move(at(0.6), y, { steps: 4 });
    await page.mouse.up();
    await page.keyboard.up('Alt');

    // The band is drawn by the figure service: shaded, with a line at each edge, where it was dragged.
    const expected = [low + 0.3 * (high - low), low + 0.6 * (high - low)];
    await expect.poll(async () => laneOf(await seenFigure(page)).guides.filter(guide => guide.id?.startsWith('listen:')).length,
        'Rule: the band picked is drawn on the cursor spectrum. Fix: spectrumBanded (comparisonRuntime.ts), cursorSpectrum listen (charts/cursorSpectrum.ts), _line_guides (figures/service.py).').toBe(2);
    const edges = laneOf(await seenFigure(page)).guides.filter(guide => guide.id?.startsWith('listen:')).map(guide => guide.at);
    edges.forEach((edge, i) => expect(Math.abs(edge - expected[i])).toBeLessThan((high - low) * 0.02));
    expect(laneOf(await seenFigure(page)).spans?.length, 'the band is shaded').toBe(1);
    // The header and every track's row say it, by the ▶ it changes.
    await expect(page.locator('#spectrum-listen')).toBeVisible();
    await expect(page.locator('#spectrum-listen .spectrum-listen-text')).toContainText('Hz');
    await expect(page.locator('.track-listen-band').first()).toBeVisible();

    // ▶ asks the backend for the stretch through the band and plays it.
    await page.evaluate(() => { (document.getElementById('track-audio-0') as HTMLAudioElement).muted = true; });
    await page.locator('[data-action="toggle-playback"]').first().click();
    await expect.poll(async () => (await posted(page)).filter(message => message.type === 'request-band-audio').length).toBe(1);
    const ask = (await posted(page)).find(message => message.type === 'request-band-audio')!;
    expect([ask.lowHz, ask.highHz]).toEqual(edges);
    expect(Number(ask.endNorm)).toBeGreaterThan(Number(ask.startNorm));
    expect(await answerBandAsks(page)).toBe(1);
    await expect.poll(() => page.evaluate(() => (document.getElementById('track-audio-0') as HTMLAudioElement).getAttribute('src') ?? ''),
        'Rule: through a band, ▶ plays the stretch made by the backend. Fix: PlaybackController.toggle (playbackController.ts).').toMatch(/^blob:/);
    await expect.poll(() => page.evaluate(() => (document.getElementById('track-audio-0') as HTMLAudioElement).currentTime)).toBeGreaterThan(0.2);

    // ✕ in the header: playback stops, the band goes, and the next ▶ plays the recording itself.
    await page.locator('#spectrum-listen [data-action="listen-band-clear"]').click();
    await expect(page.locator('#spectrum-listen')).toBeHidden();
    await expect(page.locator('.track-listen-band').first()).toBeHidden();
    await expect.poll(async () => laneOf(await seenFigure(page)).guides.filter(guide => guide.id?.startsWith('listen:')).length).toBe(0);
    await page.locator('[data-action="toggle-playback"]').first().click();
    await expect.poll(() => page.evaluate(() => (document.getElementById('track-audio-0') as HTMLAudioElement).getAttribute('src'))).toBe(recording);
    expect((await posted(page)).filter(message => message.type === 'request-band-audio').length, 'no band: nothing is asked of the backend').toBe(1);
});

test('a plain drag on the cursor spectrum is its box zoom and picks no band: only a track\'s row places what is listened to with a plain drag (R13)', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildExtensionHostPathUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    await drawnFigure(page);
    const rule = 'Rule: every figure but a track\'s row keeps drag = box zoom; the band on the cursor spectrum is Alt+drag (docs/display-rules.md R13). Fix: FigureOptions.picksRange is the rows\' alone (screens/trackRowFigure.ts).';
    await expect(page.locator('[data-action="zoom-drag"]'), 'the toolbar\'s Box zoom is there for the rows').toHaveAttribute('aria-pressed', 'false');
    const lane = laneOf(await seenFigure(page));
    const box = (await page.locator(CURSOR_FIGURE).boundingBox())!;
    const at = (fraction: number): number => box.x + lane.frame.left + fraction * lane.frame.width;
    const y0 = box.y + lane.frame.top + lane.frame.height * 0.3, y1 = box.y + lane.frame.top + lane.frame.height * 0.7;
    await page.mouse.move(at(0.3), y0);
    await page.mouse.down();
    await page.mouse.move(at(0.6), y1, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => { const part = laneOf(await seenFigure(page)).part?.x; return part ? part.end - part.start : 1; }, { message: rule }).toBeLessThan(0.5);
    await expect(page.locator('#spectrum-listen'), `${rule} (no band is picked)`).toBeHidden();
    expect((await posted(page)).filter(message => message.type === 'request-band-audio').length, 'nothing plays').toBe(0);
});
