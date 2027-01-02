import { promises as fs } from 'fs';
import * as path from 'path';
import { findingsFile } from './findingsFile';
import { createFolderStore, isFolderKey } from './folderStore';
import * as vscode from 'vscode';
import {
    type AnalysisResultWithError,
    type AnalysisUpdateMessage,
    type ComparisonPanelReadyMessage,
    type SpectrogramSettings,
    type StftOptions,
} from '../shared/analysis/analysisTypes';
import { type AnalyzeSelectedFilesMessage, type SelectionTargetKind } from '../shared/utils/audioTarget';
import {
    collectAudioFilePaths,
    diffSelectedAudioFilePaths,
    sanitizeSelectedAudioFilePaths,
} from '../shared/utils/directorySelection';
import { ComparisonPanel } from '../webview/panels/ComparisonPanel';
import type { SampleOpeningMessage } from '../shared/samples/sampleOpeningMessage';
import { fileCountLabel, fillTemplate, getStrings, leftOutText, type UiStrings } from '../shared/i18n/strings';
import type { AnalysisHost, AnalysisOrchestrator } from './analysisOrchestrator';
import type { AnalysisClient } from '../shared/analysis/analysisClient';
import { userErrorText, type CalibrationRequestContext } from '../shared/protocol/backendProtocol';
import type { CalibrationChangeEvent } from '../shared/calibration/calibrationStore';
import { calibrationFileKey, type CalibrationStore } from './calibrationStore';
import type { ExportFlows } from './exportFlows';
import { appliedCalibration, calibratedChannels, type AppliedCalibration } from '../shared/analysis/calibrationModel';
import { calibrateAll } from '../shared/calibration/calibrateAll';
import { vscodeCalibrationDialogs } from './calibrationDialogs';
import { openSamples } from './openSamples';
import { dropSoundFolder, PanelSounds } from './soundFiles';
import { RecordingClaim, RecordingHost } from './recordingHost';
import { SummaryHost } from './summaryHost';
import { TileHost } from './tileHost';
import type { RecipeDocument } from '../shared/recipe/recipeSelection';
import type { PanelMessage } from '../shared/protocol/panelMessages';
import { ComparisonSessionController, type ComparisonSessionPorts, type SessionScope } from '../shared/session/comparisonSessionController';
import {
    PanelSession,
    type DisposableLike,
    type PanelPort,
} from './panelSession';
import type { PythonEnvironment, PythonEnvironmentState } from './pythonEnvironment';
import {
    loadPersistedStftOptions,
    loadSpectrogramSettings,
    saveSpectrogramSettings,
    type SpectrogramSettingsContext,
} from '../shared/analysis/savedSpectrogramSettings';
import { loadViewSettings, saveViewSettings, type ViewSettings } from '../shared/analysis/savedViewSettings';
import {
    buildDirectoryTree,
    MAX_DIRECTORY_ENTRIES,
    pickAudioFiles,
    pickAudioTarget,
    type DirectoryListing,
    type OpenDialog,
    type TargetFileSystem,
} from './targetDiscovery';
import { askModal, showError, showInformation, showWarning, withProgress } from './notify';

export interface PanelBackend extends Pick<AnalysisClient,
    | 'requestTrackAnswers'
    | 'releaseTrackDetail'
    | 'requestCursorAnswers'
    | 'requestPairAnswers'
    | 'requestRegionPeak'
    | 'requestFilterResponse'
    | 'requestBandAudio'
    | 'exportWavLoop'
    | 'buildRecipe'
    | 'scan'
    | 'figure'
    | 'abandonRequests'
    | 'calibrationFor'
    | 'calibrationSurvey'
    | 'record'
    | 'summary'
    | 'requestTileAnswers'
    | 'tileBuild'> {}

export interface PanelAnalysis {
    analyzeFiles: AnalysisOrchestrator['analyzeFiles'];
    warmup(): void;
}

export interface PanelHandle extends PanelPort {
    onDidDispose(listener: () => unknown): DisposableLike;
    /** VS Code's: the page is discarded while the panel is hidden (a recording then ends and is kept). */
    onDidChangeViewState?(listener: (event: { webviewPanel: { visible: boolean } }) => unknown): DisposableLike;
}

/** A CSV a folder brings with it (a sample set's scores): attached to that folder only, never kept as the user's CSV. */
export type FolderCsv = { name: string; text: string };

/** How a folder opens: with the CSV it brings and, for a sample set, what it shows as it opens. */
export interface AnalyzeTargetOptions {
    folderCsv?: FolderCsv;
    /** Sent to the folder's page once that page says it is ready, and never again (sampleOpening.ts). */
    sampleOpening?: SampleOpeningMessage;
}

export interface PanelFactory {
    /** The results the panel currently displays; directory updates and `showResults` record them here too. */
    getResults(panel: PanelHandle): AnalysisResultWithError[];
    updateResults(panel: PanelHandle, results: AnalysisResultWithError[]): void;
    /** Swaps in one file's result; undefined when the panel no longer shows that file. */
    replaceResult(panel: PanelHandle, result: AnalysisResultWithError): AnalysisResultWithError[] | undefined;
    updateDirectoryResults(results: AnalysisResultWithError[], panel: PanelHandle, selectedFilePaths?: string[]): Thenable<boolean>;
    showResults(
        extensionUri: vscode.Uri,
        results: AnalysisResultWithError[],
        existingPanel: PanelHandle | undefined,
        settings: SpectrogramSettings,
        viewSettings: ViewSettings,
    ): PanelHandle;
    showDirectory(
        extensionUri: vscode.Uri,
        rootPath: string,
        allFilePaths: string[],
        selectedFilePaths: string[],
        results: AnalysisResultWithError[],
        environment: PythonEnvironmentState,
        existingPanel: PanelHandle | undefined,
        settings: SpectrogramSettings,
        folderCsv: FolderCsv | undefined,
        viewSettings: ViewSettings,
    ): PanelHandle;
    /** The address the panel's page plays a recording from, as a track's sound has it ('' where it cannot play this kind of file). */
    audioSource?(panel: PanelHandle, filePath: string): string;
}

export interface PanelControllerHost {
    fileSystem: TargetFileSystem;
    showOpenDialog: OpenDialog;
    executeCommand(command: string, ...args: unknown[]): Thenable<unknown>;
    showInformation(message: string): void;
    showError(message: string): void;
    language(): string;
    withProgress: AnalysisHost['withProgress'];
    /** A file's version on disk (storedScanIdentity when left out): what a cached analysis of it is kept under. */
    fileVersion?: (filePath: string) => Promise<string | undefined>;
    /** Calls `changed` with a file's path whenever a file directly in `folder` is written, created or deleted. */
    watchFolder?: (folder: string, changed: (filePath: string) => void) => vscode.Disposable;
}

