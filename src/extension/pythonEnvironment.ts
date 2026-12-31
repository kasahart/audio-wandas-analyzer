import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { StringDecoder } from 'string_decoder';
import * as vscode from 'vscode';
import { fillTemplate, getStrings, type UiStrings } from '../shared/i18n/strings';
import {
    DEFAULT_PYTHON_COMMAND,
    extensionPythonCandidates,
    fallbackPythonCommands,
    firstRunningPython,
    invocationText,
    isLikelyCommand,
    kindOf,
    pythonInvocation,
    resolvePythonCommand,
    virtualEnvPythonCommand,
    workspaceVenvCommands,
    type PythonInvocation,
    type PythonProbeFailure,
} from './pythonInterpreter';
import { pickItem, showError, showInformation, showWarning, withoutIcons, withProgress, type PickItem } from './notify';
import { setupLockFree, takeSetupLock } from './setupLock';

export { resolvePythonCommand };

const REQUIRED_PACKAGES = [
    {
        modules: ['numpy'],
        distribution: 'numpy',
        requirement: 'numpy>=2.0.2',
        minimum: [2, 0, 2],
    },
    {
        modules: ['scipy'],
        distribution: 'scipy',
        requirement: 'scipy>=1.13',
        minimum: [1, 13, 0],
    },
    {
        modules: ['soundfile'],
        distribution: 'soundfile',
        requirement: 'soundfile>=0.12',
        minimum: [0, 12, 0],
    },
    {
        modules: ['wandas', 'mosqito', 'librosa'],
        distribution: 'wandas',
        requirement: 'wandas[psychoacoustic,effects]>=0.18.0,<0.19.0',
        minimum: [0, 18, 0],
        maximum: [0, 19, 0],
    },
] as const;
/** The oldest Python the backend runs on (pyproject.toml `requires-python`). */
const MINIMUM_PYTHON = [3, 10] as const;
/** The oldest Python a person who has none is told to install: the README's. */
const RECOMMENDED_PYTHON = '3.11';
const INSTALL_TIMEOUT_MS = 20 * 60 * 1000;
const CREATE_VENV_TIMEOUT_MS = 5 * 60 * 1000;
const PYTHON_EXTENSION_TIMEOUT_MS = 5000;
const SELECT_ENVIRONMENT_COMMAND = 'audioWandasAnalyzer.selectPythonEnvironment';

function strings(): UiStrings {
    return getStrings(vscode.env.language);
}

function hasExplicitPythonCommand(config: vscode.WorkspaceConfiguration): boolean {
    const inspected = config.inspect<string>('pythonCommand');
    // Restricted Mode ignores workspace values of this restricted setting, so only the user value is in effect.
    const values = vscode.workspace.isTrusted
        ? [inspected?.globalValue, inspected?.workspaceValue, inspected?.workspaceFolderValue]
        : [inspected?.globalValue];
    return values.some(value => value !== undefined);
}

