import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { ARRANGE_STOPS, arrangeStopName, createArrangeSwitch, neighbourStop, type ArrangeStop } from '../webview/runtime/arrange/arrangeSwitch';
import { keyRouterFor } from '../webview/shell/keyRouter';

const STR = getStrings('en');
const FIX = 'Fix: src/webview/runtime/arrange/arrangeSwitch.ts';

function page(start: ArrangeStop, refusals: Partial<Record<ArrangeStop, string>> = {}) {
    const dom = new JSDOM('<!doctype html><body><div id="app"><div id="selection-toolbar"><button id="add"></button></div><input id="field"></div><footer id="app-footer"></footer></body>');
    const { window } = dom;
    const state = { current: start, refusals, gone: [] as ArrangeStop[], said: [] as string[], covered: false };
    const switcher = createArrangeSwitch({
        document: window.document, window: window, strings: STR, keys: keyRouterFor(window), row: window.document.getElementById('selection-toolbar')!,
        current: () => state.current, refused: stop => state.refusals[stop] ?? null,
        drag: () => undefined, go: stop => { state.gone.push(stop); state.current = stop; },
        say: text => state.said.push(text), covered: () => state.covered,
    });
    const stop = (name: ArrangeStop): HTMLButtonElement => window.document.querySelector<HTMLButtonElement>(`#arrange-switch [data-stop="${name}"]`)!;
    const key = (name: string, target: Element = window.document.body, init: KeyboardEventInit = {}): boolean => {
        const event = new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init });
        target.dispatchEvent(event);
        return event.defaultPrevented;
    };
    const checked = (): string[] => ARRANGE_STOPS.filter(name => stop(name).getAttribute('aria-checked') === 'true');
    return { window, state, switcher, stop, key, checked };
}

test('the switch\'s stops are named in the UI\'s words, in both languages, in the order of what they are for: find, examine, follow', () => {
    assert.deepEqual(ARRANGE_STOPS.map(stop => arrangeStopName(stop, STR)), ['Table', 'Tiles', 'Distribution', 'Tracks', 'Compare', 'Trend']);
    assert.deepEqual(ARRANGE_STOPS.map(stop => arrangeStopName(stop, getStrings('ja'))), ['表', '図一覧', '分布', '並べる', '重ねる', '推移']);
});

test('the help heads its sections with the switch\'s names, and no Japanese word of the screen calls an arrangement by an old one', () => {
    for (const lang of ['en', 'ja'] as const) {
        const strings = getStrings(lang);
        const hint = `Rule: an arrangement has one name on the whole screen, the switch's. Fix: src/shared/i18n/strings.ts helpSection… (${lang})`;
        assert.equal(strings.helpSectionLanes, arrangeStopName('tracks', strings), hint);
        assert.equal(strings.helpSectionCompare, arrangeStopName('compare', strings), hint);
        for (const stop of ['table', 'tiles'] as const) assert.ok(strings.helpSectionEntry.includes(arrangeStopName(stop, strings)), `${hint}: ${strings.helpSectionEntry}`);
    }
    const old = Object.entries(getStrings('ja')).filter(([, text]) => typeof text === 'string' && /比較解析|比較台|一覧の行/u.test(text)).map(([key]) => key);
    assert.deepEqual(old, [], 'Rule: 「重ねる」 and 「表」, never 「比較解析」, 「比較台」 or 「一覧の行」. Fix: src/shared/i18n/strings.ts');
});

test('the next stop is the nearest one that can be gone to', () => {
    const usable = (off: ArrangeStop[]) => (stop: ArrangeStop): boolean => !off.includes(stop);
    assert.equal(neighbourStop('table', 1, usable([])), 'tiles');
    assert.equal(neighbourStop('compare', 1, usable(['trend'])), null, `a stop that cannot be gone to is not gone to by a key. ${FIX} neighbourStop`);
    assert.equal(neighbourStop('distribution', 1, usable(['tracks'])), 'compare', 'a stop that cannot be gone to is passed over');
    assert.equal(neighbourStop('trend', 1, usable([])), null);
});

