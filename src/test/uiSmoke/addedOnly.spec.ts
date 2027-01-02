import { expect, test, type Page } from '@playwright/test';
import { fillTemplate, getStrings } from '../../shared/i18n/strings';
import { BROWSER_LIMITS } from '../../shared/protocol/generated/browserLimits';
import { openStaticPage, tinyWav } from './staticPage';
import { showView } from './viewSwitch';

const STR = getStrings('en'), LIMIT = BROWSER_LIMITS.maxSources;
const RULE = 'Rule: × and a role are of recordings that are tracks; the ones left out are named in a line that stays until it is closed (docs/display-rules.md R1). Fix: leftOut in src/webview/runtime/web/staticSources.ts, notAdded in src/webview/runtime/entry/entryRuntime.ts';
const note = (page: Page) => page.locator('#left-out-note');
const rowOf = (page: Page, name: string) => page.locator(`.entry-row[data-key$="${name}"]`);
/** The recordings the list marks as added (× or a role), and those with a track. */
const marked = (page: Page): Promise<string[]> => page.locator('.entry-row').evaluateAll(rows => rows
    .filter(row => row.querySelector('[data-action="entry-row-track"]')?.getAttribute('aria-checked') === 'true' || row.querySelector('[data-action="entry-row-slot"].is-on'))
    .map(row => row.getAttribute('data-key')!.split('/').pop()!).sort());
const drawn = (page: Page): Promise<string[]> => page.locator('.track-row').evaluateAll(rows => rows.map(row => row.textContent.match(/[\w-]+\.wav/u)?.[0] ?? '').sort());
async function agrees(page: Page, message: string): Promise<void> {
    await expect.poll(async () => (await marked(page)).join(), { message: `${message}. ${RULE}` }).toBe((await drawn(page)).join());
    expect((await drawn(page)).length, message).toBe(LIMIT);
}
const notAdded = (added: number, names: string[]): string => fillTemplate(added ? STR.leftOutSome : STR.leftOutNone, {
    added, count: names.length, names: names.join(', '), reasons: fillTemplate(STR.browserAggregateLimit, { count: LIMIT }),
});

test('twelve recordings added where eight can be: only the eight drawn are marked, the line says which four are not and stays; so it is with a role given, and with files opened at once (#1565)', async ({ page }) => {
    await openStaticPage(page);
    await page.locator('#empty-state [data-sample-set="inspect"]').click();
    // (The set's tour arranges the list as it starts: gone on before it, the rows stand grouped.)
    await expect(page.locator('#sample-note')).toBeVisible();
    await showView(page, 'table');
    await expect(rowOf(page, 'fan-12.wav')).toBeVisible();
    await page.locator('[data-action="entry-tracks-all"]').click();
    await expect(note(page)).toContainText(notAdded(7, ['fan-09.wav', 'fan-10.wav', 'fan-11.wav', 'fan-12.wav']));
    await agrees(page, '＋ in the head of the list');
    // The line covers nothing and stays through another arrangement, until its ✕.
    for (const view of ['tiles', 'table'] as const) { await showView(page, view); await expect(note(page), RULE).toBeVisible(); }
    const line = (await note(page).boundingBox())!, screen = (await page.locator('#entry-screen').boundingBox())!;
    expect(screen.y, 'Fix: --sample-note-height (src/webview/runtime/common/sampleNote.ts) is of both lines').toBeGreaterThanOrEqual(line.y + line.height - 1);
    await note(page).locator('[data-action="left-out-close"]').click();
    await expect(note(page)).toBeHidden();
    // A role for a ninth: it is no track, so it has no role either.
    await rowOf(page, 'fan-12.wav').locator('[data-action="entry-row-slot"][data-slot="1"]').click();
    await expect(note(page)).toContainText(notAdded(0, ['fan-12.wav']));
    await agrees(page, 'a role given to a ninth recording');
    await expect(page.locator('#bottom-controls [data-action="role-chip"]').nth(1), RULE).toHaveClass(/is-empty/u);
    // With the role another's, that one has it again, and so has the base (#1575).
    const chip = (slot: number) => page.locator('#bottom-controls [data-action="role-chip"]').nth(slot), cell = (name: string, slot: number) => rowOf(page, name).locator(`[data-action="entry-row-slot"][data-slot="${slot}"]`);
    for (const [name, slot] of [['fan-02.wav', 0], ['fan-03.wav', 1]] as const) { await cell(name, slot).click(); await expect(chip(slot)).toContainText(name.slice(0, 6)); }
    for (const [name, slot, had] of [['fan-11.wav', 0, 'fan-02'], ['fan-12.wav', 1, 'fan-03']] as const) {
        await cell(name, slot).click();
        await expect(note(page)).toContainText(notAdded(0, [name]));
        await expect(chip(slot), 'Rule: a recording that could not be added changes nothing of the comparison (docs/display-rules.md R1). Fix: notAdded in src/webview/runtime/entry/entryCompared.ts').toContainText(had);
        await agrees(page, `${slot} given to a ninth recording`);
    }
    // One taken off leaves room: what is added next is, and the line goes.
    await rowOf(page, 'fan-02.wav').locator('[data-action="entry-row-track"]').click();
    await rowOf(page, 'fan-12.wav').locator('[data-action="entry-row-track"]').click();
    await expect(note(page)).toBeHidden();
    await agrees(page, 'one taken off, another added');
});

