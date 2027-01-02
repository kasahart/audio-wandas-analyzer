import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { channelOfRecipe, withChannel } from '../../shared/recipe/channelSelection';
import type { RecipeDocument } from '../../shared/recipe/recipeSelection';
import { withNote, type FindingNote } from '../../shared/findings/findings';
import { csvRecords } from '../../shared/utils/csv';
import { expect, test, type Page } from './canvasAudit';
import { buildUiSmokeEntryHtml } from './buildHtml';
import { backendRequired, openEntry, pickCsv, roleCell, type ScannedFile } from './entryHelpers';
import { bridgeComparison, RealBackend, runFixture } from './realBackend';
import { openStaticPage, tinyWav } from './staticPage';
import { ADD_MENU, pressInMenu, setCondition, showView } from './viewSwitch';

/**
 * The findings of a folder (#1412, src/webview/runtime/findings/): shown one at a time with their place marked on the
 * figures, their number beside the page's own through the REAL backend (the stackPair fixture: `differs` has its
 * 1200 Hz tone 12 dB under the base's), and the verdict sent to the host; in the browser version the verdicts are kept
 * and saved as a file.
 */
const repoRoot = path.resolve(__dirname, '..', '..', '..');
const fileOf = (findings: Array<Record<string, unknown>>): string => JSON.stringify({ format: 'wavegaze.findings', version: '1.0', findings });
const strip = (page: Page) => page.locator('#findings-strip');
/** The recordings' tracks as the host analysed them (3 s at 16 kHz). */
const analysed = (page: Page, shown: ScannedFile[], channelCount = 1): Promise<boolean> => page.evaluate(results => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results } })), shown.map(({ filePath }) => ({
    filePath, fileName: path.basename(filePath), audioSource: '', sampleRateHz: 16000, durationSeconds: 3, channelCount, sampleCount: 48000,
    channels: Array.from({ length: channelCount }, (_, index) => ({ label: `ch${index + 1}`, peakAbsolute: 0.1, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 1.1], maxT: [0.4, 1.4], absolutePeak: 0.1 } })),
})));
const press = (page: Page, action: string) => page.locator(`#findings-strip [data-action="${action}"]`).click();

