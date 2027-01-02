import { isMetadataCandidate } from '../../../shared/analysis/entryMetadata';
import { OrderedSelection } from '../../../shared/utils/directorySelection';

export interface SelectionSyncInit {
    rootLabel: string;
    /** Every file the host lists (a folder's, or files opened on their own). */
    listedFilePaths: readonly string[];
    selectedFilePaths: readonly unknown[];
    /** The page lists the host's files (the entry table); otherwise it shows only the tracks it was opened with. */
    listsFiles: boolean;
}

export interface SelectedFilesRequest {
    requestId: string;
    filePaths: string[];
    clearAll?: true;
    /** The one of them shown for a look, no track: the first a host lets go where it has no room, and not kept for the next time. */
    passing?: string;
}

/** A file listed as a recording before anything of it was read: a CSV may be a table of conditions beside them. */
const surelyRecording = (path: string): boolean => !isMetadataCandidate(path);

/**
 * The files the comparison shows as tracks and what it last agreed with the host about them: the folder label,
 * how many recordings the host lists, the host's last reported selection, and a ▶ waiting for its file's track.
 */
export class SelectionSync {
    readonly listedFilePaths: string[];
    private readonly selection = new OrderedSelection();
    private rootLabelValue: string;
    /** The files the host lists now, and how many of them are recordings. */
    private listing: readonly string[];
    private listedCountValue: number;
    /** Which of the listed files are recordings, as far as their first rows were read. */
    private isRecording = surelyRecording;
    private hostSelection = new Set<string>();
    /** The files of the last request to analyse that the host has not answered for yet (a result, or left out). */
    private awaiting = new Set<string>();
    private requestSeq = 0;
    /** The recording shown for a look, no track (docs/design-spec.md D11); and whether the host has reported it since. */
    private look: { filePath: string; reported: boolean } | null = null;
    /** The ones looked at before it, until the host reports them no more: none of them was ever a track. */
    private readonly looked = new Set<string>();

    constructor(init: SelectionSyncInit) {
        this.rootLabelValue = init.rootLabel;
        this.listedFilePaths = init.listedFilePaths.slice();
        this.listing = init.listsFiles ? this.listedFilePaths : [];
        this.listedCountValue = this.listing.filter(surelyRecording).length;
        init.selectedFilePaths.forEach(filePath => {
            if (typeof filePath === 'string') this.selection.add(filePath);
        });
    }

    /** The files shown as tracks, in the order they were chosen. */
    get paths(): readonly string[] { return this.selection.paths; }
    get rootLabel(): string { return this.rootLabelValue; }
    /** How many recordings the host lists: the entry table's rows. */
    get listedCount(): number { return this.listedCountValue; }
    /** Whether the host lists no file at all: the list has nothing to show, nor a file left out to name. */
    get listsNothing(): boolean { return !this.listing.length; }

    has(filePath: string): boolean { return this.selection.has(filePath); }
    add(filePath: string, after?: readonly string[]): void {
        this.selection.add(filePath, after);
        this.looked.delete(filePath);
        if (this.passing === filePath) this.look = null;
    }
    remove(filePath: string): void { this.selection.remove(filePath); }
    clear(): void { this.selection.clear(); }

    /** The recording shown for a look beside the tracks; null: none. It is in none of `paths`. */
    get passing(): string | null { return this.look?.filePath ?? null; }
    /** Whether the file is drawn for a look alone: now, or until its row has gone. */
    isPassing(filePath: string): boolean { return !this.has(filePath) && (this.passing === filePath || this.looked.has(filePath)); }
    /** Another is looked at, in the place of the one there was; null: none. */
    lookAt(filePath: string | null): void {
        if (this.passing === filePath) return;
        if (this.passing !== null) this.looked.add(this.passing);
        this.look = filePath === null || this.has(filePath) ? null : { filePath, reported: false };
        if (filePath !== null) this.looked.delete(filePath);
    }