const defaultPanelFactory: PanelFactory = {
    getResults: (panel) => ComparisonPanel.getResults(panel),
    audioSource: (panel, filePath) => ComparisonPanel.audioSource(panel as vscode.WebviewPanel, filePath),
    updateResults: (panel, results) => ComparisonPanel.updateResults(panel, results),
    replaceResult: (panel, result) => ComparisonPanel.replaceResult(panel, result),
    updateDirectoryResults: (results, panel, selectedFilePaths) => ComparisonPanel.updateDirectoryResults(
        results, panel as vscode.WebviewPanel, selectedFilePaths,
    ),
    showResults: (extensionUri, results, existingPanel, settings, viewSettings) => ComparisonPanel.show(
        extensionUri,
        results,
        existingPanel as vscode.WebviewPanel | undefined,
        settings,
        viewSettings,
    ),
    showDirectory: (
        extensionUri,
        rootPath,
        allFilePaths,
        selectedFilePaths,
        results,
        environment,
        existingPanel,
        settings,
        folderCsv,
        viewSettings,
    ) => ComparisonPanel.showDirectorySelection(
        extensionUri,
        rootPath,
        allFilePaths,
        selectedFilePaths,
        results,
        environment,
        existingPanel as vscode.WebviewPanel | undefined,
        settings,
        folderCsv,
        viewSettings,
    ),
};

const defaultHost: PanelControllerHost = {
    fileSystem: vscode.workspace.fs,
    showOpenDialog: (options) => vscode.window.showOpenDialog(options),
    executeCommand: (command, ...args) => vscode.commands.executeCommand(command, ...args),
    showInformation: (message) => { void showInformation(message); },
    showError: (message) => { void showError(message); },
    language: () => vscode.env.language,
    withProgress: (options, task) => withProgress(options, task),
    watchFolder: (folder, changed) => {
        const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(folder), '*'));
        const on = (uri: vscode.Uri): void => changed(uri.fsPath);
        watcher.onDidChange(on); watcher.onDidCreate(on); watcher.onDidDelete(on);
        return watcher;
    },
};

/** A replacement keeps none of size, modification and status-change time in ns, and inode all equal (a `cp -p` changes the status-change time and the inode). */
async function fileVersion(filePath: string): Promise<{ version: string; mtimeMs: number }> {
    const stat = await fs.stat(filePath, { bigint: true });
    return { version: [stat.size, stat.mtimeNs, stat.ctimeNs, stat.ino].join(':'), mtimeMs: Number(stat.mtimeMs) };
}

/** The calibration revisions a panel's results are checked against, and their change events. */
export type PanelCalibration = Pick<CalibrationStore, 'analysisRevision' | 'onDidChange' | 'configureTrack' | 'profile'>
    & Partial<Pick<CalibrationStore, 'writeBulk' | 'undoBulk' | 'applied' | 'onDidChangeApplied'>>;

/** The calibrations the folder table marks its channels by and hands its exports: those that apply to what was read (#901). */
function calibrationApplies(calibration: PanelCalibration, filePath: string): AppliedCalibration[] {
    return calibration.applied ? calibration.applied(filePath) : calibratedChannels(calibration.profile(filePath)).map(appliedCalibration);
}

/** The Python environment status a panel shows, and its change events. */
export type PanelPythonEnvironment = Pick<PythonEnvironment, 'getCurrentPythonEnvironmentState' | 'onDidChangePythonEnvironmentState'>
    & Partial<Pick<PythonEnvironment, 'installOptionalPackage' | 'interpreterLabel'>>;

/**
 * A file's version as the stored scans are kept under, as the backend's file_version knows it (size, ns mtime, ns ctime,
 * inode): a recording copied over the old one with its size and times kept (cp -p, rsync -a) is another version.
 */
export async function storedScanIdentity(filePath: string): Promise<string | undefined> {
    try {
        const real = await fs.realpath(filePath);
        const stat = await fs.stat(real, { bigint: true });
        return `${real}|${stat.size}|${stat.mtimeNs}|${stat.ctimeNs}|${stat.ino}`;
    } catch {
        return undefined;
    }
}

/** What an analysis of each file is made under now: the STFT asked and the file's version on disk (storedScanIdentity). */
export async function analysedUnder(filePaths: readonly string[], stftOptions: StftOptions | undefined, version: (filePath: string) => Promise<string | undefined> = storedScanIdentity): Promise<Map<string, string>> {
    const stft = JSON.stringify(stftOptions ?? null);
    return new Map(await Promise.all(filePaths.map(async (filePath) => [filePath, JSON.stringify([stft, await version(filePath) ?? null])] as [string, string])));
}

export class PanelController implements vscode.Disposable {
    private readonly sessions = new Map<PanelHandle, PanelSession<PanelHandle>>();
    /**
     * A sample set's opening for the page a panel was just given, until that page says it is ready: posted then, once
     * (a message posted before its listeners exist would be lost; a page reloaded later gets none).
     */
    private readonly pendingSampleOpenings = new Map<PanelSession<PanelHandle>, SampleOpeningMessage>();
    /** How each page was opened, to open it again (openAgain). */
    private readonly openings = new Map<PanelSession<PanelHandle>, () => Promise<void>>();
    private readonly calibrationRefreshQueues = new WeakMap<PanelSession<PanelHandle>, Promise<void>>();
    private readonly calibrationChangeDisposable: vscode.Disposable;
    private readonly calibrationAppliedDisposable: vscode.Disposable;
    /** Each panel's watched folders (the folders of every file it may name), so a file rewritten on disk is told. */
    private readonly watchers = new WeakMap<PanelSession<PanelHandle>, Map<string, vscode.Disposable>>();
    /** Each panel's recording (recordingHost.ts): a take still open when the panel closes is dropped. */
    private readonly recordings = new WeakMap<PanelSession<PanelHandle>, RecordingHost>();
    /** Each panel's summary table steps (summaryHost.ts): the update it started is asked after by its id. */
    private readonly summaries = new WeakMap<PanelSession<PanelHandle>, SummaryHost>();
    private readonly sounds = new WeakMap<PanelSession<PanelHandle>, PanelSounds>();
    private readonly tiles = new WeakMap<PanelSession<PanelHandle>, TileHost>();
    /** The backend records one take at a time, for one panel (recordingHost.ts). */
    private readonly recordingClaim = new RecordingClaim();

