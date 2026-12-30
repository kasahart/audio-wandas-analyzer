import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Locator, type Page } from './canvasAudit';
import { buildUiSmokeHtml } from './buildHtml';
import { entry100Results, openEntry, type ScannedFile } from './entryHelpers';
import { getStrings } from '../../shared/i18n/strings';
import { showView } from './viewSwitch';

/**
 * The switch at the top (runtime/arrange/arrangeSwitch.ts): the arrangements of the same recordings as a row of named segments. It
 * moves the screens' own states and keeps none, so what the screens hold (slots, the picked row, zoom, cursor, loop)
 * is as it was after any round trip, and no recording is read again.
 */
const RULE = 'Rule: the switch at the top shows the arrangement on screen and goes to another without reading anything again.';
const FIX = 'Fix: src/webview/runtime/arrange/arrangeSwitch.ts and arrangements.ts beside it (now, goTo)';

let scanned: ScannedFile[] | undefined;
test.beforeAll(() => { scanned = entry100Results(); });

type Posted = { type: string; requestId?: string; filePaths?: string[] };
const posted = (page: Page): Promise<Posted[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Posted[] }).__uiSmokePostedMessages);
const count = async (page: Page, ...types: string[]): Promise<number> => (await posted(page)).filter(message => types.includes(message.type)).length;
type Rendered = { zoomStart: number; zoomEnd: number; cursorNorm: number; contentType: string; entry: { open: boolean; slots: Array<string | null>; focused: string | null; sort: unknown; filters: unknown; value: string; group: string } };
const rendered = (page: Page): Promise<Rendered> => page.evaluate(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actionId: 'arrange-snapshot', actions: [] } }));
    const messages = (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; renderedUi: unknown }> }).__uiSmokePostedMessages;
    return messages.filter(message => message.type === 'comparison-panel-test-snapshot').at(-1)!.renderedUi as never;
});
const switcher = (page: Page): Locator => page.locator('#arrange-switch');
const stop = (page: Page, name: string): Locator => page.locator(`#arrange-switch [data-stop="${name}"]`);
const onStop = (page: Page, name: string): Promise<void> => expect(switcher(page), `${RULE} ${FIX}`).toHaveAttribute('data-stop', name);
/** Where the plate lies and where each stop's name is centred, in the window's px. */
const places = (page: Page) => page.evaluate(() => {
    const centre = (element: Element): number => { const box = element.getBoundingClientRect(); return box.left + box.width / 2; };
    return {
        plate: centre(document.querySelector('#arrange-switch [data-arrange-plate]')!),
        stops: Object.fromEntries([...document.querySelectorAll<HTMLElement>('#arrange-switch [data-stop]')].map(item => [item.dataset.stop!, centre(item)])),
        y: document.querySelector('#arrange-switch [role="radiogroup"]')!.getBoundingClientRect().top + 16,
    };
});

