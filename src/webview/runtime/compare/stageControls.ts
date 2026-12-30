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
