import { readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { openEntry, type ScannedFile } from './entryHelpers';
import { useVscodeTheme, VSCODE_THEMES, wordsOn, type ThemeKind, type Words } from './vscodeThemes';
import { showView } from './viewSwitch';

/**
 * Words on the grounds the page itself paints (a filled button, a control that is on) are read in every kind of
 * VS Code theme, with VS Code's own style for a webview's elements in the page: the colours come from the theme there,
 * so a pair that reads well in one kind can be unreadable in another.
 */
const RULE = 'Rule: words and numbers are read at 4.5:1 or more on their ground in the light, the dark and both high-contrast themes (docs/display-rules.md R5). Fix: src/webview/runtime/common/baseStyles.ts, ';
const KINDS = Object.keys(VSCODE_THEMES) as ThemeKind[];
const FILES: ScannedFile[] = Array.from({ length: 4 }, (_, at) => ({ filePath: `/w/line/fan-0${at + 1}.wav`, result: { ok: true, input: { channels: ['L'], durationS: 2, fs: 16000 } } }));
const faint = (words: Words[]): string[] => words.filter(word => word.ratio < 4.5).map(word => `${word.of} "${word.text}": ${word.ink} on ${word.ground}, ${word.ratio}:1`);

/** The folder's table over the window, its first two recordings in the roles 0 and 1. */
async function openTable(page: Page): Promise<void> {
    await page.setViewportSize({ width: 1400, height: 900 });
    const recipe = JSON.parse(readFileSync(path.resolve(__dirname, '..', '..', '..', 'src', 'test', 'fixtures', 'filteredSpectrum.recipe.json'), 'utf8')) as Record<string, unknown>;
    await openEntry(page, FILES, { recipe, csv: { name: 'scores.csv', text: `file,score\n${FILES.map((file, at) => `${file.filePath.split('/').at(-1)},${0.2 * (at + 1)}`).join('\n')}\n` } });
    await page.keyboard.press('0');
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('1');
}

/** From the table into Compare with its Enter, the two recordings analysed: tracks of their own from then on. */
async function openTracks(page: Page): Promise<void> {
    await page.keyboard.press('Enter');
    await page.evaluate(paths => window.dispatchEvent(new MessageEvent('message', { data: { type: 'analysis-update', results: paths.map(filePath => ({
        filePath, fileName: filePath.split('/').at(-1), audioSource: '', sampleRateHz: 16000, durationSeconds: 2, channelCount: 1, sampleCount: 32000,
        channels: [{ label: 'L', peakAbsolute: 0.5, fullScale: true, waveform: { min: [-0.5, -0.4], max: [0.5, 0.4], minT: [0.1, 0.6], maxT: [0.4, 0.9], absolutePeak: 0.5 } }],
    })) } })), FILES.slice(0, 2).map(file => file.filePath));
    await expect(page.locator('.track-stage')).toBeVisible();
    await showView(page, 'tracks');
    await expect(page.locator('.track-row')).toHaveCount(2);
}

test('a key\'s mark, and every other word, on a filled button is read at 4.5:1 or more in VS Code\'s light, dark and high-contrast themes, whatever VS Code\'s own style gives a kbd (R5)', async ({ page }) => {
    const fix = `${RULE}.entry-primary kbd and .role-chip-item kbd (the button's own ink and ground, not VS Code's keybinding colours).`;
    const filled = '.entry-primary, .spec-pop-apply, .bc-play';
    await openTable(page);
    for (const kind of KINDS) {
        await useVscodeTheme(page, kind);
        const words = await wordsOn(page, filled);
        expect(words.map(word => word.text), 'Open Compare and its key, and Play, are in sight').toEqual(expect.arrayContaining(['Open Compare', 'Enter', 'Play']));
        expect(faint(words), `${kind}: ${fix}`).toEqual([]);
    }
    // A role's menu in Compare's legend: the role it has now stands on a ground of its own, its key beside it.
    await openTracks(page);
    await showView(page, 'compare');
    await page.locator('[data-stage-legend] .role-chip > summary').first().click();
    await expect(page.locator('.role-chip-item.is-current kbd').first()).toBeVisible();
    for (const kind of KINDS) {
        await useVscodeTheme(page, kind);
        expect(faint(await wordsOn(page, '.role-chip-item')), `${kind}: ${fix}`).toEqual([]);
    }
});

/** Presses every switch of the arrangement that is off, as a user can, and says which are on then. */
async function allOn(page: Page): Promise<string[]> {
    const off = await page.locator('button[data-action][aria-pressed="false"]').evaluateAll(buttons => buttons
        .filter(button => { const at = button.getBoundingClientRect(); return !!at.width && button.contains(document.elementFromPoint(at.left + at.width / 2, at.top + at.height / 2)); })
        .filter(button => !(button as HTMLButtonElement).disabled && button.getAttribute('aria-disabled') !== 'true')
        .map(button => button.getAttribute('data-action')!));
    // (Not the playing ones: these recordings have no sound; and not what opens another page of the screen.)
    for (const action of new Set(off.filter(action => !['play-chosen', 'compare-play', 'stage-layout', 'entry-row-play', 'toggle-playback', 'record-audio'].includes(action)))) {
        // (Where it still is: a press may take another switch away.)
        await page.evaluate(name => document.querySelector<HTMLElement>(`button[data-action="${name}"][aria-pressed="false"]`)?.click(), action);
    }
    await page.mouse.move(2, 2);
    return page.locator(`${ON}`).evaluateAll(elements => elements.filter(element => element.checkVisibility()).map(element => element.getAttribute('data-action') ?? element.className));
}
/** Everything that says "on": pressed, chosen, active, playing, being recorded, an open menu's button, a menu's current entry. */
const ON = ':is(button, [role="radio"], [role="menuitemradio"]):is([aria-pressed="true"], [aria-checked="true"], [aria-expanded="true"], [aria-current], .is-active, .is-on, .is-playing, .is-recording, .is-current), details[open] > summary, .is-current > button';

test('every word of a control that is on is read at 4.5:1 or more in VS Code\'s light, dark and high-contrast themes, and on is still plain to see: buttons, menus, the switch and the bottom bar of every arrangement (R5)', async ({ page }) => {
    test.setTimeout(90_000);
    const fix = `${RULE}--accent-ink on --accent, --recording-ink on --recording, words on --rest.`;
    const checked = new Set<string>();
    const check = async (where: string): Promise<void> => {
        for (const kind of KINDS) {
            await useVscodeTheme(page, kind);
            const words = await wordsOn(page, `${ON}, #arrange-switch button, #bottom-controls button, .tb-menu[open] button, .entry-more[open] button, .bc-more[open] button`);
            words.forEach(word => checked.add(word.of));
            expect(faint(words), `${where}, ${kind}: ${fix}`).toEqual([]);
        }
    };
    /** What is painted at a control: its ground, border, shadow and weight, by which on and off are told apart. */
    const looks = (selector: string): Promise<string> => page.locator(selector).first().evaluate(element => { const style = getComputedStyle(element); return [style.backgroundColor, style.boxShadow, style.borderBottomColor, style.fontWeight].join(' '); });
    await openTable(page);
    for (const view of ['distribution', 'table', 'tiles'] as const) {
        await showView(page, view);
        await allOn(page);
        await check(view);
        await page.locator('#entry-more > summary').click();
        await check(`${view}, its … open`);
        await page.locator('#entry-more > summary').click();
    }
    await showView(page, 'table');
    await openTracks(page);
    const box = '#toolbar [data-action="zoom-drag"]';
    const off: string[] = [];
    for (const kind of KINDS) { await useVscodeTheme(page, kind); off.push(await looks(box)); }
    expect(await allOn(page)).toEqual(expect.arrayContaining(['link-scales', 'zoom-drag']));
    for (const [at, kind] of KINDS.entries()) { await useVscodeTheme(page, kind); expect(await looks(box), `${kind}: a switch that is on looks another than one that is off`).not.toBe(off[at]); }
    await check('tracks');
    // The ● of a take under way (recordingSession.ts sets the class; no microphone here).
    await page.locator('[data-action="record-audio"]').first().evaluate(button => button.classList.add('is-recording'));
    await check('tracks, recording');
    for (const menu of ['#tb-more-menu', '#add-menu', '#export-menu']) {
        await page.locator(`${menu} > summary`).click();
        await check(`tracks, ${menu} open`);
        await page.locator(`${menu} > summary`).click();
    }
    await showView(page, 'compare');
    await allOn(page);
    await check('compare');
    // Narrow: what has no room waits under the bottom bar's Details.
    await page.setViewportSize({ width: 500, height: 900 });
    await page.locator('.bc-more > summary').click();
    await check('compare, narrow, Details open');
    for (const of of ['link-scales', 'zoom-drag', 'record-audio', 'role-chip', 'entry-tiles-size', 'touch-plays']) expect([...checked], 'the controls in question were in sight').toContain(of);
});

