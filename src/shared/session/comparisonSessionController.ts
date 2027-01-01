import { executeLazyAnalysis, lazyAnalysisError, RequestCancellation, type AnalysisClient, type LazyAnalysisBackend, type LazyAnalysisRequest } from '../analysis/analysisClient';
import type {
    AnalysisResultWithError,
    AnalysisUpdateMessage,
    ComparisonPanelReadyMessage,
    SpectrogramSettings,
    StftOptions,
} from '../analysis/analysisTypes';
import { compareScanAsker, saveSession, runFigureRequest, runCompareScan, runEntryOpen, runEntryProbe, type ComparePublication, type EntryProbePublication, type EntryPublication, type EntryScanPorts, type SaveReportFolderMessage } from '../analysis/entryScan';
import { createVerdictWriter, openFindings, type FindingsMessage, type FindingsPorts, type FindingVerdictResultMessage } from '../findings/findingsMessages';
import { FINDINGS_NAME } from '../findings/findings';
import { fillTemplate } from '../i18n/strings';
import type { ViewSettings } from '../analysis/savedViewSettings';
import { BackendRequestError, backendErrorCode, userErrorText, type BandAudioResult, type CalibrationRequestContext, type ErrorSummaryStrings, type PairAnswersResult } from '../protocol/backendProtocol';
import { parsePanelMessage, type PanelMessage, type SaveFileMessage, type SaveFileResultMessage, type SaveRecipeMessage } from '../protocol/panelMessages';
import type { FigureResultMessage } from '../protocol/figureMessages';
import type { RecordingRequestMessage, RecordingResultMessage, RecordingValues } from '../protocol/recordingMessages';
import type { SummaryRequestMessage, SummaryResultMessage, SummaryValues } from '../protocol/summaryMessages';
import type { TileBuildRequestMessage, TileBuildResultMessage, TileBuildValues, TileRequestMessage, TileResultMessage } from '../protocol/tileMessages';
import type { TileAnswersResult } from '../protocol/generated/backendProtocolSchema';
import type { SampleSetId } from '../samples/sampleSet';
import type { AnalyzeSelectedFilesMessage, ConfigureCalibrationMessage, ExportReportOptionsMessage, ExportWavLoopMessage, PairSpectrumRequest, FilterResponseRequest, RegionPeakRequest, BandAudioRequest, SelectionTargetKind } from '../utils/audioTarget';
import { exportWavRegions, reportArtifact, type ReportFormat, type WavExportSink, type WavExportSource } from '../utils/exportArtifact';

type LazyPublication = Awaited<ReturnType<typeof executeLazyAnalysis>> | ReturnType<typeof lazyAnalysisError>;
type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;

/** Messages the shared controller publishes to the Comparison Webview runtime. */
export type SessionPublication =
    | AnalysisUpdateMessage
    | { type: 'reanalyze-start'; count: number }
    | { type: 'reanalyze-end' }
    | DistributiveOmit<LazyPublication, 'analysisRevision'>
    | PairSpectrumPublication
    | RegionPeakPublication
    | FilterResponsePublication
    | BandAudioPublication
    | EntryPublication
    | EntryProbePublication
    | ComparePublication
    | FindingsMessage
    | FindingVerdictResultMessage
    | FigureResultMessage
    | RecordingResultMessage
    | SummaryResultMessage
    | TileResultMessage
    | TileBuildResultMessage
    | SaveFileResultMessage;

export type PairSpectrumPublication =
    /** The pair figure's answers kept by key (asked by a `request-pair-spectrum`); a failure is a `pair-spectrum-error`. */
    | ({ type: 'pair-answers-result'; requestId: string; analysisId: string; settingsSignature: string } & Omit<PairAnswersResult, 'analysisRevision' | 'calibrationSignature'>)
    | { type: 'pair-spectrum-error'; requestId: string; analysisId: string; settingsSignature: string; error: string; staleSource?: true };

/** A region's peak (AnalysisService.region_peak), or that it could not be read (asked again after the answer store's pause). */
export type RegionPeakPublication =
    | { type: 'region-peak-result'; requestId: string; peak: number }
    | { type: 'region-peak-error'; requestId: string; error: string };

