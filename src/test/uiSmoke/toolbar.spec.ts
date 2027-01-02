import { expect, settled, test, type Locator, type Page } from './canvasAudit';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStaticPage, tinyWav } from './staticPage';
import { buildUiSmokeHtml } from './buildHtml';
import { drawnRow, hoverLane, laneOf, pointOnLane, rowFigure, ROW_SPECTROGRAM, ROW_WAVE, seenFigure } from './tracksFigures';
import { getStrings } from '../../shared/i18n/strings';
import { LIGHT_OWN_COLORS, LIGHT_ROLE_COLORS } from '../../shared/gui/roleColors';
import { roleCell } from './entryHelpers';
import { ADD_MENU, pressInMenu, showView, toggleTableSize } from './viewSwitch';



/** An opened folder starts with the entry table in the side panel beside the tracks (the switch's Table widens it). */
async function leaveEntryTable(page: Page) {
    await expect(page.locator('#entry-screen')).toBeVisible();
    await expect(page.locator('#entry-screen')).not.toHaveClass(/is-max/);
}

/**
 * A folder just opened, once its table has stopped moving. The table is shown at once and then moves: the controls
 * above it wrap again as the scan recipe (a fetch) and the files' headers (file reads) arrive, and each arrival
 * shifts every row by a line or two. Use this before the test acts on a row's place.
 */
async function folderListed(page: Page) {
    await leaveEntryTable(page);
    expect(await settled(page), 'the page kept working after the folder was listed, so its rows may still move. Find what it is waiting for or keeps asking for: '
        + 'a wait from outside the page belongs in installSettleTracker (canvasAudit.ts), and an answer of the stand-in Worker the page does not take is asked again for ever').toBe(true);
}

/** The browser host has stored a folder's session with this CSV (IndexedDB, idbStore.ts): what the next folder opened may find. */
async function csvStored(page: Page, name: string) {
    await expect.poll(() => page.evaluate(() => new Promise<unknown[]>((resolve, reject) => {
        const opening = indexedDB.open('audio-wandas-analyzer', 1);
        opening.onerror = () => reject(new Error(String(opening.error)));
        opening.onsuccess = () => {
            const all = opening.result.transaction('entry').objectStore('entry').getAll();
            all.onerror = () => reject(new Error(String(all.error)));
            all.onsuccess = () => { opening.result.close(); resolve(all.result.map((item: { name?: unknown } | null) => item?.name)); };
        };
    })), `the table's session was not stored with ${name}`).toContain(name);
}

/**
 * The recordings asked for are read. Until then the browser host answers another file with "Preparing…" and opens
 * nothing (staticHost.ts `loading`), so a press made earlier is lost. Its file button is off for just as long. Call this
 * once a track or the line of the set pressed last is on the page: right after the press the reading has not begun.
 */
async function recordingsRead(page: Page) {
    await expect(page.locator('[data-action="browser-open-wav"]'), 'the recordings pressed last are still being read, or their reading never ended. '
        + 'Rule: the file button is off exactly while the browser host reads (staticHost.ts `loading`). Fix: loadBatch() sets both back when a batch ends').toBeEnabled();
}

/** Another sample set, from the Add menu, whether or not the last one is read: it takes its place. */
async function openNextSet(page: Page, id: string) {
    const menu = page.locator('#add-menu');
    await menu.locator('summary').click();
    await menu.locator(`[data-sample-set="${id}"]`).click();
}

/** A file's row in the side panel's entry table. */
const WAV_BYTES = Array.from(tinyWav());
const entryRow = (page: Page, filePath: string) => page.locator(`#entry-dock tr[data-file-path="${filePath}"]`);

/**
 * A row's ▶: the file becomes a track. The ▶ exists only on the row under the pointer, and the pointer stays where
 * hover() put it, so the rows must not move between the hover and the click: the page is given time to finish what
 * it is doing first. If the click still times out with another row "intercepting pointer events", the rows moved
 * after the hover: find what arrived late and make settled() wait for it (canvasAudit.ts).
 */
async function showRow(page: Page, filePath: string) {
    await settled(page);
    await entryRow(page, filePath).locator('td.entry-mark').click();
}

async function loadUi(page: Page) {
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
}



test('static page CSP allows the page, and Cal asks in the page: the choices, a value refused where it is typed, and Esc back to the button', async ({ page }) => {
    const cspErrors: string[] = [];
    page.on('console', message => {
        if (/Content Security Policy|violates.*directive/i.test(message.text())) cspErrors.push(message.text());
    });
    await openStaticPage(page);
    await page.locator('[data-action="browser-open-wav"]').setInputFiles({ name: 'selected.wav', mimeType: 'audio/wav', buffer: tinyWav() });
    const strings = await page.evaluate(() => (window as typeof window & { __APP_STRINGS__: Record<string, string> }).__APP_STRINGS__);
    const calibration = page.locator('[data-action="configure-calibration"]');
    await expect(calibration).toHaveCount(1);
    await expect(calibration).toHaveCSS('opacity', '1');
    await calibration.click();
    const box = page.getByRole('dialog').and(page.locator('[data-web-choice]'));
    await box.getByRole('button').first().click();
    await box.getByRole('button', { name: strings.calModeCalibratedLabel }).first().click();
    const field = box.getByRole('textbox');
    await expect(field).toBeFocused();
    await field.fill('x');
    await field.press('Enter');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    // Typing in the box is no shortcut of the page behind it, and the box is inside the window.
    const at = (await box.boundingBox())!, size = page.viewportSize()!;
    expect(at.x >= 0 && at.y >= 0 && at.x + at.width <= size.width && at.y + at.height <= size.height).toBe(true);
    await page.keyboard.press('Escape');
    await expect(box).toHaveCount(0);
    expect(cspErrors).toEqual([]);
});


test('static page: with a track shown the page comes to rest, so settled() can be used on it', async ({ page }) => {
    await openStaticPage(page);
    await page.locator('[data-action="browser-open-wav"]').setInputFiles({ name: 'selected.wav', mimeType: 'audio/wav', buffer: tinyWav() });
    await expect(page.locator('.track-row')).toHaveCount(1);
    expect(await settled(page), 'the page kept working with one track shown and nothing playing. It is asking the stand-in Worker (staticWorkerInit) again for an answer it did not take: '
        + 'make the stand-in answer every command as the real worker would (a lane waits on its track\'s detail until it is answered, with or without a spectrogram), or settled() waits its whole 10 s wherever a track is shown').toBe(true);
});

test('static page: a row\'s answers that came with nothing to draw are asked once, and the row says so', async ({ page }) => {
    await openStaticPage(page, '', 'none');
    await page.locator('[data-action="browser-open-wav"]').setInputFiles({ name: 'selected.wav', mimeType: 'audio/wav', buffer: tinyWav() });
    await expect(page.locator('.track-row')).toHaveCount(1);
    const fix = 'A valid answer with nothing to draw is the answer under what it was asked for (screens/trackRows.ts keeps it as the recording\'s `whole`): the rows ask again only when the analysis, the settings or the file\'s version change';
    expect(await settled(page), `the page kept working with one track shown: its row asks for its answers again on every frame. ${fix}`).toBe(true);
    await settled(page);
    expect(await page.evaluate(() => (window as typeof window & { __rowAsks?: number }).__rowAsks), `the row's answers were asked more than once. ${fix}`).toBe(1);
    // Its last word is that there is nothing it can draw, not "Loading".
    await expect(page.locator('.track-row-says').first(), `a row whose answers came with nothing to draw must say so. ${fix}`).toHaveText(getStrings('en').rowTooLarge);
});

test('static page: the empty view offers the sample sets, the one to start with first; a set opens as a folder with its CSV and first tracks, and then is no longer offered', async ({ page }) => {
    // A CSV the user picked earlier is kept for their next folder: the samples' scores never take its place.
    const mine = { name: 'mine.csv', text: 'filename,x\na.wav,1\n' };
    await openStaticPage(page, `localStorage.setItem('audioWandasAnalyzer.viewState.csv', ${JSON.stringify(JSON.stringify(mine))});`);
    const strings = await page.evaluate(() => (window as typeof window & { __APP_STRINGS__: Record<string, string> }).__APP_STRINGS__);
    const sets = page.locator('#empty-state [data-action="open-samples"]');
    await expect(page.locator('#sample-sets-heading')).toHaveText(strings.samplesChoose);
    // The browser offers the sets it can show (not the monitor's months, which need the trend view).
    expect(await sets.evaluateAll(buttons => buttons.map(button => button.getAttribute('data-sample-set')))).toEqual(['inspect', 'start', 'designs', 'run-up', 'shaker']);
    await expect(sets.first()).toHaveClass(/is-start/);
    await expect(sets.first()).toContainText(strings.sampleStartHere);
    await expect(sets.first()).toContainText(strings.sampleInspectTitle);
    // Over them, where the sound stays and how large a file may be, with nothing to open first (#1491).
    await expect(page.locator('#empty-state .empty-facts')).toBeVisible();
    await expect(page.locator('#empty-state .empty-facts div')).toHaveText([strings.browserAboutPrivacy, strings.browserAboutFileLimits]);
    // Beside them, the guide to what to record so the same works on one's own recordings.
    const guide = page.locator('#empty-state a.own-data-guide');
    await expect(guide).toHaveText(strings.ownDataGuide);
    await expect(guide).toHaveAttribute('href', strings.ownDataGuideUrl);
    await expect(guide).toBeVisible();
    await page.locator('#empty-state [data-sample-set="inspect"]').click();
    // The folder is listed on the entry table with its scores attached: every recording has its CSV row.
    await expect(page.locator('#entry-screen')).toBeVisible();
    await expect(page.locator('[data-entry-source]')).toContainText('scores.csv (12 of ');
    await expect(page.locator('#entry-screen')).not.toContainText('run-up.wav');
    await expect(sets.first()).toBeHidden();
    await expect(guide).toBeHidden();
    // Another set, then back: the inspection set's scores come back with it. Its first recording is compared by now, and
    // the table's choices are stored: neither brings it back beside the next set's.
    await expect(page.locator('.track-row')).toHaveCount(1);
    await settled(page);
    await openNextSet(page, 'shaker');
    await expect(page.locator('[data-entry-source]')).not.toContainText('scores.csv');
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect(page.locator('.track-row').first()).toContainText('input');
    await settled(page);
    await csvStored(page, 'mine.csv');
    await expect(page.locator('[data-entry-source]'), 'Rule: a set\'s scores stay with that set. Fix: withCsvToAttach (entrySession.ts)').not.toContainText('scores.csv');
    await expect(page.locator('.track-row'), 'Rule: a sample set opens with its own recordings, none of the set opened before it. Fix: slotsOfFolder (entrySlots.ts)').toHaveCount(2);
    await openNextSet(page, 'inspect');
    await expect(page.locator('[data-entry-source]')).toContainText('scores.csv (12 of ');
    // The session stored while the shaker's set was open has the CSV kept from before: it does not take the scores' place.
    await settled(page);
    await expect(page.locator('[data-entry-source]'), 'Rule: a CSV the folder brings wins over one carried over from before. Fix: withCsvToAttach (entrySession.ts)').toContainText('scores.csv (12 of ');
    expect(await page.evaluate(() => localStorage.getItem('audioWandasAnalyzer.viewState.csv')), 'the user\'s kept CSV must stay theirs: a folder\'s own CSV is not kept as the CSV picked last time (entryRuntime.ts open())').toBe(JSON.stringify(mine));
    // A CSV picked for the set is the user's: it comes back when the set is opened again.
    await page.locator('[data-entry-csv-input]').setInputFiles({ name: 'picked.csv', mimeType: 'text/csv', buffer: Buffer.from(mine.text, 'utf8') });
    await expect(page.locator('[data-entry-source]')).toContainText('picked.csv');
    await csvStored(page, 'picked.csv');
    await openNextSet(page, 'inspect');
    await settled(page);
    await expect(page.locator('[data-entry-source]'), 'Rule: a CSV the user picked is kept over the one the folder brings. Fix: withCsvToAttach (entrySession.ts)').toContainText('picked.csv');
});

