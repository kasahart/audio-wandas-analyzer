import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import type { SummaryTrendResult } from '../shared/protocol/generated/backendProtocolSchema';
import type { SummaryRequestMessage } from '../shared/protocol/summaryMessages';
import { entryScreenHtml } from '../webview/runtime/entry/entryTableHtml';
import { estimateText } from '../webview/runtime/common/estimateText';
import { createTrendPanel, farCells, planText, trendNotes, usualText } from '../webview/runtime/trend/trendPanel';
import { figurePage } from './helpers/figureStandIn';
import { useLightRoleColors } from '../shared/gui/roleColors';
import { TREND_CHANNELS_APART, trendChannelStyle } from '../shared/gui/trendChannelStyle';
import { movedView, panned, trendDiffSpec, trendHeight, trendImages, trendLaneIn, trendLanes, trendSpec, TREND_DIFF_LINE, type TrendImage } from '../webview/screens/trendFigure';

const STR = getStrings('en');
const FIX = 'Fix: src/webview/runtime/trend/trendPanel.ts';
const plan = { new: 0, changed: 0, unchanged: 0, failed: 0, missing: 0, absent: 0, secondsPerRow: null as number | null, jobs: 4 };
const line = (weighting: string, calibrated: boolean, key?: string, channel = 0): SummaryTrendResult['lines'][number] =>
    ({ ...(key ? { key } : {}), channel, weighting, unit: calibrated ? 'Pa' : '', ref: calibrated ? 2e-5 : 1, label: calibrated ? 'dB SPL' : 'dBFS', calibrated, count: key ? 3 : 1 });

test('before an update the view says how many recordings it would read, and for how long where a row was timed', () => {
    assert.equal(planText(STR, { ...plan, unchanged: 12, failed: 1 }), 'Summary is up to date (13 recordings)');
    assert.equal(planText(STR, { ...plan, new: 5, changed: 2 }), '7 recordings to read (5 new, 2 changed)', `${FIX}: no estimate before any row was timed`);
    // The backend's rule (summary_builds.py): rows × seconds of one process per row ÷ the processes they share.
    assert.equal(planText(STR, { ...plan, new: 1000, secondsPerRow: 2.4, jobs: 4 }), '1000 recordings to read (1000 new, 0 changed) · about 10 min');
    assert.equal(planText(STR, { ...plan, new: 2, secondsPerRow: 3, jobs: 8 }), '2 recordings to read (2 new, 0 changed) · about 3 s', 'two rows use two processes, not eight');
    assert.deepEqual([0.2, 89, 90, 5400, 86400].map(seconds => estimateText(STR, seconds)), ['1 s', '89 s', '2 min', '2 h', '24 h']);
});

test('what the trend leaves out is said with its count, and how the first names\' times were read', () => {
    const trend: SummaryTrendResult = {
        lines: [line('A', false, 'k1'), line('A', true)], images: [], rows: 9, failed: 1, failures: [], untimed: 2, silent: 1, sourceChanged: 0, invalid: 0, bandsDiffer: 0,
        examples: [{ path: 'a_20260301.wav', time: '2026-03-01 00:00:00' }, { path: 'a_20260302.wav', time: '2026-03-02 00:00:00' }],
    };
    assert.equal(trendNotes(STR, trend, 3), '2 with no time in the name · 1 with a silent channel · 1 failed · 1 lines of one recording not drawn · 3 files not found\nTime read from the name: a_20260301.wav → 2026-03-01 00:00:00 · a_20260302.wav → 2026-03-02 00:00:00', 'two lines at most: the figure under them keeps its room');
    assert.equal(trendNotes(STR, { ...trend, lines: [], failed: 0, untimed: 0, silent: 0, examples: [] }, 0), '', 'nothing left out: nothing said');
    assert.equal(trendNotes(STR, { ...trend, lines: [], failed: 0, untimed: 0, silent: 0, bandsDiffer: 4, examples: [] }, 0), '4 whose 1/3-octave bands differ: band picture not drawn', 'a band picture left out is said');
});

test('the trend\'s lanes are as high as lets all of them and their dates stand in the room, between 90 and 150 px', () => {
    assert.equal(trendLaneIn(4, 0), 150, 'no room known (not laid out)');
    assert.equal(trendLaneIn(4, 2000), 150);
    assert.equal(trendLaneIn(4, 200), 90, 'less room than the least lanes need: the panel scrolls');
    for (const room of [500, 555, 640]) assert.ok(trendHeight(4, trendLaneIn(4, room)) <= room && trendHeight(4, trendLaneIn(4, room) + 1) > room, `Fix: trendFigure.ts trendLaneIn (room ${room})`);
});

test('a lane is one weighting of one level identity: calibrated and uncalibrated recordings never share an axis, and a line of one recording has no lane', () => {
    const lanes = trendLanes([line('A', false, 'a-fs'), line('Z', false, 'z-fs'), line('A', true, 'a-spl'), line('A', true, 'a-spl-ch2', 1), line('Z', true)]);
    assert.deepEqual(lanes.map(lane => [lane.weighting, lane.label, lane.lines.map(item => item.key)]), [['A', 'dBFS', ['a-fs']], ['Z', 'dBFS', ['z-fs']], ['A', 'dB SPL', ['a-spl', 'a-spl-ch2']]]);
    const spec = trendSpec(lanes);
    assert.deepEqual(spec.lanes.map(lane => [lane.kind, lane.lines.map(item => item.of)]), [['lines', [{ key: 'a-fs' }]], ['lines', [{ key: 'z-fs' }]], ['lines', [{ key: 'a-spl' }, { key: 'a-spl-ch2' }]]]);
    // Each lane on a value axis of its own: matched as one group, the figure service keeps one level identity and leaves the other's lines out.
    assert.deepEqual(spec.lanes.map(lane => lane.axis), ['own', 'own', 'own'], 'Fix: src/webview/screens/trendFigure.ts trendSpec');
    // The figure service names the axis from the key's calibration (R4: an uncalibrated level says so).
    assert.deepEqual(spec.keys.map(key => [key.key, key.calibrated]), [['a-fs', false], ['z-fs', false], ['a-spl', true], ['a-spl-ch2', true]]);
    assert.deepEqual(trendLanes([line('A', false)]), []);
});