test('the switch stands at the end of the file buttons\' row as a group of radio buttons: the stop shown is the checked one and the only tab stop', () => {
    const p = page('table');
    const nav = p.window.document.getElementById('arrange-switch')!;
    assert.equal(nav.parentElement?.id, 'selection-toolbar', `Rule: the switch is always at the top, in the row of the file buttons. ${FIX} createArrangeSwitch`);
    assert.equal(nav.nextElementSibling, null, 'nothing to its right moves it');
    assert.deepEqual([...nav.querySelectorAll('.arrange-head')].map(head => [head.textContent, head.nextElementSibling, head.previousElementSibling?.className]), [['Find', p.stop('table'), 'arrange-plate'], ['Examine', p.stop('tracks'), 'arrange-line'], ['Follow', p.stop('trend'), 'arrange-line']], `each group is headed by what it is for. ${FIX} HEADS`);
    assert.ok(ARRANGE_STOPS.every(stop => p.stop(stop).querySelector('svg[aria-hidden="true"]')), 'each stop has a picture, which a screen reader does not say');
    assert.equal(nav.getAttribute('aria-label'), 'Arrangement');
    assert.equal(nav.querySelector('[role="radiogroup"]')?.getAttribute('aria-label'), 'Arrangement');
    assert.deepEqual(p.checked(), ['table']);
    assert.deepEqual(ARRANGE_STOPS.map(stop => p.stop(stop).tabIndex), [0, -1, -1, -1, -1, -1]);
    assert.equal(nav.dataset.stop, 'table');
    // The screen moved by another control (a toolbar button, Esc): the switch follows when told.
    p.state.current = 'compare';
    p.switcher.sync();
    assert.deepEqual(p.checked(), ['compare']);
    assert.equal(p.stop('compare').tabIndex, 0);
});

test('a press on a stop goes there and says its name; the stop already shown does nothing', () => {
    const p = page('table');
    p.stop('tiles').click();
    assert.deepEqual(p.state.gone, ['tiles']);
    assert.deepEqual(p.checked(), ['tiles']);
    assert.deepEqual(p.state.said, ['Tiles'], 'Rule: a change of arrangement by a key is said to a screen reader (the focus may be anywhere)');
    p.stop('tiles').click();
    assert.deepEqual(p.state.gone, ['tiles']);
});

test('the click that ends a drag of the plate is no press on a stop; a press right after it is, however busy the page is', () => {
    const p = page('table');
    const send = (type: string, target: Element, clientX = 0, buttons = 0): void => { target.dispatchEvent(new p.window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons, clientX })); };
    send('pointerdown', p.stop('table'), 0, 1);
    send('pointermove', p.stop('table'), 40, 1);
    send('pointerup', p.stop('table'), 40);
    p.state.gone.length = 0;
    send('click', p.stop('tiles'), 40);
    assert.deepEqual(p.state.gone, [], `the drag's own click goes nowhere. ${FIX} afterDrag`);
    // No timer has run since (the page draws the arrangement the drag went to).
    send('pointerdown', p.stop('tracks'));
    send('pointerup', p.stop('tracks'));
    send('click', p.stop('tracks'));
    assert.deepEqual(p.state.gone, ['tracks'], `Rule: a press on a stop is never lost. ${FIX} onDown`);
});

test('a press let go outside the switch is over: the pointer coming back with no button held drags nothing', () => {
    const p = page('table');
    const send = (type: string, clientX: number, buttons: number): void => { p.stop('table').dispatchEvent(new p.window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons, clientX })); };
    send('pointerdown', 0, 1);
    send('pointermove', 40, 0);
    send('pointermove', 80, 0);
    assert.equal(p.window.document.querySelector('.is-dragging'), null, `Rule: a drag lasts while the button is held. ${FIX} onMove`);
});

test('a press let go elsewhere on the page is over: a later drag of something else that crosses the switch changes nothing', () => {
    const p = page('table');
    const send = (type: string, target: Element, clientX: number, buttons: number): void => { target.dispatchEvent(new p.window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons, clientX })); };
    const elsewhere = p.window.document.getElementById('add')!;
    const why = `Rule: only a press that began on the switch drags its plate. ${FIX} onElsewhere`;
    send('pointerdown', p.stop('table'), 0, 1);
    send('pointerup', elsewhere, 1, 0);
    send('pointermove', p.stop('table'), 80, 1);
    assert.equal(p.window.document.querySelector('.is-dragging'), null, why);
    // Let go where the page is not told of it: the next press elsewhere ends it.
    send('pointerdown', p.stop('table'), 0, 1);
    send('pointerdown', elsewhere, 0, 1);
    send('pointermove', p.stop('table'), 80, 1);
    send('pointerup', p.stop('tiles'), 80, 0);
    assert.equal(p.window.document.querySelector('.is-dragging'), null, why);
    assert.deepEqual(p.state.gone, [], why);
});

