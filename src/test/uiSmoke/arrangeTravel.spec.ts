import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, settled, test, type Page } from './canvasAudit';
import { buildUiSmokeRowFiguresHtml } from './buildHtml';
import { backendRequired, openEntry, pickCsv, type ScannedFile } from './entryHelpers';
import { setCondition } from './viewSwitch';
import { bridgeComparison, bridgeTiles, RealBackend } from './realBackend';
import { getStrings } from '../../shared/i18n/strings';
import type { TravelState } from '../../webview/runtime/arrange/arrangeTravel';

/**
 * The way between the arrangements (runtime/arrange/arrangeTravel.ts) with real pointer drags on the switch at the top and the REAL
 * backend's pictures: the recordings go with the hand, stand half-way when it stands, settle on the stop it is let go
 * at, and give way to that arrangement's own figures only once those are drawn.
 */
const STR = getStrings('en');
const RATE = 8000;
const COUNT = 12;
const RULE = 'Rule: dragging the switch\'s plate moves every recording between its places in the two arrangements, in every frame; let go it settles on the nearest stop, and only that one is opened (docs/display-rules.md R10).';
const FIX = 'Fix: src/webview/runtime/arrange/arrangeTravel.ts';
let folder = '';
let backend: RealBackend | undefined;
let backendError = '';
const NAMES = Array.from({ length: COUNT }, (_, index) => `fan_${String(index + 1).padStart(2, '0')}.wav`);

function wav(amplitude: number, hz: number): Buffer {
    const data = Buffer.alloc(RATE * 2);
    for (let index = 0; index < RATE; index++) data.writeInt16LE(Math.round(amplitude * 32767 * Math.sin(2 * Math.PI * hz * index / RATE)), index * 2);
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
    head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}
/** One second of two channels, a tone in each. */
function stereo(first: number, second: number): Buffer {
    const sound = wav(0.3, first), other = wav(0.3, second), data = Buffer.alloc((sound.length - 44) * 2);
    for (let index = 0; index < RATE; index++) { sound.copy(data, index * 4, 44 + index * 2, 46 + index * 2); other.copy(data, index * 4 + 2, 44 + index * 2, 46 + index * 2); }
    const head = Buffer.from(sound.subarray(0, 44));
    head.writeUInt32LE(36 + data.length, 4); head.writeUInt16LE(2, 22); head.writeUInt32LE(RATE * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}
test.beforeAll(() => {
    folder = mkdtempSync(path.join(os.tmpdir(), 'awa-travel-'));
    NAMES.forEach((name, index) => writeFileSync(path.join(folder, name), wav(0.04 * (index + 1), 300 + 200 * index)));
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

const state = (page: Page): Promise<TravelState | null> => page.evaluate(() => (document.querySelector('canvas.arrange-travel') as unknown as { __arrangeTravel?: () => TravelState } | null)?.__arrangeTravel?.() ?? null);
const layer = (page: Page) => page.locator('canvas.arrange-travel');
/** The sheets have given way: each stays over its own figure until that is drawn, for up to WAIT_MS (15 s) on a slow machine. */
const gaveWay = (page: Page, message = `${RULE} The layer goes once the arrangement's own figures show. ${FIX} giveWay`): Promise<void> => expect(layer(page), message).toHaveCount(0, { timeout: 20_000 });
const stopOf = (page: Page, name: string) => page.locator(`#arrange-switch [data-stop="${name}"]`);
const onStop = (page: Page, name: string): Promise<void> => expect(page.locator('#arrange-switch'), `${RULE} ${FIX}`).toHaveAttribute('data-stop', name);
const asked = (page: Page): Promise<string[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string }> }).__uiSmokePostedMessages.filter(message => message.type !== 'comparison-panel-test-snapshot').map(message => JSON.stringify(message).slice(0, 200)));
/** The pointer's place for a position on the switch. */
async function scale(page: Page): Promise<(at: number) => { x: number; y: number }> {
    const { centres, y } = await page.evaluate(() => ({
        centres: [...document.querySelectorAll('#arrange-switch [data-stop]')].map(item => { const box = item.getBoundingClientRect(); return box.left + box.width / 2; }),
        y: document.querySelector('#arrange-switch [role="radiogroup"]')!.getBoundingClientRect().top + 16,
    }));
    return at => { const first = Math.min(4, Math.floor(at)); return { x: centres[first] + (centres[first + 1] - centres[first]) * (at - first), y }; };
}
const moveTo = async (page: Page, to: { x: number; y: number }, steps = 4): Promise<void> => page.mouse.move(to.x, to.y, { steps });
/** The recordings' pictures as the tile view has them on the page. */
const tilePictures = (page: Page): Promise<Record<string, { left: number; top: number; width: number; height: number }>> => page.evaluate(() => {
    type Inspected = HTMLCanvasElement & { __figureInspect?: () => { waiting: boolean; lanes: Array<{ image?: unknown; frame: { left: number; top: number; width: number; height: number } }> } };
    return Object.fromEntries([...document.querySelectorAll<HTMLElement>('.entry-screen.is-max .entry-tile[data-key]')].flatMap(tile => {
        const canvas = tile.querySelector<Inspected>('canvas[data-figure]'), figure = canvas?.__figureInspect?.(), lane = figure?.lanes.find(item => item.image);
        if (!canvas || !lane || figure?.waiting) return [];
        const own = canvas.getBoundingClientRect();
        return [[tile.dataset.key!, { left: own.left + lane.frame.left, top: own.top + lane.frame.top, width: lane.frame.width, height: lane.frame.height }]];
    }));
});

