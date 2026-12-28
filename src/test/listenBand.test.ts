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
