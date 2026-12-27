import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { attachPanelEdges } from '../webview/runtime/common/panelEdges';
import { watchTheme } from '../webview/runtime/common/themeWatch';

/** A page with every edge, noting what each asks. */
function mount(options: { collapsed?: boolean; listShown?: boolean } = {}) {
    const { window } = new JSDOM(`<!doctype html><body><div id="rows"><div class="track-split" data-action="track-split-drag" role="separator" tabindex="0"></div>
        <div data-action="track-height-drag" role="separator" tabindex="0"></div></div><div data-action="spectrum-height-drag" role="separator" tabindex="0"></div>
        <div data-action="pair-divider-drag" role="separator" tabindex="0"></div><div id="tree-resizer" role="separator" tabindex="0"></div></body>`);
    const document = window.document, calls: string[] = [];
    const layout = {
        trackHeight: 100, waveShare: 0.4, spectrumCollapsed: options.collapsed === true, spectrumMaximized: false, spectrumOverlayHeight: 200,
        setTrackHeight: (height: number) => { layout.trackHeight = height; calls.push(`rows ${height}`); },
        setWaveShare: (share: number, keep: boolean) => { layout.waveShare = share; calls.push(`share ${share.toFixed(2)}${keep ? ' kept' : ''}`); },
        persistWaveShare: () => { calls.push('share kept'); },
        setSidebarCollapsed: (fold: boolean) => { calls.push(`list folded ${fold}`); },
    };
    attachPanelEdges({
        document, rows: document.getElementById('rows')!, layout: layout as unknown as Parameters<typeof attachPanelEdges>[0]['layout'],
        foldSpectrum: fold => { calls.push(`spectrum folded ${fold}`); }, setSpectrumHeight: height => { calls.push(`spectrum ${height}`); }, spectrumHeightMost: () => 400,
        pair: { split: 0.5, setSplit: share => { calls.push(`pair ${share.toFixed(2)}`); }, min: 0.2, max: 0.8 },
        list: { width: () => options.listShown === false ? null : { now: 300, min: 200, max: 500, step: 10 }, setWidth: width => { calls.push(`list ${width}`); } },
    });
    const mouse = (type: string, on: string, init: MouseEventInit = {}): void => { document.querySelector(on)!.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, ...init })); };
    const key = (name: string, on: string): void => {
        const edge = document.querySelector<HTMLElement>(on)!;
        edge.focus();
        edge.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    };
    return { document, calls, mouse, key };
}

const SPECTRUM = '[data-action="spectrum-height-drag"]';

test('a double click on the spectrum\'s edge folds or opens it, on the list\'s edge folds the list, elsewhere does nothing', () => {
    const open = mount(), folded = mount({ collapsed: true });
    open.mouse('dblclick', SPECTRUM);
    folded.mouse('dblclick', SPECTRUM);
    open.mouse('dblclick', '#tree-resizer');
    open.mouse('dblclick', '#rows');
    assert.deepEqual([open.calls, folded.calls], [['spectrum folded true', 'list folded true'], ['spectrum folded false']]);
});

test('the split of a row\'s two lanes follows the pointer by the row\'s height, and is kept once, at the release', () => {
    const { document, calls, mouse } = mount();
    mouse('pointermove', '#rows', { clientY: 90 });
    mouse('pointerdown', '.track-split', { clientY: 50, button: 2 });
    mouse('pointermove', '#rows', { clientY: 90 });
    assert.deepEqual(calls, []);
    mouse('pointerdown', '.track-split', { clientY: 50 });
    assert.ok(document.body.classList.contains('is-split-resizing'));
    mouse('pointermove', '#rows', { clientY: 60 });
    mouse('pointermove', '#rows', { clientY: 70 });
    mouse('pointerup', '#rows');
    mouse('pointerup', '#rows');
    mouse('pointermove', '#rows', { clientY: 90 });
    assert.deepEqual(calls, ['share 0.50', 'share 0.60', 'share kept']);
    assert.ok(!document.body.classList.contains('is-split-resizing'));
});

test('the arrows move each edge the way it lies; an edge with nothing beside it stays', () => {
    const { calls, key } = mount();
    key('ArrowUp', SPECTRUM);
    key('ArrowDown', '[data-action="track-height-drag"]');
    key('ArrowDown', '[data-action="track-split-drag"]');
    key('ArrowRight', '[data-action="pair-divider-drag"]');
    key('ArrowRight', '#tree-resizer');
    assert.deepEqual(calls, ['spectrum 208', 'rows 108', 'share 0.45 kept', 'pair 0.55', 'list 310']);
    const none = mount({ collapsed: true, listShown: false });
    none.key('ArrowUp', SPECTRUM);
    none.key('ArrowRight', '#tree-resizer');
    assert.deepEqual(none.calls, []);
});

test('the theme is said to have changed only when it goes from light to dark or back', async t => {
    const { window } = new JSDOM('<!doctype html><body class="vscode-dark"></body>');
    const before = Object.getOwnPropertyDescriptor(globalThis, 'MutationObserver');
    Object.defineProperty(globalThis, 'MutationObserver', { configurable: true, writable: true, value: window.MutationObserver });
    t.after(() => { if (before) Object.defineProperty(globalThis, 'MutationObserver', before); else Reflect.deleteProperty(globalThis, 'MutationObserver'); });
    const body = window.document.body, said: boolean[] = [];
    watchTheme(window.document, () => body.classList.contains('vscode-light'), light => { said.push(light); });
    const settled = (): Promise<void> => new Promise(resolve => { setImmediate(resolve); });
    body.classList.add('is-stage-view');
    await settled();
    assert.deepEqual(said, []);
    body.classList.replace('vscode-dark', 'vscode-light');
    await settled();
    body.classList.replace('vscode-light', 'vscode-dark');
    await settled();
    assert.deepEqual(said, [true, false]);
});
