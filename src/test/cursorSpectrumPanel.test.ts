import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import type { CursorAnswers, TrackId } from '../webview/runtime/common/types';
import { createCursorSpectrumPanel, type CursorSpectrumPanelDeps } from '../webview/runtime/tracks/cursorSpectrumPanel';
import type { TrackRecord } from '../webview/runtime/tracks/trackStore';

const strings = getStrings('en');
type FigureDeps = Parameters<CursorSpectrumPanelDeps['figure']>[0];

/** The panel over two recordings of 4 s, its Figure a stand-in that says what it was shown; the answers are set by hand. */
function mount() {
    const { document } = new JSDOM(`<!doctype html><body><span id="spectrum-cursor-time"></span>
        <span id="spectrum-harmonics" hidden><span class="spectrum-harmonics-text"></span></span><button data-action="peak-marks"></button>
        <button id="spectrum-hold" data-action="spectrum-hold"></button><span id="spectrum-held" hidden><span class="spectrum-held-swatch"></span><span class="spectrum-held-text"></span><button></button></span>
        <div id="spectrum-axis-legend"></div><div id="spectrum-overlay-plot"></div><div id="spectrum-overlay-empty"></div></body>`).window;
    const page = { lineHidden: false, cursor: 0.25, holding: false, asked: 0, hidden: false, kept: [] as boolean[], shown: [] as unknown[], mapped: false, waiting: false, band: null as null | { low: number; high: number }, deps: undefined as FigureDeps | undefined,
        chosen: 0, said: [] as string[], heldAt: null as null | { record: TrackRecord; norm: number } };
    const records = ['a', 'b'].map((name, index) => ({
        id: name as unknown as TrackId, protocolIndex: index, runtime: { offsetSeconds: 0, hidden: false }, result: { fileName: `${name}.wav`, durationSeconds: 4, channels: [{}] },
    }) as unknown as TrackRecord);
    const held = new Map<TrackRecord, CursorAnswers>();
    const answer = (record: TrackRecord): void => { held.set(record, { settingsSignature: 's', cursorNorm: page.cursor, channels: [{ channelIndex: 0, level: { unit: 'Pa', ref: 1, label: 'dB' }, key: `${String(record.id)}@${page.cursor}` }], windowStartNorm: 0, windowEndNorm: 0, window: 'hann' }); };
    const lane = { id: 'l', frame: { left: 0, top: 0, width: 100, height: 100 }, range: { x: [0, 1000], y: [0, 1] }, part: { x: { start: 0.25, end: 0.5 }, y: { start: 0, end: 1 } },
        lines: [{ id: 'a:0' }], guides: [{ line: 'a:0', at: 100, upPx: 50 }, { line: 'a:0', at: 300, upPx: 50 }] };
    const panel = createCursorSpectrumPanel({
        document, strings,
        figure: deps => { page.deps = deps; return { shown: () => page.shown.length > 0, show: (spec: unknown) => { page.shown.push(spec); }, hide: () => undefined, inspect: () => ({ lanes: [lane], mapped: page.mapped, waiting: page.waiting }) } as unknown as ReturnType<CursorSpectrumPanelDeps['figure']>; },
        trackStore: { get: id => records.find(record => record.id === id), require: id => records.find(record => record.id === id)!, get displayOrder() { return records.map(record => record.id); }, globalSpan: () => ({ startSec: 0, endSec: 4, spanSec: 4 }) },
        answers: { cursor: () => page.cursor, localNorm: (_, norm) => norm, ask: () => undefined, heldAt: (record, norm) => (held.get(record)?.cursorNorm === norm ? held.get(record)! : null), onTheWay: () => true, holding: () => { page.asked += 1; return page.holding; },
            windowBand: () => ({ startNorm: 0.25, endNorm: 0.255, window: 'hann' }), forget: () => undefined },
        held: {
            ask: () => undefined, forget: () => undefined, any: () => page.heldAt !== null, clear: () => { page.heldAt = null; },
            line: () => page.lineHidden ? null : page.heldAt && { record: page.heldAt.record, seconds: page.heldAt.norm * 4, answer: held.get(page.heldAt.record) ?? null },
            hold: (record, norm) => { page.heldAt = { record, norm }; return true; },
            would: (record, norm) => (page.heldAt?.record === record && page.heldAt.norm === norm ? 'held' : 'hold'),
        },
        chosen: () => records[page.chosen] ?? null, titleOf: record => record.result.fileName ?? '', say: text => { page.said.push(text); }, drawLanes: () => undefined,
        playing: () => false, hidden: () => page.hidden, listenBand: () => page.band, banded: () => () => undefined, fitHeight: () => undefined,
        nameOf: (record, channel) => `${record.result.fileName} / ch${channel + 1}`, colourOf: record => (record.protocolIndex ? 'red' : 'blue'),
        settingsRange: () => ({}), ranged: () => undefined, read: () => undefined, drawn: () => undefined, peakMarks: true, keepPeakMarks: on => { page.kept.push(on); },
    });
    const text = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
    return { document, panel, page, records, answer, text };
}

