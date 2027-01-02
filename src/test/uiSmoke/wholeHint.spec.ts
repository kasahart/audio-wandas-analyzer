import { expect, test } from './canvasAudit';
import { getStrings } from '../../shared/i18n/strings';
import { openEntry } from './entryHelpers';

const RULE = 'Rule: a hint is read whole where it is shown, in either language and at any width, and covers nothing the pointer is on (docs/design-spec.md D01). Fix: src/webview/runtime/common/wholeHint.ts';
/** The longest hint there is: whatever is shown for another, this one is the one that does not fit first. */
const longest = (language: 'en' | 'ja'): string => Object.entries(getStrings(language)).flatMap(([name, text]) => (/hint/iu.test(name) && typeof text === 'string' ? [text] : [])).sort((a, b) => b.length - a.length)[0];
const files = ['one.wav', 'two.wav'].map(name => ({ filePath: `/d/${name}`, result: { ok: true as const, input: { channels: [{}], durationS: 1, fs: 8000 } } }));

for (const language of ['en', 'ja'] as const) for (const width of [1400, 1000, 420]) {
    test(`a hint too long for its line is shown whole once the pointer rests, in ${language} at ${width} px (#1541)`, async ({ page }) => {
        await page.setViewportSize({ width, height: 800 });
        await openEntry(page, files, { language });
        const line = page.locator('#hint-footer'), whole = page.locator('#hint-whole'), text = longest(language);
        // (A narrow page has no room for the button of "touch plays".)
        const below = page.locator('#bottom-controls button:visible').first();
        const row = page.locator('[data-entry-rows] tr.entry-row').first();
        for (const on of [page.locator('#arrange-switch [data-stop="tiles"]'), below, row]) {
            await on.evaluate((element, hint) => { element.setAttribute('data-hint', hint); element.querySelectorAll('[data-hint]').forEach(inner => inner.setAttribute('data-hint', hint)); }, text);
            await on.hover();
            await expect(line).toHaveText(text);
            await expect(whole, RULE).toBeVisible();
            await expect(whole, RULE).toHaveText(text);
            const seen = await whole.evaluate(element => { const { left, top, right, bottom } = element.getBoundingClientRect(); return { left, top, right, bottom, cut: element.scrollHeight > element.clientHeight + 1 || element.scrollWidth > element.clientWidth + 1 }; });
            expect(seen.cut, RULE).toBe(false);
            expect(Math.min(seen.left, seen.top), RULE).toBeGreaterThanOrEqual(0);
            expect(seen.right, RULE).toBeLessThanOrEqual(width);
            expect(seen.bottom, RULE).toBeLessThanOrEqual(800);
            const own = (await on.boundingBox())!;
            expect(seen.right <= own.x || seen.left >= own.x + own.width || seen.bottom <= own.y || seen.top >= own.y + own.height, `${RULE} (${JSON.stringify([seen, own])})`).toBe(true);
        }
        // Moved on to what has a short one, or nothing to say: it goes.
        await below.evaluate(element => element.setAttribute('data-hint', 'short'));
        await below.hover();
        await expect(line).toHaveText('short');
        await expect(whole, RULE).toBeHidden();
    });
}
