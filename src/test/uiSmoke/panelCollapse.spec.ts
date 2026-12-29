import { expect, test } from './canvasAudit';
import { buildUiSmokeHtml, buildUiSmokeSelectionHtml } from './buildHtml';

test('the spectrum toggle folds the docked spectrum to its header and gives the tracks the room', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    const toggle = page.locator('#spectrum-section-header [data-action="toggle-spectrum-panel"]');
    const plot = page.locator('#spectrum-overlay-wrap');
    const tracks = page.locator('#tracks-wrapper');
    const openTracksHeight = (await tracks.boundingBox())!.height;

    await toggle.click();
    await expect(plot).toBeHidden();
    await expect(page.locator('#spectrum-zoom-toolbar')).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect((await tracks.boundingBox())!.height).toBeGreaterThan(openTracksHeight + 100);
    const section = (await page.locator('#spectrum-section').boundingBox())!;
    // (The bar of controls, on the footer, is what stands under the spectrum.)
    const below = (await page.locator('#bottom-controls').boundingBox())!;
    expect(Math.round(section.y + section.height)).toBe(Math.round(below.y));

    // A collapsed panel has no height to drag.
    const handle = (await page.locator('[data-action="spectrum-height-drag"]').boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y - 60, { steps: 4 });
    await page.mouse.up();
    await expect(plot).toBeHidden();

    // The folded header itself is the way back.
    await page.locator('#spectrum-section-header').click({ position: { x: 40, y: 8 } });
    await expect(plot).toBeVisible();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(Math.round((await tracks.boundingBox())!.height)).toBe(Math.round(openTracksHeight));

    await page.locator('#spectrum-section-header').click({ position: { x: 40, y: 8 } });
    await expect(plot).toBeVisible();
    await toggle.click();
    await expect(plot).toBeHidden();
    await toggle.click();
    await expect(plot).toBeVisible();
});

test('double-clicking the spectrum top edge folds and unfolds it', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    const handle = page.locator('[data-action="spectrum-height-drag"]');
    const plot = page.locator('#spectrum-overlay-wrap');
    await handle.dblclick();
    await expect(plot).toBeHidden();
    await handle.dblclick();
    await expect(plot).toBeVisible();
});

test('the selection toggle hides the file list so the results pane takes the full width', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
    const toggle = page.locator('#selection-sidebar [data-action="toggle-selection-sidebar"]');
    const sidebar = page.locator('#selection-sidebar');
    const results = page.locator('#selection-results-pane');
    const openWidth = (await results.boundingBox())!.width;
    // The button sits in the file list's own top-right corner.
    const sidebarBox = (await sidebar.boundingBox())!;
    const toggleBox = (await toggle.boundingBox())!;
    expect(sidebarBox.x + sidebarBox.width - (toggleBox.x + toggleBox.width)).toBeLessThanOrEqual(16);
    expect(toggleBox.y - sidebarBox.y).toBeLessThanOrEqual(16);

    await toggle.click();
    await expect(sidebar).toBeHidden();
    await expect(page.locator('#tree-resizer')).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    // Folded, its button is first in the toolbar with how many recordings it holds, and the figures have the whole width.
    const button = page.locator('#selection-list-button');
    await expect(button).toHaveText('Recordings: 2');
    await expect.poll(async () => Math.round((await results.boundingBox())!.width)).toBe(1200);
    expect(openWidth).toBeLessThan(1200);
    await button.click();
    await expect(sidebar).toBeVisible();
    await expect(button).toBeHidden();
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(async () => Math.round((await results.boundingBox())!.width)).toBe(Math.round(openWidth));

    await page.locator('#tree-resizer').dblclick();
    await expect(sidebar).toBeHidden();
});

test('a page opened narrower than 1200 px with files listed and none shown opens the list over the figures by itself (D02)', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 800 });
    // The page is built this way from the start: no report of a size, which would put it right a frame later, comes here.
    await page.evaluate(() => { Reflect.deleteProperty(window, 'ResizeObserver'); });
    await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('#selection-list-scrim')).toBeVisible();
    await expect(page.locator('#selection-sidebar')).toBeVisible();
    // Over them: the figures' pane keeps the page's whole width.
    expect(Math.round((await page.locator('#selection-results-pane').boundingBox())!.width)).toBe(1000);
});

