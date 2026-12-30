import { expect, test, type Locator } from './canvasAudit';
import { buildUiSmokeSelectionHtml } from './buildHtml';
import { entry100Results, openEntry } from './entryHelpers';

const ground = (locator: Locator): Promise<string> => locator.evaluate(element => getComputedStyle(element).backgroundColor);

test('beside the button that warns of the Python environment the words are said at the bottom at every width, clear of it', async ({ page }) => {
    await openEntry(page, entry100Results()!);
    await expect(page.locator('body')).toHaveClass(/has-bottom-controls/u);
    await page.evaluate(() => {
        const button = document.getElementById('selection-python-environment') ?? document.getElementById('selection-toolbar')!.appendChild(document.createElement('button'));
        button.id = 'selection-python-environment';
        button.className = 'tb-btn is-warning';
        document.getElementById('hint-footer')!.textContent = 'Drag: zoom into the box';
    });
    for (const width of [1360, 1720, 2000]) {
        await page.setViewportSize({ width, height: 900 });
        const hint = (await page.locator('#hint-footer').boundingBox())!;
        expect(hint.width, `Rule: a hint has room to be read (${width} px). Fix: bottomStyles.ts ONE_BAR`).toBeGreaterThan(300);
        expect(hint.y, `not over the button that warns (${width} px)`).toBeGreaterThan(800);
    }
});

test('what became of an opened file or an export is read clear of every button, with a hint shown too', async ({ page }) => {
    await openEntry(page, entry100Results()!);
    await expect(page.locator('body')).toHaveClass(/has-bottom-controls/u);
    for (const width of [900, 1200, 1360, 1400, 1479, 1480, 2000]) {
        await page.setViewportSize({ width, height: 900 });
        // (The host's line is the browser version's, staticFooter.ts; one bar only, as below it has a row of its own.)
        for (const [hint, host] of [['', false], ['Drag: zoom into the box', false], ...(width >= 1360 ? [['', true], ['Drag: zoom into the box', true]] as const : [])] as const) {
            const wrong = await page.evaluate(({ hint: words, host: byHost }) => {
                document.getElementById('hint-footer')!.textContent = words;
                const status = document.getElementById('task-status')!;
                document.querySelector('[data-browser-about-bar]')?.remove();
                const bar = document.createElement('div');
                bar.dataset.browserAboutBar = '';
                bar.innerHTML = '<span role="status" data-tone="said"></span>';
                if (byHost) document.getElementById('app-footer')!.append(bar);
                const said = byHost ? bar.firstElementChild as HTMLElement : status;
                status.hidden = byHost;
                status.dataset.state = 'failed';
                said.textContent = 'a-recording-of-the-gearbox-2026.json is not a wandas recipe';
                const box = said.getBoundingClientRect();
                const covers = (other: DOMRect): boolean => other.width > 0 && other.height > 0 && other.left < box.right && other.right > box.left && other.top < box.bottom && other.bottom > box.top;
                const covered = [...document.querySelectorAll('button, summary, input, select')].filter(element => element.checkVisibility() && covers(element.getBoundingClientRect())).map(element => element.id || element.className);
                if (words && covers(document.getElementById('hint-footer')!.getBoundingClientRect())) covered.push('the hint');
                return said.scrollWidth > said.clientWidth + 1 || said.scrollHeight > said.clientHeight + 1 ? [...covered, 'cut'] : covered;
            }, { hint, host });
            await page.locator('#task-status').evaluate(element => { element.textContent = 'very-long-name '.repeat(20); });
            const help = (await page.locator('#help-open-btn').boundingBox())!;
            expect(help.x + help.width, `Rule: Help stays on the page beside words of any length (${width} px). Fix: bottomStyles.ts #task-status`).toBeLessThanOrEqual(width);
            expect(wrong, `Rule: a passing word covers nothing that is used (docs/design-spec.md, D01; ${width} px, hint "${hint}"${host ? ', the host\'s line' : ''}). Fix: bottomStyles.ts ONE_BAR`).toEqual([]);
        }
    }
});

test('an open menu\'s button keeps the ground of what is open with the pointer elsewhere', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
    for (const menu of ['#add-menu', '#tb-more-menu']) {
        const button = page.locator(`${menu} > summary`);
        await page.mouse.move(700, 600);
        const closed = await ground(button);
        await page.locator(menu).evaluate(element => { (element as HTMLDetailsElement).open = true; });
        expect(await ground(button), `Fix: toolbarStyles.ts, the grounds of a bar's buttons (${menu})`).not.toBe(closed);
        await page.locator(menu).evaluate(element => { (element as HTMLDetailsElement).open = false; });
    }
});

test('a role\'s number in the table is read on its colour in the light theme too', async ({ page }) => {
    await openEntry(page, entry100Results()!);
    const ink = await page.evaluate(() => {
        document.body.className = document.body.className.replace(/vscode-\w+/u, '');
        document.body.classList.add('vscode-light');
        const badge = document.createElement('span');
        badge.className = 'entry-badge entry-slot-2';
        document.body.append(badge);
        const style = getComputedStyle(badge);
        return [style.backgroundColor, style.color];
    });
    expect(ink, 'Fix: entryTableStyles.ts, --entry-slot-2-ink (roleColors.ts inkOnRole)').toEqual(['rgb(76, 29, 149)', 'rgb(255, 255, 255)']);
});

test('a button that warns or records keeps its colour with the pointer over it', async ({ page }) => {
    await page.setViewportSize({ width: 1400, height: 900 });
    await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
    for (const state of ['is-warning', 'is-recording']) {
        const button = page.locator('#add-menu > summary');
        await button.evaluate((element, name) => element.classList.add(name), state);
        await page.mouse.move(700, 600);
        const rest = await ground(button);
        await button.hover();
        expect(await ground(button), `Fix: toolbarStyles.ts, the ground under the pointer (${state})`).toBe(rest);
        await button.evaluate((element, name) => element.classList.remove(name), state);
    }
});

test('in forced colours the ring of a focused plot is inside the box that cuts it', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    await page.setContent(buildUiSmokeSelectionHtml(), { waitUntil: 'domcontentloaded' });
    const offset = await page.evaluate(() => {
        const box = document.createElement('div');
        box.className = 'track-row-figure';
        box.innerHTML = '<canvas data-figure tabindex="0"></canvas>';
        document.body.append(box);
        const canvas = box.firstElementChild as HTMLCanvasElement;
        canvas.focus({ focusVisible: true } as FocusOptions);
        return canvas.matches(':focus-visible') ? getComputedStyle(canvas).outlineOffset : 'no ring';
    });
    expect(offset, 'Fix: baseStyles.ts, the forced colours\' focus ring').toBe('-2px');
});
