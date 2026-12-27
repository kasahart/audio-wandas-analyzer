import type { UiStrings } from '../../shared/i18n/strings';
import { escapeHtml } from '../../shared/utils/webviewEscaping';
import { hintAttr } from './hintFooter';

export interface ToolbarSpec {
    linkScales?: boolean;
    /** How every figure draws a frequency axis: the button names the one shown. */
    frequencyScale?: 'log' | 'linear';
}

/** At this width (of the toolbar) and wider its conditions and readouts are one line; narrower, two at most; in a narrow side panel, three. */
export const TOOLBAR_ONE_LINE_FROM_PX = 900, TOOLBAR_TWO_LINES_FROM_PX = 420;
export const toolbarLines = (width: number): 1 | 2 | 3 => (width >= TOOLBAR_ONE_LINE_FROM_PX ? 1 : width >= TOOLBAR_TWO_LINES_FROM_PX ? 2 : 3);

/**
 * The Tracks' and Compare's row of conditions (conditionRow.ts), with the readouts of the track lanes at its end:
 * each condition names the arrangements it applies to (`data-for`: tracks, compare) and how much it is needed where
 * the row is narrow (`data-keep`); the rest is in the one "…" menu: the zoom to the frame, every export, and the
 * conditions the row has no room for. In Compare the row lies in the comparison's own line (its layout, its Δ, its
 * readout), so the two are one line. Menu items marked tb-track-only act on the track lanes and hide in Compare.
 * The row has no switch of arrangement: the bottom ruler goes between them.
 */