test('ten files opened at once in the browser version: the eight that are tracks are marked, and the line names the other two (#1565)', async ({ page }) => {
    await openStaticPage(page);
    const names = Array.from({ length: LIMIT + 2 }, (_, index) => `s-${String(index + 1).padStart(2, '0')}.wav`);
    await page.locator('input[type="file"]:not([webkitdirectory]):not([data-entry-csv-input])').first().setInputFiles(names.map(name => ({ name, mimeType: 'audio/wav', buffer: tinyWav() })));
    await expect(note(page)).toContainText(notAdded(LIMIT, names.slice(LIMIT)));
    await expect(page.getByRole('status').filter({ hasText: fillTemplate(STR.browserAggregateLimit, { count: LIMIT }) }), 'Rule: a failure is read out once: the status line does, the line under the top row is no live region. Fix: left-out-note in src/webview/runtime/common/selectionLayoutHtml.ts').toHaveCount(1);
    await showView(page, 'table');
    await agrees(page, 'files opened at once');
});

test('six pairs compared one after another: where the 8 tracks are taken, one press on the line takes off those without a number and goes on with the pair asked for, in Compare, Table and Tiles (#1579)', async ({ page }) => {
    test.setTimeout(150_000);
    const rule = 'Rule: where no track is left and some have no number, the line on what was not added offers to take those off, and what was asked for comes with its number (docs/display-rules.md R1). Fix: makeRoom in src/webview/runtime/entry/entryCompared.ts, drawn in src/webview/runtime/tracks/trackRoles.ts';
    const chip = (slot: number) => page.locator('#bottom-controls [data-action="role-chip"]').nth(slot), fan = (n: number): string => `fan-${String(n).padStart(2, '0')}`;
    const room = note(page).locator('[data-action="left-out-room"]');
    for (const view of ['compare', 'table', 'tiles'] as const) {
        await openStaticPage(page);
        await page.locator('#empty-state [data-sample-set="inspect"]').click();
        await showView(page, 'table');
        await expect(rowOf(page, 'fan-12.wav')).toBeVisible();
        // (The set starts with some of them as tracks: read first, then taken off.)
        await expect.poll(async () => { const on = (await marked(page)).length; return on > 0 && (await drawn(page)).length === on; }, { timeout: 15_000 }).toBe(true);
        for (const name of await marked(page)) await rowOf(page, name).locator('[data-action="entry-row-track"]').click();
        await expect.poll(async () => (await drawn(page)).length).toBe(0);
        const cell = (n: number, slot: number) => (view === 'tiles' ? page.locator(`.entry-tile[data-key$="${fan(n)}.wav"] [data-slot="${slot}"]`) : rowOf(page, `${fan(n)}.wav`).locator(`[data-action="entry-row-slot"][data-slot="${slot}"]`));
        if (view === 'tiles') await showView(page, view);
        for (let pair = 0; pair < 6; pair++) {
            for (const slot of [0, 1]) await cell(pair * 2 + 1 + slot, slot).click();
            if (pair === 0 && view === 'compare') await showView(page, view);
            if (pair === 4) {
                await expect(room, `${view}. ${rule}`).toHaveText(fillTemplate(STR.looseMakeRoom, { n: 6, names: 'fan-09.wav, fan-10.wav' }), { timeout: 15_000 });
                if (process.env.AWA_SHOT) await page.screenshot({ path: `${process.env.AWA_SHOT}/room-${view}.png` });
                await room.click();
            }
            for (const slot of [0, 1]) await expect(chip(slot), `${view}, pair ${pair + 1}. ${rule}`).toContainText(fan(pair * 2 + 1 + slot), { timeout: 15_000 });
            await expect.poll(async () => (await drawn(page)).filter(name => [1, 2].some(at => name.startsWith(fan(pair * 2 + at)))).length, { message: `${view}, pair ${pair + 1}. ${rule}`, timeout: 15_000 }).toBe(2);
        }
        await expect(note(page), rule).toBeHidden();
        expect((await drawn(page)).length, `${view}. ${rule}`).toBe(6);
    }
});
