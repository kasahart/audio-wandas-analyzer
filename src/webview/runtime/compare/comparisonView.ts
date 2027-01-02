/**
 * Whether the comparison shows in the place of the tracks' rows, and the ways in and out of it: from the tracks, from
 * the folder's table, and back to the one it was opened from.
 */
import { fileOfKey } from '../../../shared/dataset/datasetTable';
import type { ComparisonState } from '../../state/comparison';
import type { LayoutSettings } from '../common/layoutSettings';
import type { TrackStageMode } from './trackStageMode';

export interface ComparisonViewDeps {
    document: Document;
    /** The comparison's screen, once it is made. */
    stage(): TrackStageMode | null;
    comparison: Pick<ComparisonState, 'slots' | 'baseGroup' | 'baseOwn' | 'quietly'>;
    layout: Pick<LayoutSettings, 'spectrumCollapsed' | 'setSpectrumCollapsed' | 'invalidateCanvasSizes'>;
    /** The folder's table: the row picked, the roles, and the table itself again. */
    entry(): { pickedLine(): string | null | undefined; isListed(): boolean; grouped(): boolean; baseCondition(): string | null; members(condition: string): ReadonlyArray<{ key: string }>; setTrackRole(filePath: string, slot: number | null): void; show(): void };
    /** The recording chosen on the page. */
    chosen(): string | null;
    /** The files of the rows shown, each once, in their order. */
    shownFiles(): string[];
    /** Files are made tracks beside those shown. */
    addTracks(filePaths: readonly string[]): void;
    /** A file's row comes into sight, once it is drawn. */
    revealRow(filePath: string): void;
    /** The loop heard over an event's own stretch gives way to the region. */
    endEvent(): void;
    /** After either came to show: the bar of conditions, the arrangement's switch and the drawing follow. */
    changed(): void;
}

export function createComparisonView(deps: ComparisonViewDeps) {
    const { document, layout, comparison } = deps;
    let shown = false;
    /** Where it was opened from, where Esc goes back to: the tracks' 重ねる, or the entry table. */
    let from: 'tracks' | 'table' = 'tracks';
    /** Left the comparison, which does not draw the spectra it hides: they are drawn on the next frame. */
    let spectraHeld = false;
    /** The cursor spectrum's state before the comparison folded it (it belongs to the rows): restored on leaving. */
    let foldedBefore: boolean | null = null;
    function show(next: boolean): void {
        // The comparison takes the height for its plots, so both their axes stay in sight.
        if (next && !shown) {
            foldedBefore = layout.spectrumCollapsed;
            if (!layout.spectrumCollapsed) layout.setSpectrumCollapsed(true);
        } else if (!next && shown && foldedBefore !== null) {
            if (layout.spectrumCollapsed !== foldedBefore) layout.setSpectrumCollapsed(foldedBefore);
            foldedBefore = null;
        }
        if (!next) deps.endEvent();
        // Not drawn while the comparison showed: the spectra are drawn again, from what is held, with the next frame.
        if (shown && !next) spectraHeld = true;
        shown = next;
        const stage = deps.stage();
        stage?.setActive(next);
        document.body.classList.toggle('is-stage-view', next);
        // The track lanes, on one time axis, share the toolbar's readout above them (R7); the comparison reads in its own row.
        layout.invalidateCanvasSizes();
        // The comparison opens on the chosen recording's, where it holds one of the roles Compare 1–3.
        // (Of two channels of one recording in two roles, the row picked.)
        const line = deps.entry().pickedLine(), chosen = deps.chosen();
        if (next && chosen) stage?.showCompared(chosen, line && fileOfKey(line) === chosen ? line : undefined);
        deps.changed();
        // The side left takes no more keys: the browser lets go of the focus in it only once it is hidden and a frame
        // drawn, and a digit pressed before that gave a recording's chip there its role instead of comparing that slot (#1250).
        const at = document.activeElement as HTMLElement | null, left = next ? document.getElementById('stacked-wrap') : stage?.root;
        if (at && left?.contains(at)) at.blur();
    }
    /**
     * The roles the comparison opens on while nothing is compared, as it would draw every line grey: compare 1 is the
     * first recording shown that is not of the base. A base chosen stays: a recording, a condition or a group, or the
     * median that grouped rows have by themselves; with none, the first recording shown is the base. The legend changes them.
     * Beside a folder's list no number is given by itself (D11): the comparison asks for a recording's 1 to be pressed there.
     */
    function firstRoles(): Array<[file: string, slot: number]> {
        const files = deps.shownFiles(), entry = deps.entry(), [own, ...compared] = comparison.slots();
        if (compared.some(Boolean) || entry.isListed()) return [];
        if (!own && comparison.baseGroup() === null && !comparison.baseOwn() && !entry.grouped()) return files.length >= 2 ? [[files[0], 0], [files[1], 1]] : [];
        const condition = own ? null : entry.baseCondition(), base = own ? [own] : condition === null ? [] : entry.members(condition).map(member => member.key);
        const baseFiles = new Set(base.map(fileOfKey));
        // (One of a group's own recordings is measured against the others of it.)
        const next = files.find(file => !baseFiles.has(file)) ?? (baseFiles.size > 1 ? files[0] : undefined);
        return next === undefined ? [] : [[next, 1]];
    }
    return {
        shown: (): boolean => shown,
        /** The spectra wait to be drawn again. */
        spectraHeld: (): boolean => spectraHeld,
        /** Whether they are to be drawn now: once after the comparison is left. */
        takeSpectra(): boolean {
            const due = spectraHeld && !shown;
            if (due) spectraHeld = false;
            return due;
        },
        openedFrom(this: void, where: 'tracks' | 'table'): void { from = where; },
        openFromTracks(this: void): void {
            from = 'tracks';
            // (What it opens on is no edit: there is nothing to go back to.)
            if (!shown) comparison.quietly(() => { for (const [file, slot] of firstRoles()) deps.entry().setTrackRole(file, slot); });
            show(true);
        },
        /** The table's files are compared beside the tracks already shown, as a step of the Recipe. */
        openFromTable(this: void, filePaths: readonly string[], step: string | undefined): void {
            deps.addTracks(filePaths);
            from = 'table';
            deps.stage()?.open(step);
            show(true);
            // The table it was opened from is beside it now and gave the focus away: it goes to the comparison's row of
            // controls. A control elsewhere that opened it (the switch at the top) keeps the focus.
            const at = document.activeElement;
            if (!at || at === document.body || at.closest('[data-entry-screen]')) deps.stage()?.root.querySelector<HTMLElement>('.track-stage-controls')?.focus({ preventScroll: true });
        },
        showTracks: (): void => show(false),
        /**
         * Esc goes back to where the comparison was opened: the entry table, or the tracks (playback, zoom and
         * selection as they were, the compared recording's lane in sight).
         */
        back(this: void): void {
            if (from === 'table') { deps.entry().show(); return; }
            const line = deps.stage()?.snapshot().comparing;
            show(false);
            if (line) deps.revealRow(fileOfKey(line));
        },
    };
}