test('static page: the getting-started set opens just its two fans, both as tracks, and the samples menu opens another set', async ({ page }) => {
    await openStaticPage(page);
    await page.locator('#empty-state [data-sample-set="start"]').click();
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect(page.locator('.track-row').first()).toContainText('fan-plain');
    await expect(page.locator('.track-row').nth(1)).toContainText('fan-whine');
    // The set list has left the empty view, but another set is one menu away, without reloading the page.
    const menu = page.locator('#add-menu');
    await expect(menu).toBeVisible();
    await openNextSet(page, 'shaker');
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect(page.locator('.track-row').first()).toContainText('input');
    await expect(menu).not.toHaveAttribute('open', '');
    // It closes like the other menus: a press outside it, or Esc.
    await menu.locator('summary').click();
    await expect(menu).toHaveAttribute('open', '');
    await page.mouse.click(900, 700);
    await expect(menu).not.toHaveAttribute('open', '');
    await menu.locator('summary').click();
    await page.keyboard.press('Escape');
    await expect(menu).not.toHaveAttribute('open', '');
    // Back to the first set: the same folder again, not a second copy of it beside the first.
    await openNextSet(page, 'start');
    await expect(page.locator('.track-row').first()).toContainText('fan-plain');
    await expect(page.locator('#entry-dock tr[data-file-path]')).toHaveCount(4);
    await expect(page.locator('#entry-dock tr[data-file-path*="(2)"]')).toHaveCount(0);
});

test('static page: a sample set opens on what it shows: the cursor spectrum open, the cursor where it shows, the input as reference; once (#1015)', async ({ page }) => {
    await openStaticPage(page);
    const collapse = page.locator('#spectrum-section-header [data-action="toggle-spectrum-panel"]');
    const cursorAt = (): Promise<number> => page.locator('#tracks-wrapper').evaluate(el => Number((el as HTMLElement).dataset.cursorAt));
    const fix = 'Fix: SAMPLE_SETS opening (samples/sampleSet.ts) is applied by runtime/common/sampleOpening.ts with the controls\' own setters (comparisonRuntime.ts createSampleOpening)';
    await expect(collapse, 'the cursor spectrum starts folded on an empty page').toHaveAttribute('aria-expanded', 'false');
    await page.locator('#empty-state [data-sample-set="run-up"]').click();
    await expect(page.locator('.track-row')).toHaveCount(1);
    await expect(collapse, `run-up: the cursor spectrum opens. ${fix}`).toHaveAttribute('aria-expanded', 'true');
    // (The page's stand-in recordings are shorter than the run-up: the cursor stops at their end, past 0.)
    await expect.poll(cursorAt, { message: `run-up: the cursor goes where the gear's orders are clear (4.6 s, or the stand-in's end). ${fix}` }).toBeGreaterThan(0);

    // Shaker: the input becomes the reference, so the transfer function and coherence are beside the spectrum.
    await openNextSet(page, 'shaker');
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect(page.locator('#spectrum-section'), `shaker: input.wav is the reference (◎). ${fix}`).toHaveClass(/has-pair/);
    await expect(page.locator('.track-row').first().locator('[data-action="set-pair-reference"][aria-pressed="true"]')).toHaveCount(1);

    // What the user changes stays theirs: folding the spectrum is not undone by the opening, which is over.
    await collapse.click();
    await expect(collapse, 'the opening is applied once; the user\'s fold stays').toHaveAttribute('aria-expanded', 'false');
});

test('static page: a sample set opened from the comparison\'s view goes back to the tracks, where its cursor spectrum shows (#1015)', async ({ page }) => {
    await openStaticPage(page);
    await page.locator('#empty-state [data-sample-set="start"]').click();
    await expect(page.locator('.track-row')).toHaveCount(2);
    await showView(page, 'compare');
    await expect(page.locator('.track-stage')).toBeVisible();
    await openNextSet(page, 'run-up');
    await expect(page.locator('#spectrum-section'), 'the comparison\'s view hides the cursor spectrum: the opening leaves it for the tracks. Fix: comparisonRuntime.ts createSampleOpening showFiles').toBeVisible();
    await expect(page.locator('#spectrum-section-header [data-action="toggle-spectrum-panel"]')).toHaveAttribute('aria-expanded', 'true');
});

test('static page: a sample set just opened says in one line what it shows; its ✕, another set or a folder takes it off (#1016)', async ({ page }) => {
    await openStaticPage(page);
    const strings = await page.evaluate(() => (window as typeof window & { __APP_STRINGS__: Record<string, string> }).__APP_STRINGS__);
    const note = page.locator('#sample-note');
    const fix = 'Fix: common/sampleNote.ts show, filled from sampleSetText(set).look once sampleOpening.ts showed what it says';
    await expect(note, 'no note before a sample set is opened').toBeHidden();
    await page.locator('#empty-state [data-sample-set="start"]').click();
    await expect(note, `the set's line shows. ${fix}`).toBeVisible();
    await expect(note.locator('.sample-note-text')).toHaveText(strings.sampleStartLook);
    await expect(note.locator('.sample-note-label')).toHaveText(strings.sampleNoteLabel);
    // Another set: its own line in place of the first's.
    await openNextSet(page, 'shaker');
    await expect(note.locator('.sample-note-text')).toHaveText(strings.sampleShakerLook);
    await note.locator('[data-action="sample-note-close"]').click();
    await expect(note, `✕ takes it off. ${fix}`).toBeHidden();
    // A folder of one's own is not a sample set: no line, and the one before does not come back.
    await openNextSet(page, 'start');
    await expect(note.locator('.sample-note-text')).toHaveText(strings.sampleStartLook);
    await recordingsRead(page);
    await page.locator('[data-action="browser-open-wav"]').setInputFiles({ name: 'mine.wav', mimeType: 'audio/wav', buffer: tinyWav() });
    await expect(note, `another folder or file takes it off. ${fix}`).toBeHidden();
});

test('static page: Show the answer opens the inspection sorted by score, its top fan compared with fan-01 on the averaged spectrum (#1015, #1398)', async ({ page }) => {
    await openStaticPage(page);
    // The chain the Pages build ships (the stand-in serves an empty one): the averaged spectrum is its last step.
    await page.route('http://awa.test/recipes/**', route => route.fulfill({ contentType: 'application/json', body: readFileSync(join(process.cwd(), 'python-backend/recipes/entry-scan.recipe.json'), 'utf8') }));
    const fix = 'Fix: SAMPLE_SETS inspect tour.answer (samples/sampleSet.ts) is applied by runtime/common/sampleOpening.ts after the table\'s session came back (entryRuntime.ts loaded / setSort / compareOn)';
    await page.locator('#empty-state [data-sample-set="inspect"]').click();
    await expect(page.locator('[data-entry-source]')).toContainText('scores.csv (12 of ');
    await page.locator('[data-action="sample-answer"]').click();
    const rows = page.locator('#entry-dock tr.entry-row[data-file-path]');
    await expect.poll(() => rows.first().getAttribute('data-file-path'), { message: `the table is sorted by score, highest (fan-09) first. ${fix}` }).toMatch(/fan-09\.wav$/);
    await expect(page.locator('.track-stage'), `the comparison opens. ${fix}`).toBeVisible();
    const bar = page.locator('.track-stage-bar');
    await expect(bar.locator('.step-chip.is-current'), `it opens on one step of the chain. ${fix}`).toHaveCount(1);
    await expect(bar.locator('.step-chip.is-current [data-step-hold="node-1"]'), `it opens on the averaged spectrum (welch), not the input. ${fix}`).toHaveCount(1);
    // fan-01 is the base (slot 0) and fan-09 compare 1, nothing else compared.
    const slotOf = (name: string) => page.locator(`#entry-dock tr.entry-row[data-file-path$="${name}"] .role-cell.is-on`);
    await expect(slotOf('fan-01.wav')).toHaveText('0');
    await expect(slotOf('fan-09.wav')).toHaveText('1');
    await expect(page.locator('#sample-note .sample-note-text'), 'the line says the order now on screen').toContainText('fan-09');
    await expect(page.locator('[data-action="sample-answer"]')).toBeHidden();
    await expect(page.locator('[data-next]'), 'the way is over: no control is marked').toHaveCount(0);
});

