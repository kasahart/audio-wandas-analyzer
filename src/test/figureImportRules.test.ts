/**
 * The folders' import rules (figure-design.md 第 8 節, rules B, C and F of 第 2 節) as eslint.config.mjs says
 * them: each new folder imports only what its row allows, the Figure's drawn points never leave src/webview/figure/,
 * and canvas and pointer code is the Figure's alone. Each rule is proved to fire on a snippet linted as if it were a
 * file of that folder, and to let the allowed imports through (the real files pass `npm run lint`).
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ESLint } from 'eslint';
import tseslint from 'typescript-eslint';

const repoRoot = path.resolve(__dirname, '..', '..');
// The snippets are not files of the project, so they are linted without type information (the import rules need none).
const eslint = new ESLint({ cwd: repoRoot, overrideConfig: [tseslint.configs.disableTypeChecked] });

async function messages(file: string, code: string): Promise<string[]> {
    const [result] = await eslint.lintText(code, { filePath: path.join(repoRoot, file) });
    // One entry per refused line and rule (an import two patterns refuse is one refusal).
    return [...new Set(result.messages.filter(message => message.ruleId === '@typescript-eslint/no-restricted-imports' || message.ruleId === 'no-restricted-syntax').map(message => `${message.line}:${message.ruleId}`))];
}

const OLD_IMPORTS = [
    "import { createStageSource } from '../runtime/compare/stageSource';",
    "import { attachPlotInteraction } from '../runtime/common/plotInteraction';",
    "import { countedSet } from '../runtime/common/figureModel';",
    "import { stageSpec } from '../runtime/compare/trackStageMode';",
];

test('figure/ and answers/ cannot import runtime/ (the screens\' own code)', async () => {
    for (const folder of ['src/webview/figure/probe.ts', 'src/webview/answers/probe.ts']) {
        for (const line of OLD_IMPORTS) {
            assert.deepEqual(await messages(folder, `${line}\nexport const used = 1;\n`), ['1:@typescript-eslint/no-restricted-imports'], `${folder}: ${line}`);
        }
    }
});

test('each new folder, src/shared/ and src/extension/ import only their row of 第 8 節', async () => {
    const cases: Array<[string, string, boolean]> = [
        ['src/webview/figure/probe.ts', "import { figureKey } from '../answers/figureKeys';", true],
        ['src/webview/figure/probe.ts', "import { withMinus } from '../../shared/utils/numberText';", true],
        ['src/webview/figure/probe.ts', "import { graphemes } from '../../shared/utils/graphemes';", true],
        ['src/webview/figure/probe.ts', "import { csvFile } from '../../shared/utils/csv';", false],
        ['src/webview/figure/probe.ts', "import { compareOverlay } from '../charts/compareOverlay';", false],
        ['src/webview/figure/probe.ts', "import { store } from '../state/store';", false],
        ['src/webview/answers/probe.ts', "import type { FigureSpec } from '../../shared/protocol/generated/backendProtocolSchema';", true],
        ['src/webview/answers/probe.ts', "import { createFigure } from '../figure/figure';", false],
        ['src/webview/answers/probe.ts', "import { withMinus } from '../../shared/utils/numberText';", false],
        ['src/webview/charts/probe.ts', "import type { FigureSpec } from '../figure';", true],
        ['src/webview/charts/probe.ts', "import { createFigure } from '../figure';", false],
        ['src/webview/charts/probe.ts', "import type { Picture } from '../figure/figure';", false],
        ['src/webview/charts/probe.ts', "import { figureKey } from '../answers/figureKeys';", false],
        ['src/webview/screens/probe.ts', "import { createFigure } from '../figure';", true],
        ['src/webview/screens/probe.ts', "import { createFigure } from '../figure/figure';", false],
        ['src/webview/screens/probe.ts', "import { createFigureAnswers } from '../answers/figureRequests';", true],
        ['src/webview/screens/probe.ts', "import { stageSpec } from '../runtime/compare/trackStageMode';", false],
        ['src/webview/state/probe.ts', "import { withMinus } from '../../shared/utils/numberText';", false],
        ['src/webview/shell/probe.ts', "import { createFigure } from '../figure';", false],
        ['src/webview/shell/probe.ts', "import { niceTicks } from './ticks';", true],
        ['src/webview/shell/probe.ts', "import { exactFieldText } from '../../shared/utils/numberText';", true],
        ['src/shared/utils/probe.ts', "import { withMinus } from './numberText';", true],
        ['src/shared/utils/probe.ts', "import { createKeyRouter } from '../../webview/shell/keyRouter';", false],
        ['src/shared/utils/probe.ts', "import { createRecordingHost } from '../../extension/recordingHost';", false],
        ['src/extension/probe.ts', "import { ComparisonPanel } from '../webview/panels/ComparisonPanel';", true],
        ['src/extension/probe.ts', "import { floatWavBytes } from '../webview/runtime/recording/recordingWav';", false],
    ];
    for (const [file, line, allowed] of cases) {
        assert.deepEqual(await messages(file, `${line}\nexport const used = 1;\n`), allowed ? [] : ['1:@typescript-eslint/no-restricted-imports'], `${file}: ${line} should be ${allowed ? 'allowed' : 'refused'}`);
    }
});

test('in src/extension/, notify.ts alone opens notifications, input boxes, pick lists and progress', async () => {
    const calls = ["showInformationMessage('a')", "showWarningMessage('a')", "showErrorMessage('a')", 'showInputBox({})', 'showQuickPick([])', 'withProgress({ location: 15 }, async () => 1)'];
    const code = `import * as vscode from 'vscode';\n${calls.map((call, index) => `export const used${index} = vscode.window.${call};`).join('\n')}\n`;
    assert.deepEqual(await messages('src/extension/probe.ts', code), calls.map((_, index) => `${index + 2}:no-restricted-syntax`));
    assert.deepEqual(await messages('src/extension/notify.ts', code), []);
});

test('in runtime/, a screen\'s folder and web/ are imported by the files that put the screens together alone', async () => {
    const cases: Array<[string, string, boolean]> = [
        ['src/webview/runtime/web/probe.ts', "import { zipBlob } from './zipStore';", true],
        ['src/webview/runtime/web/probe.ts', "import type { WebviewStateApi } from '../common/types';", true],
        ['src/webview/runtime/web/probe.ts', "import type { UiStrings } from '../../../shared/i18n/strings';", true],
        ['src/webview/runtime/web/probe.ts', "import { startComparisonRuntime } from '../comparisonRuntime';", false],
        ['src/webview/runtime/probe.ts', "import { createStaticHost } from './web/staticHost';", false],
        ['src/webview/runtime/steps/probe.ts', "import { createStaticHost } from '../web/staticHost';", false],
        // By way of runtime/'s own name too.
        ['src/webview/runtime/steps/probe.ts', "import { createStaticHost } from '../../runtime/web/staticHost';", false],
        ['src/webview/runtime/probe.ts', "import { createStaticHost } from '../runtime/web/staticHost';", false],
        ['src/webview/runtime/web/probe.ts', "import { startComparisonRuntime } from '../../runtime/comparisonRuntime';", false],
        ['src/webview/runtime/web/probe.ts', "import { createTrendPanel } from '../trend/trendPanel';", false],
        ['src/webview/runtime/trend/probe.ts', "import { estimateText } from '../common/estimateText';", true],
        ['src/webview/runtime/comparisonEntry.ts', "import { createBrowserAdapter } from './web/browserAdapter';", true],
        ['src/webview/runtime/comparisonRuntime.ts', "import { createBrowserAdapter } from './web/browserAdapter';", true],
    ];
    for (const [file, line, allowed] of cases) {
        assert.deepEqual(await messages(file, `${line}\nexport const used = 1;\n`), allowed ? [] : ['1:@typescript-eslint/no-restricted-imports'], `${file}: ${line} should be ${allowed ? 'allowed' : 'refused'}`);
    }
});

/** The folders of runtime/ any part of it may import; every other one is a screen's (or the browser version's host). */
const SHARED_FOLDERS = ['common', 'steps', 'playback', 'recording'];

