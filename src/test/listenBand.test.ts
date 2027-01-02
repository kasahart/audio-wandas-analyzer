import assert from 'node:assert/strict';
import test from 'node:test';
import type { LineKey } from '../shared/dataset/datasetTable';
import { createListenBand, type ListenBandState } from '../webview/runtime/playback/listenBand';
import { createComparisonState } from '../webview/state/comparison';

function mount() {
    const said: string[] = [];
    const band = createListenBand({
        audio: { clear: () => { said.push('clips gone'); } },
        changing: next => { said.push(`from ${band.now()?.low ?? 'none'} to ${next?.low ?? 'none'}`); },
        changed: () => { said.push(`now ${band.now()?.low ?? 'none'}`); },
    });
    return { band, said };
}

test('a band dragged in either direction is kept to 10 Hz over 1 kHz and to 1 Hz under, and can be taken back', () => {
    const { band } = mount();
    const back = band.pick([2344.4, 512.4]);
    assert.deepEqual(band.now(), { low: 512, high: 2340 });
    const again = band.pick([-20, 99.6]);
    assert.deepEqual(band.now(), { low: 0, high: 100 });
    again();
    assert.deepEqual(band.now(), { low: 512, high: 2340 });
    back();
    assert.equal(band.now(), null);
    band.pick([300.2, 300.4]);
    assert.equal(band.now(), null, 'no band between two places the same once kept');
});

test('a change is told before (what sounds still does) and after, the clips of the old band gone; the same band is no change', () => {
    const { band, said } = mount();
    band.set({ low: 100, high: 200 });
    band.set({ low: 100, high: 200 });
    band.set(null);
    assert.deepEqual(said, ['from none to 100', 'clips gone', 'now 100', 'from 100 to none', 'clips gone', 'now none']);
});

test('the sound being made is of the band: it is no longer once the band changes', () => {
    const { band } = mount();
    band.set({ low: 100, high: 200 });
    band.sounding({ state: 'making' });
    assert.equal(band.making(), true);
    band.set({ low: 100, high: 300 });
    assert.equal(band.making(), false);
    band.sounding({ state: 'failed', why: 'no backend' });
    assert.equal(band.making(), false);
});

test('switched off, the band stays placed and is not heard; another band is heard, and an undo puts the switch back too', () => {
    const { band, said } = mount();
    const placed = { low: 100, high: 200 };
    band.listenThrough(false);
    assert.equal(band.off(), false, 'none placed: nothing to switch off');
    band.set(placed);
    said.length = 0;
    band.listenThrough(false);
    assert.deepEqual([band.now(), band.heard(), band.off()], [placed, null, true]);
    assert.deepEqual(said, [], 'the band is the same one: what plays is not stopped');
    band.pick([100, 200]);
    assert.equal(band.off(), true, 'dragged to where it is: as it was');
    const back = band.pick([300, 400]);
    assert.deepEqual(band.heard(), { low: 300, high: 400 });
    back();
    assert.deepEqual([band.now(), band.off()], [placed, true]);
    band.set(placed);
    assert.deepEqual(band.heard(), placed, 'set again as it was: heard');
    band.listenThrough(false);
    band.set(null);
    band.set(placed);
    assert.equal(band.off(), false);
});

test('everything but the band is heard while it is chosen: kept while the band moves or is off, gone with it, undone with it', () => {
    const rule = 'Rule: the band alone or everything but it, kept as the band moves (docs/display-rules.md R1). Fix: src/webview/runtime/playback/listenBand.ts';
    const { band, said } = mount();
    band.listenWithout(true);
    assert.equal(band.without(), false, 'none placed: nothing to leave out');
    band.set({ low: 100, high: 200 });
    said.length = 0;
    band.listenWithout(true);
    assert.deepEqual([band.now(), band.heard()], [{ low: 100, high: 200 }, { low: 100, high: 200, without: true }], rule);
    assert.deepEqual(said, [], 'the band is the same one: what plays is not stopped');
    const back = band.pick([300, 400]);
    assert.deepEqual(band.heard(), { low: 300, high: 400, without: true }, rule);
    band.listenWithout(false);
    back();
    assert.deepEqual(band.heard(), { low: 100, high: 200, without: true }, `${rule} (an undo puts the choice back)`);
    band.listenThrough(false);
    assert.deepEqual([band.heard(), band.without()], [null, true]);
    band.listenWithout(false);
    assert.deepEqual(band.heard(), { low: 100, high: 200 }, 'chosen while the band is switched off: it is on again');
    band.listenWithout(true);
    band.set({ low: 100, high: 200 }, false);
    assert.deepEqual(band.heard(), { low: 100, high: 200 }, 'asked for alone: alone, the same band too');
    band.listenWithout(true);
    band.set(null);
    band.set({ low: 100, high: 200 });
    assert.deepEqual(band.heard(), { low: 100, high: 200 }, 'a band taken off takes the choice with it');
});

