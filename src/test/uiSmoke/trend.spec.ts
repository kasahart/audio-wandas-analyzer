import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { backendRequired, openEntry, type ScannedFile } from './entryHelpers';
import { bridgeComparison, bridgeSummary, RealBackend } from './realBackend';
import { getStrings } from '../../shared/i18n/strings';
import { openStaticPage } from './staticPage';
import { pressInMenu, showView, viewSwitch } from './viewSwitch';

/**
 * The trend view of the folder table (runtime/trend/trendPanel.ts), through the REAL backend and the extension's own
 * summary host (extension/summaryHost.ts): opening it reads no recording and says what an update would read; Update
 * reads them and the levels are drawn over the time in each name, a lane per weighting, by the figure service;
 * what is left out is said (a name with no time); the table's stop on the switch gives the table back.
 */
const STR = getStrings('en');
const RATE = 8000;
let folder = '';
let backend: RealBackend | undefined;
let backendError = '';
const NAMES = ['m_20260301_120000.wav', 'm_20260302_120000.wav', 'm_20260303_120000.wav', 'm_20260305_120000.wav', 'line2/m_20260304_120000.wav', 'untimed.wav'];

/** One second of a 440 Hz tone as a 16-bit WAV of two channels: `amplitude` of full scale, and half of it. */
function wav(amplitude: number): Buffer {
    const data = Buffer.alloc(RATE * 4);
    for (let index = 0; index < RATE; index++) {
        const sample = amplitude * 32767 * Math.sin(2 * Math.PI * 440 * index / RATE);
        data.writeInt16LE(Math.round(sample), index * 4);
        data.writeInt16LE(Math.round(sample / 2), index * 4 + 2);
    }
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22);
    head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}

test.beforeAll(() => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'awa-trend-'));
    mkdirSync(path.join(folder, 'line2'));
    NAMES.forEach((name, index) => writeFileSync(path.join(folder, name), wav(0.05 * (index + 1))));
    try { backend = new RealBackend(); } catch (error) { backendError = error instanceof Error ? error.message : String(error); }
});
test.afterAll(() => {
    backend?.close();
    if (folder) rmSync(folder, { recursive: true, force: true });
});

const ready = (): boolean => {
    if (!backend && backendRequired()) throw new Error(`the Python backend is required here (AWA_REQUIRE_BACKEND, or the repo's .venv) but could not be used: ${backendError}`);
    return !!backend;
};

interface Seen { waiting: boolean; failure: string | null; lanes: Array<{ id: string; lines: Array<{ id: string; colour: string; points: Array<[number, number] | null>; marks?: Array<[number, number]> }>; axisNames: { x: string; y: string }; xTicks: Array<{ text: string }>; range: { x: [number, number] } | null }> }
const FIGURE = '[data-trend-figure] canvas[data-figure]';
const seen = (page: Page): Promise<Seen> => page.locator(FIGURE).evaluate(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => Seen }).__figureInspect());

test('recordings that failed are named with why under the trend\'s notes (#1243)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    const own = mkdtempSync(path.join(os.tmpdir(), 'awa-trend-failed-'));
    try {
        writeFileSync(path.join(own, 'm_20260301.wav'), wav(0.1));
        writeFileSync(path.join(own, 'm_20260302.wav'), 'not audio');
        const paths = ['m_20260301.wav', 'm_20260302.wav'].map(name => path.join(own, name));
        await openEntry(page, paths.map(filePath => ({ filePath, result: { ok: true, input: { channels: [{}, {}], durationS: 1, fs: RATE } } })), { language: 'ja' });
        const stopFigures = await bridgeComparison(page, backend!, {});
        const storage = path.join(own, '.storage');
        mkdirSync(storage);
        const JA = getStrings('ja');
        bridgeSummary(page, backend!, { folder: own, files: paths, storage, words: { noFolder: JA.summaryNoFolder, noStorage: JA.summaryNoStorage }, relist: () => undefined });
        await pressInMenu(viewSwitch(page, 'trend'));
        const failures = page.locator('[data-trend-failures]');
        await expect(failures).toBeHidden();
        await page.locator('[data-action="trend-update"]').click();
        await expect(page.locator('[data-trend-notes]')).toContainText(JA.trendNoteFailed.replace('{n}', '1'), { timeout: 60_000 });
        await failures.locator('summary').click();
        const line = failures.locator('li');
        await expect(line, 'Rule: a file left out is never only counted. Fix: failuresHtml (trendPanel.ts), summary_trend.py failures').toHaveCount(1);
        await expect(line).toBeVisible();
        await expect(line).toHaveText(/^m_20260302\.wav: .{5,}/u);
        await stopFigures();
    } finally { rmSync(own, { recursive: true, force: true }); }
});

