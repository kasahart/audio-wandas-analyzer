import { expect, settled, test, type Page } from './canvasAudit';
import { backendError, openAlone, ready, said, seen, STR, withRecordings } from './distributionAlone';

/**
 * The row of recordings under the distribution (runtime/entry/distributionRow.ts, docs/display-rules.md R4), through
 * the REAL backend: where the pictures cannot stand at their values every recording is reached, seen and heard there,
 * in the order of the value.
 */
const RULE = 'Rule: where pictures cannot stand at their values, a row under the distribution has every recording, and the middle one, the line on the distribution and what sounds are one recording (docs/display-rules.md R4).';
const FIX = 'Fix: src/webview/runtime/entry/distributionRow.ts';
withRecordings();

interface Row { middle: string; words: string; drawn: string[]; cards: string[]; lineOff: number | null; chosen: string; sounds: string; back: boolean; on: boolean }
/** What the row shows at rest; `lineOff`: how far the line on the distribution is from the middle recording's value (px). */
const row = (page: Page): Promise<Row> => page.evaluate(() => {
    type Inspected = HTMLCanvasElement & { __figureInspect: () => { lanes: Array<{ bins: { dots: Array<{ key: string; px: number }>; ticks: Array<{ key: string; px: number }> } }> } };
    const canvas = document.querySelector<Inspected>('[data-entry-dist-figure] canvas[data-figure]')!, left = canvas.getBoundingClientRect().left;
    const places = new Map(canvas.__figureInspect().lanes.flatMap(lane => [...lane.bins.dots, ...lane.bins.ticks].map(item => [item.key, left + item.px] as const)));
    const base = (key: string | undefined): string => (key ?? '').split('/').at(-1)?.split('#')[0].split('\u0000')[0] ?? '';
    const middle = document.querySelector<HTMLElement>('.entry-leaf.is-chosen'), line = document.querySelector<HTMLElement>('.entry-leaf-marks i.is-chosen:not([hidden])');
    const at = places.get(middle?.dataset.key ?? ''), sound = document.querySelector('audio[data-tiles-sound]')?.getAttribute('src') ?? '';
    return {
        middle: document.querySelector('[data-leaf-name]')?.textContent ?? '', words: document.querySelector('[data-leaf-words]')?.textContent ?? '',
        cards: [...document.querySelectorAll<HTMLElement>('.entry-leaf')].map(card => base(card.dataset.key)), drawn: [...document.querySelectorAll<HTMLElement>('.entry-leaf:has(.is-drawn)')].map(card => base(card.dataset.key)),
        lineOff: line && at !== undefined ? Math.abs(line.getBoundingClientRect().left + 1 - at) : null,
        chosen: document.querySelector('.bottom-controls .bc-at-name')?.textContent ?? '', sounds: sound ? document.querySelector<HTMLElement>('.entry-leaf:has(> i:not([hidden]))')?.dataset.name ?? 'waiting' : '',
        back: !document.querySelector<HTMLElement>('[data-leaf-back]')!.hidden, on: !document.querySelector<HTMLElement>('[data-leaf-on]')!.hidden,
    };
});
/** The row stands at `name`: its words, its line, the recording the bar's ▶ is of, and, `sounds`, its sound. */
async function standsAt(page: Page, name: string, sounds = true): Promise<Row> {
    await expect.poll(async () => { const now = await row(page); return [now.middle, now.chosen, now.lineOff !== null && now.lineOff < 1.5, ...(sounds ? [now.sounds] : [])]; }, { message: `${RULE} ${FIX}` }).toEqual([name, name, true, ...(sounds ? [name] : [])]);
    return row(page);
}
/** The place of a value on the distribution (its `lane`th group), in the window. */
const placeOf = async (page: Page, value: number, lane = 0): Promise<{ x: number; y: number }> => page.evaluate(([at, index]) => {
    type Inspected = HTMLCanvasElement & { __figureInspect: () => { lanes: Array<{ frame: { left: number; top: number; width: number; height: number }; range: { x: [number, number] } }> } };
    const canvas = document.querySelector<Inspected>('[data-entry-dist-figure] canvas[data-figure]')!, own = canvas.getBoundingClientRect(), { frame, range } = canvas.__figureInspect().lanes[index];
    return { x: own.left + frame.left + (at - range.x[0]) / (range.x[1] - range.x[0]) * frame.width, y: own.top + frame.top + 12 };
}, [value, lane] as const);
/** The distribution and the row's pictures are drawn. (Not `settled`: while a recording plays its line moves, and the page never settles.) */
const rest = async (page: Page): Promise<void> => {
    await page.waitForFunction(() => !document.querySelector<HTMLCanvasElement & { __figureInspect: () => { waiting: boolean } }>('[data-entry-dist-figure] canvas[data-figure]')?.__figureInspect().waiting
        && [...document.querySelectorAll('.entry-leaf-picture')].every(picture => picture.classList.contains('is-drawn')));
};
const middleOf = async (page: Page): Promise<{ x: number; y: number; width: number; height: number }> => (await page.locator('.entry-leaf.is-chosen').boundingBox())!;

