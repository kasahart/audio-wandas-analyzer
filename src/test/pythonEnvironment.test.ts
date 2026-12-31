import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test, { after, type TestContext } from 'node:test';
import { testPythonCommand } from './helpers/python';

// These tests decide which interpreter is offered, and an activated virtual environment (VIRTUAL_ENV) is one of the
// candidates. The developer's own, or CI's, must not reach them: each test that needs one sets VIRTUAL_ENV itself and
// puts back what it found, so here the file starts without one and the developer's is restored when it ends.
const developerVirtualEnv = process.env['VIRTUAL_ENV'];
delete process.env['VIRTUAL_ENV'];
after(() => { if (developerVirtualEnv !== undefined) process.env['VIRTUAL_ENV'] = developerVirtualEnv; });

/** This repository, which is the extension's folder when it runs from source. */
const EXTENSION_PATH = path.resolve(__dirname, '..', '..');
const NO_STORAGE = path.join(EXTENSION_PATH, 'no-storage');

type FakeProcess = EventEmitter & { stdout: EventEmitter; stderr: EventEmitter; killed: boolean; kill(): void };

function fakeProcess(script?: (proc: FakeProcess) => void): FakeProcess {
    const proc = new EventEmitter() as FakeProcess;
    proc.stdout = new EventEmitter();
    proc.stderr = new EventEmitter();
    proc.killed = false;
    proc.kill = () => {
        proc.killed = true;
        process.nextTick(() => proc.emit('close', null, 'SIGTERM'));
    };
    if (script) { process.nextTick(() => script(proc)); }
    return proc;
}

function checkOutput(missing: string[], externallyManaged = false, newer: string[] = [], inVirtualEnv = false): string {
    return `${JSON.stringify({ missing, newer, inVirtualEnv, externallyManaged })}\n`;
}

function statusItem() {
    return {
        text: '',
        tooltip: '',
        backgroundColor: undefined as unknown,
        showCalls: 0,
        show() { this.showCalls += 1; },
    };
}

/** A venv's interpreter in the host layout: bin/python on POSIX, Scripts\\python.exe on Windows. */
function venvInterpreter(venvPath: string): string {
    return process.platform === 'win32' ? path.join(venvPath, 'Scripts', 'python.exe') : path.join(venvPath, 'bin', 'python');
}

function makeVenv(venvPath: string): void {
    mkdirSync(path.dirname(venvInterpreter(venvPath)), { recursive: true });
    writeFileSync(venvInterpreter(venvPath), '');
}

function makeWorkspace(venvs: string[] = []): string {
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-python-env-'));
    for (const venv of venvs) makeVenv(path.join(root, venv));
    return root;
}

function loadPythonEnvironmentModule(options: {
    showQuickPickResult?: unknown;
    showOpenDialogResult?: Array<{ fsPath: string }>;
    /** Answers to successive warning notifications; undefined dismisses. */
    warningAnswers?: Array<string | undefined>;
    errorAnswers?: Array<string | undefined>;
    workspaceFolderRoot?: string;
    currentPythonCommand?: string;
    pythonExtensionPath?: string;
    cancelProgress?: boolean;
    /** vscode.workspace.isTrusted; Restricted Mode when false. */
    trusted?: boolean;
    /** A pythonCommand stored in the workspace settings, which Restricted Mode ignores. */
    workspacePythonCommand?: string;
    /** Runs after a warning's buttons are chosen and before it is answered. */
    onWarning?: () => void;
    /** Runs after the environments are listed and before one is picked. */
    onPick?: () => void;
    /** The extension's own storage (globalStorageUri), where the shared environment is. */
    storagePath?: string;
    spawnImpl?: (...args: unknown[]) => FakeProcess;
    /** The OS whose fallback commands PythonEnvironment tries (pythonInterpreter.ts fallbackPythonCommands). */
    platform?: NodeJS.Platform;
    /** VS Code cannot write the settings of this target (a file with a syntax error, or read-only). */
    settingsNotWritten?: 'global' | 'workspace';
}) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const NodeModule = require('node:module') as {
        _load: (request: string, parent: unknown, isMain: boolean) => unknown;
    };
    const originalLoad = NodeModule._load;
    const updates: Array<{ key: string; value: string | undefined; target: unknown }> = [];
    const warningMessages: string[] = [];
    const warningButtons: string[][] = [];
    const errorMessages: string[] = [];
    const errorButtons: string[][] = [];
    const infoMessages: string[] = [];
    const executedCommands: string[] = [];
    const logText: string[] = [];
    const progressTitles: string[] = [];
    const themeColors: string[] = [];
    const quickPickCalls: Array<{ items: unknown[]; options: unknown }> = [];
    const openDialogCalls: unknown[] = [];
    const openedExternal: string[] = [];
    const warningAnswers = [...(options.warningAnswers ?? [])];
    const errorAnswers = [...(options.errorAnswers ?? [])];
    class EventEmitter<T> {
        private listeners: Array<(event: T) => void> = [];

        event = (listener: (event: T) => void) => {
            this.listeners.push(listener);
            return {
                dispose: () => {
                    this.listeners = this.listeners.filter((entry) => entry !== listener);
                },
            };
        };

        fire(data: T) {
            this.listeners.forEach((listener) => {
                listener(data);
            });
        }
    }

    const vscodeStub = {
        env: {
            language: 'en',
            openExternal: async (uri: { value: string }) => {
                openedExternal.push(uri.value);
                return true;
            },
        },
        Uri: { parse: (value: string) => ({ value }) },
        window: {
            showQuickPick: async (items: unknown[], quickPickOptions: unknown) => {
                quickPickCalls.push({ items, options: quickPickOptions });
                options.onPick?.();
                return options.showQuickPickResult;
            },
            showOpenDialog: async (openDialogOptions: unknown) => {
                openDialogCalls.push(openDialogOptions);
                return options.showOpenDialogResult;
            },
            showWarningMessage: async (message: string, ...buttons: string[]) => {
                warningMessages.push(message);
                warningButtons.push(buttons);
                options.onWarning?.();
                return warningAnswers.shift();
            },
            showInformationMessage: async (message: string) => {
                infoMessages.push(message);
                return undefined;
            },
            showErrorMessage: async (message: string, ...buttons: string[]) => {
                errorMessages.push(message);
                errorButtons.push(buttons);
                return errorAnswers.shift();
            },
            createOutputChannel: () => ({
                append: (value: string) => { logText.push(value); },
                appendLine: (value: string) => { logText.push(`${value}\n`); },
                show() {},
                dispose() {},
            }),
            withProgress: async (
                progressOptions: { title: string },
                task: (progress: unknown, token: unknown) => Promise<unknown>,
            ) => {
                progressTitles.push(progressOptions.title);
                const listeners: Array<() => void> = [];
                const token = {
                    isCancellationRequested: false,
                    onCancellationRequested: (listener: () => void) => {
                        listeners.push(listener);
                        return { dispose() {} };
                    },
                };
                const running = task({ report() {} }, token);
                if (options.cancelProgress) {
                    setImmediate(() => {
                        token.isCancellationRequested = true;
                        listeners.forEach(listener => listener());
                    });
                }
                return running;
            },
        },
        commands: {
            executeCommand: async (command: string) => {
                executedCommands.push(command);
                return undefined;
            },
        },
        extensions: {
            getExtension: (id: string) => (id === 'ms-python.python' && options.pythonExtensionPath
                ? {
                    isActive: true,
                    exports: {
                        environments: {
                            getActiveEnvironmentPath: () => ({ id: 'selected', path: options.pythonExtensionPath }),
                            onDidChangeActiveEnvironmentPath: () => ({ dispose() {} }),
                        },
                    },
                }
                : undefined),
        },
        workspace: {
            isTrusted: options.trusted ?? true,
            workspaceFolders: options.workspaceFolderRoot
                ? [{ uri: { fsPath: options.workspaceFolderRoot } }]
                : undefined,
            getConfiguration: () => ({
                get: <T>(_key: string, defaultValue: T) => {
                    return (options.currentPythonCommand as T | undefined) ?? defaultValue;
                },
                inspect: () => ({ globalValue: options.currentPythonCommand, workspaceValue: options.workspacePythonCommand }),
                update: async (key: string, value: string | undefined, target: unknown) => {
                    if (target === options.settingsNotWritten) throw new Error('Unable to write into settings.json');
                    updates.push({ key, value, target });
                },
            }),
        },
        ThemeColor: class {
            id: string;

            constructor(id: string) {
                this.id = id;
                themeColors.push(id);
            }
        },
        EventEmitter,
        ConfigurationTarget: {
            Global: 'global',
            Workspace: 'workspace',
        },
        QuickPickItemKind: {
            Separator: -1,
        },
        ProgressLocation: {
            Notification: 15,
        },
    };

    NodeModule._load = function patchedLoad(request: string, parent: unknown, isMain: boolean): unknown {
        if (request === 'vscode') {
            return vscodeStub;
        }

        if (request === 'child_process') {
            return {
                spawn: options.spawnImpl ?? (() => {
                    throw new Error('spawn should not be called in this test');
                }),
            };
        }

        return originalLoad.call(this, request, parent, isMain);
    };

    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pythonEnvironmentModule = require('../extension/pythonEnvironment') as typeof import('../extension/pythonEnvironment');

    return {
        pythonEnvironmentModule,
        pythonEnvironment: new pythonEnvironmentModule.PythonEnvironment(EXTENSION_PATH, options.storagePath ?? NO_STORAGE, options.platform),
        updates,
        warningMessages,
        warningButtons,
        errorMessages,
        errorButtons,
        infoMessages,
        executedCommands,
        log: () => logText.join(''),
        progressTitles,
        themeColors,
        quickPickCalls,
        openDialogCalls,
        openedExternal,
        restore: () => {
            NodeModule._load = originalLoad;
            // The modules captured this harness's vscode stub, so the next harness loads them afresh.
            for (const name of ['pythonEnvironment', 'notify']) { delete require.cache[require.resolve(`../extension/${name}`)]; }
        },
    };
}

/** The one notification when no candidate interpreter runs (strings.ts pyNoInterpreterRuns). */
function noInterpreterRuns(tried: string): string {
    return `No Python interpreter could be run. Tried: ${tried}. Set audioWandasAnalyzer.pythonCommand to a Python environment folder or interpreter (Select Environment does it), or try the browser version, which needs no Python.`;
}

/** Lets the fire-and-forget notification handlers (button actions) settle. */
async function settle(): Promise<void> {
    for (let index = 0; index < 5; index++) { await new Promise(resolve => setImmediate(resolve)); }
}

test('setStatusBarNormal clears warning state without forcing the item visible', () => {
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({});
    const item = { ...statusItem(), backgroundColor: 'warning' as unknown };

    try {
        pythonEnvironment.setStatusBarNormal(item as never, '.venv/bin/python');
        assert.equal(item.text, 'Python: .venv/bin/python');
        assert.equal(item.tooltip, 'Click to select the Python environment');
        assert.equal(item.backgroundColor, undefined);
        assert.equal(item.showCalls, 0);
    } finally {
        restore();
    }
});

test('the status bar draws no icon from an interpreter path: only the warning is one', () => {
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({});
    const item = statusItem();
    const plain = 'Python: /data/$\u200B(flame)/bin/python';

    try {
        pythonEnvironment.setStatusBarNormal(item as never, '/data/$(flame)/bin/python');
        assert.equal(item.text, plain);
        assert.equal(pythonEnvironment.getCurrentPythonEnvironmentState().pythonCommand, '/data/$(flame)/bin/python');
        pythonEnvironment.setStatusBarWarning(item as never, '/data/$(flame)/bin/python');
        assert.equal(item.text, `${plain} $(warning)`);
    } finally {
        restore();
    }
});

