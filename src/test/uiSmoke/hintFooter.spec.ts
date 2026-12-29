import { expect, test } from './canvasAudit';
import { getStrings } from '../../shared/i18n/strings';
import { buildUiSmokeHtml } from './buildHtml';
import { pointOnLane, pointOnRowAxis, rowFigure, ROW_WAVE, drawnRow } from './tracksFigures';


const STR = getStrings('en');

test('hints show in the footer instead of tooltips beside the pointer', async ({ page }) => {
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    const footer = page.locator('#hint-footer');
    await expect(footer).toBeVisible();
    // The lane view has no native tooltips; the entry table and comparison add them on purpose (titledHintAttr).
    await expect(page.locator('[title]:not(#entry-screen *)')).toHaveCount(0);

    await page.locator('#tb-more-menu > summary').hover();
    await expect(footer).toHaveText(STR.toolbarMoreExports);
    // The bar at the bottom explains its controls in the same footer.
    await page.locator('#bottom-controls [data-action="play-mode"][data-mode="follow"]').hover();
    await expect(footer).toHaveText(STR.btnFollowCursorTitle);

    await drawnRow(page);
    const plot = await pointOnLane(page, rowFigure(0), ROW_WAVE, 0.5);
    await page.mouse.move(plot.x, plot.y);
    await expect(footer).toHaveText(STR.hintRowClickPlays + ' / ' + STR.hintRowDrag + ' / ' + STR.hintDoubleClickResetZoom + ' / ' + STR.hintWheelGestures);

    const footerBox = await footer.boundingBox();
    const viewport = page.viewportSize();
    if (!footerBox || !viewport) throw new Error('footer has no layout box');
    // A wide page says them in the empty middle of the top row, a narrower one at the bottom (docs/design-spec.md, D01).
    expect(viewport.width).toBeGreaterThanOrEqual(1360);
    expect(Math.round(footerBox.y)).toBe(0);
    await page.setViewportSize({ width: 1200, height: viewport.height });
    await expect.poll(async () => { const box = (await footer.boundingBox())!; return Math.round(box.y + box.height); }).toBe(viewport.height);
});

test('axes, the spectrum and every toolbar control explain their gestures in the footer', async ({ page }) => {
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    const footer = page.locator('#hint-footer');
    await expect(page.locator('#toolbar :is(button, summary, input):not([data-hint])')).toHaveCount(0);

    await page.locator('[data-action="zoom-in"]').hover();
    await expect(footer).toHaveText(STR.hintZoomIn);
    // A row's axis is its Figure's: it says what a double-click on it does, as every Figure's axis does.
    const axis = await pointOnRowAxis(page, 'amplitude');
    await page.mouse.move(axis.x, axis.y);
    await expect(footer).toHaveText(STR.compareHintAxis);

    const spectrum = page.locator('#spectrum-overlay-plot');
    const box = await spectrum.boundingBox();
    if (!box) throw new Error('spectrum canvas has no layout box');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(footer).toHaveText(STR.hintSpectrumPlot);
    await page.mouse.move(box.x + 4, box.y + box.height / 2);
    // An axis of the Figure says what a double-click on it does, as on the comparison's.
    await expect(footer).toHaveText(STR.compareHintAxis);
});