test('static page: the designs open listed as groups, B and C compared with A as the base; once (#1460)', async ({ page }) => {
    await openStaticPage(page);
    const strings = await page.evaluate(() => (window as typeof window & { __APP_STRINGS__: Record<string, string> }).__APP_STRINGS__);
    const fix = 'Fix: SAMPLE_SETS designs opening.groups (samples/sampleSet.ts) is applied by entry/entryOpened.ts compareGroups()';
    await page.locator('#empty-state [data-sample-set="designs"]').click();
    const groups = page.locator('#entry-dock [data-entry-rows] tr.is-condition');
    await expect(groups.locator('.entry-nm'), fix).toHaveText(['design-A', 'design-B', 'design-C']);
    await expect(groups.locator('.entry-condition-n')).toHaveText(Array(3).fill(strings.conditionCount.replace('{n}', '3')));
    await expect(page.locator('#entry-dock [data-entry-rows] tr.entry-row:not(.is-condition)'), `closed: the groups alone are listed. ${fix}`).toHaveCount(0);
    await expect(page.locator('[data-action="entry-base"]'), fix).toHaveValue('group:design-A');
    for (const slot of [0, 1, 2]) await expect(groups.nth(slot).locator('.role-cell.is-on'), fix).toHaveText(String(slot));
    await expect(page.locator('.track-stage'), `the comparison opens. ${fix}`).toBeVisible();
    await expect(page.locator('#sample-note .sample-note-text')).toHaveText(strings.sampleDesignsLook);
    // What the user changes stays theirs.
    await page.locator('[data-action="entry-base"]').selectOption('group:design-B');
    await settled(page);
    await expect(page.locator('[data-action="entry-base"]'), 'the opening is applied once').toHaveValue('group:design-B');
});

/** The inspection set just opened, on its pictures. */
async function openInspection(page: Page): Promise<{ note: Locator; next: Locator; tile: (fan: string) => Locator; strings: Record<string, string> }> {
    await page.locator('#empty-state [data-sample-set="inspect"]').click();
    const note = page.locator('#sample-note');
    await expect(note.locator('.sample-note-label')).toHaveText(/^1 \/ 5/);
    return {
        note, next: page.locator('[data-next]'),
        tile: fan => page.locator(`[data-entry-tiles] .entry-tile[data-key$="${fan}.wav"]`),
        strings: await page.evaluate(() => (window as typeof window & { __APP_STRINGS__: Record<string, string> }).__APP_STRINGS__),
    };
}

for (const width of [1400, 390]) {
    test(`static page: the inspection opens on its twelve pictures at once and the line leads on, each step done in the app's own control (${width} px, #1398)`, async ({ page }) => {
        await page.setViewportSize({ width, height: 850 });
        await openStaticPage(page);
        const { note, next, tile } = await openInspection(page);
        const label = note.locator('.sample-note-label'), text = note.locator('.sample-note-text');
        const fix = 'Fix: common/sampleTour.ts tourStep, and the control it marks';
        await expect(page.locator('[data-entry-tiles] .entry-tile').first()).toHaveAttribute('data-key', /fan-01\.wav$/);
        await expect(tile('fan-01')).toHaveClass(/slot-0/);
        await expect(page.locator('[data-entry-tiles] .entry-tile.has-slot'), 'nothing is compared yet').toHaveCount(1);
        await expect(next, `the pictures are what to press. ${fix}`).toHaveAttribute('data-entry-tiles', '');
        expect(await page.locator('[data-entry-tiles]').evaluate(box => box.querySelector('[data-entry-tiles-inner]')!.getBoundingClientRect().top - box.getBoundingClientRect().top - parseFloat(getComputedStyle(box).paddingTop)), 'Rule: the tiles in sight are reckoned from the top of their box. Fix: emptyStyles.ts .entry-tiles[data-next]::before takes no height').toBe(0);
        // The line is over nothing and under nothing: the table over the window starts below it.
        const [line, screen] = [await note.boundingBox(), await page.locator('#entry-screen').boundingBox()];
        expect(screen!.y, 'Fix: --sample-note-height (sampleNote.ts) moves .entry-screen.is-max').toBeGreaterThanOrEqual(line!.y + line!.height - 1);

        // A fan with nothing added is said to be one, with what to look for.
        await tile('fan-02').locator('[data-tile-caption]').click();
        await expect(text).toContainText('Nothing was added to fan-02');
        await expect(label).toHaveText(/^1 \/ 5/);
        // (Only the tiles near the window's are in the page.)
        await page.locator('[data-entry-tiles]').hover();
        await expect(async () => {
            if (!await tile('fan-04').count()) await page.mouse.wheel(0, 150);
            await expect(tile('fan-04')).toBeAttached({ timeout: 300 });
        }).toPass();
        await tile('fan-04').locator('[data-tile-caption]').click();
        await expect(label, `picked: listen. ${fix}`).toHaveText(/^[23] \/ 5/);
        await expect(tile('fan-04'), 'Rule: a press gives no number (docs/design-spec.md D11). Fix: entry/entryRuntime.ts pressRow()').not.toHaveClass(/has-slot/);
        await roleCell(tile('fan-04'), 1).click();
        await expect(tile('fan-04')).toHaveClass(/slot-1/);
        // Leaving the pictures and coming back leaves the step as it is.
        const said = await text.textContent();
        await showView(page, 'tracks');
        await expect(label).toHaveText(/^[23] \/ 5/);
        await showView(page, 'tiles');
        await expect(text).toHaveText(said!);
        await showView(page, 'compare');
        await expect(label, `in the comparison: the band. ${fix}`).toHaveText(/^4 \/ 5/);
        await expect(note.locator('[data-action="sample-answer"]')).toBeHidden();
    });
}

test('static page: where a role\'s button does not play (Touch plays off, the table), the line leads to the recording\'s own ▶ (#1398)', async ({ page }) => {
    await openStaticPage(page);
    const { note, next, tile } = await openInspection(page);
    await page.locator('[data-bc="touch"]').click();
    await tile('fan-04').locator('[data-tile-caption]').click();
    await expect(note.locator('.sample-note-text')).toHaveText('Press ▶ at fan-04.wav to listen to it.');
    await expect(next).toHaveAttribute('data-action', 'entry-row-play');
    await next.click();
    await expect(note.locator('.sample-note-text'), 'Fix: common/sampleTour.ts listenTo').toContainText('press ▶ at fan-01.wav');
    await showView(page, 'table');
    await expect(next).toHaveAttribute('data-action', 'entry-row-play');
    await next.click();
    await expect(note.locator('.sample-note-label')).toHaveText(/^3 \/ 5/);
});

test('static page: ✕ ends the way through the inspection for good, and the folder opened again does not start it (#1398)', async ({ page }) => {
    await openStaticPage(page);
    const { note, next, tile } = await openInspection(page);
    await note.locator('[data-action="sample-note-close"]').click();
    await expect(note).toBeHidden();
    await expect(next).toHaveCount(0);
    await roleCell(tile('fan-04'), 1).click();
    await expect(tile('fan-04')).toHaveClass(/slot-1/);
    await settled(page);
    await expect(note, 'Rule: closed, the line does not come back by itself. Fix: pageSampleOpening.ts close').toBeHidden();
    await expect(next).toHaveCount(0);
});

test('static page: while Python starts, the inspection\'s pictures page and its line are there already (#1398)', async ({ page }) => {
    await openStaticPage(page, 'window.__pythonStarting = true;');
    const { note, tile } = await openInspection(page);
    await expect(note).toBeVisible();
    await expect(tile('fan-12')).toBeAttached();
});

test('static page: while Python starts, About gives way in the bar at the bottom and stands over nothing (#1502)', async ({ page }) => {
    await openStaticPage(page, 'window.__pythonStarting = true;');
    await openInspection(page);
    await expect(page.locator('[data-python-loading]')).toBeVisible();
    for (const width of [1000, 1200, 1400, 1800]) {
        await page.setViewportSize({ width, height: 900 });
        const about = (await page.locator('[data-action="browser-about"]').boundingBox())!, dot = (await page.locator('[data-python-indicator]').boundingBox())!, help = (await page.locator('#help-open-btn').boundingBox())!;
        const rule = `Rule: what stands in the bar never covers what is beside it (${width} px). Fix: about, aboutToggle in staticFooter.ts.`;
        expect(about.x + about.width, rule).toBeLessThanOrEqual(dot.x);
        expect(dot.x + dot.width, rule).toBeLessThanOrEqual(help.x);
        expect(about.width, 'it can still be pressed').toBeGreaterThan(40);
    }
});