test('recordings calibrated as a vibration have no A-weighted lane; beside uncalibrated ones, only those have it (#1411)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    const own = mkdtempSync(path.join(os.tmpdir(), 'awa-trend-vibration-'));
    try {
        const names = ['m_20260301.wav', 'm_20260302.wav', 'm_20260303.wav', 'm_20260304.wav'];
        names.forEach((name, index) => writeFileSync(path.join(own, name), wav(0.1 * (index + 1))));
        const paths = names.map(name => path.join(own, name));
        const channel = (channelIndex: number) => ({ channelIndex, expectedLabel: `ch${channelIndex}`, status: 'calibrated', source: 'manual', factor: 10, unit: 'm/s²', referenceValue: 1 });
        const vibration = (file: string) => ({ schemaVersion: 1, channels: [0, 1].map(index => ({ ...channel(index), sourceContentId: `sha256:${createHash('sha256').update(readFileSync(file)).digest('hex')}` })) });
        let calibrated = paths;
        await openEntry(page, paths.map(filePath => ({ filePath, result: { ok: true, input: { channels: [{}, {}], durationS: 1, fs: RATE } } })), { language: 'en' });
        const stopFigures = await bridgeComparison(page, backend!, {});
        const storage = path.join(own, '.storage');
        mkdirSync(storage);
        const summary = bridgeSummary(page, backend!, { folder: own, files: paths, storage, words: { noFolder: STR.summaryNoFolder, noStorage: STR.summaryNoStorage }, calibration: file => (calibrated.includes(file) ? vibration(file) : undefined) });
        await pressInMenu(viewSwitch(page, 'trend'));
        await page.locator('[data-action="trend-update"]').click();
        /** The names of the levels' axes, top to bottom (the band images, a lane a channel and unit, stand under them). */
        const levels = async (lanes: number): Promise<string[]> => {
            await expect.poll(async () => (await page.locator(FIGURE).count()) && !(await seen(page)).waiting ? (await seen(page)).lanes.length : 0, { timeout: 60_000 }).toBe(lanes);
            return (await seen(page)).lanes.filter(lane => lane.lines.length).map(lane => `${JSON.parse(lane.id)[0]} ${lane.axisNames.y}`);
        };
        const rule = 'Rule: the A-weighted level is of sound or of a recording without a calibration (docs/display-rules/R04.md). Fix: weightings_shown in python-backend/services/summary_trend.py';
        const vibrationOnly = await levels(3);
        expect(vibrationOnly, rule).toEqual([expect.stringMatching(/^Z .*m\/s²/u)]);
        if (process.env.AWA_SHOT_DIR) await page.screenshot({ path: path.join(process.env.AWA_SHOT_DIR, 'trend-vibration.png') });

        // Two of them without their calibration: those have both levels, the vibration still one.
        calibrated = paths.slice(2);
        await page.evaluate(filePath => window.postMessage({ type: 'entry-calibration-changed', filePath }, '*'), paths[0]);
        const mixed = await levels(7);
        expect(mixed.map(name => name[0]).sort(), rule).toEqual(['A', 'Z', 'Z']);
        expect(mixed.filter(name => name.startsWith('A')), rule).toEqual([expect.stringContaining('dBFS')]);
        await summary.stop();
        expect(await stopFigures()).toEqual([]);
    } finally { rmSync(own, { recursive: true, force: true }); }
});