test('under the level lanes, a lane per band image that can be drawn, each its kept answer (#940)', () => {
    const image = (channel: number, key?: string): TrendImage => ({ ...(key ? { key } : {}), channel, bands: 3, unit: '', ref: 1, label: 'dBFS', calibrated: false, count: 4 });
    const images = trendImages([image(0, 'bands-1'), image(1), image(2, 'bands-3')]);
    assert.deepEqual(images.map(item => item.key), ['bands-1', 'bands-3'], 'an image with no key (one recording) has no lane');
    const spec = trendSpec(trendLanes([line('A', false, 'a-fs')]), images);
    assert.deepEqual(spec.lanes.map(lane => [lane.id, lane.kind, lane.lines.map(item => item.of)]), [[spec.lanes[0].id, 'lines', [{ key: 'a-fs' }]], ['bands-1', 'image', [{ key: 'bands-1' }]], ['bands-3', 'image', [{ key: 'bands-3' }]]], 'Fix: src/webview/screens/trendFigure.ts trendSpec');
    // Rule: a heatmap lane is on a value axis of its own too. Matched as one group, the figure service keeps one level
    // identity and leaves out the heatmap of a channel of another (one channel calibrated, the other not).
    assert.deepEqual(spec.lanes.map(lane => lane.axis), ['own', 'own', 'own'], 'Fix: src/webview/screens/trendFigure.ts trendSpec gives every lane axis: \'own\'');
    assert.deepEqual(spec.keys.map(key => [key.key, key.calibrated]), [['a-fs', false], ['bands-1', false], ['bands-3', false]]);
});

// ── The panel over a stand-in host ────────────────────────────────────────────────────────────────────────────────

/** The trend panel in the folder table's screen, its summary steps answered by hand. */
function panel(narrowed?: () => Array<{ file: string; channels?: number[] }> | null, timed?: () => { named: number; all: number }) {
    const page = figurePage();
    page.host.innerHTML = entryScreenHtml(STR);
    const screen = page.document.querySelector<HTMLElement>('[data-entry-screen]')!;
    const asked: SummaryRequestMessage[] = [];
    const timers: Array<() => void> = [];
    const trend = createTrendPanel({
        document: page.document, screen, strings: STR, figures: page.answers, post: message => { asked.push(message); }, ...(narrowed ? { narrowed } : {}), ...(timed ? { timed } : {}), fileOf: name => `/plant/line1/${name}`,
        window: { setTimeout: ((run: () => void) => timers.push(run)) as never, clearTimeout: (() => undefined) },
    });
    const click = (action: string): void => { screen.querySelector<HTMLElement>(`[data-action="${action}"]`)!.dispatchEvent(new page.window.MouseEvent('click', { bubbles: true })); };
    /** Opens the trend, or closes it when open: what going to its stop on the switch and away from it does (arrange/arrangements.ts goTo). */
    const toggle = (): void => { trend.setOpen(!trend.isOpen()); };
    /** Answers every step asked and not answered yet, by its op; the microtasks that follow are run. */
    let answered = 0;
    const answer = async (values: Partial<{ plan: object; trend: object; status: object; start: object; stop: object }>): Promise<string[]> => {
        const now = asked.slice(answered);
        answered = asked.length;
        for (const message of now) trend.receive({ type: 'summary-result', requestId: message.requestId, value: (values[message.op] ?? {}) as never });
        await new Promise(resolve => setImmediate(resolve));
        return now.map(message => message.op);
    };
    /** Every step asked and not answered yet fails with `error`. */
    const failAll = async (error: string): Promise<string[]> => {
        const now = asked.slice(answered);
        answered = asked.length;
        for (const message of now) trend.receive({ type: 'summary-result', requestId: message.requestId, error });
        await new Promise(resolve => setImmediate(resolve));
        return now.map(message => message.op);
    };
    const update = screen.querySelector<HTMLButtonElement>('[data-action="trend-update"]')!;
    const stop = screen.querySelector<HTMLButtonElement>('[data-action="trend-stop"]')!;
    return { trend, screen, asked, timers, click, toggle, answer, failAll, update, stop, state: () => trend.inspect().state };
}
const NO_TREND = { lines: [], images: [], rows: 0, failed: 0, failures: [], untimed: 0, silent: 0, sourceChanged: 0, invalid: 0, bandsDiffer: 0, examples: [] };
const RUNNING = { buildId: 'b', total: 6, done: 2, failed: 0, running: true, stopped: false, failure: '' };