/** The folder open with a value for each recording, on the tiles, every one drawn. */
async function openTiles(page: Page, recipe: Record<string, unknown> = {}): Promise<{ files: string[]; done: () => Promise<void> }> {
    await page.setViewportSize({ width: 1280, height: 900 });
    const files: ScannedFile[] = NAMES.map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en', ...(recipe.output ? { recipe } : {}) });
    const stopFigures = await bridgeComparison(page, backend!, recipe);
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession });
    await pickCsv(page, 'scores.csv', `filename,score\n${NAMES.map((name, index) => `${name},${(index + 1) / 13}`).join('\n')}\n`);
    await stopOf(page, 'tiles').click();
    await expect.poll(async () => Object.keys(await tilePictures(page)).length, { timeout: 120_000, message: 'every tile drew its picture' }).toBe(COUNT);
    await gaveWay(page);
    return { files: files.map(file => file.filePath), done: async () => { await tiles.stop(); expect(await stopFigures(), 'the backend refused no request').toEqual([]); } };
}

test('the recordings go with the switch\'s plate through the arrangements, stand half-way while the hand stands, ask for nothing on the way, and settle on the stop it is let go at', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    page.setDefaultTimeout(20_000);
    const { files, done } = await openTiles(page);
    // Two of them have roles: they go all the way to Compare; the others go to their places in the list docked beside the tracks.
    await page.locator('.entry-tile').nth(0).locator('[data-tile-caption]').click();
    await page.keyboard.press('0');
    await page.locator('.entry-tile').nth(5).locator('[data-tile-caption]').click();
    await page.keyboard.press('1');
    const at = await scale(page), before = await tilePictures(page);
    // (On the switch before the count: a tile the pointer crosses reads its value under it.)
    await moveTo(page, at(1));
    // (The roles given above draw the distribution beside the tiles anew and are saved: once that is asked, nothing more is.)
    let quiet = -1;
    await expect.poll(async () => { const count = (await asked(page)).length, same = count === quiet; quiet = count; return same; }, { intervals: [1500] }).toBe(true);

    await page.mouse.down();
    // A little off the stop: every recording a little off its tile, none gone, the arrangement still the tiles.
    await moveTo(page, at(0.9));
    await expect.poll(async () => (await state(page))?.position ?? 0).toBeCloseTo(0.9, 1);
    let now = (await state(page))!;
    expect(now.sheets.map(sheet => sheet.file).sort(), `${RULE} Every recording is drawn. ${FIX} draw`).toEqual([...files].sort());
    for (const sheet of now.sheets) {
        const own = before[sheet.file];
        expect(sheet.pictured, 'each carries its own picture').toBe(true);
        expect(Math.hypot(sheet.box.left - own.left, sheet.box.top - own.top), `${RULE} A tenth of a stop off, a recording is near its tile (${path.basename(sheet.file)})`).toBeLessThan(120);
        expect(sheet.box.width).toBeLessThan(own.width);
    }
    // Through them, both ways: at each position the sheets stand where the pointer is, and at no time are there none. (Not onto Trend: these names say no time, and it has a place for none.)
    const seen: Array<{ at: number; boxes: Record<string, { left: number; top: number }> }> = [];
    for (const position of [0.5, 0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 4, 1.5]) {
        await moveTo(page, at(position));
        await expect.poll(async () => Math.abs(((await state(page))?.position ?? 9) - position), { message: `${RULE} The position follows the pointer (${position}). ${FIX} drag` }).toBeLessThan(0.02);
        now = (await state(page))!;
        expect(now.sheets.length, `${RULE} No position without recordings (${position})`).toBeGreaterThan(0);
        expect(now.on, 'an arrangement passed over is not opened').toBe('tiles');
        seen.push({ at: position, boxes: Object.fromEntries(now.sheets.map(sheet => [sheet.file, sheet.box])) });
    }
    // The same position is the same picture, whichever way it was come to.
    for (const position of [0.5, 1.5, 4]) {
        const [first, second] = seen.filter(item => item.at === position);
        for (const [file, box] of Object.entries(first.boxes)) expect(Math.hypot(box.left - second.boxes[file].left, box.top - second.boxes[file].top), `the way back is the way there (${position})`).toBeLessThan(1);
    }
    // Half-way is half-way: the middle of the ways between the table and the tiles.
    const boxes = (position: number) => seen.find(item => item.at === position)!.boxes;
    for (const file of files) expect(Math.abs(boxes(0.5)[file].left - (boxes(0)[file].left + boxes(1)[file].left) / 2), `${RULE} (${path.basename(file)})`).toBeLessThan(1);

    // Held: the picture stands.
    await moveTo(page, at(0.5));
    await expect.poll(async () => (await state(page))?.position ?? 0).toBeCloseTo(0.5, 1);
    const held = (await state(page))!;
    await page.waitForTimeout(400);
    const later = (await state(page))!;
    expect(later.phase).toBe('hand');
    expect(later.sheets.map(sheet => sheet.box), `${RULE} Held half-way, it stands half-way.`).toEqual(held.sheets.map(sheet => sheet.box));
    expect((await asked(page)).slice(quiet), `Rule: a drag asks the backend for nothing: arrangements passed over are not opened. ${FIX} drag`).toEqual([]);
    await expect(page.locator('#arrange-switch [data-stop="tiles"]')).toHaveAttribute('aria-checked', 'true');

    // Let go nearest the table: it settles there, and only now the table is opened.
    await moveTo(page, at(0.2));
    await page.mouse.up();
    await onStop(page, 'table');
    await gaveWay(page);
    await expect(page.locator('#entry-screen')).toHaveAttribute('data-stop', 'table');
    const plate = await page.evaluate(() => { const box = document.querySelector('[data-arrange-plate]')!.getBoundingClientRect(); return box.left + box.width / 2; });
    expect(Math.abs(plate - at(0).x), 'the plate lies on its stop').toBeLessThanOrEqual(1.5);
    await done();
});

