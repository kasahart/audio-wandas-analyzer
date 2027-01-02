import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { conclusionHtml, conclusionLineHtml, conclusionOf, createConclusionLine, nameCuts, type Compared } from '../webview/runtime/compare/conclusionLine';
import { getStrings } from '../shared/i18n/strings';

const en = getStrings('en'), ja = getStrings('ja');
const of: Compared = { compared: { name: 'fan-09', slot: 1 }, base: { name: 'fan-01', heard: true }, step: 'Average spectrum', region: null };
const words = (html: string): string => html.replace(/<[^>]*>/g, '');

test('the line says what is compared, and nothing of what was found (#1530)', () => {
    assert.equal(words(conclusionHtml(en, of)), 'fan-09 compared with fan-01');
    assert.equal(words(conclusionHtml(ja, of)), 'fan-01 と fan-09 の比較');
});

test('a recording\'s name is text, whatever is in it, and keeps its role\'s colour', () => {
    const html = conclusionHtml(en, { ...of, compared: { name: '<i>{base}</i>', slot: 2 } });
    assert.match(html, /^<b class="stage-conclusion-name" data-slot="2" title="&lt;i&gt;\{base\}&lt;\/i&gt;"><span class="stage-conclusion-tail">&lt;i&gt;\{base\}&lt;\/i&gt;<\/span><\/b> compared with /);
});

test('a long name is cut in its middle: the end that tells it from the other recordings stays in sight', () => {
    const html = conclusionHtml(en, { ...of, compared: { name: 'anomaly_id_00_00000007.wav', slot: 1 }, base: { name: 'normal_id_00_00000012.wav', heard: true } });
    assert.match(html, /<span class="stage-conclusion-head">anomaly_id_00_<\/span><span class="stage-conclusion-tail"><span class="stage-conclusion-lead"><bdi dir="ltr">000000<\/bdi><\/span><span class="stage-conclusion-differs">07\.wav<\/span><\/span>/);
    assert.match(html, /<span class="stage-conclusion-head">normal_id_00_<\/span><span class="stage-conclusion-tail"><span class="stage-conclusion-lead"><bdi dir="ltr">000000<\/bdi><\/span><span class="stage-conclusion-differs">12\.wav<\/span><\/span>/);
    assert.equal(words(html), 'anomaly_id_00_00000007.wav compared with normal_id_00_00000012.wav', 'the whole name is in the line');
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

test('of what: the step, the region, and that a recording gain is in the difference of levels not calibrated (#1404)', () => {
    assert.equal(conclusionOf(en, false, of), 'Not calibrated: a different recording gain shows as a difference too. Average spectrum');
    assert.equal(conclusionOf(ja, true, { ...of, region: '区間 1–2 s' }), '「Average spectrum」 · 区間 1–2 s');
    assert.equal(conclusionOf(en, false, { ...of, step: '' }), 'Not calibrated: a different recording gain shows as a difference too.', 'while a step is held: the picture is of the chain without it');
});

test('the line\'s words stay while a picture is on its way, and the ▶ through the band come only once the largest Δ was asked for (#1512, #1530)', () => {
    const line = new JSDOM(conclusionLineHtml(en, '')).window.document.querySelector<HTMLElement>('.stage-conclusion')!;
    const view = createConclusionLine(line, en), part = (name: string): HTMLElement => line.querySelector<HTMLElement>(name)!;
    const read = part('[data-action="stage-delta-read"]'), plays = ['[data-stage-conclusion-listen]', '[data-action="stage-delta-listen"]', '[data-action="stage-delta-listen-base"]'].map(part);
    const note = (): string => part('.stage-conclusion-note').textContent.trim(), known = { waiting: false, point: { drawn: true } as { drawn: boolean } | null, text: 'Largest Δ', peak: { calibrated: false } as { calibrated: boolean } | null, asked: false, bandText: '2.5 kHz–3.5 kHz' };
    const rule = 'Rule: the figures under the first line do not jump, and it names no place of its own accord (docs/design-spec.md D03, docs/display-rules.md R7). Fix: paint in src/webview/runtime/compare/conclusionLine.ts';
    view.of(of);
    view.paint({ ...known, waiting: true, peak: null, point: null, text: '' }, null);
    assert.deepEqual([read.getAttribute('aria-disabled'), note()], ['true', 'Average spectrum'], `nothing to read yet. ${rule}`);
    view.paint(known, null);
    const said = note();
    assert.match(said, /^Not calibrated: .* Average spectrum$/u, rule);
    assert.deepEqual([read.getAttribute('aria-disabled'), ...plays.map(play => play.hidden)], ['false', true, true, true], rule);
    view.paint({ ...known, waiting: true, peak: null, point: null, text: '' }, null);
    assert.equal(note(), said, rule);
    view.paint({ ...known, asked: true }, 'base');
    assert.deepEqual(plays.map(play => [play.hidden, play.textContent]), [[false, 'Listen to 2.5 kHz–3.5 kHz'], [false, '▶ Compare 1'], [false, '■ Base']], rule);
    assert.match(note(), /^Not calibrated: .* Largest Δ$/u, `in the room of the step. ${rule}`);
    assert.equal(view.words().of, said, `an export does not have it. ${rule}`);
    const show = part('[data-action="stage-delta-show"]');
    assert.equal(show.hidden, true, rule);
    view.paint({ ...known, point: { drawn: false }, asked: true }, null);
    assert.deepEqual([show.hidden, /Largest Δ · off this axis Show it$/u.test(note())], [false, true], 'Rule: a point the axis drawn does not reach is said to be outside it, with a way to show it (docs/display-rules/R18.md). Fix: paint in src/webview/runtime/compare/conclusionLine.ts.');
    view.of({ ...of, base: { name: 'the median', heard: false } });
    view.paint({ ...known, asked: true }, null);
    assert.equal(plays[2].hidden, true, 'a base with no sound of its own');
    view.paint({ ...known, peak: null, point: null, text: '— (no Δ)' }, null);
    assert.equal(note(), 'Average spectrum — (no Δ)', `why there is nothing to read. ${rule}`);
});