test('static page prompts in the empty results pane and keeps limits behind the About disclosure', async ({ page }) => {
    await openStaticPage(page);
    const strings = await page.evaluate(() => (window as typeof window & { __APP_STRINGS__: Record<string, string> }).__APP_STRINGS__);
    await expect(page.locator('#empty-state p')).toHaveText(strings.browserEmptyPrompt);
    await expect(page.locator('span[role="status"]')).toHaveText('');
    // No empty list beside the invitation: it comes with something to list.
    await expect(page.locator('#selection-sidebar')).toBeHidden();
    await expect(page.locator('#entry-screen')).toBeHidden();
    await expect(page.locator('#selection-toolbar [data-action="open-folder"]')).toHaveText(strings.btnOpenFolder);
    await expect(page.locator('#add-menu [data-action="open-file"]')).toHaveText(strings.btnOpenFile);
    const indicator = page.locator('[data-python-indicator]');
    await expect(indicator).toHaveAttribute('data-hint', strings.browserPythonStarting);
    // The page has no header row: the status line, About and the Python dot sit in the footer row; the version is in the help.
    const footerBox = (await page.locator('#app-footer').boundingBox())!;
    await page.locator('#help-open-btn').click();
    await expect(page.locator('[data-screen-help-version]'), 'Rule: the version is in the help. Fix: helpOverlay.ts open()').toHaveText('v0.0.0');
    await page.locator('#help-close-btn').click();
    for (const part of ['span[role="status"]', '[data-action="browser-about"]']) {
        const partBox = (await page.locator(part).boundingBox())!;
        expect(partBox.y).toBeGreaterThanOrEqual(footerBox.y);
    }
    expect((await page.locator('#app').boundingBox())!.y).toBeLessThanOrEqual(1);
    const dotBox = (await indicator.boundingBox())!;
    expect(dotBox.y).toBeGreaterThanOrEqual(footerBox.y);
    expect(dotBox.x + dotBox.width).toBeLessThanOrEqual(footerBox.x + footerBox.width);
    const chooser = page.waitForEvent('filechooser');
    await pressInMenu(page.locator(`${ADD_MENU} [data-action="open-file"]`));
    expect((await chooser).isMultiple()).toBe(true);
    const panel = page.locator('[data-browser-about] ul');
    await expect(panel).toBeHidden();
    await page.locator('[data-action="browser-about"]').click();
    await expect(panel).toBeVisible();
    // Seen, not only laid out: the footer row once cut the whole panel away.
    expect(await panel.evaluate(element => { const box = element.getBoundingClientRect(); return element.contains(document.elementFromPoint(box.x + box.width / 2, box.y + 20)); }),
        'Rule: the panel is on top where it is drawn. Fix: staticFooter.ts aboutPanel must not be placed on #app-footer (overflow: hidden)').toBe(true);
    await expect(panel).toContainText(strings.browserAboutFileLimits);
    await expect(panel).toContainText(strings.browserAboutSessionLimits);
    await expect(panel).toContainText(strings.browserAboutUnsupported);
    await page.locator('#empty-state').click({ position: { x: 5, y: 5 } });
    await expect(panel).toBeHidden();
    await page.setViewportSize({ width: 820, height: 900 });
    await page.locator('[data-action="browser-about"]').click();
    const box = (await panel.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(820);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(820);
    await page.locator('#empty-state').click({ position: { x: 5, y: 5 } });
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.locator('[data-action="browser-about"]').click();
    await expect.poll(async () => { const opened = (await panel.boundingBox())!; return opened.y + opened.height; }).toBeLessThanOrEqual(footerBox.y);
    await page.setViewportSize({ width: 640, height: 900 });
    await expect.poll(async () => { const resized = (await panel.boundingBox())!; return resized.x + resized.width; }).toBeLessThanOrEqual(640);
    await page.locator('#empty-state').click({ position: { x: 5, y: 5 } });
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.locator('[data-action="browser-about"]').click();
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(page.locator('[data-action="browser-about"]')).toBeFocused();
    await page.locator('[data-action="browser-open-wav"]').setInputFiles({ name: 'selected.wav', mimeType: 'audio/wav', buffer: tinyWav() });
    await expect(page.locator('#empty-state')).toBeHidden();
    // A file opened on its own is a track at once, and a row of the entry table's "added files" in the side panel.
    await expect(entryRow(page, '/sources/selected.wav')).toHaveClass(/is-shown/);
    await expect(page.locator('#entry-screen')).not.toHaveClass(/is-max/);
    await expect(page.locator('#selection-toolbar [data-action="open-folder"]')).toHaveText(strings.btnOpenAnotherFolder);
    await page.locator('[data-action="remove-track"]').click();
    await expect(page.locator('#empty-state p')).toHaveText(strings.emptyNoTracks);
    await expect(entryRow(page, '/sources/selected.wav')).not.toHaveClass(/is-shown/);
});

test('static page opens a folder onto the entry table, whose rows become tracks with ＋ and leave with a lane\'s ×', async ({ page }) => {
    const folder = mkdtempSync(join(tmpdir(), 'awa-folder-'));
    mkdirSync(join(folder, 'rec', 'day2'), { recursive: true });
    writeFileSync(join(folder, 'rec', 'first.wav'), tinyWav());
    writeFileSync(join(folder, 'rec', 'day2', 'second.wav'), tinyWav());
    writeFileSync(join(folder, 'rec', 'notes.txt'), 'not audio');
    // Browsers without the File System Access picker fall back to the folder input.
    await openStaticPage(page, 'window.showDirectoryPicker = undefined;');
    const chooser = page.waitForEvent('filechooser');
    await pressInMenu(page.locator(`${ADD_MENU} [data-action="open-folder"]`));
    await (await chooser).setFiles(join(folder, 'rec'));
    await folderListed(page);
    await expect(page.locator('#selection-sidebar')).toBeVisible();
    await expect(page.locator('#entry-dock tr[data-file-path]')).toHaveCount(2);
    await expect(page.locator('#selection-python-environment')).toHaveCount(0);
    await expect(page.locator('#selection-results-pane #toolbar')).toHaveCount(1);
    await expect(page.locator('#directory-selection-layout')).toBeInViewport({ ratio: 1 });
    await showRow(page, '/sources/rec/first.wav');
    await expect(page.locator('.track-row')).toHaveCount(1);
    await showRow(page, '/sources/rec/day2/second.wav');
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect(entryRow(page, '/sources/rec/first.wav')).toHaveClass(/is-shown/);
    // A lane's × takes its track off; the row stays, no longer bold.
    await page.locator('[data-action="remove-track"]').first().click();
    await expect(page.locator('.track-row')).toHaveCount(1);
    await expect(entryRow(page, '/sources/rec/day2/second.wav')).toHaveClass(/is-shown/);
    // Taking off the last track frees the audio but keeps the table.
    await page.locator('[data-action="remove-track"]').first().click();
    await expect(page.locator('.track-row')).toHaveCount(0);
    await expect(page.locator('#entry-dock tr[data-file-path]')).toHaveCount(2);
    // A click on a row shows it for now; ＋ adds it to the tracks, × takes it off. The empty view says so.
    await expect(page.locator('#empty-state p')).toHaveText(getStrings('en').emptyNoTracks);
    await entryRow(page, '/sources/rec/first.wav').locator('.entry-nm').click();
    await expect(page.locator('.track-row.is-passing')).toHaveCount(1);
    await expect(entryRow(page, '/sources/rec/first.wav')).not.toHaveClass(/is-shown/);
    await entryRow(page, '/sources/rec/first.wav').locator('td.entry-mark').click();
    await expect(page.locator('.track-row:not(.is-passing)')).toHaveCount(1);
    await expect(entryRow(page, '/sources/rec/first.wav')).toHaveClass(/is-shown/);
    await expect(entryRow(page, '/sources/rec/first.wav').locator('td.entry-mark')).toHaveText('×');
    // A file in a slot goes off the tracks and out of its slot together, as a lane's × does.
    await entryRow(page, '/sources/rec/first.wav').locator('td.entry-mark').click();
    await expect(page.locator('.track-row')).toHaveCount(0);
    await page.locator('[data-entry-table]').focus();
    await page.keyboard.press('1');
    await expect(entryRow(page, '/sources/rec/first.wav')).toHaveClass(/is-shown/);
    await expect(entryRow(page, '/sources/rec/first.wav').locator('.role-cell.is-on')).toHaveText('1');
    await entryRow(page, '/sources/rec/first.wav').locator('td.entry-mark').click();
    await expect(entryRow(page, '/sources/rec/first.wav')).not.toHaveClass(/is-shown/);
    await expect(entryRow(page, '/sources/rec/first.wav').locator('.role-cell.is-on')).toHaveCount(0);
    await entryRow(page, '/sources/rec/first.wav').locator('td.entry-mark').click();
    await expect(page.locator('.track-row')).toHaveCount(1);
    // A double click on ＋/× counts once: on, then off.
    await entryRow(page, '/sources/rec/day2/second.wav').locator('td.entry-mark').dblclick();
    await expect(entryRow(page, '/sources/rec/day2/second.wav')).toHaveClass(/is-shown/);
    await entryRow(page, '/sources/rec/day2/second.wav').locator('td.entry-mark').dblclick();
    await expect(entryRow(page, '/sources/rec/day2/second.wav')).not.toHaveClass(/is-shown/);
    await entryRow(page, '/sources/rec/day2/second.wav').locator('td.entry-mark').click();
    await entryRow(page, '/sources/rec/day2/second.wav').locator('td.entry-mark').click();
    await expect(entryRow(page, '/sources/rec/day2/second.wav').locator('td.entry-mark')).toHaveText('＋');
    // The row and its lane light up together under the mouse, from either side.
    await entryRow(page, '/sources/rec/first.wav').locator('.entry-nm').hover();
    await expect(page.locator('.track-row.is-linked')).toHaveCount(1);
    await page.locator('.track-row .track-header').first().hover();
    await expect(entryRow(page, '/sources/rec/first.wav')).toHaveClass(/is-linked/);
    // 「比較中のみ」 narrows the table to the rows on a track, and follows the tracks.
    const tracksOnly = page.locator('[data-action="entry-tracks-only"]');
    await expect(tracksOnly).toHaveText(getStrings('en').dsTracksOnly.replace('{n}', '1'));
    await tracksOnly.click();
    await expect(page.locator('#entry-dock tr[data-file-path]')).toHaveCount(1);
    // A lane's × takes the row off too.
    await page.locator('[data-action="remove-track"]').first().click();
    await expect(page.locator('.track-row')).toHaveCount(0);
    await expect(page.locator('#entry-dock tr[data-file-path]')).toHaveCount(0);
    await tracksOnly.click();
    await expect(page.locator('#entry-dock tr[data-file-path]')).toHaveCount(2);
    await expect(entryRow(page, '/sources/rec/first.wav')).not.toHaveClass(/is-shown/);
    await expect(tracksOnly).toHaveCount(0);
    // The head's ＋ / × compares every listed row, or takes them all off.
    const headMark = page.locator('#entry-dock [data-action="entry-tracks-all"]');
    await expect(headMark).toHaveText('＋');
    await headMark.click();
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect(headMark).toHaveText('×');
    await headMark.click();
    await expect(page.locator('.track-row')).toHaveCount(0);
    await expect(headMark).toHaveText('＋');
    await entryRow(page, '/sources/rec/first.wav').locator('td.entry-mark').click();
    await expect(headMark).toHaveText('＋');
    await expect(headMark).toHaveAttribute('aria-label', getStrings('en').dsTracksRest.replace('{n}', '1'));
    await headMark.click();
    await expect(page.locator('.track-row')).toHaveCount(2);
    // Under Tracks only, taking them all off brings the table's rows back.
    await page.locator('[data-action="entry-tracks-only"]').click();
    await headMark.click();
    await expect(page.locator('.track-row')).toHaveCount(0);
    await expect(page.locator('#entry-dock tr[data-file-path]')).toHaveCount(2);
    await toggleTableSize(page);
    // Over the whole window a press only chooses; ＋ adds.
    await entryRow(page, '/sources/rec/first.wav').locator('.entry-nm').click();
    await expect(entryRow(page, '/sources/rec/first.wav')).not.toHaveClass(/is-shown/);
    await entryRow(page, '/sources/rec/first.wav').locator('td.entry-mark').click();
    await expect(entryRow(page, '/sources/rec/first.wav')).toHaveClass(/is-shown/);
    await entryRow(page, '/sources/rec/first.wav').locator('td.entry-mark').click();
    await expect(entryRow(page, '/sources/rec/first.wav')).not.toHaveClass(/is-shown/);
    await page.keyboard.press('Escape');
    await leaveEntryTable(page);
    // 「比較中のみ」 left on does not hide the next folder's recordings.
    await showRow(page, '/sources/rec/first.wav');
    await tracksOnly.click();
    await expect(page.locator('#entry-dock tr[data-file-path]')).toHaveCount(1);
    await page.locator('[data-action="remove-track"]').first().click();
    await expect(page.locator('#entry-dock tr[data-file-path]')).toHaveCount(0);

    const sameName = mkdtempSync(join(tmpdir(), 'awa-folder-'));
    mkdirSync(join(sameName, 'rec'));
    writeFileSync(join(sameName, 'rec', 'third.wav'), tinyWav());
    const nextChooser = page.waitForEvent('filechooser');
    await pressInMenu(page.locator(`${ADD_MENU} [data-action="open-folder"]`));
    await (await nextChooser).setFiles(join(sameName, 'rec'));
    await folderListed(page);
    // A second folder joins the table.
    await expect(page.locator('#entry-dock tr[data-file-path]')).toHaveCount(3);
    await showRow(page, '/sources/rec (2)/third.wav');
    await expect(page.locator('.track-row')).toHaveCount(1);

    // ＋ Add files: the file is a track at once, in the "added files" group at the top.
    const fileChooser = page.waitForEvent('filechooser');
    await pressInMenu(page.locator(`${ADD_MENU} [data-action="open-file"]`));
    await (await fileChooser).setFiles({ name: 'single.wav', mimeType: 'audio/wav', buffer: tinyWav() });
    await expect(entryRow(page, '/sources/single.wav')).toHaveClass(/is-shown/);
    await expect(entryRow(page, '/sources/rec (2)/third.wav')).toHaveClass(/is-shown/);
    await expect(page.locator('.track-row')).toHaveCount(2);
});

test('settled() waits for a fetch the page is still waiting on, so a row is hovered only once the table has stopped moving', async ({ page }) => {
    const folder = mkdtempSync(join(tmpdir(), 'awa-folder-'));
    mkdirSync(join(folder, 'rec'));
    writeFileSync(join(folder, 'rec', 'first.wav'), tinyWav());
    writeFileSync(join(folder, 'rec', 'second.wav'), tinyWav());
    await openStaticPage(page, 'window.showDirectoryPicker = undefined;');
    // The scan recipe is answered when the test says so: a loaded machine answers it late in the same way.
    let answerRecipe = (): void => {};
    const recipeAnswered = new Promise<void>(resolve => { answerRecipe = resolve; });
    await page.route('http://awa.test/recipes/**', async route => { await recipeAnswered; await route.fallback(); });
    const chooser = page.waitForEvent('filechooser');
    await pressInMenu(page.locator(`${ADD_MENU} [data-action="open-folder"]`));
    await (await chooser).setFiles(join(folder, 'rec'));
    await expect(entryRow(page, '/sources/rec/first.wav')).toBeVisible();
    expect(await settled(page, 500), 'settled() said the page had finished while it was still waiting for a fetch. The page draws again when the fetch arrives, '
        + 'so a test that acts now acts on a page about to move. Count what the page waits on from outside itself in installSettleTracker (canvasAudit.ts).').toBe(false);
    answerRecipe();
    await folderListed(page);
    await showRow(page, '/sources/rec/first.wav');
    await expect(page.locator('.track-row')).toHaveCount(1);
});

test('the head\'s ＋ asks before it shows more than 30 files as tracks', async ({ page }) => {
    const folder = mkdtempSync(join(tmpdir(), 'awa-folder-'));
    mkdirSync(join(folder, 'many'));
    for (let i = 0; i < 31; i++) writeFileSync(join(folder, 'many', `take${String(i).padStart(2, '0')}.wav`), tinyWav());
    await openStaticPage(page, 'window.showDirectoryPicker = undefined;');
    const chooser = page.waitForEvent('filechooser');
    await pressInMenu(page.locator(`${ADD_MENU} [data-action="open-folder"]`));
    await (await chooser).setFiles(join(folder, 'many'));
    await leaveEntryTable(page);
    const strings = getStrings('en');
    const headMark = page.locator('#entry-dock [data-action="entry-tracks-all"]');
    const confirm = page.locator('#entry-dock .entry-tracks-confirm');
    await headMark.click();
    await expect(confirm).toContainText(strings.dsTracksConfirm.replace('{n}', '31'));
    await expect(page.locator('.track-row')).toHaveCount(0);
    await confirm.locator('[data-action="entry-tracks-all-cancel"]').click();
    await expect(confirm).toHaveCount(0);
    await expect(page.locator('.track-row')).toHaveCount(0);
    // Esc drops the question; Enter on the head asks again, with the focus on Show.
    await headMark.click();
    await page.keyboard.press('Escape');
    await expect(confirm).toHaveCount(0);
    await headMark.focus();
    await page.keyboard.press('Enter');
    await expect(confirm.locator('[data-action="entry-tracks-all-go"]')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(confirm).toHaveCount(0);
    // The browser keeps its own limit on the tracks it holds (8): the rest stay off, the head half on.
    await expect(page.locator('.track-row')).toHaveCount(8, { timeout: 60_000 });
    await expect(headMark).toHaveText('×');
    await expect(headMark).toBeFocused();
    // Showing the rest was just tried, so × now takes them all off.
    await expect(headMark).toHaveAttribute('aria-label', strings.dsTracksNone.replace('{n}', '31'));
    await page.keyboard.press('Enter');
    await expect(page.locator('.track-row')).toHaveCount(0);
    await expect(headMark).toHaveText('＋');
    await expect(headMark).toBeFocused();
    // With none on, ＋ shows them again (asking first).
    await expect(headMark).toHaveAttribute('aria-label', strings.dsTracksAll.replace('{n}', '31'));
    await page.keyboard.press('Enter');
    await expect(confirm).toContainText(strings.dsTracksConfirm.replace('{n}', '31'));
});

test('the table shows where a recording goes, keeps its exports reachable by keys, and hides them with the folded panel', async ({ page }) => {
    const folder = mkdtempSync(join(tmpdir(), 'awa-folder-'));
    mkdirSync(join(folder, 'rec'));
    writeFileSync(join(folder, 'rec', 'first.wav'), tinyWav());
    await openStaticPage(page, 'window.showDirectoryPicker = undefined;');
    const chooser = page.waitForEvent('filechooser');
    await pressInMenu(page.locator(`${ADD_MENU} [data-action="open-folder"]`));
    await (await chooser).setFiles(join(folder, 'rec'));
    await leaveEntryTable(page);
    // Nothing compared yet: over the window, Enter lights up the selected row's 1, which compares it.
    await toggleTableSize(page);
    await page.locator('[data-entry-table]').focus();
    await page.keyboard.press('Enter');
    await expect(roleCell(page.locator('[data-entry-rows] tr.entry-row').first(), 1)).toHaveClass(/is-flash/);
    // The rows drawn again while it is lit (any change of size does that) keep its light.
    await page.locator('.entry-table-wrap').dispatchEvent('scroll');
    await expect(roleCell(page.locator('[data-entry-rows] tr.entry-row').first(), 1)).toHaveClass(/is-flash/, { timeout: 300 });

    // The maximized table's 書き出し opens from the keyboard; Esc closes the menu before it shrinks the table.
    const menu = page.locator('#export-menu');
    await menu.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(menu).toHaveAttribute('open', '');
    await page.keyboard.press('Escape');
    await expect(menu).not.toHaveAttribute('open', '');
    await expect(page.locator('#entry-screen')).toHaveClass(/is-max/);
    // Esc on one of its items gives the focus back to the menu, not to the page.
    await menu.locator('summary').press('Enter');
    await menu.locator('[data-action="entry-export-csv"]').focus();
    await page.keyboard.press('Escape');
    await expect(menu).not.toHaveAttribute('open', '');
    await expect(menu.locator('summary')).toBeFocused();
    // So does Enter on one of its items.
    await menu.locator('summary').press('Enter');
    await menu.locator('[data-action="entry-export-notes"]').press('Enter');
    await expect(menu).not.toHaveAttribute('open', '');
    await expect(menu.locator('summary')).toBeFocused();
    // A press outside it closes it too.
    await menu.locator('summary').click();
    await expect(menu).toHaveAttribute('open', '');
    await page.locator('[data-entry-table]').click({ position: { x: 5, y: 5 } });
    await expect(menu).not.toHaveAttribute('open', '');
    await toggleTableSize(page);

    // With the side panel folded, the table's exports leave the toolbar's 書き出し too.
    await page.locator('#export-menu > summary').click();
    await expect(page.locator('#export-menu [data-action="entry-batch"]')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.locator('#selection-sidebar [data-action="toggle-selection-sidebar"]').click();
    await page.locator('#export-menu > summary').click();
    await expect(page.locator('#export-menu [data-action="entry-batch"]')).toBeHidden();
});

test('static page loads WAV files dropped onto the page as tracks', async ({ page }) => {
    await openStaticPage(page);
    const dropFiles = (type: 'dragover' | 'drop', names: string[]) => page.evaluate(({ type, names, wav }) => {
        const transfer = new DataTransfer();
        for (const name of names) transfer.items.add(new File([new Uint8Array(wav)], name));
        document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }, { type, names, wav: WAV_BYTES });
    const outline = page.locator('[data-drop-target]');
    await dropFiles('dragover', ['dropped.wav']);
    await expect(outline).toBeInViewport({ ratio: 1 });
    await dropFiles('drop', ['notes.txt']);
    const noWav = await page.evaluate(() => (window as typeof window & { __APP_STRINGS__: { browserDropNoWav: string } }).__APP_STRINGS__.browserDropNoWav);
    await expect(page.locator('span[role="status"]')).toHaveText(noWav);
    await expect(outline).toBeHidden();
    await dropFiles('drop', ['dropped.wav', 'notes.txt', 'second.WAV']);
    await expect(page.locator('.track-row')).toHaveCount(2);
    await expect(page.locator('span[role="status"]')).toContainText('second.WAV:');

    await dropFiles('dragover', ['third.wav']);
    await expect(outline).toBeVisible();
    await dropFiles('drop', ['third.wav']);
    await expect(page.locator('.track-row')).toHaveCount(3);
    await expect(outline).toBeHidden();

    // A dropped folder is walked through its entry and listed beside the files; its WAV files stay unchecked.
    await page.evaluate((wav) => {
        const transfer = new DataTransfer();
        transfer.items.add(new File([], 'rec'));
        const file = (name: string) => ({ isDirectory: false, name, file: (done: (file: File) => void) => done(new File([new Uint8Array(wav)], name)) });
        const dir = (name: string, entries: unknown[]) => ({ isDirectory: true, name, createReader: () => {
            let read = false;
            return { readEntries: (done: (batch: unknown[]) => void) => { done(read ? [] : entries); read = true; } };
        } });
        const root = dir('rec', [file('a.wav'), file('notes.txt'), dir('day2', [file('b.WAV')])]);
        Object.defineProperty(transfer, 'items', { value: [{ webkitGetAsEntry: () => root }] });
        document.body.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: transfer }));
    }, WAV_BYTES);
    await leaveEntryTable(page);
    await expect(entryRow(page, '/sources/rec/a.wav')).not.toHaveClass(/is-shown/);
    await expect(entryRow(page, '/sources/rec/day2/b.WAV')).not.toHaveClass(/is-shown/);
    await expect(page.locator('.track-row')).toHaveCount(3);
});