test('from the press on a stop to its own figures there is no frame without the recordings, and they arrive on their places; a press on the way reaches the view', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    page.setDefaultTimeout(20_000);
    const { done } = await openTiles(page);
    await stopOf(page, 'table').click();
    await gaveWay(page);
    await expect(page.locator('#entry-screen')).toHaveAttribute('data-stop', 'table');

    // Every frame from the press on: the layer's sheets, or the tiles drawn in their places.
    await page.evaluate(() => {
        type Frame = { moving: boolean; sheets: number; position: number | null; bare: number; steps: number };
        const frames: Frame[] = [];
        (window as unknown as { __frames: Frame[] }).__frames = frames;
        type Inspected = HTMLCanvasElement & { __figureInspect?: () => { waiting: boolean; lanes: Array<{ image?: unknown }> } };
        const look = (): void => {
            const now = (document.querySelector('canvas.arrange-travel') as unknown as { __arrangeTravel?: () => TravelState } | null)?.__arrangeTravel?.();
            const covered = new Set(now?.sheets.filter(sheet => sheet.alpha > 0.02).map(sheet => sheet.file));
            const tiles = [...document.querySelectorAll<HTMLElement>('.entry-screen.is-max.is-tiles .entry-tile[data-key]')];
            const bare = tiles.filter(tile => { const figure = tile.querySelector<Inspected>('canvas[data-figure]')?.__figureInspect?.(); return !covered.has(tile.dataset.key!) && !(figure && !figure.waiting && figure.lanes.some(lane => lane.image)); }).length;
            frames.push({ moving: !!now, sheets: covered.size, position: now?.position ?? null, bare, steps: now?.offStep ?? 0 });
            requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
    });
    await stopOf(page, 'tiles').click();
    await expect.poll(async () => (await state(page))?.position ?? 0, { message: `${RULE} A stop pressed is travelled to. ${FIX} go`, intervals: [10] }).toBeGreaterThan(0);
    await onStop(page, 'tiles');
    await expect.poll(async () => Object.keys(await tilePictures(page)).length, { timeout: 60_000 }).toBe(COUNT);
    await gaveWay(page);
    const frames = await page.evaluate(() => (window as unknown as { __frames: Array<{ moving: boolean; sheets: number; position: number | null; bare: number; steps: number }> }).__frames);
    const moving = frames.filter(frame => frame.moving);
    expect(moving.length, 'the way was seen in more than a few frames').toBeGreaterThan(8);
    expect(moving.filter(frame => (frame.position ?? 1) < 0.999 && frame.sheets < COUNT), `${RULE} No frame on the way without every recording. ${FIX} draw`).toEqual([]);
    expect(frames.filter(frame => frame.bare > 0), `Rule: a tile whose own picture is not drawn yet is never seen without the recording's sheet over it: nothing goes blank. ${FIX} giveWay, ownDrawn`).toEqual([]);
    const positions = moving.map(frame => frame.position ?? 1);
    expect(positions.every((position, index) => !index || position >= positions[index - 1] - 1e-6), 'one way, without a turn back').toBe(true);

    // A far stop is gone to through the ones between, and a second press on the way turns the motion.
    await stopOf(page, 'table').click();
    await onStop(page, 'table');
    await gaveWay(page);
    await stopOf(page, 'distribution').click();
    await expect.poll(async () => (await state(page))?.position ?? 0, { intervals: [5] }).toBeGreaterThan(0.4);
    await stopOf(page, 'table').click();
    await onStop(page, 'table');
    await gaveWay(page);
    await stopOf(page, 'tiles').click();
    await onStop(page, 'tiles');
    await gaveWay(page);

    // Away from an arrangement that shows the recordings as something else (dots): they come up as it fades, with no empty page between.
    await stopOf(page, 'distribution').click();
    await gaveWay(page);
    await onStop(page, 'distribution');
    await page.evaluate(() => {
        const least: number[] = [];
        (window as unknown as { __least: number[] }).__least = least;
        const look = (): void => {
            const now = (document.querySelector('canvas.arrange-travel') as unknown as { __arrangeTravel?: () => TravelState } | null)?.__arrangeTravel?.();
            if (now) least.push(Math.max(now.under, ...now.sheets.map(sheet => sheet.alpha)));
            requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
    });
    await stopOf(page, 'tiles').click();
    await onStop(page, 'tiles');
    await gaveWay(page);
    const least = await page.evaluate(() => (window as unknown as { __least: number[] }).__least);
    expect(least.length).toBeGreaterThan(5);
    expect(Math.min(...least), `Rule: no empty page on the way away from the dots. ${FIX} draw (near)`).toBeGreaterThan(0.45);

    // A press on the way is not lost: the motion ends and the press does what it was for in the view gone to.
    await page.keyboard.press('[');
    await expect.poll(async () => (await state(page))?.on ?? '', { message: 'the table is opened on the way to it', intervals: [5] }).toBe('table');
    const row = page.locator('tr.entry-row').nth(4), file = await row.getAttribute('data-file-path');
    await row.locator('.entry-nm').click();
    await expect(page.locator('tr.entry-row.is-focused'), `Rule: a press during the motion ends it and reaches the view. ${FIX} interrupt`).toHaveAttribute('data-file-path', file!);
    expect((await state(page))?.phase ?? 'arrive', 'the motion is over').toBe('arrive');
    await gaveWay(page);
    // A key as well: Enter on the way to the tiles opens the comparison of the slots, or says that there is none; the motion is over.
    await page.keyboard.press(']');
    await expect.poll(async () => (await state(page))?.on ?? '', { intervals: [5] }).toBe('tiles');
    await page.keyboard.press('ArrowRight');
    expect((await state(page))?.phase ?? 'arrive', `Rule: a key during the motion ends it. ${FIX} keys`).toBe('arrive');
    await gaveWay(page);
    await done();
});

test('Enter into Compare and Esc back travel as a press on the switch does; the tiles keep their scroll and the chosen recording through a drag', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    page.setDefaultTimeout(20_000);
    const { files, done } = await openTiles(page);
    await stopOf(page, 'table').click();
    await gaveWay(page);
    await page.locator('tr.entry-row').nth(1).locator('.entry-nm').click();
    await page.keyboard.press('0');
    await page.locator('tr.entry-row').nth(3).locator('.entry-nm').click();
    await page.keyboard.press('1');
    const chosen = await page.locator('tr.entry-row.is-focused').getAttribute('data-file-path');
    await page.keyboard.press('Enter');
    await expect.poll(async () => { const now = await state(page); return now ? now.position : 0; }, { message: `Rule: Enter travels to Compare as the switch does. ${FIX} remember, noticed`, intervals: [5] }).toBeGreaterThan(0.05);
    await onStop(page, 'compare');
    await expect.poll(async () => (await state(page))?.sheets.length ?? 2, { intervals: [10] }).toBeLessThanOrEqual(2);
    await expect(layer(page)).toHaveCount(0, { timeout: 60_000 });
    await page.keyboard.press('Escape');
    await expect.poll(async () => { const now = await state(page); return now ? now.position : 9; }, { message: `Rule: Esc travels back. ${FIX} noticed`, intervals: [5] }).toBeLessThan(3.9);
    await onStop(page, 'table');
    await gaveWay(page);
    await expect(page.locator('tr.entry-row.is-focused')).toHaveAttribute('data-file-path', chosen!);

    await stopOf(page, 'tiles').click();
    await expect(layer(page)).toHaveCount(0, { timeout: 60_000 });
    const box = page.locator('[data-entry-tiles]');
    const scrolled = await box.evaluate(element => { element.scrollTop = 60; return element.scrollTop; });
    await settled(page);
    const at = await scale(page);
    await moveTo(page, at(1));
    await page.mouse.down();
    await moveTo(page, at(1.8));
    await expect.poll(async () => (await state(page))?.position ?? 0).toBeGreaterThan(1.75);
    const now = (await state(page))!;
    expect(now.sheets.at(-1)?.file, `Rule: the recording chosen lies on top. ${FIX} draw`).toBe(chosen);
    expect(files).toContain(now.sheets[0].file);
    await moveTo(page, at(1.1));
    await page.mouse.up();
    await onStop(page, 'tiles');
    await gaveWay(page);
    expect(await box.evaluate(element => element.scrollTop), 'the scroll is as it was').toBe(scrolled);
    await done();
});

