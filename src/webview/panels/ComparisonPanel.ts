import * as path from 'path';
import * as vscode from 'vscode';
import {
    DEFAULT_SPECTROGRAM_SETTINGS,
    type AnalysisResultWithError,
    type AnalysisUpdateMessage,
    type SpectrogramSettings,
} from '../../shared/analysis/analysisTypes';
import type {
    ComparisonResultsState,
    ComparisonState,
    DirectorySelectionState,
} from '../runtime/common/types';
import { createLatestAnswers, type LatestAnswers } from '../../shared/answers/latestAnswers';
import type { ViewSettings } from '../../shared/analysis/savedViewSettings';
import { soundFolder } from '../../extension/soundFiles';
import { hasPlayableAudio } from '../../shared/utils/audioTarget';
import { renderComparisonDocument } from './comparisonDocument';
export { renderComparisonStyles } from './comparisonDocument';

export type { ComparisonState } from '../runtime/common/types';

interface ComparisonPanelTestSnapshot {
    title: string;
    html: string;
    fileNames: string[];
    resultCount: number;
    lastActionId?: string;
    renderedUi?: ComparisonPanelRenderedUi;
    /** The rendering of the panel these snapshots come from: a snapshot from a page it replaced is not kept. */
    documentId: string;
}

interface ComparisonPanelRenderedUi {
    /** The entry table and the comparison, as their own snapshots report them. */
    entry?: { open: boolean; docked: boolean; rows: number; scanned: number; slots: (string | null)[] };
    comparison?: { open: boolean; stage: string | null; frame: string | null; kind: string | null; stageValues: number; stageMedian: number | null; invalidSteps: number };
    hasToolbar: boolean;
    /** The locale the webview's Intl falls back to, and its navigator.language (the E2E pins both: runnerHelpers.E2E_LOCALE). */
    intlLocale: string;
    navigatorLanguage: string | null;
    toolbarActions: string[];
    trackRowCount: number;
    audioElementCount: number;
    hasRulerCanvas: boolean;
    zoomStart: number;
    zoomEnd: number;
    cursorNorm: number;
    spectrumOverlayPresent: boolean;
    visibleSpectrumTrackCount: number;
    contentType: 'waveform' | 'stage';
    reanalyzeBusy: boolean;
    latestSpectrogram?: {
        windowSize: number;
        overlapPercent: number | null;
        hopSize: number | null;
        dbMinApplied: number | null;
        dbMaxApplied: number | null;
        maxFrequencyHzApplied: number | null;
    };
    axisLabels: {
        spectrumOverlay: string[];
        spectrogramPerTrack: string[][];
        waveformPerTrack: string[][];
    };
    displayOrder: string[];
    specFreqStart: number;
    specFreqEnd: number;
    spectrogramFrequencyView: { lowHz: number; highHz: number } | null;
    lastAnnounce: string;
    amplitudeZoomMinNorm: number;
    amplitudeZoomMaxNorm: number;
    hintFooterText: string | null;
    layout: {
        viewportHeight: number;
        tracksWrapper: { top: number; bottom: number } | null;
        spectrumSection: { top: number; bottom: number } | null;
        bottomControls: { top: number; bottom: number } | null;
        arrangeSwitch: { top: number; bottom: number } | null;
        footer: { top: number; bottom: number } | null;
    };
    waveformRangePopover: { open: boolean; min: string | null; max: string | null } | null;
    audioContextState: string | null;
    lastPlayRejection: string | null;
    audio: Array<{
        trackId: string | null;
        crossOrigin: string | null;
        readyState: number;
        paused: boolean;
        currentTime: number;
        errorCode: number | null;
    }>;
    tracks: Array<{
        trackId: string;
        trackIndex: number;
        filePath: string;
        offsetSeconds: number;
        visibleFileStartNorm: number;
        visibleFileEndNorm: number;
        waveformFullyVisible: boolean;
        waveformCoversViewportLeft: boolean;
        waveformCoversViewportRight: boolean;
        waveformMinDrawX: number | null;
        waveformMaxDrawX: number | null;
        waveformCanvasWidth: number | null;
        waveformFrame: { left: number; top: number; width: number; height: number } | null;
        waveformRange: [number, number] | null;
        resultError: string | null;
        spectrumSlicePresent: boolean;
    }>;
}

interface ComparisonPanelRenderedUiMessage {
    type: 'comparison-panel-test-snapshot';
    renderedUi: ComparisonPanelRenderedUi;
    actionId?: string;
    documentId?: string;
}