    constructor(
        private readonly context: SpectrogramSettingsContext & { extensionUri: vscode.Uri; storageUri?: vscode.Uri; globalStorageUri?: vscode.Uri },
        private readonly backend: PanelBackend,
        private readonly analysis: PanelAnalysis,
        private readonly exports: ExportFlows,
        private readonly calibration: PanelCalibration,
        private readonly pythonEnvironment: PanelPythonEnvironment,
        private readonly panelFactory: PanelFactory = defaultPanelFactory,
        private readonly host: PanelControllerHost = defaultHost,
    ) {
        // A read of a file named another content than its calibration was confirmed for (or the same again): the
        // folder table's mark says whether it applies now (#901). Nothing is analysed or scanned again: no value changed.
        this.calibrationAppliedDisposable = calibration.onDidChangeApplied?.((key) => {
            for (const session of this.sessions.values()) {
                for (const filePath of session.knownFilePaths().filter((known) => calibrationFileKey(known) === key)) {
                    // Only the mark: entry-calibration-changed would make the webview scan the file again (Claude review on #919).
                    void session.postMessage({ type: 'entry-calibration-mark', filePath, calibrated: calibrationApplies(calibration, filePath) });
                }
            }
        }) ?? { dispose: () => undefined };
        this.calibrationChangeDisposable = calibration.onDidChange((event) => {
            for (const session of this.sessions.values()) {
                // The entry table's scans of the file (a track or not) are of the old calibration: told under each path the
                // panel names it by (the event's key is canonical, calibrationFileKey: symlinks, /private/tmp, drive case).
                for (const filePath of session.knownFilePaths().filter((known) => calibrationFileKey(known) === event.filePath)) {
                    void session.postMessage({ type: 'entry-calibration-changed', filePath, calibrated: calibrationApplies(calibration, filePath) });
                }
                // The event carries the canonical key, which differs from the panel's path on Windows (drive-letter
                // case, resolved root) and for symlinked files; refresh under every path the panel shows for it.
                const filePaths = new Set(session.getActiveFilePaths()
                    .filter((activePath) => calibrationFileKey(activePath) === event.filePath));
                for (const filePath of filePaths) {
                    void this.enqueueResultRefresh(session, [{ ...event, filePath }], this.progressTitle('progressApplyCalibration', 1)).catch((error) => {
                        this.host.showError(userErrorText(error, this.strings()));
                    });
                }
            }
        });
    }

    /**
     * Watches the folders of every file the panel may name. A file written on disk (recorded again, replaced) is told
     * to the panel under each path it names it by: its scans and tracks are of the old version from then on.
     */
    private analysedUnder(filePaths: readonly string[], stftOptions: StftOptions | undefined): Promise<Map<string, string>> {
        return analysedUnder(filePaths, stftOptions, this.host.fileVersion);
    }

    private syncWatchers(session: PanelSession<PanelHandle>): void {
        const watch = this.host.watchFolder;
        if (!watch) return;
        const held = this.watchers.get(session) ?? new Map<string, vscode.Disposable>();
        this.watchers.set(session, held);
        const folders = new Set(session.knownFilePaths().map((filePath) => path.dirname(filePath)));
        for (const [folder, watcher] of held) if (!folders.has(folder)) { watcher.dispose(); held.delete(folder); }
        for (const folder of folders) {
            if (held.has(folder)) continue;
            held.set(folder, watch(folder, (changedPath) => {
                const key = calibrationFileKey(changedPath);
                for (const filePath of session.knownFilePaths().filter((known) => calibrationFileKey(known) === key)) {
                    void this.toldChanged(session, filePath);
                }
            }));
        }
    }

    /**
     * A file's write, told to the panel unless the panel already shows the file as it is on disk now. The watcher's
     * news can come after the panel read the file: a recording's take is finished a moment before it is added, and its
     * last write is told some 100 ms later. Told then, the take's track stopped as if changed, with nothing drawn.
     */
    private async toldChanged(session: PanelSession<PanelHandle>, filePath: string): Promise<void> {
        // The notice can come after the panel's analysis already read the new version (a take written just before it
        // is shown): then its tracks and cached answers stay, and only the header and Compare's scans are read again.
        // `readUnderOf` is asked after the disk is read, so an analysis that landed meanwhile counts.
        const onDisk = session.readUnderOf(filePath) === undefined
            ? undefined
            : (await this.analysedUnder([filePath], loadPersistedStftOptions(this.context))).get(filePath);
        const shown = session.readUnderOf(filePath);
        if (onDisk !== undefined && shown === onDisk) {
            void session.postMessage({ type: 'entry-source-changed', filePath, current: true });
            return;
        }
        session.forgetCached(filePath);
        void session.postMessage({ type: 'entry-source-changed', filePath });
    }

    private disposeWatchers(session: PanelSession<PanelHandle>): void {
        for (const watcher of this.watchers.get(session)?.values() ?? []) watcher.dispose();
        this.watchers.delete(session);
    }

    async analyzeTarget(
        targetUri: vscode.Uri,
        existingPanel?: PanelHandle,
        options: AnalyzeTargetOptions = {},
    ): Promise<void> {
        const existingSession = existingPanel ? this.sessions.get(existingPanel) : undefined;
        const revision = existingSession?.beginStateRequest();
        const targetStat = await this.host.fileSystem.stat(targetUri);
        if (existingSession && revision !== undefined && !existingSession.isCurrent(revision)) { return; }

        if ((targetStat.type & vscode.FileType.Directory) !== 0) {
            let listing: DirectoryListing;
            try {
                listing = await this.listDirectory(targetUri);
            } catch (error) {
                if (error instanceof vscode.CancellationError) { return; }
                throw error;
            }
            if (existingSession && revision !== undefined && !existingSession.isCurrent(revision)) { return; }
            const { tree } = listing;
            if (listing.truncated) {
                this.host.showInformation(fillTemplate(this.strings().directoryListingTruncated, {
                    count: MAX_DIRECTORY_ENTRIES, path: targetUri.fsPath,
                }));
            }
            if (listing.unreadable.length) { this.host.showInformation(leftOutText(this.strings(), targetUri.fsPath, listing.unreadable)); }
            const filePaths = collectAudioFilePaths(tree);
            if (filePaths.length === 0) {
                throw new Error(fillTemplate(this.strings().noSupportedAudioFiles, { path: targetUri.fsPath }));
            }
            await this.endRecording(existingPanel);
            const panel = this.panelFactory.showDirectory(
                this.context.extensionUri,
                targetUri.fsPath,
                filePaths,
                [],
                [],
                this.pythonEnvironment.getCurrentPythonEnvironmentState(),
                existingPanel,
                loadSpectrogramSettings(this.context),
                options.folderCsv,
                loadViewSettings(this.context),
            );
            const session = this.ensureSession(panel);
            if (options.sampleOpening) this.pendingSampleOpenings.set(session, options.sampleOpening);
            else this.pendingSampleOpenings.delete(session);
            this.openings.set(session, async () => {
                const before = session.directorySelection, added = before?.extraFilePaths ?? [];
                // (Of the cancelled, the added ones only: the folder's own stay unticked, as after any cancel, until ticked again.)
                const ticked = [...before?.selectedFilePaths ?? [], ...(before?.cancelledFilePaths ?? []).filter((filePath) => added.includes(filePath))]
                    // (One shown for a look was never ticked.)
                    .filter((filePath) => filePath !== before?.passing);
                await this.analyzeTarget(targetUri, panel, options);
                const now = session.directorySelection;
                // (Another folder was opened in the page meanwhile: what was ticked is not of it.)
                if (session.isDisposed || !now || now === before || now.rootPath !== targetUri.fsPath) return;
                const again = ticked.filter((filePath) => now.allFilePaths.includes(filePath) || added.includes(filePath));
                if (again.length || added.length) await this.addFiles(session, [...again, ...added.filter((filePath) => !again.includes(filePath))], again);
            });
            session.setDirectorySelection({
                rootPath: targetUri.fsPath,
                tree,
                allFilePaths: filePaths,
                selectedFilePaths: [],
            });
            session.setActiveResults([]);
            this.syncWatchers(session);
            this.postPythonEnvironmentState(session, this.pythonEnvironment.getCurrentPythonEnvironmentState());
            return;
        }

        await this.analyzeMultipleFiles([targetUri.fsPath], existingPanel, revision);
    }

