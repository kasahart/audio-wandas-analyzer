import * as vscode from 'vscode';

/**
 * Everything the extension tells or asks in a notification, a modal, an input box or a pick list. VS Code formats these texts, and
 * they carry names of the user's folders, files and channels, so every text goes through plainText and reads as it is.
 * ESLint refuses the vscode.window calls elsewhere in src/extension/ (eslint.config.mjs).
 */

/** `text` shown as it is: a zero-width space parts each `]` from a `(` after it. */
export function plainText(text: string): string {
    return text.replace(/\](?=\()/gu, ']\u200B');
}

/** `text` without icons, for the places where VS Code draws `$(name)` as one (input box, pick list, status bar): a zero-width space parts them. */
export function withoutIcons(text: string): string {
    return text.replaceAll('$(', '$\u200B(');
}

export const showInformation = (message: string, ...buttons: string[]): Thenable<string | undefined> =>
    vscode.window.showInformationMessage(plainText(message), ...buttons);

export const showWarning = (message: string, ...buttons: string[]): Thenable<string | undefined> =>
    vscode.window.showWarningMessage(plainText(message), ...buttons);

export const showError = (message: string, ...buttons: string[]): Thenable<string | undefined> =>
    vscode.window.showErrorMessage(plainText(message), ...buttons);

/** A modal question with several answers: the button pressed. */
export const askModal = (message: string, ...buttons: string[]): Thenable<string | undefined> =>
    vscode.window.showWarningMessage(plainText(message), { modal: true }, ...buttons);

/** A modal question; true when `action` was pressed. */
export async function confirmModal(message: string, detail: string, action: string): Promise<boolean> {
    return (await vscode.window.showWarningMessage(plainText(message), { modal: true, detail: plainText(detail) }, action)) === action;
}

export function withProgress<T>(
    options: vscode.ProgressOptions,
    task: (progress: vscode.Progress<{ message?: string; increment?: number }>, token: vscode.CancellationToken) => Thenable<T>,
): Thenable<T> {
    return vscode.window.withProgress(
        { ...options, ...(options.title === undefined ? {} : { title: plainText(options.title) }) },
        (progress, token) => task({
            report: step => { progress.report(step.message === undefined ? step : { ...step, message: plainText(step.message) }); },
        }, token),
    );
}

/** An input box; its prompt and what `validateInput` says are plain text too, and VS Code would draw icons in both. */
export function askInput(options: {
    title: string; prompt: string; value: string; validateInput: (value: string) => string | undefined;
}): Thenable<string | undefined> {
    return vscode.window.showInputBox({
        ...options,
        prompt: withoutIcons(plainText(options.prompt)),
        validateInput: value => {
            const refusal = options.validateInput(value);
            return refusal === undefined ? undefined : withoutIcons(plainText(refusal));
        },
    });
}

/** A choice of a pick list; `icon` is the name of a codicon to stand before its label. */
export interface PickItem extends vscode.QuickPickItem {
    icon?: string;
}

/** A pick list. VS Code draws `$(name)` in a choice as an icon: only a choice's own `icon` is one, the rest reads as it is. */
export function pickItem<T extends PickItem>(items: readonly T[], options: vscode.QuickPickOptions): Thenable<Omit<T, 'icon'> | undefined> {
    return vscode.window.showQuickPick(items.map(({ icon, ...item }) => ({
        ...item,
        label: (icon ? `$(${icon}) ` : '') + withoutIcons(item.label),
        ...(item.description === undefined ? {} : { description: withoutIcons(item.description) }),
        ...(item.detail === undefined ? {} : { detail: withoutIcons(item.detail) }),
    })), options);
}
