import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import type { HeardBand } from '../webview/runtime/playback/bandAudio';
import { bandLacks, createBandMissed } from '../webview/runtime/playback/bandMissed';

const RULE = 'Rule: a press at a frequency the sound lacks says so at the readout, and no other press does (docs/display-rules.md R1). Fix: src/webview/runtime/playback/bandMissed.ts';
const BAND: HeardBand = { low: 3000, high: 9000 };

test('the band alone lacks what is outside it, all but the band what is inside, and no band lacks nothing', () => {
    const lacks = (band: HeardBand | null) => [1313, 3000, 5000, 9000, 9001].map(hz => bandLacks(band, hz));
    assert.deepEqual(lacks(BAND), [true, false, false, false, true], RULE);
    assert.deepEqual(lacks({ ...BAND, without: true }), [false, true, true, true, false], RULE);
    assert.deepEqual(lacks(null), [false, false, false, false, false], RULE);
});

test('the words stand in the readout after the name and the values, go with the next press or the band, and the button switches it off', () => {
    const { document } = new JSDOM('<span id="a" hidden><span></span><span></span></span><span id="b"><span></span><span></span></span>').window;
    let band: HeardBand | null = BAND, at = 'a', offs = 0;
    const said: string[] = [];
    for (const [language, lacking] of [['en', /1\.313 kHz.*3–9 kHz/u], ['ja', /1\.313 kHz.*3–9 kHz/u]] as const) {
        band = BAND; at = 'a';
        const missed = createBandMissed({ document, strings: getStrings(language), heard: () => band, readout: () => document.getElementById(at), switchOff: () => { offs += 1; band = null; missed.sync(); }, announce: text => said.push(text) });
        const shown = (): string | null => document.querySelector('.band-missed-text')?.textContent ?? null;
        missed.pressed(1313);
        assert.match(shown() ?? '', lacking, RULE);
        assert.equal(document.getElementById('a')?.children[2]?.className, 'band-missed', 'Rule: the Figure writes the readout\'s first two children. Fix: sync() in bandMissed.ts');
        missed.pressed(5000);
        assert.equal(shown(), null, RULE);
        at = 'b';
        const back = missed.pressed(1313);
        assert.equal(document.querySelector('.band-missed')?.parentElement?.id, 'b');
        back();
        assert.equal(shown(), null, 'Rule: a double click takes its first press back (docs/display-rules.md R13). Fix: pressed() in bandMissed.ts');
        missed.pressed(1313);
        band = { ...BAND, without: true };
        missed.sync();
        assert.equal(shown(), null, RULE);
        band = BAND;
        missed.pressed(null);
        assert.equal(shown(), null, RULE);
        missed.pressed(1313);
        document.querySelector<HTMLButtonElement>('[data-action="band-missed-off"]')?.click();
        assert.equal(shown(), null, RULE);
    }
    assert.equal(offs, 2);
    assert.equal(said.length, 8, 'Rule: what is said is announced once. Fix: sync() in bandMissed.ts');
});

test('pressed on a figure with a readout of its own, the words stand there, until the arrangement is another or that figure is gone', () => {
    const { document } = new JSDOM('<span id="usual"></span><div id="stack"><span id="own" hidden></span></div><span id="other"></span>').window;
    const fix = 'Rule: what a press says stands in the row of the figure pressed (docs/display-rules.md R7). Fix: sync() in src/webview/runtime/playback/bandMissed.ts';
    let at = 'usual';
    const own = document.getElementById('own') as HTMLElement, stack = document.getElementById('stack') as HTMLElement;
    const missed = createBandMissed({ document, strings: getStrings('en'), heard: () => BAND, readout: () => document.getElementById(at), switchOff: () => undefined, announce: () => undefined });
    const where = (): string | undefined => document.querySelector('.band-missed')?.parentElement?.id;
    missed.pressed(1313, own);
    assert.equal(where(), 'own', fix);
    stack.hidden = true;
    missed.sync();
    assert.equal(where(), 'usual', fix);
    stack.hidden = false;
    missed.pressed(1313, own);
    at = 'other';
    missed.sync();
    assert.equal(where(), 'other', fix);
    missed.pressed(1313);
    assert.equal(where(), 'other', fix);
});
