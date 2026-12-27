import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import type { KeyContext } from '../webview/shell/keyRouter';
import type { TrackId } from '../webview/runtime/common/types';
import { attachClosingKeys, attachTrackKeys } from '../webview/runtime/tracks/pageKeys';

/** The page's keys over a page that notes what they ask; `press` gives a key to the contexts in the order they were put on, until one takes it. */
function mount(options: { covered?: boolean; zooming?: boolean; waiting?: boolean; maximized?: boolean } = {}) {
    const { window } = new JSDOM('<!doctype html><body><button data-action="frame-handle"></button><input id="typing"><div data-track-id="b" tabindex="0" id="row"></div><div id="help-overlay" hidden></div></body>');
    const document = window.document, calls: string[] = [], contexts: KeyContext[] = [];
    const router = { add: (context: KeyContext) => { contexts.push(context); return () => { contexts.splice(contexts.indexOf(context), 1); }; } };
    const playback = { waitingTrackId: options.waiting ? 'a' as unknown as TrackId : null, stop: (id: TrackId) => { calls.push(`stop ${String(id)}`); }, toggle: (id: TrackId) => { calls.push(`toggle ${String(id)}`); } };
    let sounding: TrackId | null = null;
    const off = [attachClosingKeys(router, {
        document, playback, layout: { listBeside: true, sidebarCollapsed: false, spectrumMaximized: options.maximized === true },
        frame: { key: (key, edge) => { calls.push(`${key} ${edge}`); return true; }, keyReleased: () => { calls.push('released'); }, clear: () => { calls.push('clear'); } },
        covered: () => options.covered === true, foldList: () => { calls.push('fold'); },
        endZoomDrag: () => { if (options.zooming) calls.push('zoom ended'); return options.zooming === true; }, restoreSpectrum: () => { calls.push('restore'); },
    }), attachTrackKeys(router, {
        document, playback, act: action => { calls.push(action); }, sounding: () => sounding, trackAtHand: () => 'at hand' as unknown as TrackId, trackOf: element => element.getAttribute('data-track-id') as unknown as TrackId | null,
        spanSeconds: () => 10, zoom: { start: 0, end: 1 }, moveCursorBy: norm => { calls.push(norm > 0 ? 'cursor on' : 'cursor back'); }, askAtCursor: () => { calls.push('asked'); },
    })];
    return {
        calls, contexts, off, sounds: (id: string) => { sounding = id as unknown as TrackId; },
        press: (key: string, on = 'body', init: KeyboardEventInit = {}): boolean => {
            const target = document.querySelector<HTMLElement>(on)!;
            target.focus();
            const event = new window.KeyboardEvent('keydown', { key, code: key === ' ' ? 'Space' : key, bubbles: true, cancelable: true, ...init });
            let taken = false;
            target.addEventListener('keydown', () => { taken = contexts.some(context => context.keydown?.(event)); }, { once: true });
            target.dispatchEvent(event);
            return taken;
        },
    };
}

test('the arrows on the frame\'s handle move it, with Shift or Ctrl one edge; Delete takes it away; under an overlay they do nothing', () => {
    const { press, calls } = mount();
    const handle = '[data-action="frame-handle"]';
    press('ArrowLeft', handle);
    press('ArrowUp', handle, { shiftKey: true });
    press('ArrowDown', handle, { ctrlKey: true });
    press('Delete', handle);
    assert.deepEqual(calls, ['ArrowLeft whole', 'ArrowUp far', 'ArrowDown near', 'clear']);
    const covered = mount({ covered: true });
    covered.press('Delete', handle);
    assert.deepEqual(covered.calls, []);
});

test('Esc takes back a sound being made, else ends Zoom, else restores the spectrum, one at a time; in a text field it is the field\'s', () => {
    for (const { options, wanted } of [
        { options: { waiting: true, zooming: true, maximized: true }, wanted: ['stop a'] },
        { options: { zooming: true, maximized: true }, wanted: ['zoom ended'] },
        { options: { maximized: true }, wanted: ['restore'] },
        { options: {}, wanted: [] },
    ]) {
        const { press, calls } = mount(options);
        assert.equal(press('Escape'), wanted.length > 0);
        assert.deepEqual(calls, wanted);
        press('Escape', '#typing');
        assert.deepEqual(calls, wanted);
    }
});

test('Space stops what sounds whatever has the focus, else plays the recording at hand', () => {
    const { press, calls, sounds } = mount();
    press(' ');
    sounds('a');
    press(' ');
    assert.deepEqual(calls, ['toggle at hand', 'toggle a']);
});

test('each takes its contexts off again', () => {
    const { contexts, off } = mount();
    assert.ok(contexts.length > 1);
    for (const dispose of off) dispose();
    assert.deepEqual(contexts, []);
});