test('a finding opens its comparison with its place marked and its number beside the page\'s own, and the verdict goes to the host', async ({ page }) => {
    test.setTimeout(180_000);
    const folder = mkdtempSync(path.join(tmpdir(), 'findings-ui-'));
    let backend: RealBackend | undefined;
    try {
        const written = runFixture(path.join('src', 'test', 'fixtures', 'stackPair', 'generate.py'), [folder]);
        if (!written.out && backendRequired()) throw new Error(`the Python backend is required here but the stackPair fixture could not be written: ${written.error}`);
        test.skip(!written.out, `no Python backend: ${written.error}`);
        const recipe = JSON.parse(readFileSync(path.join(repoRoot, 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as Record<string, unknown>;
        backend = new RealBackend();
        const files: ScannedFile[] = [];
        for (const filePath of written.out!.trim().split('\n')) files.push({ filePath, result: await backend.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) });
        await page.setViewportSize({ width: 1400, height: 900 });
        await openEntry(page, files, { language: 'en', recipe, headers: null });
        await expect(page.locator('.findings-button'), 'a folder without the file has no button').toBeHidden();
        const stop = await bridgeComparison(page, backend, recipe);
        const tell = (message: Record<string, unknown>): Promise<void> => page.evaluate(data => { window.postMessage(data, '*'); }, message);
        const about = { recording: 'differs.wav', base: 'base.wav', frequencyHz: 1200 };
        // The steps of the first take the recording from 1 s to its end, which no one has said yet when it is opened.
        const trimmed = JSON.parse(JSON.stringify(recipe).replace('["start",0]', '["start",1]')) as Record<string, unknown>;
        const pictures = JSON.parse(JSON.stringify(recipe).replace('"wandas.audio.welch","version":3', '"wandas.audio.stft","version":3')) as Record<string, unknown>;
        const file = fileOf([{ ...about, recipe: trimmed, id: 'a', text: 'lower at 1.2 kHz <img src=x onerror=window.hit=1>', differenceDb: -12 }, { ...about, id: 'b', text: 'another number', differenceDb: 3 }, { ...about, id: 'c', text: 'left out', verdict: 'rejected' }, { ...about, recipe: pictures, id: 'd', text: 'on a spectrogram', differenceDb: 3 }]);
        await tell({ type: 'findings', file, folder: path.dirname(files[0].filePath), verdictsGo: 'file' });
        const button = page.locator('.findings-button');
        await expect(button).toHaveText('Findings 4');
        await expect(page.locator('#entry-dock tr.entry-row', { hasText: 'differs.wav' }).locator('.finding-number'), 'a rejected finding has no mark').toHaveText(['1', '2', '4']);
        await button.click();
        await expect(strip(page)).toBeVisible();
        await analysed(page, files.slice(0, 2));
        await expect(strip(page).locator('.finding-value')).toHaveText(/^Finding says −12\.0 dB · This screen −(?:11\.9|12\.0|12\.1) dB ✓ Same$/, { timeout: 60_000 });
        await expect(page.locator('#loop-time-display'), 'steps that go to the end wait for the recording\'s length').toHaveText(/0:01\.00.*0:03\.00/u);
        await expect(strip(page).locator('.finding-text')).toHaveText('lower at 1.2 kHz <img src=x onerror=window.hit=1>');
        await expect(page.locator('[data-stage-figure] .finding-band.is-x .finding-number'), 'the place is marked on the spectra').toHaveText('1');
        await expect(page.locator('[data-stage-stack-figure] .finding-band.is-y .finding-number'), 'and on the spectrograms').toHaveText('1', { timeout: 60_000 });

        // Another recording compared in its place: the figures' Δ is no longer the finding's.
        await page.locator('#entry-dock tr.entry-row', { hasText: 'same.wav' }).locator('.entry-nm').click();
        await page.keyboard.press('2');
        await analysed(page, files.slice(0, 3));
        await page.locator('.track-stage').click({ position: { x: 3, y: 3 } });
        await page.keyboard.press('2');
        // (Its own figures first: while they are drawn there is no mark in either case.)
        await expect(page.getByText(/same\.wav compared with /).first()).toBeVisible({ timeout: 60_000 });
        await expect(page.locator('.stage-cell canvas, .track-stage canvas').first()).toBeVisible();
        await expect(page.locator('.finding-band'), 'the finding is not of the recording compared now').toHaveCount(0);
        await expect(strip(page).locator('[data-finding-mark]')).toHaveText('');
        await page.keyboard.press('1');
        await expect(strip(page).locator('.finding-value')).toHaveText(/✓ Same$/, { timeout: 60_000 });

        // A step changed once it is open: its number is of other steps than the finding's, and is not judged; undone, it is.
        const bar = page.locator('.track-stage-bar');
        await bar.locator('[data-action="step-settings"]').first().click();
        await bar.locator('[data-step-param="cutoff"]').fill('30');
        await bar.locator('[data-action="step-apply"]').click();
        await expect(bar).toContainText('HPF 30 Hz');
        await expect(strip(page).locator('.finding-value'), 'on other steps the two numbers are not held against each other').toHaveText(/^Finding says −12\.0 dB · This screen −1[12]\.\d dB $/, { timeout: 60_000 });
        await bar.locator('[data-action="step-undo"]').click();
        await expect(strip(page).locator('.finding-value')).toHaveText(/✓ Same$/, { timeout: 60_000 });

        // Held, a step is left out of what is shown for as long: that is not the finding's either.
        await bar.locator('[data-step-hold]:not([data-step-hold="node-input"])').first().hover();
        await page.mouse.down();
        await expect(page.locator('.track-stage')).toHaveAttribute('data-held', /.+/u, { timeout: 60_000 });
        // (The value without a mark: while it is on its way there is no mark in either case.)
        await expect(strip(page).locator('.finding-value'), 'a step held is not judged').toHaveText(/This screen −1[12]\.\d dB $/, { timeout: 30_000 });
        await page.mouse.up();
        await expect(strip(page).locator('.finding-value')).toHaveText(/✓ Same$/, { timeout: 60_000 });

        // A track moved in time: the range is of the tracks' time, so another part of that recording is measured.
        const moved = (offsetSeconds: number): Promise<void> => page.evaluate(seconds => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actionId: 'offset', actions: [{ action: 'set-track-offset', trackIndex: 1, payload: { offsetSeconds: seconds } }] } })); }, offsetSeconds);
        await moved(0.5);
        await expect(strip(page).locator('.finding-value'), 'at a time offset it is not judged').toHaveText(/This screen −1[12]\.\d dB $/, { timeout: 30_000 });
        await moved(0);
        await expect(strip(page).locator('.finding-value')).toHaveText(/✓ Same$/, { timeout: 60_000 });

        await strip(page).locator('[data-verdict="unsure"]').click();
        await strip(page).locator('[data-finding-reason-text]').fill('too faint');
        await press(page, 'finding-reason-save');
        const posted = (): Promise<Array<{ requestId: string; given: Record<string, unknown> }>> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; requestId: string; given: Record<string, unknown> }> }).__uiSmokePostedMessages.filter(message => message.type === 'finding-verdict'));
        await expect.poll(async () => (await posted()).map(message => [message.given['verdict'], message.given['reason']])).toEqual([['unsure', ''], ['unsure', 'too faint']]);
        // Refused, the strip goes back to what the file says, and the page says why.
        for (const { requestId } of await posted()) await tell({ type: 'finding-verdict-result', requestId, error: 'read-only folder' });
        await expect(strip(page).locator('[data-verdict="unsure"]')).toHaveAttribute('aria-pressed', 'false');
        await expect(page.locator('#task-status')).toContainText('read-only folder');

        await press(page, 'finding-next');
        await expect(strip(page).locator('.finding-count')).toHaveText('Finding 2 / 4');
        await expect(page.locator('#loop-time-display'), 'a finding without steps is not shown on the range of the one before').not.toHaveText(/0:01\.00/u);
        await expect(strip(page).locator('.finding-value'), 'without steps of its own its number is not judged').toHaveText(/^Finding says \+3\.0 dB · This screen −1[12]\.\d dB $/, { timeout: 60_000 });
        await press(page, 'finding-next');
        await expect(strip(page).locator('.finding-count'), 'a rejected finding is passed over').toHaveText('Finding 4 / 4');
        await expect(strip(page).locator('[data-finding-value]'), 'a step that has no level says so').toHaveText('Finding says +3.0 dB · No value on this screen', { timeout: 60_000 });
        // Another step looked at, the strip closed and opened again: the finding is on the step it names, not on that one.
        const bands = page.locator('.track-stage-bar'), end = await bands.getAttribute('data-stage');
        await bands.locator('[data-step-hold]:not([data-step-hold="node-input"])').first().click();
        await expect(bands).not.toHaveAttribute('data-stage', end!);
        await button.click();
        await button.click();
        await expect(bands).toHaveAttribute('data-stage', end!);
        await press(page, 'finding-previous');
        await expect(strip(page).locator('.finding-count')).toHaveText('Finding 2 / 4');
        await button.click();
        await expect(strip(page)).toBeHidden();
        await expect(page.locator('.finding-band'), 'put away, nothing is marked').toHaveCount(0);
        expect(await page.evaluate(() => (window as unknown as { hit?: number }).hit), 'the finding\'s words are never markup').toBeUndefined();
        await stop();
    } finally { backend?.close(); rmSync(folder, { recursive: true, force: true }); }
});

