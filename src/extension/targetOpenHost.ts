import * as vscode from 'vscode';
import { fillTemplate, getStrings } from '../shared/i18n/strings';
import { showError } from './notify';

export interface TargetOpenHost {
    stat(uri: vscode.Uri): Thenable<vscode.FileStat>;
    showError(message: string): void;
    language(): string;
}

export const defaultTargetOpenHost: TargetOpenHost = {
    stat: (uri) => vscode.workspace.fs.stat(uri),
    showError: (message) => { void showError(message); },
    language: () => vscode.env.language,
};

export function reportOpenFailure(host: TargetOpenHost, label: string, error: unknown): void {
    host.showError(fillTemplate(getStrings(host.language()).openTargetFailed, {
        path: label,
        reason: error instanceof Error ? error.message : String(error),
    }));
}