/** A filter's gain (dB) at each frequency asked for, or why it has none. */
export type FilterResponsePublication =
    | { type: 'filter-response-result'; requestId: string; gainDb: number[] }
    | { type: 'filter-response-error'; requestId: string; error: string };

/** A stretch of a recording through a frequency band as a WAV (AnalysisService.band_audio), or why it could not be made. */
export type BandAudioPublication =
    | { type: 'band-audio-result'; requestId: string; wavBase64?: string; url?: string; sampleRate: number; startSeconds: number; durationSeconds: number }
    | { type: 'band-audio-error'; requestId: string; error: string };

/** A failure no asking again can mend: the file changed on disk since its track was analysed (stale-source). */
export function staleSourceOf(error: unknown): { staleSource?: true } {
    return backendErrorCode(error) === 'stale-source' ? { staleSource: true } : {};
}

/** Publication validity captured when one panel message starts. */
export interface SessionScope {
    /** False once a newer request, source removal, clear or dispose supersedes this message. */
    isCurrent(): boolean;
    /** Whether a lazy result for `filePath` computed against `analysisRevision` may still be shown. */
    canPublish(filePath: string, analysisRevision: number | undefined): boolean;
}

export interface WavExportPlan {
    sources: WavExportSource[];
    sink: WavExportSink;
    /** Runs after every region settled, e.g. to summarize or download an archive. */
    complete?(): Promise<void> | void;
    /** Runs when the export failed or is no longer wanted, in place of `complete` (or after it failed). */
    abandon?(): Promise<void>;
}

export interface ReportArtifactFile { name: string; content: string; type: string }

/**
 * Host-specific ports behind the shared Comparison panel protocol. The VS Code
 * extension binds them to dialogs, workspace state and the Python child
 * process; the static Web host binds them to `<input type=file>`, localStorage
 * and the Pyodide Worker. Optional members are host features: a missing one
 * routes the message to `unsupported`.
 */
