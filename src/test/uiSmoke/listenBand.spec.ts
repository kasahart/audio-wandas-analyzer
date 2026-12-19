import { expect, test, type Page } from './canvasAudit';
import { buildExtensionHostPathUiSmokeHtml } from './buildHtml';
import { CURSOR_FIGURE, drawnFigure, laneOf, seenFigure } from './tracksFigures';

/**
 * Listening through a band (案 A, #listen-band): an Alt+drag across the cursor spectrum picks the band, the figure
 * service shades it with a line at each edge, the spectrum's header and each track's ▶ say it, and ▶ plays the
 * stretch wandas made through it (the backend's 'band-audio', answered here as the backend does).
 */

type Posted = Record<string, unknown>;
const posted = (page: Page): Promise<Posted[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Posted[] }).__uiSmokePostedMessages.slice());

/** Answers the band's asks with a short tone as a WAV (16-bit, 8 kHz, 2 s), as the backend would send it. */
async function answerBandAsks(page: Page): Promise<number> {
    return page.evaluate(() => {
        const win = window as unknown as { __uiSmokePostedMessages: Posted[]; __bandAnswered?: Set<unknown> };
        const answered = (win.__bandAnswered ??= new Set());
        let count = 0;
        for (const message of win.__uiSmokePostedMessages) {
            if (message.type !== 'request-band-audio' || answered.has(message.requestId)) continue;
            answered.add(message.requestId);
            const rate = 8000, frames = rate * 2;
            const bytes = new Uint8Array(44 + frames * 2);
            const view = new DataView(bytes.buffer);
            const text = (at: number, words: string): void => { for (let i = 0; i < words.length; i++) bytes[at + i] = words.charCodeAt(i); };
            text(0, 'RIFF'); view.setUint32(4, 36 + frames * 2, true); text(8, 'WAVE'); text(12, 'fmt ');
            view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true);
            view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, frames * 2, true);
            for (let i = 0; i < frames; i++) view.setInt16(44 + i * 2, Math.round(3000 * Math.sin(2 * Math.PI * 440 * i / rate)), true);
            let binary = '';
            bytes.forEach(byte => { binary += String.fromCharCode(byte); });
            const start = Number(message.startNorm) * 2;
            window.postMessage({ type: 'band-audio-result', requestId: message.requestId, wavBase64: btoa(binary), sampleRate: rate, startSeconds: start, durationSeconds: 2 - start }, '*');
            count += 1;
        }
        return count;
    });
}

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

test('「範囲を選んで聴く」 arms a plain drag: on the cursor spectrum it picks the band and ends; Esc (even mid-drag) and the button again end it unpicked', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildExtensionHostPathUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    await drawnFigure(page);
    const button = page.locator('[data-action="listen-pick"]');
    const rule = 'Rule: 「範囲を選んで聴く」 arms a plain drag to pick what ▶ plays. Fix: setListenPicking (comparisonRuntime.ts), FigureOptions.picksRange (figure.ts).';
    // On and off by the button, and off by Esc.
    await button.click();
    await expect(button, rule).toHaveAttribute('aria-pressed', 'true');
    await button.click();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await button.click();
    await page.keyboard.press('Escape');
    await expect(button, `${rule} (Esc ends it)`).toHaveAttribute('aria-pressed', 'false');

    const lane = laneOf(await seenFigure(page));
    const box = (await page.locator(CURSOR_FIGURE).boundingBox())!;
    const at = (fraction: number): number => box.x + lane.frame.left + fraction * lane.frame.width;
    const y = box.y + lane.frame.top + lane.frame.height / 2;
    // Esc while the drag is held: it ends the picking and lets the drag go; letting the button go picks nothing.
    await button.click();
    await page.mouse.move(at(0.3), y);
    await page.mouse.down();
    await page.mouse.move(at(0.6), y, { steps: 4 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#spectrum-listen'), `${rule} (Esc mid-drag picks nothing)`).toBeHidden();

    // Armed, a plain drag (no Alt) across the spectrum picks the band, and picking ends it.
    await button.click();
    await page.mouse.move(at(0.3), y);
    await page.mouse.down();
    await page.mouse.move(at(0.6), y, { steps: 4 });
    await page.mouse.up();
    await expect(page.locator('#spectrum-listen'), rule).toBeVisible();
    await expect(button, `${rule} (picking ends it)`).toHaveAttribute('aria-pressed', 'false');
    expect(lane.range?.x, 'no zoom came of it').toEqual(laneOf(await seenFigure(page)).range?.x);
    expect((await posted(page)).filter(message => message.type === 'request-band-audio').length, 'nothing plays until ▶').toBe(0);
});
