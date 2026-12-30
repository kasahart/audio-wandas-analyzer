/**
 * The comparison's choice to lay two spectrograms over one another (runtime/compare/stageStack.ts, screens/compareStack.ts)
 * against a stand-in of the figure service: on until turned off (kept), with nothing on screen where the two cannot be laid over
 * one another; off, it asks for nothing; pressed, it declares
 * the two recordings in one lane with the Δ's keys, and writes what the picture says in the UI's words (the two
 * levels of the fading and how many rows stay are the picture's, never worked out here); a picture that says the two
 * are not laid over one another is drawn again a lane each, with the reason in words, and is not asked again until
 * the recordings or their answers are others; its mouse is every spectrogram's (screens/pictureFrame.ts).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import type { FigureDrawPayload, FigureDrawResult, FigureKey, FigureReadPayload } from '../shared/protocol/generated/backendProtocolSchema';
import { createStageStack, type StageStackAt } from '../webview/runtime/compare/stageStack';
import { keyRouterFor } from '../webview/shell/keyRouter';
import { figurePage, type FigurePage, pictureGestures } from './helpers/figureStandIn';

const key = (name: string): FigureKey => ({ key: name, state: 'usable', version: name });
const of = (compare = 'image-c'): StageStackAt => ({ of: {
    base: { path: '/d/fan-01.wav', image: key('image-b'), name: 'fan-01.wav', colour: '#3b82f6' },
    compare: { path: '/d/fan-09.wav', image: key(compare), name: 'fan-09.wav', colour: '#d4b20f' },
    fade: { compare: key('spectrum-c'), base: [key('spectrum-b')] },
} });
const AXIS = { quantity: 'level' as const, unit: 'FS', reference: 1, referenceLabel: 'dBFS', calibration: 'uncalibrated' as const, xScale: 'linear' as const, yScale: 'log' as const, y: 'frequency' };
const RANGE = { x: [0, 2], y: [20, 4000], colour: [-100, 0] };
const image = (line: string, role: string, name: string) => ({ line, role, key: name, columnEdges: [0, 1, 2], rowEdges: [20, 200, 2000, 4000], cells: [[-50, -50], [-40, -40], [-30, -30]] });
/** The stand-in's picture of a draw: the lane laid over one another (two of three rows stay), a lane each, or why it is not laid. */
function picture(draw: FigureDrawPayload, status: string): FigureDrawResult {
    const echo = { status: 'picture' as const, figureId: draw.figureId, generation: draw.generation, requestNumber: draw.requestNumber, pictureId: `p${draw.generation}`, dataId: `d${draw.generation}`, headlines: [], members: { shown: { used: [], n: 0, excluded: [] }, combined: { used: [], n: 0, excluded: [] }, calibration: 'uncalibrated' as const, lines: [] } };
    const lanes = draw.spec.lanes.map(lane => {
        if (!lane.fade) return { id: lane.id, kind: 'image', lines: [], guides: [], axis: AXIS, range: RANGE, whole: RANGE, image: image(lane.lines[0].id, lane.lines[0].role ?? '', 'key' in lane.lines[0].of ? lane.lines[0].of.key ?? '' : '') };
        if (status !== 'drawn') return { id: lane.id, lines: [], guides: [], axis: AXIS, stack: { status } };
        return { id: lane.id, kind: 'image', lines: [], guides: [], axis: AXIS, range: RANGE, whole: RANGE, image: image('compare1', 'compare1', 'image-c'), stack: { status: 'drawn', gone: 3, full: 9, rows: [0, 1, -0.5], under: image('base1', 'base', 'image-b') } };
    });
    return { ...echo, lanes } as FigureDrawResult;
}
function made(language = 'en', on = false) {
    const page: FigurePage = figurePage();
    const mouse = pictureGestures();
    const told = { kept: on, rerenders: 0, hints: [] as string[], over: [] as Array<[string, number | undefined]> };
    const stack = createStageStack({ document: page.document, strings: getStrings(language), figures: page.answers, hint: text => { told.hints.push(text); }, kept: { on: () => told.kept, set: next => { told.kept = next; } }, rerender: () => { told.rerenders += 1; }, gestures: mouse.gestures, pictureHint: () => 'the mouse on a spectrogram', layOver: (path, slot) => { told.over.push([path, slot]); }, conditions: () => 'Input → HPF 200 Hz · Region All' });
    page.host.append(stack.button, stack.section);
    const note = (): string => stack.section.querySelector('[data-stage-stack-note]')?.textContent ?? '';
    /** The draws asked since the last look, each answered as `status`; their lanes' ids. */
    const drawn = (status = 'drawn'): string[][] => page.draws().map(draw => { const payload = draw.message.payload as FigureDrawPayload; draw.answer(picture(payload, status)); return payload.spec.lanes.map(lane => lane.id); });
    return { page, stack, told, note, drawn, mouse };
}