export interface ComparisonSessionPorts {
    /** Words backend failures in the UI's language before they reach a notification or a lane. */
    strings: ErrorSummaryStrings;
    scope(message: PanelMessage): SessionScope;
    publish(message: SessionPublication): void | PromiseLike<unknown>;
    saveSettings(settings: SpectrogramSettings): void | PromiseLike<void>;
    /** Keeps what the user set for every recording beyond the panel; the browser build keeps it with its page state. */
    saveViewSettings?(settings: ViewSettings): void | PromiseLike<void>;
    /** STFT options for lazy requests: the persisted explicit settings, or undefined in auto mode. */
    stftOptions(): StftOptions | undefined;
    client: LazyAnalysisBackend & Pick<AnalysisClient, 'buildRecipe' | 'requestBandAudio' | 'requestFilterResponse'>;
    /** Displayed calibration context for `filePath`; undefined ignores the request, throwing reports it. */
    lazyContext(filePath: string): CalibrationRequestContext | undefined;
    /** Whether the open folder lists that recording: a tile of it is listened to without being a track. Left out: none is. */
    listed?(filePath: string): boolean;
    /** Makes a band's sound as a file for the page to load at `url`, kept until `releaseBandAudio`. Left out: the sound is in the answer. */
    bandAudioFile?(request: Omit<BandAudioRequest, 'type' | 'requestId'>, requestId: string): Promise<BandAudioResult & { url: string }>;
    releaseBandAudio?(requestId: string): void;
    lazyFailed?(request: LazyAnalysisRequest, reason: string): void;
    releaseTrackDetail(filePath: string): PromiseLike<unknown> | void;
    /** Paths currently shown; an empty list skips reanalysis entirely. */
    activeFilePaths(): string[];
    /** Recompute every active source and return the results to publish, or undefined to publish nothing. */
    reanalyze(stftOptions: StftOptions | undefined, scope: SessionScope): Promise<AnalysisResultWithError[] | undefined>;
    /** Destination and sink for a WAV region export; undefined when the user cancelled. */
    wavExport(message: ExportWavLoopMessage, scope: SessionScope): Promise<WavExportPlan | undefined>;
    pickReportFormat(): Promise<ReportFormat | undefined>;
    saveReport(artifact: ReportArtifactFile, format: ReportFormat, message: ExportReportOptionsMessage): Promise<void>;
    /** Saves a `.recipe.json` built from the bottom panel; the user may still cancel the destination. */
    saveRecipe(file: ReportArtifactFile): Promise<void>;
    /**
     * Saves one exported file where the user chooses: the name it was saved under, or null when they chose none. The
     * browser version downloads its files itself and never sends these.
     */
    saveFile?(file: { name: string; bytes: Uint8Array }): Promise<string | null>;
    selectTarget(targetKind: SelectionTargetKind): Promise<void> | void;
    /** Writes a sample set where the user says and opens it; the Web version makes it in the page and asks nothing of the host. */
    openSamples?(set: SampleSetId): Promise<void>;
    showInformation(message: string): void;
    showError(message: string): void;
    unsupported(type: PanelMessage['type']): void;
    selection?(message: AnalyzeSelectedFilesMessage): Promise<void>;
    panelReady?(message: ComparisonPanelReadyMessage): Promise<void>;
    selectPythonEnvironment?(): Promise<void>;
    /** Writes the comparison's report as one folder; the user may still cancel the destination. */
    /** The name of the folder written; null: no place was chosen. */
    saveReportFolder?(folder: string, files: Array<{ name: string; bytes: Uint8Array }>): Promise<string | null>;
    /** The entry table's scan and storage; a host without it routes entry messages to `unsupported`. */
    entry?: EntryScanPorts;
    /** The folder's findings file (#1412). */
    findings?: FindingsPorts;
    /** A track's calibration button; a host without it says so (`unsupported`). */
    configureCalibration?(message: ConfigureCalibrationMessage): Promise<void>;
    /** The folder table's Calibrate all; a host without it says so (`unsupported`). */
    calibrateAll?(filePaths: string[]): Promise<void>;
    /**
     * One step of a recording (the VS Code version records through the backend; the browser version records in the
     * page and never sends these). Throws with a sentence for the person when the step fails.
     */
    recording?(message: RecordingRequestMessage): Promise<RecordingValues[RecordingRequestMessage['op']]>;
    /**
     * One step of the folder's summary table (the VS Code version keeps one through the backend; the Web version
     * keeps each recording's rows in the browser's storage). Throws with a sentence for the person when the step fails.
     */
    summary?(message: SummaryRequestMessage): Promise<SummaryValues[SummaryRequestMessage['op']]>;
    /**
     * A listed recording's tile picture, kept for the figure service (the VS Code version asks the backend and keeps it
     * on disk too; the Web version reads the recording into its Worker for the picture only and keeps it in memory). Throws with a sentence for the person when there is none.
     */
    tile?(message: TileRequestMessage): Promise<TileAnswersResult>;
    /**
     * The address the webview plays a listed recording from ('' where it cannot play this kind of file): sent with
     * the recording's tile picture (or with why there is none), so a tile is listened to without making the recording
     * a track. undefined for a recording the panel does not list.
     */
    tileAudio?(filePath: string): string | undefined;
    /**
     * A step of making the rest of the folder's tile pictures (the VS Code version keeps them on disk through the
     * backend; the Web version, which keeps no pictures on disk, has none). Throws with a sentence for the person when the step fails.
     */
    tileBuild?(message: TileBuildRequestMessage): Promise<TileBuildValues[TileBuildRequestMessage['op']]>;
}

/** A file as the webview sent it: an image's bytes in base64, or a table's text. */
function fileBytes(file: { base64?: string; text?: string }): Uint8Array {
    return file.base64 !== undefined ? Uint8Array.from(atob(file.base64), char => char.charCodeAt(0)) : new TextEncoder().encode(file.text);
}

// Synchronous ports keep the message pipeline synchronous: a host that stores settings in memory and
// posts straight to a Worker observes the backend command in the same tick, as before sharing.
function thenable(value: unknown): value is PromiseLike<unknown> {
    return !!value && typeof (value as PromiseLike<unknown>).then === 'function';
}

/**
 * Interprets Comparison panel messages once for every host. Everything a host
 * decides (ownership, cancellation, storage, dialogs, transports) arrives
 * through {@link ComparisonSessionPorts}; the sequencing, generation gating,
 * lazy result conversion and export planning live here.
 */
