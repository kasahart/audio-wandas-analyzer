import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { useLightLevelColors } from '../webview/shell/levelColours';
import { composeTrackCanvases, fittedText, rowSays, rowSaysPlaced, triggerAnchorDownload, visibleExportCanvases } from '../webview/runtime/common/exportDownloads';
import { HostMessenger } from '../webview/runtime/common/hostMessaging';
import type { RuntimeWindow } from '../webview/runtime/common/types';

test('triggerAnchorDownload clicks a temporary anchor and removes it', () => {
    const dom = new JSDOM('<body></body>');
    const document = dom.window.document;
    const clicked: Array<{ href: string; download: string }> = [];
    dom.window.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) {
        clicked.push({ href: this.href, download: this.download });
    };
    triggerAnchorDownload(document, 'data:text/csv,a', 'spectrum-export.csv');
    assert.deepEqual(clicked, [{ href: 'data:text/csv,a', download: 'spectrum-export.csv' }]);
    assert.equal(document.querySelectorAll('a').length, 0);
});

test('an exported file goes to the browser as a download at once; in VS Code it is asked to be saved, and is saved only when the host says so', async () => {
    const dom = new JSDOM('<body></body>');
    const clicked: Array<{ href: string; download: string }> = [];
    dom.window.HTMLAnchorElement.prototype.click = function (this: HTMLAnchorElement) { clicked.push({ href: this.href, download: this.download }); };
    const page = dom.window as unknown as RuntimeWindow;
    const image = { name: 'a.png', dataUrl: 'data:image/png;base64,AQID' }, table = { name: 'a.csv', csv: 'x\r\n' };
    const state = { getState: () => undefined, setState: () => undefined };
    const texts: string[][] = [], posted: Array<Record<string, unknown>> = [];
    const browser = new HostMessenger({ ...state, postMessage: message => { posted.push(message as Record<string, unknown>); }, downloadFile: (...file) => { texts.push(file); } }, page);
    assert.deepEqual([await browser.saveFile(dom.window.document, image), await browser.saveFile(dom.window.document, table)], ['a.png', 'a.csv']);
    assert.deepEqual([clicked, texts, posted], [[{ href: image.dataUrl, download: 'a.png' }], [['x\r\n', 'a.csv', 'text/csv;charset=utf-8']], []]);

    let tell: (message: unknown) => void = () => undefined;
    const desktop = new HostMessenger({ ...state, postMessage: message => { posted.push(message as Record<string, unknown>); }, onMessage: listener => { tell = listener; return () => undefined; } }, page);
    const said: unknown[] = [];
    const saves = [image, table, image].map(file => desktop.saveFile(dom.window.document, file).then(name => said.push(name), (error: Error) => said.push(error.message)));
    assert.deepEqual(posted.map(({ type, name, base64, text }) => [type, name, base64, text]), [['save-file', 'a.png', 'AQID', undefined], ['save-file', 'a.csv', undefined, 'x\r\n'], ['save-file', 'a.png', 'AQID', undefined]]);
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(said, [], 'nothing is saved before the host says so');
    const results = [{ saved: 'mine.png' }, { saved: null }, { error: 'disk full' }];
    for (const [at, result] of results.entries()) tell({ type: 'save-file-result', requestId: posted[at]['requestId'], ...result });
    await Promise.all(saves);
    assert.deepEqual(said, ['mine.png', null, 'disk full']);
    assert.equal(clicked.length, 1, 'VS Code gets no download of a data: address');
    // Named after a file whose name a disk elsewhere refuses: asked under a name that the host takes.
    void desktop.saveFile(dom.window.document, { name: 'run:01-notes.csv', csv: 'x' });
    assert.equal(posted.at(-1)?.name, 'run_01-notes.csv', 'Rule: every file asked to be saved is answered. Fix: saveFile in src/webview/runtime/common/hostMessaging.ts');
});

test('visibleExportCanvases skips a row\'s layer of lines (laid over its Figure by the composer) and hidden canvases', () => {
    const dom = new JSDOM('<div id="w"><canvas id="a"></canvas><canvas id="b" class="track-row-layer"></canvas>'
        + '<canvas id="c"></canvas><canvas id="d"></canvas><canvas id="e" class="track-row-layer"></canvas></div>');
    const wrapper = dom.window.document.getElementById('w');
    const parents: Record<string, unknown> = { a: wrapper, b: wrapper, c: wrapper, d: null, e: wrapper };
    wrapper!.querySelectorAll('canvas').forEach(canvas => {
        Object.defineProperty(canvas, 'offsetParent', { get: () => parents[canvas.id] });
    });
    assert.deepEqual(visibleExportCanvases(wrapper).map(canvas => canvas.id), ['a', 'c']);
    assert.deepEqual(visibleExportCanvases(null), []);
});

