import assert from 'node:assert/strict';
import test from 'node:test';
import { SKIPPED_ENDS_S } from '../shared/recipe/eventExclusion';
import { getStrings } from '../shared/i18n/strings';
import { escapeHtml } from '../shared/utils/webviewEscaping';
import { resultsPaneHtml } from '../webview/runtime/compare/resultsPaneHtml';
import { JSDOM } from 'jsdom';
import { TOOLBAR_ONE_LINE_FROM_PX, TOOLBAR_TWO_LINES_FROM_PX, toolbarHtml, toolbarLines, type ToolbarSpec } from '../webview/runtime/common/toolbarHtml';

const strings = getStrings('en');
const spec: ToolbarSpec = {};

const RULE = 'Rule: the Tracks\' and Compare\'s toolbar is one row of the conditions that apply to the arrangement on screen; the rest is in its one "…" menu, never out of reach (docs/display-rules.md R13).';
const FIX = 'Fix: toolbarHtml in src/webview/runtime/common/toolbarHtml.ts';

function rowOf(language: 'en' | 'ja' = 'en', given: ToolbarSpec = spec) {
    const dom = new JSDOM(`<div id="toolbar">${toolbarHtml(given, getStrings(language))}</div>`);
    const bar = dom.window.document.getElementById('toolbar')!;
    const conds = [...bar.querySelectorAll<HTMLElement>('[data-cond-items] > [data-cond]')];
    const of = (stop: string): string[] => conds.filter(item => (item.dataset.for ?? '').split(' ').includes(stop)).map(item => item.dataset.cond ?? '');
    return { bar, conds, of };
}

test('every condition of the row says which arrangement it applies to: the Tracks have the time zoom, the linked axes, the frequency axis, the analysis settings and their readouts; Compare the frequency axis', () => {
    for (const language of ['en', 'ja'] as const) {
        const { conds, of } = rowOf(language);
        for (const item of conds) assert.ok((item.dataset.for ?? '').split(' ').every(stop => stop === 'tracks' || stop === 'compare'), `${RULE} ${item.dataset.cond} names its arrangements (data-for). ${FIX}`);
        assert.deepEqual(of('tracks'), ['zoom', 'link', 'frequency', 'analysis', 'cursor', 'readout'], `${RULE} ${FIX} (${language})`);
        assert.deepEqual(of('compare'), ['frequency'], 'Compare\'s own conditions (its layout, its Δ) stand in the same line, written by the comparison (trackStageMode.ts)');
    }
});

test('the readouts never leave the row; the conditions go to the menu the least needed first', () => {
    const { conds } = rowOf();
    const keep = Object.fromEntries(conds.map(item => [item.dataset.cond, item.dataset.keep]));
    assert.deepEqual(keep, { zoom: '80', link: '40', frequency: '60', analysis: '50', cursor: undefined, readout: undefined }, `${RULE} A readout has no rank: it stays where the eye looks for it (R7). ${FIX}`);
    assert.equal(toolbarLines(1400), 1);
    assert.equal(toolbarLines(TOOLBAR_ONE_LINE_FROM_PX), 1, 'beside the docked folder panel at 1400 px the row is still one line');
    assert.equal(toolbarLines(TOOLBAR_ONE_LINE_FROM_PX - 1), 2);
    assert.equal(toolbarLines(TOOLBAR_TWO_LINES_FROM_PX), 2);
    assert.equal(toolbarLines(300), 3);
});

