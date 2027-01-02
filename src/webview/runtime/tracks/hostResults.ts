/** What the host says of the recordings: another list of them, new results of their analysis, how far it is. */
import type { UiStrings } from '../../../shared/i18n/strings';
import type { HostInboundMessage } from '../common/hostMessaging';
import type { SelectionSync } from '../common/selectionSync';
import type { ComparisonTrackState } from '../common/types';
import type { TrackStore } from './trackStore';

export interface HostResultsDeps {
    strings: Pick<UiStrings, 'announceAnalysisDone' | 'reanalyzingFiles'>;
    store: Pick<TrackStore, 'allowExplicitSelection' | 'applyAnalysisUpdate' | 'noneReturns'>;
    selection: Pick<SelectionSync, 'noteAnswer' | 'adoptHostSelection' | 'showListing'>;
    /** The panel that lists the sources. */
    sources: { shown(): void; countListed(): void; listed(): void; offer(): void };
    /** The footer says that an analysis runs, and on what. */
    busy(on: boolean, text?: string): void;
    /** What was chosen, the region and the band were of the recordings before. */
    forgetChoices(): void;
    /** Spectra and reads asked for are of the results before. */
    forgetAnswers(): void;
    /** The tracks are of new results now (another analysis id with them). */
    renewed(): void;
    /** The rows and the sound made again; `reordered`: the tracks stand at other places among the results. */
    rebuild(reordered: boolean): void;
    announce(text: string): void;
    redraw(): void;
    /** Files asked for are no tracks: they are compared in no place, and the line under the top row says so until it is closed (null: off). */
    leftOut(filePaths: readonly string[], text: string | null, full: readonly string[]): void;
    /** After new results: the table, the cursor's spectra and the tests' view of the page. */
    updated(): void;
}

export function createHostResults(deps: HostResultsDeps) {
    const { strings, store, selection, sources } = deps;
    /** The host's new results: the tracks are rebuilt around them, keeping each track's identity and runtime state. */
    function update(results: ComparisonTrackState[], chosenByHost: string[] | undefined): void {
        selection.noteAnswer(results.map(result => result.filePath), chosenByHost);
        if (chosenByHost) {
            // A file the host newly selects (opened again with the picker after its track was taken off) is shown
            // again; one it still reports from before (an update that crossed the removal) stays off.
            const shown = selection.adoptHostSelection(chosenByHost);
            for (const filePath of shown) store.allowExplicitSelection(filePath);
            // (Such as a sample's: there is something to see now, which the list opened by itself would cover.)
            if (shown.length) sources.shown();
            sources.countListed();
        }
        deps.busy(false);
        deps.forgetAnswers();
        const changed = store.applyAnalysisUpdate(results);
        deps.renewed();
        deps.rebuild(changed.protocolOrderChanged);
        deps.announce((strings.announceAnalysisDone || 'Analysis complete: {count} tracks').replace('{count}', String(changed.results.length)));
        deps.updated();
    }
    return {
        /**
         * The entry table in the side panel lists the sources; the tracks shown are chosen there. A folder opened starts
         * with no tracks; files listed beside the current ones (added, dropped) keep the tracks shown.
         */
        listed(this: void, filePaths: string[], label: string, newFolder: boolean): void {
            if (newFolder || !filePaths.length) deps.forgetChoices();
            if (newFolder) store.noneReturns();
            if (newFolder || !filePaths.length) deps.leftOut([], null, []);
            selection.showListing(label, filePaths, newFolder);
            sources.listed();
            if (newFolder) sources.offer();
            deps.redraw();
        },
        /** `listing`: the page lists files, whose choice the host answers with. */
        received(this: void, message: HostInboundMessage, listing: boolean): void {
            if (message.type === 'reanalyze-start') deps.busy(true, strings.reanalyzingFiles.replace('{count}', String(typeof message.count === 'number' ? message.count : 0)));
            else if (message.type === 'reanalyze-end') deps.busy(false);
            else if (message.type === 'analysis-file-progress') deps.busy(true, `(${message.current}/${message.total}) ${message.fileName || ''}`);
            else if (message.type === 'files-left-out') deps.leftOut(message.filePaths, message.text, message.full ?? []);
            else if (message.type === 'analysis-update' && Array.isArray(message.results)) update(message.results, listing ? message.selectedFilePaths : undefined);
        },
    };
}