test('setStatusBarImporting shows background module import progress', () => {
    const { pythonEnvironmentModule, restore } = loadPythonEnvironmentModule({});
    const item = { ...statusItem(), backgroundColor: 'warning' as unknown };

    try {
        pythonEnvironmentModule.setStatusBarImporting(item as never, '.venv/bin/python');
        assert.equal(item.text, '$(sync~spin) Python: importing modules');
        assert.equal(item.tooltip, 'Importing the Python analysis modules in the background.\n.venv/bin/python');
        assert.equal(item.backgroundColor, undefined);
    } finally {
        restore();
    }
});

test('setStatusBarNormal updates the shared Python environment state', () => {
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({});
    const emittedStates: Array<{ pythonCommand: string; status: string; tooltip: string }> = [];
    const disposable = pythonEnvironment.onDidChangePythonEnvironmentState((state) => {
        emittedStates.push(state);
    });

    try {
        pythonEnvironment.setStatusBarNormal(statusItem() as never, '.venv/bin/python');
        const expected = {
            pythonCommand: '.venv/bin/python',
            status: 'normal',
            tooltip: 'Click to select the Python environment',
        };
        assert.deepEqual(pythonEnvironment.getCurrentPythonEnvironmentState(), expected);
        assert.deepEqual(emittedStates, [expected]);
    } finally {
        disposable.dispose();
        restore();
    }
});

test('setStatusBarWarning applies warning styling, icon, and tooltip and shows the item', () => {
    const { pythonEnvironment, themeColors, restore } = loadPythonEnvironmentModule({});
    const item = statusItem();

    try {
        pythonEnvironment.setStatusBarWarning(item as never, 'python3', 'Interpreter missing');
        assert.equal(item.text, 'Python: python3 $(warning)');
        assert.equal(item.tooltip, 'Interpreter missing');
        assert.deepEqual(themeColors, ['statusBarItem.warningBackground']);
        assert.equal(item.showCalls, 1);
        assert.ok(item.backgroundColor);
    } finally {
        restore();
    }
});

test('setStatusBarWarning updates the shared Python environment state', () => {
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({});
    const emittedStates: Array<{ pythonCommand: string; status: string; tooltip: string }> = [];
    const disposable = pythonEnvironment.onDidChangePythonEnvironmentState((state) => {
        emittedStates.push(state);
    });

    try {
        pythonEnvironment.setStatusBarWarning(statusItem() as never, 'python3', 'Interpreter missing');
        const expected = { pythonCommand: 'python3', status: 'warning', tooltip: 'Interpreter missing' };
        assert.deepEqual(pythonEnvironment.getCurrentPythonEnvironmentState(), expected);
        assert.deepEqual(emittedStates, [expected]);
    } finally {
        disposable.dispose();
        restore();
    }
});

test('status bar texts follow the VS Code display language', () => {
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({});
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const vscode = require('vscode') as { env: { language: string } };
    const item = statusItem();

    try {
        vscode.env.language = 'ja';
        pythonEnvironment.setStatusBarNormal(item as never, 'python3');
        assert.equal(item.tooltip, 'クリックして Python 環境を選択');
    } finally {
        vscode.env.language = 'en';
        restore();
    }
});

test('resolvePythonCommand maps virtual environment folders and keeps existing interpreter values', () => {
    const { pythonEnvironmentModule, restore } = loadPythonEnvironmentModule({});

    try {
        assert.equal(pythonEnvironmentModule.resolvePythonCommand('.venv', 'linux'), '.venv/bin/python');
        assert.equal(pythonEnvironmentModule.resolvePythonCommand('venv', 'linux'), 'venv/bin/python');
        assert.equal(pythonEnvironmentModule.resolvePythonCommand('.venv', 'linux', '/workspace/project'), '/workspace/project/.venv/bin/python');
        assert.equal(pythonEnvironmentModule.resolvePythonCommand('C:\\work\\.venv', 'win32'), 'C:\\work\\.venv\\Scripts\\python.exe');
        assert.equal(pythonEnvironmentModule.resolvePythonCommand('.venv/bin/python', 'linux'), '.venv/bin/python');
        assert.equal(pythonEnvironmentModule.resolvePythonCommand('.venv/bin/python', 'linux', '/workspace/project'), '/workspace/project/.venv/bin/python');
        assert.equal(pythonEnvironmentModule.resolvePythonCommand('python3', 'linux'), 'python3');
    } finally {
        restore();
    }
});

test('getPythonCommand prefers the explicit setting, then the Python extension, then VIRTUAL_ENV', async () => {
    const root = makeWorkspace(['active-env']);
    const originalVirtualEnv = process.env['VIRTUAL_ENV'];
    process.env['VIRTUAL_ENV'] = path.join(root, 'active-env');
    try {
        const explicit = loadPythonEnvironmentModule({ currentPythonCommand: '.venv', pythonExtensionPath: '/opt/py/bin/python' });
        try {
            await explicit.pythonEnvironment.refreshDefaultInterpreter();
            assert.equal(explicit.pythonEnvironment.getPythonCommand(), '.venv');
        } finally {
            explicit.restore();
        }

        const fromExtension = loadPythonEnvironmentModule({ pythonExtensionPath: '/opt/py/bin/python' });
        try {
            assert.equal(await fromExtension.pythonEnvironment.refreshDefaultInterpreter(), true);
            assert.equal(fromExtension.pythonEnvironment.getPythonCommand(), '/opt/py/bin/python');
        } finally {
            fromExtension.restore();
        }

        const fromVirtualEnv = loadPythonEnvironmentModule({});
        try {
            assert.equal(fromVirtualEnv.pythonEnvironment.getPythonCommand(), path.join(root, 'active-env'));
        } finally {
            fromVirtualEnv.restore();
        }

        process.env['VIRTUAL_ENV'] = path.join(root, 'deleted-env');
        const staleVirtualEnv = loadPythonEnvironmentModule({ platform: 'linux' });
        try {
            assert.equal(staleVirtualEnv.pythonEnvironment.getPythonCommand(), 'python3');
        } finally {
            staleVirtualEnv.restore();
        }
    } finally {
        if (originalVirtualEnv === undefined) { delete process.env['VIRTUAL_ENV']; } else { process.env['VIRTUAL_ENV'] = originalVirtualEnv; }
        rmSync(root, { recursive: true, force: true });
    }
});

test('selectPythonEnvironment lists only environments that exist, plus create and browse', async () => {
    const root = makeWorkspace(['venv']);
    const { pythonEnvironment, quickPickCalls, restore } = loadPythonEnvironmentModule({
        workspaceFolderRoot: root,
        pythonExtensionPath: '/opt/py/bin/python',
    });

    try {
        await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        assert.deepEqual(quickPickCalls, [{
            items: [
                { label: '/opt/py/bin/python', description: 'Selected in the Python extension', pythonCommand: '/opt/py/bin/python' },
                { label: 'venv', description: 'Virtual environment in this workspace', pythonCommand: 'venv' },
                { label: 'Other', kind: -1 },
                {
                    label: '$(add) Create Environment (about 570 MB)',
                    detail: 'Made once in the extension\'s own storage and used for every folder',
                    action: 'shared',
                },
                {
                    label: '$(add) Create .venv and install packages',
                    detail: 'Runs python -m venv .venv in the workspace and installs the required packages',
                    action: 'create-venv',
                },
                { label: '$(folder) Browse...', action: 'browse' },
            ],
            options: { placeHolder: 'Select the Python environment for WaveGaze Audio Analyzer' },
        }]);
    } finally {
        restore();
        rmSync(root, { recursive: true, force: true });
    }
});

test('with packages missing the list offers to install them into the environment in use, one chosen by hand too (#1384)', async () => {
    const { pythonEnvironment, quickPickCalls, updates, restore } = loadPythonEnvironmentModule({
        currentPythonCommand: '/opt/mine/bin/python',
        platform: 'linux',
        warningAnswers: [undefined],
        showQuickPickResult: { action: 'install' },
        spawnImpl: () => fakeProcess((proc) => {
            proc.stdout.emit('data', Buffer.from(checkOutput(['wandas>=0.16.0'])));
            proc.emit('close', 0);
        }),
    });
    const FIX = 'Fix: environmentChoices and selectPythonEnvironment in src/extension/pythonEnvironment.ts';
    const reselected: string[] = [];
    pythonEnvironment.onDidReselectPythonCommand(command => { reselected.push(command); });
    const shown = async (): Promise<Array<{ label: string; description?: string }>> => {
        await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        return (quickPickCalls.at(-1) as { items: Array<{ label: string; description?: string }> }).items;
    };
    try {
        const ready = await shown();
        assert.deepEqual([ready[0].label, ready[0].description], ['/opt/mine/bin/python', 'Current'], FIX);
        assert.ok(!ready.some(item => item.label.includes('Install')), 'nothing is missing: no such item');
        reselected.length = 0;
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies('/opt/mine/bin/python', statusItem() as never), false);
        const missing = await shown();
        assert.equal(missing[0].label, '$(cloud-download) Install the packages...', FIX);
        assert.match(missing[0].description ?? '', /mine/u);
        // Chosen, the environment is checked again: its notification has the Install button.
        assert.deepEqual(reselected, ['/opt/mine/bin/python'], FIX);
        assert.deepEqual(updates, [], 'the setting stays');
    } finally {
        restore();
    }
});

test('the list marks the environment in use by where its path leads, and has the system\'s Python once it was found running (#1390)', async (t) => {
    const FIX = 'Fix: environmentChoices in src/extension/pythonEnvironment.ts';
    const root = makeWorkspace(['.venv']);
    t.after(() => { rmSync(root, { recursive: true, force: true }); });
    type Shown = { items: Array<{ label: string; description?: string }> };
    const absolute = loadPythonEnvironmentModule({ workspaceFolderRoot: root, currentPythonCommand: path.join(root, '.venv') });
    try {
        await absolute.pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        const { items } = absolute.quickPickCalls[0] as Shown;
        assert.deepEqual([items[0].label, items[0].description], ['.venv', 'Current · Virtual environment in this workspace'], FIX);
    } finally {
        absolute.restore();
    }
    const system = loadPythonEnvironmentModule({
        platform: 'linux',
        showQuickPickResult: { action: 'current' },
        warningAnswers: [undefined],
        spawnImpl: () => fakeProcess((proc) => {
            proc.stdout.emit('data', Buffer.from(checkOutput(['wandas>=0.16.0'], true)));
            proc.emit('close', 0);
        }),
    });
    const reselected: string[] = [];
    system.pythonEnvironment.onDidReselectPythonCommand(command => { reselected.push(command); });
    try {
        await system.pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        assert.ok(!(system.quickPickCalls[0] as Shown).items.some(item => item.description === 'Current'), 'not checked yet: it may not run');
        reselected.length = 0;
        await system.pythonEnvironment.checkAndPromptInstallDependencies(system.pythonEnvironment.getPythonCandidates(), statusItem() as never);
        await system.pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        const { items } = system.quickPickCalls[1] as Shown;
        assert.deepEqual([items[0].label, items[0].description], ['python3', 'Current'], FIX);
        assert.ok(!items.some(item => item.label.includes('Install the packages')), `${FIX}: the operating system's Python takes no packages`);
        assert.deepEqual([reselected, system.updates], [['python3'], []], 'the one in use is checked again, and the setting stays unset');
    } finally {
        system.restore();
    }
});

test('selectPythonEnvironment updates workspace pythonCommand from quick pick environment folder', async () => {
    const { pythonEnvironment, updates, restore } = loadPythonEnvironmentModule({
        showQuickPickResult: { label: '.venv', pythonCommand: '.venv' },
        workspaceFolderRoot: '/workspace/project',
        currentPythonCommand: 'python3',
    });

    try {
        await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        assert.deepEqual(updates, [{ key: 'pythonCommand', value: '.venv', target: 'workspace' }]);
    } finally {
        restore();
    }
});

