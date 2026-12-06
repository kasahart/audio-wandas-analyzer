import assert from 'node:assert/strict';
import test from 'node:test';
import { dateAxisTicks, dateText, TICK_LABEL_PX, valueAxisTicks } from '../webview/figure/ticks';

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

test('a date axis ticks round moments of a clock or a calendar, a few of them, each inside the range and saying what its step needs', () => {
    // A year of recordings: the first of every third month.
    assert.deepEqual(dateAxisTicks(at('2026-01-10T00:00:00'), at('2026-12-20T00:00:00')).map(tick => tick.text), ['2026-04', '2026-07', '2026-10']);
    // Ten years: years.
    assert.deepEqual(dateAxisTicks(at('2015-06-01T00:00:00'), at('2025-06-01T00:00:00')).map(tick => tick.text), ['2016', '2018', '2020', '2022', '2024']);
    // A week: days.
    assert.deepEqual(dateAxisTicks(at('2026-12-01T06:00:00'), at('2026-12-07T06:00:00')).map(tick => tick.text), ['2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06', '2026-12-07']);
    // A day and a half: times of day, with the day at the first tick and at midnight.
    assert.deepEqual(dateAxisTicks(at('2026-12-05T10:00:00'), at('2026-12-06T16:00:00')).map(tick => tick.text), ['2026-12-05 12:00', '18:00', '2026-12-06 00:00', '06:00', '12:00']);
    // Half a minute: seconds.
    assert.deepEqual(dateAxisTicks(at('2026-12-05T10:00:02'), at('2026-12-05T10:00:28')).map(tick => tick.text), ['2026-12-05 10:00:05', '10:00:10', '10:00:15', '10:00:20', '10:00:25']);
    for (const [low, high] of [[0, 1], [at('2026-01-01T00:00:00'), at('2026-01-01T00:07:00')], [at('2020-02-28T00:00:00'), at('2020-03-02T00:00:00')], [at('1990-01-01T00:00:00'), at('2026-01-01T00:00:00')], [at('1800-01-01T00:00:00'), at('2400-01-01T00:00:00')]]) {
        const ticks = dateAxisTicks(low, high);
        assert.ok(ticks.length <= 7, `${low}…${high}: ${ticks.length} ticks`);
        assert.ok(ticks.every(tick => tick.value >= low && tick.value <= high), `${low}…${high}: a tick outside the range`);
        // A time of day may come again on the next day ("12:00" after "2026-12-06 00:00"): the midnight between them says the day.
        ticks.slice(1).forEach((tick, index) => assert.notEqual(tick.text, ticks[index].text, `${low}…${high}: two ticks side by side read the same: ${tick.text}`));
    }
    assert.deepEqual(dateAxisTicks(5, 5), []);
    assert.deepEqual(dateAxisTicks(Number.NaN, 5), []);
});

test('a moment of a date axis reads as the digits of the recording\'s name, whatever the machine\'s time zone', () => {
    assert.equal(dateText(at('2026-12-06T09:30:05')), '2026-12-06 09:30:05');
    assert.equal(dateText(0), '1970-01-01 00:00:00');
    assert.equal(dateText(Number.NaN), '');
});