test('turned off, the choice asks for nothing, and is not offered where there is nothing to offer', () => {
    const { stack, told, drawn } = made();
    stack.paint(of());
    assert.deepEqual([stack.wants(false), stack.button.hidden, stack.button.getAttribute('aria-pressed'), stack.section.hidden], [false, false, 'false', true]);
    assert.deepEqual(drawn(), [], 'no picture is asked while it is off');
    assert.equal(stack.button.textContent, 'Overlay spectrograms');
    stack.paint(null);
    assert.equal(stack.button.hidden, true);
    stack.act('stage-stack');
    assert.deepEqual([stack.wants(true), told.kept, told.rerenders], [true, true, 1], 'a press turns it on, keeps that and has the comparison painted again');
    assert.equal(stack.act('stage-diff'), false, 'another button\'s press is not its');
});

test('kept on, the two are laid over one another with no press; where they cannot be, there is no box and no word, and nothing is tried again', () => {
    const { stack, told, drawn } = made('en', true);
    stack.paint(of());
    assert.deepEqual([stack.section.hidden, stack.button.getAttribute('aria-pressed')], [false, 'true']);
    assert.deepEqual(drawn('drawn'), [['stack']]);
    assert.equal(stack.section.dataset.stack, 'drawn');
    // Turned off by the button, it is kept off.
    stack.act('stage-stack');
    stack.paint(of());
    assert.deepEqual([told.kept, stack.section.hidden], [false, true]);

    const other = made('en', true);
    other.stack.paint(of());
    assert.deepEqual(other.drawn('other-reference'), [['stack']]);
    const none = [true, '', 'false', 'Overlay spectrograms'];
    const shows = (): unknown[] => [other.stack.section.hidden, other.stack.section.dataset.stack, other.stack.button.getAttribute('aria-pressed'), other.stack.button.textContent];
    other.stack.paint(of());
    assert.deepEqual([shows(), other.drawn()], [none, []], 'Rule: on by itself, the choice shows nothing where the two cannot be laid over one another (docs/display-rules.md R6). Fix: quiet in src/webview/runtime/compare/stageStack.ts');
    // With other answers (a step bypassed) they are tried again out of sight: no box comes and goes; drawn, they stand there.
    other.stack.paint(of('image-d'));
    assert.deepEqual([shows(), other.drawn('other-reference')], [none, [['stack']]], 'Rule: no box that comes and goes with every step (docs/display-rules.md R6). Fix: doubted in src/webview/runtime/compare/stageStack.ts');
    other.stack.paint(of('image-d'));
    assert.deepEqual(shows(), none);
    other.stack.paint(of('image-f'));
    const painted = other.told.rerenders;
    assert.deepEqual([shows(), other.drawn('drawn'), other.told.rerenders], [none, [['stack']], painted + 1]);
    other.stack.paint(of('image-f'));
    assert.deepEqual(shows(), [false, 'drawn', 'true', 'Overlay spectrograms']);
    other.stack.paint(of('image-g'));
    other.drawn('other-reference');
    other.stack.paint(of('image-g'));
    for (const at of [{ none: 'roles' }, { none: 'group' }] as const) { other.stack.paint(at); assert.deepEqual(shows(), none); }
    // Of other lengths: known beforehand, so not even asked for.
    const unlike: StageStackAt = { ...of('image-e'), unlike: true };
    other.stack.paint(unlike);
    assert.deepEqual([other.stack.wants(true), shows(), other.drawn()], [false, none, []]);
    // A press asks: why not is said, and the two are shown a lane each.
    other.stack.act('stage-stack');
    other.stack.paint(unlike);
    assert.deepEqual([other.told.kept, other.stack.wants(true), other.stack.section.hidden], [true, true, false]);
    other.drawn('other-length');
    assert.equal(other.stack.section.dataset.stack, 'apart:other-length');
});

