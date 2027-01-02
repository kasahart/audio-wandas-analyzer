import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, settled, test, type Page } from './canvasAudit';
import { backendError, openAlone, ready, withRecordings } from './distributionAlone';
import { roleCell } from './entryHelpers';
import { showView } from './viewSwitch';

/**
 * The small window over the comparison's spectrum (runtime/compare/focusWindow.ts, docs/display-rules.md R6) through the real
 * backend: the spectrogram of the recording whose line the pointer rests on, of the base group's recordings and of the compared
 * one; a click keeps it through the lines crossed on the way to it, and plays; Esc and ✕ close it; the figure under it never moves.
 */
const RULE = 'Rule: a small window shows the spectrogram of the recording whose line is touched, and the comparison under it stays where it is (docs/display-rules.md R6).';
const FIX = 'Fix: src/webview/runtime/compare/focusWindow.ts';
withRecordings();

interface Focus { path: string; pinned: boolean; aside: boolean; drawn: boolean; lineShown: boolean }
const focus = (page: Page): Promise<Focus | null> => page.evaluate(() => {
    const box = document.querySelector<HTMLElement>('.stage-focus');
    if (!box || box.hidden) return null;
    const canvas = box.querySelector<HTMLCanvasElement & { __figureInspect: () => { waiting: boolean; pictureId: string | null } }>('canvas[data-figure]'), now = canvas?.__figureInspect();
    return { path: (box.dataset.path ?? '').split('/').at(-1) ?? '', pinned: box.classList.contains('is-pinned'), aside: box.classList.contains('is-aside'), drawn: !!now && !now.waiting && now.pictureId !== null, lineShown: !box.querySelector<HTMLElement>('.stage-focus-read')!.hidden };
});
interface Frame { left: number; top: number; width: number; height: number }
const frame = (page: Page): Promise<Frame | null> => page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement & { __figureInspect: () => { waiting: boolean; lanes: Array<{ frame: Frame }> } }>('[data-stage-figure] > canvas[data-figure]'), now = canvas?.__figureInspect();
    if (!canvas || !now || now.waiting || !now.lanes.length) return null;
    const own = canvas.getBoundingClientRect(), { left, top, width, height } = now.lanes[0].frame;
    return { left: own.left + left, top: own.top + top, width, height };
});
const sounds = (page: Page): Promise<string> => page.evaluate(() => document.querySelector('[data-entry-rows] [data-action="entry-row-play"].is-playing, [data-entry-rows] [data-action="entry-row-play"][aria-pressed="true"]')?.closest<HTMLElement>('tr')?.dataset.filePath?.split('/').at(-1) ?? '');

/** The host's answer: the recordings that are tracks. */
async function added(page: Page, ...files: string[]): Promise<void> {
    await page.evaluate(paths => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(([filePath, audioSource]) => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource, sampleRateHz: 8000, durationSeconds: 1, channelCount: 1, sampleCount: 8000,
        channels: [{ label: 'L', peakAbsolute: 0.1, fullScale: true, waveform: { min: [-0.1, -0.1], max: [0.1, 0.1], minT: [0.1, 0.6], maxT: [0.2, 0.7], absolutePeak: 0.1 } }],
    })) } })), files.map(file => [file, `data:audio/wav;base64,${readFileSync(file).toString('base64')}`]));
}
/** Six recordings: the first compared (a track), the others the base group, each with its own line. */
async function open(page: Page): Promise<{ files: string[]; done: () => Promise<void> }> {
    const recipe = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as Record<string, unknown>;
    const { files, done } = await openAlone(page, 6, { recipe });
    await showView(page, 'table');
    await page.locator(`[data-entry-rows] tr[data-file-path="${files[0]}"] .entry-name, [data-entry-rows] tr[data-file-path="${files[0]}"] td`).first().click();
    await page.keyboard.press('1');
    await added(page, files[0]);
    await expect(page.locator('.track-row')).toHaveCount(1);
    await showView(page, 'compare');
    await expect.poll(() => frame(page), { timeout: 30_000, message: 'the comparison is drawn' }).not.toBeNull();
    const lines = page.locator('[data-action="stage-spread"][data-spread="lines"]');
    if (await lines.isVisible()) await lines.click();
    await expect(page.locator('.track-stage')).toHaveAttribute('data-pending', '', { timeout: 30_000 });
    await settled(page);
    return { files, done };
}
/** Goes down the plot at `across` (0–1) until the pointer resting there, come from outside the plot, brings a recording's window; where that is. */
async function rest(page: Page, across: number, other = ''): Promise<{ x: number; y: number; path: string }> {
    const box = (await frame(page))!;
    for (let step = 4; step < 58; step += 2) {
        const at = { x: box.left + box.width * across, y: box.top + box.height * step / 60 };
        await page.mouse.move(at.x, at.y);
        // (The comparison's readout names the recording read: the places where none is are gone past at once.)
        if (!await expect.poll(() => page.locator('.track-stage-words .plot-readout').innerText(), { timeout: 200, intervals: [40] }).toMatch(/fan_/u).then(() => true, () => false)) continue;
        await page.mouse.move(5, 5);
        await page.mouse.move(at.x, at.y);
        const now = await expect.poll(async () => (await focus(page))?.path ?? '', { timeout: 700, intervals: [50] }).not.toBe('').then(() => focus(page), () => null);
        if (now && now.path !== other) return { ...at, path: now.path };
    }
    throw new Error(`${RULE} ${FIX}: no recording's line brought the window`);
}