test('every folder of runtime/ is a shared one or refused to the rest, and docs/figure-design.md says what it holds', async () => {
    const entries = readdirSync(path.join(repoRoot, 'src/webview/runtime'), { withFileTypes: true });
    const folders = entries.filter(entry => entry.isDirectory()).map(entry => entry.name);
    assert.deepEqual(entries.filter(entry => !entry.isDirectory()).map(entry => entry.name).sort(), ['comparisonEntry.ts', 'comparisonRuntime.ts'],
        'Rule: directly in runtime/ stand only the files that put the screens together (docs/figure-design.md 第 8 節). Fix: move the file into its screen\'s folder, or a shared one.');
    const doc = readFileSync(path.join(repoRoot, 'docs/figure-design.md'), 'utf8');
    for (const folder of folders) {
        const refused = (await messages('src/webview/runtime/probe.ts', `import { used } from './${folder}/part';\nexport const again = used;\n`)).length > 0;
        assert.equal(refused, !SHARED_FOLDERS.includes(folder), `Rule: only the files that put the screens together import a screen's folder (docs/figure-design.md 第 8 節). Fix: name ${folder}/ in RUNTIME_SCREENS in eslint.config.mjs when it is a screen's, or in SHARED_FOLDERS here when every part may use it.`);
        assert.ok(doc.includes(`| \`${folder}/\` |`), `Rule: docs/figure-design.md 第 8 節 says what each folder of runtime/ holds. Fix: add a row for ${folder}/ to its table.`);
    }
});

