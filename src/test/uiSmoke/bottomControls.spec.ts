import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, settled, test, type Locator, type Page } from './canvasAudit';
import { buildUiSmokeHtml } from './buildHtml';
import { charactersSeen, entry100Results, openEntry, roleCell, type ScannedFile } from './entryHelpers';
import { getStrings } from '../../shared/i18n/strings';

/**
 * The bar of controls at hand over the footer (runtime/common/bottomControls.ts): play and stop, how it plays, "touch
 * plays", the roles 0–3 and Details, the same in every arrangement. It shows what the screens hold and hands its
 * presses to them (playback/bottomBar.ts state, act).
 */
const RULE = 'Rule: play and stop, how it plays, "touch plays" and the roles are at hand in one bar over the footer, the same in every arrangement, and shown nowhere else (docs/display-rules.md R1).';
const FIX = 'Fix: src/webview/runtime/common/bottomControls.ts and src/webview/runtime/playback/bottomBar.ts (state, act, playAtHand, roleAtHand)';
const STR = getStrings('en');

let scanned: ScannedFile[] | undefined;
test.beforeAll(() => { scanned = entry100Results(); });

const bar = (page: Page): Locator => page.locator('#bottom-controls');
const play = (page: Page): Locator => bar(page).locator('[data-action="play-chosen"]');
const mode = (page: Page, name: 'repeat' | 'through' | 'follow'): Locator => bar(page).locator(`[data-action="play-mode"][data-mode="${name}"]`);
const touch = (page: Page): Locator => bar(page).locator('[data-action="touch-plays"]');
const role = (page: Page, slot: number): Locator => bar(page).locator(`[data-action="role-chip"][data-slot="${slot}"]`);
const stop = (page: Page, name: string): Locator => page.locator(`#arrange-switch [data-stop="${name}"]`);
const onStop = (page: Page, name: string): Promise<void> => expect(page.locator('#arrange-switch')).toHaveAttribute('data-stop', name);
type Rendered = { entry: { slots: Array<string | null>; focused: string | null }; comparison: { comparing: string | null } | null };
const rendered = (page: Page): Promise<Rendered> => page.evaluate(() => {
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actionId: 'bottom-snapshot', actions: [] } }));
    const messages = (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; renderedUi: unknown }> }).__uiSmokePostedMessages;
    return messages.filter(message => message.type === 'comparison-panel-test-snapshot').at(-1)!.renderedUi as never;
});
/** Where the bar's parts are: in its row or under Details, and how the bar lies on the page. */
const laid = (page: Page) => page.evaluate(() => {
    const element = document.getElementById('bottom-controls')!;
    const box = element.getBoundingClientRect(), footer = document.getElementById('app-footer')!.getBoundingClientRect();
    const row = element.querySelector<HTMLElement>('[data-bc-items]')!;
    const parts = [...element.querySelectorAll<HTMLElement>('[data-bc]')];
    const inRow = parts.filter(part => part.parentElement === row);
    return {
        height: box.height, above: Math.abs(box.bottom - footer.top) < 1,
        row: inRow.map(part => part.dataset.bc), more: parts.filter(part => part.closest('[data-bc-over]')).map(part => part.dataset.bc),
        // Every part of the row on the row's one line, inside the bar.
        oneLine: inRow.filter(part => part.getClientRects().length).every(part => { const at = part.getBoundingClientRect(); return at.top >= box.top && at.bottom <= box.bottom && at.right <= box.right + 0.5; }),
        actions: [...element.querySelectorAll('[data-action]')].map(control => `${control.getAttribute('data-action')}${control.getAttribute('data-mode') ?? control.getAttribute('data-slot') ?? ''}`),
    };
});
/** The first track's sound element as a stand-in that remembers whether it plays (this page has no sound to play). */
async function soundsWatched(page: Page): Promise<void> {
    await page.evaluate(() => {
        const audio = document.createElement('audio');
        audio.id = 'track-audio-0';
        let paused = true;
        Object.defineProperty(audio, 'paused', { configurable: true, get: () => paused });
        audio.play = async function () { paused = false; };
        audio.pause = function () { paused = true; };
        document.getElementById('audio-host')!.appendChild(audio);
    });
}
const EVERY = ['play-chosen', 'play-moderepeat', 'play-modethrough', 'play-modefollow', 'touch-plays', 'role-chip0', 'role-chip1', 'role-chip2', 'role-chip3', 'entry-tiles-chain', 'play-stop-back',
    'play-region-through', 'play-region-open', 'play-region-set', 'play-region-clear', 'play-band-through', 'play-band-only', 'play-band-without', 'play-band-open', 'play-band-set', 'play-band-clear'];

