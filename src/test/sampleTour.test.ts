/** The way through a sample set (runtime/common/sampleTour.ts, issue #1398): the step is read from what is compared, on screen and heard. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import type { SampleOpeningMessage } from '../shared/samples/sampleOpeningMessage';
import { createSampleTour, HEARD_MS, tourStep, type TourFacts, type TourPage } from '../webview/runtime/common/sampleTour';

const facts = (patch: Partial<TourFacts>): TourFacts => ({
    picked: true, differs: true, numbered: true, comparing: false, exported: false,
    heard: { compared: false, base: false }, heardBand: { compared: false, base: false }, ...patch,
});
const both = { compared: true, base: true }, first = { compared: true, base: false };

test('each step follows from what is done, in any order it was done', () => {
    assert.equal(tourStep(facts({ picked: false })), 'find');
    assert.equal(tourStep(facts({ differs: false, comparing: true })), 'plain');
    assert.equal(tourStep(facts({})), 'hear');
    assert.equal(tourStep(facts({ heard: { compared: false, base: true } })), 'hear', 'the base alone, heard first, is no reason to skip the picked one');
    assert.equal(tourStep(facts({ heard: first })), 'hear-base');
    assert.equal(tourStep(facts({ heard: both })), 'overlay');
    assert.equal(tourStep(facts({ heard: both, numbered: false })), 'number', 'found and heard: it is given its number next');
    assert.equal(tourStep(facts({ heard: both, numbered: false, comparing: true })), 'number', 'Compare with nothing compared asks for it too');
    assert.equal(tourStep(facts({ comparing: true })), 'band', 'compared without listening: on from there');
    assert.equal(tourStep(facts({ comparing: true, heardBand: first })), 'band-other');
    assert.equal(tourStep(facts({ comparing: true, heardBand: both })), 'export');
    assert.equal(tourStep(facts({ comparing: false, heard: both, heardBand: both })), 'overlay', 'back in the pictures: the way to the comparison');
    assert.equal(tourStep(facts({ exported: true })), 'end');
});

const ANSWER: SampleOpeningMessage = { type: 'sample-opening', set: 'inspect', tracks: ['/s/fan-09.wav'] };
const TOUR = { basePath: '/s/fan-01.wav', addedPaths: ['/s/fan-09.wav'], answer: ANSWER };
const fan = (n: string, slot: number) => ({ filePath: `/s/fan-${n}.wav`, key: `/s/fan-${n}.wav`, name: `fan-${n}`, slot });

// (jsdom has no CSS.escape; the keys here need none.)
Object.assign(globalThis, { CSS: { escape: (text: string) => text } });
/** `early`: how much before its time (ms) the timer of the second heard fires. */
function harness(early = 0, lang: 'en' | 'ja' = 'en') {
    const { document } = new JSDOM('<div data-entry-conds><button data-action="frequency-scale" data-frequency-scale="linear" data-stop="axis"></button></div><div data-entry-tiles></div><button data-action="entry-row-play" data-key="/s/fan-09.wav" data-slot="play"></button><button data-action="entry-row-slot" data-key="/s/fan-09.wav" data-slot="1" data-stop="its 1"></button><button data-action="role-chip" data-slot="0"></button><button data-action="role-chip" data-slot="1"></button><button data-action="arrange-stop" data-stop="compare"></button>').window;
    for (const item of document.querySelectorAll('*')) Object.defineProperty(item, 'getClientRects', { value: () => [{}] });
    const axisButton = document.querySelector<HTMLElement>('[data-action="frequency-scale"]')!;
    let nextScale = 'linear';
    axisButton.addEventListener('click', () => { axisButton.dataset.frequencyScale = nextScale; });
    const page: TourPage = { arrangement: 'tiles', rolePlays: true, picked: null, compared: null, base: fan('01', 0), sounding: null, making: false, band: false };
    const said: { text: string; label?: string; answer?: boolean }[] = [];
    let clock = 0;
    const timers: Array<{ at: number; run(): void }> = [];
    const pass = (ms: number): void => { clock += ms; for (const timer of timers.splice(0)) if (timer.at <= clock) timer.run(); else timers.push(timer); };
    const tour = createSampleTour({
        document, strings: getStrings(lang), page: () => ({ ...page }), requestAnimationFrame: run => run(), now: () => clock, after: (run, ms) => { timers.push({ at: clock + ms - (ms === HEARD_MS ? early : 0), run }); },
        note: { leftOut: () => undefined, show: (text, way) => { said.push({ text: text ?? '', ...way }); } },
    });
    return {
        tour, said, pass, last: () => said.at(-1)!,
        /** The page changes, and stays so for this long: what sounds is heard by then. */
        set(patch: Partial<TourPage>, ms = HEARD_MS) { Object.assign(page, patch); tour.sync(); pass(ms); },
        /** Pressed as on the page: the button's own listener writes the scale (pressedSettings.ts), and the tour hears the press alone. */
        axis(scale: string) { nextScale = scale; axisButton.click(); },
        marked: () => [...document.querySelectorAll<HTMLElement>('[data-next]')].map(item => item.dataset.stop ?? item.dataset.slot ?? 'tiles'),
    };
}

