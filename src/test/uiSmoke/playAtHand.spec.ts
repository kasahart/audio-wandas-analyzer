import { expect, test, type Page } from './canvasAudit';
import { openStaticPage } from './staticPage';
import { showView } from './viewSwitch';

const FIX = 'Rule: docs/display-rules/R01.md (#1564). Fix: src/webview/runtime/playback/atHand.ts, bottomBar.ts playAtHand';
const VIEWS = ['trend', 'distribution', 'table', 'tiles', 'tracks', 'compare'] as const;

const play = (page: Page) => page.locator('[data-action="play-chosen"]');
const name = (page: Page) => page.locator('.bc-at-name');
const sounds = (page: Page) => page.locator('.bc-at.is-playing .bc-at-name');

/** Play where nothing sounds: the one named is the one that sounds. Then Stop, which changes nothing of the name. */
async function playsNamed(page: Page, file: string, view: string): Promise<void> {
    await expect(name(page), `${view}: named before the press. ${FIX}`).toContainText(file);
    await expect(play(page)).toHaveAttribute('aria-pressed', 'false');
    await play(page).click();
    await expect(sounds(page), `${view}: it sounds. ${FIX}`).toContainText(file);
    await play(page).click();
    await expect(play(page)).toHaveAttribute('aria-pressed', 'false');
}

test('Play goes on with the recording heard last, or the one chosen since, through all six arrangements; its name stands beside the button first (#1564)', async ({ page }) => {
    await openStaticPage(page);
    await page.locator('#empty-state [data-sample-set="inspect"]').click();
    // (The set's tour arranges the list as it starts: gone on before it, the rows stand grouped.)
    await expect(page.locator('#sample-note')).toBeVisible();
    await showView(page, 'table');
    const row = (fan: string) => page.locator(`.entry-row[data-key$="${fan}.wav"]`);
    await row('fan-04').locator('[data-action="entry-row-slot"][data-slot="1"]').click();
    // Heard by its own ▶, chosen nowhere and compared nowhere.
    await row('fan-09').locator('[data-action="entry-row-play"]').click();
    await expect(sounds(page)).toContainText('fan-09');
    await play(page).click();
    for (const view of VIEWS) {
        await showView(page, view);
        await playsNamed(page, 'fan-09', view);
    }
    await showView(page, 'table');
    await row('fan-02').locator('.entry-name, td').nth(1).click();
    for (const view of VIEWS) {
        await showView(page, view);
        await playsNamed(page, 'fan-02', view);
        await page.keyboard.press('Escape');
    }
});

test('the name of what Play plays stays in the bar at 390 px with all four roles filled (#1564)', async ({ page }) => {
    await openStaticPage(page);
    await page.locator('#empty-state [data-sample-set="inspect"]').click();
    // (The set's tour arranges the list as it starts: gone on before it, the rows stand grouped.)
    await expect(page.locator('#sample-note')).toBeVisible();
    await showView(page, 'table');
    for (const [slot, fan] of [[1, '02'], [2, '03'], [3, '04']] as const) await page.locator(`.entry-row[data-key$="fan-${fan}.wav"] [data-action="entry-row-slot"][data-slot="${slot}"]`).click();
    await expect(name(page), FIX).toContainText('fan-04');
    await page.setViewportSize({ width: 390, height: 800 });
    await expect(name(page), FIX).toBeInViewport();
    const box = await name(page).boundingBox(), bar = await page.locator('#bottom-controls').boundingBox();
    expect(box!.width, `readable. ${FIX}`).toBeGreaterThan(35);
    expect(box!.y >= bar!.y && box!.y + box!.height <= bar!.y + bar!.height, `in the row. ${FIX}`).toBe(true);
});

test('the name follows a press on the recording chosen already, and a track taken off is named no more (#1564)', async ({ page }) => {
    await openStaticPage(page);
    await page.locator('#empty-state [data-sample-set="inspect"]').click();
    // (The set's tour arranges the list as it starts: gone on before it, the rows stand grouped.)
    await expect(page.locator('#sample-note')).toBeVisible();
    await showView(page, 'table');
    const row = (fan: string) => page.locator(`.entry-row[data-key$="${fan}.wav"]`);
    const track = page.locator('.track-row[data-file-path$="fan-02.wav"]');
    await row('fan-02').locator('[data-action="entry-row-slot"][data-slot="1"]').click();
    await row('fan-09').locator('[data-action="entry-row-play"]').click();
    await expect(sounds(page)).toContainText('fan-09');
    await play(page).click();
    await showView(page, 'tracks');
    await expect(name(page)).toContainText('fan-09');
    await track.locator('.track-name').click();
    await playsNamed(page, 'fan-02', 'tracks, chosen once more');
    await track.locator('.track-name').click();
    await track.locator('[data-action="remove-track"]').click();
    await expect(track).toHaveCount(0);
    await expect(name(page), FIX).not.toContainText('fan-02');
});

test('a row or a tile gone to by the arrow keys is what Space plays, right after the key too (#1564)', async ({ page }) => {
    await openStaticPage(page);
    await page.locator('#empty-state [data-sample-set="inspect"]').click();
    // (The set's tour arranges the list as it starts: gone on before it, the rows stand grouped.)
    await expect(page.locator('#sample-note')).toBeVisible();
    for (const view of ['table', 'tiles'] as const) {
        await showView(page, view);
        const on = view === 'table' ? page.locator('.entry-row[data-key$="fan-02.wav"] td').nth(1) : page.locator('.entry-tile[data-key$="fan-02.wav"] [data-tile-caption]');
        await on.click();
        await page.keyboard.press('Space');
        await expect(sounds(page)).toContainText('fan-02');
        await page.keyboard.press('Space');
        await page.evaluate(() => { for (const [key, code] of [['ArrowDown', 'ArrowDown'], [' ', 'Space']]) document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true })); });
        const picked = page.locator(view === 'table' ? '.entry-row.is-focused' : '.entry-tile.is-picked');
        await expect(picked, 'the key went to another one').not.toHaveAttribute('data-key', /fan-02/);
        const file = (await picked.getAttribute('data-key'))!.split('/').at(-1)!;
        await expect(sounds(page), `${view}. ${FIX}, followTable in tracks/chosenRecording.ts`).toContainText(file);
        await page.keyboard.press('Space');
    }
});
