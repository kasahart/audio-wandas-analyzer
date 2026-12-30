import test from 'node:test';
import assert from 'node:assert/strict';
import { conclusionHtml, conclusionOf, type Compared } from '../webview/runtime/compare/conclusionLine';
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
    assert.match(html, /<span class="stage-conclusion-head">anomaly_id_00_<\/span><span class="stage-conclusion-tail">00000007\.wav<\/span>/);
    assert.match(html, /<span class="stage-conclusion-head">normal_id_00_<\/span><span class="stage-conclusion-tail">00000012\.wav<\/span>/);
    assert.equal(words(html), 'Largest Δ at 3.5 kHz: anomaly_id_00_00000007.wav is 25.8 dB higher than normal_id_00_00000012.wav', 'the whole name is in the sentence');
    const alike = conclusionHtml(en, peak, { ...of, compared: { name: 'anomaly_id_00_00000007.wav', slot: 1 }, base: { name: 'normal_id_00_00000007.wav', heard: true } });
    assert.match(alike, /head">anomaly_id_00_<.*head">normal_id_00_</, 'names that differ at their start keep it, never cut inside the word that differs');
    const dated = conclusionHtml(en, peak, { ...of, compared: { name: 'fan_1500rpm_20260901_080000.wav', slot: 1 }, base: { name: 'fan_1500rpm_20260902_080000.wav', heard: true } });
    assert.match(dated, /tail">20260901_080000\.wav<.*tail">20260902_080000\.wav</, 'names told apart by their date keep it');
});

test('what the sentence is of: the step, the region, the range it was looked for in, and that a recording gain is in the difference of recordings not calibrated (#1404)', () => {
    assert.equal(conclusionOf(en, peak, of), 'Not calibrated: a different recording gain shows as a difference too. One point of: Average spectrum, within the 20 Hz–8 kHz shown.');
    assert.equal(conclusionOf(ja, { ...peak, calibrated: true }, { ...of, region: '区間 1–2 s' }), '「Average spectrum」 · 区間 1–2 s · 表示中の 20 Hz–8 kHz の中の 1 点。');
    assert.equal(conclusionOf(en, peak, { ...of, step: '' }), 'Not calibrated: a different recording gain shows as a difference too.', 'while a step is held: the picture is of the chain without it');
});
