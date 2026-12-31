import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import type { CalibrationProfile } from '../shared/analysis/analysisTypes';
import { CALIBRATION_PROFILES_KEY } from '../shared/calibration/calibrationStore';
import { getStrings } from '../shared/i18n/strings';
import { withoutResponseEnvelope } from '../shared/protocol/schemaValidation';
import type { WebviewHostApi } from '../webview/runtime/common/types';
import { createPageCalibration } from '../webview/runtime/web/staticCalibration';
import { createStaticHost, type StaticHostDeps } from '../webview/runtime/web/staticHost';

// Calibration in the browser version (#1471): the page's store, and the host's use of it with the page's own dialogs.

const strings = getStrings('en');
type Command = Record<string, unknown> & { cmd: string; requestId: string };
const fixtures = JSON.parse(readFileSync(join(process.cwd(), 'src/test/fixtures/backendProtocol.json'), 'utf8')).validResponses as Array<{ command: string; response: Record<string, unknown> }>;

const content = (path: string): string => `sha256:${path.split('/').pop()}`;

/** The page on a real DOM, with a Worker that answers at once unless its command is `held`. */
function page({ storage, full = false }: { storage?: Record<string, string>; full?: boolean } = {}) {
    const dom = new JSDOM('<!doctype html><body><div id="app-footer"><div id="hint-footer"></div></div></body>', { url: 'http://localhost/' });
    const { document } = dom.window;
    for (const [key, value] of Object.entries(storage ?? {})) dom.window.localStorage.setItem(key, value);
    if (full) Object.defineProperty(dom.window, 'localStorage', { value: { getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); } } });
    const commands: Command[] = [];
    const held = new Map<string, Array<() => void>>();
    class AnsweringWorker {
        onmessage!: (event: { data: unknown }) => void;
        terminate(): void { /* Nothing runs. */ }
        postMessage(command: Command): void {
            commands.push(command);
            const answer = (): void => {
                const base = withoutResponseEnvelope(fixtures.find(fixture => fixture.command === command.cmd)?.response ?? {});
                const path = String(command.filePath);
                const own: Record<string, unknown> = command.cmd === 'load' ? { filePath: `/sources/${String(command.sourceId)}` }
                    : command.cmd === 'analyze' ? {
                        filePath: path, channelCount: 1, sourceContentId: content(path), calibrationProfile: command.calibrationProfile, analysisRevision: command.analysisRevision ?? 0,
                        channels: [{ label: 'ch0', peakAbsolute: 0.5, rawPeakFullScale: 0.5, fullScale: true, sourceUnit: 'FS', sourceLevelReferenceLabel: 'dBFS' }],
                    }
                    : command.cmd === 'calibration-survey' ? { contentId: content(path), channels: [{ label: 'ch0', peak: 0.5, factorMin: 1e-30, factorMax: 1e30, embedded: false }] }
                    : {};
                this.onmessage({ data: { requestId: command.requestId, result: { ...base, ...own } } });
            };
            const waiting = held.get(command.cmd);
            if (waiting) waiting.push(answer); else queueMicrotask(answer);
        }
    }
    const window = dom.window as unknown as Window & { __AWA_HOST__?: WebviewHostApi; __APP_STATE__?: unknown };
    window.__APP_STATE__ = { spectrogramSettings: { auto: true } };
    createStaticHost({
        window, document, fetch: async () => ({ ok: false, status: 404 }), Worker: AnsweringWorker,
        URL: { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }, setTimeout,
        limits: { maxInputBytes: 1024, maxCsvBytes: 1024, maxRecordingBytes: 1024, maxSources: 8, maxExportBytes: 65536 },
    } as unknown as StaticHostDeps);
    const host = window.__AWA_HOST__!;
    const received: Array<Record<string, unknown>> = [];
    host.onMessage!(message => received.push(message as Record<string, unknown>));
    const unreadable = new Set<string>();
    const open = (names: string[], lastModified = 1000): void => {
        const input = document.querySelector<HTMLInputElement>('input[webkitdirectory]')!;
        Object.defineProperty(input, 'files', { configurable: true, value: names.map(name => {
            const file = new File([new Uint8Array(16)], name, { lastModified });
            const slice = (): Blob => {
                if (unreadable.has(name)) return { arrayBuffer: async () => { throw new DOMException('changed', 'NotReadableError'); } } as unknown as Blob;
                return new Blob([new Uint8Array(1)]);
            };
            return Object.defineProperties(file, { webkitRelativePath: { value: `rec/${name}` }, slice: { value: slice } });
        }) });
        input.onchange!(new dom.window.Event('change'));
    };
    let selections = 0;
    const show = async (...names: string[]): Promise<void> => {
        host.postMessage({ type: 'analyze-selected-files', requestId: `s${++selections}`, filePaths: names.map(at) });
        await until(() => names.every(name => result(name) !== undefined), 'the tracks to load');
    };
    const result = (name: string): Record<string, unknown> | undefined => (received.filter(message => message.type === 'analysis-update').at(-1)?.results as Array<Record<string, unknown>> | undefined)
        ?.find(track => track.filePath === at(name));
    const box = (): HTMLElement | null => document.querySelector('[data-web-choice]');
    /** Presses the button of the open question that starts with `label`; `value` is typed first where it asks for a text. */
    const answer = async (label: string, value?: string): Promise<void> => {
        await until(() => box() !== null, `a question with ${label}`);
        const asked = box()!;
        if (value !== undefined) asked.querySelector('input')!.value = value;
        const pressed = Array.from(asked.querySelectorAll('button')).find(button => button.textContent.startsWith(label));
        assert.ok(pressed, `${label} is not one of: ${Array.from(asked.querySelectorAll('button')).map(button => button.textContent).join(' | ')}`);
        pressed.click();
        await turn();
    };
    /** The three values and what ends them, as a person enters them. */
    const enter = async (factor: string): Promise<void> => {
        await answer(strings.dialogOk, factor); await answer(strings.dialogOk, 'Pa'); await answer(strings.dialogOk, '0.00002');
    };
    const calibrate = async (name: string, factor: string): Promise<void> => {
        host.postMessage({ type: 'configure-calibration', trackIndex: 0, filePath: at(name), channels: [{ channelIndex: 0, label: 'ch0' }] });
        await answer('Channel 1'); await answer(strings.calModeCalibratedLabel); await enter(factor);
    };
    const profileOf = (name: string): CalibrationProfile | undefined => result(name)?.calibrationProfile as CalibrationProfile | undefined;
    const stored = (): Record<string, CalibrationProfile> => JSON.parse(dom.window.localStorage.getItem(CALIBRATION_PROFILES_KEY) ?? '{}');
    return { host, document, window, commands, held, received, unreadable, open, show, result, box, answer, enter, calibrate, profileOf, stored,
        status: () => document.querySelector('[data-browser-about-bar] > [role="status"]')?.textContent ?? '' };
}
const at = (name: string): string => `/sources/rec/${name}`;
const turn = (): Promise<void> => new Promise(resolve => { setTimeout(resolve, 0); });
async function until(done: () => boolean, what: string): Promise<void> {
    for (let turns = 0; turns < 400; turns += 1) { if (done()) return; await turn(); }
    assert.fail(`Waited for ${what}`);
}