    /** The host listed `filePaths` under `rootLabel`; a new folder starts with no tracks. */
    showListing(rootLabel: string, filePaths: readonly string[], newFolder: boolean): void {
        this.rootLabelValue = rootLabel;
        if (newFolder) {
            this.selection.clear();
            this.look = null;
            this.looked.clear();
            this.isRecording = surelyRecording;
        }
        this.listing = filePaths;
        // Files beside the current ones: the CSVs already read stay what they were read as.
        this.listedCountValue = filePaths.filter(this.isRecording).length;
    }

    /** The first rows of the listed CSVs were read: the recordings are counted again. What the count was, where it changed. */
    recount(isRecording: (path: string) => boolean): number | null {
        const before = this.listedCountValue;
        this.isRecording = isRecording;
        this.listedCountValue = this.listing.filter(isRecording).length;
        return this.listedCountValue === before ? null : before;
    }

    /**
     * The host reports `filePaths` selected: they become the tracks. Returns the ones it did not report last time
     * (opened again with the picker after their track was taken off); one it still reports from before (an update
     * that crossed a removal) is not among them.
     */
    adoptHostSelection(filePaths: readonly string[]): string[] {
        const newlySelected = filePaths.filter(filePath => !this.hostSelection.has(filePath));
        this.hostSelection = new Set(filePaths);
        this.selection.clear();
        filePaths.filter(filePath => filePath !== this.passing && !this.looked.has(filePath)).forEach(filePath => this.selection.add(filePath));
        // (An answer sent before it was asked for does not have it yet; gone once it was there, it was let go.)
        if (this.look && filePaths.includes(this.look.filePath)) this.look.reported = true; else if (this.look?.reported) this.look = null;
        return newlySelected;
    }

    /**
     * The host answered (an analysis update): each file with a result (shown, failed, or one the track store keeps
     * off) is answered, and so is each one the host no longer reports selected (left out, its analysis cancelled).
     */
    noteAnswer(resultPaths: readonly string[], hostSelected: readonly string[] | undefined): void {
        for (const filePath of resultPaths) this.awaiting.delete(filePath);
        if (hostSelected) {
            const selected = new Set(hostSelected);
            for (const filePath of [...this.awaiting]) if (!selected.has(filePath)) this.awaiting.delete(filePath);
            for (const filePath of [...this.looked]) if (!selected.has(filePath) && !resultPaths.includes(filePath)) this.looked.delete(filePath);
        }
    }

    /**
     * How many of the files chosen are read of how many there are. A file is still on its way only while the host
     * has not answered for it since it was last asked for and `isRead` (its track is in) says no: the host reading
     * it, the browser build's Python starting. A file the host will not answer for (an answer that crossed a
     * removal, a cancelled analysis) is never counted as on its way, so the count never waits for good (#853).
     */
    readProgress(isRead: (filePath: string) => boolean): { read: number; total: number } {
        const paths = this.wanted();
        return { read: paths.filter(filePath => !this.awaiting.has(filePath) || isRead(filePath)).length, total: paths.length };
    }

    /** What the host is asked for: the tracks, and last the one looked at. */
    private wanted(): readonly string[] { return this.passing === null ? this.selection.paths : [...this.selection.paths, this.passing]; }

    /** The message asking the host to analyse the tracks chosen; each has its own request id. */
    nextRequest(sessionId: string, clearAll = false): SelectedFilesRequest {
        this.requestSeq += 1;
        // Built from the host's listing, so the array is of the same realm as the state the host injected.
        const filePaths = this.listedFilePaths.slice(0, 0);
        filePaths.push(...this.wanted());
        // The newest request is the one answered: its files are awaited until the host answers for them.
        this.awaiting = new Set(this.wanted());
        return {
            requestId: 'selection-' + sessionId + '-' + this.requestSeq,
            filePaths,
            ...(clearAll ? { clearAll: true as const } : {}), ...(this.passing === null ? {} : { passing: this.passing }),
        };
    }
}
