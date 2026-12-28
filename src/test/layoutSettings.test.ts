import assert from 'node:assert/strict';
import test from 'node:test';
import { LIST_BESIDE_FROM, LayoutSettings, SPECTRUM_HEIGHT_MIN, TRACK_HEIGHT_MAX, WAVE_SHARE_DEFAULT, WAVE_SHARE_MAX, WAVE_SHARE_MIN, type LayoutChange } from '../webview/runtime/common/layoutSettings';
import { changesViewSettings, savedViewSettings } from '../shared/analysis/savedViewSettings';
import type { PersistedWebviewState } from '../webview/runtime/common/types';

function setup(persisted: Partial<PersistedWebviewState> = {}) {
    const changes: LayoutChange[] = [];
    const saved: Partial<PersistedWebviewState>[] = [];
    const layout = new LayoutSettings(persisted, patch => { saved.push(patch); });
    layout.onChange(change => { changes.push(change); });
    return { layout, changes, saved };
}

test('a fresh layout folds the cursor spectrum and opens the side panel', () => {
    const { layout } = setup();
    assert.equal(layout.spectrumCollapsed, true);
    assert.equal(layout.sidebarCollapsed, false);
    assert.equal(layout.spectrumMaximized, false);
    assert.equal(layout.waveShare, WAVE_SHARE_DEFAULT);
});

test('the persisted panels and wave share come back, the share clamped', () => {
    assert.equal(setup({ waveShare: 0.99 }).layout.waveShare, WAVE_SHARE_MAX);
    assert.equal(setup({ waveShare: 0 }).layout.waveShare, WAVE_SHARE_MIN);
    const { layout } = setup({ spectrumCollapsed: false, sidebarCollapsed: true });
    assert.equal(layout.spectrumCollapsed, false);
    assert.equal(layout.sidebarCollapsed, true);
});

test('a track height is clamped and announced once; the same height again changes nothing', () => {
    const { layout, changes } = setup();
    assert.equal(layout.setTrackHeight(9999), true);
    assert.equal(layout.trackHeight, TRACK_HEIGHT_MAX);
    assert.equal(layout.setTrackHeight(TRACK_HEIGHT_MAX + 1), false);
    assert.deepEqual(changes, ['track-height']);
});

test('the spectrum height is clamped to the limit the pane gives it', () => {
    const { layout, changes } = setup();
    assert.equal(layout.setSpectrumHeight(500, 300), true);
    assert.equal(layout.spectrumOverlayHeight, 300);
    assert.equal(layout.setSpectrumHeight(10, 300), true);
    assert.equal(layout.spectrumOverlayHeight, SPECTRUM_HEIGHT_MIN);
    assert.equal(layout.setSpectrumHeight(SPECTRUM_HEIGHT_MIN, 300), false);
    assert.deepEqual(changes, ['spectrum-height', 'spectrum-height']);
});

test('a dragged wave share is kept only when asked to', () => {
    const { layout, changes, saved } = setup();
    layout.setWaveShare(0.5, false);
    assert.deepEqual(saved, []);
    layout.persistWaveShare();
    layout.setWaveShare(0.6, true);
    assert.deepEqual(saved, [{ waveShare: 0.5 }, { waveShare: 0.6 }]);
    assert.deepEqual(changes, ['wave-share', 'wave-share']);
});

test('folding a maximized spectrum restores it first; maximizing a folded one unfolds it first', () => {
    const { layout, changes, saved } = setup();
    layout.setSpectrumMaximized(true);
    assert.deepEqual(changes, ['spectrum-collapsed', 'spectrum-maximized']);
    assert.equal(layout.spectrumCollapsed, false);
    changes.length = 0;
    layout.setSpectrumCollapsed(true);
    assert.deepEqual(changes, ['spectrum-maximized', 'spectrum-collapsed']);
    assert.equal(layout.spectrumMaximized, false);
    assert.deepEqual(saved, [{ spectrumCollapsed: false }, { spectrumCollapsed: true }]);
});

test('the side panel is kept as folded', () => {
    const { layout, changes, saved } = setup();
    layout.setSidebarCollapsed(true);
    assert.equal(layout.sidebarCollapsed, true);
    assert.deepEqual(saved, [{ sidebarCollapsed: true }]);
    assert.deepEqual(changes, ['sidebar-collapsed']);
});

test('a canvas is sized again only when its size changed or a lane height or share did', () => {
    const { layout } = setup();
    assert.equal(layout.canvasSizeChanged('0:0', '800x64'), true);
    assert.equal(layout.canvasSizeChanged('0:0', '800x64'), false);
    assert.equal(layout.canvasSizeChanged('0:0', '700x64'), true);
    layout.setTrackHeight(200);
    assert.equal(layout.canvasSizeChanged('0:0', '700x64'), true);
    layout.setWaveShare(0.3, false);
    assert.equal(layout.canvasSizeChanged('0:0', '700x64'), true);
    layout.invalidateCanvasSizes();
    assert.equal(layout.canvasSizeChanged('0:0', '700x64'), true);
});

