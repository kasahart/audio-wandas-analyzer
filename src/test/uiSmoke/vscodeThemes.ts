import type { Page } from '@playwright/test';

/** VS Code's four kinds of theme, as a webview sees them: the body's classes and the colours this page reads. */
export type ThemeKind = 'dark' | 'light' | 'high contrast dark' | 'high contrast light';
/** The colours of Dark Modern, Light Modern, Dark High Contrast and Light High Contrast that the page or VS Code's own webview style names. */
export const VSCODE_THEMES: Readonly<Record<ThemeKind, { body: string; colours: Readonly<Record<string, string>> }>> = {
    dark: { body: 'vscode-dark', colours: {
        'editor-background': '#1f1f1f', 'editor-foreground': '#cccccc', 'sideBar-background': '#181818', focusBorder: '#0078d4', descriptionForeground: '#9d9d9d', errorForeground: '#f85149',
        'keybindingLabel-foreground': '#cccccc', 'keybindingLabel-background': 'rgba(128, 128, 128, 0.17)', 'keybindingLabel-border': 'rgba(51, 51, 51, 0.6)', 'keybindingLabel-bottomBorder': 'rgba(68, 68, 68, 0.6)',
    } },
    light: { body: 'vscode-light', colours: {
        'editor-background': '#ffffff', 'editor-foreground': '#3b3b3b', 'sideBar-background': '#f8f8f8', focusBorder: '#005fb8', descriptionForeground: '#3b3b3b', errorForeground: '#f85149',
        'keybindingLabel-foreground': '#3b3b3b', 'keybindingLabel-background': 'rgba(221, 221, 221, 0.4)', 'keybindingLabel-border': 'rgba(204, 204, 204, 0.4)', 'keybindingLabel-bottomBorder': 'rgba(187, 187, 187, 0.4)',
    } },
    'high contrast dark': { body: 'vscode-high-contrast', colours: {
        'editor-background': '#000000', 'editor-foreground': '#ffffff', 'sideBar-background': '#000000', focusBorder: '#f38518', contrastBorder: '#6fc3df', descriptionForeground: 'rgba(255, 255, 255, 0.7)', errorForeground: '#f48771',
        'keybindingLabel-foreground': '#ffffff', 'keybindingLabel-background': 'transparent', 'keybindingLabel-border': '#6fc3df', 'keybindingLabel-bottomBorder': '#6fc3df',
    } },
    'high contrast light': { body: 'vscode-high-contrast vscode-high-contrast-light', colours: {
        'editor-background': '#ffffff', 'editor-foreground': '#292929', 'sideBar-background': '#ffffff', focusBorder: '#006bbd', contrastBorder: '#0f4a85', descriptionForeground: 'rgba(41, 41, 41, 0.7)', errorForeground: '#b5200d',
        'keybindingLabel-foreground': '#292929', 'keybindingLabel-background': 'transparent', 'keybindingLabel-border': '#0f4a85', 'keybindingLabel-bottomBorder': '#292929',
    } },
};

/** What VS Code writes at the head of every webview (its default style), for the elements this page has: a kbd gets the keybinding's own ink and ground. */
const VSCODE_DEFAULT_STYLE = `
    body { color: var(--vscode-editor-foreground); }
    kbd { background-color: var(--vscode-keybindingLabel-background); color: var(--vscode-keybindingLabel-foreground); border-style: solid; border-width: 1px; border-radius: 3px;
        border-color: var(--vscode-keybindingLabel-border); border-bottom-color: var(--vscode-keybindingLabel-bottomBorder); box-shadow: inset 0 -1px 0 var(--vscode-widget-shadow); vertical-align: middle; padding: 1px 3px; }`;