test('an empty page shows no empty file list beside its invitation (D19)', async ({ page }) => {
    await page.setViewportSize({ width: 800, height: 700 });
    await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => document.getElementById('directory-selection-layout')!.classList.add('is-empty', 'lists-nothing'));
    await expect(page.locator('#selection-sidebar')).toBeHidden();
    // Files are listed, none of them known to be a recording (CSVs being read, or left out with why): the list names them.
    await page.evaluate(() => document.getElementById('directory-selection-layout')!.classList.remove('lists-nothing'));
    await expect(page.locator('#selection-sidebar')).toBeVisible();
    const sidebar = (await page.locator('#selection-sidebar').boundingBox())!;
    const toggle = (await page.locator('#selection-sidebar [data-action="toggle-selection-sidebar"]').boundingBox())!;
    expect(toggle.y).toBeGreaterThanOrEqual(sidebar.y);
    expect(toggle.y + toggle.height).toBeLessThanOrEqual(sidebar.y + sidebar.height);
    await page.evaluate(() => document.getElementById('directory-selection-layout')!.classList.remove('is-empty'));
    await expect(page.locator('#selection-sidebar')).toBeVisible();
});

test('maximizing the spectrum gives its plot the tracks\' room and Esc restores the layout', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    const maximize = page.locator('#spectrum-section-header [data-action="toggle-spectrum-maximize"]');
    const canvas = page.locator('#spectrum-overlay-plot');
    const tracks = page.locator('#tracks-wrapper');
    const before = (await canvas.boundingBox())!.height;

    await maximize.click();
    await expect(maximize).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await canvas.boundingBox())!.height).toBeGreaterThan(400);
    const tracksBox = (await tracks.boundingBox())!;
    expect(tracksBox.height).toBeGreaterThan(40);
    expect(tracksBox.height).toBeLessThanOrEqual(900 * 0.3 + 1);
    await expect(page.locator('[data-action="spectrum-height-drag"]')).toBeHidden();
    const section = (await page.locator('#spectrum-section').boundingBox())!;
    // (The bar of controls, on the footer, is what stands under the spectrum.)
    const below = (await page.locator('#bottom-controls').boundingBox())!;
    expect(Math.round(section.y + section.height)).toBe(Math.round(below.y));

    // The plot follows the window while maximized.
    await page.setViewportSize({ width: 1200, height: 700 });
    await expect.poll(async () => Math.round((await page.locator('#spectrum-section').boundingBox())!.y + (await page.locator('#spectrum-section').boundingBox())!.height))
        .toBe(Math.round((await page.locator('#bottom-controls').boundingBox())!.y));

    // Esc in a text field belongs to that field.
    await page.evaluate(() => {
        const field = document.createElement('input');
        document.getElementById('toolbar')!.append(field);
        field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        field.remove();
    });
    await expect(maximize).toHaveAttribute('aria-pressed', 'true');

    await page.locator('body').press('Escape');
    await expect(maximize).toHaveAttribute('aria-pressed', 'false');
    await page.setViewportSize({ width: 1200, height: 900 });
    await expect.poll(async () => (await canvas.boundingBox())!.height).toBe(before);
});

test('collapsing a maximized spectrum leaves maximize, and maximizing a collapsed one unfolds it', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    const maximize = page.locator('#spectrum-section-header [data-action="toggle-spectrum-maximize"]');
    const collapse = page.locator('#spectrum-section-header [data-action="toggle-spectrum-panel"]');
    const plot = page.locator('#spectrum-overlay-wrap');
    await maximize.click();
    await collapse.click();
    await expect(plot).toBeHidden();
    await expect(maximize).toHaveAttribute('aria-pressed', 'false');
    expect((await page.locator('#tracks-wrapper').boundingBox())!.height).toBeGreaterThan(500);

    await maximize.click();
    await expect(plot).toBeVisible();
    await expect(collapse).toHaveAttribute('aria-expanded', 'true');
    await expect(maximize).toHaveAttribute('aria-pressed', 'true');
});

