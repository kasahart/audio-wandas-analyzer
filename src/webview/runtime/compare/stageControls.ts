import type { UiStrings } from '../../../shared/i18n/strings';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { shortLabelHtml } from './shortLabel';

/** What Compare's row of controls holds after its steps: how the figures are drawn, and the word on the base's recordings. */
export function stageControlsHtml(strings: UiStrings): string {
    // How the figures are drawn: buttons in the row, or behind 「表示」 where the page is narrow (compareStyles.ts).
    // The difference and the lanes are never behind a menu.
    return `<button type="button" class="tb-btn" data-action="stage-diff" aria-pressed="false">${escapeHtml(strings.compareDiffShow)}</button>`
        + `<button type="button" class="tb-btn" data-action="stage-layout" aria-pressed="false">${shortLabelHtml(strings.stageLayoutSide, strings.stageLayoutSideShort)}</button>`
        + `<span class="stage-view"><button type="button" class="tb-btn stage-view-open" data-action="stage-view-menu" aria-expanded="false" aria-controls="stage-view-choices">${escapeHtml(strings.stageViewMenu)} ▾</button><span class="stage-view-choices" id="stage-view-choices">`
        // How a base group's recordings are drawn beside its median: said and shown only while the overlay has one.
        + `<span class="stage-spread" data-stage-spread role="group" aria-label="${escapeHtml(strings.stageSpread)}" hidden><span class="stage-spread-name" aria-hidden="true">${escapeHtml(strings.stageSpread)}</span>`
        + ([['lines', strings.stageSpreadLines, strings.hintStageSpreadLines], ['band', strings.stageSpreadBand, strings.hintStageSpreadBand], ['both', strings.stageSpreadBoth, strings.hintStageSpreadBoth]] as const)
            .map(([value, name, hint]) => `<button type="button" class="tb-btn" data-action="stage-spread" data-spread="${value}" aria-pressed="false" data-hint="${escapeHtml(hint)}" aria-description="${escapeHtml(hint)}">${escapeHtml(name)}</button>`).join('')
        // What the band is of: only while there is one.
        + `</span><span class="stage-spread" data-stage-band-of role="group" aria-label="${escapeHtml(strings.stageBandOf)}" hidden><span class="stage-spread-name" aria-hidden="true">${escapeHtml(strings.stageBandOf)}</span>`
        + ([['range', strings.stageBandRange, strings.hintStageBandRange], ['interval', strings.stageBandInterval, strings.hintStageBandInterval]] as const)
            .map(([value, name, hint]) => `<button type="button" class="tb-btn" data-action="stage-band-of" data-band-of="${value}" aria-pressed="false" data-hint="${escapeHtml(hint)}" aria-description="${escapeHtml(hint)}">${escapeHtml(name)}</button>`).join('')
        + `</span></span></span>`
        + `<span class="track-stage-gate" data-stage-base-gate hidden><button type="button" class="tb-btn" data-action="stage-base-scan"></button></span>`;
}

/** What is under the controls: the base's word, the reason where nothing is drawn, and the places of the comparison's figures. */
export function stagePanelHtml(strings: UiStrings): string {
    return `<div class="track-stage-panel" data-stage-panel>`
        + `<div class="track-stage-base-info" data-stage-base-info hidden><div data-stage-base-aggregate>${escapeHtml(strings.stageBaseAggregate)}</div>`
        // The base chosen here, by the line it changes (the table's base select, the same choices): #1050.
        + `<label class="track-stage-base-choice" data-stage-base-choice-row hidden>${escapeHtml(strings.entryBase)} <select data-stage-base-choice aria-label="${escapeHtml(strings.entryBase)}"></select></label>`
        + `<button type="button" class="tb-link" data-action="stage-base-list">${escapeHtml(strings.stageBaseList)}</button></div>`
        // Where the Figure draws nothing (files on their way, a step that cannot run, a trigger with no event): the reason, in words.
        + `<div class="track-stage-message" data-stage-message role="status" hidden></div>`
        // The spectrum overlay and its Δ lane, one Figure (screens/compareOverlay.ts), in place of the two canvases.
        // Its name and its legend right above it (docs/design-spec.md, D13), under the spectrograms where they are drawn.
        + `<div class="stage-lines-head"><span class="stage-figure-title" data-stage-figure-title></span><div class="compare-pane-head compare-legend" data-stage-legend></div></div>`
        + `<div class="track-stage-figure" data-stage-figure hidden></div>`
        // Under a trigger's events, each recording as the trigger takes it: a Figure of its own (screens/triggerLanes.ts),
        // its readout row just above it (R7, R13) and each event's controls over it.
        + `<div class="track-stage-lanes-row" data-stage-lanes-figure-head hidden><span class="plot-readout" data-plot-readout hidden><span class="plot-readout-name"></span><span class="plot-readout-values"></span></span></div>`
        + `<div class="track-stage-figure track-stage-lanes-figure" data-stage-lanes-figure hidden></div>`
        + `</div>`;
}