function isInsideWorkspace(candidate: string): boolean {
    return (vscode.workspace.workspaceFolders ?? []).some((folder) => {
        const relative = path.relative(folder.uri.fsPath, candidate);
        return relative === '' || (relative !== '..' && !relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
    });
}

/** Drops an auto-detected interpreter that an untrusted workspace supplies. */
function trustedCandidate(pythonCommand: string | undefined): string | undefined {
    return pythonCommand && !vscode.workspace.isTrusted && isInsideWorkspace(pythonCommand) ? undefined : pythonCommand;
}

function virtualEnvInterpreter(): string | undefined {
    return trustedCandidate(virtualEnvPythonCommand());
}

interface PythonExtensionApi {
    environments?: {
        getActiveEnvironmentPath?(resource?: vscode.Uri): { path?: unknown } | undefined;
        onDidChangeActiveEnvironmentPath?: vscode.Event<unknown>;
    };
}

const DEPENDENCY_CHECK_SCRIPT = `
import sys

# Before anything an old Python lacks: every other line may use what MINIMUM_PYTHON has.
if sys.version_info < (${MINIMUM_PYTHON.join(', ')}):
    print('{"tooOld": "%d.%d.%d"}' % tuple(sys.version_info[:3]))
    sys.exit(0)

import importlib.util
import importlib.metadata
import json
import os
import sysconfig

try:
    from packaging.version import InvalidVersion, Version
except ImportError:
    InvalidVersion = None
    Version = None

required = ${JSON.stringify(REQUIRED_PACKAGES)}
cwd = os.getcwd()
sys.path = [entry for entry in sys.path if entry not in ("", cwd)]

def version_key(value):
    parts = []
    for component in value.split("+", 1)[0].split("."):
        digits = ""
        for character in component:
            if not character.isdigit():
                break
            digits += character
        if not digits:
            break
        parts.append(int(digits))
    return tuple((parts + [0, 0, 0])[:3])

def is_prerelease(value):
    public = value.split("+", 1)[0].lower()
    return any(marker in public for marker in ("a", "b", "rc", "dev"))

def needs_install(item):
    if any(importlib.util.find_spec(module) is None for module in item["modules"]):
        return True
    try:
        installed = importlib.metadata.version(item["distribution"])
    except importlib.metadata.PackageNotFoundError:
        return True
    if Version is not None:
        try:
            current = Version(installed)
            minimum = Version(".".join(str(part) for part in item["minimum"]))
            maximum = Version(".".join(str(part) for part in item["maximum"])) if "maximum" in item else None
        except InvalidVersion:
            return True
        return current.is_prerelease or current < minimum or (maximum is not None and current >= maximum)
    if is_prerelease(installed):
        return True
    current = version_key(installed)
    minimum = tuple(item["minimum"])
    maximum = tuple(item["maximum"]) if "maximum" in item else None
    return current < minimum or (maximum is not None and current >= maximum)

def newer_than_allowed(item):
    # The version of a package that an install would replace with an older one; None otherwise.
    if "maximum" not in item:
        return None
    try:
        installed = importlib.metadata.version(item["distribution"])
    except importlib.metadata.PackageNotFoundError:
        return None
    return installed if version_key(installed) >= tuple(item["maximum"]) else None

missing = list(dict.fromkeys(item["requirement"] for item in required if needs_install(item)))
newer = [item["distribution"] + " " + newer_than_allowed(item) for item in required if newer_than_allowed(item)]
in_virtual_env = sys.prefix != getattr(sys, "base_prefix", sys.prefix)
marker = os.path.join(sysconfig.get_path("stdlib"), "EXTERNALLY-MANAGED")
print(json.dumps({"missing": missing, "newer": newer, "inVirtualEnv": in_virtual_env, "externallyManaged": not in_virtual_env and os.path.isfile(marker)}))
`;

/** What an interpreter that runs still needs. */
export interface DependencyCheck {
    missingPackages: string[];
    /** Packages it has in a newer version than the app works with, as "wandas 0.19.0": installing would replace them with older ones. */
    newerPackages: string[];
    /** A virtual environment, whose packages are its own: installing there touches nothing else of the user's. */
    inVirtualEnv: boolean;
    /** PEP 668: the operating system's Python, into which pip does not install. */
    externallyManaged: boolean;
}

export interface PythonEnvironmentState {
    pythonCommand: string;
    status: 'normal' | 'warning';
    tooltip: string;
    /** Packages are to be installed first: until then no recording is read. */
    packagesMissing?: true;
}

/**
 * No candidate interpreter can be used: none ran the dependency check, or those that did are too old. The message names
 * every candidate with why, and the setting that chooses the interpreter: the one notification for this case.
 */
class NoPythonRunsError extends Error {
    readonly tooltip: string;

    /** `wholeSystem`: the system's own commands were tried too, so Python has to be installed first. */
    constructor(failures: readonly { label: string; error: unknown }[], readonly wholeSystem: boolean) {
        const text = strings();
        const tooOld = failures.some(({ error }) => error instanceof PythonTooOldError);
        super(fillTemplate(tooOld ? text.pyTooOld : wholeSystem ? text.pyNoPython : text.pyNoInterpreterRuns, {
            minimum: MINIMUM_PYTHON.join('.'),
            recommended: RECOMMENDED_PYTHON,
            tried: failures.map(({ label, error }) => `${label} (${probeFailureReason(error)})`).join('; '),
        }));
        this.name = 'NoPythonRunsError';
        this.tooltip = tooOld ? fillTemplate(text.pyTooltipTooOld, { minimum: MINIMUM_PYTHON.join('.') }) : text.pyTooltipNoInterpreterRuns;
    }
}

/**
 * Why a candidate did not run, in a few words: not found, or one line of what its check printed. That is the first
 * line, except for a Python traceback, whose cause (`ModuleNotFoundError: …`) is its last line.
 */
function probeFailureReason(error: unknown): string {
    const text = strings();
    if (error instanceof PythonNotFoundError) { return text.pyCandidateNotFound; }
    if (error instanceof PythonTooOldError) { return error.message; }
    const lines = (error instanceof Error ? error.message : String(error)).trim().split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
    const line = (lines[0]?.startsWith('Traceback') ? lines.at(-1) : lines[0]) ?? '';
    return fillTemplate(text.pyCandidateFailed, { detail: line.length > 160 ? `${line.slice(0, 160)}…` : line });
}

class PythonNotFoundError extends Error {
    constructor(pythonCommand: string) {
        super(fillTemplate(strings().pyInterpreterNotFound, { command: pythonCommand }));
        this.name = 'PythonNotFoundError';
    }
}

/** The candidate runs, but is older than MINIMUM_PYTHON: nothing is installed into it, and the next candidate is tried. */
class PythonTooOldError extends Error {
    constructor(version: string) {
        super(`Python ${version}`);
        this.name = 'PythonTooOldError';
    }
}

class UntrustedWorkspacePathError extends Error {
    constructor(pythonCommand: string) {
        super(fillTemplate(strings().pyUntrustedWorkspacePath, { command: pythonCommand }));
        this.name = 'UntrustedWorkspacePathError';
    }
}

class PipNotAvailableError extends Error {
    constructor(pythonCommand: string) {
        super(fillTemplate(strings().pyPipUnavailable, { command: pythonCommand }));
        this.name = 'PipNotAvailableError';
    }
}

class ExternallyManagedError extends Error {
    constructor(pythonCommand: string) {
        super(fillTemplate(strings().pyExternallyManaged, { command: pythonCommand }));
        this.name = 'ExternallyManagedError';
    }
}

/** A setup step failed in a way the user can only act on, so `message` is already the localized notification text. */
class SetupError extends Error {
    constructor(message: string, readonly cancelled = false, readonly otherPython = false) {
        super(message);
        this.name = 'SetupError';
    }
}

interface PythonQuickPickItem extends PickItem {
    pythonCommand?: string;
    /** 'install' and 'current': the interpreter in use is checked again, and no setting changes. */
    action?: 'browse' | 'create-venv' | 'shared' | 'install' | 'current';
}

/** A candidate given as a string (a setting value: path, folder or command) or as a command with arguments. */
function asInvocation(candidate: string | PythonInvocation): PythonInvocation {
    return typeof candidate === 'string' ? pythonInvocation(candidate) : candidate;
}

/** A candidate as it is started: its command resolved (resolveConfiguredPythonCommand), its arguments kept. */
export function resolveConfiguredInvocation(candidate: string | PythonInvocation): PythonInvocation {
    const { command, args } = asInvocation(candidate);
    return { command: resolveConfiguredPythonCommand(command), args };
}

/**
 * Resolves `pythonCommand` against the workspace folder. While the workspace is untrusted a relative path is
 * refused, because it would start a program the folder supplies.
 */
export function resolveConfiguredPythonCommand(pythonCommand: string): string {
    const root = getWorkspaceRoot();
    const pathApi = process.platform === 'win32' ? path.win32 : path.posix;
    if (root && !vscode.workspace.isTrusted && !isLikelyCommand(pythonCommand) && !pathApi.isAbsolute(pythonCommand)) {
        throw new UntrustedWorkspacePathError(pythonCommand);
    }
    return resolvePythonCommand(pythonCommand, process.platform, root);
}

function getWorkspaceRoot(): string | undefined {
    return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

function canCreateWorkspaceVenv(): boolean {
    const root = getWorkspaceRoot();
    return root !== undefined && vscode.workspace.isTrusted && !fs.existsSync(path.join(root, '.venv'));
}

export function setStatusBarImporting(item: vscode.StatusBarItem, pythonCommand: string): void {
    item.text = `$(sync~spin) ${strings().pyStatusImporting}`;
    item.tooltip = `${strings().pyTooltipImporting}\n${pythonCommand}`;
    item.backgroundColor = undefined;
}

type ProblemAction = 'select' | 'shared' | 'show-log' | 'open-browser' | 'get-python' | 'retry';

/** Where a person without Python gets it. */
export const PYTHON_DOWNLOAD_URL = 'https://www.python.org/downloads/';

/** The browser version, which needs no Python; offered when no interpreter is found. */
export const BROWSER_VERSION_URL = 'https://kasahart.github.io/audio-wandas-analyzer/';

/** The setup commands' output as UTF-8 on every system: a Japanese Windows writes paths in its own code page otherwise. */
const setupEnv = (): NodeJS.ProcessEnv => ({ ...process.env, PYTHONIOENCODING: 'utf-8' });

interface LoggedRun {
    code: number | null;
    /** The run's stdout and stderr, kept to recognise known failures such as PEP 668. */
    output: string;
    cancelled: boolean;
    timedOut: boolean;
}

/** Runs a setup command with its output streamed to the setup log and the progress notification. */
function runLogged(
    log: vscode.OutputChannel,
    python: PythonInvocation,
    args: string[],
    cwd: string,
    timeoutMs: number,
    progress: vscode.Progress<{ message?: string }>,
    token: vscode.CancellationToken,
): Promise<LoggedRun> {
    const command = python.command;
    log.appendLine(`$ ${invocationText(python)} ${args.join(' ')}`);
    return new Promise((resolve, reject) => {
        const child = spawn(command, [...python.args, ...args], { cwd, env: setupEnv(), stdio: ['ignore', 'pipe', 'pipe'] });
        let output = '';
        let cancelled = false;
        let timedOut = false;
        const onText = (textChunk: string): void => {
            if (!textChunk) { return; }
            output += textChunk;
            log.append(textChunk);
            const lastLine = textChunk.split(/\r?\n/u).map(line => line.trim()).filter(Boolean).pop();
            if (lastLine) { progress.report({ message: lastLine.slice(0, 120) }); }
        };
        // Decoded by stream: a character's bytes may come in two chunks.
        for (const stream of [child.stdout, child.stderr]) {
            const decoder = new StringDecoder('utf8');
            stream.on('data', (chunk: Buffer) => { onText(decoder.write(chunk)); });
            stream.on('end', () => { onText(decoder.end()); });
        }
        const timer = setTimeout(() => {
            timedOut = true;
            child.kill();
        }, timeoutMs);
        const cancellation = token.onCancellationRequested(() => {
            cancelled = true;
            child.kill();
        });
        child.on('error', (error: NodeJS.ErrnoException) => {
            clearTimeout(timer);
            cancellation.dispose();
            log.appendLine(error.message);
            reject(error.code === 'ENOENT' || error.code === 'EACCES' ? new PythonNotFoundError(invocationText(python)) : error);
        });
        child.on('close', (code: number | null) => {
            clearTimeout(timer);
            cancellation.dispose();
            log.appendLine(`[exit ${code ?? 'killed'}]`);
            resolve({ code, output, cancelled, timedOut });
        });
    });
}

function interruptedError(run: LoggedRun, timeoutMs: number): SetupError | undefined {
    const text = strings();
    if (run.cancelled) { return new SetupError(text.pyInstallCancelled, true); }
    if (run.timedOut) { return new SetupError(fillTemplate(text.pyInstallTimedOut, { minutes: Math.round(timeoutMs / 60000) })); }
    return undefined;
}

/**
 * Why pip failed, where its output tells and the person can do something about it: a full disk, no way to the package
 * server, or a package that is not made for this Python (too new, 32-bit), which pip then tries to compile. pip's own
 * last line names none of them ("No matching distribution found for numpy" without a network).
 */
function installFailure(output: string): SetupError {
    const text = strings();
    if (/No space left on device|\[Errno 28\]|\[WinError 112\]/u.test(output)) { return new SetupError(text.pyDiskFull); }
    const notForThisPython = (): SetupError => new SetupError(text.pyNotForThisPython, false, true);
    if (output.includes('ssl module in Python is not available')) { return notForThisPython(); }
    // A WARNING is an attempt that pip repeated, perhaps with success. Where it gave up it names the error, or it knows
    // no version of a package at all: every other refusal (a proxy's 403 or 407) shows only so. A build that could not
    // fetch its own tools says that too, so this comes before the failed build.
    const final = output.split(/\r?\n/u).filter(line => !/^\s*WARNING:/u.test(line)).join('\n');
    if (/HTTP error \d|(?:Connection|Timeout|Proxy|SSL|Protocol|Resolution)Error|IncompleteRead/u.test(final)
        || (final.includes('(from versions: none)') && !final.includes('require a different python version'))) { return new SetupError(text.pyNoNetwork); }
    if (/subprocess-exited-with-error|metadata-generation-failed|Failed (?:building|to build)|No matching distribution found/iu.test(final)) { return notForThisPython(); }
    return new SetupError(text.pyInstallFailed);
}

/** Every requirement the backend needs; the same list the README's pip install line quotes. */
export function requiredPackageRequirements(): string[] {
    return [...new Set(REQUIRED_PACKAGES.map(item => item.requirement))];
}


/**
 * The interpreter selection, the status it reports and the setup log. `activate()` makes the one instance and hands
 * it to the parts that read or change the environment.
 */
export class PythonEnvironment implements vscode.Disposable {
    private defaultInterpreter: string | undefined;
    private readonly defaultInterpreterEmitter = new vscode.EventEmitter<void>();
    /** Fires when the interpreter used while `pythonCommand` is unset changes (Python extension selection). */
    readonly onDidChangeDefaultInterpreter = this.defaultInterpreterEmitter.event;
    private pythonExtensionSubscribed = false;
    private setupLog: vscode.OutputChannel | undefined;
    private readonly pythonEnvironmentStateEmitter = new vscode.EventEmitter<PythonEnvironmentState>();
    private currentPythonEnvironmentState: PythonEnvironmentState | undefined;
    private latestDependencyCheckRequestId = 0;
    /** This window waits for another that works on the shared environment (useSharedWhenReady). */
    private waitingForShared = false;
    /** The interpreter in use runs, and lacks packages (or has them too old): the last check said so and none was installed since. */
    private packagesMissing = false;
    /** That interpreter is the operating system's own: nothing can be installed into it. */
    private externallyManaged = false;
    private readonly installingEmitter = new vscode.EventEmitter<Promise<void>>();
    /**
     * Fires when packages are about to be installed into the interpreter in use, with a promise that resolves when the
     * install has ended, whatever became of it. The backend rests until then: it holds the old packages (and, on
     * Windows, their files, which pip then cannot replace).
     */
    readonly onInstallingPackages = this.installingEmitter.event;
    /** The candidate the last check found running, for the selection it was found for (getPythonCommand). */
    private found: { selection: string; candidate: PythonInvocation } | undefined;
    readonly onDidChangePythonEnvironmentState = this.pythonEnvironmentStateEmitter.event;
    private readonly reselectedEmitter = new vscode.EventEmitter<string>();
    /**
     * Fires when the user chose the interpreter `pythonCommand` already holds, so no configuration event follows
     * and the listener has to check the environment again itself.
     */
    readonly onDidReselectPythonCommand = this.reselectedEmitter.event;

    /**
     * Every setup command is started in `extensionPath`, as the backend is. `platform` decides the fallback
     * commands (pythonInterpreter.ts fallbackPythonCommands); tests inject it. `storagePath` is the extension's own
     * storage, which holds the environment shared by every folder.
     */
    constructor(private readonly extensionPath: string, private readonly storagePath: string, private readonly platform: NodeJS.Platform = process.platform) {}

    /**
     * The interpreters to try, in order, before relative-path resolution (pythonInterpreter.ts
     * extensionPythonCandidates): `audioWandasAnalyzer.pythonCommand` when the user set it, otherwise the one found by
     * `refreshDefaultInterpreter` (Python extension, then `VIRTUAL_ENV`), else the fallback commands of this OS.
     */
    getPythonCandidates(): PythonInvocation[] {
        const config = vscode.workspace.getConfiguration('audioWandasAnalyzer');
        return extensionPythonCandidates({
            configured: hasExplicitPythonCommand(config) ? config.get<string>('pythonCommand', DEFAULT_PYTHON_COMMAND) : undefined,
            active: this.defaultInterpreter,
            virtualEnv: virtualEnvInterpreter(),
        }, this.platform);
    }

    /**
     * The selection, as text: the first candidate (getPythonCandidates). It changes exactly when the candidates do,
     * so the extension compares it to know that the interpreter must be checked again.
     */
    getPythonCommand(): string {
        return invocationText(this.getPythonCandidates()[0]);
    }

    /**
     * The interpreter in use, unresolved: the candidate the last check found running for the current selection, else
     * the first candidate (not checked yet).
     */
    interpreterInUse(): PythonInvocation {
        const found = this.found;
        return found && found.selection === this.getPythonCommand() ? found.candidate : this.getPythonCandidates()[0];
    }

    /** interpreterInUse as shown in the status bar and messages: `py -3`, `.venv`. */
    interpreterLabel(): string {
        return invocationText(this.interpreterInUse());
    }

    /** interpreterInUse as the backend starts it (resolveConfiguredInvocation); throws for a refused workspace path. */
    backendInvocation(): PythonInvocation {
        return resolveConfiguredInvocation(this.interpreterInUse());
    }

    // The Python extension is optional: no extensionDependencies entry, and any failure falls back to VIRTUAL_ENV.
    private async pythonExtensionInterpreter(): Promise<string | undefined> {
        const extension = vscode.extensions.getExtension<PythonExtensionApi>('ms-python.python');
        if (!extension) { return undefined; }
        try {
            const api = extension.isActive
                ? extension.exports
                : await Promise.race([
                    Promise.resolve(extension.activate()),
                    new Promise<undefined>(resolve => { setTimeout(() => resolve(undefined), PYTHON_EXTENSION_TIMEOUT_MS); }),
                ]);
            const environments = api?.environments;
            if (!this.pythonExtensionSubscribed && environments?.onDidChangeActiveEnvironmentPath) {
                this.pythonExtensionSubscribed = true;
                environments.onDidChangeActiveEnvironmentPath(() => {
                    void this.refreshDefaultInterpreter().then((changed) => {
                        if (changed) { this.defaultInterpreterEmitter.fire(); }
                    });
                });
            }
            const active = environments?.getActiveEnvironmentPath?.(vscode.workspace.workspaceFolders?.[0]?.uri);
            return typeof active?.path === 'string' && active.path ? trustedCandidate(active.path) : undefined;
        } catch {
            return undefined;
        }
    }

    /** Looks up the interpreter `getPythonCommand` falls back to; true when it changed. */
    async refreshDefaultInterpreter(): Promise<boolean> {
        const previous = this.defaultInterpreter;
        this.defaultInterpreter = await this.pythonExtensionInterpreter() ?? virtualEnvInterpreter();
        return previous !== this.defaultInterpreter;
    }

    /** The one environment of the extension, used for every folder. (Not named `python`: that reads as an interpreter, isPythonExecutablePath.) */
    private get sharedPath(): string {
        return path.join(this.storagePath, 'python-env');
    }

    private sharedExists(): boolean {
        return fs.existsSync(resolvePythonCommand(this.sharedPath));
    }

    private sharedButton(): string {
        return this.sharedExists() ? strings().pyBtnUseShared : strings().pyBtnCreateShared;
    }

    /** An interpreter as the status bar and messages name it: the shared environment by its name, not its long path. */
    private shownName(pythonCommand: string): string {
        return pythonCommand === this.sharedPath ? strings().pySharedName : pythonCommand;
    }

    private pythonSetupLog(): vscode.OutputChannel {
        this.setupLog ??= vscode.window.createOutputChannel('WaveGaze Audio Analyzer (Python setup)');
        return this.setupLog;
    }

    dispose(): void {
        this.setupLog?.dispose();
        this.setupLog = undefined;
    }

    getCurrentPythonEnvironmentState(): PythonEnvironmentState {
        return this.currentPythonEnvironmentState
            ? { ...this.currentPythonEnvironmentState }
            : { pythonCommand: this.interpreterLabel(), status: 'normal', tooltip: strings().pyTooltipSelect };
    }

    setStatusBarNormal(item: vscode.StatusBarItem, pythonCommand: string): void {
        const tooltip = strings().pyTooltipSelect;
        item.text = `Python: ${withoutIcons(this.shownName(pythonCommand))}`;
        item.tooltip = tooltip;
        item.backgroundColor = undefined;
        this.currentPythonEnvironmentState = { pythonCommand, status: 'normal', tooltip };
        this.pythonEnvironmentStateEmitter.fire(this.currentPythonEnvironmentState);
    }

    /** The backend started: normal, unless the packages are still to be installed (it runs with older ones, and no recording is read). */
    backendStarted(item: vscode.StatusBarItem): void {
        if (!this.packagesMissing) { this.setStatusBarNormal(item, this.interpreterLabel()); }
    }

    setStatusBarWarning(
        item: vscode.StatusBarItem,
        pythonCommand: string,
        tooltip: string = strings().pyTooltipMissingDeps,
    ): void {
        item.text = `Python: ${withoutIcons(this.shownName(pythonCommand))} $(warning)`;
        item.tooltip = tooltip;
        item.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
        item.show();
        this.currentPythonEnvironmentState = { pythonCommand, status: 'warning', tooltip, ...(this.packagesMissing ? { packagesMissing: true } : {}) };
        this.pythonEnvironmentStateEmitter.fire(this.currentPythonEnvironmentState);
    }

    private async environmentChoices(): Promise<PythonQuickPickItem[]> {
        const text = strings();
        const root = getWorkspaceRoot();
        const current = this.interpreterLabel();
        // One environment has several names (`.venv`, its absolute path, its interpreter's): where they lead is compared.
        const inUse = resolvePythonCommand(current, process.platform, root);
        const found: PythonQuickPickItem[] = [];
        const seen = new Set<string>();
        const add = (pythonCommand: string | undefined, description: string): void => {
            if (!pythonCommand) { return; }
            const resolved = resolvePythonCommand(pythonCommand, process.platform, root);
            if (seen.has(resolved)) { return; }
            seen.add(resolved);
            found.push({
                label: pythonCommand,
                description: resolved === inUse ? `${text.pyPickCurrent} · ${description}` : description,
                pythonCommand,
            });
        };
        if (this.sharedExists()) {
            const resolved = resolvePythonCommand(this.sharedPath);
            found.push({
                label: text.pySharedName,
                description: resolved === inUse ? `${text.pyPickCurrent} · ${text.pyPickSharedDescription}` : text.pyPickSharedDescription,
                action: 'shared',
            });
            seen.add(resolved);
        }
        add(await this.pythonExtensionInterpreter(), text.pyPickFromPythonExtension);
        add(virtualEnvInterpreter(), text.pyPickFromVirtualEnv);
        for (const name of vscode.workspace.isTrusted && root ? workspaceVenvCommands(root) : []) {
            add(name, text.pyPickWorkspaceVenv);
        }
        // One chosen by hand, or the system's own that was found running, is none of those looked for: it is the one in use all the same.
        const isUsed = hasExplicitPythonCommand(vscode.workspace.getConfiguration('audioWandasAnalyzer')) || this.found?.candidate === this.interpreterInUse();
        if (isUsed && !seen.has(inUse)) {
            found.unshift({ label: current, description: text.pyPickCurrent, action: 'current' });
        }
        return [
            // The page and the status bar say that the packages are installed from here (#1384).
            ...(this.packagesMissing && !this.externallyManaged ? [{ icon: 'cloud-download', label: text.pyPickInstall, description: this.shownName(current), action: 'install' as const }] : []),
            ...found,
            { label: text.pyPickOther, kind: vscode.QuickPickItemKind.Separator },
            ...(this.sharedExists() ? [] : [{ icon: 'add', label: text.pyBtnCreateShared, detail: text.pyPickCreateSharedDetail, action: 'shared' as const }]),
            ...(canCreateWorkspaceVenv()
                ? [{ icon: 'add', label: text.pyPickCreateVenv, detail: text.pyPickCreateVenvDetail, action: 'create-venv' as const }]
                : []),
            { icon: 'folder', label: text.pyPickBrowse, action: 'browse' },
        ];
    }

    /** Lets the user pick an interpreter, or create the shared environment or a workspace `.venv`, and stores it in `pythonCommand`. */
    async selectPythonEnvironment(statusBarItem: vscode.StatusBarItem): Promise<void> {
        const text = strings();
        const selectedItem = await pickItem(await this.environmentChoices(), {
            placeHolder: text.pyPickPlaceholder,
        });

        if (!selectedItem) {
            return;
        }
        if (selectedItem.action === 'install' || selectedItem.action === 'current') {
            // Checked again: with packages missing its notification says so, and has the Install button.
            this.reselectedEmitter.fire(this.interpreterLabel());
            return;
        }
        if (selectedItem.action === 'shared') {
            await this.useSharedEnvironment(statusBarItem);
            return;
        }
        if (selectedItem.action === 'create-venv') {
            await this.createWorkspaceVenvAndInstall(this.interpreterInUse(), statusBarItem);
            return;
        }

        let chosen = selectedItem.pythonCommand;
        if (selectedItem.action === 'browse') {
            chosen = await this.browseForPython();
        }

        if (!chosen) {
            return;
        }
        await this.storePythonCommand(chosen);
    }

    /** The folder of a Python, chosen in a dialog; one without an interpreter is not stored in place of the choice before it. */
    private async browseForPython(): Promise<string | undefined> {
        const text = strings();
        for (;;) {
            const folder = (await vscode.window.showOpenDialog({
                canSelectMany: false,
                canSelectFiles: false,
                canSelectFolders: true,
                openLabel: text.pyPickBrowseOpenLabel,
            }))?.[0]?.fsPath;
            if (!folder || kindOf(resolvePythonCommand(folder)) === 'file') { return folder; }
            if (await showWarning(fillTemplate(text.pyNoPythonInFolder, { path: folder }), text.pyPickBrowse) !== text.pyPickBrowse) { return undefined; }
        }
    }

    private async storePythonCommand(chosen: string): Promise<void> {
        const config = vscode.workspace.getConfiguration('audioWandasAnalyzer');
        if (hasExplicitPythonCommand(config) && chosen === config.get<string>('pythonCommand', DEFAULT_PYTHON_COMMAND)) {
            this.reselectedEmitter.fire(chosen);
            return;
        }
        if (!vscode.workspace.workspaceFolders?.length) {
            await config.update('pythonCommand', chosen, vscode.ConfigurationTarget.Global);
            return;
        }
        if (vscode.workspace.isTrusted) {
            await config.update('pythonCommand', chosen, vscode.ConfigurationTarget.Workspace);
            return;
        }
        // Restricted Mode would ignore a workspace value of this restricted setting.
        await config.update('pythonCommand', chosen, vscode.ConfigurationTarget.Global);
        void showInformation(fillTemplate(strings().pySavedToUserSettings, { command: chosen }));
    }

    /** Shows a problem with buttons for the ways out of it and runs the chosen one. */
    private async showProblem(
        severity: 'warning' | 'error',
        message: string,
        actions: ProblemAction[],
        statusBarItem: vscode.StatusBarItem,
        retry?: () => Promise<void>,
    ): Promise<void> {
        const text = strings();
        const labels: Record<ProblemAction, string> = {
            'select': text.pyBtnSelect,
            'shared': this.sharedButton(),
            'show-log': text.pyBtnShowLog,
            'open-browser': text.pyBtnOpenBrowser,
            'get-python': text.pyBtnGetPython,
            'retry': text.pyBtnRetry,
        };
        const buttons = actions.map(action => labels[action]);
        const answer = severity === 'warning'
            ? await showWarning(message, ...buttons)
            : await showError(message, ...buttons);
        const chosen = actions.find(action => labels[action] === answer);
        if (chosen === 'select') {
            await vscode.commands.executeCommand(SELECT_ENVIRONMENT_COMMAND);
        } else if (chosen === 'shared') {
            await this.useSharedEnvironment(statusBarItem);
        } else if (chosen === 'show-log') {
            this.pythonSetupLog().show(true);
        } else if (chosen === 'open-browser') {
            await vscode.env.openExternal(vscode.Uri.parse(BROWSER_VERSION_URL));
        } else if (chosen === 'get-python') {
            await vscode.env.openExternal(vscode.Uri.parse(PYTHON_DOWNLOAD_URL));
        } else if (chosen === 'retry') {
            await retry?.();
        }
    }

    /**
     * Finds the interpreter to use and makes sure it has the packages: each of `candidates` (getPythonCandidates, or
     * one interpreter) is started with the dependency check in order, and the first that runs is used, so a working
     * configured interpreter or venv is checked once and no other is started. Missing packages are then offered for
     * install into it. When none runs, one notification names every candidate with why it failed and the setting
     * that chooses the interpreter. True when the interpreter in use has every package.
     */
    async checkAndPromptInstallDependencies(
        candidates: string | readonly PythonInvocation[],
        statusBarItem: vscode.StatusBarItem,
    ): Promise<boolean> {
        const requestId = ++this.latestDependencyCheckRequestId;
        const isLatestRequest = () => requestId === this.latestDependencyCheckRequestId;
        const text = strings();
        const tried = typeof candidates === 'string' ? [pythonInvocation(candidates)] : [...candidates];
        const selection = invocationText(tried[0]);

        try {
            const { found, failures } = await firstRunningPython(
                tried,
                candidate => this.checkMissingDependencies(candidate),
                error => error instanceof UntrustedWorkspacePathError,
            );
            if (!isLatestRequest()) {
                return false;
            }
            this.logProbeFailures(failures);
            this.packagesMissing = !!found && found.result.missingPackages.length > 0;
            this.externallyManaged = !!found && found.result.externallyManaged;
            if (!found) {
                this.found = undefined;
                const wholeSystem = fallbackPythonCommands(this.platform).every(fallback => tried.some(candidate => invocationText(candidate) === invocationText(fallback)));
                throw new NoPythonRunsError(failures.map(failure => ({ label: this.startedAs(failure.candidate), error: failure.error })), wholeSystem);
            }
            const { candidate, result } = found;
            this.found = { selection, candidate };
            const pythonCommand = invocationText(candidate);

            if (result.missingPackages.length === 0) {
                this.setStatusBarNormal(statusBarItem, pythonCommand);
                return true;
            }

            this.setStatusBarWarning(statusBarItem, pythonCommand);
            return await this.promptAndInstallDependencies(
                candidate, result, statusBarItem, isLatestRequest,
            );
        } catch (error) {
            if (!isLatestRequest()) {
                return false;
            }

            if (error instanceof NoPythonRunsError) {
                this.setStatusBarWarning(statusBarItem, selection, error.tooltip);
                // A chosen interpreter that is gone leaves (some of) the system's untried, which may make the shared environment.
                void this.showProblem('warning', error.message, [error.wholeSystem ? 'get-python' : 'shared', 'select', 'open-browser', 'show-log'], statusBarItem);
                return false;
            }
            if (error instanceof UntrustedWorkspacePathError) {
                this.packagesMissing = false; // It was not checked: what the one before it lacked is not its.
                this.setStatusBarWarning(statusBarItem, selection, text.pyTooltipUntrustedWorkspacePath);
                void this.showProblem('warning', error.message, ['select'], statusBarItem);
                return false;
            }

            // Not a candidate's failure (each of those is collected above): a fault of this flow itself.
            const message = error instanceof Error ? error.message : String(error);
            this.pythonSetupLog().appendLine(`[check] ${selection}: ${message}`);
            this.setStatusBarWarning(statusBarItem, selection, text.pyTooltipCheckFailed);
            void this.showProblem(
                'error',
                fillTemplate(text.pyCheckFailed, { command: selection }),
                ['show-log', 'select'],
                statusBarItem,
            );
            return false;
        }
    }

    /** A candidate as the message names it: the program it started (a folder's interpreter, a command as given). */
    private startedAs(candidate: PythonInvocation): string {
        try {
            return invocationText(resolveConfiguredInvocation(candidate));
        } catch {
            return invocationText(candidate);
        }
    }

    /** Each candidate that did not run, with what it printed (one not found was logged when its start failed). */
    private logProbeFailures(failures: readonly PythonProbeFailure[]): void {
        for (const { candidate, error } of failures) {
            if (error instanceof PythonNotFoundError) { continue; }
            this.pythonSetupLog().appendLine(`[check] ${this.startedAs(candidate)}: ${error instanceof Error ? error.message : String(error)}`);
        }
    }

    /**
     * Starts `candidate` with the dependency check: its missing requirements, or a rejection when it does not run
     * (PythonNotFoundError when there is no such program, an Error with what it printed otherwise) or is too old
     * (PythonTooOldError). This is the
     * probe checkAndPromptInstallDependencies tries each candidate with.
     */
    checkMissingDependencies(
        candidate: string | PythonInvocation,
    ): Promise<DependencyCheck> {
        // Resolved outside the promise: a refused workspace path (UntrustedWorkspacePathError) is thrown, not probed.
        const resolved = resolveConfiguredInvocation(candidate);
        const resolvedPythonCommand = invocationText(resolved);
        return new Promise((resolve, reject) => {
            const child = spawn(
                resolved.command,
                [...resolved.args, '-c', DEPENDENCY_CHECK_SCRIPT],
                {
                    cwd: this.extensionPath,
                    env: setupEnv(),
                    stdio: ['ignore', 'pipe', 'pipe'],
                },
            );

            let stdout = '';
            let stderr = '';

            child.stdout.on('data', (chunk: Buffer | string) => {
                stdout += chunk.toString();
            });

            child.stderr.on('data', (chunk: Buffer | string) => {
                stderr += chunk.toString();
            });

            child.on('error', (error: NodeJS.ErrnoException) => {
                if (error.code === 'ENOENT' || error.code === 'EACCES') {
                    this.pythonSetupLog().appendLine(`[check] ${resolvedPythonCommand}: ${error.message}`);
                    reject(new PythonNotFoundError(resolvedPythonCommand));
                    return;
                }
                reject(error);
            });

            child.on('close', (code: number | null, signal: NodeJS.Signals | null) => {
                const stderrTrimmed = stderr.trim();
                if (signal) {
                    reject(new Error(`dependency check was terminated by signal ${signal}`));
                    return;
                }

                if (code !== 0) {
                    reject(new Error(stderrTrimmed || stdout.trim() || `dependency check exited with code ${code}`));
                    return;
                }

                try {
                    const parsed = JSON.parse(stdout.trim()) as { tooOld?: unknown; missing?: unknown; newer?: unknown; inVirtualEnv?: unknown; externallyManaged?: unknown } | null;
                    if (typeof parsed?.tooOld === 'string') {
                        reject(new PythonTooOldError(parsed.tooOld));
                        return;
                    }
                    const missing = parsed?.missing;
                    const newer = parsed?.newer ?? [];
                    const isTexts = (value: unknown): value is string[] => Array.isArray(value) && value.every(entry => typeof entry === 'string');
                    if (!isTexts(missing) || !isTexts(newer)) {
                        reject(new Error('dependency check returned an invalid package list'));
                        return;
                    }
                    resolve({ missingPackages: missing, newerPackages: newer, inVirtualEnv: parsed?.inVirtualEnv === true, externallyManaged: parsed?.externallyManaged === true });
                } catch (error) {
                    const message = error instanceof Error ? error.message : String(error);
                    reject(new Error(`Failed to parse dependency check output: ${message}`));
                }
            });
        });
    }

    private async promptAndInstallDependencies(
        python: PythonInvocation,
        { missingPackages, newerPackages, inVirtualEnv, externallyManaged }: DependencyCheck,
        statusBarItem: vscode.StatusBarItem,
        isLatestRequest: () => boolean,
    ): Promise<boolean> {
        const text = strings();
        const pythonCommand = invocationText(python);
        const isShared = pythonCommand === this.sharedPath;
        const shared = isShared ? [] : [this.sharedButton()];
        const install = externallyManaged ? [] : [text.pyBtnInstall];
        const replaces = newerPackages.length > 0;
        // Installing comes first only into an environment the user chose, and not where it would replace a newer version.
        const own = inVirtualEnv || hasExplicitPythonCommand(vscode.workspace.getConfiguration('audioWandasAnalyzer'));
        const choices = replaces ? [...shared, text.pyBtnSelect, ...install] : [...(own ? [...install, ...shared] : [...shared, ...install]), text.pyBtnSelect];
        const message = externallyManaged
            ? fillTemplate(text.pyExternallyManaged, { command: pythonCommand })
            : fillTemplate(replaces ? text.pyReplacesPackages : text.pyMissingPackages, { command: this.shownName(pythonCommand), packages: missingPackages.join(', '), installed: newerPackages.join(', ') });
        const answer = await showWarning(message, ...choices);

        if (!isLatestRequest() || answer === undefined) {
            return false;
        }
        if (answer === text.pyBtnSelect) {
            await vscode.commands.executeCommand(SELECT_ENVIRONMENT_COMMAND);
            return false;
        }
        if (isShared || shared.includes(answer)) {
            await this.useSharedEnvironment(statusBarItem);
            return false;
        }

        return this.installMissing(python, missingPackages, statusBarItem, isLatestRequest);
    }

    /** Installs what the check found missing; a failure is shown, with a button that does this again. True when it went in. */
    private async installMissing(python: PythonInvocation, missingPackages: string[], statusBarItem: vscode.StatusBarItem, isLatestRequest: () => boolean): Promise<boolean> {
        const pythonCommand = invocationText(python);
        try {
            await this.installRequired(python, missingPackages);
            if (!isLatestRequest()) {
                return false;
            }
            this.packagesMissing = false;
            this.setStatusBarNormal(statusBarItem, pythonCommand);
            void showInformation(strings().pyInstallSucceeded);
            return true;
        } catch (error) {
            if (isLatestRequest()) {
                this.reportSetupFailure(error, pythonCommand, statusBarItem, async () => {
                    // Nobody waits for this one: the backend is told to start. With another interpreter chosen since, that one is checked.
                    if (!isLatestRequest() || await this.installMissing(python, missingPackages, statusBarItem, isLatestRequest)) { this.reselectedEmitter.fire(pythonCommand); }
                });
            }
            return false;
        }
    }

    /** Says what failed; `retry` does the same setup again (the network is back, a package of the system was installed). */
    private reportSetupFailure(error: unknown, pythonCommand: string, statusBarItem: vscode.StatusBarItem, retry: () => Promise<void>): void {
        const text = strings();
        if (error instanceof SetupError && error.cancelled) {
            void showInformation(error.message);
            return;
        }
        if (error instanceof PipNotAvailableError) {
            this.setStatusBarWarning(statusBarItem, pythonCommand, text.pyTooltipPipUnavailable);
            void this.showProblem('warning', error.message, ['shared', 'select', 'show-log'], statusBarItem);
            return;
        }
        if (error instanceof ExternallyManagedError) {
            void this.showProblem('warning', error.message, ['shared', 'select', 'show-log'], statusBarItem);
            return;
        }
        if (error instanceof PythonNotFoundError) {
            this.setStatusBarWarning(statusBarItem, pythonCommand, text.pyTooltipMissingInterpreter);
            void this.showProblem('warning', error.message, ['select', 'open-browser', 'show-log'], statusBarItem);
            return;
        }
        if (error instanceof NoPythonRunsError) {
            void this.showProblem('warning', error.message, ['get-python', 'select', 'open-browser', 'show-log'], statusBarItem);
            return;
        }
        const message = error instanceof SetupError ? error.message : text.pyInstallFailed;
        if (!(error instanceof SetupError)) {
            this.pythonSetupLog().appendLine(error instanceof Error ? error.message : String(error));
        }
        const otherPython = error instanceof SetupError && error.otherPython;
        void this.showProblem('error', message, [otherPython ? 'get-python' : 'retry', 'select', 'show-log'], statusBarItem, retry);
    }

    /**
     * Installs an optional package (one analysis never needs, such as sounddevice for recording) into the interpreter
     * in use, with the same progress and log as the required ones. Whether it went in; a failure is shown with the log.
     */
    async installOptionalPackage(requirement: string): Promise<boolean> {
        const python = this.interpreterInUse();
        // Every window uses the shared environment: two installs at once would write over each other.
        let release: (() => void) | undefined;
        try {
            if (python.command === this.sharedPath) {
                release = takeSetupLock(`${this.sharedPath}.lock`);
                if (!release) {
                    void showInformation(strings().pySharedInstalling);
                    return false;
                }
            }
            await this.installPackages(python, [requirement]);
            return true;
        } catch (error) {
            const message = error instanceof SetupError ? error.message : strings().pyInstallFailed;
            if (!(error instanceof SetupError)) this.pythonSetupLog().appendLine(error instanceof Error ? error.message : String(error));
            void showError(message);
            return false;
        } finally {
            release?.();
        }
    }

    /** Installs packages the backend runs with: while they go into the interpreter in use, it rests (onInstallingPackages). */
    private async installRequired(python: PythonInvocation, packages: string[]): Promise<void> {
        let ended: () => void = () => undefined;
        if (invocationText(python) === this.interpreterLabel()) {
            this.installingEmitter.fire(new Promise(resolve => { ended = resolve; }));
        }
        try {
            await this.installPackages(python, packages);
        } finally {
            ended();
        }
    }

    private async installPackages(python: PythonInvocation, packages: string[]): Promise<void> {
        const resolved = resolveConfiguredInvocation(python);
        const pythonCommand = invocationText(python);
        this.pythonSetupLog().show(true);
        const run = await withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: fillTemplate(strings().pyInstallProgress, { command: this.shownName(pythonCommand) }),
                cancellable: true,
            },
            async (progress, token) => {
                const start = (args: string[]): Promise<LoggedRun> => runLogged(
                    this.pythonSetupLog(), resolved, args, this.extensionPath, INSTALL_TIMEOUT_MS, progress, token,
                );
                // --prefer-binary: the newest numba has no wheel for an Intel Mac, and pip would compile it.
                const install = ['-m', 'pip', 'install', '--prefer-binary', ...packages];
                const first = await start(install);
                if (first.cancelled || !first.output.includes('No module named pip')) { return first; }
                // A .venv made by `uv venv`, or left half-made, has no pip; Python brings one of its own.
                // --default-pip: the `pip` command too, which the README's line uses; without it only pip3 is there.
                const ensured = await start(['-m', 'ensurepip', '--default-pip']);
                return ensured.code === 0 ? start(install) : ensured.cancelled || ensured.timedOut ? ensured : first;
            },
        );
        const interrupted = interruptedError(run, INSTALL_TIMEOUT_MS);
        if (interrupted) { throw interrupted; }
        if (run.output.includes('No module named pip')) { throw new PipNotAvailableError(pythonCommand); }
        if (run.output.includes('externally-managed-environment')) { throw new ExternallyManagedError(pythonCommand); }
        if (run.code !== 0) { throw installFailure(run.output); }
    }

    private async createVenv(base: PythonInvocation, venvPath: string): Promise<void> {
        this.pythonSetupLog().show(true);
        const run = await withProgress(
            {
                location: vscode.ProgressLocation.Notification,
                title: fillTemplate(strings().pyCreateVenvProgress, { path: this.shownName(venvPath) }),
                cancellable: true,
            },
            (progress, token) => runLogged(
                this.pythonSetupLog(),
                resolveConfiguredInvocation(base),
                ['-m', 'venv', venvPath],
                this.extensionPath,
                CREATE_VENV_TIMEOUT_MS,
                progress,
                token,
            ),
        );
        const interrupted = interruptedError(run, CREATE_VENV_TIMEOUT_MS);
        if (interrupted) { throw interrupted; }
        if (run.code !== 0) {
            throw new SetupError(fillTemplate(
                run.output.includes('ensurepip') ? strings().pyVenvNoEnsurepip : strings().pyVenvFailed,
                { path: this.shownName(venvPath) },
            ));
        }
    }

    private async removeVenv(venvPath: string): Promise<void> {
        await fs.promises.rm(venvPath, { recursive: true, force: true }).catch((error: unknown) => {
            this.pythonSetupLog().appendLine(`[venv] could not remove ${venvPath}: ${String(error)}`);
        });
    }

    /** What the shared environment still needs; undefined when it is not there or does not run (its Python was removed). */
    private async sharedMissingPackages(): Promise<string[] | undefined> {
        if (!this.sharedExists()) { return undefined; }
        try {
            return (await this.checkMissingDependencies(this.sharedPath)).missingPackages;
        } catch (error) {
            this.pythonSetupLog().appendLine(`[check] ${this.sharedPath}: ${error instanceof Error ? error.message : String(error)}`);
            return undefined;
        }
    }

    /** The Python that makes the shared environment: the one in use, else the first of the system's that runs and is not too old. */
    private async venvBase(): Promise<PythonInvocation> {
        const candidates = [this.interpreterInUse(), ...fallbackPythonCommands(this.platform)].filter(candidate => candidate.command !== this.sharedPath);
        const { found, failures } = await firstRunningPython(candidates, candidate => this.checkMissingDependencies(candidate));
        if (!found) { throw new NoPythonRunsError(failures.map(failure => ({ label: this.startedAs(failure.candidate), error: failure.error })), true); }
        return found.candidate;
    }

    /**
     * Makes the shared environment ready and selects it for every folder: created when it is not there or does not run,
     * filled up when a package is missing (after an update, or a setup that was cut off), used as it is otherwise. One
     * window at a time works on it; the others take it up from the user settings when it is stored there.
     */
    private async useSharedEnvironment(statusBarItem: vscode.StatusBarItem): Promise<void> {
        const text = strings();
        await fs.promises.mkdir(this.storagePath, { recursive: true });
        const release = takeSetupLock(`${this.sharedPath}.lock`);
        if (!release) {
            void showInformation(text.pySharedBusy);
            void this.useSharedWhenReady(statusBarItem);
            return;
        }
        let createdHere = false;
        try {
            const missing = await this.sharedMissingPackages();
            if (missing === undefined) {
                const base = await this.venvBase();
                createdHere = true;
                await this.removeVenv(this.sharedPath);
                await this.createVenv(base, this.sharedPath);
                if (!this.sharedExists()) { throw new SetupError(fillTemplate(text.pyVenvMoved, { path: this.sharedPath })); }
            }
            const packages = missing ?? requiredPackageRequirements();
            if (packages.length > 0) { await this.installRequired(pythonInvocation(this.sharedPath), packages); }
            createdHere = false;
            await this.keptWhenNotStored(this.sharedPath, () => this.storeSharedEnvironment());
            if (packages.length > 0) { void showInformation(text.pyInstallSucceeded); }
        } catch (error) {
            if (createdHere) { await this.removeVenv(this.sharedPath); }
            this.reportSetupFailure(error, this.interpreterLabel(), statusBarItem, () => this.useSharedEnvironment(statusBarItem));
        } finally {
            release();
        }
    }

    /** Runs `store` for an environment that is complete: when VS Code cannot write the settings, it stays, and the message says which part failed. */
    private async keptWhenNotStored(venvPath: string, store: () => Promise<void>): Promise<void> {
        try {
            await store();
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            this.pythonSetupLog().appendLine(`[settings] ${detail}`);
            throw new SetupError(fillTemplate(strings().pyNotStored, { path: this.shownName(venvPath), error: detail }));
        }
    }

    /**
     * Takes up the shared environment that another window is working on. Where the user setting that window stores
     * changes nothing here (it is the shared environment already, or this workspace's own choice hides it), this
     * window waits and selects it itself; a setup that failed there, or another choice stored meanwhile, ends that.
     */
    private async useSharedWhenReady(statusBarItem: vscode.StatusBarItem): Promise<void> {
        const before = this.pythonSettings();
        if (this.waitingForShared || (before.globalValue !== this.sharedPath && !before.hidden)) { return; }
        this.waitingForShared = true;
        try {
            await setupLockFree(`${this.sharedPath}.lock`);
            const ready = (await this.sharedMissingPackages())?.length === 0;
            const now = this.pythonSettings();
            const chosenMeanwhile = now.workspaceValue !== before.workspaceValue
                || ![before.globalValue, this.sharedPath].includes(now.globalValue);
            if (!ready || chosenMeanwhile) { return; }
            await this.keptWhenNotStored(this.sharedPath, () => this.storeSharedEnvironment());
        } catch (error) {
            this.reportSetupFailure(error, this.interpreterLabel(), statusBarItem, () => this.useSharedEnvironment(statusBarItem));
        } finally {
            this.waitingForShared = false;
        }
    }

    /** The user setting, and whether this workspace's own choice hides it. */
    private pythonSettings() {
        const config = vscode.workspace.getConfiguration('audioWandasAnalyzer');
        const { globalValue, workspaceValue } = config.inspect<string>('pythonCommand') ?? {};
        return { config, globalValue, workspaceValue, hidden: vscode.workspace.isTrusted && workspaceValue !== undefined };
    }

    /** Stores the shared environment in the user settings, and takes away this workspace's own choice, which would hide it. */
    private async storeSharedEnvironment(): Promise<void> {
        const { config, globalValue, hidden } = this.pythonSettings();
        if (globalValue === this.sharedPath && !hidden) {
            this.reselectedEmitter.fire(this.sharedPath);
            return;
        }
        await config.update('pythonCommand', this.sharedPath, vscode.ConfigurationTarget.Global);
        if (hidden) { await config.update('pythonCommand', undefined, vscode.ConfigurationTarget.Workspace); }
    }

    /**
     * Creates `<workspace>/.venv` with `baseCommand`, installs every requirement into it and selects it, which
     * restarts the backend through the configuration listener.
     */
    private async createWorkspaceVenvAndInstall(base: PythonInvocation, statusBarItem: vscode.StatusBarItem): Promise<void> {
        const text = strings();
        const root = getWorkspaceRoot();
        if (!root) { return; }
        const venvPath = path.join(root, '.venv');
        // Only a .venv this call made is ours to remove; a half-made one (no pip) would hide "Create .venv" for good.
        let createdHere = !fs.existsSync(venvPath);
        try {
            await this.createVenv(base, venvPath);
            await this.installPackages(pythonInvocation(venvPath), requiredPackageRequirements());
            createdHere = false;
            await this.keptWhenNotStored(venvPath, () => this.storePythonCommand('.venv'));
            void showInformation(text.pyInstallSucceeded);
        } catch (error) {
            if (createdHere) {
                await this.removeVenv(venvPath);
            }
            this.reportSetupFailure(error, invocationText(base), statusBarItem, () => this.createWorkspaceVenvAndInstall(base, statusBarItem));
        }
    }
}
