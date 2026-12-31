import { expect, test, type Page } from './canvasAudit';
import { buildUiSmokeHtml } from './buildHtml';
import { openEntry, type ScannedFile } from './entryHelpers';
import { openStaticPage } from './staticPage';
import { showView } from './viewSwitch';

/** What the page says while it waits or has nothing to show, and what a drag sets set by typing (docs/design-spec.md, D01, D16, D19, D20). */
const FILES: ScannedFile[] = Array.from({ length: 4 }, (_, at) => ({ filePath: `/w/line/fan-0${at + 1}.wav`, result: { ok: true, input: { channels: ['L'], durationS: 2, fs: 16000 } } }));
const details = (page: Page) => page.locator('#bottom-controls [data-bc-more] > summary');
const ends = (page: Page, of: 'region' | 'band') => page.locator(`#bottom-controls [data-stretch="${of}"] input`);

test('a region of 0.50 to 1.50 s and a band of 1500 to 2500 Hz are typed under Details, are the app\'s own in Tracks, and are taken off there (D16)', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.track-row').first()).toBeVisible();
    await details(page).click();
    await expect(page.locator('#bottom-controls .bc-loudness')).toHaveText('Sounds play with their level unchanged');
    await ends(page, 'region').nth(0).fill('0.50');
    await ends(page, 'region').nth(1).fill('1.50');
    await page.keyboard.press('Enter');
    await ends(page, 'band').nth(0).fill('1500');
    await ends(page, 'band').nth(1).fill('2500');
    await page.locator('[data-action="play-band-set"]').click();
    const rule = 'Rule: what is typed is the app\'s one region and band, as a drag sets them (docs/display-rules/R06.md, 区間は一つ). Fix: bottomBar.ts stretchTyped()';
    await expect(page.locator('#loop-time-display'), rule).toContainText('0:00.50');
    await expect(page.locator('#loop-time-display')).toContainText('0:01.50');
    await expect(page.locator('[data-bc-band-said]'), rule).toContainText('1.5–2.5 kHz');
    // Two numbers that are no stretch: said, and nothing changes.
    await ends(page, 'region').nth(1).fill('0.2');
    await page.locator('[data-action="play-region-set"]').click();
    await expect(page.locator('[data-stretch="region"] .bc-stretch-wrong')).toBeVisible();
    await expect(page.locator('#loop-time-display')).toContainText('0:01.50');
    await page.locator('[data-action="play-region-clear"]').click();
    await page.locator('[data-action="play-band-clear"]').click();
    await expect(page.locator('#loop-time-display')).toBeHidden();
    await expect(page.locator('[data-bc-band-said]')).toBeHidden();
    await expect(ends(page, 'region').nth(0)).toHaveValue('');
});

test('a track\'s row moves up and down by its menu, one press a place, with the menu still open (D16)', async ({ page }) => {
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    // A second recording beside the page's own.
    await page.evaluate(() => {
        const of = (filePath: string) => ({
            filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 8000, durationSeconds: 2, channelCount: 1, sampleCount: 16000,
            channels: [{ label: 'L', peakAbsolute: 0.8, fullScale: true, waveform: { min: [-0.2, -0.4], max: [0.2, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.8 } }],
        });
        window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: ['/preview/demo-tone.wav', '/preview/second.wav'].map(of) } }));
    });
    await expect(page.locator('.track-row')).toHaveCount(2);
    const names = (): Promise<string[]> => page.locator('.track-row').evaluateAll(rows => rows.map(row => row.getAttribute('data-track-id')!));
    const before = await names();
    const row = page.locator(`.track-row[data-track-id="${before[0]}"]`);
    await row.locator('.track-more > summary').click();
    await row.locator('[data-action="track-down"]').click();
    expect(await names(), 'Fix: tracks/trackActions.ts step()').toEqual([before[1], before[0], ...before.slice(2)]);
    await row.locator('[data-action="track-up"]').click();
    expect(await names()).toEqual(before);
    await expect(row.locator('.track-more')).toHaveAttribute('open', '');
});

test('conditions that leave no recording say so with the button that takes them off, in the table and the tiles (D19)', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEntry(page, FILES, { language: 'ja' });
    const none = page.locator('[data-entry-none]');
    await expect(none).toBeHidden();
    await page.locator('[data-action="entry-fadd"]').click();
    await page.locator('[data-action="entry-fcol"]').selectOption({ label: '長さ [s]' });
    await page.locator('[data-entry-flow]').fill('5');
    await page.locator('[data-entry-fhigh]').fill('9');
    await page.locator('[data-action="entry-fok"]').click();
    for (const view of ['table', 'tiles'] as const) {
        await showView(page, view);
        await expect(none, 'Rule: no empty frame alone. Fix: entryRuntime.ts, [data-entry-none]').toBeVisible();
        await expect(none).toContainText('該当する録音はありません');
    }
    await none.getByRole('button', { name: '絞り込みを解除' }).click();
    await expect(none).toBeHidden();
    await showView(page, 'table');
    await expect(page.locator('[data-entry-rows] tr.entry-row')).toHaveCount(4);
});

test('the list\'s width is chosen in its "…" menu: narrow, usual or wide (D16)', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await openEntry(page, FILES, { docked: true });
    for (const width of [400, 240, 288]) {
        await page.locator('#entry-more > summary').click();
        await page.locator(`[data-action="entry-list-width"][data-width="${width}"]`).click();
        await expect.poll(async () => Math.round((await page.locator('#selection-sidebar').boundingBox())!.width)).toBe(width);
    }
});

for (const [width, height] of [[1400, 900], [390, 800]]) {
    test(`the browser version's word of its start lies over no control, and its empty page asks for recordings with a button, at ${width}×${height} (D01, D19)`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await openStaticPage(page);
        const word = page.locator('[data-python-loading]');
        await expect(word).toBeVisible();
        // (What the page's own scrolling keeps out of sight lies under nothing: only the part of a control in sight counts, at both ends of the scroll.)
        for (const end of ['top', 'bottom'] as const) {
            const over = await word.evaluate((element, to) => {
                const box = element.getBoundingClientRect(), scroller = document.getElementById('tracks-wrapper')!;
                scroller.scrollTop = to === 'top' ? 0 : scroller.scrollHeight;
                const seen = scroller.getBoundingClientRect();
                return [...document.querySelectorAll('button, select, input, summary, a[href], #bottom-controls, #arrange-switch')].filter(other => {
                    const at = other.getBoundingClientRect(), inside = scroller.contains(other);
                    const top = inside ? Math.max(at.top, seen.top) : at.top, bottom = inside ? Math.min(at.bottom, seen.bottom) : at.bottom;
                    return other.checkVisibility() && at.width > 0 && bottom > top && at.left < box.right && at.right > box.left && top < box.bottom && bottom > box.top;
                }).map(other => other.outerHTML.slice(0, 80));
            }, end);
            expect(over, `Rule: a passing word covers no control and not the bottom row (scrolled to the ${end}). Fix: staticFooter.ts pythonLoading`).toEqual([]);
        }
        await expect(page.locator('#empty-state .own-data-guide'), 'the end of the empty page is reached by scrolling').toBeInViewport({ ratio: 1 });
        await page.locator('#tracks-wrapper').evaluate(element => { element.scrollTop = 0; });
        const add = page.locator('#empty-state .empty-add');
        await expect(add).toBeVisible();
        const chooser = page.waitForEvent('filechooser');
        await add.click();
        expect((await chooser).isMultiple()).toBe(true);
    });
}
