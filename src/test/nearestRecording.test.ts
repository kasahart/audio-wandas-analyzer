import assert from 'node:assert/strict';
import test from 'node:test';
import type { CompareScanMessage } from '../shared/analysis/entryScan';
import { getStrings } from '../shared/i18n/strings';
import { createNearestRecording } from '../webview/runtime/compare/nearestRecording';

const strings = getStrings('en');

interface Asked { payload: { spec: { lanes: Array<{ lines: unknown[] }>; keys: Array<{ key: string; state: string }> } }; deliver(reply: unknown): void }

/** A base of `members`; the scans and the figure service answer when the test says so. */
function mount(members: string[], options: { seconds?: number } = {}) {
    const scans: CompareScanMessage[] = [], asked: Asked[] = [], played: unknown[] = [], said: string[] = [];
    const page = { members, changed: 0 };
    const nearest = createNearestRecording({
        strings, basis: () => 'v1', post: message => { scans.push(message); }, members: () => page.members, channel: () => null,
        figures: { figure: () => ({ nearest: (payload: Asked['payload'], deliver: Asked['deliver']) => { asked.push({ payload, deliver }); } }) } as never,
        seconds: lines => lines.length * (options.seconds ?? 1), name: file => file.slice(1), play: (file, at) => { played.push([file, at]); }, say: text => { said.push(text); }, changed: () => { page.changed += 1; },
    });
    /** Every file of the last scan asked is in, `failed` ones as unreadable. */
    const read = (failed: string[] = []): void => {
        const { requestId, filePaths } = scans.at(-1)!;
        for (const filePath of filePaths) {
            const result = failed.includes(filePath) ? { ok: false, reason: 'cannot be read' } : { ok: true, input: { id: 'v1' }, stage: { data: `levels ${filePath}` } };
            nearest.handle({ type: 'compare-scan-result', requestId, filePath, result } as never);
        }
        nearest.handle({ type: 'compare-scan-done', requestId } as never);
    };
    const reply = (key: string | null, excluded: unknown[] = []): void => asked.at(-1)!.deliver({ members: { shown: { excluded } }, ...(key === null ? {} : { nearest: { key, differenceDb: 1 } }) });
    return { nearest, scans, asked, played, said, page, read, reply };
}

test('the nearest to a median is the figure service\'s answer about the spectra of the median\'s recordings and the one compared; it is named, and a press plays it (#1561)', () => {
    const rule = 'Rule: what is heard for a median is the recording nearest to it, and it is named (see docs/display-rules/R01.md). Fix: src/webview/runtime/compare/nearestRecording.ts';
    const { nearest, scans, asked, played, read, reply } = mount(['/a.wav', '/b.wav']);
    assert.deepEqual(nearest.now('/c.wav'), { state: 'reading' });
    assert.deepEqual(scans.map(scan => scan.filePaths), [['/a.wav', '/b.wav', '/c.wav']], 'one scan of them all');
    assert.equal(nearest.now('/c.wav').state, 'reading');
    assert.equal(scans.length, 1, 'asked once');
    read();
    assert.equal(nearest.now('/c.wav').state, 'reading');
    assert.equal(asked.length, 1);
    assert.deepEqual(asked[0].payload.spec.lanes[0].lines, [
        { id: 'compared', of: { key: 'levels /c.wav' }, role: 'compare1' },
        { id: 'median', of: { median: ['levels /a.wav', 'levels /b.wav'] }, role: 'base' },
    ], 'the compared one is no recording of the median');
    reply('levels /b.wav');
    assert.deepEqual(nearest.now('/c.wav'), { state: 'ready', file: '/b.wav', name: 'b.wav' }, rule);
    assert.deepEqual([nearest.stands('/b.wav'), nearest.stands('/a.wav')], [true, false]);
    nearest.press('/c.wav', false, false, 2.5);
    assert.deepEqual(played, [['/b.wav', 2.5]], rule);
    nearest.now('/c.wav');
    assert.deepEqual([scans.length, asked.length], [1, 1], 'nothing is asked again');
});

test('where there is no recording to hear for a median, a press plays nothing and says why', () => {
    const rule = 'Rule: a median with no recording to hear says why (see docs/display-rules/R01.md). Fix: src/webview/runtime/compare/nearestRecording.ts find, press';
    const none = mount([]);
    none.nearest.press('/c.wav');
    const unread = mount(['/a.wav', '/b.wav']);
    unread.nearest.now(null);
    unread.read(['/a.wav', '/b.wav']);
    unread.nearest.press(null);
    const apart = mount(['/a.wav', '/b.wav']);
    apart.nearest.now('/c.wav');
    apart.read();
    apart.nearest.now('/c.wav');
    apart.reply(null);
    apart.nearest.press('/c.wav');
    const failed = mount(['/a.wav']);
    failed.nearest.now(null);
    failed.read();
    failed.nearest.now(null);
    failed.asked[0].deliver(null);
    failed.nearest.press(null);
    for (const [at, why] of [[none, strings.nearestUnread], [unread, strings.nearestUnread], [apart, strings.nearestApart], [failed, strings.nearestFailed]] as const) {
        assert.deepEqual([at.said, at.played], [[why], []], rule);
    }
});

test('one recording that cannot be read is told to the figure service as failed, and the others are still searched', () => {
    const { nearest, asked, read } = mount(['/a.wav', '/b.wav']);
    nearest.now(null);
    read(['/a.wav']);
    nearest.now(null);
    assert.deepEqual(asked[0].payload.spec.keys.map(key => key.state), ['failed', 'usable']);
});

test('of more recordings, or more audio, than are read unasked the nearest is looked for only once a press asked for it', () => {
    const rule = 'Rule: more than LARGE_BASE recordings or LARGE_BASE_S of audio are not read unasked (see docs/display-rules/R01.md). Fix: src/webview/runtime/compare/nearestRecording.ts now';
    const many = Array.from({ length: 31 }, (_, index) => `/${index}.wav`);
    for (const { nearest, scans, said, page } of [mount(many), mount(['/a.wav', '/b.wav'], { seconds: 901 })]) {
        const count = page.members.length;
        assert.deepEqual(nearest.now(null), { state: 'held', count }, rule);
        assert.equal(scans.length, 0, rule);
        nearest.press(null);
        assert.deepEqual(said, [strings.nearestAsked.replace('{n}', String(count))]);
        assert.equal(nearest.now(null).state, 'reading');
        assert.equal(scans.length, 1);
        // Another base is asked for anew.
        page.members = [...page.members].reverse();
        assert.equal(nearest.now(null).state, 'held');
    }
    const read = mount(many);
    assert.equal(read.nearest.now(null, false, true).state, 'reading', 'a base read for the comparison already is not held');
});

test('levels the backend has let go are read again once, and only once', () => {
    const { nearest, scans, asked, read, reply } = mount(['/a.wav', '/b.wav']);
    const gone = [{ key: 'levels /a.wav', reason: 'evicted' }];
    nearest.now(null);
    read();
    nearest.now(null);
    reply('levels /b.wav', gone);
    assert.equal(nearest.now(null).state, 'reading');
    assert.deepEqual(scans.map(scan => scan.filePaths), [['/a.wav', '/b.wav'], ['/a.wav']]);
    read();
    nearest.now(null);
    assert.equal(asked.length, 2);
    reply('levels /b.wav', gone);
    assert.equal(nearest.now(null).state, 'ready');
});