test('a calibration entered in the page is analysed by the backend at once, marked on the table, and kept for the next visit', async () => {
    const app = page();
    app.open(['a.wav', 'b.wav']);
    await app.show('a.wav');
    await app.calibrate('a.wav', '40');
    await until(() => app.profileOf('a.wav') !== undefined, 'the track to be analysed under its calibration');
    assert.equal(app.profileOf('a.wav')!.channels[0].factor, 40);
    assert.equal(app.result('a.wav')!.analysisRevision, 1, 'Rule: every answer names the calibration it was made under. Fix: staticHost.ts recalibrate()');
    const mark = app.received.find(message => message.type === 'entry-calibration-changed')!;
    assert.equal(mark.filePath, at('a.wav'));
    assert.equal((mark.calibrated as unknown[]).length, 1);
    assert.deepEqual(Object.values(app.stored()).map(profile => [profile.channels[0].factor, profile.channels[0].sourceContentId]), [[40, 'sha256:a.wav']]);

    // Another visit, another folder's name aside: the same file has it from its first analysis.
    const later = page({ storage: { [CALIBRATION_PROFILES_KEY]: JSON.stringify(app.stored()) } });
    later.open(['a.wav', 'b.wav']);
    await later.show('a.wav', 'b.wav');
    assert.equal(later.profileOf('a.wav')?.channels[0].factor, 40, 'Rule: a calibration outlives a reload. Fix: createPageCalibration (staticCalibration.ts)');
    assert.equal(later.profileOf('b.wav'), undefined);
    assert.equal(later.commands.filter(command => command.cmd === 'analyze').length, 2, 'nothing is analysed twice');
});

