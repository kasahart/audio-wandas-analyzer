import test from 'node:test';
import assert from 'node:assert/strict';
import { conclusionHtml, conclusionOf, type Compared } from '../webview/runtime/compare/conclusionLine';
import { getStrings } from '../shared/i18n/strings';

const en = getStrings('en'), ja = getStrings('ja');
const of: Compared = { compared: { name: 'fan-09', slot: 1 }, base: { name: 'fan-01', heard: true }, step: 'Average spectrum', region: null };
const peak = { at: '3.5 kHz', amount: '25.8 dB', above: true, gain: false, calibrated: false };
const words = (html: string): string => html.replace(/<[^>]*>/g, '');

test('the sentence says which recording is louder, by how much and where, with the Figure\'s own words (#1118)', () => {
    assert.equal(words(conclusionHtml(en, peak, of)), 'fan-09 is 25.8 dB louder than fan-01 at 3.5 kHz');
    assert.equal(words(conclusionHtml(ja, peak, of)), 'fan-09 は fan-01 より、3.5 kHz で 25.8 dB 高い');
    assert.equal(words(conclusionHtml(en, { ...peak, above: false }, of)), 'fan-09 is 25.8 dB quieter than fan-01 at 3.5 kHz');
    assert.equal(words(conclusionHtml(en, { ...peak, gain: true }, of)), 'fan-09 is 25.8 dB higher than fan-01 at 3.5 kHz', 'a gain is no loudness');
    assert.equal(conclusionHtml(en, null, of), '', 'no largest Δ of levels over frequency: no sentence');
});

test('a recording\'s name is text, whatever is in it, and keeps its role\'s colour', () => {
    const html = conclusionHtml(en, peak, { ...of, compared: { name: '<i>{base}</i>', slot: 2 } });
    assert.match(html, /^<b class="stage-conclusion-name" data-slot="2" data-role="Compare 2" title="&lt;i&gt;\{base\}&lt;\/i&gt;"><span class="stage-conclusion-tail">&lt;i&gt;\{base\}&lt;\/i&gt;<\/span><\/b> is /);
});

test('a long name is cut in its middle: the end that tells it from the other recordings stays in sight', () => {
    const html = conclusionHtml(en, peak, { ...of, compared: { name: 'anomaly_id_00_00000007.wav', slot: 1 }, base: { name: 'normal_id_00_00000012.wav', heard: true } });
    assert.match(html, /<span class="stage-conclusion-head">anomaly_id_00_<\/span><span class="stage-conclusion-tail">00000007\.wav<\/span>/);
    assert.match(html, /<span class="stage-conclusion-head">normal_id_00_<\/span><span class="stage-conclusion-tail">00000012\.wav<\/span>/);
    assert.equal(words(html), 'anomaly_id_00_00000007.wav is 25.8 dB louder than normal_id_00_00000012.wav at 3.5 kHz', 'the whole name is in the sentence');
    const alike = conclusionHtml(en, peak, { ...of, compared: { name: 'anomaly_id_00_00000007.wav', slot: 1 }, base: { name: 'normal_id_00_00000007.wav', heard: true } });
    assert.match(alike, /head">anomaly_id_00_<.*head">normal_id_00_</, 'names that differ at their start keep it, never cut inside the word that differs');
    const dated = conclusionHtml(en, peak, { ...of, compared: { name: 'fan_1500rpm_20260901_080000.wav', slot: 1 }, base: { name: 'fan_1500rpm_20260902_080000.wav', heard: true } });
    assert.match(dated, /tail">20260901_080000\.wav<.*tail">20260902_080000\.wav</, 'names told apart by their date keep it');
});

test('what the sentence is of: the step, the region, and that nothing absolute can be said of recordings not calibrated', () => {
    assert.equal(conclusionOf(en, peak, of), 'Not calibrated: no absolute levels. Where the two differ most in: Average spectrum.');
    assert.equal(conclusionOf(ja, { ...peak, calibrated: true }, { ...of, region: '区間 1–2 s' }), '「Average spectrum」どうしの差がいちばん大きい所 · 区間 1–2 s。');
    assert.equal(conclusionOf(en, peak, { ...of, step: '' }), 'Not calibrated: no absolute levels.', 'while a step is held: the picture is of the chain without it');
});
