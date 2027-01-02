import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import { roleName } from '../shared/gui/roleNames';
import { shownNames } from '../webview/runtime/common/nameParts';
import { barNameHtml, bottomControlsHtml, createBottomControls, typedStretch, type BottomControlsAction, type BottomControlsState } from '../webview/runtime/common/bottomControls';
import { keyRouterFor } from '../webview/shell/keyRouter';

const STR = getStrings('en');
const RULE = 'Rule: play and stop, how it plays, "touch plays" and the roles are at hand in one bar over the footer, the same in every arrangement, and shown nowhere else (docs/display-rules.md R1).';
const FIX = 'Fix: src/webview/runtime/common/bottomControls.ts';

const IDLE: BottomControlsState = { shown: true, playing: false, waiting: false, loop: false, follow: false, loopRefused: null, touchPlays: true, roles: [null, null, null, null], chain: null, region: null, band: null, through: { region: true, band: true }, without: false, event: null, bandSaid: null, at: null, earliest: 0, held: false };

function page(start: Partial<BottomControlsState> = {}) {
    const dom = new JSDOM('<!doctype html><body><div id="app"></div><footer id="app-footer"></footer></body>');
    const { window } = dom;
    const at: { state: BottomControlsState; acts: BottomControlsAction[]; behind: string[] } = { state: { ...IDLE, ...start }, acts: [], behind: [] };
    // A screen behind the bar that would take Space as its playback key.
    keyRouterFor(window).add({ layer: 'lanes', keydown: event => { at.behind.push(event.key); return true; } });
    const controls = createBottomControls({
        document: window.document, strings: STR, keys: keyRouterFor(window), before: window.document.getElementById('app-footer'),
        state: () => at.state, act: action => at.acts.push(action),
    });
    const $ = <T extends HTMLElement = HTMLElement>(selector: string): T => controls.element.querySelector<T>(selector)!;
    const set = (next: Partial<BottomControlsState>): void => { at.state = { ...at.state, ...next }; controls.sync(); };
    const key = (name: string, target: Element = window.document.body): boolean => {
        const event = new window.KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event.defaultPrevented;
    };
    return { window, at, controls, $, set, key };
}

test('the bar says how it plays in words, in both languages, and holds the four roles by their numbers', () => {
    const words = (language: string): string[] => {
        const dom = new JSDOM(`<div>${bottomControlsHtml(getStrings(language))}</div>`);
        return [...dom.window.document.querySelectorAll('[data-action="play-mode"]')].map(button => button.textContent ?? '');
    };
    assert.deepEqual(words('en'), ['Repeat', 'Play through', 'Follow'], `${RULE} ${FIX} bottomControlsHtml`);
    assert.deepEqual(words('ja'), ['くり返す', '通して聴く', '追いかける']);
    const p = page();
    assert.deepEqual([...p.controls.element.querySelectorAll('[data-action="role-chip"] > b')].map(mark => mark.textContent), ['0', '1', '2', '3']);
    assert.equal(roleName(0, STR), 'Base');
    assert.equal(roleName(2, STR), 'Compare 2');
    assert.equal(roleName(4, STR), 'Compare', 'from the fourth compared on, no number (docs/display-rules/R05.md)');
});

test('the bar stands right above the footer as a toolbar, and is not shown while there is no recording', () => {
    const p = page({ shown: false });
    assert.equal(p.controls.element.nextElementSibling?.id, 'app-footer', `${RULE} ${FIX} createBottomControls`);
    assert.equal(p.controls.element.getAttribute('role'), 'toolbar');
    assert.equal(p.controls.element.getAttribute('aria-label'), 'Playback and roles');
    assert.equal(p.controls.element.hidden, true, 'no folder and no track: nothing to play, no bar');
    assert.equal(p.window.document.body.classList.contains('has-bottom-controls'), false);
    p.set({ shown: true });
    assert.equal(p.controls.element.hidden, false);
    assert.equal(p.window.document.body.classList.contains('has-bottom-controls'), true, 'the page leaves the bar its room (bottomStyles.ts --bottom-controls-height)');
});