test('the row has one menu ("…"): the zoom to the frame, room for the conditions the row cannot hold and, on a page with no row above it, every export; heights are dragged, not typed', () => {
    const under = rowOf().bar;
    assert.ok(under.querySelector('#tb-more-menu [data-action="zoom-to-selection"]'));
    assert.equal(under.querySelector('[data-action^="export-"], [data-action="stage-png"], [data-action="entry-batch"]'), null, 'Rule: every export is in one menu, the top row\'s Export (selectionLayoutHtml.ts). Fix: ToolbarSpec.exports is given only where the page has no top row');
    const { bar } = rowOf('en', { ...spec, exports: true });
    const said = [under, bar].map(row => row.querySelector('#tb-more-menu > summary')!.getAttribute('aria-label'));
    assert.deepEqual(said, [getStrings('en').toolbarMore, getStrings('en').toolbarMoreExports], 'Rule: the "…" names what it holds. Fix: toolbarHtml.ts moreHint');
    const menus = bar.querySelectorAll('details.tb-menu');
    assert.equal(menus.length, 1, `${RULE} ${FIX}`);
    assert.equal(menus[0].id, 'tb-more-menu');
    assert.equal(menus[0].querySelector('summary')?.textContent, '…');
    assert.ok(menus[0].querySelector('[data-cond-over]'), 'the conditions that have no room wait here');
    const inMenu = [...menus[0].querySelectorAll('[data-action]')].map(element => element.getAttribute('data-action'));
    for (const action of ['zoom-to-selection', 'save-recipe', 'export-png', 'export-csv', 'export-wav', 'export-report', 'export-pair-png', 'export-pair-csv', 'stage-png', 'stage-report', 'entry-batch', 'entry-export-csv', 'entry-export-notes']) {
        assert.equal(inMenu.filter(found => found === action).length, 1, `${RULE} ${action} is in the menu, once. ${FIX}`);
    }
    const all = [...bar.querySelectorAll('[data-action]')].map(element => element.getAttribute('data-action'));
    assert.equal(new Set(all).size, all.length, 'no control is in the toolbar twice');
    for (const absent of ['track-height-input', 'spectrum-height-input', 'copy-spec', 'open-recipe', 'content-spectrogram']) assert.ok(!all.includes(absent), absent);
    // The lanes' exports hide in Compare, the comparison's in Tracks (the style sheet, by these marks).
    assert.ok(bar.querySelector('[data-action="save-recipe"]')?.closest('.tb-track-only'));
    assert.ok(bar.querySelector('[data-action="stage-png"]')?.closest('.tb-stage-only'));
    assert.ok(bar.querySelector('#cursor-display'));
    assert.ok(bar.querySelector('#plot-readout.plot-readout[hidden]'), 'the lanes\' readout keeps its room in the row while it is empty (R7)');
});

test('the states of the row\'s switches are written on them', () => {
    const on = rowOf('en', { ...spec, linkScales: true, frequencyScale: 'log' }).bar;
    assert.equal(on.querySelector('[data-action="link-scales"]')?.getAttribute('aria-pressed'), 'true', `${RULE} States are visible. ${FIX}`);
    assert.equal(on.querySelector('[data-action="frequency-scale"]')?.textContent, strings.btnFrequencyLog);
    const off = rowOf().bar;
    assert.equal(off.querySelector('[data-action="link-scales"]')?.getAttribute('aria-pressed'), 'false');
    assert.equal(off.querySelector('[data-action="frequency-scale"]')?.textContent, strings.btnFrequencyLinear);
    assert.equal(off.querySelector('[data-action="zoom-drag"]')?.getAttribute('aria-pressed'), 'false');
    // The STFT settings belong to the tracks' spectrograms: a condition of the Tracks alone.
    assert.equal(off.querySelector<HTMLElement>('[data-action="spectrogram-settings"]')?.dataset.for, 'tracks');
    assert.equal(off.querySelector('[data-action="spectrogram-settings"]')?.getAttribute('aria-label'), strings.btnSpectrogramSettingsTitle);
});

test('the version is not in the toolbar: it sits in the footer', () => {
    assert.ok(!toolbarHtml(spec, strings).includes('app-version'));
});

test('every toolbar control carries a footer hint', () => {
    const controls = toolbarHtml({ ...spec, exports: true }, strings).match(/<(button|summary|input)\b[^>]*>/g) ?? [];
    assert.ok(controls.length > 10);
    for (const control of controls) {
        assert.match(control, / data-hint="[^"]+"/, control);
    }
});

test('the peak marks button is not in the toolbar: it is on the cursor spectrum\'s own bar (#990)', () => {
    assert.ok(!toolbarHtml(spec, strings).includes('data-action="peak-marks"'));
});

