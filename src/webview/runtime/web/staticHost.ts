import { recordingTitles } from '../../../shared/dataset/recordingTitles';
import { calibrateAll } from '../../../shared/calibration/calibrateAll';
import { createIdbStore } from './idbStore';
import { SessionRequests, OpenSources } from '../../../shared/analysis/analysisSession';
import { createLatestAnswers } from '../../../shared/answers/latestAnswers';
import { runAnalysisBatch } from '../../../shared/analysis/analysisCoordinator';
import { AnalysisClient, type AnalysisCancellationSignal } from '../../../shared/analysis/analysisClient';
import { userErrorText, type ScanResult, type BackendCommand, type BackendPayload, type BackendResult } from '../../../shared/protocol/backendProtocol';
import type { BrowserLimits } from '../../../shared/protocol/generated/backendProtocolSchema';
import { BROWSER_LIMITS } from '../../../shared/protocol/generated/browserLimits';
import { createWorkerConnection } from './staticWorker';
import type { PanelMessage } from '../../../shared/protocol/panelMessages';
import type { TileRequestMessage } from '../../../shared/protocol/tileMessages';
import type { TileAnswersResult } from '../../../shared/protocol/generated/backendProtocolSchema';
import { FINDINGS_NAME } from '../../../shared/findings/findings';
import { createKeptFindings } from './keptFindings';
import { hasPlayableAudio, isRecordingFile } from '../../../shared/utils/audioTarget';
import { fillTemplate, getStrings, leftOutText, pickLocale } from '../../../shared/i18n/strings';
import { loadSpectrogramSettings, saveSpectrogramSettings } from '../../../shared/analysis/savedSpectrogramSettings';
import { ComparisonSessionController, type ComparisonSessionPorts, type SessionScope } from '../../../shared/session/comparisonSessionController';
import { isRecipeDocument, type RecipeDocument } from '../../../shared/recipe/recipeSelection';
import { createStaticDownloads } from './staticDownloads';
import type { HostInboundMessage } from '../common/hostMessaging';
import type { ComparisonWindow } from './browserAdapter';
import type { ComparisonTrackState, WebviewHostApi } from '../common/types';
import { sanitizePersistedState } from '../common/stateStore';
import type { AnalysisResult } from '../../../shared/analysis/analysisTypes';
import type { ScanReference } from '../../../shared/analysis/entryScan';
import { createPageCalibration, pageCalibrationDialogs } from './staticCalibration';
import { choose } from './staticDialogs';
import { createStaticSummary } from './staticSummary';
import { wavFileExport, writesToFiles } from './staticWavFile';
import { createStaticFooter } from './staticFooter';
import { SAMPLE_SETS, type SampleSet } from '../../../shared/samples/sampleSet';
import { linkedSample } from '../../../shared/samples/sampleLink';
import { sampleOpeningMessage } from '../../../shared/samples/sampleOpeningMessage';
import { createBrowserCapture } from './browserCapture';
import { clockText } from '../../../shared/utils/recordingFile';
import {
    byPath, collectDroppedSourceFiles, collectSourceFiles, createFolderKeys, inputTooLarge, listingRoot, listOpenedFiles, listOpenedFolder,
    LoadFailures, NoTrackLeft, readBytes, sessionFull, type FoundFile, type ShowDirectoryPicker, type SourceToLoad,
} from './staticSources';

/** The time every generated sample file carries (2026-01-01). */
const SAMPLE_FILE_TIME = Date.UTC(2026, 0, 1);

/** A Worker task this long (a scan of a slow step) is one whose answer the user should see before the next task begins. */
export const LONG_TASK_MS = 1000;
/**
 * How long the Worker's next task waits after a long one: the time for that answer to reach the comparison and for the
 * draw of it to be asked (the page is the host: a few frames). Room to spare, and nothing beside a task of a second or more.
 */
export const AFTER_LONG_TASK_MS = 150;

interface Source {
    path: string;
    /** The Worker's identity for this source, relative to `/sources`; recovery reloads under the same one. */
    sourceId: string;
    name: string;
    url: string;
    inputBytes: number;
    file: File;
}

/** Browser globals the static host reaches; tests pass fakes instead of running the bundle in a vm. */
export interface StaticHostDeps {
    window: Window;
    document: Document;
    Worker: typeof Worker;
    fetch: typeof fetch;
    URL: Pick<typeof URL, 'createObjectURL' | 'revokeObjectURL'>;
    setTimeout: typeof setTimeout;
    /** The session limits (the build's copy of browser_service.py's, BROWSER_LIMITS); tests lower them. */
    limits?: BrowserLimits;
    /** Files a scan must load before the Worker is replaced afterwards (20); tests lower it. */
}

/** Where a task waits in the Worker's turn order (`enqueueBatch`). */
type TurnRank = 'first' | 'turn' | 'last';
const TURN_RANKS: readonly TurnRank[] = ['first', 'turn', 'last'];

function missingBootstrap(): never {
    throw new Error('Comparison Webview bootstrap data is unavailable');
}