test('another folder listed while the view is open is counted and read again, and the last folder\'s state is taken off at once (#920)', async () => {
    const p = panel();
    p.toggle();
    assert.deepEqual(await p.answer({ plan: { ...plan, unchanged: 6 }, trend: { ...NO_TREND, rows: 6, untimed: 6 } }), ['plan', 'trend', 'status']);
    assert.equal(p.state(), 'Summary is up to date (6 recordings)');
    // Folder B is listed in the same panel.
    p.trend.refresh(true);
    assert.equal(p.trend.inspect().notes, '');
    assert.deepEqual(await p.answer({ plan: { ...plan, new: 3 }, trend: NO_TREND }), ['plan', 'trend'], 'folder B is counted and read');
    assert.equal(p.state(), '3 recordings to read (3 new, 0 changed)');
    assert.equal(p.trend.inspect().empty, STR.trendNoSummary);
    // A file changed on disk, or files added: counted again; a closed view asks nothing.
    p.trend.refresh();
    assert.deepEqual(await p.answer({ plan: { ...plan, new: 4 }, trend: NO_TREND }), ['plan', 'trend']);
    assert.equal(p.state(), '4 recordings to read (4 new, 0 changed)');
    p.toggle();
    p.trend.refresh(true);
    assert.deepEqual(await p.answer({}), []);
    p.trend.dispose();
});

test('Update summary can be pressed also when nothing was left to read: recordings put into the folder since are found by the press', async () => {
    const p = panel();
    p.toggle();
    await p.answer({ plan: { ...plan, unchanged: 6 }, trend: { ...NO_TREND, rows: 6 } });
    assert.equal(p.state(), 'Summary is up to date (6 recordings)');
    assert.equal(p.update.disabled, false, `${FIX}: the button is never greyed by a count that may be old`);
    p.click('trend-update');
    assert.deepEqual(await p.answer({ start: { ...RUNNING, total: 1, done: 0 } }), ['start']);
    assert.equal(p.state(), 'Reading 0 / 1');
    p.trend.dispose();
});

test('a running update is followed by one chain of status asks, also after the view is closed and opened again', async () => {
    const p = panel();
    p.toggle();
    await p.answer({ plan: { ...plan, new: 6 }, trend: NO_TREND });
    p.click('trend-update');
    // Until the host says which update runs a Stop would name none (or the one before): it is not offered, and asks nothing.
    assert.equal(p.stop.hidden, true, `${FIX}: showButtons hides Stop while starting`);
    assert.equal(p.update.hidden, true);
    p.click('trend-stop');
    assert.deepEqual(await p.answer({ start: RUNNING }), ['start']);
    assert.equal(p.stop.hidden, false);
    assert.equal(p.state(), 'Reading 2 / 6');
    assert.equal(p.timers.length, 1);
    // The timer fires; while its status is on its way the view is closed and opened again.
    p.timers.shift()!();
    p.toggle();
    p.toggle();
    assert.deepEqual(await p.answer({ plan: { ...plan, new: 6 }, trend: NO_TREND, status: { build: { ...RUNNING, done: 3 } } }), ['status', 'plan', 'trend', 'status']);
    assert.match(p.state(), /^Reading 3 \/ 6 · about \d+ \w+ left$/, `${FIX} secondsLeft: the time left is told from the recordings read since`);
    assert.equal(p.timers.length, 1, `${FIX}: the chain before the view was closed ends (following); only the new one asks again`);
    // A change of the folder during the update waits for its end, which reads the table.
    p.trend.refresh();
    assert.deepEqual(await p.answer({}), []);
    p.timers.shift()!();
    assert.deepEqual(await p.answer({ status: { build: { ...RUNNING, done: 6, running: false } } }), ['status']);
    assert.deepEqual(await p.answer({ plan: { ...plan, unchanged: 6 }, trend: { ...NO_TREND, rows: 6, untimed: 6 } }), ['plan', 'trend']);
    assert.equal(p.state(), 'Summary is up to date (6 recordings)');
    assert.equal(p.trend.inspect().updating, false);
    p.trend.dispose();
});

test('the trend whose kept answers are gone with their Python is asked for again (the browser version)', async () => {
    const p = panel();
    p.toggle();
    await p.answer({ plan: { ...plan, unchanged: 6 }, trend: { ...NO_TREND, rows: 6 } });
    p.trend.follow({ type: 'summary-gone' });
    assert.deepEqual(await p.answer({ plan: { ...plan, unchanged: 6 }, trend: { ...NO_TREND, rows: 6 } }), ['plan', 'trend'], FIX);
    p.trend.dispose();
});

test('an update that ended while the view was closed gives the Update button back when the view is opened again', async () => {
    const p = panel();
    p.toggle();
    await p.answer({ plan: { ...plan, new: 6 }, trend: NO_TREND });
    p.click('trend-update');
    await p.answer({ start: RUNNING });
    p.toggle();
    p.toggle();
    assert.equal(p.trend.inspect().updating, true, 'until the host says how the update is');
    await p.answer({ plan: { ...plan, new: 6 }, trend: NO_TREND, status: { build: { ...RUNNING, done: 6, running: false } } });
    assert.equal(p.trend.inspect().updating, false, `${FIX}: setOpen passes an ended update to follow()`);
    assert.equal(p.update.hidden, false);
    assert.deepEqual(await p.answer({ plan: { ...plan, unchanged: 6 }, trend: { ...NO_TREND, rows: 6, untimed: 6 } }), ['plan', 'trend'], 'what the update wrote is read');
    assert.equal(p.state(), 'Summary is up to date (6 recordings)');
    p.trend.dispose();
});

