import * as path from 'path';
import * as vscode from 'vscode';
import { fileCountLabel, getStrings } from '../shared/i18n/strings';
import type { SampleOpeningMessage } from '../shared/samples/sampleOpeningMessage';
import { isDesktopSourceFile } from '../shared/utils/audioTarget';
import { openSamples } from './openSamples';
import { pickAudioTarget } from './targetDiscovery';
import { defaultTargetOpenHost, reportOpenFailure, type TargetOpenHost } from './targetOpenHost';

export interface AudioTargetController {
    analyzeTarget(
        uri: vscode.Uri,
        existingPanel?: vscode.WebviewPanel,
        options?: { folderCsv?: { name: string; text: string }; sampleOpening?: SampleOpeningMessage },
    ): Promise<void>;
    analyzeFiles(filePaths: string[], existingPanel?: vscode.WebviewPanel): Promise<void>;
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

/** Why the host needs Python: an explicit command retries a failed environment check, a view does not. */
export type PythonNeed = 'command' | 'view';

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
            await openSamples((folder, options) => openTarget(controller, folder, defaultTargetOpenHost, options));
        }),
        vscode.commands.registerCommand(
            'audioWandasAnalyzer.selectPythonEnvironment',
            selectPythonEnvironment,
        ),
    );
}