test('selectPythonEnvironment reports the selected environment when it is already configured', async () => {
    const { pythonEnvironment, updates, restore } = loadPythonEnvironmentModule({
        showQuickPickResult: { label: '.venv', pythonCommand: '.venv' },
        currentPythonCommand: '.venv',
    });
    const reselected: string[] = [];
    const subscription = pythonEnvironment.onDidReselectPythonCommand(command => { reselected.push(command); });

    try {
        await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        assert.deepEqual(reselected, ['.venv']);
        assert.deepEqual(updates, []);
    } finally {
        subscription.dispose();
        restore();
    }
});

test('selectPythonEnvironment falls back to global config for browsed environment folder without workspace', async (t) => {
    const chosen = makeWorkspace(['custom-env']);
    t.after(() => { rmSync(chosen, { recursive: true, force: true }); });
    const { pythonEnvironment, updates, openDialogCalls, restore } = loadPythonEnvironmentModule({
        showQuickPickResult: { label: '$(folder) Browse...', action: 'browse' },
        showOpenDialogResult: [{ fsPath: path.join(chosen, 'custom-env') }],
        currentPythonCommand: 'python3',
    });

    try {
        await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        assert.deepEqual(updates, [{ key: 'pythonCommand', value: path.join(chosen, 'custom-env'), target: 'global' }]);
        assert.deepEqual(openDialogCalls, [{
            canSelectMany: false,
            canSelectFiles: false,
            canSelectFolders: true,
            openLabel: 'Select Python environment',
        }]);
    } finally {
        restore();
    }
});

test('Browse takes the folder Python is installed in, and a folder without Python is not stored: the dialog is offered again (#1394)', async (t) => {
    const root = mkdtempSync(path.join(os.tmpdir(), 'awa-browse-'));
    t.after(() => { rmSync(root, { recursive: true, force: true }); });
    // python.org's own folder on Windows: named like an interpreter, with python.exe directly in it.
    const installed = path.join(root, 'Python312'), empty = path.join(root, 'recordings');
    mkdirSync(path.join(installed, 'bin'), { recursive: true });
    mkdirSync(empty);
    writeFileSync(process.platform === 'win32' ? path.join(installed, 'python.exe') : path.join(installed, 'bin', 'python3'), '');
    const FIX = 'Fix: browseForPython in src/extension/pythonEnvironment.ts, resolvePythonCommand in src/extension/pythonInterpreter.ts';
    for (const { folder, answers, stored, dialogs } of [
        { folder: installed, answers: [], stored: [installed], dialogs: 1 },
        { folder: empty, answers: ['Browse...', undefined], stored: [], dialogs: 2 },
    ]) {
        const { pythonEnvironment, updates, warningMessages, openDialogCalls, restore } = loadPythonEnvironmentModule({
            showQuickPickResult: { label: '$(folder) Browse...', action: 'browse' }, showOpenDialogResult: [{ fsPath: folder }], warningAnswers: answers,
        });
        try {
            await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
            assert.deepEqual(updates.map(update => update.value), stored, FIX);
            assert.equal(openDialogCalls.length, dialogs, FIX);
            assert.equal(warningMessages.length, answers.length);
            if (answers.length) { assert.match(warningMessages[0], /^No Python in this folder: .*recordings/u); }
        } finally {
            restore();
        }
    }
});

test('in Restricted Mode the pick is saved to the user settings, and the user is told so', async (t) => {
    const chosen = path.join(makeWorkspace(['audio']), 'audio');
    t.after(() => { rmSync(path.dirname(chosen), { recursive: true, force: true }); });
    const { pythonEnvironment, updates, infoMessages, restore } = loadPythonEnvironmentModule({
        showQuickPickResult: { label: '$(folder) Browse...', action: 'browse' },
        showOpenDialogResult: [{ fsPath: chosen }],
        workspaceFolderRoot: '/workspace/project',
        trusted: false,
    });

    try {
        await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        assert.deepEqual(updates, [{ key: 'pythonCommand', value: chosen, target: 'global' }]);
        assert.deepEqual(infoMessages, [`This workspace is in Restricted Mode, so ${chosen} was saved to your user settings.`]);
    } finally {
        restore();
    }
});

test('in Restricted Mode no interpreter from inside the workspace is offered or used', async () => {
    const root = makeWorkspace(['.venv', 'active-env']);
    const originalVirtualEnv = process.env['VIRTUAL_ENV'];
    process.env['VIRTUAL_ENV'] = path.join(root, 'active-env');
    const { pythonEnvironment, quickPickCalls, restore } = loadPythonEnvironmentModule({
        workspaceFolderRoot: root,
        pythonExtensionPath: path.join(root, '.venv', 'bin', 'python'),
        workspacePythonCommand: '.venv',
        trusted: false,
        platform: 'linux',
    });

    try {
        assert.equal(await pythonEnvironment.refreshDefaultInterpreter(), false);
        assert.equal(pythonEnvironment.getPythonCommand(), 'python3', 'the ignored workspace value and workspace interpreters are skipped');
        await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        assert.deepEqual(quickPickCalls[0]?.items, [
            { label: 'Other', kind: -1 },
            { label: '$(add) Create Environment (about 570 MB)', detail: 'Made once in the extension\'s own storage and used for every folder', action: 'shared' },
            { label: '$(folder) Browse...', action: 'browse' },
        ]);
    } finally {
        restore();
        if (originalVirtualEnv === undefined) { delete process.env['VIRTUAL_ENV']; } else { process.env['VIRTUAL_ENV'] = originalVirtualEnv; }
        rmSync(root, { recursive: true, force: true });
    }
});

test('in Restricted Mode a workspace-relative pythonCommand is refused instead of started', async () => {
    const root = makeWorkspace(['.venv']);
    let spawned = 0;
    const { pythonEnvironmentModule, pythonEnvironment, warningMessages, warningButtons, restore } = loadPythonEnvironmentModule({
        workspaceFolderRoot: root,
        currentPythonCommand: '.venv',
        trusted: false,
        spawnImpl: () => { spawned++; return fakeProcess(); },
    });
    const item = statusItem();

    try {
        assert.throws(() => pythonEnvironmentModule.resolveConfiguredPythonCommand('.venv'), /Restricted Mode/u);
        assert.equal(pythonEnvironmentModule.resolveConfiguredPythonCommand('python3'), 'python3');
        // An absolute environment folder resolves to its interpreter in the host venv layout.
        assert.equal(pythonEnvironmentModule.resolveConfiguredPythonCommand('/opt/envs/audio'), pythonEnvironmentModule.resolvePythonCommand('/opt/envs/audio'));

        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies('.venv', item as never), false);
        await settle();
        assert.equal(spawned, 0);
        assert.equal(item.tooltip, 'Restricted Mode: the interpreter path points into this workspace. Click to select another environment.');
        assert.deepEqual(warningMessages, [
            '.venv is a path inside this workspace, and Restricted Mode does not start programs from an untrusted workspace. Trust the workspace or select an interpreter by its full path.',
        ]);
        assert.deepEqual(warningButtons, [['Select Environment']]);
    } finally {
        restore();
        rmSync(root, { recursive: true, force: true });
    }
});

test('checkMissingDependencies reports missing or incompatible requirements from probe output', async () => {
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({
        spawnImpl: () => fakeProcess((proc) => {
            proc.stdout.emit('data', Buffer.from(checkOutput(['wandas[psychoacoustic,effects]>=0.18.0,<0.19.0'], true)));
            proc.emit('close', 0);
        }),
    });

    try {
        const result = await pythonEnvironment.checkMissingDependencies('python3');
        assert.deepEqual(result, {
            missingPackages: ['wandas[psychoacoustic,effects]>=0.18.0,<0.19.0'],
            newerPackages: [],
            inVirtualEnv: false,
            externallyManaged: true,
        });
    } finally {
        restore();
    }
});

test('checkMissingDependencies uses import and version checks instead of pip', async () => {
    let spawnedArgs: unknown[] = [];
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({
        spawnImpl: (...spawnArgs: unknown[]) => {
            spawnedArgs = Array.isArray(spawnArgs[1]) ? spawnArgs[1] : [];
            return fakeProcess((proc) => {
                proc.stdout.emit('data', Buffer.from(checkOutput([])));
                proc.emit('close', 0);
            });
        },
    });

    try {
        const result = await pythonEnvironment.checkMissingDependencies('python3');
        assert.deepEqual(result, { missingPackages: [], newerPackages: [], inVirtualEnv: false, externallyManaged: false });
        assert.equal(spawnedArgs[0], '-c');
        assert.match(String(spawnedArgs[1]), /numpy>=2\.0\.2/u);
        assert.match(String(spawnedArgs[1]), /soundfile>=0\.12/u);
        assert.match(String(spawnedArgs[1]), /scipy>=1\.13/u);
        assert.match(String(spawnedArgs[1]), /wandas\[psychoacoustic,effects\]>=0\.18\.0,<0\.19\.0/u);
        assert.match(String(spawnedArgs[1]), /"minimum":\[0,12,0\]/u);
        assert.match(String(spawnedArgs[1]), /"distribution":"wandas"[^}]*"minimum":\[0,18,0\],"maximum":\[0,19,0\]/u);
        assert.match(String(spawnedArgs[1]), /mosqito/u);
        assert.match(String(spawnedArgs[1]), /packaging\.version/u);
        assert.match(String(spawnedArgs[1]), /current\.is_prerelease/u);
        assert.match(String(spawnedArgs[1]), /EXTERNALLY-MANAGED/u);
    } finally {
        restore();
    }
});

