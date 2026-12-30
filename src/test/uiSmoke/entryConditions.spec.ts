import { expect, test, type Page } from './canvasAudit';
import { entry100Metadata, entry100Results, openConditions, openEntry, pickCsv, type ScannedFile } from './entryHelpers';
import { getStrings } from '../../shared/i18n/strings';
import { MORE_MENU, pressInMenu, showView } from './viewSwitch';

/**
 * The folder screen's row of conditions (runtime/entry/entryConditions.ts): one row of what applies to the arrangement on
 * screen, as short labelled choices; what has no room waits in the "…" menu at the row's end and is used from there.
 */
const RULE = 'Rule: the folder screen\'s conditions are one row of what applies to the arrangement on screen (one line from 1360 px, two at most below, three in a narrow side panel); what has no room is in its "…" menu, never out of reach.';
const FIX = 'Fix: src/webview/runtime/entry/entryConditions.ts (layout, conditionsToMove), the row\'s markup in entryTableHtml.ts (data-for, data-keep) and its styles in entryScreenStyles.ts (.entry-cond-items)';

let scanned: ScannedFile[] | undefined;
test.beforeAll(() => { scanned = entry100Results(); });

interface Row { stop: string; row: string[]; more: string[]; lines: number; outside: string[]; overlaps: string[] }
/** The row as a person sees it: the conditions in it, those in the menu, the lines its controls stand on, and any control cut by the bar's edge or lying over another. */
const seen = (page: Page): Promise<Row> => page.evaluate(() => {
    const screen = document.getElementById('entry-screen')!;
    const items = screen.querySelector<HTMLElement>('[data-entry-cond-items]')!;
    const bar = screen.querySelector<HTMLElement>('[data-entry-conds]')!.getBoundingClientRect();
    const shown = (element: Element): boolean => element.getClientRects().length > 0 || (getComputedStyle(element).display === 'contents' && element.childElementCount > 0);
    const row = [...items.querySelectorAll<HTMLElement>(':scope > [data-cond]')].filter(shown).map(item => item.dataset.cond ?? '');
    const more = [...screen.querySelectorAll<HTMLElement>('[data-entry-more-over] > [data-cond]')].map(item => item.dataset.cond ?? '');
    const controls = [...screen.querySelectorAll<HTMLElement>('[data-entry-conds] > [data-entry-cond-items] :is(button, select, input, [data-entry-count], [data-trend-state], [data-trend-usual]), [data-entry-conds] > button, [data-entry-conds] > details > summary')]
        .filter(element => element.getClientRects().length > 0 && element.getBoundingClientRect().width > 0 && (element.tagName !== 'SPAN' || (element.textContent ?? '').trim() !== ''))
        .map(element => ({ name: element.getAttribute('data-action') ?? element.tagName.toLowerCase(), box: element.getBoundingClientRect(), inRow: items.contains(element) }));
    const centres = [...new Set(controls.filter(control => control.inRow).map(control => Math.round((control.box.top + control.box.height / 2) / 8)))];
    const outside = controls.filter(control => control.box.right > bar.right + 0.5 || control.box.left < bar.left - 0.5).map(control => control.name);
    const overlaps: string[] = [];
    controls.forEach((a, at) => controls.slice(at + 1).forEach(b => {
        const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left), down = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (across > 1 && down > 1) overlaps.push(`${a.name} / ${b.name}`);
    }));
    return { stop: screen.dataset.stop ?? '', row, more, lines: centres.length, outside, overlaps };
});
const goTo = async (page: Page, stop: string): Promise<void> => {
    await page.locator(`#arrange-switch [data-stop="${stop}"]`).click();
    await expect(page.locator('#entry-screen'), `${RULE} ${FIX}`).toHaveAttribute('data-stop', stop);
};
/** Sets a select of the conditions where it is: in the row, or in the "…" menu while the row has no room for it. */
const choose = async (page: Page, action: string, value: string): Promise<void> => {
    const select = page.locator(`[data-action="${action}"]`);
    const waiting = !(await select.isVisible());
    if (waiting) await page.locator(`${MORE_MENU} > summary`).click();
    await select.selectOption(value);
    if (waiting) await page.locator(`${MORE_MENU} > summary`).click();
};
const withCsv = async (page: Page): Promise<void> => {
    await pickCsv(page, 'motor.csv', entry100Metadata());
    await choose(page, 'entry-value', 'csv:temp_c');
    await choose(page, 'entry-group', 'csv:line');
};
/** By the column's ▾, or beside the tracks (where the channel's narrow column has none) by ＋. */
const filterCh = async (page: Page): Promise<void> => {
    const head = page.locator('th[data-column="ch"] [data-action="entry-fhead"]');
    if (await head.isVisible()) await head.click();
    else {
        await page.locator('[data-action="entry-fadd"]').click();
        await page.locator('[data-action="entry-fcol"]').selectOption('ch');
    }
    await page.locator('[data-entry-fvalue="1"]').uncheck();
    await page.locator('[data-action="entry-fok"]').click();
    await expect(page.locator('[data-testid="fchip"]')).toHaveCount(1);
};