test('a stop that cannot be gone to is dimmed, and pressed says why under the switch instead of going', () => {
    const p = page('tracks', { trend: 'Open a folder first.', table: 'Open a folder first.' });
    assert.equal(p.stop('trend').getAttribute('aria-disabled'), 'true');
    assert.equal(p.stop('trend').getAttribute('aria-description'), 'Open a folder first.', 'the reason is the dimmed stop\'s description');
    assert.equal(p.stop('tiles').hasAttribute('aria-disabled'), false);
    assert.equal(p.stop('tiles').dataset.hint, STR.hintArrangeTiles);
    p.stop('trend').click();
    assert.deepEqual(p.state.gone, [], `Rule: a dimmed stop does nothing but say why. ${FIX} request`);
    assert.deepEqual(p.state.said, ['Open a folder first.']);
    assert.equal(p.switcher.inspect().note, 'Open a folder first.');
    assert.deepEqual(p.checked(), ['tracks']);
    // The reason goes away with the next arrangement gone to.
    p.stop('tiles').click();
    assert.equal(p.switcher.inspect().note, '');
    // Usable again (a folder opened): no longer dimmed, its own hint back.
    p.state.refusals = {};
    p.switcher.sync();
    assert.equal(p.stop('trend').hasAttribute('aria-disabled'), false);
    assert.equal(p.stop('trend').dataset.hint, STR.hintArrangeTrend);
});

test('[ and ] go to the stop on the left and on the right from anywhere but a text field, passing over a stop that cannot be gone to', () => {
    const p = page('distribution', { tracks: 'no' });
    assert.equal(p.key(']'), true);
    assert.deepEqual(p.state.gone, ['compare'], 'the dimmed Tracks is passed over');
    assert.equal(p.key('['), true);
    assert.equal(p.key('['), true);
    assert.equal(p.key('['), true);
    assert.deepEqual(p.state.gone, ['compare', 'distribution', 'tiles', 'table']);
    p.key('[');
    assert.deepEqual(p.state.gone, ['compare', 'distribution', 'tiles', 'table'], 'nothing is left of the first stop');
    // A bracket typed into a field is a character; with Ctrl it is someone else's shortcut; under the help it is the help's.
    const field = p.window.document.getElementById('field')!;
    assert.equal(p.key(']', field), false);
    assert.equal(p.key(']', p.window.document.body, { ctrlKey: true }), false);
    p.state.covered = true;
    assert.equal(p.key(']'), false);
    assert.deepEqual(p.state.gone, ['compare', 'distribution', 'tiles', 'table'], `Rule: [ and ] are keys of the switch only where no text is typed. ${FIX} its key context`);
});

test('on a focused stop the arrow keys choose the neighbour and take the focus along; elsewhere they are not the switch\'s', () => {
    const p = page('distribution');
    p.stop('distribution').focus();
    assert.equal(p.key('ArrowRight', p.stop('distribution')), true);
    assert.deepEqual(p.state.gone, ['tracks']);
    assert.equal(p.window.document.activeElement, p.stop('tracks'));
    assert.equal(p.key('ArrowLeft', p.stop('tracks')), true);
    assert.deepEqual(p.state.gone, ['tracks', 'distribution']);
    assert.equal(p.key('ArrowRight'), false, 'an arrow elsewhere (a plot, a lane) is not taken');
    assert.deepEqual(p.state.gone, ['tracks', 'distribution']);
});

test('disposed, the switch leaves the page and takes no key', () => {
    const p = page('table');
    p.switcher.dispose();
    assert.equal(p.window.document.getElementById('arrange-switch'), null);
    assert.equal(p.key(']'), false);
    assert.deepEqual(p.state.gone, []);
});