test('the dependency check script runs in a real interpreter and reports PEP 668 state', async () => {
    let script = '';
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({
        spawnImpl: (...spawnArgs: unknown[]) => {
            script = String((spawnArgs[1] as unknown[])[1]);
            return fakeProcess((proc) => {
                proc.stdout.emit('data', Buffer.from(checkOutput([])));
                proc.emit('close', 0);
            });
        },
    });
    try {
        await pythonEnvironment.checkMissingDependencies('python3');
    } finally {
        restore();
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { spawnSync } = require('node:child_process') as typeof import('node:child_process');
    const run = spawnSync('python3', ['-c', script], { encoding: 'utf8' });
    if (run.error) { return; }
    assert.equal(run.status, 0, run.stderr);
    const parsed = JSON.parse(run.stdout) as { missing: unknown; externallyManaged: unknown };
    assert.ok(Array.isArray(parsed.missing));
    assert.equal(typeof parsed.externallyManaged, 'boolean');
});

test('every setup command is started in the extension folder', async () => {
    const root = makeWorkspace();
    const started: Array<{ args: string; cwd: string | undefined }> = [];
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({
        workspaceFolderRoot: root,
        showQuickPickResult: { action: 'create-venv' }, platform: 'linux',
        spawnImpl: (...spawnArgs: unknown[]) => {
            const args = spawnArgs[1] as string[];
            started.push({ args: args.slice(0, 2).join(' ').split('\n')[0].trim(), cwd: (spawnArgs[2] as { cwd?: string }).cwd });
            return fakeProcess((proc) => {
                if (args.includes('-c')) { proc.stdout.emit('data', Buffer.from(checkOutput(['numpy>=2.0.2']))); }
                proc.emit('close', 0);
            });
        },
    });
    try {
        await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        assert.deepEqual(started, ['-m venv', '-m pip'].map(args => ({ args, cwd: EXTENSION_PATH })));
    } finally {
        restore();
        rmSync(root, { recursive: true, force: true });
    }
});

test('checkMissingDependencies rejects unexpected import check stderr on non-zero exit', async () => {
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({
        spawnImpl: () => fakeProcess((proc) => {
            proc.stderr.emit('data', Buffer.from('ERROR: network down\n'));
            proc.emit('close', 2);
        }),
    });

    try {
        await assert.rejects(
            () => pythonEnvironment.checkMissingDependencies('python3'),
            /ERROR: network down/u,
        );
    } finally {
        restore();
    }
});

test('checkMissingDependencies rejects when dependency check is terminated by signal', async () => {
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({
        spawnImpl: () => fakeProcess((proc) => {
            proc.emit('close', null, 'SIGTERM');
        }),
    });

    try {
        await assert.rejects(
            () => pythonEnvironment.checkMissingDependencies('python3'),
            /dependency check was terminated by signal SIGTERM/u,
        );
    } finally {
        restore();
    }
});

test('checkAndPromptInstallDependencies warns when interpreter is missing and offers to select another', async () => {
    const { pythonEnvironmentModule, pythonEnvironment, warningMessages, warningButtons, executedCommands, restore } = loadPythonEnvironmentModule({
        warningAnswers: ['Select Environment'],
        spawnImpl: () => fakeProcess((proc) => {
            const error = new Error('spawn ENOENT') as NodeJS.ErrnoException;
            error.code = 'ENOENT';
            proc.emit('error', error);
        }),
    });
    const item = statusItem();

    try {
        await pythonEnvironment.checkAndPromptInstallDependencies('missing-python', item as never);
        await settle();
        assert.equal(item.text, 'Python: missing-python $(warning)');
        assert.equal(item.tooltip, 'No Python interpreter could be run. Click to select an environment.');
        // The interpreter path follows the host venv layout (bin/python on POSIX, Scripts\\python.exe on Windows).
        const expectedInterpreter = pythonEnvironmentModule.resolvePythonCommand('missing-python');
        assert.deepEqual(warningMessages, [noInterpreterRuns(`${expectedInterpreter} (not found)`)]);
        assert.deepEqual(warningButtons, [['Create Environment (about 570 MB)', 'Select Environment', 'Try Browser Version', 'Show Log']]);
        assert.deepEqual(executedCommands, ['audioWandasAnalyzer.selectPythonEnvironment']);
    } finally {
        restore();
    }
});

test('checkAndPromptInstallDependencies opens the browser version when the interpreter is missing', async () => {
    const { pythonEnvironmentModule, pythonEnvironment, openedExternal, executedCommands, restore } = loadPythonEnvironmentModule({
        warningAnswers: ['Try Browser Version'],
        spawnImpl: () => fakeProcess((proc) => {
            const error = new Error('spawn ENOENT') as NodeJS.ErrnoException;
            error.code = 'ENOENT';
            proc.emit('error', error);
        }),
    });

    try {
        await pythonEnvironment.checkAndPromptInstallDependencies('missing-python', statusItem() as never);
        await settle();
        assert.deepEqual(openedExternal, [pythonEnvironmentModule.BROWSER_VERSION_URL]);
        assert.deepEqual(executedCommands, []);
    } finally {
        restore();
    }
});

test('checkAndPromptInstallDependencies treats invalid dependency output as an interpreter that did not run', async () => {
    const { pythonEnvironment, warningMessages, warningButtons, errorMessages, log, restore } = loadPythonEnvironmentModule({
        spawnImpl: () => fakeProcess((proc) => {
            proc.stdout.emit('data', Buffer.from('not json'));
            proc.emit('close', 0);
        }),
    });
    const item = statusItem();

    try {
        await assert.doesNotReject(() => pythonEnvironment.checkAndPromptInstallDependencies('python3', item as never));
        assert.equal(item.tooltip, 'No Python interpreter could be run. Click to select an environment.');
        assert.equal(warningMessages.length, 1);
        assert.match(warningMessages[0], /^No Python interpreter could be run\. Tried: python3 \(did not run: Failed to parse dependency check output: /u);
        assert.deepEqual(warningButtons, [[CREATE_SHARED, 'Select Environment', 'Try Browser Version', 'Show Log']], 'the other fallback command is untried');
        assert.deepEqual(errorMessages, []);
        assert.match(log(), /Failed to parse dependency check output/u);
    } finally {
        restore();
    }
});

test('install prompt still reports pip-specific failure when pip is unavailable', async () => {
    const { pythonEnvironment, warningMessages, item, restore } = (() => {
        const loaded = loadPythonEnvironmentModule({
            warningAnswers: ['Install'],
            spawnImpl: (...spawnArgs: unknown[]) => {
                const args = Array.isArray(spawnArgs[1]) ? spawnArgs[1] : [];
                return fakeProcess((proc) => {
                    if (args?.[1] === 'pip') {
                        proc.stderr.emit('data', Buffer.from('No module named pip'));
                        proc.emit('close', 1);
                        return;
                    }
                    proc.stdout.emit('data', Buffer.from(checkOutput(['wandas[psychoacoustic,effects]>=0.18.0,<0.19.0'])));
                    proc.emit('close', 0);
                });
            },
        });
        return { ...loaded, item: statusItem() };
    })();

    try {
        await pythonEnvironment.checkAndPromptInstallDependencies('python3', item as never);
        assert.equal(item.tooltip, 'pip is not available in this environment. Click to select another environment.');
        assert.deepEqual(warningMessages, [
            'WaveGaze Audio Analyzer needs compatible Python packages in python3: wandas[psychoacoustic,effects]>=0.18.0,<0.19.0',
            'pip is not available in python3. Select another environment or create one.',
        ]);
    } finally {
        restore();
    }
});

test('an externally managed interpreter (PEP 668) is not offered a pip install, only an environment of the extension or another one', async () => {
    const root = makeWorkspace();
    const { pythonEnvironment, warningMessages, warningButtons, restore } = loadPythonEnvironmentModule({
        workspaceFolderRoot: root,
        spawnImpl: () => fakeProcess((proc) => {
            proc.stdout.emit('data', Buffer.from(checkOutput(['numpy>=2.0.2'], true)));
            proc.emit('close', 0);
        }),
    });

    try {
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies('python3', statusItem() as never), false);
        assert.deepEqual(warningMessages, [
            'python3 is managed by the operating system (PEP 668), so packages cannot be installed into it. Create an environment or select another one.',
        ]);
        assert.deepEqual(warningButtons, [['Create Environment (about 570 MB)', 'Select Environment']]);
    } finally {
        restore();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a pip externally-managed-environment refusal steers to an environment instead of showing raw pip output', async () => {
    const root = makeWorkspace();
    const { pythonEnvironment, warningMessages, warningButtons, errorMessages, log, restore } = loadPythonEnvironmentModule({
        workspaceFolderRoot: root,
        warningAnswers: ['Install'],
        spawnImpl: (...spawnArgs: unknown[]) => {
            const args = spawnArgs[1] as string[];
            return fakeProcess((proc) => {
                if (args[1] === 'pip') {
                    proc.stderr.emit('data', Buffer.from('error: externally-managed-environment\n\n× This environment is externally managed\n'));
                    proc.emit('close', 1);
                    return;
                }
                proc.stdout.emit('data', Buffer.from(checkOutput(['numpy>=2.0.2'])));
                proc.emit('close', 0);
            });
        },
    });

    try {
        await pythonEnvironment.checkAndPromptInstallDependencies('python3', statusItem() as never);
        await settle();
        assert.equal(warningMessages[1], 'python3 is managed by the operating system (PEP 668), so packages cannot be installed into it. Create an environment or select another one.');
        assert.deepEqual(warningButtons[1], ['Create Environment (about 570 MB)', 'Select Environment', 'Show Log']);
        assert.deepEqual(errorMessages, []);
        assert.match(log(), /externally-managed-environment/u);
    } finally {
        restore();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a failed pip install shows a short message with Show Log; pip output goes to the setup log', async () => {
    const { pythonEnvironment, errorMessages, errorButtons, log, restore } = loadPythonEnvironmentModule({
        warningAnswers: ['Install'],
        spawnImpl: (...spawnArgs: unknown[]) => {
            const args = spawnArgs[1] as string[];
            return fakeProcess((proc) => {
                if (args[1] === 'pip') {
                    proc.stdout.emit('data', Buffer.from('Collecting numpy\n'));
                    proc.stderr.emit('data', Buffer.from('ERROR: Could not find a version that satisfies the requirement\n'));
                    proc.emit('close', 1);
                    return;
                }
                proc.stdout.emit('data', Buffer.from(checkOutput(['numpy>=2.0.2'])));
                proc.emit('close', 0);
            });
        },
    });

    try {
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies('python3', statusItem() as never), false);
        assert.deepEqual(errorMessages, ['Installing the Python packages failed. See the log for details.']);
        assert.deepEqual(errorButtons, [['Try Again', 'Select Environment', 'Show Log']]);
        assert.match(log(), /\$ python3 -m pip install --prefer-binary numpy>=2\.0\.2/u);
        assert.match(log(), /Collecting numpy/u);
        assert.match(log(), /Could not find a version/u);
    } finally {
        restore();
    }
});

test('why pip failed is said where its output tells, and Try Again repeats the setup (#1394)', async (t) => {
    // As pip 26 writes it; its last line speaks of the package.
    const unknown = 'ERROR: Could not find a version that satisfies the requirement numpy>=2.0.2 (from versions: none)\nERROR: No matching distribution found for numpy>=2.0.2\n';
    const offline = `WARNING: Retrying (Retry(total=0)) after connection broken by 'NameResolutionError("Failed to resolve 'pypi.org' ([Errno 11001] getaddrinfo failed)")': /simple/numpy/\n${unknown}`;
    const cases: Array<[output: string, message: RegExp, first: string]> = [
        [offline, /was not reached/u, 'Try Again'],
        [`${offline}error: subprocess-exited-with-error\n`, /was not reached/u, 'Try Again'],
        ['ERROR: Could not install packages due to an OSError: [Errno 28] No space left on device\n', /disk is full/u, 'Try Again'],
        ['error: subprocess-exited-with-error\nERROR: Failed building wheel for numpy\n', /not available for this Python/u, 'Get Python'],
        // A proxy that answers 403 or 407: pip says no more than this.
        [unknown, /was not reached/u, 'Try Again'],
        ['ERROR: HTTP error 403 while getting https://files.pythonhosted.org/numpy.whl\n', /was not reached/u, 'Try Again'],
        [`ERROR: Ignored the following versions that require a different python version: 2.0.2 Requires-Python >=3.9\n${unknown}`, /not available for this Python/u, 'Get Python'],
        ['ERROR: Could not find a version that satisfies the requirement numpy>=2.0.2 (from versions: 1.26.4)\nERROR: No matching distribution found for numpy>=2.0.2\n', /not available for this Python/u, 'Get Python'],
        [`WARNING: pip is configured with locations that require TLS/SSL, however the ssl module in Python is not available.\n${unknown}`, /not available for this Python/u, 'Get Python'],
        // An attempt that was repeated with success, then another reason.
        [`${offline.split('\n')[0]}\nERROR: Ignored the following versions that require a different python version: 2.0.2 Requires-Python >=3.9\n${unknown}`, /not available for this Python/u, 'Get Python'],
        [`${offline.split('\n')[0]}\nERROR: Could not install packages due to an OSError: [WinError 5] Access is denied\n`, /See the log/u, 'Try Again'],
        ['ERROR: something else\n', /See the log/u, 'Try Again'],
    ];
    for (const [output, message, first] of cases) {
        let failing = true;
        const { storagePath, started, spawnImpl } = sharedStorage(t, () => checkOutput(['numpy>=2.0.2'], true));
        const { pythonEnvironment, errorMessages, errorButtons, updates, openedExternal, restore } = loadPythonEnvironmentModule({
            storagePath, platform: 'linux', warningAnswers: [CREATE_SHARED], errorAnswers: [first],
            spawnImpl: (...spawnArgs: unknown[]) => {
                if ((spawnArgs[1] as string[])[1] !== 'pip' || !failing) { return spawnImpl(...spawnArgs); }
                failing = false;
                return fakeProcess((proc) => { proc.stderr.emit('data', Buffer.from(output)); proc.emit('close', 1); });
            },
        });
        try {
            await pythonEnvironment.checkAndPromptInstallDependencies('python3', statusItem() as never);
            for (let index = 0; index < 100 && !updates.length && !openedExternal.length; index++) { await new Promise(resolve => setTimeout(resolve, 10)); }
            const fix = 'Fix: installFailure and reportSetupFailure in src/extension/pythonEnvironment.ts';
            assert.match(errorMessages[0], message, fix);
            assert.equal(errorButtons[0][0], first, fix);
            if (first === 'Try Again') { assert.deepEqual([updates.length, started.at(-1)], [1, 'shared pip'], fix); }
            else { assert.deepEqual(openedExternal, ['https://www.python.org/downloads/'], fix); }
        } finally {
            restore();
        }
    }
});

test('Try Again after a failed install into the chosen environment installs again and starts the backend (#1394)', async () => {
    let installs = 0;
    const { pythonEnvironment, warningMessages, infoMessages, restore } = loadPythonEnvironmentModule({
        warningAnswers: ['Install'], errorAnswers: ['Try Again'],
        spawnImpl: (...spawnArgs: unknown[]) => fakeProcess((proc) => {
            const isPip = (spawnArgs[1] as string[])[1] === 'pip';
            if (!isPip) { proc.stdout.emit('data', Buffer.from(checkOutput(['numpy>=2.0.2']))); }
            proc.emit('close', isPip && ++installs === 1 ? 1 : 0);
        }),
    });
    try {
        const started = new Promise<string>(resolve => { pythonEnvironment.onDidReselectPythonCommand(resolve); });
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies('python3', statusItem() as never), false);
        assert.equal(await started, 'python3');
        assert.deepEqual([installs, warningMessages.length, infoMessages], [2, 1, ['Python packages installed.']], 'Fix: installMissing in src/extension/pythonEnvironment.ts');
    } finally {
        restore();
    }
});

test('cancelling the install progress stops pip', async () => {
    let pipProcess: FakeProcess | undefined;
    const { pythonEnvironment, infoMessages, errorMessages, restore } = loadPythonEnvironmentModule({
        warningAnswers: ['Install'],
        cancelProgress: true,
        spawnImpl: (...spawnArgs: unknown[]) => {
            const args = spawnArgs[1] as string[];
            if (args[1] === 'pip') {
                pipProcess = fakeProcess();
                return pipProcess;
            }
            return fakeProcess((proc) => {
                proc.stdout.emit('data', Buffer.from(checkOutput(['numpy>=2.0.2'])));
                proc.emit('close', 0);
            });
        },
    });

    try {
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies('python3', statusItem() as never), false);
        assert.equal(pipProcess?.killed, true);
        assert.deepEqual(infoMessages, ['Installing the Python packages was cancelled.']);
        assert.deepEqual(errorMessages, []);
    } finally {
        restore();
    }
});

