import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { ROLE_COLORS } from '../shared/gui/roleColors';
import { legendHtml } from '../webview/runtime/compare/comparePanes';
import { offsetText } from '../shared/utils/numberText';
import { emptyStageText, leftFailedText, nothingComputedText, overlayLegendItems, paintBaseGate, paintStageControls, stageDom, stageModeHeadline, writeStageLegend, type StageTrack } from '../webview/runtime/compare/trackStagePainter';

/**
 * The comparison's own markup around its Figure (trackStagePainter.ts): the controls, the headline's notes, the base
 * group's gate and the legend. What the plots draw, read and count is the Figure's and the figure service's, tested
 * there (figureComponent.test.ts, compareOverlayFigure.test.ts, python-backend/test_figures_*.py).
 */import { spreadOfGroup, spreadShown, type GroupSpread } from '../webview/runtime/compare/trackStageModel';

const strings = getStrings('en');

/** The mode's markup on a page. */
function page() {
    const dom = new JSDOM(`<!doctype html><body><div class="track-stage"><nav data-step-bar></nav><div class="track-stage-controls">`
        + `<button data-action="stage-layout"></button><button data-action="stage-diff"></button><span data-stage-spread hidden><button data-action="stage-spread" data-spread="lines"></button><button data-action="stage-spread" data-spread="band"></button><button data-action="stage-spread" data-spread="both"></button><span data-stage-band-of hidden><button data-action="stage-band-of" data-band-of="range"></button><button data-action="stage-band-of" data-band-of="interval"></button></span></span><span data-stage-headline></span>`
        + `<span data-stage-base-gate hidden><button data-action="stage-base-scan"></button></span></div>`
        + `<div data-stage-panel><div data-stage-legend></div><div data-stage-message hidden></div><div data-stage-figure hidden></div></div></div></body>`);
    const document = dom.window.document;
    const root = document.querySelector('.track-stage') as HTMLElement;
    return { dom, document, dom_: stageDom(root, root.querySelector('nav') as HTMLElement) };
}

const slots = ['base.wav', 'one.wav', null, null];
const role = (path: string): number | undefined => { const at = slots.indexOf(path); return at >= 0 ? at : undefined; };
const named = (path: string, slot: number | undefined) => ({ label: `${slot ?? '·'} · ${path}` });
const track = (filePath: string): StageTrack => ({ key: filePath, filePath, color: '#888' });

test('the mode\'s parts are found once; a part missing from its markup is an error, not a null', () => {
    const { dom_ } = page();
    assert.equal(dom_.panel.getAttribute('data-stage-panel'), '');
    assert.throws(() => dom_.query('[data-no-such-part]'), /no \[data-no-such-part\]/);
});

test('the toggles: images cannot be overlaid, the difference needs an overlay, a compared file and no base measured against', () => {
    const { dom_ } = page();
    const layout = dom_.query<HTMLButtonElement>('[data-action="stage-layout"]'), diff = dom_.query<HTMLButtonElement>('[data-action="stage-diff"]');
    paintStageControls(dom_, { overlaid: true, images: false, showDiff: false, overlay: true, measuredAgainstBase: false, nothingCompared: false, spread: null }, strings);
    assert.deepEqual([layout.getAttribute('aria-pressed'), layout.hidden, diff.getAttribute('aria-pressed'), diff.hidden, diff.disabled], ['false', false, 'false', false, false]);
    paintStageControls(dom_, { overlaid: false, images: true, showDiff: true, overlay: false, measuredAgainstBase: false, nothingCompared: true, spread: null }, strings);
    assert.deepEqual([layout.getAttribute('aria-pressed'), layout.hidden, diff.getAttribute('aria-pressed'), diff.hidden, diff.disabled], ['true', true, 'true', true, true]);
    paintStageControls(dom_, { overlaid: true, images: false, showDiff: false, overlay: true, measuredAgainstBase: true, nothingCompared: false, spread: null }, strings);
    assert.equal(diff.hidden, true);
    paintStageControls(dom_, { overlaid: true, images: false, showDiff: false, overlay: true, measuredAgainstBase: false, nothingCompared: false, baseEach: true, spread: null }, strings);
    assert.equal(diff.hidden, true, 'a base group drawn as its waveforms: no Δ against its median');
});