    async analyzeFiles(filePaths: string[], existingPanel?: PanelHandle): Promise<void> {
        const session = existingPanel ? this.sessions.get(existingPanel) : undefined;
        const revision = session?.beginStateRequest();
        await this.analyzeMultipleFiles(filePaths, existingPanel, revision);
    }

    /** Opens every page again as it was opened: those opened before Python had its packages hold only failures. */
    async openAgain(): Promise<void> {
        const failed: string[] = [];
        for (const session of [...this.openings.keys()]) {
            // (Looked up only now: a page closed while another was being opened is not opened again.)
            try { await this.openings.get(session)?.(); }
            catch (error) { failed.push(String(error)); }
        }
        if (failed.length) throw new Error(failed.join('; '));
    }

    /** Reads the recordings shown as "Python is not ready", now that it is; the rest of each page stays as it is. */
    async readWhatPythonCouldNot(): Promise<void> {
        await Promise.all([...this.sessions.values()].map(session => this.enqueueResultRefresh(session, this.panelFactory.getResults(session.panel)
            .filter(result => result.pythonNotReady)
            .map(({ filePath }) => ({ filePath, analysisRevision: this.calibration.analysisRevision(filePath) })), undefined)));
    }

    getActiveFilePaths(panel: PanelHandle): string[] {
        return this.sessions.get(panel)?.getActiveFilePaths() ?? [];
    }

    dispose(): void {
        this.calibrationChangeDisposable.dispose();
        this.calibrationAppliedDisposable.dispose();
        for (const session of this.sessions.values()) { this.disposeWatchers(session); session.dispose(); }
        this.sessions.clear();
        dropSoundFolder();
    }

    private async analyzeMultipleFiles(
        filePaths: string[],
        existingPanel?: PanelHandle,
        expectedRevision?: number,
    ): Promise<void> {
        const existingSession = existingPanel ? this.sessions.get(existingPanel) : undefined;
        const stftOptions = loadPersistedStftOptions(this.context);
        // The files as they are before the analysis reads them (the watcher's later news of a write is weighed against it).
        const under = await this.analysedUnder(filePaths, stftOptions);
        let results: AnalysisResultWithError[];
        try {
            results = await this.analysis.analyzeFiles(
                filePaths,
                stftOptions,
            );
        } catch (error) {
            if (error instanceof vscode.CancellationError) { return; }
            throw error;
        }
        if (existingSession && expectedRevision !== undefined
            && !existingSession.isCurrent(expectedRevision)) {
            return;
        }
        results = await this.settleLiveResults(results, stftOptions);
        if (existingSession && expectedRevision !== undefined
            && !existingSession.isCurrent(expectedRevision)) {
            return;
        }
        this.analysis.warmup();
        await this.endRecording(existingPanel);
        const panel = this.panelFactory.showResults(
            this.context.extensionUri,
            results,
            existingPanel,
            loadSpectrogramSettings(this.context),
            loadViewSettings(this.context),
        );
        const session = this.ensureSession(panel);
        this.openings.set(session, () => this.analyzeFiles(filePaths, panel));
        session.clearDirectorySelection();
        session.setActiveResults(results.map((result) => result.filePath));
        session.noteRead(under, results.map((result) => result.filePath));
        this.syncWatchers(session);
        await this.refreshStalePanelResults(session);
    }

    private isLiveResult(result: AnalysisResultWithError): boolean {
        return (result.analysisRevision ?? 0) === this.calibration.analysisRevision(result.filePath);
    }

    private async settleLiveResults(
        initialResults: AnalysisResultWithError[],
        stftOptions: StftOptions | undefined,
    ): Promise<AnalysisResultWithError[]> {
        let results = initialResults;
        while (true) {
            const stalePaths = results
                .filter((result) => !this.isLiveResult(result))
                .map((result) => result.filePath);
            if (stalePaths.length === 0) { return results; }
            const refreshed = await this.analysis.analyzeFiles(
                stalePaths,
                stftOptions,
                this.progressTitle('progressSyncCalibration', stalePaths.length),
                undefined,
                false,
            );
            const refreshedByPath = new Map(refreshed.map((result) => [result.filePath, result]));
            results = results.map((result) => refreshedByPath.get(result.filePath) ?? result);
        }
    }