for (const language of ['en', 'ja'] as const) {
    test(`each arrangement of the folder has its own conditions on one line at 1400 px and two at most at 900 px, none cut or over another (${language})`, async ({ page }) => {
        test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
        await openEntry(page, scanned!, { language });
        await withCsv(page);
        await filterCh(page);
        const expected: Record<string, { has: string[]; not: string[] }> = {
            table: { has: ['value', 'sort', 'group', 'filters'], not: ['count', 'tile-size', 'tile-ranges', 'trend-state'] },
            tiles: { has: ['count', 'value', 'sort', 'group', 'tile-size'], not: ['trend-state'] },
            distribution: { has: ['count', 'value', 'group', 'filters'], not: ['sort', 'tile-size', 'tile-chain', 'trend-state'] },
            trend: { has: ['trend-state'], not: ['value', 'sort', 'group', 'count', 'tile-size', 'filters'] },
        };
        for (const [width, height, allowed] of [[1400, 900, 1], [900, 700, 2]] as const) {
            await page.setViewportSize({ width, height });
            for (const stop of ['table', 'tiles', 'distribution', 'trend'] as const) {
                await goTo(page, stop);
                const where = `${stop}, ${width} px, ${language}`;
                await expect.poll(async () => (await seen(page)).lines, { message: `${RULE} (${where}) ${FIX}` }).toBeLessThanOrEqual(allowed);
                const now = await seen(page);
                expect(now.lines, `the row is there (${where})`).toBeGreaterThanOrEqual(1);
                const reachable = [...now.row, ...now.more];
                for (const name of expected[stop].has) expect(reachable, `${RULE} "${name}" applies to ${where}. ${FIX}`).toContain(name);
                for (const name of expected[stop].not) expect(reachable, `"${name}" does not apply to ${where}: it is not offered there. Fix: its data-for in entryTableHtml.ts`).not.toContain(name);
                expect(now.outside, `Rule: no control of the row is cut by its edge (${where}). ${FIX}`).toEqual([]);
                expect(now.overlaps, `Rule: no control of the row lies over another (${where}). ${FIX}`).toEqual([]);
                // The value and the filters are what a person looks for first: they stay in the row itself here.
                if (stop !== 'trend') expect(now.row, `the value stays in the row (${where})`).toContain('value');
            }
        }
        // The filter in effect is said as a chip in the row, wide or at 900 px (the state is in sight).
        await goTo(page, 'table');
        await expect(page.locator('[data-entry-cond-items] [data-testid="fchip"]'), `Rule: a filter in effect shows as a chip in the row. ${FIX}`).toBeVisible();
    });
}