test('the switch goes between the folder\'s arrangements and the tracks by a press or [ and ], follows Esc and a double click on the row of conditions, and the table keeps its slots and picked row', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const recipe = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8'));
    // (Only recordings that can be read: the screen reads a header that failed again 5 s later, by the clock and not by the switch.)
    await openEntry(page, scanned!.filter(file => file.result.ok !== false), { recipe });
    await onStop(page, 'table');
    await expect(stop(page, 'table')).toHaveAttribute('aria-checked', 'true');
    // A picked row with the role Compare 1: what the table holds before the round trip.
    // (A recording's first row: the tiles show a recording by its first listed row, and pick that one.)
    await page.locator('[data-entry-rows] tr.entry-row').nth(2).locator('td').nth(1).click();
    await page.keyboard.press('1');
    await expect.poll(async () => (await rendered(page)).entry.slots[1]).toBeTruthy();
    // A digit pressed while a name of the switch still has the focus (just gone to by Enter) is the picked row's role too.
    const table = stop(page, 'table');
    await table.focus();
    await page.keyboard.press('Enter');
    await table.focus();
    await page.keyboard.press('2');
    await expect.poll(async () => { const { slots } = (await rendered(page)).entry; return [!!slots[1], !!slots[2]]; }, 'Rule: 0–3 give the picked row a role on the table; the switch uses no digit. Fix: entryRuntime.ts ownKeys').toEqual([false, true]);
    await page.keyboard.press('1');
    await expect.poll(async () => (await rendered(page)).entry.slots[1]).toBeTruthy();
    const before = (await rendered(page)).entry;
    expect(before.focused).not.toBeNull();
    const reads = await count(page, 'analyze-selected-files', 'entry-open', 'entry-probe', 'entry-scan');

    await stop(page, 'tiles').click();
    await onStop(page, 'tiles');
    await expect(page.locator('#entry-screen')).toHaveClass(/is-tiles/);
    await page.keyboard.press('[');
    await onStop(page, 'table');
    await expect(page.locator('#entry-screen')).not.toHaveClass(/is-tiles/);
    // (No CSV is picked: Distribution has nothing to draw, is dimmed, and the key passes over it.)
    await expect(stop(page, 'distribution')).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press(']');
    await page.keyboard.press(']');
    await onStop(page, 'tracks');
    await stop(page, 'trend').click();
    await onStop(page, 'trend');
    await expect(page.locator('#entry-screen')).toHaveClass(/is-trend/);
    await expect(stop(page, 'trend')).toHaveAttribute('aria-checked', 'true');
    // The quiet ways move the plate too: Esc puts the table back beside the tracks, and a double click on an empty
    // part of its row of conditions widens it again (its hint says so) or puts it back.
    await stop(page, 'table').click();
    await onStop(page, 'table');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await onStop(page, 'tracks');
    const bar = page.locator('#entry-screen [data-entry-conds]');
    await expect(bar, 'Rule: the way to widen the table without the switch is said where it is done. Fix: entryTableHtml.ts (hintEntryMaximize)').toHaveAttribute('data-hint', getStrings('en').hintEntryMaximize);
    const empty = async (): Promise<{ x: number; y: number }> => bar.evaluate(element => {
        // A place of the bar no control stands on.
        const box = element.getBoundingClientRect();
        for (let x = box.right - 8; x > box.left + 4; x -= 6) {
            const under = document.elementFromPoint(x, box.bottom - 3);
            if (under === element || under?.hasAttribute('data-entry-cond-items')) return { x, y: box.bottom - 3 };
        }
        throw new Error('the row of conditions has no empty place');
    });
    let at = await empty();
    await page.mouse.dblclick(at.x, at.y);
    await onStop(page, 'table');
    await expect(page.locator('#entry-screen')).toHaveClass(/is-max/);
    at = await empty();
    await page.mouse.dblclick(at.x, at.y);
    await onStop(page, 'tracks');
    await stop(page, 'tiles').click();
    await onStop(page, 'tiles');
    await expect(page.locator('#entry-screen')).toHaveClass(/is-max/);
    await page.keyboard.press(']');
    await onStop(page, 'tracks');
    await expect(page.locator('#entry-screen')).not.toHaveClass(/is-max/);
    await stop(page, 'table').click();
    await onStop(page, 'table');
    await expect(page.locator('#entry-screen')).toHaveClass(/is-max/);
    await expect(page.locator('[data-trend]')).toBeHidden();

    const after = (await rendered(page)).entry;
    expect({ slots: after.slots, focused: after.focused, sort: after.sort, filters: after.filters, value: after.value, group: after.group }, `${RULE} ${FIX}`)
        .toEqual({ slots: before.slots, focused: before.focused, sort: before.sort, filters: before.filters, value: before.value, group: before.group });
    expect(await count(page, 'analyze-selected-files', 'entry-open', 'entry-probe', 'entry-scan'), `${RULE} No recording, header or folder is read again by going between arrangements. ${FIX}`).toBe(reads);
});

test('narrower than 1200 px the list opens by itself where nothing is shown yet, and folds when the host shows tracks: they are not covered', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await page.setViewportSize({ width: 1024, height: 700 });
    await openEntry(page, scanned!, { docked: true });
    const list = page.locator('#selection-sidebar');
    await expect(list, 'nothing to see yet: the list is there to choose from').toBeVisible();
    const paths = [scanned![0].filePath];
    // As a sample opens: its folder first, then its recording as a track.
    await page.evaluate(paths => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', selectedFilePaths: paths, results: paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
    })) } })), paths);
    await expect(page.locator('.track-row')).toHaveCount(1);
    await expect(list, 'Rule: a list that opened by itself does not cover the tracks that come after it. Fix: entry/sourcesPanel.ts shown()').toBeHidden();
    // Opened by the person it stays, whatever comes.
    await page.locator('#selection-list-button').click();
    await expect(list).toBeVisible();
});

