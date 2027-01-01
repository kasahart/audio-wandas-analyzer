import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { getStrings } from '../../shared/i18n/strings';
import { entry100Results, openEntry, type ScannedFile } from './entryHelpers';
import { showView, VIEW_SWITCH, viewSwitch } from './viewSwitch';
import { pressStepTool } from './stepTools';

/**
 * The app has one region (docs/display-rules/R06.md, 区間は一つ): made, changed or taken away on whichever screen, it is the
 * frame's width in Tracks, the region chip in Compare, what plays and what is computed.
 */
const RULE = 'Rule: the app has one region, the same on every screen (docs/display-rules/R06.md, 区間は一つ). Fix: setRegion in src/webview/state/comparison.ts';
const STR = getStrings('en');
let scanned: ScannedFile[] | undefined;
test.beforeAll(() => { scanned = entry100Results(); });

type Posted = { type: string; requestId?: string; filePaths?: string[]; region?: { start: number; end: number }; fileRegions?: unknown[] };
const posted = (page: Page): Promise<Posted[]> => page.evaluate(() => (window as unknown as { __uiSmokePostedMessages: Posted[] }).__uiSmokePostedMessages);
const recipeFile = (): { nodes: Array<{ operation: string; params: { entries: Array<[string, unknown]> } }> } => JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as never;
const act = (page: Page, actions: unknown[]): Promise<void> => page.evaluate(list => { window.dispatchEvent(new MessageEvent('message', { data: { type: 'comparison-panel-test-action', actions: list } })); }, actions);
/** The frame placed on the tracks, 0–2 s in all. */
const frame = (page: Page, start: number, end: number): Promise<void> => act(page, [{ action: 'set-loop-region', payload: { start: start / 2, end: end / 2 } }]);
const bar = (page: Page) => page.locator('.track-stage-bar');
const chip = (page: Page) => bar(page).locator('.step-chip', { hasText: STR.stepRegion });

/** Two recordings of 2 s as tracks, the first compared, in Tracks. */
async function twoTracks(page: Page, seconds: readonly [number, number] = [2, 2], audio: readonly [string, string] = ['', '']): Promise<string[]> {
    await openEntry(page, scanned!, { recipe: recipeFile(), docked: true });
    const rows = page.locator('[data-entry-rows] tr.entry-row');
    const paths = [await rows.nth(0).getAttribute('data-file-path'), await rows.nth(2).getAttribute('data-file-path')] as string[];
    await rows.nth(0).locator('[data-action="entry-row-track"]').click();
    await rows.nth(2).locator('[data-action="entry-row-track"]').click();
    await expect.poll(async () => (await posted(page)).filter(message => message.type === 'analyze-selected-files').at(-1)?.filePaths).toEqual(paths);
    await page.evaluate(({ paths, seconds, audio }) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map((filePath, at) => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: audio[at], sampleRateHz: 16000, durationSeconds: seconds[at], channelCount: 1, sampleCount: 16000 * seconds[at],
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
    })) } })), { paths, seconds, audio });
    await expect(page.locator('.track-row')).toHaveCount(2);
    const role = page.locator(`.track-header details.role-chip[data-file-path="${paths[0]}"]`);
    await role.locator('summary').click();
    await role.locator('[data-action="track-role-set"][data-slot="1"]').click();
    await showView(page, 'tracks');
    return paths;
}
/** The region on both screens, ending in Compare: the time shown, the chip, and what the last scan was asked over. */
async function regionIs(page: Page, start: number | null, end = 0): Promise<void> {
    const clock = (seconds: number): string => `0:0${seconds.toFixed(2)}`;
    const shown = page.locator('#loop-time-display');
    for (const view of ['tracks', 'compare'] as const) {
        await showView(page, view);
        if (start === null) await expect(shown, `${RULE} (${view})`).toBeHidden();
        else await expect(shown, `${RULE} (${view})`).toHaveText(`${clock(start)} – ${clock(end)}`);
        await expect(page.locator('#bottom-controls [data-mode="repeat"]'), `${RULE} (${view})`).toHaveAttribute('aria-pressed', String(start !== null));
    }
    await expect(page.locator('.track-stage'), RULE).toHaveAttribute('data-region', start === null ? 'all' : `${start.toFixed(2)}–${end.toFixed(2)}`);
    await expect(chip(page), RULE).toHaveCount(start === null ? 0 : 1);
    await expect.poll(async () => {
        const region = (await posted(page)).filter(message => message.type === 'compare-scan').at(-1)?.region;
        return region ? [Number(region.start.toFixed(6)), Number(region.end.toFixed(6))] : null;
    }, RULE).toEqual(start === null ? null : [start, end]);
}
async function endInCompare(page: Page, end: string): Promise<void> {
    await chip(page).hover();
    await chip(page).locator('[data-action="step-settings"]').click();
    await bar(page).locator('[data-step-region-param="end"]').fill(end);
    await bar(page).locator('[data-step-region-param="end"]').press('Enter');
}
const tracksBar = (page: Page, mode: 'repeat' | 'through') => page.locator(`#bottom-controls [data-mode="${mode}"]`);