test('the bar shows what the screens say: what plays, the loop, follow, touch plays, who has a role', () => {
    const p = page();
    assert.equal(p.$('.bc-play-word').textContent, 'Play');
    assert.equal(p.$('[data-action="play-chosen"]').getAttribute('aria-pressed'), 'false');
    assert.deepEqual(p.controls.inspect().modes, { repeat: false, through: true, follow: false }, 'without a loop playback runs on: Play through is the one pressed');
    p.set({ playing: true, loop: true, follow: true, touchPlays: false });
    assert.equal(p.$('.bc-play-word').textContent, 'Stop', `${RULE} While something sounds the button stops it and says so. ${FIX} sync`);
    assert.equal(p.$('.bc-play-mark').textContent, '■');
    assert.deepEqual(p.controls.inspect().modes, { repeat: true, through: false, follow: true });
    assert.equal(p.controls.inspect().touchPlays, false);
    p.set({ playing: false, waiting: true });
    assert.equal(p.$('.bc-play-mark').textContent, '…', 'a press waiting for its sound (made by the backend) says so');
    // The roles: a filled one names its recording (the end that tells it from the others kept whole), an empty one its role.
    p.set({ waiting: false, roles: [{ name: 'fan_1500rpm_20260901_080000.wav', playing: false }, { name: 'fan_1500rpm_20260902_080000.wav', playing: true }, null, null] });
    assert.deepEqual(p.controls.inspect().roles, ['fan_1500rpm_20260901_080000.wav', 'fan_1500rpm_20260902_080000.wav', null, null]);
    assert.equal(p.$('[data-slot="0"] .bc-role-name').textContent, 'fan_1500rpm_20260901_080000.wav');
    assert.equal(p.$('[data-slot="0"] .bc-name-keep').textContent, '0901', 'the date, where the two names differ, stays in sight');
    assert.equal(p.$('[data-slot="0"]').getAttribute('aria-label'), '0 Base: fan_1500rpm_20260901_080000.wav');
    assert.equal(p.$('[data-slot="0"]').getAttribute('aria-pressed'), 'false');
    assert.equal(p.$('[data-slot="1"]').getAttribute('aria-pressed'), 'true', 'the role whose recording plays says so');
    assert.equal(p.$('[data-slot="2"]').classList.contains('is-empty'), true);
    assert.equal(p.$('[data-slot="2"] .bc-role-name').textContent, STR.roleBarCompare);
    assert.deepEqual([0, 1, 2, 3].map(slot => p.$(`[data-slot="${slot}"]`).hidden), [false, false, false, true], `Rule: of the empty compare roles only the first is offered. ${FIX} sync`);
    assert.equal(p.$('[data-slot="2"]').getAttribute('aria-label'), '2 Compare 2');
    assert.match(p.$('[data-slot="2"]').dataset.hint ?? '', /Role 2 \(Compare 2\) is empty/u);
    assert.match(p.$('[data-slot="1"]').dataset.hint ?? '', /Role 1 \(Compare 1\): fan_1500rpm_20260902_080000\.wav/u);
});

test('a choice the arrangement does not offer is dimmed, keeps showing its state, and its hint says why', () => {
    const p = page({ loop: false, loopRefused: STR.playModeTiles });
    for (const mode of ['repeat', 'through']) {
        const button = p.$(`[data-mode="${mode}"]`);
        assert.equal(button.getAttribute('aria-disabled'), 'true', `${RULE} ${FIX} sync (loopRefused)`);
        assert.equal(button.dataset.hint, STR.playModeTiles);
        assert.equal(button.hasAttribute('disabled'), false, 'it still takes the press, which says why (never a dead control)');
    }
    assert.equal(p.$('[data-mode="through"]').getAttribute('aria-pressed'), 'true');
    assert.equal(p.$('[data-mode="follow"]').hasAttribute('aria-disabled'), false);
    p.set({ loopRefused: null });
    assert.equal(p.$('[data-mode="repeat"]').hasAttribute('aria-disabled'), false);
    assert.equal(p.$('[data-mode="repeat"]').dataset.hint, STR.hintPlayModeRepeat);
});