test('beside the tracks what is no track goes to its place in the docked list, no part of the way is empty, and the two compared end as the picture of both; the row of conditions changes half-way', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    page.setDefaultTimeout(20_000);
    const { files, done } = await openTiles(page, JSON.parse(readFileSync(path.join(__dirname, '..', '..', '..', 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8')) as Record<string, unknown>);
    await page.locator(`.entry-tile[data-key^="${files[0]}"]`).locator('[data-tile-caption]').click();
    await page.keyboard.press('0');
    await page.locator(`.entry-tile[data-key^="${files[5]}"]`).locator('[data-tile-caption]').click();
    await page.keyboard.press('1');
    // To Compare once, so that its picture of both has been drawn; and back.
    await page.keyboard.press('Enter');
    await onStop(page, 'compare');
    // (The host's answer: the two are tracks.)
    await page.evaluate(shown => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: shown.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 8000, durationSeconds: 1, channelCount: 1, sampleCount: 8000,
        channels: [{ label: 'L', peakAbsolute: 0.1, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.1 } }],
    })) } })), [files[0], files[5]]);
    await expect(page.locator('.track-stage-stack'), 'the two are laid over one another on arrival, with no press').toHaveAttribute('data-stack', 'drawn', { timeout: 60_000 });
    await expect(layer(page)).toHaveCount(0, { timeout: 60_000 });
    const both = (await page.locator('[data-stage-stack-figure] canvas[data-figure]').boundingBox())!;
    await stopOf(page, 'tiles').click();
    await onStop(page, 'tiles');
    await expect(layer(page)).toHaveCount(0, { timeout: 60_000 });

    const at = await scale(page), roles = [files[0], files[5]];
    await moveTo(page, at(1));
    let quiet = -1;
    await expect.poll(async () => { const count = (await asked(page)).length, same = count === quiet; quiet = count; return same; }, { intervals: [1500] }).toBe(true);
    await page.mouse.down();
    const go = async (position: number): Promise<TravelState> => {
        await moveTo(page, at(position));
        await expect.poll(async () => Math.abs(((await state(page))?.position ?? 9) - position)).toBeLessThan(0.02);
        return (await state(page))!;
    };
    const why = `Rule: the list docked beside the tracks is part of the arrangement: what is listed there travels to its row or tile in it (docs/display-rules.md R10). ${FIX}, arrangeGeometry.ts dock`;
    for (const position of [2.25, 2.5, 2.75, 3]) {
        const now = await go(position), listed = now.sheets.filter(sheet => !roles.includes(sheet.file) && !sheet.file.includes('\u0000'));
        // (Its tiles stand one under another there: the last ones are out of its view, and go out over its foot.)
        expect(listed.length, `${why} (${position})`).toBeGreaterThanOrEqual(2);
        expect(listed.every(sheet => sheet.alpha > 0.9), `${why} None fades on the way (${position}).`).toBe(true);
    }
    const there = (await go(3)).sheets.filter(sheet => !roles.includes(sheet.file));
    expect(there.every(sheet => sheet.box.left + sheet.box.width < 1280 * 0.6), `${why} They stand in the list at the left.`).toBe(true);
    // On the way to Compare the two come together, and end as the one picture of both, on its own place.
    const last = await go(4), pair = last.sheets.filter(sheet => sheet.alpha > 0.02 && sheet.box.width > 300);
    expect(pair.length, `Rule: the two compared end as the picture of both (docs/display-rules.md R10). ${FIX} turnedInto`).toBeGreaterThan(0);
    for (const sheet of pair) {
        expect(Math.abs(sheet.box.top - both.y)).toBeLessThan(60);
        expect(sheet.box.top + sheet.box.height).toBeLessThanOrEqual(both.y + both.height + 2);
    }
    expect((await asked(page)).slice(quiet), 'a drag asks for nothing').toEqual([]);
    // The folder's row of conditions is the nearer arrangement's from half-way on, at the height it had.
    const row = page.locator('[data-entry-conds]'), high = (await row.boundingBox())!.height;
    const words = (): Promise<string[]> => page.locator('[data-entry-cond-items] > [data-cond]').evaluateAll(items => items.filter(item => item.getClientRects().length > 0).map(item => (item as HTMLElement).dataset.cond ?? ''));
    await go(0.6);
    await expect.poll(words).toContain('tile-size');
    await go(0.4);
    await expect.poll(words, { message: 'Rule: the conditions are the nearer arrangement\'s (docs/display-rules.md R10). Fix: conditionRow.ts preview' }).not.toContain('tile-size');
    expect((await row.boundingBox())!.height, 'nothing under the row moves').toBe(high);
    await expect(page.locator('#entry-screen'), 'the arrangement itself is not opened').toHaveAttribute('data-stop', 'tiles');
    await go(0.95);
    await expect.poll(words).toContain('tile-size');
    await page.mouse.up();
    await onStop(page, 'tiles');
    await gaveWay(page);
    await done();
});