test('the order of the rows is chosen in the row, and follows a press on a column\'s head; the tiles lie in the same order', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const STR = getStrings('en');
    await openEntry(page, scanned!);
    await withCsv(page);
    await openConditions(page);
    const sort = page.locator('[data-action="entry-sort"]');
    await expect(sort).toHaveValue('name:up');
    const firstValue = (): Promise<string> => page.locator('[data-entry-rows] tr.entry-row').nth(1).locator('td.entry-col-value').innerText();
    const values = async (): Promise<number[]> => (await page.locator('[data-entry-rows] tr.entry-row td.entry-col-value').allInnerTexts()).map(text => Number(text.replace('−', '-'))).filter(Number.isFinite);
    await sort.selectOption('value:down');
    await expect(page.locator('th.entry-col-value'), `Rule: the row's order is the table's own: its head says it. Fix: entryRuntime.ts (the change handler of [data-action="entry-sort"])`).toHaveAttribute('aria-sort', 'descending');
    const down = await values();
    expect(down.slice(0, 10), 'highest first').toEqual([...down.slice(0, 10)].sort((a, b) => b - a));
    const top = await firstValue();
    // A press on a head changes the order: the row's choice says the same.
    await page.locator('[data-action="entry-fsort"][data-sort="value"]').click();
    await expect(sort, `Rule: the row shows the state in effect. Fix: entryRuntime.ts paint() writes the sort select`).toHaveValue('value:up');
    expect(await firstValue()).not.toBe(top);
    // In the tiles there is no head to press: the same choice orders them.
    await goTo(page, 'tiles');
    await expect(sort).toBeVisible();
    await sort.selectOption('name:down');
    const tileNames = (): Promise<string[]> => page.locator('.entry-tile').evaluateAll(tiles => tiles.map(tile => ({ box: tile.getBoundingClientRect(), name: tile.querySelector('.entry-tile-name')?.getAttribute('title') ?? '' })).sort((a, b) => a.box.top - b.box.top || a.box.left - b.box.left).slice(0, 4).map(tile => tile.name));
    await expect.poll(async () => { const names = await tileNames(); return names.length === 4 && names.join('|') === [...names].sort((a, b) => b.localeCompare(a, 'en', { numeric: true })).join('|'); },
        { message: 'Rule: the tiles lie in the table\'s order. Fix: entryRuntime.ts tileRows()' }).toBe(true);
    // How many recordings are listed is said where there is no table head to say it.
    await expect(page.locator('[data-entry-count]')).toHaveText(new RegExp(STR.condCount.replace('{n}', '\\d+')));
});

test('beside the tracks the narrow row keeps three lines at most: the rest waits in "…", is set from there, and a filter there is counted in the row', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const STR = getStrings('en');
    await page.setViewportSize({ width: 1000, height: 700 });
    await openEntry(page, scanned!, { docked: true });
    await withCsv(page);
    await filterCh(page);
    await page.evaluate(() => { const dock = document.getElementById('entry-dock'); if (dock) { dock.style.width = '260px'; dock.style.flex = 'none'; } });
    await expect.poll(async () => (await seen(page)).lines, { message: `${RULE} ${FIX}` }).toBeLessThanOrEqual(3);
    const narrow = await seen(page);
    expect(narrow.outside, `Rule: no control of the row is cut by the panel's edge. ${FIX}`).toEqual([]);
    expect(narrow.overlaps).toEqual([]);
    expect(narrow.more.length, 'a panel this narrow has conditions waiting in the menu').toBeGreaterThan(0);
    const summary = page.locator(`${MORE_MENU} > summary`);
    await expect(summary, 'Rule: the "…" says it holds conditions of this arrangement. Fix: entryConditions.ts layout() (is-holding)').toHaveClass(/is-holding/);
    // Every condition of the table is in the row or in the menu.
    for (const name of ['value', 'sort', 'group', 'filters']) expect([...narrow.row, ...narrow.more], `${RULE} ${name}. ${FIX}`).toContain(name);
    // A condition waiting in the menu is set there, and the menu stays to set it again.
    const waiting = narrow.more.includes('sort') ? 'sort' : narrow.more.find(name => name === 'group' || name === 'value');
    expect(waiting, `a select waits in the menu: ${narrow.more.join(', ')}`).toBeTruthy();
    await summary.click();
    const menu = page.locator('[data-entry-more-pop]');
    await expect(menu).toBeVisible();
    // (It is moved inside in the <details>' toggle event, which the browser sends just after it has opened.)
    await expect.poll(async () => (await menu.boundingBox())!.x, 'the menu is inside the window. Fix: conditionRow.ts onToggle').toBeGreaterThanOrEqual(0);
    const box = (await menu.boundingBox())!;
    expect(box.x + box.width).toBeLessThanOrEqual(1000);
    if (waiting === 'sort') {
        await menu.locator('[data-action="entry-sort"]').selectOption('ch:down');
        await expect(page.locator('th[data-column="ch"]')).toHaveAttribute('aria-sort', 'descending');
        await expect(menu, 'Rule: a condition set in the menu leaves the menu open to set it again. Fix: entryRuntime.ts (the screen\'s click handler closes it for .entry-more-group only)').toBeVisible();
    }
    // The filters wait there too in a panel this narrow: a short word in the row counts them and opens the menu.
    if (narrow.more.includes('filters')) {
        await page.keyboard.press('Escape');
        await expect(menu).toBeHidden();
        await expect(summary, 'Esc gives the focus back to the "…"').toBeFocused();
        const brief = page.locator('[data-action="entry-filters-brief"]');
        await expect(brief, `Rule: filters in effect stay in sight as a count. ${FIX}`).toHaveText(STR.condFilters.replace('{n}', '1'));
        await brief.click();
        await expect(menu.locator('[data-testid="fchip"]')).toBeVisible();
        await menu.locator('[data-action="entry-fchip-clear"]').click();
        await expect(page.locator('[data-testid="fchip"]')).toHaveCount(0);
    }
    // A press outside closes it; no switch of arrangement is in it or in the row (the switch at the top goes between them).
    if (!(await menu.isVisible())) await summary.click();
    await expect(menu.locator('[data-action="entry-calibrate-all"]')).toBeVisible();
    await page.mouse.click(800, 420);
    await expect(menu).toBeHidden();
    for (const gone of ['entry-view-table', 'entry-view-tiles', 'entry-trend', 'entry-maximize']) await expect(page.locator(`#entry-screen [data-action="${gone}"]`), `Rule: the switch is the only way by pointer between the arrangements: ${gone} is gone. Fix: entryTableHtml.ts`).toHaveCount(0);
});