test('the bar is one line, 44 px high and the only one at the bottom of a wide page, 40 px right above the footer of a narrower one, whole at 1400 px and at 900 px but for Touch plays, in Tracks and Compare; what has no room waits under Details and nothing is lost', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.track-row').first()).toBeVisible();
    await expect(bar(page), `${RULE} ${FIX}`).toBeVisible();
    for (const gone of ['[data-action="touch-plays"]', '[data-action="toggle-follow-cursor"]', '#playback-display', '#loop-time-display']) {
        await expect(page.locator(`#toolbar ${gone}`), `${RULE} The top toolbar holds none of them (${gone}). Fix: toolbarHtml.ts`).toHaveCount(0);
    }
    for (const arrangement of ['tracks', 'compare']) {
        await stop(page, arrangement).click();
        await onStop(page, arrangement);
        for (const width of [1400, 900]) {
            await page.setViewportSize({ width, height: width === 1400 ? 900 : 700 });
            // (Touch plays is a setting, left alone once chosen: the first to give way.)
            const mayWait = width === 900 ? ['touch'] : [];
            await expect.poll(async () => (await laid(page)).more.filter(name => !mayWait.includes(name!)), { message: `${RULE} At ${width} px every other part is in the row (${arrangement}). Fix: bottomStyles.ts .bottom-controls / .bc-items` }).toEqual([]);
            // (The bar lays itself out a frame after the window's new width.)
            await expect.poll(async () => (await laid(page)).oneLine, { message: `${RULE} One line at ${width} px (${arrangement}).` }).toBe(true);
            const seen = await laid(page);
            expect(seen.row).toEqual(['play', 'at', 'time', 'modes', 'touch', 'roles', 'region', 'band'].filter(name => !seen.more.includes(name)));
            expect(seen.oneLine, `${RULE} One line at ${width} px (${arrangement}).`).toBe(true);
            expect(seen.height, 'the bar\'s height (D01)').toBe(width === 1400 ? 44 : 40);
            expect(seen.above, 'the bar stands right above the footer, or holds the footer\'s buttons at its end (D01)').toBe(width !== 1400);
            expect(seen.actions.sort()).toEqual([...EVERY].sort());
        }
    }
    // A narrow side panel: Play / Stop and the roles stay; the rest waits under Details, each once, and comes back when there is room.
    await page.setViewportSize({ width: 320, height: 600 });
    await expect.poll(async () => (await laid(page)).more.length, { message: 'at 320 px some parts wait under Details' }).toBeGreaterThan(0);
    await expect.poll(async () => (await laid(page)).oneLine, { message: 'what stays is on one line inside the bar' }).toBe(true);
    const narrow = await laid(page);
    expect(narrow.row.slice(0, 2).concat(narrow.row.filter(name => name === 'roles')), `${RULE} Play / Stop, the name of what it plays and the roles never leave the row.`).toEqual(['play', 'at', 'roles']);
    expect([...narrow.row, ...narrow.more].sort(), 'no part is lost').toEqual(['at', 'band', 'modes', 'play', 'region', 'roles', 'time', 'touch']);
    expect(narrow.oneLine, 'what stays is on one line inside the bar').toBe(true);
    expect(narrow.actions.sort(), 'every control is there, once').toEqual([...EVERY].sort());
    await expect(bar(page).locator('[data-bc-more] > summary'), 'Details says it holds parts of the row').toHaveClass(/is-holding/);
    if (narrow.more.includes('modes')) {
        await bar(page).locator('[data-bc-more] > summary').click();
        await expect(mode(page, 'follow'), 'a part under Details is reached by opening it').toBeVisible();
        await mode(page, 'follow').click();
        await expect(mode(page, 'follow')).toHaveAttribute('aria-pressed', 'true');
        await page.keyboard.press('Escape');
        await expect(bar(page).locator('[data-bc-more]')).not.toHaveAttribute('open', '');
    }
    // In a very low window Details scrolls in itself, and its top edge stays in the window.
    await page.setViewportSize({ width: 320, height: 240 });
    await bar(page).locator('[data-bc-more] > summary').click();
    const pop = bar(page).locator('[data-bc-pop]');
    await expect(pop).toBeVisible();
    expect(await pop.evaluate(element => element.scrollHeight > element.clientHeight), 'the window is too low for all of it').toBe(true);
    expect(await pop.evaluate(element => element.getBoundingClientRect().top), 'Rule: every item of an open menu can be seen and pressed. Fix: .bc-pop in src/webview/runtime/common/bottomStyles.ts').toBeGreaterThanOrEqual(0);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 320, height: 600 });
    // A region set while its words wait under Details: Details says so (it decides what is heard), and no longer once it is cleared.
    const details = bar(page).locator('[data-bc-more] > summary');
    await expect(details).not.toHaveClass(/is-limiting/);
    await details.click();
    const ends = bar(page).locator('[data-stretch="region"] input');
    await ends.nth(0).fill('0.2');
    await ends.nth(1).fill('0.6');
    await bar(page).locator('[data-action="play-region-set"]').click();
    await page.keyboard.press('Escape');
    await expect(details, 'Rule: a region or band set is said in the bar at every width (R17). Fix: bottomControls.ts tellLimits()').toHaveClass(/is-limiting/);
    await expect(details).toHaveAttribute('aria-label', STR.playBarDetailsLimits);
    await details.click();
    await bar(page).locator('[data-action="play-region-clear"]').click();
    await page.keyboard.press('Escape');
    await expect(details).not.toHaveClass(/is-limiting/);
    await page.setViewportSize({ width: 1400, height: 900 });
    await expect.poll(async () => (await laid(page)).more, { message: 'with room again every part is back in the row' }).toEqual([]);
});