/** Two one-channel float WAVs of one length as the two channels of one. */
function twoChannels(left: string, right: string): Buffer {
    const [one, two] = [left, right].map(file => { const wav = readFileSync(file), at = wav.indexOf('data'); return wav.subarray(at + 8, at + 8 + wav.readUInt32LE(at + 4)); });
    const rate = readFileSync(left).readUInt32LE(24), wav = Buffer.alloc(44 + one.length * 2);
    wav.write('RIFF', 0); wav.writeUInt32LE(wav.length - 8, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(3, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(rate, 24); wav.writeUInt32LE(rate * 8, 28); wav.writeUInt16LE(8, 32); wav.writeUInt16LE(32, 34);
    wav.write('data', 36); wav.writeUInt32LE(one.length * 2, 40);
    for (let at = 0; at < one.length; at += 4) { one.copy(wav, 44 + at * 2, at, at + 4); two.copy(wav, 48 + at * 2, at, at + 4); }
    return wav;
}

test('a finding whose steps pick the second channel is compared on that channel', async ({ page }) => {
    test.setTimeout(120_000);
    const folder = mkdtempSync(path.join(tmpdir(), 'findings-channels-'));
    let backend: RealBackend | undefined;
    try {
        const written = runFixture(path.join('src', 'test', 'fixtures', 'stackPair', 'generate.py'), [folder]);
        if (!written.out && backendRequired()) throw new Error(`the Python backend is required here but the stackPair fixture could not be written: ${written.error}`);
        test.skip(!written.out, `no Python backend: ${written.error}`);
        // The first channels are the same sound; the second ones differ by 12 dB at 1200 Hz.
        const [base, differs] = ['base.wav', 'differs.wav'].map(name => path.join(folder, name));
        const pair = [['one_base.wav', base], ['two_differs.wav', differs], ['zed_base.wav', base]].map(([name, second]) => { const file = path.join(folder, name); writeFileSync(file, twoChannels(base, second)); return file; });
        const recipe = JSON.parse(readFileSync(path.join(repoRoot, 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as RecipeDocument;
        backend = new RealBackend();
        const files: ScannedFile[] = [];
        for (const filePath of pair) files.push({ filePath, result: await backend.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) });
        await page.setViewportSize({ width: 1400, height: 900 });
        await openEntry(page, files, { language: 'en', recipe });
        const stop = await bridgeComparison(page, backend, recipe);
        const about = { recording: 'two_differs.wav', base: 'one_base.wav', frequencyHz: 1200, differenceDb: -12 };
        const file = fileOf([{ ...about, id: 'second', text: 'on the second channel', recipe: withChannel(recipe, 2) }, { ...about, id: 'none', text: 'on no channel named', recipe }]);
        await page.evaluate(data => { window.postMessage(data, '*'); }, { type: 'findings', file, folder, verdictsGo: 'file' });
        await page.locator('.findings-button').click();
        await analysed(page, files.slice(0, 2), 2);
        await expect(strip(page).locator('.finding-value')).toHaveText(/^Finding says −12\.0 dB · This screen −(?:11\.9|12\.0|12\.1) dB ✓ Same$/, { timeout: 60_000 });
        // A finding written here is of the recording compared now, on its channel (#1531).
        const zed = roleCell(page.locator('[data-entry-rows] tr.entry-row[data-key$="zed_base.wav#ch1"]'), 2);
        await zed.click();
        await analysed(page, files, 2);
        const noteOn = async (slot: string): Promise<{ recording: string; recipe: RecipeDocument | null }> => {
            await page.locator('.track-stage').click({ position: { x: 3, y: 3 } });
            await page.keyboard.press(slot);
            await expect(page.locator('.track-stage')).toHaveAttribute('data-compared', slot);
            await page.locator('[data-action="finding-write"]').click();
            await strip(page).locator('[data-finding-words]').fill('louder');
            const where = strip(page).locator('[data-finding-where]');
            if (slot === '2') await expect(where).toContainText('Without the steps'); else await expect(where).not.toContainText('Without the steps');
            await press(page, 'finding-save');
            const { note } = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; note: { recording: string; recipe: unknown } }> }).__uiSmokePostedMessages.filter(message => message.type === 'finding-note').at(-1)!);
            await press(page, 'finding-cancel');
            return note as { recording: string; recipe: RecipeDocument | null };
        };
        // The base's second channel with another's first: no one Recipe opens that again.
        expect(await noteOn('2')).toMatchObject({ recording: 'zed_base.wav', recipe: null });
        const whole = await noteOn('1');
        expect([whole.recording, channelOfRecipe(whole.recipe!), whole.recipe!.output]).toEqual(['two_differs.wav', 2, recipe.output]);
        await zed.click();
        await analysed(page, files.slice(0, 2), 2);
        // Steps that take every channel are not what one channel's figures show: the two numbers are not held against each other.
        await press(page, 'finding-next');
        await expect(strip(page).locator('.finding-value')).toHaveText(/^Finding says −12\.0 dB · This screen [+−]?0\.0 dB $/, { timeout: 60_000 });
        // A condition compared beside them (its recordings' mean) is no one recording: the figures' Δ is not the finding's.
        await expect(page.locator('.finding-band').first()).toBeVisible();
        await setCondition(page, 'entry-group', 'prefix');
        await roleCell(page.locator('[data-entry-rows] tr.is-condition').nth(1), 2).click();
        await page.locator('.track-stage').click({ position: { x: 3, y: 3 } });
        await page.keyboard.press('2');
        await expect(page.locator('.track-stage')).toHaveAttribute('data-compared', '2');
        // (Its own figure first: while it is drawn there is no mark in either case.)
        await expect.poll(() => page.locator('[data-stage-figure] > canvas[data-figure]').evaluate(element => { const seen = (element as HTMLCanvasElement & { __figureInspect: () => { waiting: boolean; lanes: Array<{ lines: unknown[] }> } }).__figureInspect(); return !seen.waiting && seen.lanes[0]?.lines.length; }), { timeout: 60_000 }).toBe(3);
        await expect(page.locator('.finding-band'), 'the finding is not of a condition').toHaveCount(0, { timeout: 30_000 });
        await expect(strip(page).locator('[data-finding-mark]')).toHaveText('');
        await page.keyboard.press('1');
        await expect(page.locator('.finding-band').first()).toBeVisible({ timeout: 30_000 });
        await stop();
    } finally { backend?.close(); rmSync(folder, { recursive: true, force: true }); }
});

