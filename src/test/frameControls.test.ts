import * as assert from 'node:assert/strict';
import { test } from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { FRAME_CONTROLS_GAP, frameControlsHtml, frameControlsPlace } from '../webview/runtime/common/frameControls';

const LANE = { left: 60, top: 70, width: 1000, height: 200 };
const SIZE = { width: 180, height: 20 };
const RULE = 'Rule: the frame\'s controls stand beside the frame, off its inside and its edges (docs/display-rules.md R17). Fix: frameControlsPlace in src/webview/runtime/common/frameControls.ts.';

test('the frame\'s controls go over its top, right-aligned to it; with no room there under its foot, then beside it, then on the waveform over it, and inside it only as the last resort (R17)', () => {
    // Room over the top.
    assert.deepEqual(frameControlsPlace(LANE, { left: 300, right: 600, top: 150, bottom: 220 }, SIZE), { left: 420, top: 150 - FRAME_CONTROLS_GAP - 20 }, RULE);
    // A frame at the lane's top: under its foot.
    assert.deepEqual(frameControlsPlace(LANE, { left: 300, right: 600, top: 80, bottom: 150 }, SIZE), { left: 420, top: 150 + FRAME_CONTROLS_GAP }, RULE);
    // Tall, with room neither over nor under: right of it, level with its top.
    assert.deepEqual(frameControlsPlace(LANE, { left: 300, right: 600, top: 80, bottom: 260 }, SIZE), { left: 600 + FRAME_CONTROLS_GAP, top: 80 }, RULE);
    // And no room on the right either: left of it.
    assert.deepEqual(frameControlsPlace(LANE, { left: 700, right: 1000, top: 80, bottom: 260 }, SIZE), { left: 700 - FRAME_CONTROLS_GAP - 180, top: 80 }, RULE);
    // A loop with no band: beside it, at the lane's top.
    assert.deepEqual(frameControlsPlace(LANE, { left: 300, right: 600, top: null, bottom: null }, SIZE), { left: 600 + FRAME_CONTROLS_GAP, top: 70 }, RULE);
    // A band with no loop: over the band, at the lane's right side.
    assert.deepEqual(frameControlsPlace(LANE, { left: null, right: null, top: 150, bottom: 220 }, SIZE), { left: 1060 - 180, top: 150 - FRAME_CONTROLS_GAP - 20 }, RULE);
    // Nowhere off it in its lane, a waveform over that: on the waveform's foot, so the whole frame can be pressed.
    assert.deepEqual(frameControlsPlace(LANE, { left: 70, right: 1050, top: 72, bottom: 268 }, SIZE, 10), { left: 1050 - 180, top: 70 - FRAME_CONTROLS_GAP - 20 }, RULE);
    // A loop alone spans the waveform as well: nothing is won there, and the low waveform stays clear.
    assert.deepEqual(frameControlsPlace(LANE, { left: 70, right: 1050, top: null, bottom: null }, SIZE, 10), { left: 1050 - 180, top: 70 + FRAME_CONTROLS_GAP }, RULE);
    // Nowhere off it (the frame fills the lane): inside its top.
    assert.deepEqual(frameControlsPlace(LANE, { left: 70, right: 1050, top: 72, bottom: 268 }, SIZE), { left: 1050 - 180, top: 72 + FRAME_CONTROLS_GAP }, RULE);
});

test('the frame\'s controls stay inside the lane whatever the frame, also one scrolled out of view', () => {
    for (const frame of [{ left: -900, right: -500, top: 150, bottom: 220 }, { left: 2000, right: 2500, top: -50, bottom: 900 }, { left: 60, right: 90, top: 150, bottom: 160 }]) {
        const place = frameControlsPlace(LANE, frame, SIZE);
        assert.ok(place.left >= LANE.left && place.left + SIZE.width <= LANE.left + LANE.width && place.top >= LANE.top && place.top + SIZE.height <= LANE.top + LANE.height, `${RULE} (${JSON.stringify(frame)} gave ${JSON.stringify(place)})`);
    }
});

test('the frame\'s controls are its handle, zoom to the frame, and what takes away the part it has: whole sound only with a band, whole time only with a loop', () => {
    for (const language of ['en', 'ja']) {
        const strings = getStrings(language);
        const actions = (spec: { loop: boolean; band: boolean }): string[] => [...frameControlsHtml(strings, { trackId: 't1', waiting: false, ...spec }).matchAll(/data-action="([^"]+)"/gu)].map(match => match[1]);
        assert.deepEqual(actions({ loop: true, band: true }), ['frame-handle', 'zoom-to-selection', 'listen-band-clear', 'loop-clear']);
        assert.deepEqual(actions({ loop: true, band: false }), ['frame-handle', 'zoom-to-selection', 'loop-clear']);
        assert.deepEqual(actions({ loop: false, band: true }), ['frame-handle', 'zoom-to-selection', 'listen-band-clear']);
        const html = frameControlsHtml(strings, { trackId: 't"1', loop: true, band: true, waiting: true });
        assert.ok(html.includes(strings.btnFrameWholeSound) && html.includes(strings.btnFrameWholeTime) && html.includes(strings.btnFrameZoom));
        assert.ok(html.includes('data-track-id="t&quot;1"'), 'each button names its row\'s track, escaped');
        assert.ok(html.includes('>…<'), 'the handle says the frame\'s sound is being made');
    }
});