test('Create .venv and install packages makes a workspace venv, installs the README package line into it and selects it', async () => {
    const root = makeWorkspace();
    const spawned: Array<{ command: string; args: string[] }> = [];
    const { pythonEnvironment, updates, progressTitles, infoMessages, restore } = loadPythonEnvironmentModule({
        workspaceFolderRoot: root,
        showQuickPickResult: { action: 'create-venv' }, platform: 'linux',
        spawnImpl: (...spawnArgs: unknown[]) => {
            const command = spawnArgs[0] as string;
            const args = spawnArgs[1] as string[];
            spawned.push({ command, args });
            return fakeProcess((proc) => {
                if (args[0] === '-c') {
                    proc.stdout.emit('data', Buffer.from(checkOutput(['numpy>=2.0.2'], true)));
                }
                proc.emit('close', 0);
            });
        },
    });
    const readmeLine = readFileSync(path.join(__dirname, '..', '..', 'README.md'), 'utf8')
        .split('\n').find(line => line.startsWith('pip install "'))!;
    const readmePackages = [...readmeLine.matchAll(/"([^"]+)"/g)].map(match => match[1]).sort();

    try {
        await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        const venvPath = path.join(root, '.venv');
        assert.deepEqual(spawned.slice(0, 1), [{ command: 'python3', args: ['-m', 'venv', venvPath] }]);
        assert.equal(spawned[1].command, venvInterpreter(venvPath));
        assert.deepEqual(spawned[1].args.slice(0, 4), ['-m', 'pip', 'install', '--prefer-binary']);
        assert.match(readmeLine, / --prefer-binary$/u);
        assert.deepEqual(spawned[1].args.slice(4).sort(), readmePackages);
        assert.deepEqual(progressTitles, [`Creating ${venvPath}`, `Installing Python packages into ${venvPath}`]);
        assert.deepEqual(updates, [{ key: 'pythonCommand', value: '.venv', target: 'workspace' }]);
        assert.deepEqual(infoMessages, ['Python packages installed.']);
    } finally {
        restore();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a venv creation failure for a missing venv module names the package to install', async () => {
    const root = makeWorkspace();
    const { pythonEnvironment, errorMessages, updates, restore } = loadPythonEnvironmentModule({
        workspaceFolderRoot: root,
        showQuickPickResult: { action: 'create-venv' },
        spawnImpl: (...spawnArgs: unknown[]) => {
            const args = spawnArgs[1] as string[];
            return fakeProcess((proc) => {
                if (args[0] === '-c') {
                    proc.stdout.emit('data', Buffer.from(checkOutput(['numpy>=2.0.2'], true)));
                    proc.emit('close', 0);
                    return;
                }
                proc.stdout.emit('data', Buffer.from('The virtual environment was not created successfully because ensurepip is not available.\n'));
                proc.emit('close', 1);
            });
        },
    });

    try {
        await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        assert.deepEqual(errorMessages, [
            `Creating ${path.join(root, '.venv')} failed because the venv module is unavailable (on Debian or Ubuntu, install python3-venv).`,
        ]);
        assert.deepEqual(updates, []);
    } finally {
        restore();
        rmSync(root, { recursive: true, force: true });
    }
});

/** A `python -m venv` stand-in that leaves a half-made venv (an interpreter, no pip) and then ends as `finish` says. */
function partialVenvSpawn(finish: 'fail' | 'hang') {
    return (...spawnArgs: unknown[]) => {
        const args = spawnArgs[1] as string[];
        return fakeProcess((proc) => {
            if (args[0] === '-c') {
                proc.stdout.emit('data', Buffer.from(checkOutput(['numpy>=2.0.2'], true)));
                proc.emit('close', 0);
                return;
            }
            if (args[1] === 'venv') {
                makeVenv(args[2]);
            }
            if (finish === 'fail') { proc.emit('close', 1); }
        });
    };
}

for (const [label, finish] of [['fails', 'fail'], ['is cancelled', 'hang']] as const) {
    test(`a .venv this call created is removed when creating it ${label}`, async () => {
        const root = makeWorkspace();
        const { pythonEnvironment, updates, restore } = loadPythonEnvironmentModule({
            workspaceFolderRoot: root,
            showQuickPickResult: { action: 'create-venv' },
            cancelProgress: finish === 'hang',
            spawnImpl: partialVenvSpawn(finish),
        });

        try {
            await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
            assert.equal(existsSync(path.join(root, '.venv')), false, 'a half-made .venv would hide "Create .venv" for good');
            assert.deepEqual(updates, []);
        } finally {
            restore();
            rmSync(root, { recursive: true, force: true });
        }
    });
}

test('a .venv that existed before the create call is never removed', async () => {
    const root = makeWorkspace();
    const marker = path.join(root, '.venv', 'keep.txt');
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({
        workspaceFolderRoot: root,
        showQuickPickResult: { action: 'create-venv' },
        // The user's own .venv appears after "Create .venv" was offered but before it runs.
        onPick: () => {
            mkdirSync(path.dirname(marker), { recursive: true });
            writeFileSync(marker, 'mine');
        },
        spawnImpl: partialVenvSpawn('fail'),
    });

    try {
        await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        assert.equal(readFileSync(marker, 'utf8'), 'mine');
    } finally {
        restore();
        rmSync(root, { recursive: true, force: true });
    }
});

test('checkAndPromptInstallDependencies treats an unexpected dependency check exit as an interpreter that did not run', async () => {
    const { pythonEnvironment, warningMessages, log, restore } = loadPythonEnvironmentModule({
        spawnImpl: () => fakeProcess((proc) => {
            proc.stderr.emit('data', Buffer.from('ERROR: internal dependency failure\n'));
            proc.emit('close', 2);
        }),
    });
    const item = statusItem();

    try {
        await assert.doesNotReject(() => pythonEnvironment.checkAndPromptInstallDependencies('python3', item as never));
        assert.equal(item.tooltip, 'No Python interpreter could be run. Click to select an environment.');
        assert.deepEqual(warningMessages, [noInterpreterRuns('python3 (did not run: ERROR: internal dependency failure)')]);
        assert.match(log(), /ERROR: internal dependency failure/u);
    } finally {
        restore();
    }
});

test('checkAndPromptInstallDependencies ignores stale results from older requests', async () => {
    let oldProc: FakeProcess | undefined;
    let newProc: FakeProcess | undefined;
    const { pythonEnvironmentModule, pythonEnvironment, warningMessages, restore } = loadPythonEnvironmentModule({
        spawnImpl: (pythonCommand?: unknown) => {
            const proc = fakeProcess();
            if (pythonCommand === pythonEnvironmentModule.resolvePythonCommand('old-env')) {
                oldProc = proc;
            } else if (pythonCommand === pythonEnvironmentModule.resolvePythonCommand('new-env')) {
                newProc = proc;
            }
            return proc;
        },
    });
    const item = statusItem();
    const emittedStates: Array<{ pythonCommand: string; status: string; tooltip: string }> = [];
    const disposable = pythonEnvironment.onDidChangePythonEnvironmentState((state) => {
        emittedStates.push(state);
    });

    try {
        const oldCheck = pythonEnvironment.checkAndPromptInstallDependencies('old-env', item as never);
        const newCheck = pythonEnvironment.checkAndPromptInstallDependencies('new-env', item as never);

        assert.ok(oldProc);
        assert.ok(newProc);

        newProc.stdout.emit('data', Buffer.from(checkOutput([])));
        newProc.emit('close', 0);

        oldProc.stdout.emit('data', Buffer.from(checkOutput(['wandas'])));
        oldProc.emit('close', 0);

        await Promise.all([oldCheck, newCheck]);

        assert.equal(item.text, 'Python: new-env');
        assert.equal(item.tooltip, 'Click to select the Python environment');
        assert.equal(warningMessages.length, 0);
        assert.deepEqual(emittedStates, [{
            pythonCommand: 'new-env',
            status: 'normal',
            tooltip: 'Click to select the Python environment',
        }]);
    } finally {
        disposable.dispose();
        restore();
    }
});

test('separate PythonEnvironment instances keep their own dependency checks and state', async () => {
    const procs = new Map<unknown, FakeProcess>();
    const { pythonEnvironmentModule, pythonEnvironment: first, restore } = loadPythonEnvironmentModule({
        spawnImpl: (pythonCommand?: unknown) => {
            const proc = fakeProcess();
            procs.set(pythonCommand, proc);
            return proc;
        },
    });
    const second = new pythonEnvironmentModule.PythonEnvironment(EXTENSION_PATH, NO_STORAGE);
    const firstItem = statusItem();
    const secondItem = statusItem();
    const secondStates: Array<{ pythonCommand: string; status: string; tooltip: string }> = [];
    const disposable = second.onDidChangePythonEnvironmentState((state) => { secondStates.push(state); });

    try {
        const firstCheck = first.checkAndPromptInstallDependencies('first-env', firstItem as never);
        const secondCheck = second.checkAndPromptInstallDependencies('second-env', secondItem as never);
        const firstProc = procs.get(pythonEnvironmentModule.resolvePythonCommand('first-env'));
        const secondProc = procs.get(pythonEnvironmentModule.resolvePythonCommand('second-env'));
        assert.ok(firstProc);
        assert.ok(secondProc);

        firstProc.stdout.emit('data', Buffer.from(checkOutput([])));
        firstProc.emit('close', 0);
        assert.equal(await firstCheck, true, 'a later check on the other instance must not make this one stale');
        assert.deepEqual(first.getCurrentPythonEnvironmentState(), {
            pythonCommand: 'first-env',
            status: 'normal',
            tooltip: 'Click to select the Python environment',
        });
        assert.deepEqual(secondStates, []);

        second.setStatusBarWarning(secondItem as never, 'second-env', 'Interpreter missing');
        assert.equal(first.getCurrentPythonEnvironmentState().status, 'normal');
        assert.deepEqual(second.getCurrentPythonEnvironmentState(), {
            pythonCommand: 'second-env',
            status: 'warning',
            tooltip: 'Interpreter missing',
        });

        secondProc.stdout.emit('data', Buffer.from(checkOutput([])));
        secondProc.emit('close', 0);
        assert.equal(await secondCheck, true);
        assert.equal(firstItem.text, 'Python: first-env');
        assert.equal(secondItem.text, 'Python: second-env');
    } finally {
        disposable.dispose();
        restore();
    }
});

test('a start that fails for another reason than a missing program is that candidate\'s reason', async () => {
    const { pythonEnvironment, warningMessages, log, restore } = loadPythonEnvironmentModule({
        spawnImpl: () => fakeProcess((proc) => {
            proc.emit('error', new Error('boom'));
        }),
    });
    const item = statusItem();

    try {
        await assert.doesNotReject(() => pythonEnvironment.checkAndPromptInstallDependencies('python3', item as never));
        assert.deepEqual(warningMessages, [noInterpreterRuns('python3 (did not run: boom)')]);
        assert.match(log(), /boom/u);
    } finally {
        restore();
    }
});

test('checkAndPromptInstallDependencies swallows a fault of its own flow and shows an error message', async () => {
    const { pythonEnvironment, errorMessages, log, restore } = loadPythonEnvironmentModule({
        spawnImpl: () => fakeProcess((proc) => {
            proc.stdout.emit('data', Buffer.from(checkOutput(['wandas'])));
            proc.emit('close', 0);
        }),
        onWarning: () => { throw new Error('boom'); },
    });
    const item = statusItem();

    try {
        await assert.doesNotReject(() => pythonEnvironment.checkAndPromptInstallDependencies('python3', item as never));
        assert.equal(item.tooltip, 'The Python environment check failed. Click to select another environment.');
        assert.deepEqual(errorMessages, ['Could not check the Python packages in python3. See the log for details.']);
        assert.match(log(), /boom/u);
    } finally {
        restore();
    }
});

// #789: with nothing chosen, the OS's fallback commands are tried (pythonInterpreter.ts fallbackPythonCommands), each
// started with the dependency check, the first that runs is used, and when none runs one message names them all.
// The platform is injected and spawn is a fake, so each OS's rule runs on any host.

/** A spawn that records each start and answers it by its program: ENOENT, a failed run, or a clean check. */
function fakeSpawn(answers: Record<string, 'missing' | { exit: number; stderr: string } | { tooOld: string } | 'runs'>) {
    const spawned: Array<{ command: string; args: string[] }> = [];
    const spawnImpl = (...spawnArgs: unknown[]) => {
        const command = String(spawnArgs[0]);
        const args = (spawnArgs[1] as string[]).map(arg => (arg.length > 40 ? '<script>' : arg));
        spawned.push({ command, args });
        const answer = answers[command] ?? 'missing';
        return fakeProcess((proc) => {
            if (answer === 'missing') {
                const error = new Error(`spawn ${command} ENOENT`) as NodeJS.ErrnoException;
                error.code = 'ENOENT';
                proc.emit('error', error);
            } else if (answer === 'runs') {
                proc.stdout.emit('data', Buffer.from(checkOutput([])));
                proc.emit('close', 0);
            } else if ('tooOld' in answer) {
                proc.stdout.emit('data', Buffer.from(`${JSON.stringify(answer)}\n`));
                proc.emit('close', 0);
            } else {
                proc.stderr.emit('data', Buffer.from(answer.stderr));
                proc.emit('close', answer.exit);
            }
        });
    };
    return { spawned, spawnImpl };
}

test('on Windows, with no interpreter chosen, py -3 and then python are started with the check, and the first that runs is used', async () => {
    const { spawned, spawnImpl } = fakeSpawn({ python: 'runs' });
    const { pythonEnvironment, warningMessages, restore } = loadPythonEnvironmentModule({ platform: 'win32', spawnImpl });
    const item = statusItem();
    try {
        assert.equal(pythonEnvironment.getPythonCommand(), 'py -3');
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies(pythonEnvironment.getPythonCandidates(), item as never), true);
        assert.deepEqual(spawned, [{ command: 'py', args: ['-3', '-c', '<script>'] }, { command: 'python', args: ['-c', '<script>'] }]);
        assert.equal(item.text, 'Python: python');
        assert.equal(pythonEnvironment.interpreterLabel(), 'python');
        assert.deepEqual(pythonEnvironment.backendInvocation(), { command: 'python', args: [] }, 'the backend starts the one that ran');
        assert.deepEqual(warningMessages, []);
    } finally {
        restore();
    }
});

