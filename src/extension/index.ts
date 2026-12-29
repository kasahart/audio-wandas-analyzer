import * as path from 'node:path';
import * as vscode from 'vscode';
import { fillTemplate, getStrings } from '../shared/i18n/strings';
import { userErrorText } from '../shared/protocol/backendProtocol';
import { AnalysisOrchestrator } from './analysisOrchestrator';
import { ExportFlows } from './exportFlows';
import { registerExtensionContributions } from './extensionContributions';
import { PanelController } from './panelController';
import { ComparisonPanel } from '../webview/panels/ComparisonPanel';
import { PythonEnvironment, setStatusBarImporting } from './pythonEnvironment';
import { PythonBackendServer } from './pythonBackendServer';
import { CalibrationStore } from './calibrationStore';

const ANALYZER_VIEW_TYPE_PREFIX = 'audioWandasAnalyzer.';

/** True while any of the extension's webview panels (comparison or recipe charts) is open. */
function hasAnalyzerPanel(): boolean {
    return vscode.window.tabGroups.all.some(group => group.tabs.some(tab => (
        tab.input instanceof vscode.TabInputWebview && tab.input.viewType.includes(ANALYZER_VIEW_TYPE_PREFIX)
    )));
}

/** `calibration` is the activation's one calibration store; bootstrap.ts shares it with the calibration command. */
export function activate(context: vscode.ExtensionContext, calibration = new CalibrationStore(context)): void {
    let deactivated = false;
    if (context.extensionMode === vscode.ExtensionMode.Test) ComparisonPanel.enableTestHooks();
    const perfChannel = vscode.window.createOutputChannel('WaveGaze Audio Analyzer (perf)');
    const logPerf = (line: string): void => { perfChannel.appendLine(line); };
    const logChannel = vscode.window.createOutputChannel('WaveGaze Audio Analyzer', { log: true });
    const pythonEnvironment = new PythonEnvironment(context.extensionPath, context.globalStorageUri.fsPath);
    const pythonStatusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 10);
    pythonStatusBarItem.command = 'audioWandasAnalyzer.selectPythonEnvironment';
    const updateStatusBarVisibility = (): void => {
        if (hasAnalyzerPanel() || pythonEnvironment.getCurrentPythonEnvironmentState().status === 'warning') {
            pythonStatusBarItem.show();
        } else {
            pythonStatusBarItem.hide();
        }
    };
    const backend = new PythonBackendServer(context.extensionPath, () => pythonEnvironment.backendInvocation(), (line) => {
        if (line.startsWith('[ts]')) {
            logPerf(line);
            return;
        }
        logPerf(`[py] ${line.startsWith('[perf]') ? line.slice(7) : line}`);
    }, () => {
        if (!deactivated) { pythonEnvironment.backendStarted(pythonStatusBarItem); }
    }, {
        current: filePath => ({ calibrationProfile: calibration.profile(filePath), analysisRevision: calibration.analysisRevision(filePath) }),
        discardStale: async (filePath, error, attempted) => attempted.calibrationProfile !== undefined
            && calibration.discardStale(filePath, error, attempted.calibrationProfile),
        analysed: async (filePath, applied, sourceContentId) => {
            await calibration.contentRead(filePath, applied.calibrationProfile, sourceContentId);
        },
    }, {
        log: line => { logChannel.warn(line); },
        crashed: error => {
            logChannel.error(error.message);
            if (deactivated) { return; }
            pythonEnvironment.setStatusBarWarning(pythonStatusBarItem, pythonEnvironment.interpreterLabel(), fillTemplate(getStrings(vscode.env.language).pyTooltipBackendStopped, { message: userErrorText(error, getStrings(vscode.env.language)).replace(/[.。]$/u, '') }));
        },
    });
    const analysis = new AnalysisOrchestrator(backend, logPerf);
    const exports = new ExportFlows(backend);

    // Nothing touches Python until the user does something that needs it, so opening a window stays free.
    type PythonPreparation = 'idle' | 'checking' | 'ready' | 'failed';
    let preparation: PythonPreparation = 'idle';
    // The selection (getPythonCommand) the preparation is for; the interpreter it found is interpreterInUse().
    let preparedCommand: string | undefined;
    let defaultInterpreterLookup: Promise<unknown> | undefined;
    // The check→install→warmup run for `preparedCommand`; resolves to whether its dependencies are importable.
    let preparationTask: Promise<boolean> = Promise.resolve(true);
    let preparationGeneration = 0;
    // A page opened before the packages were installed shows nothing: it is opened again the first time Python is ready.
    let readyOnce = false, openedWithoutPython = false;

    const runPythonPreparation = async (pythonCommand: string, generation: number): Promise<boolean> => {
        const isCurrent = (): boolean => generation === preparationGeneration;
        // Tries the selection's candidates in order (on its own, a chosen interpreter; else the OS's fallback commands).
        const dependenciesReady = await pythonEnvironment.checkAndPromptInstallDependencies(pythonEnvironment.getPythonCandidates(), pythonStatusBarItem);
        if (deactivated) { return dependenciesReady; }
        // The prompt switched interpreters or started a newer check (Create .venv and Install, Select Environment,
        // even of the same interpreter): what a waiting analysis needs is that preparation, not this one's answer.
        if (!isCurrent() || pythonEnvironment.getPythonCommand() !== pythonCommand) { return preparePython(false); }
        if (!dependenciesReady) {
            preparation = 'failed';
            return false;
        }
        setStatusBarImporting(pythonStatusBarItem, pythonEnvironment.interpreterLabel());
        try {
            await backend.warmup();
            if (deactivated) { return true; }
            if (isCurrent()) {
                preparation = 'ready';
                pythonEnvironment.setStatusBarNormal(pythonStatusBarItem, pythonEnvironment.interpreterLabel());
                const again = !readyOnce && openedWithoutPython;
                readyOnce = true;
                // (Later, only what was asked for while it was not ready is read: the pages stay as the user has them.)
                void (again ? panelController.openAgain() : panelController.readWhatPythonCouldNot())
                    .catch(error => { logChannel.error(`${again ? 'Opening the pages again' : 'Reading what Python could not'} failed: ${String(error)}`); });
            }
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            logPerf(`[ts] backend warmup failed error=${message}`);
            if (isCurrent()) {
                preparation = 'failed';
                pythonEnvironment.setStatusBarWarning(
                    pythonStatusBarItem,
                    pythonEnvironment.interpreterLabel(),
                    fillTemplate(getStrings(vscode.env.language).pyTooltipBackendFailed, { message }),
                );
            }
        }
        // The packages are there; a failed warmup is reported by the analysis that respawns the backend.
        return true;
    };
    const warmPythonBackend = (pythonCommand: string): Promise<boolean> => {
        preparation = 'checking';
        preparedCommand = pythonCommand;
        preparationGeneration += 1;
        preparationTask = runPythonPreparation(pythonCommand, preparationGeneration);
        return preparationTask;
    };

    /**
     * Checks the environment and starts the backend once per interpreter. `retryFailed` is set for explicit user
     * commands, so a fixed environment (e.g. packages installed in a terminal) is picked up without a restart.
     */
    const preparePython = async (retryFailed: boolean): Promise<boolean> => {
        defaultInterpreterLookup ??= pythonEnvironment.refreshDefaultInterpreter();
        await defaultInterpreterLookup;
        if (deactivated) { return false; }
        const pythonCommand = pythonEnvironment.getPythonCommand();
        if (preparedCommand === pythonCommand) {
            if (preparation === 'ready') { analysis.warmup(); }
            if (preparation !== 'failed' || !retryFailed) { return preparationTask; }
        }
        return warmPythonBackend(pythonCommand);
    };
    const restartPython = (): void => {
        backend.dispose();
        const pythonCommand = pythonEnvironment.getPythonCommand();
        pythonEnvironment.setStatusBarNormal(pythonStatusBarItem, pythonEnvironment.interpreterLabel());
        if (preparation === 'idle') { return; }
        void warmPythonBackend(pythonCommand);
    };

    const analyzeFiles: AnalysisOrchestrator['analyzeFiles'] = async (filePaths, ...rest) => {
        // Wait for the check (and any install the user accepts) so the backend never spawns without wandas.
        // When the environment is not usable, the check has already shown its Install/Select prompt; each
        // file becomes an error track saying so, as a backend that failed to start would. The track carries the
        // file's current revision, or the panel would take it as stale and ask again without end.
        if (!await preparePython(false)) {
            const message = getStrings(vscode.env.language).analysisPythonNotReady;
            return filePaths.map(filePath => ({
                filePath, fileName: path.basename(filePath), sampleRateHz: 0, durationSeconds: 0, channelCount: 0,
                sampleCount: 0, channels: [], analysisRevision: calibration.analysisRevision(filePath), error: message, pythonNotReady: true,
            }));
        }
        const generation = preparationGeneration;
        const results = await analysis.analyzeFiles(filePaths, ...rest);
        // The interpreter was changed meanwhile, which stopped the backend: what failed is asked of the new one.
        const failed = generation === preparationGeneration ? [] : results.filter(result => result.error).map(result => result.filePath);
        if (!failed.length) { return results; }
        const again = new Map((await analyzeFiles(failed, ...rest)).map(result => [result.filePath, result]));
        return results.map(result => again.get(result.filePath) ?? result);
    };
    const panelController = new PanelController(context, backend, {
        analyzeFiles,
        warmup: () => { void preparePython(false); },
    }, exports, calibration, pythonEnvironment);

    context.subscriptions.push(
        pythonStatusBarItem,
        panelController,
        { dispose: () => {
            deactivated = true;
            backend.dispose();
        } },
        perfChannel,
        logChannel,
        pythonEnvironment,
        vscode.window.tabGroups.onDidChangeTabs(updateStatusBarVisibility),
        pythonEnvironment.onDidChangePythonEnvironmentState(state => {
            if (state.status === 'warning') { openedWithoutPython = true; }
            updateStatusBarVisibility();
        }),
        pythonEnvironment.onInstallingPackages(ended => { backend.restUntil(ended); }),
        pythonEnvironment.onDidReselectPythonCommand(() => {
            backend.dispose();
            void warmPythonBackend(pythonEnvironment.getPythonCommand());
        }),
        pythonEnvironment.onDidChangeDefaultInterpreter(() => {
            if (preparedCommand !== pythonEnvironment.getPythonCommand()) { restartPython(); }
        }),
        // Trust makes the workspace's pythonCommand value and its interpreters usable, so look again.
        vscode.workspace.onDidGrantWorkspaceTrust(() => {
            defaultInterpreterLookup = pythonEnvironment.refreshDefaultInterpreter();
            void defaultInterpreterLookup.then(() => {
                if (!deactivated) { restartPython(); }
            });
        }),
        vscode.workspace.onDidChangeConfiguration((event) => {
            if (event.affectsConfiguration('audioWandasAnalyzer.pythonCommand')) {
                restartPython();
            } else if (event.affectsConfiguration('audioWandasAnalyzer.cacheMemoryMb')) {
                // The cache budget is read when the backend spawns, so only a restart applies it.
                backend.dispose();
                if (preparation === 'ready') { analysis.warmup(); }
            }
        }),
    );
    registerExtensionContributions(
        context,
        () => pythonEnvironment.selectPythonEnvironment(pythonStatusBarItem),
        panelController,
        (reason) => preparePython(reason === 'command'),
    );

    try {
        // eslint-disable-next-line @typescript-eslint/no-require-imports
        const { registerWorkspaceTests } = require('../testing/workspaceTests') as typeof import('../testing/workspaceTests');
        registerWorkspaceTests(context);
    } catch {
        // The compiler-backed workspace test provider is development-only and is not packaged in the VSIX.
    }

    pythonEnvironment.setStatusBarNormal(pythonStatusBarItem, pythonEnvironment.interpreterLabel());
    updateStatusBarVisibility();
}

export function deactivate(): void {}
