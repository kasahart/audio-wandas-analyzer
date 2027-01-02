import type { UiStrings } from '../i18n/strings';
import { isCalibrationProfile } from '../analysis/calibrationModel';
import { BACKEND_PROTOCOL_SCHEMA } from './generated/backendProtocolSchema';
import type {
    AnalyzePayload,
    BackendErrorPayload,
    BackendHeartbeatNotification,
    BackendReadyNotification,
    BackendDroppedNotification,
    BackendStartedNotification,
    BuildRecipePayload,
    BuildRecipeResult,
    CursorAnswersPayload,
    CursorAnswersResult,
    TrackAnswersPayload,
    TrackAnswersResult,
    TileAnswersPayload,
    TileAnswersResult,
    TileBuildPayload,
    TileBuildStatus,
    TilePlanPayload,
    TilePlanResult,
    ExportWavLoopPayload,
    ExportWavLoopResult,
    BandAudioPayload,
    BandAudioResult,
    FigureCountPayload,
    FigureCountResult,
    FigureNearestPayload,
    FigureNearestResult,
    FigureDrawPayload,
    FigureDrawResult,
    FigureExportPayload,
    FigureExportResult,
    FigureReadPayload,
    FigureReadResult,
    FigureReleasePayload,
    FigureReleaseResult,
    PairAnswersPayload,
    PairAnswersResult,
    CalibrationSurveyPayload,
    CalibrationSurveyResult,
    RecordInputsPayload,
    RecordInputsResult,
    RecordStartPayload,
    RecordStartResult,
    RecordStatusPayload,
    RecordStatusResult,
    RecordStopPayload,
    RecordStopResult,
    RecordCancelPayload,
    RecordCancelResult,
    RecordLivePayload,
    RecordLiveResult,
    SummaryPlanPayload,
    SummaryPlanResult,
    SummaryRowsPayload,
    SummaryRowsResult,
    SummaryStartPayload,
    SummaryStatusPayload,
    SummaryStatusResult,
    SummaryStopPayload,
    SummaryTrendResult,
    RegionPeakPayload,
    RegionPeakResult,
    FilterResponsePayload,
    FilterResponseResult,
    ReleaseTrackDetailPayload,
    ScanPayload,
    ScanResult,
    StageView,
} from './generated/backendProtocolSchema';
import { schemaViolation } from './schemaValidation';
import type {
    AnalysisResult,
    CalibrationProfile,
} from '../analysis/analysisTypes';

export type {
    AnalyzePayload,
    BackendErrorPayload,
    BackendHeartbeatNotification,
    BackendReadyNotification,
    BackendDroppedNotification,
    BackendStartedNotification,
    BuildRecipePayload,
    BuildRecipeResult,
    CursorAnswersPayload,
    CursorAnswersResult,
    TrackAnswersPayload,
    TrackAnswersResult,
    TileAnswersPayload,
    TileAnswersResult,
    ExportWavLoopPayload,
    ExportWavLoopResult,
    BandAudioPayload,
    BandAudioResult,
    PairAnswersPayload,
    PairAnswersResult,
    RegionPeakPayload,
    RegionPeakResult,
    FilterResponsePayload,
    FilterResponseResult,
    ReleaseTrackDetailPayload,
    ScanPayload,
    ScanResult,
    StageView,
};

export interface CalibrationRequestContext {
    calibrationProfile?: CalibrationProfile;
    analysisRevision?: number;
}

export type ReleaseTrackDetailResult = Record<never, never>;