test('resting on a recording\'s line shows its spectrogram in a small window and another line replaces it; a click keeps it and plays the recording; Esc, ✕ and leaving the figure close it, and the comparison never moves', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(150_000);
    const { done } = await open(page);
    const before = await frame(page);
    expect(await focus(page)).toBeNull();
    const first = await rest(page, 0.3);
    await expect.poll(async () => { const now = await focus(page); return now && [now.path, now.pinned, now.drawn, now.lineShown].join(); }, { timeout: 30_000, message: `${RULE} ${FIX}` }).toBe(`${first.path},false,true,true`);
    expect(await frame(page), `${RULE} ${FIX}`).toEqual(before);
    const second = await rest(page, 0.6, first.path);
    expect(second.path).not.toBe(first.path);
    // Left: nothing stays over the lines.
    await page.mouse.move(5, 5);
    await expect.poll(() => focus(page)).toBeNull();
    // Kept with a click: it stays through the lines crossed, and its recording sounds (Touch plays is on).
    await page.mouse.move(second.x, second.y);
    await expect.poll(async () => (await focus(page))?.path).toBe(second.path);
    await page.mouse.click(second.x, second.y);
    await expect.poll(async () => { const now = await focus(page); return now && [now.path, now.pinned].join(); }, { message: `Rule: a click on the line keeps its recording's spectrogram open. ${FIX}` }).toBe(`${second.path},true`);
    await expect.poll(() => sounds(page), { message: 'Rule: with Touch plays on, a click on a recording\'s line plays it, a track or not (docs/display-rules.md R1). Fix: createLineHeard in src/webview/runtime/tracks/pressedPlay.ts' }).toBe(second.path);
    await page.mouse.move(first.x, first.y, { steps: 8 });
    await page.evaluate(() => new Promise(wait => { window.setTimeout(wait, 300); }));
    expect(await focus(page), `Rule: a kept window is of the recording clicked whatever line is crossed. ${FIX}`).toMatchObject({ path: second.path, pinned: true });
    expect(await frame(page)).toEqual(before);
    // One Esc closes the window alone.
    await page.keyboard.press('Escape');
    await expect.poll(() => focus(page)).toBeNull();
    await expect(page.locator('.track-stage')).toBeVisible();
    // ✕ does the same.
    await page.mouse.click(second.x, second.y);
    await expect.poll(async () => (await focus(page))?.pinned).toBe(true);
    await page.locator('[data-action="stage-focus-close"]').click();
    await expect.poll(async () => (await focus(page))?.pinned ?? false).toBe(false);
    // Not kept, it is never under the pointer: near it, it stands on the other side.
    const box = before!;
    await rest(page, 0.3);
    const own = (await page.locator('.stage-focus').boundingBox())!;
    if (own.x > box.left + box.width / 2) {
        await page.mouse.move(own.x + 20, own.y + 20);
        await expect.poll(async () => { const now = await page.locator('.stage-focus').boundingBox(); return !now || own.x + 20 > now.x + now.width || own.x + 20 < now.x; }, { message: `Rule: the window keeps out of the pointer's way. ${FIX}` }).toBe(true);
    }
    // In a narrow figure as well, and it stands still while the pointer does.
    await page.setViewportSize({ width: 860, height: 800 });
    await expect.poll(async () => { const now = await frame(page); return !!now && now.width < box.width; }).toBe(true);
    await rest(page, 0.3);
    const narrow = (await frame(page))!;
    for (const across of [0.35, 0.45, 0.5, 0.55, 0.65]) {
        const at = { x: narrow.left + narrow.width * across, y: narrow.top + 30 };
        const seen: string[] = [];
        for (const step of [0, 1, 0, 1]) {
            await page.mouse.move(at.x + step, at.y);
            const now = await page.locator('.stage-focus').boundingBox();
            seen.push(!now ? 'none' : at.x > now.x && at.x < now.x + now.width && at.y > now.y && at.y < now.y + now.height ? 'under' : String(Math.round(now.x)));
        }
        expect(seen, `Rule: the window keeps out of the pointer's way, and does not flicker. ${FIX} keepOff()`).not.toContain('under');
        expect(new Set(seen).size, `${across}: ${seen.join()}`).toBe(1);
    }
    await done();
});