async function getPostedActionTypes(page: Page): Promise<string[]> {
    return page.evaluate(() => {
        const messages = (window as typeof window & {
            __uiSmokePostedMessages?: Array<{ type?: string }>;
        }).__uiSmokePostedMessages ?? [];
        return messages
            .map((message) => message.type ?? '')
            .filter((type) => type !== 'comparison-panel-test-snapshot'
                && type !== 'comparison-panel-ready'
                && type !== 'request-spectrum-slice'
                // The cursor spectrum's Figure asks the figure service for its picture: data, not an action.
                && type !== 'figure-request');
    });
}

/** Opens the toolbar's one menu ("…": the zoom to the frame, every export, the conditions the row has no room for). */
async function openToolbarMenu(page: Page): Promise<void> {
    const menu = page.locator('#toolbar #tb-more-menu');
    await menu.locator('summary').evaluate((element) => {
        (element as HTMLElement).click();
    });
    await expect(menu).toHaveAttribute('open', '');
}

test('toolbar message assertions ignore initial panel bootstrap messages', async ({ page }) => {
    await loadUi(page);
    await page.evaluate(() => {
        (window as typeof window & {
            __uiSmokePostedMessages?: Array<{ type?: string }>;
        }).__uiSmokePostedMessages = [
            { type: 'comparison-panel-test-snapshot' },
            { type: 'comparison-panel-ready' },
        ];
    });

    await openToolbarMenu(page);
    await page.locator('[data-action="export-report"]').click({ force: true });

    expect(await getPostedActionTypes(page)).toEqual(['export-report-options']);
});

