/**
 * A folder of recordings with a value each and the distribution of it alone in the window, through the REAL backend:
 * for the specs of its pictures (distributionPictures.spec.ts) and of the row of recordings under it (distributionRow.spec.ts).
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test, type Page } from './canvasAudit';
import { backendRequired, openEntry, pickCsv, type ScannedFile } from './entryHelpers';
import { bridgeComparison, bridgeTiles, RealBackend } from './realBackend';
import { getStrings } from '../../shared/i18n/strings';

export const STR = getStrings('en');
export const RATE = 8000;
export let folder = '';
let backend: RealBackend | undefined;
export let backendError = '';
export const NAMES = Array.from({ length: 70 }, (_, index) => `fan_${String(index + 1).padStart(2, '0')}.wav`);

function wav(amplitude: number, hz: number): Buffer {
    const data = Buffer.alloc(RATE * 2);
    for (let index = 0; index < RATE; index++) data.writeInt16LE(Math.round(amplitude * 32767 * Math.sin(2 * Math.PI * hz * index / RATE)), index * 2);
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + data.length, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
    head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(data.length, 40);
    return Buffer.concat([head, data]);
}
/** Writes the recordings and starts the backend before the file's tests, and takes both away after them. */
export function withRecordings(): void {
    test.beforeAll(() => {
        folder = mkdtempSync(path.join(os.tmpdir(), 'awa-dist-pictures-'));
        NAMES.forEach((name, index) => writeFileSync(path.join(folder, name), wav(0.01 * (index + 1), 300 + 40 * index)));
        try { backend = new RealBackend(); } catch (error) { backendError = error instanceof Error ? error.message : String(error); }
    });
    test.afterAll(() => {
        backend?.close();
        if (folder) rmSync(folder, { recursive: true, force: true });
    });
}
export const ready = (): boolean => {
    if (!backend && backendRequired()) throw new Error(`the Python backend is required here (AWA_REQUIRE_BACKEND, or the repo's .venv) but could not be used: ${backendError}`);
    return !!backend;
};

export interface Picture { file: string; drawn: boolean; middle: number; left: number; top: number; width: number; height: number }
export interface Lane { left: number; right: number; foot: number; range: [number, number]; bars: number; places: Record<string, number>; pictured: boolean; yTicks: number }
export interface Seen { pictures: Picture[]; lane: Lane; waiting: boolean }
const HOST = '[data-entry-dist-figure] canvas[data-figure]';
export const seen = (page: Page): Promise<Seen> => page.evaluate(selector => {
    type Inspected = HTMLCanvasElement & { __figureInspect: () => { waiting: boolean; lanes: Array<{ frame: { left: number; top: number; width: number; height: number }; range: { x: [number, number] }; yTicks: unknown[]; pictured?: boolean; bins: { bars: unknown[]; dots: Array<{ key: string; px: number }>; ticks: Array<{ key: string; px: number }> } }> } };
    const canvas = document.querySelector<Inspected>(selector)!, figure = canvas.__figureInspect(), own = canvas.getBoundingClientRect(), [lane] = figure.lanes;
    return {
        waiting: figure.waiting,
        pictures: [...document.querySelectorAll<HTMLElement>('.entry-dist-pictures:not([hidden]) .entry-dist-picture')].map(host => { const box = host.getBoundingClientRect(); return { file: host.dataset.key ?? '', drawn: host.classList.contains('is-drawn') && !!host.querySelector('canvas'), middle: box.left + box.width / 2, left: box.left, top: box.top, width: box.width, height: box.height }; }),
        lane: { left: own.left + lane.frame.left, right: own.left + lane.frame.left + lane.frame.width, foot: own.top + lane.frame.top + lane.frame.height, range: lane.range.x, bars: lane.bins.bars.length, places: Object.fromEntries([...lane.bins.dots, ...lane.bins.ticks].map(row => [row.key, own.left + row.px])), pictured: lane.pictured === true, yTicks: lane.yTicks.length },
    };
}, HOST);
/** What the readout's row says: the point read, and the note where none is. */
export const said = (page: Page): Promise<string> => page.locator('.entry-dist-note').innerText();

export interface AloneOptions {
    width?: number;
    height?: number;
    /** Each recording's score, by its place; left out: spread evenly. */
    score?: (index: number) => number;
    /** Each recording's line, by which the distribution is grouped. */
    line?: (index: number) => string;
    /** As the browser version has it. */
    browser?: boolean;
    /** The entry Recipe the host reports. */
    recipe?: Record<string, unknown>;
}

/** `count` recordings with a score each, the distribution of it alone in the window. */
export async function openAlone(page: Page, count: number, { width = 1280, height = 900, score = index => (index + 1) / (count + 1), line, browser = false, recipe }: AloneOptions = {}): Promise<{ files: string[]; asked: () => string[]; done: () => Promise<void> }> {
    await page.setViewportSize({ width, height });
    if (browser) await page.addInitScript(() => {
        let host: unknown;
        Object.defineProperty(window, '__AWA_HOST__', { get: () => (host ??= (window as unknown as { acquireVsCodeApi?: () => unknown }).acquireVsCodeApi?.()) });
    });
    if (browser) await page.goto('about:blank');
    const files: ScannedFile[] = NAMES.slice(0, count).map(name => ({ filePath: path.join(folder, name), result: { ok: true, input: { channels: [{}], durationS: 1, fs: RATE } } }));
    await openEntry(page, files, { language: 'en', ...(recipe ? { recipe } : {}) });
    const stopFigures = await bridgeComparison(page, backend!, recipe ?? {});
    const tiles = bridgeTiles(page, backend!, { files: files.map(file => file.filePath), notListed: STR.fileNotInSession, audio: file => `data:audio/wav;base64,${readFileSync(file).toString('base64')}` });
    await pickCsv(page, 'scores.csv', `filename,score${line ? ',line' : ''}\n${NAMES.slice(0, count).map((name, index) => `${name},${score(index)}${line ? `,${line(index)}` : ''}`).join('\n')}\n`);
    await page.locator('[data-action="entry-value"]').selectOption('csv:score');
    if (line) await page.locator('[data-action="entry-group"]').selectOption('csv:line');
    await page.locator('#arrange-switch [data-stop="distribution"]').click();
    await expect(page.locator('#arrange-switch')).toHaveAttribute('data-stop', 'distribution');
    await expect(page.locator('canvas.arrange-travel')).toHaveCount(0);
    return { files: files.map(file => file.filePath), asked: () => [...tiles.asked], done: async () => { await tiles.stop(); expect(await stopFigures(), 'the backend refused no request').toEqual([]); } };
}
export const zoom = async (page: Page, at: { x: number; y: number }, turns: number): Promise<void> => {
    await page.mouse.move(at.x, at.y);
    await page.keyboard.down('Control');
    for (let turn = 0; turn < Math.abs(turns); turn += 1) await page.mouse.wheel(0, Math.sign(turns) * -200);
    await page.keyboard.up('Control');
};

