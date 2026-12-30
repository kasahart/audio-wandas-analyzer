import { expect, test, type Page } from './canvasAudit';
import { buildExtensionHostPathManyTracksHtml } from './buildHtml';
import { CURSOR_FIGURE, ROW_WAVE, drawnFigure, drawnRow, hoverLane, laneOf, pointOnLane, rowFigure, seenFigure } from './tracksFigures';

const lineIds = async (page: Page): Promise<string[]> => laneOf(await seenFigure(page)).lines.map(line => line.id);
const heldLines = async (page: Page): Promise<string[]> => (await lineIds(page)).filter(id => id.startsWith('held:'));
const hold = (page: Page) => page.locator('#spectrum-hold');
const entry = (page: Page) => page.locator('#spectrum-held');

/** Puts the time cursor at a part of the first row's time, and waits for the spectrum of that time. */
async function cursorAt(page: Page, across: number): Promise<string> {
    const time = page.locator('#spectrum-cursor-time');
    await expect(time).toHaveText(/@ \S/u);
    const before = await time.textContent();
    const at = await pointOnLane(page, rowFigure(0), ROW_WAVE, across);
    await page.mouse.click(at.x, at.y);
    await expect(time).not.toHaveText(before ?? '');
    await drawnFigure(page);
    return /@ (\S+)/u.exec(await time.textContent() ?? '')?.[1] ?? '';
}

async function open(page: Page, width = 1200): Promise<void> {
    await page.setViewportSize({ width, height: 900 });
    await page.setContent(buildExtensionHostPathManyTracksHtml(2), { waitUntil: 'domcontentloaded' });
    await drawnRow(page, 0, 0, true);
    await drawnFigure(page);
    // A press places the cursor and plays nothing: the cursor stays where it was put.
    await page.locator('[data-action="touch-plays"]').first().click();
}

test('a line held stays behind the cursor\'s as the cursor goes on, both levels are read at one frequency, and its ✕ takes it off (R6, R7)', async ({ page }) => {
    await open(page);
    const first = await cursorAt(page, 0.3);
    await expect(entry(page)).toBeHidden();
    await hold(page).click();
    await expect(entry(page)).toContainText(first);
    await expect(hold(page), 'held at this time already').toHaveAttribute('aria-disabled', 'true');
    const second = await cursorAt(page, 0.6);
    expect(second).not.toBe(first);
    await expect(entry(page), 'the held line keeps its own time').toContainText(first);
    await expect(hold(page)).not.toHaveAttribute('aria-disabled', 'true');
    const ids = await lineIds(page), held = ids.filter(id => id.startsWith('held:'));
    expect(held.length).toBeGreaterThan(0);
    expect(ids.slice(0, held.length), 'Rule: a held line is behind the cursor\'s lines (docs/display-rules/R06.md). Fix: cursorSpectrum (charts/cursorSpectrum.ts).').toEqual(held);
    const lines = laneOf(await seenFigure(page)).lines, own = lines.find(line => line.id === held[0].slice('held:'.length))!, kept = lines[0];
    expect(kept.width).toBeGreaterThan(2 * own.width);
    expect(kept.colour, 'the recording\'s own colour, paler').toBe(own.colour + '80');

    // Whichever of the two is read, the readout says the level of both, each with its time.
    await hoverLane(page, CURSOR_FIGURE, undefined, 0.5, 0.5);
    await expect.poll(async () => (await seenFigure(page)).readout).toMatch(/dB.*\(.*[\d.]+ dB/u);
    const said = (await seenFigure(page)).readout;
    expect(said).toContain(first);

    // Held at another time: that one, in place of the first.
    await hold(page).click();
    await expect(entry(page)).toContainText(second);
    await entry(page).locator('[data-action="spectrum-hold-clear"]').focus();
    await page.keyboard.press('Enter');
    await expect(entry(page)).toBeHidden();
    await expect(hold(page), 'the keyboard goes on from the button that holds a line').toBeFocused();
    await expect.poll(() => heldLines(page)).toEqual([]);
});

test('what is held is computed again with new settings: in bands the held line is of bands, at the time it was held at', async ({ page }) => {
    await open(page);
    const first = await cursorAt(page, 0.3);
    await hold(page).click();
    await cursorAt(page, 0.6);
    const count = (await heldLines(page)).length;
    await page.locator('[data-action="spectrum-octave-3"]').click();
    await expect.poll(() => page.locator(CURSOR_FIGURE).count().then(async there => there ? (await heldLines(page)).length : 0)).toBe(count);
    const asked = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<Record<string, unknown>> }).__uiSmokePostedMessages.filter(message => message.type === 'request-spectrum-slice' && message.held === true));
    expect(asked.map(message => message.bandsPerOctave)).toEqual([3]);
    await expect(entry(page)).toContainText(first);
});

test('the time held is framed on its own row, not covered, and named; the held line\'s ✕ stays in a narrow header', async ({ page }) => {
    await open(page);
    await cursorAt(page, 0.3);
    /** Pixels of the row's layer that are not clear, in a column strip about the time held. */
    const inked = (track: number, from: number, to: number): Promise<number> => page.evaluate(([row, low, high]) => {
        const layer = document.querySelector<HTMLCanvasElement>(`#track-row-figure-${row} canvas.track-row-layer`)!;
        const inspect = (document.querySelector(`#track-row-figure-${row} canvas[data-figure]`) as HTMLCanvasElement & { __figureInspect(): { lanes: Array<{ frame: { left: number; top: number; width: number; height: number } }> } }).__figureInspect();
        const frame = inspect.lanes[0].frame, ratio = devicePixelRatio;
        const image = layer.getContext('2d')!.getImageData((frame.left + frame.width * 0.3 + low) * ratio, (frame.top + frame.height * 0.6) * ratio, Math.max(1, (high - low) * ratio), 1).data;
        let count = 0;
        for (let at = 3; at < image.length; at += 4) if (image[at] > 200) count++;
        return count;
    }, [track, from, to] as const);
    await hold(page).click();
    await cursorAt(page, 0.6);
    await expect.poll(() => inked(0, -30, -2), 'a frame\'s side left of the time').toBeGreaterThan(0);
    await expect.poll(() => inked(0, 2, 30), 'and right of it').toBeGreaterThan(0);
    expect(await inked(0, -2, 2), 'Rule: the time held is framed, never drawn over (docs/display-rules/R06.md). Fix: paintHeldSpan (runtime/common/canvasOverlays.ts).').toBe(0);
    expect(await inked(1, -30, 30), 'the other row has no mark').toBe(0);

    await page.setViewportSize({ width: 390, height: 900 });
    await expect.poll(async () => {
        const header = await page.locator('#spectrum-overlay-header').boundingBox(), clear = await entry(page).locator('button').boundingBox();
        return !!header && !!clear && clear.width >= 28 && clear.x + clear.width <= header.x + header.width + 0.5;
    }, 'Rule: the held line\'s ✕ stays whole in a narrow pane. Fix: .spectrum-held CSS (cursorSpectrumStyles.ts).').toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