test('a calibration entered while the track is being analysed is applied after it, and the older answer does not stay', async () => {
    const app = page();
    app.open(['a.wav']);
    await app.show('a.wav');
    app.held.set('analyze', []);
    await app.calibrate('a.wav', '40');
    await until(() => app.held.get('analyze')!.length === 1, 'the analysis under 40');
    await app.calibrate('a.wav', '50');
    const [first] = app.held.get('analyze')!;
    app.held.delete('analyze');
    first();
    await until(() => app.profileOf('a.wav')?.channels[0].factor === 50, 'the last calibration entered');
    assert.equal(app.result('a.wav')!.analysisRevision, 2);
});

test('Calibrate all surveys every listed recording, writes the ones confirmed, and puts them back on Undo', async () => {
    const app = page();
    app.open(['a.wav', 'b.wav', 'c.wav']);
    await app.show('a.wav');
    app.host.postMessage({ type: 'entry-calibrate-all', filePaths: [at('a.wav'), at('b.wav'), at('c.wav'), '/sources/elsewhere.wav'] });
    await app.enter('40');
    // One written to since it was read can no longer be read: it is left out.
    app.unreadable.add('c.wav');
    await app.answer(strings.bulkCalApply);
    await until(() => app.profileOf('a.wav')?.channels[0].factor === 40, 'the shown track to follow');
    assert.deepEqual(Object.values(app.stored()).map(profile => profile.channels[0].sourceContentId).sort(), ['sha256:a.wav', 'sha256:b.wav'],
        'Rule: a recording changed since it was surveyed is not written. Fix: staticHost.ts calibrateAll stat()');
    const passing = app.commands.filter(command => command.cmd === 'unload').map(command => command.filePath);
    assert.equal(passing.length, 2, 'Rule: a recording read only for the survey is let go after it. Fix: staticHost.ts surveyListed()');
    const offer = app.document.querySelector<HTMLElement>('[data-web-offer]')!;
    Array.from(offer.querySelectorAll('button')).find(button => button.textContent === strings.bulkCalUndo)!.click();
    await until(() => Object.keys(app.stored()).length === 0, 'the undo');
    await until(() => app.result('a.wav')?.analysisRevision === 2, 'the track to follow the undo');
    assert.equal(app.profileOf('a.wav'), undefined);
});

test('where the browser keeps nothing, the calibration works for the page and the page says it is not kept', async () => {
    const app = page({ full: true });
    app.open(['a.wav']);
    await app.show('a.wav');
    await app.calibrate('a.wav', '40');
    await until(() => app.profileOf('a.wav')?.channels[0].factor === 40, 'the track to be calibrated');
    assert.equal(app.status(), strings.browserCalibrationNotKept);
});