test('the trend view counts before it reads, reads on Update, and draws the levels over the time in each name', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const files: ScannedFile[] = NAMES.map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}, {}], durationS: 1, fs: RATE } } }));
    // (A recording of a folder the trend is not of, named as one of the trend's and listed before it.)
    const alike = path.join(folder, 'elsewhere', 'm_20260305_120000.wav');
    await openEntry(page, [...files, { ...files[0], filePath: alike }], { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const storage = path.join(folder, '.storage');
    mkdirSync(storage);
    /** The recordings listed, and those put into the folder since. */
    const listed = files.map(file => file.filePath), arrived: string[] = [];
    const summary = bridgeSummary(page, backend!, { folder, files: listed, storage, words: { noFolder: STR.summaryNoFolder, noStorage: STR.summaryNoStorage }, relist: () => { listed.push(...arrived.splice(0)); } });
    const chip = viewSwitch(page, 'trend');
    const state = page.locator('[data-trend-state]');
    const update = page.locator('[data-action="trend-update"]');

    // Opened: the table's place is the trend's; nothing was read, the count of what an update would read is said.
    await pressInMenu(chip);
    await expect(chip).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('[data-trend]')).toBeVisible();
    await expect(page.locator('.entry-body')).toBeHidden();
    await expect(page.locator('[data-entry-conds]'), 'Rule: the trend, which has no table, does not say how to widen one. Fix: entryRuntime.ts stopChanged').toHaveAttribute('data-hint', '');
    await expect(state).toHaveText(STR.trendToRead.replace('{n}', '6').replace('{new}', '6').replace('{changed}', '0'));
    await expect(page.locator('[data-trend-empty]')).toHaveText(STR.trendNoSummary);
    expect(summary.asked, 'Rule: no bulk computation starts by itself. Fix: trendPanel.ts asks only plan, trend and status when it opens').not.toContain('summary-start');

    // In a window as narrow as a side panel the state's words give way: Update summary is whole and can be pressed.
    for (const width of [560, 420, 320]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(() => update.evaluate(button => { const box = button.getBoundingClientRect(); return [box.left + 2, box.right - 2].every(x => button.contains(document.elementFromPoint(x, box.top + box.height / 2))); }), { message: `Rule: a condition is never under the row's end (${width} px). Fix: trendStyles.ts .entry-trend-bar` }).toBe(true);
    }
    await page.setViewportSize({ width: 1280, height: 900 });

    // Update: the recordings are read (progress said), then the summary is current and the lines are drawn.
    await update.click();
    await expect(state).toHaveText(STR.trendCurrent.replace('{n}', '6'), { timeout: 120_000 });
    await expect(update).toBeEnabled();
    await expect(page.locator('[data-action="trend-stop"]'), 'Stop is offered only while an update runs').toBeHidden();
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.lanes.length; }, { timeout: 30_000, message: 'the trend drew its lanes: two of levels (A, Z) and a band image a channel' }).toBe(4);
    const figure = await seen(page);
    expect(figure.failure).toBeNull();
    const levels = figure.lanes.slice(0, 2), bands = figure.lanes.slice(2);
    for (const lane of levels) {
        expect(lane.axisNames.x).toBe(STR.axisDate);
        // Every channel of the recordings is a line of the lane: the second, at half the level, is drawn below the first.
        expect(lane.lines.length, 'Fix: python-backend/services/summary_index.py summarize_recording — a row for every channel').toBe(2);
        const [first, second] = lane.lines.map(line => line.points.filter((point): point is [number, number] => point !== null));
        expect(first.length).toBeGreaterThanOrEqual(2);
        // A day apart, the recordings stand apart on the axis: each is marked with a dot (docs/display-rules.md R2).
        for (const line of lane.lines) expect(line.marks, 'Fix: src/webview/screens/trendFigure.ts — the trend asks the Figure for pointMarks').toEqual(line.points);
        expect(second.length).toBe(first.length);
        second.forEach((point, index) => expect(point[1], 'half the level is 6 dB below, at each recording').toBeGreaterThan(first[index][1]));
        // Uncalibrated recordings say so on their axis (R4).
        expect(lane.axisNames.y).toBe(STR.axisLevelUncal.replace('{label}', 'dBFS'));
        expect(lane.xTicks.length, 'a date axis has its ticks').toBeGreaterThanOrEqual(2);
        // From half the usual interval (a day) before the first name's time to as much after the last one's, as if
        // UTC: the first and last recording's dots are whole, and the band image's columns reach as far.
        expect(lane.range!.x).toEqual([Date.UTC(2026, 2, 1, 0) / 1000, Date.UTC(2026, 2, 6, 0) / 1000]);
    }
    // Each channel in its own colour, the same in both lanes, as the legend names it (R5).
    const legend = await page.locator('[data-trend-legend] [data-channel]').evaluateAll(items => items.map(item => [item.textContent, getComputedStyle(item.querySelector('.entry-trend-legend-mark')!).borderTopColor]));
    expect(legend.map(([text]) => text)).toEqual(['ch1', 'ch2']);
    expect(legend[0][1]).not.toBe(legend[1][1]);
    // Under them, each channel's 1/3-octave band levels over the same stretch of time (#940).
    for (const lane of bands) {
        expect(lane.axisNames, 'Fix: src/webview/figure/figure.ts axisNames — an image over recordings names its date axis').toEqual({ x: STR.axisDate, y: STR.axisFrequency });
        expect(lane.range!.x, 'the image is over the same stretch as the levels: its columns stand under their dots').toEqual(levels[0].range!.x);
        // Nothing is painted where there is no recording: the lane has no ground colour of its own (#940).
        const ground = (lane as unknown as { image: { ground: [number, number] } }).image.ground;
        // Its colours are levels of the same uncalibrated recordings: the colour bar says so as the levels' axes do (R4).
        expect((lane as unknown as { image: { colourName: string } }).image.colourName, 'Rule: an uncalibrated level says so on its axis (R4, docs/display-rules.md). Fix: python-backend/figures/picture.py takes a lane on its own axis by found.calibration_of(lane.id)').toBe(STR.axisLevelUncal.replace('{label}', 'dBFS'));
        expect(ground[1] - ground[0], 'Fix: src/webview/figure/figure.ts groundOf — an image over recordings paints no ground').toBe(0);
    }
    // A cell is read as the recording and the band it is of: the time in the name, the band's centre, its level.
    const box = (await page.locator(FIGURE).boundingBox())!;
    const frame = (bands[0] as unknown as { frame: { left: number; top: number; width: number; height: number } }).frame;
    await page.mouse.move(box.x + frame.left + frame.width / 2, box.y + frame.top + frame.height / 2);
    const readout = page.locator('.entry-trend-readout [data-plot-readout]');
    await expect(readout, 'Fix: src/webview/figure/figure.ts readout — an image over recordings writes its date').toContainText('2026-03-03 12:00');
    await expect(readout).toContainText(STR.trendBandsName.replace('{n}', '3').replace('{channel}', '1'));
    await expect(readout).toContainText('Hz');
    await expect(readout).toContainText('dBFS');
    if (process.env.AWA_TREND_SHOT) await page.locator('[data-trend]').screenshot({ path: process.env.AWA_TREND_SHOT });
    await page.mouse.move(0, 0);

    // The band pictures as each recording's difference from the median (#954): the median said in words, the lanes
    // coloured about 0 dB, the five timed recordings listed farthest first; and back to the levels.
    // Zoomed in a band lane first (time and frequency): the switch keeps the zoom, and every lane it names is one the
    // figure service draws (a refused request fails the end of this test).
    const zoomFrame = (bands[0] as unknown as { frame: { left: number; top: number; width: number; height: number } }).frame;
    await page.mouse.move(box.x + zoomFrame.left + zoomFrame.width * 0.2, box.y + zoomFrame.top + zoomFrame.height * 0.2);
    await page.mouse.down();
    await page.mouse.move(box.x + zoomFrame.left + zoomFrame.width * 0.8, box.y + zoomFrame.top + zoomFrame.height * 0.8, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.lanes[2]?.range?.x[0] !== levels[0].range!.x[0]; }, { message: 'the box zoomed the lanes' }).toBe(true);
    const zoomed = (await seen(page)).lanes[2].range!.x;
    await page.locator('[data-action="trend-bands-spread"]').click();
    await expect.poll(async () => { const now = await seen(page); return !now.waiting && now.failure === null && now.lanes[2]?.range?.x; }, { message: 'Fix: src/webview/screens/trendFigure.ts movedView — the switch keeps the zoom and names only lanes drawn' }).toEqual(zoomed);
    const usual = page.locator('[data-trend-usual]');
    await expect(usual, 'Rule: the screen says what the median is of (#954). Fix: src/webview/runtime/trend/trendPanel.ts usualText').toHaveText(STR.trendUsual.replace('{n}', '5'));
    await expect(page.locator('[data-entry-cond-items] [data-action="trend-bands-level"]'), 'Rule: a switch pressed stays where it was pressed, not moved into the "…" menu. Fix: entryTableHtml.ts data-trend-usual stands outside the row').toBeVisible();
    await expect.poll(async () => (await seen(page)).lanes.slice(2).map(lane => (lane as unknown as { image?: { palette: string } }).image?.palette), { timeout: 30_000, message: 'Fix: src/webview/figure/figure.ts paletteOf — a Δ image is coloured about zero' }).toEqual(['signed', 'signed']);
    for (const lane of (await seen(page)).lanes.slice(2)) {
        const image = (lane as unknown as { image: { colour: [number, number]; colourName: string } }).image;
        expect(image.colour[0], 'the colours are symmetric about 0 dB').toBe(-image.colour[1]);
        expect(image.colourName, 'Fix: src/webview/figure/figure.ts levelName — a Δ colour bar names what is subtracted').toBe(STR.axisDelta.replace('{pair}', STR.trendSpreadPair));
    }
    const rows = page.locator('[data-trend-far] tr[data-trend-far-row]');
    // Two channels: a list each, of the five timed recordings.
    await expect(rows).toHaveCount(10);
    const distances = (await page.locator('[data-trend-far] section').first().locator('td.num').allTextContents()).map(text => Number.parseFloat(text));
    expect(distances, 'farthest first').toEqual([...distances].sort((a, b) => b - a));
    // A row pressed (#954): its recording's column is marked down every lane, and its difference from the median is
    // drawn a bar a band under the trend, the title saying what 0 is. The lanes are still zoomed: where its
    // column is outside the zoom, the zoom moves to it (as wide as it was), so the line is always seen.
    const marked = async (): Promise<number | undefined> => { const now = (await seen(page)) as Seen & { followed: { x: number; px: number } | null }; return now.waiting ? undefined : now.followed?.px; };
    let moved = 0;
    for (let at = 0; at < 5; at++) {
        await rows.nth(at).click();
        const pressed = path.join(folder, (await rows.nth(at).locator('td').first().textContent()) ?? '');
        await expect(page.locator('tr.entry-row.is-focused, tr.entry-row[aria-selected="true"]').first(), 'the recording of that very path is picked. Fix: pickNamed in src/webview/runtime/entry/entryRuntime.ts').toHaveAttribute('data-file-path', pressed);
        await expect.poll(marked, { message: 'Fix: src/webview/screens/trendFigure.ts bring — a picked recording outside the zoom is brought into it' }).toEqual(expect.any(Number));
        if ((await seen(page)).lanes[2].range!.x[0] !== zoomed[0]) moved++;
    }
    expect(moved, 'the zoom held not all five recordings, so it moved').toBeGreaterThan(0);
    const first = rows.first();
    const name = (await first.locator('td').first().textContent()) ?? '';
    // By the keyboard: the recording's name is a button.
    await first.locator('button').press('Enter');
    await expect(first.locator('button')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => ((await seen(page)) as unknown as { followed: { x: number; px: number } | null }).followed?.px, { message: 'Fix: src/webview/runtime/trend/trendPanel.ts showPicked — the picked recording\'s column is marked' }).toEqual(expect.any(Number));
    await expect(page.locator('[data-trend-diff-title]')).toHaveText(STR.trendDiffTitle.replace('{name}', name));
    const wide = (x: readonly number[]): number => Math.round(x[1] - x[0]);
    expect(wide((await seen(page)).lanes[2].range!.x), 'the zoom is as wide as it was').toBe(wide(zoomed));
    const DIFF = '[data-trend-diff-figure] canvas[data-figure]';
    type DiffSeen = Seen & { lanes: Array<{ lines: Array<{ bars?: Array<[number, number, number] | null> }> }> };
    const diffSeen = (): Promise<DiffSeen> => page.locator(DIFF).evaluate(canvas => (canvas as HTMLCanvasElement & { __figureInspect: () => DiffSeen }).__figureInspect());
    await expect.poll(async () => { const now = await diffSeen(); return !now.waiting && now.failure === null && (now.lanes[0]?.lines[0]?.bars ?? []).filter(Boolean).length; }, { timeout: 30_000, message: 'Fix: src/webview/screens/trendFigure.ts trendDiffSpec — the bars are drawn, one a band' }).toBeGreaterThan(20);
    expect((await diffSeen()).lanes[0].axisNames.y, 'the bars\' axis names what is subtracted').toContain(STR.trendSpreadPair);
    expect(await page.locator('tr.entry-row.is-focused, tr.entry-row[aria-selected="true"]').first().getAttribute('data-file-path'), 'Rule: the recording chosen is one on every arrangement, so ▶ plays the one picked here. Fix: pick in src/webview/runtime/trend/trendPanel.ts').toContain(name);
    if (process.env.AWA_TREND_PICK_SHOT) await page.locator('[data-trend]').screenshot({ path: process.env.AWA_TREND_PICK_SHOT });
    await first.click();
    await expect(page.locator('[data-trend-diff]')).toBeHidden();
    // Where a band has no value, or a day no recording, the difference is a grey, not the white of 0.
    const grounds = (await seen(page)).lanes.slice(2).map(lane => { const { ground } = (lane as unknown as { image: { ground: [number, number] } }).image; return ground[1] - ground[0]; });
    for (const wideGround of grounds) expect(wideGround, 'Rule: docs/display-rules.md R5. Fix: src/webview/figure/figure.ts groundOf').toBeGreaterThan(300);
    // The row's name has the focus after its press: Space plays the recording it picked, and does not let go of it.
    const asked = (): Promise<Array<string | undefined>> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; file?: string }> }).__uiSmokePostedMessages.filter(message => message.type === 'tile').map(message => message.file));
    const second = rows.nth(1).locator('button');
    await second.click();
    await expect(second).toBeFocused();
    await expect(second).toHaveAttribute('aria-pressed', 'true');
    const heard = path.join(folder, (await second.textContent()) ?? '');
    expect(await asked()).not.toContain(heard);
    await page.keyboard.press('Space');
    await expect.poll(asked, { message: 'Rule: Space plays the recording picked in every arrangement. Fix: src/webview/runtime/entry/entryRuntime.ts pickedInTrend' }).toContain(heard);
    await expect(second, 'Space is not a press of the row').toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Space');
    await second.press('Enter');
    await expect(second, 'Enter lets go of the row').toHaveAttribute('aria-pressed', 'false');
    if (process.env.AWA_TREND_SPREAD_SHOT) await page.locator('[data-trend]').screenshot({ path: process.env.AWA_TREND_SPREAD_SHOT });
    await page.locator('[data-action="trend-bands-level"]').click();
    await expect(usual).toBeHidden();
    await expect(rows).toHaveCount(0);
    const colours = levels.map(lane => lane.lines.map(line => line.colour));
    expect(colours[0], 'Fix: src/webview/runtime/trend/trendPanel.ts lineMark — a channel keeps its colour in every lane').toEqual(colours[1]);
    expect(new Set(colours[0]).size).toBe(2);
    const notes = page.locator('[data-trend-notes]');
    await expect(notes).toContainText(STR.trendNoteUntimed.replace('{n}', '1'));
    await expect(notes).toContainText(STR.trendExample.replace('{name}', 'line2/m_20260304_120000.wav').replace('{time}', '2026-03-04 12:00:00'));

    // The window made narrower, then wider: the Figure is as wide as the room the panel has.
    const widths = async (): Promise<[number, number]> => [Math.round((await page.locator(FIGURE).boundingBox())!.width), await page.locator('[data-trend-figure]').evaluate(host => host.clientWidth)];
    expect((([figureWide, room]) => figureWide - room)(await widths()), 'Fix: src/webview/runtime/trend/trendPanel.ts draw() — the Figure first drawn is as wide as its place, not as the box with its padding').toBe(0);
    for (const viewport of [900, 1400]) {
        await page.setViewportSize({ width: viewport, height: 900 });
        await expect.poll(async () => { const [figureWide, room] = await widths(); return figureWide - room; }, { message: `Fix: src/webview/runtime/trend/trendPanel.ts (its ResizeObserver) — the Figure follows a ${viewport} px window` }).toBe(0);
        const under = (): Promise<number> => page.locator('[data-trend]').evaluate(box => box.querySelector('[data-trend-figure]')!.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom);
        await expect.poll(under, { message: 'Rule: the lanes and the dates under them are in sight without scrolling. Fix: trendPanel.ts room(), trendFigure.ts trendLaneIn' }).toBeLessThanOrEqual(0);
    }
    expect((await seen(page)).lanes.length, 'the lanes are still drawn after the resize').toBe(4);

    // The table's stop on the switch: the table is back.
    await showView(page, 'table');
    await expect(page.locator('[data-trend]')).toBeHidden();
    await expect(page.locator('.entry-body')).toBeVisible();

    // The table narrowed by one row (the first day's second channel taken out): that channel's line loses the point, the other keeps it.
    const out = page.locator('[data-entry-rows] tr.entry-row[data-key*="m_20260301"]');
    // Polled while the trend is drawn again: a read between two pictures has no lane yet, and is asked again.
    const pointsOf = async (): Promise<number[]> => (await seen(page)).lanes[0]?.lines.map(line => line.points.filter(Boolean).length) ?? [];
    await expect(out, 'the table lists a row a channel').toHaveCount(2);
    await out.nth(1).hover();
    await out.nth(1).locator('[data-action="entry-row-exclude"]').click();
    await expect(out).toHaveCount(1);
    await pressInMenu(chip);
    await expect(notes, 'Fix: src/webview/runtime/entry/entryRuntime.ts narrowed() names the channels left of a file').toContainText(STR.trendNoteNarrowed.replace('{n}', '7'));
    await expect.poll(pointsOf, { message: 'Fix: summaryHost.ts `channels` → python-backend/services/summary_rows.py listed_rows' }).toEqual([5, 4]);
    await showView(page, 'table');
    await expect(page.locator('.entry-body')).toBeVisible();

    // The first day's recording taken out whole: the trend is of the rest, and says so.
    for (let left = await out.count(); left > 0; left = await out.count()) {
        await out.first().hover();
        await out.first().locator('[data-action="entry-row-exclude"]').click();
        await expect(out).toHaveCount(left - 1);
    }
    await pressInMenu(chip);
    await expect(notes, 'Fix: src/webview/runtime/entry/entryRuntime.ts narrowed() → trendPanel.ts → summaryHost.ts `only`').toContainText(STR.trendNoteNarrowed.replace('{n}', '6'));
    await expect.poll(async () => (await seen(page)).lanes[0]?.range?.x[0], { message: 'the excluded recording is not drawn: the axis starts half a day before the next one' }).toBe(Date.UTC(2026, 2, 2, 0) / 1000);
    await expect(state, 'an update is still of the whole folder').toHaveText(STR.trendCurrent.replace('{n}', '6'));
    // A recording put into the folder while the trend is open: Update summary reads it.
    const added = path.join(folder, 'm_20260307_120000.wav');
    writeFileSync(added, wav(0.2));
    arrived.push(added);
    await update.click();
    await expect(state, 'Rule: an update reads the recordings added since the folder was opened (docs/own-data.md 5). Fix: src/extension/summaryHost.ts relist').toHaveText(STR.trendCurrent.replace('{n}', '7'), { timeout: 60_000 });
    await showView(page, 'table');
    await summary.stop();
    expect(await stopFigures(), 'the backend refused no request').toEqual([]);
});