test('with 70 recordings in view a press or a drag on the distribution, the keys, the wheel, a flick, a neighbour and the ends of the row go along them in the order of the value, and the one it stops at plays; Pictures off takes the row away', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    const { asked, done } = await openAlone(page, 70);
    await expect.poll(async () => { const now = await row(page); return now.cards.length > 2 && now.drawn.length === now.cards.length; }, { timeout: 30_000, message: `${RULE} ${FIX}` }).toBe(true);
    const first = await row(page);
    expect([first.middle, first.words, first.back, first.on, first.sounds]).toEqual(['fan_01.wav', 'score 0.0140845 · All: 1 / 70', false, true, '']);
    expect(new Set(asked()).size, `Rule: only the recordings in the row are read (docs/display-rules.md R4). ${FIX}`).toBe(first.cards.length);
    expect((await seen(page)).pictures, 'none stands at its value').toEqual([]);
    await page.mouse.move(4, 4);
    await expect.poll(() => said(page)).toContain(STR.dsDistLeaf);

    // A press on the distribution: the recording nearest to that value, the table not narrowed.
    const at = await placeOf(page, 40.2 / 71);
    await page.mouse.click(at.x, at.y);
    await standsAt(page, 'fan_40.wav');
    await expect(page.locator('[data-entry-count]')).toHaveText(STR.condCount.replace('{n}', '70'));
    // Dragged across, nothing sounds until it is let go.
    await rest(page);
    const to = await placeOf(page, 20.1 / 71);
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await expect.poll(async () => { const now = await row(page); return [now.middle, now.sounds]; }).toEqual(['fan_20.wav', '']);
    await page.mouse.up();
    await standsAt(page, 'fan_20.wav');
    // A drag given up with Esc goes back to the one it began at, which the table has still chosen.
    await rest(page);
    await page.mouse.move(to.x, to.y);
    await page.mouse.down();
    await page.mouse.move(at.x, at.y, { steps: 6 });
    await expect.poll(async () => (await row(page)).middle).toBe('fan_40.wav');
    await page.keyboard.press('Escape');
    await expect.poll(async () => (await row(page)).middle, { message: `${RULE} A drag given up leaves the recording chosen. ${FIX} toValue` }).toBe('fan_20.wav');
    await page.mouse.up();
    await rest(page);
    expect((await row(page)).middle).toBe('fan_20.wav');

    // The distribution stays drawn while the one with the next recording in its role is on its way.
    await rest(page);
    const lanes = await page.evaluateHandle(() => {
        const seen = { least: 1, on: true };
        const look = (): void => { seen.least = Math.min(seen.least, document.querySelector<HTMLCanvasElement & { __figureInspect: () => { lanes: unknown[] } }>('[data-entry-dist-figure] canvas[data-figure]')?.__figureInspect().lanes.length ?? 0); if (seen.on) requestAnimationFrame(look); };
        look();
        return seen;
    });
    await page.keyboard.press('ArrowRight');
    await standsAt(page, 'fan_21.wav');
    await rest(page);
    expect(await lanes.evaluate(seen => { seen.on = false; return seen.least; }), 'Rule: the distribution is never blank as the row goes on (docs/display-rules.md R4). Fix: keepWhileWaiting in src/webview/screens/distributionFigure.ts').toBe(1);
    await page.keyboard.press('ArrowLeft');
    await standsAt(page, 'fan_20.wav');
    let box = await middleOf(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 120);
    await standsAt(page, 'fan_22.wav');
    // A neighbour pressed comes to the middle.
    box = await middleOf(page);
    await page.mouse.click(box.x + box.width + 40, box.y + box.height / 2);
    await standsAt(page, 'fan_23.wav');
    // The row held and drawn to the left: on to higher values.
    box = await middleOf(page);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 - 420, box.y + box.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => Number((await row(page)).middle.slice(4, 6)), { message: `${RULE} A flick goes along the row. ${FIX}` }).toBeGreaterThan(23);
    await rest(page);

    // The ends: as many as are wholly in view, and none at the last.
    const before = Number((await row(page)).middle.slice(4, 6));
    const whole = await page.evaluate(() => { const tray = document.querySelector('[data-leaf-tray]')!.getBoundingClientRect(); return [...document.querySelectorAll('.entry-leaf')].map(card => card.getBoundingClientRect()).filter(box => box.left >= tray.left - 1 && box.right <= tray.right + 1).length; });
    expect(whole).toBeGreaterThanOrEqual(3);
    await page.locator('[data-action="entry-leaf-on"]').click();
    await expect.poll(async () => Number((await row(page)).middle.slice(4, 6))).toBe(before + whole);
    const end = await placeOf(page, 70 / 71);
    await page.mouse.click(end.x, end.y);
    const last = await standsAt(page, 'fan_70.wav');
    expect([last.back, last.on], 'no way on at the last').toEqual([true, false]);

    // A press on the middle picture plays from there; the line in it goes along with the sound.
    await rest(page);
    box = await middleOf(page);
    await page.mouse.click(box.x + box.width * 0.6, box.y + box.height / 2);
    await expect.poll(() => page.evaluate(() => Number(/#t=([\d.]+)/u.exec(document.querySelector('audio[data-tiles-sound]')?.getAttribute('src') ?? '')?.[1] ?? 0)), { message: `Rule: the middle picture plays from the place pressed (docs/display-rules.md R4). ${FIX} pressed` }).toBeCloseTo(0.6, 1);
    // A double click is no choice: what the click did is taken back.
    await page.mouse.dblclick(at.x, at.y);
    await standsAt(page, 'fan_70.wav', false);
    // Pictures off: no row, and nothing read for one.
    await page.locator('[data-action="entry-pictures"]').uncheck();
    await expect(page.locator('[data-entry-dist-row]')).toBeHidden();
    await settled(page);
    const read = asked().length;
    await page.keyboard.press('ArrowDown');
    await settled(page);
    expect(asked().length, 'without pictures no recording is read for one').toBe(read);
    await done();
});

test('60 recordings, 54 of one value, on a page 390 px wide: the line says they are too close, the row says which of the same value it is at, and the next plays after one ends', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(90_000);
    const { done } = await openAlone(page, 60, { width: 390, height: 844, score: index => (index < 54 ? 0.01 : 0.2 + index / 100) });
    await expect.poll(async () => (await row(page)).words, { timeout: 30_000, message: `${RULE} ${FIX}` }).toBe('score 0.01 · All: 1 / 60 · 1 of 54 with this value');
    await expect.poll(() => page.locator('[data-entry-dist-note]').textContent(), { message: 'Rule: the line says why no picture stands at its value, and what is drawn (docs/display-rules.md R4). Fix: words in src/webview/runtime/entry/distributionUnder.ts' }).toContain(STR.dsDistClose.replace('{as}', STR.dsDistAsCounts));
    await rest(page);
    await page.keyboard.press('ArrowRight');
    await standsAt(page, 'fan_02.wav');
    expect((await row(page)).words).toContain('2 of 54 with this value');
    // Its sound ends, with "Play the next one after" on: the next one of the row plays.
    await page.locator('#bottom-controls [data-bc-more] > summary').click();
    await page.locator('[data-action="entry-tiles-chain"]').check();
    await page.keyboard.press('Escape');
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.locator('audio[data-tiles-sound]').evaluate(element => { element.dispatchEvent(new Event('ended')); });
    await standsAt(page, 'fan_03.wav');
    // With less motion asked for, the next one is in the middle at once.
    await rest(page);
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await page.evaluate(() => {
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
        return new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => {
            const tray = document.querySelector('[data-leaf-tray]')!.getBoundingClientRect(), card = document.querySelector('.entry-leaf.is-chosen')!.getBoundingClientRect();
            resolve([document.querySelector('[data-leaf-name]')!.textContent, Math.abs(card.left + card.width / 2 - tray.left - tray.width / 2) < 1]);
        })));
    }), `Rule: with reduced motion the row changes without sliding (docs/display-rules.md R4). ${FIX}`).toEqual(['fan_04.wav', true]);
    await done();
});