test('Play / Stop plays as Space does and stops what sounds; a loop is Repeat, Play through and A switch it off, still placed, and Repeat and A on again; Follow is F; Touch plays is the setting', async ({ page }) => {
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.track-row').first()).toBeVisible();
    await soundsWatched(page);
    await expect(play(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(play(page).locator('.bc-play-word')).toHaveText(STR.playBarPlay);

    await play(page).click();
    await expect(play(page), `${RULE} ${FIX} playAtHand`).toHaveAttribute('aria-pressed', 'true');
    await expect(play(page).locator('.bc-play-word')).toHaveText(STR.playBarStop);
    await expect(page.locator('.track-btn.is-playing'), 'the track playing is the one Space plays: the first').toHaveCount(1);
    await expect(page.locator('#playback-display'), 'the playing position is written in the bar').toBeVisible();
    expect(await page.locator('#playback-display').evaluate(element => !!element.closest('#bottom-controls'))).toBe(true);
    // Space stops what the bar started, and the bar says so; the bar stops what Space started.
    await page.locator('body').press('Space');
    await expect(play(page)).toHaveAttribute('aria-pressed', 'false');
    await page.locator('body').press('Space');
    await expect(play(page)).toHaveAttribute('aria-pressed', 'true');
    await play(page).click();
    await expect(play(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('.track-btn.is-playing')).toHaveCount(0);

    // No loop: playback runs on, and Repeat has nothing to repeat yet.
    await expect(mode(page, 'through')).toHaveAttribute('aria-pressed', 'true');
    await expect(mode(page, 'repeat')).toHaveAttribute('aria-pressed', 'false');
    await mode(page, 'repeat').click();
    await expect(page.locator('#hint-footer'), `Rule: a choice that cannot be made says why. ${FIX} act`).toHaveText(STR.playModeNoLoop);
    await expect(mode(page, 'repeat')).toHaveAttribute('aria-pressed', 'false');
    // A loop (the frame's width): Repeat is the one pressed, and its times are in the bar.
    await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actions: [{ action: 'set-loop-region', payload: { start: .25, end: .5 } }] } })));
    await expect(mode(page, 'repeat'), `${RULE} ${FIX} state (loop)`).toHaveAttribute('aria-pressed', 'true');
    await expect(mode(page, 'through')).toHaveAttribute('aria-pressed', 'false');
    const times = await page.locator('#loop-time-display').textContent();
    expect(times).toBeTruthy();
    expect(await page.locator('#loop-time-display').evaluate(element => !!element.closest('#bottom-controls'))).toBe(true);
    await mode(page, 'through').click();
    await expect(mode(page, 'through')).toHaveAttribute('aria-pressed', 'true');
    const hears = bar(page).locator('[data-action="play-region-through"]');
    await expect(hears, `Rule: Play through switches the loop off; it stays placed. ${FIX} act (switchTo)`).toHaveAttribute('aria-checked', 'false');
    await expect(page.locator('#loop-time-display')).toHaveText(times!);
    await mode(page, 'repeat').click();
    await expect(mode(page, 'repeat'), `Rule: Repeat switches the loop on again. ${FIX} act`).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#loop-time-display')).toHaveText(times!);
    // A: the same switch, from the keyboard.
    for (const [checked, pressed] of [['false', 'through'], ['true', 'repeat']] as const) {
        await page.keyboard.press('a');
        await expect(hears, `Rule: A switches what is heard. ${FIX} keydown`).toHaveAttribute('aria-checked', checked);
        await expect(mode(page, pressed)).toHaveAttribute('aria-pressed', 'true');
    }
    // One taken away by its × comes back by Repeat too.
    await bar(page).locator('[data-action="play-region-clear"]').click();
    await expect(page.locator('#loop-time-display')).toBeHidden();
    await expect(hears).toBeHidden();
    await mode(page, 'repeat').click();
    await expect(page.locator('#loop-time-display'), `Rule: Repeat brings the loop last taken away back. ${FIX} act (regionTakenAway, state/comparison.ts)`).toHaveText(times!);

    // Follow is the F key's.
    await expect(mode(page, 'follow')).toHaveAttribute('aria-pressed', 'false');
    await mode(page, 'follow').click();
    await expect(mode(page, 'follow')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('body').press('f');
    await expect(mode(page, 'follow'), 'F and the button are one setting').toHaveAttribute('aria-pressed', 'false');

    // Touch plays: on at first; the switch shows the setting and a press says what it now does.
    await expect(touch(page)).toHaveAttribute('aria-pressed', 'true');
    await touch(page).click();
    await expect(touch(page)).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#a11y-announce')).toHaveText(STR.touchPlaysOff);
    await touch(page).click();
    await expect(touch(page)).toHaveAttribute('aria-pressed', 'true');

    // Stop and go back (Details): the cursor is where playback started, as a track's ■ puts it.
    await bar(page).locator('[data-bc-more] > summary').click();
    await expect(bar(page).locator('[data-action="play-stop-back"]'), 'nothing holds the playback after a stop… the paused track does').toBeEnabled();
    await bar(page).locator('[data-action="play-stop-back"]').click();
    await expect(bar(page).locator('[data-bc-more]'), 'a choice of Details closes it').not.toHaveAttribute('open', '');
});