test('the line says the next step alone and one control is marked for it', () => {
    const h = harness();
    h.tour.begin(TOUR);
    assert.match(h.last().text, /looks different from fan-01/);
    assert.equal(h.last().label, '1 / 5 Find');
    assert.equal(h.last().answer, true);
    assert.deepEqual(h.marked(), ['tiles']);
    h.set({ picked: fan('02', -1), sounding: '/s/fan-02.wav' });
    assert.match(h.last().text, /^Nothing was added to fan-02/);
    h.set({ picked: fan('09', -1) });
    assert.match(h.last().text, /▶ at fan-09/, 'fan-02 still sounds: fan-09 is not heard yet');
    assert.deepEqual(h.marked(), ['play'], 'without a number it has no button at the bottom');
    h.set({ sounding: '/s/fan-09.wav' });
    assert.deepEqual(h.marked(), ['0']);
    h.set({ sounding: '/s/fan-01.wav', picked: fan('01', -1) });
    assert.equal(h.last().text, 'Press 1 at fan-09 to compare it with fan-01.', 'the base picked to be heard leaves the way where it was');
    assert.deepEqual(h.marked(), ['its 1']);
    h.set({ compared: fan('09', 1) });
    assert.equal(h.last().label, '3 / 5 Compare');
    assert.deepEqual(h.marked(), ['compare']);
    const lines = h.said.length;
    h.set({ sounding: null });
    assert.equal(h.said.length, lines, 'nothing new to say: a screen reader is not told again');
    h.set({ arrangement: 'compare' });
    assert.equal(h.last().answer, false, 'the comparison is on screen: no answer to show');
    h.set({ sounding: '/s/fan-09.wav', band: true });
    assert.equal(h.last().text, 'Now the same band of the other one: ▶ Base.');
    h.set({ sounding: '/s/fan-01.wav' });
    assert.equal(h.last().label, '5 / 5 Export');
    h.tour.exported();
    assert.match(h.last().text, /^That is the whole way/);
    assert.deepEqual(h.marked(), []);
});

for (const lang of ['en', 'ja'] as const) {
    test(`three found, the line leads to the low one: the axis of the pictures first, then the pictures; it names no answer (${lang}, #1586)`, () => {
        const rule = 'Rule: what the line says alone is enough to find every recording a sound was added to (docs/display-rules/R01.md). Fix: low in src/webview/runtime/common/sampleTour.ts';
        const h = harness(0, lang), words = getStrings(lang), low = words.sampleTourLow.replace('{button}', words.btnFrequencyLinear);
        h.tour.begin({ ...TOUR, addedPaths: ['04', '07', '09', '11'].map(n => `/s/fan-${n}.wav`), lowPath: '/s/fan-07.wav' });
        for (const n of ['09', '04']) { h.set({ picked: fan(n, -1) }); assert.notEqual(h.last().text, low); }
        h.set({ picked: fan('11', -1) });
        assert.deepEqual([h.last().text, h.last().label, h.marked()], [low, `1 / 5 ${words.sampleTourFind}`, ['axis']], rule);
        h.set({ picked: fan('02', -1) });
        assert.equal(h.last().text, low, `another pick is no step back. ${rule}`);
        h.axis('log');
        assert.deepEqual([h.last().text, h.marked()], [words.sampleTourLowFind, ['tiles']], rule);
        assert.doesNotMatch(h.said.map(item => item.text).join(), /fan-07/u, rule);
        h.set({ arrangement: 'compare', compared: fan('11', 1), picked: null });
        assert.match(h.last().label!, /^4/u, `the way goes on without it. ${rule}`);
        h.set({ arrangement: 'tiles', picked: fan('07', -1) });
        assert.match(h.last().text, /fan-07/u, rule);
        h.axis('linear');
        assert.notEqual(h.last().text, low, `found: not asked for again. ${rule}`);
        // With the low one among the three, any other can be seen on either axis.
        h.tour.begin({ ...TOUR, addedPaths: ['/s/fan-07.wav', '/s/fan-09.wav'], lowPath: '/s/fan-07.wav' });
        h.set({ picked: fan('07', -1) });
        assert.notEqual(h.last().text, low, rule);
    });
}