export class ComparisonSessionController {
    /** Advanced by every entry scan, so an older scan stops before its next file. */
    private entryProbes = 0;
    /**
     * The latest comparison scan per source (a request id's prefix: 'track-stage', 'entry-hold', 'row', ...): a newer
     * one from the same source supersedes it; another source's (the side panel's table beside the comparison) does not.
     */
    private readonly compareScans = new Map<string, number>();
    private compareScanCount = 0;
    /**
     * The lazy request in flight per kind and track. The Webview keeps one per slot and drops the answer to an
     * older one, so a newer request cancels the older before the backend spends time on it.
     */
    private readonly lazyInFlight = new Map<string, RequestCancellation>();

    private readonly writeVerdict: ReturnType<typeof createVerdictWriter> | undefined;

    constructor(private readonly ports: ComparisonSessionPorts) {
        this.writeVerdict = ports.findings && createVerdictWriter(ports.findings, () => fillTemplate(this.ports.strings.findingGone, { file: FINDINGS_NAME }));
    }

    private reasonOf(error: unknown): string {
        return userErrorText(error, this.ports.strings);
    }

    /** Parses and handles one raw Webview message; unknown shapes are ignored. */
    async dispatch(raw: unknown): Promise<void> {
        const message = parsePanelMessage(raw);
        if (!message) return;
        await this.handle(message);
    }

    async handle(message: PanelMessage): Promise<void> {
        const scope = this.ports.scope(message);
        if (!scope.isCurrent()) return;
        try {
            switch (message.type) {
                case 'update-spectrogram-settings': { const pending = this.ports.saveSettings(message.settings); if (thenable(pending)) await pending; } return;
                case 'update-view-settings': await this.ports.saveViewSettings?.(message.settings); return;
                case 'request-reanalyze': await this.reanalyze(message.settings, scope); return;
                case 'request-track-detail': case 'request-spectrum-slice':
                    await this.lazy(message, scope); return;
                case 'request-pair-spectrum': await this.pair(message, scope); return;
                case 'request-region-peak': await this.regionPeak(message, scope); return;
                case 'request-filter-response': await this.filterResponse(message, scope); return;
                case 'request-band-audio': await this.bandAudio(message, scope); return;
                case 'release-band-audio': this.ports.releaseBandAudio?.(message.requestId); return;
                case 'release-track-detail': { const pending = this.ports.releaseTrackDetail(message.filePath); if (thenable(pending)) await pending; } return;
                case 'export-wav-loop': await this.exportWav(message, scope); return;
                case 'export-report-options': await this.exportReport(message); return;
                case 'select-target': { const pending = this.ports.selectTarget(message.targetKind); if (thenable(pending)) await pending; } return;
                case 'open-samples':
                    if (this.ports.openSamples) await this.ports.openSamples(message.set); else this.ports.unsupported(message.type);
                    return;
                case 'show-info': this.ports.showInformation(message.message); return;
                case 'analyze-selected-files':
                    if (this.ports.selection) await this.ports.selection(message); else this.ports.unsupported(message.type);
                    return;
                case 'comparison-panel-ready': await this.ports.panelReady?.(message); return;
                case 'select-python-environment':
                    if (this.ports.selectPythonEnvironment) await this.ports.selectPythonEnvironment(); else this.ports.unsupported(message.type);
                    return;
                case 'save-recipe': await this.saveRecipe(message); return;
                case 'save-file': {
                    const ports = this.ports;
                    await this.answerSaved(message, ports.saveFile && (async () => await ports.saveFile?.({ name: message.name, bytes: fileBytes(message) }) ?? null));
                    return;
                }
                case 'entry-open': {
                    const entry = this.ports.entry;
                    if (!entry) { this.ports.unsupported(message.type); return; }
                    await runEntryOpen(entry, message, publication => (scope.isCurrent() ? this.ports.publish(publication) : undefined));
                    const findings = this.ports.findings && await openFindings(this.ports.findings, message.rootPath ?? '');
                    if (findings && scope.isCurrent()) await this.ports.publish(findings);
                    return;
                }
                case 'finding-note':
                case 'finding-verdict': {
                    const { requestId } = message;
                    if (!this.writeVerdict) { this.ports.unsupported(message.type); return; }
                    const said = await this.writeVerdict(message).then(file => ({ file }), (error: unknown) => ({ error: this.reasonOf(error) }));
                    if (scope.isCurrent()) await this.ports.publish({ type: 'finding-verdict-result', requestId, ...said });
                    return;
                }
                case 'entry-probe': {
                    const entry = this.ports.entry;
                    if (!entry) { this.ports.unsupported(message.type); return; }
                    const probe = ++this.entryProbes;
                    await runEntryProbe(entry, message, publication => this.ports.publish(publication), () => probe === this.entryProbes && scope.isCurrent());
                    return;
                }
                case 'entry-probe-cancel': this.entryProbes++; return;
                case 'compare-scan': {
                    const entry = this.ports.entry;
                    if (!entry) { this.ports.unsupported(message.type); return; }
                    const source = compareScanAsker(message.requestId);
                    const scan = ++this.compareScanCount;
                    this.compareScans.set(source, scan);
                    await runCompareScan(entry, message, publication => this.ports.publish(publication),
                        () => this.compareScans.get(source) === scan && scope.isCurrent());
                    return;
                }
                case 'figure-request': {
                    const entry = this.ports.entry;
                    if (!entry) { this.ports.unsupported(message.type); return; }
                    await runFigureRequest(entry, message, publication => (scope.isCurrent() ? this.ports.publish(publication) : undefined));
                    return;
                }
                case 'figure-cancel':
                    // A superseded draw is stopped by its id in the backend's own request table (VS Code; the Worker cannot).
                    this.ports.entry?.cancelFigure?.(message.requestIds);
                    return;
                case 'save-report-folder': {
                    const ports = this.ports;
                    await this.answerSaved(message, ports.saveReportFolder && (async () => await ports.saveReportFolder?.(message.folder, message.files.map(file => ({ name: file.name, bytes: fileBytes(file) }))) ?? null));
                    return;
                }
                case 'entry-save-session':
                    if (this.ports.entry) await saveSession(this.ports.entry, message);
                    else this.ports.unsupported(message.type);
                    return;
                case 'configure-calibration':
                    if (this.ports.configureCalibration) await this.ports.configureCalibration(message);
                    else this.ports.unsupported(message.type);
                    return;
                case 'entry-calibrate-all':
                    if (this.ports.calibrateAll) await this.ports.calibrateAll(message.filePaths);
                    else this.ports.unsupported(message.type);
                    return;
                case 'recording': await this.recording(message); return;
                case 'summary': await this.summary(message); return;
                case 'tile': await this.tile(message, scope); return;
                case 'tile-build': await this.tileBuild(message, scope); return;
            }
        } catch (error) {
            if (scope.isCurrent()) this.ports.showError(this.reasonOf(error));
        }
    }

