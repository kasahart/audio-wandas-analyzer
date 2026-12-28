import { expect, test, type Page } from './canvasAudit';
import { buildUiSmokeHtml } from './buildHtml';
import { CURSOR_FIGURE, ROW_WAVE, drawnFigure, drawnRow, laneOf, pointOnLane, rowFigure, seenFigure } from './tracksFigures';

/** The page's stand-in leaves the cursor spectrum's askings to this test, which answers them with lines of known peaks. */
const TEST_ANSWERS_READS = '<script>window.__uiSmokeTestAnswersReads = true;</script><script';

/** A bin every 10 Hz up to 4 kHz. The first channel has a tone at 500 Hz and one at 1 kHz, and a bump at 2.2 kHz the backend names no peak; any other channel has none. */
const BIN_HZ = 10, BINS = 401;

/** Answers every cursor spectrum request asked so far, as the backend does: a key a channel, and the peaks wandas would find. */
async function answerSlices(page: Page): Promise<void> {
    await page.evaluate(([bins, step]) => {
        const win = window as unknown as {
            __answeredSlices?: Set<unknown>; __uiSmokePostedMessages: Array<Record<string, unknown>>; __APP_STATE__: { results: Array<{ filePath: string; channels?: unknown[] }> };
            uiSmokeCursorAnswers: (message: unknown, lines: unknown[]) => unknown;
        };
        const answered = (win.__answeredSlices ??= new Set());
        for (const message of win.__uiSmokePostedMessages) {
            if (message.type !== 'request-spectrum-slice' || answered.has(message.requestId)) continue;
            answered.add(message.requestId);
            const channels = win.__APP_STATE__.results.find(result => result.filePath === message.filePath)?.channels?.length ?? 1;
            const xs = Array.from({ length: bins }, (_, index) => index * step);
            const lines = Array.from({ length: channels }, (_, channelIndex) => {
                const values = xs.map(() => -80 - channelIndex * 5);
                if (channelIndex === 0) { values[50] = -20; values[100] = -30; values[220] = -40; }
                return { channelIndex, xs, values, level: { unit: 'FS', ref: 1, label: 'dBFS' }, xLimits: [0, 4000], peaks: channelIndex === 0 ? [50, 100] : [] };
            });
            window.postMessage(win.uiSmokeCursorAnswers(message, lines), '*');
        }
    }, [BINS, BIN_HZ] as const);
}

type Guide = { id?: string; at: number; px: number; up?: number; upPx?: number; line?: string };
const guidesOf = async (page: Page): Promise<Guide[]> => laneOf(await seenFigure(page)).guides;
const harmonics = (guides: Guide[]): Array<[string, number]> => guides.filter(guide => guide.id?.startsWith('harmonic:')).map(guide => [guide.id!, guide.at]);