test('every press is handed to the screens, once, as what it is; the bar keeps nothing itself', () => {
    const p = page({ chain: true, held: true });
    p.$('[data-action="play-chosen"]').click();
    for (const mode of ['repeat', 'through', 'follow']) p.$(`[data-mode="${mode}"]`).click();
    p.$('[data-action="touch-plays"]').click();
    p.$('[data-slot="3"]').click();
    p.$('[data-action="play-stop-back"]').click();
    const chain = p.$<HTMLInputElement>('[data-action="entry-tiles-chain"]');
    chain.checked = false;
    chain.dispatchEvent(new p.window.Event('change', { bubbles: true }));
    assert.deepEqual(p.at.acts, [
        { kind: 'play' }, { kind: 'mode', mode: 'repeat' }, { kind: 'mode', mode: 'through' }, { kind: 'mode', mode: 'follow' },
        { kind: 'touch' }, { kind: 'role', slot: 3 }, { kind: 'stop-back' }, { kind: 'chain', on: false },
    ], `${RULE} ${FIX} onClick / onChange`);
    assert.equal(p.controls.inspect().touchPlays, true, 'the switch shows the setting the screens hold, not the press');
});

test('Details holds what is used less: stopping back to the start while a track holds the playback, and the tiles\' chain only in Tiles', () => {
    const p = page();
    assert.equal(p.$('[data-bc-chain]').hidden, true, 'no tiles on screen: no chain to choose');
    assert.equal(p.$<HTMLButtonElement>('[data-action="play-stop-back"]').disabled, true, 'nothing to stop');
    p.set({ chain: false, held: true });
    assert.equal(p.$('[data-bc-chain]').hidden, false);
    assert.equal(p.$<HTMLInputElement>('[data-action="entry-tiles-chain"]').checked, false);
    assert.equal(p.$<HTMLButtonElement>('[data-action="play-stop-back"]').disabled, false);
    assert.equal(p.$('[data-bc-more] > summary').textContent, 'Details');
});

test('every control of the bar carries a footer hint, and each part that may leave the row for Details says how much it is needed', () => {
    for (const language of ['en', 'ja']) {
        const html = bottomControlsHtml(getStrings(language));
        const controls = html.match(/<(button|summary)\b[^>]*>/gu) ?? [];
        assert.ok(controls.length >= 10);
        // The roles' hints name their recording: written when the bar first follows the screens.
        for (const control of controls.filter(found => !found.includes('data-action="role-chip"'))) assert.match(control, / data-hint="[^"]+"/u, `${control} (${language}). ${FIX} bottomControlsHtml`);
    }
    const p = page();
    for (const slot of [0, 1, 2, 3]) assert.ok(p.$(`[data-slot="${slot}"]`).dataset.hint, 'a role\'s chip says what a press does');
    const keep = Object.fromEntries([...p.controls.element.querySelectorAll<HTMLElement>('[data-bc]')].map(item => [item.dataset.bc, item.dataset.keep]));
    assert.deepEqual(keep, { play: undefined, at: undefined, time: '30', modes: '20', touch: '10', roles: undefined, region: '50', band: '45' }, `Rule: Play / Stop and the roles never leave the row; the others go to Details the least needed first. ${FIX} bottomControlsHtml (data-keep)`);
});

test('Esc closes Details; Space and Enter on a focused control of the bar are that control\'s press, not the playback key of the screen behind', () => {
    const p = page();
    const more = p.$<HTMLDetailsElement>('[data-bc-more]');
    assert.equal(p.key('Escape'), false, 'closed: Esc is not the bar\'s');
    assert.deepEqual(p.at.behind, ['Escape']);
    more.open = true;
    assert.equal(p.key('Escape'), true);
    assert.equal(more.open, false, `${FIX} keydown`);
    assert.deepEqual(p.at.behind, ['Escape'], 'the Esc that closed Details did nothing else');
    const repeat = p.$('[data-mode="repeat"]');
    assert.equal(p.key(' ', repeat), false, 'left to the button (the browser presses it)');
    assert.equal(p.key('Enter', repeat), false);
    assert.deepEqual(p.at.behind, ['Escape'], `Rule: a focused button of the bar takes Space as its own press. ${FIX} keydown`);
    assert.equal(p.key(' '), false);
    assert.deepEqual(p.at.behind, ['Escape', ' '], 'elsewhere Space is the screen\'s, as before');
    p.controls.dispose();
    assert.equal(p.window.document.getElementById('bottom-controls'), null);
});