    /** Answered once what the page exported is written, or not: until then the webview says nothing was saved. */
    private async answerSaved(message: SaveFileMessage | SaveReportFolderMessage, save: (() => Promise<string | null>) | undefined): Promise<void> {
        const { requestId } = message;
        let reply: SaveFileResultMessage;
        if (!save) {
            this.ports.unsupported(message.type);
            reply = { type: 'save-file-result', requestId, saved: null };
        } else {
            try {
                reply = { type: 'save-file-result', requestId, saved: await save() };
            } catch (error) {
                reply = { type: 'save-file-result', requestId, error: this.reasonOf(error) };
            }
        }
        const pending = this.ports.publish(reply);
        if (thenable(pending)) await pending;
    }

    /** A recording step always gets its reply, so the webview's take never waits for nothing. */
    private async recording(message: RecordingRequestMessage): Promise<void> {
        const { requestId } = message;
        let reply: RecordingResultMessage;
        if (!this.ports.recording) {
            this.ports.unsupported(message.type);
            reply = { type: 'recording-result', requestId, error: 'Recording is not available here' };
        } else {
            try {
                reply = { type: 'recording-result', requestId, value: await this.ports.recording(message) };
            } catch (error) {
                reply = { type: 'recording-result', requestId, error: this.reasonOf(error) };
            }
        }
        const pending = this.ports.publish(reply);
        if (thenable(pending)) await pending;
    }