test('a click on the cursor spectrum draws harmonic lines from the peak beside it, and a click on their first line takes them away', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildUiSmokeHtml().replace('<script', TEST_ANSWERS_READS), { waitUntil: 'domcontentloaded' });
    await expect.poll(async () => { await answerSlices(page); return (await page.locator(CURSOR_FIGURE).count()) > 0; }).toBe(true);
    await drawnFigure(page);

    // Each peak the backend found is marked at its point, on its own line.
    const marks = (await guidesOf(page)).filter(guide => guide.id?.startsWith('peak:'));
    expect(marks.map(mark => [mark.at, mark.up])).toEqual([[500, -20], [1000, -30]]);
    expect(new Set(marks.map(mark => mark.line)).size).toBe(1);
    const lane = laneOf(await seenFigure(page));
    for (const mark of marks) {
        expect(mark.upPx).toBeGreaterThanOrEqual(lane.frame.top);
        expect(mark.upPx).toBeLessThanOrEqual(lane.frame.top + lane.frame.height);
    }
    expect(harmonics(await guidesOf(page)), 'no harmonic line before a click').toEqual([]);

    const box = (await page.locator(CURSOR_FIGURE).boundingBox())!;
    const clickAt = async (px: number, py: number): Promise<void> => {
        await page.mouse.click(box.x + px, box.y + py);
        await answerSlices(page);
    };
    // A few pixels beside the 500 Hz mark: the lines start from the mark, not from the bin under the pointer.
    const first = marks[0];
    await clickAt(first.px + 4, first.upPx! + 6);
    await expect.poll(async () => harmonics(await guidesOf(page))).toEqual(Array.from({ length: 8 }, (_, index) => [`harmonic:${index + 1}`, 500 * (index + 1)]));
    expect((await guidesOf(page)).filter(guide => guide.id?.startsWith('harmonic:')).every(guide => guide.line === first.line && guide.upPx === undefined)).toBe(true);

    // The same place again: on their first line, so they are taken away.
    await clickAt(first.px + 4, first.upPx! + 6);
    await expect.poll(async () => harmonics(await guidesOf(page))).toEqual([]);

    // The plot's empty part, far from every point on show (the axis shows −60 to 0 dB: the floor at −80 dB is below it).
    // The figure reads the point under the pointer there, but no line was clicked, so none is drawn (a click meant for
    // nothing, or the first press of a drag let go at once).
    const acrossOf = (hz: number): number => lane.frame.left + lane.frame.width * hz / 4000;
    const [low, high] = [Math.min(...lane.range!.y), Math.max(...lane.range!.y)];
    const upOf = (value: number): number => lane.frame.top + lane.frame.height * (high - value) / (high - low);
    expect(Math.abs(upOf(-20) - first.upPx!), 'the test places a level as the figure does').toBeLessThanOrEqual(1);
    await clickAt(acrossOf(3000), upOf(-10));
    await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await drawnFigure(page);
    expect(harmonics(await guidesOf(page)), 'Rule: only a click on a line starts harmonic lines; one in the plot\'s empty part starts none. Fix: harmonicsAfterClick (charts/cursorSpectrum.ts) and the click in runtime/tracks/cursorSpectrumPanel.ts.').toEqual([]);

    // The steep side of the 1 kHz peak, 20 dB under its top: on the drawn line, further from its points than a read
    // reaches. Beside the mark across, so the lines start from the mark.
    await clickAt(acrossOf(1000) + 1, upOf(-50));
    await expect.poll(async () => harmonics(await guidesOf(page)).map(([, at]) => at)).toEqual([1000, 2000, 3000, 4000]);

    // On the line where no peak is beside the click (the bump at 2.2 kHz has no mark): they start from the bin clicked
    // (its multiples past 4 kHz have no line).
    await clickAt(acrossOf(2200) + 2, upOf(-40) + 3);
    await expect.poll(async () => harmonics(await guidesOf(page)).length).toBe(1);
    const [[id, at]] = harmonics(await guidesOf(page));
    expect(id).toBe('harmonic:1');
    expect(Math.abs(at - 2200)).toBeLessThanOrEqual(2 * BIN_HZ);
});

test('the ▼ peaks button turns the peak marks and their harmonic lines off, and a click then starts none', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildUiSmokeHtml().replace('<script', TEST_ANSWERS_READS), { waitUntil: 'domcontentloaded' });
    await expect.poll(async () => { await answerSlices(page); return (await page.locator(CURSOR_FIGURE).count()) > 0; }).toBe(true);
    await drawnFigure(page);
    const marks = (await guidesOf(page)).filter(guide => guide.id?.startsWith('peak:'));
    expect(marks.length).toBe(2);
    const box = (await page.locator(CURSOR_FIGURE).boundingBox())!;
    const clickMark = async (): Promise<void> => {
        await page.mouse.click(box.x + marks[0].px + 4, box.y + marks[0].upPx! + 6);
        await answerSlices(page);
    };
    await clickMark();
    await expect.poll(async () => harmonics(await guidesOf(page)).length).toBe(8);

    const button = page.locator('[data-action="peak-marks"]');
    await expect(button).toHaveAttribute('aria-pressed', 'true');
    await button.click();
    await answerSlices(page);
    await expect(button).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(async () => (await guidesOf(page)).length, 'Rule: with the peak marks off no mark and no harmonic line is drawn. Fix: togglePeakMarks (runtime/tracks/cursorSpectrumPanel.ts) and cursorSpectrum\'s peaks (charts/cursorSpectrum.ts).').toBe(0);
    await clickMark();
    await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
    await drawnFigure(page);
    expect(await guidesOf(page), 'a click starts no harmonic lines while the marks are off').toEqual([]);

    // On again: the marks come back (the harmonic lines wait for a new click).
    await button.click();
    await answerSlices(page);
    await expect.poll(async () => (await guidesOf(page)).filter(guide => guide.id?.startsWith('peak:')).length).toBe(2);
    expect(harmonics(await guidesOf(page))).toEqual([]);
});