test('the Figure\'s drawn points are not exported outside figure/: neither its type nor the protocol\'s FigureDrawn', async () => {
    for (const file of ['src/webview/runtime/probe.ts', 'src/webview/screens/probe.ts', 'src/shared/probe.ts']) {
        assert.deepEqual(await messages(file, "import type { DrawnLine } from '../figure/picturePoints';\nexport const used = 1;\n"), ['1:@typescript-eslint/no-restricted-imports'], `${file}: figure/picturePoints`);
    }
    assert.deepEqual(await messages('src/webview/runtime/probe.ts', "import type { FigureDrawn } from '../../shared/protocol/generated/backendProtocolSchema';\nexport const used = 1;\n"), ['1:@typescript-eslint/no-restricted-imports']);
    assert.deepEqual(await messages('src/webview/screens/probe.ts', "import type { FigureDrawn } from '../answers/protocol';\nexport const used = 1;\n"), ['1:@typescript-eslint/no-restricted-imports']);
    assert.deepEqual(await messages('src/webview/figure/probe.ts', "import type { DrawnLine } from './picturePoints';\nimport type { FigureDrawn } from '../answers/protocol';\nexport const used = 1;\n"), [], 'inside figure/ they are the Figure\'s own');
    // Old code may use what moved into figure/ (the arbitration, the transform, the ticks).
    assert.deepEqual(await messages('src/webview/runtime/probe.ts', "import { pagePresses } from '../figure/pressArbiter';\nexport const used = 1;\n"), []);
});

test('canvas and pointer code is the Figure\'s alone (rule C): the new folders other than figure/ may not draw or take the pointer', async () => {
    const canvas = 'export const draw = (canvas: HTMLCanvasElement): unknown => canvas.getContext(\'2d\');\n';
    const pointer = 'export const take = (element: HTMLElement): void => { element.addEventListener(\'pointerdown\', () => undefined); };\n';
    const keys = 'export const take = (element: HTMLElement): void => { element.addEventListener(\'keydown\', () => undefined); };\n';
    for (const folder of ['answers', 'charts', 'screens', 'state', 'shell']) {
        for (const code of [canvas, pointer, keys]) assert.deepEqual(await messages(`src/webview/${folder}/probe.ts`, code), ['1:no-restricted-syntax'], `${folder}: ${code}`);
    }
    for (const code of [canvas, pointer, keys]) assert.deepEqual(await messages('src/webview/figure/probe.ts', code), [], 'the Figure draws and takes the pointer');
});

test('what may not be imported is not loaded with require() or import() either', async () => {
    const cases: Array<[string, string, boolean]> = [
        ['src/shared/utils/probe.ts', "const used = require('../../webview/runtime/recording/recordingWav') as unknown;", false],
        ['src/shared/utils/probe.ts', "const used = import('../../webview/runtime/recording/recordingWav');", false],
        ['src/shared/utils/probe.ts', "const used = import('../../extension/recordingHost');", false],
        ['src/shared/utils/probe.ts', "const used = import('./numberText');", true],
        ['src/extension/probe.ts', "const used = import('../webview/runtime/recording/recordingWav');", false],
        ['src/extension/probe.ts', "const used = import('../webview/panels/ComparisonPanel');", true],
        ['src/extension/probe.ts', "const used = require('../testing/workspaceTests') as unknown;", true],
        ['src/webview/runtime/steps/probe.ts', "const used = import('../web/staticHost');", false],
        ['src/webview/runtime/probe.ts', "const used = import('../runtime/web/staticHost');", false],
        ['src/webview/runtime/web/probe.ts', "const used = import('./zipStore');", true],
    ];
    for (const [file, line, allowed] of cases) {
        assert.deepEqual(await messages(file, `${line}\nexport { used };\n`), allowed ? [] : ['1:no-restricted-syntax'], `${file}: ${line} should be ${allowed ? 'allowed' : 'refused'}`);
    }
});