test('the picture is of one time: while a recording\'s line is to come the last one stays, with its own time and legend', () => {
    const { panel, page, records, answer, text } = mount();
    records.forEach(answer);
    panel.draw();
    panel.writeCursorTime();
    assert.equal(text('#spectrum-axis-legend'), 'a.wav / ch1b.wav / ch1');
    assert.match(text('#spectrum-cursor-time'), /^@ 0:01\.00/);
    page.cursor = 0.5; page.holding = true;
    answer(records[0]);
    panel.draw();
    panel.writeCursorTime();
    assert.equal(page.shown.length, 1);
    assert.match(text('#spectrum-cursor-time'), /^@ 0:01\.00/, 'the kept picture\'s time');
    answer(records[1]);
    page.mapped = true;
    panel.draw();
    panel.writeCursorTime();
    assert.equal(page.shown.length, 2);
    assert.match(text('#spectrum-cursor-time'), /^@ 0:01\.00/, 'asked for, not on show yet');
    page.deps!.drawn!();
    assert.match(text('#spectrum-cursor-time'), /^@ 0:02\.00/);
});

test('the cursor going on does not ask for a picture over the one on its way: it is shown, then the newest time is asked for; another change is asked for at once (#1498)', () => {
    const { panel, page, records, answer, text } = mount();
    const rule = 'Rule: while only the cursor goes on, the picture on its way is waited for (docs/display-rules/R03.md). Fix: draw in cursorSpectrumPanel.ts.';
    const keys = (): string[] => (page.shown.at(-1) as { keys: Array<{ key: string }> }).keys.map(key => key.key);
    const at = (cursor: number): void => { page.cursor = cursor; records.forEach(answer); panel.draw(); panel.writeCursorTime(); };
    at(0.25);
    page.mapped = true; page.waiting = true;
    at(0.5);
    // A machine that draws slower than the cursor steps.
    page.deps!.drawn!();
    page.shown.length = 1;
    for (const cursor of [0.55, 0.6, 0.75]) at(cursor);
    assert.equal(page.shown.length, 1, rule);
    page.band = { low: 100, high: 200 };
    panel.draw();
    assert.equal(page.shown.length, 2, 'another change does not wait');
    at(0.8);
    at(0.85);
    assert.equal(page.shown.length, 2, rule);
    page.waiting = false;
    page.deps!.drawn!();
    assert.equal(page.shown.length, 3, 'the next is asked for as the picture arrives');
    assert.ok(keys().includes('a@0.85'), 'of the newest time');
    assert.match(text('#spectrum-cursor-time'), /^@ 0:03\.00/, 'the header names the time of the picture that arrived');
    page.deps!.drawn!();
    assert.equal(page.shown.length, 3, 'nothing is owed: nothing is asked for');
});

test('the header says the window the lines are of, with a true minus and its length', () => {
    const { panel, page, text } = mount();
    page.hidden = true;
    panel.writeCursorTime();
    assert.equal(text('#spectrum-cursor-time'), `@ 0:01.00  ${strings.spectrumAnalysisWindow} hann 1.000–1.020 s (20.0 ms)`);
});

test('the header asks whether answers are held back with the last track closed too, so that a hold and its timer end there', () => {
    const { panel, page, records, text } = mount();
    records.length = 0;
    panel.writeCursorTime();
    assert.equal(page.asked, 1);
    assert.doesNotMatch(text('#spectrum-cursor-time'), /hann/);
});