export interface BackendCommandMap {
    analyze: { payload: AnalyzePayload; result: AnalysisResult };
    'release-track-detail': { payload: ReleaseTrackDetailPayload; result: ReleaseTrackDetailResult };
    // The Tracks screen's two bottom figures' answers, kept by key for the figure service (python-backend/services/tracks_answers.py).
    // The reply names each kept line's key and sends no value.
    'cursor-answers': { payload: CursorAnswersPayload; result: CursorAnswersResult };
    'pair-answers': { payload: PairAnswersPayload; result: PairAnswersResult };
    // A Tracks row's answers (each channel's samples and STFT levels), kept by key the same way.
    'track-answers': { payload: TrackAnswersPayload; result: TrackAnswersResult };
    // A recording's tile picture (one channel's STFT levels, thinned once), kept by key; the recording need not be a
    // track (python-backend/services/tile_answers.py).
    'tile-answers': { payload: TileAnswersPayload; result: TileAnswersResult };
    'region-peak': { payload: RegionPeakPayload; result: RegionPeakResult };
    'filter-response': { payload: FilterResponsePayload; result: FilterResponseResult };
    'export-wav-loop': { payload: ExportWavLoopPayload; result: ExportWavLoopResult };
    // A stretch of a recording through one frequency band, to listen to (AnalysisService.band_audio).
    'band-audio': { payload: BandAudioPayload; result: BandAudioResult };
    'build-recipe': { payload: BuildRecipePayload; result: BuildRecipeResult };
    scan: { payload: ScanPayload; result: ScanResult };
    // The figure service (python-backend/figures/; docs/figure-design.md 第 5, 6 節): every Figure
    // of the webview asks it (src/webview/answers/figureRequests.ts).
    'figure-draw': { payload: FigureDrawPayload; result: FigureDrawResult };
    'figure-read': { payload: FigureReadPayload; result: FigureReadResult };
    'figure-export': { payload: FigureExportPayload; result: FigureExportResult };
    'figure-release': { payload: FigureReleasePayload; result: FigureReleaseResult };
    'figure-count': { payload: FigureCountPayload; result: FigureCountResult };
    'figure-nearest': { payload: FigureNearestPayload; result: FigureNearestResult };
    // One file's content id and its channels' factor ranges, for the folder table's Calibrate all (VS Code only;
    // python-backend/services/calibration_survey.py).
    'calibration-survey': { payload: CalibrationSurveyPayload; result: CalibrationSurveyResult };
    // Recording in the VS Code version (python-backend/services/recorder.py); the browser version records in the page.
    'record-inputs': { payload: RecordInputsPayload; result: RecordInputsResult };
    'record-start': { payload: RecordStartPayload; result: RecordStartResult };
    'record-status': { payload: RecordStatusPayload; result: RecordStatusResult };
    'record-stop': { payload: RecordStopPayload; result: RecordStopResult };
    'record-cancel': { payload: RecordCancelPayload; result: RecordCancelResult };
    'record-live': { payload: RecordLivePayload; result: RecordLiveResult };
    // The rest of a folder's tile pictures (python-backend/services/tile_builds.py): counted, then made on the
    // backend's own thread while the host asks for the count so far.
    'tile-plan': { payload: TilePlanPayload; result: TilePlanResult };
    'tile-start': { payload: TilePlanPayload; result: TileBuildStatus };
    'tile-status': { payload: TileBuildPayload; result: TileBuildStatus };
    'tile-stop': { payload: TileBuildPayload; result: TileBuildStatus };
    // The summary table of whole-recording answers (python-backend/services/summary_builds.py): counted, then
    // computed on the backend's own thread while the host asks for the count so far.
    'summary-plan': { payload: SummaryPlanPayload; result: SummaryPlanResult };
    'summary-start': { payload: SummaryStartPayload; result: SummaryStatusResult };
    'summary-status': { payload: SummaryStatusPayload; result: SummaryStatusResult };
    'summary-stop': { payload: SummaryStopPayload; result: SummaryStatusResult };
    // The table read as levels, each row in the calibration the host stores for its recording.
    'summary-rows': { payload: SummaryRowsPayload; result: SummaryRowsResult };
    // The table as lines over time, kept by key for a figure.
    'summary-trend': { payload: SummaryRowsPayload; result: SummaryTrendResult };
}

