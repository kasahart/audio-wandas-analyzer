import { THUMB, THUMB_COLUMN_PX } from '../common/rowThumbs';

/** The room of the folder's table, the table's small pictures and the recordings that travel between two arrangements. (A part of the page's one style sheet: panels/comparisonDocument.ts puts them in order.) */
export function entryPicturesStyles(travelLayerClass: string): string {
    return `
        .entry-main { position: relative; flex: 1; display: flex; flex-direction: column; min-width: 0; min-height: 0; }
        /* The recordings on their way between two arrangements (arrangeTravel.ts): over the page as far as the bar of controls, taking no input. */
        .${travelLayerClass} { position: fixed; left: 0; top: 0; z-index: 70; pointer-events: none; }
        .entry-table-wrap { position: relative; flex: 1; overflow: auto; min-width: 0; container: entry-table / inline-size; }
        /* A row's small picture (rowThumbs.ts): laid over its column, under the head that stays, and not in the pointer's way.
           Until its picture is drawn a row has a quiet frame in its place. */
        .entry-table col.entry-col-thumb-w { width: ${THUMB_COLUMN_PX}px; }
        .entry-table td.entry-thumb-cell, .entry-table th.entry-thumb-h { padding: 0; }
        .entry-table thead th { z-index: 2; }
        .entry-thumbs { position: absolute; left: 0; top: 0; z-index: 1; pointer-events: none; }
        .entry-thumbs[hidden] { display: none; }
        .entry-thumb { position: absolute; box-sizing: border-box; width: ${THUMB.width}px; height: ${THUMB.height}px; overflow: hidden; border-radius: 2px; }
        .entry-thumb:not(.is-drawn) { border: 1px solid var(--line); opacity: 0.6; }
        .entry-thumb:not(.is-drawn) canvas { visibility: hidden; }
`;
}