test('a person writes a finding of the two recordings compared, changes it and takes it away; the export\'s first page has it with its author (#1531)', async ({ page }) => {
    test.setTimeout(180_000);
    const folder = mkdtempSync(path.join(tmpdir(), 'findings-write-'));
    let backend: RealBackend | undefined;
    try {
        const made = runFixture(path.join('src', 'test', 'fixtures', 'stackPair', 'generate.py'), [folder]);
        if (!made.out && backendRequired()) throw new Error(`the Python backend is required here but the stackPair fixture could not be written: ${made.error}`);
        test.skip(!made.out, `no Python backend: ${made.error}`);
        const recipe = JSON.parse(readFileSync(path.join(repoRoot, 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as Record<string, unknown>;
        backend = new RealBackend();
        const files: ScannedFile[] = [];
        for (const filePath of made.out!.trim().split('\n')) files.push({ filePath, result: await backend.request({ cmd: 'scan', filePath, recipe, stage: String(recipe.output) }) });
        await page.setViewportSize({ width: 1400, height: 900 });
        await openEntry(page, files, { language: 'en', recipe, headers: null });
        const stop = await bridgeComparison(page, backend, recipe);
        const tell = (message: Record<string, unknown>): Promise<void> => page.evaluate(data => { window.postMessage(data, '*'); }, message);
        const claude = { id: 'c', text: 'lower at 1.2 kHz', recording: 'differs.wav', base: 'base.wav', author: 'Claude', authorKind: 'program', verdict: 'accepted' };
        let file = fileOf([claude]);
        await tell({ type: 'findings', file, folder, verdictsGo: 'kept' });
        await page.locator('.findings-button').click();
        await analysed(page, files.slice(0, 2));
        await expect(strip(page).locator('[data-finding-by]')).toHaveText('Written by Claude (a program)');
        await expect(strip(page).locator('[data-action="finding-edit"]'), 'a program\'s words are not changed').toBeHidden();
        const write = page.locator('[data-action="finding-write"]');
        await expect(write).toHaveAttribute('aria-disabled', 'false', { timeout: 60_000 });
        /** Answers the page's last message as the host does; returns what it asked. */
        const answer = async (): Promise<FindingNote> => {
            const asked = (await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; requestId: string; note: unknown }> }).__uiSmokePostedMessages.filter(message => message.type === 'finding-note'))).at(-1)!;
            file = withNote(file, asked.note as FindingNote, '2027-01-02T07:00:00.000Z') ?? '';
            await tell({ type: 'finding-verdict-result', requestId: asked.requestId, ...(file ? { file } : { error: 'gone' }) });
            return asked.note as FindingNote;
        };
        await write.click();
        const words = strip(page).locator('[data-finding-words]');
        await expect(words).toBeFocused();
        await expect(strip(page).locator('[data-finding-form-of]')).toHaveText('differs.wav compared with base.wav');
        // The page's own keys (2: another slot, Space: play) are letters here.
        await page.keyboard.type('the 2 kHz band is louder');
        await strip(page).locator('[data-finding-author]').fill('Aoi');
        if (process.env['AWA_SHOT_DIR']) await page.screenshot({ path: path.join(process.env['AWA_SHOT_DIR'], 'finding-write.png') });
        await press(page, 'finding-save');
        expect(await answer()).toMatchObject({ text: 'the 2 kHz band is louder', was: null, author: 'Aoi', recording: 'differs.wav', base: 'base.wav' });
        await expect(strip(page).locator('.finding-text')).toHaveText('the 2 kHz band is louder');
        await expect(strip(page).locator('[data-finding-by]')).toHaveText('Written by Aoi');
        await expect(strip(page).locator('.finding-verdicts'), 'one\'s own words need no verdict').toBeHidden();
        await expect(write, 'the keys go back to where the finding was begun').toBeFocused();
        if (process.env['AWA_SHOT_DIR']) for (const width of [1400, 900, 390]) { await page.setViewportSize({ width, height: 900 }); await page.screenshot({ path: path.join(process.env['AWA_SHOT_DIR'], `finding-${width}.png`) }); }
        await page.setViewportSize({ width: 1400, height: 900 });

        await press(page, 'finding-edit');
        await expect(words).toHaveValue('the 2 kHz band is louder');
        await words.fill('the 3 kHz band is louder');
        await page.keyboard.press('Control+Enter');
        expect(await answer()).toMatchObject({ text: 'the 3 kHz band is louder', was: 'the 2 kHz band is louder', author: 'Aoi' });
        await expect(strip(page).locator('.finding-text')).toHaveText('the 3 kHz band is louder');

        // Closed before the host answers, the page still takes the answer in, and another form opened meanwhile keeps what is typed.
        await press(page, 'finding-edit');
        await words.fill('the 3 kHz band is louder by far');
        await press(page, 'finding-save');
        await press(page, 'finding-cancel');
        await write.click();
        await words.fill('half a thought');
        await answer();
        await expect(words).toHaveValue('half a thought');
        await press(page, 'finding-cancel');
        await expect(strip(page).locator('.finding-text')).toHaveText('the 3 kHz band is louder by far');
        await press(page, 'finding-edit');
        await words.fill('the 3 kHz band is louder');
        await press(page, 'finding-save');
        await answer();

        // The table as CSV has the words on the rows of the recording they are about, apart from its memo; the notes read back change none (#1582).
        const exported = async (action: string): Promise<string> => {
            await page.locator('#export-menu > summary').click();
            await page.locator(`#export-menu [data-action="${action}"]`).click();
            return page.evaluate(async () => (await fetch((window as unknown as { __uiSmokeDownloads: Array<{ href: string }> }).__uiSmokeDownloads.at(-1)!.href)).text());
        };
        const table = async (): Promise<Array<[string, string, string]>> => {
            const [head, ...rows] = csvRecords(await exported('entry-export-csv')), at = (name: string): number => head.indexOf(name);
            return rows.map(row => [row[at('File')], row[at('Memo')], row[at('Findings')]]);
        };
        const rule = 'Rule: the table as CSV has each recording\'s findings. Fix: tableCsv in src/shared/dataset/datasetTable.ts, words() in src/webview/runtime/findings/findingsPanel.ts';
        const said = await table();
        expect(said.filter(([name]) => name === 'differs.wav').map(row => row.slice(1)), rule).toEqual([['', '1: lower at 1.2 kHz; 2: the 3 kHz band is louder']]);
        expect(said.filter(([name, , words]) => name !== 'differs.wav' && words !== ''), rule).toEqual([]);
        await pickCsv(page, 'notes.csv', (await exported('entry-export-notes')).replace(/^\uFEFF/u, ''));
        expect(await table(), 'Rule: a notes CSV read back changes no finding. Fix: applyCsv in src/webview/runtime/entry/entryRuntime.ts').toEqual(said);

        // The first page of an export: what was written, whose it is, and what a person said of a program's.
        // (Before the two spectra are drawn there is nothing to write, and the page says so.)
        await expect(page.locator('.track-stage-bar')).toHaveAttribute('data-drawn', '2', { timeout: 60_000 });
        await page.locator('[data-action="stage-conclusion-report"]').click();
        const folderAsked = (): Promise<{ files: Array<{ name: string; text?: string }> } | undefined> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; files: Array<{ name: string; text?: string }> }> }).__uiSmokePostedMessages.find(message => message.type === 'save-report-folder'));
        await expect.poll(async () => !!(await folderAsked()), { timeout: 60_000 }).toBe(true);
        const first = (await folderAsked())!.files.find(item => item.name.startsWith('0-'))!.text!;
        expect(first).toContain('<h2>Findings</h2>\n<p class="note">lower at 1.2 kHz</p>\n<p class="by">Written by Claude (a program) · Verdict: Accept</p>\n<p class="note">the 3 kHz band is louder</p>\n<p class="by">Written by Aoi · 2027-01-02</p>');

        // Refused, what was typed stays; taken away only when pressed twice.
        await write.click();
        await words.fill('more');
        await press(page, 'finding-save');
        file = '';
        const whole = fileOf([claude]);
        await answer();
        await expect(words).toHaveValue('more');
        file = whole;
        await press(page, 'finding-cancel');
        await expect(strip(page).locator('.finding-text')).toHaveText('the 3 kHz band is louder');
        const asked = (): Promise<number> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string }> }).__uiSmokePostedMessages.filter(message => message.type === 'finding-note').length);
        const before = await asked();
        await press(page, 'finding-remove');
        await expect(strip(page).locator('[data-action="finding-remove"]')).toHaveText('Remove for good');
        expect(await asked()).toBe(before);
        await press(page, 'finding-remove');
        await expect.poll(asked).toBe(before + 1);

        // One kept on the page alone (here the folder's file cannot be read) names its recording by its whole path: it is in the table as well.
        await tell({ type: 'findings', file: 'not a findings file', folder, verdictsGo: 'kept' });
        await expect(write).toHaveAttribute('aria-disabled', 'false');
        await write.click();
        await words.fill('kept on the page');
        await press(page, 'finding-save');
        await expect(strip(page).locator('.finding-text')).toHaveText('kept on the page');
        expect((await table()).filter(([, , found]) => found !== '').map(([name, , found]) => [name, found]), 'Rule: the table as CSV has each recording\'s findings, those kept on the page alone too. Fix: standing() in src/webview/runtime/findings/findingsPanel.ts').toEqual([['differs.wav', '1: kept on the page']]);
        await stop();
    } finally { backend?.close(); rmSync(folder, { recursive: true, force: true }); }
});

