/** Calls `changed` when the page goes from light to dark or back while it is open (VS Code changes the body's class). */
export function watchTheme(document: Document, isLight: () => boolean, changed: (light: boolean) => void): void {
    if (typeof MutationObserver !== 'function') return;
    // The runtime's own body classes (is-height-resizing, is-stage-view, …) change it too: only a change of light/dark counts.
    let light = isLight();
    new MutationObserver(function () {
        if (isLight() === light) return;
        light = !light;
        changed(light);
    }).observe(document.body, { attributes: true, attributeFilter: ['class', 'data-theme-kind'] });
}
