/** The table under a comparison of conditions (screens/conditionTable.ts, runtime/compare/stageTable.ts): what it asks and what it writes. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { conditionTable } from '../webview/charts/conditionTable';
import { stageTableHtml } from '../webview/runtime/compare/stageTable';

const words = getStrings('en');
const FIX = 'Fix: src/webview/runtime/compare/stageTable.ts';
const column = (line: string, values: Array<number | null>, ends?: [Array<number | null>, Array<number | null>], xs = [500, 1000, 2000]) =>
    ({ lane: '', line, quantity: 'level' as const, xs, values, axis: 'Level [dBFS]', ...(ends ? { low: ends[0], high: ends[1] } : {}) });

test('the table asks the mean of the base and of each condition, and each one\'s difference from the same mean; only the recordings it names', () => {
    const spec = conditionTable({ base: ['a', 'b'], compare: [['c', 'd'], 'e'], keys: ['a', 'b', 'c', 'd', 'e', 'f'].map(key => ({ key, state: 'usable' as const, version: '1' })) });
    assert.deepEqual(spec.lanes[0].lines.map(line => line.of), [{ mean: ['a', 'b'] }, { mean: ['c', 'd'] }, { key: 'e' }]);
    assert.deepEqual(spec.lanes[1].lines.map(line => line.of), [{ meanDelta: { compare: ['c', 'd'], base: ['a', 'b'] } }, { delta: { compare: 'e', base: ['a', 'b'], of: 'mean' } }]);
    assert.deepEqual(spec.keys.map(key => key.key), ['a', 'b', 'c', 'd', 'e']);
});

test('a cell is marked only where its whole interval is on one side of 0; one with no interval never is', () => {
    const html = stageTableHtml([
        column('base', [-40, -50, -60]),
        column('level1', [-37, -49.5, -66]), column('delta1', [3, 0.5, -6], [[1, -1, -8], [5, 2, -4]]),
        column('level2', [-20, -50]), column('delta2', [20, 0]),
    ].map(item => (item.line.endsWith('2') ? { ...item, xs: [500, 1000] } : item)), { base: 'Base', compare: ['<b>A</b>', 'B'] }, words);
    const cells = [...html.matchAll(/<td([^>]*)>(.*?)<\/td>/gu)].slice(1).map(([, attributes, text]) => [attributes.includes('is-apart'), text.replace(/<span class="sr-only">.*?<\/span>|<[^>]+>/gu, '')]);
    assert.deepEqual(cells, [
        [false, '−40.0'], [false, '−50.0'], [false, '−60.0'],
        [true, '▲−37.0'], [false, '−49.5'], [true, '▼−66.0'],
        [false, '−20.0'], [false, '−50.0'], [false, '—'],
    ], `Rule: a mark says the interval of the difference leaves 0 out, and nothing else (docs/display-rules/R06.md). ${FIX}`);
    assert.match(html, /title="2 kHz: difference −6\.0 dB \(95 % interval −8\.0 dB to −4\.0 dB\)"/u);
    assert.match(html, /title="500 Hz: difference \+20\.0 dB"/u);
    assert.ok(!html.includes('<b>A'), 'a name is written as text');
});