test('the first candidate that runs is used: py -3 on Windows, python3 elsewhere, and no later one is started', async () => {
    for (const [platform, first] of [['win32', 'py'], ['linux', 'python3'], ['darwin', 'python3']] as const) {
        const { spawned, spawnImpl } = fakeSpawn({ [first]: 'runs', python: 'runs' });
        const { pythonEnvironment, restore } = loadPythonEnvironmentModule({ platform, spawnImpl });
        try {
            assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies(pythonEnvironment.getPythonCandidates(), statusItem() as never), true);
            assert.deepEqual(spawned.map(start => start.command), [first], platform);
            assert.deepEqual(pythonEnvironment.backendInvocation(), platform === 'win32' ? { command: 'py', args: ['-3'] } : { command: 'python3', args: [] });
        } finally {
            restore();
        }
    }
});

test('on Linux and macOS, with no interpreter chosen, python3 and then python are tried', async () => {
    for (const platform of ['linux', 'darwin'] as const) {
        const { spawned, spawnImpl } = fakeSpawn({ python: 'runs' });
        const { pythonEnvironment, restore } = loadPythonEnvironmentModule({ platform, spawnImpl });
        try {
            assert.equal(pythonEnvironment.getPythonCommand(), 'python3');
            assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies(pythonEnvironment.getPythonCandidates(), statusItem() as never), true);
            assert.deepEqual(spawned.map(start => start.command), ['python3', 'python'], platform);
            assert.equal(pythonEnvironment.interpreterLabel(), 'python');
        } finally {
            restore();
        }
    }
});

test('when the system has no Python, one message says to install it and names every candidate with why it failed', async () => {
    const storeStub = 'Python was not found; run without arguments to install from the Microsoft Store, or disable this shortcut from Settings > Manage App Execution Aliases.';
    const cases = [
        { platform: 'win32', answers: { python: { exit: 9009, stderr: `${storeStub}\r\n` } }, tried: `py -3 (not found); python (did not run: ${storeStub})` },
        { platform: 'linux', answers: {}, tried: 'python3 (not found); python (not found)' },
        // A check that raised: its cause is the traceback's last line, not "Traceback (most recent call last):".
        { platform: 'linux', answers: { python: { exit: 1, stderr: 'Traceback (most recent call last):\n  File "<string>", line 2, in <module>\nImportError: No module named importlib.util\n' } }, tried: 'python3 (not found); python (did not run: ImportError: No module named importlib.util)' },
    ] as const;
    for (const { platform, answers, tried } of cases) {
        const { spawnImpl } = fakeSpawn(answers);
        const { pythonEnvironment, warningMessages, warningButtons, errorMessages, restore } = loadPythonEnvironmentModule({ platform, spawnImpl });
        const item = statusItem();
        try {
            assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies(pythonEnvironment.getPythonCandidates(), item as never), false);
            await settle();
            assert.deepEqual(warningMessages, [`Python was not found. Install Python 3.11 or later (64-bit) from python.org, restart VS Code, and open the recording again. The browser version needs no Python. Tried: ${tried}.`], platform);
            assert.deepEqual(warningButtons, [['Get Python', 'Select Environment', 'Try Browser Version', 'Show Log']]);
            assert.deepEqual(errorMessages, []);
            assert.equal(item.tooltip, 'No Python interpreter could be run. Click to select an environment.');
        } finally {
            restore();
        }
    }
});

test('a Python older than the backend needs is named with both versions and gets nothing installed', async () => {
    const root = makeWorkspace();
    const { spawned, spawnImpl } = fakeSpawn({ python3: { tooOld: '3.9.18' } });
    const { pythonEnvironment, warningMessages, warningButtons, errorMessages, restore } = loadPythonEnvironmentModule({ platform: 'linux', workspaceFolderRoot: root, spawnImpl });
    const item = statusItem();
    try {
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies(pythonEnvironment.getPythonCandidates(), item as never), false);
        await settle();
        assert.deepEqual(warningMessages, ['WaveGaze Audio Analyzer needs Python 3.10 or later. Tried: python3 (Python 3.9.18); python (not found). Set audioWandasAnalyzer.pythonCommand to a Python environment folder or interpreter (Select Environment does it), or try the browser version, which needs no Python.']);
        assert.deepEqual(warningButtons, [['Get Python', 'Select Environment', 'Try Browser Version', 'Show Log']], 'no Install, and no .venv, which would be made with the same Python');
        assert.equal(item.tooltip, 'Python 3.10 or later is needed. Click to select an environment.');
        assert.deepEqual(errorMessages, []);
        assert.deepEqual(spawned.map(start => start.command), ['python3', 'python'], 'the next interpreter is tried');
    } finally {
        restore();
        rmSync(root, { recursive: true, force: true });
    }
});

test('a newer Python after one that is too old is used, without a message', async () => {
    const { spawnImpl } = fakeSpawn({ python3: { tooOld: '3.9.18' }, python: 'runs' });
    const { pythonEnvironment, warningMessages, restore } = loadPythonEnvironmentModule({ platform: 'linux', spawnImpl });
    try {
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies(pythonEnvironment.getPythonCandidates(), statusItem() as never), true);
        assert.equal(pythonEnvironment.interpreterLabel(), 'python');
        assert.deepEqual(warningMessages, []);
    } finally {
        restore();
    }
});