test('a region made, changed or taken away in Tracks is so in Compare', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await twoTracks(page);
    await regionIs(page, null);
    await showView(page, 'tracks');
    await frame(page, 0.5, 1);
    await regionIs(page, 0.5, 1);
    await showView(page, 'tracks');
    await frame(page, 1, 1.5);
    await regionIs(page, 1, 1.5);
    // Taken away with the frame's own control, and brought back with Repeat.
    await showView(page, 'tracks');
    await page.locator('[data-action="loop-clear"]').first().dispatchEvent('click');
    await regionIs(page, null);
    await showView(page, 'tracks');
    await tracksBar(page, 'repeat').click();
    await regionIs(page, 1, 1.5);
});

test('a region made, changed or taken away in Compare is so in Tracks, and nothing sets it aside there', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await twoTracks(page);
    await showView(page, 'compare');
    await bar(page).locator('[data-action="step-add"]').click();
    await bar(page).locator('.step-menu-item[data-op="wandas.frame.time_slice"]').click();
    await bar(page).locator('[data-step-region-param="end"]').press('Enter');
    await regionIs(page, 0.5, 1.5);
    await endInCompare(page, '0.9');
    await regionIs(page, 0.5, 0.9);
    await expect(chip(page).locator('[data-action="step-bypass"]'), 'Rule: the region is on or off for the app, not for Compare alone. Fix: stepChips.ts').toHaveCount(0);
    await chip(page).locator('[data-action="step-settings"]').click();
    await bar(page).locator('[data-step-form] [data-action="step-region-clear"]').click();
    await regionIs(page, null);
    await regionIs(page, null);
});

test('↶ and ↷ in Compare put the region back for every screen, one set in Tracks too', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await twoTracks(page);
    await frame(page, 0.5, 1);
    await regionIs(page, 0.5, 1);
    await showView(page, 'tracks');
    await frame(page, 1, 1.4);
    await regionIs(page, 1, 1.4);
    await bar(page).locator('[data-action="step-undo"]').click();
    await regionIs(page, 0.5, 1);
    await bar(page).locator('[data-action="step-redo"]').click();
    await regionIs(page, 1, 1.4);
});

test('the region compared ends with the recording being compared, not with a shorter one in slot 1', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const paths = await twoTracks(page, [1, 2]);
    const role = page.locator(`.track-header details.role-chip[data-file-path="${paths[1]}"]`);
    await role.locator('summary').click();
    await role.locator('[data-action="track-role-set"][data-slot="2"]').click();
    await frame(page, 0.5, 1.5);
    await showView(page, 'compare');
    const stage = page.locator('.track-stage');
    const why = 'Rule: the region is computed as far as the recording being compared has it (docs/display-rules/R06.md, 区間は一つ). Fix: reached in src/webview/runtime/tracks/regionInView.ts';
    // (The one just given a role is the one compared.)
    await expect(stage, why).toHaveAttribute('data-region', '0.50–1.50');
    await page.keyboard.press('1');
    await expect(stage, why).toHaveAttribute('data-region', '0.50–1.00');
    await page.keyboard.press('2');
    await expect(stage, why).toHaveAttribute('data-region', '0.50–1.50');
});

