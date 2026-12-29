import { expect, settled, test, type Page } from './canvasAudit';
import { openEntry, type ScannedFile } from './entryHelpers';
import { useVscodeTheme, VSCODE_THEMES, wordsOn, type ThemeKind } from './vscodeThemes';
import { showView } from './viewSwitch';

/**
 * The standard set of the design spec (docs/design-spec.md, D23): three widths and VS Code's four kinds of theme over
 * every arrangement, and at 320 px only that nothing runs over the page's side. What is looked at is what a picture of
 * each would be checked for: the page's own width, words that read on their ground, and the bar and the switch whole.
 */
const FILES: ScannedFile[] = ['line-A/fan-01', 'line-B/fan-01', 'line-A/fan-09', 'line-A/fan-04', 'line-A/a-very-long-name-of-a-recording-made-on-20260901-at-080000'].map((name, at) => ({
    filePath: `/w/${name}.wav`, result: { ok: true, input: { channels: at === 3 ? ['L', 'R'] : ['L'], durationS: 2, fs: 16000 } },
}));

/** The folder with its first recordings in the roles 0 and 1, and three of them analysed as tracks. */
async function openThree(page: Page): Promise<void> {
    // The page is looked at at rest. The way between arrangements (runtime/arrange/arrangeTravel.ts) waits up to 15 s for
    // the figure it arrives at, and these recordings have none: without it each arrangement is at rest at once.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await openEntry(page, FILES);
    await page.keyboard.press('0');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
    await page.evaluate(paths => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
    })) } })), FILES.slice(0, 3).map(file => file.filePath));
    await expect(page.locator('.track-stage')).toBeVisible();
}
/** What runs over the page's sides: the page itself, and each control in sight cut by the window's edge. */
const over = (page: Page): Promise<string[]> => page.evaluate(() => {
    const cut = document.documentElement.scrollWidth > innerWidth ? [`the page is ${document.documentElement.scrollWidth} px wide`] : [];
    for (const element of document.querySelectorAll('button, select, input, summary')) {
        const box = element.getBoundingClientRect();
        // (What is in a list one scrolls sideways is reached by scrolling it.)
        let inScroller = false;
        for (let up = element.parentElement; up && up !== document.body; up = up.parentElement) if (/auto|scroll/u.test(getComputedStyle(up).overflowX) && up.scrollWidth > up.clientWidth) inScroller = true;
        if (!element.checkVisibility() || box.width <= 1 || inScroller) continue;
        if (box.left < -1 || box.right > innerWidth + 1) cut.push(`${element.getAttribute('data-action') ?? element.className}: ${Math.round(box.left)}–${Math.round(box.right)}`);
    }
    return cut;
});

const RULE = 'Rule: the standard set of docs/design-spec.md D23. Fix: the *Styles.ts of the control\'s folder under src/webview/runtime';
for (const [width, height] of [[1400, 900], [900, 700], [390, 800]]) {
    test(`at ${width}×${height}, in the four kinds of theme, every arrangement keeps its controls inside the page and its words readable (D23)`, async ({ page }) => {
        test.setTimeout(90_000);
        await page.setViewportSize({ width, height });
        await openThree(page);
        for (const view of ['compare', 'tracks', 'tiles', 'table'] as const) {
            await showView(page, view);
            for (const kind of Object.keys(VSCODE_THEMES) as ThemeKind[]) {
                await useVscodeTheme(page, kind);
                await settled(page);
                const where = `${view}, ${kind}, ${width} px`;
                expect(await over(page), `${where}. ${RULE}`).toEqual([]);
                await expect(page.locator('#arrange-switch'), where).toBeVisible();
                await expect(page.locator('#bottom-controls'), where).toBeVisible();
                const faint = (await wordsOn(page, '#bottom-controls, #arrange-switch, #app-footer, .track-stage-bar, .entry-bar')).filter(word => word.ratio < 4.5).map(word => `${word.of} "${word.text}": ${word.ink} on ${word.ground}, ${word.ratio}:1`);
                expect(faint, `${where}: words at 4.5:1 or more (R5). ${RULE}`).toEqual([]);
            }
        }
    });
}

test('at 320 px nothing runs over the page\'s side in any arrangement (D23)', async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 700 });
    await openThree(page);
    for (const view of ['compare', 'tracks', 'tiles', 'table'] as const) {
        await showView(page, view);
        await settled(page);
        expect(await over(page), `${view}. ${RULE}`).toEqual([]);
    }
});
