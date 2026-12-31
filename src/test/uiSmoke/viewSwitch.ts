import type { Locator, Page } from '@playwright/test';

/** The arrangements a user goes between: the folder's (trend, distribution, table, tiles) and the tracks' (tracks, compare). */
export type AppView = 'trend' | 'distribution' | 'table' | 'tiles' | 'tracks' | 'compare';

/**
 * The one control each arrangement is gone to with: its stop on the switch at the top (runtime/arrange/arrangeSwitch.ts). Every UI
 * test and browser script goes between arrangements through this file, so a control renamed or moved is changed here alone.
 */
export const VIEW_SWITCH: Readonly<Record<AppView, string>> = {
    trend: '#arrange-switch [data-stop="trend"]',
    distribution: '#arrange-switch [data-stop="distribution"]',
    table: '#arrange-switch [data-stop="table"]',
    tiles: '#arrange-switch [data-stop="tiles"]',
    tracks: '#arrange-switch [data-stop="tracks"]',
    compare: '#arrange-switch [data-stop="compare"]',
};

/** The switch's stop of an arrangement: a radio button, checked (aria-checked) while that arrangement is on screen. */
export function viewSwitch(page: Page, view: AppView): Locator {
    return page.locator(VIEW_SWITCH[view]);
}

/** The folder screen's "…" menu (entryTableHtml.ts). */
export const MORE_MENU = '#entry-more';

/** The Tracks' and Compare's "…" menu (toolbarHtml.ts). */
export const TOOLBAR_MENU = '#tb-more-menu';

/** The top row's menu of the ways to bring recordings in, and the one of every export (selectionLayoutHtml.ts). */
export const ADD_MENU = '#add-menu';
export const EXPORT_MENU = '#export-menu';
/** The one of the comparisons kept under a name. */
export const KEPT_MENU = '#kept-menu';

/** Presses a control that may be inside a menu: the menu is opened first where it hides the control, as a user opens it. */
export async function pressInMenu(control: Locator): Promise<void> {
    const page = control.page();
    const hidden = await control.evaluate((element, menus) => { const details = element.closest<HTMLDetailsElement>(menus); return details && !details.open ? `#${details.id}` : null; }, [MORE_MENU, TOOLBAR_MENU, ADD_MENU, EXPORT_MENU, KEPT_MENU].join(', '));
    if (hidden) await page.locator(`${hidden} > summary`).click();
    await control.click();
}

/**
 * Sets one of the folder screen's choices (its value, order, group or base), where it is: in the row of conditions,
 * or in the "…" menu while the row has no room for it (a narrow side panel).
 */
export async function setCondition(page: Page, action: 'entry-value' | 'entry-sort' | 'entry-group' | 'entry-base', value: string): Promise<void> {
    const select = page.locator(`[data-action="${action}"]`);
    const summary = page.locator(`${MORE_MENU} > summary`);
    const waiting = await select.evaluate((element, menu) => { const details = element.closest<HTMLDetailsElement>(menu); return !!details && !details.open; }, MORE_MENU);
    if (waiting) await summary.click();
    await select.selectOption(value);
    if (waiting) await summary.click();
}

/**
 * Goes to an arrangement by its stop on the switch, as a user does, and waits until it is there: the one left fades for
 * a tenth of a second before the one gone to is opened (runtime/arrange/arrangeTravel.ts).
 */
export async function showView(page: Page, view: AppView): Promise<void> {
    await viewSwitch(page, view).click();
    await page.waitForFunction(stop => document.querySelector(stop)?.getAttribute('aria-checked') === 'true', VIEW_SWITCH[view]);
}

/** What the folder screen shows now: over the whole window or beside the tracks, as a table or as tiles; and whether the tracks' side shows the comparison. */
async function folderState(page: Page): Promise<{ maximized: boolean; tiles: boolean; comparing: boolean }> {
    return page.evaluate(() => {
        const screen = document.getElementById('entry-screen');
        return { maximized: !!screen?.classList.contains('is-max'), tiles: !!screen?.classList.contains('is-tiles'), comparing: document.body.classList.contains('is-stage-view') };
    });
}

/**
 * Widens the folder's table (or tiles) over the window from beside the tracks, by its stop on the switch; from over
 * the window, puts it back beside the tracks by theirs (Tracks, or Compare while the comparison shows there).
 */
export async function toggleTableSize(page: Page): Promise<void> {
    const now = await folderState(page);
    if (!now.maximized) await showView(page, now.tiles ? 'tiles' : 'table');
    else await showView(page, now.comparing ? 'compare' : 'tracks');
}