test('composeTrackCanvases stacks the ruler and the rows below each other, each at its own width from the left', () => {
    const draws: Array<[string, number, number]> = [];
    const fills: number[][] = [];
    const offscreen = {
        width: 0,
        height: 0,
        getContext: () => ({
            set fillStyle(_value: string) {},
            fillRect: (...args: number[]) => { fills.push(args); },
            drawImage: (image: { id: string }, x: number, y: number) => { draws.push([image.id, x, y]); },
        }),
    };
    const fakeDocument = { createElement: () => offscreen } as unknown as Document;
    const canvases = [
        { id: 'ruler', width: 300, height: 40 },
        { id: 'row', width: 200, height: 60 },
    ] as unknown as HTMLCanvasElement[];
    const composed = composeTrackCanvases(fakeDocument, canvases);
    assert.equal(composed, offscreen);
    assert.equal(offscreen.width, 300);
    assert.equal(offscreen.height, 100);
    assert.deepEqual(fills, [[0, 0, 300, 100]]);
    assert.deepEqual(draws, [['ruler', 0, 0], ['row', 0, 40]]);
});

test('composeTrackCanvases writes a named row\'s recording and channel on a line above it, and puts the ruler over the rows\' plots as the page has it', () => {
    const draws: Array<[string, number, number]> = [];
    const texts: Array<[string, number, number]> = [];
    const offscreen = {
        width: 0,
        height: 0,
        getContext: () => ({
            fillStyle: '', font: '', textBaseline: '',
            fillRect: () => undefined,
            fillText: (text: string, x: number, y: number) => { texts.push([text, x, y]); },
            drawImage: (image: { id: string }, x: number, y: number) => { draws.push([image.id, x, y]); },
        }),
    };
    const fakeDocument = { createElement: () => offscreen } as unknown as Document;
    // The rows are drawn at two device pixels a CSS px: their name lines are 36 device px high. The ruler starts
    // 50 CSS px right of the rows (over their plots, past their axis room): 100 device px in the image.
    const at = (left: number) => ({ getBoundingClientRect: () => ({ left }) });
    const canvases = [
        { id: 'ruler', width: 500, height: 80, clientWidth: 250, ...at(350) },
        { id: 'a', width: 600, height: 120, clientWidth: 300, ...at(300) },
        { id: 'b', width: 600, height: 120, clientWidth: 300, ...at(300) },
    ] as unknown as HTMLCanvasElement[];
    const names: Record<string, string> = { a: 'run1.wav · ch1', b: 'run2.wav' };
    composeTrackCanvases(fakeDocument, canvases, canvas => names[canvas.id] ?? '');
    assert.equal(offscreen.height, 80 + 36 + 120 + 36 + 120);
    assert.equal(offscreen.width, 600);
    assert.deepEqual(draws, [['ruler', 100, 0], ['a', 0, 116], ['b', 0, 272]]);
    assert.deepEqual(texts, [['run1.wav · ch1', 16, 98], ['run2.wav', 16, 254]]);
});

test('the rows\' image stands on the ground of the theme its canvases were drawn in, so their axis words are read on it (R5)', () => {
    const grounds: string[] = [], names: string[] = [];
    const context = { fillStyle: '', font: '', textBaseline: '', fillRect() { grounds.push(this.fillStyle); }, fillText() { names.push(this.fillStyle); }, drawImage: () => undefined };
    const fakeDocument = { createElement: () => ({ width: 0, height: 0, getContext: () => context }) } as unknown as Document;
    const canvases = [{ id: 'a', width: 600, height: 120, clientWidth: 300, getBoundingClientRect: () => ({ left: 0 }) }] as unknown as HTMLCanvasElement[];
    try {
        for (const light of [false, true]) { useLightLevelColors(light); composeTrackCanvases(fakeDocument, canvases, () => 'run1.wav'); }
    } finally { useLightLevelColors(false); }
    assert.deepEqual([grounds, names], [['#1e1e1e', '#f5f5f5'], ['#cccccc', '#1e1e1e']], 'Rule: docs/display-rules.md R5. Fix: exportDownloads.ts exportGround, exportName');
});

test('composeTrackCanvases reports failure when no 2D context is available', () => {
    const fakeDocument = { createElement: () => ({ getContext: () => null }) } as unknown as Document;
    assert.equal(composeTrackCanvases(fakeDocument, []), null);
});

test('a row with no Figure that says why (failed, still waiting) keeps its place in the image: its box is a piece, with its words', () => {
    const dom = new JSDOM('<div id="w"><canvas id="ruler"></canvas>'
        + '<div class="track-row-figure" id="drawn"><canvas id="fig"></canvas><canvas class="track-row-layer"></canvas><div class="track-row-says" hidden></div></div>'
        + '<div class="track-row-figure" id="failed"><canvas class="track-row-layer"></canvas><div class="track-row-says">Could not read the file</div></div>'
        + '<div class="track-row-figure" id="empty"><canvas class="track-row-layer"></canvas><div class="track-row-says" hidden></div></div></div>');
    const wrapper = dom.window.document.getElementById('w')!;
    wrapper.querySelectorAll<HTMLElement>('*').forEach(element => Object.defineProperty(element, 'offsetParent', { get: () => wrapper }));
    const pieces = visibleExportCanvases(wrapper);
    assert.deepEqual(pieces.map(piece => piece.id), ['ruler', 'fig', 'failed']);
    assert.deepEqual(pieces.map(rowSays), ['', '', 'Could not read the file']);
});

