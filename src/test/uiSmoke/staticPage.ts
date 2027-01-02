import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { renderComparisonDocument } from '../../webview/panels/comparisonDocument';
import { DEFAULT_SPECTROGRAM_SETTINGS } from '../../shared/analysis/analysisTypes';

/** The browser version's page (static host) for the smoke specs, served from the built bundles with a stand-in Worker. */

// The Worker posts `{requestId, result}`; the fixture lines carry `requestId` beside the result fields.
function workerFixture(entry: { command: string; response: Record<string, unknown> }) {
    const { requestId: _requestId, ...response } = entry.response;
    return { ...entry, response };
}

/** A mono 16-bit WAV of 28 silent samples: its header says one channel, as the entry table reads it at open. */
export function tinyWav(): Buffer {
    const wav = Buffer.alloc(100);
    wav.write('RIFF', 0); wav.writeUInt32LE(92, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16);
    wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(48000, 24); wav.writeUInt32LE(96000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34);
    wav.write('data', 36); wav.writeUInt32LE(56, 40);
    return wav;
}

/** `detail: 'none'`: a track's detail is answered, validly, with no channel (so no spectrogram), as the page must also take. */
function staticWorkerInit(detail: 'spectrogram' | 'none' = 'spectrogram'): string {
    const fixtures = JSON.parse(readFileSync(join(process.cwd(), 'src/test/fixtures/backendProtocol.json'), 'utf8')).validResponses;
    return `window.prompt = () => '1';
        const fixtures = ${JSON.stringify(fixtures.map(workerFixture))};
        window.Worker = class {
            terminate() {}
            postMessage(command) {
                // A page whose Python is still starting (#884): the Worker takes commands and answers none yet.
                if (window.__pythonStarting) return;
                if (command.cmd === 'track-answers') window.__rowAsks = (window.__rowAsks ?? 0) + 1;
                // The recording strip (#874): what the page sent of a take, and the keys of what the figure service drew.
                if (['live', 'live-end', 'figure-draw'].includes(command.cmd)) (window.__stripAsks ??= []).push({ cmd: command.cmd, owner: command.owner,
                    startFrame: command.startFrame, channels: command.channels, rate: command.rate, bytes: command.bytes?.byteLength, keys: (command.spec?.keys ?? []).map(key => key.key) });
                const result = command.cmd === 'load' ? { filePath: '/sources/' + command.sourceId }
                    : ['unload', 'clear', 'export-plan', 'live-end'].includes(command.cmd) ? {}
                    // The strip's pictures are answered as overtaken (no picture, no failure): what is checked is what is asked.
                    // So is the entry table's distribution (drawn once a CSV is attached, as the samples' scores are): this Worker has no figure service.
                    : command.cmd === 'figure-draw' && ((command.spec?.keys ?? []).some(key => String(key.key).startsWith('live-')) || (command.spec?.lanes ?? []).some(lane => lane.kind === 'bins'))
                        ? { status: 'superseded', figureId: command.figureId, generation: command.generation, requestNumber: command.requestNumber }
                    : command.cmd === 'live' ? { fromSeconds: command.startFrame / command.rate, toSeconds: command.startFrame / command.rate + command.bytes.byteLength / 4 / command.channels / command.rate,
                        windowSeconds: 10, channels: Array.from({ length: command.channels }, (_, index) => ({ signal: 'live-signal-' + index, image: 'live-image-' + index })) }
                    // A row's answers (the keys its Figure is drawn from): with detail 'none', a valid answer with no channel.
                    : command.cmd === 'track-answers' && ${detail === 'none'} ? { filePath: command.filePath, channels: [], sampleRateHz: 16000, durationSeconds: 2, windowSize: 1024, hopSize: 256, windowed: false, calibrationSignature: '', analysisRevision: command.analysisRevision ?? 0, sourceVersion: command.sourceVersion ?? '', stftSignature: '' }
                    : command.cmd === 'scan' ? { ok: true, input: { id: 'i', fs: 16000, channels: [0], durationS: 2, unit: 'FS', ref: 1, levelReferenceLabel: 'dBFS', calibrationStatus: 'uncalibrated', fullScale: true },
                        stage: { frame: 'NOctFrame', kind: 'bar', xs: [25], values: [-40] }, specVersion: 1, wandasVersion: '0.9.0', elapsedMs: 1 }
                    : { ...fixtures.find(entry => entry.command === command.cmd)?.response, filePath: command.filePath,
                        ...(command.cmd === 'analyze' ? { channelCount: 1, ...(${detail === 'none'} ? { durationSeconds: 2, sampleCount: 32000 } : {}), channels: [{ label: 'Channel 1', peakAbsolute: 1, fullScale: true, sourceUnit: 'FS', sourceLevelReferenceLabel: 'dBFS' }] } : {}) };
                queueMicrotask(() => this.onmessage({ data: { requestId: command.requestId, result } }));
            }
        };`;
}

/** What the page asks for, by path below the page: the page itself, a bundle, a recipe or the recording worklet. */
function staticResponse(name: string, init: string): { contentType: string; body: string } {
    if (!name) {
        return { contentType: 'text/html', body: renderComparisonDocument({ mode: 'results', results: [], spectrogramSettings: DEFAULT_SPECTROGRAM_SETTINGS }, {
            runtimeScriptUri: './comparisonRuntime.js', hostScriptUri: './staticHost.js', cspSource: "'self'", language: 'en', appVersion: '0.0.0',
        }) };
    }
    if (name.startsWith('recipes/')) {
        return { contentType: 'application/json', body: JSON.stringify({ schema: 'wandas.recipe', version: 2, inputs: [{ id: 'input-0', name: 'signal', kind: 'frame' }], nodes: [], output: 'input-0' }) };
    }
    // The recording's AudioWorklet is shipped from browser/ beside the bundles (scripts/build-browser.js).
    const file = name === 'recorder.worklet.js' ? join(process.cwd(), 'browser', name) : join(process.cwd(), 'dist/webview', name);
    return { contentType: 'text/javascript', body: (name === 'staticHost.js' ? init : '') + readFileSync(file, 'utf8') };
}

/** Serves the Pages build (static host + modular runtime) with a fixture Worker in place of Pyodide. `query`: of the address it is opened at. */
export async function openStaticPage(page: Page, extraInit = '', detail: 'spectrogram' | 'none' = 'spectrogram', query = ''): Promise<void> {
    const init = staticWorkerInit(detail) + extraInit;
    await page.route('http://awa.test/**', async route => {
        await route.fulfill(staticResponse(new URL(route.request().url()).pathname.slice(1), init));
    });
    await page.goto(`http://awa.test/${query}`);
}

/**
 * The same page from a real server on localhost: a secure context, where the browser offers the microphone, and
 * where an AudioWorklet's module loads (Playwright's routes do not reach worklet requests). Returns its closer.
 */
export async function openServedStaticPage(page: Page, extraInit = ''): Promise<() => Promise<void>> {
    const init = staticWorkerInit('spectrogram') + extraInit;
    const server = createServer((request, response) => {
        try {
            const { contentType, body } = staticResponse(new URL(request.url ?? '/', 'http://localhost').pathname.slice(1), init);
            response.writeHead(200, { 'Content-Type': contentType }).end(body);
        } catch { response.writeHead(404).end(); }
    });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    await page.goto(`http://localhost:${(server.address() as AddressInfo).port}/`);
    return () => new Promise<void>(resolve => { server.close(() => resolve()); });
}