    /** A summary step always gets its reply, so the trend view never waits for nothing. */
    private async summary(message: SummaryRequestMessage): Promise<void> {
        const { requestId } = message;
        let reply: SummaryResultMessage;
        if (!this.ports.summary) {
            this.ports.unsupported(message.type);
            reply = { type: 'summary-result', requestId, error: 'The summary table is not available here' };
        } else {
            try {
                reply = { type: 'summary-result', requestId, value: await this.ports.summary(message) };
            } catch (error) {
                reply = { type: 'summary-result', requestId, error: this.reasonOf(error) };
            }
        }
        const pending = this.ports.publish(reply);
        if (thenable(pending)) await pending;
    }

    /** A tile always gets its reply, so the tile view never waits for nothing. */
    private async tile(message: TileRequestMessage, scope: SessionScope): Promise<void> {
        const { requestId } = message;
        let reply: TileResultMessage;
        if (!this.ports.tile) {
            this.ports.unsupported(message.type);
            reply = { type: 'tile-result', requestId, error: 'Tiles are not available here' };
        } else {
            try {
                const value = await this.ports.tile(message);
                if (!scope.isCurrent()) return;
                const audio = this.ports.tileAudio?.(message.file);
                reply = { type: 'tile-result', requestId, value, ...(audio !== undefined ? { audio } : {}) };
            } catch (error) {
                // A listed recording whose picture failed can still be listened to (the port gives no address for another).
                const audio = scope.isCurrent() ? this.ports.tileAudio?.(message.file) : undefined;
                // Over a memory budget, asking again changes nothing until what the picture is made from does.
                const lasting = error instanceof BackendRequestError && error.kind === 'out-of-memory';
                reply = { type: 'tile-result', requestId, error: this.reasonOf(error), ...(lasting ? { lasting } : {}), ...(audio !== undefined ? { audio } : {}) };
            }
        }
        // Answered after the page that asked was replaced (another folder opened): its request ids are the new page's.
        if (!scope.isCurrent()) return;
        const pending = this.ports.publish(reply);
        if (thenable(pending)) await pending;
    }

    /** A step of making the rest of the tiles always gets its reply, so the tile view never waits for nothing. */
    private async tileBuild(message: TileBuildRequestMessage, scope: SessionScope): Promise<void> {
        const { requestId } = message;
        let reply: TileBuildResultMessage;
        if (!this.ports.tileBuild) {
            this.ports.unsupported(message.type);
            reply = { type: 'tile-build-result', requestId, error: 'Tiles are not available here' };
        } else {
            try {
                reply = { type: 'tile-build-result', requestId, value: await this.ports.tileBuild(message) };
            } catch (error) {
                reply = { type: 'tile-build-result', requestId, error: this.reasonOf(error) };
            }
        }
        if (!scope.isCurrent()) return;
        const pending = this.ports.publish(reply);
        if (thenable(pending)) await pending;
    }

    private async reanalyze(settings: SpectrogramSettings, scope: SessionScope): Promise<void> {
        { const pending = this.ports.saveSettings(settings); if (thenable(pending)) await pending; }
        const count = this.ports.activeFilePaths().length;
        if (count === 0) {
            // No track to analyse again, but the settings are other ones now: the page is told all the same (start, then
            // end at once), so what it keeps of recordings that are no tracks (the folder table's tiles) is asked for
            // again under the new settings, and its "analysing" notice ends.
            { const pending = this.ports.publish({ type: 'reanalyze-start', count }); if (thenable(pending)) await pending; }
            if (scope.isCurrent()) { const pending = this.ports.publish({ type: 'reanalyze-end' }); if (thenable(pending)) await pending; }
            return;
        }
        { const pending = this.ports.publish({ type: 'reanalyze-start', count }); if (thenable(pending)) await pending; }
        try {
            const results = await this.ports.reanalyze(settings.auto ? undefined : settings.stft, scope);
            if (results && scope.isCurrent()) {
                { const pending = this.ports.publish({ type: 'analysis-update', results } satisfies AnalysisUpdateMessage); if (thenable(pending)) await pending; }
            }
        } finally {
            if (scope.isCurrent()) { const pending = this.ports.publish({ type: 'reanalyze-end' }); if (thenable(pending)) await pending; }
        }
    }