test('the recording picked stays the one chosen in every arrangement: its row, its tile, the mark on its track and the comparison shown; chosen on a track or by a comparison\'s number, it is the picked row when back', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const CHOSEN = 'Rule: one recording is chosen for every arrangement: picked in the table it is the picked tile, the marked track and the comparison shown, and the other way round. Fix: tracks/chosenRecording.ts choose (entryRuntime.ts pickFile, trackStageMode.ts showCompared)';
    const recipe = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8'));
    await openEntry(page, scanned!, { recipe });
    const rows = page.locator('[data-entry-rows] tr.entry-row');
    const [first, second] = [await rows.nth(0).getAttribute('data-file-path'), await rows.nth(2).getAttribute('data-file-path')] as string[];
    // Two recordings with the roles Compare 1 and Compare 2 (each becomes a track); the second is the row picked last.
    await rows.nth(0).locator('.entry-nm').click();
    await page.keyboard.press('1');
    await rows.nth(2).locator('.entry-nm').click();
    await page.keyboard.press('2');
    await expect.poll(async () => (await posted(page)).filter(message => message.type === 'analyze-selected-files').at(-1)?.filePaths?.slice().sort() ?? []).toEqual([first, second].sort());
    await page.evaluate(paths => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
    })) } })), [first, second]);
    const picked = async (): Promise<string | null> => ((await rendered(page)).entry.focused ?? '').split('#')[0] || null;
    const chosenTrack = (): Promise<Array<string | null>> => page.locator('.track-row.is-chosen').evaluateAll(found => found.map(row => row.getAttribute('data-file-path')));
    const comparing = async (): Promise<string | null> => ((await rendered(page)) as unknown as { comparison: { comparing: string | null } | null }).comparison?.comparing ?? null;
    expect(await picked()).toBe(second);
    const filters = (await rendered(page)).entry.filters;

    // Picked in the table: its tile, the mark on its track, and the comparison shown (Compare 2's, not the first's).
    await stop(page, 'tiles').click();
    await expect(page.locator('.entry-tile.is-picked'), CHOSEN).toHaveAttribute('data-key', new RegExp(`^${second.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u'));
    await stop(page, 'tracks').click();
    await onStop(page, 'tracks');
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect.poll(chosenTrack, { message: CHOSEN }).toEqual([second]);
    await expect(page.locator('.track-row.is-chosen')).toHaveAttribute('aria-current', 'true');
    const header = page.locator('.track-row.is-chosen > .track-header');
    expect(await header.evaluate(element => getComputedStyle(element).boxShadow), 'the mark is drawn: a bar at the header\'s edge').not.toBe('none');
    await stop(page, 'compare').click();
    await onStop(page, 'compare');
    await expect.poll(comparing, { message: CHOSEN }).toBe(second);
    // The pointer's press left the keys to the arrangement: Space plays there, it does not press the stop again.
    expect(await page.evaluate(() => document.activeElement?.closest('#arrange-switch') === null), 'Rule: Space plays in every arrangement, also right after a press on the switch. Fix: arrangeSwitch.ts, mousedown').toBe(true);

    // Chosen in Compare (a tap on 1 shows Compare 1's): marked on its track, picked in the tiles and in the table.
    await page.keyboard.press('1');
    await expect.poll(comparing).toBe(first);
    await page.keyboard.press('[');
    await onStop(page, 'tracks');
    await expect.poll(chosenTrack, { message: CHOSEN }).toEqual([first]);
    await page.keyboard.press('[');
    await onStop(page, 'tiles');
    await expect(page.locator('.entry-tile.is-picked'), CHOSEN).toHaveAttribute('data-key', new RegExp(`^${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u'));
    await page.keyboard.press('[');
    await onStop(page, 'table');
    expect(await picked(), CHOSEN).toBe(first);

    // Chosen on the tracks (a press on the other track's header): the picked row beside the tracks, and in the table when back.
    await stop(page, 'tracks').click();
    await page.locator(`.track-row[data-file-path="${second}"] .track-meta`).click();
    await expect.poll(chosenTrack, { message: CHOSEN }).toEqual([second]);
    await expect.poll(picked, { message: CHOSEN }).toBe(second);
    await stop(page, 'table').click();
    await onStop(page, 'table');
    expect(await picked(), CHOSEN).toBe(second);
    await expect(rows.nth(2)).toHaveClass(/is-focused/);
    expect((await rendered(page)).entry.filters, 'the filters are as they were').toEqual(filters);
    expect((await rendered(page)).entry.slots.slice(1, 3).map(slot => (slot ?? '').split('#')[0]), 'the roles are as they were').toEqual([first, second]);
});

test('with the panel beside the tracks folded, the switch still shows the folder\'s arrangements, and the panel stays folded on Tracks', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await page.setViewportSize({ width: 1200, height: 800 });
    await openEntry(page, scanned!, { recipe: null });
    const hint = 'Rule: the stop the switch shows is what the window shows, also with the panel beside the tracks folded. Fix: src/webview/runtime/tracks/cursorSpectrumStyles.ts .sidebar-collapsed #selection-sidebar';
    await showView(page, 'tracks');
    await page.locator('#selection-sidebar [data-action="toggle-selection-sidebar"]').click();
    await expect(page.locator('#selection-sidebar')).toBeHidden();
    await showView(page, 'table');
    await expect(page.locator('[data-entry-table]'), hint).toBeVisible();
    await showView(page, 'tiles');
    await expect(page.locator('[data-entry-tiles]'), hint).toBeVisible();
    await showView(page, 'tracks');
    await expect(page.locator('#selection-sidebar')).toBeHidden();
    await expect(page.locator('#selection-list-button')).toBeVisible();
});

