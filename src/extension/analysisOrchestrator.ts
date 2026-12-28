import { runAnalysisBatch } from '../shared/analysis/analysisCoordinator';
import * as path from 'path';
import * as vscode from 'vscode';
import type { AnalysisResult, AnalysisResultWithError, StftOptions } from '../shared/analysis/analysisTypes';
import type { AnalyzeOptions } from '../shared/analysis/analysisClient';
import { fileCountLabel, fillTemplate, getStrings } from '../shared/i18n/strings';
import { userErrorText } from '../shared/protocol/backendProtocol';
import { AnalysisRequestError } from './analysisRequestError';
import { withProgress } from './notify';

export interface AnalysisBackend {
    analyze(
        filePath: string,
        options: AnalyzeOptions,
        cancellation?: vscode.CancellationToken,
    ): Promise<AnalysisResult>;
    analysisRevisionFor?(filePath: string): number;
    warmup(): Promise<void>;
}

export interface ProgressMessageSink {
    postMessage(message: unknown): Thenable<boolean>;
}

export interface AnalysisHost {
    language?(): string;
    withProgress<T>(
        options: vscode.ProgressOptions,
        task: (
            progress: vscode.Progress<{ message?: string; increment?: number }>,
            token: vscode.CancellationToken,
        ) => Thenable<T>,
    ): Thenable<T>;
}

const defaultHost: AnalysisHost = {
    language: () => vscode.env.language,
    withProgress: (options, task) => withProgress(options, task),
};

function errorAnalysisRevision(error: unknown): number {
    if (!(error instanceof AnalysisRequestError)) { return 0; }
    const revision = error.analysisRevision;
    return Number.isInteger(revision) && revision >= 0 ? revision : 0;
}

export class AnalysisOrchestrator {
    constructor(
        private readonly backend: AnalysisBackend,
        private readonly logPerf: (line: string) => void,
        private readonly host: AnalysisHost = defaultHost,
    ) {}

    warmup(): void {
        void this.backend.warmup().catch((error) => {
            const message = error instanceof Error ? error.message : String(error);
            this.logPerf(`[ts] backend warmup failed error=${message}`);
        });
    }

    async analyzeFiles(
        filePaths: string[],
        stftOptions?: StftOptions,
        titleOverride?: string,
        progressSink?: ProgressMessageSink,
        cancellable = true,
    ): Promise<AnalysisResultWithError[]> {
        const strings = getStrings(this.host.language?.());
        return this.host.withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: titleOverride
                    ?? fillTemplate(strings.analysisProgressTitle, { files: fileCountLabel(strings, filePaths.length) }),
                cancellable,
            },
            async (progress, token) => {
                const results: AnalysisResultWithError[] = [];
                await runAnalysisBatch(filePaths, {
                    isCurrent: () => {
                        if (token.isCancellationRequested) throw new vscode.CancellationError();
                        return true;
                    },
                    progress: (filePath, index, total) => {
                        const fileName = path.basename(filePath);
                        progress.report({ increment: 100 / total, message: `(${index + 1}/${total}) ${fileName}` });
                        void progressSink?.postMessage({ type: 'analysis-file-progress', current: index + 1, total, fileName });
                    },
                    analyze: filePath => this.analyzeFile(filePath, stftOptions, cancellable ? token : undefined),
                    commit: (_filePath, result) => { results.push(result); },
                    failed: (filePath, error, remaining) => {
                        if (error instanceof vscode.CancellationError) throw error;
                        const message = userErrorText(error, strings);
                        results.push(this.errorResult(filePath, message, errorAnalysisRevision(error)));
                        if (!this.isBackendStartupFailure(error)) return true;
                        for (const skippedPath of remaining) {
                            results.push(this.errorResult(skippedPath, message, this.backend.analysisRevisionFor?.(skippedPath) ?? 0));
                        }
                        return false;
                    },
                });
                return results;
            },
        );
    }

    private isBackendStartupFailure(error: unknown): boolean {
        return error instanceof AnalysisRequestError && error.backendStartupFailure;
    }

    private errorResult(filePath: string, message: string, analysisRevision: number): AnalysisResultWithError {
        return {
            filePath,
            fileName: path.basename(filePath),
            sampleRateHz: 0,
            durationSeconds: 0,
            channelCount: 0,
            sampleCount: 0,
            channels: [],
            analysisRevision,
            error: message,
        };
    }

    private async analyzeFile(
        filePath: string,
        stftOptions?: StftOptions,
        cancellation?: vscode.CancellationToken,
    ): Promise<AnalysisResult> {
        const fileLabel = path.basename(filePath);
        const startedAt = Date.now();
        this.logPerf(`[ts] analyze start file=${fileLabel}`);
        try {
            const result = await this.backend.analyze(filePath, {
                stftOptions,
            }, cancellation);
            this.logPerf(`[ts] analyze done  file=${fileLabel} total_ms=${Date.now() - startedAt}`);
            return result;
        } catch (error) {
            this.logPerf(`[ts] analyze fail  file=${fileLabel} total_ms=${Date.now() - startedAt}`);
            throw error;
        }
    }
}