test('the ▼ peaks button is on the cursor spectrum\'s own bar; drawn harmonic lines are named in its header, whose ✕ removes them (#990)', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildUiSmokeHtml().replace('<script', TEST_ANSWERS_READS), { waitUntil: 'domcontentloaded' });
    await expect.poll(async () => { await answerSlices(page); return (await page.locator(CURSOR_FIGURE).count()) > 0; }).toBe(true);
    await drawnFigure(page);
    await expect(page.locator('#spectrum-zoom-toolbar [data-action="peak-marks"]'), 'Rule: the peak marks button sits beside the figure it changes. Fix: resultsPaneHtml.ts (spectrum-zoom-toolbar).').toHaveCount(1);
    await expect(page.locator('#toolbar [data-action="peak-marks"]')).toHaveCount(0);
    const note = page.locator('#spectrum-harmonics');
    await expect(note, 'no harmonic lines yet: no note').toBeHidden();

    const marks = (await guidesOf(page)).filter(guide => guide.id?.startsWith('peak:'));
    const box = (await page.locator(CURSOR_FIGURE).boundingBox())!;
    await page.mouse.click(box.x + marks[0].px + 4, box.y + marks[0].upPx! + 6);
    await answerSlices(page);
    await expect.poll(async () => harmonics(await guidesOf(page)).length).toBe(8);
    await expect(note, 'Rule: drawn harmonic lines are named in the spectrum header. Fix: writeHarmonicsHeader (runtime/tracks/cursorSpectrumPanel.ts).').toBeVisible();
    // The clicked peak is the first mark (500 Hz): the note names it.
    expect(harmonics(await guidesOf(page))[0]).toEqual(['harmonic:1', 500]);
    await expect(note).toContainText('500 Hz');
    // In a narrow pane the words give way: the ✕ stays inside the header, reachable.
    await page.setViewportSize({ width: 520, height: 900 });
    await expect.poll(async () => {
        const header = await page.locator('#spectrum-overlay-header').boundingBox();
        const clear = await note.locator('[data-action="harmonics-clear"]').boundingBox();
        return !!header && !!clear && clear.width > 0 && clear.x + clear.width <= header.x + header.width + 0.5;
    }, 'Rule: the harmonic lines\' ✕ stays whole in a narrow pane. Fix: .spectrum-harmonics CSS (panels/comparisonDocument.ts).').toBe(true);
    await page.setViewportSize({ width: 1200, height: 900 });

    await note.locator('[data-action="harmonics-clear"]').focus();
    await page.keyboard.press('Enter');
    await answerSlices(page);
    await expect.poll(async () => harmonics(await guidesOf(page)).length, 'the ✕ removes the harmonic lines').toBe(0);
    await expect(note).toBeHidden();
    await expect(page.locator('#spectrum-zoom-toolbar [data-action="peak-marks"]'), 'keyboard focus moves to ▼ Peaks, not the page').toBeFocused();
    expect((await guidesOf(page)).filter(guide => guide.id?.startsWith('peak:')).length, 'the peak marks stay').toBe(2);
});

