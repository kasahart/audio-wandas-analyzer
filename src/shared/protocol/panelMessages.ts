import { isSpectrogramSettings } from '../analysis/savedSpectrogramSettings';
import { savedViewSettings, type UpdateViewSettingsMessage } from '../analysis/savedViewSettings';
import { isRecipeChain } from '../recipe/recipeSteps';
import { isEntryRegion, type CompareScanMessage, type EntrySaveSessionMessage, type EntryOpenMessage, type EntryProbeMessage, type EntryProbeCancelMessage, type SaveReportFolderMessage } from '../analysis/entryScan';
import { isFindingNoteMessage, isFindingVerdictMessage, type FindingNoteMessage, type FindingVerdictMessage } from '../findings/findingsMessages';
import type { BuildRecipePayload } from './backendProtocol';
import { isFigureCancelMessage, isFigureRequestMessage, type FigureCancelMessage, type FigureRequestMessage } from './figureMessages';
import { SAMPLE_SET_IDS, type SampleSetId } from '../samples/sampleSet';
import { schemaViolation } from './schemaValidation';
import { isRecordingRequestMessage, type RecordingRequestMessage } from './recordingMessages';
import { isSummaryRequestMessage, type SummaryRequestMessage } from './summaryMessages';
import { isTileBuildRequestMessage, isTileRequestMessage, type TileBuildRequestMessage, type TileRequestMessage } from './tileMessages';
import type {
    ComparisonPanelReadyMessage,
    RequestReanalyzeMessage,
    UpdateSpectrogramSettingsMessage,
} from '../analysis/analysisTypes';
import {
    isAnalyzeSelectedFilesMessage,
    isConfigureCalibrationMessage,
    isExportReportOptionsMessage,
    isExportWavLoopMessage,
    isReleaseTrackDetailMessage,
    isRequestPairSpectrumMessage,
    isRequestRegionPeakMessage,
    isRequestFilterResponseMessage,
    isRequestBandAudioMessage,
    isReleaseBandAudioMessage,
    isRequestSpectrumSliceMessage,
    isRequestTrackDetailMessage,
    isSelectPythonEnvironmentMessage,
    isSelectTargetMessage,
    type AnalyzeSelectedFilesMessage,
    type ConfigureCalibrationMessage,
    type ExportReportOptionsMessage,
    type ExportWavLoopMessage,
    type PairSpectrumRequest,
    type RegionPeakRequest,
    type FilterResponseRequest,
    type BandAudioRequest,
    type BandAudioRelease,
    type SelectPythonEnvironmentMessage,
    type SelectionTargetKind,
    type SpectrumSliceRequest,
    type TrackDetailReleaseMessage,
    type TrackDetailRequest,
} from '../utils/audioTarget';

export interface SelectTargetMessage {
    type: 'select-target';
    targetKind: SelectionTargetKind;
}

/** The Samples menu of the page in VS Code: the set to write and open. */
export interface OpenSamplesMessage {
    type: 'open-samples';
    set: SampleSetId;
}

/** The bottom panel's analysis to save as a wandas Recipe; the host adds the STFT settings. */
export type SaveRecipeMessage = { type: 'save-recipe' } & Omit<BuildRecipePayload, 'stftOptions'>;

/** The folder table's Calibrate all: the recordings listed now (after its filters, excluded rows left out). */
export interface EntryCalibrateAllMessage {
    type: 'entry-calibrate-all';
    filePaths: string[];
}

/** One exported file (an image's bytes in base64, or a table's text) to be saved where the user chooses; answered by a `save-file-result`. */
export type SaveFileMessage = { type: 'save-file'; requestId: string; name: string } & ({ base64: string } | { text: string });

/** What became of a `save-file` or a `save-report-folder`: the name it was saved under, null when the user chose no place, or why it was not written. */
export type SaveFileResultMessage = { type: 'save-file-result'; requestId: string } & ({ saved: string | null } | { error: string });

export interface ShowInfoMessage {
    type: 'show-info';
    message: string;
}

export type PanelMessage =
    | AnalyzeSelectedFilesMessage
    | SelectPythonEnvironmentMessage
    | OpenSamplesMessage
    | SelectTargetMessage
    | ComparisonPanelReadyMessage
    | RequestReanalyzeMessage
    | UpdateSpectrogramSettingsMessage
    | UpdateViewSettingsMessage
    | TrackDetailRequest
    | TrackDetailReleaseMessage
    | SpectrumSliceRequest
    | PairSpectrumRequest
    | RegionPeakRequest
    | FilterResponseRequest
    | BandAudioRequest
    | BandAudioRelease
    | ExportWavLoopMessage
    | ExportReportOptionsMessage
    | SaveRecipeMessage
    | SaveFileMessage
    | ShowInfoMessage
    | EntryOpenMessage
    | EntryProbeMessage
    | EntryProbeCancelMessage
    | EntrySaveSessionMessage
    | FindingVerdictMessage
    | FindingNoteMessage
    | CompareScanMessage
    | FigureRequestMessage
    | FigureCancelMessage
    | SaveReportFolderMessage
    | ConfigureCalibrationMessage
    | EntryCalibrateAllMessage
    | RecordingRequestMessage
    | SummaryRequestMessage
    | TileRequestMessage
    | TileBuildRequestMessage;