test('composeTrackCanvases writes a piece\'s words in its middle, a box of a row with no Figure at the canvases\' pixel ratio', () => {
    const texts: Array<[string, number, number, string]> = [];
    const draws: string[] = [];
    const ctx = {
        fillStyle: '', font: '', textBaseline: '', textAlign: '',
        measureText: (text: string) => ({ width: text.length * 6 }),
        fillRect: () => undefined,
        fillText(text: string, x: number, y: number) { texts.push([text, x, y, this.textAlign]); },
        drawImage: (image: { id: string }) => { draws.push(image.id); },
    };
    const offscreen = { width: 0, height: 0, getContext: () => ctx };
    const fakeDocument = { createElement: () => offscreen } as unknown as Document;
    const at = (left: number) => ({ getBoundingClientRect: () => ({ left }) });
    const pieces = [
        { id: 'a', width: 600, height: 120, clientWidth: 300, ...at(0) },
        // A row's box, no canvas: 300 × 60 CSS px, drawn at the canvases' two device pixels a CSS px.
        { id: 'failed', clientWidth: 300, clientHeight: 60, ...at(0) },
    ] as unknown as HTMLElement[];
    const says: Record<string, string> = { failed: 'Could not read the file\n  Press R to try again ' };
    composeTrackCanvases(fakeDocument, pieces, piece => `${piece.id}.wav`, piece => says[piece.id] ?? '');
    assert.deepEqual([offscreen.width, offscreen.height], [600, 36 + 120 + 36 + 120]);
    assert.deepEqual(draws, ['a'], 'a box draws no canvas');
    // The name lines at the left, the words centred in the box (192..312), a line each 30 device px apart.
    assert.deepEqual(texts, [
        ['a.wav', 16, 18, 'left'],
        ['failed.wav', 16, 174, 'left'],
        ['Could not read the file', 300, 252 - 15, 'center'],
        ['Press R to try again', 300, 252 + 15, 'center'],
    ]);
});

test('composeTrackCanvases writes one lane\'s words over that lane, where the page has them, not over the row\'s middle', () => {
    const texts: Array<[string, number, number]> = [];
    const ctx = {
        fillStyle: '', font: '', textBaseline: '', textAlign: '',
        measureText: (text: string) => ({ width: text.length * 6 }),
        fillRect: () => undefined, drawImage: () => undefined,
        fillText: (text: string, x: number, y: number) => { texts.push([text, x, y]); },
    };
    const offscreen = { width: 0, height: 0, getContext: () => ctx };
    const fakeDocument = { createElement: () => offscreen } as unknown as Document;
    // A row of 200 CSS px at two device pixels each: a waveform of 140 px over a spectrogram of 50 px, which says why it is not drawn.
    const row = { id: 'row', width: 600, height: 400, clientWidth: 300, getBoundingClientRect: () => ({ left: 0 }) } as unknown as HTMLElement;
    composeTrackCanvases(fakeDocument, [row], undefined, () => ({ text: 'Too short for a spectrogram', top: 150, height: 50 }));
    assert.deepEqual(texts, [['Too short for a spectrogram', 300, (150 + 25) * 2]]);
});

test('rowSaysPlaced reads where the page laid a lane\'s words (none: over the whole box)', () => {
    const dom = new JSDOM('<div class="track-row-figure" id="a"><canvas id="fig"></canvas><div class="track-row-says" style="top: 150px; height: 50px; bottom: auto">Too short</div></div>'
        + '<div class="track-row-figure" id="b"><div class="track-row-says">Failed</div></div>');
    assert.deepEqual(rowSaysPlaced(dom.window.document.getElementById('fig')!), { text: 'Too short', top: 150, height: 50 });
    assert.deepEqual(rowSaysPlaced(dom.window.document.getElementById('b')!), { text: 'Failed', top: null, height: null });
});

test('fittedText leaves the middle out of a text wider than its room and keeps its end', () => {
    const ctx = { measureText: (text: string) => ({ width: text.length * 6 }) } as unknown as CanvasRenderingContext2D;
    assert.equal(fittedText(ctx, 'short.wav', 100), 'short.wav');
    const fitted = fittedText(ctx, 'a_very_long_recording_name_for_line_3.wav · ch2', 120);
    assert.ok(fitted.length * 6 <= 120 && fitted.endsWith('ch2') && fitted.startsWith('a_very') && fitted.includes('…'), fitted);
    // Room for less than a character and the mark: the mark alone, never a text wider than its room; a pair of code units is kept whole.
    assert.equal(fittedText(ctx, 'ab', 6), '…');
    assert.equal(fittedText(ctx, '𝄞𝄞𝄞𝄞𝄞𝄞𝄞𝄞', 60).replace(/[𝄞…]/gu, ''), '');
});