test('with the page at rest the recordings have their pictures before they are seen as tiles, and none is a blank sheet on its way', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(180_000);
    page.setDefaultTimeout(20_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const files: ScannedFile[] = NAMES.map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en', docked: true });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession });
    const rule = 'Rule: at rest the first recordings\' small pictures are read ahead, one at a time (docs/display-rules.md R1). Fix: src/webview/runtime/compare/aheadPictures.ts';
    // (Beside the tracks the table shows no pictures: nothing on screen asks for them.)
    await expect.poll(() => tiles.asked.length, { timeout: 60_000, message: rule }).toBe(COUNT);
    expect(new Set(tiles.asked).size, 'each once').toBe(COUNT);
    expect(tiles.asked.slice(0, 3).map(file => path.basename(file)), 'from the top of the table').toEqual(NAMES.slice(0, 3));
    await settled(page);
    const at = await scale(page);
    await moveTo(page, at(3));
    await page.mouse.down();
    await moveTo(page, at(2.4));
    await expect.poll(async () => (await state(page))?.sheets.length ?? 0).toBeGreaterThanOrEqual(COUNT);
    await expect.poll(async () => (await state(page))?.sheets.filter(sheet => !sheet.pictured).map(sheet => path.basename(sheet.file)), { message: rule }).toEqual([]);
    await page.mouse.up();
    await expect(layer(page)).toHaveCount(0, { timeout: 30_000 });
    await tiles.stop();
    expect(await stopFigures(), 'the backend refused no request').toEqual([]);
});