function hasType(value: unknown, type: string): boolean {
    return !!value && typeof value === 'object' && (value as { type?: unknown }).type === type;
}

function isRequestReanalyzeMessage(value: unknown): value is RequestReanalyzeMessage {
    if (!hasType(value, 'request-reanalyze')) { return false; }
    const message = value as Record<string, unknown>;
    return isSpectrogramSettings(message['settings']) && message['reason'] === undefined;
}

function isComparisonPanelReadyMessage(value: unknown): value is ComparisonPanelReadyMessage {
    if (!hasType(value, 'comparison-panel-ready')) { return false; }
    const message = value as Record<string, unknown>;
    return Array.isArray(message['calibrationRevisions'])
        && message['calibrationRevisions'].every((entry) => {
            if (!entry || typeof entry !== 'object') { return false; }
            const revision = entry as Record<string, unknown>;
            return typeof revision['filePath'] === 'string'
                && revision['filePath'].length > 0
                && typeof revision['analysisRevision'] === 'number'
                && Number.isInteger(revision['analysisRevision'])
                && revision['analysisRevision'] >= 0;
        });
}

function isUpdateSpectrogramSettingsMessage(value: unknown): value is UpdateSpectrogramSettingsMessage {
    return hasType(value, 'update-spectrogram-settings')
        && isSpectrogramSettings((value as Record<string, unknown>)['settings']);
}

function isUpdateViewSettingsMessage(value: unknown): value is UpdateViewSettingsMessage {
    if (!hasType(value, 'update-view-settings')) { return false; }
    const settings = (value as Record<string, unknown>)['settings'];
    return !!settings && typeof settings === 'object' && Object.keys(settings).length === Object.keys(savedViewSettings(settings)).length;
}

function isSaveRecipeMessage(value: unknown): value is SaveRecipeMessage {
    if (!hasType(value, 'save-recipe')) { return false; }
    const { type: _type, ...analysis } = value as Record<string, unknown>;
    return analysis['stftOptions'] === undefined && schemaViolation('BuildRecipePayload', analysis) === null;
}

function isEntryOpenMessage(value: unknown): value is EntryOpenMessage {
    if (!hasType(value, 'entry-open')) { return false; }
    const message = value as Record<string, unknown>;
    return typeof message['requestId'] === 'string' && (message['rootPath'] === undefined || typeof message['rootPath'] === 'string');
}

function isEntryProbeMessage(value: unknown): value is EntryProbeMessage {
    if (!hasType(value, 'entry-probe')) { return false; }
    const message = value as Record<string, unknown>;
    return typeof message['requestId'] === 'string' && Array.isArray(message['filePaths']) && message['filePaths'].every(filePath => typeof filePath === 'string' && filePath.length > 0);
}

const isOffset = (value: unknown): boolean => value === undefined || (typeof value === 'number' && Number.isFinite(value));

function isScanReference(value: unknown): boolean {
    if (typeof value !== 'object' || value === null) return false;
    const reference = value as Record<string, unknown>;
    return typeof reference['filePath'] === 'string' && reference['filePath'].length > 0 && typeof reference['step'] === 'string' && isRecipeChain(reference['recipe'])
        && isOffset(reference['offsetSeconds']);
}

function isCompareScanMessage(value: unknown): value is CompareScanMessage {
    if (!hasType(value, 'compare-scan')) { return false; }
    const message = value as Record<string, unknown>;
    return typeof message['requestId'] === 'string' && (message['region'] === undefined || isEntryRegion(message['region'])) && Array.isArray(message['filePaths'])
        && (message['recipe'] === undefined || isRecipeChain(message['recipe']))
        && typeof message['stage'] === 'string'
        && (message['reference'] === undefined || isScanReference(message['reference']))
        && isOffset(message['offsetSeconds'])
        && message['filePaths'].every(filePath => typeof filePath === 'string' && filePath.length > 0);
}

