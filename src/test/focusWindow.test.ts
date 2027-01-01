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
import { figurePage, pictureGestures } from './helpers/figureStandIn';

const FIX = 'Fix: src/webview/runtime/compare/focusWindow.ts';
const AT: FocusAt = { of: path => (path.startsWith('/d/') ? { path, image: { key: `image-${path}`, state: 'usable', version: '1' }, name: path.slice(3), colour: '#3b82f6' } : null) };
const wait = (ms: number): Promise<void> => new Promise(done => { setTimeout(done, ms); });

function made() {
    const page = figurePage(), mouse = pictureGestures(), told = { touched: [] as unknown[][], back: 0, rerenders: 0 };
    let at: FocusAt | null = AT;
    const focus = createFocusWindow({
        document: page.document, strings: getStrings('en'), host: page.host, figures: page.answers, gestures: mouse.gestures, hint: () => undefined, pictureHint: () => 'the mouse on a spectrogram',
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
    paint({ of: () => null });
    assert.equal(box(), null);
    paint(null);
    assert.deepEqual([focus.pick('/d/a.wav'), box(), focus.hintNow()], [undefined, null, null]);
    focus.dispose();
});

test('a recording that is no track is heard from the tiles\' player and made no track; a track as on its own row', () => {
    const mouse = pictureGestures(), played: unknown[][] = [];
    let touch = true;
    const heard = createLineHeard({
        isTrack: path => path === '/d/track.wav', touchPlays: () => touch, gestures: mouse.gestures, rowOf: path => ({ key: path, filePath: path, name: path } as never),
        panel: () => ({ playPicture: (row, _part, seconds) => { played.push([(row as unknown as { filePath: string }).filePath, seconds]); return () => undefined; }, playing: () => '/d/b.wav', soundingAt: () => 2.5 }),
    });
    heard.touched('/d/track.wav', 1);
    heard.touched('/d/b.wav', 3);
    touch = false;
    heard.touched('/d/b.wav', 4);
    assert.deepEqual([mouse.told, played], [[['touched', '/d/track.wav', 1]], [['/d/b.wav', 3]]], 'Rule: with Touch plays off a click plays nothing (docs/display-rules.md R1). Fix: createLineHeard in src/webview/runtime/tracks/pressedPlay.ts');
    assert.deepEqual([heard.cursor('/d/b.wav'), heard.cursor('/d/c.wav'), heard.cursor('/d/track.wav')], [2.5, null, null]);
});

test('recordings scanned with one spec are asked for together, one with no scan left out', () => {
    const spec = (key: string) => ({ key, message: {} }) as never;
    const asked = scannedAlike(['a', 'b', 'c', 'd'], path => (path === 'c' ? undefined : spec(path === 'b' ? 'two' : 'one')));
    assert.deepEqual(asked.map(item => item.paths), [['a', 'd'], ['b']]);
});