test('Tracks ⇄ Compare on the switch keeps the zoom, the cursor and the loop, and asks for no recording again', async ({ page }) => {
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.track-row').first()).toBeVisible();
    await onStop(page, 'tracks');
    await page.locator('[data-action="zoom-in"]').click();
    await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: {
        type: 'comparison-panel-test-action', actions: [{ action: 'set-loop-region', payload: { start: .25, end: .5 } }],
    } })));
    const loop = await page.locator('#loop-time-display').textContent();
    expect(loop).toBeTruthy();
    const before = await rendered(page);
    expect(before.zoomEnd - before.zoomStart, 'zoomed in before the round trip').toBeLessThan(1);
    const reads = await count(page, 'analyze-selected-files', 'request-track-detail');

    await stop(page, 'compare').click();
    await onStop(page, 'compare');
    await expect(page.locator('.track-stage')).toBeVisible();
    await page.keyboard.press('[');
    await onStop(page, 'tracks');
    await expect(page.locator('.track-stage')).toBeHidden();
    // The comparison's own way back (Esc) and the switch move the plate as well.
    await showView(page, 'compare');
    await onStop(page, 'compare');
    await page.keyboard.press('Escape');
    await onStop(page, 'tracks');

    const after = await rendered(page);
    expect({ zoomStart: after.zoomStart, zoomEnd: after.zoomEnd, cursorNorm: after.cursorNorm }, `${RULE} ${FIX}`).toEqual({ zoomStart: before.zoomStart, zoomEnd: before.zoomEnd, cursorNorm: before.cursorNorm });
    await expect(page.locator('#loop-time-display'), 'the loop is as it was').toHaveText(loop!);
    expect(await count(page, 'analyze-selected-files', 'request-track-detail'), `${RULE} ${FIX}`).toBe(reads);
});

test('[ and ] leave the arrangement while the analysis settings are open over it', async ({ page }) => {
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    const settings = page.locator('#spec-settings-popover');
    await page.locator('#toolbar [data-action="spectrogram-settings"]').click();
    await expect(settings).toBeVisible();
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press(']');
    await expect(page.locator('#arrange-switch'), 'Rule: [ and ] do nothing behind an open popover, which would stay over the next arrangement (docs/display-rules/R10.md, 並べ方の行き来). Fix: `covered` of createArrangeSwitch (comparisonRuntime.ts).').toHaveAttribute('data-stop', 'tracks');
    await expect(settings).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    await page.keyboard.press(']');
    await expect(page.locator('#arrange-switch')).toHaveAttribute('data-stop', 'compare');
});