test('a role given in Tracks, Compare opened and 1 pressed at once: it compares slot 1 and gives no role (#1250)', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    const paths = await twoTracks(page);
    const chip = page.locator(`.track-header details.role-chip[data-file-path="${paths[1]}"]`);
    await chip.locator('summary').click();
    await chip.locator('[data-action="track-role-set"][data-slot="2"]').click();
    // The key comes in the very task the comparison is opened in, as it can where a frame takes long.
    await page.evaluate(stop => new Promise<void>(done => {
        new MutationObserver((_, observer) => {
            if (!document.body.classList.contains('is-stage-view')) return;
            observer.disconnect();
            for (const type of ['keydown', 'keyup']) (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, { key: '1', bubbles: true, cancelable: true }));
            done();
        }).observe(document.body, { attributes: true, attributeFilter: ['class'] });
        document.querySelector<HTMLElement>(stop)!.click();
    }), VIEW_SWITCH.compare);
    const why = 'Rule: the side left takes no keys (a digit in Compare compares that slot). Fix: show() in src/webview/runtime/compare/comparisonView.ts';
    await expect(page.locator('.track-stage'), why).toHaveAttribute('data-compared', '1');
    await expect(chip.locator('.role-chip-face'), why).toHaveAttribute('data-role', '2');
});

for (const by of ['pointer', 'Space'] as const) test(`＋ pressed (${by}) as the step bar changes still opens its menu (#1327)`, async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await twoTracks(page);
    await showView(page, 'compare');
    const add = bar(page).locator('[data-action="step-add"]:visible').last();
    if (by === 'pointer') { await add.hover(); await page.mouse.down(); }
    else { await add.focus(); await page.keyboard.down('Space'); }
    // The bar changes under the press, as when an answer comes just then: the region's chip is new.
    await frame(page, 0.5, 1);
    await page.evaluate(() => new Promise(done => { requestAnimationFrame(() => requestAnimationFrame(done)); }));
    if (by === 'pointer') await page.mouse.up(); else await page.keyboard.up('Space');
    await expect(bar(page).locator('[data-step-menu-filter]'), 'Rule: the bar is not drawn anew under a press. Fix: attachStepGrip in src/webview/runtime/steps/stepGestures.ts').toBeFocused();
    await page.keyboard.press('Escape');
    await expect(chip(page), 'what waited is drawn').toHaveCount(1);
});

test('▶ on a recording the region has nothing of plays nothing and says so; one it has plays', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    /** Silence of that length, 8 bit at 8 kHz. */
    const silence = (seconds: number): string => {
        const head = Buffer.alloc(44), size = 8000 * seconds;
        head.write('RIFF', 0); head.writeUInt32LE(36 + size, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
        head.writeUInt32LE(8000, 24); head.writeUInt32LE(8000, 28); head.writeUInt16LE(1, 32); head.writeUInt16LE(8, 34); head.write('data', 36); head.writeUInt32LE(size, 40);
        return `data:audio/wav;base64,${Buffer.concat([head, Buffer.alloc(size, 128)]).toString('base64')}`;
    };
    const why = 'Rule: a recording with nothing in the region is not played, from its beginning least of all (docs/display-rules/R06.md, 区間は一つ). Fix: outsideRegion in src/webview/runtime/tracks/trackSounds.ts';
    const paths = await twoTracks(page, [1, 2], [silence(1), silence(2)]);
    await frame(page, 1.2, 1.8);
    // Audio that says whether it plays, without a sound device.
    const quiet = (): Promise<void> => page.evaluate(() => document.querySelectorAll('audio').forEach(audio => {
        let paused = true;
        Object.defineProperty(audio, 'paused', { configurable: true, get: () => paused });
        audio.play = async () => { paused = false; };
        audio.pause = () => { paused = true; };
    }));
    await quiet();
    const playing = (): Promise<number> => page.evaluate(() => [...document.querySelectorAll('audio')].filter(audio => !audio.paused).length);
    const press = (path: string): Promise<void> => page.locator(`.track-row[data-file-path="${path}"] [data-action="toggle-playback"]`).first().click();
    await press(paths[0]);
    await expect(page.locator('#hint-footer'), why).toHaveText(STR.nothingInFrame.replace('{name}', paths[0].split('/').at(-1)!));
    expect(await playing(), why).toBe(0);
    await press(paths[1]);
    await expect.poll(playing, why).toBe(1);
    // The other pressed while this one sounds: it stops, as a press on another recording always does.
    await press(paths[0]);
    await expect.poll(playing, why).toBe(0);
    // One file as two tracks, the second a second later: each is asked by its own place on the time axis.
    await page.evaluate(({ path, audioSource }) => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: [0, 1].map(() => ({
        filePath: path, fileName: path.split('/').at(-1), audioSource, sampleRateHz: 16000, durationSeconds: 1, channelCount: 1, sampleCount: 16000,
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
    })) } })), { path: paths[0], audioSource: silence(1) });
    const twice = page.locator(`.track-row[data-file-path="${paths[0]}"]`);
    await expect(twice).toHaveCount(2);
    await twice.nth(1).locator('details.track-more summary').click();
    await twice.nth(1).locator('[data-action="offset-edit"]').click();
    await twice.nth(1).locator('.track-offset-input').fill('1000');
    await page.keyboard.press('Enter');
    await expect(twice.nth(1).locator('.track-offset-val')).toContainText('1.000');
    await frame(page, 1.2, 1.8);
    await quiet();
    await twice.nth(0).locator('[data-action="toggle-playback"]').click();
    expect(await playing(), why).toBe(0);
    await twice.nth(1).locator('[data-action="toggle-playback"]').click();
    await expect.poll(playing, `${why} (the pressed track's own offset)`).toBe(1);
});