/** The switch's plate held at `position`: the sheets drawn there, by recording. */
async function heldAt(page: Page, position: number): Promise<Map<string, TravelState['sheets'][number]>> {
    const at = await scale(page);
    await moveTo(page, at(position));
    await expect.poll(async () => Math.abs(((await state(page))?.position ?? 9) - position)).toBeLessThan(0.02);
    return new Map((await state(page))!.sheets.map(sheet => [sheet.file, sheet] as const));
}

test('sorted anew among the tiles, the recordings go to the rows the table has now, not to the ones it had when last seen', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    page.setDefaultTimeout(20_000);
    const { files, done } = await openTiles(page);
    await stopOf(page, 'table').click();
    await gaveWay(page);
    await stopOf(page, 'tiles').click();
    await onStop(page, 'tiles');
    await gaveWay(page);
    await setCondition(page, 'entry-sort', 'name:down');
    await moveTo(page, (await scale(page))(1));
    await page.mouse.down();
    const held = await heldAt(page, 0);
    await page.mouse.up();
    await onStop(page, 'table');
    await gaveWay(page);
    const rows = await page.locator('tr.entry-row[data-file-path]').evaluateAll(items => items.map(item => [(item as HTMLElement).dataset.filePath ?? '', item.getBoundingClientRect().top] as const));
    expect(rows[0][0], 'the table is sorted the other way').toBe(files.at(-1));
    for (const [file, top] of rows) expect(Math.abs((held.get(file)?.box.top ?? NaN) - top), `${RULE} ${path.basename(file)} lies on its own row. Fix: arrangeGeometry.ts expected`).toBeLessThanOrEqual(4);
    await done();
});

