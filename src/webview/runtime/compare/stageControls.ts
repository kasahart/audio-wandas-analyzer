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
        + `</span></span>`
        + `<span class="track-stage-gate" data-stage-base-gate hidden><button type="button" class="tb-btn" data-action="stage-base-scan"></button></span>`;
}
