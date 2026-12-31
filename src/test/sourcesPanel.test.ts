import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { SelectionSync } from '../webview/runtime/common/selectionSync';
import { createSourcesPanel, type SourcesPanelDeps } from '../webview/runtime/entry/sourcesPanel';

const strings = getStrings('en');

function mount(options: { files?: string[]; chosen?: string[]; beside?: boolean; folded?: boolean } & Partial<SourcesPanelDeps> = {}) {
    const { files = ['/a.wav', '/b.wav'], chosen = [], beside = true, folded = false, ...deps } = options;
    const dom = new JSDOM('<!doctype html><body><div id="app"></div></body>');
    const window = dom.window as unknown as Window;
    Object.defineProperty(window, 'innerWidth', { value: 1000 });
    const document = window.document;
    const done: string[] = [];
    const layout = { sidebarCollapsed: folded, listBeside: beside, setSidebarCollapsed(next: boolean) { layout.sidebarCollapsed = next; if (next) panel.folded(); } };
    const selection = new SelectionSync({ rootLabel: files.length ? '/folder' : '', listedFilePaths: files, selectedFilePaths: chosen, listsFiles: true });
    const panel = createSourcesPanel({
        window, document, strings, layout, selection,
        python: { pythonCommand: '/usr/bin/python3', status: 'normal', tooltip: 'Click' },
        records: 'saves', samples: 'all', emptyMessage: undefined, slots: () => [], ready: () => true,
        toolbarAction: action => { done.push(action); },
        openSamples: set => { done.push(`samples ${set}`); },
        pickCsv: () => { done.push('csv'); }, record: () => { done.push('record'); }, maximize: () => { done.push('maximized'); }, asksBase: () => false,
        ...deps,
    });
    document.getElementById('app')!.innerHTML = panel.layoutHtml('<div id="empty-state"><p></p></div>');
    panel.attach();
    const sidebar = document.getElementById('selection-sidebar')!;
    /** jsdom lays nothing out: the width is the one written. */
    sidebar.getBoundingClientRect = () => ({ width: parseFloat(sidebar.style.width || '300') }) as DOMRect;
    const pointer = (target: EventTarget, type: string, clientX: number): void => { target.dispatchEvent(new dom.window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX })); };
    return { panel, layout, selection, document, sidebar, done, drag: (from: number, to: number): void => { pointer(document.getElementById('tree-resizer')!, 'pointerdown', from); pointer(document, 'pointermove', to); pointer(document, 'pointerup', to); } };
}

test('the edge dragged keeps the panel between its widths; let go far out, the table is maximized and the panel keeps its width', () => {
    const { sidebar, drag, done, panel } = mount();
    drag(300, 350);
    assert.equal(sidebar.style.width, '350px');
    drag(350, 20);
    assert.equal(sidebar.style.width, '240px');
    drag(240, 550);
    assert.equal(sidebar.style.width, '400px');
    assert.deepEqual(done, []);
    drag(400, 800);
    assert.equal(sidebar.style.width, '400px');
    assert.deepEqual(done, ['maximized']);
    // The keys do as the drag does.
    assert.deepEqual(panel.width(), { now: 400, min: 240, max: 920, step: 16 });
    panel.setWidth(500);
    assert.equal(sidebar.style.width, '400px');
    panel.setWidth(700);
    assert.deepEqual(done, ['maximized', 'maximized']);
});

test('on a narrow page the list opens by itself while no track is shown, and folds once there is one', () => {
    const { panel, layout } = mount({ beside: false, folded: true });
    panel.offer();
    assert.equal(layout.sidebarCollapsed, false);
    panel.shown();
    assert.equal(layout.sidebarCollapsed, true);
    // Opened by hand, it stays.
    layout.setSidebarCollapsed(false);
    panel.shown();
    assert.equal(layout.sidebarCollapsed, false);
});