test('a press on a picture plays it until that is switched off: on by default, and what was set is kept and comes back', () => {
    const fresh = setup();
    assert.equal(fresh.layout.touchPlays, true, 'Rule: "touch plays" is on by default (docs/display-rules.md R1). Fix: LayoutSettings in src/webview/runtime/common/layoutSettings.ts.');
    fresh.layout.setTouchPlays(false);
    assert.equal(fresh.layout.touchPlays, false);
    assert.deepEqual(fresh.saved, [{ touchPlays: false }], 'one press off is kept');
    assert.deepEqual(fresh.changes, ['touch-plays']);
    fresh.layout.setTouchPlays(false);
    assert.equal(fresh.saved.length, 1, 'the same again changes nothing');
    assert.equal(setup({ touchPlays: false }).layout.touchPlays, false, 'switched off, it comes back off');
    assert.equal(setup({ touchPlays: true }).layout.touchPlays, true);
});

test('Compare\'s steps are folded to one line until opened, and what was chosen is kept and comes back', () => {
    const fresh = setup();
    assert.equal(fresh.layout.stepsOpen, false, 'Rule: the steps start as one line (docs/design-spec.md D04). Fix: LayoutSettings in src/webview/runtime/common/layoutSettings.ts.');
    fresh.layout.setStepsOpen(true);
    fresh.layout.setStepsOpen(true);
    assert.deepEqual([fresh.layout.stepsOpen, fresh.saved], [true, [{ stepsOpen: true }]]);
    assert.equal(setup({ stepsOpen: true }).layout.stepsOpen, true);
    assert.equal(changesViewSettings({ stepsOpen: true }), true);
    assert.deepEqual([savedViewSettings({ stepsOpen: true }), savedViewSettings({ stepsOpen: 'yes' })], [{ stepsOpen: true }, {}]);
});

test('the two spectrograms are laid over one another in Compare until that is switched off: on by default, and what was set is kept and comes back', () => {
    const fresh = setup();
    assert.equal(fresh.layout.stackSpectrograms, true, 'Rule: Compare lays the two spectrograms over one another where it can (docs/display-rules.md R6). Fix: LayoutSettings in src/webview/runtime/common/layoutSettings.ts.');
    fresh.layout.setStackSpectrograms(false);
    assert.deepEqual([fresh.layout.stackSpectrograms, fresh.saved, fresh.changes], [false, [{ stackSpectrograms: false }], ['stack-spectrograms']]);
    fresh.layout.setStackSpectrograms(false);
    assert.equal(fresh.saved.length, 1, 'the same again changes nothing');
    assert.equal(setup({ stackSpectrograms: false }).layout.stackSpectrograms, false, 'switched off, it comes back off');
    // Kept beyond the panel, as "touch plays" is; a value of another type is left out.
    assert.equal(changesViewSettings({ stackSpectrograms: false }), true);
    assert.deepEqual(savedViewSettings({ stackSpectrograms: false }), { stackSpectrograms: false });
    assert.deepEqual(savedViewSettings({ stackSpectrograms: 'no' }), {});
});

test('the list stands beside the figures from 1200 px; narrower it is out of sight until opened, and neither width changes what the user folded (D02)', () => {
    const { layout, saved } = setup();
    layout.setPageWidth(LIST_BESIDE_FROM);
    assert.deepEqual([layout.listBeside, layout.sidebarCollapsed], [true, false]);
    layout.setPageWidth(LIST_BESIDE_FROM - 1);
    assert.deepEqual([layout.listBeside, layout.sidebarCollapsed], [false, true], 'Rule: under 1200 px the list opens over the figures (docs/design-spec.md, D02). Fix: LayoutSettings in src/webview/runtime/common/layoutSettings.ts.');
    layout.setSidebarCollapsed(false);
    assert.equal(layout.sidebarCollapsed, false);
    assert.deepEqual(saved, [], 'opened over the figures is for now only');
    layout.setPageWidth(1400);
    assert.equal(layout.sidebarCollapsed, false, 'beside again, as the user left it');
    // Folded by the user, it stays folded however the page's width comes and goes.
    layout.setSidebarCollapsed(true);
    assert.deepEqual(saved, [{ sidebarCollapsed: true }]);
    layout.setPageWidth(900);
    layout.setSidebarCollapsed(false);
    layout.setPageWidth(1400);
    assert.equal(layout.sidebarCollapsed, true);
});
