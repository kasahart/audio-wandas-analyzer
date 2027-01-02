import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import type { ComparisonTrackState, LoopRegion, TrackId } from '../webview/runtime/common/types';
import type { TrackRecord } from '../webview/runtime/tracks/trackStore';
import { createTrackExports, type TrackExportsDeps } from '../webview/runtime/tracks/trackExports';
import { withoutLines } from '../webview/figure/exportTable';

const strings = getStrings('en');
const tick = (): Promise<void> => new Promise(resolve => { setTimeout(resolve, 0); });

/** The exports over tracks of 2 s at the offsets given, on a page with no row drawn; `waits`: the timers asked for, run by hand. */
function mount(offsets: number[], extra: Partial<TrackExportsDeps> = {}) {
    const posted: Array<Record<string, unknown>> = [], statuses: string[] = [], saved: Array<{ file: unknown; done: string }> = [], waits: Array<() => void> = [];
    const records = offsets.map((offsetSeconds, index) => ({
        id: `t${index}` as TrackId, protocolIndex: index, runtime: { offsetSeconds, hidden: false },
        result: { filePath: `/r/${index}.wav`, fileName: `${index}.wav`, durationSeconds: 2, sampleRateHz: 8000, channels: [] } as unknown as ComparisonTrackState,
    }) as unknown as TrackRecord);
    const loop: { now: LoopRegion | null } = { now: null }, looked = new Set<TrackId>();
    const document = new JSDOM('<!doctype html><body><div id="tracks-wrapper"></div></body>').window.document;
    const exports = createTrackExports({
        document, strings,
        window: { setTimeout: (run: () => void) => { waits.push(run); return waits.length; } },
        messaging: { post: message => { posted.push(message as unknown as Record<string, unknown>); } },
        saving: { save: (file, done) => { saved.push({ file, done }); }, sayOnceSaved: () => undefined },
        announce: () => undefined, taskStatus: (text, state) => { statuses.push(`${state}: ${text}`); },
        trackStore: { activeIds: () => records.map(record => record.id), require: id => records.find(record => record.id === id)!, isPassing: id => looked.has(id), globalSpan: () => ({ startSec: 0, endSec: 4, spanSec: 4 }) },
        cursor: () => 0.25, loop: () => loop.now, titleOf: result => result.fileName,
        drawEveryRow: () => undefined, rowsBusy: () => false, openRequestIds: () => new Set(), cursorFigure: () => null,
        askCursorSpectra: () => false, drawCursorSpectrum: () => undefined,
        ...extra,
    });
    return { exports, posted, statuses, saved, waits, loop, looked, records };
}

test('the loop as WAV: each recording\'s own part of it by its offset, one it does not reach left out; none, no loop: said', () => {
    const { exports, posted, loop } = mount([0, 2.5]);
    exports.wavLoop();
    assert.deepEqual(posted.pop(), { type: 'show-info', message: strings.exportWavNoLoop });
    loop.now = { start: 0.25, end: 0.75 };
    exports.wavLoop();
    assert.deepEqual(posted.pop(), {
        type: 'export-wav-loop', filePaths: ['/r/0.wav', '/r/1.wav'], startNorm: 0.25, endNorm: 0.75,
        fileRegions: [{ filePath: '/r/0.wav', startNorm: 0.5, endNorm: 1 }, { filePath: '/r/1.wav', startNorm: 0, endNorm: 0.25 }],
    });
    loop.now = { start: 0.5, end: 0.6 };
    exports.wavLoop();
    assert.deepEqual(posted.pop(), { type: 'show-info', message: strings.exportWavNoOverlap });
    // Every track closed, the loop still there: said too, not a press that does nothing.
    const closed = mount([]);
    closed.loop.now = { start: 0.25, end: 0.75 };
    closed.exports.wavLoop();
    assert.deepEqual(closed.posted.pop(), { type: 'show-info', message: strings.exportWavNoOverlap });
});