    private async lazy(request: LazyAnalysisRequest, scope: SessionScope): Promise<void> {
        let context: CalibrationRequestContext | undefined;
        // A row's answers for the time on screen are asked beside the whole file's, and so are a recording's extents
        // (for the rows' linked scale), and a held line's beside the cursor's: none cancels another.
        const windowed = request.type !== 'request-track-detail' ? request.held === true ? '\u0000held' : '' : request.extents === true ? '\u0000extents' : request.startNorm !== undefined ? '\u0000window' : '';
        const slot = `${request.type}\u0000${request.trackIndex}\u0000${request.filePath}${windowed}`;
        const cancellation = new RequestCancellation();
        this.lazyInFlight.get(slot)?.cancel();
        this.lazyInFlight.set(slot, cancellation);
        try {
            context = this.ports.lazyContext(request.filePath);
            if (!context) return;
            const { analysisRevision, ...result } = await executeLazyAnalysis(this.ports.client, request, {
                ...context, stftOptions: this.ports.stftOptions(),
            }, cancellation);
            if (scope.canPublish(request.filePath, analysisRevision)) { const pending = this.ports.publish(result); if (thenable(pending)) await pending; }
        } catch (error) {
            if (cancellation.isCancellationRequested) return;
            if (!scope.canPublish(request.filePath, context?.analysisRevision)) return;
            const reason = this.reasonOf(error);
            const stale = staleSourceOf(error);
            this.ports.lazyFailed?.(request, reason);
            { const pending = this.ports.publish({ ...lazyAnalysisError(request, reason), ...stale }); if (thenable(pending)) await pending; }
        } finally {
            if (this.lazyInFlight.get(slot) === cancellation) this.lazyInFlight.delete(slot);
        }
    }

    private async pair(request: PairSpectrumRequest, scope: SessionScope): Promise<void> {
        const sources = [request.reference, ...request.responses];
        const contexts = new Map<string, CalibrationRequestContext>();
        try {
            for (const source of sources) {
                const context = this.ports.lazyContext(source.filePath);
                if (!context) return;
                contexts.set(source.filePath, context);
            }
            const published = (found: { filePath: string; responses: ReadonlyArray<{ filePath: string; analysisRevision?: number }> }, referenceRevision: number | undefined): boolean => {
                const revisions = new Map(found.responses.map(response => [response.filePath, response.analysisRevision]));
                revisions.set(found.filePath, referenceRevision);
                return [...revisions].every(([filePath, revision]) => scope.canPublish(filePath, revision));
            };
            // The answers are kept by key for the figure service: the reply names them and carries no value.
            const { analysisRevision, calibrationSignature: _kept, ...kept } = await this.ports.client.requestPairAnswers(
                { ...request, stftOptions: this.ports.stftOptions(), scale: request.answers }, contexts, request.requestId,
            );
            if (!published(kept, analysisRevision)) return;
            const pending = this.ports.publish({ type: 'pair-answers-result', requestId: request.requestId, analysisId: request.analysisId, settingsSignature: request.settingsSignature, ...kept });
            if (thenable(pending)) await pending;
        } catch (error) {
            if (!sources.every(source => scope.canPublish(source.filePath, contexts.get(source.filePath)?.analysisRevision))) return;
            const pending = this.ports.publish({ type: 'pair-spectrum-error', requestId: request.requestId,
                analysisId: request.analysisId, settingsSignature: request.settingsSignature, error: this.reasonOf(error), ...staleSourceOf(error) });
            if (thenable(pending)) await pending;
        }
    }

    /**
     * One answer of the backend's for every source. One the folder lists is read without being a track (a condition's
     * recording); a request naming a file neither shown nor listed is dropped, as a pair's.
     */
    private async regionPeak(request: RegionPeakRequest, scope: SessionScope): Promise<void> {
        const contexts = new Map<string, CalibrationRequestContext>();
        for (const source of request.sources) {
            const listed = this.ports.listed?.(source.filePath) ?? false;
            let context: CalibrationRequestContext | undefined;
            // (A host may throw for a recording that is no track, the browser version's: as in bandAudio.)
            try { context = this.ports.lazyContext(source.filePath); } catch (error) { if (!listed) throw error; }
            if (!context && !listed) return;
            if (context) contexts.set(source.filePath, context);
        }
        const current = (): boolean => scope.isCurrent() && request.sources.every(({ filePath }) => { const context = contexts.get(filePath); return !context || scope.canPublish(filePath, context.analysisRevision); });
        try {
            const { peak } = await this.ports.client.requestRegionPeak(request.sources, contexts, request.requestId);
            if (!current()) return;
            const pending = this.ports.publish({ type: 'region-peak-result', requestId: request.requestId, peak });
            if (thenable(pending)) await pending;
        } catch (error) {
            if (!current()) return;
            const pending = this.ports.publish({ type: 'region-peak-error', requestId: request.requestId, error: this.reasonOf(error) });
            if (thenable(pending)) await pending;
        }
    }

