import assert from 'node:assert/strict';
import test from 'node:test';
import { HostMessenger, isHostInboundMessage } from '../webview/runtime/common/hostMessaging';
import {
    createTrackTimeMapping,
    globalNormFromTrackTime,
    trackTimeFromGlobalNorm,
} from '../webview/runtime/playback/playback';
import { parseBoundedInteger, positionPopover } from '../webview/runtime/common/settingsPopover';
import { PersistedStateStore, sanitizePersistedState } from '../webview/runtime/common/stateStore';
import type { PersistedWebviewState, RuntimeWindow, WebviewHostApi } from '../webview/runtime/common/types';

test('playback mapping converts between track time and the global timeline', () => {
    const mapping = createTrackTimeMapping(4, 2, { startSeconds: -2, spanSeconds: 8 });
    assert.ok(mapping);
    assert.equal(globalNormFromTrackTime(mapping, 2), 0.75);
    assert.equal(trackTimeFromGlobalNorm(mapping, 0.75), 2);
    assert.equal(trackTimeFromGlobalNorm(mapping, 1), 4);
});

test('settings helpers clamp input and keep popovers inside the viewport', () => {
    assert.equal(parseBoundedInteger('999', 80, 220), 220);
    assert.equal(parseBoundedInteger('invalid', 80, 220), null);
    assert.deepEqual(positionPopover(190, 90, 80, 60, 200, 100), { left: 102, top: 22 });
});

test('persisted state store merges patches through the host boundary', () => {
    const writes: PersistedWebviewState[] = [];
    const host: WebviewHostApi = {
        postMessage: () => undefined,
        getState: () => ({ waveShare: 0.5 }),
        setState: (state) => { writes.push(state); },
    };
    const store = new PersistedStateStore(host);
    store.update({ sidebarCollapsed: true });
    assert.deepEqual(store.snapshot, { waveShare: 0.5, sidebarCollapsed: true });
    assert.deepEqual(writes, [store.snapshot]);
});

test('the saved view state comes back whole, with values of another type left out', () => {
    const saved: PersistedWebviewState = {
        waveShare: 0.3, spectrumBandsPerOctave: 3, sidebarCollapsed: true, spectrumCollapsed: false, touchPlays: false, stackSpectrograms: false, linkScales: true, frequencyScale: 'linear', frequencyScaleOwn: { compare: 'log', 'track-rows': 'linear' }, peakMarks: false,
        entrySlots: ['/a.wav', null], entryRecipe: { nodes: [] }, entryCsv: { name: 'meta.csv', text: 'file\na.wav\n' },
    };
    // Every field the runtime keeps survives a reload: an opened spectrum stays open, the bands and the CSV stay.
    assert.deepEqual(sanitizePersistedState(JSON.parse(JSON.stringify(saved))), saved);
    assert.deepEqual(sanitizePersistedState({ contentType: 'spectrogram', waveShare: 'half', spectrumBandsPerOctave: 2, entrySlots: [1], entryCsv: { name: 'x' }, linkScales: 'yes', touchPlays: 'no', frequencyScale: 'mel', frequencyScaleOwn: { compare: 'mel' }, peakMarks: 'off' }), {});
    assert.deepEqual(sanitizePersistedState(null), {});
});

test('the settings the host kept beyond the panel start a page with no state of its own; a page drawn again keeps its own', () => {
    const host = (page: PersistedWebviewState | undefined): WebviewHostApi => ({ postMessage: () => undefined, getState: () => page, setState: () => undefined });
    const kept = { touchPlays: false, frequencyScale: 'log' as const };
    assert.deepEqual(new PersistedStateStore(host(undefined), kept).snapshot, kept);
    // A hidden panel is drawn again from the document it was opened with: what was set since is in the page's own state.
    assert.deepEqual(new PersistedStateStore(host({ touchPlays: true, waveShare: 0.3 }), kept).snapshot, { touchPlays: true, waveShare: 0.3 });
    assert.deepEqual(new PersistedStateStore(host(undefined), { touchPlays: 'no' } as never).snapshot, {});
});

test('host message validation rejects unknown and incomplete payloads', () => {
    assert.equal(isHostInboundMessage({ type: 'unknown-message' }), false);
    assert.equal(isHostInboundMessage({ type: 'waveform-range-result', requestId: '1' }), false);
    assert.equal(isHostInboundMessage({ type: 'reanalyze-end' }), true);
    assert.equal(isHostInboundMessage({ type: 'analysis-update', results: [], selectedFilePaths: ['/a.wav'] }), true);
    assert.equal(isHostInboundMessage({ type: 'analysis-update', results: [], selectedFilePaths: [3] }), false);
    assert.equal(isHostInboundMessage({ type: 'analysis-update', results: [], selectedFilePaths: '/a.wav' }), false);
    assert.equal(isHostInboundMessage({ type: 'directory-selection', rootPath: '/sources/rec', filePaths: ['/sources/rec/a.wav'] }), true);
    assert.equal(isHostInboundMessage({ type: 'directory-selection', rootPath: '/sources', rootLabel: '', filePaths: [] }), true);
    assert.equal(isHostInboundMessage({ type: 'directory-selection', rootPath: '/sources', rootLabel: 3, filePaths: [] }), false);
});

test('static host subscription ignores window messages and validates its own payloads', () => {
    let subscribed: ((message: unknown) => void) | undefined;
    let windowSubscriptions = 0;
    const host: WebviewHostApi = {
        postMessage: () => undefined, getState: () => undefined, setState: () => undefined,
        onMessage: listener => { subscribed = listener; return () => { subscribed = undefined; }; },
    };
    const browser = { addEventListener: () => { windowSubscriptions++; } } as unknown as RuntimeWindow;
    const received: unknown[] = [];
    const unsubscribe = new HostMessenger(host, browser).onMessage(message => received.push(message));
    assert.equal(windowSubscriptions, 0);
    subscribed!({ type: 'analysis-update', results: [] });
    subscribed!({ type: 'unknown-message' });
    assert.equal(received.length, 1);
    unsubscribe();
    assert.equal(subscribed, undefined);
});

test('desktop VS Code host keeps the window message transport', () => {
    let handler: ((event: MessageEvent<unknown>) => void) | undefined;
    const host: WebviewHostApi = { postMessage: () => undefined, getState: () => undefined, setState: () => undefined };
    const browser = {
        addEventListener: (_type: string, listener: typeof handler) => { handler = listener; },
        removeEventListener: () => { handler = undefined; },
    } as unknown as RuntimeWindow;
    const received: unknown[] = [];
    const unsubscribe = new HostMessenger(host, browser).onMessage(message => received.push(message));
    handler!({ origin: 'vscode-webview://fixture', data: { type: 'analysis-update', results: [] } } as MessageEvent<unknown>);
    handler!({ origin: '', data: { type: 'reanalyze-end' } } as MessageEvent<unknown>);
    assert.equal(received.length, 2);
    unsubscribe();
    assert.equal(handler, undefined);
});