test('a recording taken out of the comparison takes its kept window with it', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(150_000);
    const { files, done } = await open(page);
    await showView(page, 'table');
    const row = (at: number) => page.locator(`[data-entry-rows] tr[data-file-path="${files[at]}"]`);
    await row(5).locator('.entry-name').click();
    await page.keyboard.press('0');
    await roleCell(row(1), 1).click();
    await added(page, files[0], files[1]);
    await expect(page.locator('.track-row')).toHaveCount(2);
    await showView(page, 'compare');
    await expect.poll(() => frame(page), { timeout: 30_000 }).not.toBeNull();
    await settled(page);
    const wanted = files[1].split('/').at(-1)!, box = (await frame(page))!;
    // Down the plot until the readout names the recording.
    const readout = page.locator('.track-stage-words .plot-readout');
    let found: { x: number; y: number } | null = null;
    for (const across of [0.3, 0.6, 0.1, 0.8]) {
        for (let step = 2; step < 58 && !found; step += 2) {
            const at = { x: box.left + box.width * across, y: box.top + box.height * step / 60 };
            await page.mouse.move(at.x, at.y);
            if (await expect.poll(() => readout.innerText(), { timeout: 150, intervals: [40] }).toContain(wanted.replace('.wav', '')).then(() => true, () => false)) found = at;
        }
    }
    if (!found) throw new Error(`no line of ${wanted} was read: ${await page.locator('[data-stage-legend]').innerText()}`);
    await page.mouse.click(found.x, found.y);
    await expect.poll(async () => (await focus(page))?.pinned).toBe(true);
    await page.locator(`.track-row[data-file-path="${files[1]}"] [data-action="remove-track"]`).dispatchEvent('click');
    await expect(page.locator('.track-row')).toHaveCount(1);
    await settled(page);
    await expect.poll(() => focus(page), { message: 'Rule: the window is of a recording of the comparison (docs/display-rules.md R6). Fix: src/webview/runtime/compare/focusWindow.ts paint()' }).toBeNull();
    await done();
});

