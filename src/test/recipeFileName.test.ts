import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { batchFolderName } from '../shared/batch/batchBundle';
import { getStrings } from '../shared/i18n/strings';
import { parsePanelMessage } from '../shared/protocol/panelMessages';
import { recipeFileName } from '../shared/recipe/recipeFileName';
import { RECIPE_PRESETS } from '../shared/recipe/recipePresets';
import { reportFolderName } from '../webview/runtime/compare/compareReport';
import { presetName } from '../webview/runtime/steps/stepBar';

const rule = 'Rule: an export and its recipe file are named as the page names the recipe, in a name every disk takes. Fix: recipeFileName in src/shared/recipe/recipeFileName.ts';

test('a file is named as the page names the recipe, without what a disk refuses', () => {
    for (const [name, file] of [
        ['Average spectrum', 'Average spectrum'],
        ['平均スペクトル（変更あり）', '平均スペクトル（変更あり）'],
        ['run:01/a*b?', 'run_01_a_b_'],
        ['..\\..\\x', '_.._x'],
        [' .hidden. ', 'hidden'],
        ['...', 'recipe'],
        ['', 'recipe'],
        ['🔊'.repeat(100), '🔊'.repeat(45)],
        ['音'.repeat(80) + '.recipe.json', '音'.repeat(60)],
    ]) assert.equal(recipeFileName(name), file, rule);
    // With the longest endings an export gives it, a name is within the 255 bytes a disk allows.
    const longest = recipeFileName('音'.repeat(200)), now = new Date(2027, 0, 1);
    for (const name of [`${batchFolderName(longest, now)} (10).zip`, `${reportFolderName(longest, now)} (10).zip`, `${longest}.ch128.from0.recipe.json`]) assert.ok(Buffer.byteLength(name) <= 255, `${Buffer.byteLength(name)} bytes. ${rule}`);
});

test('a recipe opened from a file is not given the file\'s ending twice', () => {
    for (const [name, file] of [
        ['mine.recipe.json', 'mine'],
        ['mine.json', 'mine'],
        ['mine.recipe.json (edited)', 'mine (edited)'],
        ['自分.ch2.from0.recipe.json（変更あり）', '自分（変更あり）'],
        ['v1.2 test.recipe.json', 'v1.2 test'],
    ]) assert.equal(recipeFileName(name), file, rule);
});

test('the host takes every preset\'s name, changed or not, in both languages', () => {
    for (const strings of [getStrings('en'), getStrings('ja')]) {
        const names = [...RECIPE_PRESETS.map(preset => presetName(preset.id, strings)), strings.stepPresetCustom];
        for (const name of names.flatMap(each => [each, strings.stepPresetEdited.replace('{name}', each)])) {
            const file = recipeFileName(name);
            assert.equal(file, name, rule);
            assert.ok(parsePanelMessage({ type: 'save-report-folder', requestId: '1', folder: `${file}_1`, files: [{ name: `${file}.recipe.json`, text: '{}' }] }), rule);
        }
    }
});
