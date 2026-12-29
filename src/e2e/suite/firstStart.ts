import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync } from 'node:fs';
import * as path from 'node:path';
import * as vscode from 'vscode';
import { ComparisonPanel } from '../../webview/panels/ComparisonPanel';

/**
 * The way from the installed extension to the first recording on the screen, as a person without its Python packages
 * meets it: a real VS Code, a real pip and today's packages (runFirstStart.ts prepares the computer). The notifications
 * are answered here instead of by a hand, which a test cannot reach; everything behind their buttons is real.
 */
const FIRST_START = process.env['AWA_FIRST_START'] ?? '';
/** One line for each thing the person would see, so that a failed run in CI can be read without a picture. */
const say = (what: string, value?: unknown): void => { console.log(`[first start] ${what}${value === undefined ? '' : `: ${JSON.stringify(value)}`}`); };
const delay = (ms: number): Promise<void> => new Promise(resolve => { setTimeout(resolve, ms); });

interface Shown { message: string; buttons: string[] }
const shown: Shown[] = [];
let answer: (buttons: string[]) => string | undefined = () => undefined;
let pickLabel = /^$/u;
let chosenFolder: string | undefined;

/** The person: `vscode.window` is the extension's own here, because this file is loaded from its folder. */
function standInForThePerson(): void {
    const show = async (message: string, ...rest: unknown[]): Promise<string | undefined> => {
        const buttons = rest.filter((one): one is string => typeof one === 'string');
        const given = answer(buttons);
        shown.push({ message, buttons });
        say('told', { message, buttons, pressed: given ?? null });
        return given;
    };
    Object.assign(vscode.window, {
        showInformationMessage: show,
        showWarningMessage: show,
        showErrorMessage: show,
        showQuickPick: async (items: vscode.QuickPickItem[]) => {
            const picked = items.find(item => pickLabel.test(item.label));
            say('offered', { items: items.map(item => item.label), picked: picked?.label ?? null });
            return picked;
        },
        showOpenDialog: async () => (chosenFolder ? [vscode.Uri.file(chosenFolder)] : undefined),
    });
}

async function until(what: string, done: () => boolean, seconds: number): Promise<void> {
    const start = Date.now();
    while (!done()) {
        const tracks = ComparisonPanel.getTestSnapshot()?.renderedUi?.tracks.map(track => track.resultError);
        assert.ok(Date.now() - start < seconds * 1000, `not within ${seconds} s: ${what}. The tracks' errors: ${JSON.stringify(tracks ?? null)}`);
        await delay(300);
    }
    say(`${what}, after ${Math.round((Date.now() - start) / 1000)} s`);
}

/** The recording is there and Python read it. */
function drawn(): boolean {
    const tracks = ComparisonPanel.getTestSnapshot()?.renderedUi?.tracks ?? [];
    return tracks.length === 1 && !tracks[0].resultError;
}

const press = (label: RegExp) => (buttons: string[]): string | undefined => buttons.find(button => label.test(button));
const INSTALL_SECONDS = 15 * 60;
/** No server at all, as on a computer without a network: pip fails to find the name. */
const NO_NETWORK = { PIP_INDEX_URL: 'https://no-such-host.invalid/simple', HTTPS_PROXY: undefined, https_proxy: undefined, ALL_PROXY: undefined, all_proxy: undefined };

function withEnvironment(values: Record<string, string | undefined>): () => void {
    const before = Object.fromEntries(Object.keys(values).map(name => [name, process.env[name]]));
    const set = (all: Record<string, string | undefined>): void => {
        for (const [name, value] of Object.entries(all)) { if (value === undefined) { delete process.env[name]; } else { process.env[name] = value; } }
    };
    set(values);
    return () => { set(before); };
}

const STARTS: Record<string, (open: () => void) => Promise<void>> = {
    /** No Python: the message says to get one. */
    async 'no-python'(open) {
        open();
        await until('a message', () => shown.length > 0, 60);
        assert.match(shown[0].message, /^Python was not found\. Install Python/u);
        assert.equal(shown[0].buttons[0], 'Get Python');
    },
    /** Python and nothing else: one press, and the recording comes by itself. */
    async 'one-press'(open) {
        answer = press(/^Create Environment/u);
        open();
        await until('the recording is drawn', drawn, INSTALL_SECONDS);
    },
    /** Python is not found by itself: the folder it is installed in is chosen, and the packages go into it. */
    async 'chosen-folder'(open) {
        open();
        await until('a message', () => shown.length > 0, 60);
        chosenFolder = process.env['AWA_PYTHON_FOLDER'];
        pickLabel = /Browse/u;
        // (A Linux system's own Python takes no packages: there the environment is made with it.)
        answer = buttons => press(/^Install$/u)(buttons) ?? press(/^Create Environment/u)(buttons);
        await vscode.commands.executeCommand('audioWandasAnalyzer.selectPythonEnvironment');
        await until('the recording is drawn', drawn, INSTALL_SECONDS);
    },
    /** The network is away: the message says so, and Try Again goes on when it is back. */
    async 'no-network'(open) {
        const back = withEnvironment(NO_NETWORK);
        answer = (buttons) => {
            if (!buttons.includes('Try Again')) { return press(/^Create Environment/u)(buttons); }
            back();
            return 'Try Again';
        };
        open();
        await until('the recording is drawn', drawn, INSTALL_SECONDS);
        assert.ok(shown.some(one => /pypi\.org\) was not reached/u.test(one.message)), 'the network was named');
    },
};

export async function run(): Promise<void> {
    const start = STARTS[FIRST_START];
    assert.ok(start, `one of ${Object.keys(STARTS).join(', ')}, not "${FIRST_START}"`);
    standInForThePerson();
    const folder = path.join(vscode.workspace.workspaceFolders![0].uri.fsPath, '録音 1');
    mkdirSync(folder, { recursive: true });
    const recording = path.join(folder, 'ファン 1.wav');
    copyFileSync(process.env['AWA_RECORDING']!, recording);
    await start(() => { void vscode.commands.executeCommand('audioWandasAnalyzer.analyzeThisTarget', vscode.Uri.file(recording)); });
}