test('a folder whose names hold no time: Trend says so as it opens, before any recording is read, and Update summary stays (#1557)', async ({ page }) => {
    await openStaticPage(page, 'window.__pythonStarting = true;');
    await page.locator('#empty-state [data-sample-set="inspect"]').click();
    // (The set's tour arranges the list as it starts: gone on before it, the rows stand grouped.)
    await expect(page.locator('#sample-note')).toBeVisible();
    await showView(page, 'trend');
    await expect(page.locator('[data-trend-empty]'), 'Rule: what the names lack is said before anything is read. Fix: showEmpty() in src/webview/runtime/trend/trendPanel.ts')
        .toHaveText(`${STR.trendFewTimed.replace('{named}', '0').replace('{all}', '12')} ${STR.trendFewStill}`);
    await expect(page.locator('[data-action="trend-update"]')).toBeVisible();
    // The names counted are of the recordings the trend draws, also while the table lists those taken out of it.
    await showView(page, 'table');
    await page.locator('.entry-row').first().hover();
    await page.locator('.entry-row').first().locator('[data-action="entry-row-exclude"]').click();
    await page.locator('[data-action="entry-view-excluded"]').click();
    await expect(page.locator('.entry-row')).toHaveCount(1);
    await showView(page, 'trend');
    await expect(page.locator('[data-trend-empty]'), 'Rule: the names counted are of the recordings the trend draws. Fix: trendFiles in src/webview/runtime/entry/entryRuntime.ts')
        .toHaveText(`${STR.trendFewTimed.replace('{named}', '0').replace('{all}', '11')} ${STR.trendFewStill}`);
});