interface ComparisonPanelTestActionMessage {
    type: 'comparison-panel-test-action';
    actionId: string;
    actions: Array<string | { action: string; trackIndex?: number; payload?: Record<string, unknown> }>;
}

function audioSourceFor(panel: vscode.WebviewPanel, filePath: string): string {
    return hasPlayableAudio(filePath) ? panel.webview.asWebviewUri(vscode.Uri.file(filePath)).toString() : '';
}

export class ComparisonPanel {
    private static testSnapshot: ComparisonPanelTestSnapshot | undefined;
    private static testSnapshotsByActionId = new Map<string, ComparisonPanelTestSnapshot>();
    private static activePanel: vscode.WebviewPanel | undefined;
    private static testMessageDisposables = new WeakMap<vscode.WebviewPanel, vscode.Disposable>();
    private static shownListener: ((panel: vscode.WebviewPanel) => void) | undefined;
    private static testHooks = false;
    private static documentsRendered = 0;

    /** The Webviews opened from now on publish their rendered UI, which `getTestSnapshot` keeps for the E2E suite. */
    public static enableTestHooks(): void {
        ComparisonPanel.testHooks = true;
    }

    public static setShownListener(listener: (panel: vscode.WebviewPanel) => void): void {
        ComparisonPanel.shownListener = listener;
    }

    /** The analyses each panel was last sent, by their place among its tracks. */
    private static resultsByPanel = new WeakMap<object, LatestAnswers<AnalysisResultWithError, number>>();

    public static updateResults(panel: object, results: AnalysisResultWithError[]): void {
        const kept = ComparisonPanel.resultsByPanel.get(panel) ?? createLatestAnswers<AnalysisResultWithError, number>();
        ComparisonPanel.resultsByPanel.set(panel, kept);
        kept.clear();
        results.forEach((result, place) => { kept.set(place, result, { version: { fileVersion: result.sourceVersion ?? '', calibration: String(result.analysisRevision ?? 0) } }); });
    }

    /** The address the panel's page plays a recording from ('' where Chromium cannot play this kind of file). */
    public static audioSource(panel: vscode.WebviewPanel, filePath: string): string {
        return audioSourceFor(panel, filePath);
    }

    public static getResults(panel: object): AnalysisResultWithError[] {
        return [...ComparisonPanel.resultsByPanel.get(panel)?.view.values() ?? []];
    }

    public static updateDirectoryResults(
        results: AnalysisResultWithError[],
        panel: vscode.WebviewPanel,
        selectedFilePaths?: string[],
    ): Thenable<boolean> {
        ComparisonPanel.updateResults(panel, results);
        if (ComparisonPanel.activePanel === panel && ComparisonPanel.testSnapshot) {
            ComparisonPanel.testSnapshot = {
                ...ComparisonPanel.testSnapshot,
                fileNames: results.map((result) => result.fileName),
                resultCount: results.length,
            };
        }
        return panel.webview.postMessage({
            type: 'analysis-update',
            selectedFilePaths,
            results: results.map((result) => ({
                ...result,
                audioSource: audioSourceFor(panel, result.filePath),
            })),
        } satisfies AnalysisUpdateMessage);
    }

    public static replaceResult(
        panel: object,
        replacement: AnalysisResultWithError,
    ): AnalysisResultWithError[] | undefined {
        const current = ComparisonPanel.getResults(panel);
        if (!current.some((result) => result.filePath === replacement.filePath)) {
            return undefined;
        }
        const next = current.map((result) => (
            result.filePath === replacement.filePath ? replacement : result
        ));
        ComparisonPanel.updateResults(panel, next);
        return next;
    }