/** Builds the browser host on top of the given globals and installs it as `window.__AWA_HOST__`. */
export function createStaticHost(deps: StaticHostDeps): WebviewHostApi {
    // Shadow the globals so every browser access goes through deps.
    const { window, document, Worker, fetch, URL, setTimeout } = deps;
    const browserWindow = window as unknown as ComparisonWindow;
    const shared = getStrings(window.navigator?.language ?? 'en');
    // Where no file can be written to, an export is a download made in memory: the button says how large it may be.
    const exportMib = Math.floor((deps.limits ?? BROWSER_LIMITS).maxExportBytes / 1024 ** 2);
    const strings = writesToFiles(window) ? shared : {
        ...shared, btnExportWavTitle: `${shared.btnExportWavTitle} ${fillTemplate(shared.browserExportLimit, { mib: exportMib })}`,
    };
    /** A Worker's or the browser's own error text inside a sentence in the UI's language. */
    const failedWith = (sentence: string, error: unknown): string => sentence.replace('{error}', () => userErrorText(error, strings));
    browserWindow.__APP_STRINGS__ = strings;
    const locale = pickLocale(window.navigator?.language ?? 'en');
    browserWindow.__APP_LOCALE__ = locale;
    if (document.documentElement) document.documentElement.lang = locale;
    document.title = strings.panelTitle;
    const VIEW_STATE_KEY = 'audioWandasAnalyzer.viewState';
    function readSaved(key: string): unknown {
        try { return JSON.parse(window.localStorage.getItem(key) ?? 'null'); } catch { return undefined; }
    }
    function save(key: string, value: unknown): void {
        try { window.localStorage.setItem(key, JSON.stringify(value)); } catch { /* Storage may be denied or full; keep working in memory. */ }
    }
    const folderStore = createIdbStore(window.indexedDB, { read: readSaved, write: save });
    const settingsContext = { workspaceState: {
        get: readSaved,
        update: async (key: string, value: unknown): Promise<void> => { save(key, value); },
    } };
    // The attribute CSV is kept under its own key: a CSV too big for the storage then loses only itself.
    const CSV_STATE_KEY = `${VIEW_STATE_KEY}.csv`;
    let persisted = sanitizePersistedState({ ...(readSaved(VIEW_STATE_KEY) as object | null), entryCsv: readSaved(CSV_STATE_KEY) });
    let savedCsv = persisted.entryCsv;
    // The page script sets the state before this bundle runs; the runtime reads and updates the same object.
    const appState = browserWindow.__APP_STATE__ ?? missingBootstrap();
    appState.spectrogramSettings = loadSpectrogramSettings(settingsContext);
    const sourceGeneration = new SessionRequests();
    const reanalysisGeneration = new SessionRequests();
    /** Each open source's analysis, let go with the source. */
    const analyses = createLatestAnswers<ComparisonTrackState>();
    const analysesOpen = (): ComparisonTrackState[] => sources.snapshot(source => analyses.get(source.path)).filter(result => result !== undefined);
    const keepAnalysis = (path: string, result: ComparisonTrackState): void => {
        analyses.set(path, result, { version: { fileVersion: result.sourceVersion ?? '', calibration: String(result.analysisRevision ?? 0) } });
    };
    /** The calibration revision the track's shown analysis is of. */
    const shownRevision = (path: string): number => analyses.get(path)?.analysisRevision ?? 0;
    /** Keeps a track's analysis; its calibration may have changed while it was computed, and then it is analysed again. */
    function commitAnalysis(source: Source, result: AnalysisResult): void {
        keepAnalysis(source.path, resultWithSource(result, source.sourceId, source.name, source.url));
        recalibrate(source.path);
    }
    /** Analyses a track again where what it shows is of an older calibration than the one entered now. */
    function recalibrate(path: string): void {
        const source = sources.get(path);
        if (!source || shownRevision(path) === calibration.analysisRevision(path)) return;
        void exclusive(async () => {
            const revision = calibration.analysisRevision(path);
            const stands = (): boolean => sources.owns(path, source) && calibration.analysisRevision(path) === revision;
            if (!stands() || shownRevision(path) === revision) return;
            const result = await analysisClient.analyze(path, stft());
            // Changed again meanwhile: that change has its own turn waiting.
            if (!stands()) return;
            commitAnalysis(source, result);
            snapshot();
        }, 'first').catch(error => { if (sources.owns(path, source)) announce(failedWith(strings.calibrationNotApplied, error), 'failed'); });
    }
    const sources = new OpenSources<Source>(source => { URL.revokeObjectURL(source.url); analyses.delete(source.path); });
    /** The trend view was given lines that the tracks' Worker keeps. */
    let trendShown = false;
    const inboundListeners = new Set<(message: unknown) => void>();
    let loading = false;
    const audioWorker = createWorkerConnection({
        Worker, sources, sourceGeneration,
        showState: (state, quiet) => showPythonState(state, quiet),
        reportLacks: lacks => { browserWindow.__AWA_RUNTIME_LACKS__ = lacks; },
        cancelReanalysis: () => { reanalysisGeneration.advance(); },
        // (A trend is of the recordings' rows, which the page keeps: it is made again. None is asked where the page is left.)
        answersGone: () => { if (trendShown) { trendShown = false; emit({ type: 'summary-gone' }); } },
        crashed: () => {
            dispose(); snapshot();
            announce(strings.browserWorkerFailed, 'failed');
            emit({ type: 'reanalyze-end' });
        },
        bootFailedReason: strings.browserPythonFailed,
        fileChangedReason: strings.browserFileChanged,
    });
    // Session limits are browser_service.py's, written into the bundle (browserLimits.ts), so the pre-checks and a
    // recording's budget never wait for Python to start (#884). The Worker enforces the same constants.
    const limit = deps.limits ?? BROWSER_LIMITS;
    const { bar, pick, folderPick, announce, showPythonState, reportUnavailable } = createStaticFooter(document, window, strings);
    const emit = (message: HostInboundMessage): void => { inboundListeners.forEach(listener => listener(message)); };
    /** The listed source files keyed by the `/sources/<relative path>` each one loads under. */
    const folder = new Map<string, File>();
    const folderKeys = createFolderKeys(folder, folderStore);
    const calibrationDialogs = pageCalibrationDialogs(document, window, strings, announce);
    const calibration = createPageCalibration({
        window, strings, dialogs: calibrationDialogs,
        fileKey: path => folderKeys.identity(path) ?? path,
        notKept: () => announce(strings.browserCalibrationNotKept, 'failed'),
    });
    /** The listed paths of the recording a calibration's news names (one opened twice is listed twice). */
    const pathsOf = (key: string): string[] => Array.from(folder.keys()).filter(path => folderKeys.identity(path) === key);
    // The page's own lifetime is the store's: neither listener is taken off.
    calibration.onDidChangeApplied(key => {
        for (const filePath of pathsOf(key)) emit({ type: 'entry-calibration-mark', filePath, calibrated: calibration.applied(filePath) });
    });
    calibration.onDidChange(({ filePath: key }) => {
        for (const filePath of pathsOf(key)) {
            emit({ type: 'entry-calibration-changed', filePath, calibrated: calibration.applied(filePath) });
            recalibrate(filePath);
        }
    });
    /** The trend view's summary (#1475), its recordings read in a Worker of its own. */
    const summary = createStaticSummary({
        Worker, folder, store: folderStore, settings: { read: readSaved, write: save }, limits: limit, strings,
        calibration: path => calibration.profile(path),
        ask: command => exclusive(async () => {
            const answer = await audioWorker.request(command);
            if (command.cmd === 'trend') trendShown = true;
            return answer;
        }, 'first'),
    });
    const findings = createKeptFindings(folderKeys, strings.browserFileChanged);
    /** Checked tree files that are still loading, so their checkboxes stay checked until they load or fail. */
    const pendingTreePaths = new Set<string>();
    /** The sample set pressed last. */
    let sampleSet: SampleSet | null = null;
    /** `selectionRequests` as it was pressed: the page asks once for its tracks, and a selection after that is of something else. */
    let sampleRequest = 0;
    let selectionRequests = 0;
    /**
     * The files the page asked for last, until their turn comes: what it is told is selected meanwhile. Told of the
     * files still there from before, it would take them for its own choice and ask for them again with the next.
     */
    let asked: ReadonlySet<string> | null = null;
    /** The one the page shows for a look: it takes no track's place, whatever brings the track (the list, a file opened or dropped, a take). */
    let look: string | undefined;
    const looking = (): string | undefined => (look !== undefined && sources.get(look) ? look : undefined);
    /** Advanced by Clear, so a folder walk that started before it does not list its files afterwards. */
    let listGeneration = 0;
    const snapshot = (): void => {
        const results = analysesOpen();
        emit({ type: 'analysis-update', results, selectedFilePaths: Array.from(folder.keys()).filter(path => (asked ? asked.has(path) : sources.get(path) || pendingTreePaths.has(path))) });
    };
    /**
     * The one Worker's turn order: source loads one batch at a time (so picker and tree batches never interleave their
     * pre-checks), scans and figure requests in turn with them. A figure request goes ahead of the work still waiting
     * (never of the task running): a picture of the answers already in is a moment's work, a scan can take minutes.
     * After a long task (LONG_TASK_MS) the next one waits a moment (AFTER_LONG_TASK_MS), so that the draw the long
     * one's answer asks for (it reaches the comparison a few frames later) is in the queue and goes first. Before, a
     * comparison of slow steps (loudness: about a minute a file) showed nothing until its last file was computed.
     */
    const waiting: Array<{ task: () => Promise<void>; rank: TurnRank }> = [];
    let draining = false;
    async function drain(): Promise<void> {
        draining = true;
        for (let next = waiting.shift(); next; next = waiting.shift()) {
            const began = Date.now();
            await next.task().catch(() => {});
            if (Date.now() - began >= LONG_TASK_MS) await new Promise(resolve => { setTimeout(resolve, AFTER_LONG_TASK_MS); });
        }
        draining = false;
    }
    /**
     * Runs `task` in turn; an idle queue starts it now. `first`: ahead of the tasks still waiting (after those put
     * first before it). `last`: behind every task, also those that come while it waits (a tile's picture, #993: the
     * tracks, scans and draws the person asked for go ahead of the tiles that fill the screen).
     */
    function enqueueBatch(task: () => Promise<void>, rank: TurnRank = 'turn'): void {
        const at = waiting.findIndex(item => TURN_RANKS.indexOf(item.rank) > TURN_RANKS.indexOf(rank));
        waiting.splice(at < 0 ? waiting.length : at, 0, { task, rank });
        if (!draining) void drain();
    }

    /** Runs `task` in the Worker's turn order and settles with its outcome. */
    function exclusive<T>(task: () => Promise<T>, rank: TurnRank = 'turn'): Promise<T> {
        return new Promise<T>((resolve, reject) => { enqueueBatch(() => task().then(resolve, reject), rank); });
    }
    /** A listed recording that is no track, read into the Worker for one answer; `letGo` takes it out again. Inside `exclusive`. */
    async function loadPassing(at: string, file: File): Promise<string> {
        return (await audioWorker.load(at.slice('/sources/'.length), file, true)).filePath;
    }
    async function letGo(loaded: string): Promise<void> {
        await audioWorker.request({ cmd: 'unload', filePath: loaded }).catch(() => undefined);
    }
    let entryRecipe: Promise<RecipeDocument> | undefined;
    function loadEntryRecipe(): Promise<RecipeDocument> {
        const location = './recipes/entry-scan.recipe.json';
        return entryRecipe ??= fetchJson(location).then(recipe => {
            if (!isRecipeDocument(recipe)) throw new Error(`${location} is not a recipe document`);
            return recipe;
        });
    }
    /**
     * One file's step: the file is loaded into the Worker only for its scan unless it is already a selected
     * track, so a folder of any size never holds more than one extra file in Pyodide.
     */
    async function scanEntryFile(path: string, stage: string, region?: { start: number; end: number }, override?: Record<string, unknown>, reference?: ScanReference, offsetSeconds?: number): Promise<ScanResult> {
        const file = folder.get(path);
        if (!file) return { ok: false, reason: strings.entrySourceGone };
        const tooLarge = inputTooLarge(file, limit, strings);
        if (tooLarge) return { ok: false, reason: tooLarge };
        const pairedFile = reference ? folder.get(reference.filePath) : undefined;
        if (reference && !pairedFile) return { ok: false, reason: strings.entrySourceGone };
        const recipe = override ?? await loadEntryRecipe();
        const listed: File = file;
        return exclusive(async () => {
            // A file that is not a selected track is loaded into the Worker for this scan only (the reference too).
            const loaded: string[] = [];
            const workerPath = async (at: string, bytes: File): Promise<string> => {
                if (sources.get(at)) return at;
                const into = await loadPassing(at, bytes);
                loaded.push(into);
                return into;
            };
            try {
                const paired = reference && pairedFile ? { ...reference, filePath: await workerPath(reference.filePath, pairedFile) } : undefined;
                const over = { stage, ...(region ? { region } : {}), ...(paired ? { reference: paired } : {}), ...(offsetSeconds !== undefined ? { offsetSeconds } : {}) };
                return await analysisClient.scan({ filePath: await workerPath(path, listed), recipe, ...over });
            } finally {
                for (const into of loaded) await letGo(into);
            }
        });
    }

    /**
     * A listed recording's tile picture (#993; the VS Code version's is tileHost.ts): a recording that is not a track
     * is loaded into the Worker for its picture only, as a scan reads it, and the picture is kept in the Worker's
     * memory (the figure service draws the tile from it); nothing is kept on disk. It waits behind every other task.
     */
    async function tileEntryFile(message: TileRequestMessage): Promise<TileAnswersResult> {
        const listed = folder.get(message.file);
        if (!listed) throw new Error(strings.entrySourceGone);
        const tooLarge = inputTooLarge(listed, limit, strings);
        if (tooLarge) throw new Error(tooLarge);
        // The list's own generation, not the tracks': taking every track off (no Clear) leaves the folder's tiles.
        const myList = listGeneration;
        return exclusive(async () => {
            // Cleared or listed again while it waited: the recording asked for may be gone or another file.
            if (myList !== listGeneration || folder.get(message.file) !== listed) throw new Error(strings.entrySourceGone);
            const track = sources.get(message.file);
            const loaded = track ? undefined : await loadPassing(message.file, listed);
            try {
                const calibrationProfile = calibration.profile(message.file);
                return await analysisClient.requestTileAnswers(loaded ?? message.file, {
                    scale: message.scale,
                    ...(message.channel !== undefined ? { channel: message.channel } : {}),
                    ...stft(),
                    ...(calibrationProfile ? { calibrationProfile } : {}),
                });
            } finally {
                if (loaded) await letGo(loaded);
            }
        }, 'last');
    }
    /** What Calibrate all checks a calibration against (AnalysisClient.calibrationSurvey), of a listed recording. */
    async function surveyListed(path: string): Promise<BackendResult<'calibration-survey'>> {
        const listed = folder.get(path);
        const tooLarge = listed && inputTooLarge(listed, limit, strings);
        if (tooLarge) throw new Error(tooLarge);
        return exclusive(async () => {
            if (!listed || folder.get(path) !== listed) throw new Error(strings.entrySourceGone);
            if (sources.get(path)) return analysisClient.calibrationSurvey(path);
            const loaded = await loadPassing(path, listed);
            try { return await analysisClient.calibrationSurvey(loaded); }
            finally { await letGo(loaded); }
        });
    }
    /**
     * The addresses tiles play listed recordings from (object URLs of their files), let go when the list is cleared.
     * Never a track's own: that one is let go when the track is taken off, while its tile stays.
     */
    const tileUrls = new Map<string, { file: File; url: string }>();
    function tileAudio(filePath: string): string | undefined {
        const file = folder.get(filePath);
        if (!file) return undefined;
        if (!hasPlayableAudio(file.name)) return '';
        const kept = tileUrls.get(filePath);
        if (kept?.file === file) return kept.url;
        if (kept) URL.revokeObjectURL(kept.url);
        const url = URL.createObjectURL(file);
        tileUrls.set(filePath, { file, url });
        return url;
    }
    function forgetTileUrls(): void {
        tileUrls.forEach(({ url }) => URL.revokeObjectURL(url));
        tileUrls.clear();
    }

    /** Drops every source; an idle Worker only releases them, so Pyodide boots once per page. */
    function dispose(): void {
        sourceGeneration.advance();
        audioWorker.clear();
        loading = false; pick.disabled = false; pick.value = ""; folderPick.value = "";
        pendingTreePaths.clear();
        asked = null;
        sources.clear();
    }
    function stft() {
        return appState.spectrogramSettings.auto ? {} : { stftOptions: appState.spectrogramSettings.stft };
    }
    const analysisClient = new class extends AnalysisClient {
        protected async request<K extends BackendCommand>(command: K, payload: BackendPayload<K>, requestId?: string, cancellation?: AnalysisCancellationSignal): Promise<BackendResult<K>> {
            return audioWorker.request({ ...payload, cmd: command }, undefined, requestId, cancellation);
        }
        /**
         * A condition's recordings need be no tracks: each of those is read for its own peak only, so that a condition of
         * any size never holds more than one extra file in Pyodide (as a scan). The largest of the answers is the answer.
         */
        override async requestRegionPeak(...[given, contexts, requestId]: Parameters<AnalysisClient['requestRegionPeak']>): ReturnType<AnalysisClient['requestRegionPeak']> {
            const tracks = given.filter(source => sources.get(source.filePath)), peaks: number[] = [];
            if (tracks.length || !given.length) peaks.push((await super.requestRegionPeak(tracks, contexts, requestId)).peak);
            for (const source of given.filter(one => !tracks.includes(one))) {
                const listed = folder.get(source.filePath);
                if (!listed) throw new Error(strings.entrySourceGone);
                const tooLarge = inputTooLarge(listed, limit, strings);
                if (tooLarge) throw new Error(tooLarge);
                peaks.push(await exclusive(async () => {
                    // (It may have become a track while this waited its turn.)
                    if (sources.get(source.filePath)) return (await super.requestRegionPeak([source], contexts, requestId)).peak;
                    if (folder.get(source.filePath) !== listed) throw new Error(strings.entrySourceGone);
                    const loaded = await loadPassing(source.filePath, listed);
                    try { return (await super.requestRegionPeak([{ ...source, filePath: loaded }], contexts, requestId)).peak; }
                    finally { await letGo(loaded); }
                }));
            }
            return { peak: Math.max(...peaks) };
        }
        /** A tile is listened to through the frame's height without being a track (R13): its recording is read for the clip only. */
        override async requestBandAudio(...[request, requestId]: Parameters<AnalysisClient['requestBandAudio']>): ReturnType<AnalysisClient['requestBandAudio']> {
            const listed = sources.get(request.filePath) ? undefined : folder.get(request.filePath);
            if (!listed) return super.requestBandAudio(request, requestId);
            const tooLarge = inputTooLarge(listed, limit, strings);
            if (tooLarge) throw new Error(tooLarge);
            const { sourceVersion: _version, ...ask } = request;
            return exclusive(async () => {
                // (It may have become a track while this waited its turn: the track is what is heard.)
                if (sources.get(request.filePath)) return super.requestBandAudio(ask, requestId);
                if (folder.get(request.filePath) !== listed) throw new Error(strings.entrySourceGone);
                const loaded = await loadPassing(request.filePath, listed);
                try { return await super.requestBandAudio({ ...ask, filePath: loaded }, requestId); }
                finally { await letGo(loaded); }
            });
        }
    }({
        current: filePath => ({ calibrationProfile: calibration.profile(filePath), analysisRevision: calibration.analysisRevision(filePath) }),
        discardStale: async (filePath, error, attempted) => attempted.calibrationProfile !== undefined
            && calibration.discardStale(filePath, error, attempted.calibrationProfile),
        analysed: (filePath, applied, sourceContentId) => calibration.contentRead(filePath, applied.calibrationProfile, sourceContentId),
    });
    function resultWithSource(result: AnalysisResult, sourceId: string, name: string, url: string): ComparisonTrackState {
        // A source is reported by its unique path under /sources, so the notebook can read it from there.
        return { ...result, fileName: name, audioSource: hasPlayableAudio(name) ? url : '', reportSourcePath: sourceId };
    }
    async function releaseSource(path: string): Promise<void> {
        const source = sources.get(path);
        if (!source) return;
        sources.delete(path);
        if (!sources.size && !loading) {
            if (folder.has(path)) snapshot();
            dispose(); emit({ type: 'reanalyze-end' });
            announce(strings.browserRemoved); return;
        }
        const myGeneration = sourceGeneration.current;
        // Sent before the tracks' news: a tile refused over the memory budget asks again on that news, and the Worker
        // (one command at a time, in order) must judge it with this track's memory already let go (#993).
        const unloading = audioWorker.request({ cmd: 'unload', filePath: path });
        if (folder.has(path)) snapshot();
        try { await unloading; }
        catch (error) { if (sourceGeneration.isCurrent(myGeneration)) { dispose(); snapshot(); emit({ type: 'reanalyze-end' }); announce(failedWith(strings.browserRemoveFailed, error), 'failed'); } }
    }
    async function fetchJson(url: string): Promise<unknown> {
        const response = await fetch(url);
        if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
        return response.json();
    }
    const downloads = createStaticDownloads({ document, URL, setTimeout });
    // Browser host: owned sources, Worker transport, localStorage and downloads behind the shared session contract.
    const ports: ComparisonSessionPorts = {
        strings,
        scope(message: PanelMessage): SessionScope {
            // A tile's picture and its sound are of the listed file, not of a track: only a list cleared makes the reply
            // stale (taking every track off ends the tracks' generation, and the tile view would wait for it forever).
            if (message.type === 'tile' || (message.type === 'request-band-audio' && !sources.get(message.filePath))) {
                const myList = listGeneration;
                const isListed = (): boolean => myList === listGeneration;
                return { isCurrent: isListed, canPublish: isListed };
            }
            // A filter's curve is of its settings alone: no recording taken off makes it stale.
            if (message.type === 'request-filter-response') return { isCurrent: () => true, canPublish: () => true };
            const myGeneration = sourceGeneration.current;
            const myReanalysis = message.type === 'request-reanalyze' ? reanalysisGeneration.advance() : undefined;
            const owner = 'filePath' in message ? sources.get(message.filePath) : undefined;
            const isCurrent = (): boolean => sourceGeneration.isCurrent(myGeneration)
                && (owner === undefined || sources.owns(owner.path, owner))
                && (myReanalysis === undefined || reanalysisGeneration.isCurrent(myReanalysis));
            return { isCurrent, canPublish: (filePath, revision) => isCurrent() && (!sources.get(filePath) || shownRevision(filePath) === (revision ?? 0)) };
        },
        publish: emit,
        saveSettings(settings): void {
            appState.spectrogramSettings = settings;
            void saveSpectrogramSettings(settingsContext, settings);
        },
        stftOptions: () => stft().stftOptions,
        client: analysisClient,
        lazyContext(filePath) {
            if (!sources.get(filePath)) throw new Error('Source is no longer selected; choose the file again.');
            const shown = analyses.get(filePath);
            return { calibrationProfile: shown?.calibrationProfile, analysisRevision: shownRevision(filePath) };
        },
        listed: filePath => folder.has(filePath),
        lazyFailed: (_request, reason) => announce(reason, 'failed'),
        releaseTrackDetail(filePath): PromiseLike<unknown> | void {
            if (audioWorker.running && sources.get(filePath)) return analysisClient.releaseTrackDetail(filePath);
        },
        activeFilePaths: () => sources.snapshot(source => source.path),
        async reanalyze(stftOptions, scope) {
            await runAnalysisBatch(Array.from(sources.values()), {
                isCurrent: () => scope.isCurrent(),
                isSelected: source => sources.owns(source.path, source),
                analyze: source => analysisClient.analyze(source.path, stftOptions ? { stftOptions } : {}),
                commit: commitAnalysis,
            });
            return analysesOpen();
        },
        async wavExport(message, scope) {
            const selected = message.filePaths.map(path => sources.get(path)).filter((source): source is Source => !!source);
            if (!selected.length) return undefined;
            const isSelected = (path: string): boolean => sources.get(path) === selected.find(source => source.path === path);
            const recordings = selected.flatMap(({ path, name }) => {
                const shown = analyses.get(path);
                return shown ? [{ filePath: path, fileName: name, sampleRate: shown.sampleRateHz, durationSeconds: shown.durationSeconds }] : [];
            });
            const toFile = recordings.length === selected.length ? await wavFileExport(message, recordings, {
                window, strings, isSelected, announce,
                isCurrent: () => scope.isCurrent(), hold: () => audioWorker.hold(),
                part: (owner, region) => audioWorker.request({ cmd: 'export-part', owner, region }),
                end: owner => { if (audioWorker.running) audioWorker.request({ cmd: 'export-end', owner }).catch(() => undefined); },
            }) : undefined;
            if (toFile !== undefined) return toFile ?? undefined;
            // Where the button did not say the limit (a page in another site's frame may not ask for a file), it is said now.
            if (writesToFiles(window)) announce(fillTemplate(strings.browserExportDownload, { mib: exportMib }));
            const regions = downloads.wavRegions({ maxEntries: limit.maxSources, maxBytes: limit.maxExportBytes });
            return {
                sources: selected.map(source => ({ filePath: source.path, fileName: source.name })),
                sink: {
                    isCurrent: () => scope.isCurrent(),
                    isSelected: item => isSelected(item.filePath),
                    prepare: async commands => { await audioWorker.request({ cmd: 'export-plan', commands }); },
                    exportWavLoop: (filePath, start, end) => analysisClient.exportWavLoop(filePath, start, end),
                    write: async (_source, name, result) => {
                        if (result.wavBase64 === undefined) throw new Error('export-wav-loop answered without its sound');
                        regions.add(name, result.wavBase64);
                    },
                },
                complete(): void {
                    if (regions.complete()) announce(strings.browserExported);
                },
            };
        },
        pickReportFormat() {
            return choose<'markdown' | 'notebook'>(document, window, strings.reportFormatPlaceholder, [['markdown', strings.reportFormatMarkdown], ['notebook', strings.reportFormatNotebook]]);
        },
        async saveReport(artifact) {
            downloads.text(artifact.content, artifact.name, artifact.type);
            announce(strings.reportExportedPrefix + artifact.name);
        },
        async saveRecipe(file) {
            downloads.text(file.content, file.name, file.type);
            announce(strings.recipeSavedPrefix + file.name);
        },
        selectTarget(targetKind): void {
            if (targetKind === 'directory') pickFolder();
            // A disabled input ignores click(), so say why nothing opens.
            else if (pick.disabled) announce(strings.browserPreparing);
            else pick.click();
        },
        async selection(message): Promise<void> {
            const tree = folder;
            // Clearing every check cancels in-flight loads and frees the Worker's audio memory at once; the panel's Clear also empties the list.
            if (!message.filePaths.length) {
                selectionRequests++;
                dispose();
                if (message.clearAll) { listGeneration++; summary.end(); folder.clear(); findings.opened(null); forgetTileUrls(); emitListing(); }
                snapshot(); emit({ type: 'reanalyze-end' }); announce(strings.browserCleared);
                return;
            }
            if (!tree.size) return;
            const myGeneration = sourceGeneration.current;
            const myRequest = ++selectionRequests;
            const wanted = new Set(message.filePaths.filter(path => tree.has(path))), { passing } = message;
            look = passing;
            // The one shown for a look gives its place to a track asked for.
            const shown = looking();
            if (shown !== undefined && wanted.size > limit.maxSources) wanted.delete(shown);
            asked = wanted;
            const isLatest = (): boolean => myRequest === selectionRequests;
            enqueueBatch(async () => {
                if (!sourceGeneration.isCurrent(myGeneration) || !isLatest()) return;
                let removed = false;
                for (const path of tree.keys()) {
                    if (wanted.has(path) || !sources.get(path)) continue;
                    sources.delete(path);
                    removed = true;
                    try { await audioWorker.request({ cmd: 'unload', filePath: path }); }
                    catch (error) {
                        if (!sourceGeneration.isCurrent(myGeneration)) return;
                        dispose(); snapshot(); announce(failedWith(strings.browserRemoveFailed, error), 'failed');
                        return;
                    }
                }
                if (!sourceGeneration.isCurrent(myGeneration)) return;
                const added = Array.from(wanted).filter(path => !sources.get(path));
                pendingTreePaths.clear();
                added.forEach(path => pendingTreePaths.add(path));
                if (isLatest()) asked = null;
                if (!added.length) {
                    // A load this selection superseded said nothing at its end, and the last message names the tracks
                    // before this change: say the tracks now, so the footer never stays at "Preparing…" or an old count.
                    const stale = loading || removed;
                    loading = false; pick.disabled = false;
                    snapshot();
                    if (stale) announce(strings.announceAnalysisDone.replace('{count}', String(sources.size)));
                    return;
                }
                loading = true; pick.disabled = true;
                announce(strings.browserPreparing);
                await loadBatch(added.flatMap(path => {
                    const file = tree.get(path);
                    return file ? [{ file, sourceId: path.slice('/sources/'.length) }] : [];
                }), isLatest);
            });
        },
        // The folder table's tile view (#993): pictures in memory only; no making of the rest (no `tileBuild`).
        tile: tileEntryFile,
        summary: message => summary.handle(message),
        tileAudio,
        showInformation: message => announce(message),
        showError: message => announce(message, 'failed'),
        unsupported: reportUnavailable,
        // A browser cannot write a folder, so the report folder arrives as one zip named after it.
        async saveReportFolder(folder, files) {
            downloads.folder(folder, files);
            announce(strings.reportSaved + folder + '.zip');
            return folder + '.zip';
        },
        findings: findings.ports,
        async configureCalibration({ filePath }) {
            const shown = analyses.get(filePath);
            if (shown && !shown.error) await calibration.configureTrack(shown);
        },
        calibrateAll: filePaths => calibrateAll(filePaths.filter(path => folder.has(path)), {
            strings, ui: calibrationDialogs, store: calibration, survey: surveyListed,
            // A File stands for the file as it was listed: one written since can no longer be read.
            stat: async path => {
                const file = folder.get(path);
                if (!file) throw new Error(strings.entrySourceGone);
                await readBytes(file.slice(0, 1), strings.browserFileChanged);
                return { version: folderKeys.identity(path) ?? '', mtimeMs: file.lastModified };
            },
        }),
        entry: {
            calibrated: path => calibration.applied(path),
            scan: (path, stage, region, recipe, reference, offsetSeconds) => scanEntryFile(path, stage, region, recipe, reference, offsetSeconds),
            // In turn with the scans: the values they kept are in the Worker that ran them.
            // The figure service, in turn with the scans in the one Worker (which cannot cancel: a superseded draw runs out).
            figure: (command, payload) => exclusive(() => analysisClient.figure(command, payload), 'first'),
            recipe: loadEntryRecipe,
            // The picked folder's CSV/TSV files are listed beside its recordings; the browser cannot reach the folder above.
            readFile: async path => {
                const file = folder.get(path);
                if (!file) throw new Error(strings.entrySourceGone);
                return new Uint8Array(await readBytes(file, strings.browserFileChanged));
            },
            // Only the header: a slice of the file, so a folder of long recordings is read in a moment.
            readHead: async (path, length) => {
                const file = folder.get(path) ?? sources.get(path)?.file;
                if (!file) throw new Error(strings.entrySourceGone);
                return { bytes: new Uint8Array(await readBytes(file.slice(0, length), strings.browserFileChanged)), size: file.size };
            },
            // A folder's session and CSV in IndexedDB (they outgrow localStorage); the rest as before.
            read: async key => (folderKeys.isFolderKey(key) ? folderKeys.read(key) : readSaved(key)),
            write: async (key, value) => (folderKeys.isFolderKey(key) ? folderKeys.write(key, value) : save(key, value)),
        },
    };
    /** Something is opened: a link's name that no sample has is over, and the samples have their heading again. */
    let sampleFound = (): void => {};
    // A link may name a sample set (#1490): once the page can show it, it opens as its button does, and no sound starts.
    ports.panelReady = async () => {
        const linked = linkedSample(window.location?.search ?? '');
        if (!linked) return;
        if ('set' in linked) { host.openSamples?.(linked.set); return; }
        // Said where the samples to choose from are, and on the status line for screen readers.
        const notFound = fillTemplate(strings.browserSampleNotFound, { name: linked.unknown });
        const heading = document.getElementById('sample-sets-heading');
        if (heading) {
            heading.textContent = notFound;
            heading.style.color = 'var(--text)';
            sampleFound = () => { heading.textContent = strings.samplesChoose; heading.style.color = ''; };
        }
        announce(notFound, 'failed');
    };
    const controller = new ComparisonSessionController(ports);
    const host: WebviewHostApi = {
        downloadFile: (content, name, mimeType): void => { downloads.text(content, name, mimeType); },
        releaseSource: (path): void => { void releaseSource(path); },
        onMessage: (listener): (() => void) => { inboundListeners.add(listener); return () => { inboundListeners.delete(listener); }; },
        postMessage: (message: unknown): void => { void controller.dispatch(message); },
        getState: () => persisted,
        setState: (state): void => {
            // Only the fields the runtime keeps are written: a key of an older page (a folder path) is not.
            persisted = sanitizePersistedState(state);
            const { entryCsv, ...view } = persisted;
            save(VIEW_STATE_KEY, view);
            if (entryCsv?.name !== savedCsv?.name || entryCsv?.text !== savedCsv?.text) { savedCsv = entryCsv; save(CSV_STATE_KEY, entryCsv ?? null); }
        },
        emptyMessage: strings.browserEmptyPrompt,
        selectionPanel: true,
        // A visitor with no audio at hand can still try the flow: the chosen sample set opens like a picked folder (the
        // inspection set with its scores as the attribute CSV), and its first recordings start as tracks.
        openSamples: (id: string): void => {
            const set = SAMPLE_SETS.find(each => each.id === id && each.browser);
            if (!set) return;
            announce(strings.browserPreparing);
            // The set still being read, pressed again; another one takes its place.
            if (loading && sampleSet === set && selectionRequests <= sampleRequest + 1) return;
            sampleSet = set; sampleRequest = selectionRequests;
            // Building a set takes a moment: the status line says so first. Of several presses, the last one's opens.
            setTimeout(() => { if (sampleSet === set) openSampleFolder(set); }, 0);
        },
        // The bar and the rules of a take are shared with VS Code (recordingSession.ts); only the microphone is the browser's.
        // (Read once the page starts, after the microphone below is made.)
        get recording() {
            return { port: microphone, announce, readSaved, save, busy: () => (loading ? strings.browserPreparing : undefined) };
        },
    };
    browserWindow.__AWA_HOST__ = host;
    const superseded = new Error('Superseded by a newer tree selection');
    /**
     * Loads and analyzes files as new tracks, keeping the tracks already loaded when one file fails.
     * A newer tree selection stops the batch before its next file and settles the shared loading state itself.
     */
    /** `lead`: said before the batch's own outcome on the status line (a recording's name and that it was downloaded). */
    async function loadBatch(files: SourceToLoad[], isLatest: () => boolean, lead = ''): Promise<void> {
        const myGeneration = sourceGeneration.current;
        const failures = new LoadFailures();
        await runAnalysisBatch(files, {
            isCurrent: () => sourceGeneration.isCurrent(myGeneration),
            analyze: async ({ file, sourceId }) => {
                if (!isLatest()) throw superseded;
                let loadedPath: string | undefined;
                try {
                    const refused = inputTooLarge(file, limit, strings), over = looking();
                    if (refused) throw new Error(refused);
                    if (over !== undefined && sessionFull(sources.size, limit, strings)) {
                        sources.delete(over);
                        await audioWorker.request({ cmd: 'unload', filePath: over });
                    }
                    const full = sessionFull(sources.size, limit, strings);
                    if (full) throw new NoTrackLeft(full);
                    const loaded = await audioWorker.load(sourceId, file);
                    if (!sourceGeneration.isCurrent(myGeneration)) throw new Error('Analysis cancelled');
                    loadedPath = loaded.filePath;
                    const result = await analysisClient.analyze(loadedPath, stft());
                    return { path: loadedPath, sourceId, result };
                } catch (error) {
                    if (sourceGeneration.isCurrent(myGeneration) && loadedPath) {
                        try { await audioWorker.request({ cmd: 'unload', filePath: loadedPath }); }
                        catch (releaseError) {
                            if (sourceGeneration.isCurrent(myGeneration)) { dispose(); snapshot(); announce(String(releaseError), 'failed'); }
                            throw releaseError;
                        }
                    }
                    throw error;
                }
            },
            commit: ({ file }, loaded) => {
                pendingTreePaths.delete(loaded.path);
                const url = URL.createObjectURL(file);
                const source = { path: loaded.path, sourceId: loaded.sourceId, name: file.name, url, inputBytes: file.size, file };
                sources.set(loaded.path, source);
                commitAnalysis(source, loaded.result);
                snapshot();
            },
            failed: ({ file, sourceId }, error) => {
                if (error === superseded) return false;
                pendingTreePaths.delete(`/sources/${sourceId}`);
                failures.add(file.name, error, `/sources/${sourceId}`);
                return true;
            },
        });
        if (!sourceGeneration.isCurrent(myGeneration) || !isLatest()) return;
        pendingTreePaths.clear();
        loading = false; pick.disabled = false; pick.value = '';
        if (!sources.size) dispose();
        snapshot();
        const last = files.at(-1);
        const lastTitle = last ? recordingTitles(Array.from(folder.keys())).get(`/sources/${last.sourceId}`) ?? last.file.name : '';
        // (The line under the top row says what was left out, and stays: the status line need not show it as well.)
        emit(failures.leftOut(strings, files.length));
        announce(lead + failures.announcement(strings, lastTitle, sources.size), lead ? 'said' : 'quiet');
    }
    /** Adds individually opened files to the list beside what is already listed and loads them as checked tracks. */
    function openFiles(files: File[], lead = ''): void {
        if (loading) return;
        const readable = files.filter(file => isRecordingFile(file.name));
        if (!readable.length) { announce(strings.browserDropNoWav, 'failed'); return; }
        // Picking an unchecked top-level file again checks its entry; a file from an opened folder, or one already loaded, gets its own top-level entry.
        const added = listOpenedFiles(folder, readable, path => !sources.get(path) && !pendingTreePaths.has(path));
        const myRequest = ++selectionRequests;
        asked = null;
        // (Opened by hand, it is a track.)
        if (added.some(({ sourceId }) => `/sources/${sourceId}` === look)) look = undefined;
        emitListing();
        added.forEach(({ sourceId }) => pendingTreePaths.add(`/sources/${sourceId}`));
        snapshot();
        loading = true; pick.disabled = true;
        announce(strings.browserPreparing);
        enqueueBatch(() => loadBatch(added, () => myRequest === selectionRequests, lead));
    }
    pick.onchange = (): void => { openFiles(Array.from(pick.files || [])); };
    /**
     * A finished recording is downloaded at once (a browser keeps no file otherwise), then added like an opened file.
     * Settles once its load is over, so the next take's budget counts it.
     */
    function addRecording({ file, seconds, limitReached }: { file: File; seconds: number; limitReached: boolean }): Promise<void> {
        void file.arrayBuffer().then(buffer => downloads.bytes(new Uint8Array(buffer), file.name, 'audio/wav'));
        const lead = (limitReached ? strings.recordingLimitReached : '')
            + strings.recordingAdded.replace('{name}', file.name).replace('{time}', clockText(seconds)) + ' ';
        // A load that started while the recording ran (a drop) finishes first: the recording joins after it.
        return new Promise(resolve => {
            const loaded = (): void => { if (loading) setTimeout(loaded, 200); else resolve(); };
            const add = (): void => { if (loading) setTimeout(add, 200); else { openFiles([file], lead); loaded(); } };
            add();
        });
    }
    const microphone = createBrowserCapture({
        window, document, strings,
        budget: async () => {
            // A take needs a source left.
            const refused = sessionFull(sources.size - (looking() === undefined ? 0 : 1), limit, strings);
            return { maxBytes: limit.maxRecordingBytes, maxSampleRateHz: limit.maxSampleRateHz, refused };
        },
        deliver: addRecording,
        // The strip under the bar (#874): the page keeps the take; the Worker's wandas makes each picture's answers.
        live: ({ owner, startFrame, rate, channels, samples }) => audioWorker.request(
            { cmd: 'live', owner, startFrame, rate, channels }, samples.buffer.slice(samples.byteOffset, samples.byteOffset + samples.byteLength) as ArrayBuffer),
        endLive: owner => { void audioWorker.request({ cmd: 'live-end', owner }).catch(() => undefined); },
    });
    const dropTarget = document.createElement('div');
    dropTarget.setAttribute('data-drop-target', '');
    dropTarget.style.cssText = 'display:none;position:fixed;inset:0;border:3px dashed #3b82f6;pointer-events:none;z-index:2147483647';
    bar.append(dropTarget);
    // Track reordering also drags inside the page, so only drags that carry OS files open sources.
    const carriedFiles = (event: DragEvent): DataTransfer | undefined => (
        Array.from(event.dataTransfer?.types ?? []).includes('Files') ? event.dataTransfer ?? undefined : undefined);
    const showDropTarget = (active: boolean): void => { dropTarget.style.display = active ? 'block' : 'none'; };
    /** Drag events inside the recipe chart frame do not reach the top window, so the frame gets the same listeners. */
    function acceptDrops(target: Window): void {
        target.addEventListener('dragover', event => {
            const transfer = carriedFiles(event);
            if (!transfer) return;
            event.preventDefault();
            transfer.dropEffect = loading ? 'none' : 'copy';
            showDropTarget(!loading);
        });
        target.addEventListener('dragleave', event => { if (!event.relatedTarget) showDropTarget(false); });
        target.addEventListener('drop', event => {
            const transfer = carriedFiles(event);
            if (!transfer) return;
            event.preventDefault();
            showDropTarget(false);
            // The transfer is emptied once the handler returns, so folder entries and files are taken out first.
            const folders = Array.from(transfer.items ?? []).map(item => item.webkitGetAsEntry?.())
                .filter((entry): entry is FileSystemDirectoryEntry => !!entry?.isDirectory);
            const files = Array.from(transfer.files).filter(file => !folders.some(entry => entry.name === file.name));
            if (!folders.length) { openFiles(files); return; }
            const myList = listGeneration;
            void (async () => {
                try {
                    for (const entry of folders) {
                        const found: FoundFile[] = [], unreadable: string[] = [];
                        await collectDroppedSourceFiles(entry, entry.name, found, unreadable);
                        if (myList !== listGeneration) return;
                        openFolderFiles(entry.name, found.sort(byPath), undefined, unreadable);
                    }
                    if (files.length) openFiles(files);
                } catch (error) { announce(failedWith(strings.browserFolderReadFailed, error), 'failed'); }
            })();
        });
    }
    acceptDrops(window);
    function emitListing(entry = false, csv?: { name: string; text: string }): void {
        sampleFound();
        const paths = Array.from(folder.keys());
        emit({ type: 'directory-selection', ...listingRoot(paths), filePaths: paths, ...(entry ? { entry } : {}), ...(csv ? { csv } : {}) });
    }
    /** Adds an opened folder to the list beside what is already listed; its files stay unchecked until picked in the tree. `csv`: its attribute CSV; `unreadable`: what of it could not be read. */
    function openFolderFiles(rootName: string, found: FoundFile[], csv?: { name: string; text: string }, unreadable: string[] = []): void {
        const announceOpened = (text: string): void => announce(unreadable.length ? `${text} | ${leftOutText(strings, rootName, unreadable.map(path => path.slice(rootName.length + 1)))}` : text, unreadable.length ? 'failed' : 'said');
        const files = found.filter(({ file }) => file.name !== FINDINGS_NAME), noticed = found.find(({ path }) => path === `${rootName}/${FINDINGS_NAME}`)?.file;
        if (!files.length) { announceOpened(strings.selectionNoSupported); return; }
        // Opening a listed folder again keeps its entries; a different folder with a taken name gets a suffix.
        const { root, added } = listOpenedFolder(folder, rootName, files);
        const others = findings.opened(noticed ?? null, root);
        if (!added) {
            // Already listed: a folder that brings its CSV (a sample set opened again) gets it back, as another folder may have replaced it.
            if (csv || others) emitListing(true, csv);
            announceOpened(strings.browserFolderOpened.replace('{count}', String(files.length)));
            return;
        }
        // An opened folder starts on the entry table.
        emitListing(true, csv);
        snapshot();
        announceOpened(strings.browserFolderOpened.replace('{count}', String(files.length)));
    }
    /**
     * Sample set `set`, listed as a folder named after it with its CSV attached; then the page shows its first
     * recordings as tracks and what the set shows as it opens (sampleOpening.ts), this once.
     */
    function openSampleFolder(set: SampleSet): void {
        const root = `${strings.sampleFolderName}-${set.id}`;
        const files = set.files();
        const csv = files.find(sample => sample.path.endsWith('.csv'));
        // One fixed time for every sample file: a set opened again is the same folder (staticSources sameFile), not a copy.
        const found = files.filter(sample => sample !== csv)
            .map(sample => ({ path: `${root}/${sample.path}`, file: new File([sample.bytes as BlobPart], sample.path.split('/').pop() ?? sample.path, { type: 'audio/wav', lastModified: SAMPLE_FILE_TIME }) }));
        openFolderFiles(root, found, csv && { name: csv.path.split('/').pop() ?? csv.path, text: new TextDecoder().decode(csv.bytes) });
        const opening = sampleOpeningMessage(set, path => `/sources/${root}/${path}`);
        emit({ ...opening, tracks: opening.tracks.filter(path => folder.has(path)) });
    }
    /**
     * Chromium's folder input asks to "upload" the files although they never leave the page, so the
     * File System Access picker, which asks to view them instead, is preferred where it exists.
     */
    function pickFolder(): void {
        const showDirectoryPicker = 'showDirectoryPicker' in window ? window.showDirectoryPicker as ShowDirectoryPicker : undefined;
        if (!showDirectoryPicker) { folderPick.click(); return; }
        void (async () => {
            const files: FoundFile[] = [], unreadable: string[] = [];
            try {
                const root = await showDirectoryPicker.call(window, { mode: 'read' });
                const myList = listGeneration;
                await collectSourceFiles(root, root.name, files, unreadable);
                if (myList !== listGeneration) return;
                openFolderFiles(root.name, files.sort(byPath), undefined, unreadable);
            } catch (error) {
                if ((error as { name?: unknown } | null)?.name !== 'AbortError') announce(failedWith(strings.browserFolderReadFailed, error), 'failed');
            }
        })();
    }
    // (In their paths' order, as from the other two ways to open a folder: the browser gives the disk's own.)
    folderPick.onchange = (): void => {
        const files = Array.from(folderPick.files || []).filter(file => (isRecordingFile(file.name) || file.name === FINDINGS_NAME) && file.webkitRelativePath);
        folderPick.value = '';
        openFolderFiles(files[0]?.webkitRelativePath.split('/')[0] ?? '', files.map(file => ({ path: file.webkitRelativePath, file })).sort(byPath));
    };
    // Pyodide boots when its Worker starts, so starting it with the page keeps that wait off the first file load.
    audioWorker.start();
    // Leaving the page always stops Python, so a back-forward cached page does not keep the runtime resident.
    window.addEventListener('pagehide', () => { trendShown = false; summary.end(); audioWorker.reset(new Error('Analysis cancelled')); dispose(); });
    return host;
}