test('harmonic lines stay as the cursor goes to another time, and the header then says which time they are from; a click on a peak there takes them anew (#1155)', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildUiSmokeHtml().replace('<script', TEST_ANSWERS_READS), { waitUntil: 'domcontentloaded' });
    await expect.poll(async () => { await answerSlices(page); return (await page.locator(CURSOR_FIGURE).count()) > 0; }).toBe(true);
    await drawnFigure(page);
    const words = page.locator('#spectrum-harmonics .spectrum-harmonics-text');
    const time = page.locator('#spectrum-cursor-time');
    const clickPeak = async (index: number): Promise<void> => {
        const mark = (await guidesOf(page)).filter(guide => guide.id?.startsWith('peak:'))[index];
        const box = (await page.locator(CURSOR_FIGURE).boundingBox())!;
        await page.mouse.click(box.x + mark.px + 4, box.y + mark.upPx! + 6);
        await answerSlices(page);
    };
    const first = (await time.textContent())!.match(/\d+:\d\d\.\d\d/)![0];
    await clickPeak(0);
    await expect(words).toHaveText('Harmonic lines: multiples of 500 Hz');
    await expect(words, 'nothing to say while they are of the spectrum shown').not.toHaveAttribute('data-hint');

    // The cursor to another time: the lines stay, and the words say where they are from, once the picture of that time
    // is drawn: each change of the words is kept with the time the header then named.
    await page.evaluate(() => {
        const el = document.querySelector('#spectrum-harmonics .spectrum-harmonics-text')!;
        const own = Object.getOwnPropertyDescriptor(Node.prototype, 'textContent')!;
        const log: Array<{ words: string; time: string }> = [];
        (window as typeof window & { __harmonicWords: typeof log }).__harmonicWords = log;
        Object.defineProperty(el, 'textContent', {
            configurable: true,
            get() { return own.get!.call(this) as string; },
            set(value: string) {
                if (value !== own.get!.call(this)) log.push({ words: value, time: document.getElementById('spectrum-cursor-time')?.textContent ?? '' });
                own.set!.call(this, value);
            },
        });
    });
    await drawnRow(page);
    const at = await pointOnLane(page, rowFigure(0), ROW_WAVE, 0.7);
    await page.mouse.click(at.x, at.y);
    await expect.poll(async () => { await answerSlices(page); return time.textContent(); }).not.toContain(first);
    const rule = 'Rule: harmonic lines kept while the cursor goes to another time name the time they were taken from. Fix: writeHarmonicsHeader (runtime/tracks/cursorSpectrumPanel.ts).';
    await expect(words, rule).toHaveText(`Harmonic lines: multiples of 500 Hz (from the spectrum at ${first})`);
    await expect(words).toHaveAttribute('data-hint', /Click a ▼/);
    expect(harmonics(await guidesOf(page))[0], 'the lines themselves stay').toEqual(['harmonic:1', 500]);

    // As the hint says, a click on the ▼ at the same place (a steady tone's) takes them from the spectrum shown now.
    await drawnFigure(page);
    await clickPeak(0);
    await expect(words, 'Rule: a click on a ▼ takes lines of another time anew, also at their own first line. Fix: pointClicked (runtime/tracks/cursorSpectrumPanel.ts).').toHaveText('Harmonic lines: multiples of 500 Hz');
    await expect(words).not.toHaveAttribute('data-hint');
    expect(harmonics(await guidesOf(page)).length).toBe(8);
    // Of the spectrum shown, the same click takes them away as ever.
    await clickPeak(0);
    await expect(page.locator('#spectrum-harmonics')).toBeHidden();

    // Taken here, then on at one more time: a click on another peak takes them anew too.
    await clickPeak(0);
    const third = await pointOnLane(page, rowFigure(0), ROW_WAVE, 0.3);
    await page.mouse.click(third.x, third.y);
    await expect.poll(async () => { await answerSlices(page); return words.textContent(); }).toContain('(from the spectrum at');
    await drawnFigure(page);
    await clickPeak(1);
    await expect(words, 'lines taken from the spectrum shown name no time').toHaveText('Harmonic lines: multiples of 1 kHz');
    await expect(words).not.toHaveAttribute('data-hint');
    const log = await page.evaluate(() => (window as typeof window & { __harmonicWords: Array<{ words: string; time: string }> }).__harmonicWords);
    expect(log.length).toBeGreaterThanOrEqual(4);
    expect(log.filter(entry => entry.time.startsWith(`@ ${/spectrum at ([\d:.]+)/u.exec(entry.words)?.[1]}`)), 'Rule: the words change with the picture, as the header\'s time does. Fix: pictureArrived (runtime/tracks/cursorSpectrumPanel.ts).').toEqual([]);
});