test('an update whose Python ended gives the Update button back, keeps the reason in sight and reads what was written (#1383)', async () => {
    const LOST = `${FIX}: lost()`;
    for (const how of ['the status fails', 'a new Python knows of no update', 'the view was closed meanwhile'] as const) {
        const p = panel();
        p.toggle();
        await p.answer({ plan: { ...plan, new: 6 }, trend: NO_TREND });
        p.click('trend-update');
        await p.answer({ start: RUNNING });
        if (how === 'the view was closed meanwhile') { p.toggle(); p.toggle(); }
        else { p.timers.shift()!(); }
        if (how === 'a new Python knows of no update') { assert.deepEqual(await p.answer({ status: { build: null } }), ['status']); }
        else { assert.ok((await p.failAll('Python ended')).includes('status')); }
        assert.equal(p.trend.inspect().updating, false, `${how}: ${LOST}`);
        assert.deepEqual([p.update.hidden, p.stop.hidden], [false, true], `${how}: ${LOST}`);
        assert.deepEqual(await p.answer({ plan: { ...plan, unchanged: 2, new: 4 }, trend: { ...NO_TREND, rows: 2 } }), ['plan', 'trend'], `${how}: what was written is read`);
        assert.equal(p.state(), how === 'a new Python knows of no update' ? 'Python ended during the update. What was read is kept: "Update summary" goes on from there.' : 'Python ended', how);
        p.click('trend-update');
        assert.deepEqual(await p.answer({ start: RUNNING }), ['start'], `${how}: it can be started again`);
        p.trend.dispose();
    }
});

test('many changes told at once (a bulk calibration tells one per recording) are read once more, not once each', async () => {
    const p = panel();
    p.toggle();
    await p.answer({ plan, trend: NO_TREND });
    for (let n = 0; n < 100; n++) p.trend.refresh();
    assert.deepEqual(await p.answer({ plan, trend: NO_TREND }), ['plan', 'trend'], `${FIX}: reread() holds one reading at a time`);
    assert.deepEqual(await p.answer({ plan: { ...plan, unchanged: 2 }, trend: NO_TREND }), ['plan', 'trend'], 'the changes told meanwhile are read once, after it');
    assert.deepEqual(await p.answer({}), []);
    assert.equal(p.state(), 'Summary is up to date (2 recordings)');
    p.trend.dispose();
});

test('two channels drawn are named in a legend, each in its own colour; one channel alone has no legend', async () => {
    const p = panel();
    const legend = (): Array<[string, string]> => [...p.screen.querySelectorAll<HTMLElement>('[data-trend-legend] [data-channel]')].map(item => [item.textContent ?? '', item.querySelector<HTMLElement>('.entry-trend-legend-mark')?.style.borderTopColor ?? '']);
    p.toggle();
    await p.answer({ plan, trend: { ...NO_TREND, rows: 4, lines: [line('A', false, 'a1'), line('A', false, 'a2', 1), line('Z', false, 'z1'), line('Z', false, 'z2', 1)] } });
    assert.deepEqual(legend().map(([text]) => text), ['ch1', 'ch2'], `${FIX}: showLegend`);
    const [first, second] = legend().map(([, colour]) => colour);
    assert.ok(first && second && first !== second, 'Rule: docs/display-rules.md R5 — a channel has its own colour (shared/gui/roleColors.ts ownColor)');
    // A line of one recording has no key and is not drawn: its channel is not in the legend.
    p.trend.refresh();
    await p.answer({ plan, trend: { ...NO_TREND, rows: 3, lines: [line('A', false, 'a1'), line('A', false, undefined, 1)] } });
    assert.deepEqual(legend(), []);
    p.trend.dispose();
});

test('channels past the own colours are told apart by their line: the same colours dashed, then dotted, in the figure and the legend alike', async () => {
    const RULE = 'Rule: docs/display-rules.md R5 (推移のチャンネルは色と線の種類で見分ける). Fix: src/shared/gui/trendChannelStyle.ts';
    const styles = Array.from({ length: TREND_CHANNELS_APART }, (_, channel) => trendChannelStyle(channel));
    assert.equal(TREND_CHANNELS_APART, 24);
    assert.equal(new Set(styles.map(style => `${style.colour} ${style.line}`)).size, TREND_CHANNELS_APART, RULE);
    assert.deepEqual(styles.map(style => style.line), [...Array<string>(8).fill('solid'), ...Array<string>(8).fill('dashed'), ...Array<string>(8).fill('dotted')], RULE);
    assert.deepEqual(styles.slice(8, 16).map(style => style.colour), styles.slice(0, 8).map(style => style.colour), 'the colours start again');
    assert.ok(styles.every(style => (style.line === 'solid') === (style.dash.length === 0)), 'a whole line has no dash; a broken one has');
    assert.notDeepEqual(styles[8].dash, styles[16].dash);
    assert.deepEqual(trendChannelStyle(TREND_CHANNELS_APART), trendChannelStyle(0), 'past those the first is repeated');
    // The legend's mark is the line as drawn.
    const p = panel();
    p.toggle();
    await p.answer({ plan, trend: { ...NO_TREND, rows: 30, lines: Array.from({ length: 10 }, (_, channel) => line('A', false, `a${channel}`, channel)) } });
    const items = [...p.screen.querySelectorAll<HTMLElement>('[data-trend-legend] [data-channel]')];
    assert.deepEqual(items.map(item => item.textContent), Array.from({ length: 10 }, (_, at) => `ch${at + 1}`));
    const marks = items.map(item => `${item.querySelector<HTMLElement>('.entry-trend-legend-mark')?.style.borderTopColor ?? ''} ${item.querySelector<HTMLElement>('.entry-trend-legend-mark')?.dataset.line ?? ''}`);
    assert.equal(new Set(marks).size, 10, RULE);
    assert.equal(marks[0].split(' solid')[0], marks[8].split(' dashed')[0]);
    assert.ok(items.every(item => item.style.color === ''), 'the names are in the page\'s ink. Rule: words are read at 4.5:1 (docs/display-rules/R05.md). Fix: showLegend in src/webview/runtime/trend/trendPanel.ts');
    assert.deepEqual(items.map(item => item.querySelector<HTMLElement>('.entry-trend-legend-mark')?.dataset.line), [...Array<string>(8).fill('solid'), 'dashed', 'dashed'], RULE);
    p.trend.dispose();
});