export const BACKEND_COMMANDS = [
    'analyze',
    'release-track-detail',
    'cursor-answers',
    'track-answers',
    'tile-answers',
    'pair-answers',
    'region-peak',
    'filter-response',
    'export-wav-loop',
    'band-audio',
    'build-recipe',
    'scan',
    'figure-draw',
    'figure-read',
    'figure-export',
    'figure-release',
    'figure-count',
    'figure-nearest',
    'calibration-survey',
    'record-inputs',
    'record-start',
    'record-status',
    'record-stop',
    'record-cancel',
    'record-live',
    'tile-plan',
    'tile-start',
    'tile-status',
    'tile-stop',
    'summary-plan',
    'summary-start',
    'summary-status',
    'summary-stop',
    'summary-rows',
    'summary-trend',
] as const satisfies ReadonlyArray<keyof BackendCommandMap>;

export type BackendCommand = typeof BACKEND_COMMANDS[number];
/** The recording steps (VS Code only: the browser version records in the page). */
export type RecordCommand = Extract<BackendCommand, `record-${string}`>;
export type SummaryCommand = Extract<BackendCommand, `summary-${string}`>;
/** The steps of making the rest of a folder's tile pictures (VS Code only). */
export type TileBuildCommand = 'tile-plan' | 'tile-start' | 'tile-status' | 'tile-stop';
export type BackendPayload<K extends BackendCommand> = BackendCommandMap[K]['payload'];
export type BackendResult<K extends BackendCommand> = BackendCommandMap[K]['result'];

/** Error codes from `python-backend/services/backend_errors.py`; hosts branch on these, never on the message text. */
export const BACKEND_ERROR_CODES = BACKEND_PROTOCOL_SCHEMA.$defs.BackendErrorPayload.properties.code.enum;
export type BackendErrorCode = BackendErrorPayload['code'];
/** What went wrong, from `python-backend/services/backend_errors.py`; picks the summary the user reads. */
export const BACKEND_ERROR_KINDS = BACKEND_PROTOCOL_SCHEMA.$defs.BackendErrorPayload.properties.kind.enum;
export type BackendErrorKind = BackendErrorPayload['kind'];

const ERROR_SUMMARY = {
    'analysis-settings': 'errorAnalysisSettings',
    'unreadable-file': 'errorUnreadableFile',
    'out-of-memory': 'errorOutOfMemory',
    'invalid-input': 'errorInvalidInput',
    'analysis-failed': 'errorAnalysisFailed',
    'not-downloaded': 'errorNotDownloaded',
} as const satisfies Record<BackendErrorKind, keyof UiStrings>;

export type CsvRecordingFault = NonNullable<BackendErrorPayload['csv']>;
const CSV_FAULT = {
    encoding: 'csvRecordingEncoding',
    columns: 'csvRecordingColumns',
    'time-text': 'csvRecordingTimeText',
    'time-order': 'csvRecordingTimeOrder',
    'time-uneven': 'csvRecordingTimeUneven',
    'time-unit': 'csvRecordingTimeUnit',
    'time-not-seconds': 'csvRecordingTimeNotSeconds',
    'decimal-comma': 'csvRecordingDecimalComma',
    'text-cell': 'csvRecordingTextCell',
    'empty-cells': 'csvRecordingEmptyCells',
    'too-short': 'csvRecordingTooShort',
} as const satisfies Record<CsvRecordingFault['fault'], keyof UiStrings>;

function csvRecordingFaultText(fault: CsvRecordingFault, strings: Pick<UiStrings, typeof CSV_FAULT[CsvRecordingFault['fault']]>): string {
    const values = fault as Partial<Record<string, string | number>>;
    return strings[CSV_FAULT[fault.fault]].replace(/\{(\w+)\}/g, (_whole, name: string) => String(values[name] ?? ''));
}

export type ErrorSummaryStrings = Pick<UiStrings, typeof ERROR_SUMMARY[BackendErrorKind] | typeof CSV_FAULT[CsvRecordingFault['fault']] | 'errorBackendKilled' | 'errorBackendKilledOn' | 'findingGone'>;