test('spectrogram settings apply posts a reanalyze request', async ({ page }) => {
    await loadUi(page);

    await page.locator('[data-action="spectrogram-settings"]').click({ force: true });
    await expect(page.locator('#spec-settings-popover')).toBeVisible();

    await page.locator('#spec-auto').uncheck();
    await page.locator('#spec-nfft').selectOption('1024');
    await page.locator('#spec-overlap').selectOption('50');
    await page.locator('#spec-apply').click({ force: true });

    // (Not the last message: a row on screen may ask for its detail right after.)
    expect((await getPostedActionTypes(page)).filter(type => type === 'request-reanalyze')).toHaveLength(1);
    const stft = await page.evaluate(() => {
        const messages = (window as typeof window & {
            __uiSmokePostedMessages?: Array<{ type?: string; settings?: { stft?: unknown } }>;
        }).__uiSmokePostedMessages ?? [];
        return messages.filter((message) => message.type === 'request-reanalyze').at(-1)?.settings?.stft;
    });
    expect(stft).toMatchObject({ nFft: 1024, overlapPercent: 50 });
});

test('a row shows the waveform over its spectrogram on one time axis, split by a drag', async ({ page }) => {
    await loadUi(page);
    const row = rowFigure(0);
    const lanes = async () => { const seen = await drawnRow(page); return { wave: laneOf(seen, ROW_WAVE).frame, spec: laneOf(seen, ROW_SPECTROGRAM).frame }; };
    const before = await lanes();
    // Both plots span the same time: the spectrogram's colour bar takes room beside both, not beside it alone (R13).
    expect(before.wave.left).toBe(before.spec.left);
    expect(before.spec.top).toBeGreaterThan(before.wave.top + before.wave.height - 1);
    expect(before.spec.width).toBe(before.wave.width);
    // Hovering either plot moves the same cursor time. Each shows the time of the point it reads (R7): the
    // spectrogram its STFT frame's, the waveform its sample's; so the waveform is hovered where that frame is, found
    // from the time the waveform reads at the pointer's place (the lanes start at 0 s).
    const readAt = async (): Promise<number | undefined> => (await seenFigure(page, row)).mark?.x;
    await hoverLane(page, row, ROW_WAVE, 0.5);
    await settled(page);
    const sampleAt = await readAt();
    await hoverLane(page, row, ROW_SPECTROGRAM, 0.5);
    await settled(page);
    const fromSpec = await page.locator('#cursor-display').textContent();
    const frameAt = await readAt();
    expect(sampleAt).toBeGreaterThan(0);
    expect(frameAt).toBeDefined();
    await hoverLane(page, row, ROW_WAVE, 0.5 * frameAt! / sampleAt!);
    await settled(page);
    expect(await page.locator('#cursor-display').textContent()).toBe(fromSpec);
    // A click on the spectrogram gives the row the keys: → moves the cursor.
    const quarter = await pointOnLane(page, row, ROW_SPECTROGRAM, 0.25);
    await page.mouse.click(quarter.x, quarter.y);
    await expect(page.locator(row)).toBeFocused();
    await page.mouse.move(0, 0);
    await settled(page);
    const clicked = await page.locator('#cursor-display').textContent();
    await page.keyboard.press('Shift+ArrowRight');
    await expect(page.locator('#cursor-display')).not.toHaveText(clicked ?? '');
    // What a drag does on a row is said over both lanes (R13).
    await hoverLane(page, row, ROW_WAVE, 1 / 3);
    await expect(page.locator('#hint-footer')).toContainText(getStrings('en').hintRowDrag);
    await hoverLane(page, row, ROW_SPECTROGRAM, 1 / 3);
    await expect(page.locator('#hint-footer')).toContainText(getStrings('en').hintRowDrag);

    const split = page.locator('.track-split').first();
    const handle = (await split.boundingBox())!;
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2 + 30, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await lanes()).wave.height).toBeGreaterThan(before.wave.height + 20);
    const after = await lanes();
    expect(after.wave.height + after.spec.height).toBeCloseTo(before.wave.height + before.spec.height, 0);
    // Dragged to the top, the waveform keeps room for its axis.
    const moved = (await split.boundingBox())!;
    await page.mouse.move(moved.x + moved.width / 2, moved.y + moved.height / 2);
    await page.mouse.down();
    await page.mouse.move(moved.x + moved.width / 2, moved.y - 400, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => (await lanes()).wave.height).toBeLessThan(after.wave.height);
    expect((await lanes()).wave.height).toBeGreaterThanOrEqual(39);

    // 重ねる gives the row to its plot: the row's Figure and the split hide.
    await showView(page, 'compare');
    await expect(page.locator('#track-row-figure-0')).toBeHidden();
    await expect(split).toBeHidden();
    await showView(page, 'tracks');
    await expect(page.locator('#track-row-figure-0')).toBeVisible();
});