/** The page as a panel opens it with a folder (`/entry100`, buildHtml.ts), and that folder's findings as the host sends them. */
async function openedWithFindings(page: Page, language: string): Promise<void> {
    await page.setContent(buildUiSmokeEntryHtml(['/entry100/a.wav', '/entry100/b.wav'], language), { waitUntil: 'domcontentloaded' });
    await page.evaluate(data => { window.postMessage(data, '*'); }, { type: 'findings', folder: '/entry100', verdictsGo: 'file', file: fileOf(Array.from({ length: 120 }, (_, at) => ({ id: String(at), text: 'b is higher', recording: 'b.wav', base: 'a.wav' }))) });
    await expect(page.locator('.findings-button')).toBeVisible();
}

test('a verdict in the folder the page opened with names that folder: the host writes in no other (#1456)', async ({ page }) => {
    await openedWithFindings(page, 'en');
    await page.locator('.findings-button').click();
    await strip(page).locator('[data-verdict="accepted"]').click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; rootPath: string; folder: string }> }).__uiSmokePostedMessages.filter(({ type }) => type === 'finding-verdict').map(({ rootPath, folder }) => [rootPath, folder])),
        { message: 'Rule: what a folder opened later tells the findings, the folder of the first state tells them too. Fix: findings.opened in comparisonRuntime.ts' }).toEqual([['/entry100', '/entry100']]);
});