export type BackendNotification = BackendReadyNotification | BackendHeartbeatNotification | BackendStartedNotification | BackendDroppedNotification;

export class BackendProtocolError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'BackendProtocolError';
    }
}

/** A request the backend answered with an error envelope. */
export class BackendRequestError extends Error {
    constructor(readonly code: BackendErrorCode, readonly kind: BackendErrorKind, message: string, readonly csv?: CsvRecordingFault) {
        super(message);
        this.name = 'BackendRequestError';
    }
}

/** The Python process was killed from outside (SIGKILL): on Linux and macOS, nearly always the system out of memory. */
export class BackendKilledError extends Error {
    /** `files`: the names of the recordings it was working on. */
    constructor(message: string, readonly files: readonly string[]) {
        super(message);
        this.name = 'BackendKilledError';
    }
}

/** `error`, or the first error in its `cause` chain, that is a `kind`. */
function causeOfKind<T extends Error>(error: unknown, kind: abstract new (...args: never[]) => T): T | undefined {
    for (let current = error, depth = 0; current instanceof Error && depth < 8; current = current.cause, depth++) {
        if (current instanceof kind) return current;
    }
    return undefined;
}

/** The backend error code of `error` or of any error in its `cause` chain. */
export function backendErrorCode(error: unknown): BackendErrorCode | undefined {
    return causeOfKind(error, BackendRequestError)?.code;
}

/** What went wrong, of `error` or of any error in its `cause` chain. */
export function backendErrorKind(error: unknown): BackendErrorKind | undefined {
    return causeOfKind(error, BackendRequestError)?.kind;
}

/**
 * What the user reads about `error`: for a backend error, the summary of its kind in the UI's language, then the
 * backend's own text on the next line as the detail; for a CSV that is no recording, the row to change; for a killed process, what probably happened and what helps (the
 * signal is in the log); any other error's message as it is.
 */
export function userErrorText(error: unknown, strings: ErrorSummaryStrings): string {
    const killed = causeOfKind(error, BackendKilledError);
    if (killed) return killed.files.length ? strings.errorBackendKilledOn.replace('{files}', () => killed.files.join(', ')) : strings.errorBackendKilled;
    const backend = causeOfKind(error, BackendRequestError);
    if (backend?.csv) return csvRecordingFaultText(backend.csv, strings);
    if (backend) return backend.message ? `${strings[ERROR_SUMMARY[backend.kind]]}\n${backend.message}` : strings[ERROR_SUMMARY[backend.kind]];
    return error instanceof Error ? error.message : String(error);
}

export function parseBackendErrorPayload(value: unknown): BackendErrorPayload | null {
    if (schemaViolation('BackendErrorPayload', value) !== null) return null;
    return value as BackendErrorPayload;
}

export function isBackendCommand(value: unknown): value is BackendCommand {
    return typeof value === 'string' && BACKEND_COMMANDS.some((command) => command === value);
}

export function isJsonObject(value: unknown): value is { [key: string]: unknown } {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}


/** Schema plus the channel count and the calibration profile's own checks (calibrationModel.ts). */
function isAnalysisResult(value: unknown): value is AnalysisResult {
    if (schemaViolation('AnalysisResult', value) !== null) return false;
    const result = value as AnalysisResult;
    return result.channels.length === result.channelCount
        && (result.calibrationProfile === undefined || isCalibrationProfile(result.calibrationProfile));
}

function isExportWavLoopResult(value: unknown): value is ExportWavLoopResult {
    return schemaViolation('ExportWavLoopResult', value) === null;
}

function isReleaseTrackDetailResult(value: unknown): value is ReleaseTrackDetailResult {
    return schemaViolation('ReleaseTrackDetailResult', value) === null;
}

function isBuildRecipeResult(value: unknown): value is BuildRecipeResult {
    return schemaViolation('BuildRecipeResult', value) === null;
}