test('a theme switched while the trend is shown gives the legend and the lines the new theme\'s own colours, with nothing read again', async () => {
    const p = panel();
    p.toggle();
    await p.answer({ plan, trend: { ...NO_TREND, rows: 6, lines: [line('A', false, 'a1'), line('A', false, 'a2', 3)] } });
    const legend = (): string[] => [...p.screen.querySelectorAll<HTMLElement>('[data-trend-legend] [data-channel]')].map(item => item.querySelector<HTMLElement>('.entry-trend-legend-mark')?.style.borderTopColor ?? '');
    const dark = legend();
    const asked = p.asked.length;
    try {
        useLightRoleColors(true);
        p.trend.themeChanged();
        const light = legend();
        assert.equal(light.length, 2);
        assert.ok(light.every((colour, index) => colour !== dark[index]), 'Rule: docs/display-rules.md R5 (明るいテーマでは明るい背景用の色). Fix: src/webview/runtime/trend/trendPanel.ts themeChanged');
        assert.equal(p.asked.length, asked, 'the theme asks the host for nothing');
    } finally {
        useLightRoleColors(false);
    }
    p.trend.dispose();
});

test('the trend is of the files the folder table is narrowed to: it says to how many, and reads again when they change, counting no update', async () => {
    let files: Array<{ file: string; channels?: number[] }> | null = [{ file: '/d/a.wav' }, { file: '/d/b.wav', channels: [0] }];
    const p = panel(() => files);
    p.toggle();
    const first = p.asked.find(message => message.op === 'trend');
    assert.deepEqual(first?.only, [{ file: '/d/a.wav' }, { file: '/d/b.wav', channels: [0] }], `${FIX}: ask`);
    assert.ok(p.asked.filter(message => message.op !== 'trend').every(message => message.only === undefined), 'only a trend is narrowed');
    await p.answer({ plan, trend: { ...NO_TREND, rows: 2 } });
    assert.match(p.trend.inspect().notes, /^Narrowed as the table is: 2 files/u);
    // Another filter: read again, the state line left as it was.
    const state = p.state();
    files = [];
    p.trend.narrowedChanged();
    assert.deepEqual(p.asked.at(-1)?.only, []);
    await p.answer({ plan, trend: NO_TREND });
    assert.match(p.trend.inspect().notes, /^Narrowed as the table is: 0 files/u, 'narrowed to nothing says so');
    assert.equal(p.state(), state);
    // No filter: every file, and no word about it.
    files = null;
    p.trend.narrowedChanged();
    assert.equal(p.asked.at(-1)?.only, undefined);
    await p.answer({ plan, trend: NO_TREND });
    assert.doesNotMatch(p.trend.inspect().notes, /Narrowed/u);
    p.trend.dispose();
    // A closed view asks nothing.
    const closed = panel(() => [{ file: '/d/a.wav' }]);
    closed.trend.narrowedChanged();
    assert.deepEqual(closed.asked, []);
    closed.trend.dispose();
});

test('another folder opened during a reading, then its table\'s narrowing changed, still writes the new folder\'s count', async () => {
    let files: Array<{ file: string }> | null = [{ file: '/d/a.wav' }];
    const p = panel(() => files);
    p.toggle();
    // The first reading is under way: another folder is listed, and the old folder's filters go with it.
    p.trend.refresh(true);
    files = null;
    p.trend.narrowedChanged();
    await p.answer({ plan, trend: NO_TREND });
    await p.answer({ plan: { ...plan, new: 3 }, trend: NO_TREND });
    assert.equal(p.state(), '3 recordings to read (3 new, 0 changed)', `${FIX}: reread — a narrowing's reading does not take the state line from a reading already waiting`);
    p.trend.dispose();
    // The other way round: the narrowing changed first, then another folder is listed.
    const q = panel(() => files);
    q.toggle();
    q.trend.narrowedChanged();
    q.trend.refresh(true);
    await q.answer({ plan, trend: NO_TREND });
    await q.answer({ plan: { ...plan, new: 3 }, trend: NO_TREND });
    assert.equal(q.state(), '3 recordings to read (3 new, 0 changed)', `${FIX}: reread — nor from one asked for after it`);
    // And without another folder: a refresh after a narrowing's reading was queued writes its count too.
    const r = panel(() => files);
    r.toggle();
    r.trend.narrowedChanged();
    r.trend.refresh();
    await r.answer({ plan, trend: NO_TREND });
    await r.answer({ plan: { ...plan, new: 3 }, trend: NO_TREND });
    assert.equal(r.state(), '3 recordings to read (3 new, 0 changed)');
    q.trend.dispose();
    r.trend.dispose();
});

