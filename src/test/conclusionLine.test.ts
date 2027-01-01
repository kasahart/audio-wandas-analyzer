import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { conclusionAlso, conclusionHtml, conclusionLineHtml, conclusionOf, createConclusionLine, nameCuts, type Compared } from '../webview/runtime/compare/conclusionLine';
import { getStrings } from '../shared/i18n/strings';

const en = getStrings('en'), ja = getStrings('ja');
const of: Compared = { compared: { name: 'fan-09', slot: 1 }, base: { name: 'fan-01', heard: true }, step: 'Average spectrum', region: null };
const peak = { at: '3.5 kHz', amount: '25.8 dB', value: 25.8, above: true, range: '20 Hz–8 kHz', calibrated: false };
const words = (html: string): string => html.replace(/<[^>]*>/g, '');

test('the sentence says the point of largest difference, which recording is higher there and by how much, with the Figure\'s own words (#1118, #1404)', () => {
    assert.equal(words(conclusionHtml(en, peak, of)), 'Largest Δ at 3.5 kHz: fan-09 is 25.8 dB higher than fan-01');
    assert.equal(words(conclusionHtml(ja, peak, of)), '最大の差 3.5 kHz：fan-09 が fan-01 より 25.8 dB 高い');
    assert.equal(words(conclusionHtml(en, { ...peak, above: false }, of)), 'Largest Δ at 3.5 kHz: fan-09 is 25.8 dB lower than fan-01');
    assert.equal(conclusionHtml(en, null, of), '', 'no largest Δ of levels over frequency: no sentence');
});

test('a recording\'s name is text, whatever is in it, and keeps its role\'s colour', () => {
    const html = conclusionHtml(en, peak, { ...of, compared: { name: '<i>{base}</i>', slot: 2 } });
    assert.match(html, /: <b class="stage-conclusion-name" data-slot="2" data-role="Compare 2" title="&lt;i&gt;\{base\}&lt;\/i&gt;"><span class="stage-conclusion-tail">&lt;i&gt;\{base\}&lt;\/i&gt;<\/span><\/b> is /);
});

test('a long name is cut in its middle: the end that tells it from the other recordings stays in sight', () => {
    const html = conclusionHtml(en, peak, { ...of, compared: { name: 'anomaly_id_00_00000007.wav', slot: 1 }, base: { name: 'normal_id_00_00000012.wav', heard: true } });
    assert.match(html, /<span class="stage-conclusion-head">anomaly_id_00_<\/span><span class="stage-conclusion-tail"><span class="stage-conclusion-lead"><bdi dir="ltr">000000<\/bdi><\/span><span class="stage-conclusion-differs">07\.wav<\/span><\/span>/);
    assert.match(html, /<span class="stage-conclusion-head">normal_id_00_<\/span><span class="stage-conclusion-tail"><span class="stage-conclusion-lead"><bdi dir="ltr">000000<\/bdi><\/span><span class="stage-conclusion-differs">12\.wav<\/span><\/span>/);
    assert.equal(words(html), 'Largest Δ at 3.5 kHz: anomaly_id_00_00000007.wav is 25.8 dB higher than normal_id_00_00000012.wav', 'the whole name is in the sentence');
});

test('a long name is cut so that the first character that differs from the other name is the last to go (#1457)', () => {
    const cut = (name: string, other: string): string => { const { kept, differs } = nameCuts(name, other); return `${name.slice(0, kept)}|${name.slice(kept, differs)}|${name.slice(differs)}`; };
    const rule = 'Rule: the first line keeps the part in which two names differ (docs/design-spec.md, D03). Fix: nameCuts in src/webview/runtime/compare/conclusionLine.ts';
    for (const [name, other, expected] of [
        // The ends are the same: the word of the first difference, wherever it stands.
        ['anomaly_id_00_00000000.wav', 'normal_id_00_00000000.wav', '||anomaly_id_00_00000000.wav'],
        ['line1_fan_anomaly_run_00000000.wav', 'line1_fan_normal_run_00000000.wav', 'line1_fan_||anomaly_run_00000000.wav'],
        ['fan_1500rpm_20260901_080000.wav', 'fan_3000rpm_20260901_080000.wav', 'fan_||1500rpm_20260901_080000.wav'],
        ['fan_new_00000000.wav', 'fan_00000000.wav', 'fan_||new_00000000.wav'],
        // The ends differ: they stay, and in them the difference longest.
        ['fan_1500rpm_20260901_080000.wav', 'fan_1500rpm_20260902_080000.wav', 'fan_1500rpm_|2026090|1_080000.wav'],
        ['line-A / fan-01.wav', 'line-A / fan-12.wav', '|line-A / fan-|01.wav'],
        ['line-A / fan-01.wav', 'line-B / fan-01.wav', '|line-|A / fan-01.wav'],
        ['machine_fan_run_9_a.wav', 'machine_fan_run_10_a.wav', 'machine_fan_r|un_|9_a.wav'],
        ['machine_fan_run_10_a.wav', 'machine_fan_run_9_a.wav', 'machine_fan_ru|n_|10_a.wav'],
        // A name too short for a head is not cut at its end either.
        ['fan-01.wav', 'fan-12.wav', '|fan-|01.wav'],
        // One character before the difference stays: an ellipsis is no shorter.
        ['a1.wav', 'a2.wav', '||a1.wav'],
        ['fan.wav', 'fan.wav', '||fan.wav'],
    ]) assert.equal(cut(name, other), expected, rule);
    // The other name is cut at the same difference, so what is seen of the two is never the same.
    for (const [one, two] of [['anomaly_00000000.wav', 'normal_00000000.wav'], ['rec_0009_x.wav', 'rec_0010_x.wav'], ['a_0001.wav', 'a_0001_copy.wav']]) {
        assert.notEqual(one.slice(nameCuts(one, two).differs)[0], two.slice(nameCuts(two, one).differs)[0], `${rule}: ${one}, ${two}`);
    }
});