test('with another column of values the recordings go to their places on that column\'s own axis, also where the old axis holds the new values', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    page.setDefaultTimeout(20_000);
    const { files, done } = await openTiles(page);
    await pickCsv(page, 'two.csv', `filename,score,close\n${NAMES.map((name, index) => `${name},${(index + 1) / 13},${0.45 + index / 1000}`).join('\n')}\n`);
    await setCondition(page, 'entry-value', 'csv:score');
    await stopOf(page, 'distribution').click();
    await onStop(page, 'distribution');
    await gaveWay(page);
    await stopOf(page, 'tiles').click();
    await onStop(page, 'tiles');
    await gaveWay(page);
    await setCondition(page, 'entry-value', 'csv:close');
    await moveTo(page, (await scale(page))(1));
    await page.mouse.down();
    const held = await heldAt(page, 2);
    const middles = files.map(file => { const box = held.get(file)!.box; return box.left + box.width / 2; });
    expect(Math.max(...middles) - Math.min(...middles), `${RULE} On the axis of the column on show the recordings are spread out. Fix: arrangeGeometry.ts expected`).toBeGreaterThan(600);
    await page.mouse.up();
    await onStop(page, 'distribution');
    await gaveWay(page);
    await done();
});

test('a recording listed as its second channel never travels as its first one\'s picture', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    page.setDefaultTimeout(20_000);
    await page.setViewportSize({ width: 1280, height: 900 });
    const sounds = ['left.wav', 'right.wav'].map((name, index) => { const file = path.join(folder, name); writeFileSync(file, stereo(300 + 100 * index, 3000)); return file; });
    await openEntry(page, sounds.map(filePath => ({ filePath, result: { ok: true, input: { channels: [{}, {}], durationS: 1, fs: RATE } } })), { language: 'en' });
    const stopFigures = await bridgeComparison(page, backend!, {});
    const tiles = bridgeTiles(page, backend!, { files: sounds, notListed: STR.fileNotInSession, held: (_file, channel) => channel === 1 });
    await expect(page.locator('.entry-thumb.is-drawn'), 'the first channels have their small pictures').toHaveCount(2, { timeout: 60_000 });
    // (At rest the pictures in view are kept.)
    await page.waitForTimeout(600);
    await page.locator('th[data-column="ch"] [data-action="entry-fhead"]').click();
    await page.locator('[data-entry-fvalue="1"]').uncheck();
    await page.locator('[data-action="entry-fok"]').click();
    await expect(page.locator('tr.entry-row')).toHaveCount(2);
    await moveTo(page, (await scale(page))(0));
    await expect(page.locator('.entry-thumb.is-drawn'), 'channel 2 has no picture yet').toHaveCount(0);
    await page.mouse.down();
    const held = await heldAt(page, 0.9);
    expect([...held.keys()].sort()).toEqual([...sounds].sort());
    expect([...held.values()].map(sheet => sheet.pictured), `Rule: a sheet is a copy of its own row's picture, blank until that is drawn (docs/display-rules.md R10). ${FIX} keptOf`).toEqual([false, false]);
    await page.mouse.up();
    tiles.release();
    await onStop(page, 'tiles');
    await gaveWay(page);
    await tiles.stop();
    expect(await stopFigures(), 'the backend refused no request').toEqual([]);
});

