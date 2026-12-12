import * as path from 'path';
import * as vscode from 'vscode';
import { fileCountLabel, fillTemplate, getStrings } from '../shared/i18n/strings';
import { SAMPLE_SETS } from '../shared/samples/sampleSet';
import { sampleSetText } from '../shared/samples/sampleSetText';
import { sampleOpeningMessage, type SampleOpeningMessage } from '../shared/samples/sampleOpeningMessage';
import { isDesktopSourceFile } from '../shared/utils/audioTarget';
import { writeSampleFolder } from './sampleFolder';
import { getDebugTargetUri, pickAudioTarget } from './targetDiscovery';

export interface AudioTargetController {
    analyzeTarget(
        uri: vscode.Uri,
        existingPanel?: vscode.WebviewPanel,
        options?: { autoSelectAllDirectoryFiles?: boolean; folderCsv?: { name: string; text: string }; sampleOpening?: SampleOpeningMessage },
    ): Promise<void>;
    analyzeFiles(filePaths: string[], existingPanel?: vscode.WebviewPanel): Promise<void>;
}

export interface TargetOpenHost {
    stat(uri: vscode.Uri): Thenable<vscode.FileStat>;
    showError(message: string): void;
    language(): string;
}

const defaultTargetOpenHost: TargetOpenHost = {
    stat: (uri) => vscode.workspace.fs.stat(uri),
    showError: (message) => { void vscode.window.showErrorMessage(message); },
    language: () => vscode.env.language,
};

function reportOpenFailure(host: TargetOpenHost, label: string, error: unknown): void {
    host.showError(fillTemplate(getStrings(host.language()).openTargetFailed, {
        path: label,
        reason: error instanceof Error ? error.message : String(error),
    }));
}

/** Opens a file or folder the user named; a failure (no audio in it, a path that cannot be read) is a message, not a failed command. */
export async function openTarget(
    controller: AudioTargetController,
    uri: vscode.Uri,
    host: TargetOpenHost = defaultTargetOpenHost,
    options?: { folderCsv?: { name: string; text: string }; sampleOpening?: SampleOpeningMessage },
): Promise<void> {
    try {
        await controller.analyzeTarget(uri, undefined, options);
    } catch (error) {
        reportOpenFailure(host, uri.fsPath || uri.toString(), error);
    }
}

/** One dropped folder or audio file opens as a target; several dropped files open side by side. */
export async function openDroppedTargets(
    controller: AudioTargetController,
    uris: vscode.Uri[],
    host: TargetOpenHost = defaultTargetOpenHost,
): Promise<void> {
    if (uris.length === 1) {
        const uri = uris[0];
        let stat: vscode.FileStat;
        try {
            stat = await host.stat(uri);
        } catch (error) {
            reportOpenFailure(host, uri.fsPath || uri.toString(), error);
            return;
        }
        if ((stat.type & vscode.FileType.Directory) !== 0
            || isDesktopSourceFile(path.basename(uri.fsPath))) {
            await openTarget(controller, uri, host);
        }
        return;
    }
    const filePaths = uris
        .map((uri) => uri.fsPath)
        .filter((filePath) => isDesktopSourceFile(path.basename(filePath)));
    if (filePaths.length === 0) { return; }
    try {
        await controller.analyzeFiles(filePaths);
    } catch (error) {
        reportOpenFailure(host, fileCountLabel(getStrings(host.language()), filePaths.length), error);
    }
}

function configuredDebugTarget(context: vscode.ExtensionContext): vscode.Uri | undefined {
    const debugFilePath = vscode.workspace
        .getConfiguration('audioWandasAnalyzer')
        .get<string>('debugFilePath', 'media/debug');
    return getDebugTargetUri(
        context.extensionUri,
        debugFilePath,
        vscode.workspace.workspaceFolders?.[0],
    );
}

async function analyzeDebugTarget(
    context: vscode.ExtensionContext,
    controller: AudioTargetController,
): Promise<void> {
    const target = configuredDebugTarget(context);
    if (!target) {
        void vscode.window.showErrorMessage(getStrings(vscode.env.language).debugPathNotConfigured);
        return;
    }
    try {
        await vscode.workspace.fs.stat(target);
    } catch {
        void vscode.window.showErrorMessage(
            fillTemplate(getStrings(vscode.env.language).debugPathNotFound, { path: target.fsPath }),
        );
        return;
    }
    await openTarget(controller, target);
}

/**
 * Asks which sample set to try, writes it into `audio-analyzer-samples/<set>` in a folder the user picks, and opens it
 * like any folder. The notice says where it is and what to try, and offers the guide to one's own recordings.
 */