test('in a narrow window the rows\' file names are told apart: the tools not shown take no room, and a name is cut before the part that differs', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const files: ScannedFile[] = scanned!.slice(0, 12).map((file, index) => ({ ...file, filePath: `/m/fan-${String(index + 1).padStart(2, '0')}.wav` }));
    for (const language of ['en', 'ja']) {
        await page.setViewportSize({ width: 500, height: 700 });
        await openEntry(page, files, { language });
        await withCsv(page);
        for (const width of [500, 420, 360]) {
            await page.setViewportSize({ width, height: 700 });
            const hidden = (): Promise<Array<string | null>> => page.locator('[data-entry-rows] tr.entry-row').evaluateAll(rows => rows.flatMap(row => {
                const cell = row.querySelector('td.entry-name')!.getBoundingClientRect(), name = row.querySelector('.entry-nm')!, tail = name.querySelector('.entry-nm-tail');
                const inSight = tail !== null && tail.getBoundingClientRect().width > 0 && tail.getBoundingClientRect().right <= Math.min(cell.right, name.getBoundingClientRect().right) + 0.5;
                return inSight ? [] : [name.getAttribute('title')];
            }));
            // (The names are cut again a frame after the width changed.)
            await expect.poll(hidden, `Rule: "fan-01.wav" and "fan-12.wav" are not both "fan-…" (${language}, ${width} px). Fix: entryTableStyles.ts (.entry-rbtn.is-hover, 760 px or less) and nameTail.ts`).toEqual([]);
        }
    }
});

test('over the whole window the table names every file at any width, the row under the mouse too: the other columns give way', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const files: ScannedFile[] = scanned!.slice(0, 12).map((file, index) => ({ ...file, filePath: `/m/fan-${String(index + 1).padStart(2, '0')}.wav` }));
    await openEntry(page, files, { language: 'ja' });
    await withCsv(page);
    await goTo(page, 'table');
    await expect(page.locator('#entry-screen')).toHaveClass(/is-max/);
    const row = page.locator('[data-entry-rows] tr.entry-row').nth(1);
    /** The parts of the name that are cut or outside its cell. */
    const cut = () => row.evaluate(line => {
        const cell = line.querySelector('td.entry-name')!.getBoundingClientRect();
        return [...line.querySelectorAll<HTMLElement>('.entry-nm-head, .entry-nm-tail')].filter(part => part.scrollWidth > part.clientWidth + 1 || part.getBoundingClientRect().right > cell.right + 0.5).map(part => part.textContent);
    });
    // The distribution stands beside the table from 961 px on, so the table's own box is narrowest just above it.
    for (const width of [800, 860, 881, 950, 961, 1000, 1080, 1150, 1200, 1250, 1301, 1360, 1440]) {
        await page.setViewportSize({ width, height: 800 });
        const why = `Rule: a row always says which file it is (${width} px). Fix: entryTableStyles.ts, @container entry-table: narrow or hide another column`;
        await page.mouse.move(2, 2);
        await expect.poll(cut, { message: why }).toEqual([]);
        await row.locator('.entry-nm').hover();
        await expect.poll(cut, { message: `${why} (under the mouse)` }).toEqual([]);
    }
});

