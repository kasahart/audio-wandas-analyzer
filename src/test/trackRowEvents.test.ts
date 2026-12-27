import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { attachTrackRowEvents, type TrackRowEventsDeps } from '../webview/runtime/tracks/trackRowEvents';
import { getStrings } from '../shared/i18n/strings';

/** One row with the buttons given, noting what each asks. */
function mount(actions: readonly string[]) {
    const { window } = new JSDOM(`<!doctype html><body><div id="rows"><div class="track-row" id="track-row-1" data-track-id="t" data-file-path="/a.wav" tabindex="0">
        ${actions.map(action => `<button data-action="${action}" data-track-id="t"></button>`).join('')}<span id="outside"></span></div></div></body>`);
    const document = window.document, calls: string[] = [];
    const note = (name: string) => (...given: unknown[]): void => { calls.push([name, ...given].join(' ')); };
    attachTrackRowEvents({
        document, strings: getStrings('en'), rows: document.getElementById('rows'),
        tracks: { protocolIndexForId: () => 1 }, playback: { toggle: note('toggle'), stop: note('stop') },
        trackOf: (element: Element) => element.getAttribute('data-track-id'), indexOf: () => 1, offsetSeconds: () => 0,
        setOffset: note('offset'), moveTrack: note('move'), stepTrack: note('step'), reorder: note('reorder'), removeTrack: note('remove'), choose: note('choose'),
        clearBand: note('band cleared'), clearLoop: note('loop cleared'), zoomToLoop: note('zoom to loop'), readChanged: note('read'), calibrate: note('calibrate'),
        togglePairReference: note('pair'), hint: note('hint'),
    } as unknown as TrackRowEventsDeps);
    return { calls, fire: (on: string, type: string, init: MouseEventInit = {}): void => { document.querySelector(on)!.dispatchEvent(new window.MouseEvent(type, { bubbles: true, cancelable: true, ...init })); } };
}

test('each button of a row asks its own part of the page', () => {
    const wanted: Record<string, string> = {
        'toggle-playback': 'toggle t', 'stop-playback': 'stop t', 'listen-band-clear': 'band cleared', 'loop-clear': 'loop cleared', 'zoom-to-selection': 'zoom to loop',
        'remove-track': 'remove t', 'reanalyze-changed': 'read', 'configure-calibration': 'calibrate t 1', 'offset-up': 'move 1 0.01', 'offset-down': 'move 1 -0.01',
        'offset-reset': 'offset 1 0', 'track-up': 'step t -1', 'track-down': 'step t 1',
    };
    const { calls, fire } = mount(Object.keys(wanted));
    for (const [action, call] of Object.entries(wanted)) {
        calls.length = 0;
        fire(`[data-action="${action}"]`, 'click');
        assert.deepEqual(calls, [call], action);
    }
});

test('a row pressed with the main button, or given the focus, is the recording chosen', () => {
    const { calls, fire } = mount([]);
    fire('#outside', 'pointerdown', { button: 2 });
    fire('#rows', 'pointerdown');
    assert.deepEqual(calls, []);
    fire('#outside', 'pointerdown');
    fire('.track-row', 'focusin');
    assert.deepEqual(calls, ['choose /a.wav', 'choose /a.wav']);
});
