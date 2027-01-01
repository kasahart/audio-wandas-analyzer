import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const root = path.resolve(__dirname, '..', '..');

/**
 * The files whose one function grew to hold several screens' work, and the most lines each may have. A number here only
 * goes down: a pull request that moves work out of its file writes the new length.
 */
const MOST_LINES: Readonly<Record<string, number>> = {
    'src/webview/figure/figure.ts': 2932,
    'src/webview/panels/comparisonDocument.ts': 108,
    'src/webview/runtime/compare/trackStageMode.ts': 1377,
    'src/webview/runtime/comparisonRuntime.ts': 1375,
    'src/webview/runtime/entry/entryRuntime.ts': 2103,
    'src/webview/runtime/tiles/tilePanel.ts': 1653,
};

const linesOf = (file: string): number => fs.readFileSync(path.join(root, file), 'utf8').split('\n').length - 1;

for (const [file, most] of Object.entries(MOST_LINES)) {
    test(`${file} is no longer than its ceiling`, () => {
        const lines = linesOf(file);
        assert.ok(lines <= most, `Rule: ${file} puts parts together, and only gets shorter (docs/figure-design.md 第 8 節): it has ${lines} lines, ${most} at most. `
            + 'Fix: write what you add in a module of its own in the folder of its screen, given what it needs as arguments. The number in src/test/fileLengths.test.ts is never raised.');
    });
}