test('the band pictures switch to each recording\'s difference from the median: the median is said in words beside them, and the farthest recordings are listed, farthest first (#954)', async () => {
    const far = (path: string, distance: number, band: number, difference: number) => ({ path, time: `${path.slice(2, 10)} 06:00:00`, distance, band, difference, at: 0 });
    const spread = { key: 'spread-1', usualOf: 6, farthest: [far('m_20260306.wav', 12.04, 1250, 12.3), far('m_20260301.wav', 0.41, 31.5, -0.62)] };
    const image: TrendImage = { key: 'bands-1', channel: 0, bands: 3, unit: '', ref: 1, label: 'dBFS', calibrated: false, count: 6, spread };
    // What a row writes: the backend's numbers, to a tenth of a dB, the band in Hz or kHz.
    assert.deepEqual(farCells(spread.farthest[0]), ['m_20260306.wav', '20260306 06:00:00', '12.0 dB', '1.25 kHz +12.3 dB'], `${FIX}: farCells`);
    assert.deepEqual(farCells(spread.farthest[1]).slice(2), ['0.4 dB', '31.5 Hz −0.6 dB']);
    // Rule (Taro, #954): the screen says what the median is of.
    assert.equal(usualText(STR, [image]), 'Median: for each band, over the 6 recordings shown (of those that have the band). Red: above the median; blue: below; grey: no recording, or no level in that band.');
    assert.equal(usualText(STR, [{ ...image, spread: { usualOf: 2, farthest: [] } }]), '', 'no differences kept, no median to say');
    assert.match(usualText(STR, [image, { ...image, channel: 1, spread: { ...spread, usualOf: 4 } }]), /over the ch1: 6 \/ ch2: 4 recordings/u, `${FIX}: usualText names the channel of each count where they differ`);
    // The switch keeps the zoom: the same images, as their differences, are in the same places.
    assert.deepEqual(trendImages([image], 'spread').map(item => item.of), trendImages([image]).map(item => item.of), 'Fix: src/webview/screens/trendFigure.ts trendImages `of`');
    // As lanes: the same place, the key of the differences under "spread"; an image with none keeps its levels.
    const plain: TrendImage = { ...image, key: 'bands-2', channel: 1 };
    delete plain.spread;
    assert.deepEqual(trendImages([image, plain], 'spread').map(item => [item.key, item.shows]), [['spread-1', 'spread'], ['bands-2', 'level']], 'Fix: src/webview/screens/trendFigure.ts trendImages');

    const p = panel();
    const bands = p.screen.querySelector<HTMLElement>('[data-trend-bands]')!;
    p.toggle();
    await p.answer({ plan, trend: { ...NO_TREND, rows: 6, lines: [line('A', false, 'a1')], images: [image] } });
    assert.equal(bands.hidden, false, `${FIX}: the switch is shown where a difference is kept`);
    assert.deepEqual([p.trend.inspect().bands, p.trend.inspect().usual, p.trend.inspect().far], ['level', '', []], 'levels first, nothing listed');
    p.click('trend-bands-spread');
    const shown = p.trend.inspect();
    assert.equal(shown.bands, 'spread');
    assert.match(shown.usual, /over the 6 recordings/u);
    assert.deepEqual(shown.far.map(row => row[0]), ['m_20260306.wav', 'm_20260301.wav']);
    assert.equal(p.screen.querySelector('[data-action="trend-bands-spread"]')!.getAttribute('aria-pressed'), 'true');
    p.click('trend-bands-level');
    assert.deepEqual([p.trend.inspect().bands, p.trend.inspect().far], ['level', []]);
    // A trend of no kept difference (two recordings) has no switch.
    p.trend.refresh();
    await p.answer({ plan, trend: { ...NO_TREND, rows: 2, lines: [line('A', false, 'a1')], images: [{ ...image, spread: { usualOf: 2, farthest: [] } }] } });
    assert.equal(bands.hidden, true);
    p.trend.dispose();
});