test('a role\'s recording is named by the parts that tell it from the others in the bar, wherever in the name they stand (#1462)', () => {
    const rule = 'Rule: names in the bar are told apart when cut (docs/design-spec.md, D21). Fix: nameParts in src/webview/runtime/common/nameParts.ts, barNameHtml in bottomControls.ts';
    const cut = (name: string, ...others: string[]): string => barNameHtml(name, shownNames([name, ...others]))
        .replace(/<span class="bc-name-(keep|gap|ext)(?: is-long)?">(.*?)<\/span>/gu, (_whole, kind: string, text: string) => (kind === 'keep' ? `[${text}]` : kind === 'gap' ? text : `<${text}>`));
    for (const [names, expected] of [
        [['anomaly_id_00_00000000.wav', 'normal_id_00_00000000.wav'], '[anomaly]_id_00_00000000<.wav>'],
        [['line1_fan_normal_run_01.wav', 'line1_fan_anomaly_run_01.wav'], 'line1_fan_[normal]_run_01<.wav>'],
        [['fan_1500rpm_20260901_080000.wav', 'fan_1500rpm_20260902_080000.wav'], 'fan_1500rpm_2026[0901]_080000<.wav>'],
        // Two ways of differing: both parts.
        [['Mic1_front_left_run001.wav', 'Mic1_front_left_run002.wav', 'Mic2_front_left_run001.wav'], '[Mic1]_front_left_ru[n001]<.wav>'],
        // A recording and its .wdf: the extension.
        [['fan_01.wav', 'fan_01.wdf'], '[fan_01.wav]'],
        [['a.wav'], '[a]<.wav>'],
    ] as const) assert.equal(cut(names[0], ...names.slice(1)), expected, rule);
    // The parts of two differences too wide together: a first word of more than four characters may give its end up, and only it.
    const long = (name: string, ...others: string[]): string[] => [...barNameHtml(name, shownNames([name, ...others])).matchAll(/is-long">(.*?)</gu)].map(found => found[1]);
    assert.deepEqual(long('fan_1500rpm_20260901.wav', 'fan_3000rpm_20260914.wav'), ['1500rpm'], rule);
    assert.deepEqual(long('Mic1_front_run001.wav', 'Mic2_front_run002.wav'), [], rule);
    assert.equal(cut('<i>.wav'), '[&lt;i&gt;]<.wav>', 'a name is text');
    assert.equal(barNameHtml('', shownNames([])), '', 'nothing chosen: no name');
});

test('a name is drawn anew only when it changes, whatever marks are in it', () => {
    const p = page(), roles = [{ name: 'O\'Brien "left" 1.wav', playing: false }, null, null, null];
    p.set({ roles });
    const drawn = p.$('[data-slot="0"] .bc-role-name').firstChild;
    p.set({ roles, playing: true });
    assert.equal(p.$('[data-slot="0"] .bc-role-name').firstChild, drawn, `${FIX} write`);
});

test('under Details the region and the band are typed as two numbers, set by the button or Enter, and taken off (D16)', () => {
    const p = page();
    const ends = (of: string): HTMLInputElement[] => [...p.controls.element.querySelectorAll<HTMLInputElement>(`[data-stretch="${of}"] input`)];
    const type = (of: string, from: string, to: string): void => { const [low, high] = ends(of); low.value = from; high.value = to; };
    type('region', '0.50', '1.50');
    p.$('[data-action="play-region-set"]').click();
    type('band', '2500', '4500');
    p.key('Enter', ends('band')[1]);
    assert.deepEqual(p.at.acts, [
        { kind: 'stretch', of: 'region', ends: { from: 0.5, to: 1.5 } }, { kind: 'stretch', of: 'band', ends: { from: 2500, to: 4500 } },
    ], `Rule: a region of 0.50 to 1.50 s and a band of 2500 to 4500 Hz are set without a drag (docs/design-spec.md D16). ${FIX} setStretch`);
    assert.deepEqual(p.at.behind, [], 'the keys typed there are not the screens\'');
    // What a drag on a plot set is in the fields; none is taken off where none is set.
    p.set({ region: null, band: { from: 50.1, to: 50.4 } });
    assert.deepEqual(ends('band').map(field => field.value), ['50.1', '50.4'], `Rule: a field says the band that is set, however narrow. ${FIX} writeStretch`);
    p.set({ region: { from: 1.23456, to: 2 }, band: null });
    assert.deepEqual(ends('region').map(field => field.value), ['1.235', '2']);
    assert.equal(p.$('[data-action="play-band-clear"]').hidden, true, 'nothing set, nothing to take off');
    assert.equal(p.$('[data-action="play-region-clear"]').hidden, false);
    // Set again as it stands, an end is the one that is set, not its rounding; ends closer together are written finer.
    p.at.acts.length = 0;
    p.$('[data-action="play-region-set"]').click();
    assert.deepEqual(p.at.acts, [{ kind: 'stretch', of: 'region', ends: { from: 1.23456, to: 2 } }], `${FIX} setStretch`);
    p.set({ region: { from: 3500.0001, to: 3500.0004 } });
    assert.deepEqual(ends('region').map(field => Number(field.value)), [3500.0001, 3500.0004], `${FIX} shownEnd`);
    p.at.acts.length = 0;
    p.$('[data-action="play-region-clear"]').click();
    assert.deepEqual(p.at.acts, [{ kind: 'stretch', of: 'region', ends: null }]);
    // Two numbers that are no stretch are said to be, and nothing is set.
    p.at.acts.length = 0;
    type('region', '2', '1');
    p.$('[data-action="play-region-set"]').click();
    assert.deepEqual(p.at.acts, []);
    assert.equal(p.$('[data-stretch="region"] .bc-stretch-wrong').hidden, false);
    for (const [from, to] of [['', '1'], ['a', '1'], ['-1', '1'], ['1', '1']]) assert.equal(typedStretch(from, to), null, `${from} to ${to}`);
    assert.deepEqual(typedStretch(' 0,5', '1'), { from: 0.5, to: 1 });
    assert.equal(p.$('[data-stretch="region"] .bc-stretch-wrong').textContent, STR.typedInvalid.replace('{least}', '0'));
    // With a track moved to before 0 s, a region may begin there; a band has no frequency below 0.
    p.set({ region: { from: -0.55, to: 3.5 }, earliest: -1 });
    p.at.acts.length = 0;
    type('region', '-0.55', '2');
    p.$('[data-action="play-region-set"]').click();
    assert.deepEqual(p.at.acts, [{ kind: 'stretch', of: 'region', ends: { from: -0.55, to: 2 } }], `${FIX} leastOf`);
    type('band', '-5', '100');
    p.$('[data-action="play-band-set"]').click();
    assert.equal(p.at.acts.length, 1, `${FIX} leastOf`);
});

test('the bar says beside ▶ whose sound it is, and at its end the region and the band it is heard through; a press on either opens the two numbers (R1)', () => {
    const p = page({ at: 'fan-09.wav', region: { from: 0.5, to: 1.5 }, band: { from: 2500, to: 4500 }, bandSaid: { text: '2.5–4.5 kHz', making: false } });
    const rule = 'Rule: what ▶ plays, over which time and through which band is read in the bar, and nowhere else has a ▶ of its own band (docs/display-rules.md R1).';
    assert.match(p.$('[data-bc="at"]').textContent ?? '', /fan-09\.wav/u, `${rule} ${FIX} sync`);
    assert.equal(p.$('[data-bc-band-said]').textContent, '2.5–4.5 kHz', `${rule} ${FIX} sync`);
    assert.equal(p.$('[data-bc-region-said]').textContent, '0:00.50 – 0:01.50', `${rule} The region as set, in seconds, not as far as the tracks have it. ${FIX} sync`);
    // A trigger's event sounding is heard over its own stretch: named so, with no × (it is no region), and the region again after it.
    p.set({ event: { from: 2, to: 2.2 } });
    assert.deepEqual([p.$('[data-bc="region"] .bc-chip-name').textContent, p.$('[data-bc-region-said]').textContent, p.$('[data-bc="region"] .bc-chip-x').hidden], [STR.chipEvent, '0:02.00 – 0:02.20', true], `${rule} ${FIX} sync`);
    p.set({ event: null });
    assert.deepEqual([p.$('[data-bc="region"] .bc-chip-name').textContent, p.$('[data-bc-region-said]').textContent, p.$('[data-bc="region"] .bc-chip-x').hidden], [STR.chipRegion, '0:00.50 – 0:01.50', false], `${rule} ${FIX} sync`);
    const more = p.$<HTMLDetailsElement>('[data-bc-more]');
    p.$('[data-action="play-band-open"]').click();
    assert.equal(more.open, true, `${rule} ${FIX} openStretch`);
    assert.equal(p.window.document.activeElement, p.$('[data-stretch="band"] input'), `${rule} ${FIX} openStretch`);
    p.at.acts.length = 0;
    p.$('[data-action="play-band-clear"]').click();
    assert.deepEqual(p.at.acts, [{ kind: 'stretch', of: 'band', ends: null }]);
    p.set({ band: null, bandSaid: null, region: null });
    assert.deepEqual(['region', 'band'].map(of => p.$(`[data-bc="${of}"] .bc-chip-x`).hidden), [true, true], `${rule} ${FIX} sync`);
});

test('what was typed under Details and not set is gone when it is opened again: it says what is set', () => {
    const p = page({ region: { from: 1, to: 2 } });
    const more = p.$<HTMLDetailsElement>('.bc-more'), field = p.$<HTMLInputElement>('[data-stretch="region"] [data-stretch-end="from"]');
    more.open = true;
    field.value = '1.5';
    more.open = false;
    more.dispatchEvent(new p.window.Event('toggle'));
    assert.equal(field.value, '1', `${FIX} onToggle`);
});

test('Details says that sounds play at the level they were recorded at (D22)', () => {
    assert.equal(page().$('[data-bc-pop] .bc-loudness').textContent, STR.soundAsRecorded);
});

test('the region and the band placed each have a check: off, the chip keeps its numbers and says it is not listened through', () => {
    const p = page();
    const check = (of: string): HTMLElement => p.$(`[data-action="play-${of}-through"]`);
    assert.deepEqual([check('region').hidden, check('band').hidden], [true, true], 'none placed: nothing to switch');
    p.set({ region: { from: 1, to: 2 }, band: { from: 1000, to: 2000 } });
    assert.deepEqual([check('region').hidden, check('region').getAttribute('aria-checked')], [false, 'true']);
    const said = p.$('[data-bc="region"] .bc-chip-said').textContent;
    check('region').click();
    p.set({ through: { region: false, band: true } });
    assert.equal(check('region').getAttribute('aria-checked'), 'false', `${RULE} ${FIX} sync`);
    assert.equal(p.$('[data-bc="region"] .bc-chip-said').textContent, said);
    assert.deepEqual(['region', 'band'].map(of => p.$(`[data-bc="${of}"]`).classList.contains('is-off')), [true, false]);
    check('region').click();
    assert.deepEqual(p.at.acts, [{ kind: 'through', of: 'region', on: false }, { kind: 'through', of: 'region', on: true }]);
    // A switches both, wherever the keys are but where something is typed.
    p.at.acts.length = 0;
    assert.equal(p.key('a'), true);
    p.key('A', p.$('[data-stretch="region"] input'));
    assert.deepEqual([p.at.acts, p.at.behind], [[{ kind: 'flip' }], ['A']], `${RULE} ${FIX} keydown`);
    // An event sounding is heard over its own stretch: there is nothing to switch.
    p.set({ event: { from: 1, to: 2 } });
    assert.deepEqual([check('region').hidden, p.$('[data-bc="region"]').classList.contains('is-off')], [true, false]);
});

test('a time cleared and written again around a change is measured once more: what has no room then goes to Details, not to a second line nobody sees', t => {
    const dom = new JSDOM('<!doctype html><body></body>'), { document } = dom.window;
    // (The bar asks which element has the focus when it moves what it holds.)
    const had = Object.getOwnPropertyDescriptor(globalThis, 'HTMLElement');
    Object.defineProperty(globalThis, 'HTMLElement', { value: dom.window.HTMLElement, configurable: true });
    t.after(() => { if (had) Object.defineProperty(globalThis, 'HTMLElement', had); else Reflect.deleteProperty(globalThis, 'HTMLElement'); });
    const watched = new Set<Element>(), seen = new Set<Element>();
    let measure = (): void => undefined;
    class Observer {
        constructor(told: () => void) { measure = () => { if (seen.size) { seen.clear(); told(); } }; }
        // (A browser tells of an element it did not observe yet, or of another size than last told: here no size ever
        // changes. Observing what is observed already does nothing.)
        observe(element: Element): void { if (!watched.has(element)) { watched.add(element); seen.add(element); } }
        unobserve(element: Element): void { watched.delete(element); seen.delete(element); }
        disconnect(): void { watched.clear(); seen.clear(); }
    }
    let state = IDLE;
    const controls = createBottomControls({ document, strings: STR, keys: keyRouterFor(dom.window), before: null, ResizeObserver: Observer as unknown as typeof ResizeObserver, state: () => state, act: () => undefined });
    const row = controls.element.querySelector<HTMLElement>('[data-bc-items]')!, time = controls.element.querySelector<HTMLElement>('#playback-display')!;
    // One line, but for a time written beside "touch plays": two.
    Object.defineProperty(row, 'scrollHeight', { get: () => (time.textContent && row.querySelector('[data-bc="touch"]') ? 60 : 28) });
    measure();
    state = { ...IDLE, playing: true };
    controls.sync();
    time.textContent = '0:01.20';
    assert.equal(controls.inspect().lines, 2);
    measure();
    assert.deepEqual([controls.inspect().lines, controls.inspect().more], [1, ['touch']], `Rule: the bar is one line; what has no room waits under Details (docs/display-rules.md R1). ${FIX} sync (observes the times afresh)`);
    controls.dispose();
});

test('an event that sounds is named in a chip as wide as it was, and the band\'s … has its place before its sound is made (#1556)', () => {
    const p = page(), region = p.$('[data-bc="region"]'), said = p.$('[data-bc-band-said]');
    region.getBoundingClientRect = () => ({ width: 72 }) as DOMRect;
    p.controls.sync();
    const rule = 'Rule: a start moves no button of the bar (docs/display-rules/R01.md). Fix: src/webview/runtime/common/bottomControls.ts sync';
    p.set({ event: { from: 1, to: 2 } });
    assert.deepEqual([region.style.width, region.classList.contains('is-held')], ['72px', true], rule);
    p.set({ event: null });
    assert.deepEqual([region.style.width, region.classList.contains('is-held')], ['', false], rule);
    Object.defineProperty(p.$('[data-bc-region-said]'), 'scrollWidth', { value: 123, configurable: true });
    p.set({ event: { from: 1, to: 2 } });
    assert.deepEqual([region.style.width, region.classList.contains('is-held')], ['', true], `Rule: an event's stretch is read whole, before the chip keeps its width (docs/display-rules/R01.md). Fix: src/webview/runtime/common/bottomControls.ts sync`);
    p.set({ event: null });
    p.set({ band: { from: 1000, to: 2000 }, bandSaid: { text: '1–2 kHz', making: true } });
    assert.equal(said.classList.contains('is-making'), true, rule);
    p.set({ bandSaid: { text: '1–2 kHz', making: false } });
    assert.equal(said.classList.contains('is-making'), false, rule);
});

test('beside the band placed stand its two ways of being heard, it alone or everything but it; with none placed they are not there', () => {
    const p = page();
    const group = p.$('.bc-chip-heard'), only = p.$('[data-action="play-band-only"]'), without = p.$('[data-action="play-band-without"]');
    const rule = 'Rule: the band alone or everything but it is chosen in the bar, where a band is placed (docs/display-rules.md R1). Fix: src/webview/runtime/common/bottomControls.ts chipHtml / sync';
    p.controls.sync();
    assert.equal(group.hidden, true, rule);
    p.set({ band: { from: 1000, to: 2000 } });
    assert.deepEqual([group.hidden, only.getAttribute('aria-pressed'), without.getAttribute('aria-pressed')], [false, 'true', 'false'], rule);
    p.set({ without: true });
    assert.deepEqual([only.getAttribute('aria-pressed'), without.getAttribute('aria-pressed')], ['false', 'true'], rule);
    without.click();
    only.click();
    assert.deepEqual(p.at.acts, [{ kind: 'without', on: true }, { kind: 'without', on: false }], rule);
});
