import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { entryScreenHtml } from '../webview/runtime/entry/entryTableHtml';
import type { TileFrame } from '../webview/runtime/tiles/tileHeard';
import { createTilePanel, type TileRow } from '../webview/runtime/tiles/tilePanel';
import { figurePage } from './helpers/figureStandIn';

const strings = getStrings('en');
const FIX = 'Fix: src/webview/runtime/tiles/tilePanel.ts';
const row = (name: string): TileRow => ({ key: name, filePath: `/${name}.wav`, name: `${name}.wav`, channel: 0, seconds: 10, value: '', slot: -1, memo: '', group: '' });

/** Tiles of two recordings of 10 s, listened to over 2 to 4 s; the page's sound is a stand-in whose time is set by hand. */
async function mount(t: TestContext, band: { lowHz: number; highHz: number } | null = null) {
    const page = figurePage();
    page.host.innerHTML = entryScreenHtml(strings);
    page.window.HTMLMediaElement.prototype.play = () => Promise.resolve();
    page.window.HTMLMediaElement.prototype.pause = () => undefined;
    page.window.HTMLMediaElement.prototype.load = () => undefined;
    const rows = [row('a'), row('b')];
    const picked: string[] = [];
    const asked: string[] = [];
    const frame = {
        region: () => null, band: () => null, heardRegion: () => ({ start: 2, end: 4 }), heardBand: () => band,
        clip: () => Promise.resolve({ url: 'blob:clip', startSeconds: 2 }), place: () => undefined, paint: () => undefined,
    } as unknown as TileFrame;
    const panel = createTilePanel({
        document: page.document, screen: page.document.querySelector<HTMLElement>('[data-entry-screen]')!, strings, figures: page.answers, frame,
        post: message => { if (message.type === 'tile') asked.push(message.requestId); }, rows: () => ({ tiles: rows, picked: null, grouping: null }), tools: () => '',
        pick: key => { picked.push(key); }, reveal: () => undefined, say: () => undefined, soundStarts: () => undefined, playingChanged: () => undefined, soundMoved: () => undefined,
    });
    // (Also after a failed assertion: a sound still followed frame by frame would keep the run from ending.)
    t.after(() => { panel.dispose(); page.window.close(); });
    panel.setOpen(true);
    /** The recording's address comes, its picture failed: it can be listened to without it. */
    const heard = async (): Promise<void> => {
        for (const requestId of asked.splice(0)) panel.receive({ type: 'tile-result', requestId, error: 'no picture', audio: 'file:///sound.wav' });
        await new Promise(resolve => setImmediate(resolve));
    };
    panel.play('/a.wav');
    await heard();
    const sound = page.document.querySelector<HTMLAudioElement>('[data-tiles-sound]')!;
    const at = (seconds: number): void => { Object.defineProperty(sound, 'currentTime', { value: seconds, configurable: true }); };
    return { panel, picked, sound, at, pauses: () => { sound.dispatchEvent(new page.window.Event('pause')); } };
}

test('a tile\'s sound that stops at the end of the time shown has ended: the next tile plays; stopped before it, none does (#1252)', async t => {
    const ended = await mount(t);
    ended.panel.setChain(true);
    assert.equal(ended.sound.getAttribute('src'), 'file:///sound.wav#t=2,4');
    // (The element stops a little before the second its address says.)
    ended.at(3.99);
    ended.pauses();
    assert.deepEqual([ended.picked, ended.panel.playing()], [['b'], '/b.wav'], `Rule: the end of the time shown is the sound's end (#1252). ${FIX}: the pause compares currentTime with spanEnd`);
    const stopped = await mount(t);
    stopped.at(3);
    stopped.pauses();
    assert.deepEqual([stopped.picked, stopped.panel.playing()], [[], null], `${FIX}: a pause anywhere else is a stop`);
});

test('where a tile sounds is a second of its recording, also in a stretch made for the band, which begins at 0 of itself (#1252)', async t => {
    const whole = await mount(t);
    whole.at(2.5);
    assert.equal(whole.panel.soundingAt(), 2.5);
    const stretch = await mount(t, { lowHz: 100, highHz: 200 });
    assert.equal(stretch.sound.getAttribute('src'), 'blob:clip');
    stretch.at(0.5);
    assert.equal(stretch.panel.soundingAt(), 2.5, `Rule: the position is the recording's own time (#1252). ${FIX}: soundingAt adds where the stretch starts`);
});

test('a tile is heard once its sound is there, not while its address or the sound itself is on its way (#1559)', async t => {
    const rule = `Rule: a recording counts as heard from when its sound begins, not from the press (docs/display-rules/R01.md). ${FIX} isHeard`;
    const { panel, sound } = await mount(t);
    const ready = (state: number): void => { Object.defineProperty(sound, 'readyState', { value: state, configurable: true }); };
    assert.deepEqual([panel.playing(), panel.isHeard()], ['/a.wav', false], `being read. ${rule}`);
    ready(1);
    assert.equal(panel.isHeard(), false, `only its length is read. ${rule}`);
    ready(4);
    assert.equal(panel.isHeard(), true);
    panel.stopSound();
    assert.equal(panel.isHeard(), false);
    const made = await mount(t, { lowHz: 100, highHz: 200 });
    Object.defineProperty(made.sound, 'readyState', { value: 4, configurable: true });
    assert.equal(made.panel.isHeard(), true);
    made.panel.play('/b.wav');
    assert.deepEqual([made.panel.playing(), made.panel.isHeard()], ['/b.wav', false], `its address, or its stretch for the band, is on its way. ${rule}`);
});