async function openSamples(controller: AudioTargetController): Promise<void> {
    const strings = getStrings(vscode.env.language);
    const choice = await vscode.window.showQuickPick(SAMPLE_SETS.map(set => {
        const words = sampleSetText(set.id, strings);
        // Named by the tag the README and the guide use; typing the title or a word of the text finds it too.
        return { label: words.tag, description: words.title + (set.id === 'start' ? ` · ${strings.sampleStartHere}` : ''), detail: words.text, set };
    }), { placeHolder: strings.samplesPickSet, matchOnDescription: true, matchOnDetail: true });
    if (!choice) return;
    const set = choice.set;
    const picked = await vscode.window.showOpenDialog({
        canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
        openLabel: strings.samplesPickFolder, defaultUri: vscode.workspace.workspaceFolders?.[0]?.uri,
    });
    if (!picked?.[0]) return;
    const files = set.files();
    let folder: string;
    try {
        ({ folder } = await vscode.window.withProgress(
            { location: vscode.ProgressLocation.Notification, title: strings.samplesWriting },
            () => writeSampleFolder(picked[0].fsPath, files.map(file => ({ ...file, path: `${set.id}/${file.path}` }))),
        ));
    } catch (error) {
        reportOpenFailure(defaultTargetOpenHost, picked[0].fsPath, error);
        return;
    }
    const opened = path.join(folder, set.id);
    // A set's CSV (the inspection scores) comes attached, as in the browser: the folder's own, not the user's kept CSV.
    const csv = files.find(file => file.path.endsWith('.csv'));
    // Its first recordings become tracks and it shows what it was made to show, this once (sampleOpening.ts).
    const sampleOpening = sampleOpeningMessage(set, file => path.join(opened, file));
    await openTarget(controller, vscode.Uri.file(opened), defaultTargetOpenHost, {
        ...(csv ? { folderCsv: { name: path.basename(csv.path), text: new TextDecoder().decode(csv.bytes) } } : {}),
        ...(sampleOpening ? { sampleOpening } : {}),
    });
    const next = sampleSetText(set.id, strings).text;
    // The notice also offers the guide to what to record, so the samples' features can be tried on one's own data.
    void vscode.window.showInformationMessage(fillTemplate(strings.samplesWritten, { path: opened, next }), strings.ownDataGuide).then(answer => {
        if (answer === strings.ownDataGuide) void vscode.env.openExternal(vscode.Uri.parse(strings.ownDataGuideUrl));
    });
}

/** Why the host needs Python: an explicit command retries a failed environment check, a view does not. */
export type PythonNeed = 'command' | 'view';

export async function autoOpenDebugTarget(
    context: vscode.ExtensionContext,
    controller: AudioTargetController,
    autoSelectAllDirectoryFiles: boolean,
): Promise<void> {
    await Promise.resolve();
    const target = configuredDebugTarget(context);
    if (!target) { return; }
    try {
        await vscode.workspace.fs.stat(target);
        await controller.analyzeTarget(target, undefined, { autoSelectAllDirectoryFiles });
    } catch (error) {
        void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
    }
}

export function registerExtensionContributions(
    context: vscode.ExtensionContext,
    selectPythonEnvironment: () => Promise<void>,
    controller: AudioTargetController,
    /** Resolves false when the environment is not usable; the check has then shown its Install/Select prompt. */
    preparePython: (reason: PythonNeed) => Promise<boolean>,
): void {
    const strings = getStrings(vscode.env.language);
    const needPython = (reason: PythonNeed): void => { void preparePython(reason); };
    const welcomeDropTarget = new vscode.TreeItem(strings.welcomeDropLabel);
    welcomeDropTarget.description = strings.welcomeDropDescription;
    welcomeDropTarget.command = {
        command: 'audioWandasAnalyzer.analyzeFile',
        title: strings.welcomeDropCommand,
    };
    welcomeDropTarget.iconPath = new vscode.ThemeIcon('new-file');
    const welcomeSamples = new vscode.TreeItem(strings.welcomeSamplesLabel);
    welcomeSamples.description = strings.welcomeSamplesDescription;
    welcomeSamples.command = { command: 'audioWandasAnalyzer.openSamples', title: strings.welcomeSamplesLabel };
    welcomeSamples.iconPath = new vscode.ThemeIcon('beaker');

    const welcomeView = vscode.window.createTreeView('audioWandasAnalyzer.welcomeView', {
        treeDataProvider: {
            getTreeItem: (element: vscode.TreeItem) => element,
            getChildren: () => [welcomeDropTarget, welcomeSamples],
        },
        dragAndDropController: {
            dropMimeTypes: ['text/uri-list', 'application/vnd.code.tree.workbenchExplorerFiles'],
            dragMimeTypes: [],
            async handleDrop(_target, dataTransfer) {
                needPython('command');
                const uriList = await dataTransfer.get('text/uri-list')?.asString() ?? '';
                const uris = uriList
                    .split(/\r?\n/)
                    .filter((value) => value.trim() && !value.startsWith('#'))
                    .map((value) => vscode.Uri.parse(value.trim()));
                await openDroppedTargets(controller, uris);
            },
        },
    });

    if (welcomeView.visible) { needPython('view'); }

    context.subscriptions.push(
        welcomeView,
        welcomeView.onDidChangeVisibility((event) => {
            if (event.visible) { needPython('view'); }
        }),
        vscode.commands.registerCommand('audioWandasAnalyzer.analyzeFile', async () => {
            needPython('command');
            const selected = await pickAudioTarget();
            if (selected) { await openTarget(controller, selected); }
        }),
        vscode.commands.registerCommand('audioWandasAnalyzer.analyzeDebugFile', async () => {
            needPython('command');
            await analyzeDebugTarget(context, controller);
        }),
        vscode.commands.registerCommand(
            'audioWandasAnalyzer.analyzeThisTarget',
            async (contextUri?: vscode.Uri) => {
                needPython('command');
                const selected = contextUri ?? await pickAudioTarget();
                if (selected) { await openTarget(controller, selected); }
            },
        ),
        vscode.commands.registerCommand('audioWandasAnalyzer.openSamples', async () => {
            needPython('command');
            await openSamples(controller);
        }),
        vscode.commands.registerCommand(
            'audioWandasAnalyzer.selectPythonEnvironment',
            selectPythonEnvironment,
        ),
    );
}