for (const language of ['en', 'ja']) {
    test(`on a wide page the hints of the top row leave the findings' button its place (${language}, #1456)`, async ({ page }) => {
        await page.setViewportSize({ width: 1400, height: 900 });
        await openedWithFindings(page, language);
        const button = page.locator('.findings-button'), hint = page.locator('#hint-footer');
        for (const width of [1360, 1400, 1480]) {
            await page.setViewportSize({ width, height: 900 });
            for (const list of ['beside', 'closed']) {
                if (await page.locator('#directory-selection-layout.sidebar-collapsed').count() !== (list === 'closed' ? 1 : 0)) await page.locator('[data-action="toggle-selection-sidebar"]:visible').first().click();
                await expect(page.locator('#directory-selection-layout.sidebar-collapsed')).toHaveCount(list === 'closed' ? 1 : 0);
                await page.locator('#bottom-controls [data-action="play-mode"][data-mode="follow"]').hover();
                await expect(hint).not.toBeEmpty();
                const [pressed, words] = [(await button.boundingBox())!, (await hint.boundingBox())!];
                expect(Math.round(words.y), 'the words are in the top row').toBe(0);
                expect(words.x, `${width} px, list ${list}. Rule: the words of the top row begin after its buttons. Fix: --words-from in bottomStyles.ts`).toBeGreaterThanOrEqual(pressed.x + pressed.width);
                expect(words.width, 'and have room').toBeGreaterThan(200);
            }
        }
    });
}

