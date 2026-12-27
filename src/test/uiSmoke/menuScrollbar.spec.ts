import { expect, test } from './canvasAudit';
import { entry100Results, openEntry, type ScannedFile } from './entryHelpers';
import { showView } from './viewSwitch';

// Scrollbars take room here as they do in VS Code: headless Chromium hides them unless told not to. (A file of its own:
// what a browser is started with is one for every test of a file.)
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'], executablePath: process.env['AWA_CHROMIUM_EXECUTABLE'] || undefined } });

let scanned: ScannedFile[] | undefined;
test.beforeAll(() => { scanned = entry100Results(); });

for (const language of ['ja', 'en']) {
    test(`the Export menu in Tracks is whole at the window's right edge when it comes to scroll in itself (${language})`, async ({ page }) => {
        test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
        await openEntry(page, scanned!, { language });
        await page.keyboard.press('0');
        await showView(page, 'tracks');
        await page.setViewportSize({ width: 500, height: 300 });
        const more = page.locator('#export-menu > summary');
        await more.scrollIntoViewIfNeeded();
        await more.click();
        const menu = page.locator('#export-menu .tb-menu-popover');
        await expect(menu).toBeVisible();
        await expect.poll(() => menu.evaluate(element => (element as HTMLElement).offsetWidth - element.clientWidth), 'the menu has a scrollbar that takes room').toBeGreaterThan(5);
        await expect.poll(() => menu.evaluate(element => Math.round(innerWidth - element.getBoundingClientRect().right)),
            'Rule: every item of an open menu can be seen and pressed. Fix: toolbarEvents.ts keepInWindow').toBeGreaterThanOrEqual(8);
    });
}