test('in the browser version the row is there for a few recordings too, in groups: a press goes to the group pressed, and a range picked narrows the row', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(90_000);
    const { done } = await openAlone(page, 12, { browser: true, line: index => `line ${index % 3 + 1}` });
    await expect.poll(async () => (await row(page)).words, { timeout: 30_000, message: `${RULE} ${FIX}` }).toMatch(/line 1: 1 \/ 4$/u);
    await rest(page);
    // Nothing chosen yet: ▶ is of the one in the middle.
    await page.keyboard.press('Space');
    await standsAt(page, 'fan_01.wav');
    await page.keyboard.press('Space');
    await expect.poll(async () => (await row(page)).sounds).toBe('');
    // fan_06 (6 / 13) is of the third line.
    const at = await placeOf(page, 6 / 13, 2);
    await page.mouse.click(at.x, at.y);
    await standsAt(page, 'fan_06.wav');
    expect((await row(page)).words).toMatch(/line 3: 2 \/ 4$/u);
    await rest(page);
    const range = async (low: number, high: number): Promise<void> => {
        const [from, to] = [await placeOf(page, low), await placeOf(page, high)];
        await page.keyboard.down('Alt');
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(to.x, to.y, { steps: 5 });
        await page.mouse.up();
        await page.keyboard.up('Alt');
    };
    // Between two neighbours (6 / 13 and 7 / 13) there is no recording.
    await range(6.3 / 13, 6.7 / 13);
    await expect.poll(async () => (await row(page)).words, { message: 'Rule: a range with no recording in it empties the row and breaks nothing (docs/display-rules.md R4). Fix: clear in src/webview/runtime/entry/distributionRow.ts' }).toBe('');
    await expect(page.locator('.entry-leaf')).toHaveCount(0);
    await range(0.5, 0.98);
    await expect.poll(async () => (await row(page)).words, { message: `Rule: a range picked narrows the row as it does the table. Fix: leavesIn in src/webview/runtime/entry/distributionGroups.ts` }).toMatch(/line \d: \d \/ 2$/u);
    await done();
});