test('with reduced motion asked of the system nothing travels: the plate goes with the hand, and the stop it is let go at is there at once', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(120_000);
    page.setDefaultTimeout(20_000);
    const { done } = await openTiles(page);
    // A stop on its way as the way stops being drawn is given up for the one pressed after it.
    await stopOf(page, 'table').evaluate(button => (button as HTMLElement).click());
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await stopOf(page, 'distribution').evaluate(button => (button as HTMLElement).click());
    await page.waitForTimeout(600);
    await expect(page.locator('#entry-screen'), `Rule: the stop pressed last is the one that opens. ${FIX} go`).toHaveAttribute('data-stop', 'distribution');
    await stopOf(page, 'tiles').click();
    await onStop(page, 'tiles');
    await page.evaluate(() => {
        (window as unknown as { __layers: number }).__layers = 0;
        new MutationObserver(records => { for (const record of records) for (const node of record.addedNodes) if (node instanceof HTMLElement && node.classList.contains('arrange-travel')) (window as unknown as { __layers: number }).__layers += 1; }).observe(document.body, { childList: true });
    });
    const at = await scale(page);
    await moveTo(page, at(1));
    await page.mouse.down();
    await moveTo(page, at(0.4));
    const plate = await page.evaluate(() => { const box = document.querySelector('[data-arrange-plate]')!.getBoundingClientRect(); return box.left + box.width / 2; });
    expect(Math.abs(plate - at(0.4).x), 'the switch still works: its plate is where the hand is').toBeLessThanOrEqual(2);
    await page.mouse.up();
    await onStop(page, 'table');
    await expect(page.locator('#entry-screen')).toHaveAttribute('data-stop', 'table');
    await stopOf(page, 'distribution').click();
    await onStop(page, 'distribution');
    expect(await page.evaluate(() => (window as unknown as { __layers: number }).__layers), `Rule: no motion under prefers-reduced-motion. ${FIX} drawable`).toBe(0);
    await done();
});

test('a track\'s picture is found where the way looks for it: its row says its recording and its Figure says its spectrogram lane', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    await page.setViewportSize({ width: 1280, height: 900 });
    const sound = path.join(folder, NAMES[0]);
    await page.setContent(buildUiSmokeRowFiguresHtml(sound, { sampleRateHz: RATE, durationSeconds: 1, autoStft: false }), { waitUntil: 'domcontentloaded' });
    const stop = await bridgeComparison(page, backend!, {}, true);
    const found = (): Promise<{ file: string; image: boolean } | null> => page.evaluate(() => {
        type Inspected = HTMLCanvasElement & { __figureInspect?: () => { waiting: boolean; lanes: Array<{ image?: unknown; range: unknown; frame: { width: number; height: number } }> } };
        const row = document.querySelector<HTMLElement>('.track-row[data-file-path]');
        const seen = row?.querySelector<Inspected>('canvas[data-figure]')?.__figureInspect?.();
        return row ? { file: row.dataset.filePath ?? '', image: !!seen && seen.lanes.some(lane => !!lane.image && !!lane.range && lane.frame.width > 10 && lane.frame.height > 10) } : null;
    });
    await expect.poll(found, { timeout: 60_000, message: 'Rule: the way between arrangements finds a track\'s picture in .track-row[data-file-path] canvas[data-figure], as the lane of its Figure that is an image. Fix: arrangeTravel.ts holdersOf and arrangeGeometry.ts read if the Tracks rows are written otherwise' }).toEqual({ file: sound, image: true });
    expect(await stop(), 'the backend refused no request').toEqual([]);
});
