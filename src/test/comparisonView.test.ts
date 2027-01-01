import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import type { TrackStageMode } from '../webview/runtime/compare/trackStageMode';
import { createComparisonView } from '../webview/runtime/compare/comparisonView';
import { lineKeys } from './helpers/lineKeys';

function mount(shown = ['/a.wav', '/b.wav', '/c.wav']) {
    const { document } = new JSDOM('<!doctype html><body><div data-entry-screen><button id="row"></button></div><button id="switch"></button><div id="stage"><div class="track-stage-controls" tabindex="-1"></div></div></body>').window;
    const calls: string[] = [];
    const page = { slots: [null, null, null, null] as (string | null)[], grouped: false, chosen: null as string | null, line: null as string | null, comparing: '/b.wav#1' };
    const layout = { spectrumCollapsed: false, setSpectrumCollapsed(next: boolean) { layout.spectrumCollapsed = next; }, invalidateCanvasSizes: () => undefined };
    const stage = {
        root: document.getElementById('stage')!, setActive: (on: boolean) => { calls.push(`active ${on}`); }, open: (step?: string) => { calls.push(`open ${step}`); },
        showCompared: (path: string, line?: string) => { calls.push(`compared ${path} ${line ?? '-'}`); }, snapshot: () => ({ comparing: page.comparing }),
    } as unknown as TrackStageMode;
    const view = createComparisonView({
        document, layout, stage: () => stage, comparison: { slots: () => lineKeys(...page.slots), quietly: run => run() }, chosen: () => page.chosen, shownFiles: () => shown,
        entry: () => ({ pickedLine: () => page.line, grouped: () => page.grouped, setTrackRole: (path, slot) => { calls.push(`role ${path} ${slot}`); }, show: () => { calls.push('table'); } }),
        addTracks: paths => { calls.push(`tracks ${paths.join()}`); }, revealRow: path => { calls.push(`row ${path}`); }, endEvent: () => { calls.push('event ends'); }, changed: () => { calls.push('changed'); },
    });
    return { document, page, layout, view, calls, focus: (id: string) => { document.getElementById(id)!.focus(); } };
}

test('opened from the tracks with no role, the first two shown are the base and compare 1; a group\'s median is a base already', () => {
    const plain = mount();
    plain.view.openFromTracks();
    assert.deepEqual(plain.calls, ['role /a.wav 0', 'role /b.wav 1', 'active true', 'changed']);
    const grouped = mount();
    grouped.page.grouped = true;
    grouped.view.openFromTracks();
    assert.deepEqual(grouped.calls.slice(0, 2), ['role /a.wav 1', 'active true']);
    const given = mount();
    given.page.slots[2] = '/c.wav';
    given.view.openFromTracks();
    assert.equal(given.calls[0], 'active true', 'a role given stays the only one');
    const one = mount(['/a.wav']);
    one.view.openFromTracks();
    assert.equal(one.calls[0], 'active true');
});

test('the comparison folds the cursor spectrum and gives it back as it was; the spectra are drawn once after it', () => {
    const { view, layout } = mount();
    view.openFromTracks();
    assert.deepEqual([view.shown(), layout.spectrumCollapsed, view.takeSpectra()], [true, true, false]);
    view.openFromTracks();
    view.showTracks();
    assert.deepEqual([view.shown(), layout.spectrumCollapsed, view.spectraHeld()], [false, false, true]);
    assert.deepEqual([view.takeSpectra(), view.takeSpectra()], [true, false]);
    layout.spectrumCollapsed = true;
    view.openFromTracks();
    view.showTracks();
    assert.equal(layout.spectrumCollapsed, true);
});

test('it opens on the chosen recording, and on the channel picked where the row is one of it', () => {
    const { view, page, calls } = mount();
    page.chosen = '/b.wav';
    page.line = '/c.wav';
    view.openFromTracks();
    assert.ok(calls.includes('compared /b.wav -'));
    page.line = '/b.wav';
    view.openFromTracks();
    assert.ok(calls.includes('compared /b.wav /b.wav'));
});

test('Esc goes back to where it was opened from', () => {
    const { view, page, calls } = mount();
    view.openFromTable(['/a.wav'], 'step-2');
    assert.deepEqual(calls, ['tracks /a.wav', 'open step-2', 'active true', 'changed']);
    calls.length = 0;
    view.back();
    assert.deepEqual(calls, ['table']);
    view.openFromTracks();
    calls.length = 0;
    view.back();
    assert.deepEqual(calls.slice(-1).concat(String(view.shown())), [`row ${page.comparing}`, 'false']);
});

test('opened from the table, its controls take the keys the table gave away, not those a control elsewhere has', () => {
    const { document, view, focus } = mount();
    focus('row');
    view.openFromTable([], undefined);
    assert.equal(document.activeElement?.className, 'track-stage-controls');
    focus('switch');
    view.openFromTable([], undefined);
    assert.equal(document.activeElement?.id, 'switch');
});