test('what the sentence is of: the step, the region, the range it was looked for in, and that a recording gain is in the difference of recordings not calibrated (#1404)', () => {
    assert.equal(conclusionOf(en, peak, of), 'Not calibrated: a different recording gain shows as a difference too. One point of: Average spectrum, within the 20 Hz–8 kHz shown.');
    assert.equal(conclusionOf(ja, { ...peak, calibrated: true }, { ...of, region: '区間 1–2 s' }), '「Average spectrum」 · 区間 1–2 s · 表示中の 20 Hz–8 kHz の中の 1 点。');
    assert.equal(conclusionOf(en, peak, { ...of, step: '' }), 'Not calibrated: a different recording gain shows as a difference too.', 'while a step is held: the picture is of the chain without it');
});

test('the line under the sentence keeps its height while it waits for a picture, and none from while it was out of sight (#1512)', () => {
    const line = new JSDOM(conclusionLineHtml(en, '')).window.document.querySelector<HTMLElement>('.stage-conclusion')!, note = line.querySelector<HTMLElement>('.stage-conclusion-note')!;
    // (As a browser has it: nothing hidden has a height.)
    note.getBoundingClientRect = () => ({ height: line.hidden ? 0 : 36 }) as DOMRect;
    const view = createConclusionLine(line, en), kept = (): string => note.style.minHeight;
    const paint = (now: typeof peak | null): string => { view.paint({ peak: now, others: null, waiting: !now }, null, false); return kept(); };
    const rule = 'Rule: the figures under the conclusion do not jump (docs/design-spec.md, D03). Fix: paint in src/webview/runtime/compare/conclusionLine.ts';
    view.of(of);
    assert.equal(paint(peak), '', rule);
    assert.equal(paint(null), '36px', rule);
    assert.equal(paint(null), '36px', rule);
    assert.equal(paint(peak), '', rule);
    view.of(null);
    assert.equal(paint(null), '', `${rule}: out of sight`);
    view.of(of);
    assert.equal(paint(null), '', `${rule}: back, its picture on its way`);
});

test('where else the two differ stands under the sentence, each place a button; with none named nothing is said of the rest, and its line stays while a picture is on its way (#1518)', () => {
    const rule = 'Rule: the first line says where else the recordings differ, and never that they are alike elsewhere (docs/display-rules/R01.md). Fix: conclusionAlso and paint in src/webview/runtime/compare/conclusionLine.ts';
    const named = [{ at: '500 Hz', amount: '7.7 dB', above: false, x: 500, value: -7.7, near: [350, 707] as [number, number] }, { at: '1.2 kHz', amount: '4.0 dB', above: true, x: 1200, value: 4, near: [1000, 1400] as [number, number] }];
    const said = (strings: typeof en, more: number, count = 2): string => conclusionAlso(strings, { named: named.slice(0, count), more }).map(piece => piece.text).join('');
    assert.equal(said(en, 0, 1), 'Also different: 500 Hz (7.7 dB lower)', rule);
    assert.equal(said(en, 3), 'Also different: 500 Hz (7.7 dB lower), 1.2 kHz (4.0 dB higher), and 3 more', rule);
    assert.equal(said(ja, 3), 'ほかにも違う所：500 Hz（7.7 dB 低い）、1.2 kHz（4.0 dB 高い）、ほか 3 か所', rule);
    assert.deepEqual([conclusionAlso(en, { named: [], more: 0 }), conclusionAlso(en, null)], [[], []], rule);

    const line = new JSDOM(conclusionLineHtml(en, '')).window.document.querySelector<HTMLElement>('.stage-conclusion')!, also = line.querySelector<HTMLElement>('[data-stage-conclusion-also]')!;
    const view = createConclusionLine(line, en);
    view.of(of);
    view.paint({ peak, others: { named, more: 0 }, waiting: false }, null, true);
    assert.deepEqual([...also.querySelectorAll<HTMLElement>('[data-action="stage-conclusion-near"]')].map(button => button.dataset.near), ['350 707', '1000 1400'], rule);
    assert.equal(also.textContent, said(en, 0), rule);
    view.paint({ peak: null, others: null, waiting: true }, null, false);
    assert.deepEqual([also.textContent, also.hidden], ['', false], `${rule}: a picture on its way`);
    view.paint({ peak, others: { named: [], more: 0 }, waiting: false }, null, true);
    assert.deepEqual([also.textContent, also.hidden], ['', false], `${rule}: none named`);
    view.paint({ peak, others: null, waiting: false }, null, true);
    assert.equal(also.hidden, true, `${rule}: a result it cannot be told of has no empty line`);
});
