import type { UiStrings } from '../../shared/i18n/strings';
import { escapeHtml } from '../../shared/utils/webviewEscaping';
import { hintAttr } from './hintFooter';

export interface ToolbarSpec {
    contentType: 'waveform' | 'stage';
    linkScales?: boolean;
    /** How every figure draws a frequency axis: the button names the one shown. */
    frequencyScale?: 'log' | 'linear';
}

/** Controls marked tb-track-only act on the track lanes (time zoom, the lanes' exports) and hide in the steps view. */
export function toolbarHtml(spec: ToolbarSpec, strings: UiStrings): string {
    function toolbarMenu(label: string, hint: string, content: string, classes: string, id: string) {
        // The spoken name starts with the words shown (WCAG 2.5.3 Label in Name), unless the hint already says them.
        const name = !/[\p{L}\p{N}]/u.test(label) || hint.includes(label) ? hint : label + ': ' + hint; // a symbol (⋯) is not read out
        return '<details class="tb-menu' + classes + '" id="' + id + '"><summary class="tb-btn"' + hintAttr(hint) + ' aria-label="' + escapeHtml(name) + '">' + escapeHtml(label) + '</summary><div class="tb-menu-popover">' + content + '</div></details>';
    }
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
    const moreMenu = '<button class="tb-btn" id="btn-zoom-to-selection" data-action="zoom-to-selection"' + hintAttr(strings.btnZoomToSelectionTitle) + ' disabled>' + escapeHtml(strings.btnZoomToSelection) + '</button>'
        + '<button class="tb-btn" data-action="toggle-follow-cursor"' + hintAttr(strings.btnFollowCursorTitle) + '>' + escapeHtml(strings.btnFollowCursor) + '</button>';
    return '<span class="tb-label">' + escapeHtml(strings.toolbarTrackLabel) + '</span>'
        + '<button class="tb-btn' + (spec.contentType === 'waveform' ? ' is-active' : '') + '" data-action="content-waveform"' + hintAttr(strings.hintContentWaveform) + '>' + escapeHtml(strings.btnWaveform) + '</button>'
        + '<button class="tb-btn' + (spec.contentType === 'stage' ? ' is-active' : '') + '" data-action="content-stage"' + hintAttr(strings.hintContentStage) + '>' + escapeHtml(strings.btnStage) + '</button>'
        + '<div class="tb-sep tb-track-only"></div>'
        + '<span class="tb-label tb-track-only">' + escapeHtml(strings.toolbarZoomLabel) + '</span>'
        + '<button class="tb-btn tb-track-only" data-action="zoom-out"' + hintAttr(strings.hintZoomOut) + ' aria-label="' + escapeHtml(strings.ariaZoomOut) + '">－</button>'
        + '<button class="tb-btn tb-track-only" data-action="zoom-in"' + hintAttr(strings.hintZoomIn) + ' aria-label="' + escapeHtml(strings.ariaZoomIn) + '">＋</button>'
        + '<button class="tb-btn tb-track-only" data-action="zoom-reset"' + hintAttr(strings.hintZoomReset) + ' aria-label="' + escapeHtml(strings.ariaZoomReset) + '">' + escapeHtml(strings.btnZoomReset) + '</button>'
        // The other zoom tools beside the zoom they belong to (#14 of the 2026-12-09 control-mapping review).
        + toolbarMenu('⋯', strings.toolbarMore, moreMenu, ' tb-track-only', 'tb-more-menu')
        + '<button class="tb-btn tb-track-only' + (spec.linkScales ? ' is-active' : '') + '" data-action="link-scales"' + hintAttr(strings.hintLinkScales) + ' aria-pressed="' + String(!!spec.linkScales) + '">' + escapeHtml(strings.btnLinkScales) + '</button>'
        // One setting for every figure's frequency axis (Tracks, the cursor spectrum, Compare): shown on both screens.
        + '<button class="tb-btn" data-action="frequency-scale" data-frequency-scale="' + (spec.frequencyScale ?? 'linear') + '"' + hintAttr(strings.hintFrequencyScale) + '>' + escapeHtml(spec.frequencyScale === 'log' ? strings.btnFrequencyLog : strings.btnFrequencyLinear) + '</button>'
        // The frequency analysis settings (the spectrograms' and the cursor spectrum's), beside the figures' other
        // display settings: not inside the Tracks | Compare switch, where it read as a setting of the view (#990).
        + '<button class="tb-btn" data-action="spectrogram-settings" data-hint="' + escapeHtml(strings.btnSpectrogramSettingsTitle) + '" aria-label="' + escapeHtml(strings.btnSpectrogramSettingsTitle) + '"' + (spec.contentType === 'stage' ? ' style="display:none"' : '') + '>⚙</button>'
        + '<div class="tb-sep"></div>'
        + toolbarMenu(strings.toolbarExportLabel, strings.hintMenuExport, exportMenu, '', 'tb-export-menu')
        + '<div class="tb-sep tb-track-only"></div>'
        // Arms a plain drag to pick what ▶ plays: a box on a spectrogram (the loop and the band), a drag on the spectrum.
        + '<button class="tb-btn tb-track-only" data-action="listen-pick"' + hintAttr(strings.hintListenPick) + ' aria-pressed="false">' + escapeHtml(strings.btnListenPick) + '</button>'
        // What to do next, in full, while it is armed (shown by body.listen-picking): the footer cuts it and a move of the pointer replaces it.
        + '<span id="listen-pick-tip" class="tb-track-only">' + escapeHtml(strings.listenPickTip) + '</span>'
        + '<span class="tb-label tb-track-only" aria-hidden="true">' + escapeHtml(strings.toolbarCursorLabel) + '</span>'
        + '<span id="cursor-display" class="tb-track-only" aria-label="' + escapeHtml(strings.toolbarCursorLabel) + '"' + hintAttr(strings.cursorDisplayHint) + '>—</span>'
        // The playing position and the loop, in a room kept whether they show or not (#656): playback starting or a
        // loop set never wraps the toolbar and moves the plots under it. The loop while playing is its 🔁 alone (its
        // words are its name), so the room is the same in every language.
        + '<span class="tb-play-status">'
        + '<span id="playback-display"' + hintAttr(strings.playbackDisplayTitle) + '></span>'
        + '<span id="loop-badge" role="img" aria-label="' + escapeHtml(strings.loopBadge) + '"' + hintAttr(strings.loopBadge) + ' style="display:none;">🔁</span>'
        + '<span id="loop-time-display"' + hintAttr(strings.loopTimeDisplayTitle) + ' style="display:none;"></span>'
        + '</span>'
        // The readout of a hover on the track lanes (plotHover.ts, R7): never over a plot, and its room is kept while
        // it is empty, so a hover never wraps the toolbar. Compare's plots have their own row's.
        + '<span id="plot-readout" class="plot-readout tb-track-only" hidden><span class="plot-readout-name"></span><span class="plot-readout-values"></span></span>';
}