/** A scan is one step's picture of a file (its input and the picture), or the one-line reason it could not be had. */
function isScanResult(value: unknown): value is ScanResult {
    if (schemaViolation('ScanResult', value) !== null) return false;
    const result = value as ScanResult;
    if (!result.ok) return typeof result.reason === 'string' && result.input === undefined && result.stage === undefined;
    return result.reason === undefined && result.input !== undefined && result.stage !== undefined;
}

type ResultValidator<K extends BackendCommand> = (value: unknown) => value is BackendResult<K>;

const RESULT_VALIDATORS: { [K in BackendCommand]: ResultValidator<K> } = {
    analyze: isAnalysisResult,
    'release-track-detail': isReleaseTrackDetailResult,
    'cursor-answers': (value: unknown): value is CursorAnswersResult => schemaViolation('CursorAnswersResult', value) === null,
    'pair-answers': (value: unknown): value is PairAnswersResult => schemaViolation('PairAnswersResult', value) === null,
    'track-answers': (value: unknown): value is TrackAnswersResult => schemaViolation('TrackAnswersResult', value) === null,
    'tile-answers': (value: unknown): value is TileAnswersResult => schemaViolation('TileAnswersResult', value) === null,
    'region-peak': (value: unknown): value is RegionPeakResult => schemaViolation('RegionPeakResult', value) === null,
    'filter-response': (value: unknown): value is FilterResponseResult => schemaViolation('FilterResponseResult', value) === null,
    'export-wav-loop': isExportWavLoopResult,
    'band-audio': (value: unknown): value is BandAudioResult => schemaViolation('BandAudioResult', value) === null,
    'build-recipe': isBuildRecipeResult,
    scan: isScanResult,
    'figure-draw': (value: unknown): value is FigureDrawResult => schemaViolation('FigureDrawResult', value) === null,
    'figure-read': (value: unknown): value is FigureReadResult => schemaViolation('FigureReadResult', value) === null,
    'figure-export': (value: unknown): value is FigureExportResult => schemaViolation('FigureExportResult', value) === null,
    'figure-release': (value: unknown): value is FigureReleaseResult => schemaViolation('FigureReleaseResult', value) === null,
    'figure-count': (value: unknown): value is FigureCountResult => schemaViolation('FigureCountResult', value) === null,
    'figure-nearest': (value: unknown): value is FigureNearestResult => schemaViolation('FigureNearestResult', value) === null,
    'calibration-survey': (value: unknown): value is CalibrationSurveyResult => schemaViolation('CalibrationSurveyResult', value) === null,
    'record-inputs': (value: unknown): value is RecordInputsResult => schemaViolation('RecordInputsResult', value) === null,
    'record-start': (value: unknown): value is RecordStartResult => schemaViolation('RecordStartResult', value) === null,
    'record-status': (value: unknown): value is RecordStatusResult => schemaViolation('RecordStatusResult', value) === null,
    'record-stop': (value: unknown): value is RecordStopResult => schemaViolation('RecordStopResult', value) === null,
    'record-cancel': (value: unknown): value is RecordCancelResult => schemaViolation('RecordCancelResult', value) === null,
    'record-live': (value: unknown): value is RecordLiveResult => schemaViolation('RecordLiveResult', value) === null,
    'tile-plan': (value: unknown): value is TilePlanResult => schemaViolation('TilePlanResult', value) === null,
    'tile-start': (value: unknown): value is TileBuildStatus => schemaViolation('TileBuildStatus', value) === null,
    'tile-status': (value: unknown): value is TileBuildStatus => schemaViolation('TileBuildStatus', value) === null,
    'tile-stop': (value: unknown): value is TileBuildStatus => schemaViolation('TileBuildStatus', value) === null,
    'summary-plan': (value: unknown): value is SummaryPlanResult => schemaViolation('SummaryPlanResult', value) === null,
    'summary-start': (value: unknown): value is SummaryStatusResult => schemaViolation('SummaryStatusResult', value) === null,
    'summary-status': (value: unknown): value is SummaryStatusResult => schemaViolation('SummaryStatusResult', value) === null,
    'summary-stop': (value: unknown): value is SummaryStatusResult => schemaViolation('SummaryStatusResult', value) === null,
    'summary-rows': (value: unknown): value is SummaryRowsResult => schemaViolation('SummaryRowsResult', value) === null,
    'summary-trend': (value: unknown): value is SummaryTrendResult => schemaViolation('SummaryTrendResult', value) === null,
};

