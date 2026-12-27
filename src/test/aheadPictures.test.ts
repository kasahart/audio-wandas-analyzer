/**
 * The pictures had ahead for the way between the arrangements (runtime/compare/aheadPictures.ts): asked only while the page is
 * at rest, one at a time, in the order given, and given up for anything the user or another screen asks. The drawing of
 * one (a Figure out of sight) is src/test/uiSmoke/arrangeTravel.spec.ts's.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { AHEAD_REST_MS, createAheadPictures } from '../webview/runtime/compare/aheadPictures';
import { LARGE_BASE, LARGE_BASE_S, withinUnasked } from '../webview/runtime/common/unaskedLimit';
import type { ThumbRow } from '../webview/runtime/common/rowThumbs';

const RULE = 'Rule: what is read unasked is read only while nothing the user asked for runs, one recording at a time, and stops at once for the user (docs/display-rules.md R1).';
const FIX = 'Fix: src/webview/runtime/compare/aheadPictures.ts';

function page(files: readonly string[]) {
    const dom = new JSDOM('<body></body>', { pretendToBeVisual: true }), { document } = dom.window;
    let clock = 0, next = 0;
    const timers = new Map<number, { at: number; run: () => void }>();
    const view = {
        performance: { now: () => clock },
        setTimeout: (run: () => void, ms = 0) => { timers.set(++next, { at: clock + ms, run }); return next; },
        clearTimeout: (id: number) => { timers.delete(id); },
        addEventListener: dom.window.addEventListener.bind(dom.window), removeEventListener: dom.window.removeEventListener.bind(dom.window),
    } as unknown as Window;
    const run = (ms: number): void => {
        const until = clock + ms;
        for (;;) {
            const [id, due] = [...timers].filter(([, timer]) => timer.at <= until).sort((a, b) => a[1].at - b[1].at)[0] ?? [];
            if (id === undefined || !due) break;
            timers.delete(id);
            clock = Math.max(clock, due.at);
            due.run();
        }
        clock = until;
    };
    const asked: string[] = [], had = new Set<string>(), answered = new Set<string>();
    const state = { busy: false, rows: files.map(file => ({ key: file, filePath: file, name: file })) as unknown as ThumbRow[] };
    const ahead = createAheadPictures({
        document, window: view, figures: {} as never, words: {} as never,
        rows: () => state.rows, has: file => had.has(file),
        // (An answer with no picture in it: a recording too short for one.)
        value: row => (answered.has(row.key) ? { image: null } as never : undefined),
        ask: row => { asked.push(row.filePath); const id = `tile:${asked.length}`; ahead.posted({ type: 'tile', requestId: id }); return id; },
        give: file => { had.add(file); }, busy: () => state.busy,
    });
    const answer = (): void => { answered.add(asked.at(-1)!); had.add(asked.at(-1)!); ahead.received({ type: 'tile-result', requestId: `tile:${asked.length}` }); };
    return { ahead, asked, state, run, answer, timers, press: () => document.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true })) };
}

test('at rest, the pictures not had are asked for in the order given, one after another\'s answer; nothing before the page has rested', () => {
    const p = page(['a', 'b', 'c']);
    p.run(AHEAD_REST_MS - 100);
    assert.deepEqual(p.asked, [], `${RULE} ${FIX} atRest`);
    p.run(200);
    assert.deepEqual(p.asked, ['a']);
    p.run(5000);
    assert.deepEqual(p.asked, ['a'], 'one at a time: the next waits for the answer');
    p.answer(); p.run(100);
    assert.deepEqual(p.asked, ['a', 'b']);
    p.answer(); p.run(100); p.answer(); p.run(60_000);
    assert.deepEqual(p.asked, ['a', 'b', 'c'], 'each once, then nothing more');
    assert.equal(p.timers.size, 0, `with every picture had nothing goes on in the background. ${FIX} step`);
    p.ahead.dispose();
});

test('a request of anything else, a file being read, or a hand on the page puts it off until the page has rested again', () => {
    const p = page(['a', 'b', 'c', 'd']);
    p.ahead.posted({ type: 'figure-request', requestId: 'x1' });
    p.run(10_000);
    assert.deepEqual(p.asked, [], `${RULE} ${FIX} posted`);
    p.ahead.received({ type: 'figure-result', requestId: 'x1' });
    p.run(AHEAD_REST_MS - 100);
    assert.deepEqual(p.asked, []);
    p.run(200);
    assert.deepEqual(p.asked, ['a']);
    p.press(); p.answer(); p.run(AHEAD_REST_MS / 2);
    assert.deepEqual(p.asked, ['a'], `${RULE} A press while one is read: no other after it. ${FIX} stir`);
    p.run(AHEAD_REST_MS);
    assert.deepEqual(p.asked, ['a', 'b']);
    p.state.busy = true; p.answer(); p.run(20_000);
    assert.deepEqual(p.asked, ['a', 'b'], 'not while files are being read');
    p.state.busy = false; p.run(AHEAD_REST_MS);
    assert.deepEqual(p.asked, ['a', 'b', 'c']);
    // Letting go of what is held asks for nothing, and is waited for by nobody.
    p.answer(); p.ahead.posted({ type: 'request', command: 'figure-release', requestId: 'r' }); p.run(200);
    assert.deepEqual(p.asked, ['a', 'b', 'c', 'd']);
    p.ahead.dispose();
});

test('a scan whose place a newer one took is not waited for, nor one the host never answers for ever', () => {
    const p = page(['a']);
    p.ahead.posted({ type: 'compare-scan', requestId: 'compare-1' });
    p.ahead.posted({ type: 'compare-scan', requestId: 'compare-2' });
    assert.equal(p.ahead.inspect().waiting, 1, `${FIX} posted (askerOf)`);
    p.ahead.received({ type: 'compare-scan-result', requestId: 'compare-2' });
    assert.equal(p.ahead.inspect().waiting, 1, 'a file of a scan is not its end');
    p.ahead.received({ type: 'compare-scan-done', requestId: 'compare-2' });
    p.run(AHEAD_REST_MS * 2);
    assert.deepEqual(p.asked, ['a']);
    p.ahead.dispose();
});

test('what may be read unasked is the first of the recordings, up to the project\'s limits of number and of length', () => {
    const rows = Array.from({ length: 80 }, (_, index) => ({ index, seconds: 1 }));
    assert.deepEqual(withinUnasked(rows).map(row => row.index), Array.from({ length: LARGE_BASE }, (_, index) => index), `${RULE} Fix: src/webview/runtime/common/unaskedLimit.ts withinUnasked`);
    assert.equal(withinUnasked(rows.map(row => ({ ...row, seconds: LARGE_BASE_S / 3 }))).length, 3, 'no more audio than the limit');
    assert.equal(withinUnasked([{}, {}]).length, 2, 'of an unknown length: counted by number');
});
