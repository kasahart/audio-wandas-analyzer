import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { feedbackUrl, installHelpOverlay } from '../webview/runtime/common/helpOverlay';

const RULE = 'Rule: the help says near its top, in four lines at most, how to read a spectrogram. Fix: helpSpectrogram in src/shared/i18n/strings.ts and open() in src/webview/runtime/common/helpOverlay.ts.';

for (const [language, said] of [
    ['en', [/time runs across/i, /frequency goes up/i, /higher, the darker in a light theme and the brighter in a dark one/, /horizontal line is a steady tone/, /vertical stripe is a short sound/, /slanted line is a tone whose frequency changes/]],
    ['ja', [/横は時間/, /縦は周波数/, /高いほど、明るいテーマでは濃く、暗いテーマでは明るい/, /横に続く線は高さの変わらない音/, /縦の筋は多くの周波数にわたる短い音/, /斜めの線は高さが変わっていく音/]],
] as const) {
    test(`the help says how to read a spectrogram before its tables of keys, in four lines at most (${language}, #1151)`, () => {
        const { window } = new JSDOM('<!doctype html><body></body>');
        const strings = getStrings(language);
        const help = installHelpOverlay(window.document, window, strings, () => 'lanes');
        window.document.getElementById('help-open-btn')!.click();
        const part = window.document.querySelector('[data-screen-help-reading]');
        assert.ok(part, RULE);
        assert.equal(part.querySelector('h3')?.textContent, strings.helpSpectrogramTitle);
        const lines = Array.from(part.querySelectorAll('li'), line => line.textContent ?? '');
        assert.ok(lines.length >= 1 && lines.length <= 4, `${RULE} It has ${lines.length} lines.`);
        for (const words of said) assert.match(lines.join('\n'), words, RULE);
        const keys = window.document.querySelector('.screen-help-tables')!;
        assert.ok(part.compareDocumentPosition(keys) & window.Node.DOCUMENT_POSITION_FOLLOWING, RULE);
        help.dispose();
    });
}

test('the help has a link to a short public form: the version is filled in, and nothing of what is open (#1492)', () => {
    const { window } = new JSDOM('<!doctype html><title>secret.wav</title><body><footer><span id="app-version">v0.8.0</span></footer></body>');
    const strings = getStrings('en'), help = installHelpOverlay(window.document, window, strings, () => 'lanes', 'browser');
    window.document.getElementById('help-open-btn')!.click();
    const link = window.document.querySelector<HTMLAnchorElement>('[data-help-feedback]')!;
    assert.equal(link.textContent, strings.helpFeedback);
    assert.equal(link.target, '_blank');
    const url = new URL(link.href), rule = 'Rule: a report carries the version and nothing else; the person writes the rest. Fix: feedbackUrl in src/webview/runtime/common/helpOverlay.ts';
    assert.equal(url.href, feedbackUrl('v0.8.0', 'browser'));
    assert.deepEqual([url.origin + url.pathname, [...url.searchParams]], ['https://github.com/kasahart/audio-wandas-analyzer/issues/new', [['template', 'feedback.yml'], ['version', 'v0.8.0 browser']]], rule);
    const form = readFileSync(path.resolve(__dirname, '..', '..', '.github', 'ISSUE_TEMPLATE', url.searchParams.get('template')!), 'utf8');
    assert.match(form, /^ {4}id: version$/mu, 'Rule: the form has the field the link fills in. Fix: .github/ISSUE_TEMPLATE/feedback.yml');
    help.dispose();
});