test('the region keeps its seconds when a track is moved in time', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await twoTracks(page);
    await frame(page, 0.5, 1);
    await act(page, [{ action: 'set-track-offset', trackIndex: 1, payload: { offsetSeconds: 1 } }]);
    await regionIs(page, 0.5, 1);
});

test('Esc closes a track\'s … menu alone: the region stays, and the focus is back on its button (#1200)', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await twoTracks(page);
    await showView(page, 'tracks');
    await frame(page, 0.5, 1);
    await showView(page, 'tracks');
    const more = page.locator('details.track-more').first(), button = more.locator('summary');
    await button.click();
    await expect(more).toHaveAttribute('open', '');
    await page.keyboard.press('Escape');
    await expect(more, 'Rule: one Esc closes one thing, the front one (docs/design-spec.md). Fix: the popover layer in trackLaneActions.ts').not.toHaveAttribute('open', '');
    await expect(button).toBeFocused();
    await regionIs(page, 0.5, 1);
    // Opened with the keys, a second track's menu closes the first: the one Esc closes is the one at hand.
    await showView(page, 'tracks');
    const next = page.locator('details.track-more').nth(1);
    const oneOpen = 'Rule: one track menu is open at a time, the one opened last (#1200). Fix: the click listener on the menus\' buttons in trackLaneActions.ts';
    // (Both before the browser tells of the first one's opening, as on a page busy drawing: #1250.)
    await page.evaluate(() => { for (const summary of [...document.querySelectorAll<HTMLElement>('details.track-more > summary')].slice(0, 2)) summary.click(); });
    await page.evaluate(() => new Promise(done => { setTimeout(done, 100); }));
    expect(await page.locator('details.track-more').evaluateAll(menus => menus.map(menu => (menu as HTMLDetailsElement).open)), oneOpen).toEqual([false, true]);
    await page.keyboard.press('Escape');
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(more).toHaveAttribute('open', '');
    await next.locator('summary').focus();
    await page.keyboard.press('Enter');
    await expect(next).toHaveAttribute('open', '');
    await expect(more, oneOpen).not.toHaveAttribute('open', '');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    await expect(next).not.toHaveAttribute('open', '');
    await expect(next.locator('summary')).toBeFocused();
    // Left open on the way to another view, it takes no Esc there.
    await showView(page, 'tracks');
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(more).toHaveAttribute('open', '');
    await viewSwitch(page, 'compare').dispatchEvent('click');
    await expect(viewSwitch(page, 'compare')).toHaveAttribute('aria-checked', 'true');
    await expect(button).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(viewSwitch(page, 'compare'), 'Esc leaves the comparison').toHaveAttribute('aria-checked', 'false');
});

