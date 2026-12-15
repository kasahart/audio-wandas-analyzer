import assert from 'node:assert/strict';
import test from 'node:test';
import { colourBarTicks, dateAxisTicks, dateText, dateTickName, TICK_LABEL_PX, ticksFit, valueAxisTicks } from '../webview/figure/ticks';

/**
 * docs/display-rules.md R4: a value axis writes no two tick labels over each other, however short the plot is; a
 * short plot has fewer ticks. The Figure takes every value axis's and colour bar's ticks from valueAxisTicks
 * (src/webview/figure/ticks.ts), so the rule is held here for every lane height.
 */
const RANGES = [{ min: -100, max: 0 }, { min: -87.25, max: -20.125 }, { min: -1, max: 1 }, { min: 0, max: 1 }, { min: 0.0896, max: 0.0898 }, { min: -3e-7, max: 5e-7 }, { min: 0, max: 1234567 }];
const HEIGHTS = [600, 300, 160, 100, 72, 48, 36, 24, 14];

/** Where a label's ink is, from the axis's top, as the Figure draws it: the top tick hangs under the top edge, the bottom one stands on the bottom edge, the others are centred. */
function inkOf(fraction: number, height: number): [number, number] {
    const y = (1 - fraction) * height;
    if (fraction >= 1) return [y, y + TICK_LABEL_PX];
    if (fraction <= 0) return [y - TICK_LABEL_PX, y];
    return [y - TICK_LABEL_PX / 2, y + TICK_LABEL_PX / 2];
}

test('a value axis writes no two tick labels over each other, however short the plot: fewer ticks on a short one, each still at its own value (R4)', () => {
    for (const range of RANGES) {
        let before = Infinity;
        for (const height of HEIGHTS) {
            const ticks = valueAxisTicks(range, height);
            const where = `${range.min} to ${range.max} on ${height} px`;
            const inks = ticks.map(tick => inkOf(tick.fraction, height)).sort((a, b) => a[0] - b[0]);
            inks.forEach((ink, index) => {
                if (index > 0) assert.ok(ink[0] > inks[index - 1][1], `${where}: two tick labels touch (${ticks.map(tick => tick.text).join(', ')}). Fix: valueAxisTicks must return only ticks whose labels fit (ticksFit).`);
            });
            assert.equal(new Set(ticks.map(tick => tick.text)).size, ticks.length, `${where}: two ticks read the same (${ticks.map(tick => tick.text).join(', ')})`);
            for (const tick of ticks) assert.ok(Math.abs(tick.fraction - (tick.value - range.min) / (range.max - range.min)) < 1e-12, `${where}: the tick ${tick.text} is not at its value's place`);
            assert.ok(ticks.length <= before, `${where}: a shorter plot has more ticks (${ticks.length}) than a taller one (${before})`);
            before = ticks.length;
        }
        assert.ok(valueAxisTicks(range, 600).length >= 2, `${range.min} to ${range.max}: a tall plot has at least two ticks`);
    }
});

const at = (text: string): number => Date.parse(`${text}Z`) / 1000;