test('pressed: both recordings in one lane, and the row says who is under and over, the picture\'s two levels, how many rows stay and that faint is not silent', () => {
    const { page, stack, note, drawn } = made();
    stack.act('stage-stack');
    stack.paint(of());
    const [draw] = page.draws();
    const payload = draw.message.payload as FigureDrawPayload;
    assert.deepEqual(payload.spec.lanes.map(lane => [lane.id, lane.kind, lane.lines.map(line => line.role), lane.fade]), [['stack', 'image', ['base', 'compare1'], { compare: 'spectrum-c', base: ['spectrum-b'] }]]);
    assert.equal(note(), 'Computing the two spectrograms…');
    assert.equal(stack.section.dataset.stack, 'waiting');
    draw.answer(picture(payload, 'drawn'));
    assert.equal(stack.section.dataset.stack, 'drawn');
    assert.equal(note(), 'fan-01.wav under, fan-09.wav over · |Δ| ≤ 3 dB: faint grey · ≥ 9 dB: full strength, in the colour of the higher one · Faint is not silent: a brief difference can hide there');
    assert.equal(stack.section.querySelector<HTMLElement>('[data-action="stage-stack-png"]')?.hidden, false);
    assert.equal(stack.button.getAttribute('aria-pressed'), 'true');
    // Painted again with the same recordings: the same picture, nothing asked again.
    stack.paint(of());
    assert.deepEqual(drawn(), []);
    // Pressed again: the picture and its words go.
    stack.act('stage-stack');
    stack.paint(of());
    assert.deepEqual([stack.section.hidden, stack.section.dataset.stack, stack.section.querySelector('canvas')], [true, '', null]);
});

test('the part zoomed to stays while one of the two is the same, also turned off and on; two others are shown whole', () => {
    const { page, stack, drawn } = made('en', true);
    const at = (base: string, compare: string, image: string): StageStackAt => { const { of: two } = of(image) as { of: Parameters<typeof JSON.stringify>[0] }; return { of: { ...two, base: { ...two.base, name: base }, compare: { ...two.compare, name: compare } } }; };
    const views = (): unknown[] => page.draws().map(draw => { const payload = draw.message.payload as FigureDrawPayload; draw.answer(picture(payload, 'drawn')); return payload.view?.x ?? [null, null]; });
    stack.paint(at('fan-01.wav', 'fan-09.wav', 'c1'));
    drawn();
    const canvas = stack.section.querySelector('canvas')!;
    canvas.dispatchEvent(new page.window.WheelEvent('wheel', { ctrlKey: true, deltaY: -240, clientX: 200, clientY: 100, bubbles: true, cancelable: true }));
    const [zoomed] = views();
    assert.notDeepEqual(zoomed, [null, null], 'Ctrl+wheel zooms');
    stack.paint(null);
    stack.paint(at('fan-01.wav', 'fan-04.wav', 'c2'));
    assert.deepEqual(views(), [zoomed], 'another beside the same base: the same part');
    stack.paint(null);
    stack.paint(at('pump-1.wav', 'pump-2.wav', 'c3'));
    assert.deepEqual(views(), [[null, null]], 'Rule: a zoom is of the recordings it was set on. Fix: show in src/webview/screens/compareStack.ts');
});

test('the same words in Japanese carry the same numbers', () => {
    const { stack, note, drawn } = made('ja');
    stack.paint(of());
    assert.equal(stack.button.textContent, 'スペクトログラムを重ねる');
    stack.act('stage-stack');
    stack.paint(of());
    drawn();
    assert.equal(note(), '下：fan-01.wav、上：fan-09.wav · |Δ| ≤ 3 dB：薄い灰色 · ≥ 9 dB：元の濃さ、大きいほうの色 · 薄い所も無音ではありません。一瞬だけの違いは隠れることがあります');
    // On, the button keeps its words, which name what is on, and is drawn pressed, as the toggles beside it.
    assert.deepEqual([stack.button.textContent, stack.button.getAttribute('aria-pressed')], ['スペクトログラムを重ねる', 'true'], 'Rule: Overlay spectrograms looks different on and off, as its neighbours do. Fix: paint in src/webview/runtime/compare/stageStack.ts.');
    stack.act('stage-stack');
    stack.paint(of());
    assert.equal(stack.button.getAttribute('aria-pressed'), 'false');
});

for (const [status, why] of [
    ['other-length', 'the two recordings are of different lengths (a region compares the same stretch of both)'],
    ['other-axis', 'their sampling rates (their frequency points) differ'],
    ['other-reference', 'their unit, reference or channel count differs'],
    ['no-delta', 'there is no Δ of the two to fade them by'],
] as const) {
    test(`a picture that says the two are not laid over one another (${status}) is drawn again a lane each, with the reason in words, and not asked again for the same recordings`, () => {
        const { stack, note, drawn } = made();
        stack.act('stage-stack');
        stack.paint(of());
        assert.deepEqual(drawn(status), [['stack']]);
        assert.equal(stack.section.dataset.stack, `apart:${status}`);
        assert.equal(note(), `Not laid over one another: ${why}. Shown one above the other, as they are.`);
        // Drawn again as the comparison shows images: the base's lane above the compared one's.
        assert.deepEqual(drawn(status), [['image-base1', 'image-compare1']]);
        assert.equal(note(), `Not laid over one another: ${why}. Shown one above the other, as they are.`);
        stack.paint(of());
        assert.deepEqual(drawn(status), [], 'the same recordings and answers: not asked again');
        // Another recording compared: laid over one another is tried again.
        stack.paint(of('image-d'));
        assert.deepEqual(drawn('drawn'), [['stack']]);
        assert.equal(stack.section.dataset.stack, 'drawn');
    });
}

