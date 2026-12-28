import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { LayoutSettings, SPECTRUM_HEIGHT_MAX, SPECTRUM_HEIGHT_MIN } from '../webview/runtime/common/layoutSettings';
import { createPageLayout } from '../webview/runtime/common/pageLayout';
import { createSampleNote } from '../webview/runtime/common/sampleNote';

const strings = getStrings('en');

/** A page of a pane (the tracks, the spectrum) of the heights given, with its layout followed. */
function mount(heights: Record<string, number> = {}) {
    const { window } = new JSDOM(`<!doctype html><body><div id="pane"><div id="bar"></div><div id="tracks-wrapper"></div><section id="spectrum-section">
        <header id="spectrum-section-header"><button data-action="toggle-spectrum-panel"></button></header>
        <div id="spectrum-overlay-wrap" style="padding: 4px 0 6px"><div id="spectrum-overlay-header"></div><div id="spectrum-overlay-plot"></div></div></section></div><div id="help-overlay" hidden></div></body>`);
    const document = window.document, calls: string[] = [];
    for (const [id, height] of Object.entries(heights)) {
        for (const name of ['clientHeight', 'offsetHeight']) Object.defineProperty(document.getElementById(id), name, { value: height });
    }
    const layout = new LayoutSettings({}, () => undefined);
    const page = createPageLayout({
        document, window: window as unknown as Window, strings, layout,
        redraw: () => { calls.push('redrawn'); }, askAtCursor: () => { calls.push('asked'); }, spectrumZoomed: () => { calls.push('zoom said'); }, redrawCursorLines: () => { calls.push('lines'); },
        syncPlayback: () => { calls.push('playback'); }, touchPlaysChanged: () => { calls.push('touch'); }, listFolded: () => { calls.push('list'); },
    });
    layout.onChange(page.follow);
    return { document, layout, page, calls, plot: () => document.getElementById('spectrum-overlay-plot')!.style.height };
}

test('the spectrum is no taller than leaves the tracks 120 px of the pane, whatever they were squeezed to', () => {
    const { page } = mount({ pane: 600, bar: 40, 'spectrum-section': 230, 'spectrum-overlay-plot': 200, 'tracks-wrapper': 0 });
    assert.equal(page.spectrumHeightMost(), Math.min(SPECTRUM_HEIGHT_MAX, 600 - 40 - 30 - 120));
    assert.equal(mount().page.spectrumHeightMost(), SPECTRUM_HEIGHT_MAX, 'a pane not laid out yet does not hold it down');
});

test('maximized, the spectrum\'s plot fills what its box gives it, less the box\'s own header and padding; restored, it has the height set before', () => {
    const { layout, page, plot } = mount({ 'spectrum-overlay-wrap': 500, 'spectrum-overlay-header': 20 });
    page.setSpectrumHeight(SPECTRUM_HEIGHT_MIN + 40);
    assert.equal(plot(), `${SPECTRUM_HEIGHT_MIN + 40}px`);
    layout.setSpectrumMaximized(true);
    assert.equal(plot(), '470px');
    layout.setSpectrumMaximized(false);
    assert.equal(plot(), `${SPECTRUM_HEIGHT_MIN + 40}px`);
});

test('folded, the spectrum\'s header says it opens the panel, and the spectra at the cursor are asked for when it opens', () => {
    const { document, layout, calls } = mount();
    const header = document.getElementById('spectrum-section-header')!;
    layout.setSpectrumCollapsed(true);
    assert.equal(header.dataset.hint, strings.hintExpandSpectrum);
    assert.deepEqual(calls, ['lines']);
    calls.length = 0;
    layout.setSpectrumCollapsed(false);
    assert.equal(header.dataset.hint, undefined);
    assert.deepEqual(calls, ['lines', 'asked']);
});

test('the page is covered while the help or a popover shows', () => {
    const { document, page } = mount();
    const help = document.getElementById('help-overlay')!;
    help.getClientRects = () => [{}] as unknown as DOMRectList;
    assert.equal(page.covered(), false);
    help.hidden = false;
    assert.equal(page.covered(), true);
});

test('a sample\'s line is filled two frames after it shows, the last one asked for, and not once it is taken off', () => {
    const { window } = new JSDOM('<!doctype html><body><div id="sample-note" hidden><span class="sample-note-text"></span></div></body>');
    const frames: FrameRequestCallback[] = [];
    const before = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = callback => frames.push(callback);
    try {
        const note = createSampleNote(window.document), line = window.document.querySelector('.sample-note-text')!, box = window.document.getElementById('sample-note')!;
        const run = (): void => { while (frames.length) frames.shift()!(0); };
        note.show('first');
        assert.deepEqual([box.hidden, line.textContent], [false, '']);
        note.show('second');
        run();
        assert.equal(line.textContent, 'second');
        note.show('third');
        note.show(null);
        run();
        assert.deepEqual([box.hidden, line.textContent], [true, '']);
    } finally {
        globalThis.requestAnimationFrame = before;
    }
});
