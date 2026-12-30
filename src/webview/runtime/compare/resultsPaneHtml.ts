import type { SpectrumBandsSetting } from '../common/types';
import type { UiStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { hintAttr } from '../common/hintFooter';
import { panelToggleHtml, spectrumMaximizeHtml, type PanelCollapseStrings } from '../common/panelCollapse';
import { sampleSetsFor, type SamplesOffered } from '../../../shared/samples/sampleSet';
import { sampleSetText, type SampleSetStrings } from '../../../shared/samples/sampleSetText';

export interface ResultsPaneParts {
    toolbarHtml: string;
    tracksHtml: string;
    audioHtml: string;
    emptyMessage: string;
    /** The empty view also offers the host's sample recordings. */
    samples?: SamplesOffered;
    axisWidth: number;
    spectrumBandsPerOctave: SpectrumBandsSetting;
    spectrumCollapsed?: boolean;
    /** Whether the cursor spectrum marks its peaks (absent: it does). */
    peakMarks?: boolean;
}


export type ResultsPaneStrings = Pick<UiStrings,
    | 'ariaToolbar' | 'spectrumSectionTitle' | 'spectrumNoData' | 'heightSpectrumLabel' | 'ariaResizeSpectrumHeight'
    | 'ariaSpecZoomOut' | 'ariaSpecZoomIn' | 'ariaSpecZoomReset' | 'btnSpecZoomReset'
    | 'hintSpecZoomOut' | 'hintSpecZoomIn' | 'hintSpecZoomReset' | 'btnSpectrumSettingsTitle' | 'btnAnalysisSettings' | 'hintSpectrumHeightResizer' | 'hintWheelGestures' | 'hintSpectrumPlot'
    | 'hintSpectrumFft' | 'hintSpectrumOctave1' | 'hintSpectrumOctave3' | 'btnPeakMarks' | 'hintPeakMarks' | 'btnHarmonicsClear' | 'hintHarmonicsClear' | 'hintHoldClear'
    | 'pairSectionTitle' | 'pairFigureName' | 'hintPairDivider' | 'hintPairPlot' | 'samplesChoose' | 'sampleStartHere' | 'ownDataGuide' | 'ownDataGuideUrl' | 'sampleNoteLabel' | 'sampleNoteClose' | 'emptyAdd'> & SampleSetStrings & PanelCollapseStrings;

function spectrumBandsButtons(selected: SpectrumBandsSetting, strings: ResultsPaneStrings): string {
    const state = (bands: SpectrumBandsSetting) => (bands === selected ? ' is-active" aria-pressed="true"' : '" aria-pressed="false"');
    return '<button class="tb-btn' + state(0) + ' data-action="spectrum-fft"' + hintAttr(strings.hintSpectrumFft) + '>FFT</button>'
        + '<button class="tb-btn' + state(1) + ' data-action="spectrum-octave-1"' + hintAttr(strings.hintSpectrumOctave1) + '>1/1 oct</button>'
        + '<button class="tb-btn' + state(3) + ' data-action="spectrum-octave-3"' + hintAttr(strings.hintSpectrumOctave3) + '>1/3 oct</button>';
}

/** The sample sets the host offers, as a choice: the one to start with comes first and is marked. */
function samplesHtml(offered: SamplesOffered, strings: ResultsPaneStrings): string {
    const sets = sampleSetsFor(offered).map(set => {
        const words = sampleSetText(set.id, strings);
        const start = set.id === 'start';
        return '<button type="button" class="sample-set' + (start ? ' is-start' : '') + '" data-action="open-samples" data-sample-set="' + escapeHtml(set.id) + '">'
            + '<span class="sample-set-tag">' + escapeHtml(words.tag) + (start ? ' · ' + escapeHtml(strings.sampleStartHere) : '') + '</span>'
            + '<span class="sample-set-title">' + escapeHtml(words.title) + '</span>'
            + '<span class="sample-set-text">' + escapeHtml(words.text) + '</span></button>';
    }).join('');
    return '<div class="sample-sets" role="group" aria-labelledby="sample-sets-heading"><div id="sample-sets-heading">' + escapeHtml(strings.samplesChoose) + '</div>'
        + '<div class="sample-set-list">' + sets + '</div></div>';
}

export function resultsPaneHtml(parts: ResultsPaneParts, strings: ResultsPaneStrings): string {
    return '<div id="toolbar" role="toolbar" aria-label="' + escapeHtml(strings.ariaToolbar) + '">' + parts.toolbarHtml + '</div>'
        // What a sample set just opened shows, in one line (filled by the page when the host says which set it opened).
        + '<div id="sample-note" role="status" hidden><span class="sample-note-label">' + escapeHtml(strings.sampleNoteLabel) + '</span><span class="sample-note-text"></span>'
        + '<button type="button" class="sample-note-close" data-action="sample-note-close" aria-label="' + escapeHtml(strings.sampleNoteClose) + '"' + hintAttr(strings.sampleNoteClose) + '>✕</button></div>'
        + '<div id="tracks-wrapper">'
        + '  <div id="ruler-row"><div id="ruler-spacer"></div><div id="ruler-axis-spacer" style="width:' + parts.axisWidth + 'px;flex:none"></div><canvas id="ruler-canvas"' + hintAttr(strings.hintWheelGestures) + '></canvas></div>'
        + '  <div id="stacked-wrap">' + parts.tracksHtml + '</div>'
        + '  <div id="empty-state"><p>' + escapeHtml(parts.emptyMessage) + '</p>'
        + '<button type="button" class="tb-btn empty-add" data-action="open-file">' + escapeHtml(strings.emptyAdd) + '</button>'
        + (parts.samples ? samplesHtml(parts.samples, strings)
            + '<a class="own-data-guide" href="' + escapeHtml(strings.ownDataGuideUrl) + '" target="_blank" rel="noopener">' + escapeHtml(strings.ownDataGuide) + '</a>' : '')
        + '</div>'
        + '</div>'
        + '<div id="spectrum-section"' + (parts.spectrumCollapsed ? ' class="is-collapsed"' : '') + '>'
        + '  <div class="height-resizer spectrum-height-resizer" data-action="spectrum-height-drag"' + hintAttr(strings.hintSpectrumHeightResizer) + ' role="separator" tabindex="0" aria-orientation="horizontal" aria-label="' + escapeHtml(strings.ariaResizeSpectrumHeight) + '"></div>'
        + '  <div id="spectrum-section-header"><span class="spectrum-section-title">' + escapeHtml(strings.spectrumSectionTitle) + '</span>' + spectrumMaximizeHtml(false, strings) + panelToggleHtml('spectrum', Boolean(parts.spectrumCollapsed), strings) + '</div>'
        + '  <div id="spectrum-zoom-toolbar" style="display:flex;flex-wrap:wrap;align-items:center;gap:4px;padding:2px 4px;font-size:12px;">'
        + '    <span class="tb-label">' + escapeHtml(strings.heightSpectrumLabel) + '</span>'
        + '    <button class="tb-btn" data-action="spec-zoom-out"' + hintAttr(strings.hintSpecZoomOut) + ' aria-label="' + escapeHtml(strings.ariaSpecZoomOut) + '">－</button>'
        + '    <button class="tb-btn" data-action="spec-zoom-in"' + hintAttr(strings.hintSpecZoomIn) + ' aria-label="' + escapeHtml(strings.ariaSpecZoomIn) + '">＋</button>'
        + '    <button class="tb-btn" data-action="spec-zoom-reset"' + hintAttr(strings.hintSpecZoomReset) + ' aria-label="' + escapeHtml(strings.ariaSpecZoomReset) + '">' + escapeHtml(strings.btnSpecZoomReset) + '</button>'
        // The peak marks (and the harmonic lines a click on one starts) are this figure's only: their button is on its own bar.
        + '    <span style="margin-left:auto;display:flex;flex-wrap:wrap;gap:2px;">'
        // What it says and whether it can be pressed: runtime/tracks/cursorSpectrumPanel.ts (writeHeld).
        + '<button id="spectrum-hold" class="tb-btn" data-action="spectrum-hold" aria-disabled="true" style="margin-right:6px"></button>'
        + '<button class="tb-btn' + (parts.peakMarks !== false ? ' is-active' : '') + '" data-action="peak-marks"' + hintAttr(strings.hintPeakMarks) + ' aria-pressed="' + String(parts.peakMarks !== false) + '" style="margin-right:6px">' + escapeHtml(strings.btnPeakMarks) + '</button>'
        + spectrumBandsButtons(parts.spectrumBandsPerOctave, strings) + '</span>'
        + '    <button class="tb-btn" data-action="spectrum-settings"' + hintAttr(strings.btnSpectrumSettingsTitle) + ' aria-label="' + escapeHtml(strings.btnSpectrumSettingsTitle) + '">⚙ ' + escapeHtml(strings.btnAnalysisSettings) + '</button>'
        + '  </div>'
        + '  <div id="spectrum-split">'
        + '    <div id="spectrum-overlay-wrap"><div id="spectrum-overlay-header" class="spectrum-pane-header"><span id="spectrum-harmonics" class="spectrum-harmonics" hidden><span class="spectrum-harmonics-text"></span><button class="tb-btn" data-action="harmonics-clear"' + hintAttr(strings.hintHarmonicsClear) + '>' + escapeHtml(strings.btnHarmonicsClear) + '</button></span><span id="spectrum-held" class="spectrum-held" hidden><span class="spectrum-held-swatch"></span><span class="spectrum-held-text"></span><button class="tb-btn" data-action="spectrum-hold-clear"' + hintAttr(strings.hintHoldClear) + ' aria-label="' + escapeHtml(strings.hintHoldClear) + '">✕</button></span><span id="spectrum-cursor-time"></span><span id="spectrum-axis-legend" hidden></span><span id="spectrum-freq-readout" class="plot-readout spectrum-readout" data-plot-readout hidden><span class="plot-readout-name"></span><span class="plot-readout-values"></span></span></div><div id="spectrum-overlay-plot" class="tracks-figure"></div><div id="spectrum-overlay-empty" class="tracks-figure-empty" hidden>' + escapeHtml(strings.spectrumNoData) + '</div></div>'
        + '    <div id="pair-divider" class="pair-divider" data-action="pair-divider-drag"' + hintAttr(strings.hintPairDivider) + ' role="separator" tabindex="0" aria-orientation="vertical" aria-label="' + escapeHtml(strings.hintPairDivider) + '"></div>'
        + '    <div id="pair-spectrum-wrap" aria-label="' + escapeHtml(strings.pairSectionTitle) + '">'
        + '      <div id="pair-spectrum-header" class="spectrum-pane-header"><span id="pair-spectrum-name">' + escapeHtml(strings.pairFigureName) + '</span><span id="pair-spectrum-summary"></span><span id="pair-spectrum-legend"></span><span id="pair-spectrum-readout" class="plot-readout spectrum-readout" data-plot-readout hidden><span class="plot-readout-name"></span><span class="plot-readout-values"></span></span></div>'
        + '      <div id="pair-spectrum-plot"><div id="pair-spectrum-figure" class="tracks-figure"></div><div id="pair-spectrum-message" style="display:none"></div></div>'
        + '    </div>'
        + '  </div>'
        + '</div>'
        + '<div id="audio-host">' + parts.audioHtml + '</div>';
}

export function trackAudioHtml(trackId: string, trackIndex: number, audioSource: string): string {
    return '<audio id="track-audio-' + trackIndex + '" data-track-id="' + trackId + '" preload="none" crossorigin="anonymous" src="' + escapeHtml(audioSource) + '"></audio>';
}
