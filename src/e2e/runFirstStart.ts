import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { runTests } from '@vscode/test-electron';
import { DEVCONTAINER_EXTENSION_HOST_ENV_KEYS, LOCALE_ENV, LOCALE_LAUNCH_ARGS, displayLaunchArgs, downloadVSCodeForE2E, withFilteredStderr } from './runnerHelpers';

/**
 * The first start on a computer that has nothing of the app's (suite/firstStart.ts), once per way of starting:
 *
 *     node dist/e2e/runFirstStart.js <folder of an unpacked VSIX> <folder of a Python installation> [start ...]
 *
 * The extension is the packaged one, so a file left out of the VSIX shows here. Its Python is the given one, or none:
 * PATH holds that one and the system's own programs only, as the packages of today do not depend on what a developer
 * has. CI runs it every week, because a new release of a package or of Python can stop new users with no change of ours.
 */
// (The last one puts the packages into the given Python itself.)
const STARTS = ['no-python', 'one-press', 'no-network', 'chosen-folder'];
/** Those where no command finds Python. */
const WITHOUT_PYTHON = new Set(['no-python', 'chosen-folder']);

/** What a program needs apart from Python. On Linux Python lies among the system's programs, so there it is nothing. */
const systemPath = process.platform === 'win32' ? `${process.env['SystemRoot']}\\System32` : path.join(os.tmpdir(), 'no-programs');

async function main(): Promise<void> {
    const [extension, pythonFolder, ...asked] = process.argv.slice(2);
    if (!extension || !pythonFolder) { throw new Error('usage: runFirstStart.js <unpacked VSIX>/extension <Python folder> [start ...]'); }
    const repository = path.resolve(__dirname, '..', '..');
    // Loaded from the extension's folder, the suite shares its `vscode` module (suite/firstStart.ts).
    cpSync(path.join(repository, 'dist', 'e2e'), path.join(extension, 'dist', 'e2e'), { recursive: true });
    for (const key of DEVCONTAINER_EXTENSION_HOST_ENV_KEYS) { delete process.env[key]; }
    const vscodeExecutablePath = await downloadVSCodeForE2E();
    const pythonPath = process.platform === 'win32' ? pythonFolder : path.join(pythonFolder, 'bin');
    const failed: string[] = [];
    for (const start of asked.length ? asked : STARTS) {
        const home = mkdtempSync(path.join(os.tmpdir(), 'first-start-'));
        // A Japanese user's folders. (On Linux no webview of VS Code opens with such a user-data folder.)
        const userData = path.join(home, process.platform === 'linux' ? 'user name' : '山田 太郎', 'Code');
        const workspace = path.join(home, '測定 A');
        mkdirSync(userData, { recursive: true });
        mkdirSync(workspace);
        process.env['PATH'] = [...(WITHOUT_PYTHON.has(start) ? [] : [pythonPath]), systemPath].join(path.delimiter);
        console.log(`\n== First start: ${start}`);
        try {
            await withFilteredStderr(() => runTests({
                vscodeExecutablePath,
                extensionDevelopmentPath: extension,
                extensionTestsPath: path.join(extension, 'dist', 'e2e', 'suite', 'firstStart.js'),
                launchArgs: [workspace, '--disable-workspace-trust', '--disable-extensions', '--new-window', '--no-sandbox', '--disable-gpu', '--disable-telemetry', '--disable-updates', ...LOCALE_LAUNCH_ARGS, ...displayLaunchArgs(), '--user-data-dir', userData],
                extensionTestsEnv: {
                    AUDIO_WANDAS_E2E: '1', AWA_FIRST_START: start, AWA_PYTHON_FOLDER: pythonFolder,
                    AWA_RECORDING: path.join(repository, 'src', 'test', 'fixtures', 'short-stereo.wav'), ...LOCALE_ENV,
                },
            }));
        } catch (error) {
            failed.push(start);
            console.error(`First start "${start}" failed: ${String(error)}`);
        }
        // The environment is 570 MB. On Windows a program that is still ending may hold a file of it.
        try { rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); } catch (error) { console.warn(`left behind: ${String(error)}`); }
    }
    console.log(failed.length ? `\nFirst start: FAILED ${failed.join(', ')}` : '\nFirst start: all passed');
    process.exitCode = failed.length ? 1 : 0;
}

main().catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
});
