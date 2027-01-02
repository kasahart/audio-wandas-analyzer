import { expect, test, type Page } from '@playwright/test';
import { fillTemplate, getStrings } from '../../shared/i18n/strings';
import { openStaticPage } from './staticPage';
import { showView } from './viewSwitch';

/**
 * A press in the list looks, ＋ adds, the cells compare (#1589, docs/design-spec.md D11): beside the tracks a press shows
 * one recording under them for now, the next takes its place; everywhere else it only chooses.
 */
const STR = getStrings('en');
const RULE = 'Rule: a press in the list changes neither the tracks nor what is compared; beside the tracks it shows one recording under them for now (docs/design-spec.md D11). Fix: press() in src/webview/runtime/entry/entryCompared.ts, look() in src/webview/runtime/tracks/trackActions.ts';
const fan = (n: number): string => `fan-${String(n).padStart(2, '0')}.wav`;
const rowOf = (page: Page, n: number) => page.locator(`.entry-row[data-key$="${fan(n)}"]`);
const names = (page: Page, which: string): Promise<string[]> => page.locator(which).evaluateAll(rows => rows.map(row => row.getAttribute('data-file-path')!.split('/').pop()!));
const tracks = (page: Page) => names(page, '.track-row:not(.is-passing)');
const temporary = (page: Page) => names(page, '.track-row.is-passing');
const marked = (page: Page) => page.locator('.entry-row').evaluateAll(rows => rows.filter(row => row.querySelector('[data-action="entry-row-track"]')?.getAttribute('aria-checked') === 'true').map(row => row.getAttribute('data-key')!.split('/').pop()!));
const given = (page: Page) => page.locator('#bottom-controls [data-action="role-chip"]').evaluateAll(chips => chips.map(chip => chip.textContent));
const shot = async (page: Page, name: string): Promise<void> => { if (process.env.AWA_SHOT) await page.screenshot({ path: `${process.env.AWA_SHOT}/temporary-${name}.png` }); };

/** The twelve fans beside the tracks, of which `on` are tracks. */
async function open(page: Page, on: readonly number[]): Promise<void> {
    await openStaticPage(page);
    await page.locator('#empty-state [data-sample-set="inspect"]').click();
    // (The tour arranges the list as it starts: it is waited for, and closed.)
    await page.locator('#sample-note [data-action="sample-note-close"]').click();
    await showView(page, 'table');
    await expect(rowOf(page, 12)).toBeVisible();
    await expect.poll(async () => { const marks = await marked(page); return marks.length > 0 && (await tracks(page)).length === marks.length; }, { timeout: 15_000 }).toBe(true);
    for (const name of await marked(page)) await page.locator(`.entry-row[data-key$="${name}"] [data-action="entry-row-track"]`).click();
    for (const n of on) await rowOf(page, n).locator('[data-action="entry-row-track"]').click();
    await expect.poll(() => tracks(page), { timeout: 20_000 }).toEqual(on.map(fan));
    await showView(page, 'tracks');
}
/** The list, opened over the tracks where it is not beside them. */
async function press(page: Page, n: number): Promise<void> {
    if (!await rowOf(page, n).isVisible()) await page.locator('#selection-list-button').click();
    await rowOf(page, n).locator('.entry-nm').click();
}

for (const size of [{ width: 1400, height: 900 }, { width: 800, height: 900 }]) {
    test(`seven recordings pressed in turn beside the tracks leave them as they were, with the last one shown under them (${size.width} px)`, async ({ page }) => {
        test.setTimeout(120_000);
        await page.setViewportSize(size);
        await open(page, [1, 2]);
        const before = await given(page);
        for (const n of [3, 4, 5, 6, 7, 8, 9]) {
            await press(page, n);
            await expect.poll(() => temporary(page), { message: RULE, timeout: 15_000 }).toEqual([fan(n)]);
            expect([await tracks(page), await marked(page), await given(page)], RULE).toEqual([[fan(1), fan(2)], [fan(1), fan(2)], before]);
        }
        const row = page.locator('.track-row.is-passing');
        await expect(row, `${RULE}: it comes into sight`).toBeInViewport();
        if (size.width < 900) await expect(rowOf(page, 9), 'Rule: over a narrow page the list gives way to what a press shows. Fix: the press on a row in src/webview/runtime/entry/entryRuntime.ts').toBeHidden();
        expect(await names(page, '.track-row'), `${RULE}: under the tracks`).toEqual([fan(1), fan(2), fan(9)]);
        await expect(row.locator('.track-passing-word')).toHaveText(STR.trackPassing);
        await expect(page.locator('.tracks-count')).toContainText(fillTemplate(STR.tracksAndPassing, { n: 2 }));
        await shot(page, String(size.width));
        // A track pressed is gone to, and the temporary one stays.
        await press(page, 1);
        expect([await tracks(page), await temporary(page)], RULE).toEqual([[fan(1), fan(2)], [fan(9)]]);
    });
}