test('with no two recordings to lay over one another the row says what is missing, and nothing is drawn', () => {
    const { stack, note, drawn } = made();
    stack.act('stage-stack');
    stack.paint({ none: 'roles' });
    assert.equal(note(), 'Nothing to lay over one another: choose a base and a recording to compare.');
    stack.paint({ none: 'group' });
    assert.equal(note(), 'Nothing to lay over one another: the base is a group of recordings, which has no one spectrogram.');
    assert.equal(stack.section.dataset.stack, 'none:group');
    assert.deepEqual(drawn(), []);
    assert.equal(stack.section.querySelector<HTMLElement>('[data-action="stage-stack-png"]')?.hidden, true);
});

test('the mouse on the two laid over one another is a track\'s: a drag places the frame, a drag on it moves it, a click is heard from there, an Alt+drag zooms (R13)', () => {
    const rule = 'Rule: a spectrogram answers the same gestures on every screen (docs/display-rules.md R13). Fix: screens/pictureFrame.ts, FigureOptions.picksRange';
    const { page, stack, drawn, mouse } = made();
    stack.act('stage-stack');
    stack.paint(of());
    drawn();
    const canvas = stack.section.querySelector<HTMLCanvasElement>('canvas[data-figure]');
    assert.ok(canvas);
    canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 600, height: 240, right: 600, bottom: 240, x: 0, y: 0, toJSON: () => ({}) });
    const drag = (from: [number, number], to: [number, number], keys: MouseEventInit = {}): void => {
        page.mouse(canvas, 'mousedown', ...from, keys);
        page.mouse(canvas, 'mousemove', ...to, { buttons: 1, ...keys });
        page.mouse(canvas, 'mouseup', ...to, keys);
    };
    drag([200, 60], [300, 120]);
    const [name, region, band] = mouse.told[0] as [string, { start: number; end: number }, [number, number]];
    assert.equal(name, 'framed', rule);
    assert.ok(region.start > 0 && region.end > region.start && region.end < 2 && band[0] > 20 && band[1] > band[0], `${rule}: ${JSON.stringify(mouse.told)}`);
    assert.deepEqual(page.draws(), [], 'a plain drag zooms nothing');
    // The frame there now: a drag from its inside moves it whole, by as much in time as the pointer went.
    Object.assign(mouse.held, { region, band: { low: band[0], high: band[1] } });
    drag([250, 90], [280, 90]);
    const [moved, to, , part] = mouse.told[1] as [string, { start: number; end: number }, unknown, object];
    assert.equal(moved, 'moved', rule);
    assert.deepEqual(part, { left: false, right: false, top: false, bottom: false });
    assert.ok(to.start > region.start && Math.abs((to.end - to.start) - (region.end - region.start)) < 1e-9, `${rule}: ${JSON.stringify(to)}`);
    page.mouse(canvas, 'mousemove', 450, 90, { buttons: 0 });
    page.mouse(canvas, 'mousedown', 450, 90);
    page.mouse(canvas, 'mouseup', 450, 90);
    for (let reads = page.reads(); reads.length; reads = page.reads()) for (const read of reads) { const asked = read.message.payload as FigureReadPayload; read.answer({ status: 'outside', figureId: asked.figureId, pictureId: asked.pictureId, requestNumber: asked.requestNumber, lane: 'stack' }); }
    const [touched, recording, seconds] = mouse.told[2] as [string, string, number];
    assert.deepEqual([touched, recording], ['touched', '/d/fan-09.wav'], `${rule}: the compared recording is heard`);
    assert.ok(seconds > region.end && seconds < 2, String(seconds));
    drag([200, 60], [300, 120], { altKey: true });
    assert.equal(mouse.told.length, 3, rule);
    assert.equal(page.draws().length, 1, `${rule}: an Alt+drag is the box zoom`);
});