test('a kept window goes to the recording that sounds, however it was started in Compare, and can be moved to its other side (#1562)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(150_000);
    const rule = 'Rule: a kept window shows the recording that sounds, or no line of where it is (docs/display-rules.md R6). Fix: followSound / otherSounds in src/webview/runtime/compare/focusWindow.ts';
    const { files, done } = await open(page);
    await showView(page, 'table');
    const row = (at: number) => page.locator(`[data-entry-rows] tr[data-file-path="${files[at]}"]`), name = (at: number): string => files[at].split('/').at(-1)!;
    await row(5).locator('.entry-name').click();
    await page.keyboard.press('0');
    await roleCell(row(2), 2).click();
    await added(page, files[0], files[2], files[5]);
    await showView(page, 'compare');
    await expect.poll(() => frame(page), { timeout: 30_000 }).not.toBeNull();
    await settled(page);
    const first = await rest(page, 0.3);
    await page.mouse.click(first.x, first.y);
    await expect.poll(async () => (await focus(page))?.pinned).toBe(true);
    const chip = (slot: number) => page.locator('#bottom-controls [data-action="role-chip"]').nth(slot);
    const ways: Array<[string, () => Promise<void>, number]> = [
        ['role 2 in the bar', () => chip(2).click(), 2],
        ['role 0 in the bar', () => chip(0).click(), 5],
        ['▶ beside the line of 1', () => page.locator(`[data-action="compare-play"][data-path^="${files[0]}"]`).first().click(), 0],
        ['▶ in the list', () => page.locator(`#entry-screen tr[data-file-path="${files[2]}"] [data-action="entry-row-play"]`).first().click(), 2],
        ['the key 1, and Space for what sounds and for it', async () => { await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur()); for (const key of ['1', 'Space', 'Space']) await page.keyboard.press(key); }, 0],
    ];
    await page.evaluate(() => {
        const playing = new Set<HTMLMediaElement>();
        Object.defineProperty(HTMLMediaElement.prototype, 'paused', { configurable: true, get(this: HTMLMediaElement) { return !playing.has(this); } });
        HTMLMediaElement.prototype.play = function (this: HTMLMediaElement) { playing.add(this); return Promise.resolve(); };
        HTMLMediaElement.prototype.pause = function (this: HTMLMediaElement) { playing.delete(this); };
    });
    for (const [what, press, at] of ways) {
        await press();
        await expect.poll(() => page.locator('#bottom-controls [data-bc="at"]').evaluate(part => part.textContent), { message: what }).toContain(name(at).replace('.wav', ''));
        await expect(page.locator('#bottom-controls [data-action="play-chosen"]'), what).toHaveAttribute('aria-pressed', 'true');
        await expect.poll(async () => { const now = await focus(page); return now && [now.path, now.pinned].join(); }, { message: `${what}. ${rule}` }).toBe(`${name(at)},true`);
    }
    const before = (await page.locator('.stage-focus').boundingBox())!;
    await page.locator('[data-action="stage-focus-side"]').click();
    await expect.poll(async () => Math.abs((await page.locator('.stage-focus').boundingBox())!.x - before.x), { message: `Rule: a kept window can be moved off the lines it covers. ${FIX}` }).toBeGreaterThan(before.width / 2);
    await done();
});

test('a line pressed at a frequency the band leaves out says that it is not heard, with the way to switch the band off; with all but the band, one in it (#1580)', async ({ page }) => {
    test.skip(!ready(), `no Python backend with wandas: ${backendError}`);
    test.setTimeout(150_000);
    const rule = 'Rule: a press at a frequency the sound lacks says so at the readout, and none else does (docs/display-rules.md R1). Fix: src/webview/runtime/playback/bandMissed.ts';
    const { done } = await open(page);
    const before = await frame(page), missed = page.locator('.track-stage-words .band-missed'), through = page.locator('[data-action="play-band-through"]');
    const typed = async (from: string, to: string) => {
        if (!await page.locator('#bottom-controls [data-stretch="band"]').isVisible()) await page.locator('[data-action="play-band-open"]').or(page.locator('[data-action="play-details"]')).first().click();
        const ends = page.locator('#bottom-controls [data-stretch="band"] input');
        await ends.nth(0).fill(from);
        await ends.nth(1).fill(to);
        await page.locator('[data-action="play-band-set"]').click();
    };
    // (The plot is 0–4 kHz across.)
    await typed('2000', '3500');
    await page.keyboard.press('Escape');
    const low = await rest(page, 0.25);
    await page.mouse.click(low.x, low.y);
    await expect(missed, rule).toContainText(/Hz.*2–3\.5 kHz/u);
    if (process.env.AWA_SHOT) await page.screenshot({ path: `${process.env.AWA_SHOT}/missed-compare.png` });
    expect(await frame(page), 'Rule: words at the readout move no plot (docs/display-rules.md R7). Fix: .band-missed in toolbarStyles.ts').toEqual(before);
    // (The window kept goes first: the next line's is looked for.)
    await page.keyboard.press('Escape');
    await page.mouse.move(5, 5);
    const high = await rest(page, 0.7);
    await page.mouse.click(high.x, high.y);
    await expect(missed, rule).toHaveCount(0);
    await page.locator('[data-action="play-band-without"]').click();
    await page.mouse.click(low.x, low.y);
    await expect(missed, rule).toHaveCount(0);
    await page.mouse.click(high.x, high.y);
    await expect(missed, rule).toBeVisible();
    await missed.locator('[data-action="band-missed-off"]').click();
    await expect(missed, rule).toHaveCount(0);
    await expect(through, `${rule}: the band stays placed`).toHaveAttribute('aria-checked', 'false');
    await done();
});