test('a start and a stop move no button of the bar at any width; where the row has the room, neither does a region or a band placed (#1556)', async ({ page }) => {
    await page.setViewportSize({ width: 2000, height: 900 });
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    await expect(page.locator('.track-row').first()).toBeVisible();
    await soundsWatched(page);
    const places = (): Promise<Record<string, number>> => bar(page).evaluate(element => Object.fromEntries([...element.querySelectorAll<HTMLElement>('.bc-items button, .bc-more > summary')]
        .filter(button => button.getClientRects().length && !button.matches('.bc-chip-on, .bc-chip-x, .bc-chip-heard > button, .bc-chip-body'))
        .map(button => [`${button.dataset.mode ?? button.dataset.slot ?? button.dataset.action ?? 'details'}`, Math.round(button.getBoundingClientRect().left)])));
    const rule = 'Rule: a start, a stop and, with room, a region or a band placed leave every button of the bar where it is (docs/display-rules/R01.md). Fix: bottomStyles.ts .bc-at / .is-roomy, bottomControls.ts layout()';
    for (const width of [2000, 1400, 900, 600]) {
        await page.setViewportSize({ width, height: 900 });
        await expect.poll(async () => (await laid(page)).oneLine).toBe(true);
        const quiet = await places();
        await play(page).click();
        await expect(page.locator('#playback-display')).toHaveText(/\d/);
        expect(await places(), `${rule} (${width} px, playing)`).toEqual(quiet);
        await play(page).click();
        await expect(play(page)).toHaveAttribute('aria-pressed', 'false');
        expect(await places(), `${rule} (${width} px, stopped)`).toEqual(quiet);
    }
    // At the narrowest width with the room, where nothing else takes up what a chip grows by, and with a long band.
    const roomy = (): Promise<boolean> => bar(page).locator('.bc-items').evaluate(row => row.classList.contains('is-roomy'));
    let narrowest = 1500;
    for (; narrowest < 2000; narrowest += 20) {
        await page.setViewportSize({ width: narrowest, height: 900 });
        await expect.poll(async () => (await laid(page)).oneLine).toBe(true);
        if (await roomy()) break;
    }
    expect(narrowest, `${rule}: a wide window has the room`).toBeLessThan(1900);
    const before = await places();
    for (const [of, from, to] of [['region', '0.2', '0.6'], ['band', '1230', '3980']] as const) {
        await bar(page).locator(`[data-action="play-${of}-open"]`).click();
        const ends = bar(page).locator(`[data-stretch="${of}"] input`);
        await ends.nth(0).fill(from);
        await ends.nth(1).fill(to);
        await bar(page).locator(`[data-action="play-${of}-set"]`).click();
        await page.keyboard.press('Escape');
        await expect(bar(page).locator(`[data-bc="${of}"]`)).toHaveClass(/is-set/);
        expect(await places(), `${rule} (${of} placed)`).toEqual(before);
    }
});

test('Touch plays off is handed to the extension to keep, and a new panel opens with it off', async ({ page }) => {
    await page.setContent(buildUiSmokeHtml(), { waitUntil: 'domcontentloaded' });
    await touch(page).click();
    const kept = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; settings?: unknown }> }).__uiSmokePostedMessages.filter(message => message.type === 'update-view-settings').at(-1)?.settings);
    // (Compare's steps are open on a smoke page: buildHtml.ts.)
    expect(kept, 'Rule: docs/display-rules.md R1 (触れると鳴る is remembered). Fix: persistWebviewState in src/webview/runtime/comparisonRuntime.ts').toEqual({ touchPlays: false, stepsOpen: true });
    // The next panel is another page: its own state is empty, the document carries what the extension kept.
    const html = buildUiSmokeHtml(), at = '"spectrogramSettings":';
    expect(html).toContain(at);
    await page.goto('about:blank');
    await page.setContent(html.replace('<head>', '<head><script>window.__uiSmokeViewState = null;</script>').replace(at, () => `"viewSettings":${JSON.stringify(kept)},${at}`), { waitUntil: 'domcontentloaded' });
    await expect(touch(page)).toHaveAttribute('aria-pressed', 'false');
});