test('in a window as narrow as a side panel no condition is cut or under another, and the table still names its files', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await page.setViewportSize({ width: 560, height: 800 });
    await openEntry(page, scanned!, { language: 'ja' });
    await withCsv(page);
    for (const width of [800, 760, 560, 420, 320]) {
        await page.setViewportSize({ width, height: 800 });
        for (const stop of ['trend', 'distribution', 'table', 'tiles']) {
            await goTo(page, stop);
            await expect.poll(async () => { const now = await seen(page); return [...now.outside, ...now.overlaps]; }, { message: `${RULE} (${stop}, ${width} px) ${FIX}` }).toEqual([]);
        }
        await goTo(page, 'table');
        const name = await page.locator('th[data-column="name"]').evaluate(head => head.getBoundingClientRect().width);
        expect(name, `Rule: the table always says which file a row is (${width} px). Fix: entryTableStyles.ts, the columns of a window 760 px wide or less`).toBeGreaterThan(width >= 420 ? 90 : 40);
    }
});

test('the recordings come first: the distribution is beside a wide table alone until it is asked for, a narrow window shows 12 rows, and beside the tracks the list is the names also from the tiles (D02, D05)', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const rule = 'Rule: the list of recordings comes first (docs/display-rules.md R10). Fix: src/webview/runtime/entry/entryRuntime.ts distributionWith, comparisonRuntime.ts tilesLeft';
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEntry(page, scanned!, { language: 'en' });
    await withCsv(page);
    await openConditions(page);
    const distribution = page.locator('[data-entry-dist]'), wanted = page.locator('[data-action="entry-dist-beside"]');
    await expect(distribution, rule).toBeVisible();
    await expect(wanted).toBeChecked();
    for (const [width, height] of [[900, 700], [390, 800]]) {
        await page.setViewportSize({ width, height });
        await expect(distribution, `${rule} (${width} px)`).toBeHidden();
        const inView = (): Promise<number> => page.locator('[data-entry-rows] tr.entry-row').evaluateAll(rows => {
            const box = rows[0].closest('.entry-table-wrap')!.getBoundingClientRect();
            return rows.filter(row => { const own = row.getBoundingClientRect(); return own.top >= box.top && own.bottom <= box.bottom + 1; }).length;
        });
        await expect.poll(inView, `${rule} (${width} px)`).toBeGreaterThanOrEqual(12);
    }
    // Asked for in the narrow window it is there, and stays asked for.
    await page.setViewportSize({ width: 900, height: 700 });
    await pressInMenu(wanted);
    await expect(distribution).toBeVisible();
    await expect(page.locator('[data-entry-dist-figure] canvas[data-figure]')).toBeVisible();
    await pressInMenu(wanted);
    await expect(distribution).toBeHidden();
    // Off is kept too: a wide window does not bring it back by itself.
    await page.setViewportSize({ width: 1400, height: 900 });
    await expect(distribution).toBeHidden();
    // From the tiles to the tracks: names at the left; back among the tiles the tiles are there.
    await goTo(page, 'tiles');
    await showView(page, 'tracks');
    await expect(page.locator('[data-entry-tiles]'), rule).toBeHidden();
    await expect(page.locator('#entry-dock tr.entry-row').first(), rule).toBeVisible();
    // Back by the list's own bar (a double click makes it fill the window), and by the row at the top.
    await page.locator('#entry-screen .entry-bar').dispatchEvent('dblclick');
    await expect(page.locator('#entry-screen')).toHaveClass(/is-max/);
    await expect(page.locator('[data-entry-tiles]'), rule).toBeVisible();
    await showView(page, 'tracks');
    await expect(page.locator('[data-entry-tiles]'), rule).toBeHidden();
    await goTo(page, 'tiles');
    await expect(page.locator('[data-entry-tiles]')).toBeVisible();
});