test('one pressed folds a list over the figures once a double click is over, one beside them never; the list comes back where it has something to ask', async () => {
    const rule = 'Rule: on a narrow page the list closes once one is pressed (docs/design-spec.md D11). Fix: src/webview/runtime/entry/sourcesPanel.ts fold()';
    const over = mount({ beside: false }), beside = mount();
    over.panel.fold(true);
    beside.panel.fold(true);
    assert.equal(over.layout.sidebarCollapsed, false, 'not under a second click');
    await new Promise(resolve => setTimeout(resolve, 550));
    assert.deepEqual([over.layout.sidebarCollapsed, beside.layout.sidebarCollapsed], [true, false], rule);
    over.panel.fold(false);
    assert.equal(over.layout.sidebarCollapsed, false, rule);
    // Asked for within the time, it stays.
    over.panel.fold(true);
    over.panel.fold(false);
    await new Promise(resolve => setTimeout(resolve, 550));
    assert.equal(over.layout.sidebarCollapsed, false, rule);
    // Another press in the list within the time (＋ takes one more in) keeps it open; a second click of a double click does not.
    const click = (of: ReturnType<typeof mount>, detail: number): void => {
        const { MouseEvent } = of.document.defaultView as unknown as { MouseEvent: typeof globalThis.MouseEvent };
        for (const type of ['pointerdown', 'click']) of.sidebar.dispatchEvent(new MouseEvent(type, { bubbles: true, detail }));
    };
    const adding = mount({ beside: false }), twice = mount({ beside: false });
    for (const { panel } of [adding, twice]) panel.fold(true);
    click(adding, 1);
    click(twice, 2);
    await new Promise(resolve => setTimeout(resolve, 550));
    assert.deepEqual([adding.layout.sidebarCollapsed, twice.layout.sidebarCollapsed], [false, true], 'Rule: the list stays while recordings are added with ＋ (docs/design-spec.md D02). Fix: the list\'s click in src/webview/runtime/entry/sourcesPanel.ts attach()');
    // Its question is not folded away as the first track comes.
    const asking = mount({ beside: false, folded: true, asksBase: () => true });
    asking.panel.offer();
    asking.panel.shown();
    assert.equal(asking.layout.sidebarCollapsed, false, rule);
});

test('the list is not offered beside the figures, with nothing listed, or with a track shown', () => {
    for (const options of [{ beside: true }, { beside: false, files: [] }, { beside: false, chosen: ['/a.wav'] }]) {
        const { panel, layout } = mount({ folded: true, ...options });
        panel.offer();
        assert.equal(layout.sidebarCollapsed, true);
    }
});

test('where no track is, the page says why: the files are read, none is chosen, or how to start', () => {
    assert.equal(mount({ files: [], emptyMessage: 'Start here' }).panel.emptyText(), 'Start here');
    assert.equal(mount({ emptyMessage: 'Start here' }).panel.emptyText(), strings.emptyNoTracks);
    const { panel, selection, document } = mount({ ready: () => false });
    selection.add('/a.wav');
    selection.nextRequest('session', false);
    panel.listed();
    assert.equal(document.querySelector('#empty-state p')!.textContent, strings.tracksReading.replace('{done}', '0').replace('{n}', '1'));
});

test('a recording chosen while the Python packages are missing says so, not that it is being read, until they are there (#1371)', () => {
    const { panel, selection, document } = mount({ ready: () => false });
    const said = (): string | null => document.querySelector('#empty-state p')!.textContent;
    const python = { pythonCommand: '.venv', tooltip: 'wandas is too old' };
    panel.showPython({ ...python, status: 'warning', packagesMissing: true });
    assert.equal(said(), strings.emptyNoTracks);
    selection.add('/a.wav');
    selection.nextRequest('session', false);
    panel.listed();
    assert.equal(said(), strings.analysisPythonNotReady);
    // The notification closed by hand: the host answers with a failed track, and Compare still says why (progress).
    selection.noteAnswer(['/a.wav'], undefined);
    assert.deepEqual(panel.progress(), { read: 0, total: 1 });
    assert.equal(panel.emptyText(), strings.analysisPythonNotReady);
    selection.nextRequest('session', false);
    // Python that stopped starts again by itself: nothing to install, and the recordings are being read.
    panel.showPython({ ...python, status: 'warning', tooltip: 'Python stopped' });
    assert.equal(said(), strings.tracksReading.replace('{done}', '0').replace('{n}', '1'), 'Fix: emptyText in sourcesPanel.ts asks packagesMissing');
    panel.showPython({ ...python, status: 'normal' });
    assert.equal(said(), strings.tracksReading.replace('{done}', '0').replace('{n}', '1'));
});

test('the buttons over the list do what they name, a sample set not known is the first one', () => {
    const { panel, done, document } = mount();
    document.querySelector<HTMLElement>('[data-action="open-samples"][data-sample-set="monitor"]')!.click();
    panel.act('open-samples', 'nothing');
    for (const action of ['entry-pick-csv', 'record-audio', 'open-file']) document.querySelector<HTMLElement>(`[data-action="${action}"]`)!.click();
    assert.deepEqual(done, ['samples monitor', 'samples inspect', 'csv', 'record', 'open-file']);
    assert.equal(panel.act('something-else'), false);
});

test('the Python button names the Python in use, and warns', () => {
    const { panel, document } = mount();
    const button = document.getElementById('selection-python-environment')!;
    assert.equal(button.textContent, 'Python: python3');
    panel.showPython({ pythonCommand: '/opt/venv/bin/python3.12', status: 'warning', tooltip: 'wandas is missing' });
    assert.equal(button.textContent, 'Python: python3.12 ⚠');
    assert.ok(button.classList.contains('is-warning'));
});
