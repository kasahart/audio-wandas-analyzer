/**
 * The folder screen's row of conditions (entryTableHtml.ts), a row as conditionRow.ts lays it: what applies to the
 * arrangement on screen (Trend, Distribution, Table, Tiles), the rest in its "…" menu. Its controls are the
 * table's, the tiles' and the trend's own.
 */
import { conditionsToMove, createConditionRow, type ConditionItem, type ConditionRow } from '../common/conditionRow';

export { conditionsToMove, type ConditionItem };

/** The folder's arrangements (the stops of the switch at the top left of the tracks). */
export type FolderStop = 'trend' | 'distribution' | 'table' | 'tiles';

/** The arrangement the folder screen shows, from its own states. */
export function folderStopOf(state: { trend: boolean; distributionOnly: boolean; tiles: boolean }): FolderStop {
    return state.trend ? 'trend' : state.distributionOnly ? 'distribution' : state.tiles ? 'tiles' : 'table';
}

/** At this width and wider the conditions are one line; narrower, two at most; in a side panel narrower than the second width, three. */
export const ONE_LINE_FROM_PX = 1360, TWO_LINES_FROM_PX = 560;

/** A line of the row (a control's height) and the room between two (CSS px), as the style sheet sets them. */
export const LINE_PX = 28, LINE_GAP_PX = 4;

export const conditionLines = (width: number): 1 | 2 | 3 => (width >= ONE_LINE_FROM_PX ? 1 : width >= TWO_LINES_FROM_PX ? 2 : 3);

export interface EntryConditionsDeps {
    document: Document;
    screen: HTMLElement;
    ResizeObserver?: typeof ResizeObserver;
    MutationObserver?: typeof MutationObserver;
    /** The arrangement on screen. */
    stop(): FolderStop;
    /** The screen went to another arrangement. */
    stopChanged?(stop: FolderStop): void;
    /** The words of the short word that stands for the filters while they are in the menu. */
    filtersBrief(): string;
}

export type EntryConditions = Omit<ConditionRow, 'inspect'> & { inspect(): { stop: FolderStop; lines: number; allowed: number; row: string[]; more: string[] } };

export function createEntryConditions(deps: EntryConditionsDeps): EntryConditions {
    const { screen } = deps;
    const part = <T extends HTMLElement>(selector: string): T => {
        const found = screen.querySelector<T>(selector);
        if (!found) throw new Error(`entry conditions: no ${selector}`);
        return found;
    };
    const row = createConditionRow({
        document: deps.document, root: screen, row: part('[data-entry-cond-items]'), more: part<HTMLDetailsElement>('[data-entry-more]'), over: part('[data-entry-more-over]'), pop: part('[data-entry-more-pop]'),
        linePx: LINE_PX, gapPx: LINE_GAP_PX, allowed: conditionLines,
        ...(deps.ResizeObserver ? { ResizeObserver: deps.ResizeObserver } : {}), ...(deps.MutationObserver ? { MutationObserver: deps.MutationObserver } : {}),
        stop: () => deps.stop(), ...(deps.stopChanged ? { stopChanged: stop => deps.stopChanged?.(stop as FolderStop) } : {}),
        // The filters gone, a short word stands for them in the row (how many there are).
        brief: { item: part('[data-cond="filters-brief"]'), of: 'filters', text: () => deps.filtersBrief() },
    });
    return { ...row, inspect: () => ({ ...row.inspect(), stop: deps.stop() }) };
}
