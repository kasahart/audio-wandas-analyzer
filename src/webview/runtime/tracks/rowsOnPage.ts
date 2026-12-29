/** The rows on the page: their Figures shown at the lanes' heights, and what a row says of itself and of the pointer on it. */
import { STFT_OVERLAP_PERCENT_OPTIONS } from '../../../shared/analysis/analysisTypes';
import { fillTemplate, type UiStrings } from '../../../shared/i18n/strings';
import type { ScreenRow, TrackRowsScreen, TrackRowsScreenDeps } from '../../screens/trackRowsScreen';
import { paintOverPlots } from '../common/canvasOverlays';
import type { createFrameControlsBox } from './frameControlsBox';
import type { ShownRows } from './shownRows';
import { spectrogramFailureText } from './spectrogramRaster';

export interface RowsOnPageDeps {
    document: Document;
    window: Pick<Window, 'devicePixelRatio'>;
    shown: Pick<ShownRows, 'rows' | 'heights'>;
    rows: Pick<TrackRowsScreen, 'show'>;
    controls: Pick<ReturnType<typeof createFrameControlsBox>, 'choose' | 'leave'>;
}

/** Shows the rows' Figures on the lanes' heights (the split lies over the room between a row's two lanes). */
export function showRowFigures({ document, window, shown, rows, controls }: RowsOnPageDeps): void {
    const heights = shown.heights(), wrapper = document.getElementById('tracks-wrapper');
    wrapper?.style.setProperty('--row-wave', heights.wave + 'px');
    wrapper?.style.setProperty('--row-spec', heights.spec + 'px');
    controls.choose(shown.rows());
    rows.show();
    // A row not drawn now (scrolled out of view, failed) keeps no line on its layer, which stays the box's size.
    for (const host of wrapper?.querySelectorAll<HTMLElement>('.track-row-figure') ?? []) {
        if (host.querySelector('canvas[data-figure]')) continue;
        // (Nor the frame's controls: they would stand over the words in its place.)
        controls.leave(host);
        const layer = host.querySelector<HTMLCanvasElement>('canvas.track-row-layer');
        if (layer && host.clientWidth > 0) paintOverPlots(layer, { width: host.clientWidth, height: host.clientHeight }, window.devicePixelRatio || 1, [], () => undefined);
    }
}

/** What stands in a lane with no picture yet. */
export function rowSays(strings: UiStrings, ...[said, reason, row]: Parameters<TrackRowsScreenDeps['says']>): string {
    if ((row as Pick<ScreenRow, 'changed'>).changed) return strings.sourceChangedLane;
    if (said === 'failed') return spectrogramFailureText(strings, reason ?? '');
    if (said === 'no-memory') {
        // Of the overlaps ⚙ offers, the largest that fits; where none does, the automatic settings do.
        const overlap = STFT_OVERLAP_PERCENT_OPTIONS.filter(percent => percent <= Number(reason ?? -1)).at(-1);
        return overlap === undefined ? strings.rowNoMemory : fillTemplate(strings.rowNoMemoryOverlap, { overlap });
    }
    return said === 'too-large' ? strings.rowTooLarge : said === 'too-short' ? strings.rowTooShort : strings.spectrogramLoading;
}

/** The footer's words for what a press does where the pointer is on a row. */
export function rowHint(strings: UiStrings, where: string, page: { zoomArmed: boolean; touchPlays: boolean }): string {
    if (where === 'colour') return strings.hintSpectrogramColorbar;
    if (where === 'axis') return strings.compareHintAxis;
    const drag = page.zoomArmed ? strings.hintZoomDragRows : (page.touchPlays ? strings.hintRowClickPlays : strings.hintRowClickPlaces) + ' / ' + strings.hintRowDrag;
    return page.zoomArmed ? drag : [drag, strings.hintDoubleClickResetZoom, strings.hintWheelGestures].join(' / ');
}