test('the store sees what another tab saved, never writes over it, and takes unreadable storage for empty', async () => {
    const dom = new JSDOM('', { url: 'http://localhost/' });
    const make = () => createPageCalibration({
        window: dom.window as unknown as Window, strings, fileKey: path => path, notKept: () => assert.fail('it was kept'),
        dialogs: { pick: async () => undefined, input: async () => undefined, info: async () => false } as never,
    });
    const profile = (factor: number): CalibrationProfile => ({ schemaVersion: 1, channels: [{ channelIndex: 0, expectedLabel: 'ch0', status: 'calibrated', source: 'manual', factor, unit: 'Pa', referenceValue: 2e-5 }] });
    const [one, two] = [make(), make()];
    await one.writeBulk([{ filePath: 'a', expected: undefined, next: profile(2) }]);
    await two.writeBulk([{ filePath: 'b', expected: undefined, next: profile(3) }]);
    assert.deepEqual([one.profile('b')?.channels[0].factor, two.profile('a')?.channels[0].factor], [3, 2],
        'Rule: tabs share one storage, so each save starts from what is stored now. Fix: createPageCalibration profiles()');
    dom.window.localStorage.setItem(CALIBRATION_PROFILES_KEY, '{broken');
    assert.equal(one.profile('a'), undefined);
    dom.window.localStorage.setItem(CALIBRATION_PROFILES_KEY, JSON.stringify({ a: { schemaVersion: 1, channels: 'x' }, b: profile(4) }));
    assert.equal(one.profile('a'), undefined);
    assert.equal(one.profile('b')?.channels[0].factor, 4);
});

test('a calibration entered in another tab is applied here too: the track is analysed again under it, and its mark follows', async () => {
    const app = page();
    app.open(['a.wav']);
    await app.show('a.wav');
    await app.calibrate('a.wav', '40');
    await until(() => app.profileOf('a.wav')?.channels[0].factor === 40, 'the first calibration');
    const { localStorage, StorageEvent } = app.document.defaultView!;
    /** What a browser does in this tab when another one writes the calibrations. */
    const elsewhere = (next: string): void => {
        const oldValue = localStorage.getItem(CALIBRATION_PROFILES_KEY);
        localStorage.setItem(CALIBRATION_PROFILES_KEY, next);
        app.window.dispatchEvent(new StorageEvent('storage', { key: CALIBRATION_PROFILES_KEY, oldValue, newValue: next }));
    };
    const rule = 'Rule: one page shows a recording under one calibration. Fix: the storage listener in staticCalibration.ts';
    elsewhere(JSON.stringify(app.stored()).replace('"factor":40', '"factor":50'));
    await until(() => app.profileOf('a.wav')?.channels[0].factor === 50, 'the other tab\'s calibration');
    assert.equal(app.result('a.wav')!.analysisRevision, 2, rule);
    elsewhere('{}');
    await until(() => app.result('a.wav')!.analysisRevision === 3, 'the calibration taken off in the other tab');
    assert.equal(app.profileOf('a.wav'), undefined, rule);
    assert.deepEqual(app.received.filter(message => message.type === 'entry-calibration-changed').at(-1)!.calibrated, [], rule);
});

test('two tabs that save calibrations at the same time keep both', async () => {
    const { window } = new JSDOM('', { url: 'http://localhost/' });
    let last: Promise<unknown> = Promise.resolve();
    // The browser's own lock, shared by its tabs.
    Object.defineProperty(window.navigator, 'locks', { value: { request: (_name: string, write: () => Promise<void>) => (last = last.then(write)) } });
    const tab = () => createPageCalibration({ window: window as unknown as Window, strings, fileKey: path => path, dialogs: {} as never, notKept: () => assert.fail('the storage takes them') });
    const next = (factor: number): CalibrationProfile => ({ schemaVersion: 1, channels: [{ channelIndex: 0, expectedLabel: 'ch0', status: 'calibrated', source: 'manual', factor, unit: 'Pa', referenceValue: 2e-5 }] });
    let checked = (): void => undefined;
    const first = tab().writeBulk([{ filePath: 'a', expected: undefined, next: next(2), unchanged: () => new Promise(resolve => { checked = () => resolve(true); }) }]);
    const second = tab().writeBulk([{ filePath: 'b', expected: undefined, next: next(3) }]);
    await turn();
    checked();
    await Promise.all([first, second]);
    assert.deepEqual(Object.keys(JSON.parse(window.localStorage.getItem(CALIBRATION_PROFILES_KEY)!)).sort(), ['a', 'b'], 'Rule: a save never drops another tab\'s. Fix: exclusive in staticCalibration.ts');
});
