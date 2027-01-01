import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { batchFolderName } from '../shared/batch/batchBundle';
import { getStrings } from '../shared/i18n/strings';
import { parsePanelMessage } from '../shared/protocol/panelMessages';
import { recipeFileName, withoutRecipeEnding } from '../shared/recipe/recipeFileName';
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
        ['🔊'.repeat(100), `${'🔊'.repeat(28)}…${'🔊'.repeat(16)}`],
        ['音'.repeat(60), '音'.repeat(60)],
        ['aux', 'aux_'],
        ['Com1.old', 'Com1_.old'],
        ['console', 'console'],
    ]) assert.equal(recipeFileName(name), file, rule);
    // A name cut short still says that the recipe was edited: it is not its file's own name.
    for (const edited of [' (edited)', '（変更あり）']) {
        const long = '音'.repeat(90);
        assert.ok(recipeFileName(long + edited).endsWith(edited) && recipeFileName(long + edited) !== recipeFileName(long), rule);
    }
    // With the longest endings an export gives it, a name is within the 255 bytes a disk allows.
    const longest = recipeFileName('音'.repeat(200)), now = new Date(2027, 0, 1);
    for (const name of [`${batchFolderName(longest, now)} (10).zip`, `${reportFolderName(longest, now)} (10).zip`, `${longest}.ch128.from0.recipe.json`]) assert.ok(Buffer.byteLength(name) <= 255, `${Buffer.byteLength(name)} bytes. ${rule}`);
});

test('a recipe opened from a file is not given the file\'s ending twice', () => {
    for (const [file, name] of [
        ['mine.recipe.json', 'mine'],
        ['mine.json', 'mine'],
        ['自分.ch2.from0.recipe.json', '自分'],
        ['v1.2 test.recipe.json', 'v1.2 test'],
        ['data.json export.recipe.json', 'data.json export'],
        ['mine (edited).recipe.json', 'mine (edited)'],
    ]) assert.equal(withoutRecipeEnding(file), name, 'Rule: an ending is taken off the end alone. Fix: withoutRecipeEnding in src/shared/recipe/recipeFileName.ts');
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
