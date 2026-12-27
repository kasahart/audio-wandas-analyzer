import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { VIEW_SWITCH } from './uiSmoke/viewSwitch';
import { ARRANGE_STOPS } from '../webview/runtime/arrange/arrangeSwitch';

const ROOT = path.join(__dirname, '..', '..');
const HELPER = 'src/test/uiSmoke/viewSwitch.ts';
/** The switches the switch replaced: no control has these actions any more. */
const GONE = ['entry-view-table', 'entry-view-tiles', 'entry-trend', 'entry-maximize', 'content-waveform', 'content-stage'];

test('the UI tests\' helper goes to every arrangement by its stop on the switch at the top, the only control by pointer', () => {
    assert.deepEqual(Object.keys(VIEW_SWITCH).sort(), [...ARRANGE_STOPS].sort(), `Rule: the helper has a control for each of the switch's stops. Fix: VIEW_SWITCH in ${HELPER}`);
    for (const [view, selector] of Object.entries(VIEW_SWITCH)) assert.equal(selector, `#arrange-switch [data-stop="${view}"]`, `Rule: an arrangement is gone to by its stop on the switch. Fix: VIEW_SWITCH in ${HELPER}`);
});

test('no UI test or browser script presses a switch the switch replaced', () => {
    const files = [
        ...readdirSync(path.join(ROOT, 'src/test/uiSmoke')).filter(name => name.endsWith('.ts')).map(name => `src/test/uiSmoke/${name}`),
        ...readdirSync(path.join(ROOT, 'scripts')).filter(name => /^test-browser-.*\.js$/u.test(name)).map(name => `scripts/${name}`),
    ];
    const found = files.flatMap(file => readFileSync(path.join(ROOT, file), 'utf8').split('\n').flatMap((line, at) => (
        GONE.some(action => new RegExp(`data-action=\\\\?["']${action}\\\\?["']`, 'u').test(line)) ? [`${file}:${at + 1}`] : [])));
    assert.deepEqual(found, [], `Rule: the older switches (Table | Tiles, Trend, ⤢, Tracks | Compare) are gone: an arrangement is gone to through ${HELPER} (showView, viewSwitch, toggleTableSize). Fix: replace the selector at ${found.join(', ')} with the helper.`);
});

test('no control of the webview carries a switch the switch replaced', () => {
    const sources = (dir: string): string[] => readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap(entry => (entry.isDirectory() ? sources(`${dir}/${entry.name}`) : entry.name.endsWith('.ts') ? [`${dir}/${entry.name}`] : []));
    const found = sources('src/webview').flatMap(file => GONE.filter(action => new RegExp(`data-action=\\\\?["']${action}\\\\?["']`, 'u').test(readFileSync(path.join(ROOT, file), 'utf8'))).map(action => `${file}: ${action}`));
    assert.deepEqual(found, [], 'Rule: the switch at the top is the only way by pointer between the arrangements (docs/display-rules.md R10). Fix: take the control out; its key and the switch\'s stop stay.');
});