test('browser version: the folder\'s findings are listed, a verdict stays after a reload and is saved as a file; an unreadable file is said', async ({ page }) => {
    const folder = mkdtempSync(path.join(tmpdir(), 'findings-web-')), rec = path.join(folder, 'rec');
    try {
        mkdirSync(path.join(rec, 'sub'), { recursive: true });
        // (c.wav is only below a subfolder: a finding about c.wav is not about that one.)
        writeFileSync(path.join(rec, 'sub', 'c.wav'), tinyWav());
        for (const name of ['a.wav', 'b.wav']) writeFileSync(path.join(rec, name), tinyWav());
        writeFileSync(path.join(rec, 'wavegaze-findings.json'), fileOf([{ id: 'x', text: 'b is higher', recording: 'b.wav', base: 'a.wav' }, { id: 'y', text: 'not here', recording: 'c.wav', base: 'a.wav' }]));
        const open = async (): Promise<void> => {
            const chooser = page.waitForEvent('filechooser');
            await pressInMenu(page.locator(`${ADD_MENU} [data-action="open-folder"]`));
            await (await chooser).setFiles(rec);
        };
        await openStaticPage(page, 'window.showDirectoryPicker = undefined;');
        await open();
        const button = page.locator('.findings-button');
        await button.click();
        await expect(strip(page).locator('.finding-text')).toHaveText('b is higher');
        await strip(page).locator('[data-verdict="rejected"]').click();
        await expect(strip(page).locator('[data-verdict="rejected"]')).toHaveAttribute('aria-pressed', 'true');
        await press(page, 'findings-list');
        await expect(strip(page).locator('.finding-row')).toHaveText([/not here/]);
        await press(page, 'findings-rejected');
        await expect(strip(page).locator('.finding-row')).toHaveCount(2);
        // A reason typed and not saved yet is in the file all the same.
        await strip(page).locator('[data-finding-reason-text]').fill('seen');
        const download = page.waitForEvent('download');
        await press(page, 'findings-save');
        const saved = await download;
        expect(saved.suggestedFilename()).toBe('wavegaze-findings.json');
        expect(JSON.parse(readFileSync(await saved.path(), 'utf8')).findings[0]).toMatchObject({ id: 'x', verdict: 'rejected', reason: 'seen' });
        await strip(page).locator('.finding-row', { hasText: 'not here' }).click();
        await expect(strip(page).locator('[data-finding-value]')).toHaveText('Not in this folder: c.wav');
        await expect(strip(page).locator('[data-action="finding-open"]')).toBeHidden();
        await showView(page, 'table');
        await button.click();
        await expect(strip(page).locator('[data-finding-value]'), 'a missing recording is said beside the table').toBeInViewport();
        // Over the whole window the table covers the strip: the button brings the finding back.
        await showView(page, 'table');
        await expect(button).toHaveAttribute('aria-pressed', 'false');
        await button.click();
        await expect(strip(page)).toBeVisible();

        writeFileSync(path.join(rec, 'wavegaze-findings.json'), '{');
        await open();
        await expect(button).toHaveText('Findings');
        await expect(strip(page).locator('.finding-text')).toContainText('it is not JSON');
    } finally { rmSync(folder, { recursive: true, force: true }); }
});