test('harmonic lines start from the peak beside a click, are named in the header, and go with ✕ or with the peak marks', () => {
    const { document, panel, page, records, answer, text } = mount();
    records.forEach(answer);
    panel.draw();
    const note = document.getElementById('spectrum-harmonics')!;
    assert.equal(panel.harmonicsNear('a', 295, 0.5), 'waiting', 'the picture is of another cursor');
    assert.equal(panel.harmonicsNear('a', 200, 0.25), 'none', 'no peak beside it');
    assert.equal(panel.harmonicsNear('a', 295, 0.25), 'drawn');
    assert.equal(note.hidden, false);
    assert.match(text('.spectrum-harmonics-text'), /300 Hz/);
    panel.clearHarmonics();
    assert.equal(note.hidden, true);
    panel.togglePeakMarks();
    assert.deepEqual([page.kept, panel.peaksMarked(), document.querySelector('[data-action="peak-marks"]')?.getAttribute('aria-pressed')], [[false], false, 'false']);
    assert.equal(panel.harmonicsNear('a', 295, 0.25), 'none');
});

test('the part of the axes on show is told as the picture has it, whole before there is one', () => {
    const { panel, records, answer } = mount();
    assert.deepEqual(panel.zoomParts(), { specFreqStart: 0, specFreqEnd: 1, specDbMin: null, specDbMax: null });
    records.forEach(answer);
    panel.draw();
    assert.deepEqual(panel.zoomParts(), { specFreqStart: 0.25, specFreqEnd: 0.5, specDbMin: null, specDbMax: null });
});

test('the hold button names the chosen recording, holds its line at the time shown and says so; at that time again it cannot be pressed', () => {
    const { document, panel, page, records, answer, text } = mount();
    records.forEach(answer);
    panel.draw();
    const button = document.getElementById('spectrum-hold')!, entry = document.getElementById('spectrum-held')!;
    assert.deepEqual([button.textContent, button.getAttribute('aria-disabled'), entry.hidden], ['Hold a.wav at this time', null, true]);
    page.chosen = 1;
    panel.writeHeld();
    assert.equal(button.textContent, 'Hold b.wav at this time');
    panel.holdLine();
    assert.deepEqual([entry.hidden, text('.spectrum-held-text'), button.textContent, button.getAttribute('aria-disabled')], [false, 'Held: b.wav 0:01.00', 'Hold b.wav at this time instead', 'true']);
    assert.match(page.said[0], /^Held the line of b\.wav at 0:01\.00/);
    const spec = page.shown.at(-1) as { lanes: Array<{ lines: Array<{ id: string }> }> };
    assert.deepEqual(spec.lanes[0].lines.map(line => line.id), ['held:b:0', 'a:0', 'b:0']);
    assert.equal(text('#spectrum-axis-legend'), 'a.wav / ch1b.wav / ch1', 'the legend is of the cursor\'s lines');
    panel.holdLine();
    assert.equal(page.said[1], strings.hintHoldSame, 'pressed all the same, it says why nothing is done');
});

test('the held line\'s ✕ takes it off and gives the keyboard back to the hold button', () => {
    const { document, panel, page, records, answer } = mount();
    records.forEach(answer);
    panel.draw();
    panel.holdLine();
    document.querySelector<HTMLElement>('#spectrum-held button')!.focus();
    panel.releaseLine();
    assert.deepEqual([page.heldAt, document.getElementById('spectrum-held')!.hidden, document.activeElement?.id, page.said.at(-1)], [null, true, 'spectrum-hold', strings.heldOff]);
});

test('the hold button is of the picture on show: while the next one is on its way it says what a press does now, and with no held line on show it holds one', () => {
    const { document, panel, page, records, answer } = mount();
    const button = document.getElementById('spectrum-hold')!, off = (): boolean => button.getAttribute('aria-disabled') === 'true';
    records.forEach(answer);
    panel.draw();
    panel.holdLine();
    assert.equal(off(), true);
    // The cursor goes on; the picture held at stays until every line of the new time is in, then until it is drawn.
    page.cursor = 0.5; page.holding = true;
    panel.draw();
    assert.equal(off(), true, 'Rule: the button is of the time on show, which a press holds. Fix: draw in cursorSpectrumPanel.ts writes it after shownCursor.keep()');
    records.forEach(answer);
    page.mapped = true;
    panel.draw();
    assert.equal(off(), true);
    page.mapped = false;
    page.deps!.drawn!();
    assert.equal(off(), false);
    // The held line's track is hidden: nothing on screen says that a line is held, nor does the button.
    page.lineHidden = true;
    panel.writeHeld();
    assert.deepEqual([button.textContent, document.getElementById('spectrum-held')!.hidden], ['Hold a.wav at this time', true]);
});
