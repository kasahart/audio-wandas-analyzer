import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import { SKIPPED_ENDS_S } from '../../../shared/recipe/eventExclusion';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { hintAttr } from './hintFooter';

export interface ToolbarSpec {
    /** The page has no top row (one comparison alone, without a folder): the exports are in this row's "…". */
    exports?: boolean;
    linkScales?: boolean;
    /** How every figure draws a frequency axis: the button names the one shown. */
    frequencyScale?: 'log' | 'linear';
}

/** At this width (of the toolbar) and wider its conditions and readouts are one line; narrower, two at most; in a narrow side panel, three. */
export const TOOLBAR_ONE_LINE_FROM_PX = 900, TOOLBAR_TWO_LINES_FROM_PX = 420;
export const toolbarLines = (width: number): 1 | 2 | 3 => (width >= TOOLBAR_ONE_LINE_FROM_PX ? 1 : width >= TOOLBAR_TWO_LINES_FROM_PX ? 2 : 3);

const group = (name: string, content: string, classes = ''): string => '<div class="tb-menu-group' + classes + '" role="group" aria-label="' + escapeHtml(name) + '"><span class="tb-menu-head">' + escapeHtml(name) + '</span>' + content + '</div>';

/**
 * Every export of the page, each group headed by what it is of: the tracks' figures and sound, the comparison on
 * screen, the folder's table. What cannot be written now is not offered (the classes; cursorSpectrumStyles.ts).
 */
export function exportGroupsHtml(strings: UiStrings): string {
    const item = (action: string, name: string, hint: string, classes = ''): string => '<button class="tb-btn' + classes + '" ' + action + hintAttr(hint) + '>' + escapeHtml(name) + '</button>';
    return group(strings.exportOfTracks, item('data-action="export-png"', strings.btnExportPng, strings.btnExportPngTitle)
            + item('data-action="export-csv"', strings.btnExportCsv, strings.btnExportCsvTitle)
            // The pair figure's own, while a reference channel is chosen (the CSV above is the cursor spectrum's).
            + item('data-action="export-pair-png"', strings.btnExportPairPng, strings.btnExportPairPng, ' tb-pair-only')
            + item('data-action="export-pair-csv"', strings.btnExportPairCsv, strings.btnExportPairCsv, ' tb-pair-only')
            + item('data-action="export-wav"', strings.btnExportWav, strings.btnExportWavTitle)
            + item('data-action="export-report"', strings.btnExportReport, strings.btnExportReportTitle)
            // The cursor spectrum's analysis as a Recipe (its hint says the bottom panel). A Recipe of one's own opens
            // from the step bar's recipe menu, beside the chain it replaces (#1050).
            + item('data-action="save-recipe"', strings.btnSaveRecipe, strings.hintSaveRecipe), ' tb-track-only')
        + group(strings.exportOfCompare, item('data-action="stage-png"', strings.stageExportPng, strings.stageExportPng)
            + item('data-action="stage-report"', strings.compareReport, fillTemplate(strings.compareReportHint, { ends: SKIPPED_ENDS_S })), ' tb-stage-only')
        + group(strings.exportOfTable, item('data-action="entry-export-csv"', strings.dsExportTable, strings.dsExportTable)
            + item('data-action="entry-export-notes"', strings.dsExportNotes, strings.hintExportNotes)
            + item('data-action="entry-batch"', strings.dsBatch, strings.hintBatch), ' tb-entry-only');
}

/**
 * The Tracks' and Compare's row of conditions (conditionRow.ts), with the readouts of the track lanes at its end:
 * each condition names the arrangements it applies to (`data-for`: tracks, compare) and how much it is needed where
 * the row is narrow (`data-keep`); the "…" menu holds the zoom to the frame and the conditions the row has no room
 * for. What is written out is in the Export menu of the top row, or here where the page has no top row. In Compare the
 * row lies in the comparison's own line (its layout, its Δ, its readout), so the two are one line. Menu items marked
 * tb-track-only act on the track lanes and hide in Compare. The switch at the top goes between the arrangements.
 */
export function toolbarHtml(spec: ToolbarSpec, strings: UiStrings): string {
    // The zoom to the frame also stands beside the frame, and is the L key.
    const zoomGroup = '<button class="tb-btn" id="btn-zoom-to-selection" data-action="zoom-to-selection"' + hintAttr(strings.btnZoomToSelectionTitle) + ' disabled>' + escapeHtml(strings.btnZoomToSelection) + '</button>';
    const moreHint = spec.exports ? strings.toolbarMoreExports : strings.toolbarMore;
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
        + '<button class="tb-btn tb-cond"' + cond('analysis', 'tracks', 50) + ' data-action="spectrogram-settings" data-hint="' + escapeHtml(strings.btnSpectrogramSettingsTitle) + '" aria-label="' + escapeHtml(strings.btnSpectrogramSettingsTitle) + '">⚙ ' + escapeHtml(strings.btnAnalysisSettings) + '</button>'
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
        + '<details class="tb-menu tb-more" id="tb-more-menu" data-cond-more><summary class="tb-btn"' + hintAttr(moreHint) + ' aria-label="' + escapeHtml(moreHint) + '">…</summary><div class="tb-menu-popover">'
        + '<div class="tb-menu-over" data-cond-over></div>'
        + group(strings.toolbarZoomLabel, zoomGroup, ' tb-track-only')
        + (spec.exports ? exportGroupsHtml(strings) : '')
        + '</div></details>';
}