test('with no folder listed the folder\'s stops are dimmed and say why when pressed; the plate can be dragged to a stop', async ({ page }) => {
    const STR = getStrings('en');
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.track-row').first()).toBeVisible();
    for (const name of ['trend', 'distribution', 'table', 'tiles']) await expect(stop(page, name)).toHaveAttribute('aria-disabled', 'true');
    await expect(stop(page, 'compare')).not.toHaveAttribute('aria-disabled', 'true');
    expect(Number(await stop(page, 'table').evaluate(element => getComputedStyle(element).opacity)), 'a stop that cannot be gone to is dimmed').toBeLessThan(0.6);
    // (Playwright waits for an aria-disabled button to become enabled: the press is forced, as a user's is not held back.)
    await stop(page, 'table').click({ force: true });
    await onStop(page, 'tracks');
    await expect(page.locator('#arrange-switch [data-arrange-note]'), `Rule: a dimmed stop says why when pressed. ${FIX} request`).toHaveText(STR.arrangeNeedsFolder);
    await expect(page.locator('#hint-footer')).toHaveText(STR.arrangeNeedsFolder);
    await expect(page.locator('#a11y-announce')).toHaveText(STR.arrangeNeedsFolder);
    const note = await page.locator('#arrange-switch [data-arrange-note]').boundingBox();
    expect(note!.x >= 0 && note!.x + note!.width <= page.viewportSize()!.width, 'the reason stays inside the window').toBe(true);

    // The plate lies under the stop shown; dragged sideways and let go, it goes to the nearest stop.
    const at = await places(page);
    expect(Math.abs(at.plate - at.stops['tracks']), `Rule: the plate lies under the arrangement shown. ${FIX} layout`).toBeLessThanOrEqual(1.5);
    await page.mouse.move(at.plate, at.y);
    await page.mouse.down();
    await page.mouse.move((at.plate + at.stops['compare']) / 2, at.y, { steps: 3 });
    await page.mouse.move(at.stops['compare'] - 10, at.y, { steps: 3 });
    await page.mouse.up();
    await onStop(page, 'compare');
    await expect(page.locator('.track-stage')).toBeVisible();
    await expect.poll(async () => Math.abs((await places(page)).plate - at.stops['compare'])).toBeLessThanOrEqual(1.5);
    // Taken up elsewhere it comes to the hand; let go nearest a dimmed stop, it comes back.
    await page.mouse.click(at.stops['tracks'] + 12, at.y);
    await onStop(page, 'tracks');
    await page.mouse.move(at.stops['tracks'], at.y);
    await page.mouse.down();
    await page.mouse.move(at.stops['tiles'], at.y, { steps: 4 });
    await page.mouse.up();
    await onStop(page, 'tracks');
    await expect.poll(async () => Math.abs((await places(page)).plate - at.stops['tracks'])).toBeLessThanOrEqual(1.5);
});

for (const language of ['en', 'ja'] as const) {
    test(`the switch stays at the top right, 32 px high, in the file buttons' row or over it, and cuts no stop's name from a wide window down to a narrow panel, in light and dark (${language})`, async ({ page }) => {
        const html = buildUiSmokeHtml();
        const marker = 'window.__APP_STRINGS__ = ';
        const from = html.indexOf(marker) + marker.length;
        await page.setContent(language === 'en' ? html : html.slice(0, from) + JSON.stringify(getStrings(language)) + html.slice(html.indexOf(';\n', from)), { waitUntil: 'domcontentloaded' });
        await expect(switcher(page)).toBeVisible();
        for (const theme of ['dark', 'light']) {
            await page.evaluate(theme => document.body.setAttribute('data-theme-kind', theme), theme);
            for (const width of [1400, 900, 560, 330, 300]) {
                await page.setViewportSize({ width, height: 700 });
                const where = `${language}, ${theme}, ${width} px`;
                // (The plate follows the segments' new widths a frame later.)
                await expect.poll(async () => { const at = await places(page); return Math.abs(at.plate - at.stops['tracks']); }, { message: `Rule: the plate lies under the stop shown (${where}). ${FIX} layout` }).toBeLessThanOrEqual(1.5);
                const seen = await page.evaluate(() => {
                    const nav = document.getElementById('arrange-switch')!, box = nav.getBoundingClientRect(), row = document.getElementById('selection-toolbar')!, side = parseFloat(getComputedStyle(row).paddingRight);
                    const colour = (element: Element): string => getComputedStyle(element).color;
                    const files = [...row.querySelectorAll<HTMLElement>(':scope > :not(#arrange-switch)')].filter(item => item.checkVisibility()).map(item => item.getBoundingClientRect());
                    return {
                        height: box.height, left: box.left, right: box.right, toEnd: row.getBoundingClientRect().right - side - box.right, rowHeight: row.getBoundingClientRect().height,
                        oneRow: files.every(file => file.top < box.bottom && file.bottom > box.top), overFiles: files.every(file => file.top >= box.bottom),
                        wide: document.documentElement.scrollWidth <= window.innerWidth,
                        stops: [...nav.querySelectorAll<HTMLElement>('[data-stop]')].map(item => {
                            const own = item.getBoundingClientRect();
                            return { name: item.textContent ?? '', cut: item.scrollWidth > item.clientWidth, height: own.height, left: own.left, right: own.right, checked: item.getAttribute('aria-checked') === 'true', colour: colour(item) };
                        }),
                        text: colour(document.body), plate: getComputedStyle(nav.querySelector('[data-arrange-plate]')!).backgroundColor, ground: getComputedStyle(nav.querySelector('[role="radiogroup"]')!).backgroundColor,
                    };
                });
                expect(seen.height, where).toBe(32);
                expect(seen.wide, `Rule: the switch does not widen the page (${where}). Fix: arrangeStyles.ts .arrange-stops`).toBe(true);
                expect(Math.abs(seen.toEnd), `Rule: the switch ends where its row does, so nothing beside it moves it (${where}). Fix: arrangeStyles.ts .arrange-switch`).toBeLessThanOrEqual(1);
                if (width >= 840) expect([seen.oneRow, seen.rowHeight], `Rule: in the row of the file buttons where there is room, 45 px high at most (${where})`).toEqual([true, expect.any(Number)]);
                if (width >= 840) expect(seen.rowHeight, where).toBeLessThanOrEqual(45);
                else expect(seen.overFiles, `Rule: with no room beside them, a row of its own over the file buttons (${where})`).toBe(true);
                for (const item of seen.stops) {
                    expect(item.cut, `Rule: no stop's name is cut (${item.name}; ${where}). Fix: arrangeStyles.ts .arrange-stops`).toBe(false);
                    expect(item.height, `Rule: every button is 28 px high or more (${item.name}; ${where})`).toBeGreaterThanOrEqual(28);
                    expect(item.left >= seen.left - 0.5 && item.right <= seen.right + 0.5, `the stop ${item.name} lies inside the switch (${where})`).toBe(true);
                }
                for (let at = 1; at < seen.stops.length; at++) expect(seen.stops[at].left, `the stops do not overlap (${where})`).toBeGreaterThanOrEqual(seen.stops[at - 1].right - 0.5);
                const current = seen.stops.filter(item => item.checked);
                expect(current.map(item => item.name), where).toHaveLength(1);
                expect(current[0].colour, `Rule: the stop shown is plain to see: the text's own colour on a plate, the others muted on the ground (${where})`).toBe(seen.text);
                expect(seen.plate, where).not.toBe(seen.ground);
                for (const item of seen.stops.filter(item => !item.checked)) expect(item.colour, where).not.toBe(seen.text);
            }
        }
    });
}