test('it becomes a track by Keep, by ＋, by Enter or by a number, each taken back by ↶; × closes it; ↑ and ↓ show what they rest on', async ({ page }) => {
    test.setTimeout(150_000);
    await open(page, [1, 2]);
    const on = (...now: number[]) => expect.poll(async () => [await tracks(page), await temporary(page)], { message: RULE, timeout: 15_000 }).toEqual([now.slice(0, now.indexOf(0)).map(fan), now.slice(now.indexOf(0) + 1).map(fan)]);
    const kept: Array<[string, () => Promise<void>]> = [
        ['Keep', () => page.locator('.track-row.is-passing [data-action="track-keep"]').click()],
        ['＋', () => rowOf(page, 5).locator('[data-action="entry-row-track"]').click()],
        ['Enter', () => page.keyboard.press('Enter')],
        ['a number', () => rowOf(page, 5).locator('[data-action="entry-row-slot"][data-slot="2"]').click()],
    ];
    for (const [how, keep] of kept) {
        await press(page, 5);
        await on(1, 2, 0, 5);
        await keep();
        await on(1, 2, 5, 0);
        await expect(page.locator('.track-passing'), `${how}. ${RULE}`).toHaveCount(0);
        await page.keyboard.press('Control+z');
        await on(1, 2, 0, 5);
    }
    await page.locator('.track-row.is-passing [data-action="remove-track"]').click();
    await on(1, 2, 0);
    await press(page, 5);
    await on(1, 2, 0, 5);
    for (const key of ['ArrowDown', 'ArrowDown']) await page.keyboard.press(key);
    await on(1, 2, 0, 7);
    await page.keyboard.press('ArrowUp');
    await on(1, 2, 0, 6);
    // Ctrl+click goes on adding.
    await rowOf(page, 8).locator('.entry-nm').click({ modifiers: ['Control'] });
    await on(1, 2, 8, 0, 6);
});

test('in Table, in Tiles and beside Compare a press only chooses, and shows nothing under the tracks', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, [1, 2]);
    await rowOf(page, 1).locator('[data-action="entry-row-slot"][data-slot="0"]').click();
    await rowOf(page, 2).locator('[data-action="entry-row-slot"][data-slot="1"]').click();
    const before = await given(page);
    for (const view of ['table', 'tiles', 'compare'] as const) {
        await showView(page, view);
        for (const n of [3, 4, 5]) await (view === 'tiles' ? page.locator(`.entry-tile[data-key$="${fan(n)}"] .entry-tile-caption`) : rowOf(page, n).locator('.entry-nm')).click();
        expect([await names(page, '.track-row'), await given(page)], `${view}. ${RULE}`).toEqual([[fan(1), fan(2)], before]);
    }
});

test('with the eight tracks taken a press only chooses, and the line offers to take off those without a number; a track added takes the temporary one\'s place', async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, [1, 2, 3, 4, 5, 6, 7]);
    await press(page, 11);
    await expect.poll(() => temporary(page), { timeout: 15_000 }).toEqual([fan(11)]);
    await rowOf(page, 8).locator('[data-action="entry-row-track"]').click();
    await expect.poll(async () => [(await tracks(page)).length, await temporary(page)], { message: RULE, timeout: 15_000 }).toEqual([8, []]);
    await expect(page.locator('#left-out-note'), `${RULE}: nothing asked for was left out`).toBeHidden();
    await press(page, 12);
    const room = page.locator('#left-out-note [data-action="left-out-room"]');
    await expect(room, RULE).toHaveText(fillTemplate(STR.looseMakeRoom, { n: 8, names: fan(12) }), { timeout: 15_000 });
    expect([(await tracks(page)).length, await temporary(page)], RULE).toEqual([8, []]);
    await expect(page.locator('#a11y-announce'), 'Rule: nothing is said to be shown that is not. Fix: leftOut in src/webview/runtime/comparisonRuntime.ts').toHaveText(fillTemplate(STR.entryChosenOnly, { name: fan(12) }));
    await shot(page, 'full');
});
