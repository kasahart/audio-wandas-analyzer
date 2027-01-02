import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { openEntry, type ScannedFile } from './entryHelpers';
import { showView } from './viewSwitch';

/**
 * How large what is read and what is pressed is on the page as it is shown (docs/design-spec.md, D09 and D10), in
 * every arrangement, on a wide page and on a phone's.
 */
const WORDS_LEAST = 12, PRESS_LEAST = 28, CELL_LEAST = 20;
const RECIPE = JSON.parse(readFileSync(path.join(__dirname, '../../../python-backend/recipes/entry-scan.recipe.json'), 'utf8')) as Record<string, unknown>;
const FILES: ScannedFile[] = Array.from({ length: 4 }, (_, at) => ({ filePath: `/w/line/fan-0${at + 1}.wav`, result: { ok: true, input: { channels: ['L'], durationS: 2, fs: 16000 } } }));

/** What is on screen and smaller than it may be: words by their font, controls by their box (a checkbox by its label's). */
const tooSmall = (page: Page): Promise<string[]> => page.evaluate(({ words, press, cell }) => {
    const shown = (element: Element): boolean => {
        const box = element.getBoundingClientRect(), style = getComputedStyle(element);
        // (A box of a pixel is a control kept for the keyboard, or words for a screen reader: it shows once focused.)
        return element.checkVisibility() && style.visibility !== 'hidden' && box.width > 1 && box.height > 1 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
    };
    const named = (element: Element): string => `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}.${[...element.classList].join('.')} ${element.closest('[data-action]')?.getAttribute('data-action') ?? ''}`;
    const small = new Set<string>();
    document.querySelectorAll('button, select, input, summary, a[href], [role="button"]').forEach(element => {
        if (!shown(element)) return;
        const box = (element.matches('input[type="checkbox"], input[type="radio"]') ? element.closest('label') ?? element : element).getBoundingClientRect();
        // (The cells of a recording's number lie side by side in every row: a cell is as high as any button, and 20 px wide or more.)
        const least = element.matches('.role-cell') ? cell : press;
        if (box.width < least - 0.1 || box.height < press - 0.1) small.add(`${named(element)}: ${Math.round(box.width)}×${Math.round(box.height)}`);
    });
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        const element = node.parentElement!;
        if (!node.textContent!.trim() || element.matches('script, style, noscript') || !shown(element)) continue;
        const size = parseFloat(getComputedStyle(element).fontSize);
        if (size < words) small.add(`"${node.textContent!.trim().slice(0, 20)}" in ${named(element)}: ${size}px`);
    }
    return [...small];
}, { words: WORDS_LEAST, press: PRESS_LEAST, cell: CELL_LEAST });

for (const [width, height] of [[1400, 900], [390, 800]]) {
    test(`no word is under 12 px and nothing to press under 28 px, in every arrangement at ${width}×${height} (D09, D10)`, async ({ page }) => {
        const right = async (where: string): Promise<void> => {
            expect(await tooSmall(page), `Rule: words are 12 px or more, what is pressed 28 px or more each way (docs/design-spec.md, D09 and D10), in ${where}. Fix: the *Styles.ts of the screen's folder under src/webview/runtime, the control's own rule`).toEqual([]);
        };
        await page.setViewportSize({ width, height });
        await openEntry(page, FILES, { recipe: RECIPE, csv: { name: 'scores.csv', text: `file,score\n${FILES.map((file, at) => `${file.filePath.split('/').at(-1)},${0.2 * (at + 1)}`).join('\n')}\n` } });
        await right('the table');
        await page.locator('[data-entry-rows] tr.entry-row').nth(1).hover();
        await right('a row under the pointer');
        await page.keyboard.press('0');
        await page.keyboard.press('ArrowDown');
        await page.keyboard.press('1');
        for (const stop of ['distribution', 'tiles'] as const) { await showView(page, stop); await right(stop); }
        await showView(page, 'table');
        await page.keyboard.press('Enter');
        await page.evaluate(paths => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(filePath => ({
            filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
            channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
        })) } })), FILES.slice(0, 2).map(file => file.filePath));
        await expect(page.locator('.track-stage')).toBeVisible();
        await right('Compare');
        await page.locator('.track-stage-bar [data-action="step-settings"]:visible').first().click();
        await right('a step\'s settings');
        await page.keyboard.press('Escape');
        await page.locator('#help-open-btn').click();
        await right('the help');
        await page.keyboard.press('Escape');
        await showView(page, 'tracks');
        await expect(page.locator('.track-row')).toHaveCount(2);
        await right('Tracks');
        await page.locator('#tb-more-menu > summary').click();
        await right('the "…" menu');
        for (const menu of ['#add-menu', '#export-menu']) {
            await page.locator(`${menu} > summary`).click();
            await right(menu);
        }
    });
}