test('in the table, which shows no cursor, a row\'s ▶ plays the recording from its start; in Tracks ▶ plays from the cursor', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await openEntry(page, scanned!, { recipe: null });
    const rows = page.locator('[data-entry-rows] tr.entry-row');
    const [first, second] = [await rows.nth(0).getAttribute('data-file-path'), await rows.nth(2).getAttribute('data-file-path')] as string[];
    for (const at of [0, 2]) await rows.nth(at).locator('[data-action="entry-row-track"]').click();
    await page.evaluate(paths => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
    })) } })), [first, second]);
    const FROM = 'Rule: docs/display-rules.md R1, from a list a recording is heard from its start. Fix: listed in src/webview/runtime/tracks/pressedPlay.ts';
    await page.evaluate(() => {
        for (const id of ['track-audio-0', 'track-audio-1']) {
            const audio = document.createElement('audio');
            audio.id = id;
            document.getElementById('audio-host')!.appendChild(audio);
            let paused = true, at = 0;
            Object.defineProperty(audio, 'paused', { configurable: true, get: () => paused });
            Object.defineProperty(audio, 'currentTime', { configurable: true, get: () => at, set: (next: number) => { at = next; } });
            audio.play = async () => { paused = false; audio.dataset.from ??= String(at); };
            audio.pause = () => { paused = true; };
        }
        window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actions: [{ action: 'set-cursor', payload: { cursorNorm: 0.9 } }] } }));
    });
    const startedAt = (): Promise<string[]> => page.locator('#audio-host audio').evaluateAll(all => all.flatMap(audio => { const from = (audio as HTMLElement).dataset.from; delete (audio as HTMLElement).dataset.from; return from === undefined ? [] : [Number(from).toFixed(1)]; }));
    await stop(page, 'table').click();
    await onStop(page, 'table');
    const listed = page.locator(`[data-entry-rows] tr.entry-row[data-file-path="${first}"]`).first();
    await listed.hover();
    await listed.locator('[data-action="entry-row-play"]').click();
    expect(await startedAt(), FROM).toEqual(['0.0']);
    await stop(page, 'tracks').click();
    await onStop(page, 'tracks');
    await page.locator(`.track-row[data-file-path="${first}"] [data-action="stop-playback"]`).click();
    await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actions: [{ action: 'set-cursor', payload: { cursorNorm: 0.9 } }] } })));
    await page.locator('body').press('Space');
    expect(await startedAt(), 'in Tracks, from the cursor').toEqual(['1.8']);
});

test('a recording played from the table and made a track while it sounds: its ■ stops it, and starts nothing', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await openEntry(page, scanned!, { recipe: null });
    await stop(page, 'table').click();
    await onStop(page, 'table');
    const row = page.locator('[data-entry-rows] tr.entry-row').first(), filePath = (await row.getAttribute('data-file-path'))!;
    const press = row.locator('[data-action="entry-row-play"]');
    await press.click();
    await expect(press).toHaveText('■');
    await row.locator('[data-action="entry-row-track"]').click();
    await page.evaluate(filePath => {
        window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: [{
            filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
            channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
        }] } }));
    }, filePath);
    await expect(row).toHaveClass(/is-shown/);
    await expect(press).toHaveText('■');
    await press.click();
    await expect(press, 'Rule: ■ stops what sounds, whichever sounds it. Fix: listed in src/webview/runtime/tracks/pressedPlay.ts').toHaveText('▶');
});

