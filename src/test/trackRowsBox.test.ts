import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { getStrings } from '../shared/i18n/strings';
import type { ComparisonTrackState } from '../webview/runtime/common/types';
import { createTrackRowsBox } from '../webview/runtime/tracks/trackRowsBox';
import { TrackStore } from '../webview/runtime/tracks/trackStore';

const strings = getStrings('en');

/** The rows of the files given, built into a page. */
function mount(files: ReadonlyArray<Partial<ComparisonTrackState> & { filePath: string }>) {
    const { window } = new JSDOM('<!doctype html><body><div id="rows"></div><div id="empty-state"><p></p></div></body>');
    const document = window.document, calls: string[] = [], roles = new Map<string, string>();
    const results = files.map(file => ({ fileName: file.filePath.split('/').pop(), channelCount: 1, sampleRateHz: 48000, channels: [{ channelIndex: 0, label: 'ch0' }], ...file }) as unknown as ComparisonTrackState);
    const store = new TrackStore(results, () => ({ offsetSeconds: 0, hidden: false }));
    const box = createTrackRowsBox({
        document, strings, trackStore: store, titleOf: result => result.fileName ?? '',
        roleChip: {
            html: (path, index) => `<details class="role-chip" data-file-path="${path}" data-of="${index}"><summary class="role-chip-face" data-role="${roles.get(path) ?? ''}">${roles.get(path) ?? '—'}</summary></details>`,
            shown: path => ({ slot: roles.get(path) ?? '', text: roles.get(path) ?? '—' }),
        },
        rolesChanged: () => { calls.push('roles'); }, pairReferenceButton: () => '', audioHtml: (id, index, source) => `${index}:${source};`,
        emptyText: () => 'nothing here', choosePython: () => { calls.push('python'); },
    });
    document.getElementById('rows')!.innerHTML = box.html();
    const all = <T extends Element>(selector: string): T[] => Array.from(document.querySelectorAll<T>(selector));
    return { document, box, store, roles, calls, all };
}

test('a row for each track in the order shown, and an audio element for each that has a sound', () => {
    const { box, store, all } = mount([{ filePath: '/a.wav', audioSource: 'a' }, { filePath: '/b.wav' }]);
    assert.deepEqual(all<HTMLElement>('.track-row').map(row => row.dataset.filePath), ['/a.wav', '/b.wav']);
    assert.equal(box.audioHtml(), '0:a;');
    store.displayOrder.reverse();
    assert.ok(box.html().indexOf('/b.wav') < box.html().indexOf('/a.wav'));
});

test('a header\'s name is drawn again only when the names it is told apart from change', () => {
    const { box, store, all } = mount([{ filePath: '/fan_01.wav' }, { filePath: '/fan_02.wav' }]);
    box.syncNames();
    const drawn = all('.track-name');
    box.syncNames();
    assert.deepEqual(all('.track-name'), drawn);
    store.require(store.displayOrder[1]).runtime.hidden = true;
    box.syncNames();
    assert.notEqual(all('.track-name')[0], drawn[0]);
});

test('a role chip follows its slot, and the spectra are told only when a role changed', () => {
    const { box, roles, calls, all } = mount([{ filePath: '/a.wav' }]);
    box.syncRoleChips();
    assert.deepEqual(calls, []);
    roles.set('/a.wav', '1');
    box.syncRoleChips();
    assert.deepEqual([all('.role-chip-face')[0].textContent, all<HTMLElement>('.role-chip')[0].dataset.of, calls], ['1', '0', ['roles']]);
});

test('a track that could not be analysed says why over its row, once, until it is analysed', () => {
    const { box, store, all, calls } = mount([{ filePath: '/a.wav', error: 'No module named wandas' }]);
    box.syncErrors();
    box.syncErrors();
    const overlays = all('[id^="track-error-overlay-"]');
    assert.equal(overlays.length, 1);
    assert.ok(overlays[0].textContent?.includes('No module named wandas'));
    overlays[0].querySelector('button')?.click();
    assert.deepEqual(calls, ['python']);
    store.require(store.displayOrder[0]).result.error = undefined;
    box.syncErrors();
    assert.equal(all('[id^="track-error-overlay-"]').length, 0);
});

test('a hidden track\'s row is off the page; with none left the box says what to do', () => {
    const { document, box, store, all } = mount([{ filePath: '/a.wav' }, { filePath: '/b.wav' }]);
    const empty = document.getElementById('empty-state')!;
    store.require(store.displayOrder[0]).runtime.hidden = true;
    box.syncShown();
    assert.deepEqual([all<HTMLElement>('.track-row').map(row => row.style.display), empty.classList.contains('is-visible')], [['none', 'flex'], false]);
    store.require(store.displayOrder[1]).runtime.hidden = true;
    box.syncShown();
    assert.deepEqual([empty.classList.contains('is-visible'), empty.querySelector('p')!.textContent], [true, 'nothing here']);
});

test('a track moved in time says by how much, and one at 0 keeps it out of the way', () => {
    const { document, box, store, all } = mount([{ filePath: '/a.wav' }]);
    const { runtime } = store.require(store.displayOrder[0]);
    for (const [offset, text, shifted] of [[0.25, '+0.250s', true], [-0.01, '-0.010s', true], [0, '+0.000s', false]] as const) {
        runtime.offsetSeconds = offset;
        box.syncOffsets();
        assert.deepEqual([document.getElementById('offset-val-0')!.textContent, all('.track-row')[0].classList.contains('is-shifted')], [text, shifted]);
    }
});

test('made again for another list, the rows keep the plots of the tracks whose analysis is the same, at their new places; one analysed anew gets a new plot (R3)', () => {
    const { document, box, store, all } = mount([{ filePath: '/a.wav' }, { filePath: '/b.wav' }, { filePath: '/c.wav' }]);
    const wrap = document.getElementById('rows')!, before = all<HTMLElement>('.track-row-figure'), results = store.activeResults();
    store.applyAnalysisUpdate([{ ...results[1] }, { ...results[2], analysisRevision: 1 }, { ...results[0], filePath: '/d.wav' }]);
    box.rebuild(wrap);
    const after = all<HTMLElement>('.track-row-figure');
    assert.deepEqual(all<HTMLElement>('.track-row').map(row => row.dataset.filePath), ['/b.wav', '/c.wav', '/d.wav']);
    assert.equal(after[0], before[1]);
    assert.deepEqual(after.map(plot => plot.id), ['track-row-figure-0', 'track-row-figure-1', 'track-row-figure-2']);
    assert.ok(!before.includes(after[1]) && !before.includes(after[2]));
});