    public static show(
        extensionUri: vscode.Uri,
        results: AnalysisResultWithError[],
        existingPanel?: vscode.WebviewPanel,
        spectrogramSettings: SpectrogramSettings = DEFAULT_SPECTROGRAM_SETTINGS,
        viewSettings?: ViewSettings,
    ): vscode.WebviewPanel {
        const title = results.length === 1
            ? `Audio Analyzer: ${results[0].fileName}`
            : `Audio Compare: ${results.map((r) => r.fileName).join(', ')}`;

        const localResourceRoots = ComparisonPanel.buildLocalResourceRoots(extensionUri, results);
        const panel = existingPanel ?? vscode.window.createWebviewPanel(
            'audioWandasAnalyzer.comparison',
            title,
            vscode.ViewColumn.One,
            {
                enableScripts: true,
                localResourceRoots,
            },
        );

        panel.title = title;
        panel.webview.options = {
            enableScripts: true,
            localResourceRoots,
        };
        panel.reveal(vscode.ViewColumn.One, true);
        ComparisonPanel.activePanel = panel;
        ComparisonPanel.updateResults(panel, results);
        panel.onDidDispose(() => {
            ComparisonPanel.resultsByPanel.delete(panel);
            if (ComparisonPanel.activePanel === panel) {
                ComparisonPanel.activePanel = undefined;
            }
        });
        ComparisonPanel.testMessageDisposables.get(panel)?.dispose();
        const testMessageDisposable = panel.webview.onDidReceiveMessage((message: unknown) => {
            ComparisonPanel.captureRenderedUiSnapshot(message);
        });
        ComparisonPanel.testMessageDisposables.set(panel, testMessageDisposable);

        const state: ComparisonResultsState = {
            mode: 'results',
            results: results.map((result) => ({
                ...result,
                audioSource: audioSourceFor(panel, result.filePath),
            })),
            spectrogramSettings,
            ...(viewSettings ? { viewSettings } : {}),
        };
        const documentId = `document-${++ComparisonPanel.documentsRendered}`;
        const html = renderComparisonHtml(panel.webview, state, extensionUri, ComparisonPanel.testHooks, documentId);
        panel.webview.html = html;
        ComparisonPanel.testSnapshot = {
            title,
            html,
            fileNames: state.results.map((result) => result.fileName),
            resultCount: state.results.length,
            documentId,
        };
        ComparisonPanel.shownListener?.(panel);
        return panel;
    }

    public static showDirectorySelection(
        extensionUri: vscode.Uri,
        rootPath: string,
        allFilePaths: string[],
        selectedFilePaths: string[],
        results: AnalysisResultWithError[],
        pythonEnvironmentState: DirectorySelectionState['pythonEnvironmentState'],
        existingPanel?: vscode.WebviewPanel,
        spectrogramSettings: SpectrogramSettings = DEFAULT_SPECTROGRAM_SETTINGS,
        folderCsv?: DirectorySelectionState['folderCsv'],
        viewSettings?: ViewSettings,
    ): vscode.WebviewPanel {
        const title = `Audio Analyzer: ${path.basename(rootPath) || rootPath}`;
        const panel = existingPanel ?? vscode.window.createWebviewPanel(
            'audioWandasAnalyzer.comparison',
            title,
            vscode.ViewColumn.One,
            {
                enableScripts: true,
                localResourceRoots: [...ComparisonPanel.buildLocalResourceRoots(extensionUri, results), vscode.Uri.file(rootPath)],
            },
        );

        panel.title = title;
        panel.webview.options = {
            enableScripts: true,
            localResourceRoots: [...ComparisonPanel.buildLocalResourceRoots(extensionUri, results), vscode.Uri.file(rootPath)],
        };
        panel.reveal(vscode.ViewColumn.One, true);
        ComparisonPanel.activePanel = panel;
        ComparisonPanel.updateResults(panel, results);
        panel.onDidDispose(() => {
            ComparisonPanel.resultsByPanel.delete(panel);
            if (ComparisonPanel.activePanel === panel) {
                ComparisonPanel.activePanel = undefined;
            }
        });
        ComparisonPanel.testMessageDisposables.get(panel)?.dispose();
        const testMessageDisposable = panel.webview.onDidReceiveMessage((message: unknown) => {
            ComparisonPanel.captureRenderedUiSnapshot(message);
        });
        ComparisonPanel.testMessageDisposables.set(panel, testMessageDisposable);

        const state: DirectorySelectionState = {
            mode: 'directory-selection',
            results: results.map((result) => ({
                ...result,
                audioSource: audioSourceFor(panel, result.filePath),
            })),
            rootPath,
            allFilePaths,
            selectedFilePaths,
            pythonEnvironmentState,
            spectrogramSettings,
            ...(viewSettings ? { viewSettings } : {}),
            entry: true,
            ...(folderCsv ? { folderCsv } : {}),
        };
        const documentId = `document-${++ComparisonPanel.documentsRendered}`;
        const html = renderComparisonHtml(panel.webview, state, extensionUri, ComparisonPanel.testHooks, documentId);
        panel.webview.html = html;
        ComparisonPanel.testSnapshot = {
            title,
            html,
            fileNames: state.results.map((result) => result.fileName),
            resultCount: state.results.length,
            documentId,
        };
        ComparisonPanel.shownListener?.(panel);
        return panel;
    }