/** Shows the open page in a theme, as VS Code does when the theme is changed: its style, the body's classes and the colours. */
export async function useVscodeTheme(page: Page, kind: ThemeKind): Promise<void> {
    await page.evaluate(({ theme, style, every }) => {
        if (!document.getElementById('_defaultStyles')) {
            const element = document.createElement('style');
            element.id = '_defaultStyles';
            element.textContent = style;
            document.head.prepend(element);
        }
        document.body.classList.remove(...every);
        document.body.classList.add(...theme.body.split(' '));
        document.documentElement.removeAttribute('style');
        for (const [name, colour] of Object.entries(theme.colours)) document.documentElement.style.setProperty(`--vscode-${name}`, colour);
    }, { theme: VSCODE_THEMES[kind], style: VSCODE_DEFAULT_STYLE, every: [...new Set(Object.values(VSCODE_THEMES).flatMap(theme => theme.body.split(' ')))] });
    // (Two frames: a colour that runs through a transition is read once it has settled.)
    await page.evaluate(() => { for (const animation of document.getAnimations()) { try { animation.finish(); } catch { /* one that never ends */ } } });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
}

export interface Words { text: string; of: string; ink: string; ground: string; ratio: number }
/**
 * The words in sight inside the elements `selector` names, each with its ink and the ground behind it as painted
 * (every ancestor's ground and opacity laid over one another) and their contrast as WCAG 2 counts it. Left out as
 * docs/display-rules.md R5 does: what cannot be pressed (greyed), and the recordings' role colours (words in one, or on one).
 */
export const wordsOn = (page: Page, selector: string): Promise<Words[]> => page.evaluate(selector => {
    type Colour = [number, number, number, number];
    const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
    const read = (css: string): Colour => {
        pen.clearRect(0, 0, 1, 1);
        pen.fillStyle = css;
        pen.fillRect(0, 0, 1, 1);
        const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
        return [r, g, b, a / 255];
    };
    const over = (top: Colour, under: Colour): Colour => [0, 1, 2].map(at => top[at] * top[3] + under[at] * (1 - top[3])).concat(1) as Colour;
    const light = (colour: Colour): number => {
        const [r, g, b] = colour.map(part => (part / 255 <= 0.04045 ? part / 255 / 12.92 : ((part / 255 + 0.055) / 1.055) ** 2.4));
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const hex = (colour: Colour): string => `#${colour.slice(0, 3).map(part => Math.round(part).toString(16).padStart(2, '0')).join('')}`;
    const roles = ['--entry-base', '--entry-compare', '--entry-slot-2', '--entry-slot-3'].map(name => hex(read(getComputedStyle(document.body).getPropertyValue(name).trim())));
    const painted = (element: Element): { ink: Colour; ground: Colour } => {
        const chain: Element[] = [];
        for (let at: Element | null = element; at; at = at.parentElement) chain.unshift(at);
        const from = (at: number, under: Colour): { ink: Colour; ground: Colour } => {
            const style = getComputedStyle(chain[at]);
            const own = over(read(style.backgroundColor), under);
            const seen = at === chain.length - 1 ? { ink: over(read(style.color), own), ground: own } : from(at + 1, own);
            const fade = (colour: Colour): Colour => over([colour[0], colour[1], colour[2], Number(style.opacity)], under);
            return { ink: fade(seen.ink), ground: fade(seen.ground) };
        };
        return from(0, [255, 255, 255, 1]);
    };
    const found: Array<{ text: string; of: string; ink: string; ground: string; ratio: number }> = [];
    const taken = new Set<Node>();
    for (const element of document.querySelectorAll(selector)) {
        const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
        // (A field's words are its value, in no text node.)
        const nodes: Array<{ node: Node; holder: Element; text: string }> = element instanceof HTMLInputElement ? [{ node: element, holder: element, text: element.value.trim() }] : [];
        while (walker.nextNode()) nodes.push({ node: walker.currentNode, holder: walker.currentNode.parentElement!, text: walker.currentNode.textContent?.trim() ?? '' });
        for (const { node, holder, text } of nodes) {
            if (taken.has(node) || !text || !holder.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || holder.closest(':disabled, [aria-disabled="true"]')) continue;
            taken.add(node);
            const { ink, ground } = painted(holder);
            if (roles.includes(hex(read(getComputedStyle(holder).color))) || roles.includes(hex(ground)) || holder.closest('.role-chip-face, .role-chip-mark')) continue;
            const [low, high] = [light(ink), light(ground)].sort((a, b) => a - b);
            found.push({ text, of: (element.getAttribute('data-action') ?? element.className) || element.tagName, ink: hex(ink), ground: hex(ground), ratio: Math.round((high + 0.05) / (low + 0.05) * 100) / 100 });
        }
    }
    return found;
}, selector);