    private listDirectory(targetUri: vscode.Uri): Thenable<DirectoryListing> {
        return this.host.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: fillTemplate(this.strings().directoryListingProgress, { path: path.basename(targetUri.fsPath) || targetUri.fsPath }),
                cancellable: true,
            },
            (progress, token) => buildDirectoryTree(targetUri, this.host.fileSystem, {
                isCancelled: () => token.isCancellationRequested,
                onProgress: (entries) => progress.report({ message: String(entries) }),
            }),
        );
    }

    private strings(): UiStrings {
        return getStrings(this.host.language());
    }

    private progressTitle(
        key: 'progressSyncCalibration' | 'progressRecomputeSpectrogram' | 'progressApplyCalibration',
        fileCount: number,
    ): string {
        const strings = this.strings();
        return fillTemplate(strings[key], { files: fileCountLabel(strings, fileCount) });
    }

    private ensureSession(panel: PanelHandle): PanelSession<PanelHandle> {
        const current = this.sessions.get(panel);
        if (current) { return current; }
        const session = new PanelSession(panel);
        this.sessions.set(panel, session);
        const controller = new ComparisonSessionController(this.sessionPorts(session));
        session.bindMessageListener(panel.webview.onDidReceiveMessage((message) => {
            void controller.dispatch(message);
        }));
        session.bindPythonEnvironment(this.pythonEnvironment.onDidChangePythonEnvironmentState((state) => {
            this.postPythonEnvironmentState(session, state);
        }));
        panel.onDidChangeViewState?.((event) => {
            if (!event.webviewPanel.visible) void this.recordings.get(session)?.endPage('hidden');
        });
        panel.onDidDispose(() => {
            void this.recordings.get(session)?.cancel().catch(() => undefined);
            // An update this panel started is stopped with it: nothing else knows its id, and the backend runs one at a time.
            void this.summaries.get(session)?.dispose().catch(() => undefined);
            // So is a making of the rest of the tiles (the pictures made stay on disk).
            void this.tiles.get(session)?.dispose().catch(() => undefined);
            this.sounds.get(session)?.clear();
            this.disposeWatchers(session);
            this.pendingSampleOpenings.delete(session);
            this.openings.delete(session);
            session.dispose();
            this.sessions.delete(panel);
        });
        return session;
    }

    // VS Code host: dialogs, workspace state, calibration revisions and the Python child process
    // behind the shared session contract.
    private sessionPorts(session: PanelSession<PanelHandle>): ComparisonSessionPorts {
        return {
            strings: this.strings(),
            scope: (message: PanelMessage): SessionScope => {
                const revision = message.type === 'request-reanalyze' ? session.beginStateRequest() : undefined;
                // A tile (and a count or making of the rest) is of the folder it was asked in: another folder opened in
                // the panel (a new page, whose request ids start again) gets no reply to it.
                const ofFolder = message.type === 'tile' || message.type === 'tile-build';
                const folder = ofFolder ? session.directorySelection : undefined;
                return {
                    isCurrent: () => (revision === undefined ? !session.isDisposed : session.isCurrent(revision)) && (!ofFolder || session.directorySelection === folder),
                    canPublish: (filePath, analysisRevision) => this.canPostLazyResult(session, filePath, analysisRevision),
                };
            },
            publish: (message) => session.postMessage(message),
            saveSettings: (settings) => saveSpectrogramSettings(this.context, settings),
            saveViewSettings: (settings) => saveViewSettings(this.context, settings),
            stftOptions: () => loadPersistedStftOptions(this.context),
            client: this.backend,
            lazyContext: (filePath) => this.displayedCalibration(session, filePath),
            listed: (filePath) => session.directorySelection?.allFilePaths.includes(filePath) ?? false,
            bandAudioFile: async (ask, requestId) => {
                const sounds = this.sounds.get(session) ?? new PanelSounds();
                this.sounds.set(session, sounds);
                return sounds.make(requestId, async (wavPath) => {
                    const made = await this.backend.requestBandAudio(ask, requestId, wavPath);
                    if (session.isDisposed) throw new Error('The panel is closed');
                    return { ...made, url: this.panelFactory.audioSource?.(session.panel, wavPath) ?? '' };
                });
            },
            releaseBandAudio: (requestId) => { this.sounds.get(session)?.drop(requestId); },
            releaseTrackDetail: (filePath) => { void this.backend.releaseTrackDetail(filePath); },
            activeFilePaths: () => session.getActiveFilePaths(),
            reanalyze: (stftOptions, scope) => this.reanalyze(session, stftOptions, scope),
            wavExport: (message) => {
                const filePaths = message.filePaths.filter((filePath) => session.allowsFile(filePath));
                return filePaths.length > 0 ? this.exports.wavExport({ ...message, filePaths }) : Promise.resolve(undefined);
            },
            pickReportFormat: () => this.exports.pickReportFormat(),
            saveReport: (artifact, format, message) => this.exports.saveReport(artifact, format, message),
            saveRecipe: (file) => this.exports.saveRecipe(file),
            saveFile: (file) => this.exports.saveFile(file),
            selectTarget: (targetKind) => this.handleSelectTarget(session, targetKind),
            openSamples: (set) => openSamples(async (folder, options) => { if (!session.isDisposed) await this.analyzeTarget(folder, session.panel, options); }, set),
            showInformation: (message) => this.host.showInformation(message),
            showError: (message) => this.host.showError(message),
            unsupported: () => undefined,
            selection: (message) => this.handleSelection(session, message),
            // The channels come from the track the panel shows, not from the message.
            configureCalibration: async (message) => {
                const result = this.panelFactory.getResults(session.panel).find((candidate) => candidate.filePath === message.filePath);
                if (result) { await this.calibration.configureTrack(result); }
            },
            // Only the panel's own files: the table's rows, as the host listed them.
            calibrateAll: async (filePaths) => {
                const { writeBulk, undoBulk } = this.calibration;
                if (!writeBulk || !undoBulk) return;
                await calibrateAll(filePaths.filter((filePath) => session.allowsFile(filePath)), {
                    strings: this.strings(),
                    ui: vscodeCalibrationDialogs(),
                    stat: fileVersion,
                    survey: (filePath) => this.backend.calibrationSurvey(filePath),
                    store: {
                        profile: (filePath) => this.calibration.profile(filePath),
                        analysisRevision: (filePath) => this.calibration.analysisRevision(filePath),
                        writeBulk: (entries) => writeBulk.call(this.calibration, entries),
                        undoBulk: (bulkId) => undoBulk.call(this.calibration, bulkId),
                    },
                });
            },
            panelReady: (message) => this.handlePanelReady(session, message),
            recording: (message) => this.recordingOf(session).handle(message),
            summary: (message) => this.summaryOf(session).handle(message),
            tile: (message) => this.tilesOf(session).handle(message),
            tileBuild: (message) => this.tilesOf(session).build(message),
            // The address a track's sound would have: the folder's recordings are among the panel's resource roots.
            tileAudio: (filePath) => (!session.isDisposed && session.directorySelection?.allFilePaths.includes(filePath) ? this.panelFactory.audioSource?.(session.panel, filePath) : undefined),
            selectPythonEnvironment: async () => { await this.host.executeCommand('audioWandasAnalyzer.selectPythonEnvironment'); },
            // The report folder goes inside a folder the user picks; nothing is written if they cancel.
            saveReportFolder: async (folder, files) => {
                const picked = await this.host.showOpenDialog({ canSelectFiles: false, canSelectFolders: true, canSelectMany: false, openLabel: this.strings().compareReport });
                if (!picked?.[0]) return null;
                // A folder of its own: one of that name there already (a report made in the same second) is left as
                // it is, and this one is numbered, so two reports' files are never mixed.
                let target = path.join(picked[0].fsPath, folder);
                for (let n = 2; ; n += 1) {
                    try { await fs.mkdir(target); break; } catch (error) {
                        if ((error as NodeJS.ErrnoException).code !== 'EEXIST' || n > 99) throw error;
                        target = path.join(picked[0].fsPath, `${folder}-${n}`);
                    }
                }
                for (const file of files) await fs.writeFile(path.join(target, file.name), file.bytes);
                this.host.showInformation(this.strings().reportSaved + target);
                return path.basename(target);
            },
            findings: findingsFile(() => session.directorySelection?.rootPath),
            entry: {
                calibrated: (filePath) => calibrationApplies(this.calibration, filePath),
                scan: async (filePath, stage, region, recipe, reference, offsetSeconds) => {
                    this.assertListed(session, filePath);
                    if (reference) { this.assertListed(session, reference.filePath); }
                    return this.backend.scan({ filePath, recipe: recipe ?? await this.entryRecipe(), stage, ...(region ? { region } : {}), ...(reference ? { reference } : {}), ...(offsetSeconds !== undefined ? { offsetSeconds } : {}) });
                },
                // The figure service's requests as the webview's answers/ sent them; a superseded draw is cancelled (figure-cancel).
                // Its ids are its page's own (webview/answers/requestIds.ts), so another panel's never collide with them.
                figure: (command, payload, requestId) => this.backend.figure(command, payload, requestId),
                cancelFigure: requestIds => this.backend.abandonRequests(requestIds),
                recipe: () => this.entryRecipe(),
                readHead: (filePath, length) => this.readHead(session, filePath, length),
                // A folder's session and CSV go to files in the workspace storage; the rest to the state database.
                read: (key) => (this.folderStore && isFolderKey(key) ? this.folderStore.read(key) : this.context.workspaceState.get(key)),
                write: (key, value) => (this.folderStore && isFolderKey(key) ? this.folderStore.write(key, value) : this.context.workspaceState.update(key, value)),
            },
        };
    }

    /**
     * A panel's page is about to be replaced: a take running there is ended and kept first (recordingHost.endPage),
     * and a making of the rest of the tiles it started is stopped (the new page has no Stop for it; what was made stays).
     */
    private async endRecording(panel: PanelHandle | undefined): Promise<void> {
        const session = panel ? this.sessions.get(panel) : undefined;
        if (!session) return;
        this.sounds.get(session)?.clear();
        await this.tiles.get(session)?.dispose().catch(() => undefined);
        await this.recordings.get(session)?.endPage('replaced');
    }

    private recordingOf(session: PanelSession<PanelHandle>): RecordingHost {
        let recording = this.recordings.get(session);
        if (recording) return recording;
        recording = new RecordingHost({
            backend: this.backend,
            strings: () => this.strings(),
            pythonLabel: () => this.pythonEnvironment.interpreterLabel?.() ?? 'Python',
            offerInstall: async (message, install) => {
                const answer = await showWarning(message, install);
                if (answer !== install || !this.pythonEnvironment.installOptionalPackage) return;
                if (await this.pythonEnvironment.installOptionalPackage('sounddevice')) this.host.showInformation(this.strings().pyInstallSucceeded);
            },
            remote: () => vscode.env.remoteName,
            showWarning: (message) => { void showWarning(message); },
            folder: () => session.directorySelection?.rootPath,
            saveAs: async (name) => (await vscode.window.showSaveDialog({
                defaultUri: vscode.Uri.file(name), filters: { WAV: ['wav'] }, saveLabel: this.strings().recordingSaveLabel,
            }))?.fsPath,
            dropUnsaved: async (time) => {
                const text = this.strings();
                return await askModal(fillTemplate(text.recordingDropAsk, { time }), text.recordingDropSave, text.recordingDrop) === text.recordingDrop;
            },
            exists: async (filePath) => fs.access(filePath).then(() => true, () => false),
            notify: (message) => this.host.showInformation(message),
            addFile: (filePath) => this.addFiles(session, [filePath]),
        }, this.recordingClaim);
        this.recordings.set(session, recording);
        return recording;
    }

    /** A folder of the workspace's storage (`name`: what is kept there), made if it is not there; none without storage. */
    private async storageFolder(name: string): Promise<string | undefined> {
        const base = this.context.storageUri ?? this.context.globalStorageUri;
        if (!base) return undefined;
        const folder = path.join(base.fsPath, name);
        await fs.mkdir(folder, { recursive: true });
        return folder;
    }

    private tilesOf(session: PanelSession<PanelHandle>): TileHost {
        let tiles = this.tiles.get(session);
        if (tiles) return tiles;
        tiles = new TileHost({
            backend: this.backend,
            files: () => session.directorySelection?.allFilePaths ?? [],
            calibration: (filePath) => this.calibration.profile(filePath),
            stftOptions: () => loadPersistedStftOptions(this.context),
            folder: () => session.directorySelection?.rootPath,
            storage: () => this.storageFolder('tiles'),
            words: () => ({ notListed: this.strings().fileNotInSession, noStore: this.strings().tilesNoStore }),
        });
        this.tiles.set(session, tiles);
        return tiles;
    }

    private summaryOf(session: PanelSession<PanelHandle>): SummaryHost {
        let summary = this.summaries.get(session);
        if (summary) return summary;
        summary = new SummaryHost({
            backend: this.backend,
            folder: () => session.directorySelection?.rootPath,
            files: () => session.directorySelection?.allFilePaths ?? [],
            readHead: async (filePath, length) => (await this.readHead(session, filePath, length)).bytes,
            relist: () => this.relistFolder(session),
            storage: () => this.storageFolder('summary'),
            calibration: (filePath) => this.calibration.profile(filePath),
            words: () => ({ noFolder: this.strings().summaryNoFolder, noStorage: this.strings().summaryNoStorage }),
        });
        this.summaries.set(session, summary);
        return summary;
    }

    /** The first `length` bytes of a file the panel lists, and how many it has in all (`size`). */
    private async readHead(session: PanelSession<PanelHandle>, filePath: string, length: number): Promise<{ bytes: Uint8Array; size: number }> {
        this.assertListed(session, filePath);
        const handle = await fs.open(filePath, 'r');
        try {
            const buffer = new Uint8Array(length);
            const { bytesRead } = await handle.read(buffer, 0, length, 0);
            return { bytes: buffer.subarray(0, bytesRead), size: (await handle.stat()).size };
        } finally {
            await handle.close();
        }
    }

    /** The webview names files by path; only the ones this panel listed or shows may reach the disk or the backend. */
    private assertListed(session: PanelSession<PanelHandle>, filePath: string): void {
        if (!session.allowsFile(filePath)) {
            throw new Error(fillTemplate(this.strings().fileNotInSession, { path: filePath }));
        }
    }

    private entryRecipeFile?: Promise<RecipeDocument>;

    /** The workspace storage (else the extension's global storage) for a folder's session and CSV; none in tests. */
    private folderStoreMade = false;
    private folderStoreValue?: ReturnType<typeof createFolderStore>;
    private get folderStore(): ReturnType<typeof createFolderStore> | undefined {
        if (!this.folderStoreMade) {
            this.folderStoreMade = true;
            const base = this.context.storageUri ?? this.context.globalStorageUri;
            this.folderStoreValue = base ? createFolderStore(path.join(base.fsPath, 'entry')) : undefined;
        }
        return this.folderStoreValue;
    }

    /** The fixed Recipe the entry table scans with, shipped beside the Python backend. */
    private entryRecipe(): Promise<RecipeDocument> {
        this.entryRecipeFile ??= fs.readFile(
            path.join(this.context.extensionUri.fsPath, 'python-backend', 'recipes', 'entry-scan.recipe.json'), 'utf8',
        ).then(text => JSON.parse(text) as RecipeDocument);
        return this.entryRecipeFile;
    }

    private async handleSelection(session: PanelSession<PanelHandle>, message: AnalyzeSelectedFilesMessage): Promise<void> {
        const selection = session.directorySelection;
        if (!selection) { return; }
        const selectedFilePaths = sanitizeSelectedAudioFilePaths(selection.tree, message.filePaths, selection.extraFilePaths);
        const delta = diffSelectedAudioFilePaths(selection.selectedFilePaths, selectedFilePaths);
        const revision = session.beginStateRequest(message.requestId);
        selection.selectedFilePaths = selectedFilePaths;
        selection.passing = message.passing;
        selection.cancelledFilePaths = selection.cancelledFilePaths?.filter((filePath) => !selectedFilePaths.includes(filePath));

        if (selectedFilePaths.length === 0) {
            if (session.isCurrent(revision, message.requestId)) { await this.updateDirectorySession(session, []); }
            return;
        }

        const newlyAdded = new Set(delta.addedFilePaths);
        // Each file's cached analysis stands only under the STFT saved now and the file as it is on disk (V3).
        const stftOptions = loadPersistedStftOptions(this.context);
        const under = await this.analysedUnder(selectedFilePaths, stftOptions);
        const cached = (filePath: string): boolean => session.hasCachedResult(filePath, this.calibration.analysisRevision(filePath), under.get(filePath) ?? '');
        const uncached = [
            ...delta.addedFilePaths.filter((filePath) => !cached(filePath)),
            ...selectedFilePaths.filter((filePath) => !newlyAdded.has(filePath) && !cached(filePath)),
        ];
        if (uncached.length > 0) {
            let analyzedResults: Awaited<ReturnType<typeof this.analysis.analyzeFiles>>;
            try {
                analyzedResults = await this.analysis.analyzeFiles(uncached, stftOptions);
            } catch (error) {
                if (!(error instanceof vscode.CancellationError)) throw error;
                // Cancelled: the files not analysed are not shown, and the panel is told so (its rows unchecked,
                // nothing left waiting for their tracks, #853); the ones analysed before stay.
                if (session.isDisposed || session.directorySelection !== selection || !session.isCurrent(revision, message.requestId)) { return; }
                const dropped = new Set(uncached);
                selection.selectedFilePaths = selection.selectedFilePaths.filter((filePath) => !dropped.has(filePath));
                selection.cancelledFilePaths = [...selection.cancelledFilePaths ?? [], ...dropped];
                await this.updateDirectorySession(session, session.cachedResults(selection.selectedFilePaths));
                return;
            }
            if (session.isDisposed || session.directorySelection !== selection) { return; }
            const newResults = await this.settleLiveResults(analyzedResults, stftOptions);
            if (session.isDisposed || session.directorySelection !== selection) { return; }
            session.cacheResults(newResults, (filePath) => under.get(filePath) ?? '');
        }
        if (!session.isCurrent(revision, message.requestId)) { return; }
        // A cached file was read under the same (hasCachedResult); the others were read just now, after `under`.
        session.noteRead(under, selection.selectedFilePaths);
        this.analysis.warmup();
        await this.updateDirectorySession(
            session,
            session.cachedResults(selection.selectedFilePaths),
        );
        await this.refreshStalePanelResults(session);
    }

    private async handleSelectTarget(session: PanelSession<PanelHandle>, targetKind: SelectionTargetKind): Promise<void> {
        // ＋ Add files: the picked files join what is shown, from wherever they are; a folder opens on its entry table.
        if (targetKind === 'file') {
            const picked = (await pickAudioFiles(this.host.showOpenDialog, this.host.language())).map((uri) => uri.fsPath);
            if (picked.length && !session.isDisposed) await this.addFiles(session, picked);
            return;
        }
        const selected = await pickAudioTarget(targetKind, this.host.showOpenDialog, this.host.language());
        if (selected && !session.isDisposed) {
            await this.analyzeTarget(selected, session.panel);
        }
    }

    /**
     * Files added beside the folder's: listed (the entry table's "added files") and shown as tracks at once.
     * A panel without a folder shows them beside its own files. `shown`: those of them that are tracks; the others are only listed.
     */
    private async addFiles(session: PanelSession<PanelHandle>, filePaths: string[], shown = filePaths): Promise<void> {
        const selection = session.directorySelection;
        if (!selection) {
            const active = session.getActiveFilePaths();
            await this.analyzeMultipleFiles([...active, ...shown.filter((filePath) => !active.includes(filePath))], session.panel, session.beginStateRequest());
            return;
        }
        const fresh = filePaths.filter((filePath) => !selection.allFilePaths.includes(filePath));
        selection.extraFilePaths = [...(selection.extraFilePaths ?? []), ...fresh];
        selection.allFilePaths = [...selection.allFilePaths, ...fresh];
        this.syncWatchers(session);
        await session.postMessage({ type: 'directory-selection', rootPath: selection.rootPath, filePaths: selection.allFilePaths });
        await this.handleSelection(session, {
            type: 'analyze-selected-files',
            requestId: `add-files-${Date.now()}`,
            filePaths: [...selection.selectedFilePaths, ...shown.filter((filePath) => !selection.selectedFilePaths.includes(filePath))],
            // (The one shown for a look stays one: the page did not keep it.)
            ...(selection.passing === undefined ? {} : { passing: selection.passing }),
        });
    }

    /**
     * Recordings put into the folder after it was opened join the panel's list. A file
     * that left the folder stays listed: its tracks may be shown, and what reads it says that it is gone.
     */
    private async relistFolder(session: PanelSession<PanelHandle>): Promise<void> {
        const selection = session.directorySelection;
        if (!selection) return;
        // A folder that cannot be listed now (a drive taken off) keeps the list it has.
        const listing = await buildDirectoryTree(vscode.Uri.file(selection.rootPath), this.host.fileSystem).catch(() => undefined);
        if (!listing) return;
        if (session.isDisposed || session.directorySelection !== selection) return;
        const listed = new Set(selection.allFilePaths);
        const fresh = collectAudioFilePaths(listing.tree).filter((filePath) => !listed.has(filePath));
        if (!fresh.length) return;
        // (The folder's own, not `extraFilePaths`: those are shown as tracks again when the folder is opened again.)
        selection.tree = [...selection.tree, ...fresh.map((filePath) => ({ type: 'file' as const, name: path.basename(filePath), relativePath: path.relative(selection.rootPath, filePath), filePath }))];
        selection.allFilePaths = [...selection.allFilePaths, ...fresh];
        this.syncWatchers(session);
        await session.postMessage({ type: 'directory-selection', rootPath: selection.rootPath, filePaths: selection.allFilePaths });
    }

    private async reanalyze(
        session: PanelSession<PanelHandle>,
        stftOptions: StftOptions | undefined,
        scope: SessionScope,
    ): Promise<AnalysisResultWithError[] | undefined> {
        const filePaths = session.getActiveFilePaths();
        // Each file's version before the analysis reads it: a write during the analysis is then another version.
        const under = await this.analysedUnder(filePaths, stftOptions);
        // A file calibrated anew while it was analysed is analysed again under the new settings too: the result shown
        // before (of the old STFT) never stands in for one of the new settings.
        const acceptedResults = await this.settleLiveResults(await this.analysis.analyzeFiles(
            filePaths,
            stftOptions,
            this.progressTitle('progressRecomputeSpectrogram', filePaths.length),
            session,
        ), stftOptions);
        if (!scope.isCurrent()) { return undefined; }
        session.cacheResults(acceptedResults, (filePath) => under.get(filePath) ?? '');
        session.setActiveResults(acceptedResults.map((result) => result.filePath));
        session.noteRead(under, acceptedResults.map((result) => result.filePath));
        this.syncWatchers(session);
        this.panelFactory.updateResults(session.panel, acceptedResults);
        return acceptedResults;
    }

    /** Shown recordings analysed again, after what is under way for the panel. `title`: what the progress says (undefined: that they are analysed). */
    private enqueueResultRefresh(
        session: PanelSession<PanelHandle>,
        changes: readonly CalibrationChangeEvent[],
        title: string | undefined,
    ): Promise<void> {
        const previous = this.calibrationRefreshQueues.get(session) ?? Promise.resolve();
        const current = previous
            .catch(() => undefined)
            .then(async () => this.handleResultRefresh(session, changes, title));
        this.calibrationRefreshQueues.set(session, current);
        const clearCurrent = (): void => {
            if (this.calibrationRefreshQueues.get(session) === current) {
                this.calibrationRefreshQueues.delete(session);
            }
        };
        void current.then(clearCurrent, clearCurrent);
        return current;
    }

    private async handleResultRefresh(
        session: PanelSession<PanelHandle>,
        changes: readonly CalibrationChangeEvent[],
        title: string | undefined,
    ): Promise<void> {
        // Still shown, and of this calibration: one changed again meanwhile has a refresh of its own waiting.
        const stands = ({ filePath, analysisRevision }: CalibrationChangeEvent): boolean => !session.isDisposed
            && session.getActiveFilePaths().includes(filePath) && this.calibration.analysisRevision(filePath) === analysisRevision;
        const filePaths = changes.filter(stands).map(({ filePath }) => filePath);
        if (!filePaths.length) { return; }
        // The STFT saved now, as every other analysis of the panel: never the automatic one beside a manual setting (V4).
        const stftOptions = loadPersistedStftOptions(this.context);
        const under = await this.analysedUnder(filePaths, stftOptions);
        const analysed = await this.analysis.analyzeFiles(filePaths, stftOptions, title, undefined, false);
        let results: AnalysisResultWithError[] | undefined;
        for (const result of analysed) {
            const change = changes.find(({ filePath }) => filePath === result.filePath);
            if (!change || !stands(change) || !this.isLiveResult(result) || result.analysisRevision !== change.analysisRevision) { continue; }
            session.madeWithoutPython ||= this.panelFactory.getResults(session.panel).some(shown => shown.pythonNotReady && shown.filePath === result.filePath);
            const replaced = this.panelFactory.replaceResult(session.panel, result);
            if (!replaced) { continue; }
            results = replaced;
            session.cacheResults([result], (filePath) => under.get(filePath) ?? '');
            session.noteRead(under, [result.filePath]);
        }
        if (results) { await session.postMessage({ type: 'analysis-update', results } satisfies AnalysisUpdateMessage); }
    }

    private async refreshStalePanelResults(session: PanelSession<PanelHandle>): Promise<void> {
        const stale = this.panelFactory.getResults(session.panel).filter((result) => !this.isLiveResult(result));
        for (const result of stale) {
            await this.enqueueResultRefresh(session, [{
                filePath: result.filePath,
                analysisRevision: this.calibration.analysisRevision(result.filePath),
            }], this.progressTitle('progressApplyCalibration', 1));
        }
    }

    private async handlePanelReady(
        session: PanelSession<PanelHandle>,
        message: ComparisonPanelReadyMessage,
    ): Promise<void> {
        const opening = this.pendingSampleOpenings.get(session);
        if (opening) {
            this.pendingSampleOpenings.delete(session);
            await session.postMessage(opening);
        }
        if (session.directorySelection) {
            const selection = session.directorySelection, { passing } = selection;
            if (passing !== undefined) {
                selection.selectedFilePaths = selection.selectedFilePaths.filter((filePath) => filePath !== passing);
                selection.passing = undefined;
                session.setActiveResults(selection.selectedFilePaths);
            }
            await this.panelFactory.updateDirectoryResults(
                this.panelFactory.getResults(session.panel).filter((result) => result.filePath !== passing), session.panel, selection.selectedFilePaths,
            );
            await this.refreshStalePanelResults(session);
            return;
        }
        await this.refreshStalePanelResults(session);
        const current = this.panelFactory.getResults(session.panel);
        const reported = new Map(
            message.calibrationRevisions.map((entry) => [entry.filePath, entry.analysisRevision]),
        );
        const isCurrent = !session.madeWithoutPython && current.length === message.calibrationRevisions.length
            && current.every((result) => (
                this.isLiveResult(result)
                && reported.get(result.filePath) === (result.analysisRevision ?? 0)
            ));
        if (!isCurrent) {
            await session.postMessage({ type: 'analysis-update', results: current } satisfies AnalysisUpdateMessage);
        }
    }

    private async updateDirectorySession(
        session: PanelSession<PanelHandle>,
        results: AnalysisResultWithError[],
    ): Promise<void> {
        session.setActiveResults(results.map((result) => result.filePath));
        this.syncWatchers(session);
        // The selection goes with the results, so the webview's tracks follow files the host added (＋ Add files).
        await this.panelFactory.updateDirectoryResults(
            results,
            session.panel,
            session.directorySelection?.selectedFilePaths,
        );
        this.postPythonEnvironmentState(session, this.pythonEnvironment.getCurrentPythonEnvironmentState());
    }

    private postPythonEnvironmentState(session: PanelSession<PanelHandle>, state: PythonEnvironmentState): void {
        void session.postMessage({
            type: 'python-environment-state',
            pythonCommand: state.pythonCommand,
            status: state.status,
            tooltip: state.tooltip,
            ...(state.packagesMissing ? { packagesMissing: true } : {}),
        });
    }

    private canPostForFile(session: PanelSession<PanelHandle>, filePath: string): boolean {
        return !session.isDisposed && session.getActiveFilePaths().includes(filePath);
    }

    private displayedCalibration(
        session: PanelSession<PanelHandle>,
        filePath: string,
    ): CalibrationRequestContext | undefined {
        if (!this.canPostForFile(session, filePath)) { return undefined; }
        const displayed = this.panelFactory.getResults(session.panel).find((result) => result.filePath === filePath);
        if (!displayed) { return undefined; }
        return {
            calibrationProfile: displayed.calibrationProfile,
            analysisRevision: displayed.analysisRevision ?? 0,
        };
    }

    private canPostLazyResult(
        session: PanelSession<PanelHandle>,
        filePath: string,
        analysisRevision: number | undefined,
    ): boolean {
        const displayed = this.displayedCalibration(session, filePath);
        return displayed !== undefined
            && displayed.analysisRevision === (analysisRevision ?? 0);
    }
}