    public static getTestSnapshot(): ComparisonPanelTestSnapshot | undefined {
        return ComparisonPanel.testSnapshot;
    }

    public static getTestSnapshotForAction(actionId: string): ComparisonPanelTestSnapshot | undefined {
        return ComparisonPanel.testSnapshotsByActionId.get(actionId);
    }

    public static clearTestSnapshot(): void {
        ComparisonPanel.testSnapshot = undefined;
        ComparisonPanel.testSnapshotsByActionId.clear();
    }

    public static async postTestActions(
        actionId: string,
        actions: Array<string | { action: string; trackId?: string; trackIndex?: number; payload?: Record<string, unknown> }>,
    ): Promise<void> {
        if (!ComparisonPanel.activePanel) {
            throw new Error('No active ComparisonPanel is available for test actions');
        }

        const delivered = await ComparisonPanel.activePanel.webview.postMessage({
            type: 'comparison-panel-test-action',
            actionId,
            actions,
        } satisfies ComparisonPanelTestActionMessage);

        if (!delivered) {
            throw new Error('ComparisonPanel test actions could not be delivered to the webview');
        }
    }

    private static captureRenderedUiSnapshot(message: unknown): void {
        if (!ComparisonPanel.isRenderedUiMessage(message) || !ComparisonPanel.testSnapshot) {
            return;
        }
        // Replacing the html does not stop the old page's snapshots already on their way (its tracks, not the new page's).
        if (message.documentId !== ComparisonPanel.testSnapshot.documentId) {
            return;
        }

        const snapshot = {
            ...ComparisonPanel.testSnapshot,
            lastActionId: message.actionId,
            renderedUi: message.renderedUi,
        };
        ComparisonPanel.testSnapshot = snapshot;

        if (message.actionId) {
            ComparisonPanel.testSnapshotsByActionId.set(message.actionId, snapshot);
            if (ComparisonPanel.testSnapshotsByActionId.size > 50) {
                const oldest = ComparisonPanel.testSnapshotsByActionId.keys().next().value;
                if (oldest) {
                    ComparisonPanel.testSnapshotsByActionId.delete(oldest);
                }
            }
        }
    }

    private static isRenderedUiMessage(message: unknown): message is ComparisonPanelRenderedUiMessage {
        if (!message || typeof message !== 'object') {
            return false;
        }

        const candidate = message as Partial<ComparisonPanelRenderedUiMessage>;
        return candidate.type === 'comparison-panel-test-snapshot'
            && !!candidate.renderedUi
            && Array.isArray(candidate.renderedUi.toolbarActions)
            && typeof candidate.renderedUi.trackRowCount === 'number';
    }

    private static buildLocalResourceRoots(
        extensionUri: vscode.Uri,
        results: AnalysisResultWithError[] = [],
    ): vscode.Uri[] {
        const roots = new Map<string, vscode.Uri>();
        const mediaRoot = vscode.Uri.joinPath(extensionUri, 'media');
        roots.set(mediaRoot.toString(), mediaRoot);
        const webviewBuiltRoot = vscode.Uri.joinPath(extensionUri, 'dist', 'webview');
        roots.set(webviewBuiltRoot.toString(), webviewBuiltRoot);

        const sounds = vscode.Uri.file(soundFolder());
        roots.set(sounds.toString(), sounds);

        results.forEach((result) => {
            const audioDir = vscode.Uri.file(path.dirname(result.filePath));
            roots.set(audioDir.toString(), audioDir);
        });

        return Array.from(roots.values());
    }

}

export function renderComparisonHtml(
    webview: vscode.Webview,
    state: ComparisonState,
    extensionUri: vscode.Uri,
    testHooks = false,
    testDocumentId?: string,
): string {
    return renderComparisonDocument(state, {
        runtimeScriptUri: webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'dist', 'webview', 'comparisonRuntime.js')).toString(),
        cspSource: webview.cspSource,
        language: typeof vscode.env?.language === 'string' ? vscode.env.language : 'en',
        // eslint-disable-next-line @typescript-eslint/no-require-imports -- package.json sits outside rootDir, so it cannot be imported
        appVersion: (require('../../../package.json') as { version: string }).version,
        testHooks,
        testDocumentId,
    });
}
