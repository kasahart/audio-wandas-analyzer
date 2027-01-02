import { expect, test } from '@playwright/test';
import { getStrings } from '../../shared/i18n/strings';
import { openStaticPage } from './staticPage';

/** Counts the sounds started on the page: a link must start none. */
const COUNT_PLAYS = 'window.__plays = 0; for (const [type, name] of [[HTMLMediaElement, "play"], [AudioBufferSourceNode, "start"]]) { const real = type.prototype[name]; type.prototype[name] = function (...args) { window.__plays++; return real.apply(this, args); }; }';

test('a link to a sample opens it as its button does, and no sound starts (#1490)', async ({ page }) => {
    await openStaticPage(page, COUNT_PLAYS, 'spectrogram', '?sample=start');
    await expect(page.locator('#sample-note')).toBeVisible();
    await expect(page.locator('#empty-state')).toBeHidden();
    await expect(page.locator('.track-row, [data-track-id]').first()).toBeVisible();
    expect(await page.evaluate('window.__plays')).toBe(0);
});

test('a link to a sample there is not says so on the start screen, with the samples to choose from (#1490)', async ({ page }) => {
    await openStaticPage(page, '', 'spectrogram', '?sample=%3Cb%3Enone');
    const said = 'No sample is named “<b>none”. Choose one of these samples.';
    await expect(page.locator('#sample-sets-heading')).toHaveText(said);
    await expect(page.locator('#app-footer [role="status"]')).toHaveText(said);
    await expect(page.locator('#empty-state .sample-set').first()).toBeVisible();
    // Once something was opened, the start screen no longer speaks of the link.
    await page.locator('#empty-state [data-sample-set="start"]').click();
    await expect(page.locator('#sample-note')).toBeVisible();
    await expect(page.locator('#sample-sets-heading')).toHaveText(getStrings('en').samplesChoose);
});