test('a base group\'s spread: lines up to four recordings, the band from five, as chosen once chosen; with too many for a line each, the band alone and why', () => {
    assert.deepEqual([2, 4, 5, 60].map(count => spreadShown(null, count)), ['lines', 'lines', 'band', 'band']);
    assert.deepEqual([spreadShown('both', 2), spreadShown('lines', 60), spreadShown('lines', 61)], ['both', 'lines', 'band']);
    // A recording that could not be read is declared too: it counts for the room of the lines, not for the band's default.
    assert.deepEqual(spreadOfGroup('lines', 60, 61), { shown: 'band', count: 61, bandOf: 'range' });
    assert.deepEqual(spreadOfGroup(null, 4, 5, 'interval'), { shown: 'lines', count: 5, bandOf: null }, 'no band: the line stays the median');
    assert.equal(spreadOfGroup('both', 4, 5, 'interval')?.bandOf, 'interval');
    assert.equal(spreadOfGroup(null, 1, 1), null);
    const { dom_ } = page();
    const group = dom_.query<HTMLElement>('[data-stage-spread]'), buttons = [...group.querySelectorAll('[data-spread]')] as HTMLButtonElement[];
    const bandOf = dom_.query<HTMLElement>('[data-stage-band-of]'), ofButtons = [...bandOf.querySelectorAll('button')];
    const paint = (spread: GroupSpread | null): void => paintStageControls(dom_, { overlaid: true, images: false, showDiff: false, overlay: true, measuredAgainstBase: false, nothingCompared: false, spread }, strings);
    paint(null);
    assert.equal(group.hidden, true, 'no base group, no choice');
    paint({ shown: 'both', count: 6, bandOf: 'interval' });
    assert.deepEqual([bandOf.hidden, ...ofButtons.map(button => button.getAttribute('aria-pressed'))], [false, 'false', 'true']);
    assert.equal(group.hidden, false);
    assert.deepEqual(buttons.map(button => [button.getAttribute('aria-pressed'), button.getAttribute('aria-disabled'), button.title]), [['false', 'false', ''], ['false', 'false', ''], ['true', 'false', '']]);
    paint({ shown: 'lines', count: 6, bandOf: null });
    assert.equal(bandOf.hidden, true, 'what the band is of is asked only while there is one');
    paint({ shown: 'band', count: 61, bandOf: 'range' });
    const why = strings.stageSpreadTooMany.replace('{n}', '60');
    assert.deepEqual(buttons.map(button => [button.getAttribute('aria-pressed'), button.getAttribute('aria-disabled'), button.title]), [['false', 'true', why], ['true', 'false', ''], ['false', 'true', why]]);
});

test('a gated base group\'s button says how many recordings and about how long', () => {
    const { dom_ } = page();
    paintBaseGate(dom_, strings, { gated: true, count: 40, ms: 125_000 });
    assert.equal(dom_.query<HTMLElement>('[data-stage-base-gate]').hidden, false);
    assert.equal(dom_.root.dataset.baseGate, '40');
    assert.equal(dom_.query('[data-action="stage-base-scan"]').textContent, strings.stageBaseScan.replace('{n}', '40').replace('{time}', strings.entryMinutes.replace('{n}', '3')));
    paintBaseGate(dom_, strings, { gated: false, count: 40, ms: 0 });
    assert.equal(dom_.query<HTMLElement>('[data-stage-base-gate]').hidden, true);
    assert.equal(dom_.root.dataset.baseGate, '');
});

test('the headline names no difference (the row holds the pointer\'s readout): the steps bypassed and the region; nothing while computing', () => {
    const frame = { strings, waiting: false, referencePath: null as string | null, comparePath: 'one.wav' as string | null, baseAlone: false, named };
    const text = stageModeHeadline(frame, ['HPF 20 Hz'], { start: 0.5, end: 1 });
    assert.equal(text, `${strings.stepBypassing.replace('{ops}', 'HPF 20 Hz')} · ${strings.stepRegion} 0.50–1.00 s`.replace(/^\s*(·\s*)?/, ''));
    assert.equal(stageModeHeadline(frame, [], null), '');
    assert.equal(stageModeHeadline({ ...frame, waiting: true }, ['x'], null), '');
    assert.equal(stageModeHeadline({ ...frame, comparePath: null }, [], null), strings.stageChooseRoles);
    // With the base alone on show the legend offers no other recording: the list does.
    assert.equal(stageModeHeadline({ ...frame, comparePath: null, baseAlone: true }, [], null), strings.stageChooseInList);
    assert.equal(stageModeHeadline({ ...frame, comparePath: null, baseAlone: true, referencePath: 'base.wav' }, [], null), strings.stageChooseInList);
    assert.equal(stageModeHeadline({ ...frame, referencePath: 'base.wav' }, [], null), strings.stageVsBase.replace('{file}', '0 · base.wav'));
    assert.equal(stageModeHeadline(frame, [], { start: 0.5, end: 1 }), `${strings.stepRegion} 0.50–1.00 s`);
    assert.equal(stageModeHeadline(frame, ['HPF 20 Hz'], null), strings.stepBypassing.replace('{ops}', 'HPF 20 Hz').trim());
});

