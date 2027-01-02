/**
 * The small window with the spectrogram of the recording whose line is touched (runtime/compare/focusWindow.ts) against a
 * stand-in of the figure service: when it asks for a recording, what stays when other lines are crossed, and what it takes back.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import type { FigureDrawPayload } from '../shared/protocol/generated/backendProtocolSchema';
import { createFocusWindow, FOCUS_REST_MS, type FocusAt } from '../webview/runtime/compare/focusWindow';
import { createLineHeard } from '../webview/runtime/tracks/pressedPlay';
import { scannedAlike } from '../webview/runtime/compare/trackStageModel';
import { figurePage, pictureGestures, rowPicture } from './helpers/figureStandIn';

const FIX = 'Fix: src/webview/runtime/compare/focusWindow.ts';
const LINES = ['/d/a.wav', '/d/b.wav'];
const AT: FocusAt = { lines: LINES, of: path => (path.startsWith('/d/') ? { path, image: { key: `image-${path}`, state: 'usable', version: '1' }, name: path.slice(3), colour: '#3b82f6' } : null) };
const wait = (ms: number): Promise<void> => new Promise(done => { setTimeout(done, ms); });

function made() {
    const page = figurePage(), mouse = pictureGestures(), told = { touched: [] as unknown[][], back: 0, rerenders: 0, sounds: null as string | null, cursorAsked: 0 };
    let at: FocusAt | null = AT;
    const focus = createFocusWindow({
        document: page.document, strings: getStrings('en'), host: page.host, figures: page.answers, gestures: { ...mouse.gestures, cursor: () => { told.cursorAsked += 1; return 0; } }, sounding: () => told.sounds, hint: () => undefined, pictureHint: () => 'the mouse on a spectrogram',
        touched: (path, seconds) => { told.touched.push([path, seconds]); return () => { told.back += 1; }; },
        rerender: () => { told.rerenders += 1; focus.paint(at); },
    });
    focus.paint(at);
    const box = (): { path: string; pinned: boolean } | null => { const own = page.host.querySelector<HTMLElement>('.stage-focus'); return !own || own.hidden ? null : { path: own.dataset.path ?? '', pinned: own.classList.contains('is-pinned') }; };
    const asked = (): string[] => page.draws().flatMap(draw => (draw.message.payload as FigureDrawPayload).spec.keys.map(key => key.key));
    const pointer = (type: string): void => { page.host.dispatchEvent(new page.document.defaultView!.MouseEvent(type, { clientX: 1, clientY: 1 })); };
    return { page, mouse, told, focus, box, asked, pointer, paint: (next: FocusAt | null) => { at = next; focus.paint(next); } };
}

test('a line passed by asks for nothing; the one the pointer rests on is asked for, once, and the next replaces it', async () => {
    const { focus, box, asked, told } = made();
    focus.read('/d/a.wav');
    focus.read('/d/b.wav');
    assert.equal(box(), null);
    await wait(FOCUS_REST_MS + 40);
    assert.deepEqual([box(), asked()], [{ path: '/d/b.wav', pinned: false }, ['image-/d/b.wav']], `Rule: only the line rested on is computed (docs/display-rules.md R6). ${FIX}`);
    focus.read(null);
    await wait(FOCUS_REST_MS + 40);
    assert.equal(box()?.path, '/d/b.wav', 'between two lines the last one stays');
    focus.read('/d/a.wav');
    await wait(FOCUS_REST_MS + 40);
    assert.equal(box()?.path, '/d/a.wav');
    assert.deepEqual(told.touched, [], 'resting plays nothing');
    focus.dispose();
});

test('a click keeps the window through other lines, plays from the region\'s start, and its take-back leaves what was there', async () => {
    const { focus, box, told, mouse } = made();
    mouse.held.region = { start: 1.5, end: 2 };
    const back = focus.pick('/d/a.wav');
    assert.deepEqual([box(), told.touched], [{ path: '/d/a.wav', pinned: true }, [['/d/a.wav', 1.5]]]);
    focus.read('/d/b.wav');
    await wait(FOCUS_REST_MS + 40);
    assert.equal(box()?.path, '/d/a.wav', `Rule: a kept window is of the recording clicked whatever line is crossed. ${FIX}`);
    back?.();
    assert.deepEqual([box(), told.back], [null, 1], 'a double click\'s first click is taken back (R13)');
    focus.dispose();
});

test('leaving the figure takes the window away unless it is kept, and coming back to the same line shows it again', async () => {
    const { focus, box, pointer } = made();
    focus.read('/d/a.wav');
    await wait(FOCUS_REST_MS + 40);
    pointer('pointerleave');
    assert.equal(box(), null);
    pointer('pointermove');
    await wait(FOCUS_REST_MS + 40);
    assert.equal(box()?.path, '/d/a.wav', `Rule: the readout keeps the line last read, so coming back to it says nothing new: the window is shown all the same. ${FIX}`);
    focus.pick('/d/a.wav');
    pointer('pointerleave');
    assert.deepEqual(box(), { path: '/d/a.wav', pinned: true });
    assert.equal(focus.act('stage-diff'), false);
    assert.equal(focus.act('stage-focus-close'), true);
    assert.equal(box(), null);
    focus.dispose();
});

test('where the comparison has no spectrogram of its lines there is no window, and a recording gone from it takes its window away', () => {
    const { focus, box, paint } = made();
    focus.pick('/d/a.wav');
    paint({ ...AT, lines: ['/d/b.wav'] });
    assert.equal(box(), null, `Rule: the window is of a recording of the comparison (docs/display-rules.md R6). ${FIX} paint()`);
    paint(AT);
    focus.pick('/d/a.wav');
    paint({ ...AT, of: () => null });
    assert.equal(box(), null);
    paint(null);
    assert.deepEqual([focus.pick('/d/a.wav'), box(), focus.hintNow()], [undefined, null, null]);
    focus.dispose();
});

test('a recording that is no track is heard from the tiles\' player and made no track; a track as on its own row', () => {
    const mouse = pictureGestures(), played: unknown[][] = [];
    let touch = true;
    const pressed: Array<number | null> = [];
    const heard = createLineHeard({
        pressed: hz => { pressed.push(hz); return () => undefined; },
        isTrack: path => path === '/d/track.wav', touchPlays: () => touch, gestures: mouse.gestures, rowOf: path => ({ key: path, filePath: path, name: path } as never),
        panel: () => ({ playPicture: (row, _part, seconds) => { played.push([(row as unknown as { filePath: string }).filePath, seconds]); return () => undefined; }, playing: () => '/d/b.wav', soundingAt: () => 2.5 }),
    });
    heard.touched('/d/track.wav', 1);
    heard.touched('/d/b.wav', 3, 440);
    touch = false;
    heard.touched('/d/b.wav', 4);
    assert.deepEqual([mouse.told, played], [[['touched', '/d/track.wav', 1]], [['/d/b.wav', 3]]], 'Rule: with Touch plays off a click plays nothing (docs/display-rules.md R1). Fix: createLineHeard in src/webview/runtime/tracks/pressedPlay.ts');
    assert.deepEqual(pressed, [440, null], 'Rule: a press that plays tells its frequency, one that plays nothing takes the words of the one before away (playback/bandMissed.ts). Fix: createLineHeard in src/webview/runtime/tracks/pressedPlay.ts');
    assert.deepEqual([heard.cursor('/d/b.wav'), heard.cursor('/d/c.wav'), heard.cursor('/d/track.wav')], [2.5, null, null]);
});

test('recordings scanned with one spec are asked for together, one with no scan left out', () => {
    const spec = (key: string) => ({ key, message: {} }) as never;
    const asked = scannedAlike(['a', 'b', 'c', 'd'], path => (path === 'c' ? undefined : spec(path === 'b' ? 'two' : 'one')));
    assert.deepEqual(asked.map(item => item.paths), [['a', 'd'], ['b']]);
});

test('the part zoomed to stays through the paints of the comparison, and through other conditions of the recording; another recording is shown whole', async () => {
    const { focus, page, paint } = made();
    const answered = (): unknown[] => page.draws().map(draw => { const payload = draw.message.payload as FigureDrawPayload; draw.answer(rowPicture(payload)); return payload.view ?? null; });
    focus.pick('/d/a.wav');
    answered();
    const canvas = page.host.querySelector('canvas') as HTMLCanvasElement;
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 320, height: 180, right: 320, bottom: 180, x: 0, y: 0, toJSON: () => ({}) });
    canvas.dispatchEvent(new page.window.WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 180, clientY: 80, deltaY: -100, ctrlKey: true }));
    await wait(300);
    const zoomed = answered().at(-1) as { x: number[] };
    assert.ok(zoomed.x[1] - zoomed.x[0] < 10, JSON.stringify(zoomed));
    // (As the press that plays does: the comparison is painted again with nothing of this recording changed.)
    const x = (path: string, key: string): FocusAt => ({ lines: LINES, of: () => ({ path, image: { key, state: 'usable', version: '1' }, name: path, colour: '#3b82f6' }) });
    paint(AT);
    await wait(50);
    assert.deepEqual(answered(), [], `Rule: a paint of the comparison leaves the part zoomed to as it is (docs/display-rules.md R13). Fix: src/webview/screens/focusPicture.ts`);
    paint(x('/d/a.wav', 'image-other-conditions'));
    await wait(50);
    assert.deepEqual((answered().at(-1) as { x: number[] }).x, zoomed.x);
    paint(AT);
    await wait(50);
    answered();
    focus.pick('/d/b.wav');
    await wait(50);
    assert.deepEqual((answered().at(-1) as { x?: unknown } | null)?.x ?? [null, null], [null, null], 'another recording is shown whole');
    focus.dispose();
});

test('the window goes to its other side only where that is farther from the pointer: in a figure too small for both it does not flicker', async () => {
    const { focus, page } = made();
    focus.read('/d/a.wav');
    await wait(FOCUS_REST_MS + 40);
    const own = page.host.querySelector('.stage-focus') as HTMLElement;
    let places: [[number, number], [number, number]] = [[500, 880], [56, 436]];
    own.getBoundingClientRect = () => { const [left, right] = places[own.classList.contains('is-aside') ? 1 : 0]; return { left, right, top: 8, bottom: 258, width: right - left, height: 250, x: left, y: 8, toJSON: () => ({}) }; };
    const at = (x: number): boolean => { page.host.dispatchEvent(new page.window.MouseEvent('pointermove', { clientX: x, clientY: 100 })); return own.classList.contains('is-aside'); };
    assert.deepEqual([at(600), at(600), at(460), at(300), at(300)], [true, true, true, false, false], `Rule: the window keeps out of the pointer's way (docs/display-rules.md R6). ${FIX} keepOff()`);
    places = [[380, 760], [56, 436]];
    assert.equal(new Set([at(408), at(408), at(408), at(408)]).size, 1, `Rule: under the pointer in both places, it stays in one. ${FIX} keepOff()`);
    focus.dispose();
});

test('another recording sounds: a kept window goes to it, one that is not kept stays and has no line of where the sound is (#1562)', async () => {
    const { focus, box, told, page, paint } = made(), rule = `Rule: what is heard and the picture with the playback line belong together (docs/display-rules.md R6). ${FIX} followSound(), otherSounds()`;
    focus.read('/d/a.wav');
    await wait(FOCUS_REST_MS + 40);
    for (const draw of page.draws()) draw.answer(rowPicture(draw.message.payload as FigureDrawPayload));
    focus.marks();
    assert.ok(told.cursorAsked > 0, 'nothing else sounds: the line is where the tracks are');
    told.sounds = '/d/b.wav';
    told.cursorAsked = 0;
    focus.marks();
    assert.deepEqual([box()?.path, told.cursorAsked], ['/d/a.wav', 0], rule);
    focus.pick('/d/a.wav');
    focus.marks();
    assert.equal(box()?.path, '/d/a.wav', 'a line clicked while another sounds (Touch plays off) keeps its own');
    told.sounds = null;
    focus.marks();
    told.sounds = '/d/b.wav';
    focus.marks();
    assert.deepEqual(box(), { path: '/d/b.wav', pinned: true }, rule);
    // Two channels of the one that sounds are compared: the channel seen stays, else the first of them.
    paint({ ...AT, lines: ['/d/a.wav#ch2', '/d/c.wav#ch1', '/d/c.wav#ch2', '/d/b.wav'] });
    for (const [from, to] of [['/d/a.wav#ch2', '/d/c.wav#ch2'], ['/d/b.wav', '/d/c.wav#ch1']]) {
        told.sounds = null;
        focus.pick(from);
        focus.marks();
        told.sounds = '/d/c.wav';
        focus.marks();
        assert.equal(box()?.path, to, rule);
    }
    paint(AT);
    told.sounds = null;
    focus.pick('/d/b.wav');
    focus.marks();
    // One with no line here: the window stays as it is.
    told.sounds = '/d/elsewhere.wav';
    told.cursorAsked = 0;
    focus.marks();
    assert.deepEqual([box()?.path, told.cursorAsked], ['/d/b.wav', 0], rule);
    focus.dispose();
});

test('read by a button, with no pointer on the figure, the window comes on the side away from the frequency read; kept, a button moves it (#1562)', async () => {
    const { focus, page } = made(), rule = `Rule: the window does not cover the part read (docs/display-rules.md R6). ${FIX} offRead()`;
    focus.pick('/d/a.wav');
    const own = page.host.querySelector('.stage-focus') as HTMLElement, aside = (): boolean => own.classList.contains('is-aside');
    own.getBoundingClientRect = () => { const [left, right] = aside() ? [56, 436] : [500, 880]; return { left, right, top: 8, bottom: 258, width: right - left, height: 250, x: left, y: 8, toJSON: () => ({}) }; };
    assert.equal(focus.act('stage-focus-side'), true);
    assert.equal(aside(), true);
    focus.across(100, 100);
    assert.equal(aside(), true, 'a kept window stays where it was put');
    focus.act('stage-focus-side');
    focus.act('stage-focus-close');
    focus.read('/d/b.wav');
    focus.across(6000, 700);
    await wait(FOCUS_REST_MS + 40);
    assert.equal(aside(), true, rule);
    focus.across(200, 90);
    assert.equal(aside(), false, rule);
    focus.dispose();
});
