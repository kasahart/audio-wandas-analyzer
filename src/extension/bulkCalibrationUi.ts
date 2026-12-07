import * as vscode from 'vscode';
import type { BulkCalibrationUi } from './bulkCalibration';

/** Calibrate all's questions and notices as VS Code shows them: a progress notification, quick picks, input boxes, a modal. */
export function vscodeBulkCalibrationUi(): BulkCalibrationUi {
    return {
        progress: (title, total, work) => Promise.resolve(vscode.window.withProgress(
            { location: vscode.ProgressLocation.Notification, title, cancellable: true },
            async (progress, token) => {
                let done = 0;
                const result = await work(() => {
                    done += 1;
                    progress.report({ increment: 100 / total, message: `${done}/${total}` });
                }, () => token.isCancellationRequested);
                return token.isCancellationRequested ? undefined : result;
            },
        )),
        pick: async (items, placeHolder) => (await vscode.window.showQuickPick(items, { placeHolder }))?.value,
        input: ({ title, prompt, value, validate }) => Promise.resolve(vscode.window.showInputBox({ title, prompt, value, validateInput: validate })),
        confirm: async (message, detail, action) => (await vscode.window.showWarningMessage(message, { modal: true, detail }, action)) === action,
        info: async (message, action) => action
            ? (await vscode.window.showInformationMessage(message, action)) === action
            : (void vscode.window.showInformationMessage(message), false),
    };
}
