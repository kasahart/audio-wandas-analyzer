import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { keyText } from '../webview/runtime/common/helpOverlay';
import { arrowCursorStep, globalShortcutAction, isTextEntryTag, keydownContextFor, keydownIntent, SHORTCUT_ROWS, type KeydownContext } from '../webview/runtime/common/shortcuts';

test('globalShortcutAction maps both key variants of each documented shortcut', () => {
    assert.equal(globalShortcutAction('+'), 'zoom-in');
    assert.equal(globalShortcutAction('='), 'zoom-in');
    assert.equal(globalShortcutAction('-'), 'zoom-out');
    assert.equal(globalShortcutAction('_'), 'zoom-out');
    assert.equal(globalShortcutAction('r'), 'zoom-reset');
    assert.equal(globalShortcutAction('R'), 'zoom-reset');
    assert.equal(globalShortcutAction('0'), null, 'Rule: 0 is the base role, wherever the pointer is (see docs/display-rules.md R13). Fix: src/webview/shell/zoomKeys.ts');
    assert.equal(globalShortcutAction('f'), 'toggle-follow-cursor');
    assert.equal(globalShortcutAction('F'), 'toggle-follow-cursor');
    assert.equal(globalShortcutAction('l'), 'zoom-to-selection');
    assert.equal(globalShortcutAction('L'), 'zoom-to-selection');
    assert.equal(globalShortcutAction('x'), null);
    assert.equal(globalShortcutAction('toString'), null);
});

test('isTextEntryTag treats form fields as text entry regardless of case', () => {
    assert.equal(isTextEntryTag('input'), true);
    assert.equal(isTextEntryTag('TEXTAREA'), true);
    assert.equal(isTextEntryTag('Select'), true);
    assert.equal(isTextEntryTag('CANVAS'), false);
    assert.equal(isTextEntryTag(undefined), false);
});

/** The keyboard-focus exception of docs/display-rules.md R7: a focused lane's ← / → move its time cursor, not the readout. */
const FOCUS_EXCEPTION = 'R7\'s keyboard-focus exception (docs/display-rules.md): a lane with the keyboard focus moves its time cursor with ← / →, one pixel of the zoomed view, 0.1 s with Shift: it is transport (where to listen), not reading; the readout steps by keys on a plot that is not a lane. Change the rule there first if this is meant.';

test('R7 states the keyboard-focus exception these tests hold, with its reason (transport, not reading) and where keys read instead', () => {
    const rules = readFileSync(path.resolve(__dirname, '..', '..', 'docs', 'display-rules.md'), 'utf8');
    const r7 = rules.slice(rules.indexOf('## R7 '), rules.indexOf('\n## ', rules.indexOf('## R7 ') + 1));
    for (const phrase of [
        'キーボードのフォーカスの例外（← / →）',
        '← / → は再生の時刻カーソルを動かします。これは読み取りではなく再生の操作（聞く位置を動かすこと）だからです',
        'キーで読み値を 1 点ずつ進めるのは、マウスの下のグラフ（どのグラフでも）で押す ← / → と、フォーカスできるレーンでないグラフ（今はカーソルスペクトルと 2 本を比べる図。どちらも図の部品が描き、Tab で選べます）にフォーカスがあるときの ← / → です',
        '1 回で今の拡大の窓の 1 画素ぶん、Shift を押すと 0.1 秒です（`shortcuts.ts` の `keydownIntent` と `arrowCursorStep`）',
    ]) assert.ok(r7.includes(phrase), `R7 no longer says: ${phrase}. ${FOCUS_EXCEPTION}`);
    // What R7 says can have the focus is what can: no canvas is made focusable in markup any more; every plot is a
    // Figure, which makes its own canvas focusable, and only a Tracks row's keeps ← → for the screen (pressFocuses).
    const webview = path.resolve(__dirname, '..', '..', 'src', 'webview');
    const walk = (dir: string): string[] => readdirSync(dir).flatMap(name => {
        const full = path.join(dir, name);
        return statSync(full).isDirectory() ? walk(full) : name.endsWith('.ts') ? [readFileSync(full, 'utf8')] : [];
    });
    const focusable = walk(webview).flatMap(source => [...source.matchAll(/<canvas\b([^>]*)\btabindex="0"/g)].map(match => /\bid="([\w-]+)"|\bclass="([\w -]+)"/.exec(match[1])?.slice(1).find(Boolean) ?? '?'));
    assert.deepEqual(focusable.sort(), [], `the focusable plots changed: say so in R7. ${FOCUS_EXCEPTION}`);
    const keeping = walk(webview).filter(source => /\bpressFocuses: true\b/u.test(source)).length;
    assert.equal(keeping, 1, `only the Tracks rows keep the arrows while focused (pressFocuses: true, trackRowsScreen.ts). ${FOCUS_EXCEPTION}`);
    assert.match(readFileSync(path.join(webview, 'figure', 'figure.ts'), 'utf8'), /canvas\.tabIndex = 0;/u, `the Figure's canvas no longer takes the keyboard. ${FOCUS_EXCEPTION}`);
});

test('arrowCursorStep moves one pixel of the zoomed view, or 0.1 s with Shift (R7)', () => {
    assert.equal(arrowCursorStep(false, 10, 0.25, 0.75, 500), 0.001, FOCUS_EXCEPTION);
    assert.equal(arrowCursorStep(true, 10, 0.25, 0.75, 500), 0.01, FOCUS_EXCEPTION);
    assert.equal(arrowCursorStep(true, 0, 0, 1, 500), 0.001, FOCUS_EXCEPTION);
});

