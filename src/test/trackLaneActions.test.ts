import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { attachTrackLaneActions, type TrackLaneAction, type TrackLaneContext, type TrackLaneHandlers } from '../webview/runtime/tracks/trackLaneActions';
import type { TrackId } from '../webview/runtime/common/types';

function setup() {
    const dom = new JSDOM(`<!doctype html><body><div id="wrap">
        <button id="play" data-action="toggle-playback" data-track-id="t1"></button>
        <button id="up" data-action="offset-up" data-track-id="t2"></button>
        <button id="gone" data-action="remove-track" data-track-id="missing"></button>
        <button id="unknown" data-action="constructor" data-track-id="t1"></button>
    </div></body>`);
    const doc = dom.window.document;
    const calls: Array<{ action: TrackLaneAction; trackId: TrackId; trackIndex: number | null }> = [];
    const record = (action: TrackLaneAction) => (ctx: TrackLaneContext): void => { calls.push({ action, trackId: ctx.trackId, trackIndex: ctx.trackIndex }); };
    const actions: TrackLaneAction[] = ['toggle-playback', 'stop-playback', 'remove-track', 'configure-calibration', 'offset-up', 'offset-down'];
    const handlers = Object.fromEntries(actions.map((a) => [a, record(a)])) as TrackLaneHandlers;
    const indexes = new Map<string, number | null>([['t1', 0], ['t2', null]]);
    attachTrackLaneActions(doc.getElementById('wrap') as unknown as HTMLElement, {
        trackIdFromElement: (el) => {
            const id = el.getAttribute('data-track-id');
            return id && indexes.has(id) ? id as TrackId : null;
        },
        trackIndexForId: (id) => indexes.get(id) ?? null,
    }, handlers);
    const click = (id: string) => doc.getElementById(id)!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    return { calls, click };
}

test('click dispatches the target action with its resolved track id and index', () => {
    const { calls, click } = setup();
    click('play');
    click('up');
    assert.deepEqual(calls, [
        { action: 'toggle-playback', trackId: 't1', trackIndex: 0 },
        { action: 'offset-up', trackId: 't2', trackIndex: null },
    ]);
});

test('click ignores unknown tracks and inherited action names', () => {
    const { calls, click } = setup();
    click('gone');
    click('unknown');
    assert.deepEqual(calls, []);
});


test('a used offset item and a press elsewhere close the track\'s time offset menu; a ±10 ms nudge keeps it open', () => {
    const dom = new JSDOM(`<body><div id="wrap"><details id="menu" class="track-more" open><summary>…</summary>
        <button id="up" data-action="offset-up" data-track-id="t1"></button>
        <button id="reset" data-action="offset-reset" data-track-id="t1"></button></details></div><div id="outside"></div></body>`);
    const doc = dom.window.document;
    const calls: string[] = [];
    const handlers = { 'offset-up': () => calls.push('up'), 'offset-reset': () => calls.push('reset') } as unknown as TrackLaneHandlers;
    attachTrackLaneActions(doc.getElementById('wrap') as unknown as HTMLElement, {
        trackIdFromElement: el => (el.getAttribute('data-track-id') as TrackId | null),
        trackIndexForId: () => 0,
    }, handlers);
    const menu = doc.getElementById('menu') as HTMLDetailsElement;
    doc.getElementById('up')!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    doc.getElementById('up')!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    assert.deepEqual(calls, ['up', 'up']);
    assert.equal(menu.open, true);
    doc.getElementById('reset')!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }));
    assert.equal(menu.open, false);
    menu.open = true;
    doc.getElementById('outside')!.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }));
    assert.equal(menu.open, false);
    // Esc closes it alone and gives the focus back; with the menu closed, or on a screen not shown, it goes on.
    const rule = 'Rule: one Esc closes one thing, the front one (docs/design-spec.md). Fix: the popover layer in trackLaneActions.ts';
    const esc = () => { const event = new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }); doc.body.dispatchEvent(event); return event.defaultPrevented; };
    // (jsdom lays nothing out: whether the menu has a box is said here.)
    let boxes = 1;
    menu.getClientRects = () => ({ length: boxes }) as DOMRectList;
    menu.open = true;
    assert.equal(esc(), true, rule);
    assert.equal(menu.open, false, rule);
    assert.equal(doc.activeElement, menu.querySelector('summary'), rule);
    assert.equal(esc(), false, rule);
    menu.open = true;
    boxes = 0;
    assert.equal(esc(), false, rule);
});

test('opening a track\'s … menu closes the one another track had open, however it was opened', () => {
    const dom = new JSDOM('<body><div id="wrap"><details id="a" class="track-more" open><summary>…</summary></details><details id="b" class="track-more" open><summary>…</summary></details></div></body>');
    const doc = dom.window.document;
    attachTrackLaneActions(doc.getElementById('wrap') as unknown as HTMLElement, { trackIdFromElement: () => null, trackIndexForId: () => null }, {} as TrackLaneHandlers);
    const a = doc.getElementById('a') as HTMLDetailsElement, b = doc.getElementById('b') as HTMLDetailsElement;
    b.querySelector('summary')!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true, cancelable: true }));
    b.open = true;
    assert.deepEqual([a.open, b.open], [false, true], "Rule: one track menu is open at a time (#1200). Fix: the click listener on the menus' buttons in trackLaneActions.ts");
});