test('pressing a recording of the list marks its column on the trend and draws its difference from the median band by band, 0 being the median (#954)', async () => {
    const far = (path: string, at: number, key?: string) => ({ path, time: '2026-03-06 06:00:00', distance: 12, band: 1250, difference: 12, at, ...(key ? { key } : {}) });
    const spread = { key: 'spread-1', usualKey: 'usual-1', usualOf: 6, farthest: [far('m_20260306.wav', 1772776800, 'rec-6'), far('m_20260301.wav', 1772344800, 'rec-1'), far('m_20260302.wav', 1772431200), far('old/m_20260306.wav', 1772863200)] };
    const image: TrendImage = { key: 'bands-1', channel: 0, bands: 3, unit: '', ref: 1, label: 'dBFS', calibrated: true, count: 6, spread };
    // The bars are the figure service's Δ of the recording's kept band levels and the median's: no number is made here.
    const spec = trendDiffSpec(spread.farthest[0], spread, true);
    assert.deepEqual(spec?.lanes.map(lane => [lane.kind, lane.lines.map(item => [item.id, item.of])]), [['lines', [[TREND_DIFF_LINE, { delta: { compare: 'rec-6', base: ['usual-1'] } }]]]], 'Fix: src/webview/screens/trendFigure.ts trendDiffSpec');
    assert.deepEqual(spec?.keys.map(key => [key.key, key.calibrated]), [['rec-6', true], ['usual-1', true]]);
    assert.equal(trendDiffSpec(spread.farthest[2], spread, true), null, 'a recording whose levels are not kept has no bars');
    assert.equal(trendDiffSpec(spread.farthest[0], { ...spread, usualKey: undefined }, true), null, 'nor without the usual');

    const p = panel();
    const rows = (): HTMLElement[] => [...p.screen.querySelectorAll<HTMLElement>('tr[data-trend-far-row]')];
    p.toggle();
    await p.answer({ plan, trend: { ...NO_TREND, rows: 6, lines: [line('A', false, 'a1')], images: [image] } });
    p.click('trend-bands-spread');
    assert.deepEqual([p.trend.inspect().picked, p.trend.inspect().marked, p.trend.inspect().diffTitle], ['', null, ''], 'nothing picked at first');
    rows()[0].dispatchEvent(new p.screen.ownerDocument.defaultView!.MouseEvent('click', { bubbles: true }));
    let seen = p.trend.inspect();
    assert.deepEqual([seen.picked, seen.marked], ['m_20260306.wav', 1772776800], `${FIX}: the row picks its recording and marks its column`);
    assert.equal(seen.diffTitle, 'm_20260306.wav: difference from the median, band by band · 0 = the median of each band', 'the bars say what 0 is');
    const pressed = (): Array<string | null> => rows().map(row => row.querySelector('button')!.getAttribute('aria-pressed'));
    assert.deepEqual(pressed(), ['true', 'false', 'false', 'false']);
    assert.notEqual(seen.diff, null, 'its difference is drawn');
    // Its name is a button (what Enter and Space press): another row's picks that one instead.
    rows()[1].querySelector('button')!.dispatchEvent(new p.screen.ownerDocument.defaultView!.MouseEvent('click', { bubbles: true }));
    assert.deepEqual([p.trend.inspect().picked, p.trend.inspect().marked], ['m_20260301.wav', 1772344800]);
    assert.deepEqual(pressed(), ['false', 'true', 'false', 'false']);
    // A recording read again (an update) stays picked; shown as levels, nothing is marked.
    p.trend.refresh();
    await p.answer({ plan, trend: { ...NO_TREND, rows: 6, lines: [line('A', false, 'a1')], images: [{ ...image, key: 'bands-2' }] } });
    assert.equal(p.trend.inspect().marked, 1772344800, 'the same recording, read again, is still marked');
    p.click('trend-bands-level');
    seen = p.trend.inspect();
    assert.deepEqual([seen.marked, seen.diffTitle], [null, ''], 'the levels shown: no mark, no bars');
    p.click('trend-bands-spread');
    rows()[1].dispatchEvent(new p.screen.ownerDocument.defaultView!.MouseEvent('click', { bubbles: true }));
    seen = p.trend.inspect();
    assert.deepEqual([seen.picked, seen.marked, seen.diffTitle], ['', null, ''], 'pressed again: let go of');
    // Another recording picked elsewhere (the table, the tiles) is the one picked here too: ▶ plays that one.
    const one = 'Rule: the recording chosen is one on every arrangement. Fix: pickedElsewhere in src/webview/runtime/trend/trendPanel.ts';
    p.trend.pickedElsewhere('/plant/line1/m_20260306.wav');
    assert.deepEqual([p.trend.inspect().picked, p.trend.inspect().marked], ['m_20260306.wav', 1772776800], one);
    p.trend.pickedElsewhere('/plant/line1/old/m_20260306.wav');
    assert.deepEqual([p.trend.inspect().picked, p.trend.inspect().marked], ['old/m_20260306.wav', 1772863200], `${one}: the one of the same name in a subfolder is another`);
    p.trend.pickedElsewhere('/plant/line1/m_20260305.wav');
    assert.deepEqual([p.trend.inspect().picked, p.trend.inspect().marked], ['', null], `${one}: one the list has not leaves none lit`);
    // A recording whose levels were not kept is marked, with no bars.
    rows()[2].dispatchEvent(new p.screen.ownerDocument.defaultView!.MouseEvent('click', { bubbles: true }));
    seen = p.trend.inspect();
    assert.deepEqual([seen.picked, seen.marked, seen.diffTitle], ['m_20260302.wav', 1772431200, '']);
    p.trend.dispose();

    // Picked in the table before the trend was ever read: lit once its list is there.
    const later = panel();
    later.trend.pickedElsewhere('/plant/line1/m_20260301.wav');
    later.toggle();
    await later.answer({ plan, trend: { ...NO_TREND, rows: 6, lines: [line('A', false, 'a1')], images: [image] } });
    later.click('trend-bands-spread');
    assert.deepEqual([later.trend.inspect().picked, later.trend.inspect().marked], ['m_20260301.wav', 1772344800], `${one} (picked before the trend is opened)`);
    later.trend.dispose();
});

test('a zoom that does not hold the picked recording moves to it, as wide as it was and inside the whole axis; one that holds it stays (#954)', () => {
    const FIX_PAN = 'Fix: src/webview/screens/trendFigure.ts panned';
    const view = { x: [10, 30], lanes: [{ lane: 'a', y: [0, 1] }] };
    assert.equal(panned(view, 30, [0, 100]), view, FIX_PAN);
    assert.deepEqual(panned(view, 60, [0, 100]), { ...view, x: [50, 70] }, FIX_PAN);
    assert.deepEqual([panned(view, 99, [0, 100]).x, panned({ x: [50, null] }, 2, [0, 100]).x], [[80, 100], [0, 50]], `${FIX_PAN}: not past the whole axis`);
    assert.deepEqual(panned({ lanes: view.lanes }, 60, [0, 100]), { lanes: view.lanes }, 'no zoom across: nothing to move');
});