test('Compare\'s recipe menu saves the steps on the bar, and the file opened again gives the same steps and region (#1150)', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await twoTracks(page);
    await frame(page, 0.5, 1);
    await regionIs(page, 0.5, 1);
    const chips = bar(page).locator('.step-chip');
    await bar(page).locator('[data-action="step-preset-open"]').click();
    await bar(page).locator('[data-preset="octave"]').click();
    const steps = await chips.allTextContents();
    await bar(page).locator('[data-action="step-preset-open"]').click();
    await page.keyboard.press('End');
    const save = bar(page).locator('[data-action="step-save-recipe"]');
    await expect(save, 'the menu\'s last item, reached with the keys').toBeFocused();
    await page.keyboard.press('Enter');
    await expect(bar(page).locator('[data-step-preset-menu]')).toHaveCount(0);
    const files = async () => (await posted(page)).filter(message => message.type === 'save-file') as unknown as Array<{ name: string; text: string }>;
    await expect.poll(async () => (await files()).length).toBe(1);
    const [file] = await files();
    expect(file.name).toBe(`${STR.presetOctaveName}.recipe.json`);
    // Another chain, then the file: the saved steps are back, on the same region.
    await bar(page).locator('[data-action="step-preset-open"]').click();
    await bar(page).locator('[data-preset="spectrogram"]').click();
    await expect(chips).not.toHaveText(steps);
    await openFile(page, file.name, JSON.parse(file.text));
    // (The compared rows are channel 1 of recordings of two: the file, as the folder's, names that channel first.)
    await expect(chips).toHaveText([steps[0], 'get_channel', ...steps.slice(1)]);
    // A step that is off is not in the file (wandas has none), and the page says which.
    await pressStepTool(chips.filter({ hasText: STR.stepAWeighting }), 'step-bypass');
    await bar(page).locator('[data-action="step-preset-open"]').click();
    await save.click();
    await expect.poll(async () => (await files()).length).toBe(2);
    const [, second] = await files();
    expect(second.text).not.toContain('a_weighting');
    expect(second.name, 'Rule: a saved Recipe is named as the button names the chain. Fix: recipeName in stepBar.ts').toBe(`${STR.stepPresetEdited.replace('{name}', STR.presetOctaveName)}.recipe.json`);
    await expect(page.locator('body'), 'Rule: a step left out of a saved Recipe is said (#1150). Fix: saveRecipe in comparisonReport.ts')
        .toContainText(STR.stepsSavedWithout.replace('{name}', second.name).replace('{steps}', STR.stepAWeighting));
    await regionIs(page, 0.5, 1);
});

test('a chain with a step that cannot run is saved without it, and the step is named (#1150)', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await twoTracks(page);
    await frame(page, 0.5, 1);
    await regionIs(page, 0.5, 1);
    // A low-pass above half the recordings' rate (16 kHz), as a chain made for faster recordings has it.
    const recipe = recipeFile() as unknown as { nodes: Array<{ id: string; operation: string; version: number; inputs: string[]; params: unknown }> };
    const at = recipe.nodes.findIndex(node => node.operation === 'wandas.frame.time_slice'), slice = recipe.nodes[at];
    recipe.nodes.forEach(node => { node.inputs = node.inputs.map(id => (id === slice.id ? 'node-low' : id)); });
    recipe.nodes.splice(at + 1, 0, { id: 'node-low', operation: 'wandas.audio.lowpass_filter', version: 1, inputs: [slice.id], params: { $type: 'map', entries: [['cutoff', 20000]] } });
    await openFile(page, 'fast.recipe.json', recipe);
    await expect(bar(page).locator('.step-chip', { hasText: 'LPF 20' })).toBeVisible();
    await bar(page).locator('[data-action="step-preset-open"]').click();
    await bar(page).locator('[data-action="step-save-recipe"]').click();
    const files = async () => (await posted(page)).filter(message => message.type === 'save-file') as unknown as Array<{ name: string; text: string }>;
    await expect.poll(async () => (await files()).length, 'Rule: a step that cannot run is left out of a saved Recipe, and does not stop the save (#1150). Fix: saveRecipe in trackStageMode.ts').toBe(1);
    const [file] = await files();
    expect(file.text).not.toContain('lowpass_filter');
    // (The steps after it do not run either: the file is the part of the chain that does.)
    expect(file.text).toContain('highpass_filter');
    await expect(page.locator('body')).toContainText(STR.stepsSavedWithout.replace('{name}', file.name).replace('{steps}', `LPF 20000 Hz, ${STR.stepAverage}`));
});