test('the legend names the base (a group with how its curve is made), the compared recording, then the others; measured against the base slot\'s recording, the base has no entry', () => {
    const base = { title: 'Base · n=3', group: true, gated: false, count: 3, held: false, playable: (path: string) => ({ path }) };
    const items = overlayLegendItems({ comparePath: 'one.wav', referencePath: null, role, named, strings }, [track('two.wav')], base);
    assert.deepEqual(items.map(item => [item.label, item.color]), [['Base · n=3', ROLE_COLORS[0]], ['1 · one.wav', ROLE_COLORS[1]], ['· · two.wav', '#888']]);
    assert.match(items[0].trailingHtml ?? '', /data-action="stage-base-info"/u);
    assert.equal(items[1].active, true);
    // A base group not analysed says it has no line.
    assert.equal(overlayLegendItems({ comparePath: 'one.wav', referencePath: null, role, named, strings }, [], { ...base, gated: true })[0].label, `Base · n=3${strings.stageBaseNoLine}`);
    // Measured against the base slot's recording: the base is the reference, on no line and in no legend entry.
    assert.deepEqual(overlayLegendItems({ comparePath: 'one.wav', referencePath: 'base.wav', role, named, strings }, [], base).map(item => item.label), ['1 · one.wav']);
    // A base that is one recording (slot 0, not a group) is that recording's item: its role chip and ▶, as every other one (#538, #454).
    const single = overlayLegendItems({ comparePath: 'one.wav', referencePath: null, role, named, strings }, [], { ...base, group: false, recording: 'base.wav' });
    assert.deepEqual(single.map(item => [item.label, item.color, item.path]), [['0 · base.wav', ROLE_COLORS[0], 'base.wav'], ['1 · one.wav', ROLE_COLORS[1], 'one.wav']], 'Rule: every recording of the legend can be played and given a role (#538, #454). Fix: src/webview/runtime/compare/trackStagePainter.ts overlayLegendItems, base.recording');
    // As the screen passes it: the heading less its "Base · ", so what it left out and why stays, and "Base" is said once.
    const titled = overlayLegendItems({ comparePath: 'one.wav', referencePath: null, role, named, strings }, [], { ...base, group: false, recording: 'base.wav', recordingTitle: 'base.wav · 1 too large to keep' });
    assert.equal(titled[0].label, 'base.wav · 1 too large to keep');
    assert.equal(titled[0].path, 'base.wav');
    // Nothing compared: the recordings on screen alone.
    assert.deepEqual(overlayLegendItems({ comparePath: null, referencePath: null, role, named, strings }, [track('two.wav')], base).map(item => item.label), ['· · two.wav']);
});

test('the legend keeps the slots\' order whichever is compared now; the fourth has its own colour and no number (D11, R5)', () => {
    const base = { title: 'Base · n=3', group: true, gated: false, count: 3, held: false, playable: (path: string) => ({ path }) };
    const slots = ['', 'one.wav', 'two.wav', 'three.wav', 'four.wav'];
    const slot = (path: string): number | undefined => (slots.includes(path) ? slots.indexOf(path) : undefined);
    const items = overlayLegendItems({ comparePath: 'four.wav', referencePath: null, role: path => { const at = slot(path); return at !== undefined && at < 4 ? at : undefined; }, slot, comparedColour: '#2bb3a3', named, strings }, [track('none.wav'), track('three.wav'), track('one.wav'), track('two.wav')], base);
    const FIX = 'Rule: the legend is in the slots\' order, the one compared now marked where it stands. Fix: src/webview/runtime/compare/trackStagePainter.ts overlayLegendItems';
    assert.deepEqual(items.slice(1).map(item => [item.label, item.color]), [['1 · one.wav', ROLE_COLORS[1]], ['2 · two.wav', ROLE_COLORS[2]], ['3 · three.wav', ROLE_COLORS[3]], ['· · four.wav', '#2bb3a3'], ['· · none.wav', '#888']], FIX);
    assert.deepEqual(items.filter(item => item.active).map(item => item.label), ['· · four.wav'], FIX);
});