    /** A filter's curve, of its settings alone: every ask is answered (the page has one on its way at a time). */
    private async filterResponse({ type: _type, requestId, ...ask }: FilterResponseRequest, scope: SessionScope): Promise<void> {
        let answer: FilterResponsePublication;
        try {
            answer = { type: 'filter-response-result', requestId, gainDb: (await this.ports.client.requestFilterResponse(ask, requestId)).gainDb };
        } catch (error) {
            answer = { type: 'filter-response-error', requestId, error: this.reasonOf(error) };
        }
        if (!scope.isCurrent()) return;
        const pending = this.ports.publish(answer);
        if (thenable(pending)) await pending;
    }

    /**
     * A stretch of a recording through a band, to play. Every ask is answered while the panel is there: a press waits
     * for its answer, so one dropped (the file gone, analysed again meanwhile) would leave ▶ waiting for good.
     */
    private async bandAudio(request: BandAudioRequest, scope: SessionScope): Promise<void> {
        const { type: _type, requestId, ...ask } = request;
        const failed = async (error: string): Promise<void> => {
            if (!scope.isCurrent()) return;
            const pending = this.ports.publish({ type: 'band-audio-error', requestId, error });
            if (thenable(pending)) await pending;
        };
        const listed = this.ports.listed?.(request.filePath) ?? false;
        let context: CalibrationRequestContext | undefined;
        // (A host may throw for a recording that is no track, the browser version's; a listed one is answered all the same.)
        try { context = this.ports.lazyContext(request.filePath); } catch (error) { if (!listed) return failed(this.reasonOf(error)); }
        if (!context && !listed) return failed('The recording is no longer shown');
        const current = (): boolean => (context ? scope.canPublish(request.filePath, context.analysisRevision) : scope.isCurrent());
        try {
            const { wavPath: _wavPath, ...made } = this.ports.bandAudioFile
                ? await this.ports.bandAudioFile(ask, requestId) : await this.ports.client.requestBandAudio(ask, requestId);
            if (!current()) {
                this.ports.releaseBandAudio?.(requestId);
                return failed('The recording was analysed again; press ▶ again');
            }
            const pending = this.ports.publish({ type: 'band-audio-result', requestId, ...made });
            if (thenable(pending)) await pending;
        } catch (error) {
            await failed(this.reasonOf(error));
        }
    }

    private async exportWav(message: ExportWavLoopMessage, scope: SessionScope): Promise<void> {
        const plan = await this.ports.wavExport(message, scope);
        if (!plan) return;
        let completed = false;
        try {
            await exportWavRegions(message, plan.sources, plan.sink);
            if (!scope.isCurrent()) return;
            const pending = plan.complete?.(); if (thenable(pending)) await pending;
            completed = true;
        } finally { if (!completed) await plan.abandon?.(); }
    }

    private async saveRecipe({ type: _type, ...analysis }: SaveRecipeMessage): Promise<void> {
        // Like pair requests, every named file must be one the host still displays.
        const paths = [analysis.filePath, ...(analysis.responses ?? []).map(source => source.filePath)];
        if (!paths.every(filePath => this.ports.lazyContext(filePath))) return;
        const stftOptions = this.ports.stftOptions();
        const built = await this.ports.client.buildRecipe({ ...analysis, ...(stftOptions ? { stftOptions } : {}) });
        await this.ports.saveRecipe({
            name: `${built.name}.recipe.json`, content: JSON.stringify(built.recipe, null, 2) + '\n', type: 'application/json',
        });
    }

    private async exportReport(message: ExportReportOptionsMessage): Promise<void> {
        const format = await this.ports.pickReportFormat();
        if (!format) return;
        await this.ports.saveReport(reportArtifact(message, format), format, message);
    }
}
