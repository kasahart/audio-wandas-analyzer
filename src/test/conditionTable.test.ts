/** The table under a comparison of conditions (screens/conditionTable.ts, runtime/compare/stageTable.ts): what it asks and what it writes. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { getStrings } from '../shared/i18n/strings';
import { conditionTable } from '../webview/charts/conditionTable';
import type { FigureDrawPayload, FigureDrawResult } from '../shared/protocol/generated/backendProtocolSchema';
import { createCompareOverlayScreen, type OverlayPaint } from '../webview/screens/compareOverlay';
import type { TableNames } from '../webview/screens/conditionTable';
import { figurePage, pictureGestures, WORDS } from './helpers/figureStandIn';
import { stageTableHtml } from '../webview/runtime/compare/stageTable';

const words = getStrings('en');
const FIX = 'Fix: src/webview/runtime/compare/stageTable.ts';
const column = (line: string, values: Array<number | null>, ends?: [Array<number | null>, Array<number | null>], xs = [500, 1000, 2000]) =>
    ({ lane: '', line, quantity: 'level' as const, xs, values, axis: 'Level [dBFS]', ...(ends ? { low: ends[0], high: ends[1] } : {}) });

test('the table asks the mean of the base and of each condition, and each one\'s difference from the same mean; only the recordings it names', () => {
    const spec = conditionTable({ base: ['a', 'b'], compare: [['c', 'd'], 'e'], keys: ['a', 'b', 'c', 'd', 'e', 'f'].map(key => ({ key, state: 'usable' as const, version: '1' })) });
    assert.deepEqual(spec.lanes[0].lines.map(line => line.of), [{ mean: ['a', 'b'] }, { mean: ['c', 'd'] }, { key: 'e' }]);
    assert.deepEqual(spec.lanes[1].lines.map(line => line.of), [{ meanDelta: { compare: ['c', 'd'], base: ['a', 'b'] } }, { delta: { compare: 'e', base: ['a', 'b'], of: 'mean' } }]);
    const roles = 'Rule: the table is of the recordings the figure draws: the compared line\'s role says whose unit the others are matched against (docs/display-rules/R04.md). Fix: src/webview/charts/conditionTable.ts';
    assert.deepEqual(spec.lanes.map(lane => lane.lines.map(line => line.role)), [['base', 'compare1', 'compare2'], ['compare1', 'compare2']], roles);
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

test('a row of an uncalibrated condition says so under a calibrated caption, as the legend does; a row renamed is written again with no new picture', async () => {
    const page = figurePage(), doc = page.document;
    const el = (): HTMLElement => doc.body.appendChild(doc.createElement('div'));
    const written: TableNames[] = [];
    const screen = createCompareOverlayScreen({
        document: doc, host: el(), readout: el(), headlineHost: el(), headlineButton: { element: el(), listen: '', none: '' }, zoomAttributes: el(), drawnAttribute: el(), legendElement: el(), answers: page.answers, words: WORDS, label: 'overlay', gestures: pictureGestures().gestures,
        zoom: () => ({}), freshZoom: () => ({}), rerender: () => undefined,
        tableView: { offer: rows => rows !== null, busy: () => undefined, write: (columns, names) => { if (columns) written.push(names); }, onToggle: () => undefined },
    });
    let baseName = 'the base';
    const paint: OverlayPaint = { keyOf: path => ({ key: path, state: 'usable', version: '1' }), beside: line => line, name: line => line, baseName: (_counts, mean) => (mean ? baseName : 'the median'), style: () => ({ colour: '#000000', width: 1 }), legend: () => 0 };
    const picture = (payload: FigureDrawPayload): FigureDrawResult => ({
        status: 'picture', figureId: payload.figureId, generation: payload.generation, requestNumber: payload.requestNumber, pictureId: `p${payload.figureId}`, dataId: 'd',
        lanes: payload.spec.lanes.map(lane => ({
            id: lane.id, kind: 'lines' as const, range: { x: [20, 8000], y: [-90, 0] },
            axis: { quantity: 'level' as const, unit: 'Pa', reference: 2e-5, referenceLabel: 'dB SPL', calibration: 'calibrated' as const, xScale: 'log' as const, yScale: 'linear' as const, x: 'band' as const, of: 'level' as const },
            lines: [],
        })),
        headlines: [],
        members: { shown: { used: [], n: 0, excluded: [] }, combined: { used: [], n: 0, excluded: [] }, calibration: 'calibrated', lines: ([['base', 'calibrated'], ['compare1', 'uncalibrated'], ['compare2', 'calibrated']] as const).map(([line, calibration]) => ({ line, drawn: true, used: [], n: 1, excluded: [], calibration })) },
    } as unknown as FigureDrawResult);
    screen.show({ others: [], base: ['/a1', '/a2'], compare: [{ line: 'B', members: ['/b1', '/b2'] }, { line: 'C', members: ['/c1', '/c2'] }], delta: false }, paint);
    // The figure's picture, then the table's own.
    for (let round = 0; round < 2; round += 1) for (const draw of page.draws()) draw.answer(picture(draw.message.payload as FigureDrawPayload));
    const exported = async (): Promise<number> => {
        const taken = page.take(message => message.command === 'figure-export');
        for (const asked of taken) asked.answer({ status: 'rows', dataId: 'd', axes: [], columns: [] });
        await new Promise(resolve => { setImmediate(resolve); });
        return taken.length;
    };
    await exported();
    assert.deepEqual(written, [{ base: 'the base', compare: [`B${WORDS.axisUncalibrated}`, 'C'] }], 'Rule: levels of an uncalibrated recording say so (docs/display-rules/R04.md). Fix: src/webview/screens/compareOverlay.ts writeTable()');
    // Only a name changes: no new picture comes of the same spec, and the rows are written under it all the same.
    baseName = 'renamed';
    screen.show({ others: [], base: ['/a1', '/a2'], compare: [{ line: 'B', members: ['/b1', '/b2'] }, { line: 'C', members: ['/c1', '/c2'] }], delta: false }, paint);
    await exported();
    assert.equal(written.at(-1)?.base, 'renamed', 'Rule: a table shown is never left waiting for a picture that does not come. Fix: src/webview/screens/conditionTable.ts paint()');
    screen.hide();
});
