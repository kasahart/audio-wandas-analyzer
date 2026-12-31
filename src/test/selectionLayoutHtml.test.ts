import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { escapeHtml } from '../shared/utils/webviewEscaping';
import { panelToggleHtml } from '../webview/runtime/common/panelCollapse';
import { selectionFolderButton, selectionLayoutHtml, type SelectionLayoutParts } from '../webview/runtime/common/selectionLayoutHtml';

const strings = getStrings('en');
const parts: SelectionLayoutParts = {
    rootPath: '/data/a&b',
    resultsPaneHtml: '<div id="toolbar"></div>',
    python: { text: 'Python: py3', tooltip: '/usr/bin/<py3>', warning: false },
};

test('selection layout docks the entry table in the side panel beside the results pane', () => {
    const html = selectionLayoutHtml(parts, strings);
    assert.ok(html.startsWith('<div id="directory-selection-layout">'));
    assert.ok(html.includes('<div id="entry-dock" data-empty-hint="' + strings.selectionEmptyHint + '"></div>'), 'says what the panel will hold before a folder is open');
    assert.ok(!html.includes('selection-tree'), 'no folder tree');
    assert.ok(html.includes('<div id="selection-results-pane"><div id="toolbar"></div>'));
});

test('selection layout python button reflects the warning state', () => {
    const ok = selectionLayoutHtml(parts, strings);
    assert.ok(ok.includes('<button class="tb-btn" id="selection-python-environment" data-action="select-python-environment" data-hint="/usr/bin/&lt;py3&gt;" aria-description="/usr/bin/&lt;py3&gt;">Python: py3</button>'));
    const warn = selectionLayoutHtml({ ...parts, python: { ...parts.python!, warning: true } }, strings);
    assert.ok(warn.includes('<button class="tb-btn is-warning" id="selection-python-environment"'));
    assert.ok(!selectionLayoutHtml({ ...parts, python: undefined }, strings).includes('select-python-environment'));
});

test('selection layout renders the selection actions', () => {
    const html = selectionLayoutHtml(parts, strings);
    for (const action of ['open-file', 'open-folder']) {
        assert.ok(html.includes('data-action="' + action + '"'), action);
    }
});

test('what brings recordings in is in one menu, every export in another, each control once', () => {
    const dom = new JSDOM(selectionLayoutHtml({ ...parts, samples: 'all', record: 'saves' }, strings));
    const inMenu = (id: string): string[] => [...dom.window.document.querySelectorAll(`#selection-toolbar #${id} [data-action]`)].map(element => element.getAttribute('data-action') ?? '');
    const rule = 'Rule: the top row has one Add menu and one Export menu (docs/display-rules/R07.md, 「足すものは「＋ 追加」」). Fix: src/webview/runtime/common/selectionLayoutHtml.ts';
    assert.deepEqual([...new Set(inMenu('add-menu'))].sort(), ['entry-pick-csv', 'open-file', 'open-folder', 'open-samples'], rule);
    const exports = inMenu('export-menu');
    assert.equal(new Set(exports).size, exports.length, rule);
    for (const action of ['save-recipe', 'export-png', 'export-csv', 'export-wav', 'export-report', 'export-pair-png', 'export-pair-csv', 'stage-png', 'stage-report', 'entry-batch', 'entry-export-csv', 'entry-export-notes']) {
        assert.equal(dom.window.document.querySelectorAll(`[data-action="${action}"]`).length, 1, `${action} is offered once. ${rule}`);
        assert.ok(exports.includes(action), `${action} is in the Export menu. ${rule}`);
    }
    for (const control of dom.window.document.querySelectorAll('#selection-toolbar :is(button, summary)')) assert.ok(control.getAttribute('data-hint'), `${control.outerHTML} says what it does in the footer`);
});