test('with the values narrowed, a press or a drag where the filter leaves no recording, and ← / → past the last it leaves, choose and play nothing; the page says so, with the way to clear the filter (#1563)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(90_000);
    const rule = 'Rule: a press where the filter leaves no recording chooses and plays nothing, and the page says so (docs/display-rules.md R4). Fix: toValue in src/webview/runtime/entry/distributionRow.ts, refuse in distributionUnder.ts';
    const { done } = await openAlone(page, 12, { browser: true });
    await expect.poll(async () => (await row(page)).words, { timeout: 30_000 }).toMatch(/1 \/ 12$/u);
    await rest(page);
    const [from, to, inside, outside] = [await placeOf(page, 5.5 / 13), await placeOf(page, 6.5 / 13), await placeOf(page, 6 / 13), await placeOf(page, 11 / 13)];
    await page.keyboard.down('Alt');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await expect.poll(async () => (await row(page)).words).toMatch(/1 \/ 1$/u);
    const off = page.locator('[data-action="entry-dist-unfilter"]'), note = page.locator('[data-entry-dist-note]');
    await expect(off).toBeHidden();
    const ways: Array<[string, () => Promise<void>]> = [
        ['a press', () => page.mouse.click(outside.x, outside.y)],
        ['a drag over the bars', async () => { await page.mouse.move(inside.x, inside.y); await page.mouse.down(); await page.mouse.move(outside.x, outside.y, { steps: 6 }); await page.mouse.up(); }],
        ['→', () => page.keyboard.press('ArrowRight')],
        ['←', () => page.keyboard.press('ArrowLeft')],
    ];
    for (const [what, press] of ways) {
        await rest(page);
        await press();
        await expect(note, `${what}. ${rule}`).toHaveText(STR.dsDistOutside);
        await expect(off, `${what}. ${rule}`).toBeVisible();
        const now = await row(page);
        expect([now.middle, now.sounds], `${what}. ${rule}`).toEqual(['fan_06.wav', '']);
        // A press where it leaves one is as ever, and the line goes.
        await rest(page);
        await page.mouse.click(inside.x, inside.y);
        await standsAt(page, 'fan_06.wav');
        await expect(off).toBeHidden();
        await page.keyboard.press('Space');
        await expect.poll(async () => (await row(page)).sounds).toBe('');
    }
    await page.mouse.click(outside.x, outside.y);
    await off.click();
    await expect(off).toBeHidden();
    await expect.poll(async () => (await row(page)).words, { message: rule }).toMatch(/\/ 12$/u);
    await rest(page);
    await page.mouse.click(outside.x, outside.y);
    await standsAt(page, 'fan_11.wav');
    // A range up to the highest value: past that recording there is none that the filter took away, and nothing is said.
    const end = await placeOf(page, 12.9 / 13), last = await placeOf(page, 12 / 13);
    await page.keyboard.down('Alt');
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(end.x, end.y, { steps: 5 });
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await expect.poll(async () => (await row(page)).words).toMatch(/ \/ 7$/u);
    await rest(page);
    await page.mouse.click(last.x, last.y);
    await standsAt(page, 'fan_12.wav');
    await rest(page);
    await page.keyboard.press('ArrowRight');
    await expect(off, 'Rule: → at the last recording says nothing of the filter where it took none away past it (docs/display-rules.md R4). Fix: leftOutPast in src/webview/runtime/entry/distributionGroups.ts').toBeHidden();
    await done();
});