test('the dependency check stops at an old version before it imports anything, and asks for the version pyproject.toml does', async () => {
    let script = '';
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({
        spawnImpl: (...spawnArgs: unknown[]) => {
            script = String((spawnArgs[1] as unknown[])[1]);
            return fakeProcess((proc) => { proc.stdout.emit('data', Buffer.from(checkOutput([]))); proc.emit('close', 0); });
        },
    });
    try { await pythonEnvironment.checkMissingDependencies('python3'); } finally { restore(); }
    const needed = /requires-python = ">=(\d+)\.(\d+)"/u.exec(readFileSync(path.join(EXTENSION_PATH, 'pyproject.toml'), 'utf8'));
    assert.ok(needed, 'pyproject.toml must name the Python it needs');
    assert.ok(script.includes(`sys.version_info < (${needed[1]}, ${needed[2]})`), 'Rule: the extension refuses the Pythons the backend cannot run on. Fix: MINIMUM_PYTHON in src/extension/pythonEnvironment.ts');
    const python = testPythonCommand();
    assert.ok(python, 'a Python interpreter (AGENTS.md section 3)');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { spawnSync } = require('node:child_process') as typeof import('node:child_process');
    const run = spawnSync(python.command, [...python.args, '-c', `import sys\nsys.version_info = (3, 9, 18, 'final', 0)\nsys.modules['importlib'] = None\n${script}`], { encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(JSON.parse(run.stdout), { tooOld: '3.9.18' });
});

test('a module lying in the temporary folder is not the one a setup command imports', async (t) => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { spawn } = require('node:child_process') as typeof import('node:child_process');
    const python = testPythonCommand();
    assert.ok(python, 'a Python interpreter (AGENTS.md section 3)');
    const temporary = mkdtempSync(path.join(os.tmpdir(), 'awa-python-tmp-'));
    const imported = path.join(temporary, 'imported.txt');
    for (const name of ['json', 'pip']) {
        writeFileSync(path.join(temporary, `${name}.py`), `open(${JSON.stringify(imported)}, 'a').write('${name}\\n')\n`);
    }
    const variables = ['TMPDIR', 'TEMP', 'TMP'];
    const before = variables.map(name => process.env[name]);
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({
        currentPythonCommand: python.command,
        // The real interpreter, with the options the extension starts it with.
        spawnImpl: (command, args, options) => {
            const given = args as string[];
            // --help imports the module and changes nothing.
            const run = given.includes('-c') ? given : [...given.slice(0, given.indexOf('-m') + 2), '--help'];
            return spawn(command as string, run, options as { cwd: string });
        },
    });
    t.after(() => {
        restore();
        variables.forEach((name, index) => {
            const value = before[index];
            if (value === undefined) { delete process.env[name]; } else { process.env[name] = value; }
        });
        rmSync(temporary, { recursive: true, force: true });
    });
    for (const name of variables) { process.env[name] = temporary; }
    assert.equal(os.tmpdir(), temporary);
    await pythonEnvironment.checkMissingDependencies(python);
    // True only when pip was started and ended without an error.
    assert.equal(await pythonEnvironment.installOptionalPackage('sounddevice'), true);
    assert.equal(existsSync(imported) ? readFileSync(imported, 'utf8') : '', '');
});

test('a wandas newer than the app works with is named, and an environment apart is offered before replacing it', async () => {
    const wandas = 'wandas[psychoacoustic,effects]>=0.18.0,<0.19.0';
    const said = `python3 has wandas 0.19.0, which is newer than WaveGaze Audio Analyzer works with: it needs ${wandas}. Installing here would replace yours with an older version. A separate environment leaves it as it is.`;
    const { pythonEnvironment, warningMessages, warningButtons, restore } = loadPythonEnvironmentModule({
        spawnImpl: () => fakeProcess((proc) => {
            proc.stdout.emit('data', Buffer.from(checkOutput([wandas], false, ['wandas 0.19.0'])));
            proc.emit('close', 0);
        }),
    });
    try {
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies('python3', statusItem() as never), false);
        assert.deepEqual(warningMessages, [said]);
        assert.deepEqual(warningButtons, [['Create Environment (about 570 MB)', 'Select Environment', 'Install']]);
    } finally {
        restore();
    }
});

test('the dependency check tells a newer wandas from an older or missing one', async () => {
    let script = '';
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({
        spawnImpl: (...spawnArgs: unknown[]) => {
            script = String((spawnArgs[1] as unknown[])[1]);
            return fakeProcess((proc) => { proc.stdout.emit('data', Buffer.from(checkOutput([]))); proc.emit('close', 0); });
        },
    });
    try { await pythonEnvironment.checkMissingDependencies('python3'); } finally { restore(); }
    const python = testPythonCommand();
    assert.ok(python, 'a Python interpreter (AGENTS.md section 3)');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { spawnSync } = require('node:child_process') as typeof import('node:child_process');
    for (const [version, newer] of [['0.19.0', ['wandas 0.19.0']], ['1.0.0rc1', ['wandas 1.0.0rc1']], ['0.18.2', []], ['0.17.0', []], [null, []]] as const) {
        const installed = version === null ? 'raise m.PackageNotFoundError(name)' : `return "${version}"`;
        const stub = `import importlib.metadata as m\nold = m.version\ndef version(name):\n    if name == "wandas": ${installed}\n    return old(name)\nm.version = version\n`;
        const run: { status: number | null; stdout: string; stderr: string } = spawnSync(python.command, [...python.args, '-c', stub + script], { encoding: 'utf8' });
        assert.equal(run.status, 0, run.stderr);
        assert.deepEqual((JSON.parse(run.stdout) as { newer: string[] }).newer, newer, String(version));
    }
});

test('a backend that starts with packages too old leaves the warning, until they are installed (#1371)', async () => {
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({
        platform: 'linux',
        warningAnswers: [undefined, 'Install'],
        spawnImpl: (...spawnArgs: unknown[]) => fakeProcess((proc) => {
            if ((spawnArgs[1] as string[])[0] === '-c') { proc.stdout.emit('data', Buffer.from(checkOutput(['wandas>=0.16.0']))); }
            proc.emit('close', 0);
        }),
    });
    const item = statusItem();
    const candidates = pythonEnvironment.getPythonCandidates(), label = 'python3';
    const installs: string[] = [];
    pythonEnvironment.onInstallingPackages(ended => { installs.push('begun'); void ended.then(() => installs.push('ended')); });
    try {
        // The notification closed without an answer; listing the folder starts the backend with the old wandas.
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies(candidates, item as never), false);
        pythonEnvironment.backendStarted(item as never);
        assert.equal(item.text, `Python: ${label} $(warning)`, 'Fix: PythonEnvironment.backendStarted');
        assert.equal(pythonEnvironment.getCurrentPythonEnvironmentState().packagesMissing, true);
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies(candidates, item as never), true);
        assert.deepEqual(installs, ['begun', 'ended'], 'the backend rests from before the install to its end');
        pythonEnvironment.setStatusBarWarning(item as never, label, 'stopped');
        assert.equal(pythonEnvironment.getCurrentPythonEnvironmentState().packagesMissing, undefined, 'a Python that stopped lacks nothing');
        pythonEnvironment.backendStarted(item as never);
        assert.equal(item.text, `Python: ${label}`);
    } finally {
        restore();
    }
});

test('an interpreter refused in an untrusted workspace is not said to lack the packages of the one before it (#1371)', async () => {
    const { pythonEnvironment, restore } = loadPythonEnvironmentModule({
        platform: 'linux',
        trusted: false,
        workspaceFolderRoot: makeWorkspace(['.venv']),
        warningAnswers: [undefined, undefined],
        spawnImpl: () => fakeProcess((proc) => {
            proc.stdout.emit('data', Buffer.from(checkOutput(['wandas>=0.16.0'])));
            proc.emit('close', 0);
        }),
    });
    const item = statusItem();
    try {
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies('python3', item as never), false);
        assert.equal(pythonEnvironment.getCurrentPythonEnvironmentState().packagesMissing, true);
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies('.venv', item as never), false);
        const state = pythonEnvironment.getCurrentPythonEnvironmentState();
        assert.match(state.tooltip, /Restricted Mode/);
        assert.equal(state.packagesMissing, undefined);
    } finally {
        restore();
    }
});

test('an environment without pip gets Python\'s own once, and the install is started again', async () => {
    for (const [ensured, sequence, expected] of [
        [0, ['pip', 'ensurepip', 'pip'], true],
        [1, ['pip', 'ensurepip'], false],
    ] as const) {
        const started: string[] = [];
        const { pythonEnvironment, warningMessages, infoMessages, restore } = loadPythonEnvironmentModule({
            warningAnswers: ['Install'],
            spawnImpl: (...spawnArgs: unknown[]) => {
                const args = spawnArgs[1] as string[];
                if (args[0] === '-m') { started.push(args[1]); }
                if (args[1] === 'ensurepip') { assert.deepEqual(args, ['-m', 'ensurepip', '--default-pip']); }
                const noPip = args[1] === 'pip' && !started.includes('ensurepip');
                return fakeProcess((proc) => {
                    if (args[0] === '-c') { proc.stdout.emit('data', Buffer.from(checkOutput(['numpy>=2.0.2']))); }
                    if (noPip) { proc.stderr.emit('data', Buffer.from('/w/.venv/bin/python: No module named pip\n')); }
                    proc.emit('close', noPip ? 1 : args[1] === 'ensurepip' ? ensured : 0);
                });
            },
        });
        try {
            assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies('.venv', statusItem() as never), expected);
            assert.deepEqual(started, sequence);
            assert.deepEqual(infoMessages, expected ? ['Python packages installed.'] : []);
            assert.deepEqual(warningMessages.slice(1), expected ? [] : ['pip is not available in .venv. Select another environment or create one.']);
        } finally {
            restore();
        }
    }
});

test('the setup log keeps a Japanese path whole: Python writes UTF-8, and a character split between chunks is put together', async () => {
    const line = Buffer.from('Installing into C:\\ユーザー\\測定\\.venv\n');
    const environments: Array<NodeJS.ProcessEnv | undefined> = [];
    const { pythonEnvironment, log, restore } = loadPythonEnvironmentModule({
        warningAnswers: ['Install'],
        spawnImpl: (...spawnArgs: unknown[]) => {
            const args = spawnArgs[1] as string[];
            environments.push((spawnArgs[2] as { env?: NodeJS.ProcessEnv }).env);
            return fakeProcess((proc) => {
                if (args[0] === '-c') { proc.stdout.emit('data', Buffer.from(checkOutput(['numpy>=2.0.2']))); }
                else { for (const byte of line) { proc.stdout.emit('data', Buffer.from([byte])); } }
                proc.emit('close', 0);
            });
        },
    });
    try {
        assert.equal(await pythonEnvironment.checkAndPromptInstallDependencies('python3', statusItem() as never), true);
        assert.ok(log().includes(line.toString()), log());
        // The rest of the environment is kept.
        const expected = { ...process.env, PYTHONIOENCODING: 'utf-8' };
        assert.deepEqual(environments, [expected, expected]);
    } finally {
        restore();
    }
});

const CREATE_SHARED = 'Create Environment (about 570 MB)';

/** An extension storage that is not there yet, and Python processes that make a venv and install into it. */
function sharedStorage(t: TestContext, check: (command: string) => string | null) {
    const root = makeWorkspace();
    t.after(() => { rmSync(root, { recursive: true, force: true }); });
    const storagePath = path.join(root, 'storage'), shared = path.join(storagePath, 'python-env');
    const started: string[] = [];
    const spawnImpl = (...spawnArgs: unknown[]): FakeProcess => {
        const command = spawnArgs[0] as string, args = spawnArgs[1] as string[];
        const said = args[0] === '-c' ? check(command) : '';
        started.push(`${command === venvInterpreter(shared) ? 'shared' : command} ${args[0] === '-c' ? 'check' : args[1]}`);
        return fakeProcess((proc) => {
            if (args[1] === 'venv') { makeVenv(args[2]); }
            if (said === null) { proc.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })); return; }
            proc.stdout.emit('data', Buffer.from(said));
            proc.emit('close', 0);
        });
    };
    return { root, storagePath, shared, started, spawnImpl };
}

test('no folder open and a Python of the operating system: one press makes the shared environment and stores it for every folder (#1293)', async (t) => {
    const { storagePath, shared, started, spawnImpl } = sharedStorage(t, () => checkOutput(['numpy>=2.0.2'], true));
    const { pythonEnvironment, warningButtons, updates, progressTitles, infoMessages, restore } = loadPythonEnvironmentModule({ storagePath, spawnImpl, warningAnswers: [CREATE_SHARED], platform: 'linux' });
    t.after(restore);
    await pythonEnvironment.checkAndPromptInstallDependencies('python3', statusItem() as never);
    assert.deepEqual(warningButtons, [[CREATE_SHARED, 'Select Environment']]);
    assert.deepEqual(started, ['python3 check', 'python3 check', 'python3 venv', 'shared pip']);
    assert.deepEqual(updates, [{ key: 'pythonCommand', value: shared, target: 'global' }]);
    assert.deepEqual(progressTitles, ['Creating WaveGaze environment', 'Installing Python packages into WaveGaze environment']);
    assert.deepEqual(infoMessages, ['Python packages installed.']);
    assert.equal(existsSync(`${shared}.lock`), false);
    const item = statusItem();
    pythonEnvironment.setStatusBarNormal(item as never, shared);
    assert.equal(item.text, 'Python: WaveGaze environment');
});