test('the recordings with a line that are not in the picture are named above it, and one can be laid over the base (R6)', () => {
    const { page, stack, told, drawn } = made('ja');
    const row = stack.section.querySelector<HTMLElement>('[data-stage-stack-missing]')!;
    const buttons = (): HTMLElement[] => [...row.querySelectorAll<HTMLElement>('[data-action="stage-stack-with"]')];
    const press = (button: HTMLElement): void => { stack.act('stage-stack-with', button); };
    const at = (names: string[], full: string[] = []): StageStackAt => ({ ...of(), missing: { recordings: names.map(name => ({ path: `/in/${name}`, name, slotted: name.startsWith('2 ') })), full: full.map((name, index) => ({ slot: index + 1, name })) } });
    stack.act('stage-stack');
    stack.paint(at([]));
    drawn();
    assert.equal(row.hidden, true, 'nothing is missing: no row');
    // One, a compare slot free: a press lays it over the base.
    stack.paint(at(['fan-04.wav']));
    assert.deepEqual([row.hidden, row.textContent], [false, 'スペクトログラムにない録音: fan-04.wavこの録音と重ねる']);
    press(buttons()[0]);
    assert.deepEqual(told.over, [['/in/fan-04.wav', undefined]]);
    // None free: whose place it takes is chosen; a recording that has a slot of its own needs none.
    stack.paint(at(['fan-04.wav'], ['a.wav', 'b.wav', 'c.wav']));
    assert.deepEqual(buttons().map(item => item.textContent), ['比較 1 の a.wav と替える', '比較 2 の b.wav と替える', '比較 3 の c.wav と替える']);
    press(buttons()[1]);
    assert.deepEqual(told.over.at(-1), ['/in/fan-04.wav', 2]);
    // Many: two are named, the rest counted, and every one is in the menu.
    stack.paint(at(['2 b.wav', 'fan-04.wav', 'fan-05.wav', 'fan-06.wav'], ['a.wav', 'b.wav', 'c.wav']));
    assert.equal(row.querySelector('.stack-missing-words')?.textContent, 'スペクトログラムにない録音: 2 b.wav、fan-04.wav ほか 2 本');
    assert.equal(buttons().length, 4);
    press(buttons()[0]);
    assert.deepEqual(told.over.at(-1), ['/in/2 b.wav', undefined], 'it is compared from its own slot');
    const count = told.over.length;
    press(buttons()[1]);
    assert.equal(told.over.length, count, 'a press with no slot free asks whose place first');
    press(buttons()[2]);
    assert.deepEqual(told.over.at(-1), ['/in/fan-04.wav', 3]);
    assert.equal(page.draws().length, 0, 'the words alone ask for no picture');
});

test('a narrow window\'s line keeps what changes how the picture is read; the two levels move under How to read (R6)', () => {
    const { stack, drawn } = made('ja');
    const text = (selector: string): string => stack.section.querySelector(selector)?.textContent ?? '';
    stack.act('stage-stack');
    const at = of() as Extract<StageStackAt, { of: unknown }>;
    stack.paint({ ...at, of: { ...at.of, base: { ...at.of.base, short: '0 fan-01.wav' }, compare: { ...at.of.compare, short: '1 fan-09.wav' } } });
    assert.equal(stack.section.dataset.brief, 'false', 'the words of a wait are shown at any width');
    drawn();
    assert.equal(text('[data-stage-stack-short]'), '薄くても無音ではない｜上 1 fan-09.wav・下 0 fan-01.wav');
    assert.match(text('[data-stage-stack-levels]'), /≤ 3 dB.*≥ 9 dB/u);
    assert.equal(stack.section.dataset.brief, 'true');
});

test('one Esc closes the open menu alone, before a key context behind it; a menu on a screen not shown takes no key (D17)', () => {
    const { stack, drawn, page } = made('en');
    const window = page.document.defaultView!;
    let behind = 0;
    const remove = keyRouterFor(window).add({ layer: 'stage', keydown: () => { behind++; return true; } });
    const escape = (): void => { page.document.body.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); };
    stack.act('stage-stack');
    stack.paint(of());
    drawn();
    const how = stack.section.querySelector<HTMLDetailsElement>('[data-stage-stack-how]')!;
    const rule = 'Rule: one Esc closes one thing (docs/design-spec.md D17). Fix: the key context in stageStack.ts';
    how.open = true;
    escape();
    assert.deepEqual([how.open, behind], [false, 0], rule);
    escape();
    assert.equal(behind, 1, rule);
    how.open = true;
    stack.section.hidden = true;
    escape();
    assert.equal(behind, 2, rule);
    stack.section.hidden = false;
    stack.dispose();
    escape();
    assert.equal(behind, 3, 'taken off with the comparison');
    remove();
});
