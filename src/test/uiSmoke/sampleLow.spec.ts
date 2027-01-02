import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, settled, test, type Page } from './canvasAudit';
import { backendRequired, openEntry, type ScannedFile } from './entryHelpers';
import { bridgeComparison, bridgeTiles, RealBackend } from './realBackend';
import { openStaticPage } from './staticPage';
import { getStrings, type UiStrings } from '../../shared/i18n/strings';
import { sampleOpeningMessage } from '../../shared/samples/sampleOpeningMessage';
import { SAMPLE_RATE_HZ, SAMPLE_SETS } from '../../shared/samples/sampleSet';

/**
 * The fan of the inspection sample whose added sound is low (#1586): a linear axis has hardly room for it, so after the
 * other three the line leads to the axis and back to the pictures. VS Code's page with the real pictures, and the browser version's.
 */
const RULE = 'Rule: what the line says alone is enough to find every recording a sound was added to (docs/display-rules/R01.md). Fix: low in src/webview/runtime/common/sampleTour.ts';
const SET = SAMPLE_SETS.find(set => set.id === 'inspect')!;
let backend: RealBackend | undefined;
let folder = '', why = '';
test.beforeAll(async () => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'sample-low-'));
    for (const file of SET.files()) if (file.path.endsWith('.wav')) writeFileSync(path.join(folder, file.path), file.bytes);
    try { backend = new RealBackend(); await backend.request({ cmd: 'ping' }).catch(() => undefined); } catch (error) { why = String(error); }
});
test.afterAll(() => { backend?.close(); rmSync(folder, { recursive: true, force: true }); });

/** A fan's picture pressed. (Only the tiles near the window's are in the page: it is scrolled to.) */
async function pick(page: Page, fan: string): Promise<void> {
    const box = page.locator('[data-entry-tiles]'), caption = box.locator(`.entry-tile[data-key$="fan-${fan}.wav"] [data-tile-caption]`);
    await box.evaluate(own => { own.scrollTop = 0; });
    // (The tiles are made anew as the axis changes: one that goes as it is pressed is looked for again, from the top at the end.)
    await expect(async () => {
        if (!await caption.count()) await box.evaluate(own => { own.scrollTop = own.scrollTop + own.clientHeight >= own.scrollHeight - 1 ? 0 : own.scrollTop + own.clientHeight / 2; });
        await expect(caption).toBeVisible({ timeout: 200 });
        await caption.click({ timeout: 1_000 });
    }).toPass({ timeout: 15_000, intervals: [50] });
}
/** The line leads to the axis's button, in the row or in its "…", by the control marked alone. */
async function toAxis(page: Page, words: UiStrings): Promise<void> {
    const text = page.locator('#sample-note .sample-note-text'), next = page.locator('[data-next]');
    const [row, menu] = [words.sampleTourLow, words.sampleTourLowMenu].map(line => line.replace('{button}', words.btnFrequencyLinear));
    await expect(text, RULE).toHaveText(new RegExp(`^(${[row, menu].map(line => line.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')).join('|')})$`, 'u'));
    // (Marked, it takes no more room in the row: else it goes into the "…", is no longer marked there, comes back, and so on.)
    const moves = await page.evaluate(async () => {
        const where = (): string => { const own = document.querySelector('[data-next]'); return `${own?.tagName} ${!!own?.closest('[data-entry-more]')} ${document.querySelector('#sample-note .sample-note-text')?.textContent}`; };
        const seen: string[] = [];
        for (let frame = 0; frame < 40; frame++) {
            await new Promise(next => { requestAnimationFrame(next); });
            if (seen[seen.length - 1] !== where()) seen.push(where());
        }
        return seen;
    });
    expect(moves, 'Rule: the line and the control to press stay where they are until something is pressed (docs/display-rules/R10.md). Fix: the word of [data-next] takes no room in a row of conditions, src/webview/runtime/common/emptyStyles.ts').toHaveLength(1);
    const axis = page.locator('[data-entry-conds] [data-action="frequency-scale"]');
    if (await next.evaluate(own => own.tagName) === 'SUMMARY') await next.click();
    await expect(next, RULE).toHaveAttribute('data-action', 'frequency-scale');
    await next.click();
    await expect(axis, RULE).toHaveAttribute('data-frequency-scale', 'log');
}

for (const language of ['en', 'ja'] as const) {
    test(`three fans found, the line leads to the axis and to the fourth, which is then in sight; VS Code's page (${language}, #1586)`, async ({ page }) => {
        test.skip(!backend && !backendRequired(), `no Python backend with wandas: ${why}`);
        test.setTimeout(60_000);
        const words = getStrings(language);
        await page.setViewportSize({ width: 1400, height: 900 });
        const files: ScannedFile[] = SET.files().filter(file => file.path.endsWith('.wav')).map(file => ({ filePath: path.join(folder, file.path), result: { ok: true, input: { channels: [{}], durationS: 3, fs: SAMPLE_RATE_HZ } } }));
        await openEntry(page, files, { language });
        const stop = await bridgeComparison(page, backend!, {});
        const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: words.fileNotInSession });
        try {
            await page.evaluate(data => window.postMessage(data, '*'), sampleOpeningMessage(SET, file => path.join(folder, file)));
            const text = page.locator('#sample-note .sample-note-text');
            await expect(text).toHaveText(words.sampleTourPick.replace('{base}', 'fan-01.wav'));
            for (const fan of ['09', '04', '11']) await pick(page, fan);
            await toAxis(page, words);
            if (process.env.AWA_SHOT) { await settled(page); await page.screenshot({ path: `${process.env.AWA_SHOT}-low-${language}-1.png` }); }
            await expect(text, RULE).toHaveText(words.sampleTourLowFind);
            await expect(page.locator('[data-entry-tiles]'), RULE).toHaveAttribute('data-next', words.sampleTourNext);
            if (process.env.AWA_SHOT) { await settled(page); await page.screenshot({ path: `${process.env.AWA_SHOT}-low-${language}-2.png` }); }
            await pick(page, '07');
            await expect(text, RULE).toContainText('fan-07');
        } finally { await tiles.stop(); await stop(); }
    });
}

for (const width of [1400, 390]) {
    test(`three fans found, the line leads to the axis and to the fourth; the browser version (${width} px, #1586)`, async ({ page }) => {
        await page.setViewportSize({ width, height: 850 });
        await openStaticPage(page);
        await page.locator('#empty-state [data-sample-set="inspect"]').click();
        const words = getStrings('en'), text = page.locator('#sample-note .sample-note-text');
        await expect(text).toContainText('fan-01');
        for (const fan of ['04', '09', '11']) await pick(page, fan);
        await toAxis(page, words);
        await expect(text, RULE).toHaveText(words.sampleTourLowFind);
        await pick(page, '07');
        await expect(text, RULE).toContainText('fan-07');
    });
}
