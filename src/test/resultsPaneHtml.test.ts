import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { escapeHtml } from '../shared/utils/webviewEscaping';
import { resultsPaneHtml, trackAudioHtml, type ResultsPaneParts } from '../webview/runtime/compare/resultsPaneHtml';

const strings = getStrings('en');
const parts: ResultsPaneParts = {
    toolbarHtml: '<b>tb</b>',
    tracksHtml: '<i>tracks</i>',
    audioHtml: '<audio></audio>',
    emptyMessage: 'No <tracks>',
    axisWidth: 64,
    spectrumBandsPerOctave: 0,
};

test('results pane places the supplied toolbar, tracks and audio markup', () => {
    const html = resultsPaneHtml(parts, strings);
    assert.ok(html.startsWith('<div id="toolbar" role="toolbar"'));
    assert.ok(html.includes('"><b>tb</b></div>'));
    assert.ok(html.includes('<div id="stacked-wrap"><i>tracks</i></div>'));
    assert.ok(html.endsWith('<div id="audio-host"><audio></audio></div>'));
});

test('results pane escapes the empty message and sizes the ruler spacer to the axis', () => {
    const html = resultsPaneHtml(parts, strings);
    assert.ok(html.includes('<div id="empty-state"><p>No &lt;tracks&gt;</p>'));
    assert.ok(html.includes('id="ruler-axis-spacer" style="width:64px;flex:none"'));
});

test('results pane renders the spectrum section controls', () => {
    const html = resultsPaneHtml(parts, strings);
    for (const action of ['spec-zoom-out', 'spec-zoom-in', 'spec-zoom-reset', 'spectrum-settings', 'spectrum-height-drag']) {
        assert.ok(html.includes('data-action="' + action + '"'), action);
    }
    // The box the cursor spectrum's Figure is made in (the Figure makes its own canvas), and the words shown with no line.
    assert.ok(html.includes('<div id="spectrum-overlay-plot" class="tracks-figure"></div>'));
    assert.ok(html.includes('<div id="spectrum-overlay-empty" class="tracks-figure-empty" hidden>'));
});

test('results pane marks the selected spectrum kind as pressed', () => {
    const pressed = (html: string) => Array.from(html.matchAll(/aria-pressed="true" data-action="(spectrum-[^"]+)"/g), match => match[1]);
    assert.deepEqual(pressed(resultsPaneHtml(parts, strings)), ['spectrum-fft']);
    assert.deepEqual(pressed(resultsPaneHtml({ ...parts, spectrumBandsPerOctave: 3 }, strings)), ['spectrum-octave-3']);
    assert.ok(resultsPaneHtml(parts, strings).includes('data-action="spectrum-octave-1" data-hint="' + strings.hintSpectrumOctave1 + '"'));
});

test('track audio element carries the track id and escaped source', () => {
    assert.equal(
        trackAudioHtml('track-2', 1, 'vscode-resource:/a&b.wav'),
        '<audio id="track-audio-1" data-track-id="track-2" preload="metadata" crossorigin="anonymous" src="vscode-resource:/a&amp;b.wav"></audio>',
    );
});

test('results pane puts a collapse toggle in the spectrum header and marks a collapsed section', () => {
    const open = resultsPaneHtml(parts, strings);
    assert.ok(open.includes('<div id="spectrum-section">'));
    assert.ok(open.includes('data-action="toggle-spectrum-panel" aria-expanded="true" data-hint="' + strings.hintCollapseSpectrum + '"'));
    const collapsed = resultsPaneHtml({ ...parts, spectrumCollapsed: true }, strings);
    assert.ok(collapsed.includes('<div id="spectrum-section" class="is-collapsed">'));
    assert.ok(collapsed.includes('data-action="toggle-spectrum-panel" aria-expanded="false" data-hint="' + strings.hintExpandSpectrum + '"'));
});

test('results pane offers a maximize toggle before the spectrum collapse toggle', () => {
    const html = resultsPaneHtml(parts, strings);
    const maximize = html.indexOf('data-action="toggle-spectrum-maximize" aria-pressed="false" data-hint="' + strings.hintMaximizeSpectrum + '"');
    assert.ok(maximize > 0);
    assert.ok(maximize < html.indexOf('data-action="toggle-spectrum-panel"'));
});

test('results pane holds the hidden pair view beside the power spectrum', () => {
    const html = resultsPaneHtml(parts, strings);
    const split = html.indexOf('<div id="spectrum-split">');
    assert.ok(split > 0);
    assert.ok(html.indexOf('id="spectrum-overlay-wrap"') > split);
    assert.ok(html.indexOf('data-action="pair-divider-drag"') > html.indexOf('id="spectrum-overlay-wrap"'));
    // One Figure of three lanes on one frequency axis (gain, phase, γ²), made in its box, under one readout row.
    assert.ok(html.includes('<div id="pair-spectrum-figure" class="tracks-figure"></div>'));
    assert.ok(html.indexOf('id="pair-spectrum-readout"') < html.indexOf('id="pair-spectrum-plot"'));
});

test('the peak marks button is on the cursor spectrum\'s own bar, pressed unless the marks were turned off (#990)', () => {
    const html = resultsPaneHtml(parts, strings);
    const bar = html.slice(html.indexOf('id="spectrum-zoom-toolbar"'), html.indexOf('id="spectrum-split"'));
    assert.ok(bar.includes('<button class="tb-btn is-active" data-action="peak-marks"'), 'on the spectrum bar, on by default');
    const off = resultsPaneHtml({ ...parts, peakMarks: false }, strings);
    assert.ok(off.includes('<button class="tb-btn" data-action="peak-marks"'));
    assert.ok(off.includes('aria-pressed="false" style="margin-right:6px">' + escapeHtml(strings.btnPeakMarks) + '</button>'));
});

test('the cursor spectrum\'s header holds the harmonic lines\' note and ✕, hidden until lines are drawn (#990)', () => {
    const html = resultsPaneHtml(parts, strings);
    const header = html.slice(html.indexOf('id="spectrum-overlay-header"'), html.indexOf('id="spectrum-overlay-plot"'));
    assert.ok(header.includes('<span id="spectrum-harmonics" class="spectrum-harmonics" hidden>'));
    assert.ok(header.includes('data-action="harmonics-clear"'));
    assert.ok(header.includes('>' + escapeHtml(strings.btnHarmonicsClear) + '</button>'));
});
