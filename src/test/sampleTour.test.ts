/** The way through a sample set (runtime/common/sampleTour.ts, issue #1398): the step is read from what is compared, on screen and heard. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import type { SampleOpeningMessage } from '../shared/samples/sampleOpeningMessage';
import { createSampleTour, tourStep, type TourFacts, type TourPage } from '../webview/runtime/common/sampleTour';

const facts = (patch: Partial<TourFacts>): TourFacts => ({
    picked: true, differs: true, comparing: false, exported: false,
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
    assert.equal(tourStep(facts({ comparing: true })), 'band', 'compared without listening: on from there');
    assert.equal(tourStep(facts({ comparing: true, heardBand: first })), 'band-other');
    assert.equal(tourStep(facts({ comparing: true, heardBand: both })), 'export');
    assert.equal(tourStep(facts({ comparing: false, heard: both, heardBand: both })), 'overlay', 'back in the pictures: the way to the comparison');
    assert.equal(tourStep(facts({ exported: true })), 'end');
});

const strings = getStrings('en');
const ANSWER: SampleOpeningMessage = { type: 'sample-opening', set: 'inspect', tracks: ['/s/fan-09.wav'] };
const TOUR = { basePath: '/s/fan-01.wav', addedPaths: ['/s/fan-09.wav'], answer: ANSWER };
const fan = (n: string, slot: number) => ({ filePath: `/s/fan-${n}.wav`, key: `/s/fan-${n}.wav`, name: `fan-${n}`, slot });

function harness() {
    const { document } = new JSDOM('<div data-entry-tiles></div><button data-action="role-chip" data-slot="0"></button><button data-action="role-chip" data-slot="1"></button><button data-action="arrange-stop" data-stop="compare"></button>').window;
    for (const item of document.querySelectorAll('*')) Object.defineProperty(item, 'getClientRects', { value: () => [{}] });
    const page: TourPage = { arrangement: 'tiles', rolePlays: true, compared: null, base: fan('01', 0), sounding: null, band: false };
    const said: { text: string; label?: string; answer?: boolean }[] = [];
    const tour = createSampleTour({
        document, strings, page: () => ({ ...page }), requestAnimationFrame: run => run(),
        note: { show: (text, way) => { said.push({ text: text ?? '', ...way }); } },
    });
    return {
        tour, said, last: () => said.at(-1)!,
        set(patch: Partial<TourPage>) { Object.assign(page, patch); tour.sync(); },
        marked: () => [...document.querySelectorAll<HTMLElement>('[data-next]')].map(item => item.dataset.slot ?? item.dataset.stop ?? 'tiles'),
    };
}

test('the line says the next step alone and one control is marked for it', () => {
    const h = harness();
    h.tour.begin(TOUR);
    assert.match(h.last().text, /looks different from fan-01/);
    assert.equal(h.last().label, '1 / 5 Find');
    assert.equal(h.last().answer, true);
    assert.deepEqual(h.marked(), ['tiles']);
    h.set({ compared: fan('02', 1), sounding: '/s/fan-02.wav' });
    assert.match(h.last().text, /^Nothing was added to fan-02/);
    h.set({ compared: fan('09', 1) });
    assert.match(h.last().text, /1 fan-09/, 'fan-02 still sounds: fan-09 is not heard yet');
    assert.deepEqual(h.marked(), ['1']);
    h.set({ sounding: '/s/fan-09.wav' });
    assert.deepEqual(h.marked(), ['0']);
    h.set({ sounding: '/s/fan-01.wav' });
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

test('the base sounding as another picture is picked is not heard against it yet', () => {
    const h = harness();
    h.tour.begin(TOUR);
    h.set({ sounding: '/s/fan-01.wav' });
    h.set({ compared: fan('09', 1) });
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
