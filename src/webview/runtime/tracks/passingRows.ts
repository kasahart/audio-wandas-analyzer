/**
 * The one recording shown for a look under the tracks, as its row says it (docs/design-spec.md D11): a dashed frame, the
 * word beside its name, and the button that keeps it as a track. A row is drawn the same for every recording; this adds
 * what a temporary one has more, and takes it away once it is kept.
 */
import type { UiStrings } from '../../../shared/i18n/strings';
import { uiNumber } from '../../../shared/utils/format';
import { escapeHtml } from '../../../shared/utils/webviewEscaping';
import { hintAttr } from '../common/hintFooter';

export type PassingStrings = Pick<UiStrings, 'trackPassing' | 'trackPassingHint' | 'trackKeep' | 'trackKeepHint' | 'tracksAndPassing' | 'trackAndPassing' | 'passingAlone' | 'uiLocale'>;

/** What stands over the headers while there is one: how many are tracks, and that one is not. */
export function passingCount(tracks: number, strings: PassingStrings): string {
    return tracks === 0 ? strings.passingAlone : tracks === 1 ? strings.trackAndPassing : strings.tracksAndPassing.replace('{n}', uiNumber(tracks, strings.uiLocale));
}

export function syncPassingRows(document: Document, strings: PassingStrings, isPassing: (filePath: string) => boolean): void {
    document.querySelectorAll<HTMLElement>('.track-row[data-file-path]').forEach(row => {
        const passing = isPassing(row.dataset.filePath ?? '');
        if (row.classList.contains('is-passing') === passing) return;
        row.classList.toggle('is-passing', passing);
        if (!passing) { row.querySelectorAll('.track-passing').forEach(part => { part.remove(); }); return; }
        row.querySelector('.track-title-row')?.insertAdjacentHTML('beforeend', `<span class="track-passing track-passing-word"${hintAttr(strings.trackPassingHint)}>${escapeHtml(strings.trackPassing)}</span>`);
        const name = row.querySelector('.track-name-full, .track-name')?.textContent?.trim() ?? '';
        row.querySelector('.track-mark')?.parentElement?.insertAdjacentHTML('beforeend', `<button class="track-btn track-passing" data-action="track-keep" data-track-id="${escapeHtml(row.dataset.trackId ?? '')}"${hintAttr(strings.trackKeepHint)} aria-label="${escapeHtml(`${strings.trackKeep}: ${name}`)}">${escapeHtml(strings.trackKeep)}</button>`);
    });
}
