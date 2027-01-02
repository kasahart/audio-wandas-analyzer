import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { ROLE_COLORS, ownColor } from '../shared/gui/roleColors';
import { getStrings } from '../shared/i18n/strings';
import { FOLDER_JOIN } from '../shared/dataset/recordingTitles';
import { channelLabel } from '../shared/utils/format';
import { createFrameQueue } from '../webview/runtime/common/frameQueue';
import type { HostInboundMessage } from '../webview/runtime/common/hostMessaging';
import { attachFrequencyScale, createZoomDrag, toggleFrequencyScale } from '../webview/runtime/common/pressedSettings';
import type { ComparisonTrackState } from '../webview/runtime/common/types';
import { createHostResults } from '../webview/runtime/tracks/hostResults';
import { createTrackLookup } from '../webview/runtime/tracks/trackLookup';
import { createTrackLooks } from '../webview/runtime/tracks/trackLooks';
import { TrackStore } from '../webview/runtime/tracks/trackStore';

const STR = getStrings('en');
const recording = (filePath: string, channels = 1): ComparisonTrackState => ({ filePath, fileName: filePath.slice(1), channels: Array.from({ length: channels }, (_, index) => ({ index, label: `ch${index + 1}` })) }) as unknown as ComparisonTrackState;

function mount() {
    const calls: string[] = [];
    const say = (what: string) => () => { calls.push(what); };
    const results = createHostResults({
        strings: STR, store: { allowExplicitSelection: path => { calls.push('allow ' + path); }, noneReturns: say('forget places'), applyAnalysisUpdate: given => { calls.push('store'); return { results: given, protocolOrderChanged: given.length > 1 } as never; } },
        selection: { noteAnswer: () => undefined, adoptHostSelection: paths => paths.filter(path => path === '/new.wav'), showListing: (label, paths, folder) => { calls.push(`list ${label} ${paths.length} ${folder}`); } },
        sources: { shown: say('seen'), countListed: say('count'), listed: say('listed'), offer: say('offer') },
        busy: (on, text) => { calls.push(`busy ${on} ${text ?? ''}`.trim()); }, forgetChoices: say('forget choices'), forgetAnswers: say('forget answers'),
        renewed: say('renewed'), rebuild: reordered => { calls.push(`rebuild ${reordered}`); }, announce: text => { calls.push(text); }, redraw: say('redraw'), leftOut: (paths, text) => { calls.push(`left out ${paths.join()} ${text ?? 'nothing'}`); }, updated: say('updated'),
    });
    return { results, calls, take: () => calls.splice(0) };
}

test('new results: the answers of the old are given up before the tracks change, and the rows are made from the new', () => {
    const { results, take } = mount();
    const said = { type: 'analysis-update', results: [recording('/a.wav'), recording('/new.wav')], selectedFilePaths: ['/a.wav', '/new.wav'] } as unknown as HostInboundMessage;
    results.received(said, true);
    const rest = ['busy false', 'forget answers', 'store', 'renewed', 'rebuild true', STR.announceAnalysisDone.replace('{count}', '2'), 'updated'];
    assert.deepEqual(take(), ['allow /new.wav', 'seen', 'count', ...rest]);
    results.received(said, false);
    assert.deepEqual(take(), rest, 'a page that lists no files has no choice to follow');
});

test('files asked for that are no tracks are compared in no place, and a line says so until it is closed (#1565)', () => {
    const { results, take } = mount();
    results.received({ type: 'files-left-out', filePaths: ['/i.wav', '/j.wav'], text: '8 added.' }, true);
    assert.deepEqual(take(), ['left out /i.wav,/j.wav 8 added.']);
});

test('how far an analysis is, is said as it runs', () => {
    const { results, take } = mount();
    results.received({ type: 'reanalyze-start', count: 3 }, true);
    results.received({ type: 'analysis-file-progress', current: 1, total: 3, fileName: 'a.wav' }, true);
    results.received({ type: 'reanalyze-end' }, true);
    assert.deepEqual(take(), ['busy true ' + STR.reanalyzingFiles.replace('{count}', '3'), 'busy true (1/3) a.wav', 'busy false']);
});

