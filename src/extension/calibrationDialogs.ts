import * as vscode from 'vscode';
import type { CalibrationDialogs } from '../shared/calibration/calibrationDialogs';
import { askInput, confirmModal, pickItem, showInformation, withProgress } from './notify';

/** Calibrating's questions and notices as VS Code shows them: a progress notification, quick picks, input boxes, a modal. */
export function vscodeCalibrationDialogs(): CalibrationDialogs {
    return {
        progress: (title, total, work) => Promise.resolve(withProgress(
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
        pick: async (items, placeHolder) => (await pickItem([...items], { placeHolder, matchOnDescription: true }))?.value,
        input: ({ title, prompt, value, validate }) => Promise.resolve(askInput({ title, prompt, value, validateInput: validate })),
        confirm: confirmModal,
        info: async (message, action) => action
            ? (await showInformation(message, action)) === action
            : (void showInformation(message), false),
    };
}