test('the cursor spectrum\'s table waits for the answers at the cursor, and is named by its time and its data', async () => {
    let onTheWay = true, drawn = 0;
    const figure = { inspect: () => ({ waiting: false, pictureId: 'p' }), shown: () => true, exportCsv: () => Promise.resolve({ status: 'rows', header: ['Hz', 'dB'], rows: [[1, 2]], dataId: 'd1' }) };
    const { exports, saved, waits, statuses } = mount([0], {
        cursorFigure: () => figure as unknown as ReturnType<TrackExportsDeps['cursorFigure']>, askCursorSpectra: () => onTheWay, drawCursorSpectrum: () => { drawn += 1; },
    });
    exports.csv();
    assert.deepEqual([drawn, waits.length, statuses], [0, 1, [`busy: ${strings.exportCsvBusy}`]], 'nothing is written while an answer is on its way');
    onTheWay = false;
    waits.pop()!();
    await tick();
    assert.equal(drawn, 1);
    assert.equal((saved[0].file as { name: string }).name, 'spectrum-export_0-01.00_d1.csv');
    assert.equal(saved[0].done, strings.exportCsvDone);
});

test('with nothing to write, the table, the image and the report say so', () => {
    const none = mount([]);
    none.exports.csv();
    none.exports.png();
    none.exports.report();
    assert.deepEqual(none.posted.map(message => message['type']), ['show-info', 'show-info', 'show-info']);
    assert.equal(none.statuses.every(status => status.startsWith('failed: ')), true);
    assert.equal(none.saved.length, 0);
});

test('the report is of every track, named after the first', () => {
    const { exports, posted } = mount([0, 1]);
    exports.report();
    const [message] = posted;
    assert.equal(message['type'], 'export-report-options');
    assert.equal(message['defaultName'], '0');
    assert.match(String(message['markdownContent']), /0\.wav[\s\S]*1\.wav/);
});

test('a track hidden is not in the loop\'s WAV files; with every track hidden there is nothing to write, and that is said (#1252)', () => {
    const { exports, posted, loop, records } = mount([0, 0]);
    loop.now = { start: 0, end: 0.25 };
    records[1].runtime.hidden = true;
    exports.wavLoop();
    assert.deepEqual(posted.pop()!['filePaths'], ['/r/0.wav'], 'Rule: an export holds what is shown (#1252). Fix: src/webview/runtime/tracks/trackExports.ts: wavLoop leaves hidden tracks out');
    records[0].runtime.hidden = true;
    exports.wavLoop();
    assert.deepEqual(posted.pop(), { type: 'show-info', message: strings.exportWavNoOverlap });
});

test('one shown for a look is in no file', () => {
    const { exports, posted, loop, looked } = mount([0, 0]), rule = 'Rule: a recording shown for a look is exported nowhere (docs/design-spec.md D11). Fix: records() in src/webview/runtime/tracks/trackExports.ts';
    looked.add('t1' as TrackId);
    loop.now = { start: 0, end: 0.25 };
    exports.wavLoop();
    assert.deepEqual((posted.pop() as { filePaths: string[] }).filePaths, ['/r/0.wav'], rule);
    exports.report();
    assert.doesNotMatch(String((posted.pop() as { markdownContent: string }).markdownContent), /1\.wav/, rule);
    const column = (line: string) => ({ line, lane: 'l', key: line, xs: [1, 2], values: [3, 4], axis: 'dB' }) as never;
    const table = withoutLines({ status: 'rows', dataId: 'd', header: ['a f', 'a', 'b f', 'b'], rows: [['1', '3', '1', '3'], ['2', '4', '2', '4']], columns: [column('a'), column('b')], used: new Map() }, line => line === 'a');
    assert.deepEqual(table.status === 'rows' && [table.header, table.rows], [['b f', 'b'], [['1', '3'], ['2', '4']]], rule);
});
