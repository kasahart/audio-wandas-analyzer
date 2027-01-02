import { SessionRequests } from '../shared/analysis/analysisSession';
import { createLatestAnswers, type AnswerVersion } from '../shared/answers/latestAnswers';
import type { AnalysisResultWithError, DirectoryTreeNode } from '../shared/analysis/analysisTypes';

export interface DisposableLike {
    dispose(): void;
}

export interface PanelWebviewPort {
    postMessage(message: unknown): Thenable<boolean>;
    onDidReceiveMessage(listener: (message: unknown) => unknown): DisposableLike;
}

export interface PanelPort {
    webview: PanelWebviewPort;
}

export interface DirectorySelectionState {
    rootPath: string;
    tree: DirectoryTreeNode[];
    allFilePaths: string[];
    /** Files added from outside the folder (＋ Add files): listed and selectable beside the folder's. */
    extraFilePaths?: string[];
    /** Those not shown because their analysis was cancelled (Python started anew), not because the person unticked them. */
    cancelledFilePaths?: string[];
    selectedFilePaths: string[];
    /** The one of them the page shows for a look, no track: a page opened anew does not show it. */
    passing?: string | undefined;
}

const madeUnder = (under: string, analysisRevision: number): AnswerVersion => ({ fileVersion: under, calibration: String(analysisRevision) });

export class PanelSession<P extends PanelPort = PanelPort> {
    readonly panel: P;
    directorySelection: DirectorySelectionState | null = null;
    activeResultPaths: string[] = [];
    private readonly generation = new SessionRequests();
    /**
     * The folder's analyses, each kept under what it was made under (analysedUnder: the STFT asked and the file's
     * version on disk) and its calibration revision: a file selected again is shown from here only under the same,
     * never an analysis of another STFT, version or calibration.
     */
    private readonly cached = createLatestAnswers<AnalysisResultWithError>();

    get latestRequestId(): string | undefined { return this.generation.latestRequestId; }
    private messageDisposable: DisposableLike | null = null;
    private pythonEnvironmentSubscription: DisposableLike | null = null;
    private disposed = false;
    /** The page was made while Python was not ready: when it is loaded anew (its tab in front again) it shows that again. */
    madeWithoutPython = false;

    constructor(panel: P) {
        this.panel = panel;
    }

    get isDisposed(): boolean {
        return this.disposed;
    }

    setDirectorySelection(selection: DirectorySelectionState): void {
        this.invalidateState();
        this.directorySelection = selection;
        this.cached.clear();
        this.activeResultPaths = [];
    }

    setActiveResults(filePaths: string[]): void {
        this.activeResultPaths = [...filePaths];
    }

    /** Keeps analyses for the folder's files, each under what it was made under (`under`: analysedUnder). */
    cacheResults(results: AnalysisResultWithError[], under: (filePath: string) => string): void {
        if (!this.directorySelection) { return; }
        for (const result of results) {
            this.cached.set(result.filePath, result, { version: madeUnder(under(result.filePath), result.analysisRevision ?? 0) });
        }
    }

    /** Whether a file's cached analysis is of this calibration revision and made under `under`; one that is not, or that only says Python was not ready, is let go. */
    hasCachedResult(filePath: string, expectedAnalysisRevision: number, under: string): boolean {
        if (this.directorySelection === null) return false;
        if (!this.cached.wanted(filePath, madeUnder(under, expectedAnalysisRevision)) && !this.cached.get(filePath)?.pythonNotReady) return true;
        this.cached.delete(filePath);
        return false;
    }

    /** The kept analyses of these files, in their order; a file with none is left out. */
    cachedResults(filePaths: readonly string[]): AnalysisResultWithError[] {
        return filePaths.flatMap((filePath) => this.cached.get(filePath) ?? []);
    }

    /**
     * What the analysis the panel shows of each file was made under (analysedUnder), taken BEFORE that analysis read
     * the file: a write during the analysis then differs from it and is told. Kept for every way a file is shown (a
     * folder's selection, ＋ files, a file opened alone, an analysis again), so the watcher can tell a write already
     * read from a new one (PanelController.toldChanged).
     */
    private readUnder = new Map<string, string>();

    /** The files now shown were analysed under these (analysedUnder before the analysis). */
    noteRead(under: ReadonlyMap<string, string>, filePaths: readonly string[]): void {
        for (const filePath of filePaths) {
            const at = under.get(filePath);
            if (at === undefined) this.readUnder.delete(filePath); else this.readUnder.set(filePath, at);
        }
    }

    /** What the shown analysis of the file was made under, if one is shown. */
    readUnderOf(filePath: string): string | undefined {
        return this.readUnder.get(filePath);
    }

    /** A file written on disk: its cached analysis is of the old version. */
    forgetCached(filePath: string): void {
        this.cached.delete(filePath);
        this.readUnder.delete(filePath);
    }

    clearDirectorySelection(): void {
        this.invalidateState();
        this.directorySelection = null;
        this.cached.clear();
    }

    getActiveFilePaths(): string[] {
        return this.directorySelection
            ? [...this.directorySelection.selectedFilePaths]
            : [...this.activeResultPaths];
    }

    /** Every path the panel may name a file by: the folder's listing, the selection and the tracks shown. */
    knownFilePaths(): string[] {
        return [...new Set([...(this.directorySelection?.allFilePaths ?? []), ...(this.directorySelection?.selectedFilePaths ?? []), ...this.activeResultPaths])];
    }

    /** Whether a webview request may name this file: one the folder listed, added beside it, or shown. */
    allowsFile(filePath: string): boolean {
        return this.activeResultPaths.includes(filePath)
            || (this.directorySelection !== null && (
                this.directorySelection.allFilePaths.includes(filePath)
                || this.directorySelection.selectedFilePaths.includes(filePath)));
    }

    beginStateRequest(requestId?: string): number {
        return this.generation.begin(requestId);
    }

    isCurrent(revision: number, requestId?: string): boolean {
        return !this.disposed
            && this.generation.isCurrent(revision, requestId);
    }

    bindMessageListener(disposable: DisposableLike): void {
        this.messageDisposable?.dispose();
        this.messageDisposable = disposable;
    }

    bindPythonEnvironment(disposable: DisposableLike): void {
        this.pythonEnvironmentSubscription?.dispose();
        this.pythonEnvironmentSubscription = disposable;
    }

    postMessage(message: unknown): Thenable<boolean> {
        if (this.disposed) { return Promise.resolve(false); }
        return this.panel.webview.postMessage(message);
    }

    dispose(): void {
        if (this.disposed) { return; }
        this.disposed = true;
        this.generation.dispose();
        this.messageDisposable?.dispose();
        this.messageDisposable = null;
        this.pythonEnvironmentSubscription?.dispose();
        this.pythonEnvironmentSubscription = null;
        this.directorySelection = null;
        this.cached.clear();
        this.activeResultPaths = [];
    }

    private invalidateState(): number {
        return this.generation.advance();
    }
}