test('another folder, or the list cleared, forgets what was chosen; files listed beside keep it', () => {
    const { results, take } = mount();
    results.listed(['/a.wav'], 'motor', true);
    assert.deepEqual(take(), ['forget choices', 'forget places', 'left out  nothing', 'list motor 1 true', 'listed', 'offer', 'redraw']);
    results.listed(['/a.wav'], 'motor', false);
    assert.deepEqual(take(), ['list motor 1 false', 'listed', 'redraw']);
    results.listed([], 'motor', false);
    assert.equal(take()[0], 'forget choices');
});

test('a track is named with its folder where the table says so, and coloured by its role before its own', () => {
    const store = new TrackStore([recording('/a.wav', 2), recording('/b.wav')], () => ({ offsetSeconds: 0, hidden: false }));
    const tracks = createTrackLookup(store, () => undefined);
    const looks = createTrackLooks({ recordAt: tracks.recordAt, entryTitle: path => (path === '/b.wav' ? `fan${FOLDER_JOIN}b.wav` : 'another'), role: path => (path === '/a.wav' ? 1 : undefined) });
    const [a, b] = [recording('/a.wav', 2), recording('/b.wav')];
    assert.deepEqual([looks.title(a), looks.title(b)], ['a.wav', `fan${FOLDER_JOIN}b.wav`]);
    assert.deepEqual([looks.short(a, 1), looks.short(b, 0)], ['a.wav ' + channelLabel(a, 1), `fan${FOLDER_JOIN}b.wav`]);
    assert.equal(looks.channel(a, 0), 'a.wav / ' + channelLabel(a, 0));
    assert.equal(looks.colour(0), ROLE_COLORS[1]);
    assert.equal(looks.colour(1), ownColor(store.require(store.activeIds()[1]).runtime.ownColorIndex ?? 1));
});

test('a frame draws everything where anything asked for it, else the cursor alone', () => {
    const frames: Array<() => void> = [], drawn: string[] = [];
    const queue = createFrameQueue(run => frames.push(run), { all: () => { drawn.push('all'); }, cursor: () => { drawn.push('cursor'); } });
    const next = () => { frames.shift()?.(); };
    queue.cursor(); queue.cursor(); next();
    queue.cursor(); queue.all(); queue.cursor();
    assert.equal(frames.length, 1);
    next();
    assert.deepEqual(drawn, ['cursor', 'all']);
});

test('Zoom is armed until it is ended, and the frequency scale\'s button says the scale', () => {
    const { document } = new JSDOM('<!doctype html><body><button data-action="zoom-drag"></button><button data-action="frequency-scale"></button></body>').window;
    const changes: boolean[] = [];
    const zoom = createZoomDrag(document, on => { changes.push(on); });
    const pressed = () => document.querySelector('[data-action="zoom-drag"]')?.getAttribute('aria-pressed');
    assert.equal(zoom.end(), false);
    zoom.toggle();
    assert.deepEqual([zoom.on(), pressed(), document.body.classList.contains('zoom-dragging')], [true, 'true', true]);
    assert.equal(zoom.end(), true);
    assert.deepEqual([zoom.on(), pressed(), changes], [false, 'false', [true, false]]);
    let scale: 'log' | 'linear' = 'linear';
    toggleFrequencyScale(document, STR, scale, next => { scale = next; });
    assert.deepEqual([scale, document.querySelector('[data-frequency-scale]')?.textContent], ['log', STR.btnFrequencyLog]);
});

test('the tiles\' button for the frequency scale says the kept setting from the start, and a press on it is the toolbar\'s', () => {
    const { document } = new JSDOM('<!doctype html><body><div data-entry-conds><button data-action="frequency-scale"></button></div></body>').window;
    let presses = 0;
    attachFrequencyScale(document, STR, 'log', () => { presses++; });
    const button = document.querySelector<HTMLElement>('[data-frequency-scale="log"]');
    assert.equal(button?.textContent, STR.btnFrequencyLog);
    button?.click();
    assert.equal(presses, 1);
});
