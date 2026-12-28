import assert from 'node:assert/strict';
import test from 'node:test';
import { createListenBand } from '../webview/runtime/playback/listenBand';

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