test('a band read on a difference goes once other recordings are compared, and not when the two change places; the user\'s own stays (#1548)', async () => {
    const comparison = createComparisonState(), went: boolean[] = [], undone: boolean[] = [];
    const band: ListenBandState = createListenBand({ audio: { clear: () => undefined }, compared: comparison, changing: () => { undone.push(band.read()); }, changed: gone => { went.push(gone); } });
    const rule = 'Rule: a band read on a difference is of the recordings it was read on (docs/display-rules/R01.md). Fix: pair() in src/webview/state/comparison.ts, readOn in src/webview/runtime/playback/listenBand.ts';
    const read = { low: 8, high: 39 }, own = { low: 100, high: 200 };
    const slots = (keys: readonly (string | null)[]): void => comparison.setSlots(keys as readonly (LineKey | null)[]);
    /** What is left of the band read once `change` is over. */
    const after = async (change: () => void): Promise<unknown> => {
        comparison.setBaseGroup(null);
        comparison.setGroupBase(false);
        slots(['a', 'b', 'd', null]);
        comparison.setCompared(1);
        await Promise.resolve();
        band.setRead(read);
        change();
        await Promise.resolve();
        return band.now();
    };
    const gone: Array<[string, () => void]> = [
        ['another in the place of the one compared', () => slots(['a', 'c', 'd', null])],
        ['one more compared', () => slots(['a', 'b', 'd', 'e'])],
        ['one compared no longer', () => slots(['a', 'b', null, null])],
        ['another base', () => slots(['c', 'b', 'd', null])],
        ['a group as the base', () => comparison.setGroupBase(true)],
        ['another of those compared is the one read', () => comparison.setCompared(2)],
    ];
    for (const [what, change] of gone) assert.equal(await after(change), null, `${what}. ${rule}`);
    assert.equal(went.at(-1), true, 'told as gone with its recordings: what was just pressed plays on');
    const kept: Array<[string, () => void]> = [
        ['the base and the compared one change places', () => slots(['b', 'a', 'd', null])],
        ['others on the way, the same in the end', () => { slots(['a', 'c', null, null]); slots(['a', 'b', 'd', null]); comparison.setCompared(1); }],
        ['a group chosen while a recording is the base', () => comparison.setBaseGroup('g')],
    ];
    for (const [what, change] of kept) assert.deepEqual(await after(change), read, `${what}. ${rule}`);
    // Switched off, it is still of them; moved or typed by the user, it is theirs.
    assert.equal(await after(() => { band.listenThrough(false); comparison.setCompared(2); }), null, rule);
    assert.deepEqual(await after(() => { band.pick([100, 200]); comparison.setCompared(2); }), own, rule);
    assert.deepEqual(await after(() => { band.set(read); comparison.setCompared(2); }), read, `typed as it is. ${rule}`);
    assert.deepEqual(await after(() => { band.set(own); band.setRead(own); comparison.setCompared(2); }), own, `the user's own, and read there too. ${rule}`);
    // What an undo keeps is asked for before the change: the band is still the one read then, whatever takes its place.
    for (const change of [() => band.set(null), () => band.set(own), () => { band.pick([100, 200]); }]) {
        await after(() => { undone.length = 0; change(); });
        assert.deepEqual(undone, [true], `an undo brings back whose band it was. ${rule}`);
    }
    // Played without being compared (a press in the table, a tile, a distribution's picture): it sounds as it is, and the band goes.
    assert.equal(await after(() => { assert.equal(band.heardOn('c'), null, rule); }), null, `another recording plays. ${rule}`);
    assert.deepEqual(await after(() => { assert.deepEqual(band.heardOn('b'), read, rule); }), read, `one of those compared plays. ${rule}`);
    assert.deepEqual(await after(() => { band.set(own); assert.deepEqual(band.heardOn('c'), own, rule); }), own, `the user's own is for every recording. ${rule}`);
    // A kept comparison gone back to says whose its band is, also where another's of the same width was placed.
    assert.deepEqual(await after(() => { slots(['a', 'c', null, null]); band.set(read, false, true, true); }), read, `put back with its recordings. ${rule}`);
    assert.equal(await after(() => { band.set(read); band.set(read, false, true, true); comparison.setCompared(2); }), null, `put back over the user's own. ${rule}`);
    // A drag taken back: it is the one read again.
    assert.equal(await after(() => { band.pick([100, 200])(); comparison.setCompared(2); }), null, rule);
});

test('a band read on a base that is a group of one recording is heard on that recording, which no slot names (#1548)', async () => {
    const comparison = createComparisonState();
    comparison.setSlots([null, '/b.wav', null, null] as readonly (LineKey | null)[]);
    const band = createListenBand({ audio: { clear: () => undefined }, compared: comparison, changing: () => undefined, changed: () => undefined });
    const read = { low: 8, high: 39 }, rule = 'Rule: a band read on a difference is heard on both it was read on (docs/display-rules/R01.md). Fix: readOf in src/webview/runtime/playback/listenBand.ts, listenToDelta in src/webview/runtime/compare/trackStageMode.ts';
    band.setRead(read, ['/b.wav', '/a.wav']);
    for (const file of ['/a.wav', '/b.wav']) assert.deepEqual(band.heardOn(file), read, rule);
    await Promise.resolve();
    assert.deepEqual(band.now(), read, rule);
    assert.equal(band.heardOn('/c.wav'), null, 'another is heard as it is');
    await Promise.resolve();
    assert.equal(band.now(), null);
});