test('an empty role\'s chip gives the role to the picked recording; a filled one goes to its recording in every arrangement; Touch plays and the roles are reachable over the maximized table and the tiles', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const recipe = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8'));
    await openEntry(page, scanned!, { recipe });
    await onStop(page, 'table');
    await expect(bar(page), `${RULE} Over the maximized table too. ${FIX}`).toBeVisible();
    expect(await bar(page).evaluate(element => { const at = element.getBoundingClientRect(); return document.elementFromPoint(at.left + 30, at.top + 20)?.closest('#bottom-controls') !== null; }), 'the maximized table does not cover the bar').toBe(true);
    await expect(touch(page), 'Rule: "touch plays" is reachable from the maximized table.').toBeVisible();
    for (const slot of [0, 1, 2, 3]) await expect(role(page, slot)).toHaveClass(/is-empty/);

    // No row picked: an empty role has no recording to go to, and says so.
    await role(page, 1).click();
    await expect(page.locator('#hint-footer'), `${FIX} roleAtHand`).toHaveText(STR.roleBarNoChosen);
    const rows = page.locator('[data-entry-rows] tr.entry-row');
    const [first, second] = [await rows.nth(0).getAttribute('data-file-path'), await rows.nth(2).getAttribute('data-file-path')] as string[];
    await rows.nth(0).locator('.entry-nm').click();
    await role(page, 1).click();
    await expect.poll(async () => ((await rendered(page)).entry.slots[1] ?? '').split('#')[0], { message: `Rule: an empty role's chip gives the role to the recording chosen. ${FIX} roleAtHand` }).toBe(first);
    await expect(role(page, 1)).not.toHaveClass(/is-empty/);
    await expect(role(page, 1)).toHaveAttribute('aria-label', new RegExp(`^1 ${STR.dsSlotCompare.replace('{n}', '1')}: `, 'u'));
    // The median of all chosen as the base: role 0 names it, and a press takes neither it nor the recording compared away (#1555).
    const median = STR.dsBaseGroupMedian.replace('{group}', STR.dsDistAll), kept = 'Rule: a median chosen as the base is no empty role (see docs/display-rules/R01.md). Fix: src/webview/runtime/playback/bottomBar.ts roleAtHand';
    await page.locator('[data-action="entry-base"]').selectOption(`row:${await rows.nth(3).getAttribute('data-key')}`);
    await page.locator('[data-action="entry-base"]').selectOption('auto');
    await expect(role(page, 0), kept).toHaveAttribute('aria-label', new RegExp(`^0 ${STR.entryBase}: ${median}, `, 'u'));
    await role(page, 0).click();
    expect((await rendered(page)).entry.slots.map(key => key?.split('#')[0] ?? null), kept).toEqual([null, first, null, null]);
    // So does a group's own median, chosen by its name.
    const group = page.locator('[data-action="entry-group"]'), grouped = await group.inputValue();
    await group.selectOption('ch');
    const named = (await page.locator('[data-action="entry-base"] option[value^="group:"]').last().getAttribute('value'))!;
    await page.locator('[data-action="entry-base"]').selectOption(named);
    await role(page, 0).click();
    expect((await rendered(page)).entry.slots[0], kept).toBeNull();
    await page.locator('[data-action="entry-base"]').selectOption('auto');
    await group.selectOption(grouped);
    await rows.nth(2).locator('.entry-nm').click();
    await role(page, 2).click();
    await expect.poll(async () => ((await rendered(page)).entry.slots[2] ?? '').split('#')[0]).toBe(second);
    const picked = async (): Promise<string | null> => ((await rendered(page)).entry.focused ?? '').split('#')[0] || null;
    expect(await picked()).toBe(second);

    // The picked recording hidden (the list of excluded ones holds another): ▶ and an empty role do not act on it unseen.
    const unseen = `Rule: ▶ and an empty role act on the recording picked only while a row shows it. Fix: listedFocus in src/webview/runtime/entry/entryRuntime.ts`;
    await rows.nth(1).hover();
    await rows.nth(1).locator('[data-action="entry-row-exclude"]').click();
    const excluded = page.locator('[data-action="entry-view-excluded"]');
    await excluded.click();
    await expect(rows).toHaveCount(1);
    await role(page, 3).click();
    await expect(page.locator('#hint-footer'), unseen).toHaveText(STR.roleBarNoChosen);
    await expect(role(page, 3), unseen).toHaveClass(/is-empty/);
    await bar(page).locator('[data-action="play-chosen"]').click();
    await expect(page.locator('#hint-footer'), unseen).toHaveText(STR.playBarNothing);
    await rows.first().hover();
    await page.keyboard.press('m');
    await expect(page.locator('[data-entry-memo-text]'), `${unseen} (M: its memo)`).toBeHidden();
    await excluded.click();
    expect(await picked(), 'shown again, it is still the one picked').toBe(second);

    // A filled role's chip goes to its recording: the table's picked row.
    await role(page, 1).click();
    await expect.poll(picked, { message: `Rule: a filled role's chip goes to its recording. ${FIX} roleAtHand (chooseRecording)` }).toBe(first);
    expect(((await rendered(page)).entry.slots[1] ?? '').split('#')[0], 'a press on a filled role changes no role').toBe(first);

    // Tiles: a tile plays once over the time shown, so Repeat and Play through are dimmed and say why; the chain is under Details.
    await stop(page, 'tiles').click();
    await onStop(page, 'tiles');
    await expect(touch(page), 'Rule: "touch plays" is reachable from the tiles.').toBeVisible();
    await expect(mode(page, 'repeat')).toHaveAttribute('aria-disabled', 'true');
    await mode(page, 'repeat').click({ force: true });
    await expect(page.locator('#hint-footer')).toHaveText(STR.playModeTiles);
    await bar(page).locator('[data-bc-more] > summary').click();
    const chain = bar(page).locator('[data-action="entry-tiles-chain"]');
    await expect(chain, 'Rule: the tiles\' "play the next one after" is under Details, and only there.').toBeVisible();
    await expect(page.locator('#entry-screen [data-action="entry-tiles-chain"]')).toHaveCount(0);
    await expect(chain, 'Rule: one press plays one recording until it is turned on (docs/display-rules/R01.md). Fix: chain in src/webview/runtime/tiles/tilePanel.ts').not.toBeChecked();
    await page.keyboard.press('Escape');
    // Among the tiles a role is listened to where the person is (the picked tile stays); with "touch plays" off its chip picks its tile.
    const pickedTile = (): Promise<string | null> => page.locator('.entry-tile.is-picked').getAttribute('data-key');
    const before = await pickedTile();
    expect(before, 'the first recording\'s tile is the picked one').toMatch(new RegExp(`^${first.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u'));
    await role(page, 2).click();
    expect(await pickedTile(), `Rule: among the tiles a role's chip plays its recording and leaves the picked tile where it was. ${FIX} roleAtHand`).toBe(before);
    await touch(page).click();
    await role(page, 2).click();
    await expect(page.locator('.entry-tile.is-picked'), 'with "touch plays" off a filled role\'s chip picks its tile').toHaveAttribute('data-key', new RegExp(`^${second.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u'));
    await touch(page).click();

    // Tracks: the two recordings with a role are tracks; a chip marks its track as the chosen one.
    await page.evaluate(paths => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
    })) } })), [first, second]);
    await stop(page, 'tracks').click();
    await onStop(page, 'tracks');
    await expect(page.locator('.track-row')).toHaveCount(2);
    const chosenTrack = (): Promise<Array<string | null>> => page.locator('.track-row.is-chosen').evaluateAll(found => found.map(row => row.getAttribute('data-file-path')));
    await role(page, 1).click();
    await expect.poll(chosenTrack, { message: `Rule: in Tracks a filled role's chip marks its track. ${FIX} roleAtHand` }).toEqual([first]);
    await role(page, 2).click();
    await expect.poll(chosenTrack).toEqual([second]);
    await expect(mode(page, 'repeat'), 'in Tracks the loop\'s choices are offered').not.toHaveAttribute('aria-disabled', 'true');

    // Compare: a chip shows its recording's comparison, as its number's key does; playback keeps to the comparison's range.
    await stop(page, 'compare').click();
    await onStop(page, 'compare');
    const comparing = async (): Promise<string | null> => ((await rendered(page)).comparison?.comparing ?? '').split('#')[0] || null;
    await role(page, 1).click();
    await expect.poll(comparing, { message: `Rule: in Compare a filled role's chip shows its comparison. ${FIX} roleAtHand` }).toBe(first);
    await role(page, 2).click();
    await expect.poll(comparing).toBe(second);
    await expect(mode(page, 'through')).toHaveAttribute('aria-disabled', 'true');
    await mode(page, 'through').click({ force: true });
    await expect(page.locator('#hint-footer')).toHaveText(STR.playModeCompare);

    // At the narrowest width a filled role still names its recording: the playing position gives its room first.
    await page.setViewportSize({ width: 390, height: 800 });
    for (const slot of [1, 2]) {
        const tail = role(page, slot).locator('.bc-role-name');
        await expect(tail, `Rule: at 390 px a filled role shows part of its recording's name, not only its number. ${FIX} --bc-filled, bottomStyles.ts .bc-roles`).toBeVisible();
        expect((await tail.boundingBox())!.width).toBeGreaterThan(30);
    }
    const ends = await bar(page).evaluate(element => ({ bar: element.getBoundingClientRect().right, more: element.querySelector('[data-bc-more]')!.getBoundingClientRect().right }));
    expect(ends.more, 'Details stays inside the bar').toBeLessThanOrEqual(ends.bar);
});

test('a role pressed while another recording sounds goes on from the same time, in Tracks and Compare; one with less than 1 s left there plays from the start and says so (R1)', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const SAME = 'Rule: a role pressed while another recording sounds goes on from the same time (docs/display-rules.md R1). Fix: roleAtHand in src/webview/runtime/playback/bottomBar.ts, playInstead in playbackController.ts';
    await openEntry(page, scanned!);
    const rows = page.locator('[data-entry-rows] tr.entry-row');
    const files = [await rows.nth(0).getAttribute('data-file-path'), await rows.nth(2).getAttribute('data-file-path')] as string[];
    for (const [slot, row] of [[0, 0], [1, 2]]) {
        await rows.nth(row).locator('.entry-nm').click();
        await role(page, slot).click();
    }
    // The base is 4 s long, the one compared 2 s.
    await page.evaluate(paths => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map((filePath, index) => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 4 - 2 * index, channelCount: 1, sampleCount: 32000 * (2 - index),
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
    })) } })), files);
    for (const name of ['tracks', 'compare']) {
        await stop(page, name).click();
        await onStop(page, name);
        await page.evaluate(() => {
            for (const id of ['track-audio-0', 'track-audio-1']) {
                document.getElementById(id)?.remove();
                const audio = document.createElement('audio');
                audio.id = id;
                let paused = true, at = 0;
                Object.defineProperty(audio, 'paused', { configurable: true, get: () => paused });
                Object.defineProperty(audio, 'currentTime', { configurable: true, get: () => at, set: (next: number) => { at = next; } });
                audio.play = async () => { paused = false; };
                audio.pause = () => { paused = true; };
                document.getElementById('audio-host')!.appendChild(audio);
            }
        });
        const put = (track: number, seconds: number): Promise<void> => page.evaluate(([index, at]) => { (document.getElementById(`track-audio-${index}`) as HTMLAudioElement).currentTime = at; }, [track, seconds]);
        const at = (track: number): Promise<number> => page.evaluate(index => (document.getElementById(`track-audio-${index}`) as HTMLAudioElement).currentTime, track);
        await role(page, 0).click();
        await expect(role(page, 0)).toHaveAttribute('aria-pressed', 'true');
        await put(0, 0.6);
        await role(page, 1).click();
        await expect(role(page, 1), `${SAME} (${name})`).toHaveAttribute('aria-pressed', 'true');
        await expect(role(page, 0)).toHaveAttribute('aria-pressed', 'false');
        expect(await at(1), `${SAME} (${name})`).toBeCloseTo(0.6, 6);
        await put(1, 0.7);
        await role(page, 0).click();
        await expect(role(page, 0)).toHaveAttribute('aria-pressed', 'true');
        expect(await at(0), `${SAME} (${name})`).toBeCloseTo(0.7, 6);
        // Past its end, or with less than 1 s of it left: it plays from its start, and the page says which.
        for (const [seconds, words] of [[2.5, STR.nothingAtThisTime], [1.5, STR.littleAtThisTime]] as const) {
            if (await role(page, 0).getAttribute('aria-pressed') !== 'true') await role(page, 0).click();
            await put(0, seconds);
            await role(page, 1).click();
            await expect(page.locator('#hint-footer'), `${SAME}, notThere in trackSounds.ts (${name})`).toHaveText(words.replace('{name}', files[1].split('/').at(-1)!));
            expect(await at(1)).toBe(0);
        }
        await role(page, 1).click();
        await expect(role(page, 1), 'the role that sounds stops').toHaveAttribute('aria-pressed', 'false');
    }
});