export function toolbarHtml(spec: ToolbarSpec, strings: UiStrings): string {
    // Every export of the panel is here: the lanes', the comparison's (steps view), the Recipe's and the table's.
    const exportMenu = '<button class="tb-btn tb-track-only" data-action="export-png"' + hintAttr(strings.btnExportPngTitle) + '>' + escapeHtml(strings.btnExportPng) + '</button>'
        + '<button class="tb-btn tb-track-only" data-action="export-csv"' + hintAttr(strings.btnExportCsvTitle) + '>' + escapeHtml(strings.btnExportCsv) + '</button>'
        + '<button class="tb-btn tb-track-only" data-action="export-wav"' + hintAttr(strings.btnExportWavTitle) + '>' + escapeHtml(strings.btnExportWav) + '</button>'
        + '<button class="tb-btn tb-track-only" data-action="export-report"' + hintAttr(strings.btnExportReportTitle) + '>' + escapeHtml(strings.btnExportReport) + '</button>'
        // The pair figure's own, while a reference channel is chosen (the CSV above is the cursor spectrum's).
        + '<button class="tb-btn tb-track-only tb-pair-only" data-action="export-pair-png"' + hintAttr(strings.btnExportPairPng) + '>' + escapeHtml(strings.btnExportPairPng) + '</button>'
        + '<button class="tb-btn tb-track-only tb-pair-only" data-action="export-pair-csv"' + hintAttr(strings.btnExportPairCsv) + '>' + escapeHtml(strings.btnExportPairCsv) + '</button>'
        + '<button class="tb-btn tb-stage-only" data-action="stage-png"' + hintAttr(strings.stageExportPng) + '>' + escapeHtml(strings.stageExportPng) + '</button>'
        + '<button class="tb-btn tb-stage-only" data-action="stage-report"' + hintAttr(strings.compareReport) + '>' + escapeHtml(strings.compareReport) + '</button>'
        // The cursor spectrum's analysis is saved as a Recipe from the tracks (its hint says the bottom panel); a
        // Recipe of one's own opens from the step bar's recipe menu, beside the chain it replaces (#1050); the
        // chain is written for many files from the table.
        + '<div class="tb-menu-sep tb-track-only"></div>'
        + '<button class="tb-btn tb-track-only" data-action="save-recipe"' + hintAttr(strings.hintSaveRecipe) + '>' + escapeHtml(strings.btnSaveRecipe) + '</button>'
        + '<button class="tb-btn tb-entry-only" data-action="entry-batch"' + hintAttr(strings.hintBatch) + '>' + escapeHtml(strings.dsBatch) + '</button>'
        + '<div class="tb-menu-sep tb-entry-only"></div>'
        + '<button class="tb-btn tb-entry-only" data-action="entry-export-csv"' + hintAttr(strings.dsExportTable) + '>' + escapeHtml(strings.dsExportTable) + '</button>'
        + '<button class="tb-btn tb-entry-only" data-action="entry-export-notes"' + hintAttr(strings.hintExportNotes) + '>' + escapeHtml(strings.dsExportNotes) + '</button>';
    const group = (name: string, content: string, classes = ''): string => '<div class="tb-menu-group' + classes + '" role="group" aria-label="' + escapeHtml(name) + '"><span class="tb-menu-head">' + escapeHtml(name) + '</span>' + content + '</div>';
    // The zoom to the frame also stands beside the frame, and is the L key.
    const zoomGroup = '<button class="tb-btn" id="btn-zoom-to-selection" data-action="zoom-to-selection"' + hintAttr(strings.btnZoomToSelectionTitle) + ' disabled>' + escapeHtml(strings.btnZoomToSelection) + '</button>';
    const cond = (name: string, stops: string, keep: number | null): string => ' data-cond="' + name + '" data-for="' + stops + '"' + (keep === null ? '' : ' data-keep="' + keep + '"');
    return '<div class="tb-conds" data-cond-items role="group" aria-label="' + escapeHtml(strings.condsLabel) + '">'
        + '<span class="tb-cond"' + cond('zoom', 'tracks', 80) + '>'
        + '<span class="tb-label">' + escapeHtml(strings.toolbarZoomLabel) + '</span>'
        + '<button class="tb-btn" data-action="zoom-out"' + hintAttr(strings.hintZoomOut) + ' aria-label="' + escapeHtml(strings.ariaZoomOut) + '">－</button>'
        + '<button class="tb-btn" data-action="zoom-in"' + hintAttr(strings.hintZoomIn) + ' aria-label="' + escapeHtml(strings.ariaZoomIn) + '">＋</button>'
        + '<button class="tb-btn" data-action="zoom-reset"' + hintAttr(strings.hintZoomReset) + ' aria-label="' + escapeHtml(strings.ariaZoomReset) + '">' + escapeHtml(strings.btnZoomReset) + '</button>'
        // A plain drag on a row places what is listened to; this arms the next one to zoom into its box instead.
        + '<button class="tb-btn" data-action="zoom-drag"' + hintAttr(strings.hintZoomDrag) + ' aria-pressed="false">' + escapeHtml(strings.btnZoomDrag) + '</button>'
        + '</span>'
        + '<button class="tb-btn tb-cond' + (spec.linkScales ? ' is-active' : '') + '"' + cond('link', 'tracks', 40) + ' data-action="link-scales"' + hintAttr(strings.hintLinkScales) + ' aria-pressed="' + String(!!spec.linkScales) + '">' + escapeHtml(strings.btnLinkScales) + '</button>'
        // One setting for every figure's frequency axis (Tracks, the cursor spectrum, Compare): in both arrangements.
        + '<button class="tb-btn tb-cond"' + cond('frequency', 'tracks compare', 60) + ' data-action="frequency-scale" data-frequency-scale="' + (spec.frequencyScale ?? 'linear') + '"' + hintAttr(strings.hintFrequencyScale) + '>' + escapeHtml(spec.frequencyScale === 'log' ? strings.btnFrequencyLog : strings.btnFrequencyLinear) + '</button>'
        // The frequency analysis settings (the spectrograms' and the cursor spectrum's), beside the figures' other display settings (#990).
        + '<button class="tb-btn tb-cond"' + cond('analysis', 'tracks', 50) + ' data-action="spectrogram-settings" data-hint="' + escapeHtml(strings.btnSpectrogramSettingsTitle) + '" aria-label="' + escapeHtml(strings.btnSpectrogramSettingsTitle) + '">⚙</button>'
        + '<span class="tb-cond tb-cursor"' + cond('cursor', 'tracks', null) + '>'
        + '<span class="tb-label" aria-hidden="true">' + escapeHtml(strings.toolbarCursorLabel) + '</span>'
        + '<span id="cursor-display" aria-label="' + escapeHtml(strings.toolbarCursorLabel) + '"' + hintAttr(strings.cursorDisplayHint) + '>—</span>'
        + '</span>'
        // The readout of a hover on the track lanes (plotHover.ts, R7): never over a plot, and its room is kept while
        // it is empty, so a hover never moves the row. Compare's plots have their own row's.
        + '<span id="plot-readout" class="plot-readout tb-cond"' + cond('readout', 'tracks', null) + ' hidden><span class="plot-readout-name"></span><span class="plot-readout-values"></span></span>'
        + '</div>'
        // What to do next, in full, while Zoom is armed (shown by body.zoom-dragging): the footer cuts it and a move of the pointer replaces it.
        + '<span id="zoom-drag-tip">' + escapeHtml(strings.zoomDragTip) + '</span>'
        + '<details class="tb-menu tb-more" id="tb-more-menu" data-cond-more><summary class="tb-btn"' + hintAttr(strings.toolbarMore) + ' aria-label="' + escapeHtml(strings.toolbarMore) + '">…</summary><div class="tb-menu-popover">'
        + '<div class="tb-menu-over" data-cond-over></div>'
        + group(strings.toolbarZoomLabel, zoomGroup, ' tb-track-only')
        + group(strings.toolbarExportLabel, exportMenu, ' tb-menu-export')
        + '</div></details>';
}