test('dragging the spectrum edge can go past the old 320 px cap but keeps a strip of tracks', async ({ page }) => {
    await page.setViewportSize({ width: 1200, height: 900 });
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    const handle = (await page.locator('[data-action="spectrum-height-drag"]').boundingBox())!;
    const x = handle.x + handle.width / 2;
    await page.mouse.move(x, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, 20, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await page.locator('#spectrum-overlay-plot').boundingBox())!.height).toBeGreaterThan(320);
    expect((await page.locator('#tracks-wrapper').boundingBox())!.height).toBeGreaterThanOrEqual(119);

    // A smaller window shrinks the tall spectrum again instead of squeezing the tracks out.
    await page.setViewportSize({ width: 1200, height: 600 });
    // (Read at one moment: between two calls the page may be laid out for the new size. The bar of controls, on the
    // footer, is what stands under the spectrum.)
    await expect.poll(() => page.evaluate(() => {
        const box = (id: string): DOMRect => document.getElementById(id)!.getBoundingClientRect();
        return {
            windowHeight: window.innerHeight,
            tracksKeepTheirStrip: box('tracks-wrapper').height >= 119,
            gapUnderSpectrum: Math.round(box('bottom-controls').top) - Math.round(box('spectrum-section').bottom),
        };
    })).toEqual({ windowHeight: 600, tracksKeepTheirStrip: true, gapUnderSpectrum: 0 });
});

for (const [name, html, listOver] of [['the tracks alone', buildUiSmokeHtml, false], ['a folder beside them', buildUiSmokeSelectionHtml, true]] as const) {
    test(`in a short window (200 % zoom) the tracks keep their room with the spectrum open, and the rest is scrolled to: ${name} (#1235)`, async ({ page }) => {
        const rule = 'Rule: the tracks keep 120 px however short the window is (#1235). Fix: the @media (max-height: 620px) rules in src/webview/runtime/tracks/trackStyles.ts';
        await page.setViewportSize({ width: 700, height: 450 });
        await page.setContent(html(), { waitUntil: 'domcontentloaded' });
        // (In a page this narrow the folder's list lies over the figures until it is closed.)
        if (listOver) await page.locator('#selection-list-scrim').click({ position: { x: 690, y: 200 } });
        const tracks = page.locator('#tracks-wrapper'), section = page.locator('#spectrum-section');
        await expect(page.locator('#spectrum-overlay-wrap')).toBeVisible();
        expect((await tracks.boundingBox())!.height, rule).toBeGreaterThanOrEqual(120);
        // Scrolled to the end, the whole spectrum is on screen, down to what stands under it.
        await section.evaluate(element => { element.parentElement!.scrollTop = 1e6; });
        const [end, below] = [(await section.boundingBox())!, (await page.locator('#bottom-controls:visible, #app-footer').first().boundingBox())!];
        expect(Math.round(end.y + end.height), rule).toBe(Math.round(below.y));
        await expect(section, rule).toBeInViewport({ ratio: 1 });
        await section.evaluate(element => { element.parentElement!.scrollTop = 0; });
        // The bar's menu opens whole, and a folded spectrum leaves nothing to scroll.
        await page.locator('#toolbar .tb-menu > summary').last().click();
        await expect(page.locator('#toolbar .tb-menu[open] .tb-menu-popover')).toBeInViewport({ ratio: 1 });
        await page.keyboard.press('Escape');
        await section.locator('[data-action="toggle-spectrum-panel"]').click();
        await expect.poll(() => section.evaluate(element => element.parentElement!.scrollHeight - element.parentElement!.clientHeight)).toBe(0);
        // The "…" menu opens leftwards: beside the list of a wide, short window it is whole too.
        await section.locator('[data-action="toggle-spectrum-panel"]').click();
        await page.setViewportSize({ width: 1200, height: 450 });
        await page.locator('#tb-more-menu > summary').click();
        await expect(page.locator('#tb-more-menu .tb-menu-popover')).toBeInViewport({ ratio: 1 });
    });
}