test('a recording with a time offset says so beside its name, a group how many of its have one; with none, the legend is as it was', () => {
    const base = { title: 'Base · n=3', group: true, gated: false, count: 3, held: false, playable: (path: string) => ({ path }) };
    const moved = (path: string, slot: number | undefined) => ({ ...named(path, slot), ...(path === 'one.wav' ? { offset: { text: '−0.100 s', hint: 'why' } } : {}) });
    const items = overlayLegendItems({ comparePath: 'one.wav', referencePath: null, role, named: moved, strings }, [track('two.wav')], { ...base, offset: { text: '2 with a time offset', hint: 'why' } });
    const html = legendHtml(items, strings);
    const shown = [...new JSDOM(html).window.document.querySelectorAll('.compare-legend-item')].map(item => item.querySelector('.compare-offset')?.textContent ?? null);
    assert.deepEqual(shown, ['2 with a time offset', '−0.100 s', null]);
    assert.match(html, /<\/span> <span class="compare-offset" title="why" data-hint="why">−0\.100 s<\/span>/u, 'after its name, with its hint');
    assert.doesNotMatch(legendHtml(overlayLegendItems({ comparePath: 'one.wav', referencePath: null, role, named, strings }, [], base), strings), /compare-offset/u);
    // Measured against the base slot's recording, which has no line of its own: the note over the plots says its offset.
    const frame = { strings, waiting: false, referencePath: 'one.wav', comparePath: 'two.wav', baseAlone: false, named: moved };
    assert.equal(stageModeHeadline(frame, [], null), strings.stageVsBase.replace('{file}', '0 · one.wav (−0.100 s)'));
    assert.deepEqual([-0.1, 0.05, 0.0125].map(offsetText), ['−0.100 s', '+0.050 s', '+0.012500 s']);
});

test('the legend is written only when it changed and no role chip is open, and keeps the focus on its ▶', () => {
    const { document, dom_ } = page();
    (globalThis as unknown as Record<string, unknown>)['CSS'] = { escape: (text: string) => text };
    const legend = dom_.query<HTMLElement>('[data-stage-legend]');
    const play = (playing: boolean): string => `<button data-action="compare-play" data-path="one.wav">${playing ? '■' : '▶'}</button>`;
    assert.equal(writeStageLegend(legend, play(false), '', document), play(false));
    legend.querySelector<HTMLElement>('button')?.focus();
    const before = legend.querySelector('button');
    assert.equal(writeStageLegend(legend, play(false), play(false), document), play(false));
    assert.equal(legend.querySelector('button'), before, 'the same legend is not written again');
    assert.equal(writeStageLegend(legend, play(true), play(false), document), play(true));
    assert.equal(document.activeElement?.textContent, '■', 'the new ▶ has the focus');
    legend.innerHTML = '<details class="role-chip" open></details>';
    assert.equal(writeStageLegend(legend, play(false), 'x', document), 'x');
    assert.ok(legend.querySelector('details[open]'));
});

test('with no figure to show, the comparison says why: no recording to compare says how to choose one, a trigger that found no event says to lower its level, any other step that it is not drawn', () => {
    const words = { stepNotDrawable: 'no {frame}', stageNoEvents: 'lower it', stepOpenCompare: 'choose one' };
    assert.equal(emptyStageText(words, { frame: 'ChannelFrameSegments', kind: 'line', events: [] }), 'lower it');
    assert.equal(emptyStageText(words, { frame: 'X', kind: 'none' }), 'no X');
    assert.equal(emptyStageText(words, null), 'choose one');
});

test('no recording computed: the reason in the app\'s words, the host\'s own where it has none, never a region by default', () => {
    for (const language of ['en', 'ja']) {
        const said = getStrings(language);
        const text = (why: string | undefined): string => nothingComputedText(said, why);
        assert.equal(text('region-end'), said.stageNothingComputedWhy.replace('{why}', said.stageRegionEnd));
        assert.equal(text('too-short'), said.stageNothingComputedWhy.replace('{why}', said.stageTooShort));
        assert.equal(text('region-outside'), said.stageNothingComputedWhy.replace('{why}', said.stageRegionOutside));
        assert.equal(text('no-memory'), said.stageNothingComputedWhy.replace('{why}', said.stageNoMemory));
        assert.equal(text('no-overlap'), said.stageNothingComputedWhy.replace('{why}', said.stageNoOverlap));
        assert.equal(text('unsettled'), said.stageNothingComputedWhy.replace('{why}', said.stageUnsettled.replace('{s}', '0.3')));
        assert.equal(text('order'), said.stepCannotShow.replace('{why}', said.stageOrder));
        assert.equal(text('Selected channels have different units'), said.stageNothingComputedWhy.replace('{why}', 'Selected channels have different units'));
        assert.equal(text(undefined), said.stageNothingComputed);
        for (const why of ['too-short', 'order', undefined]) assert.doesNotMatch(text(why), /region|区間/);
        // Beside others that are drawn, after its name in the legend: the same words, and nothing of the host's own.
        assert.equal(leftFailedText(said, 'too-short'), said.stageLeftFailedWhy.replace('{why}', said.stageTooShort));
        assert.equal(leftFailedText(said, 'Selected channels have different units'), said.stageLeftFailed);
    }
});