test('static page opens a folder through the File System Access picker without the input upload prompt', async ({ page }) => {
    await openStaticPage(page, `window.showDirectoryPicker = async () => {
        const wavBytes = ${JSON.stringify(WAV_BYTES)};
        const file = name => ({ kind: 'file', name, getFile: async () => new File([new Uint8Array(wavBytes)], name, { type: 'audio/wav' }) });
        const dir = (name, entries) => ({ kind: 'directory', name, values: async function* () { yield* entries; } });
        return dir('rec', [file('b.wav'), file('notes.txt'), dir('day2', [file('a.WAV')])]);
    };`);
    page.on('filechooser', () => { throw new Error('the folder input must not open when the picker exists'); });
    await pressInMenu(page.locator(`${ADD_MENU} [data-action="open-folder"]`));
    await folderListed(page);
    await expect(page.locator('#entry-dock tr[data-file-path]')).toHaveCount(2);
    await showRow(page, '/sources/rec/day2/a.WAV');
    await expect(page.locator('.track-row')).toHaveCount(1);
});

test('the cursor readout is labelled and follows a loop drag to where it was released', async ({ page }) => {
    await loadUi(page);
    await expect(page.locator('#cursor-display')).toHaveAttribute('aria-label', getStrings('en').toolbarCursorLabel);
    await expect(page.locator('#toolbar .tb-label', { hasText: getStrings('en').toolbarCursorLabel })).toBeVisible();
    await drawnRow(page);
    const from = await pointOnLane(page, rowFigure(0), ROW_WAVE, 0.2), to = await pointOnLane(page, rowFigure(0), ROW_WAVE, 0.6);
    const readout = page.locator('#cursor-display');
    await page.mouse.move(from.x, from.y);
    await settled(page);
    const atPress = await readout.textContent();
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    // While dragging the readout is the pointer's time, not the time pressed.
    await expect(readout).not.toHaveText(atPress ?? '');
    await page.mouse.up();
    // Let go, it reads where it was released: the time a fresh hover there reads, the point the lane reads (R7).
    await settled(page);
    const released = await readout.textContent();
    await page.mouse.move(0, 0);
    await settled(page);
    await expect(readout).not.toHaveText(released ?? '');
    await page.mouse.move(to.x, to.y);
    await settled(page);
    await expect(readout).toHaveText(released ?? '');
});

test('after a box zoom the cursor readout is the time under the pointer in the zoomed view', async ({ page }) => {
    await loadUi(page);
    await drawnRow(page);
    const from = await pointOnLane(page, rowFigure(0), ROW_WAVE, 0.2, 0.8), to = await pointOnLane(page, rowFigure(0), ROW_WAVE, 0.6, 0.2);
    const readout = page.locator('#cursor-display');
    await page.mouse.move(from.x, from.y);
    await page.keyboard.down('Alt');
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await settled(page);
    const dragged = await readout.textContent();
    await page.mouse.up();
    await page.keyboard.up('Alt');
    await expect(readout).not.toHaveText(dragged ?? '');
    await settled(page);
    const released = await readout.textContent();
    await page.mouse.move(0, 0);
    await page.mouse.move(to.x, to.y);
    await settled(page);
    await expect(readout).toHaveText(released ?? '');
});

test('the track\'s time offset menu stays open through repeated ±10 ms nudges', async ({ page }) => {
    await loadUi(page);
    const menu = page.locator('#track-row-0 details.track-more');
    await menu.locator('summary').click();
    await menu.locator('[data-action="offset-up"]').click();
    await menu.locator('[data-action="offset-up"]').click();
    await menu.locator('[data-action="offset-down"]').click();
    await menu.locator('[data-action="offset-up"]').click();
    await expect(menu).toHaveAttribute('open', '');
    await expect(page.locator('#track-row-0 .track-offset-val')).toContainText('0.020');
    await menu.locator('[data-action="offset-reset"]').click();
    await expect(menu).not.toHaveAttribute('open', '');
});

test('a click on a lane\'s offset opens its field at once; a double click resets the offset to 0 and leaves no field (R13)', async ({ page }) => {
    await loadUi(page);
    const menu = page.locator('#track-row-0 details.track-more');
    await menu.locator('summary').click();
    await menu.locator('[data-action="offset-up"]').click();
    await menu.locator('summary').click();
    await expect(menu).not.toHaveAttribute('open', '');
    const offset = page.locator('#track-row-0 .track-offset-val');
    await expect(offset).toContainText('0.010');
    const box = await offset.boundingBox();
    if (!box) throw new Error('the offset is not on screen');
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    // A click: the field is there when the click has been told, with no wait of the page's own.
    await page.mouse.click(x, y);
    expect(await page.evaluate(() => !!document.querySelector('#track-row-0 .track-offset-input'))).toBe(true);
    await page.locator('#track-row-0 .track-offset-input').press('Escape');
    await expect(offset).toContainText('0.010');
    // A double click, as the browser tells it (the second press's detail 2): the offset back to 0, no field open.
    await page.mouse.dblclick(x, y);
    await settled(page);
    await expect(page.locator('#track-row-0 .track-offset-input')).toHaveCount(0);
    await expect(offset).toBeHidden();
});

test('a theme switched while open repaints the rows: the waveform\'s line takes the light theme\'s colour', async ({ page }) => {
    await page.setContent(buildUiSmokeHtml().replace(/<body([^>]*)>/, '<body$1 data-theme-kind="dark">'), { waitUntil: 'domcontentloaded' });
    // (A Figure's axes and texts are greys read on either theme; a recording's line is in its role's colour of the theme.)
    const line = async (): Promise<string | undefined> => (await seenFigure(page, rowFigure(0)).catch(() => null))?.lanes[0]?.lines[0]?.colour.toLowerCase();
    await drawnRow(page);
    const dark = await line();
    expect(dark).toBeTruthy();
    await page.evaluate(() => document.body.setAttribute('data-theme-kind', 'light'));
    await expect.poll(line).toBe(LIGHT_OWN_COLORS[0]);
    expect(dark).not.toBe(LIGHT_OWN_COLORS[0]);
});