test('a date axis ticks round moments of a clock or a calendar, each saying what its step needs', () => {
    const texts = (low: string, high: string): string[] => dateAxisTicks(at(low), at(high)).map(tick => tick.text);
    // A year of recordings: the first of every third month.
    assert.deepEqual(texts('2026-01-10T00:00:00', '2026-12-20T00:00:00'), ['2026-04', '2026-07', '2026-10']);
    // Ten years: years.
    assert.deepEqual(texts('2015-06-01T00:00:00', '2025-06-01T00:00:00'), ['2016', '2018', '2020', '2022', '2024']);
    // Five days: days.
    assert.deepEqual(texts('2026-12-01T06:00:00', '2026-12-06T06:00:00'), ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']);
    // Six weeks (#912: once one tick, the first of the one month inside): every tenth day.
    assert.deepEqual(texts('2026-01-02T00:00:00', '2026-02-14T00:00:00').length >= 2, true, texts('2026-01-02T00:00:00', '2026-02-14T00:00:00').join(', '));
    // A day and a half: times of day, each with its day beside it.
    assert.deepEqual(dateAxisTicks(at('2026-12-05T10:00:00'), at('2026-12-06T16:00:00')).map(tick => [tick.day, tick.text]),
        [['2026-12-05', '12:00'], ['2026-12-05', '18:00'], ['2026-12-06', '00:00'], ['2026-12-06', '06:00'], ['2026-12-06', '12:00']]);
    // Half a minute: seconds.
    assert.deepEqual(texts('2026-12-05T10:00:02', '2026-12-05T10:00:27'), ['10:00:05', '10:00:10', '10:00:15', '10:00:20', '10:00:25']);
    assert.deepEqual(dateAxisTicks(5, 5), []);
    assert.deepEqual(dateAxisTicks(Number.NaN, 5), []);
});

test('a date axis has two to six ticks, inside its range, whatever the range from two seconds to centuries', () => {
    const starts = [0, at('2026-01-01T00:00:00'), at('2026-01-02T00:00:00'), at('2020-02-28T13:47:11'), at('1999-12-31T23:59:59'), at('2026-06-17T08:15:30')];
    for (let span = 2; span < 400 * 366 * 86400; span *= 1.07) {
        for (const low of starts) {
            const ticks = dateAxisTicks(low, low + span);
            const where = `${dateText(low)} + ${Math.round(span)} s: ${ticks.map(tick => tick.text).join(', ')}`;
            assert.ok(ticks.length >= 2 && ticks.length <= 6, `${ticks.length} ticks (${where}). Fix: figure/ticks.ts CLOCK_STEPS / MONTH_STEPS leave a range between two steps.`);
            assert.ok(ticks.every(tick => tick.value >= low && tick.value <= low + span), `a tick outside the range (${where})`);
            ticks.slice(1).forEach((tick, index) => assert.ok(tick.value > ticks[index].value && dateTickName(tick, undefined) !== dateTickName(ticks[index], undefined), `two ticks read the same (${where})`));
        }
    }
});

test('a time of day is written with its day at the first label and where the day is new, also when a label between was left out', () => {
    const ticks = dateAxisTicks(at('2026-12-05T10:00:00'), at('2026-12-06T16:00:00'));
    const write = (kept: number[]): string[] => { let day: string | undefined; return kept.map(index => { const text = dateTickName(ticks[index], day); day = ticks[index].day; return text; }); };
    assert.deepEqual(write([0, 1, 2, 3, 4]), ['2026-12-05 12:00', '18:00', '2026-12-06 00:00', '06:00', '12:00']);
    // The midnight label did not fit (#912): the next one written says the day.
    assert.deepEqual(write([0, 3, 4]), ['2026-12-05 12:00', '2026-12-06 06:00', '12:00']);
    assert.equal(dateTickName({ text: '2026-12-05' }, undefined), '2026-12-05', 'a day, a month or a year is its own text');
});

test('a moment of a date axis reads as the digits of the recording\'s name, whatever the machine\'s time zone', () => {
    assert.equal(dateText(at('2026-12-06T09:30:05')), '2026-12-06 09:30:05');
    assert.equal(dateText(0), '1970-01-01 00:00:00');
    assert.equal(dateText(Number.NaN), '');
});

test('a colour bar says both its ends, whatever its height, and no label of it touches another (#601)', () => {
    for (const [range, height] of [[{ min: -100, max: -16 }, 150], [{ min: -60, max: 0 }, 40], [{ min: -90.5, max: -12.5 }, 300], [{ min: 20, max: 95 }, 24], [{ min: -87.25, max: -20.125 }, 150], [{ min: -0.5, max: 0.5 }, 40], [{ min: 0.0012, max: 0.0049 }, 150]] as const) {
        const ticks = colourBarTicks(range, height);
        assert.deepEqual([ticks[0].value, ticks.at(-1)!.value], [range.max, range.min], `Rule: a colour bar writes the values of its darkest and brightest colours (#601). Fix: src/webview/figure/ticks.ts colourBarTicks (${height} px)`);
        // Written as painted: read back (the true minus as a hyphen), each end is the number the colours end at.
        assert.deepEqual([ticks[0], ticks.at(-1)!].map(tick => Number(tick.text.replace('−', '-'))), [range.max, range.min], 'Rule: a colour bar\'s ends are written as painted, never rounded (display-rules.md). Fix: colourBarTicks writes them with exactFieldText');
        assert.equal(ticksFit(ticks, height), true, `no two labels touch on a ${height} px bar`);
        assert.ok(ticks.every((tick, index) => index === 0 || tick.fraction < ticks[index - 1].fraction), 'top down');
    }
    assert.deepEqual(colourBarTicks({ min: -100, max: -20 }, 150).map(tick => tick.text), ['−20', '−40', '−60', '−80', '−100']);
});