test('the band switch keeps a zoom the figure service can draw: a band lane\'s frequency range moves to the lane in its place, its colour range of another quantity is left behind (#954)', () => {
    const image: TrendImage = { key: 'bands-1', channel: 0, bands: 3, unit: '', ref: 1, label: 'dBFS', calibrated: false, count: 6, spread: { key: 'spread-1', usualOf: 6, farthest: [] } };
    const lanes = trendLanes([line('A', false, 'a1')]);
    const before = trendSpec(lanes, trendImages([image])), after = trendSpec(lanes, trendImages([image], 'spread'));
    const view = { x: [1, 2], lanes: [{ lane: lanes[0].id, y: [-40, -20], colour: [0, 1] }, { lane: 'bands-1', y: [100, 2000], colour: [-60, -20] }, { lane: 'gone', y: [0, 1] }] };
    const moved = movedView(view, before, after);
    // Every lane named is one of the new spec's: the figure service refuses any other ("no such lane").
    assert.deepEqual(moved.lanes?.map(item => item.lane), [lanes[0].id, 'spread-1'], 'Fix: src/webview/screens/trendFigure.ts movedView');
    assert.deepEqual(moved.lanes?.[1], { lane: 'spread-1', y: [100, 2000] }, 'the frequency range stays; the dBFS colour range is not a Δ\'s');
    assert.deepEqual(moved.lanes?.[0], view.lanes[0], 'a level lane is untouched');
    assert.deepEqual(moved.x, [1, 2], 'the time zoom stays');
    assert.ok(moved.lanes?.every(item => after.lanes.some(lane => lane.id === item.lane)));
});

test('a reading that fails says why, and the next one is read as ever (#1252)', async () => {
    const p = panel();
    p.toggle();
    assert.equal(p.state(), STR.trendReading);
    await p.failAll('the summary file is locked');
    assert.equal(p.state(), 'the summary file is locked', `Rule: a failure is said where its work was said to go on (#1252). ${FIX}: reread() ends in fail`);
    p.trend.refresh();
    assert.deepEqual(await p.answer({ plan: { ...plan, unchanged: 6 }, trend: { ...NO_TREND, rows: 6 } }), ['plan', 'trend']);
    assert.equal(p.state(), 'Summary is up to date (6 recordings)');
    p.trend.dispose();
});

test('an update that cannot start says why and gives its button back (#1252)', async () => {
    const p = panel();
    p.toggle();
    await p.answer({ plan: { ...plan, new: 6 }, trend: NO_TREND });
    p.click('trend-update');
    assert.equal(p.update.hidden, true);
    assert.deepEqual(await p.failAll('Python stopped'), ['start']);
    assert.equal(p.state(), 'Python stopped');
    assert.deepEqual([p.update.hidden, p.stop.hidden, p.trend.inspect().updating], [false, true, false], `Rule: a failed update can be pressed again (#1252). ${FIX}: the start's failure sets updating back and shows the buttons`);
    p.click('trend-update');
    assert.deepEqual(await p.answer({ start: RUNNING }), ['start']);
    p.trend.dispose();
});

test('another folder takes the last one\'s lines off at once, and an answer of the last folder still on its way is not drawn (#1252)', async () => {
    const p = panel();
    const legend = (): number => p.screen.querySelectorAll('[data-trend-legend] [data-channel]').length;
    const two = { ...NO_TREND, rows: 4, lines: [line('A', false, 'a1'), line('A', false, 'a2', 1)] };
    p.toggle();
    await p.answer({ plan, trend: two });
    assert.deepEqual([legend(), p.trend.inspect().figure !== null], [2, true]);
    p.trend.refresh();
    p.trend.refresh(true);
    const hidden = p.trend.inspect().figure;
    assert.deepEqual([legend(), hidden], [0, null], `Rule: a picture of another folder is never left on screen (#1252). ${FIX}: refresh(true) hides the Figure and its legend`);
    assert.deepEqual(await p.answer({ plan: { ...plan, unchanged: 4 }, trend: two }), ['plan', 'trend'], 'the last folder\'s answers, late');
    assert.deepEqual([legend(), p.trend.inspect().figure], [0, null], `Rule: a late answer of an earlier reading is not drawn (#1252). ${FIX}: read() compares its number with reading`);
    assert.deepEqual(await p.answer({ plan: { ...plan, new: 3 }, trend: NO_TREND }), ['plan', 'trend']);
    assert.equal(p.state(), '3 recordings to read (3 new, 0 changed)');
    p.trend.dispose();
});

test('fewer than two names with a time: the view says so, and how a name has to look, before anything is read; the summary can be made all the same (#1557)', async () => {
    let named = 1;
    const p = panel(undefined, () => ({ named, all: 12 })), rule = 'Rule: what the names lack is said as Trend opens, not after every recording was read. Fix: showEmpty() in src/webview/runtime/trend/trendPanel.ts';
    const few = STR.trendFewTimed.replace('{named}', '1').replace('{all}', '12');
    p.toggle();
    assert.equal(p.trend.inspect().empty, `${few} ${STR.trendFewStill}`, rule);
    await p.answer({ plan: { ...plan, new: 12 }, trend: NO_TREND });
    assert.equal(p.trend.inspect().empty, `${few} ${STR.trendFewStill}`, rule);
    assert.equal(p.update.hidden, false, 'a recording with a time may be added later');
    // Read by now: the words on making a summary go.
    p.trend.refresh();
    await p.answer({ plan: { ...plan, unchanged: 12 }, trend: { ...NO_TREND, rows: 12, untimed: 11 } });
    assert.equal(p.trend.inspect().empty, few);
    // Other files while a reading has not ended (Python starting): the words follow at once.
    p.trend.refresh();
    named = 0;
    p.trend.narrowedChanged();
    assert.equal(p.trend.inspect().empty, STR.trendFewTimed.replace('{named}', '0').replace('{all}', '12'), 'Rule: the names counted are of the files as they are now. Fix: sayNames() in src/webview/runtime/trend/trendPanel.ts');
    named = 2;
    p.trend.narrowedChanged();
    assert.equal(p.trend.inspect().empty, '');
    await p.answer({ plan: { ...plan, new: 1 }, trend: NO_TREND });
    assert.equal(p.trend.inspect().empty, STR.trendNoSummary);
});