test('a recording given a role from the bar in Tracks, its row not ticked, is a track then: Compare has it', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await openEntry(page, scanned!);
    await stop(page, 'tracks').click();
    await onStop(page, 'tracks');
    const rows = page.locator('[data-entry-rows] tr.entry-row');
    // Rows are channels, two to a recording: the third is the next recording's.
    for (const [slot, row] of [[0, 0], [1, 2]]) {
        await page.evaluate(() => { (window as unknown as { __uiSmokePostedMessages: unknown[] }).__uiSmokePostedMessages.length = 0; });
        await rows.nth(row).locator('.entry-nm').click();
        await role(page, slot).click();
        const line = (await rendered(page)).entry.slots[slot];
        expect(line, `${RULE} ${FIX}`).not.toBeNull();
        const asked = await page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Array<{ type: string; filePaths?: string[] }> }).__uiSmokePostedMessages.filter(message => message.type === 'analyze-selected-files').at(-1)?.filePaths ?? []);
        expect(asked, 'Rule: a role given by hand shows its recording as a track, from the bar as in the table. Fix: roleAtHand in playback/bottomBar.ts').toContain(line!.split('#')[0]);
    }
});

for (const { names, widths, differs } of [
    { names: ['anomaly_id_00_00000000.wav', 'normal_id_00_00000000.wav'], widths: [1920, 1400, 1200, 900, 700, 390], differs: [/^anom/u, /^norm/u] },
    { names: ['line1_fan_anomaly_run_20260901_080000.wav', 'line1_fan_normal_run_20260901_080000.wav'], widths: [1920, 1400, 1200, 900, 700, 390], differs: [/anom/u, /norm/u] },
    { names: ['fan_1500rpm_20260901_080000.wav', 'fan_1500rpm_20260902_080000.wav', 'fan_1500rpm_20260903_080000.wav'], widths: [1920, 1400, 1200, 900, 700], differs: [/901/u, /902/u, /903/u] },
    { names: ['Mic1_front_left_run001.wav', 'Mic1_front_left_run002.wav', 'Mic2_front_left_run001.wav', 'Mic2_front_left_run002.wav'], widths: [1920, 1400, 1200, 900, 700], differs: [/1.*01/u, /1.*02/u, /2.*01/u, /2.*02/u] },
    { names: ['anomaly_id_00_00000000.wav', 'anomaly_id_02_00000001.wav', 'normal_id_00_00000000.wav', 'normal_id_02_00000001.wav'], widths: [1920, 1400, 1200], differs: [/^an.*0/u, /^an.*1/u, /^no.*0/u, /^no.*1/u] },
]) {
    test(`the filled roles tell long names apart at the usual widths of a page: ${names.length}, ${names[0]} (#1462)`, async ({ page }) => {
        await openEntry(page, names.map(name => ({ filePath: `/m/${name}`, result: { input: { channels: [{}], durationS: 2, fs: 16000 } } })), { docked: true });
        const rows = page.locator('[data-entry-rows] tr.entry-row');
        for (let index = 0; index < names.length; index++) await roleCell(rows.nth(index), index).click();
        const chips = bar(page).locator('.bc-role:not(.is-empty) .bc-role-name');
        await expect(chips).toHaveText(names);
        for (const width of widths) {
            await page.setViewportSize({ width, height: 900 });
            await settled(page);
            await expect(chips.last()).toBeVisible();
            const seen = await charactersSeen(chips);
            const rule = `Rule: a filled role keeps the parts of its name that tell it from the others, at ${width} px (docs/design-spec.md, D21). Fix: barNameHtml in bottomControls.ts, .bc-name in bottomStyles.ts`;
            expect(new Set(seen).size, `${rule}: ${JSON.stringify(seen)}`).toBe(names.length);
            seen.forEach((name, index) => expect(name, `${rule}: ${JSON.stringify(seen)}`).toMatch(differs[index]));
        }
    });
}