test('over the maximized table the row at the top stays: the switch is where it was, the file buttons work, and the table starts under the row; in a narrow window the row is the switch alone', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const TOP = 'Rule: the switch stands in one place in every arrangement, and the maximized table starts under its row. Fix: entryScreenStyles.ts .entry-screen.is-max (--top-row-height), arrangeSwitch.ts layout';
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEntry(page, scanned!, { recipe: null });
    for (const width of [1400, 900, 390]) {
        await page.setViewportSize({ width, height: 800 });
        const at: Array<{ x: number; y: number }> = [];
        for (const view of ['tracks', 'table', 'tiles'] as const) {
            await showView(page, view);
            const box = (await switcher(page).boundingBox())!;
            at.push({ x: box.x, y: box.y });
            if (view === 'tracks') continue;
            const gap = async (): Promise<number> => { const [row, table] = [await page.locator('#selection-toolbar').boundingBox(), await page.locator('#entry-screen').boundingBox()]; return Math.abs(row!.y + row!.height - table!.y); };
            await expect.poll(gap, { message: `${TOP} (${view}, ${width} px)` }).toBeLessThanOrEqual(1);
            // A recording under way moves the page down (recordingSession.ts fitPage): the table goes with the row.
            await page.evaluate(() => { document.body.style.paddingTop = '60px'; document.body.style.setProperty('--recording-bar-height', '60px'); });
            expect(await gap(), `${TOP} (while recording)`).toBeLessThanOrEqual(1);
            await page.evaluate(() => { document.body.style.paddingTop = ''; document.body.style.removeProperty('--recording-bar-height'); });
            // The ways to add recordings are in one menu, at every width.
            await page.locator('#add-menu > summary').click({ trial: true });
            await expect(page.locator('#selection-list-button'), 'there is no list beside the figures to open').toBeHidden();
        }
        for (const place of at) expect([Math.abs(place.x - at[0].x) <= 1, Math.abs(place.y - at[0].y) <= 1], `${TOP} (${width} px: ${JSON.stringify(at)})`).toEqual([true, true]);
    }
});
