/**
 * The browser version's theme: the operating system's light or dark setting, followed while the page is open
 * (docs/design-spec.md, D06). A browser that does not say gets the dark one. In VS Code the theme is VS Code's, which
 * writes its kind on the body itself, so this is not called there.
 */
export function followSystemTheme(body: HTMLElement, media: ((query: string) => MediaQueryList) | undefined): void {
    const light = media?.('(prefers-color-scheme: light)');
    const write = (): void => { if (light?.matches) body.dataset.themeKind = 'light'; else delete body.dataset.themeKind; };
    write();
    light?.addEventListener('change', write);
}