test('the runtime\'s own body classes do not repaint the lanes or redraw the role cells; a theme change does', async ({ page }) => {
    await page.setContent(buildUiSmokeHtml().replace(/<body([^>]*)>/, '<body$1 data-theme-kind="dark">'), { waitUntil: 'domcontentloaded' });
    const face = page.locator('.track-header .role-cell').first();
    await expect(face).toBeVisible();
    // A marker on the cell's element: a redraw replaces the element, and the marker goes with it.
    await face.evaluate(el => el.setAttribute('data-test-marker', '1'));
    await page.evaluate(() => document.body.classList.add('is-height-resizing', 'is-stage-view'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(face).toHaveAttribute('data-test-marker', '1');
    await page.evaluate(() => document.body.classList.remove('is-height-resizing', 'is-stage-view'));
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    await expect(face).toHaveAttribute('data-test-marker', '1');
    await page.evaluate(() => document.body.setAttribute('data-theme-kind', 'light'));
    await expect(face).not.toHaveAttribute('data-test-marker', '1');
});

test('High Contrast Light gives the entry table\'s role colours the light set the canvases use', async ({ page }) => {
    await page.setContent(buildUiSmokeHtml().replace(/<body([^>]*)>/, '<body$1 class="vscode-high-contrast vscode-high-contrast-light">'), { waitUntil: 'domcontentloaded' });
    await expect(page.locator(rowFigure(0))).toBeVisible();
    const vars = await page.evaluate(() => {
        const style = getComputedStyle(document.body);
        return ['--entry-base', '--entry-compare', '--entry-slot-2', '--entry-slot-3'].map(name => style.getPropertyValue(name).trim());
    });
    expect(vars).toEqual([0, 1, 2, 3].map(slot => LIGHT_ROLE_COLORS[slot]));
});

test('a track without decoded audio shows ▶ ■ as unavailable and says why', async ({ page }) => {
    await loadUi(page);
    const STR = getStrings('en');
    for (const action of ['toggle-playback', 'stop-playback']) {
        const button = page.locator(`#track-row-0 [data-action="${action}"]`);
        await expect(button).toBeDisabled();
        await expect(button).toHaveCSS('cursor', 'not-allowed');
        await expect(button).toHaveCSS('opacity', '0.4');
        await button.hover({ force: true });
        await expect(page.locator('#hint-footer')).toHaveText(STR.trackNoAudio);
    }
});

const ROW_RULE = 'Rule: the Tracks\' and Compare\'s toolbar is one row of the conditions that apply to the arrangement on screen, with the lanes\' readouts at its end: one line from 900 px of its own width, two at most below, three in a narrow panel; what has no room waits in its one "…" menu, never out of reach (docs/display-rules.md R13).';
const ROW_FIX = 'Fix: src/webview/runtime/common/toolbarHtml.ts (data-for, data-keep, toolbarLines), conditionRow.ts (layout) and toolbarStyles.ts (#toolbar, .tb-conds)';
/** The row as a person sees it: the conditions in it and in the menu, the lines its controls and readouts stand on, and any of them cut by the row's edge or lying over another. */
const rowSeen = (page: Page) => page.evaluate(() => {
    const bar = document.getElementById('toolbar')!;
    const items = bar.querySelector<HTMLElement>('[data-cond-items]')!;
    const shown = (element: Element): boolean => element.getClientRects().length > 0;
    const edge = bar.getBoundingClientRect();
    const controls = [...bar.querySelectorAll<HTMLElement>('[data-cond-items] :is(button, #cursor-display, #plot-readout), #tb-more-menu > summary')]
        .filter(shown).map(element => ({ name: element.getAttribute('data-action') ?? element.id ?? element.tagName.toLowerCase(), box: element.getBoundingClientRect(), inRow: items.contains(element) }));
    const overlaps: string[] = [];
    controls.forEach((a, at) => controls.slice(at + 1).forEach(b => {
        const across = Math.min(a.box.right, b.box.right) - Math.max(a.box.left, b.box.left), down = Math.min(a.box.bottom, b.box.bottom) - Math.max(a.box.top, b.box.top);
        if (across > 1 && down > 1) overlaps.push(`${a.name} / ${b.name}`);
    }));
    return {
        stop: bar.dataset.stop ?? '', width: Math.round(edge.width), height: Math.round(edge.height),
        row: [...items.querySelectorAll<HTMLElement>(':scope > [data-cond]')].filter(shown).map(item => item.dataset.cond ?? ''),
        more: [...bar.querySelectorAll<HTMLElement>('[data-cond-over] > [data-cond]')].map(item => item.dataset.cond ?? ''),
        lines: new Set(controls.filter(control => control.inRow).map(control => Math.round((control.box.top + control.box.height / 2) / 8))).size,
        outside: controls.filter(control => control.box.right > edge.right + 0.5 || control.box.left < edge.left - 0.5).map(control => control.name),
        overlaps,
    };
});

for (const language of ['en', 'ja'] as const) {
    test(`the Tracks' row of conditions is one line with its readouts at 1400 px, also beside the docked folder panel, two at most at the 900 px window's width; narrower its conditions wait in the "…" menu and work from there (${language})`, async ({ page }) => {
        const STR = getStrings(language);
        await page.setViewportSize({ width: 1400, height: 900 });
        await page.setContent(buildUiSmokeHtml(language), { waitUntil: 'domcontentloaded' });
        await expect(page.locator('#toolbar [data-action="zoom-drag"]')).toHaveText(STR.btnZoomDrag);
        await drawnRow(page);
        const every = ['zoom', 'link', 'frequency', 'analysis', 'cursor', 'readout'];
        // 1400 px: the whole window; 1056 px: the toolbar's width beside the docked folder panel at 1400 px.
        for (const width of [1400, 1056]) {
            await page.setViewportSize({ width, height: 900 });
            await hoverLane(page, rowFigure(0), ROW_SPECTROGRAM, 0.5);
            await expect(page.locator('#plot-readout'), 'the lanes\' readout is written in the row').toBeVisible();
            await expect.poll(async () => (await rowSeen(page)).lines, { message: `${ROW_RULE} (${width} px, ${language}) ${ROW_FIX}` }).toBe(1);
            const now = await rowSeen(page);
            expect(now.row, `every condition is in the row at ${width} px (${language})`).toEqual(every);
            expect(now.more).toEqual([]);
            expect(now.height, 'one line: 28 px of controls and the row\'s own padding').toBeLessThanOrEqual(42);
            expect(now.outside, `Rule: nothing of the row is cut by its edge (${width} px, ${language}). ${ROW_FIX}`).toEqual([]);
            expect(now.overlaps, `Rule: nothing of the row lies over another (${width} px, ${language}). ${ROW_FIX}`).toEqual([]);
            const values = await page.locator('#plot-readout .plot-readout-values').evaluate(element => { const box = element.getBoundingClientRect(), bar = document.getElementById('toolbar')!.getBoundingClientRect(); return box.width > 0 && box.right <= bar.right; });
            expect(values, 'Rule: the readout\'s values are whole (its name gives way first, R7).').toBe(true);
        }
        // A hover coming and going never changes the row's height: the plots under it do not move (R7).
        const before = (await rowSeen(page)).height;
        await page.mouse.move(2, 2);
        await expect(page.locator('#plot-readout')).toBeHidden();
        expect((await rowSeen(page)).height).toBe(before);

        // 556 px: the toolbar beside the docked panel in a 900 px window. Two lines at most: the conditions, then the readouts.
        await page.setViewportSize({ width: 556, height: 700 });
        await expect.poll(async () => (await rowSeen(page)).lines, { message: `${ROW_RULE} (556 px, ${language}) ${ROW_FIX}` }).toBeLessThanOrEqual(2);
        let now = await rowSeen(page);
        expect([...now.row, ...now.more].sort(), 'no condition is lost').toEqual([...every].sort());
        expect(now.row, 'the readouts never leave the row').toEqual(expect.arrayContaining(['cursor', 'readout']));
        expect(now.outside).toEqual([]);
        expect(now.overlaps).toEqual([]);

        // 340 px: a narrow panel. The conditions that have no room wait in the menu, the least needed first, and are used there.
        await page.setViewportSize({ width: 340, height: 700 });
        await expect.poll(async () => (await rowSeen(page)).more.length, { message: 'at 340 px some conditions wait in the menu' }).toBeGreaterThan(0);
        // (Some may wait there at 556 px already: the row is laid again for its new width a moment after.)
        await expect.poll(async () => (await rowSeen(page)).lines, { message: `${ROW_RULE} (340 px, ${language})` }).toBeLessThanOrEqual(3);
        now = await rowSeen(page);
        expect(now.lines, `${ROW_RULE} (340 px, ${language})`).toBeLessThanOrEqual(3);
        expect([...now.row, ...now.more].sort(), `${ROW_RULE} No condition is lost.`).toEqual([...every].sort());
        expect(now.more[0] === 'link' || !now.more.includes('zoom') || now.more.includes('link'), 'the linked axes go before the time zoom').toBe(true);
        expect(now.outside).toEqual([]);
        const menu = page.locator('#tb-more-menu');
        await expect(menu.locator('> summary'), 'the "…" says it holds conditions of this arrangement').toHaveClass(/is-holding/);
        await menu.locator('> summary').click();
        const link = menu.locator('[data-cond-over] [data-action="link-scales"]');
        await expect(link, `${ROW_RULE} A condition in the menu is in reach.`).toBeVisible();
        // (On from the start: a press turns it off, the next on again.)
        const marked = await page.locator('[data-action="zoom-drag"]').evaluate(() => { const probe = document.createElement('button'); probe.className = 'tb-btn is-active'; document.body.append(probe); const colour = getComputedStyle(probe).backgroundColor; probe.remove(); return colour; });
        const summary = menu.locator('> summary');
        for (const pressed of ['false', 'true']) {
            if (pressed === 'true') await summary.click();
            await link.click();
            await expect(link, 'used from the menu, its state is written on it').toHaveAttribute('aria-pressed', pressed);
            await expect(menu, 'the menu stays open for a condition used in it').toHaveAttribute('open', '');
            await page.keyboard.press('Escape');
            await expect(menu).not.toHaveAttribute('open', '');
            const seen = expect(summary, 'a switch in the menu that is not as the page starts with it shows on the "…", one that is does not');
            await (pressed === 'false' ? seen : seen.not).toHaveCSS('background-color', marked);
        }
        // Wide again: every condition is back in the row, in its order.
        await page.setViewportSize({ width: 1400, height: 900 });
        await expect.poll(async () => (await rowSeen(page)).row).toEqual(every);
        await expect(page.locator('#toolbar [data-cond-items] [data-action="link-scales"]')).toHaveAttribute('aria-pressed', 'true');
    });
}

test('in Compare the row lies in the comparison\'s own line of controls: only what applies there; back in Tracks it is the bar above the lanes', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await loadUi(page);
    await expect(page.locator('#toolbar')).toHaveAttribute('data-stop', 'tracks');
    const home = await page.locator('#toolbar').evaluate(element => element.parentElement?.id ?? element.parentElement?.tagName);
    await showView(page, 'compare');
    await expect(page.locator('.track-stage')).toBeVisible();
    await expect(page.locator('#toolbar'), `${ROW_RULE} ${ROW_FIX}`).toHaveAttribute('data-stop', 'compare');
    expect(await page.locator('#toolbar').evaluate(element => element.parentElement?.className), 'Rule: Compare has one line of conditions: its own controls and the row together. Fix: common/conditionBar.ts place').toBe('track-stage-controls');
    expect(await page.locator('#toolbar').evaluate(element => element.nextElementSibling?.className), 'Rule: the row\'s words and the readout stand at its end (docs/display-rules.md R7). Fix: common/conditionBar.ts place').toBe('track-stage-words');
    const frequency = page.locator('#toolbar [data-action="frequency-scale"]');
    await expect(frequency).toBeVisible();
    for (const action of ['zoom-in', 'zoom-drag', 'link-scales', 'spectrogram-settings']) await expect(page.locator(`#toolbar [data-action="${action}"]`), `${action} does not apply to Compare: it is not offered there`).toBeHidden();
    await expect(page.locator('#toolbar #cursor-display')).toBeHidden();
    const centre = (selector: string): Promise<number> => page.locator(selector).evaluate(element => { const box = element.getBoundingClientRect(); return box.top + box.height / 2; });
    expect(Math.abs(await centre('#toolbar [data-action="frequency-scale"]') - await centre('.track-stage-controls [data-action="stage-layout"]')), 'one line at 1400 px').toBeLessThan(2);
    expect(Math.abs(await centre('#tb-more-menu > summary') - await centre('.track-stage-controls [data-action="stage-layout"]'))).toBeLessThan(2);
    // The frequency axis is every figure's one setting: used here, it says so.
    const scale = await frequency.getAttribute('data-frequency-scale');
    await frequency.click();
    await expect(frequency).not.toHaveAttribute('data-frequency-scale', scale ?? '');
    await frequency.click();
    await page.locator('#tb-more-menu > summary').click();
    await expect(page.locator('#tb-more-menu [data-action="stage-png"]'), 'on a page with no top row the exports are in this menu').toBeVisible();
    await expect(page.locator('#tb-more-menu [data-action="export-png"]'), 'the lanes\' exports are not offered in Compare').toBeHidden();
    await page.keyboard.press('Escape');
    await showView(page, 'tracks');
    await expect(page.locator('#toolbar')).toHaveAttribute('data-stop', 'tracks');
    expect(await page.locator('#toolbar').evaluate(element => element.parentElement?.id ?? element.parentElement?.tagName), 'back in Tracks the row is the bar above the lanes').toBe(home);
    expect(await page.locator('#toolbar').evaluate(element => element.getBoundingClientRect().bottom <= document.getElementById('tracks-wrapper')!.getBoundingClientRect().top + 1)).toBe(true);
    await expect(page.locator('#toolbar [data-action="zoom-in"]')).toBeVisible();
});