test('a button\'s or menu\'s spoken name contains the words it shows, in both languages (WCAG 2.5.3 Label in Name)', () => {
    for (const locale of ['en', 'ja'] as const) {
        const html = resultsPaneHtml({ toolbarHtml: toolbarHtml(spec, getStrings(locale)), tracksHtml: '', audioHtml: '', emptyMessage: '', axisWidth: 64, spectrumBandsPerOctave: 0 }, getStrings(locale));
        let checked = 0;
        for (const [, label, text] of html.matchAll(/<(?:button|summary)\b[^>]* aria-label="([^"]*)"[^>]*>([^<]*)<\/(?:button|summary)>/g)) {
            const shown = text.replace(/^⚙/u, '').trim(); // the word beside a symbol is what is said
            if (!/[\p{L}\p{N}]/u.test(shown)) continue; // a symbol such as −: its name says what it does instead
            checked += 1;
            assert.ok(label.includes(shown), `Rule: a control's aria-label contains its visible text (${locale}: "${shown}" vs "${label}"). Fix: the aria* string in src/shared/i18n/strings.ts.`);
        }
        assert.match(html, /<summary class="tb-btn"[^>]* aria-label="[^"…]+">…<\/summary>/, `${locale}: Rule: a symbol-only menu (…) is named by its hint alone, without the symbol read out. Fix: toolbarHtml in toolbarHtml.ts.`);
        // (The toolbar's time zoom "All" and the spectrum bar's: the worded Export menu is a group of the "…" menu now.)
        assert.ok(checked >= 2, `${locale}: the rule reached ${checked} controls; the pattern no longer finds the toolbar's and the spectrum bar's labelled controls`);
    }
});

test('the pair figure\'s header starts with its name, in both languages; the panel\'s heading is the power spectrum\'s (R4)', () => {
    for (const [locale, name, heading] of [['en', 'Transfer function and coherence', 'Power spectrum at cursor (all tracks overlaid)'], ['ja', '伝達関数とコヒーレンス', 'カーソル時刻のパワースペクトル（全トラック重ね合わせ）']] as const) {
        const { document } = new JSDOM(resultsPaneHtml({ toolbarHtml: '', tracksHtml: '', audioHtml: '', emptyMessage: '', axisWidth: 64, spectrumBandsPerOctave: 0 }, getStrings(locale))).window;
        assert.equal(document.querySelector('#pair-spectrum-header')?.firstElementChild?.textContent, name);
        assert.equal(document.querySelector('.spectrum-section-title')?.textContent, heading);
    }
});

test('the toolbar\'s Box zoom arms a drag on the tracks; the playback parts are not in the toolbar: they are at hand in the bar at the bottom', () => {
    for (const language of ['en', 'ja']) {
        const words = getStrings(language);
        const html = toolbarHtml(spec, words);
        assert.ok(html.includes('data-action="zoom-drag"') && html.includes('>' + escapeHtml(words.btnZoomDrag) + '</button>'), 'the box zoom of the tracks is a button of the toolbar');
        assert.ok(!html.includes('listen-pick'), 'the mode it replaced is gone');
        for (const gone of ['data-action="touch-plays"', 'data-action="toggle-follow-cursor"', 'id="playback-display"', 'id="loop-time-display"', 'id="loop-badge"']) {
            assert.ok(!html.includes(gone), `Rule: a control is shown once: play, the loop, follow and "touch plays" are in the bar at the bottom (${gone}). Fix: toolbarHtml in src/webview/runtime/common/toolbarHtml.ts; the bar is src/webview/runtime/common/bottomControls.ts.`);
        }
    }
});

test('the folder a comparison is handed over in says what its Recipe alone computes otherwise (R1)', () => {
    for (const language of ['en', 'ja'] as const) {
        const hint = rowOf(language, { ...spec, exports: true }).bar.querySelector('[data-action="stage-report"]')!.getAttribute('data-hint') ?? '';
        assert.ok(hint.includes(`${SKIPPED_ENDS_S}`) && hint.includes('.recipe.json'), `Rule: the export of a comparison says that its Recipe alone uses the ends Compare leaves out (see docs/display-rules.md R1). Fix: compareReportHint in strings.ts (${language})`);
    }
});