export function parseBackendResult<K extends BackendCommand>(command: K, value: unknown): BackendResult<K> {
    const validator: ResultValidator<K> = RESULT_VALIDATORS[command];
    if (!validator(value)) {
        throw new BackendProtocolError(`Invalid ${command} success response`);
    }
    return value;
}

export function parseBackendNotification(value: unknown): BackendNotification | null {
    if (schemaViolation('BackendReadyNotification', value) === null) return { type: 'ready' };
    if (schemaViolation('BackendHeartbeatNotification', value) === null) {
        return { type: 'heartbeat', ts: (value as BackendHeartbeatNotification).ts };
    }
    if (schemaViolation('BackendStartedNotification', value) === null) {
        return { type: 'started', requestId: (value as BackendStartedNotification).requestId };
    }
    if (schemaViolation('BackendDroppedNotification', value) === null) {
        return { type: 'dropped', requestId: (value as BackendDroppedNotification).requestId };
    }
    return null;
}

export interface PendingBackendRequest<T> {
    command: string;
    complete(response: T): void;
    reject(error: Error): void;
}

/** Correlates replies with their requests for both hosts; each host injects only its transport `send`. */
export class PendingBackendRequests<T, C extends string = string> extends Map<string, PendingBackendRequest<T> & { command: C }> {
    private sequence = 0;

    constructor(private readonly idPrefix: string) {
        super();
    }

    nextId(): string {
        return `${this.idPrefix}${++this.sequence}`;
    }

    /** Registers `requestId`, then sends; a synchronous send failure unregisters and rejects it. */
    dispatch<R>(command: C, requestId: string, complete: (response: T) => R, send: () => void): Promise<R> {
        return new Promise<R>((resolve, reject) => {
            this.set(requestId, { command, complete: response => { resolve(complete(response)); }, reject });
            try {
                send();
            } catch (error) {
                this.delete(requestId);
                reject(error instanceof Error ? error : new Error(String(error)));
            }
        });
    }
}

export interface BackendReplyDiagnostic {
    kind: 'orphan-response' | 'protocol-validation-error';
    message: string;
    requestId: string;
}

export function rejectPendingRequests<T extends { reject(error: Error): void }>(pending: Map<string, T>, error: Error): void {
    for (const request of pending.values()) request.reject(error);
    pending.clear();
}

export function settleBackendRequest<T>(
    pending: Map<string, PendingBackendRequest<T>>,
    requestId: string,
    response: T,
    failure?: unknown,
): BackendReplyDiagnostic | undefined {
    const request = pending.get(requestId);
    if (!request) {
        return { kind: 'orphan-response', message: `Backend response has no pending request: ${requestId}`, requestId };
    }
    pending.delete(requestId);
    if (failure !== undefined) {
        // An error reply carries only `error` beside its envelope; anything else is protocol drift.
        const extraKeys = isJsonObject(response) ? Object.keys(response).filter(key => key !== 'error' && response[key] !== undefined) : [];
        const payload = extraKeys.length === 0 ? parseBackendErrorPayload(failure) : null;
        if (payload) {
            request.reject(new BackendRequestError(payload.code, payload.kind, payload.message, payload.csv));
            return;
        }
        const error = new BackendProtocolError(`Invalid error response for ${request.command}`);
        request.reject(error);
        return { kind: 'protocol-validation-error', message: error.message, requestId };
    }
    try {
        request.complete(response);
    } catch (cause) {
        const error = cause instanceof BackendProtocolError ? cause
            : new BackendProtocolError(`Invalid ${request.command} response: ${String(cause)}`);
        request.reject(error);
        return { kind: 'protocol-validation-error', message: error.message, requestId };
    }
}