test('a listening step goes on only once the sound has played for a second, in one go', () => {
    const rule = 'Rule: a sound counts as heard once it has played for 1 s (see docs/display-rules/R01.md). Fix: src/webview/runtime/common/sampleTour.ts listen, HEARD_MS';
    const h = harness();
    h.tour.begin(TOUR);
    h.set({ picked: fan('09', -1), sounding: '/s/fan-09.wav' });
    assert.deepEqual(h.marked(), ['0'], 'the base is next');
    for (const sounding of ['/s/fan-01.wav', null, '/s/fan-01.wav', '/s/fan-09.wav']) h.set({ sounding }, 900);
    assert.deepEqual(h.marked(), ['0'], rule);
    h.set({ sounding: '/s/fan-01.wav' }, 999);
    assert.deepEqual(h.marked(), ['0'], rule);
    h.set({}, 1);
    assert.deepEqual(h.marked(), ['its 1'], rule);
    // (Its sound on its way is not yet heard.)
    const late = harness();
    late.tour.begin(TOUR);
    late.set({ picked: fan('09', -1), sounding: '/s/fan-09.wav', making: true }, 5000);
    late.set({ making: false }, 900);
    assert.deepEqual(late.marked(), ['play'], rule);
    late.set({}, 200);
    assert.deepEqual(late.marked(), ['0'], rule);
    // A timer that fires a little before its second is looked at once more, with nothing else happening on the page.
    const early = harness(0.1);
    early.tour.begin(TOUR);
    early.set({ picked: fan('09', -1), sounding: '/s/fan-09.wav' }, HEARD_MS - 0.1);
    assert.deepEqual(early.marked(), ['play'], rule);
    early.pass(100);
    assert.deepEqual(early.marked(), ['0'], rule);
    // The band is listened to for itself: what the recording played before it was put there does not count.
    h.set({ compared: fan('09', 1), arrangement: 'compare', sounding: '/s/fan-09.wav' });
    h.set({ band: true }, 500);
    assert.equal(h.last().label, '4 / 5 Listen to the band');
    const before = h.last().text;
    h.set({}, 500);
    assert.notEqual(h.last().text, before, rule);
});

test('the base sounding as another picture is picked is not heard against it yet', () => {
    const h = harness();
    h.tour.begin(TOUR);
    h.set({ sounding: '/s/fan-01.wav' });
    h.set({ picked: fan('09', -1) });
    h.set({ sounding: '/s/fan-09.wav' });
    assert.deepEqual(h.marked(), ['0']);
});

test('a group picked is taken as found and heard, and ending takes the mark off for good', () => {
    const h = harness();
    h.tour.begin(TOUR);
    h.set({ compared: { filePath: null, key: 'g', name: 'line A', slot: 1 }, sounding: '/s/fan-01.wav' });
    assert.deepEqual(h.marked(), ['0']);
    assert.equal(h.tour.answer(), ANSWER);
    h.tour.end();
    assert.deepEqual(h.marked(), []);
    assert.equal(h.tour.answer(), null);
    const lines = h.said.length;
    h.set({ compared: fan('09', 1) });
    h.tour.exported();
    assert.equal(h.said.length, lines);
});