const SAFE_NAME = /^(?!\.{1,2}$)[^\\/:*?"<>|\u0000-\u001f]+$/u;

function isSaveReportFolderMessage(value: unknown): value is SaveReportFolderMessage {
    if (!hasType(value, 'save-report-folder')) { return false; }
    const message = value as Record<string, unknown>;
    return typeof message['requestId'] === 'string' && typeof message['folder'] === 'string' && SAFE_NAME.test(message['folder']) && Array.isArray(message['files'])
        && message['files'].length > 0 && message['files'].length <= 16
        && message['files'].every(file => !!file && typeof file === 'object'
            && typeof (file as Record<string, unknown>)['name'] === 'string' && SAFE_NAME.test((file as Record<string, string>)['name'])
            && (typeof (file as Record<string, unknown>)['base64'] === 'string') !== (typeof (file as Record<string, unknown>)['text'] === 'string'));
}

function isSaveFileMessage(value: unknown): value is SaveFileMessage {
    if (!hasType(value, 'save-file')) { return false; }
    const message = value as Record<string, unknown>;
    return typeof message['requestId'] === 'string' && typeof message['name'] === 'string' && SAFE_NAME.test(message['name'])
        && (typeof message['base64'] === 'string') !== (typeof message['text'] === 'string');
}

function isEntrySaveSessionMessage(value: unknown): value is EntrySaveSessionMessage {
    if (!hasType(value, 'entry-save-session')) { return false; }
    const record = value as Record<string, unknown>;
    const csv = record['csv'];
    return typeof record['rootPath'] === 'string' && !!record['session'] && typeof record['session'] === 'object' && !Array.isArray(record['session'])
        && (csv === undefined || csv === null || (typeof csv === 'object' && typeof (csv as Record<string, unknown>)['name'] === 'string' && typeof (csv as Record<string, unknown>)['text'] === 'string'));
}

export function parsePanelMessage(value: unknown): PanelMessage | undefined {
    if (!value || typeof value !== 'object') { return undefined; }
    const type = (value as { type?: unknown }).type;
    switch (type) {
        case 'analyze-selected-files': return isAnalyzeSelectedFilesMessage(value) ? value : undefined;
        case 'select-python-environment': return isSelectPythonEnvironmentMessage(value) ? value : undefined;
        case 'open-samples': return SAMPLE_SET_IDS.some(id => id === (value as Partial<OpenSamplesMessage>).set) ? value as OpenSamplesMessage : undefined;
        case 'select-target': return isSelectTargetMessage(value) ? value : undefined;
        case 'comparison-panel-ready':
            return isComparisonPanelReadyMessage(value) ? value : undefined;
        case 'request-reanalyze': return isRequestReanalyzeMessage(value) ? value : undefined;
        case 'update-spectrogram-settings':
            return isUpdateSpectrogramSettingsMessage(value) ? value : undefined;
        case 'update-view-settings': return isUpdateViewSettingsMessage(value) ? value : undefined;
        case 'request-track-detail': return isRequestTrackDetailMessage(value) ? value : undefined;
        case 'release-track-detail': return isReleaseTrackDetailMessage(value) ? value : undefined;
        case 'request-spectrum-slice': return isRequestSpectrumSliceMessage(value) ? value : undefined;
        case 'request-pair-spectrum': return isRequestPairSpectrumMessage(value) ? value : undefined;
        case 'request-region-peak': return isRequestRegionPeakMessage(value) ? value : undefined;
        case 'request-filter-response': return isRequestFilterResponseMessage(value) ? value : undefined;
        case 'request-band-audio': return isRequestBandAudioMessage(value) ? value : undefined;
        case 'release-band-audio': return isReleaseBandAudioMessage(value) ? value : undefined;
        case 'export-wav-loop': return isExportWavLoopMessage(value) ? value : undefined;
        case 'export-report-options': return isExportReportOptionsMessage(value) ? value : undefined;
        case 'save-recipe': return isSaveRecipeMessage(value) ? value : undefined;
        case 'save-file': return isSaveFileMessage(value) ? value : undefined;
        case 'entry-open': return isEntryOpenMessage(value) ? value : undefined;
        case 'entry-probe': return isEntryProbeMessage(value) ? value : undefined;
        case 'entry-probe-cancel': return { type: 'entry-probe-cancel' };
        case 'entry-save-session': return isEntrySaveSessionMessage(value) ? value : undefined;
        case 'finding-verdict': return isFindingVerdictMessage(value) ? value : undefined;
        case 'finding-note': return isFindingNoteMessage(value) ? value : undefined;
        case 'compare-scan': return isCompareScanMessage(value) ? value : undefined;
        case 'figure-request': return isFigureRequestMessage(value) ? value : undefined;
        case 'figure-cancel': return isFigureCancelMessage(value) ? value : undefined;
        case 'save-report-folder': return isSaveReportFolderMessage(value) ? value : undefined;
        case 'configure-calibration': return isConfigureCalibrationMessage(value) ? value : undefined;
        case 'entry-calibrate-all': {
            const filePaths = (value as { filePaths?: unknown }).filePaths;
            return Array.isArray(filePaths) && filePaths.every(filePath => typeof filePath === 'string')
                ? { type: 'entry-calibrate-all', filePaths }
                : undefined;
        }
        case 'recording': return isRecordingRequestMessage(value) ? value : undefined;
        case 'summary': return isSummaryRequestMessage(value) ? value : undefined;
        case 'tile': return isTileRequestMessage(value) ? value : undefined;
        case 'tile-build': return isTileBuildRequestMessage(value) ? value : undefined;
        case 'show-info': {
            const message = (value as { message?: unknown }).message;
            return typeof message === 'string' ? { type: 'show-info', message } : undefined;
        }
        default: return undefined;
    }
}
