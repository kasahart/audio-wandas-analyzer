import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import type { SpectrogramSettings } from '../shared/analysis/analysisTypes';
import { getStrings } from '../shared/i18n/strings';
import { createConditionBar } from '../webview/runtime/common/conditionBar';
import { createPageRecording, type PageRecordingDeps } from '../webview/runtime/recording/pageRecording';
import { createSpectrogramControls } from '../webview/runtime/tracks/spectrogramControls';
import { SpectrogramSettingsStore } from '../webview/runtime/tracks/spectrogramSettingsStore';
import { createSpectrumBands } from '../webview/runtime/tracks/spectrumBands';

const STR = getStrings('en');
const page = (body: string) => new JSDOM(`<!doctype html><body>${body}</body>`).window;

test('the cursor spectrum\'s bands: one button is pressed, a pair turns them off and holds the octaves', () => {
    const { document } = page('<button data-action="spectrum-fft"></button><button data-action="spectrum-octave-1"></button><button data-action="spectrum-octave-3"></button>');
    const changed: number[] = [];
    let paired = false;
    const bands = createSpectrumBands({ document, strings: STR, initial: 3, paired: () => paired, changed: next => { changed.push(next); } });
    const button = (action: string) => document.querySelector<HTMLButtonElement>(`[data-action="spectrum-${action}"]`)!;
    assert.equal(bands.now(), 3);
    bands.set(3);
    bands.set(1);
    assert.deepEqual(changed, [1]);
    assert.deepEqual(['fft', 'octave-1', 'octave-3'].map(action => button(action).getAttribute('aria-pressed')), ['false', 'true', 'false']);
    paired = true;
    bands.pairShown(true);
    assert.equal(bands.now(), 0);
    assert.deepEqual([button('fft').disabled, button('octave-1').disabled, button('octave-3').disabled], [false, true, true]);
    bands.set(3);
    assert.equal(bands.now(), 0, 'a pair has an FFT axis alone');
    paired = false;
    bands.pairShown(false);
    assert.equal(button('octave-3').disabled, false);
    assert.equal(createSpectrumBands({ document, strings: STR, initial: 7, paired: () => false, changed: () => undefined }).now(), 0, 'a saved value that is none');
});

function spectrogram(stft: Partial<SpectrogramSettings['stft']> = {}) {
    const { document } = page('<div id="app-footer"></div>');
    const store = new SpectrogramSettingsStore({ auto: true, stft: { nFft: 1024, overlapPercent: 75, window: 'hann', ...stft }, display: { dbMin: -80, dbMax: null, maxFrequencyHz: 4000 } });
    const calls: string[] = [];
    const say = (what: string) => () => { calls.push(what); };
    const controls = createSpectrogramControls({
        document, strings: STR, store, post: message => { calls.push(message.type); }, announce: () => undefined,
        forgetBand: say('band'), retryRows: say('retry'), forgetAnswers: say('forget'), redraw: say('redraw'), published: () => undefined,
    });
    return { document, store, calls, controls, press: (id: string) => { document.getElementById(id)!.click(); }, busy: () => document.getElementById('reanalyze-overlay')!.style.display !== 'none' };
}

test('a frequency range set on the spectrogram replaces the box zoom\'s band; a level range keeps it', () => {
    const { controls, store, calls } = spectrogram();
    controls.setDisplay({ ...store.display, dbMin: -60 });
    assert.deepEqual(calls, ['update-spectrogram-settings', 'retry', 'redraw']);
    calls.length = 0;
    controls.setDisplay({ ...store.display, maxFrequencyHz: 2000 });
    assert.deepEqual(calls, ['band', 'update-spectrogram-settings', 'retry', 'redraw']);
    assert.equal(store.display.dbMin, -60);
});

test('Reset analyses again only where the STFT was another', () => {
    const same = spectrogram();
    same.press('spec-reset');
    assert.deepEqual(same.calls, ['band', 'update-spectrogram-settings', 'redraw']);
    assert.equal(same.busy(), false);
    const other = spectrogram({ nFft: 4096 });
    other.press('spec-reset');
    assert.deepEqual(other.calls, ['band', 'forget', 'request-reanalyze']);
    assert.equal(other.busy(), true);
    assert.equal(other.document.querySelector<HTMLButtonElement>('#spec-apply')!.disabled, true);
    other.controls.setBusy(false);
    assert.equal(other.busy(), false);
    assert.equal(other.document.querySelector<HTMLButtonElement>('#spec-apply')!.disabled, false);
});

test('the row of conditions lies in the comparison\'s line while it shows, and back above the lanes after', () => {
    const { document } = page('<div id="home"><div id="toolbar"><div data-cond-items></div><details data-cond-more><summary></summary></details><div data-cond-over></div></div><p id="after"></p></div>'
        + '<div id="compare"><div class="track-stage-controls"><i class="track-stage-words"></i></div></div>');
    let compared = false;
    const bar = createConditionBar({ document, linePx: 26, gapPx: 4, compared: () => (compared ? document.getElementById('compare') : null) });
    const toolbar = document.getElementById('toolbar')!;
    bar.place();
    bar.attach();
    compared = true;
    bar.place();
    assert.equal(toolbar.nextElementSibling?.className, 'track-stage-words', 'the row\'s words stay behind its buttons');
    compared = false;
    bar.place();
    assert.equal(toolbar.parentElement?.id, 'home');
    assert.equal(toolbar.nextElementSibling?.id, 'after');
    bar.dispose();
});

test('a take that cannot start says why, and nothing records where neither the host nor the panel does', () => {
    const window = page('');
    const said: string[] = [];
    const base = { window: window as unknown as Window, document: window.document, strings: STR, panel: undefined, liveView: () => ({}) as never };
    assert.equal(createPageRecording({ ...base, own: undefined }), undefined);
    const own = { port: {}, announce: (text: string) => { said.push(text); }, readSaved: () => undefined, save: () => undefined, busy: () => 'Files are loading.' } as unknown as PageRecordingDeps['own'];
    createPageRecording({ ...base, own })?.start();
    assert.deepEqual(said, ['Files are loading.']);
});