test('the Record button\'s hint says where the host puts a take: downloaded in the browser, saved in VS Code (#886)', () => {
    const fix = 'Rule: a hint says what the button does in this host. Fix: selectionLayoutHtml picks hintRecord / hintRecordSaved from parts.record';
    assert.ok(!selectionLayoutHtml(parts, strings).includes('data-action="record-audio"'), 'no button where the host cannot record');
    assert.ok(selectionLayoutHtml({ ...parts, record: 'downloads' }, strings).includes('data-action="record-audio" data-hint="' + escapeHtml(strings.hintRecord) + '"'), fix);
    assert.ok(selectionLayoutHtml({ ...parts, record: 'saves' }, strings).includes('data-action="record-audio" data-hint="' + escapeHtml(strings.hintRecordSaved) + '"'), fix);
    assert.ok(!/download/iu.test(strings.hintRecordSaved), 'VS Code downloads nothing. ' + fix);
});

test('the Samples menu offers the sets the host can open: the browser version\'s four, all five in VS Code (#1093)', () => {
    const offered = (samples?: SelectionLayoutParts['samples']): string[] => [...selectionLayoutHtml({ ...parts, samples }, strings).matchAll(/data-action="open-samples" data-sample-set="([\w-]+)"/gu)].map(found => found[1]);
    const fix = 'Fix: sampleSetsFor in src/shared/samples/sampleSet.ts';
    assert.deepEqual(offered(), []);
    assert.deepEqual(offered('browser'), ['inspect', 'start', 'designs', 'run-up', 'shaker'], fix);
    assert.deepEqual(offered('all'), ['inspect', 'start', 'designs', 'run-up', 'shaker', 'monitor'], fix);
});

test('selection layout offers "another" folder only while something is listed and marks an empty list', () => {
    assert.deepEqual(selectionFolderButton(true, strings), { text: strings.btnOpenAnotherFolder, hint: strings.hintOpenFolder });
    assert.deepEqual(selectionFolderButton(false, strings), { text: strings.btnOpenFolder, hint: strings.hintBrowserOpenFolder });
    const empty = selectionLayoutHtml({ ...parts, rootPath: '', isEmpty: true }, strings);
    assert.ok(empty.startsWith('<div id="directory-selection-layout" class="is-empty">'));
    assert.ok(empty.includes('data-action="open-folder" data-hint="' + strings.hintBrowserOpenFolder + '"'));
    assert.ok(empty.includes('>' + strings.btnOpenFolder + '</button>'));
    const picked = selectionLayoutHtml({ ...parts, rootPath: '', isEmpty: false }, strings);
    assert.ok(picked.includes('>' + strings.btnOpenAnotherFolder + '</button>'));
});

test('the file list carries its own collapse toggle that reflects the collapsed state', () => {
    const open = selectionLayoutHtml(parts, strings);
    const toolbar = open.slice(open.indexOf('id="selection-toolbar"'), open.indexOf('id="selection-body"'));
    // The way back once it is out of sight stands first in the toolbar (shown then only: cursorSpectrumStyles.ts).
    assert.ok(toolbar.indexOf('id="selection-list-button"') < toolbar.indexOf('data-action="open-file"'));
    const sidebar = open.slice(open.indexOf('<div id="selection-sidebar">') + '<div id="selection-sidebar">'.length);
    assert.ok(sidebar.trimStart().startsWith(panelToggleHtml('sidebar', false, strings)));
    assert.ok(open.includes('data-action="toggle-selection-sidebar" aria-expanded="true" data-hint="' + strings.hintCollapseSidebar + '"'));
    assert.ok(!open.includes('sidebar-collapsed'));
    const collapsed = selectionLayoutHtml({ ...parts, isEmpty: true, sidebarCollapsed: true }, strings);
    assert.ok(collapsed.startsWith('<div id="directory-selection-layout" class="is-empty sidebar-collapsed">'));
    assert.ok(collapsed.includes('data-action="toggle-selection-sidebar" aria-expanded="false" data-hint="' + strings.hintExpandSidebar + '"'));
    assert.ok(collapsed.includes('id="selection-list-button" data-action="toggle-selection-sidebar" aria-controls="selection-sidebar" aria-expanded="false" data-hint="' + strings.hintExpandSidebar + '"'));
    assert.ok(selectionLayoutHtml({ ...parts, listOver: true, sidebarCollapsed: true }, strings).startsWith('<div id="directory-selection-layout" class="sidebar-collapsed list-over">'));
});
