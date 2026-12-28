import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { attachGlobalKeyboardListeners, keepAltDragFromMenuBar } from '../webview/runtime/common/globalKeyboardEvents';
import { keyRouterFor } from '../webview/shell/keyRouter';

function setup(options: { helpHidden?: boolean } = {}) {
    const { window } = new JSDOM('<!doctype html><body><div id="help-overlay"></div><div class="track-row-figure"><canvas tabindex="0"></canvas></div><input id="text"></body>');
    const doc = window.document;
    const help = doc.getElementById('help-overlay') as HTMLElement;
    help.hidden = options.helpHidden ?? true;
    const calls: string[] = [];
    attachGlobalKeyboardListeners(keyRouterFor(window), doc, {
        helpOverlay: () => help,
        runShortcut: (action) => { calls.push(`shortcut:${action}`); },
        togglePlayback: (target, active) => { calls.push(`play:${target}:${active?.tagName}`); },
        stepCursor: (direction, shiftKey, active) => { calls.push(`cursor:${direction}:${shiftKey}:${active?.tagName}`); },
        arrowReleased: () => { calls.push('released'); },
    });
    const key = (type: 'keydown' | 'keyup', init: KeyboardEventInit) => {
        const event = new window.KeyboardEvent(type, { cancelable: true, ...init });
        doc.dispatchEvent(event);
        return event.defaultPrevented;
    };
    const focus = (selector: string) => (doc.querySelector(selector) as HTMLElement).focus();
    return { calls, key, focus };
}

test('attachGlobalKeyboardListeners routes keydown intents and prevents their default', () => {
    const { calls, key, focus } = setup();
    assert.equal(key('keydown', { code: 'Space', key: ' ' }), true);
    assert.equal(key('keydown', { code: 'KeyR', key: 'r' }), true);
    focus('.track-row-figure canvas');
    assert.equal(key('keydown', { code: 'ArrowRight', key: 'ArrowRight', shiftKey: true }), true);
    assert.equal(key('keydown', { code: 'Space', key: ' ' }), true);
    assert.equal(key('keydown', { code: 'KeyQ', key: 'q' }), false);
    assert.deepEqual(calls, ['play:current:BODY', 'shortcut:zoom-reset', 'cursor:1:true:CANVAS', 'play:focused-track:CANVAS']);
});

test('attachGlobalKeyboardListeners ignores shortcuts while help is open or text is focused', () => {
    const help = setup({ helpHidden: false });
    help.key('keydown', { code: 'Space', key: ' ' });
    assert.deepEqual(help.calls, []);
    const text = setup();
    text.focus('#text');
    text.key('keydown', { code: 'Space', key: ' ' });
    assert.deepEqual(text.calls, []);
});

test('attachGlobalKeyboardListeners reports arrow key release only', () => {
    const { calls, key } = setup();
    key('keyup', { code: 'ArrowLeft' });
    key('keyup', { code: 'KeyA' });
    key('keyup', { code: 'ArrowRight' });
    assert.deepEqual(calls, ['released', 'released']);
});

test('a context in front of the lanes takes a key first; one that passes leaves it to the lanes', () => {
    const { window } = new JSDOM('<!doctype html><body></body>');
    const router = keyRouterFor(window);
    const calls: string[] = [];
    attachGlobalKeyboardListeners(router, window.document, {
        helpOverlay: () => null, togglePlayback() {}, stepCursor() {}, arrowReleased() {},
        runShortcut: (action) => { calls.push(`lanes:${action}`); },
    });
    router.add({ layer: 'stage', keydown: event => { calls.push(`stage:${event.key}`); return event.key === '0'; } });
    const remove = router.add({ layer: 'popover', keydown: event => { calls.push(`popover:${event.key}`); return event.key === 'Escape'; } });
    const key = (name: string) => window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: name, cancelable: true }));
    key('0');
    key('+');
    key('Escape');
    remove();
    key('Escape');
    assert.deepEqual(calls, ['popover:0', 'stage:0', 'popover:+', 'stage:+', 'lanes:zoom-in', 'popover:Escape', 'stage:Escape']);
    assert.deepEqual(router.layers(), ['stage', 'lanes']);
});

test('two bundles on one window share its router: the help closes before a popover of the other bundle', async () => {
    const { window } = new JSDOM('<!doctype html><body></body>');
    // A second copy of the module, as the static build's host and comparison bundles each carry one.
    delete require.cache[require.resolve('../webview/shell/keyRouter')];
    const second = await import('../webview/shell/keyRouter');
    assert.notEqual(keyRouterFor, second.keyRouterFor);
    const calls: string[] = [];
    keyRouterFor(window).add({ layer: 'popover', keydown: event => { calls.push(`about:${event.key}`); return event.key === 'Escape'; } });
    const removeHelp = second.keyRouterFor(window).add({ layer: 'help', keydown: event => { calls.push(`help:${event.key}`); return event.key === 'Escape'; } });
    const escape = () => window.document.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', cancelable: true }));
    escape();
    removeHelp();
    escape();
    assert.deepEqual(calls, ['help:Escape', 'about:Escape']);
    assert.equal(keyRouterFor(window), second.keyRouterFor(window));
});

test('a press and a release of the pointer with Alt held each send a key that does nothing, so VS Code does not take Alt for its menu bar (#1206)', () => {
    const { window } = new JSDOM('<!doctype html><body><canvas></canvas></body>');
    const keys: string[] = [];
    window.addEventListener('keydown', event => keys.push(`${event.key}:${event.altKey}:${(event.target as Element).tagName}`));
    const dispose = keepAltDragFromMenuBar(window as unknown as Parameters<typeof keepAltDragFromMenuBar>[0]);
    const canvas = window.document.querySelector('canvas') as unknown as HTMLCanvasElement;
    const pointer = (type: string, altKey: boolean) => canvas.dispatchEvent(new window.MouseEvent(type, { bubbles: true, altKey }));
    pointer('pointerdown', false);
    pointer('pointerup', false);
    assert.deepEqual(keys, [], 'a plain press sends nothing');
    pointer('pointerdown', true);
    pointer('pointerup', true);
    assert.deepEqual(keys, ['Unidentified:true:BODY', 'Unidentified:true:BODY']);
    dispose();
    pointer('pointerdown', true);
    assert.equal(keys.length, 2, 'taken off again');
});