test('the shared environment takes the place of a choice this workspace holds, and is used as it is when it is complete', async (t) => {
    const { root, storagePath, shared, started, spawnImpl } = sharedStorage(t, command => (command.includes('python-env') ? checkOutput([]) : checkOutput(['numpy>=2.0.2'])));
    makeVenv(shared);
    const { pythonEnvironment, warningButtons, updates, quickPickCalls, restore } = loadPythonEnvironmentModule({
        storagePath, spawnImpl, workspaceFolderRoot: root, workspacePythonCommand: 'python3', warningAnswers: ['Use the WaveGaze Environment'],
    });
    t.after(restore);
    await pythonEnvironment.checkAndPromptInstallDependencies('python3', statusItem() as never);
    assert.deepEqual(warningButtons, [['Install', 'Use the WaveGaze Environment', 'Select Environment']], 'the user chose this Python: installing into it comes first');
    assert.deepEqual(started, ['python3 check', 'shared check']);
    assert.deepEqual(updates, [{ key: 'pythonCommand', value: shared, target: 'global' }, { key: 'pythonCommand', value: undefined, target: 'workspace' }]);
    // (The settings here keep the workspace's python3: it is still the one in use, and lacks its packages.)
    await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
    assert.deepEqual((quickPickCalls[0].items as Array<{ label: string }>).map(({ label }) => label), ['$(cloud-download) Install the packages...', 'python3', 'WaveGaze environment', 'Other', '$(add) Create .venv and install packages', '$(folder) Browse...']);
});

test('after an update the shared environment gets only what it lacks, and is checked again', async (t) => {
    const { storagePath, shared, started, spawnImpl } = sharedStorage(t, () => checkOutput(['wandas>=9'], false, [], true));
    makeVenv(shared);
    const { pythonEnvironment, warningButtons, updates, restore } = loadPythonEnvironmentModule({ storagePath, spawnImpl, currentPythonCommand: shared, warningAnswers: ['Install'] });
    t.after(restore);
    const reselected: string[] = [];
    pythonEnvironment.onDidReselectPythonCommand(command => { reselected.push(command); });
    await pythonEnvironment.checkAndPromptInstallDependencies(shared, statusItem() as never);
    assert.deepEqual(warningButtons, [['Install', 'Select Environment']]);
    assert.deepEqual(started, ['shared check', 'shared check', 'shared pip']);
    assert.deepEqual([updates, reselected], [[], [shared]]);
});

test('two windows that create the shared environment at once: one makes it, the other says that it is on its way', async (t) => {
    const { storagePath, shared, started, spawnImpl } = sharedStorage(t, () => checkOutput(['numpy>=2.0.2'], true));
    // pip ends once the other window was told, so that it always asks while this one works.
    const slowPip = (...spawnArgs: unknown[]): FakeProcess => ((spawnArgs[1] as string[])[1] === 'pip' ? fakeProcess((proc) => {
        started.push('shared pip');
        const end = (left: number): void => { if (infoMessages.length || !left) proc.emit('close', 0); else setTimeout(end, 5, left - 1); };
        end(400);
    }) : spawnImpl(...spawnArgs));
    const { pythonEnvironmentModule, pythonEnvironment: first, updates, infoMessages, restore } = loadPythonEnvironmentModule({ storagePath, spawnImpl: slowPip, showQuickPickResult: { action: 'shared' }, platform: 'linux' });
    t.after(restore);
    const second = new pythonEnvironmentModule.PythonEnvironment(EXTENSION_PATH, storagePath, 'linux');
    await Promise.all([first, second].map(window => window.selectPythonEnvironment(statusItem() as never)));
    assert.equal(started.filter(command => command.endsWith(' venv')).length, 1);
    assert.deepEqual(updates, [{ key: 'pythonCommand', value: shared, target: 'global' }]);
    assert.equal(infoMessages.filter(message => message.startsWith('The Python environment is being created already')).length, 1);
});

test('while another window works on the shared environment, this one installs nothing into it, and takes it up when it is ready', async (t) => {
    const cases = [
        { missing: [], workspacePythonCommand: undefined, took: { updates: [], reselected: 1 } },
        { missing: [], workspacePythonCommand: '.venv', took: { updates: ['global', 'workspace'], reselected: 0 } },
        // Another Python chosen while this window waited stays, in the user settings or the workspace's.
        { missing: [], workspacePythonCommand: undefined, meanwhile: { currentPythonCommand: '/usr/bin/python3' }, took: { updates: [], reselected: 0 } },
        { missing: [], workspacePythonCommand: '.venv', meanwhile: { workspacePythonCommand: '/usr/bin/python3' }, took: { updates: [], reselected: 0 } },
        // The setup in the other window failed: this one keeps what it has.
        { missing: ['numpy>=2.0.2'], workspacePythonCommand: '.venv', took: { updates: [], reselected: 0 } },
    ];
    for (const { missing, workspacePythonCommand, meanwhile, took } of cases) {
        const { root, storagePath, shared, started, spawnImpl } = sharedStorage(t, () => checkOutput(missing));
        makeVenv(shared);
        writeFileSync(`${shared}.lock`, 'another-computer\n1');
        const options = { storagePath, spawnImpl, workspaceFolderRoot: root, currentPythonCommand: shared, workspacePythonCommand, showQuickPickResult: { action: 'shared' } };
        const { pythonEnvironment, infoMessages, updates, restore } = loadPythonEnvironmentModule(options);
        let reselected = 0;
        pythonEnvironment.onDidReselectPythonCommand(() => { reselected++; });
        try {
            await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
            assert.equal(await pythonEnvironment.installOptionalPackage('sounddevice'), false);
            assert.deepEqual(infoMessages, [
                'The Python environment is being created already, perhaps in another window. It is used here too when it is ready.',
                'Packages are being installed into the WaveGaze environment already, perhaps from another window. Try again when that is done.',
            ]);
            assert.deepEqual([started, updates, reselected], [[], [], 0], 'nothing while it is held');
            Object.assign(options, meanwhile);
            rmSync(`${shared}.lock`);
            for (let index = 0; index < 300 && !started.length; index++) { await new Promise(resolve => setTimeout(resolve, 10)); }
            await settle();
            assert.deepEqual({ updates: updates.map(({ target }) => target), reselected }, took);
            options.currentPythonCommand = shared;
            assert.equal(await pythonEnvironment.installOptionalPackage('sounddevice'), true);
            assert.deepEqual([started, existsSync(`${shared}.lock`)], [['shared check', 'shared pip'], false]);
        } finally {
            restore();
        }
    }
});

test('a cancelled creation of the shared environment leaves nothing behind and can be repeated', async (t) => {
    const { storagePath, shared, spawnImpl } = sharedStorage(t, () => checkOutput(['numpy>=2.0.2'], true));
    const hanging = loadPythonEnvironmentModule({ storagePath, showQuickPickResult: { action: 'shared' }, cancelProgress: true, platform: 'linux', spawnImpl: partialVenvSpawn('hang') });
    try {
        await hanging.pythonEnvironment.selectPythonEnvironment(statusItem() as never);
        assert.deepEqual([existsSync(shared), existsSync(`${shared}.lock`), hanging.updates], [false, false, []]);
        assert.deepEqual(hanging.infoMessages, ['Installing the Python packages was cancelled.']);
    } finally {
        hanging.restore();
    }
    const again = loadPythonEnvironmentModule({ storagePath, showQuickPickResult: { action: 'shared' }, platform: 'linux', spawnImpl });
    t.after(again.restore);
    await again.pythonEnvironment.selectPythonEnvironment(statusItem() as never);
    assert.deepEqual(again.updates, [{ key: 'pythonCommand', value: shared, target: 'global' }]);
});

test('a chosen environment that is gone is replaced by the shared one, made with the system\'s Python', async (t) => {
    const { storagePath, shared, started, spawnImpl } = sharedStorage(t, command => (command.startsWith('python') ? checkOutput(['numpy>=2.0.2'], true) : null));
    const { pythonEnvironment, warningButtons, updates, restore } = loadPythonEnvironmentModule({ storagePath, spawnImpl, currentPythonCommand: '/gone', warningAnswers: [CREATE_SHARED], platform: 'linux' });
    t.after(restore);
    await pythonEnvironment.checkAndPromptInstallDependencies('/gone', statusItem() as never);
    for (let index = 0; index < 100 && !updates.length; index++) { await new Promise(resolve => setTimeout(resolve, 10)); }
    assert.equal(warningButtons[0][0], CREATE_SHARED);
    assert.deepEqual(started.slice(2), ['python3 check', 'python3 venv', 'shared pip']);
    assert.deepEqual(updates, [{ key: 'pythonCommand', value: shared, target: 'global' }]);
});

test('a chosen `python` that is not there leaves `python3` untried, so the shared environment is offered; with both tried it is not', async (t) => {
    const { storagePath, spawnImpl } = sharedStorage(t, () => null);
    for (const [currentPythonCommand, offered] of [['python', true], [undefined, false]] as const) {
        const { pythonEnvironment, warningButtons, restore } = loadPythonEnvironmentModule({ storagePath, spawnImpl, currentPythonCommand, platform: 'linux' });
        try {
            await pythonEnvironment.checkAndPromptInstallDependencies(pythonEnvironment.getPythonCandidates(), statusItem() as never);
            await settle();
            assert.equal(warningButtons[0].includes(CREATE_SHARED), offered, String(currentPythonCommand));
        } finally {
            restore();
        }
    }
});

test('an environment that is complete stays when VS Code cannot save the setting, and the message says that', async (t) => {
    const cases = [
        { action: 'shared', settingsNotWritten: 'global' },
        { action: 'shared', settingsNotWritten: 'workspace' },
        { action: 'create-venv', settingsNotWritten: 'workspace' },
    ] as const;
    for (const { action, settingsNotWritten } of cases) {
        const { root, storagePath, shared, spawnImpl } = sharedStorage(t, () => checkOutput(['numpy>=2.0.2'], true));
        const { pythonEnvironment, errorMessages, infoMessages, restore } = loadPythonEnvironmentModule({
            storagePath, spawnImpl, settingsNotWritten, workspaceFolderRoot: root, workspacePythonCommand: 'python3', showQuickPickResult: { action }, platform: 'linux',
        });
        const made = action === 'shared' ? shared : path.join(root, '.venv'), name = action === 'shared' ? 'WaveGaze environment' : made;
        try {
            await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
            await settle();
            assert.deepEqual(errorMessages, [`The environment is ready (${name}), but it is not selected, because VS Code could not save the setting: Unable to write into settings.json`]);
            assert.deepEqual([infoMessages, existsSync(made), existsSync(`${shared}.lock`)], [[], true, false], `${action} ${settingsNotWritten}`);
        } finally {
            restore();
        }
    }
});

test('a Python that writes the environment to another place (Microsoft Store) is named as the reason', async (t) => {
    const { storagePath, shared } = sharedStorage(t, () => null);
    const { pythonEnvironment, errorMessages, updates, restore } = loadPythonEnvironmentModule({
        storagePath, showQuickPickResult: { action: 'shared' }, platform: 'linux',
        spawnImpl: () => fakeProcess((proc) => { proc.stdout.emit('data', Buffer.from(checkOutput([]))); proc.emit('close', 0); }),
    });
    t.after(restore);
    await pythonEnvironment.selectPythonEnvironment(statusItem() as never);
    assert.equal(errorMessages.length, 1);
    assert.ok(errorMessages[0].startsWith(`This Python wrote the environment to another place than ${shared}`));
    assert.deepEqual(updates, []);
});