test('a chain with a coherence against the base slot, saved from the recipe menu, opens again (#1150)', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await twoTracks(page);
    await frame(page, 0.5, 1);
    await regionIs(page, 0.5, 1);
    const chips = bar(page).locator('.step-chip');
    await pressStepTool(chips.filter({ hasText: STR.stepAverage }), 'step-remove');
    await bar(page).locator('[data-action="step-add"]').click();
    await bar(page).locator('[data-step-menu-filter]').fill('coherence');
    await bar(page).locator('.step-menu-item[data-op="wandas.audio.coherence"]').click();
    const coherence = chips.filter({ hasText: 'coherence' }).first();
    await coherence.locator('[data-action="step-settings"]').click();
    await bar(page).locator('[data-action="step-reference"][data-mode="slot"]').click();
    await page.keyboard.press('Escape');
    const steps = await chips.allTextContents();
    await bar(page).locator('[data-action="step-preset-open"]').click();
    await bar(page).locator('[data-action="step-save-recipe"]').click();
    const files = async () => (await posted(page)).filter(message => message.type === 'save-file') as unknown as Array<{ name: string; text: string }>;
    await expect.poll(async () => (await files()).length).toBe(1);
    const [file] = await files();
    expect(file.text).toContain('concat_frame');
    await bar(page).locator('[data-action="step-preset-open"]').click();
    await bar(page).locator('[data-preset="octave"]').click();
    await expect(coherence).toHaveCount(0);
    await openFile(page, file.name, JSON.parse(file.text));
    await expect(chips, 'Rule: a Recipe that Save this recipe… writes opens again as its chain (#1150). Fix: withoutBaseInput in channelSelection.ts')
        .toHaveText([steps[0], 'get_channel', ...steps.slice(1)]);
    await regionIs(page, 0.5, 1);
});

/** Opens a Recipe file from the step bar's recipe menu. */
async function openFile(page: Page, name: string, recipe: unknown): Promise<void> {
    await bar(page).locator('[data-action="step-preset-open"]').click();
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.locator('[data-action="step-open-recipe"]').click()]);
    await chooser.setFiles({ name, mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(recipe)) });
}

test('a Recipe opened with a range makes it the region on every screen, ↶ takes it back; one without leaves the region', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await twoTracks(page);
    await frame(page, 0.5, 1);
    await regionIs(page, 0.5, 1);
    const recipe = recipeFile();
    await openFile(page, 'whole.recipe.json', recipe);
    await expect(page.locator('body')).toContainText(STR.recipeOpened.replace('{name}', 'whole.recipe.json'));
    await regionIs(page, 0.5, 1);
    const slice = recipe.nodes.find(node => node.operation === 'wandas.frame.time_slice')!;
    slice.params.entries = [['end', 1.6], ['start', 1.2]];
    await openFile(page, 'cut.recipe.json', recipe);
    await expect(page.locator('body')).toContainText('cut.recipe.json');
    await regionIs(page, 1.2, 1.6);
    await bar(page).locator('[data-action="step-undo"]').click();
    await regionIs(page, 0.5, 1);
    slice.params.entries = [['end', 6], ['start', 5]];
    await openFile(page, 'late.recipe.json', recipe);
    await expect(page.locator('body'), 'Rule: a Recipe whose range begins past the recordings\' end does not open and says where they end. Fix: src/webview/runtime/compare/recipeFiles.ts').toContainText(STR.typedOutside.split('{end}')[0].trim());
    await regionIs(page, 0.5, 1);
});

test('a Recipe with two regions does not open and says why: the chain and the region stay', async ({ page }) => {
    test.skip(!scanned, 'no Python backend with wandas for the entry100 fixture');
    await twoTracks(page);
    await frame(page, 0.5, 1);
    await regionIs(page, 0.5, 1);
    const recipe = recipeFile() as unknown as { nodes: Array<{ id: string; operation: string; inputs: string[] }> };
    const at = recipe.nodes.findIndex(node => node.operation === 'wandas.frame.time_slice'), slice = recipe.nodes[at];
    for (const node of recipe.nodes) node.inputs = node.inputs.map(id => (id === slice.id ? 'node-9' : id));
    recipe.nodes.splice(at + 1, 0, { ...slice, id: 'node-9', inputs: [slice.id] });
    const chips = await bar(page).locator('.step-chip').allTextContents();
    await openFile(page, 'two.recipe.json', recipe);
    await expect(page.locator('body')).toContainText(STR.recipeOpenRegions.replace('{name}', 'two.recipe.json'));
    expect(await bar(page).locator('.step-chip').allTextContents()).toEqual(chips);
    await regionIs(page, 0.5, 1);
});
