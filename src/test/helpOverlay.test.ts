import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { installHelpOverlay } from '../webview/runtime/common/helpOverlay';

const RULE = 'Rule: the help says near its top, in four lines at most, how to read a spectrogram. Fix: helpSpectrogram in src/shared/i18n/strings.ts and open() in src/webview/runtime/common/helpOverlay.ts.';

for (const [language, said] of [
    ['en', [/time runs across/i, /frequency goes up/i, /louder, the darker in a light theme and the brighter in a dark one/, /horizontal line is a steady tone/, /vertical stripe is a knock/, /slanted line is a sound that follows the speed/]],
    ['ja', [/横は時間/, /縦は周波数/, /大きいほど、明るいテーマでは濃く、暗いテーマでは明るい/, /横に続く線は鳴り続ける音/, /縦の筋は打音/, /斜めの線は回転数や速度につれて変わる音/]],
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