const idle: KeydownContext = { helpOpen: false, textEntryFocused: false, pressableFocused: false, trackCanvasFocused: false };
const key = (k: string, code: string, mods: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) =>
    ({ key: k, code, ctrlKey: false, metaKey: false, altKey: false, ...mods });

test('keydownIntent ignores keys pressed with Ctrl, Meta or Alt', () => {
    const ctx = { ...idle, trackCanvasFocused: true };
    assert.equal(keydownIntent(key('ArrowLeft', 'ArrowLeft', { ctrlKey: true }), ctx), null);
    assert.equal(keydownIntent(key('+', 'Equal', { metaKey: true }), ctx), null);
    assert.equal(keydownIntent(key(' ', 'Space', { altKey: true }), ctx), null);
});

test('keydownIntent disables shortcuts, playback and cursor keys while help is open', () => {
    const ctx = { ...idle, helpOpen: true, trackCanvasFocused: true };
    assert.equal(keydownIntent(key('+', 'Equal'), ctx), null);
    assert.equal(keydownIntent(key(' ', 'Space'), ctx), null);
    assert.equal(keydownIntent(key('ArrowLeft', 'ArrowLeft'), ctx), null);
});

test('keydownIntent maps global shortcuts unless a text field has focus', () => {
    assert.deepEqual(keydownIntent(key('f', 'KeyF'), idle), { kind: 'shortcut', action: 'toggle-follow-cursor' });
    assert.equal(keydownIntent(key('f', 'KeyF'), { ...idle, textEntryFocused: true }), null);
});

test('keydownIntent toggles the focused track on Space, otherwise the current track', () => {
    assert.deepEqual(keydownIntent(key(' ', 'Space'), { ...idle, trackCanvasFocused: true }), { kind: 'toggle-playback', target: 'focused-track' });
    assert.deepEqual(keydownIntent(key(' ', 'Space'), idle), { kind: 'toggle-playback', target: 'current' });
    assert.equal(keydownIntent(key(' ', 'Space'), { ...idle, textEntryFocused: true }), null);
});

test('Space is the press of the button that has the focus, never playback; the letter keys go on working there (D17)', () => {
    const rule = 'Rule: on a button, Space presses it (docs/design-spec.md D17). Fix: keydownIntent in shortcuts.ts';
    assert.equal(keydownIntent(key(' ', 'Space'), { ...idle, pressableFocused: true }), null, rule);
    assert.deepEqual(keydownIntent(key('+', 'Equal'), { ...idle, pressableFocused: true }), { kind: 'shortcut', action: 'zoom-in' });
    const { document } = new JSDOM('<button id="b"><span id="in"></span></button><details><summary id="s"></summary></details><a id="a" href="#"></a><div role="menuitemradio" id="m"></div><div id="sep" role="separator" tabindex="0"></div><canvas id="c"></canvas>').window;
    const pressable = ['b', 's', 'a', 'm', 'sep', 'c'].filter(id => keydownContextFor(document.getElementById(id), null).pressableFocused);
    assert.deepEqual(pressable, ['b', 's', 'm'], rule);
});

test('keydownIntent moves the time cursor with arrows only while a track canvas has focus (R7)', () => {
    assert.deepEqual(keydownIntent(key('ArrowLeft', 'ArrowLeft'), { ...idle, trackCanvasFocused: true }), { kind: 'cursor-step', direction: -1 }, FOCUS_EXCEPTION);
    assert.deepEqual(keydownIntent(key('ArrowRight', 'ArrowRight'), { ...idle, trackCanvasFocused: true }), { kind: 'cursor-step', direction: 1 }, FOCUS_EXCEPTION);
    assert.equal(keydownIntent(key('ArrowLeft', 'ArrowLeft'), idle), null, `with no lane focused ← / → are the readout's, never the time cursor's. ${FOCUS_EXCEPTION}`);
    assert.equal(keydownIntent(key('x', 'KeyX'), { ...idle, trackCanvasFocused: true }), null);
});

function focused(id: string, tagName: string, classes: string[] = []) {
    return { id, tagName, classList: { contains: (token: string) => classes.includes(token) } };
}

test('keydownContextFor derives the keyboard context from the focused element and the help', () => {
    assert.deepEqual(keydownContextFor({ ...focused('t0', 'CANVAS'), closest: (selector: string) => (selector === '.track-row-figure' ? {} : null) }, { hidden: true }), {
        helpOpen: false, textEntryFocused: false, pressableFocused: false, trackCanvasFocused: true,
    });
    assert.equal(keydownContextFor(focused('q', 'input'), null).textEntryFocused, true);
    assert.equal(keydownContextFor(null, { hidden: false }).helpOpen, true);
});

test('in Japanese the help writes what is done with the mouse and where in Japanese; only the keys keep their names', () => {
    const KEYS = /\b(?:Space|Esc|Enter|Delete|Backspace|Shift|Ctrl|Alt|F1|[A-Z])\b/gu;
    const words = getStrings('ja');
    assert.deepEqual(SHORTCUT_ROWS.map(row => keyText(row, words)).filter(text => /[A-Za-z]/u.test(text.replace(KEYS, ''))), [], 'Rule: one language in the help. Fix: helpKeyWords in src/shared/i18n/strings.ts');
});
